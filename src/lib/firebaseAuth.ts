import { getApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  browserSessionPersistence,
  getAuth,
  getRedirectResult,
  GoogleAuthProvider,
  setPersistence,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type Auth,
} from 'firebase/auth';

export interface FirebaseClientConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  appId: string;
  storageBucket?: string;
  messagingSenderId?: string;
  oAuthClientId?: string;
}

const CCI_FIREBASE_APP_NAME = 'cci-google-auth';

function getFirebaseAuthInstance(config: FirebaseClientConfig): Auth {
  let app: FirebaseApp;
  const existing = getApps().find((a) => a.name === CCI_FIREBASE_APP_NAME);
  if (existing) {
    app = getApp(CCI_FIREBASE_APP_NAME);
  } else {
    app = initializeApp(
      {
        apiKey: config.apiKey,
        authDomain: config.authDomain,
        projectId: config.projectId,
        appId: config.appId,
        storageBucket: config.storageBucket,
        messagingSenderId: config.messagingSenderId,
      },
      CCI_FIREBASE_APP_NAME,
    );
  }
  const auth = getAuth(app);
  auth.useDeviceLanguage();
  return auth;
}

function createGoogleAccountChooserProvider(): GoogleAuthProvider {
  const provider = new GoogleAuthProvider();
  provider.addScope('email');
  provider.addScope('profile');
  // Encourage Google Account Selection every time rather than silently reusing prior sessions
  provider.setCustomParameters({
    prompt: 'select_account',
  });
  return provider;
}

export type FirebaseGooglePopupResult =
  | { status: 'success'; idToken: string }
  | { status: 'cancelled'; message: string }
  | { status: 'popup_blocked'; message: string }
  | { status: 'error'; message: string };

function mapFirebaseAuthError(err: unknown): {
  status: 'cancelled' | 'popup_blocked' | 'error';
  message: string;
} {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code)
      : '';
  const rawMessage =
    err instanceof Error ? err.message : 'Google authentication could not be completed.';

  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return {
      status: 'cancelled',
      message: 'Google sign-in was cancelled before completing selection. No account changes were made.',
    };
  }
  if (code === 'auth/popup-blocked') {
    return {
      status: 'popup_blocked',
      message: 'Your browser blocked the Google sign-in popup window.',
    };
  }
  if (code === 'auth/unauthorized-domain') {
    return {
      status: 'error',
      message: `Current domain (${window.location.origin}) is not authorized for Google authentication.`,
    };
  }
  if (code === 'auth/network-request-failed') {
    return {
      status: 'error',
      message: 'Network connection interrupted while contacting Google. Please try again.',
    };
  }
  if (code === 'auth/operation-not-allowed') {
    return {
      status: 'error',
      message: 'Google authentication provider is not currently active on this client.',
    };
  }
  return {
    status: 'error',
    message: rawMessage,
  };
}

export async function signInWithFirebaseGooglePopup(
  config: FirebaseClientConfig,
): Promise<FirebaseGooglePopupResult> {
  const auth = getFirebaseAuthInstance(config);
  const provider = createGoogleAccountChooserProvider();

  try {
    const credential = await signInWithPopup(auth, provider);
    const idToken = await credential.user.getIdToken(true);
    return { status: 'success', idToken };
  } catch (err) {
    return mapFirebaseAuthError(err);
  } finally {
    // Clear client-side Firebase session immediately after capturing ID token so
    // session authority stays on CCI server and account chooser prompts fresh next time.
    await signOut(auth).catch(() => {});
  }
}

export async function startFirebaseGoogleRedirect(
  config: FirebaseClientConfig,
): Promise<void> {
  const auth = getFirebaseAuthInstance(config);
  const provider = createGoogleAccountChooserProvider();
  try {
    sessionStorage.setItem('cci_oauth_redirect_pending', '1');
  } catch {
    // ignore sessionStorage restrictions
  }
  await signInWithRedirect(auth, provider);
}

export async function consumeFirebaseGoogleRedirectResult(
  config: FirebaseClientConfig,
): Promise<FirebaseGooglePopupResult | null> {
  const auth = getFirebaseAuthInstance(config);
  try {
    const result = await getRedirectResult(auth);
    if (!result?.user) return null;
    const idToken = await result.user.getIdToken(true);
    return { status: 'success', idToken };
  } catch (err) {
    return mapFirebaseAuthError(err);
  } finally {
    try {
      sessionStorage.removeItem('cci_oauth_redirect_pending');
    } catch {
      // ignore
    }
    await signOut(auth).catch(() => {});
  }
}
