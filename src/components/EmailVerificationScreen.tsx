import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Headphones,
  Loader2,
  Mail,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import type { EmailVerificationChallengeInfo } from '../../shared/types';

interface EmailVerificationScreenProps {
  challenge: EmailVerificationChallengeInfo;
  onVerified: (token: string) => void;
  onChallengeUpdated: (next: EmailVerificationChallengeInfo) => void;
  onCancel: () => void;
  onOpenRecoverySupport: () => void;
}

function formatSeconds(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

function getFlowHeadline(flowType: EmailVerificationChallengeInfo['flowType']): string {
  switch (flowType) {
    case 'register':
      return 'New Account Email Verification';
    case 'google_register':
      return 'Google Registration Email Verification';
    case 'google_login':
      return 'Google Sign-In Email Verification';
    case 'apple_register':
      return 'Apple Registration Email Verification';
    case 'apple_login':
      return 'Apple Sign-In Email Verification';
    case 'login':
    default:
      return 'Account Login Verification';
  }
}

export function EmailVerificationScreen({
  challenge,
  onVerified,
  onChallengeUpdated,
  onCancel,
  onOpenRecoverySupport,
}: EmailVerificationScreenProps) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [resending, setResending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resendMessage, setResendMessage] = useState<string | null>(null);
  const [verifiedSuccess, setVerifiedSuccess] = useState(false);
  const [attemptsLeft, setAttemptsLeft] = useState<number>(challenge.attemptsRemaining);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    setAttemptsLeft(challenge.attemptsRemaining);
    setCode('');
    setError(null);
  }, [challenge.challengeToken, challenge.attemptsRemaining]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const expirySec = Math.max(
    0,
    Math.ceil((new Date(challenge.expiresAt).getTime() - nowMs) / 1000),
  );
  const resendCooldownSec = Math.max(
    0,
    Math.ceil((new Date(challenge.resendAvailableAt).getTime() - nowMs) / 1000),
  );
  const isExpired = expirySec <= 0;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || verifiedSuccess) return;
    const cleaned = code.replace(/\D/g, '').slice(0, 6);
    if (cleaned.length !== 6) {
      setError('Enter the complete 6-digit verification code sent to your email.');
      return;
    }

    setBusy(true);
    setError(null);
    setResendMessage(null);
    try {
      const res = await fetch('/api/auth/verify-code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          challengeToken: challenge.challengeToken,
          code: cleaned,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        token?: string;
        attemptsRemaining?: number;
        expired?: boolean;
        alreadyUsed?: boolean;
        locked?: boolean;
        error?: string;
      };

      if (typeof data.attemptsRemaining === 'number') {
        setAttemptsLeft(data.attemptsRemaining);
      }

      if (!res.ok || !data.token) {
        setError(data.error || 'Verification code could not be validated.');
        return;
      }

      setVerifiedSuccess(true);
      const issuedToken = data.token;
      window.setTimeout(() => {
        onVerified(issuedToken);
      }, 650);
    } catch {
      setError('Network error while verifying your email code. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const handleResend = async () => {
    if (resending || resendCooldownSec > 0 || verifiedSuccess) return;
    setResending(true);
    setError(null);
    setResendMessage(null);
    try {
      const res = await fetch('/api/auth/verify-code/resend', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          challengeToken: challenge.challengeToken,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        verificationChallenge?: EmailVerificationChallengeInfo;
        error?: string;
      };

      if (!res.ok || !data.verificationChallenge) {
        setError(data.error || 'Could not resend verification code.');
        return;
      }

      onChallengeUpdated(data.verificationChallenge);
      setCode('');
      setAttemptsLeft(data.verificationChallenge.attemptsRemaining);
      if (data.verificationChallenge.emailSent) {
        setResendMessage(
          `A fresh 6-digit code was accepted for delivery to ${data.verificationChallenge.maskedEmail}${data.verificationChallenge.providerMessageId ? ` (Message ID: ${data.verificationChallenge.providerMessageId})` : ''}. Valid for 5 minutes.`,
        );
      } else {
        setError(
          data.verificationChallenge.deliveryError ||
            'A new code could not be emailed because no transactional email provider is configured on the server.',
        );
      }
    } catch {
      setError('Network error requesting a new verification code.');
    } finally {
      setResending(false);
    }
  };

  if (verifiedSuccess) {
    return (
      <div className="max-w-md mx-auto w-full py-10 text-center space-y-4">
        <div className="w-16 h-16 mx-auto rounded-full bg-emerald-500/20 border border-emerald-400/50 flex items-center justify-center">
          <CheckCircle2 className="w-9 h-9 text-emerald-400" />
        </div>
        <h2 className="font-display text-2xl font-bold text-white">Email Verified</h2>
        <p className="text-xs text-[#C7CDD8]">
          Your 6-digit verification code was accepted. Opening your Crypto Cloud Investments vault...
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5 max-w-md mx-auto w-full">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onCancel}
          className="text-xs text-[#9CA3AF] hover:text-white inline-flex items-center gap-1"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Back
        </button>
        <span className="text-[11px] font-semibold tracking-wider uppercase text-[#D4AF37]">
          {challenge.providerLabel || getFlowHeadline(challenge.flowType)}
        </span>
      </div>

      <div className="space-y-1.5">
        <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#F5E1A4]">
          <ShieldCheck className="w-4 h-4 text-[#D4AF37]" />
          <span>{getFlowHeadline(challenge.flowType)}</span>
        </div>
        <h2 className="font-display text-3xl font-bold tracking-wide text-white">
          VERIFY YOUR EMAIL
        </h2>
        <p className="text-xs text-[#C7CDD8] leading-relaxed">
          Enter the single-use 6-digit verification code sent to{' '}
          <strong className="font-mono text-[#F5E1A4]">{challenge.maskedEmail}</strong>. Each code
          is valid for <strong>5 minutes</strong> and expires once used.
        </p>
      </div>

      {/* Honest Email Delivery Status Notice */}
      {challenge.emailSent ? (
        <div className="rounded-xl border border-emerald-500/35 bg-emerald-950/25 px-3.5 py-2.5 text-xs text-emerald-200 flex items-start gap-2.5">
          <Mail className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-semibold text-emerald-100">
              Verification email accepted for delivery
              {challenge.providerName && challenge.providerName !== 'none'
                ? ` via ${challenge.providerName.toUpperCase()}`
                : ''}
            </p>
            <p>
              Sent from <strong>Crypto Cloud Investments</strong> to{' '}
              <strong className="font-mono">{challenge.maskedEmail}</strong>. Check your inbox and
              spam/junk folder.
            </p>
            {challenge.providerMessageId && (
              <p className="text-[11px] font-mono text-emerald-300/90 break-all">
                Delivery Ref: {challenge.providerMessageId}
              </p>
            )}
          </div>
        </div>
      ) : (
        <div
          role="alert"
          className="rounded-xl border border-rose-500/45 bg-rose-950/30 px-3.5 py-2.5 text-xs text-rose-200 flex items-start gap-2.5"
        >
          <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-semibold text-rose-100">
              {challenge.deliveryStatus === 'not_configured'
                ? 'Verification Email Could Not Be Sent — Email Service Not Configured'
                : 'Verification Email Delivery Failed'}
            </p>
            <p className="text-[11px] leading-relaxed">
              {challenge.deliveryError ||
                'The server could not dispatch the verification email to your inbox. Please ask the administrator to configure the transactional email provider or contact Customer Care.'}
            </p>
          </div>
        </div>
      )}

      {/* Expiry & Remaining Attempts Bar */}
      <div className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-[#0A0B0F] px-3.5 py-2.5 text-xs">
        <span className="inline-flex items-center gap-1.5 text-[#D1D5DB]">
          <Clock className={`w-3.5 h-3.5 ${isExpired ? 'text-rose-400' : 'text-[#D4AF37]'}`} />
          <span>{isExpired ? 'Code status:' : 'Code expires in:'}</span>
          <strong
            className={`font-mono tabular-nums ${
              isExpired ? 'text-rose-400' : expirySec <= 60 ? 'text-amber-300' : 'text-[#F5E1A4]'
            }`}
          >
            {isExpired ? 'EXPIRED' : formatSeconds(expirySec)}
          </strong>
        </span>
        <span className="text-[11px] text-[#9CA3AF] font-mono">
          Attempts left: <strong className="text-white">{attemptsLeft}</strong>
        </span>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label
            htmlFor="cci-email-verify-code"
            className="block text-xs font-medium text-[#D1D5DB] mb-1.5"
          >
            6-Digit Email Verification Code
          </label>
          <input
            id="cci-email-verify-code"
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            required
            autoFocus
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
            placeholder="000000"
            className="w-full min-h-[52px] px-4 rounded-xl border border-[#D4AF37]/45 bg-[#08090C] font-mono text-2xl font-bold tracking-[0.45em] text-center text-[#F5E1A4] placeholder:text-[#4B5563] focus-visible:outline-2 focus-visible:outline-[#D4AF37]"
          />
        </div>

        <button
          type="submit"
          disabled={busy || code.length !== 6}
          className="w-full min-h-[48px] px-5 rounded-xl bg-[#D4AF37] hover:bg-[#E5C65C] disabled:opacity-45 text-[#070709] font-bold text-sm tracking-wide inline-flex items-center justify-center gap-2 transition-colors"
        >
          {busy ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              Verifying Code...
            </>
          ) : (
            'VERIFY CODE'
          )}
        </button>

        <button
          type="button"
          disabled={resending || resendCooldownSec > 0}
          onClick={() => void handleResend()}
          className="w-full min-h-[44px] px-4 rounded-xl border border-white/15 bg-[#12141C] hover:border-[#D4AF37]/50 disabled:opacity-50 text-xs font-semibold text-[#F5E1A4] inline-flex items-center justify-center gap-2 transition-colors"
        >
          {resending ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              Sending Fresh Code...
            </>
          ) : resendCooldownSec > 0 ? (
            <>
              <RefreshCw className="w-3.5 h-3.5" />
              RESEND CODE ({resendCooldownSec}s)
            </>
          ) : (
            <>
              <RefreshCw className="w-3.5 h-3.5" />
              RESEND CODE
            </>
          )}
        </button>
      </form>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-rose-500/45 bg-rose-950/35 px-4 py-3 text-xs text-rose-200 flex items-start gap-2.5"
        >
          <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {resendMessage && (
        <div className="rounded-xl border border-[#D4AF37]/40 bg-[#17140A] px-4 py-3 text-xs text-[#F5E1A4]">
          {resendMessage}
        </div>
      )}

      <div className="border-t border-white/10 pt-3 text-center space-y-1.5">
        <p className="text-[11px] text-[#9CA3AF]">
          Lost access to this email address or did not receive your code?
        </p>
        <button
          type="button"
          onClick={onOpenRecoverySupport}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#D4AF37] hover:underline"
        >
          <Headphones className="w-3.5 h-3.5" />
          Contact Customer Care — Account Recovery Ticket →
        </button>
      </div>
    </div>
  );
}
