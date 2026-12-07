import React, { useMemo, useState } from 'react';
import { AlertTriangle, Calculator, CheckCircle2, Clock, Info } from 'lucide-react';
import type {
  AssetHolding,
  AssetTicker,
  InvestmentRecord,
  MarketAssetQuote,
  PlatformSettings,
} from '../../shared/types';
import { CryptoAssetIcon } from './CryptoIcons';

interface InvestmentsViewProps {
  token: string;
  holdings: AssetHolding[];
  markets: MarketAssetQuote[];
  investments: InvestmentRecord[];
  settings: PlatformSettings;
  onRefreshDashboard: () => Promise<void>;
  onGoDeposit: () => void;
}

const INVESTMENT_ASSETS: Array<{ ticker: AssetTicker; name: string; network: string }> = [
  { ticker: 'BTC', name: 'Bitcoin', network: 'Bitcoin mainnet' },
  { ticker: 'ETH', name: 'Ethereum', network: 'Ethereum mainnet' },
  { ticker: 'SOL', name: 'Solana', network: 'Solana mainnet' },
  { ticker: 'XRP', name: 'XRP', network: 'XRP Ledger mainnet' },
];

export function InvestmentsView({
  token,
  holdings,
  markets,
  investments,
  settings,
  onRefreshDashboard,
  onGoDeposit,
}: InvestmentsViewProps) {
  const [selectedTicker, setSelectedTicker] = useState<AssetTicker>('BTC');
  const [principalInput, setPrincipalInput] = useState<string>(String(settings.minInvestmentUsd));
  const [durationMonths, setDurationMonths] = useState<number>(settings.minDurationMonths);
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const principalUsd = Number(principalInput) || 0;
  const principalValid =
    Number.isFinite(principalUsd) &&
    principalUsd >= settings.minInvestmentUsd &&
    principalUsd <= settings.maxInvestmentUsd;

  const durationValid =
    durationMonths >= settings.minDurationMonths && durationMonths <= settings.maxDurationMonths;

  const selectedQuote = markets.find((m) => m.ticker === selectedTicker);
  const selectedHolding = holdings.find((h) => h.ticker === selectedTicker);
  const spotPrice = selectedQuote?.priceUsd ?? null;
  const requiredAssetAmount =
    spotPrice && spotPrice > 0 && principalUsd > 0 ? principalUsd / spotPrice : null;

  const dailyFactor = 0.0005;
  const dailyRateLabel = '0.05% per day (0.0005 decimal factor)';

  const projection = useMemo(() => {
    const days = durationMonths * 30;
    const gross =
      settings.interestMethod === 'compound'
        ? principalUsd * (Math.pow(1 + dailyFactor, days) - 1)
        : principalUsd * dailyFactor * days;
    const fee = gross * (settings.investmentFeePercent / 100);
    const netReturn = Math.max(0, gross - fee);
    const total = principalUsd + netReturn;
    return {
      days,
      dailyEstimatedUsd: principalUsd * dailyFactor,
      netReturnUsd: netReturn,
      estimatedTotalUsd: total,
    };
  }, [principalUsd, durationMonths, dailyFactor, settings.interestMethod, settings.investmentFeePercent]);

  const hasSufficientRealAsset =
    requiredAssetAmount !== null &&
    (selectedHolding?.realAmount ?? 0) >= requiredAssetAmount;

  const handleSubmitInvestment = async () => {
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/investments', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          ticker: selectedTicker,
          principalUsd,
          durationMonths,
          acceptedTerms,
        }),
      });
      const data = (await res.json()) as { reference?: string; message?: string; error?: string };
      if (!res.ok) {
        setFeedback({ ok: false, text: data.error || 'Could not submit investment.' });
        return;
      }
      setFeedback({
        ok: true,
        text: `${data.message} Reference: ${data.reference}`,
      });
      setReviewOpen(false);
      setAcceptedTerms(false);
      await onRefreshDashboard();
    } finally {
      setSubmitting(false);
    }
  };

  const durationChoices = [1, 2, 3, 4, 5, 6].filter(
    (m) => m >= settings.minDurationMonths && m <= settings.maxDurationMonths,
  );

  return (
    <div className="space-y-8">
      <div className="border-b border-white/10 pb-5">
        <h2 className="font-display text-2xl sm:text-3xl font-bold text-white">
          Cryptocurrency Investments
        </h2>
        <p className="text-xs sm:text-sm text-[#9CA3AF] mt-1">
          Explore structured digital asset allocations across Bitcoin, Ethereum, Solana, and XRP (
          ${settings.minInvestmentUsd.toLocaleString('en-US')} – $
          {settings.maxInvestmentUsd.toLocaleString('en-US')} · 1 to 6 months).
        </p>
      </div>

      {/* Calculator & Allocation Form */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 rounded-xl border border-white/10 bg-[#101116] p-6 space-y-5">
          <div className="flex items-center gap-2">
            <Calculator className="w-4 h-4 text-[#D4AF37]" />
            <h3 className="text-base font-semibold text-white">
              Investment Allocation &amp; Projection Calculator
            </h3>
          </div>

          {/* Asset Selection (BTC, ETH, SOL, XRP ONLY) */}
          <div className="space-y-2">
            <label className="block text-xs font-medium text-[#9CA3AF]">
              1. Select Supported Cryptocurrency
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {INVESTMENT_ASSETS.map((a) => (
                <button
                  key={a.ticker}
                  type="button"
                  onClick={() => {
                    setSelectedTicker(a.ticker);
                    setReviewOpen(false);
                  }}
                  className={`p-3 rounded-xl border text-left flex items-center gap-2.5 transition-colors ${
                    selectedTicker === a.ticker
                      ? 'border-[#D4AF37] bg-[#19160C]'
                      : 'border-white/10 bg-[#0A0B0F] hover:border-white/25'
                  }`}
                >
                  <CryptoAssetIcon ticker={a.ticker} size={28} />
                  <div>
                    <span className="text-xs font-bold text-white block">{a.ticker}</span>
                    <span className="text-[11px] text-[#9CA3AF]">{a.name}</span>
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* Principal Amount ($1,500 – $20,000) */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <label className="font-medium text-[#9CA3AF]">
                2. Principal Amount (USD Equivalent)
              </label>
              <span className="text-[#9CA3AF] font-mono">
                Min ${settings.minInvestmentUsd.toLocaleString('en-US')} · Max $
                {settings.maxInvestmentUsd.toLocaleString('en-US')}
              </span>
            </div>
            <input
              type="number"
              min={settings.minInvestmentUsd}
              max={settings.maxInvestmentUsd}
              step="50"
              value={principalInput}
              onChange={(e) => {
                setPrincipalInput(e.target.value);
                setReviewOpen(false);
              }}
              className="w-full min-h-[44px] px-3.5 rounded-xl border border-white/15 bg-[#08090C] font-mono text-sm text-white focus-visible:outline-2 focus-visible:outline-[#D4AF37]"
            />
            <div className="flex flex-wrap gap-2">
              {[1500, 5000, 10000, 20000]
                .filter((v) => v >= settings.minInvestmentUsd && v <= settings.maxInvestmentUsd)
                .map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setPrincipalInput(String(preset))}
                    className="px-3 py-1 rounded-lg border border-white/15 bg-[#0A0B0F] hover:border-[#D4AF37]/50 text-xs font-mono text-[#F5E1A4]"
                  >
                    ${preset.toLocaleString('en-US')}
                  </button>
                ))}
            </div>
            {!principalValid && (
              <p className="text-xs text-rose-400">
                Enter an amount between ${settings.minInvestmentUsd.toLocaleString('en-US')} and $
                {settings.maxInvestmentUsd.toLocaleString('en-US')}.
              </p>
            )}
          </div>

          {/* Duration (1 – 6 Months) */}
          <div className="space-y-2">
            <label className="block text-xs font-medium text-[#9CA3AF]">
              3. Investment Duration (1 to 6 Months)
            </label>
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
              {durationChoices.map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => {
                    setDurationMonths(m);
                    setReviewOpen(false);
                  }}
                  className={`min-h-[40px] rounded-lg border text-xs font-semibold transition-colors ${
                    durationMonths === m
                      ? 'border-[#D4AF37] bg-[#D4AF37] text-[#070709]'
                      : 'border-white/15 bg-[#0A0B0F] text-white hover:border-white/30'
                  }`}
                >
                  {m} {m === 1 ? 'Month' : 'Months'}
                </button>
              ))}
            </div>
            <p className="rounded-lg border border-[#D4AF37]/25 bg-[#15130B] p-3 text-xs leading-relaxed text-[#F5E1A4]">
              Your {selectedTicker} investment is scheduled to be withdrawn after{' '}
              {durationMonths} {durationMonths === 1 ? 'month' : 'months'} (
              {projection.days} days).
            </p>
          </div>

          {/* Verified Real Asset Funding Check */}
          <div className="rounded-xl border border-white/10 bg-[#0A0B0F] p-4 space-y-1.5 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-[#9CA3AF]">Your Verified {selectedTicker} Balance</span>
              <span className="font-mono font-semibold text-white tabular-nums">
                {(selectedHolding?.realAmount ?? 0).toFixed(6)} {selectedTicker}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[#9CA3AF]">Required {selectedTicker} Principal</span>
              <span className="font-mono font-semibold text-[#F5E1A4] tabular-nums">
                {requiredAssetAmount !== null
                  ? `${requiredAssetAmount.toFixed(6)} ${selectedTicker} (@ $${spotPrice?.toLocaleString('en-US')})`
                  : 'Live spot price unavailable'}
              </span>
            </div>
            {!hasSufficientRealAsset && (
              <div className="pt-1 flex items-center justify-between gap-2 text-amber-300">
                <span>
                  Insufficient verified {selectedTicker} balance to fund this allocation.
                </span>
                <button
                  type="button"
                  onClick={onGoDeposit}
                  className="font-semibold text-[#D4AF37] hover:underline shrink-0"
                >
                  Deposit {selectedTicker} →
                </button>
              </div>
            )}
          </div>

          {!reviewOpen ? (
            <button
              type="button"
              disabled={!principalValid || !durationValid || !spotPrice}
              onClick={() => setReviewOpen(true)}
              className="w-full min-h-[46px] rounded-xl bg-[#D4AF37] hover:bg-[#E5C65C] disabled:opacity-45 text-[#070709] text-sm font-bold transition-colors"
            >
              Review Investment Terms &amp; Projection
            </button>
          ) : (
            <div className="rounded-xl border border-[#D4AF37]/40 bg-[#15130B] p-5 space-y-4">
              <p className="text-xs font-bold tracking-wide text-[#F5E1A4]">
                CONFIRM INVESTMENT ALLOCATION (PENDING CUSTODY ACTIVATION)
              </p>
              <div className="grid grid-cols-2 gap-2 text-xs text-[#D1D5DB]">
                <span>Asset:</span>
                <span className="font-semibold text-white">
                  {selectedTicker} ({requiredAssetAmount?.toFixed(6)} {selectedTicker})
                </span>
                <span>Principal:</span>
                <span className="font-mono text-white">${principalUsd.toFixed(2)}</span>
                <span>Duration:</span>
                <span className="text-white">
                  {durationMonths} month(s) ({projection.days} days)
                </span>
                <span>Illustrative Estimate:</span>
                <span className="font-mono text-amber-300">
                  +${projection.netReturnUsd.toFixed(2)} (Not Guaranteed)
                </span>
              </div>

              <label className="flex items-start gap-2.5 text-xs text-[#E5E7EB] cursor-pointer">
                <input
                  type="checkbox"
                  checked={acceptedTerms}
                  onChange={(e) => setAcceptedTerms(e.target.checked)}
                  className="mt-0.5 accent-[#D4AF37]"
                />
                <span>
                  I understand this allocation locks principal for {durationMonths} month(s),
                  projected returns are illustrative estimates (not guaranteed profits), digital
                  assets carry principal-loss risk, and the investment remains Pending until
                  custody allocation is confirmed.
                </span>
              </label>

              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={() => setReviewOpen(false)}
                  className="min-h-[42px] px-4 rounded-lg border border-white/15 text-xs text-white"
                >
                  Edit
                </button>
                <button
                  type="button"
                  disabled={submitting || !acceptedTerms || !hasSufficientRealAsset}
                  onClick={() => void handleSubmitInvestment()}
                  className="flex-1 min-h-[42px] px-5 rounded-lg bg-[#D4AF37] hover:bg-[#E5C65C] disabled:opacity-45 text-[#070709] text-xs font-bold"
                >
                  {submitting ? 'Allocating Principal...' : 'Confirm & Submit Allocation'}
                </button>
              </div>
            </div>
          )}

          {feedback && (
            <p className={`text-xs ${feedback.ok ? 'text-emerald-400' : 'text-rose-400'}`}>
              {feedback.text}
            </p>
          )}
        </div>

        {/* Right Column: Live Projection Breakdown & Transparency Disclosures */}
        <div className="lg:col-span-5 space-y-5">
          <div className="rounded-xl border border-[#D4AF37]/30 bg-[#101116] p-6 space-y-4 cci-card-glow">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-white">Illustrative Outcome Preview</h3>
              <span className="text-[11px] text-amber-300 font-semibold">Estimate Only</span>
            </div>

            <div className="space-y-2.5 text-xs">
              <div className="flex justify-between py-1.5 border-b border-white/10">
                <span className="text-[#9CA3AF]">Principal</span>
                <span className="font-mono font-semibold text-white tabular-nums">
                  ${principalUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-white/10">
                <span className="text-[#9CA3AF]">Selected Asset</span>
                <span className="font-semibold text-white">{selectedTicker}</span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-white/10">
                <span className="text-[#9CA3AF]">Duration &amp; Days</span>
                <span className="font-mono text-white tabular-nums">
                  {durationMonths} mo ({projection.days} days)
                </span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-white/10">
                <span className="text-[#9CA3AF]">Configured Daily Rate</span>
                <span className="font-mono text-[#F5E1A4] text-right">{dailyRateLabel}</span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-white/10">
                <span className="text-[#9CA3AF]">Calculation Method</span>
                <span className="text-white capitalize">
                  {settings.interestMethod} Interest ({settings.investmentFeePercent}% fee)
                </span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-white/10">
                <span className="text-[#9CA3AF]">Illustrative Daily Est.</span>
                <span className="font-mono text-white tabular-nums">
                  ${projection.dailyEstimatedUsd.toFixed(2)} / day
                </span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-white/10">
                <span className="text-[#9CA3AF]">Estimated Period Return</span>
                <span className="font-mono font-bold text-amber-300 tabular-nums">
                  +${projection.netReturnUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </span>
              </div>
              <div className="flex justify-between pt-2">
                <span className="text-white font-semibold">Estimated Total at Maturity</span>
                <span className="font-mono text-lg font-bold text-[#F5E1A4] tabular-nums">
                  ${projection.estimatedTotalUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </span>
              </div>
            </div>

            <div className="rounded-lg border border-white/10 bg-[#08090C] p-3 text-[11px] text-[#9CA3AF] leading-relaxed flex gap-2">
              <Info className="w-4 h-4 text-[#D4AF37] shrink-0 mt-0.5" />
              <span>
                Formula:{' '}
                {settings.interestMethod === 'simple'
                  ? `Principal × ${dailyFactor} × ${projection.days} days`
                  : `Principal × ((1 + ${dailyFactor})^${projection.days} − 1)`}
                . Figures are mathematical illustrations only and never constitute guaranteed
                returns. Projected earnings are never added to your withdrawable balance unless
                independently earned and verified.
              </span>
            </div>
          </div>

          <div className="rounded-xl border border-amber-500/30 bg-[#15120A] p-5 space-y-2 text-xs">
            <div className="flex items-center gap-2 text-amber-300 font-semibold">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>Risk, Custody &amp; Regulatory Disclosures</span>
            </div>
            <p className="text-[#D1D5DB] leading-relaxed">
              Cryptocurrency markets carry volatility and principal-loss risk. Lock-up periods (1–6
              months) restrict early liquidity. Returns depend on verified custody/strategy
              performance and applicable legal authorizations in your jurisdiction.
            </p>
          </div>
        </div>
      </div>

      {/* Investment Records Table */}
      <section className="rounded-xl border border-white/10 bg-[#101116] overflow-x-auto">
        <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between">
          <h3 className="text-base font-semibold text-white">Your Investment Positions</h3>
          <span className="text-xs text-[#9CA3AF] font-mono tabular-nums">
            {investments.length} total positions
          </span>
        </div>

        {investments.length === 0 ? (
          <div className="p-8 text-center space-y-2">
            <p className="text-sm font-semibold text-white">No investment positions yet</p>
            <p className="text-xs text-[#9CA3AF] max-w-md mx-auto">
              Use the projection calculator above to allocate verified BTC, ETH, SOL, or XRP
              principal ($1,500 – $20,000).
            </p>
          </div>
        ) : (
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-white/10 bg-[#0B0C10] text-[#9CA3AF]">
                <th className="py-3 px-4">Reference</th>
                <th className="py-3 px-4">Asset</th>
                <th className="py-3 px-4 text-right">Principal</th>
                <th className="py-3 px-4">Duration &amp; Dates</th>
                <th className="py-3 px-4 text-right">Estimated Return</th>
                <th className="py-3 px-4 text-right">Realised Earnings</th>
                <th className="py-3 px-4">Status &amp; Terms</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/10">
              {investments.map((inv) => (
                <tr key={inv.id} className="hover:bg-white/[0.02]">
                  <td className="py-3 px-4 font-mono text-[#F5E1A4] whitespace-nowrap">
                    {inv.reference}
                  </td>
                  <td className="py-3 px-4">
                    <div className="flex items-center gap-2.5">
                      <CryptoAssetIcon ticker={inv.ticker} size={24} />
                      <div>
                        <span className="font-semibold text-white block">{inv.ticker}</span>
                        <span className="text-[11px] font-mono text-[#9CA3AF]">
                          {inv.assetAmount.toFixed(6)} {inv.ticker}
                        </span>
                      </div>
                    </div>
                  </td>
                  <td className="py-3 px-4 text-right font-mono text-white tabular-nums">
                    ${inv.principalUsd.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                  </td>
                  <td className="py-3 px-4 text-[#D1D5DB]">
                    <span className="block font-medium text-white">
                      {inv.durationMonths} mo ({inv.durationDays}d)
                    </span>
                    <span className="text-[11px] font-mono text-[#9CA3AF]">
                      {new Date(inv.startDate).toLocaleDateString()} →{' '}
                      {new Date(inv.maturityDate).toLocaleDateString()}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-right font-mono text-amber-300 tabular-nums">
                    +${inv.estimatedReturnUsd.toFixed(2)}
                    <span className="block text-[10px] text-[#9CA3AF]">Est. (Not guaranteed)</span>
                  </td>
                  <td className="py-3 px-4 text-right font-mono text-emerald-400 tabular-nums">
                    ${inv.realisedEarningsUsd.toFixed(2)}
                  </td>
                  <td className="py-3 px-4 max-w-xs">
                    <span
                      className={`inline-flex items-center gap-1 font-semibold ${
                        inv.status === 'Active'
                          ? 'text-emerald-400'
                          : inv.status === 'Matured'
                            ? 'text-[#F5E1A4]'
                            : inv.status === 'Cancelled'
                              ? 'text-rose-400'
                              : 'text-amber-300'
                      }`}
                    >
                      {inv.status === 'Active' ? (
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      ) : (
                        <Clock className="w-3.5 h-3.5" />
                      )}
                      {inv.status}
                    </span>
                    <p className="text-[11px] text-[#9CA3AF] mt-0.5 line-clamp-2">
                      {inv.withdrawalTerms}
                    </p>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
