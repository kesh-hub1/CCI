import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  BookOpen,
  Check,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  Menu,
  ShieldAlert,
  ShieldCheck,
  UserPlus,
  X,
} from 'lucide-react';
import type {
  EmailVerificationChallengeInfo,
  OAuthLinkChallengeInfo,
} from '../../shared/types';
import {
  consumeFirebaseGoogleRedirectResult,
  signInWithFirebaseGooglePopup,
  startFirebaseGoogleRedirect,
  type FirebaseClientConfig,
} from '../lib/firebaseAuth';
import { CryptoBackdrop } from './CryptoBackdrop';
import {
  AppleOfficialLogo,
  CciLogo,
  CryptoAssetIcon,
  GoogleOfficialLogo,
} from './CryptoIcons';
import { EmailVerificationScreen } from './EmailVerificationScreen';

interface ProviderStatus {
  googleConfigured: boolean;
  directGoogleOAuthConfigured?: boolean;
  firebaseGoogleConfigured?: boolean;
  firebaseConfig?: FirebaseClientConfig | null;
  googleClientId: string | null;
  appleConfigured: boolean;
  appleServerTokenConfigured?: boolean;
  googleCallbackUrl: string;
  appleCallbackUrl: string;
  devOrigin?: string;
  sharedOrigin?: string;
  emailConfigured?: boolean;
  emailProvider?: string;
  officialContactEmail?: string;
  adminEmail: string;
  adminClaimed: boolean;
}

interface AuthViewsProps {
  onAuthenticated: (token: string) => void;
  onOpenIntro?: () => void;
  onOpenSupport?: (preset?: { tab?: 'ai' | 'ticket'; category?: string }) => void;
  initialLinkChallenge?: OAuthLinkChallengeInfo | null;
  initialVerificationChallenge?: EmailVerificationChallengeInfo | null;
  initialAuthError?: string | null;
  initialAuthInfo?: string | null;
  onConsumeInitialAuthState?: () => void;
}

type AuthScreenMode = 'landing' | 'register' | 'login' | 'forgot' | 'admin-claim';

declare global {
  interface Window {
    google?: {
      accounts?: {
        id?: {
          initialize: (config: {
            client_id: string;
            callback: (resp: { credential?: string }) => void;
            auto_select?: boolean;
            cancel_on_tap_outside?: boolean;
            itp_support?: boolean;
          }) => void;
          renderButton: (
            parent: HTMLElement,
            options: {
              theme?: 'outline' | 'filled_black' | 'filled_blue';
              size?: 'large' | 'medium' | 'small';
              text?: 'signin_with' | 'signup_with' | 'continue_with' | 'signin';
              shape?: 'rectangular' | 'pill' | 'circle' | 'square';
              width?: number;
            },
          ) => void;
        };
      };
    };
  }
}

export function AuthViews({
  onAuthenticated,
  onOpenIntro,
  onOpenSupport,
  initialLinkChallenge,
  initialVerificationChallenge,
  initialAuthError,
  initialAuthInfo,
  onConsumeInitialAuthState,
}: AuthViewsProps) {
  const [mode, setMode] = useState<AuthScreenMode>('landing');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [providers, setProviders] = useState<ProviderStatus | null>(null);
  const [oauthBusy, setOauthBusy] = useState<'google' | 'apple' | null>(null);
  const [oauthNotice, setOauthNotice] = useState<{
    provider: 'Google' | 'Apple';
    origins: string[];
    callbacks: string[];
    vars: string[];
  } | null>(null);
  const [popupBlockedFallback, setPopupBlockedFallback] = useState<{
    provider: 'Google' | 'Apple';
    redirectUrl: string;
  } | null>(null);
  const [copiedUri, setCopiedUri] = useState<string | null>(null);

  // Explicit Account Link Verification Challenge (Zero Auto-Merge)
  const [linkChallenge, setLinkChallenge] = useState<OAuthLinkChallengeInfo | null>(null);
  const [verificationChallenge, setVerificationChallenge] =
    useState<EmailVerificationChallengeInfo | null>(null);
  const [linkPassword, setLinkPassword] = useState('');
  const [linkTotpCode, setLinkTotpCode] = useState('');
  const [linkVerificationCode, setLinkVerificationCode] = useState('');

  // Legal Policy & Contact Us Modals
  const [legalModal, setLegalModal] = useState<'terms' | 'privacy' | null>(null);
  const [contactModalOpen, setContactModalOpen] = useState(false);

  // Registration state
  const [regName, setRegName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirm, setRegConfirm] = useState('');
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [acceptedPrivacy, setAcceptedPrivacy] = useState(false);

  // Login state
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [totpCode, setTotpCode] = useState('');
  const [requiresTwoFactor, setRequiresTwoFactor] = useState(false);

  // Password reset state
  const [resetEmail, setResetEmail] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [resetNewPass, setResetNewPass] = useState('');
  const [resetRequested, setResetRequested] = useState(false);

  // First-run admin claim state
  const [claimEmail, setClaimEmail] = useState('');
  const [claimPassword, setClaimPassword] = useState('');
  const [claimConfirm, setClaimConfirm] = useState('');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const [vaultImgError, setVaultImgError] = useState(false);

  const popupPollRef = useRef<number | null>(null);
  const gisContainerRef = useRef<HTMLDivElement | null>(null);

  const clearPopupMonitor = () => {
    if (popupPollRef.current !== null) {
      window.clearInterval(popupPollRef.current);
      popupPollRef.current = null;
    }
  };

  useEffect(() => {
    return () => clearPopupMonitor();
  }, []);

  useEffect(() => {
    if (initialVerificationChallenge) {
      setVerificationChallenge(initialVerificationChallenge);
      setLinkChallenge(null);
      setError(null);
      onConsumeInitialAuthState?.();
    } else if (initialLinkChallenge) {
      setLinkChallenge(initialLinkChallenge);
      setError(null);
      onConsumeInitialAuthState?.();
    } else if (initialAuthError) {
      setError(initialAuthError);
      onConsumeInitialAuthState?.();
    } else if (initialAuthInfo) {
      setInfoMessage(initialAuthInfo);
      onConsumeInitialAuthState?.();
    }
  }, [
    initialVerificationChallenge,
    initialLinkChallenge,
    initialAuthError,
    initialAuthInfo,
    onConsumeInitialAuthState,
  ]);

  const submitFirebaseGoogleIdToken = async (idToken: string) => {
    setError(null);
    setBusy(true);
    try {
      const res = await fetch('/api/auth/google/firebase', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      });
      const data = (await res.json()) as {
        token?: string;
        linkRequired?: boolean;
        challenge?: OAuthLinkChallengeInfo;
        verificationRequired?: boolean;
        verificationChallenge?: EmailVerificationChallengeInfo;
        error?: string;
      };
      if (data.verificationRequired && data.verificationChallenge) {
        setVerificationChallenge(data.verificationChallenge);
        setLinkChallenge(null);
        setError(null);
        return;
      }
      if (data.linkRequired && data.challenge) {
        setLinkChallenge(data.challenge);
        return;
      }
      if (!res.ok || !data.token) {
        setError(data.error || 'Google authentication could not be verified.');
        return;
      }
      onAuthenticated(data.token);
    } catch {
      setError('Network error while verifying Google authentication.');
    } finally {
      setBusy(false);
    }
  };

  const loadProviders = async () => {
    try {
      const res = await fetch('/api/auth/providers');
      if (res.ok) {
        const data = (await res.json()) as ProviderStatus;
        setProviders(data);
        setClaimEmail(data.adminEmail);
        if (data.firebaseGoogleConfigured && data.firebaseConfig) {
          const redirectRes = await consumeFirebaseGoogleRedirectResult(data.firebaseConfig);
          if (redirectRes?.status === 'success') {
            await submitFirebaseGoogleIdToken(redirectRes.idToken);
          } else if (redirectRes?.status === 'cancelled') {
            setInfoMessage(redirectRes.message);
          } else if (redirectRes?.status === 'error') {
            setError(redirectRes.message);
          }
        }
      }
    } catch {
      // ignore network fetch error on mount
    }
  };

  useEffect(() => {
    void loadProviders();
  }, []);

  // Google Identity Services fallback button when only GOOGLE_CLIENT_ID is present (without Client Secret)
  useEffect(() => {
    if (!providers?.googleClientId || providers.googleConfigured || !gisContainerRef.current) {
      return;
    }

    let cancelled = false;
    const renderGisButton = () => {
      if (cancelled || !gisContainerRef.current || !window.google?.accounts?.id) return;
      gisContainerRef.current.innerHTML = '';
      window.google.accounts.id.initialize({
        client_id: providers.googleClientId!,
        auto_select: false,
        cancel_on_tap_outside: true,
        itp_support: true,
        callback: async (response) => {
          if (!response.credential) {
            setError('Google sign-in was cancelled.');
            return;
          }
          setError(null);
          setBusy(true);
          try {
            const res = await fetch('/api/auth/google/id-token', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ credential: response.credential }),
            });
            const data = (await res.json()) as {
              token?: string;
              linkRequired?: boolean;
              challenge?: OAuthLinkChallengeInfo;
              verificationRequired?: boolean;
              verificationChallenge?: EmailVerificationChallengeInfo;
              error?: string;
            };
            if (data.verificationRequired && data.verificationChallenge) {
              setVerificationChallenge(data.verificationChallenge);
              setLinkChallenge(null);
              setError(null);
              return;
            }
            if (data.linkRequired && data.challenge) {
              setLinkChallenge(data.challenge);
              return;
            }
            if (!res.ok || !data.token) {
              setError(data.error || 'Google authentication could not be verified.');
              return;
            }
            onAuthenticated(data.token);
          } catch {
            setError('Network error while verifying Google credential.');
          } finally {
            setBusy(false);
          }
        },
      });

      window.google.accounts.id.renderButton(gisContainerRef.current, {
        theme: 'outline',
        size: 'large',
        text: 'continue_with',
        shape: 'rectangular',
        width: 340,
      });
    };

    if (window.google?.accounts?.id) {
      renderGisButton();
      return;
    }

    const existingScript = document.querySelector<HTMLScriptElement>(
      'script[src="https://accounts.google.com/gsi/client"]',
    );
    if (existingScript) {
      existingScript.addEventListener('load', renderGisButton);
      return () => {
        cancelled = true;
        existingScript.removeEventListener('load', renderGisButton);
      };
    }

    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.addEventListener('load', renderGisButton);
    document.head.appendChild(script);

    return () => {
      cancelled = true;
      script.removeEventListener('load', renderGisButton);
    };
  }, [providers, mode, onAuthenticated]);

  // Listen for OAuth popup postMessage and BroadcastChannel
  useEffect(() => {
    const handleOAuthPayload = (data: {
      type?: string;
      token?: string;
      challenge?: OAuthLinkChallengeInfo | EmailVerificationChallengeInfo;
      verificationChallenge?: EmailVerificationChallengeInfo;
      error?: string;
      cancelled?: boolean;
    } | null) => {
      if (!data?.type || !data.type.startsWith('CCI_OAUTH_')) return;

      clearPopupMonitor();
      setOauthBusy(null);

      if (data.type === 'CCI_OAUTH_VERIFY_EMAIL') {
        const emailCh = (data.verificationChallenge || data.challenge) as
          | EmailVerificationChallengeInfo
          | undefined;
        if (emailCh?.challengeToken) {
          setError(null);
          setPopupBlockedFallback(null);
          setLinkChallenge(null);
          setVerificationChallenge(emailCh);
          return;
        }
      }

      if (data.type === 'CCI_OAUTH_SUCCESS' && data.token) {
        setError(null);
        setPopupBlockedFallback(null);
        onAuthenticated(data.token);
      } else if (data.type === 'CCI_OAUTH_LINK_REQUIRED' && data.challenge) {
        setError(null);
        setPopupBlockedFallback(null);
        setLinkChallenge(data.challenge as OAuthLinkChallengeInfo);
      } else if (data.type === 'CCI_OAUTH_ERROR') {
        if (data.cancelled) {
          setInfoMessage(data.error || 'Authentication cancelled. No account changes were made.');
        } else {
          setError(data.error || 'External authentication did not complete.');
        }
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
      handleOAuthPayload(
        event.data as {
          type?: string;
          token?: string;
          challenge?: OAuthLinkChallengeInfo;
          error?: string;
          cancelled?: boolean;
        } | null,
      );
    };
    window.addEventListener('message', onMessage);

    let bc: BroadcastChannel | null = null;
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        bc = new BroadcastChannel('cci_oauth_channel');
        bc.onmessage = (event) => {
          handleOAuthPayload(event.data);
        };
      }
    } catch {
      // ignore BroadcastChannel unavailable
    }

    return () => {
      window.removeEventListener('message', onMessage);
      if (bc) bc.close();
    };
  }, [onAuthenticated]);

  const copyText = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const el = document.createElement('textarea');
      el.value = text;
      document.body.appendChild(el);
      el.select();
      document.execCommand('copy');
      document.body.removeChild(el);
    }
    setCopiedUri(text);
    setTimeout(() => setCopiedUri(null), 2000);
  };

  const handleOAuth = async (provider: 'google' | 'apple') => {
    if (oauthBusy || busy) return;
    setError(null);
    setInfoMessage(null);
    setOauthNotice(null);
    setPopupBlockedFallback(null);
    setOauthBusy(provider);

    try {
      if (provider === 'google') {
        let currentProviders = providers;
        if (!currentProviders) {
          const pRes = await fetch('/api/auth/providers');
          if (pRes.ok) {
            currentProviders = (await pRes.json()) as ProviderStatus;
            setProviders(currentProviders);
          }
        }

        if (
          currentProviders?.firebaseGoogleConfigured &&
          currentProviders.firebaseConfig &&
          !currentProviders.directGoogleOAuthConfigured
        ) {
          const popupRes = await signInWithFirebaseGooglePopup(currentProviders.firebaseConfig);
          if (popupRes.status === 'success') {
            setOauthBusy(null);
            await submitFirebaseGoogleIdToken(popupRes.idToken);
            return;
          }
          if (popupRes.status === 'cancelled') {
            setInfoMessage(popupRes.message);
            setOauthBusy(null);
            return;
          }
          if (popupRes.status === 'popup_blocked') {
            try {
              await startFirebaseGoogleRedirect(currentProviders.firebaseConfig);
              return;
            } catch {
              setError('Popup was blocked by your browser. Allow popups for this site and click Continue with Google again.');
              setOauthBusy(null);
              return;
            }
          }
          setError(popupRes.message);
          setOauthBusy(null);
          return;
        }
      }

      const res = await fetch(`/api/auth/${provider}/url`);
      const data = (await res.json()) as {
        configured: boolean;
        url?: string;
        redirectUri: string;
        requiredVars?: string[];
      };

      const devOrig = providers?.devOrigin || window.location.origin;
      const sharedOrig = providers?.sharedOrigin || window.location.origin;
      const label: 'Google' | 'Apple' = provider === 'google' ? 'Google' : 'Apple';

      if (!data.configured || !data.url) {
        if (
          provider === 'google' &&
          providers?.firebaseGoogleConfigured &&
          providers.firebaseConfig
        ) {
          const popupRes = await signInWithFirebaseGooglePopup(providers.firebaseConfig);
          if (popupRes.status === 'success') {
            setOauthBusy(null);
            await submitFirebaseGoogleIdToken(popupRes.idToken);
            return;
          }
          if (popupRes.status === 'cancelled') {
            setInfoMessage(popupRes.message);
            setOauthBusy(null);
            return;
          }
          setError(popupRes.message);
          setOauthBusy(null);
          return;
        }

        const origins = Array.from(new Set([devOrig, sharedOrig, 'http://localhost:3002']));
        const callbacks = Array.from(
          new Set([
            data.redirectUri,
            `${devOrig}/api/auth/${provider}/callback`,
            `${sharedOrig}/api/auth/${provider}/callback`,
          ]),
        );
        setOauthNotice({
          provider: label,
          origins,
          callbacks,
          vars: data.requiredVars || [],
        });
        setOauthBusy(null);
        return;
      }

      const width = 540;
      const height = 680;
      const left = Math.max(0, Math.round(window.screenX + (window.outerWidth - width) / 2));
      const top = Math.max(0, Math.round(window.screenY + (window.outerHeight - height) / 2));

      const popup = window.open(
        data.url,
        `cci_${provider}_oauth`,
        `width=${width},height=${height},left=${left},top=${top},resizable=yes,scrollbars=yes`,
      );

      if (!popup || popup.closed || typeof popup.closed === 'undefined') {
        const redirectRes = await fetch(`/api/auth/${provider}/url?flow=redirect`);
        const redirectData = (await redirectRes.json()) as { url?: string };
        if (redirectData.url) {
          setPopupBlockedFallback({
            provider: label,
            redirectUrl: redirectData.url,
          });
          setInfoMessage(
            `Browser blocked the ${label} sign-in popup. Use the direct redirect option below to complete authentication safely.`,
          );
        } else {
          setError(`Please allow popups for this site to authenticate with ${label}.`);
        }
        setOauthBusy(null);
        return;
      }

      const startedAt = Date.now();
      clearPopupMonitor();
      popupPollRef.current = window.setInterval(() => {
        if (popup.closed) {
          clearPopupMonitor();
          setOauthBusy((current) => {
            if (current === provider) {
              setInfoMessage(`${label} sign-in window closed before completing authentication.`);
              return null;
            }
            return current;
          });
        } else if (Date.now() - startedAt > 5 * 60 * 1000) {
          clearPopupMonitor();
          setOauthBusy(null);
          setError(`${label} sign-in timed out. Please try again.`);
        }
      }, 400);
    } catch {
      setOauthBusy(null);
      setError(`Unable to initialize ${provider === 'google' ? 'Google' : 'Apple'} sign-in.`);
    }
  };

  const handleConfirmLinkChallenge = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!linkChallenge) return;
    setError(null);
    setBusy(true);
    try {
      const res = await fetch('/api/auth/oauth/link-confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          challengeToken: linkChallenge.challengeToken,
          password: linkChallenge.hasPassword ? linkPassword : undefined,
          totpCode: linkChallenge.requiresTwoFactor ? linkTotpCode : undefined,
          verificationCode: !linkChallenge.hasPassword ? linkVerificationCode : undefined,
        }),
      });
      const data = (await res.json()) as {
        token?: string;
        verificationRequired?: boolean;
        verificationChallenge?: EmailVerificationChallengeInfo;
        error?: string;
      };
      if (data.verificationRequired && data.verificationChallenge) {
        setLinkChallenge(null);
        setLinkPassword('');
        setLinkTotpCode('');
        setLinkVerificationCode('');
        setVerificationChallenge(data.verificationChallenge);
        return;
      }
      if (!res.ok || !data.token) {
        setError(data.error || 'Could not confirm ownership to link accounts.');
        return;
      }
      setLinkChallenge(null);
      setLinkPassword('');
      setLinkTotpCode('');
      setLinkVerificationCode('');
      onAuthenticated(data.token);
    } catch {
      setError('Network error while verifying account ownership.');
    } finally {
      setBusy(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoMessage(null);
    setBusy(true);
    try {
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: regName,
          email: regEmail,
          password: regPassword,
          confirmPassword: regConfirm,
          acceptedTerms,
          acceptedPrivacy,
        }),
      });
      const data = (await res.json()) as {
        token?: string;
        verificationRequired?: boolean;
        verificationChallenge?: EmailVerificationChallengeInfo;
        error?: string;
      };
      if (data.verificationRequired && data.verificationChallenge) {
        setVerificationChallenge(data.verificationChallenge);
        return;
      }
      if (!res.ok || !data.token) {
        setError(data.error || 'Registration could not be completed.');
        return;
      }
      onAuthenticated(data.token);
    } catch {
      setError('Network error while creating your account.');
    } finally {
      setBusy(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoMessage(null);
    setBusy(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: loginEmail,
          password: loginPassword,
          rememberMe,
          totpCode: requiresTwoFactor ? totpCode : undefined,
        }),
      });
      const data = (await res.json()) as {
        token?: string;
        requiresTwoFactor?: boolean;
        verificationRequired?: boolean;
        verificationChallenge?: EmailVerificationChallengeInfo;
        error?: string;
      };
      if (data.requiresTwoFactor) {
        setRequiresTwoFactor(true);
        setInfoMessage('Enter the 6-digit code from your authenticator app.');
        return;
      }
      if (data.verificationRequired && data.verificationChallenge) {
        setVerificationChallenge(data.verificationChallenge);
        return;
      }
      if (!res.ok || !data.token) {
        setError(data.error || 'Invalid credentials.');
        return;
      }
      onAuthenticated(data.token);
    } catch {
      setError('Network error while signing in.');
    } finally {
      setBusy(false);
    }
  };

  const handleAdminClaim = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await fetch('/api/auth/admin-claim', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: claimEmail,
          password: claimPassword,
          confirmPassword: claimConfirm,
        }),
      });
      const data = (await res.json()) as { token?: string; error?: string };
      if (!res.ok || !data.token) {
        setError(data.error || 'Unable to claim administrator credentials.');
        return;
      }
      onAuthenticated(data.token);
    } catch {
      setError('Network error during administrator setup.');
    } finally {
      setBusy(false);
    }
  };

  const handleForgotRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoMessage(null);
    setBusy(true);
    try {
      const res = await fetch('/api/auth/password-reset/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: resetEmail }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        emailConfigured?: boolean;
        deliveryStatus?: string;
        message?: string;
        error?: string;
      };
      if (!res.ok || data.ok === false || !data.emailConfigured || data.deliveryStatus !== 'sent') {
        setError(
          data.error ||
            data.message ||
            'Could not dispatch password recovery email. Check server email configuration.',
        );
        return;
      }
      setResetRequested(true);
      setInfoMessage(data.message || 'Recovery code sent to your registered email.');
    } catch {
      setError('Network error while requesting password recovery.');
    } finally {
      setBusy(false);
    }
  };

  const handleForgotConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoMessage(null);
    setBusy(true);
    try {
      const res = await fetch('/api/auth/password-reset/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: resetEmail,
          code: resetCode,
          newPassword: resetNewPass,
        }),
      });
      const data = (await res.json()) as { message?: string; error?: string };
      if (!res.ok) {
        setError(data.error || 'Invalid recovery code.');
        return;
      }
      setInfoMessage(data.message || 'Password updated.');
      setMode('login');
      setResetRequested(false);
    } catch {
      setError('Network error while updating password.');
    } finally {
      setBusy(false);
    }
  };

  const switchMode = (next: AuthScreenMode) => {
    setMode(next);
    setVerificationChallenge(null);
    setLinkChallenge(null);
    setError(null);
    setInfoMessage(null);
    setOauthNotice(null);
    setPopupBlockedFallback(null);
    setRequiresTwoFactor(false);
  };

  const renderOAuthButtons = (compact = false) => (
    <div className={compact ? 'space-y-2.5 pt-1' : 'space-y-3'}>
      <div className={compact ? 'grid grid-cols-1 sm:grid-cols-2 gap-2.5' : 'space-y-3'}>
        <button
          type="button"
          disabled={Boolean(oauthBusy) || busy}
          onClick={() => void handleOAuth('google')}
          className={`w-full ${
            compact ? 'min-h-[44px] px-3 text-xs' : 'min-h-[48px] px-4 text-sm'
          } rounded-xl bg-white hover:bg-neutral-100 disabled:opacity-60 text-[#111827] font-semibold flex items-center justify-center gap-2.5 transition-colors`}
        >
          {oauthBusy === 'google' ? (
            <Loader2 className="w-4 h-4 animate-spin text-[#111827]" />
          ) : (
            <GoogleOfficialLogo />
          )}
          <span>{oauthBusy === 'google' ? 'Opening Google...' : 'Continue with Google'}</span>
        </button>

        <button
          type="button"
          disabled={Boolean(oauthBusy) || busy}
          onClick={() => void handleOAuth('apple')}
          className={`w-full ${
            compact ? 'min-h-[44px] px-3 text-xs' : 'min-h-[48px] px-4 text-sm'
          } rounded-xl bg-[#050507] hover:bg-[#14161D] disabled:opacity-60 border border-white/25 text-white font-semibold flex items-center justify-center gap-2.5 transition-colors`}
        >
          {oauthBusy === 'apple' ? (
            <Loader2 className="w-4 h-4 animate-spin text-white" />
          ) : (
            <AppleOfficialLogo className="w-4 h-4" />
          )}
          <span>{oauthBusy === 'apple' ? 'Opening Apple...' : 'Continue with Apple'}</span>
        </button>
      </div>

      {providers?.googleClientId && !providers.googleConfigured && (
        <div className="pt-1 flex flex-col items-center gap-1">
          <div ref={gisContainerRef} className="min-h-[40px] flex justify-center" />
          <span className="text-[11px] text-[#9CA3AF]">
            Google Identity Services One-Tap / Account Chooser active
          </span>
        </div>
      )}
    </div>
  );

  return (
    <div className="relative min-h-screen bg-[#070709] text-[#F5F5F7] flex flex-col overflow-hidden">
      <CryptoBackdrop intensity="auth" />

      {/* Clean 3-zone header */}
      <header className="relative z-10 border-b border-[#D4AF37]/20 bg-[#0A0B0E]/85 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-8 h-16 flex items-center justify-between gap-6">
          <button
            type="button"
            onClick={() => switchMode('landing')}
            className="flex items-center gap-3 whitespace-nowrap shrink-0 text-left"
          >
            <CciLogo size="sm" />
            <span className="font-display text-lg sm:text-xl font-bold tracking-wide text-[#F5E1A4]">
              CRYPTO CLOUD INVESTMENTS
            </span>
          </button>

          <nav className="hidden md:flex items-center gap-5 text-sm text-[#C7CDD8]">
            <button
              type="button"
              onClick={() => switchMode('landing')}
              className="hover:text-[#F5E1A4] transition-colors whitespace-nowrap shrink-0"
            >
              Overview
            </button>
            <button
              type="button"
              onClick={() => switchMode('register')}
              className="hover:text-[#F5E1A4] transition-colors whitespace-nowrap shrink-0"
            >
              Create an Account
            </button>
            <button
              type="button"
              onClick={() => switchMode('login')}
              className="hover:text-[#F5E1A4] transition-colors whitespace-nowrap shrink-0"
            >
              Login
            </button>
            {onOpenIntro && (
              <button
                type="button"
                onClick={onOpenIntro}
                className="inline-flex items-center gap-1.5 hover:text-[#F5E1A4] transition-colors whitespace-nowrap shrink-0"
              >
                <BookOpen className="w-3.5 h-3.5" />
                Platform Guide
              </button>
            )}
            <button
              type="button"
              onClick={() => setContactModalOpen(true)}
              className="inline-flex items-center gap-1.5 hover:text-[#F5E1A4] transition-colors whitespace-nowrap shrink-0"
            >
              <Mail className="w-3.5 h-3.5" />
              Contact Us
            </button>
          </nav>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => switchMode(mode === 'login' ? 'register' : 'login')}
              className="hidden sm:inline-flex min-h-[40px] px-4 py-2 rounded-lg bg-[#D4AF37] hover:bg-[#E5C65C] text-[#070709] text-xs font-semibold transition-colors whitespace-nowrap shrink-0 items-center"
            >
              {mode === 'login' ? 'Create an Account' : 'Login'}
            </button>
            <button
              type="button"
              onClick={() => setMobileNavOpen((prev) => !prev)}
              aria-label={mobileNavOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={mobileNavOpen}
              className="md:hidden min-h-[40px] min-w-[40px] px-2.5 rounded-lg border border-white/15 text-[#F5E1A4] hover:border-[#D4AF37]/50 inline-flex items-center justify-center"
            >
              {mobileNavOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {mobileNavOpen && (
          <nav
            aria-label="Mobile Navigation"
            className="md:hidden border-t border-white/10 bg-[#0A0B0E] px-4 py-3 flex flex-col gap-1.5 text-sm text-[#C7CDD8]"
          >
            <button
              type="button"
              onClick={() => {
                switchMode('landing');
                setMobileNavOpen(false);
              }}
              className="w-full text-left px-3 py-2 rounded-lg hover:bg-white/5 hover:text-[#F5E1A4] transition-colors"
            >
              Overview
            </button>
            <button
              type="button"
              onClick={() => {
                switchMode('register');
                setMobileNavOpen(false);
              }}
              className="w-full text-left px-3 py-2 rounded-lg hover:bg-white/5 hover:text-[#F5E1A4] transition-colors"
            >
              Create an Account
            </button>
            <button
              type="button"
              onClick={() => {
                switchMode('login');
                setMobileNavOpen(false);
              }}
              className="w-full text-left px-3 py-2 rounded-lg hover:bg-white/5 hover:text-[#F5E1A4] transition-colors"
            >
              Login
            </button>
            {onOpenIntro && (
              <button
                type="button"
                onClick={() => {
                  setMobileNavOpen(false);
                  onOpenIntro();
                }}
                className="w-full text-left px-3 py-2 rounded-lg hover:bg-white/5 hover:text-[#F5E1A4] transition-colors inline-flex items-center gap-2"
              >
                <BookOpen className="w-3.5 h-3.5" />
                Platform Guide
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setMobileNavOpen(false);
                setContactModalOpen(true);
              }}
              className="w-full text-left px-3 py-2 rounded-lg hover:bg-white/5 hover:text-[#F5E1A4] transition-colors inline-flex items-center gap-2"
            >
              <Mail className="w-3.5 h-3.5" />
              Contact Us
            </button>
          </nav>
        )}
      </header>

      <main className="relative z-10 flex-1 max-w-7xl w-full mx-auto px-4 sm:px-8 py-10 lg:py-14 grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
        {/* Left Column: Luxury Brand Showcase & Supported 4 Assets */}
        <section className="lg:col-span-6 flex flex-col justify-between rounded-2xl border border-[#D4AF37]/30 bg-[#0D0E13]/88 backdrop-blur-md overflow-hidden cci-card-glow">
          <div className="relative h-60 sm:h-72 overflow-hidden bg-[#11131A]">
            {!vaultImgError ? (
              <img
                src="/src/assets/images/cci_obsidian_vault_1796502613301.jpg"
                alt="Crypto Cloud Investments obsidian and gold private institutional vault"
                referrerPolicy="no-referrer"
                onError={() => setVaultImgError(true)}
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-[#161820] to-[#070709]">
                <CciLogo size="xl" animated />
              </div>
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-[#0D0E13] via-[#0D0E13]/45 to-transparent" />
            <div className="absolute bottom-5 left-6 right-6">
              <p className="text-xs font-semibold tracking-[0.2em] text-[#D4AF37]">
                CCI INSTITUTIONAL CUSTODY
              </p>
              <h1 className="font-display text-3xl sm:text-4xl font-bold text-white mt-1 [text-wrap:balance]">
                Your Gateway to the World of Digital Assets.
              </h1>
            </div>
          </div>

          <div className="p-6 sm:p-8 space-y-6">
            <p className="text-sm text-[#C7CDD8] leading-relaxed">
              Crypto Cloud Investments provides private multi-network digital asset vaults,
              programmatically verified deposit addresses, real-time market intelligence, and strict
              separation between verified holdings and demonstration credits.
            </p>

            {/* Supported 4 Assets ONLY (No USDT) */}
            <div className="space-y-3">
              <p className="text-xs font-semibold text-[#9CA3AF]">
                Initial Supported Digital Assets
              </p>
              <div className="grid grid-cols-2 gap-3">
                {[
                  { ticker: 'BTC', name: 'Bitcoin', network: 'Bitcoin mainnet' },
                  { ticker: 'ETH', name: 'Ethereum', network: 'Ethereum mainnet' },
                  { ticker: 'SOL', name: 'Solana', network: 'Solana mainnet' },
                  { ticker: 'XRP', name: 'XRP', network: 'XRP Ledger' },
                ].map((asset) => (
                  <div
                    key={asset.ticker}
                    className="flex items-center gap-3 rounded-xl border border-white/10 bg-[#12141B] px-3.5 py-2.5"
                  >
                    <CryptoAssetIcon ticker={asset.ticker} size={30} />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-white truncate">
                        {asset.name} ({asset.ticker})
                      </p>
                      <p className="text-xs text-[#9CA3AF] truncate">{asset.network}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-[#9CA3AF] border-t border-white/10 pt-4">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span>Server-Verified Ledgers</span>
                <span aria-hidden="true">·</span>
                <span>Scannable Vault QR Codes</span>
                <span aria-hidden="true">·</span>
                <span>Two-Factor Protection</span>
              </div>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setLegalModal('terms')}
                  className="text-[#D4AF37] hover:underline"
                >
                  Terms of Service
                </button>
                <button
                  type="button"
                  onClick={() => setLegalModal('privacy')}
                  className="text-[#D4AF37] hover:underline"
                >
                  Privacy Policy
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* Right Column: Email Verification, Account-Linking Verification, or Auth Portal */}
        <section className="lg:col-span-6 rounded-2xl border border-[#D4AF37]/35 bg-[#0E1016]/90 backdrop-blur-md p-6 sm:p-8 flex flex-col justify-center cci-card-glow">
          {verificationChallenge ? (
            <EmailVerificationScreen
              challenge={verificationChallenge}
              onVerified={(verifiedToken) => {
                setVerificationChallenge(null);
                onAuthenticated(verifiedToken);
              }}
              onChallengeUpdated={(next) => setVerificationChallenge(next)}
              onCancel={() => {
                setVerificationChallenge(null);
                setError(null);
                setInfoMessage(null);
              }}
              onOpenRecoverySupport={() =>
                onOpenSupport?.({
                  tab: 'ticket',
                  category: 'Account Recovery / Lost Email',
                })
              }
            />
          ) : linkChallenge ? (
            <form
              onSubmit={handleConfirmLinkChallenge}
              className="space-y-4 max-w-md mx-auto w-full"
            >
              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => {
                    setLinkChallenge(null);
                    setError(null);
                  }}
                  className="text-xs text-[#9CA3AF] hover:text-white inline-flex items-center gap-1"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Cancel Link
                </button>
                <span className="text-xs text-[#D4AF37] font-semibold">
                  Ownership Verification
                </span>
              </div>

              <div className="rounded-xl border border-[#D4AF37]/40 bg-[#17140B] p-4 space-y-1.5">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#F5E1A4]">
                  <ShieldAlert className="w-4 h-4 text-[#D4AF37]" />
                  <span>Existing Account Found ({linkChallenge.maskedEmail})</span>
                </div>
                <p className="text-xs text-[#D1D5DB] leading-relaxed">
                  For your security, CCI never silently merges accounts based on email alone.
                  Confirm ownership of your existing CCI account to link{' '}
                  <strong className="text-white capitalize">{linkChallenge.provider}</strong>{' '}
                  Sign-In without creating a duplicate account.
                </p>
              </div>

              <p className="text-xs text-[#B5BCC9] leading-relaxed">
                {linkChallenge.emailDeliveryNote}
              </p>

              {linkChallenge.hasPassword ? (
                <>
                  <div>
                    <label className="block text-xs font-medium text-[#D1D5DB] mb-1">
                      Existing CCI Account Password
                    </label>
                    <input
                      type="password"
                      required
                      value={linkPassword}
                      onChange={(e) => setLinkPassword(e.target.value)}
                      placeholder="Enter your existing CCI password"
                      className="w-full min-h-[44px] px-3.5 rounded-xl border border-white/15 bg-[#08090C] text-sm text-white"
                    />
                  </div>
                  {linkChallenge.requiresTwoFactor && (
                    <div>
                      <label className="block text-xs font-medium text-[#F5E1A4] mb-1">
                        Two-Factor Authenticator Code
                      </label>
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={6}
                        required
                        value={linkTotpCode}
                        onChange={(e) => setLinkTotpCode(e.target.value)}
                        placeholder="6-digit 2FA code"
                        className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#D4AF37]/50 bg-[#08090C] font-mono text-sm text-white"
                      />
                    </div>
                  )}
                </>
              ) : (
                <div>
                  <label className="block text-xs font-medium text-[#D1D5DB] mb-1">
                    6-Digit Account Linking Code
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    required
                    value={linkVerificationCode}
                    onChange={(e) => setLinkVerificationCode(e.target.value)}
                    placeholder="Enter 6-digit confirmation code"
                    className="w-full min-h-[44px] px-3.5 rounded-xl border border-white/15 bg-[#08090C] font-mono text-sm text-white"
                  />
                </div>
              )}

              <button
                type="submit"
                disabled={busy}
                className="w-full min-h-[48px] rounded-xl bg-[#D4AF37] hover:bg-[#E5C65C] disabled:opacity-50 text-[#070709] font-bold text-sm"
              >
                {busy
                  ? 'Verifying Ownership...'
                  : `Verify & Link ${linkChallenge.provider === 'google' ? 'Google' : 'Apple'} Account`}
              </button>
            </form>
          ) : (
            <>
              {mode === 'landing' && (
                <div className="space-y-7 max-w-md mx-auto w-full">
                  <div className="space-y-2 text-center">
                    <div className="inline-flex justify-center mb-2">
                      <CciLogo size="md" />
                    </div>
                    <h2 className="font-display text-3xl font-bold text-white">
                      Access Your CCI Vault
                    </h2>
                    <p className="text-sm text-[#B5BCC9]">
                      Select an option below to open an account or sign in to your portfolio.
                    </p>
                  </div>

                  {/* Primary Scene 3 Two Large Buttons */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <button
                      type="button"
                      onClick={() => switchMode('register')}
                      className="min-h-[54px] px-6 py-3.5 rounded-xl bg-[#D4AF37] hover:bg-[#E5C65C] text-[#070709] font-bold text-sm tracking-wide flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
                    >
                      <UserPlus className="w-4 h-4" />
                      CREATE ACCOUNT
                    </button>
                    <button
                      type="button"
                      onClick={() => switchMode('login')}
                      className="min-h-[54px] px-6 py-3.5 rounded-xl border border-[#D4AF37]/60 bg-[#171922] hover:bg-[#D4AF37]/15 text-[#F5E1A4] font-bold text-sm tracking-wide flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
                    >
                      <Lock className="w-4 h-4" />
                      LOG IN
                    </button>
                  </div>

                  <div className="relative flex items-center py-1">
                    <div className="flex-grow border-t border-white/10" />
                    <span className="px-3 text-xs text-[#9CA3AF]">
                      Or continue with federated identity
                    </span>
                    <div className="flex-grow border-t border-white/10" />
                  </div>

                  {renderOAuthButtons(false)}

                  {providers && !providers.adminClaimed && (
                    <div className="rounded-xl border border-[#D4AF37]/30 bg-[#16130B] p-4 space-y-2">
                      <div className="flex items-center gap-2 text-xs font-semibold text-[#F5E1A4]">
                        <ShieldCheck className="w-4 h-4 text-[#D4AF37]" />
                        <span>First-Run Administrator Setup</span>
                      </div>
                      <p className="text-xs text-[#C7CDD8] leading-relaxed">
                        The designated administrator account ({providers.adminEmail}) starts with a
                        verified balance of $0.00 plus an isolated private sandbox (
                        <span className="text-[#F5E1A4] font-semibold">
                          ADMIN DEMO FUNDS — SIMULATED — NO REAL VALUE
                        </span>
                        ) inside the Admin Console.
                      </p>
                      <button
                        type="button"
                        onClick={() => switchMode('admin-claim')}
                        className="text-xs font-semibold text-[#D4AF37] hover:underline"
                      >
                        Claim Administrator Access →
                      </button>
                    </div>
                  )}
                </div>
              )}

              {mode === 'register' && (
                <form onSubmit={handleRegister} className="space-y-4 max-w-md mx-auto w-full">
                  <div className="flex items-center justify-between">
                    <button
                      type="button"
                      onClick={() => switchMode('landing')}
                      className="text-xs text-[#9CA3AF] hover:text-white inline-flex items-center gap-1"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      Back
                    </button>
                    <span className="text-xs text-[#D4AF37] font-medium">New Client Account</span>
                  </div>

                  <div>
                    <h2 className="font-display text-2xl font-bold text-white">Create Account</h2>
                    <p className="text-xs text-[#9CA3AF] mt-1">
                      New accounts start with a verified Available Balance of $0.00.
                    </p>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#D1D5DB] mb-1">
                      Full Name
                    </label>
                    <input
                      type="text"
                      required
                      value={regName}
                      onChange={(e) => setRegName(e.target.value)}
                      placeholder="Alex Mercer"
                      className="w-full min-h-[44px] px-3.5 rounded-xl border border-white/15 bg-[#08090C] text-sm text-white placeholder:text-[#6B7280] focus-visible:outline-2 focus-visible:outline-[#D4AF37]"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#D1D5DB] mb-1">
                      Email Address
                    </label>
                    <input
                      type="email"
                      required
                      value={regEmail}
                      onChange={(e) => setRegEmail(e.target.value)}
                      placeholder="client@domain.com"
                      className="w-full min-h-[44px] px-3.5 rounded-xl border border-white/15 bg-[#08090C] text-sm text-white placeholder:text-[#6B7280] focus-visible:outline-2 focus-visible:outline-[#D4AF37]"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-[#D1D5DB] mb-1">
                        Password
                      </label>
                      <div className="relative">
                        <input
                          type={showPassword ? 'text' : 'password'}
                          required
                          minLength={8}
                          value={regPassword}
                          onChange={(e) => setRegPassword(e.target.value)}
                          placeholder="Min 8 chars"
                          className="w-full min-h-[44px] pl-3.5 pr-10 rounded-xl border border-white/15 bg-[#08090C] text-sm text-white placeholder:text-[#6B7280] focus-visible:outline-2 focus-visible:outline-[#D4AF37]"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((s) => !s)}
                          aria-label={showPassword ? 'Hide password' : 'Show password'}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#9CA3AF] hover:text-white"
                        >
                          {showPassword ? (
                            <EyeOff className="w-4 h-4" />
                          ) : (
                            <Eye className="w-4 h-4" />
                          )}
                        </button>
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#D1D5DB] mb-1">
                        Confirm Password
                      </label>
                      <input
                        type={showPassword ? 'text' : 'password'}
                        required
                        minLength={8}
                        value={regConfirm}
                        onChange={(e) => setRegConfirm(e.target.value)}
                        placeholder="Repeat password"
                        className="w-full min-h-[44px] px-3.5 rounded-xl border border-white/15 bg-[#08090C] text-sm text-white placeholder:text-[#6B7280] focus-visible:outline-2 focus-visible:outline-[#D4AF37]"
                      />
                    </div>
                  </div>

                  <div className="space-y-2 pt-1">
                    <label className="flex items-start gap-2.5 text-xs text-[#C7CDD8] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={acceptedTerms}
                        onChange={(e) => setAcceptedTerms(e.target.checked)}
                        className="mt-0.5 accent-[#D4AF37]"
                      />
                      <span>
                        I accept the Crypto Cloud Investments{' '}
                        <button
                          type="button"
                          onClick={() => setLegalModal('terms')}
                          className="text-[#D4AF37] underline"
                        >
                          Terms of Service
                        </button>
                        .
                      </span>
                    </label>
                    <label className="flex items-start gap-2.5 text-xs text-[#C7CDD8] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={acceptedPrivacy}
                        onChange={(e) => setAcceptedPrivacy(e.target.checked)}
                        className="mt-0.5 accent-[#D4AF37]"
                      />
                      <span>
                        I accept the CCI{' '}
                        <button
                          type="button"
                          onClick={() => setLegalModal('privacy')}
                          className="text-[#D4AF37] underline"
                        >
                          Privacy Policy
                        </button>{' '}
                        and identity verification terms.
                      </span>
                    </label>
                  </div>

                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full min-h-[48px] px-5 py-2.5 rounded-xl bg-[#D4AF37] hover:bg-[#E5C65C] disabled:opacity-50 text-[#070709] font-bold text-sm transition-colors"
                  >
                    {busy ? 'Creating Account...' : 'CREATE ACCOUNT'}
                  </button>

                  {renderOAuthButtons(true)}

                  <p className="text-center text-xs text-[#9CA3AF]">
                    Already registered?{' '}
                    <button
                      type="button"
                      onClick={() => switchMode('login')}
                      className="text-[#D4AF37] font-semibold hover:underline"
                    >
                      LOG IN
                    </button>
                  </p>
                </form>
              )}

              {mode === 'login' && (
                <form onSubmit={handleLogin} className="space-y-4 max-w-md mx-auto w-full">
                  <div className="flex items-center justify-between">
                    <button
                      type="button"
                      onClick={() => switchMode('landing')}
                      className="text-xs text-[#9CA3AF] hover:text-white inline-flex items-center gap-1"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      Back
                    </button>
                    <span className="text-xs text-[#D4AF37] font-medium">
                      Client &amp; Admin Access
                    </span>
                  </div>

                  <div>
                    <h2 className="font-display text-2xl font-bold text-white">Sign In to CCI</h2>
                    <p className="text-xs text-[#9CA3AF] mt-1">
                      Enter your credentials or continue with Google or Apple.
                    </p>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#D1D5DB] mb-1">
                      Email Address
                    </label>
                    <input
                      type="email"
                      required
                      value={loginEmail}
                      onChange={(e) => setLoginEmail(e.target.value)}
                      placeholder="name@domain.com"
                      className="w-full min-h-[44px] px-3.5 rounded-xl border border-white/15 bg-[#08090C] text-sm text-white placeholder:text-[#6B7280] focus-visible:outline-2 focus-visible:outline-[#D4AF37]"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-xs font-medium text-[#D1D5DB]">Password</label>
                      <button
                        type="button"
                        onClick={() => switchMode('forgot')}
                        className="text-xs text-[#D4AF37] hover:underline"
                      >
                        Forgot Password?
                      </button>
                    </div>
                    <div className="relative">
                      <input
                        type={showPassword ? 'text' : 'password'}
                        required
                        value={loginPassword}
                        onChange={(e) => setLoginPassword(e.target.value)}
                        placeholder="Enter password"
                        className="w-full min-h-[44px] pl-3.5 pr-10 rounded-xl border border-white/15 bg-[#08090C] text-sm text-white placeholder:text-[#6B7280] focus-visible:outline-2 focus-visible:outline-[#D4AF37]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((s) => !s)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#9CA3AF] hover:text-white"
                      >
                        {showPassword ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  <label className="flex items-center gap-2 text-xs text-[#D1D5DB] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={rememberMe}
                      onChange={(e) => setRememberMe(e.target.checked)}
                      className="accent-[#D4AF37]"
                    />
                    <span>Remember me on this device for 30 days</span>
                  </label>

                  {requiresTwoFactor && (
                    <div>
                      <label className="block text-xs font-medium text-[#F5E1A4] mb-1">
                        Two-Factor Authentication Code
                      </label>
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={6}
                        required
                        value={totpCode}
                        onChange={(e) => setTotpCode(e.target.value)}
                        placeholder="6-digit authenticator code"
                        className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#D4AF37]/50 bg-[#08090C] text-sm font-mono text-white focus-visible:outline-2 focus-visible:outline-[#D4AF37]"
                      />
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full min-h-[48px] px-5 py-2.5 rounded-xl bg-[#D4AF37] hover:bg-[#E5C65C] disabled:opacity-50 text-[#070709] font-bold text-sm transition-colors"
                  >
                    {busy ? 'Authenticating...' : 'LOG IN'}
                  </button>

                  {renderOAuthButtons(false)}

                  <div className="flex items-center justify-between text-xs text-[#9CA3AF] pt-1">
                    <span>
                      New to CCI?{' '}
                      <button
                        type="button"
                        onClick={() => switchMode('register')}
                        className="text-[#D4AF37] font-semibold hover:underline"
                      >
                        CREATE ACCOUNT
                      </button>
                    </span>
                    {providers && !providers.adminClaimed && (
                      <button
                        type="button"
                        onClick={() => switchMode('admin-claim')}
                        className="text-[#F5E1A4] hover:underline"
                      >
                        First-Run Admin Setup
                      </button>
                    )}
                  </div>
                </form>
              )}

              {mode === 'forgot' && (
                <div className="space-y-4 max-w-md mx-auto w-full">
                  <button
                    type="button"
                    onClick={() => switchMode('login')}
                    className="text-xs text-[#9CA3AF] hover:text-white inline-flex items-center gap-1"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    Back to Log In
                  </button>
                  <h2 className="font-display text-2xl font-bold text-white">Password Recovery</h2>
                  {!resetRequested ? (
                    <form onSubmit={handleForgotRequest} className="space-y-4">
                      <p className="text-xs text-[#B5BCC9]">
                        Enter your registered CCI email address to initiate secure password
                        recovery.
                      </p>
                      <input
                        type="email"
                        required
                        value={resetEmail}
                        onChange={(e) => setResetEmail(e.target.value)}
                        placeholder="client@domain.com"
                        className="w-full min-h-[44px] px-3.5 rounded-xl border border-white/15 bg-[#08090C] text-sm text-white"
                      />
                      <button
                        type="submit"
                        disabled={busy}
                        className="w-full min-h-[44px] rounded-xl bg-[#D4AF37] text-[#070709] font-bold text-sm"
                      >
                        {busy ? 'Sending...' : 'Send Recovery Code'}
                      </button>
                    </form>
                  ) : (
                    <form onSubmit={handleForgotConfirm} className="space-y-3">
                      <input
                        type="text"
                        required
                        value={resetCode}
                        onChange={(e) => setResetCode(e.target.value)}
                        placeholder="6-digit recovery code"
                        className="w-full min-h-[44px] px-3.5 rounded-xl border border-white/15 bg-[#08090C] text-sm font-mono text-white"
                      />
                      <input
                        type="password"
                        required
                        minLength={8}
                        value={resetNewPass}
                        onChange={(e) => setResetNewPass(e.target.value)}
                        placeholder="New password (min 8 chars)"
                        className="w-full min-h-[44px] px-3.5 rounded-xl border border-white/15 bg-[#08090C] text-sm text-white"
                      />
                      <button
                        type="submit"
                        disabled={busy}
                        className="w-full min-h-[44px] rounded-xl bg-[#D4AF37] text-[#070709] font-bold text-sm"
                      >
                        {busy ? 'Updating...' : 'Reset Password'}
                      </button>
                    </form>
                  )}
                </div>
              )}

              {mode === 'admin-claim' && (
                <form onSubmit={handleAdminClaim} className="space-y-4 max-w-md mx-auto w-full">
                  <button
                    type="button"
                    onClick={() => switchMode('landing')}
                    className="text-xs text-[#9CA3AF] hover:text-white inline-flex items-center gap-1"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    Back
                  </button>
                  <div className="flex items-center gap-2.5">
                    <KeyRound className="w-5 h-5 text-[#D4AF37]" />
                    <h2 className="font-display text-2xl font-bold text-white">
                      Claim Administrator Access
                    </h2>
                  </div>
                  <p className="text-xs text-[#B5BCC9] leading-relaxed">
                    Set the initial password for the designated administrator account (
                    <span className="text-[#F5E1A4] font-mono">{providers?.adminEmail}</span>). Its
                    verified real balance starts at $0.00, while an isolated{' '}
                    <strong className="text-[#F5E1A4]">
                      $1,000,000.00 ADMIN DEMO FUNDS — SIMULATED — NO REAL VALUE
                    </strong>{' '}
                    sandbox is accessible solely inside the Admin Console.
                  </p>
                  <div>
                    <label className="block text-xs font-medium text-[#D1D5DB] mb-1">
                      Administrator Email
                    </label>
                    <input
                      type="email"
                      required
                      value={claimEmail}
                      onChange={(e) => setClaimEmail(e.target.value)}
                      className="w-full min-h-[44px] px-3.5 rounded-xl border border-white/15 bg-[#08090C] text-sm text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#D1D5DB] mb-1">
                      Administrator Password (min 10 chars)
                    </label>
                    <input
                      type="password"
                      required
                      minLength={10}
                      value={claimPassword}
                      onChange={(e) => setClaimPassword(e.target.value)}
                      className="w-full min-h-[44px] px-3.5 rounded-xl border border-white/15 bg-[#08090C] text-sm text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#D1D5DB] mb-1">
                      Confirm Administrator Password
                    </label>
                    <input
                      type="password"
                      required
                      minLength={10}
                      value={claimConfirm}
                      onChange={(e) => setClaimConfirm(e.target.value)}
                      className="w-full min-h-[44px] px-3.5 rounded-xl border border-white/15 bg-[#08090C] text-sm text-white"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full min-h-[48px] rounded-xl bg-[#D4AF37] hover:bg-[#E5C65C] text-[#070709] font-bold text-sm"
                  >
                    {busy ? 'Activating Administrator...' : 'Activate Administrator Account'}
                  </button>
                </form>
              )}
            </>
          )}

          {/* Feedback Banners */}
          {error && (
            <div className="mt-4 max-w-md mx-auto w-full rounded-xl border border-rose-500/40 bg-rose-950/35 px-4 py-3 text-xs text-rose-200 flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {infoMessage && (
            <div className="mt-4 max-w-md mx-auto w-full rounded-xl border border-[#D4AF37]/40 bg-[#17140A] px-4 py-3 text-xs text-[#F5E1A4]">
              {infoMessage}
            </div>
          )}

          {popupBlockedFallback && (
            <div className="mt-4 max-w-md mx-auto w-full rounded-xl border border-[#D4AF37]/50 bg-[#15120A] p-4 space-y-2.5 text-xs">
              <p className="font-semibold text-[#F5E1A4]">
                Popup Blocked? Use Direct {popupBlockedFallback.provider} Redirect
              </p>
              <p className="text-[#C7CDD8] leading-relaxed">
                On mobile browsers or strict popup settings, open {popupBlockedFallback.provider}{' '}
                authentication directly in this tab and return automatically to your CCI dashboard.
              </p>
              <a
                href={popupBlockedFallback.redirectUrl}
                target="_top"
                rel="noopener noreferrer"
                className="w-full min-h-[42px] px-4 rounded-xl bg-[#D4AF37] hover:bg-[#E5C65C] text-[#070709] font-bold inline-flex items-center justify-center gap-2"
              >
                <ExternalLink className="w-4 h-4" />
                Open {popupBlockedFallback.provider} Sign-In Directly
              </a>
            </div>
          )}

          {oauthNotice && (
            <div className="mt-4 max-w-md mx-auto w-full rounded-xl border border-[#D4AF37]/40 bg-[#14151B] p-4 space-y-3 text-xs">
              <p className="font-semibold text-[#F5E1A4]">
                {oauthNotice.provider} OAuth Credentials Required
              </p>
              <p className="text-[#C7CDD8] leading-relaxed">
                CCI enforces genuine OIDC/OAuth cryptographic verification and never simulates{' '}
                {oauthNotice.provider} login screens. Add{' '}
                <code className="font-mono text-[#F5E1A4]">{oauthNotice.vars.join(', ')}</code> in
                Secrets and authorize the origins and callback URIs below:
              </p>

              <div className="space-y-1.5">
                <p className="text-[11px] font-semibold text-[#9CA3AF]">
                  Authorized JavaScript Origins (Dev &amp; Shared)
                </p>
                {oauthNotice.origins.map((orig) => (
                  <div
                    key={orig}
                    className="flex items-center justify-between gap-2 bg-[#08090C] px-2.5 py-1.5 rounded-lg border border-white/10"
                  >
                    <code className="font-mono text-[11px] text-white break-all">{orig}</code>
                    <button
                      type="button"
                      onClick={() => void copyText(orig)}
                      className="text-[#D4AF37] shrink-0"
                      aria-label="Copy origin"
                    >
                      {copiedUri === orig ? (
                        <Check className="w-3.5 h-3.5" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                ))}
              </div>

              <div className="space-y-1.5">
                <p className="text-[11px] font-semibold text-[#9CA3AF]">
                  Authorized Callback / Redirect URIs
                </p>
                {oauthNotice.callbacks.map((cb) => (
                  <div
                    key={cb}
                    className="flex items-center justify-between gap-2 bg-[#08090C] px-2.5 py-1.5 rounded-lg border border-white/10"
                  >
                    <code className="font-mono text-[11px] text-[#F5E1A4] break-all">{cb}</code>
                    <button
                      type="button"
                      onClick={() => void copyText(cb)}
                      className="text-[#D4AF37] shrink-0"
                      aria-label="Copy callback URI"
                    >
                      {copiedUri === cb ? (
                        <Check className="w-3.5 h-3.5" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      </main>

      {/* Official Contact Us Footer */}
      <footer className="relative z-10 border-t border-white/10 bg-[#0A0B0E]/90 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-8 py-5 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-[#9CA3AF]">
          <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2">
            <span className="font-semibold text-[#F5E1A4]">CRYPTO CLOUD INVESTMENTS (CCI)</span>
            <span aria-hidden="true">·</span>
            <span>Official Contact:</span>
            <a
              href={`mailto:${providers?.officialContactEmail || 'cryptocloudinvestment18@gmail.com'}`}
              className="font-mono text-[#D4AF37] hover:text-[#F5E1A4] underline underline-offset-2"
            >
              {providers?.officialContactEmail || 'cryptocloudinvestment18@gmail.com'}
            </a>
          </div>
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => setContactModalOpen(true)}
              className="text-[#D4AF37] hover:underline font-medium"
            >
              Contact Us
            </button>
            <button
              type="button"
              onClick={() => setLegalModal('terms')}
              className="hover:text-white transition-colors"
            >
              Terms
            </button>
            <button
              type="button"
              onClick={() => setLegalModal('privacy')}
              className="hover:text-white transition-colors"
            >
              Privacy
            </button>
          </div>
        </div>
      </footer>

      {/* Contact Us Modal */}
      {contactModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Contact Crypto Cloud Investments"
        >
          <div className="max-w-md w-full rounded-2xl border border-[#D4AF37]/45 bg-[#101116] p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <div>
                <p className="text-[11px] font-semibold tracking-widest text-[#D4AF37] uppercase">
                  Official Client Support Desk
                </p>
                <h3 className="font-display text-xl font-bold text-white mt-0.5">
                  Contact Crypto Cloud Investments
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setContactModalOpen(false)}
                aria-label="Close contact dialog"
                className="p-1.5 rounded-lg text-[#9CA3AF] hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs text-[#D1D5DB] leading-relaxed">
              <p>
                For general inquiries, verified deposit attribution assistance, account tiers, or
                security notifications, contact our official desk directly:
              </p>

              <div className="rounded-xl border border-[#D4AF37]/35 bg-[#15120A] p-4 space-y-2.5">
                <p className="text-[11px] uppercase tracking-wider text-[#9CA3AF]">
                  Official CCI Contact Email
                </p>
                <div className="flex items-center justify-between gap-2">
                  <a
                    href={`mailto:${providers?.officialContactEmail || 'cryptocloudinvestment18@gmail.com'}`}
                    className="font-mono text-sm font-bold text-[#F5E1A4] hover:text-white underline underline-offset-4 break-all"
                  >
                    {providers?.officialContactEmail || 'cryptocloudinvestment18@gmail.com'}
                  </a>
                  <button
                    type="button"
                    onClick={() =>
                      void copyText(
                        providers?.officialContactEmail || 'cryptocloudinvestment18@gmail.com',
                      )
                    }
                    className="px-2.5 py-1.5 rounded-lg border border-[#D4AF37]/45 text-[#F5E1A4] hover:bg-[#D4AF37]/15 text-[11px] font-semibold inline-flex items-center gap-1 shrink-0"
                  >
                    {copiedUri ===
                    (providers?.officialContactEmail || 'cryptocloudinvestment18@gmail.com') ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        Copy
                      </>
                    )}
                  </button>
                </div>
              </div>

              <p className="text-[11px] text-amber-300/90">
                Security Notice: Official CCI staff will never ask for your password, two-factor
                authentication codes, recovery phrases, or wallet private keys.
              </p>
            </div>

            <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
              <a
                href={`mailto:${providers?.officialContactEmail || 'cryptocloudinvestment18@gmail.com'}?subject=${encodeURIComponent('CCI Inquiry — Crypto Cloud Investments')}`}
                className="flex-1 min-h-[42px] px-4 rounded-xl bg-[#D4AF37] hover:bg-[#E5C65C] text-[#070709] text-xs font-bold inline-flex items-center justify-center gap-2"
              >
                <Mail className="w-4 h-4" />
                Email Support Desk
              </a>
              {onOpenSupport && (
                <button
                  type="button"
                  onClick={() => {
                    setContactModalOpen(false);
                    onOpenSupport({ tab: 'ai' });
                  }}
                  className="flex-1 min-h-[42px] px-4 rounded-xl border border-[#D4AF37]/50 text-[#F5E1A4] hover:bg-[#D4AF37]/10 text-xs font-semibold"
                >
                  Open Customer Care
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Terms of Service / Privacy Policy Modal */}
      {legalModal && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label={legalModal === 'terms' ? 'Terms of Service' : 'Privacy Policy'}
        >
          <div className="max-w-lg w-full rounded-2xl border border-[#D4AF37]/40 bg-[#101116] p-6 space-y-4 max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <h3 className="font-display text-xl font-bold text-[#F5E1A4]">
                {legalModal === 'terms' ? 'CCI Terms of Service' : 'CCI Privacy Policy'}
              </h3>
              <button
                type="button"
                onClick={() => setLegalModal(null)}
                aria-label="Close modal"
                className="p-1.5 rounded-lg text-[#9CA3AF] hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {legalModal === 'terms' ? (
              <div className="space-y-3 text-xs text-[#D1D5DB] leading-relaxed">
                <p>
                  <strong className="text-white">1. Supported Assets:</strong> Crypto Cloud
                  Investments (CCI) supports Bitcoin (BTC), Ethereum (ETH), Solana (SOL), and XRP
                  exclusively in this version. Sending unsupported tokens or incorrect networks may
                  result in unrecoverable loss.
                </p>
                <p>
                  <strong className="text-white">2. Genuine Balances &amp; Risk:</strong> Every new
                  client account begins with an Available Balance of $0.00. Balances update only
                  upon blockchain transaction verification or documented investment settlements.
                  Digital asset prices are volatile.
                </p>
                <p>
                  <strong className="text-white">3. Security &amp; Access:</strong> Each client is
                  issued a permanent CCI User ID (e.g., CCI-100001). Never share passwords, 2FA
                  codes, recovery keys, or private keys with anyone, including Customer Care.
                </p>
              </div>
            ) : (
              <div className="space-y-3 text-xs text-[#D1D5DB] leading-relaxed">
                <p>
                  <strong className="text-white">1. Identity Data Collected:</strong> When creating
                  an account via Email, Google Sign-In, or Sign in with Apple, CCI stores your
                  full name, verified email (or Apple Private Relay address), immutable provider
                  subject identifier, and security login audit timestamps.
                </p>
                <p>
                  <strong className="text-white">2. Account Linking Safeguards:</strong> CCI never
                  automatically merges two accounts solely by email address. Linking a new OAuth
                  provider to an existing account always requires explicit password, 2FA, or
                  single-use confirmation code verification.
                </p>
                <p>
                  <strong className="text-white">3. Communications:</strong> New accounts receive a
                  one-time welcome security confirmation email and critical account notices when
                  outbound email credentials are active. For support, email{' '}
                  <a
                    href={`mailto:${providers?.officialContactEmail || 'cryptocloudinvestment18@gmail.com'}`}
                    className="text-[#D4AF37] underline"
                  >
                    {providers?.officialContactEmail || 'cryptocloudinvestment18@gmail.com'}
                  </a>
                  .
                </p>
              </div>
            )}
            <button
              type="button"
              onClick={() => setLegalModal(null)}
              className="w-full min-h-[40px] rounded-xl bg-[#D4AF37] text-[#070709] text-xs font-bold"
            >
              Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
