import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Check, Copy, ExternalLink, Loader2, ShieldCheck } from 'lucide-react';
import type { WalletConfig } from '../../shared/types';
import { CryptoAssetIcon } from './CryptoIcons';

interface QrCodeCardProps {
  wallet: WalletConfig;
  latestDepositStatus?: string;
  onRegisterIntent?: (params: {
    ticker: string;
    intendedAmount?: number;
    intendedTier: 0 | 1 | 2 | 3;
  }) => Promise<{ id: string; reference: string } | null>;
  onVerifyDepositHash: (
    ticker: string,
    txHash: string,
    options?: {
      depositRequestId?: string;
      intendedTier?: 0 | 1 | 2 | 3;
    },
  ) => Promise<{
    verified: boolean;
    message: string;
  }>;
  xrpTagLiveNote?: string | null;
}

export function QrCodeCard({
  wallet,
  latestDepositStatus,
  onRegisterIntent,
  onVerifyDepositHash,
  xrpTagLiveNote,
}: QrCodeCardProps) {
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copied, setCopied] = useState(false);
  const [txHashInput, setTxHashInput] = useState('');
  const [intendedAmountInput, setIntendedAmountInput] = useState('');
  const [intendedTier, setIntendedTier] = useState<0 | 1 | 2 | 3>(0);
  const [activeIntent, setActiveIntent] = useState<{ id: string; reference: string } | null>(null);
  const [registeringIntent, setRegisteringIntent] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [verifyFeedback, setVerifyFeedback] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(wallet.address, {
      width: 240,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#090A0D',
        light: '#FFFFFF',
      },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });

    return () => {
      active = false;
    };
  }, [wallet.address]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(wallet.address);
      setCopied(true);
      setTimeout(() => setCopied(false), 2400);
    } catch {
      const el = document.createElement('textarea');
      el.value = wallet.address;
      document.body.appendChild(el);
      el.select();
      document.execCommand('copy');
      document.body.removeChild(el);
      setCopied(true);
      setTimeout(() => setCopied(false), 2400);
    }
  };

  const handleRegisterIntentClick = async () => {
    if (!onRegisterIntent) return;
    setRegisteringIntent(true);
    setVerifyFeedback(null);
    try {
      const parsedAmt = Number(intendedAmountInput);
      const created = await onRegisterIntent({
        ticker: wallet.ticker,
        intendedAmount: Number.isFinite(parsedAmt) && parsedAmt > 0 ? parsedAmt : undefined,
        intendedTier,
      });
      if (created) {
        setActiveIntent(created);
        setVerifyFeedback({
          ok: true,
          text: `Deposit Reference ${created.reference} bound to your User ID. Submit your tx hash below once sent.`,
        });
      }
    } finally {
      setRegisteringIntent(false);
    }
  };

  const handleVerifySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!txHashInput.trim()) return;
    setVerifying(true);
    setVerifyFeedback(null);
    try {
      const res = await onVerifyDepositHash(wallet.ticker, txHashInput.trim(), {
        depositRequestId: activeIntent?.id,
        intendedTier,
      });
      setVerifyFeedback({ ok: res.verified, text: res.message });
      if (res.verified) {
        setTxHashInput('');
        setActiveIntent(null);
      }
    } catch (err) {
      setVerifyFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'Verification check failed.',
      });
    } finally {
      setVerifying(false);
    }
  };

  return (
    <article className="rounded-xl border border-[#D4AF37]/25 bg-[#101116] p-6 flex flex-col justify-between gap-5 cci-card-glow">
      {/* 1. Official cryptocurrency logo, 2. Name & ticker, 3. Network name */}
      <div className="flex items-start justify-between gap-4 border-b border-white/10 pb-4">
        <div className="flex items-center gap-3.5">
          <CryptoAssetIcon ticker={wallet.ticker} size={42} />
          <div>
            <h3 className="text-lg font-semibold text-white tracking-tight">
              {wallet.name} ({wallet.ticker})
            </h3>
            <p className="text-xs text-[#C7CDD8] mt-0.5">{wallet.network}</p>
          </div>
        </div>
        <div className="text-right text-xs text-[#D4AF37] font-medium">
          <span className="block">{wallet.minConfirmations} confirmations</span>
          <span className="text-[#9CA3AF]">
            {wallet.addressValidated ? 'Validated vault' : 'Pending validation'}
          </span>
        </div>
      </div>

      {/* 4. Prominent Centered QR Code */}
      <div className="flex flex-col items-center justify-center py-2">
        <div className="p-3.5 rounded-xl bg-white border-2 border-[#D4AF37]/60 shadow-[0_0_32px_rgba(212,175,55,0.14)]">
          {qrDataUrl ? (
            <img
              src={qrDataUrl}
              alt={`${wallet.name} (${wallet.ticker}) deposit QR code for ${wallet.address}`}
              className="w-44 h-44 sm:w-48 sm:h-48 block"
            />
          ) : (
            <div className="w-44 h-44 sm:w-48 sm:h-48 flex items-center justify-center text-xs text-neutral-700">
              Generating QR...
            </div>
          )}
        </div>
      </div>

      {/* 5. Complete Wallet Address Directly Underneath */}
      <div className="space-y-2.5">
        <p className="text-xs font-medium text-[#9CA3AF] text-center">
          Official {wallet.ticker} Deposit Address ({wallet.network})
        </p>
        <div className="rounded-lg border border-white/10 bg-[#08090C] px-3.5 py-2.5 text-center">
          <code className="font-mono text-xs sm:text-[13px] text-[#F5E1A4] break-all select-all leading-relaxed">
            {wallet.address}
          </code>
        </div>

        {/* 6. COPY ADDRESS button */}
        <button
          type="button"
          onClick={handleCopy}
          className="w-full min-h-[42px] px-4 py-2 rounded-lg bg-[#D4AF37] hover:bg-[#E2C04D] text-[#070709] font-semibold text-sm flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
        >
          {copied ? (
            <>
              <Check className="w-4 h-4" />
              Address Copied to Clipboard
            </>
          ) : (
            <>
              <Copy className="w-4 h-4" />
              COPY ADDRESS
            </>
          )}
        </button>
      </div>

      {/* XRP Destination Tag Check */}
      {wallet.ticker === 'XRP' && (
        <div className="rounded-lg border border-[#D4AF37]/30 bg-[#15130D] px-3.5 py-2.5 text-xs text-[#F5E1A4] space-y-1">
          <div className="flex items-center gap-1.5 font-semibold text-[#D4AF37]">
            <ShieldCheck className="w-4 h-4 shrink-0" />
            <span>Destination Tag Verification</span>
          </div>
          <p className="text-[#D1D5DB] leading-relaxed">
            {wallet.destinationTagRequired && wallet.destinationTag
              ? `Verified Destination Tag Required: ${wallet.destinationTag}`
              : xrpTagLiveNote || wallet.destinationTagNote}
          </p>
        </div>
      )}

      {/* 7. Deposit Instructions */}
      <div className="space-y-1.5 text-xs text-[#B5BCC9] border-t border-white/10 pt-3.5">
        <p className="font-semibold text-white">Deposit Instructions</p>
        <ul className="space-y-1 list-disc list-inside leading-relaxed">
          {wallet.depositInstructions.map((line, i) => (
            <li key={i}>{line}</li>
          ))}
        </ul>
      </div>

      {/* Deposit Attribution & Intent Registration */}
      {onRegisterIntent && (
        <div className="border-t border-white/10 pt-3.5 space-y-2.5 text-xs">
          <p className="font-semibold text-[#F5E1A4]">
            Deposit Attribution &amp; Qualification Selection (Optional)
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div>
              <label className="block text-[11px] text-[#9CA3AF] mb-1">Intended Tier</label>
              <select
                value={intendedTier}
                onChange={(e) => setIntendedTier(Number(e.target.value) as 0 | 1 | 2 | 3)}
                className="w-full min-h-[36px] px-2 rounded-lg border border-white/15 bg-[#08090C] text-xs text-white"
              >
                <option value={0}>General Deposit</option>
                <option value={1}>Tier 1 ($5,000)</option>
                <option value={2}>Tier 2 ($30,000)</option>
                <option value={3}>Tier 3 ($50,000)</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] text-[#9CA3AF] mb-1">
                Est. Amount ({wallet.ticker})
              </label>
              <input
                type="number"
                step="any"
                min="0"
                value={intendedAmountInput}
                onChange={(e) => setIntendedAmountInput(e.target.value)}
                placeholder="Optional"
                className="w-full min-h-[36px] px-2 rounded-lg border border-white/15 bg-[#08090C] font-mono text-xs text-white"
              />
            </div>
          </div>
          <div className="flex items-center justify-between gap-2">
            {activeIntent ? (
              <span className="text-[11px] font-mono text-emerald-400">
                Active Ref: {activeIntent.reference}
              </span>
            ) : (
              <span className="text-[11px] text-[#9CA3AF]">
                Bind transfer intent to your CCI ID
              </span>
            )}
            <button
              type="button"
              disabled={registeringIntent}
              onClick={() => void handleRegisterIntentClick()}
              className="min-h-[34px] px-3 rounded-lg border border-[#D4AF37]/45 text-[#F5E1A4] hover:bg-[#D4AF37]/10 text-[11px] font-semibold"
            >
              {registeringIntent ? 'Registering...' : 'Register Deposit Ref'}
            </button>
          </div>
        </div>
      )}

      {/* 8. Transaction Status & Hash Verification */}
      <div className="border-t border-white/10 pt-3.5 space-y-2.5">
        <div className="flex items-center justify-between text-xs">
          <span className="text-[#9CA3AF]">Transaction Status</span>
          <span className="font-medium text-[#F5E1A4]">
            {latestDepositStatus || 'Ready · Monitoring incoming hash submissions'}
          </span>
        </div>

        <form onSubmit={handleVerifySubmit} className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            value={txHashInput}
            onChange={(e) => setTxHashInput(e.target.value)}
            placeholder={`Paste ${wallet.ticker} tx hash to verify on-chain`}
            aria-label={`Verify ${wallet.ticker} transaction hash`}
            className="flex-1 min-h-[40px] px-3 py-1.5 rounded-lg border border-white/15 bg-[#08090C] text-xs font-mono text-white placeholder:text-[#6B7280] focus-visible:outline-2 focus-visible:outline-[#D4AF37]"
          />
          <button
            type="submit"
            disabled={verifying || !txHashInput.trim()}
            className="min-h-[40px] px-3.5 py-1.5 rounded-lg border border-[#D4AF37]/50 text-[#F5E1A4] hover:bg-[#D4AF37]/10 disabled:opacity-45 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
          >
            {verifying ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <ExternalLink className="w-3.5 h-3.5" />
            )}
            Verify Deposit
          </button>
        </form>

        {verifyFeedback && (
          <p
            className={`text-xs leading-relaxed ${
              verifyFeedback.ok ? 'text-emerald-400' : 'text-amber-300'
            }`}
          >
            {verifyFeedback.text}
          </p>
        )}
      </div>
    </article>
  );
}
