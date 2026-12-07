import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  Bell,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Headphones,
  HelpCircle,
  KeyRound,
  Link2,
  Loader2,
  LogOut,
  Mail,
  ShieldCheck,
  Smartphone,
  Unlink,
} from 'lucide-react';
import type {
  LoginHistoryEntry,
  NotificationItem,
  SessionInfo,
  UserAccount,
} from '../../shared/types';
import {
  signInWithFirebaseGooglePopup,
  type FirebaseClientConfig,
} from '../lib/firebaseAuth';
import { AppleOfficialLogo, GoogleOfficialLogo } from './CryptoIcons';

interface ProfileSecurityViewProps {
  user: UserAccount;
  token: string;
  notifications: NotificationItem[];
  loginHistory: LoginHistoryEntry[];
  sessions: SessionInfo[];
  onRefreshDashboard: () => Promise<void>;
  onLogout: () => void;
  onOpenSupport?: () => void;
}

export function ProfileSecurityView({
  user,
  token,
  notifications,
  loginHistory,
  sessions,
  onRefreshDashboard,
  onLogout,
  onOpenSupport,
}: ProfileSecurityViewProps) {
  const [verifyCode, setVerifyCode] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [copiedId, setCopiedId] = useState(false);

  // TOTP 2FA state
  const [totpSetup, setTotpSetup] = useState<{ secret: string; qrUrl: string } | null>(null);
  const [totpVerifyInput, setTotpVerifyInput] = useState('');

  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [custodyImgFailed, setCustodyImgFailed] = useState(false);
  const [linkingProvider, setLinkingProvider] = useState<'google' | 'apple' | null>(null);
  const [unlinkingProvider, setUnlinkingProvider] = useState<'google' | 'apple' | null>(null);
  const [linkFallbackUrl, setLinkFallbackUrl] = useState<{
    provider: 'Google' | 'Apple';
    url: string;
  } | null>(null);
  const [providerCapabilities, setProviderCapabilities] = useState<{
    directGoogleOAuthConfigured?: boolean;
    firebaseGoogleConfigured?: boolean;
    firebaseConfig?: FirebaseClientConfig | null;
    officialContactEmail?: string;
  } | null>(null);
  const [copiedSupportEmail, setCopiedSupportEmail] = useState(false);
  const [reportingLoginId, setReportingLoginId] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/auth/providers')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d) setProviderCapabilities(d);
      })
      .catch(() => {});
  }, []);

  const handleCopyUserId = async () => {
    try {
      await navigator.clipboard.writeText(user.accountCode);
    } catch {
      const el = document.createElement('textarea');
      el.value = user.accountCode;
      document.body.appendChild(el);
      el.select();
      document.execCommand('copy');
      document.body.removeChild(el);
    }
    setCopiedId(true);
    setTimeout(() => setCopiedId(false), 2400);
  };

  const authHeaders = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  };

  const handleRequestEmailCode = async () => {
    setFeedback(null);
    const res = await fetch('/api/auth/verify-email/request', {
      method: 'POST',
      headers: authHeaders,
    });
    const data = (await res.json()) as {
      ok?: boolean;
      emailDispatched?: boolean;
      message?: string;
      error?: string;
    };
    if (!res.ok || !data.emailDispatched) {
      setFeedback({
        ok: false,
        text: data.error || data.message || 'Verification code could not be sent to your email address.',
      });
      return;
    }
    setFeedback({
      ok: true,
      text: data.message || 'Verification code sent to your registered email address.',
    });
    await onRefreshDashboard();
  };

  const handleConfirmEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const res = await fetch('/api/auth/verify-email/confirm', {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ code: verifyCode }),
    });
    const data = (await res.json()) as { error?: string };
    if (!res.ok) {
      setFeedback({ ok: false, text: data.error || 'Verification failed.' });
      return;
    }
    setVerifyCode('');
    setFeedback({ ok: true, text: 'Email verified successfully.' });
    await onRefreshDashboard();
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const res = await fetch('/api/auth/change-password', {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ currentPassword, newPassword }),
    });
    const data = (await res.json()) as { error?: string };
    if (!res.ok) {
      setFeedback({ ok: false, text: data.error || 'Could not update password.' });
      return;
    }
    setCurrentPassword('');
    setNewPassword('');
    setFeedback({ ok: true, text: 'Password updated successfully.' });
    await onRefreshDashboard();
  };

  const handleStartTotp = async () => {
    setFeedback(null);
    const res = await fetch('/api/security/totp/setup', {
      method: 'POST',
      headers: authHeaders,
    });
    const data = (await res.json()) as { secret: string; otpauthUri: string };
    const qrUrl = await QRCode.toDataURL(data.otpauthUri, { width: 180, margin: 2 });
    setTotpSetup({ secret: data.secret, qrUrl });
  };

  const handleEnableTotp = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const res = await fetch('/api/security/totp/enable', {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ code: totpVerifyInput }),
    });
    const data = (await res.json()) as { error?: string };
    if (!res.ok) {
      setFeedback({ ok: false, text: data.error || 'Invalid 2FA code.' });
      return;
    }
    setTotpSetup(null);
    setTotpVerifyInput('');
    setFeedback({ ok: true, text: 'Two-Factor Authentication enabled.' });
    await onRefreshDashboard();
  };

  const handleDisableTotp = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const res = await fetch('/api/security/totp/disable', {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ code: totpVerifyInput }),
    });
    const data = (await res.json()) as { error?: string };
    if (!res.ok) {
      setFeedback({ ok: false, text: data.error || 'Invalid 2FA code.' });
      return;
    }
    setTotpVerifyInput('');
    setFeedback({ ok: true, text: 'Two-Factor Authentication disabled.' });
    await onRefreshDashboard();
  };

  const handleRevokeSession = async (id: string) => {
    await fetch(`/api/security/sessions/${id}/revoke`, {
      method: 'POST',
      headers: authHeaders,
    });
    await onRefreshDashboard();
  };

  const handleReportSuspiciousLogin = async (loginId: string) => {
    setReportingLoginId(loginId);
    setFeedback(null);
    try {
      const res = await fetch(`/api/security/login-history/${encodeURIComponent(loginId)}/report-suspicious`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          revokeOtherSessions: true,
          note: 'Reported as an unrecognised sign-in from Profile & Security.',
        }),
      });
      const json = (await res.json()) as { message?: string; error?: string };
      if (!res.ok) {
        setFeedback({ ok: false, text: json.error || 'Could not report unrecognised sign-in.' });
        return;
      }
      setFeedback({
        ok: true,
        text: json.message || 'Unrecognised sign-in reported to CCI Security Desk.',
      });
      await onRefreshDashboard();
    } finally {
      setReportingLoginId(null);
    }
  };

  const handleMarkNotificationsRead = async () => {
    await fetch('/api/notifications/read-all', {
      method: 'POST',
      headers: authHeaders,
    });
    await onRefreshDashboard();
  };

  const handleLinkProvider = async (provider: 'google' | 'apple') => {
    setFeedback(null);
    setLinkFallbackUrl(null);
    setLinkingProvider(provider);
    const label = provider === 'google' ? 'Google' : 'Apple';
    try {
      if (
        provider === 'google' &&
        providerCapabilities?.firebaseGoogleConfigured &&
        providerCapabilities.firebaseConfig &&
        !providerCapabilities.directGoogleOAuthConfigured
      ) {
        const popupRes = await signInWithFirebaseGooglePopup(providerCapabilities.firebaseConfig);
        if (popupRes.status === 'cancelled') {
          setFeedback({ ok: false, text: popupRes.message });
          setLinkingProvider(null);
          return;
        }
        if (popupRes.status !== 'success') {
          setFeedback({ ok: false, text: popupRes.message });
          setLinkingProvider(null);
          return;
        }
        const linkRes = await fetch('/api/auth/link/firebase-google', {
          method: 'POST',
          headers: authHeaders,
          body: JSON.stringify({ idToken: popupRes.idToken }),
        });
        const linkData = (await linkRes.json()) as {
          ok?: boolean;
          googleEmail?: string;
          error?: string;
        };
        if (!linkRes.ok) {
          setFeedback({ ok: false, text: linkData.error || 'Could not link Google account.' });
          setLinkingProvider(null);
          return;
        }
        setLinkingProvider(null);
        setFeedback({
          ok: true,
          text: `Google sign-in (${linkData.googleEmail || 'verified'}) linked successfully to ${user.accountCode}.`,
        });
        await onRefreshDashboard();
        return;
      }

      const res = await fetch('/api/auth/link/start', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ provider, flowMode: 'popup' }),
      });
      const data = (await res.json()) as { url?: string; redirectUri?: string; error?: string };
      if (!res.ok || !data.url) {
        setFeedback({
          ok: false,
          text: `${data.error || `Unable to start ${label} linking.`}${
            data.redirectUri ? ` Authorized callback URI: ${data.redirectUri}` : ''
          }`,
        });
        setLinkingProvider(null);
        return;
      }

      const popup = window.open(data.url, `cci_link_${provider}`, 'width=540,height=680');
      if (!popup || popup.closed || typeof popup.closed === 'undefined') {
        const redirectRes = await fetch('/api/auth/link/start', {
          method: 'POST',
          headers: authHeaders,
          body: JSON.stringify({ provider, flowMode: 'redirect' }),
        });
        const redirectData = (await redirectRes.json()) as { url?: string };
        if (redirectData.url) {
          setLinkFallbackUrl({ provider: label, url: redirectData.url });
          setFeedback({
            ok: false,
            text: `Browser blocked the ${label} linking popup. Use the direct redirect link below to finish linking.`,
          });
        } else {
          setFeedback({ ok: false, text: `Allow popups to link your ${label} account.` });
        }
        setLinkingProvider(null);
        return;
      }

      const timer = window.setInterval(() => {
        if (popup.closed) {
          window.clearInterval(timer);
          setLinkingProvider((cur) => (cur === provider ? null : cur));
        }
      }, 400);
    } catch {
      setLinkingProvider(null);
      setFeedback({ ok: false, text: `Network error starting ${label} account linking.` });
    }
  };

  const handleUnlinkProvider = async (provider: 'google' | 'apple') => {
    setFeedback(null);
    setUnlinkingProvider(provider);
    const label = provider === 'google' ? 'Google' : 'Apple';
    try {
      const res = await fetch('/api/auth/unlink', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ provider }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok) {
        setFeedback({ ok: false, text: data.error || `Could not unlink ${label}.` });
        return;
      }
      setFeedback({
        ok: true,
        text: `${label} sign-in unlinked safely. Your verified CCI balances and records remain intact.`,
      });
      await onRefreshDashboard();
    } catch {
      setFeedback({ ok: false, text: `Network error unlinking ${label}.` });
    } finally {
      setUnlinkingProvider(null);
    }
  };

  useEffect(() => {
    const processLinkData = (data: { type?: string; provider?: string; error?: string } | null) => {
      if (data?.type === 'CCI_OAUTH_LINKED') {
        setLinkingProvider(null);
        setLinkFallbackUrl(null);
        setFeedback({
          ok: true,
          text: `${data.provider === 'apple' ? 'Apple' : 'Google'} sign-in linked successfully to ${user.accountCode}.`,
        });
        void onRefreshDashboard();
      } else if (data?.type === 'CCI_OAUTH_ERROR' && linkingProvider) {
        setLinkingProvider(null);
        setFeedback({
          ok: false,
          text: data.error || 'External authentication did not complete.',
        });
      }
    };

    const onMessage = (event: MessageEvent) => {
      const origin = event.origin;
      if (
        origin !== window.location.origin &&
        !origin.endsWith('.run.app') &&
        !origin.includes('localhost')
      ) {
        return;
      }
      processLinkData(event.data as { type?: string; provider?: string; error?: string } | null);
    };
    window.addEventListener('message', onMessage);

    let bc: BroadcastChannel | null = null;
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        bc = new BroadcastChannel('cci_oauth_channel');
        bc.onmessage = (event) => processLinkData(event.data);
      }
    } catch {
      // ignore
    }

    return () => {
      window.removeEventListener('message', onMessage);
      if (bc) bc.close();
    };
  }, [linkingProvider, onRefreshDashboard, user.accountCode]);

  useEffect(() => {
    // clear transient feedback on user change
    setFeedback(null);
  }, [user.id]);

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-white/10 pb-5">
        <div>
          <h2 className="font-display text-2xl sm:text-3xl font-bold text-white">
            Profile, Security &amp; Support
          </h2>
          <p className="text-xs sm:text-sm text-[#9CA3AF] mt-1">
            Manage identity verification, password controls, two-factor authentication, active
            sessions, and institutional support.
          </p>
        </div>

        <button
          type="button"
          onClick={onLogout}
          className="min-h-[42px] px-4 py-2 rounded-lg border border-rose-500/40 bg-rose-950/25 hover:bg-rose-950/45 text-rose-200 text-xs font-semibold inline-flex items-center gap-2 self-start whitespace-nowrap"
        >
          <LogOut className="w-4 h-4" />
          Sign Out
        </button>
      </div>

      {feedback && (
        <div
          className={`rounded-xl border px-4 py-3 text-xs ${
            feedback.ok
              ? 'border-emerald-500/40 bg-emerald-950/30 text-emerald-200'
              : 'border-rose-500/40 bg-rose-950/30 text-rose-200'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Account Summary + Custody Hardware Showcase */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-7 rounded-xl border border-white/10 bg-[#101116] p-6 space-y-5">
          <h3 className="text-base font-semibold text-white">Account Identity</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div>
              <span className="text-[#9CA3AF] block">Full Name</span>
              <span className="text-sm font-semibold text-white mt-0.5 block">{user.fullName}</span>
            </div>
            <div>
              <span className="text-[#9CA3AF] block">Unique CCI User ID (Permanent)</span>
              <div className="flex flex-wrap items-center gap-2 mt-1">
                <span className="text-sm font-mono font-bold text-[#F5E1A4]">
                  {user.accountCode}
                </span>
                <button
                  type="button"
                  onClick={() => void handleCopyUserId()}
                  className="px-2.5 py-1 rounded-md border border-[#D4AF37]/50 bg-[#17140B] hover:bg-[#D4AF37]/15 text-[#F5E1A4] text-[11px] font-semibold inline-flex items-center gap-1"
                >
                  {copiedId ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                  {copiedId ? 'Copied' : 'Copy User ID'}
                </button>
              </div>
            </div>
            <div>
              <span className="text-[#9CA3AF] block">Email Address</span>
              <span className="text-sm text-white mt-0.5 block">{user.email}</span>
            </div>
            <div>
              <span className="text-[#9CA3AF] block">Verification &amp; Role</span>
              <span className="text-sm text-white mt-0.5 block">
                {user.emailVerified ? 'Verified Email' : 'Pending Verification'} ·{' '}
                {user.role === 'admin' ? 'Platform Administrator' : 'Client Account'}
              </span>
            </div>
            <div>
              <span className="text-[#9CA3AF] block">Linked Sign-In Methods</span>
              <span className="text-sm text-[#D1D5DB] mt-0.5 block capitalize">
                {user.providers.join(' · ') || 'Email'}
              </span>
            </div>
            <div>
              <span className="text-[#9CA3AF] block">Member Since</span>
              <span className="text-sm font-mono text-[#D1D5DB] mt-0.5 block">
                {new Date(user.createdAt).toLocaleDateString()}
              </span>
            </div>
          </div>

          {!user.emailVerified && (
            <div className="border-t border-white/10 pt-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-amber-300 font-medium">
                  Verify your email address to activate full security protections.
                </p>
                <button
                  type="button"
                  onClick={() => void handleRequestEmailCode()}
                  className="text-xs font-semibold text-[#D4AF37] hover:underline"
                >
                  Issue Verification Code
                </button>
              </div>
              <form onSubmit={handleConfirmEmail} className="flex gap-2">
                <input
                  type="text"
                  maxLength={6}
                  value={verifyCode}
                  onChange={(e) => setVerifyCode(e.target.value)}
                  placeholder="Enter 6-digit code from your email"
                  className="flex-1 min-h-[40px] px-3 rounded-lg border border-white/15 bg-[#08090C] text-xs font-mono text-white"
                />
                <button
                  type="submit"
                  className="min-h-[40px] px-4 rounded-lg bg-[#D4AF37] text-[#070709] text-xs font-bold"
                >
                  Verify Email
                </button>
              </form>
            </div>
          )}
        </div>

        <div className="lg:col-span-5 rounded-xl border border-[#D4AF37]/25 bg-[#101116] overflow-hidden flex flex-col">
          <div className="h-44 bg-[#0B0C10] overflow-hidden">
            {!custodyImgFailed ? (
              <img
                src="/src/assets/images/cci_custody_monolith_1796502613668.jpg"
                alt="Hardware custody key resting on dark slate"
                referrerPolicy="no-referrer"
                onError={() => setCustodyImgFailed(true)}
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full flex items-center justify-center">
                <ShieldCheck className="w-10 h-10 text-[#D4AF37]" />
              </div>
            )}
          </div>
          <div className="p-5 space-y-2 flex-1 flex flex-col justify-center">
            <p className="text-xs font-semibold text-[#D4AF37]">CCI Custody Architecture</p>
            <p className="text-xs text-[#C7CDD8] leading-relaxed">
              Authoritative balances are calculated exclusively on the server using serialized
              ledger transactions. Private keys never touch browser code.
            </p>
          </div>
        </div>
      </div>

      {/* Linked Sign-In Methods & Duplicate Prevention Controls */}
      <section className="rounded-xl border border-white/10 bg-[#101116] p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
          <div className="flex items-center gap-2">
            <Link2 className="w-4 h-4 text-[#D4AF37]" />
            <h3 className="text-base font-semibold text-white">Linked Sign-In Methods</h3>
          </div>
          <span className="text-xs text-[#9CA3AF]">
            At least one sign-in method must stay active at all times
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
          {/* Email & Password */}
          <div className="rounded-xl border border-white/10 bg-[#0A0B0F] p-4 flex flex-col justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-white">Email &amp; Password</span>
                <span
                  className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                    user.providers.includes('email')
                      ? 'bg-emerald-950/60 text-emerald-300 border border-emerald-500/30'
                      : 'bg-white/5 text-[#9CA3AF]'
                  }`}
                >
                  {user.providers.includes('email') ? 'Active' : 'Not Set'}
                </span>
              </div>
              <p className="text-[#9CA3AF] break-all">{user.email}</p>
            </div>
            <p className="text-[11px] text-[#9CA3AF]">
              {user.providers.includes('email')
                ? 'Manage password below under Password Management.'
                : 'Set a password below to enable direct email sign-in.'}
            </p>
          </div>

          {/* Google Sign-In */}
          <div className="rounded-xl border border-white/10 bg-[#0A0B0F] p-4 flex flex-col justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-white inline-flex items-center gap-2">
                  <GoogleOfficialLogo />
                  Google Sign-In
                </span>
                <span
                  className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                    user.providers.includes('google')
                      ? 'bg-emerald-950/60 text-emerald-300 border border-emerald-500/30'
                      : 'bg-white/5 text-[#9CA3AF]'
                  }`}
                >
                  {user.providers.includes('google') ? 'Linked' : 'Not Linked'}
                </span>
              </div>
              <p className="text-[#9CA3AF] break-all">
                {user.googleEmail || (user.providers.includes('google') ? 'Verified Google ID' : 'No Google account linked')}
              </p>
            </div>
            {user.providers.includes('google') ? (
              <button
                type="button"
                disabled={unlinkingProvider === 'google'}
                onClick={() => void handleUnlinkProvider('google')}
                className="min-h-[38px] px-3 rounded-lg border border-rose-500/35 hover:bg-rose-950/30 text-rose-200 font-semibold inline-flex items-center justify-center gap-1.5"
              >
                <Unlink className="w-3.5 h-3.5" />
                {unlinkingProvider === 'google' ? 'Unlinking...' : 'Unlink Google'}
              </button>
            ) : (
              <button
                type="button"
                disabled={linkingProvider !== null}
                onClick={() => void handleLinkProvider('google')}
                className="min-h-[38px] px-3 rounded-lg border border-[#D4AF37]/50 bg-[#17140B] hover:bg-[#D4AF37]/15 text-[#F5E1A4] font-semibold inline-flex items-center justify-center gap-1.5"
              >
                {linkingProvider === 'google' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Link2 className="w-3.5 h-3.5" />
                )}
                {linkingProvider === 'google' ? 'Connecting Google...' : 'Link Google'}
              </button>
            )}
          </div>

          {/* Apple Sign-In */}
          <div className="rounded-xl border border-white/10 bg-[#0A0B0F] p-4 flex flex-col justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-white inline-flex items-center gap-2">
                  <AppleOfficialLogo className="w-4 h-4" />
                  Sign in with Apple
                </span>
                <span
                  className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                    user.providers.includes('apple')
                      ? 'bg-emerald-950/60 text-emerald-300 border border-emerald-500/30'
                      : 'bg-white/5 text-[#9CA3AF]'
                  }`}
                >
                  {user.providers.includes('apple') ? 'Linked' : 'Not Linked'}
                </span>
              </div>
              <p className="text-[#9CA3AF] break-all">
                {user.appleEmail || (user.providers.includes('apple') ? 'Verified Apple ID' : 'No Apple ID linked')}
                {user.applePrivateRelay && (
                  <span className="ml-1.5 px-1.5 py-0.5 rounded bg-white/10 text-[10px] text-[#F5E1A4]">
                    Private Relay
                  </span>
                )}
              </p>
            </div>
            {user.providers.includes('apple') ? (
              <button
                type="button"
                disabled={unlinkingProvider === 'apple'}
                onClick={() => void handleUnlinkProvider('apple')}
                className="min-h-[38px] px-3 rounded-lg border border-rose-500/35 hover:bg-rose-950/30 text-rose-200 font-semibold inline-flex items-center justify-center gap-1.5"
              >
                <Unlink className="w-3.5 h-3.5" />
                {unlinkingProvider === 'apple' ? 'Unlinking...' : 'Unlink Apple'}
              </button>
            ) : (
              <button
                type="button"
                disabled={linkingProvider !== null}
                onClick={() => void handleLinkProvider('apple')}
                className="min-h-[38px] px-3 rounded-lg border border-[#D4AF37]/50 bg-[#17140B] hover:bg-[#D4AF37]/15 text-[#F5E1A4] font-semibold inline-flex items-center justify-center gap-1.5"
              >
                {linkingProvider === 'apple' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Link2 className="w-3.5 h-3.5" />
                )}
                {linkingProvider === 'apple' ? 'Connecting Apple...' : 'Link Apple'}
              </button>
            )}
          </div>
        </div>

        {linkFallbackUrl && (
          <div className="rounded-xl border border-[#D4AF37]/40 bg-[#17140B] p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
            <span className="text-[#F5E1A4]">
              Complete {linkFallbackUrl.provider} account linking via full-window redirect:
            </span>
            <a
              href={linkFallbackUrl.url}
              target="_top"
              rel="noopener noreferrer"
              className="px-3.5 py-2 rounded-lg bg-[#D4AF37] text-[#070709] font-bold inline-flex items-center gap-1.5"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              Open {linkFallbackUrl.provider} Linking
            </a>
          </div>
        )}
      </section>

      {/* Password Management & Two-Factor Authentication */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <form
          onSubmit={handleChangePassword}
          className="rounded-xl border border-white/10 bg-[#101116] p-6 space-y-4"
        >
          <div className="flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-[#D4AF37]" />
            <h3 className="text-base font-semibold text-white">Password Management</h3>
          </div>
          {user.providers.includes('email') && (
            <div>
              <label className="block text-xs text-[#9CA3AF] mb-1">Current Password</label>
              <input
                type="password"
                required
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                className="w-full min-h-[42px] px-3.5 rounded-lg border border-white/15 bg-[#08090C] text-xs text-white"
              />
            </div>
          )}
          <div>
            <label className="block text-xs text-[#9CA3AF] mb-1">
              {user.providers.includes('email') ? 'New Password' : 'Set Account Password'}
            </label>
            <input
              type="password"
              required
              minLength={8}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Minimum 8 characters"
              className="w-full min-h-[42px] px-3.5 rounded-lg border border-white/15 bg-[#08090C] text-xs text-white"
            />
          </div>
          <button
            type="submit"
            className="min-h-[42px] px-4 py-2 rounded-lg bg-[#D4AF37] hover:bg-[#E5C65C] text-[#070709] text-xs font-bold"
          >
            Update Password
          </button>
        </form>

        <div className="rounded-xl border border-white/10 bg-[#101116] p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Smartphone className="w-4 h-4 text-[#D4AF37]" />
              <h3 className="text-base font-semibold text-white">
                Two-Factor Authentication (TOTP)
              </h3>
            </div>
            <span
              className={`text-xs font-semibold ${
                user.totpEnabled ? 'text-emerald-400' : 'text-[#9CA3AF]'
              }`}
            >
              {user.totpEnabled ? 'Active' : 'Inactive'}
            </span>
          </div>

          {!user.totpEnabled && !totpSetup && (
            <div className="space-y-3">
              <p className="text-xs text-[#B5BCC9] leading-relaxed">
                Protect account logins with a time-based 6-digit code generated by your
                authenticator app.
              </p>
              <button
                type="button"
                onClick={() => void handleStartTotp()}
                className="min-h-[42px] px-4 py-2 rounded-lg border border-[#D4AF37]/50 text-[#F5E1A4] hover:bg-[#D4AF37]/10 text-xs font-semibold"
              >
                Configure Authenticator 2FA
              </button>
            </div>
          )}

          {totpSetup && (
            <form onSubmit={handleEnableTotp} className="space-y-3">
              <div className="flex items-center gap-4">
                <img
                  src={totpSetup.qrUrl}
                  alt="2FA Authenticator QR code"
                  className="w-28 h-28 rounded-lg bg-white p-1.5"
                />
                <div className="space-y-1 text-xs">
                  <p className="text-white font-medium">Scan with your Authenticator app</p>
                  <p className="text-[#9CA3AF]">Manual key:</p>
                  <code className="font-mono text-[#F5E1A4] break-all block">
                    {totpSetup.secret}
                  </code>
                </div>
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  required
                  maxLength={6}
                  value={totpVerifyInput}
                  onChange={(e) => setTotpVerifyInput(e.target.value)}
                  placeholder="Enter 6-digit code"
                  className="flex-1 min-h-[40px] px-3 rounded-lg border border-white/15 bg-[#08090C] text-xs font-mono text-white"
                />
                <button
                  type="submit"
                  className="min-h-[40px] px-4 rounded-lg bg-[#D4AF37] text-[#070709] text-xs font-bold"
                >
                  Enable 2FA
                </button>
              </div>
            </form>
          )}

          {user.totpEnabled && (
            <form onSubmit={handleDisableTotp} className="space-y-3">
              <div className="flex items-center gap-2 text-xs text-emerald-400">
                <CheckCircle2 className="w-4 h-4" />
                <span>Two-factor authentication is protecting your sign-ins.</span>
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  required
                  maxLength={6}
                  value={totpVerifyInput}
                  onChange={(e) => setTotpVerifyInput(e.target.value)}
                  placeholder="Current 6-digit code to disable"
                  className="flex-1 min-h-[40px] px-3 rounded-lg border border-white/15 bg-[#08090C] text-xs font-mono text-white"
                />
                <button
                  type="submit"
                  className="min-h-[40px] px-4 rounded-lg border border-rose-500/40 text-rose-200 text-xs font-semibold"
                >
                  Disable 2FA
                </button>
              </div>
            </form>
          )}
        </div>
      </div>

      {/* Notifications & Active Sessions */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-xl border border-white/10 bg-[#101116] p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Bell className="w-4 h-4 text-[#D4AF37]" />
              <h3 className="text-base font-semibold text-white">Security &amp; Activity Alerts</h3>
            </div>
            <button
              type="button"
              onClick={() => void handleMarkNotificationsRead()}
              className="text-xs text-[#D4AF37] hover:underline"
            >
              Mark all read
            </button>
          </div>
          <div className="space-y-3 max-h-72 overflow-y-auto pr-1">
            {notifications.length === 0 ? (
              <p className="text-xs text-[#9CA3AF]">No notifications yet.</p>
            ) : (
              notifications.map((n) => (
                <div
                  key={n.id}
                  className={`border-b border-white/10 pb-3 text-xs space-y-1 ${
                    n.isRead ? 'opacity-70' : ''
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-white">{n.title}</span>
                    <span className="text-[11px] text-[#9CA3AF] font-mono">
                      {new Date(n.createdAt).toLocaleString()}
                    </span>
                  </div>
                  <p className="text-[#C7CDD8] leading-relaxed">{n.message}</p>
                  <div className="flex flex-wrap items-center gap-2 text-[10px] font-mono text-[#9CA3AF]">
                    <span className="uppercase text-[#D4AF37]">{n.category}</span>
                    {n.statusLabel && <span>· Status: {n.statusLabel}</span>}
                    {n.reference && <span>· Ref: {n.reference}</span>}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="rounded-xl border border-white/10 bg-[#101116] p-6 space-y-4">
          <h3 className="text-base font-semibold text-white">Active Sessions &amp; Login History</h3>
          <div className="space-y-2.5 text-xs">
            {sessions.map((s) => (
              <div
                key={s.id}
                className="flex items-center justify-between gap-3 border-b border-white/10 pb-2.5"
              >
                <div className="min-w-0">
                  <p className="text-white font-medium truncate">
                    {s.deviceLabel} {s.isCurrent ? '(Current Session)' : ''}
                  </p>
                  <p className="text-[11px] text-[#9CA3AF] font-mono">
                    IP: {s.ipAddress} · Started {new Date(s.createdAt).toLocaleString()}
                  </p>
                </div>
                {!s.isCurrent && (
                  <button
                    type="button"
                    onClick={() => void handleRevokeSession(s.id)}
                    className="text-xs text-rose-300 hover:underline shrink-0"
                  >
                    Revoke
                  </button>
                )}
              </div>
            ))}
          </div>

          <div className="pt-2 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-[#9CA3AF]">
                Recent Sign-In Events &amp; Device Recognition
              </p>
              <span className="text-[10px] text-[#9CA3AF]">
                {user.emailVerified
                  ? 'Login alerts active on verified email'
                  : 'Verify email above to enable email sign-in alerts'}
              </span>
            </div>
            <div className="space-y-2 max-h-56 overflow-y-auto text-[11px]">
              {loginHistory.map((h) => (
                <div
                  key={h.id}
                  className="rounded-lg border border-white/10 bg-[#0A0B0F] px-3 py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono font-semibold text-white uppercase">
                        {h.method}
                      </span>
                      <span className="text-[#9CA3AF]">·</span>
                      <span className="text-[#D1D5DB] truncate">{h.deviceLabel}</span>
                      {h.isNewDevice && (
                        <span className="px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/40 text-amber-300 text-[10px] font-semibold">
                          New Device
                        </span>
                      )}
                      {h.suspiciousReported && (
                        <span className="px-1.5 py-0.5 rounded bg-rose-500/15 border border-rose-500/40 text-rose-300 text-[10px] font-semibold">
                          Flagged Suspicious
                        </span>
                      )}
                    </div>
                    <p className="text-[10px] font-mono text-[#9CA3AF]">
                      {new Date(h.createdAt).toLocaleString()} · IP: {h.ipAddress}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className={h.success ? 'text-emerald-400 font-semibold' : 'text-rose-400 font-semibold'}>
                      {h.success ? 'Success' : 'Failed'}
                    </span>
                    {h.success && !h.suspiciousReported && (
                      <button
                        type="button"
                        disabled={reportingLoginId === h.id}
                        onClick={() => void handleReportSuspiciousLogin(h.id)}
                        className="px-2 py-1 rounded border border-rose-500/40 text-rose-300 hover:bg-rose-950/40 disabled:opacity-50 text-[10px] font-semibold"
                      >
                        {reportingLoginId === h.id ? 'Reporting...' : 'Report Unrecognised'}
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Institutional Support & Compliance Guide */}
      <section className="rounded-xl border border-white/10 bg-[#101116] p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <HelpCircle className="w-4 h-4 text-[#D4AF37]" />
            <h3 className="text-base font-semibold text-white">
              CCI Customer Care — Here to Help, 24/7.
            </h3>
          </div>
          {onOpenSupport && (
            <button
              type="button"
              onClick={onOpenSupport}
              className="min-h-[38px] px-4 py-1.5 rounded-lg bg-[#D4AF37] hover:bg-[#E5C65C] text-[#070709] text-xs font-bold inline-flex items-center gap-2"
            >
              <Headphones className="w-4 h-4" />
              Open 24/7 Customer Care Chat
            </button>
          )}
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 text-xs text-[#C7CDD8] leading-relaxed">
          <div>
            <p className="font-semibold text-white mb-1">Supported Deposit Networks</p>
            <p>
              CCI currently supports Bitcoin (BTC mainnet), Ethereum (ETH mainnet), Solana (SOL
              mainnet), and XRP (XRP Ledger mainnet). Always verify network compatibility before
              sending funds.
            </p>
          </div>
          <div>
            <p className="font-semibold text-white mb-1">Real Holdings vs. Admin Demo</p>
            <p>
              Regular user accounts start at $0.00 and only display verified blockchain balances.
              No simulated funds ever appear in client accounts.
            </p>
          </div>
          <div>
            <p className="font-semibold text-white mb-1">Private Client Desk &amp; Contact Us</p>
            <p>
              For custody inquiries, deposit attribution, or tier verification, share your
              permanent CCI User ID (
              <strong className="font-mono text-[#F5E1A4]">{user.accountCode}</strong>) in Customer
              Care or email{' '}
              <a
                href={`mailto:${providerCapabilities?.officialContactEmail || 'cryptocloudinvestment18@gmail.com'}`}
                className="font-mono text-[#D4AF37] hover:text-[#F5E1A4] underline underline-offset-2 break-all"
              >
                {providerCapabilities?.officialContactEmail || 'cryptocloudinvestment18@gmail.com'}
              </a>
              .
            </p>
            <button
              type="button"
              onClick={async () => {
                const emailAddr =
                  providerCapabilities?.officialContactEmail ||
                  'cryptocloudinvestment18@gmail.com';
                try {
                  await navigator.clipboard.writeText(emailAddr);
                } catch {
                  // ignore
                }
                setCopiedSupportEmail(true);
                setTimeout(() => setCopiedSupportEmail(false), 2000);
              }}
              className="mt-2 inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#F5E1A4] hover:text-white"
            >
              <Mail className="w-3.5 h-3.5 text-[#D4AF37]" />
              {copiedSupportEmail ? 'Official Email Copied' : 'Copy Official Email'}
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
