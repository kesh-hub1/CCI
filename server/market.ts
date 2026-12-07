import { INITIAL_WALLETS, type AssetTicker, type MarketAssetQuote } from '../shared/types.ts';

interface MarketCache {
  fetchedAt: number;
  quotes: MarketAssetQuote[];
  unavailable: boolean;
  message?: string;
}

let marketCache: MarketCache | null = null;
const CACHE_TTL_MS = 45_000;

const COINGECKO_IDS: Record<AssetTicker, string> = {
  BTC: 'bitcoin',
  ETH: 'ethereum',
  SOL: 'solana',
  XRP: 'ripple',
};

const COINBASE_PAIRS: Record<AssetTicker, string> = {
  BTC: 'BTC-USD',
  ETH: 'ETH-USD',
  SOL: 'SOL-USD',
  XRP: 'XRP-USD',
};

async function fetchTimeout(url: string, ms = 6000): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json', 'User-Agent': 'CCI-Market-Service/1.0' },
    });
  } finally {
    clearTimeout(timer);
  }
}

export async function getLiveMarketQuotes(): Promise<{
  quotes: MarketAssetQuote[];
  unavailable: boolean;
  message?: string;
}> {
  if (marketCache && Date.now() - marketCache.fetchedAt < CACHE_TTL_MS) {
    return {
      quotes: marketCache.quotes,
      unavailable: marketCache.unavailable,
      message: marketCache.message,
    };
  }

  // Primary: CoinGecko Markets API (exact 4 assets, NO USDT)
  try {
    const ids = Object.values(COINGECKO_IDS).join(',');
    const url = `https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&ids=${ids}&order=market_cap_desc&sparkline=true&price_change_percentage=24h,7d`;
    const res = await fetchTimeout(url);

    if (res.ok) {
      const data = (await res.json()) as Array<{
        id: string;
        current_price?: number;
        price_change_percentage_24h?: number;
        price_change_percentage_7d_in_currency?: number;
        market_cap?: number;
        total_volume?: number;
        high_24h?: number;
        low_24h?: number;
        sparkline_in_7d?: { price?: number[] };
        last_updated?: string;
      }>;

      const byId = new Map(data.map((d) => [d.id, d]));
      const tickers: AssetTicker[] = ['BTC', 'ETH', 'SOL', 'XRP'];
      const quotes: MarketAssetQuote[] = tickers.map((ticker) => {
        const row = byId.get(COINGECKO_IDS[ticker]);
        const spec = INITIAL_WALLETS[ticker];
        return {
          ticker,
          name: spec.name,
          network: spec.network,
          priceUsd: typeof row?.current_price === 'number' ? row.current_price : null,
          change24h:
            typeof row?.price_change_percentage_24h === 'number'
              ? row.price_change_percentage_24h
              : null,
          change7d:
            typeof row?.price_change_percentage_7d_in_currency === 'number'
              ? row.price_change_percentage_7d_in_currency
              : null,
          marketCapUsd: typeof row?.market_cap === 'number' ? row.market_cap : null,
          volume24hUsd: typeof row?.total_volume === 'number' ? row.total_volume : null,
          high24hUsd: typeof row?.high_24h === 'number' ? row.high_24h : null,
          low24hUsd: typeof row?.low_24h === 'number' ? row.low_24h : null,
          sparkline7d: Array.isArray(row?.sparkline_in_7d?.price)
            ? row.sparkline_in_7d.price.slice(-48)
            : [],
          provider: 'CoinGecko',
          updatedAt: row?.last_updated || new Date().toISOString(),
        };
      });

      if (quotes.some((q) => q.priceUsd !== null)) {
        marketCache = { fetchedAt: Date.now(), quotes, unavailable: false };
        return { quotes, unavailable: false };
      }
    }
  } catch {
    // Fall through to Coinbase Exchange public stats
  }

  // Fallback: Coinbase Exchange public market ticker + 24h stats + hourly candles
  try {
    const tickers: AssetTicker[] = ['BTC', 'ETH', 'SOL', 'XRP'];
    const quotes: MarketAssetQuote[] = await Promise.all(
      tickers.map(async (ticker) => {
        const pair = COINBASE_PAIRS[ticker];
        const spec = INITIAL_WALLETS[ticker];
        const [statsRes, candlesRes] = await Promise.all([
          fetchTimeout(`https://api.exchange.coinbase.com/products/${pair}/stats`),
          fetchTimeout(`https://api.exchange.coinbase.com/products/${pair}/candles?granularity=3600`),
        ]);

        let priceUsd: number | null = null;
        let high24hUsd: number | null = null;
        let low24hUsd: number | null = null;
        let volume24hUsd: number | null = null;
        let change24h: number | null = null;
        let sparkline7d: number[] = [];

        if (statsRes.ok) {
          const stats = (await statsRes.json()) as {
            open?: string;
            high?: string;
            low?: string;
            last?: string;
            volume?: string;
          };
          const last = stats.last ? Number(stats.last) : null;
          const open = stats.open ? Number(stats.open) : null;
          priceUsd = last && Number.isFinite(last) ? last : null;
          high24hUsd = stats.high ? Number(stats.high) : null;
          low24hUsd = stats.low ? Number(stats.low) : null;
          if (priceUsd && stats.volume) {
            volume24hUsd = priceUsd * Number(stats.volume);
          }
          if (priceUsd && open && open > 0) {
            change24h = ((priceUsd - open) / open) * 100;
          }
        }

        if (candlesRes.ok) {
          const candles = (await candlesRes.json()) as Array<number[]>;
          if (Array.isArray(candles)) {
            sparkline7d = candles
              .slice(0, 48)
              .reverse()
              .map((c) => Number(c[4]))
              .filter((v) => Number.isFinite(v));
          }
        }

        return {
          ticker,
          name: spec.name,
          network: spec.network,
          priceUsd,
          change24h,
          change7d: null,
          marketCapUsd: null,
          volume24hUsd,
          high24hUsd,
          low24hUsd,
          sparkline7d,
          provider: 'Coinbase Exchange',
          updatedAt: priceUsd ? new Date().toISOString() : null,
        };
      }),
    );

    if (quotes.some((q) => q.priceUsd !== null)) {
      marketCache = { fetchedAt: Date.now(), quotes, unavailable: false };
      return { quotes, unavailable: false };
    }
  } catch {
    // Never fabricate live prices
  }

  const emptyQuotes: MarketAssetQuote[] = (['BTC', 'ETH', 'SOL', 'XRP'] as AssetTicker[]).map(
    (ticker) => ({
      ticker,
      name: INITIAL_WALLETS[ticker].name,
      network: INITIAL_WALLETS[ticker].network,
      priceUsd: null,
      change24h: null,
      change7d: null,
      marketCapUsd: null,
      volume24hUsd: null,
      high24hUsd: null,
      low24hUsd: null,
      sparkline7d: [],
      provider: 'Unavailable',
      updatedAt: null,
    }),
  );

  return {
    quotes: emptyQuotes,
    unavailable: true,
    message:
      'Live market data providers are temporarily unreachable. Real-time prices are omitted rather than fabricated.',
  };
}
