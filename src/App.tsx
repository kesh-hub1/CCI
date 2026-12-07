import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Award,
  Bell,
  Briefcase,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Headphones,
  History,
  LayoutDashboard,
  LineChart,
  Lock,
  LogOut,
  Mail,
  Menu,
  Shield,
  ShieldAlert,
  Wallet,
  X,
} from 'lucide-react';
import type {
  DashboardPayload,
  EmailVerificationChallengeInfo,
  MarketAssetQuote,
  OAuthLinkChallengeInfo,
} from '../shared/types';
import { AdminConsoleView } from './components/AdminConsoleView';
import { AuthViews } from './components/AuthViews';
import { CciLogo, CryptoAssetIcon } from './components/CryptoIcons';
import {
  CustomerCarePanel,
  CustomerCareWidget,
  type CustomerCarePreset,
} from './components/CustomerCareWidget';
import { IntroductionView } from './components/IntroductionView';
import { InvestmentsView } from './components/InvestmentsView';
import { MarketPage } from './components/MarketPage';
import { ProfileSecurityView } from './components/ProfileSecurityView';
import { QrCodeCard } from './components/QrCodeCard';
import { TransactionsView } from './components/TransactionsView';
import { WelcomeCinema } from './components/WelcomeCinema';

type AppTab =
  | 'dashboard'
  | 'investments'
  | 'deposit'
  | 'withdraw'
  | 'markets'
  | 'transactions'
  | 'support'
  | 'security'
  | 'admin';

export default function App() {
  const [guestStage, setGuestStage] = useState<'welcome' | 'intro' | 'auth'>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.has('cci_oauth_code')) return 'auth';
      if (sessionStorage.getItem('cci_oauth_redirect_pending') === '1') return 'auth';
    } catch {
      // ignore storage or URL parse issue
    }
    return 'welcome';
  });

  // Token held strictly in React JS memory (never localStorage)
  const [token, setToken] = useState<string | null>(null);
  const [dashboard, setDashboard] = useState<DashboardPayload | null>(null);
  const [loadingDashboard, setLoadingDashboard] = useState(false);

  // Cross-device OAuth redirect handoff states
  const [oauthHandoffBusy, setOauthHandoffBusy] = useState<boolean>(() => {
    try {
      return new URLSearchParams(window.location.search).has('cci_oauth_code');
    } catch {
      return false;
    }
  });
  const [pendingLinkChallenge, setPendingLinkChallenge] = useState<OAuthLinkChallengeInfo | null>(
    null,
  );
  const [pendingVerificationChallenge, setPendingVerificationChallenge] =
    useState<EmailVerificationChallengeInfo | null>(null);
  const [pendingOAuthError, setPendingOAuthError] = useState<string | null>(null);
  const [pendingOAuthInfo, setPendingOAuthInfo] = useState<string | null>(null);
  const [supportPreset, setSupportPreset] = useState<CustomerCarePreset | null>(null);

  const [markets, setMarkets] = useState<MarketAssetQuote[]>([]);
  const [marketsUnavailable, setMarketsUnavailable] = useState(false);
  const [marketsMsg, setMarketsMsg] = useState<string | undefined>(undefined);
  const [loadingMarkets, setLoadingMarkets] = useState(false);

  const [xrpLiveTagNote, setXrpLiveTagNote] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<AppTab>(() => {
    try {
      const v = new URLSearchParams(window.location.search).get('view');
      return v === 'security' ? 'security' : 'dashboard';
    } catch {
      return 'dashboard';
    }
  });
  const [adminRefreshTick, setAdminRefreshTick] = useState(0);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [supportOpen, setSupportOpen] = useState(false);
  const [notifDrawerOpen, setNotifDrawerOpen] = useState(false);
  const [copiedDashId, setCopiedDashId] = useState(false);
  const [tierLiveNotice, setTierLiveNotice] = useState<{
    title: string;
    message: string;
    isApproved: boolean;
  } | null>(null);
  const [tierReqBusy, setTierReqBusy] = useState<number | null>(null);
  const [tierReqFeedback, setTierReqFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  // Withdrawal form state
  const [wdTicker, setWdTicker] = useState('BTC');
  const [wdAddress, setWdAddress] = useState('');
  const [wdTag, setWdTag] = useState('');
  const [wdAmount, setWdAmount] = useState('');
  const [wdReview, setWdReview] = useState(false);
  const [wdBusy, setWdBusy] = useState(false);
  const [wdFeedback, setWdFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    let active = true;
    try {
      const params = new URLSearchParams(window.location.search);
      if (
        params.has('cci_oauth_code') ||
        sessionStorage.getItem('cci_oauth_redirect_pending') === '1'
      ) {
        return () => {
          active = false;
        };
      }
    } catch {
      // Continue with the normal session check if browser storage is unavailable.
    }

    fetch('/api/auth/session', { credentials: 'same-origin' })
      .then((res) => {
        if (active && res.ok) setToken('remembered-session');
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, []);

  const fetchMarkets = useCallback(async () => {
    setLoadingMarkets(true);
    try {
      const res = await fetch('/api/markets');
      if (res.ok) {
        const data = (await res.json()) as {
          quotes: MarketAssetQuote[];
          unavailable: boolean;
          message?: string;
        };
        setMarkets(data.quotes);
        setMarketsUnavailable(data.unavailable);
        setMarketsMsg(data.message);
      }
    } finally {
      setLoadingMarkets(false);
    }
  }, []);

  const fetchDashboard = useCallback(async () => {
    if (!token) return;
    setLoadingDashboard(true);
    try {
      const res = await fetch('/api/dashboard', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401 || res.status === 403) {
        if (res.status === 403) {
          try {
            const errJson = (await res.json()) as { error?: string };
            if (errJson?.error) {
              setPendingOAuthError(errJson.error);
            }
          } catch {
            // ignore error body parse issue
          }
        }
        setToken(null);
        setDashboard(null);
        return;
      }
      if (res.ok) {
        const json = (await res.json()) as DashboardPayload;
        setDashboard(json);
      }
    } finally {
      setLoadingDashboard(false);
    }
  }, [token]);

  useEffect(() => {
    if (token) {
      void fetchDashboard();
      void fetchMarkets();
      fetch('/api/wallets/xrp-tag-check')
        .then((r) => (r.ok ? r.json() : null))
        .then((d: { note?: string } | null) => {
          if (d?.note) setXrpLiveTagNote(d.note);
        })
        .catch(() => {});
    }
  }, [token, fetchDashboard, fetchMarkets]);

  // Real-time authenticated SSE connection + tab visibility sync so admin tier approvals update live without logout/login
  useEffect(() => {
    if (!token) return;
    let active = true;
    let es: EventSource | null = null;
    let reconnectTimer: number | null = null;
    const scheduleReconnect = (delayMs: number) => {
      if (!active || reconnectTimer !== null) return;
      reconnectTimer = window.setTimeout(() => {
        reconnectTimer = null;
        void connectSse();
      }, delayMs);
    };

    const connectSse = async () => {
      if (!active) return;
      try {
        const res = await fetch('/api/events/ticket', {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok) {
          if (res.status === 401 || res.status === 403) {
            void fetchDashboard();
            return;
          }
          scheduleReconnect(5000);
          return;
        }
        if (!active) return;
        const data = (await res.json()) as { ticket?: string };
        if (!data.ticket) {
          scheduleReconnect(5000);
          return;
        }
        if (!active) return;

        es = new EventSource(`/api/events/stream?ticket=${encodeURIComponent(data.ticket)}`);
        es.addEventListener('tier_updated', (ev) => {
          if (!active) return;
          void fetchDashboard();
          window.dispatchEvent(new Event('cci:dashboard-refresh'));
          try {
            const payload = JSON.parse((ev as MessageEvent).data) as {
              decision?: string;
              approvedTierDisplay?: string;
              approvedTierReferenceAmountUsd?: number;
              tierStatusLabel?: string;
              requestedTier?: number;
              reference?: string;
            };
            if (payload.decision === 'reject') {
              setTierLiveNotice({
                title: 'Tier Review Update',
                message: `Tier ${payload.requestedTier || ''} request (${payload.reference || 'Review'}) was not approved. Open Notifications for details.`,
                isApproved: false,
              });
            } else {
              const refUsd = Number(payload.approvedTierReferenceAmountUsd || 0).toLocaleString(
                'en-US',
                { minimumFractionDigits: 2, maximumFractionDigits: 2 },
              );
              setTierLiveNotice({
                title: 'Account Tier Updated Live',
                message: `${payload.approvedTierDisplay || 'Tier Updated'} · Approved Tier Amount: $${refUsd} (non-spendable reference value, separate from Available Balance) · Status: ${payload.tierStatusLabel || 'Unlocked'}.`,
                isApproved: true,
              });
            }
          } catch {
            setTierLiveNotice({
              title: 'Account Tier Updated Live',
              message: 'Your Account Tier status has been refreshed automatically.',
              isApproved: true,
            });
          }
        });
        es.addEventListener('dashboard_refresh', () => {
          if (active) {
            void fetchDashboard();
            window.dispatchEvent(new Event('cci:dashboard-refresh'));
          }
        });
        es.addEventListener('admin_activity_update', () => {
          if (active) {
            setAdminRefreshTick((n) => n + 1);
            window.dispatchEvent(new Event('cci:dashboard-refresh'));
          }
        });
        es.addEventListener('tier_request_submitted', () => {
          if (active) setAdminRefreshTick((n) => n + 1);
        });
        es.onerror = () => {
          if (es) {
            es.close();
            es = null;
          }
          scheduleReconnect(5000);
        };
      } catch {
        scheduleReconnect(7000);
      }
    };

    void connectSse();

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void fetchDashboard();
      }
    };
    const handleFocus = () => {
      void fetchDashboard();
    };
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('focus', handleFocus);

    return () => {
      active = false;
      if (es) es.close();
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('focus', handleFocus);
    };
  }, [token, fetchDashboard]);

  // Exchange single-use cross-device OAuth handoff code when redirected back from Google/Apple
  useEffect(() => {
    let active = true;
    const params = new URLSearchParams(window.location.search);
    const code = params.get('cci_oauth_code');
    if (!code) {
      setOauthHandoffBusy(false);
      return;
    }

    try {
      params.delete('cci_oauth_code');
      const remaining = params.toString();
      const nextUrl = `${window.location.pathname}${remaining ? `?${remaining}` : ''}${window.location.hash}`;
      window.history.replaceState({}, document.title, nextUrl);
    } catch {
      // ignore history error
    }

    setGuestStage('auth');
    setOauthHandoffBusy(true);

    fetch('/api/auth/oauth/exchange-handoff', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code }),
    })
      .then(async (res) => {
        const data = (await res.json()) as {
          type?: string;
          token?: string;
          provider?: string;
          challenge?: OAuthLinkChallengeInfo | EmailVerificationChallengeInfo;
          verificationChallenge?: EmailVerificationChallengeInfo;
          error?: string;
        };
        if (!active) return;
        if (!res.ok) {
          setPendingOAuthError(data.error || 'Authentication handoff expired. Please try again.');
          return;
        }
        if (data.type === 'CCI_OAUTH_VERIFY_EMAIL') {
          const emailCh = (data.verificationChallenge || data.challenge) as
            | EmailVerificationChallengeInfo
            | undefined;
          if (emailCh?.challengeToken) {
            setPendingVerificationChallenge(emailCh);
            setGuestStage('auth');
            return;
          }
        }
        if (data.type === 'CCI_OAUTH_SUCCESS' && data.token) {
          setToken(data.token);
          setActiveTab('dashboard');
        } else if (data.type === 'CCI_OAUTH_LINK_REQUIRED' && data.challenge) {
          setPendingLinkChallenge(data.challenge as OAuthLinkChallengeInfo);
        } else if (data.type === 'CCI_OAUTH_LINKED') {
          setPendingOAuthInfo(
            `Your ${data.provider === 'apple' ? 'Apple' : 'Google'} sign-in method has been verified and linked! Please sign in below to continue.`,
          );
        } else if (data.type === 'CCI_OAUTH_ERROR') {
          setPendingOAuthError(data.error || 'External authentication did not complete.');
        }
      })
      .catch(() => {
        if (active) {
          setPendingOAuthError('Network error completing authentication handoff.');
        }
      })
      .finally(() => {
        if (active) setOauthHandoffBusy(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const handleConsumeInitialAuthState = useCallback(() => {
    setPendingLinkChallenge(null);
    setPendingVerificationChallenge(null);
    setPendingOAuthError(null);
    setPendingOAuthInfo(null);
  }, []);

  const handleAuthenticated = useCallback((newToken: string) => {
    setPendingLinkChallenge(null);
    setPendingVerificationChallenge(null);
    setPendingOAuthError(null);
    setPendingOAuthInfo(null);
    setToken(newToken);
    setActiveTab('dashboard');
  }, []);

  const handleLogout = useCallback(async () => {
    if (token) {
      try {
        await fetch('/api/auth/logout', {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
        });
      } catch {
        // ignore network error
      }
    }
    setToken(null);
    setDashboard(null);
    setActiveTab('dashboard');
  }, [token]);

  const handleCopyDashUserId = async () => {
    const code = dashboard?.user.accountCode;
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
    } catch {
      const el = document.createElement('textarea');
      el.value = code;
      document.body.appendChild(el);
      el.select();
      document.execCommand('copy');
      document.body.removeChild(el);
    }
    setCopiedDashId(true);
    setTimeout(() => setCopiedDashId(false), 2000);
  };

  const handleMarkNotificationsRead = async () => {
    if (!token) return;
    await fetch('/api/notifications/read-all', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    await fetchDashboard();
  };

  const handleRequestTierApproval = async (tierNumber: 1 | 2 | 3) => {
    if (!token) return;
    setTierReqBusy(tierNumber);
    setTierReqFeedback(null);
    try {
      const res = await fetch('/api/tiers/request', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ tier: tierNumber }),
      });
      const data = (await res.json()) as {
        reference?: string;
        error?: string;
      };
      if (!res.ok) {
        setTierReqFeedback({
          ok: false,
          text: data.error || 'Could not submit tier approval request.',
        });
        return;
      }
      setTierReqFeedback({
        ok: true,
        text: `Tier ${tierNumber} approval request submitted (${data.reference}). Your dashboard updates automatically once reviewed by an administrator.`,
      });
      await fetchDashboard();
    } catch {
      setTierReqFeedback({
        ok: false,
        text: 'Network error submitting tier request.',
      });
    } finally {
      setTierReqBusy(null);
    }
  };

  const handleRegisterDepositIntent = async (params: {
    ticker: string;
    intendedAmount?: number;
    intendedTier: 0 | 1 | 2 | 3;
  }) => {
    if (!token) return null;
    const res = await fetch('/api/deposits/intent', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(params),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { request?: { id: string; reference: string } };
    await fetchDashboard();
    return json.request ? { id: json.request.id, reference: json.request.reference } : null;
  };

  const handleVerifyDepositHash = async (
    ticker: string,
    txHash: string,
    options?: {
      depositRequestId?: string;
      intendedTier?: 0 | 1 | 2 | 3;
    },
  ) => {
    if (!token) {
      return { verified: false, message: 'Session expired. Sign in again.' };
    }
    const res = await fetch('/api/deposits/verify', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        ticker,
        txHash,
        depositRequestId: options?.depositRequestId,
        intendedTier: options?.intendedTier,
      }),
    });
    const data = (await res.json()) as {
      verified?: boolean;
      pendingConfirmation?: boolean;
      message?: string;
      error?: string;
    };
    if (res.ok && data.verified) {
      await fetchDashboard();
      return { verified: true, message: data.message || 'Deposit confirmed.' };
    }
    if (data.pendingConfirmation) {
      await fetchDashboard();
    }
    return {
      verified: false,
      message: data.message || data.error || 'Deposit could not be verified.',
    };
  };

  const handleSubmitWithdrawal = async () => {
    if (!token || !dashboard) return;
    const wallet = dashboard.wallets.find((w) => w.ticker === wdTicker);
    if (!wallet) return;

    setWdBusy(true);
    setWdFeedback(null);
    try {
      const res = await fetch('/api/withdrawals', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          ticker: wallet.ticker,
          network: wallet.network,
          destinationAddress: wdAddress,
          destinationTag: wdTag || undefined,
          amount: Number(wdAmount),
        }),
      });
      const json = (await res.json()) as { message?: string; reference?: string; error?: string };
      if (!res.ok) {
        setWdFeedback({ ok: false, text: json.error || 'Withdrawal request failed.' });
        return;
      }
      setWdFeedback({
        ok: true,
        text: `${json.message} Reference: ${json.reference}`,
      });
      setWdAddress('');
      setWdTag('');
      setWdAmount('');
      setWdReview(false);
      await fetchDashboard();
    } finally {
      setWdBusy(false);
    }
  };

  const supportWidget = (
    <CustomerCareWidget
      token={token}
      user={dashboard?.user ?? null}
      isOpen={supportOpen}
      onOpenChange={setSupportOpen}
      initialHumanAvailable={dashboard?.humanSupportAvailable ?? true}
      preset={supportPreset}
      onConsumePreset={() => setSupportPreset(null)}
    />
  );

  if (oauthHandoffBusy) {
    return (
      <>
        <div className="min-h-screen bg-[#070709] text-white flex flex-col items-center justify-center gap-4">
          <CciLogo size="lg" animated />
          <p className="text-sm text-[#F5E1A4]">Completing secure authentication...</p>
        </div>
        {supportWidget}
      </>
    );
  }

  if (!token && guestStage === 'welcome') {
    return (
      <>
        <WelcomeCinema onComplete={() => setGuestStage('intro')} />
        {supportWidget}
      </>
    );
  }

  if (!token && guestStage === 'intro') {
    return (
      <>
        <IntroductionView
          onNext={() => setGuestStage('auth')}
          onOpenSupport={(preset) => {
            setSupportPreset(preset ?? { tab: 'ai' });
            setSupportOpen(true);
          }}
        />
        {supportWidget}
      </>
    );
  }

  if (!token) {
    return (
      <>
        <AuthViews
          onAuthenticated={handleAuthenticated}
          onOpenIntro={() => setGuestStage('intro')}
          onOpenSupport={(preset) => {
            setSupportPreset(preset ?? { tab: 'ai' });
            setSupportOpen(true);
          }}
          initialLinkChallenge={pendingLinkChallenge}
          initialVerificationChallenge={pendingVerificationChallenge}
          initialAuthError={pendingOAuthError}
          initialAuthInfo={pendingOAuthInfo}
          onConsumeInitialAuthState={handleConsumeInitialAuthState}
        />
        {supportWidget}
      </>
    );
  }

  if (!dashboard) {
    return (
      <>
        <div className="min-h-screen bg-[#070709] text-white flex flex-col items-center justify-center gap-4">
          <CciLogo size="lg" animated />
          <p className="text-sm text-[#F5E1A4]">
            {loadingDashboard ? 'Loading your CCI Vault...' : 'Synchronizing ledger...'}
          </p>
        </div>
        {supportWidget}
      </>
    );
  }

  const { user, portfolio, tierSummary } = dashboard;
  const selectedWdWallet = dashboard.wallets.find((w) => w.ticker === wdTicker);

  const navItems: Array<{ id: AppTab; label: string; icon: React.ReactNode }> = [
    { id: 'dashboard', label: 'Dashboard', icon: <LayoutDashboard className="w-4 h-4" /> },
    { id: 'investments', label: 'Investments', icon: <Briefcase className="w-4 h-4" /> },
    { id: 'deposit', label: 'Deposit Wallets', icon: <ArrowDownLeft className="w-4 h-4" /> },
    { id: 'withdraw', label: 'Withdraw', icon: <ArrowUpRight className="w-4 h-4" /> },
    { id: 'markets', label: 'Markets', icon: <LineChart className="w-4 h-4" /> },
    { id: 'transactions', label: 'Transactions', icon: <History className="w-4 h-4" /> },
    { id: 'support', label: 'Customer Care', icon: <Headphones className="w-4 h-4" /> },
    { id: 'security', label: 'Profile & Security', icon: <Shield className="w-4 h-4" /> },
  ];

  if (user.role === 'admin') {
    navItems.push({
      id: 'admin',
      label: 'Admin Console',
      icon: <ShieldAlert className="w-4 h-4 text-[#D4AF37]" />,
    });
  }

  const navigateTab = (tab: AppTab) => {
    setActiveTab(tab);
    setMobileMenuOpen(false);
  };

  const fmtUsd = (val: number) =>
    val.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  return (
    <>
    <div className="min-h-screen bg-[#070709] text-[#F5F5F7] flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col border-r border-white/10 bg-[#0A0B0F] shrink-0">
        <div className="h-16 px-5 border-b border-white/10 flex items-center gap-3">
          <CciLogo size="sm" />
          <div className="min-w-0">
            <p className="font-display text-base font-bold text-[#F5E1A4] truncate">
              CRYPTO CLOUD
            </p>
            <p className="text-[10px] tracking-[0.2em] text-[#9CA3AF]">INVESTMENTS</p>
          </div>
        </div>

        <nav className="flex-1 p-3 space-y-1" aria-label="Workspace navigation">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => navigateTab(item.id)}
              className={`w-full min-h-[42px] px-3.5 py-2 rounded-lg text-xs font-semibold flex items-center gap-3 transition-colors whitespace-nowrap ${
                activeTab === item.id
                  ? 'bg-[#D4AF37]/15 text-[#F5E1A4] border border-[#D4AF37]/40'
                  : 'text-[#B5BCC9] hover:text-white hover:bg-white/[0.04]'
              }`}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          ))}
        </nav>

        <div className="p-4 border-t border-white/10 space-y-2.5 text-xs">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="font-semibold text-white truncate">{user.fullName}</p>
              <p className="text-[11px] font-mono text-[#D4AF37]">{user.accountCode}</p>
            </div>
            <button
              type="button"
              onClick={() => void handleCopyDashUserId()}
              title="Copy User ID"
              className="px-2 py-1 rounded border border-[#D4AF37]/40 bg-[#D4AF37]/10 text-[#F5E1A4] hover:bg-[#D4AF37]/20 text-[10px] font-semibold inline-flex items-center gap-1 shrink-0"
            >
              {copiedDashId ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
              {copiedDashId ? 'Copied' : 'Copy ID'}
            </button>
          </div>
          <button
            type="button"
            onClick={() => setSupportOpen(true)}
            className="w-full min-h-[36px] px-3 rounded-lg border border-[#D4AF37]/40 bg-[#14120B] hover:bg-[#D4AF37]/15 text-[#F5E1A4] flex items-center justify-center gap-2 font-semibold"
          >
            <Headphones className="w-3.5 h-3.5 text-[#D4AF37]" />
            24/7 Customer Care
          </button>
          <button
            type="button"
            onClick={() => void handleLogout()}
            className="w-full min-h-[38px] px-3 rounded-lg border border-white/15 hover:bg-white/5 text-[#D1D5DB] flex items-center justify-center gap-2"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>
        </div>
      </aside>

      {/* Main Content Shell */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Clean Top Header */}
        <header className="sticky top-0 z-30 h-16 border-b border-white/10 bg-[#0A0B0F]/95 backdrop-blur-sm px-4 sm:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label="Toggle navigation menu"
              className="lg:hidden w-10 h-10 rounded-lg border border-white/15 flex items-center justify-center text-white"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
            <span className="text-xs sm:text-sm text-[#9CA3AF] truncate">
              CCI Vault <span className="mx-1.5">/</span>{' '}
              <strong className="text-white font-semibold capitalize">{activeTab}</strong>
            </span>
          </div>

          <div className="relative flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setSupportOpen(true)}
              className="hidden sm:inline-flex min-h-[40px] px-3.5 py-2 rounded-lg border border-[#D4AF37]/40 bg-[#14120B] hover:border-[#D4AF37] text-[#F5E1A4] text-xs font-semibold items-center gap-1.5 whitespace-nowrap"
            >
              <Headphones className="w-3.5 h-3.5 text-[#D4AF37]" />
              24/7 Care
            </button>

            <button
              type="button"
              onClick={() => setNotifDrawerOpen((v) => !v)}
              aria-label="Notifications"
              className="relative w-10 h-10 rounded-lg border border-white/15 bg-[#101116] hover:border-[#D4AF37]/50 flex items-center justify-center text-[#F5E1A4]"
            >
              <Bell className="w-4 h-4" />
              {dashboard.unreadNotifications > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-[#D4AF37] text-[#070709] text-[10px] font-bold flex items-center justify-center">
                  {dashboard.unreadNotifications}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => navigateTab('deposit')}
              className="min-h-[40px] px-4 py-2 rounded-lg bg-[#D4AF37] hover:bg-[#E5C65C] text-[#070709] text-xs font-bold whitespace-nowrap"
            >
              Deposit Crypto
            </button>

            {notifDrawerOpen && (
              <div className="absolute right-0 top-12 w-[calc(100vw-2rem)] sm:w-[400px] max-h-[75vh] flex flex-col rounded-xl border border-[#D4AF37]/40 bg-[#0D0E13] shadow-2xl z-50 overflow-hidden">
                <div className="px-4 py-3 border-b border-white/10 bg-[#12100B] flex items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-bold text-[#F5E1A4]">CCI Notifications Center</p>
                    <p className="text-[11px] text-[#9CA3AF]">
                      {dashboard.unreadNotifications} unread alerts
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {dashboard.unreadNotifications > 0 && (
                      <button
                        type="button"
                        onClick={() => void handleMarkNotificationsRead()}
                        className="text-[11px] font-semibold text-[#D4AF37] hover:underline"
                      >
                        Mark all read
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setNotifDrawerOpen(false)}
                      aria-label="Close notifications"
                      className="p-1 rounded text-[#9CA3AF] hover:text-white"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>
                <div className="overflow-y-auto divide-y divide-white/10">
                  {dashboard.notifications.length === 0 ? (
                    <p className="p-4 text-xs text-[#9CA3AF]">No notifications recorded yet.</p>
                  ) : (
                    dashboard.notifications.slice(0, 15).map((n) => (
                      <div
                        key={n.id}
                        className={`p-3.5 text-xs space-y-1 ${
                          n.isRead ? 'bg-transparent' : 'bg-[#D4AF37]/[0.05]'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="font-semibold text-white">{n.title}</span>
                          {n.statusLabel && (
                            <span className="px-1.5 py-0.5 rounded bg-white/10 text-[10px] font-semibold text-[#F5E1A4] shrink-0">
                              {n.statusLabel}
                            </span>
                          )}
                        </div>
                        <p className="text-[#C7CDD8] leading-relaxed">{n.message}</p>
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-[#9CA3AF] pt-0.5">
                          <span className="uppercase tracking-wider text-[#D4AF37]">
                            {n.category}
                            {n.reference ? ` · ${n.reference}` : ''}
                          </span>
                          <span>{new Date(n.createdAt).toLocaleString()}</span>
                        </div>
                      </div>
                    ))
                  )}
                </div>
                <div className="px-4 py-2.5 border-t border-white/10 bg-[#0A0B0F] text-right">
                  <button
                    type="button"
                    onClick={() => {
                      setNotifDrawerOpen(false);
                      navigateTab('security');
                    }}
                    className="text-xs font-semibold text-[#D4AF37] hover:underline"
                  >
                    Open Full Notifications Log →
                  </button>
                </div>
              </div>
            )}
          </div>
        </header>

        {/* Mobile Drawer */}
        {mobileMenuOpen && (
          <div className="lg:hidden border-b border-white/10 bg-[#0D0E13] px-4 py-3 space-y-1">
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => navigateTab(item.id)}
                className={`w-full min-h-[44px] px-3 rounded-lg text-xs font-semibold flex items-center gap-3 ${
                  activeTab === item.id
                    ? 'bg-[#D4AF37]/15 text-[#F5E1A4]'
                    : 'text-[#C7CDD8] hover:bg-white/5'
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            ))}
          </div>
        )}

        <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-8 py-8">
          {tierLiveNotice && (
            <div
              role="status"
              className={`mb-6 rounded-xl border p-4 flex items-start justify-between gap-4 ${
                tierLiveNotice.isApproved
                  ? 'border-[#D4AF37]/60 bg-[#15120A] cci-card-glow'
                  : 'border-amber-500/40 bg-[#14100B]'
              }`}
            >
              <div className="flex items-start gap-3">
                <Award className="w-5 h-5 text-[#D4AF37] shrink-0 mt-0.5" />
                <div>
                  <p className="text-xs font-bold tracking-wider uppercase text-[#F5E1A4]">
                    {tierLiveNotice.title}
                  </p>
                  <p className="text-xs text-white mt-0.5">{tierLiveNotice.message}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setTierLiveNotice(null)}
                aria-label="Dismiss notification banner"
                className="text-[#9CA3AF] hover:text-white p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* VIEW 1: PERSONALIZED USER DASHBOARD (STRICTLY REAL VERIFIED BALANCES) */}
          {activeTab === 'dashboard' && (
            <div className="space-y-8">
              <section className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-white/10 pb-6">
                <div>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <p className="text-xs font-semibold tracking-[0.16em] text-[#D4AF37]">
                      WELCOME BACK · <span className="font-mono">{user.accountCode}</span>
                    </p>
                    <button
                      type="button"
                      onClick={() => void handleCopyDashUserId()}
                      className="px-2.5 py-1 rounded-md border border-[#D4AF37]/40 bg-[#D4AF37]/10 hover:bg-[#D4AF37]/20 text-[#F5E1A4] text-[11px] font-semibold inline-flex items-center gap-1"
                    >
                      {copiedDashId ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                      {copiedDashId ? 'Copied ID' : 'Copy User ID'}
                    </button>
                  </div>
                  <h1 className="font-display text-3xl sm:text-4xl font-bold text-white mt-1.5">
                    {user.fullName}
                  </h1>
                  <p className="font-mono text-lg sm:text-xl font-bold text-[#F5E1A4] mt-2 tabular-nums">
                    Available Balance: ${fmtUsd(portfolio.verifiedAvailableBalanceUsd)}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => navigateTab('deposit')}
                    className="min-h-[42px] px-4 py-2 rounded-lg bg-[#D4AF37] hover:bg-[#E5C65C] text-[#070709] text-xs font-bold inline-flex items-center gap-1.5"
                  >
                    <ArrowDownLeft className="w-4 h-4" />
                    Deposit
                  </button>
                  <button
                    type="button"
                    onClick={() => navigateTab('withdraw')}
                    className="min-h-[42px] px-4 py-2 rounded-lg border border-[#D4AF37]/50 text-[#F5E1A4] hover:bg-[#D4AF37]/10 text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <ArrowUpRight className="w-4 h-4" />
                    Withdraw
                  </button>
                  <button
                    type="button"
                    onClick={() => navigateTab('investments')}
                    className="min-h-[42px] px-4 py-2 rounded-lg border border-white/20 text-white hover:bg-white/5 text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <Briefcase className="w-4 h-4 text-[#D4AF37]" />
                    Investments
                  </button>
                  <button
                    type="button"
                    onClick={() => setSupportOpen(true)}
                    className="min-h-[42px] px-4 py-2 rounded-lg border border-[#D4AF37]/40 bg-[#14120B] text-[#F5E1A4] hover:bg-[#D4AF37]/15 text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <Headphones className="w-4 h-4 text-[#D4AF37]" />
                    Customer Care
                  </button>
                </div>
              </section>

              {/* 8 Separate Portfolio Summary Metrics (Real vs Projected Strictly Separated) */}
              <section className="space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-lg font-semibold text-white">Investment Portfolio Summary</h2>
                  <span className="text-xs text-[#9CA3AF]">
                    Estimated projections never inflate your Verified Available Balance
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  <div className="rounded-xl border border-[#D4AF37]/40 bg-[#14120B] p-5 space-y-1.5 cci-card-glow">
                    <span className="text-xs text-[#F5E1A4] flex items-center gap-1.5">
                      <Wallet className="w-3.5 h-3.5 text-[#D4AF37]" />
                      Verified Available Balance
                    </span>
                    <p className="font-mono text-2xl font-bold text-white tabular-nums">
                      ${fmtUsd(portfolio.verifiedAvailableBalanceUsd)}
                    </p>
                    <p className="text-[11px] text-[#9CA3AF]">Unallocated real holdings</p>
                  </div>

                  <div className="rounded-xl border border-white/10 bg-[#101116] p-5 space-y-1.5">
                    <span className="text-xs text-[#9CA3AF]">Active Investment Principal</span>
                    <p className="font-mono text-2xl font-bold text-white tabular-nums">
                      ${fmtUsd(portfolio.activeInvestmentPrincipalUsd)}
                    </p>
                    <p className="text-[11px] text-[#9CA3AF]">Confirmed active lock-up capital</p>
                  </div>

                  <div className="rounded-xl border border-white/10 bg-[#101116] p-5 space-y-1.5">
                    <span className="text-xs text-[#9CA3AF]">Realised Investment Earnings</span>
                    <p className="font-mono text-2xl font-bold text-emerald-400 tabular-nums">
                      ${fmtUsd(portfolio.realisedInvestmentEarningsUsd)}
                    </p>
                    <p className="text-[11px] text-[#9CA3AF]">Independently settled &amp; verified</p>
                  </div>

                  <div className="rounded-xl border border-white/10 bg-[#101116] p-5 space-y-1.5">
                    <span className="text-xs text-[#9CA3AF]">Estimated Investment Outcome</span>
                    <p className="font-mono text-2xl font-bold text-amber-300 tabular-nums">
                      ${fmtUsd(portfolio.estimatedInvestmentOutcomeUsd)}
                    </p>
                    <p className="text-[11px] text-[#9CA3AF]">
                      Non-withdrawable mathematical estimate
                    </p>
                  </div>

                  <div className="rounded-xl border border-white/10 bg-[#101116] p-5 space-y-1.5">
                    <span className="text-xs text-[#9CA3AF]">Pending Deposits</span>
                    <p className="font-mono text-2xl font-bold text-white tabular-nums">
                      ${fmtUsd(portfolio.pendingDepositsUsd)}
                    </p>
                    <p className="text-[11px] text-[#9CA3AF]">Awaiting required confirmations</p>
                  </div>

                  <div className="rounded-xl border border-white/10 bg-[#101116] p-5 space-y-1.5">
                    <span className="text-xs text-[#9CA3AF]">Pending Withdrawals</span>
                    <p className="font-mono text-2xl font-bold text-white tabular-nums">
                      ${fmtUsd(portfolio.pendingWithdrawalsUsd)}
                    </p>
                    <p className="text-[11px] text-[#9CA3AF]">Queued in custody verification</p>
                  </div>

                  <div className="rounded-xl border border-[#D4AF37]/30 bg-[#101116] p-5 space-y-1.5">
                    <span className="text-xs text-[#9CA3AF]">Account Tier &amp; Ref Amount</span>
                    <p className="text-lg font-bold text-[#F5E1A4]">
                      {tierSummary.approvedTierDisplay}
                    </p>
                    <p className="font-mono text-xs text-white tabular-nums">
                      Tier Amount: ${fmtUsd(tierSummary.approvedTierReferenceAmountUsd)}{' '}
                      <span className="text-[#9CA3AF]">· {tierSummary.tierStatusLabel}</span>
                    </p>
                    <p className="text-[10px] text-[#9CA3AF]">
                      Reference level only — never added to Available Balance
                    </p>
                  </div>

                </div>
              </section>

              {/* Dedicated Account Tier Section — Tier 1 ($5k), Tier 2 ($30k), Tier 3 ($50k) */}
              <section className="space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <Award className="w-5 h-5 text-[#D4AF37]" />
                      <h2 className="text-lg font-semibold text-white">Account Tier</h2>
                    </div>
                    <p className="text-[11px] text-[#9CA3AF] mt-0.5">
                      Verified deposits determine tier eligibility; formal tier unlocking is
                      completed by an authorised CCI administrator after deposit verification.
                    </p>
                  </div>
                  <p className="text-xs text-[#9CA3AF] shrink-0">
                    Qualification Rule:{' '}
                    <strong className="text-[#F5E1A4]">
                      {tierSummary.qualificationMode === 'cumulative_deposits'
                        ? 'Cumulative Blockchain-Verified Deposits'
                        : 'Current Verified Real Balance'}
                    </strong>{' '}
                    · Qualifying Total:{' '}
                    <span className="font-mono text-white tabular-nums">
                      ${fmtUsd(tierSummary.qualifyingUsdTotal)}
                    </span>
                  </p>
                </div>

                {/* Clear Separation: Approved Tier & Reference Amount vs Verified Available Balance */}
                <div className="rounded-xl border border-[#D4AF37]/45 bg-[#12100A] p-5 cci-card-glow space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    <div className="rounded-lg border border-white/10 bg-[#0B0C10] p-4 space-y-1">
                      <p className="text-[10px] font-bold tracking-[0.16em] text-[#9CA3AF] uppercase">
                        ACCOUNT TIER
                      </p>
                      <p className="text-base font-bold text-[#F5E1A4]">
                        {tierSummary.approvedTierDisplay}
                      </p>
                    </div>
                    <div className="rounded-lg border border-[#D4AF37]/30 bg-[#0B0C10] p-4 space-y-1">
                      <p className="text-[10px] font-bold tracking-[0.16em] text-[#9CA3AF] uppercase">
                        APPROVED TIER AMOUNT
                      </p>
                      <p className="font-mono text-lg font-bold text-white tabular-nums">
                        ${fmtUsd(tierSummary.approvedTierReferenceAmountUsd)}
                      </p>
                      <p className="text-[10px] text-[#D4AF37]">
                        Tier reference value only — NOT spendable or withdrawable
                      </p>
                    </div>
                    <div className="rounded-lg border border-white/10 bg-[#0B0C10] p-4 space-y-1">
                      <p className="text-[10px] font-bold tracking-[0.16em] text-[#9CA3AF] uppercase">
                        TIER STATUS
                      </p>
                      <p
                        className={`text-base font-bold ${
                          tierSummary.approvedTier > 0 ? 'text-emerald-400' : 'text-amber-300'
                        }`}
                      >
                        {tierSummary.tierStatusLabel}
                      </p>
                    </div>
                    <div className="rounded-lg border border-emerald-500/35 bg-[#09120E] p-4 space-y-1">
                      <p className="text-[10px] font-bold tracking-[0.16em] text-emerald-300 uppercase">
                        AVAILABLE BALANCE
                      </p>
                      <p className="font-mono text-lg font-bold text-white tabular-nums">
                        ${fmtUsd(portfolio.verifiedAvailableBalanceUsd)}
                      </p>
                      <p className="text-[10px] text-emerald-300/90">
                        Verified spendable funds only
                      </p>
                    </div>
                  </div>
                  <p className="text-[11px] text-[#C7CDD8]">
                    Note: The Approved Tier Amount represents your configured tier threshold ($5,000
                    / $30,000 / $50,000) and is strictly separate from your Available Balance,
                    verified deposits, and investment principal. It cannot be withdrawn, transferred,
                    or invested.
                  </p>
                </div>

                {tierReqFeedback && (
                  <p
                    className={`rounded-lg border px-4 py-2.5 text-xs ${
                      tierReqFeedback.ok
                        ? 'border-emerald-500/35 bg-emerald-950/25 text-emerald-300'
                        : 'border-rose-500/35 bg-rose-950/25 text-rose-300'
                    }`}
                  >
                    {tierReqFeedback.text}
                  </p>
                )}

                <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                  {tierSummary.tiers.map((tier) => {
                    const isPendingThisTier = tierSummary.pendingRequestedTier === tier.tierNumber;
                    return (
                      <article
                        key={tier.tierNumber}
                        className={`rounded-xl border p-5 space-y-4 ${
                          tier.unlocked
                            ? 'border-[#D4AF37]/60 bg-[#14120B] cci-card-glow'
                            : isPendingThisTier
                              ? 'border-amber-400/50 bg-[#15120A]'
                              : tier.eligible
                                ? 'border-amber-500/40 bg-[#13110B]'
                                : 'border-white/10 bg-[#101116]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold tracking-widest text-[#D4AF37]">
                            {tier.name.toUpperCase()}
                          </span>
                          {tier.unlocked ? (
                            <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-400">
                              <CheckCircle2 className="w-4 h-4" />
                              Approved · Unlocked
                            </span>
                          ) : isPendingThisTier ? (
                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-300">
                              <Clock className="w-3.5 h-3.5" />
                              Pending Admin Approval
                            </span>
                          ) : tier.eligible ? (
                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-300">
                              <Clock className="w-3.5 h-3.5" />
                              Eligible · Ready for Review
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-xs text-[#9CA3AF]">
                              <Lock className="w-3.5 h-3.5" />
                              Not Qualified
                            </span>
                          )}
                        </div>

                        <div className="space-y-1">
                          <p className="text-xs text-[#9CA3AF]">
                            Required Qualifying Deposit / Tier Reference Amount
                          </p>
                          <p className="font-mono text-2xl font-bold text-white tabular-nums">
                            ${tier.requiredDepositUsd.toLocaleString('en-US')}.00
                          </p>
                          <p className="text-[11px] text-[#C7CDD8]">{tier.benefits}</p>
                        </div>

                        <div className="space-y-1.5 text-xs">
                          <div className="flex justify-between">
                            <span className="text-[#9CA3AF]">Verified Qualifying Total</span>
                            <span className="font-mono text-white tabular-nums">
                              ${fmtUsd(tier.currentQualifyingUsd)}
                            </span>
                          </div>
                          <div className="h-2 w-full rounded-full bg-white/10 overflow-hidden">
                            <div
                              className={`h-full transition-all ${
                                tier.unlocked
                                  ? 'bg-emerald-400'
                                  : tier.eligible
                                    ? 'bg-amber-400'
                                    : 'bg-[#D4AF37]'
                              }`}
                              style={{ width: `${tier.progressPercent}%` }}
                            />
                          </div>
                          <div className="flex justify-between text-[11px] text-[#9CA3AF]">
                            <span>
                              {tier.unlocked
                                ? 'Approved & unlocked by administrator'
                                : isPendingThisTier
                                  ? 'Review request queued for administrator'
                                  : tier.eligible
                                    ? 'Threshold met — request administrator approval'
                                    : `$${fmtUsd(tier.remainingUsd)} remaining`}
                            </span>
                            <span className="font-mono tabular-nums">{tier.progressPercent}%</span>
                          </div>
                        </div>

                        {!tier.unlocked && (
                          <div className="pt-1">
                            {isPendingThisTier ? (
                              <div className="rounded-lg border border-amber-500/35 bg-amber-950/20 px-3 py-2 text-[11px] text-amber-200 text-center font-semibold">
                                Tier {tier.tierNumber} Review Requested — Updates Live Upon Approval
                              </div>
                            ) : (
                              <button
                                type="button"
                                disabled={
                                  tierReqBusy !== null ||
                                  Boolean(tierSummary.pendingRequestedTier)
                                }
                                onClick={() => void handleRequestTierApproval(tier.tierNumber)}
                                className="w-full min-h-[38px] px-3 rounded-lg border border-[#D4AF37]/50 text-[#F5E1A4] hover:bg-[#D4AF37]/15 disabled:opacity-45 text-xs font-semibold transition-colors"
                              >
                                {tierReqBusy === tier.tierNumber
                                  ? 'Submitting Request...'
                                  : `Request Tier ${tier.tierNumber} Approval`}
                              </button>
                            )}
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>

                {tierSummary.approvalHistory.length > 0 && (
                  <div className="rounded-xl border border-white/10 bg-[#101116] p-5 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-sm font-semibold text-white">
                        Tier Approval &amp; Activity History
                      </h3>
                      <button
                        type="button"
                        onClick={() => navigateTab('transactions')}
                        className="text-xs font-semibold text-[#D4AF37] hover:underline"
                      >
                        View in Full Activity Ledger →
                      </button>
                    </div>
                    <div className="space-y-2">
                      {tierSummary.approvalHistory.slice(0, 4).map((h) => (
                        <div
                          key={h.id}
                          className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-lg border border-white/10 bg-[#0B0C10] px-4 py-2.5 text-xs"
                        >
                          <div className="space-y-0.5">
                            <p className="font-semibold text-white">
                              {h.status === 'approved'
                                ? `Tier ${h.approvedTier} — APPROVED`
                                : h.status === 'rejected'
                                  ? `Tier ${h.requestedTier} Request Not Approved`
                                  : `Tier ${h.requestedTier} Approval Requested`}{' '}
                              <span className="font-mono text-[#F5E1A4]">({h.reference})</span>
                            </p>
                            <p className="text-[11px] text-[#9CA3AF]">
                              Previous: Tier {h.previousTier} · Approved Tier Reference Amount: $
                              {fmtUsd(h.tierReferenceAmountUsd)} (Non-Spendable)
                              {h.adminEmail ? ` · Reviewed by ${h.adminEmail}` : ''}
                            </p>
                          </div>
                          <div className="text-left sm:text-right shrink-0">
                            <span
                              className={`text-xs font-semibold block ${
                                h.status === 'approved'
                                  ? 'text-emerald-400'
                                  : h.status === 'rejected'
                                    ? 'text-rose-400'
                                    : 'text-amber-300'
                              }`}
                            >
                              {h.status === 'approved'
                                ? 'Unlocked'
                                : h.status === 'rejected'
                                  ? 'Rejected'
                                  : 'Pending Review'}
                            </span>
                            <span className="text-[10px] text-[#9CA3AF] font-mono">
                              {new Date(h.approvedAt || h.updatedAt).toLocaleString()}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </section>

              {/* Portfolio Overview (4 Official Assets) */}
              <section className="space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-lg font-semibold text-white">
                    Cryptocurrency Wallets (BTC, ETH, SOL, XRP)
                  </h2>
                  <button
                    type="button"
                    onClick={() => navigateTab('deposit')}
                    className="text-xs font-semibold text-[#D4AF37] hover:underline"
                  >
                    View Deposit QR Codes →
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  {dashboard.holdings.map((h) => {
                    const quote = markets.find((m) => m.ticker === h.ticker);
                    return (
                      <div
                        key={h.ticker}
                        className="rounded-xl border border-white/10 bg-[#101116] p-5 space-y-3"
                      >
                        <div className="flex items-center gap-3">
                          <CryptoAssetIcon ticker={h.ticker} size={34} />
                          <div>
                            <p className="text-sm font-semibold text-white">
                              {h.name} ({h.ticker})
                            </p>
                            <p className="text-[11px] text-[#9CA3AF]">{h.network}</p>
                          </div>
                        </div>
                        <div className="pt-1">
                          <p className="font-mono text-lg font-bold text-white tabular-nums">
                            {h.realAmount.toFixed(6)} {h.ticker}
                          </p>
                          <p className="font-mono text-xs text-[#9CA3AF] tabular-nums">
                            {h.realUsdValue !== null
                              ? `$${h.realUsdValue.toFixed(2)} USD`
                              : 'Spot valuation pending'}
                          </p>
                        </div>
                        <div className="border-t border-white/10 pt-2.5 flex items-center justify-between text-[11px]">
                          <span className="text-[#9CA3AF] font-mono tabular-nums">
                            {quote?.priceUsd
                              ? `$${quote.priceUsd.toLocaleString('en-US', { maximumFractionDigits: 4 })}`
                              : 'Market —'}
                          </span>
                          <button
                            type="button"
                            onClick={() => navigateTab('deposit')}
                            className="text-[#D4AF37] font-semibold hover:underline"
                          >
                            Deposit
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>

              {/* Recent Transactions + Legal/Custody Disclosures + Notifications */}
              <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <div className="lg:col-span-7 rounded-xl border border-white/10 bg-[#101116] p-6 space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="text-base font-semibold text-white">Recent Verified Ledger</h3>
                    <button
                      type="button"
                      onClick={() => navigateTab('transactions')}
                      className="text-xs text-[#D4AF37] hover:underline"
                    >
                      View Full Ledger
                    </button>
                  </div>
                  {dashboard.transactions.length === 0 ? (
                    <p className="text-xs text-[#9CA3AF] py-4">
                      No transactions recorded yet. Select Deposit to view your four official CCI
                      vault addresses and QR codes.
                    </p>
                  ) : (
                    <div className="space-y-3">
                      {dashboard.transactions.slice(0, 5).map((tx) => (
                        <div
                          key={tx.id}
                          className="flex items-center justify-between gap-3 border-b border-white/10 pb-2.5 text-xs"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <CryptoAssetIcon ticker={tx.ticker} size={26} />
                            <div className="min-w-0">
                              <p className="font-semibold text-white truncate">
                                {tx.description}
                              </p>
                              <p className="text-[11px] text-[#9CA3AF] font-mono">
                                {tx.reference} · {tx.status}
                              </p>
                            </div>
                          </div>
                          <span className="font-mono font-semibold text-[#F5E1A4] tabular-nums shrink-0">
                            {tx.amount} {tx.ticker}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="lg:col-span-5 space-y-5">
                  <div className="rounded-xl border border-white/10 bg-[#101116] p-6 space-y-2.5">
                    <h3 className="text-base font-semibold text-white">
                      Custody, Risk &amp; Compliance Notice
                    </h3>
                    <p className="text-xs text-[#C7CDD8] leading-relaxed">
                      Crypto Cloud Investments supports Bitcoin (BTC), Ethereum (ETH), Solana (SOL),
                      and XRP exclusively. Cryptocurrency values fluctuate, past performance is not
                      a guarantee of future returns, and deposits must confirm on-chain before
                      counting toward Available Balance or Account Tiers.
                    </p>
                    <div className="flex gap-4 pt-1">
                      <button
                        type="button"
                        onClick={() => navigateTab('investments')}
                        className="text-xs font-semibold text-[#D4AF37] hover:underline"
                      >
                        Investment Plans →
                      </button>
                      <button
                        type="button"
                        onClick={() => navigateTab('markets')}
                        className="text-xs font-semibold text-[#D4AF37] hover:underline"
                      >
                        Live Markets →
                      </button>
                    </div>
                  </div>

                  <div className="rounded-xl border border-white/10 bg-[#101116] p-6 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-base font-semibold text-white">Recent Notifications</h3>
                      <div className="flex items-center gap-3">
                        {dashboard.unreadNotifications > 0 && (
                          <button
                            type="button"
                            onClick={() => void handleMarkNotificationsRead()}
                            className="text-xs text-[#9CA3AF] hover:text-white"
                          >
                            Mark Read
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => navigateTab('security')}
                          className="text-xs text-[#D4AF37] hover:underline"
                        >
                          Manage Alerts
                        </button>
                      </div>
                    </div>
                    {dashboard.notifications.slice(0, 4).map((n) => (
                      <div
                        key={n.id}
                        className="text-xs border-b border-white/10 pb-2.5 last:border-b-0 space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <p className="font-semibold text-white">{n.title}</p>
                          {n.statusLabel && (
                            <span className="px-1.5 py-0.5 rounded bg-white/10 text-[10px] text-[#F5E1A4] shrink-0">
                              {n.statusLabel}
                            </span>
                          )}
                        </div>
                        <p className="text-[#9CA3AF] line-clamp-2">{n.message}</p>
                        <p className="text-[10px] text-[#9CA3AF] font-mono">
                          {n.reference ? `${n.reference} · ` : ''}
                          {new Date(n.createdAt).toLocaleString()}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              </section>
            </div>
          )}

          {/* VIEW 2: CRYPTOCURRENCY INVESTMENTS */}
          {activeTab === 'investments' && (
            <InvestmentsView
              token={token}
              holdings={dashboard.holdings}
              markets={markets}
              investments={dashboard.investments}
              settings={dashboard.platformSettings}
              onRefreshDashboard={fetchDashboard}
              onGoDeposit={() => navigateTab('deposit')}
            />
          )}

          {/* VIEW 3: DEPOSIT WALLETS & QR CODES */}
          {activeTab === 'deposit' && (
            <div className="space-y-8">
              <div className="border-b border-white/10 pb-5">
                <h2 className="font-display text-2xl sm:text-3xl font-bold text-white">
                  Official Cryptocurrency Deposit Wallets
                </h2>
                <p className="text-xs sm:text-sm text-[#9CA3AF] mt-1">
                  Scan the verified QR code or copy the complete vault address below. After
                  broadcasting, submit your transaction hash to verify confirmations on-chain.
                </p>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {dashboard.wallets.map((wallet) => {
                  const latestDep = dashboard.transactions.find(
                    (t) => t.txType === 'deposit' && t.ticker === wallet.ticker,
                  );
                  return (
                    <QrCodeCard
                      key={wallet.ticker}
                      wallet={wallet}
                      latestDepositStatus={
                        latestDep
                          ? `${latestDep.status.toUpperCase()} · ${latestDep.amount} ${latestDep.ticker}`
                          : undefined
                      }
                      onRegisterIntent={handleRegisterDepositIntent}
                      onVerifyDepositHash={handleVerifyDepositHash}
                      xrpTagLiveNote={wallet.ticker === 'XRP' ? xrpLiveTagNote : null}
                    />
                  );
                })}
              </div>

              <section className="rounded-xl border border-white/10 bg-[#101116] p-6 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h3 className="text-base font-semibold text-white">
                      Your Deposit Requests &amp; Verification Status
                    </h3>
                    <p className="text-xs text-[#9CA3AF]">
                      Registered deposit references and on-chain verification progress linked to{' '}
                      <span className="font-mono text-[#F5E1A4]">{user.accountCode}</span>.
                    </p>
                  </div>
                </div>
                {dashboard.depositRequests.length === 0 ? (
                  <p className="text-xs text-[#9CA3AF]">
                    No deposit intents or verification submissions recorded yet. Select a target Tier
                    on any wallet card above to register a traceable deposit
                    reference before sending.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead>
                        <tr className="border-b border-white/10 text-[#9CA3AF]">
                          <th className="py-2 pr-3">Reference</th>
                          <th className="py-2 pr-3">Asset</th>
                          <th className="py-2 pr-3">Amount &amp; Valuation</th>
                          <th className="py-2 pr-3">Target</th>
                          <th className="py-2 pr-3">Confirmations</th>
                          <th className="py-2">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/10">
                        {dashboard.depositRequests.map((req) => (
                          <tr key={req.id}>
                            <td className="py-2.5 pr-3 font-mono text-[#F5E1A4]">{req.reference}</td>
                            <td className="py-2.5 pr-3">
                              {req.ticker} <span className="text-[#9CA3AF]">({req.network})</span>
                            </td>
                            <td className="py-2.5 pr-3 font-mono">
                              {(req.verifiedAmount ?? req.intendedAmount ?? 0).toFixed(6)}{' '}
                              {req.ticker}
                              {req.estimatedUsdValue !== null && (
                                <span className="block text-[10px] text-[#9CA3AF]">
                                  ~${fmtUsd(req.estimatedUsdValue)} USD
                                </span>
                              )}
                            </td>
                            <td className="py-2.5 pr-3 text-[11px] text-[#C7CDD8]">
                              {req.intendedTier > 0 ? `Tier ${req.intendedTier}` : 'Standard'}
                            </td>
                            <td className="py-2.5 pr-3 font-mono">
                              {req.confirmations}/{req.requiredConfirmations}
                            </td>
                            <td className="py-2.5">
                              <span
                                className={`inline-block px-2 py-0.5 rounded text-[11px] font-semibold ${
                                  req.verificationStatus === 'Deposit credited'
                                    ? 'bg-emerald-950/60 text-emerald-300 border border-emerald-500/30'
                                    : req.verificationStatus ===
                                        'Deposit rejected or requiring investigation'
                                      ? 'bg-rose-950/60 text-rose-300 border border-rose-500/30'
                                      : 'bg-amber-950/50 text-amber-200 border border-amber-500/30'
                                }`}
                              >
                                {req.verificationStatus}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>

              <section className="rounded-xl border border-[#D4AF37]/35 bg-[#14120C] p-6 space-y-2">
                <h3 className="text-sm font-bold tracking-wider text-[#D4AF37]">
                  MORE WALLETS COMING SOON!
                </h3>
                <p className="text-xs sm:text-sm text-[#E5E7EB] leading-relaxed">
                  We are continuously improving Crypto Cloud Investments. Additional supported
                  cryptocurrency wallets and networks may be introduced in future updates. Stay
                  tuned for more options.
                </p>
              </section>
            </div>
          )}

          {/* VIEW 5: WITHDRAWALS */}
          {activeTab === 'withdraw' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-6 rounded-xl border border-white/10 bg-[#101116] p-6 space-y-5">
                <div>
                  <h2 className="font-display text-2xl font-bold text-white">
                    Request Cryptocurrency Withdrawal
                  </h2>
                  <p className="text-xs text-[#9CA3AF] mt-1 leading-relaxed">
                    Withdrawals are reviewed against your verified available balance, destination
                    details, network fees, and account security checks.
                  </p>
                </div>

                {!wdReview ? (
                  <div className="space-y-4">
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                      {dashboard.wallets.map((w) => (
                        <button
                          key={w.ticker}
                          type="button"
                          onClick={() => setWdTicker(w.ticker)}
                          className={`p-3 rounded-xl border flex items-center gap-2 text-xs font-semibold transition-colors ${
                            wdTicker === w.ticker
                              ? 'border-[#D4AF37] bg-[#19160C] text-[#F5E1A4]'
                              : 'border-white/10 bg-[#0A0B0F] text-white'
                          }`}
                        >
                          <CryptoAssetIcon ticker={w.ticker} size={24} />
                          <span>{w.ticker}</span>
                        </button>
                      ))}
                    </div>

                    {selectedWdWallet && (
                      <div className="text-xs text-[#C7CDD8] space-y-1 bg-[#08090C] border border-white/10 rounded-lg p-3">
                        <p>
                          Network: <strong className="text-white">{selectedWdWallet.network}</strong>
                        </p>
                        <p>
                          Available Real Balance:{' '}
                          <strong className="font-mono text-[#F5E1A4]">
                            {(
                              dashboard.holdings.find((h) => h.ticker === wdTicker)?.realAmount ?? 0
                            ).toFixed(6)}{' '}
                            {wdTicker}
                          </strong>
                        </p>
                        <p>
                          Disclosed Network Fee:{' '}
                          <strong className="font-mono">
                            {selectedWdWallet.estimatedFee} {wdTicker}
                          </strong>
                        </p>
                      </div>
                    )}

                    <div>
                      <label className="block text-xs text-[#9CA3AF] mb-1">
                        Destination Wallet Address
                      </label>
                      <input
                        type="text"
                        value={wdAddress}
                        onChange={(e) => setWdAddress(e.target.value)}
                        placeholder={`Enter ${wdTicker} destination address`}
                        className="w-full min-h-[42px] px-3.5 rounded-lg border border-white/15 bg-[#08090C] font-mono text-xs text-white"
                      />
                    </div>

                    {wdTicker === 'XRP' && (
                      <div>
                        <label className="block text-xs text-[#9CA3AF] mb-1">
                          Destination Tag (if required by recipient)
                        </label>
                        <input
                          type="text"
                          value={wdTag}
                          onChange={(e) => setWdTag(e.target.value)}
                          placeholder="Optional numeric destination tag"
                          className="w-full min-h-[42px] px-3.5 rounded-lg border border-white/15 bg-[#08090C] font-mono text-xs text-white"
                        />
                      </div>
                    )}

                    <div>
                      <label className="block text-xs text-[#9CA3AF] mb-1">
                        Withdrawal Amount ({wdTicker})
                      </label>
                      <input
                        type="number"
                        step="any"
                        min="0"
                        value={wdAmount}
                        onChange={(e) => setWdAmount(e.target.value)}
                        placeholder="0.00"
                        className="w-full min-h-[42px] px-3.5 rounded-lg border border-white/15 bg-[#08090C] font-mono text-xs text-white"
                      />
                    </div>

                    <button
                      type="button"
                      disabled={!wdAddress.trim() || !wdAmount || Number(wdAmount) <= 0}
                      onClick={() => setWdReview(true)}
                      className="w-full min-h-[44px] rounded-lg bg-[#D4AF37] hover:bg-[#E5C65C] disabled:opacity-45 text-[#070709] text-xs font-bold"
                    >
                      Review Withdrawal Request
                    </button>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div className="rounded-lg border border-[#D4AF37]/35 bg-[#15130B] p-4 space-y-1.5 text-xs">
                      <p className="font-semibold text-[#F5E1A4]">Confirm Withdrawal Request</p>
                      <p className="text-white">
                        Asset: {wdTicker} ({selectedWdWallet?.network})
                      </p>
                      <p className="text-[#D1D5DB] font-mono break-all">To: {wdAddress}</p>
                      <p className="text-[#D1D5DB] font-mono">
                        Amount: {wdAmount} {wdTicker} + Fee {selectedWdWallet?.estimatedFee}{' '}
                        {wdTicker}
                      </p>
                    </div>
                    <div className="flex gap-3">
                      <button
                        type="button"
                        onClick={() => setWdReview(false)}
                        className="min-h-[42px] px-4 rounded-lg border border-white/15 text-xs text-white"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        disabled={wdBusy}
                        onClick={() => void handleSubmitWithdrawal()}
                        className="min-h-[42px] px-5 rounded-lg bg-[#D4AF37] text-[#070709] text-xs font-bold"
                      >
                        {wdBusy ? 'Submitting...' : 'Confirm Withdrawal'}
                      </button>
                    </div>
                  </div>
                )}

                {wdFeedback && (
                  <p className={`text-xs ${wdFeedback.ok ? 'text-emerald-400' : 'text-rose-400'}`}>
                    {wdFeedback.text}
                  </p>
                )}
              </div>

              <div className="lg:col-span-6 rounded-xl border border-white/10 bg-[#101116] p-6 space-y-4">
                <h3 className="text-base font-semibold text-white">Withdrawal Tracking</h3>
                {dashboard.withdrawals.length === 0 ? (
                  <p className="text-xs text-[#9CA3AF]">No withdrawal requests submitted yet.</p>
                ) : (
                  <div className="space-y-3 text-xs">
                    {dashboard.withdrawals.map((w) => (
                      <div key={w.id} className="border-b border-white/10 pb-3 space-y-1">
                        <div className="flex justify-between">
                          <span className="font-mono text-[#F5E1A4]">{w.reference}</span>
                          <span className="capitalize font-semibold text-white">{w.status}</span>
                        </div>
                        <p className="font-mono text-white">
                          {w.amount} {w.ticker} → {w.destinationAddress}
                        </p>
                        <p className="text-[11px] text-[#9CA3AF]">
                          Fee: {w.fee} {w.ticker} ·{' '}
                          {w.txHash ? `Hash: ${w.txHash}` : 'Awaiting custody confirmation'}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* VIEW 6: MARKETS */}
          {activeTab === 'markets' && (
            <MarketPage
              quotes={markets}
              unavailable={marketsUnavailable}
              message={marketsMsg}
              loading={loadingMarkets}
              holdings={dashboard.holdings}
              onRefresh={() => void fetchMarkets()}
              onGoDeposit={() => navigateTab('deposit')}
            />
          )}

          {/* VIEW 8: TRANSACTIONS */}
          {activeTab === 'transactions' && (
            <TransactionsView
              transactions={dashboard.transactions}
              tierApprovals={dashboard.tierApprovals || dashboard.tierSummary.approvalHistory || []}
              onGoDeposit={() => navigateTab('deposit')}
            />
          )}

          {/* VIEW 9: CUSTOMER CARE (STRICTLY OPTION A: AI SUPPORT & OPTION B: SUBMIT TICKET) */}
          {activeTab === 'support' && (
            <div className="max-w-3xl mx-auto">
              <CustomerCarePanel
                embedded
                token={token}
                user={user}
                initialHumanAvailable={dashboard.humanSupportAvailable ?? true}
                preset={supportPreset}
                onConsumePreset={() => setSupportPreset(null)}
              />
            </div>
          )}

          {/* VIEW 10: PROFILE, SECURITY & SUPPORT */}
          {activeTab === 'security' && (
            <ProfileSecurityView
              user={user}
              token={token}
              notifications={dashboard.notifications}
              loginHistory={dashboard.loginHistory}
              sessions={dashboard.sessions}
              onRefreshDashboard={fetchDashboard}
              onLogout={() => void handleLogout()}
              onOpenSupport={() => {
                setSupportPreset({ tab: 'ai' });
                navigateTab('support');
              }}
            />
          )}

          {/* VIEW 11: ADMIN CONSOLE (SERVER-VERIFIED ADMIN ROLE ONLY) */}
          {activeTab === 'admin' && user.role === 'admin' && (
            <AdminConsoleView
              token={token}
              onRefreshDashboard={fetchDashboard}
              refreshSignal={adminRefreshTick}
            />
          )}
        </main>

        <footer className="border-t border-white/10 bg-[#0A0B0F] px-4 sm:px-8 py-4">
          <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-[#9CA3AF]">
            <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2">
              <span className="font-semibold text-[#F5E1A4]">CRYPTO CLOUD INVESTMENTS</span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1.5">
                <Mail className="w-3.5 h-3.5 text-[#D4AF37]" />
                Official Contact:{' '}
                <a
                  href={`mailto:${dashboard.platformSettings?.officialContactEmail || 'cryptocloudinvestment18@gmail.com'}`}
                  className="font-mono text-[#D4AF37] hover:text-[#F5E1A4] underline underline-offset-2"
                >
                  {dashboard.platformSettings?.officialContactEmail ||
                    'cryptocloudinvestment18@gmail.com'}
                </a>
              </span>
            </div>
            <div className="flex items-center gap-4">
              <button
                type="button"
                onClick={() => setSupportOpen(true)}
                className="text-[#D4AF37] hover:underline font-medium"
              >
                24/7 Customer Care
              </button>
              <span className="text-[11px] font-mono">BTC · ETH · SOL · XRP</span>
            </div>
          </div>
        </footer>
      </div>
    </div>
    {supportWidget}
    </>
  );
}
