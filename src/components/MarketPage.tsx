import React from 'react';
import { RefreshCw, TrendingDown, TrendingUp } from 'lucide-react';
import type { AssetHolding, MarketAssetQuote } from '../../shared/types';
import { CryptoAssetIcon } from './CryptoIcons';

interface MarketPageProps {
  quotes: MarketAssetQuote[];
  unavailable: boolean;
  message?: string;
  loading: boolean;
  holdings: AssetHolding[];
  onRefresh: () => void;
  onGoDeposit: (ticker: string) => void;
}

function SparklineChart({
  data,
  positive,
}: {
  data: number[];
  positive: boolean;
}) {
  if (!data || data.length < 2) {
    return (
      <div className="h-14 flex items-center justify-center text-xs text-[#6B7280]">
        Chart data unavailable
      </div>
    );
  }
  const min = Math.min(...data);
  const max = Math.max(...data);
  const span = max - min || 1;
  const width = 220;
  const height = 56;
  const points = data
    .map((val, idx) => {
      const x = (idx / (data.length - 1)) * width;
      const y = height - 4 - ((val - min) / span) * (height - 8);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  const strokeColor = positive ? '#34D399' : '#FB7185';
  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="w-full h-14 overflow-visible"
      aria-label="Historical price trend"
    >
      <polyline
        fill="none"
        stroke={strokeColor}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={points}
      />
    </svg>
  );
}

function formatUsd(val: number | null, decimals = 2): string {
  if (val === null || !Number.isFinite(val)) return 'Unavailable';
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(val);
}

function formatCompactUsd(val: number | null): string {
  if (val === null || !Number.isFinite(val)) return '—';
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    notation: 'compact',
    maximumFractionDigits: 2,
  }).format(val);
}

export function MarketPage({
  quotes,
  unavailable,
  message,
  loading,
  holdings,
  onRefresh,
  onGoDeposit,
}: MarketPageProps) {
  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-white/10 pb-5">
        <div>
          <h2 className="font-display text-2xl sm:text-3xl font-bold text-white">
            Digital Asset Market Overview
          </h2>
          <p className="text-xs sm:text-sm text-[#9CA3AF] mt-1">
            Live spot pricing for the four supported CCI assets (BTC, ETH, SOL, XRP). Market quotes
            are external reference data and remain separate from your account holdings.
          </p>
        </div>

        <button
          type="button"
          onClick={onRefresh}
          disabled={loading}
          className="min-h-[42px] px-4 py-2 rounded-lg border border-[#D4AF37]/40 bg-[#14151C] hover:bg-[#D4AF37]/15 text-xs font-semibold text-[#F5E1A4] flex items-center gap-2 transition-colors self-start whitespace-nowrap shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh Quotes
        </button>
      </div>

      {unavailable && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-950/25 px-4 py-3 text-xs text-amber-200">
          {message ||
            'Market data providers are temporarily unavailable. CCI never displays fabricated prices.'}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {quotes.map((q) => {
          const holding = holdings.find((h) => h.ticker === q.ticker);
          const isPositive = (q.change24h ?? 0) >= 0;
          const priceDecimals = q.ticker === 'XRP' ? 4 : 2;

          return (
            <article
              key={q.ticker}
              className="rounded-xl border border-white/10 bg-[#101116] p-6 space-y-5 cci-card-glow"
            >
              <div className="flex items-start justify-between gap-4">
                <div className="flex items-center gap-3.5">
                  <CryptoAssetIcon ticker={q.ticker} size={40} />
                  <div>
                    <h3 className="text-lg font-semibold text-white">
                      {q.name} ({q.ticker})
                    </h3>
                    <p className="text-xs text-[#9CA3AF]">
                      {q.network} · Source: {q.provider}
                    </p>
                  </div>
                </div>

                <div className="text-right">
                  <p className="font-mono text-xl font-semibold text-white tabular-nums">
                    {formatUsd(q.priceUsd, priceDecimals)}
                  </p>
                  {q.change24h !== null ? (
                    <p
                      className={`inline-flex items-center gap-1 text-xs font-mono font-medium tabular-nums ${
                        isPositive ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      {isPositive ? (
                        <TrendingUp className="w-3.5 h-3.5" />
                      ) : (
                        <TrendingDown className="w-3.5 h-3.5" />
                      )}
                      {isPositive ? '+' : ''}
                      {q.change24h.toFixed(2)}% (24h)
                    </p>
                  ) : (
                    <p className="text-xs text-[#6B7280]">24h change unavailable</p>
                  )}
                </div>
              </div>

              <SparklineChart data={q.sparkline7d} positive={isPositive} />

              <div className="grid grid-cols-3 gap-3 border-t border-white/10 pt-4 text-xs">
                <div>
                  <span className="block text-[#9CA3AF]">24h Range</span>
                  <span className="font-mono text-white tabular-nums mt-0.5 block">
                    {q.low24hUsd !== null && q.high24hUsd !== null
                      ? `${formatUsd(q.low24hUsd, priceDecimals)} – ${formatUsd(q.high24hUsd, priceDecimals)}`
                      : '—'}
                  </span>
                </div>
                <div>
                  <span className="block text-[#9CA3AF]">24h Volume</span>
                  <span className="font-mono text-white tabular-nums mt-0.5 block">
                    {formatCompactUsd(q.volume24hUsd)}
                  </span>
                </div>
                <div>
                  <span className="block text-[#9CA3AF]">Your Holding</span>
                  <span className="font-mono text-[#F5E1A4] tabular-nums mt-0.5 block">
                    {(holding?.realAmount ?? 0).toFixed(4)} {q.ticker}
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-between gap-4 border-t border-white/10 pt-3.5 text-xs">
                <span className="text-[#9CA3AF]">
                  Updated:{' '}
                  {q.updatedAt ? new Date(q.updatedAt).toLocaleTimeString() : 'Unavailable'}
                </span>
                <button
                  type="button"
                  onClick={() => onGoDeposit(q.ticker)}
                  className="font-semibold text-[#D4AF37] hover:underline whitespace-nowrap"
                >
                  Open {q.ticker} Vault →
                </button>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
