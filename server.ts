import 'dotenv/config';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type NextFunction, type Request, type Response } from 'express';
import {
  addAuditLog,
  addNotification,
  calculateInvestmentProjection,
  computeMiningSummary,
  computeTierSummary,
  createAdminActivityNotification,
  createAdminDepositNotification,
  createSession,
  db,
  ensureUserRealBalanceRows,
  generateAccountCode,
  generateReference,
  generateTicketNumber,
  generateTotpSecret,
  getAdminActivityNotifications,
  getAdminAuditLogs,
  getAdminDemoState,
  getAdminDepositNotifications,
  getAdminDepositNotificationsForUser,
  getAdminLoginActivity,
  getAdminNotificationEmail,
  getAdminRegistrationsOverview,
  getAllSupportTicketsForAdmin,
  getAllTierApprovalsForAdmin,
  getDesignatedAdminEmail,
  getOfficialContactEmail,
  getPlatformSettings,
  getRecentEmailDeliveries,
  getRecentVerificationEvents,
  getSessionUser,
  getSupportTicketsForUser,
  getTierReferenceAmountUsd,
  getUnreadAdminActivityNotificationsCount,
  getUserDepositRequests,
  getUserDirectoryMetrics,
  getUserInvestments,
  getUserKnownDevices,
  getUserLoginHistory,
  getUserNotifications,
  getUserSessions,
  getUserTierApprovals,
  getUserTransactions,
  getUserVerifiedCumulativeDepositUsd,
  getUserWithdrawals,
  getWallets,
  hashPassword,
  initDatabase,
  isAdminPasswordClaimed,
  LEGACY_REMOVED_ADMIN_EMAIL,
  mapAuditRow,
  mapDepositRequestRow,
  mapInvestmentRow,
  mapTransactionRow,
  mapWithdrawalRow,
  markAdminActivityNotificationsRead,
  recordLoginAttempt,
  recordVerificationEvent,
  rowToUserAccount,
  runInTransaction,
  sha256Hex,
  updateAdminActivityNotificationEmailStatus,
  verifyPassword,
  verifyTotpCode,
} from './server/db.ts';
import {
  ensureDeviceCookie,
  getAdminUserId,
  handleRegistrationActivity,
  handleSuccessfulLoginActivity,
  resolveDeviceContext,
} from './server/activity.ts';
import {
  checkXrpDestinationTagRequirement,
  scanRecentVaultDeposits,
  validateCryptoAddress,
  verifyAllInitialQrCodes,
  verifyBlockchainDeposit,
} from './server/cryptoVerify.ts';
import { getLiveMarketQuotes } from './server/market.ts';
import {
  buildAppleAuthUrl,
  buildGoogleAuthUrl,
  consumeOAuthHandoff,
  consumeOAuthState,
  createOAuthHandoff,
  exchangeGoogleCode,
  getAppBaseUrl,
  getFirebaseClientConfig,
  getKnownRuntimeOrigins,
  isAppleOAuthConfigured,
  isAppleServerTokenConfigured,
  isGoogleClientIdConfigured,
  isGoogleOAuthConfigured,
  verifyAppleAuthorizationCodeIfConfigured,
  verifyAppleIdToken,
  verifyFirebaseGoogleIdToken,
  verifyGoogleIdToken,
} from './server/oauth.ts';
import {
  getEmailProviderStatus,
  isRealEmailDeliverable,
  retryAllPendingEmails,
  retryEmailDeliveryById,
  sendAdminNotificationEmail,
  sendSecurityCodeEmail,
  sendSupportReplyCustomerNotification,
  sendSupportTicketCustomerConfirmation,
  sendWelcomeEmailIfEligible,
  startEmailRetryWorker,
  syncResendDeliveryStatus,
  verifyAndProcessResendWebhook,
  verifyEmailTransportConnection,
  type EmailAttachmentInput,
} from './server/mailer.ts';
import { generateSupportAssistantReply } from './server/supportAi.ts';
import type {
  AdminActivityOverview,
  AdminUserDirectoryRow,
  AdminUserDossier,
  AssetHolding,
  AssetTicker,
  DepositVerificationStatus,
  EmailVerificationChallengeInfo,
  EmailVerificationFlowType,
  OAuthLinkChallengeInfo,
  PortfolioSummary,
  UserAccount,
} from './shared/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

initDatabase();
startEmailRetryWorker();

const app = express();
app.set('trust proxy', 1);

// Resend Delivery & Bounce Webhook (must read raw payload before express.json)
app.post(
  '/api/webhooks/resend',
  express.raw({ type: 'application/json', limit: '1mb' }),
  (req: Request, res: Response) => {
    const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.from(String(req.body || ''), 'utf8');
    const result = verifyAndProcessResendWebhook({
      rawBody,
      svixId: String(req.headers['svix-id'] || ''),
      svixTimestamp: String(req.headers['svix-timestamp'] || ''),
      svixSignature: String(req.headers['svix-signature'] || ''),
    });
    res.status(result.statusCode).json({ ok: result.ok, message: result.message });
  },
);

app.use(express.json({ limit: '5mb' }));
app.use(express.urlencoded({ extended: true, limit: '5mb' }));

const PORT =
  process.env.NODE_ENV !== 'production' &&
  process.env.NGINX_PORT &&
  process.env.PORT === process.env.NGINX_PORT
    ? Number(process.env.DEFAULT_APP_PORT) || 3002
    : Number(process.env.PORT) || 3002;

interface AuthedRequest extends Request {
  user?: UserAccount;
  sessionId?: string;
}

function getClientIp(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.length > 0) {
    return fwd.split(',')[0].trim();
  }
  return req.ip || '127.0.0.1';
}

function extractBearerToken(req: Request): string {
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  return '';
}

const REMEMBER_ME_COOKIE = 'cci_remember_me';
const REMEMBER_ME_MAX_AGE_SECONDS = 30 * 24 * 60 * 60;

function getRememberMeCookie(req: Request): string {
  const cookies = req.headers.cookie?.split(';') ?? [];
  const cookie = cookies.find((entry) => entry.trim().startsWith(`${REMEMBER_ME_COOKIE}=`));
  return cookie ? cookie.trim().slice(REMEMBER_ME_COOKIE.length + 1) : '';
}

function setRememberMeCookie(req: Request, res: Response, token: string): void {
  const secure = process.env.NODE_ENV === 'production' || req.secure ? '; Secure' : '';
  res.setHeader(
    'Set-Cookie',
    `${REMEMBER_ME_COOKIE}=${token}; Path=/; Max-Age=${REMEMBER_ME_MAX_AGE_SECONDS}; HttpOnly; SameSite=Lax${secure}`,
  );
}

function clearRememberMeCookie(req: Request, res: Response): void {
  const secure = process.env.NODE_ENV === 'production' || req.secure ? '; Secure' : '';
  res.setHeader(
    'Set-Cookie',
    `${REMEMBER_ME_COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax${secure}`,
  );
}

function getSuspendedAccountMessage(reason?: string | null): string {
  const cleanReason = reason?.trim();
  return `This CCI account has been suspended${cleanReason ? ` (${cleanReason})` : ''}. Contact ${getOfficialContactEmail()} for assistance.`;
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  const session = getSessionUser(token) ?? getSessionUser(getRememberMeCookie(req));
  if (!session) {
    res.status(401).json({ error: 'Authentication required. Please sign in to continue.' });
    return;
  }
  if (session.user.accountStatus === 'suspended') {
    res.status(403).json({
      error: getSuspendedAccountMessage(session.user.suspendedReason),
      accountSuspended: true,
    });
    return;
  }
  req.user = session.user;
  req.sessionId = session.sessionId;
  next();
}

function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction): void {
  requireAuth(req, res, () => {
    if (!req.user || req.user.role !== 'admin') {
      res.status(403).json({ error: 'Administrator privileges required.' });
      return;
    }
    next();
  });
}

function disableFeature(message: string) {
  return (_req: Request, res: Response, _next: NextFunction): void => {
    res.status(410).json({ error: message });
  };
}

const disableMining = disableFeature('Mining has been disabled.');
const disableInternalTransfers = disableFeature('Internal transfers have been disabled.');

// ================= LIVE REAL-TIME SERVER-SENT EVENTS (SSE) SYNC =================
// Short-lived single-use SSE tickets ensure session Bearer tokens are never sent in URLs.
const sseTickets = new Map<
  string,
  { userId: string; role: 'user' | 'admin'; expiresAt: number }
>();
const sseClients = new Map<string, Set<Response>>();
const sseAdminClients = new Set<Response>();

function emitUserEvent(
  userId: string,
  event: string,
  payload: Record<string, unknown>,
): void {
  const listeners = sseClients.get(userId);
  if (!listeners || listeners.size === 0) return;
  const serialized = `event: ${event}\ndata: ${JSON.stringify({ ...payload, timestamp: new Date().toISOString() })}\n\n`;
  for (const res of listeners) {
    try {
      res.write(serialized);
    } catch {
      listeners.delete(res);
    }
  }
}

function emitAdminEvent(event: string, payload: Record<string, unknown>): void {
  if (sseAdminClients.size === 0) return;
  const serialized = `event: ${event}\ndata: ${JSON.stringify({ ...payload, timestamp: new Date().toISOString() })}\n\n`;
  for (const res of sseAdminClients) {
    try {
      res.write(serialized);
    } catch {
      sseAdminClients.delete(res);
    }
  }
}

app.use((req: Request, res: Response, next: NextFunction) => {
  const isMutation = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method);
  if (!isMutation || !req.path.startsWith('/api/') || req.path.startsWith('/api/events/')) {
    next();
    return;
  }

  res.once('finish', () => {
    const authenticatedRequest = req as AuthedRequest;
    if (
      res.statusCode < 200 ||
      res.statusCode >= 300 ||
      !authenticatedRequest.user
    ) {
      return;
    }

    emitUserEvent(authenticatedRequest.user.id, 'dashboard_refresh', {
      source: 'account_update',
    });
    if (authenticatedRequest.user.role === 'admin') {
      emitAdminEvent('admin_activity_update', { type: 'data_refresh' });
    }
  });

  next();
});

function getUserVerifiedDepositReferences(userId: string): string[] {
  const refs = new Set<string>();
  const txRows = db
    .prepare(`
      SELECT reference FROM real_transactions
      WHERE user_id = ? AND tx_type = 'deposit' AND status = 'confirmed' AND tx_hash IS NOT NULL
      ORDER BY created_at DESC LIMIT 20
    `)
    .all(userId) as Array<{ reference: string }>;
  for (const r of txRows) {
    if (r.reference) refs.add(String(r.reference));
  }
  const depRows = db
    .prepare(`
      SELECT reference FROM deposit_requests
      WHERE user_id = ? AND verification_status IN ('Deposit confirmed', 'Deposit credited')
      ORDER BY updated_at DESC LIMIT 20
    `)
    .all(userId) as Array<{ reference: string }>;
  for (const r of depRows) {
    if (r.reference) refs.add(String(r.reference));
  }
  return Array.from(refs);
}

function sanitizeEmail(raw: unknown): string {
  return typeof raw === 'string' ? raw.trim().toLowerCase() : '';
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 160;
}

function maskEmailAddress(email: string): string {
  const [local, domain] = email.split('@');
  if (!local || !domain) return '***';
  const prefix = local.slice(0, Math.min(2, local.length));
  return `${prefix}***@${domain}`;
}

const EMAIL_CODE_EXPIRY_MS = 5 * 60 * 1000;
const EMAIL_CODE_RESEND_COOLDOWN_MS = 60 * 1000;
const EMAIL_CODE_MAX_ATTEMPTS = 5;
const EMAIL_CODE_MAX_RESENDS = 5;

const rateLimitBuckets = new Map<string, number[]>();

function checkRateLimit(
  key: string,
  maxRequests: number,
  windowMs: number,
): { allowed: boolean; retryAfterSeconds: number } {
  const now = Date.now();
  const windowStart = now - windowMs;
  const recent = (rateLimitBuckets.get(key) || []).filter((ts) => ts > windowStart);
  if (recent.length >= maxRequests) {
    const oldest = recent[0];
    const retryAfterSeconds = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
    rateLimitBuckets.set(key, recent);
    return { allowed: false, retryAfterSeconds };
  }
  recent.push(now);
  rateLimitBuckets.set(key, recent);
  if (rateLimitBuckets.size > 5000) {
    for (const [bucketKey, stamps] of rateLimitBuckets.entries()) {
      if (stamps.every((s) => s <= windowStart)) rateLimitBuckets.delete(bucketKey);
    }
  }
  return { allowed: true, retryAfterSeconds: 0 };
}

function getVerificationContextCopy(flowType: EmailVerificationFlowType): {
  emailType: 'verify_email' | 'login_verification';
  contextLine: string;
  providerLabel?: string;
} {
  switch (flowType) {
    case 'register':
      return {
        emailType: 'verify_email',
        contextLine:
          'Enter this single-use 6-digit code on the VERIFY YOUR EMAIL screen to complete your Crypto Cloud Investments registration. Expires in 5 minutes.',
      };
    case 'google_register':
      return {
        emailType: 'verify_email',
        providerLabel: 'Google Sign-In',
        contextLine:
          'Enter this single-use 6-digit code to verify your Google account email and complete your Crypto Cloud Investments registration. Expires in 5 minutes.',
      };
    case 'apple_register':
      return {
        emailType: 'verify_email',
        providerLabel: 'Apple Sign-In',
        contextLine:
          'Enter this single-use 6-digit code to verify your Apple account email and complete your Crypto Cloud Investments registration. Expires in 5 minutes.',
      };
    case 'google_login':
      return {
        emailType: 'login_verification',
        providerLabel: 'Google Sign-In',
        contextLine:
          'Enter this single-use 6-digit code to confirm your Google Sign-In access to Crypto Cloud Investments. Expires in 5 minutes.',
      };
    case 'apple_login':
      return {
        emailType: 'login_verification',
        providerLabel: 'Apple Sign-In',
        contextLine:
          'Enter this single-use 6-digit code to confirm your Apple Sign-In access to Crypto Cloud Investments. Expires in 5 minutes.',
      };
    default:
      return {
        emailType: 'login_verification',
        contextLine:
          'Enter this single-use 6-digit security verification code to complete your Crypto Cloud Investments sign-in. Expires in 5 minutes.',
      };
  }
}

async function issueEmailVerificationChallenge(params: {
  flowType: EmailVerificationFlowType;
  userId?: string | null;
  accountCode?: string | null;
  targetEmail: string;
  pendingFullName?: string | null;
  pendingPasswordHash?: string | null;
  authMethod: string;
  providerSub?: string | null;
  providerEmail?: string | null;
  isPrivateEmail?: boolean;
  ip: string;
  ua: string;
  baseUrl: string;
}): Promise<EmailVerificationChallengeInfo> {
  const targetEmail = params.targetEmail.trim().toLowerCase();
  if (!isRealEmailDeliverable(targetEmail)) {
    throw new Error('A deliverable email address is required for email verification.');
  }
  const emailInfo = getEmailProviderStatus();
  if (!emailInfo.configured) {
    throw new Error(
      emailInfo.diagnostic ||
        'Verification emails cannot be sent because no transactional email provider is configured.',
    );
  }

  const rawToken = crypto.randomBytes(24).toString('base64url');
  const code = String(crypto.randomInt(100000, 1000000));
  const challengeId = crypto.randomUUID();
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const expiresAt = new Date(nowMs + EMAIL_CODE_EXPIRY_MS).toISOString();
  const resendAvailableAt = new Date(nowMs + EMAIL_CODE_RESEND_COOLDOWN_MS).toISOString();

  runInTransaction(() => {
    db.prepare(
      `UPDATE auth_challenges SET used = 1 WHERE LOWER(target_email) = LOWER(?) AND flow_type = ? AND used = 0`,
    ).run(targetEmail, params.flowType);

    db.prepare(`
      INSERT INTO auth_challenges (
        id, token_hash, flow_type, user_id, target_email, code_hash,
        pending_full_name, pending_password_hash, auth_method, provider_sub, provider_email,
        is_private_email, attempts, max_attempts, resend_count, resend_available_at,
        expires_at, used, ip_address, user_agent, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 0, ?, ?, 0, ?, ?, ?)
    `).run(
      challengeId,
      sha256Hex(rawToken),
      params.flowType,
      params.userId ?? null,
      targetEmail,
      sha256Hex(code),
      params.pendingFullName ?? null,
      params.pendingPasswordHash ?? null,
      params.authMethod,
      params.providerSub ?? null,
      params.providerEmail ?? null,
      params.isPrivateEmail ? 1 : 0,
      EMAIL_CODE_MAX_ATTEMPTS,
      resendAvailableAt,
      expiresAt,
      params.ip,
      params.ua.slice(0, 240),
      nowIso,
    );
  });

  const copy = getVerificationContextCopy(params.flowType);
  const delivery = await sendSecurityCodeEmail({
    userId: params.userId ?? null,
    recipientEmail: targetEmail,
    accountCode: params.accountCode ?? null,
    emailType: copy.emailType,
    code,
    baseUrl: params.baseUrl,
    contextLine: copy.contextLine,
    expiryMinutes: 5,
  }).catch((err) => ({
    status: 'failed' as const,
    provider: 'none' as const,
    providerMessageId: null,
    error: err instanceof Error ? err.message : 'Verification email dispatch failed.',
  }));

  recordVerificationEvent({
    userId: params.userId ?? null,
    accountCode: params.accountCode ?? null,
    email: targetEmail,
    flowType: params.flowType,
    outcome: 'issued',
    deliveryStatus: delivery.status,
    ipAddress: params.ip,
    userAgent: params.ua,
    details: `5-minute single-use code issued (${params.authMethod})${delivery.providerMessageId ? ` · msgId:${delivery.providerMessageId}` : ''}.`,
  });

  return {
    challengeToken: rawToken,
    flowType: params.flowType,
    maskedEmail: maskEmailAddress(targetEmail),
    expiresAt,
    resendAvailableAt,
    attemptsRemaining: EMAIL_CODE_MAX_ATTEMPTS,
    maxAttempts: EMAIL_CODE_MAX_ATTEMPTS,
    emailSent: delivery.status === 'sent',
    deliveryStatus: delivery.status,
    deliveryError: delivery.error,
    providerLabel: copy.providerLabel,
    providerMessageId: delivery.providerMessageId,
    providerName: delivery.provider,
  };
}

function renderOAuthCallbackResponse(
  res: Response,
  baseUrl: string,
  flowMode: 'popup' | 'redirect',
  payload: Record<string, unknown>,
): void {
  const handoffCode = createOAuthHandoff(payload);
  const handoffUrl = `${baseUrl}/?cci_oauth_code=${encodeURIComponent(handoffCode)}`;

  if (flowMode === 'redirect') {
    res.redirect(302, handoffUrl);
    return;
  }

  const safeJson = JSON.stringify(payload);
  const safeOrigin = JSON.stringify(baseUrl);
  const safeHandoffUrl = JSON.stringify(handoffUrl);
  const isError = payload.type === 'CCI_OAUTH_ERROR';
  const statusTitle = isError
    ? 'Authentication Did Not Complete'
    : payload.type === 'CCI_OAUTH_LINK_REQUIRED'
      ? 'Account Linking Verification Required'
      : payload.type === 'CCI_OAUTH_VERIFY_EMAIL'
        ? 'Email Verification Required'
        : 'Authentication Complete';

  res.send(`<!doctype html>
<html lang="en">
  <head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" /><title>CCI Authentication</title></head>
  <body style="background:#070709;color:#F5F5F7;font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:24px;text-align:center;">
    <div style="max-width:420px;border:1px solid rgba(212,175,55,0.4);background:#101116;border-radius:14px;padding:24px;">
      <p style="color:#D4AF37;font-weight:700;font-size:12px;letter-spacing:0.12em;margin:0 0 8px;">CRYPTO CLOUD INVESTMENTS (CCI)</p>
      <h1 style="font-size:18px;margin:0 0 10px;color:#FFFFFF;">${statusTitle}</h1>
      <p style="font-size:13px;color:#C7CDD8;line-height:1.5;margin:0 0 18px;">
        ${isError ? String(payload.error || 'Please return to CCI and try again.') : 'Returning securely to your CCI window...'}
      </p>
      <a id="fallback-link" href="${handoffUrl.replace(/"/g, '&quot;')}" style="display:inline-block;padding:10px 18px;border-radius:8px;background:#D4AF37;color:#070709;font-weight:700;font-size:13px;text-decoration:none;">
        Continue to Crypto Cloud Investments
      </a>
    </div>
    <script>
      (function () {
        var sent = false;
        try {
          if (typeof BroadcastChannel !== 'undefined') {
            var ch = new BroadcastChannel('cci_oauth_channel');
            ch.postMessage(${safeJson});
            ch.close();
          }
        } catch (_) {}
        try {
          if (window.opener && !window.opener.closed) {
            window.opener.postMessage(${safeJson}, ${safeOrigin});
            sent = true;
            window.close();
          }
        } catch (e) {
          try {
            if (window.opener && !window.opener.closed) {
              window.opener.postMessage(${safeJson}, '*');
              sent = true;
              window.close();
            }
          } catch (_) {}
        }
        if (!sent) {
          window.setTimeout(function () {
            try { window.close(); } catch (_) {}
            window.location.replace(${safeHandoffUrl});
          }, 220);
        }
      })();
    </script>
  </body>
</html>`);
}

// Apple Services ID domain association file when configured
app.get('/.well-known/apple-developer-domain-association.txt', (_req: Request, res: Response) => {
  const token = process.env.APPLE_DOMAIN_ASSOCIATION?.trim();
  if (!token) {
    res.status(404).type('text/plain').send('Apple domain association token not configured.');
    return;
  }
  res.type('text/plain').send(token);
});

// Health & Provider Status
app.get('/api/health', async (_req: Request, res: Response) => {
  const qrStatus = await verifyAllInitialQrCodes();
  res.json({
    ok: true,
    platform: 'CRYPTO CLOUD INVESTMENTS (CCI)',
    qrVerifiedCount: qrStatus.filter((q) => q.verified).length,
    supportedAssets: ['BTC', 'ETH', 'SOL', 'XRP'],
  });
});

app.get('/api/auth/providers', (req: Request, res: Response) => {
  ensureDeviceCookie(req, res);
  const { currentOrigin, devOrigin, sharedOrigin } = getKnownRuntimeOrigins(req);
  const emailInfo = getEmailProviderStatus();
  const firebaseConfig = getFirebaseClientConfig();
  const directGoogleConfigured = isGoogleOAuthConfigured();
  const firebaseGoogleConfigured = Boolean(firebaseConfig);
  res.json({
    googleConfigured: directGoogleConfigured || firebaseGoogleConfigured,
    directGoogleOAuthConfigured: directGoogleConfigured,
    firebaseGoogleConfigured,
    firebaseConfig,
    googleClientId: isGoogleClientIdConfigured() ? process.env.GOOGLE_CLIENT_ID!.trim() : null,
    appleConfigured: isAppleOAuthConfigured(),
    appleServerTokenConfigured: isAppleServerTokenConfigured(),
    googleCallbackUrl: `${currentOrigin}/api/auth/google/callback`,
    appleCallbackUrl: `${currentOrigin}/api/auth/apple/callback`,
    devOrigin,
    sharedOrigin,
    emailConfigured: emailInfo.configured,
    emailProvider: emailInfo.provider,
    officialContactEmail: getOfficialContactEmail(),
    adminEmail: getDesignatedAdminEmail(),
    adminClaimed: isAdminPasswordClaimed(),
  });
});

app.get('/api/wallets/public', (_req: Request, res: Response) => {
  const wallets = getWallets(false);
  res.json({ wallets });
});

app.get('/api/wallets/qr-verify', async (_req: Request, res: Response) => {
  const results = await verifyAllInitialQrCodes();
  res.json({ results });
});

app.get('/api/wallets/xrp-tag-check', async (_req: Request, res: Response) => {
  const xrpWallet = getWallets(true).find((w) => w.ticker === 'XRP');
  if (!xrpWallet) {
    res.status(404).json({ error: 'XRP wallet not configured.' });
    return;
  }
  const check = await checkXrpDestinationTagRequirement(xrpWallet.address);
  res.json({
    address: xrpWallet.address,
    destinationTagRequired: check.requireDestTag,
    destinationTag: xrpWallet.destinationTag,
    checkedOnLedger: check.checkedOnLedger,
    note: check.note,
  });
});

app.get('/api/markets', async (_req: Request, res: Response) => {
  const data = await getLiveMarketQuotes();
  res.json(data);
});

// Auth: Email Registration (deferred user creation until 6-digit email verification code succeeds)
app.post('/api/auth/register', async (req: Request, res: Response) => {
  const ip = getClientIp(req);
  const ua = String(req.headers['user-agent'] || 'Web Browser');
  const fullName = typeof req.body?.fullName === 'string' ? req.body.fullName.trim() : '';
  const email = sanitizeEmail(req.body?.email);
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const confirmPassword =
    typeof req.body?.confirmPassword === 'string' ? req.body.confirmPassword : '';
  const acceptedTerms = Boolean(req.body?.acceptedTerms);
  const acceptedPrivacy = Boolean(req.body?.acceptedPrivacy);

  const ipLimit = checkRateLimit(`register:ip:${ip}`, 12, 15 * 60 * 1000);
  if (!ipLimit.allowed) {
    res.status(429).json({
      error: `Too many registration requests. Please wait ${ipLimit.retryAfterSeconds} seconds before trying again.`,
    });
    return;
  }

  if (fullName.length < 2 || fullName.length > 100) {
    res.status(400).json({ error: 'Please enter your full name (2–100 characters).' });
    return;
  }
  if (!isValidEmail(email) || !isRealEmailDeliverable(email)) {
    res.status(400).json({ error: 'Please enter a valid deliverable email address.' });
    return;
  }
  if (password.length < 8 || password.length > 128) {
    res.status(400).json({ error: 'Password must be at least 8 characters long.' });
    return;
  }
  if (password !== confirmPassword) {
    res.status(400).json({ error: 'Passwords do not match.' });
    return;
  }
  if (!acceptedTerms || !acceptedPrivacy) {
    res.status(400).json({
      error: 'You must accept both the Terms of Service and Privacy Policy to create an account.',
    });
    return;
  }

  const adminEmail = getDesignatedAdminEmail();
  if (email === adminEmail) {
    res.status(409).json({
      error:
        'This email is reserved for the designated administrator account. Please sign in or complete the first-run Administrator Claim.',
    });
    return;
  }

  const existing = db.prepare(`SELECT id FROM users WHERE LOWER(email) = ?`).get(email);
  if (existing) {
    res.status(409).json({ error: 'An account with this email address already exists.' });
    return;
  }

  const emailLimit = checkRateLimit(`register:email:${email}`, 5, 15 * 60 * 1000);
  if (!emailLimit.allowed) {
    res.status(429).json({
      error: `Too many verification requests for this email. Please wait ${emailLimit.retryAfterSeconds} seconds.`,
    });
    return;
  }

  let verificationChallenge: EmailVerificationChallengeInfo;
  try {
    verificationChallenge = await issueEmailVerificationChallenge({
      flowType: 'register',
      userId: null,
      targetEmail: email,
      pendingFullName: fullName,
      pendingPasswordHash: hashPassword(password),
      authMethod: 'email',
      ip,
      ua,
      baseUrl: getAppBaseUrl(req),
    });
  } catch (err) {
    res.status(503).json({
      ok: false,
      emailConfigured: false,
      error: err instanceof Error ? err.message : 'Verification email could not be dispatched.',
    });
    return;
  }

  res.status(200).json({
    verificationRequired: true,
    verificationChallenge,
  });
});

// Auth: First-Run Administrator Claim
app.post('/api/auth/admin-claim', async (req: Request, res: Response) => {
  if (isAdminPasswordClaimed()) {
    res.status(403).json({
      error: 'Administrator credentials have already been claimed or configured via environment secrets.',
    });
    return;
  }

  const email = sanitizeEmail(req.body?.email);
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const confirmPassword =
    typeof req.body?.confirmPassword === 'string' ? req.body.confirmPassword : '';
  const adminEmail = getDesignatedAdminEmail();

  if (email !== adminEmail) {
    res.status(403).json({
      error: `Only the designated administrator email (${adminEmail}) can claim initial admin access.`,
    });
    return;
  }
  if (password.length < 10 || password.length > 128) {
    res.status(400).json({ error: 'Administrator password must be at least 10 characters.' });
    return;
  }
  if (password !== confirmPassword) {
    res.status(400).json({ error: 'Passwords do not match.' });
    return;
  }

  const adminRow = db
    .prepare(`SELECT * FROM users WHERE LOWER(email) = ?`)
    .get(adminEmail) as Record<string, unknown> | undefined;
  if (!adminRow) {
    res.status(404).json({ error: 'Administrator account record not found.' });
    return;
  }

  const ip = getClientIp(req);
  const ua = String(req.headers['user-agent'] || 'Web Browser');
  const passwordHash = hashPassword(password);

  runInTransaction(() => {
    const updated = db
      .prepare(`UPDATE users SET password_hash = ?, email_verified = 1 WHERE id = ? AND password_hash IS NULL`)
      .run(passwordHash, String(adminRow.id));
    if (updated.changes === 0) {
      throw new Error('Administrator credentials already claimed.');
    }
    addAuditLog(
      String(adminRow.id),
      adminEmail,
      'ADMIN_BOOTSTRAP_CLAIM',
      String(adminRow.id),
      'Initial administrator password claimed via first-run security setup.',
      ip,
    );
  });

  const session = createSession(String(adminRow.id), ua, ip);
  const refreshed = db
    .prepare(`SELECT * FROM users WHERE id = ?`)
    .get(String(adminRow.id)) as Record<string, unknown>;
  const adminAccount = rowToUserAccount(refreshed);

  await handleSuccessfulLoginActivity({
    req,
    res,
    user: adminAccount,
    authMethod: 'admin_claim',
    idempotencyKey: `session:${session.sessionId}`,
    emitAdminEvent: () =>
      emitAdminEvent('admin_activity_update', {
        type: 'login',
        accountCode: adminAccount.accountCode,
      }),
  });

  void sendAdminNotificationEmail({
    emailType: 'admin_security_alert',
    userId: String(adminRow.id),
    subject: 'CCI Security Alert: Initial Administrator Password Claimed',
    headline: 'Initial Administrator Claim Completed',
    badgeLabel: 'ADMIN CLAIM',
    reference: String(adminRow.account_code || 'CCI-ADMIN-01'),
    details: [
      { label: 'Account ID', value: String(adminRow.account_code || 'CCI-ADMIN-01') },
      { label: 'Login Email', value: adminEmail },
      { label: 'Source IP', value: ip },
    ],
    baseUrl: getAppBaseUrl(req),
  }).catch(() => {});

  res.json({
    token: session.token,
    user: adminAccount,
  });
});

// Auth: Login
app.post('/api/auth/login', async (req: Request, res: Response) => {
  const email = sanitizeEmail(req.body?.email);
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const totpCode = typeof req.body?.totpCode === 'string' ? req.body.totpCode.trim() : '';
  const rememberMe = req.body?.rememberMe === true;
  const ip = getClientIp(req);
  const ua = String(req.headers['user-agent'] || 'Web Browser');

  const ipLimit = checkRateLimit(`login:ip:${ip}`, 30, 15 * 60 * 1000);
  if (!ipLimit.allowed) {
    res.status(429).json({
      error: `Too many sign-in attempts. Please wait ${ipLimit.retryAfterSeconds} seconds before trying again.`,
    });
    return;
  }

  if (!isValidEmail(email) || !password) {
    res.status(400).json({ error: 'Please provide both email address and password.' });
    return;
  }

  const emailLimit = checkRateLimit(`login:email:${email}`, 12, 15 * 60 * 1000);
  if (!emailLimit.allowed) {
    res.status(429).json({
      error: `Too many sign-in attempts for this account. Please wait ${emailLimit.retryAfterSeconds} seconds.`,
    });
    return;
  }

  const row = db
    .prepare(`SELECT * FROM users WHERE LOWER(email) = ?`)
    .get(email) as Record<string, unknown> | undefined;

  if (!row) {
    res.status(401).json({ error: 'Invalid email address or password.' });
    return;
  }

  const userId = String(row.id);
  const adminEmail = getDesignatedAdminEmail();
  const envPasscode = process.env.ADMIN_PASSCODE?.trim();

  let passwordValid = false;
  if (email === adminEmail && envPasscode) {
    const a = Buffer.from(password);
    const b = Buffer.from(envPasscode);
    passwordValid = a.length === b.length && crypto.timingSafeEqual(a, b);
  } else if (row.password_hash) {
    passwordValid = verifyPassword(password, String(row.password_hash));
  } else {
    res.status(401).json({
      error:
        email === adminEmail
          ? 'Administrator password has not been claimed yet. Use the First-Run Admin Setup below.'
          : 'This account uses Google or Apple Sign-In. Please continue with your linked provider.',
    });
    return;
  }

  if (!passwordValid) {
    const devCtx = resolveDeviceContext(req, res);
    recordLoginAttempt(userId, 'email', ip, ua, false, {
      deviceCategory: devCtx.deviceCategory,
      browser: devCtx.browser,
      os: devCtx.os,
      deviceLabel: devCtx.deviceLabel,
      deviceHash: devCtx.deviceHash,
      isNewDevice: false,
    });
    const windowIso = new Date(Date.now() - 15 * 60 * 1000).toISOString();
    const recentFails = db
      .prepare(
        `SELECT COUNT(*) AS cnt FROM login_history WHERE user_id = ? AND success = 0 AND created_at >= ?`,
      )
      .get(userId, windowIso) as { cnt: number };
    if (Number(recentFails?.cnt || 0) >= 3) {
      const failAlert = createAdminActivityNotification({
        notificationType: 'login_security',
        severity: 'critical',
        userId,
        userAccountCode: String(row.account_code),
        userEmail: String(row.email),
        userName: String(row.full_name),
        authMethod: 'Email & Password',
        deviceCategory: devCtx.deviceCategory,
        browser: devCtx.browser,
        os: devCtx.os,
        deviceLabel: devCtx.deviceLabel,
        reference: String(row.account_code),
        title: `Repeated Failed Sign-Ins: ${String(row.account_code)}`,
        summary: `${recentFails.cnt} failed password attempts detected within 15 minutes from ${devCtx.deviceLabel}.`,
      });
      const adminUid = getAdminUserId();
      if (failAlert.created && adminUid) {
        addNotification(
          adminUid,
          `Repeated Failed Sign-Ins (${String(row.account_code)})`,
          `${recentFails.cnt} failed sign-in attempts within 15m (${devCtx.deviceLabel}).`,
          'security',
          String(row.account_code),
          'Security Alert',
        );
      }
      emitAdminEvent('admin_activity_update', {
        type: 'login_security',
        accountCode: String(row.account_code),
      });
      void sendAdminNotificationEmail({
        emailType: 'admin_security_alert',
        userId,
        subject: `CCI Security Alert: Repeated Failed Sign-Ins (${String(row.account_code)})`,
        headline: 'Multiple Failed Login Attempts Detected',
        badgeLabel: 'SECURITY ALERT',
        reference: String(row.account_code),
        details: [
          { label: 'CCI User ID', value: String(row.account_code) },
          { label: 'Account Email', value: String(row.email) },
          { label: 'Failed Attempts (15m)', value: String(recentFails.cnt) },
          { label: 'Device Environment', value: devCtx.deviceLabel },
        ],
        baseUrl: getAppBaseUrl(req),
      })
        .then((emailRes) => {
          updateAdminActivityNotificationEmailStatus(failAlert.id, emailRes.status);
        })
        .catch(() => {});
    }
    res.status(401).json({ error: 'Invalid email address or password.' });
    return;
  }

  if (String(row.account_status || 'active') === 'suspended') {
    res.status(403).json({
      error: getSuspendedAccountMessage(
        row.suspended_reason ? String(row.suspended_reason) : null,
      ),
      accountSuspended: true,
    });
    return;
  }

  if (Number(row.totp_enabled) === 1 && row.totp_secret) {
    if (!totpCode) {
      res.status(200).json({ requiresTwoFactor: true });
      return;
    }
    if (!verifyTotpCode(String(row.totp_secret), totpCode)) {
      const devCtx = resolveDeviceContext(req, res);
      recordLoginAttempt(userId, 'email', ip, ua, false, {
        deviceCategory: devCtx.deviceCategory,
        browser: devCtx.browser,
        os: devCtx.os,
        deviceLabel: devCtx.deviceLabel,
        deviceHash: devCtx.deviceHash,
        isNewDevice: false,
      });
      const totpAlert = createAdminActivityNotification({
        notificationType: 'login_security',
        severity: 'critical',
        userId,
        userAccountCode: String(row.account_code),
        userEmail: String(row.email),
        userName: String(row.full_name),
        authMethod: 'Email & Password (2FA)',
        deviceCategory: devCtx.deviceCategory,
        browser: devCtx.browser,
        os: devCtx.os,
        deviceLabel: devCtx.deviceLabel,
        reference: String(row.account_code),
        title: `Failed 2FA Verification: ${String(row.account_code)}`,
        summary: `Invalid 2FA verification code entered for ${String(row.email)} from ${devCtx.deviceLabel}.`,
      });
      emitAdminEvent('admin_activity_update', {
        type: 'login_security',
        accountCode: String(row.account_code),
      });
      void sendAdminNotificationEmail({
        emailType: 'admin_security_alert',
        userId,
        subject: `CCI Security Alert: Failed 2FA Verification (${String(row.account_code)})`,
        headline: 'Invalid Two-Factor Authentication Attempt',
        badgeLabel: '2FA WARNING',
        reference: String(row.account_code),
        details: [
          { label: 'CCI User ID', value: String(row.account_code) },
          { label: 'Account Email', value: String(row.email) },
          { label: 'Device Environment', value: devCtx.deviceLabel },
        ],
        baseUrl: getAppBaseUrl(req),
      })
        .then((emailRes) => {
          updateAdminActivityNotificationEmailStatus(totpAlert.id, emailRes.status);
        })
        .catch(() => {});
      res.status(401).json({ error: 'Invalid two-factor authentication code.' });
      return;
    }
  }

  const account = rowToUserAccount(row);
  const previousRememberedToken = getRememberMeCookie(req);
  if (previousRememberedToken) {
    const previousSession = getSessionUser(previousRememberedToken);
    if (previousSession) {
      db.prepare(`UPDATE sessions SET revoked = 1 WHERE id = ?`).run(previousSession.sessionId);
    }
  }

  const session = createSession(account.id, ua, ip, rememberMe);
  if (rememberMe) {
    setRememberMeCookie(req, res, session.token);
  } else {
    clearRememberMeCookie(req, res);
  }

  const activity = await handleSuccessfulLoginActivity({
    req,
    res,
    user: account,
    authMethod: 'email',
    idempotencyKey: `session:${session.sessionId}`,
    emitAdminEvent: () =>
      emitAdminEvent('admin_activity_update', {
        type: 'login',
        accountCode: account.accountCode,
      }),
  });

  res.status(200).json({
    token: session.token,
    user: account,
    isNewDevice: activity.isNewDevice,
  });
});

// Auth: Verify 6-digit single-use email code (Registration, Login, Google/Apple Sign-In)
app.post('/api/auth/verify-code', async (req: Request, res: Response) => {
  const ip = getClientIp(req);
  const ua = String(req.headers['user-agent'] || 'Web Browser');
  const challengeToken =
    typeof req.body?.challengeToken === 'string' ? req.body.challengeToken.trim() : '';
  const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';

  const ipLimit = checkRateLimit(`verify_code:ip:${ip}`, 30, 15 * 60 * 1000);
  if (!ipLimit.allowed) {
    res.status(429).json({
      error: `Too many verification attempts. Please wait ${ipLimit.retryAfterSeconds} seconds.`,
    });
    return;
  }

  if (!challengeToken || !/^\d{6}$/.test(code)) {
    res.status(400).json({ error: 'Enter the complete 6-digit verification code sent to your email.' });
    return;
  }

  const ch = db
    .prepare(`SELECT * FROM auth_challenges WHERE token_hash = ? LIMIT 1`)
    .get(sha256Hex(challengeToken)) as Record<string, unknown> | undefined;

  if (!ch) {
    res.status(400).json({ error: 'Verification session was not found or has expired. Please start again.' });
    return;
  }

  const challengeId = String(ch.id);
  const flowType = String(ch.flow_type) as EmailVerificationFlowType;
  const targetEmail = String(ch.target_email);
  const maxAttempts = Number(ch.max_attempts || EMAIL_CODE_MAX_ATTEMPTS);
  const attempts = Number(ch.attempts || 0);

  if (Number(ch.used) === 1) {
    recordVerificationEvent({
      userId: ch.user_id ? String(ch.user_id) : null,
      email: targetEmail,
      flowType,
      outcome: 'already_used',
      ipAddress: ip,
      userAgent: ua,
      details: 'Attempted reuse of already-consumed or invalidated verification challenge.',
    });
    res.status(400).json({
      alreadyUsed: true,
      error: 'This verification code has already been used. Please request a new code or sign in again.',
    });
    return;
  }

  if (new Date(String(ch.expires_at)).getTime() <= Date.now()) {
    db.prepare(`UPDATE auth_challenges SET used = 1 WHERE id = ?`).run(challengeId);
    recordVerificationEvent({
      userId: ch.user_id ? String(ch.user_id) : null,
      email: targetEmail,
      flowType,
      outcome: 'expired',
      ipAddress: ip,
      userAgent: ua,
      details: 'Verification code exceeded the 5-minute validity window.',
    });
    res.status(400).json({
      expired: true,
      error: 'This verification code has expired after 5 minutes. Click RESEND CODE to receive a fresh code.',
    });
    return;
  }

  if (attempts >= maxAttempts) {
    recordVerificationEvent({
      userId: ch.user_id ? String(ch.user_id) : null,
      email: targetEmail,
      flowType,
      outcome: 'locked',
      ipAddress: ip,
      userAgent: ua,
      details: 'Challenge locked after reaching maximum verification attempts.',
    });
    res.status(429).json({
      locked: true,
      attemptsRemaining: 0,
      error: 'Too many incorrect code attempts. Click RESEND CODE or restart sign-in.',
    });
    return;
  }

  const expectedBuf = Buffer.from(String(ch.code_hash), 'utf8');
  const actualBuf = Buffer.from(sha256Hex(code), 'utf8');
  const codeMatches =
    expectedBuf.length === actualBuf.length && crypto.timingSafeEqual(expectedBuf, actualBuf);

  if (!codeMatches) {
    const nextAttempts = attempts + 1;
    const lockedNow = nextAttempts >= maxAttempts;
    const remaining = Math.max(0, maxAttempts - nextAttempts);
    db.prepare(`UPDATE auth_challenges SET attempts = ?, used = CASE WHEN ? THEN 1 ELSE used END WHERE id = ?`).run(
      nextAttempts,
      lockedNow ? 1 : 0,
      challengeId,
    );
    recordVerificationEvent({
      userId: ch.user_id ? String(ch.user_id) : null,
      email: targetEmail,
      flowType,
      outcome: lockedNow ? 'locked' : 'failed_code',
      ipAddress: ip,
      userAgent: ua,
      details: lockedNow
        ? 'Maximum failed verification attempts reached; challenge locked.'
        : `Incorrect verification code entered (${remaining} attempt(s) remaining).`,
    });
    res.status(lockedNow ? 429 : 401).json({
      locked: lockedNow,
      attemptsRemaining: remaining,
      error: lockedNow
        ? 'Too many incorrect verification attempts. Please restart sign-in or request a new code.'
        : `Incorrect verification code. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.`,
    });
    return;
  }

  const now = new Date().toISOString();
  const isRegistrationFlow =
    flowType === 'register' || flowType === 'google_register' || flowType === 'apple_register';
  const authMethod: 'email' | 'google' | 'apple' =
    ch.auth_method === 'google'
      ? 'google'
      : ch.auth_method === 'apple'
        ? 'apple'
        : 'email';

  let finalUserId = ch.user_id ? String(ch.user_id) : '';

  try {
    runInTransaction(() => {
      const consumeRes = db
        .prepare(`UPDATE auth_challenges SET used = 1, verified_at = ? WHERE id = ? AND used = 0`)
        .run(now, challengeId);
      if (consumeRes.changes === 0) {
        throw new Error('CHALLENGE_ALREADY_USED');
      }

      if (isRegistrationFlow) {
        const dupEmail = db
          .prepare(`SELECT id FROM users WHERE LOWER(email) = LOWER(?)`)
          .get(targetEmail);
        if (dupEmail) {
          throw new Error('ACCOUNT_ALREADY_EXISTS');
        }
        if (ch.provider_sub) {
          const subCol = flowType === 'google_register' ? 'google_sub' : 'apple_sub';
          const dupSub = db
            .prepare(`SELECT id FROM users WHERE ${subCol} = ?`)
            .get(String(ch.provider_sub));
          if (dupSub) {
            throw new Error('ACCOUNT_ALREADY_EXISTS');
          }
        }

        finalUserId = crypto.randomUUID();
        const accountCode = generateAccountCode();
        const fullName = String(ch.pending_full_name || targetEmail.split('@')[0] || 'CCI Investor');
        const passwordHash = ch.pending_password_hash ? String(ch.pending_password_hash) : null;

        db.prepare(`
          INSERT INTO users (
            id, account_code, full_name, email, password_hash, role,
            email_verified, google_sub, google_email, apple_sub, apple_email, apple_is_private_email,
            demo_usd_balance, terms_accepted_at, privacy_accepted_at, created_at
          ) VALUES (?, ?, ?, ?, ?, 'user', 1, ?, ?, ?, ?, ?, 0, ?, ?, ?)
        `).run(
          finalUserId,
          accountCode,
          fullName,
          targetEmail,
          passwordHash,
          flowType === 'google_register' && ch.provider_sub ? String(ch.provider_sub) : null,
          flowType === 'google_register' && ch.provider_email ? String(ch.provider_email) : null,
          flowType === 'apple_register' && ch.provider_sub ? String(ch.provider_sub) : null,
          flowType === 'apple_register' && ch.provider_email ? String(ch.provider_email) : null,
          flowType === 'apple_register' && Number(ch.is_private_email || 0) ? 1 : 0,
          now,
          now,
          now,
        );

        ensureUserRealBalanceRows(finalUserId);
        db.prepare(`UPDATE auth_challenges SET user_id = ? WHERE id = ?`).run(finalUserId, challengeId);

        const welcomeLabel =
          flowType === 'google_register'
            ? 'Google Sign-In'
            : flowType === 'apple_register'
              ? 'Apple Sign-In'
              : 'Email Registration';
        addNotification(
          finalUserId,
          'Welcome to Crypto Cloud Investments',
          `Your email is verified and your CCI account (${accountCode}) has been activated via ${welcomeLabel} with a starting balance of $0.00.`,
          'security',
          accountCode,
          'Email Verified',
        );
      } else {
        if (!finalUserId) {
          throw new Error('USER_NOT_FOUND');
        }
        const existingRow = db
          .prepare(`SELECT id, account_status, suspended_reason FROM users WHERE id = ?`)
          .get(finalUserId) as Record<string, unknown> | undefined;
        if (!existingRow) {
          throw new Error('USER_NOT_FOUND');
        }
        if (String(existingRow.account_status || 'active') === 'suspended') {
          throw new Error(
            `SUSPENDED:${getSuspendedAccountMessage(
              existingRow.suspended_reason ? String(existingRow.suspended_reason) : null,
            )}`,
          );
        }
        db.prepare(`UPDATE users SET email_verified = 1 WHERE id = ?`).run(finalUserId);
      }
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (msg === 'CHALLENGE_ALREADY_USED') {
      res.status(400).json({ error: 'This verification code has already been used.' });
      return;
    }
    if (msg === 'ACCOUNT_ALREADY_EXISTS') {
      res.status(409).json({ error: 'An account with this email or provider already exists. Please log in instead.' });
      return;
    }
    if (msg.startsWith('SUSPENDED:')) {
      res.status(403).json({ error: msg.slice('SUSPENDED:'.length), accountSuspended: true });
      return;
    }
    res.status(400).json({ error: 'Unable to complete verification. Please restart sign-in.' });
    return;
  }

  const userRow = db
    .prepare(`SELECT * FROM users WHERE id = ?`)
    .get(finalUserId) as Record<string, unknown>;
  const account = rowToUserAccount(userRow);

  recordVerificationEvent({
    userId: account.id,
    accountCode: account.accountCode,
    email: account.email,
    flowType,
    outcome: 'verified',
    ipAddress: ip,
    userAgent: ua,
    details: isRegistrationFlow
      ? `Email verified and account ${account.accountCode} created via ${authMethod}.`
      : `Email verification completed for sign-in (${authMethod}).`,
  });

  const session = createSession(account.id, ua, ip);
  const baseUrl = getAppBaseUrl(req);
  let isNewDevice = false;

  if (isRegistrationFlow) {
    await handleRegistrationActivity({
      req,
      res,
      user: account,
      authMethod,
      emitAdminEvent: () =>
        emitAdminEvent('admin_activity_update', {
          type: 'registration',
          accountCode: account.accountCode,
        }),
    });

    await sendWelcomeEmailIfEligible({
      userId: account.id,
      accountCode: account.accountCode,
      fullName: account.fullName,
      email: account.email,
      authMethodLabel:
        flowType === 'google_register'
          ? 'Google Sign-In'
          : flowType === 'apple_register'
            ? 'Sign in with Apple'
            : 'Email Registration',
      baseUrl,
    });
  } else {
    const activity = await handleSuccessfulLoginActivity({
      req,
      res,
      user: account,
      authMethod,
      idempotencyKey: `session:${session.sessionId}`,
      emitAdminEvent: () =>
        emitAdminEvent('admin_activity_update', {
          type: 'login',
          accountCode: account.accountCode,
        }),
    });
    isNewDevice = activity.isNewDevice;
  }

  res.status(200).json({
    ok: true,
    token: session.token,
    user: account,
    isNewUser: isRegistrationFlow,
    isNewDevice,
  });
});

// Auth: Resend 6-digit email verification code (with server cooldown & attempt reset)
app.post('/api/auth/verify-code/resend', async (req: Request, res: Response) => {
  const ip = getClientIp(req);
  const ua = String(req.headers['user-agent'] || 'Web Browser');
  const challengeToken =
    typeof req.body?.challengeToken === 'string' ? req.body.challengeToken.trim() : '';

  const ipLimit = checkRateLimit(`verify_resend:ip:${ip}`, 20, 15 * 60 * 1000);
  if (!ipLimit.allowed) {
    res.status(429).json({
      error: `Too many resend requests. Please wait ${ipLimit.retryAfterSeconds} seconds.`,
    });
    return;
  }

  if (!challengeToken) {
    res.status(400).json({ error: 'Missing verification session token.' });
    return;
  }

  const ch = db
    .prepare(`SELECT * FROM auth_challenges WHERE token_hash = ? LIMIT 1`)
    .get(sha256Hex(challengeToken)) as Record<string, unknown> | undefined;

  if (!ch) {
    res.status(400).json({ error: 'Verification session not found. Please start again.' });
    return;
  }
  if (Number(ch.used) === 1) {
    res.status(400).json({ error: 'This verification session has expired or was already completed. Please start again.' });
    return;
  }

  const resendCount = Number(ch.resend_count || 0);
  if (resendCount >= EMAIL_CODE_MAX_RESENDS) {
    res.status(429).json({
      error: 'Maximum code resend limit reached for this session. Please restart sign-in or contact Customer Care.',
    });
    return;
  }

  const resendAtMs = ch.resend_available_at ? new Date(String(ch.resend_available_at)).getTime() : 0;
  if (Date.now() < resendAtMs) {
    const retryAfterSeconds = Math.max(1, Math.ceil((resendAtMs - Date.now()) / 1000));
    res.status(429).json({
      retryAfterSeconds,
      error: `Please wait ${retryAfterSeconds} second${retryAfterSeconds === 1 ? '' : 's'} before requesting another code.`,
    });
    return;
  }

  const flowType = String(ch.flow_type) as EmailVerificationFlowType;
  const targetEmail = String(ch.target_email);
  const userId = ch.user_id ? String(ch.user_id) : null;
  let accountCode: string | null = null;
  if (userId) {
    const uRow = db.prepare(`SELECT account_code FROM users WHERE id = ?`).get(userId) as
      | { account_code: string }
      | undefined;
    accountCode = uRow?.account_code || null;
  }

  const newCode = String(crypto.randomInt(100000, 1000000));
  const nowMs = Date.now();
  const expiresAt = new Date(nowMs + EMAIL_CODE_EXPIRY_MS).toISOString();
  const resendAvailableAt = new Date(nowMs + EMAIL_CODE_RESEND_COOLDOWN_MS).toISOString();
  const maxAttempts = Number(ch.max_attempts || EMAIL_CODE_MAX_ATTEMPTS);

  const copy = getVerificationContextCopy(flowType);
  const delivery = await sendSecurityCodeEmail({
    userId,
    recipientEmail: targetEmail,
    accountCode,
    emailType: copy.emailType,
    code: newCode,
    baseUrl: getAppBaseUrl(req),
    contextLine: copy.contextLine,
    expiryMinutes: 5,
  }).catch((err) => ({
    status: 'failed' as const,
    provider: 'none' as const,
    providerMessageId: null,
    error: err instanceof Error ? err.message : 'Verification email dispatch failed.',
  }));

  if (delivery.status !== 'sent') {
    recordVerificationEvent({
      userId,
      accountCode,
      email: targetEmail,
      flowType,
      outcome: 'delivery_bounced',
      deliveryStatus: delivery.status,
      ipAddress: ip,
      userAgent: ua,
      details: `Verification code resend delivery failed: ${delivery.error || 'email provider unavailable'}`,
    });
    res.status(502).json({
      ok: false,
      deliveryStatus: delivery.status,
      error: delivery.error || 'Verification email could not be delivered.',
    });
    return;
  }

  db.prepare(`
    UPDATE auth_challenges
    SET code_hash = ?, attempts = 0, resend_count = resend_count + 1,
        resend_available_at = ?, expires_at = ?
    WHERE id = ? AND used = 0
  `).run(sha256Hex(newCode), resendAvailableAt, expiresAt, String(ch.id));

  recordVerificationEvent({
    userId,
    accountCode,
    email: targetEmail,
    flowType,
    outcome: 'resent',
    deliveryStatus: delivery.status,
    ipAddress: ip,
    userAgent: ua,
    details: `Verification code resent (#${resendCount + 1})${delivery.providerMessageId ? ` · msgId:${delivery.providerMessageId}` : ''}.`,
  });

  const verificationChallenge: EmailVerificationChallengeInfo = {
    challengeToken,
    flowType,
    maskedEmail: maskEmailAddress(targetEmail),
    expiresAt,
    resendAvailableAt,
    attemptsRemaining: maxAttempts,
    maxAttempts,
    emailSent: delivery.status === 'sent',
    deliveryStatus: delivery.status,
    deliveryError: delivery.error,
    providerLabel: copy.providerLabel,
    providerMessageId: delivery.providerMessageId,
    providerName: delivery.provider,
  };

  res.status(200).json({ ok: true, verificationChallenge });
});

app.get('/api/auth/session', requireAuth, (_req: AuthedRequest, res: Response) => {
  res.json({ authenticated: true });
});

app.post('/api/auth/logout', requireAuth, (req: AuthedRequest, res: Response) => {
  if (req.sessionId) {
    db.prepare(`UPDATE sessions SET revoked = 1 WHERE id = ?`).run(req.sessionId);
  }
  clearRememberMeCookie(req, res);
  res.json({ ok: true });
});

// Email Verification (Logged-in Profile) & Password Recovery
app.post('/api/auth/verify-email/request', requireAuth, async (req: AuthedRequest, res: Response) => {
  const user = req.user!;
  if (user.emailVerified) {
    res.json({ alreadyVerified: true, message: 'Email address is already verified.' });
    return;
  }
  const code = String(crypto.randomInt(100000, 1000000));
  const now = new Date().toISOString();
  const exp = new Date(Date.now() + 5 * 60 * 1000).toISOString();

  runInTransaction(() => {
    db.prepare(
      `UPDATE email_tokens SET used = 1 WHERE user_id = ? AND purpose = 'verify_email'`,
    ).run(user.id);
    db.prepare(`
      INSERT INTO email_tokens (id, user_id, purpose, code_hash, expires_at, used, created_at)
      VALUES (?, ?, 'verify_email', ?, ?, 0, ?)
    `).run(crypto.randomUUID(), user.id, sha256Hex(code), exp, now);
  });

  const delivery = await sendSecurityCodeEmail({
    userId: user.id,
    recipientEmail: user.email,
    accountCode: user.accountCode,
    emailType: 'verify_email',
    code,
    baseUrl: getAppBaseUrl(req),
    contextLine: 'Enter this 6-digit code in Profile & Security to verify your CCI email address. Expires in 5 minutes.',
    expiryMinutes: 5,
  });

  if (delivery.status !== 'sent') {
    db.prepare(`UPDATE email_tokens SET used = 1 WHERE user_id = ? AND purpose = 'verify_email'`).run(user.id);
    res.status(503).json({
      ok: false,
      emailDispatched: false,
      deliveryStatus: delivery.status,
      error:
        delivery.error ||
        'Verification code email could not be delivered because outbound email transport is not configured or rejected the request.',
    });
    return;
  }

  addNotification(
    user.id,
    'Email Verification Code Sent',
    'A 6-digit single-use verification code (valid for 5 minutes) was sent to your registered email address.',
    'security',
  );

  res.json({
    ok: true,
    emailDispatched: true,
    deliveryStatus: delivery.status,
    message: 'A 6-digit verification code has been sent to your registered email address.',
  });
});

app.post('/api/auth/verify-email/confirm', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.user!;
  const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
  if (!/^\d{6}$/.test(code)) {
    res.status(400).json({ error: 'Please enter the 6-digit verification code.' });
    return;
  }

  const tokenRow = db
    .prepare(`
      SELECT * FROM email_tokens
      WHERE user_id = ? AND purpose = 'verify_email' AND used = 0 AND expires_at > ?
      ORDER BY created_at DESC LIMIT 1
    `)
    .get(user.id, new Date().toISOString()) as Record<string, unknown> | undefined;

  const actualHash = sha256Hex(code);
  const storedHash = tokenRow ? String(tokenRow.code_hash) : '';
  const codeMatches =
    storedHash.length === actualHash.length &&
    crypto.timingSafeEqual(Buffer.from(storedHash, 'utf8'), Buffer.from(actualHash, 'utf8'));
  if (!tokenRow || !codeMatches) {
    res.status(400).json({ error: 'Invalid or expired verification code.' });
    return;
  }

  runInTransaction(() => {
    db.prepare(`UPDATE email_tokens SET used = 1 WHERE id = ?`).run(String(tokenRow.id));
    db.prepare(`UPDATE users SET email_verified = 1 WHERE id = ?`).run(user.id);
    addNotification(
      user.id,
      'Email Verified',
      'Your email address has been verified on your CCI account.',
      'security',
    );
  });

  res.json({ ok: true });
});

app.post('/api/auth/password-reset/request', async (req: Request, res: Response) => {
  const ip = getClientIp(req);
  const resetLimit = checkRateLimit(`pw_reset:${ip}`, 10, 15 * 60 * 1000);
  if (!resetLimit.allowed) {
    res.status(429).json({
      error: `Too many password reset requests. Please wait ${resetLimit.retryAfterSeconds} seconds.`,
    });
    return;
  }

  const email = sanitizeEmail(req.body?.email);
  if (!isValidEmail(email)) {
    res.status(400).json({ error: 'Please provide a valid email address.' });
    return;
  }

  const user = db
    .prepare(`SELECT id, email, account_code, role, email_verified FROM users WHERE LOWER(email) = ?`)
    .get(email) as
    | { id: string; email: string; account_code: string; role: string; email_verified: number }
    | undefined;

  const emailInfo = getEmailProviderStatus();
  if (!emailInfo.configured) {
    res.status(503).json({
      ok: false,
      emailConfigured: false,
      deliveryStatus: 'not_configured',
      error:
        emailInfo.diagnostic ||
        'Password recovery emails cannot be sent because no transactional email provider is configured on the server.',
    });
    return;
  }

  let deliveryStatus = 'sent';

  if (user && user.role === 'admin' && !Number(user.email_verified)) {
    res.status(403).json({
      error: 'Administrator password recovery requires a verified email identity.',
    });
    return;
  }

  if (user) {
    const code = String(crypto.randomInt(100000, 1000000));
    const now = new Date().toISOString();
    const exp = new Date(Date.now() + 5 * 60 * 1000).toISOString();
    const tokenId = crypto.randomUUID();
    db.prepare(`
      INSERT INTO email_tokens (id, user_id, purpose, code_hash, expires_at, used, created_at)
      VALUES (?, ?, 'password_reset', ?, ?, 0, ?)
    `).run(tokenId, user.id, sha256Hex(code), exp, now);

    const outcome = await sendSecurityCodeEmail({
      userId: user.id,
      recipientEmail: user.email,
      accountCode: user.account_code,
      emailType: 'password_reset',
      code,
      baseUrl: getAppBaseUrl(req),
      contextLine: 'Use this 6-digit recovery code to reset your Crypto Cloud Investments password. It expires in 5 minutes.',
      expiryMinutes: 5,
    });
    deliveryStatus = outcome.status;

    if (outcome.status !== 'sent') {
      db.prepare(`UPDATE email_tokens SET used = 1 WHERE id = ?`).run(tokenId);
      res.status(502).json({
        ok: false,
        emailConfigured: true,
        deliveryStatus: outcome.status,
        error:
          outcome.error ||
          'The email provider rejected or could not deliver the password recovery email.',
      });
      return;
    }

    void sendAdminNotificationEmail({
      emailType: 'admin_security_alert',
      userId: user.id,
      subject: `CCI Security Notice: Password Reset Requested (${user.account_code})`,
      headline: 'Account Password Reset Initiated',
      badgeLabel: 'PASSWORD RESET',
      reference: user.account_code,
      details: [
        { label: 'CCI User ID', value: user.account_code },
        { label: 'Account Email', value: user.email },
        { label: 'Source IP', value: getClientIp(req) },
      ],
      baseUrl: getAppBaseUrl(req),
    }).catch(() => {});
  }

  res.json({
    ok: true,
    emailConfigured: true,
    deliveryStatus,
    message: 'If an account matches that email address, a 6-digit recovery code (valid for 5 minutes) has been sent.',
  });
});

app.post('/api/auth/password-reset/confirm', (req: Request, res: Response) => {
  const email = sanitizeEmail(req.body?.email);
  const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
  const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';

  if (!isValidEmail(email) || !/^\d{6}$/.test(code) || newPassword.length < 8 || newPassword.length > 128) {
    res.status(400).json({ error: 'Invalid email, verification code, or password (8–128 characters).' });
    return;
  }

  const user = db
    .prepare(`SELECT id, account_code, email, role, email_verified FROM users WHERE LOWER(email) = ?`)
    .get(email) as
    | { id: string; account_code: string; email: string; role: string; email_verified: number }
    | undefined;
  if (!user || (user.role === 'admin' && !Number(user.email_verified))) {
    res.status(400).json({ error: 'Invalid recovery request.' });
    return;
  }

  const tokenRow = db
    .prepare(`
      SELECT * FROM email_tokens
      WHERE user_id = ? AND purpose = 'password_reset' AND used = 0 AND expires_at > ?
      ORDER BY created_at DESC LIMIT 1
    `)
    .get(user.id, new Date().toISOString()) as Record<string, unknown> | undefined;

  if (!tokenRow || String(tokenRow.code_hash) !== sha256Hex(code)) {
    res.status(400).json({ error: 'Invalid or expired recovery code.' });
    return;
  }

  runInTransaction(() => {
    db.prepare(`UPDATE email_tokens SET used = 1 WHERE id = ?`).run(String(tokenRow.id));
    db.prepare(`UPDATE users SET password_hash = ? WHERE id = ?`).run(
      hashPassword(newPassword),
      user.id,
    );
    db.prepare(`UPDATE sessions SET revoked = 1 WHERE user_id = ?`).run(user.id);
  });

  void sendAdminNotificationEmail({
    emailType: 'admin_security_alert',
    userId: user.id,
    subject: `CCI Security Notice: Password Reset Completed (${user.account_code})`,
    headline: 'Account Password Reset Confirmed',
    badgeLabel: 'CREDENTIALS UPDATED',
    reference: user.account_code,
    details: [
      { label: 'CCI User ID', value: user.account_code },
      { label: 'Account Email', value: user.email },
      { label: 'Source IP', value: getClientIp(req) },
    ],
    baseUrl: getAppBaseUrl(req),
  }).catch(() => {});

  res.json({ ok: true, message: 'Password updated. Please sign in with your new password.' });
});

app.post('/api/auth/change-password', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.user!;
  const currentPassword =
    typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
  const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';

  if (newPassword.length < 8 || newPassword.length > 128) {
    res.status(400).json({ error: 'New password must be 8–128 characters.' });
    return;
  }

  const row = db
    .prepare(`SELECT password_hash FROM users WHERE id = ?`)
    .get(user.id) as { password_hash: string | null };

  if (row.password_hash) {
    if (!verifyPassword(currentPassword, row.password_hash)) {
      res.status(401).json({ error: 'Current password is incorrect.' });
      return;
    }
  }

  db.prepare(`UPDATE users SET password_hash = ? WHERE id = ?`).run(
    hashPassword(newPassword),
    user.id,
  );
  addNotification(
    user.id,
    'Password Updated',
    'Your CCI account password was changed successfully.',
    'security',
  );
  void sendAdminNotificationEmail({
    emailType: 'admin_security_alert',
    userId: user.id,
    subject: `CCI Security Notice: Password Changed (${user.accountCode})`,
    headline: 'Account Password Updated',
    badgeLabel: 'PASSWORD CHANGE',
    reference: user.accountCode,
    details: [
      { label: 'CCI User ID', value: user.accountCode },
      { label: 'Account Email', value: user.email },
      { label: 'Source IP', value: getClientIp(req) },
    ],
    baseUrl: getAppBaseUrl(req),
  }).catch(() => {});
  res.json({ ok: true });
});

// Federated Identity Resolution (Strict Ownership Verification & Zero Auto-Merge)
async function resolveFederatedSignIn(params: {
  provider: 'google' | 'apple';
  sub: string;
  email: string | null;
  emailVerified: boolean;
  name: string;
  isPrivateEmail: boolean;
  linkUserId?: string | null;
  ip: string;
  ua: string;
  baseUrl: string;
  req?: Request;
  res?: Response;
}): Promise<
  | { outcome: 'authenticated'; token: string; isNewUser: boolean }
  | { outcome: 'verification_required'; challenge: EmailVerificationChallengeInfo }
  | { outcome: 'linked'; provider: 'google' | 'apple' }
  | { outcome: 'link_required'; challenge: OAuthLinkChallengeInfo }
> {
  const subCol = params.provider === 'google' ? 'google_sub' : 'apple_sub';
  const emailCol = params.provider === 'google' ? 'google_email' : 'apple_email';
  const now = new Date().toISOString();

  // Case 1: Authenticated user linking Google/Apple from Profile & Security
  if (params.linkUserId) {
    const targetUser = db
      .prepare(`SELECT * FROM users WHERE id = ?`)
      .get(params.linkUserId) as Record<string, unknown> | undefined;
    if (!targetUser) {
      throw new Error('Target CCI account no longer exists.');
    }
    if (String(targetUser.account_status || 'active') === 'suspended') {
      throw new Error(
        getSuspendedAccountMessage(
          targetUser.suspended_reason ? String(targetUser.suspended_reason) : null,
        ),
      );
    }
    const existingOwner = db
      .prepare(`SELECT id FROM users WHERE ${subCol} = ? AND id != ?`)
      .get(params.sub, params.linkUserId) as { id: string } | undefined;
    if (existingOwner) {
      throw new Error(
        `This ${params.provider === 'google' ? 'Google' : 'Apple'} account is already linked to a different CCI account.`,
      );
    }

    runInTransaction(() => {
      if (params.provider === 'google') {
        db.prepare(
          `UPDATE users SET google_sub = ?, google_email = COALESCE(?, google_email) WHERE id = ?`,
        ).run(params.sub, params.email, params.linkUserId);
      } else {
        db.prepare(
          `UPDATE users SET apple_sub = ?, apple_email = COALESCE(?, apple_email), apple_is_private_email = MAX(apple_is_private_email, ?) WHERE id = ?`,
        ).run(params.sub, params.email, params.isPrivateEmail ? 1 : 0, params.linkUserId);
      }

      if (
        params.emailVerified &&
        params.email &&
        params.email.toLowerCase() === String(targetUser.email).toLowerCase()
      ) {
        db.prepare(`UPDATE users SET email_verified = 1 WHERE id = ?`).run(params.linkUserId);
      }

      addNotification(
        params.linkUserId!,
        `${params.provider === 'google' ? 'Google' : 'Apple'} Sign-In Linked`,
        `Your ${params.provider === 'google' ? 'Google' : 'Apple'} identity${params.email ? ` (${params.email})` : ''} has been linked to your CCI account.`,
        'security',
        String(targetUser.account_code),
        'Linked',
      );
      addAuditLog(
        params.linkUserId!,
        String(targetUser.email),
        'OAUTH_METHOD_LINKED',
        params.linkUserId!,
        `Linked ${params.provider.toUpperCase()} identity to ${String(targetUser.account_code)}.`,
        params.ip,
        { targetAccountCode: String(targetUser.account_code) },
      );
    });

    void sendAdminNotificationEmail({
      emailType: 'admin_security_alert',
      userId: params.linkUserId,
      subject: `CCI Security Notice: ${params.provider === 'google' ? 'Google' : 'Apple'} Sign-In Linked (${String(targetUser.account_code)})`,
      headline: `${params.provider === 'google' ? 'Google' : 'Apple'} Identity Linked`,
      badgeLabel: 'SIGN-IN LINKED',
      reference: String(targetUser.account_code),
      details: [
        { label: 'CCI User ID', value: String(targetUser.account_code) },
        { label: 'Account Email', value: String(targetUser.email) },
        { label: 'Provider', value: params.provider.toUpperCase() },
        { label: 'Source IP', value: params.ip },
      ],
      baseUrl: params.baseUrl,
    }).catch(() => {});

    return { outcome: 'linked', provider: params.provider };
  }

  // Case 2: Returning user lookup by immutable provider subject identifier
  const existingBySub = db
    .prepare(`SELECT * FROM users WHERE ${subCol} = ?`)
    .get(params.sub) as Record<string, unknown> | undefined;

  if (existingBySub) {
    if (String(existingBySub.account_status || 'active') === 'suspended') {
      throw new Error(
        getSuspendedAccountMessage(
          existingBySub.suspended_reason ? String(existingBySub.suspended_reason) : null,
        ),
      );
    }
    const uid = String(existingBySub.id);
    if (params.email) {
      db.prepare(`UPDATE users SET ${emailCol} = ? WHERE id = ?`).run(params.email, uid);
    }
    const refreshedRow = db.prepare(`SELECT * FROM users WHERE id = ?`).get(uid) as Record<
      string,
      unknown
    >;
    const acct = rowToUserAccount(refreshedRow);

    const session = createSession(
      uid,
      `${params.provider === 'google' ? 'Google OAuth' : 'Apple Sign In'} · ${params.ua}`,
      params.ip,
    );
    if (params.req && params.res) {
      await handleSuccessfulLoginActivity({
        req: params.req,
        res: params.res,
        user: acct,
        authMethod: params.provider,
        idempotencyKey: `session:${session.sessionId}`,
        emitAdminEvent: () =>
          emitAdminEvent('admin_activity_update', {
            type: 'login',
            accountCode: acct.accountCode,
          }),
      });
    } else {
      recordLoginAttempt(uid, params.provider, params.ip, params.ua, true);
    }
    return { outcome: 'authenticated', token: session.token, isNewUser: false };
  }

  // Case 3: Never identify/merge accounts using an unverified email
  if (params.email && !params.emailVerified) {
    throw new Error(
      `Your ${params.provider === 'google' ? 'Google' : 'Apple'} email address is not verified. Verify your email with the provider before creating or linking a CCI account.`,
    );
  }

  // Case 4: Verified email matches an existing CCI account -> Require explicit ownership verification (NO silent auto-merge)
  if (params.email && params.emailVerified) {
    const existingByEmail = db
      .prepare(`SELECT * FROM users WHERE LOWER(email) = ?`)
      .get(params.email.toLowerCase()) as Record<string, unknown> | undefined;

    if (existingByEmail) {
      if (String(existingByEmail.account_status || 'active') === 'suspended') {
        throw new Error(
          getSuspendedAccountMessage(
            existingByEmail.suspended_reason ? String(existingByEmail.suspended_reason) : null,
          ),
        );
      }
      const targetUserId = String(existingByEmail.id);
      const hasPassword = Boolean(existingByEmail.password_hash);
      const requiresTwoFactor = Boolean(Number(existingByEmail.totp_enabled) === 1 && existingByEmail.totp_secret);

      const rawChallenge = crypto.randomBytes(24).toString('base64url');
      const challengeId = crypto.randomUUID();
      const nowIso = new Date().toISOString();
      const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
      const linkCode = !hasPassword ? String(crypto.randomInt(100000, 1000000)) : null;

      runInTransaction(() => {
        db.prepare(`
          INSERT INTO oauth_link_challenges (
            id, token_hash, provider, provider_sub, provider_email, provider_name,
            is_private_email, target_user_id, email_code_hash, attempts, expires_at, used, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 0, ?)
        `).run(
          challengeId,
          sha256Hex(rawChallenge),
          params.provider,
          params.sub,
          params.email!,
          params.name,
          params.isPrivateEmail ? 1 : 0,
          targetUserId,
          linkCode ? sha256Hex(linkCode) : null,
          expiresAt,
          nowIso,
        );

        if (linkCode) {
          addNotification(
            targetUserId,
            'Account Linking Confirmation Requested',
            `A ${params.provider === 'google' ? 'Google' : 'Apple'} sign-in matched your email. A 6-digit linking confirmation code was sent to your registered email address.`,
            'security',
            String(existingByEmail.account_code),
            'Pending Link Verification',
          );
        }
      });

      let emailCodeSent = false;
      let emailDeliveryNote =
        'Enter your existing CCI account password to confirm ownership and link this sign-in method.';

      if (linkCode) {
        const emailOutcome = await sendSecurityCodeEmail({
          userId: targetUserId,
          recipientEmail: String(existingByEmail.email),
          accountCode: String(existingByEmail.account_code),
          emailType: 'link_verification',
          code: linkCode,
          baseUrl: params.baseUrl,
          contextLine: `A ${params.provider === 'google' ? 'Google' : 'Apple'} sign-in matched your CCI account. Enter this 6-digit code to authorize linking.`,
          expiryMinutes: 10,
        });
        emailCodeSent = emailOutcome.status === 'sent';
        emailDeliveryNote = emailCodeSent
          ? 'A 6-digit confirmation code was sent to your registered email address. Enter it below to complete linking.'
          : 'No password is set on the existing account and outbound email transport is unconfigured. Sign in with your previously linked provider first or contact Customer Care.';
      }

      return {
        outcome: 'link_required',
        challenge: {
          challengeToken: rawChallenge,
          provider: params.provider,
          maskedEmail: maskEmailAddress(String(existingByEmail.email)),
          hasPassword,
          requiresTwoFactor,
          emailCodeSent,
          emailDeliveryNote,
        },
      };
    }
  }

  // Case 5: Brand-new user account creation
  const effectiveEmail =
    params.email || `${params.provider}_${sha256Hex(params.sub).slice(0, 16)}@privaterelay.cci.invalid`;
  if (effectiveEmail === getDesignatedAdminEmail()) {
    throw new Error('Reserved administrator email must be linked via existing account verification.');
  }

  // Defer account creation & session until 6-digit email verification code succeeds
  if (params.provider === 'google' && (!params.email || !isRealEmailDeliverable(effectiveEmail))) {
    throw new Error('Google sign-in requires a verified, deliverable Google email address to complete verification.');
  }
  if (params.email && params.emailVerified && isRealEmailDeliverable(effectiveEmail)) {
    const challenge = await issueEmailVerificationChallenge({
      flowType: params.provider === 'google' ? 'google_register' : 'apple_register',
      userId: null,
      targetEmail: effectiveEmail,
      pendingFullName: params.name,
      pendingPasswordHash: null,
      authMethod: params.provider,
      providerSub: params.sub,
      providerEmail: params.email,
      isPrivateEmail: params.isPrivateEmail,
      ip: params.ip,
      ua: params.ua,
      baseUrl: params.baseUrl,
    });
    return { outcome: 'verification_required', challenge };
  }

  const newId = crypto.randomUUID();
  const accountCode = generateAccountCode();

  runInTransaction(() => {
    db.prepare(`
      INSERT INTO users (
        id, account_code, full_name, email, password_hash, role,
        email_verified, google_sub, google_email, apple_sub, apple_email, apple_is_private_email,
        demo_usd_balance, terms_accepted_at, privacy_accepted_at, created_at
      ) VALUES (?, ?, ?, ?, NULL, 'user', ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)
    `).run(
      newId,
      accountCode,
      params.name,
      effectiveEmail,
      params.emailVerified && params.email ? 1 : 0,
      params.provider === 'google' ? params.sub : null,
      params.provider === 'google' ? params.email : null,
      params.provider === 'apple' ? params.sub : null,
      params.provider === 'apple' ? params.email : null,
      params.provider === 'apple' && params.isPrivateEmail ? 1 : 0,
      now,
      now,
      now,
    );
    ensureUserRealBalanceRows(newId);
    addNotification(
      newId,
      'Welcome to Crypto Cloud Investments',
      `Your account (${accountCode}) has been created via ${params.provider === 'google' ? 'Google Sign-In' : 'Sign in with Apple'} with an initial verified balance of $0.00.`,
      'security',
      accountCode,
      'Account Created',
    );
  });

  if (params.email && params.emailVerified && !effectiveEmail.endsWith('.invalid')) {
    await sendWelcomeEmailIfEligible({
      userId: newId,
      accountCode,
      fullName: params.name,
      email: effectiveEmail,
      authMethodLabel: params.provider === 'google' ? 'Google Sign-In' : 'Sign in with Apple',
      baseUrl: params.baseUrl,
    });
  }

  const newRow = db.prepare(`SELECT * FROM users WHERE id = ?`).get(newId) as Record<string, unknown>;
  const newAccount = rowToUserAccount(newRow);

  const session = createSession(
    newId,
    `${params.provider === 'google' ? 'Google OAuth' : 'Apple Sign In'} · ${params.ua}`,
    params.ip,
  );
  if (params.req && params.res) {
    await handleRegistrationActivity({
      req: params.req,
      res: params.res,
      user: newAccount,
      authMethod: params.provider,
      emitAdminEvent: () =>
        emitAdminEvent('admin_activity_update', {
          type: 'registration',
          accountCode: newAccount.accountCode,
        }),
    });
  } else {
    recordLoginAttempt(newId, params.provider, params.ip, params.ua, true);
  }
  return { outcome: 'authenticated', token: session.token, isNewUser: true };
}

// Google & Apple OAuth Endpoints
app.get('/api/auth/google/url', (req: Request, res: Response) => {
  const baseUrl = getAppBaseUrl(req);
  const redirectUri = `${baseUrl}/api/auth/google/callback`;
  const flowMode = req.query.flow === 'redirect' ? 'redirect' : 'popup';
  if (!isGoogleOAuthConfigured()) {
    res.json({
      configured: false,
      clientIdConfigured: isGoogleClientIdConfigured(),
      redirectUri,
      requiredVars: ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET'],
    });
    return;
  }
  const url = buildGoogleAuthUrl(redirectUri, { flowMode });
  res.json({ configured: true, clientIdConfigured: true, url, redirectUri });
});

const handleGoogleCallback = async (req: Request, res: Response) => {
  const baseUrl = getAppBaseUrl(req);
  const code = typeof req.query.code === 'string' ? req.query.code : '';
  const state = typeof req.query.state === 'string' ? req.query.state : '';
  const providerError = typeof req.query.error === 'string' ? req.query.error : '';
  const ip = getClientIp(req);
  const ua = String(req.headers['user-agent'] || 'Google OAuth');

  const stateCheck = consumeOAuthState(state, 'google');
  const flowMode = stateCheck.flowMode || 'popup';

  if (providerError) {
    const cancelled = providerError === 'access_denied';
    renderOAuthCallbackResponse(res, baseUrl, flowMode, {
      type: 'CCI_OAUTH_ERROR',
      cancelled,
      error: cancelled
        ? 'Google sign-in was cancelled. No account changes were made.'
        : `Google authentication error: ${providerError}`,
    });
    return;
  }

  if (!code || !stateCheck.valid || !stateCheck.redirectUri) {
    renderOAuthCallbackResponse(res, baseUrl, flowMode, {
      type: 'CCI_OAUTH_ERROR',
      error: 'Invalid or expired OAuth state. Please start Google sign-in again.',
    });
    return;
  }

  try {
    const profile = await exchangeGoogleCode(
      code,
      stateCheck.redirectUri,
      stateCheck.codeVerifier,
      stateCheck.nonce,
    );

    const resolved = await resolveFederatedSignIn({
      provider: 'google',
      sub: profile.sub,
      email: profile.email,
      emailVerified: profile.emailVerified,
      name: profile.name,
      isPrivateEmail: false,
      linkUserId: stateCheck.linkUserId,
      ip,
      ua,
      baseUrl,
      req,
      res,
    });

    if (resolved.outcome === 'linked') {
      renderOAuthCallbackResponse(res, baseUrl, flowMode, {
        type: 'CCI_OAUTH_LINKED',
        provider: 'google',
      });
    } else if (resolved.outcome === 'link_required') {
      renderOAuthCallbackResponse(res, baseUrl, flowMode, {
        type: 'CCI_OAUTH_LINK_REQUIRED',
        challenge: resolved.challenge,
      });
    } else if (resolved.outcome === 'verification_required') {
      renderOAuthCallbackResponse(res, baseUrl, flowMode, {
        type: 'CCI_OAUTH_VERIFY_EMAIL',
        challenge: resolved.challenge,
      });
    } else {
      renderOAuthCallbackResponse(res, baseUrl, flowMode, {
        type: 'CCI_OAUTH_SUCCESS',
        token: resolved.token,
        isNewUser: resolved.isNewUser,
      });
    }
  } catch (err) {
    renderOAuthCallbackResponse(res, baseUrl, flowMode, {
      type: 'CCI_OAUTH_ERROR',
      error: err instanceof Error ? err.message : 'Google authentication failed.',
    });
  }
};

app.get(['/api/auth/google/callback', '/api/auth/google/callback/'], handleGoogleCallback);

// Google Identity Services (GIS) ID Token verification route
app.post('/api/auth/google/id-token', async (req: Request, res: Response) => {
  if (!isGoogleClientIdConfigured()) {
    res.status(400).json({ error: 'GOOGLE_CLIENT_ID is not configured on the server.' });
    return;
  }
  const credential = typeof req.body?.credential === 'string' ? req.body.credential.trim() : '';
  const nonce = typeof req.body?.nonce === 'string' ? req.body.nonce.trim() : undefined;
  if (!credential) {
    res.status(400).json({ error: 'Missing Google identity token.' });
    return;
  }

  try {
    const profile = await verifyGoogleIdToken(credential, nonce);
    const resolved = await resolveFederatedSignIn({
      provider: 'google',
      sub: profile.sub,
      email: profile.email,
      emailVerified: profile.emailVerified,
      name: profile.name,
      isPrivateEmail: false,
      ip: getClientIp(req),
      ua: String(req.headers['user-agent'] || 'Google Identity Services'),
      baseUrl: getAppBaseUrl(req),
      req,
      res,
    });

    if (resolved.outcome === 'link_required') {
      res.status(200).json({ linkRequired: true, challenge: resolved.challenge });
      return;
    }
    if (resolved.outcome === 'verification_required') {
      res.status(200).json({ verificationRequired: true, verificationChallenge: resolved.challenge });
      return;
    }
    if (resolved.outcome === 'authenticated') {
      res.json({ token: resolved.token, isNewUser: resolved.isNewUser });
      return;
    }
    res.status(400).json({ error: 'Unexpected Google authentication outcome.' });
  } catch (err) {
    res.status(401).json({
      error: err instanceof Error ? err.message : 'Invalid Google identity token.',
    });
  }
});

// Firebase Auth Google Sign-In Verification (Official Google Account Selection & Login/Sign-Up)
app.post('/api/auth/google/firebase', async (req: Request, res: Response) => {
  if (!getFirebaseClientConfig() && !process.env.FIREBASE_PROJECT_ID?.trim()) {
    res.status(400).json({ error: 'Google Sign-In is not configured on the server.' });
    return;
  }
  const idToken = typeof req.body?.idToken === 'string' ? req.body.idToken.trim() : '';
  if (!idToken) {
    res.status(400).json({ error: 'Missing Google authentication token.' });
    return;
  }

  try {
    const profile = await verifyFirebaseGoogleIdToken(idToken);
    const resolved = await resolveFederatedSignIn({
      provider: 'google',
      sub: profile.sub,
      email: profile.email,
      emailVerified: profile.emailVerified,
      name: profile.name,
      isPrivateEmail: false,
      ip: getClientIp(req),
      ua: String(req.headers['user-agent'] || 'Google Sign-In'),
      baseUrl: getAppBaseUrl(req),
      req,
      res,
    });

    if (resolved.outcome === 'link_required') {
      res.status(200).json({ linkRequired: true, challenge: resolved.challenge });
      return;
    }
    if (resolved.outcome === 'verification_required') {
      res.status(200).json({ verificationRequired: true, verificationChallenge: resolved.challenge });
      return;
    }
    if (resolved.outcome === 'authenticated') {
      res.json({ token: resolved.token, isNewUser: resolved.isNewUser });
      return;
    }
    res.status(400).json({ error: 'Unexpected Google authentication outcome.' });
  } catch (err) {
    res.status(401).json({
      error: err instanceof Error ? err.message : 'Invalid or expired Google sign-in token.',
    });
  }
});

app.get('/api/auth/apple/url', (req: Request, res: Response) => {
  const baseUrl = getAppBaseUrl(req);
  const redirectUri = `${baseUrl}/api/auth/apple/callback`;
  const flowMode = req.query.flow === 'redirect' ? 'redirect' : 'popup';
  if (!isAppleOAuthConfigured()) {
    res.json({
      configured: false,
      redirectUri,
      requiredVars: ['APPLE_CLIENT_ID', 'APPLE_TEAM_ID', 'APPLE_KEY_ID', 'APPLE_PRIVATE_KEY'],
    });
    return;
  }
  const url = buildAppleAuthUrl(redirectUri, { flowMode });
  res.json({ configured: true, url, redirectUri });
});

const handleAppleCallback = async (req: Request, res: Response) => {
  const baseUrl = getAppBaseUrl(req);
  const body = (req.body || {}) as Record<string, unknown>;
  const query = (req.query || {}) as Record<string, unknown>;
  const state = typeof body.state === 'string' ? body.state : typeof query.state === 'string' ? query.state : '';
  const providerError =
    typeof body.error === 'string' ? body.error : typeof query.error === 'string' ? query.error : '';
  const code = typeof body.code === 'string' ? body.code : typeof query.code === 'string' ? query.code : '';
  const idToken =
    typeof body.id_token === 'string'
      ? body.id_token
      : typeof query.id_token === 'string'
        ? query.id_token
        : '';
  const rawUser = typeof body.user === 'string' ? body.user : '';
  const ip = getClientIp(req);
  const ua = String(req.headers['user-agent'] || 'Apple Sign In');

  const stateCheck = consumeOAuthState(state, 'apple');
  const flowMode = stateCheck.flowMode || 'popup';

  if (providerError) {
    const cancelled = providerError === 'user_cancelled_authorize';
    renderOAuthCallbackResponse(res, baseUrl, flowMode, {
      type: 'CCI_OAUTH_ERROR',
      cancelled,
      error: cancelled
        ? 'Sign in with Apple was cancelled. No account changes were made.'
        : `Apple Sign-In error: ${providerError}`,
    });
    return;
  }

  if (!idToken || !stateCheck.valid || !stateCheck.redirectUri) {
    renderOAuthCallbackResponse(res, baseUrl, flowMode, {
      type: 'CCI_OAUTH_ERROR',
      error: 'Invalid or expired Apple Sign-In state. Please try again.',
    });
    return;
  }

  try {
    const claims = await verifyAppleIdToken(idToken, stateCheck.nonce);
    if (code) {
      await verifyAppleAuthorizationCodeIfConfigured(code, stateCheck.redirectUri);
    }

    let fullName = 'Apple Account Holder';
    if (rawUser) {
      try {
        const parsedUser = JSON.parse(rawUser) as { name?: { firstName?: string; lastName?: string } };
        const parts = [parsedUser.name?.firstName, parsedUser.name?.lastName].filter(Boolean);
        if (parts.length > 0) fullName = parts.join(' ');
      } catch {
        // ignore optional initial user payload
      }
    } else if (claims.email && !claims.isPrivateEmail) {
      fullName = claims.email.split('@')[0];
    }

    const resolved = await resolveFederatedSignIn({
      provider: 'apple',
      sub: claims.sub,
      email: claims.email,
      emailVerified: claims.emailVerified,
      name: fullName,
      isPrivateEmail: claims.isPrivateEmail,
      linkUserId: stateCheck.linkUserId,
      ip,
      ua,
      baseUrl,
      req,
      res,
    });

    if (resolved.outcome === 'linked') {
      renderOAuthCallbackResponse(res, baseUrl, flowMode, {
        type: 'CCI_OAUTH_LINKED',
        provider: 'apple',
      });
    } else if (resolved.outcome === 'link_required') {
      renderOAuthCallbackResponse(res, baseUrl, flowMode, {
        type: 'CCI_OAUTH_LINK_REQUIRED',
        challenge: resolved.challenge,
      });
    } else if (resolved.outcome === 'verification_required') {
      renderOAuthCallbackResponse(res, baseUrl, flowMode, {
        type: 'CCI_OAUTH_VERIFY_EMAIL',
        challenge: resolved.challenge,
      });
    } else {
      renderOAuthCallbackResponse(res, baseUrl, flowMode, {
        type: 'CCI_OAUTH_SUCCESS',
        token: resolved.token,
        isNewUser: resolved.isNewUser,
      });
    }
  } catch (err) {
    renderOAuthCallbackResponse(res, baseUrl, flowMode, {
      type: 'CCI_OAUTH_ERROR',
      error: err instanceof Error ? err.message : 'Apple authentication failed.',
    });
  }
};

app.post(['/api/auth/apple/callback', '/api/auth/apple/callback/'], handleAppleCallback);
app.get(['/api/auth/apple/callback', '/api/auth/apple/callback/'], handleAppleCallback);

// Exchange single-use cross-device OAuth redirect handoff code
app.post('/api/auth/oauth/exchange-handoff', (req: Request, res: Response) => {
  const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
  const payload = consumeOAuthHandoff(code);
  if (!payload) {
    res.status(400).json({ error: 'Invalid or expired authentication handoff code.' });
    return;
  }
  res.json(payload);
});

// Explicit Account Linking Confirmation (when OAuth email matches an existing account)
app.post('/api/auth/oauth/link-confirm', async (req: Request, res: Response) => {
  const challengeToken = typeof req.body?.challengeToken === 'string' ? req.body.challengeToken.trim() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const totpCode = typeof req.body?.totpCode === 'string' ? req.body.totpCode.trim() : '';
  const verificationCode =
    typeof req.body?.verificationCode === 'string' ? req.body.verificationCode.trim() : '';

  if (!challengeToken) {
    res.status(400).json({ error: 'Missing linking verification challenge token.' });
    return;
  }

  const ch = db
    .prepare(`SELECT * FROM oauth_link_challenges WHERE token_hash = ? AND used = 0`)
    .get(sha256Hex(challengeToken)) as Record<string, unknown> | undefined;

  if (!ch || new Date(String(ch.expires_at)).getTime() < Date.now()) {
    res.status(400).json({ error: 'Linking verification challenge is invalid or expired.' });
    return;
  }
  if (Number(ch.attempts) >= 5) {
    res.status(429).json({ error: 'Too many failed verification attempts. Restart sign-in.' });
    return;
  }

  const targetUser = db
    .prepare(`SELECT * FROM users WHERE id = ?`)
    .get(String(ch.target_user_id)) as Record<string, unknown> | undefined;
  if (!targetUser) {
    res.status(404).json({ error: 'Existing CCI account not found.' });
    return;
  }
  if (String(targetUser.account_status || 'active') === 'suspended') {
    res.status(403).json({
      error: getSuspendedAccountMessage(
        targetUser.suspended_reason ? String(targetUser.suspended_reason) : null,
      ),
      accountSuspended: true,
    });
    return;
  }

  const hasPassword = Boolean(targetUser.password_hash);
  let verifiedOwnership = false;

  if (hasPassword) {
    if (!password || !verifyPassword(password, String(targetUser.password_hash))) {
      db.prepare(`UPDATE oauth_link_challenges SET attempts = attempts + 1 WHERE id = ?`).run(
        String(ch.id),
      );
      res.status(401).json({ error: 'Incorrect password for the existing CCI account.' });
      return;
    }
    if (Number(targetUser.totp_enabled) === 1 && targetUser.totp_secret) {
      if (!verifyTotpCode(String(targetUser.totp_secret), totpCode)) {
        db.prepare(`UPDATE oauth_link_challenges SET attempts = attempts + 1 WHERE id = ?`).run(
          String(ch.id),
        );
        res.status(401).json({ error: 'Valid 6-digit Two-Factor code is required.' });
        return;
      }
    }
    verifiedOwnership = true;
  } else if (ch.email_code_hash) {
    if (!/^\d{6}$/.test(verificationCode) || sha256Hex(verificationCode) !== String(ch.email_code_hash)) {
      db.prepare(`UPDATE oauth_link_challenges SET attempts = attempts + 1 WHERE id = ?`).run(
        String(ch.id),
      );
      res.status(401).json({ error: 'Invalid 6-digit linking confirmation code.' });
      return;
    }
    verifiedOwnership = true;
  }

  if (!verifiedOwnership) {
    res.status(400).json({ error: 'Unable to confirm ownership for account linking.' });
    return;
  }

  const provider = String(ch.provider) as 'google' | 'apple';
  const ip = getClientIp(req);
  const ua = String(req.headers['user-agent'] || 'Web Browser');

  runInTransaction(() => {
    db.prepare(`UPDATE oauth_link_challenges SET used = 1 WHERE id = ?`).run(String(ch.id));
    if (provider === 'google') {
      db.prepare(
        `UPDATE users SET google_sub = ?, google_email = ?, email_verified = 1 WHERE id = ?`,
      ).run(String(ch.provider_sub), String(ch.provider_email), String(targetUser.id));
    } else {
      db.prepare(
        `UPDATE users SET apple_sub = ?, apple_email = ?, apple_is_private_email = MAX(apple_is_private_email, ?), email_verified = 1 WHERE id = ?`,
      ).run(
        String(ch.provider_sub),
        String(ch.provider_email),
        Number(ch.is_private_email || 0),
        String(targetUser.id),
      );
    }

    addNotification(
      String(targetUser.id),
      `${provider === 'google' ? 'Google' : 'Apple'} Account Linked`,
      `Your ${provider === 'google' ? 'Google' : 'Apple'} sign-in method (${String(ch.provider_email)}) was verified and linked to your existing CCI account (${String(targetUser.account_code)}).`,
      'security',
      String(targetUser.account_code),
      'Verified & Linked',
    );
    addAuditLog(
      String(targetUser.id),
      String(targetUser.email),
      'OAUTH_LINK_CONFIRMED',
      String(targetUser.id),
      `Confirmed ownership and linked ${provider.toUpperCase()} sign-in to ${String(targetUser.account_code)}.`,
      ip,
      { targetAccountCode: String(targetUser.account_code) },
    );
  });

  const refreshedTarget = db
    .prepare(`SELECT * FROM users WHERE id = ?`)
    .get(String(targetUser.id)) as Record<string, unknown>;
  const linkedAccount = rowToUserAccount(refreshedTarget);

  void sendAdminNotificationEmail({
    emailType: 'admin_security_alert',
    userId: String(targetUser.id),
    subject: `CCI Security Notice: ${provider === 'google' ? 'Google' : 'Apple'} Account Linked (${String(targetUser.account_code)})`,
    headline: 'Federated Sign-In Ownership Confirmed',
    badgeLabel: 'SIGN-IN LINKED',
    reference: String(targetUser.account_code),
    details: [
      { label: 'CCI User ID', value: String(targetUser.account_code) },
      { label: 'Account Email', value: String(targetUser.email) },
      { label: 'Provider', value: provider.toUpperCase() },
      { label: 'Source IP', value: ip },
    ],
    baseUrl: getAppBaseUrl(req),
  }).catch(() => {});

  const session = createSession(String(targetUser.id), `${provider.toUpperCase()} Linked · ${ua}`, ip);
  await handleSuccessfulLoginActivity({
    req,
    res,
    user: linkedAccount,
    authMethod: provider,
    idempotencyKey: `session:${session.sessionId}`,
    emitAdminEvent: () =>
      emitAdminEvent('admin_activity_update', {
        type: 'login',
        accountCode: linkedAccount.accountCode,
      }),
  });

  res.json({ token: session.token });
});

// Authenticated User: Start Linking Google/Apple from Profile & Security
app.post('/api/auth/link/start', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.user!;
  const provider = req.body?.provider === 'apple' ? 'apple' : req.body?.provider === 'google' ? 'google' : null;
  const flowMode = req.body?.flowMode === 'redirect' ? 'redirect' : 'popup';
  if (!provider) {
    res.status(400).json({ error: 'Specify either google or apple provider.' });
    return;
  }

  const baseUrl = getAppBaseUrl(req);
  if (provider === 'google') {
    const redirectUri = `${baseUrl}/api/auth/google/callback`;
    if (!isGoogleOAuthConfigured()) {
      res.status(400).json({ error: 'Google OAuth is not configured on the server.', redirectUri });
      return;
    }
    const url = buildGoogleAuthUrl(redirectUri, { linkUserId: user.id, flowMode });
    res.json({ url, redirectUri });
    return;
  }

  const redirectUri = `${baseUrl}/api/auth/apple/callback`;
  if (!isAppleOAuthConfigured()) {
    res.status(400).json({ error: 'Apple Sign-In is not configured on the server.', redirectUri });
    return;
  }
  const url = buildAppleAuthUrl(redirectUri, { linkUserId: user.id, flowMode });
  res.json({ url, redirectUri });
});

// Authenticated User: Link Google Identity using verified Firebase Google ID Token
app.post('/api/auth/link/firebase-google', requireAuth, async (req: AuthedRequest, res: Response) => {
  const user = req.user!;
  const idToken = typeof req.body?.idToken === 'string' ? req.body.idToken.trim() : '';
  if (!idToken) {
    res.status(400).json({ error: 'Missing Google authentication token.' });
    return;
  }

  try {
    const profile = await verifyFirebaseGoogleIdToken(idToken);
    const resolved = await resolveFederatedSignIn({
      provider: 'google',
      sub: profile.sub,
      email: profile.email,
      emailVerified: profile.emailVerified,
      name: profile.name,
      isPrivateEmail: false,
      linkUserId: user.id,
      ip: getClientIp(req),
      ua: String(req.headers['user-agent'] || 'Google Account Link'),
      baseUrl: getAppBaseUrl(req),
    });
    if (resolved.outcome === 'linked') {
      res.json({ ok: true, provider: 'google', googleEmail: profile.email });
      return;
    }
    res.status(400).json({ error: 'Could not complete Google account linking.' });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Invalid Google authentication token.';
    res.status(400).json({ error: msg });
  }
});

// Authenticated User: Unlink Google or Apple (enforces at least 1 remaining sign-in method)
app.post('/api/auth/unlink', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.user!;
  const provider = req.body?.provider === 'apple' ? 'apple' : req.body?.provider === 'google' ? 'google' : null;
  if (!provider) {
    res.status(400).json({ error: 'Specify provider: google or apple.' });
    return;
  }

  const row = db
    .prepare(`SELECT id, email, account_code, password_hash, google_sub, apple_sub FROM users WHERE id = ?`)
    .get(user.id) as Record<string, unknown>;

  const hasEmail = Boolean(row.password_hash);
  const hasGoogle = Boolean(row.google_sub);
  const hasApple = Boolean(row.apple_sub);

  if (provider === 'google' && !hasGoogle) {
    res.status(400).json({ error: 'Google Sign-In is not currently linked to this account.' });
    return;
  }
  if (provider === 'apple' && !hasApple) {
    res.status(400).json({ error: 'Apple Sign-In is not currently linked to this account.' });
    return;
  }

  const usableCount = (hasEmail ? 1 : 0) + (hasGoogle ? 1 : 0) + (hasApple ? 1 : 0);
  if (usableCount <= 1) {
    res.status(400).json({
      error:
        'You cannot remove your only usable sign-in method. Set an account password or link another provider first.',
    });
    return;
  }

  const ip = getClientIp(req);
  runInTransaction(() => {
    if (provider === 'google') {
      db.prepare(`UPDATE users SET google_sub = NULL, google_email = NULL WHERE id = ?`).run(user.id);
    } else {
      db.prepare(`UPDATE users SET apple_sub = NULL, apple_email = NULL WHERE id = ?`).run(user.id);
    }

    addNotification(
      user.id,
      `${provider === 'google' ? 'Google' : 'Apple'} Sign-In Unlinked`,
      `${provider === 'google' ? 'Google' : 'Apple'} authentication was removed from your account. Your balances and records remain intact.`,
      'security',
      user.accountCode,
      'Unlinked',
    );
    addAuditLog(
      user.id,
      user.email,
      'OAUTH_METHOD_UNLINKED',
      user.id,
      `Unlinked ${provider.toUpperCase()} authentication from ${user.accountCode}.`,
      ip,
      { targetAccountCode: user.accountCode },
    );
  });

  void sendAdminNotificationEmail({
    emailType: 'admin_security_alert',
    userId: user.id,
    subject: `CCI Security Notice: ${provider === 'google' ? 'Google' : 'Apple'} Sign-In Unlinked (${user.accountCode})`,
    headline: 'Sign-In Method Unlinked',
    badgeLabel: 'SIGN-IN UNLINKED',
    reference: user.accountCode,
    details: [
      { label: 'CCI User ID', value: user.accountCode },
      { label: 'Account Email', value: user.email },
      { label: 'Removed Provider', value: provider.toUpperCase() },
      { label: 'Source IP', value: ip },
    ],
    baseUrl: getAppBaseUrl(req),
  }).catch(() => {});

  res.json({ ok: true });
});

// Security & 2FA
app.post('/api/security/totp/setup', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.user!;
  const secret = generateTotpSecret();
  db.prepare(`UPDATE users SET totp_secret = ?, totp_enabled = 0 WHERE id = ?`).run(
    secret,
    user.id,
  );
  const issuer = encodeURIComponent('Crypto Cloud Investments');
  const account = encodeURIComponent(user.email);
  const otpauthUri = `otpauth://totp/${issuer}:${account}?secret=${secret}&issuer=${issuer}&digits=6&period=30`;
  res.json({ secret, otpauthUri });
});

app.post('/api/security/totp/enable', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.user!;
  const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
  const row = db
    .prepare(`SELECT totp_secret FROM users WHERE id = ?`)
    .get(user.id) as { totp_secret: string | null };

  if (!row.totp_secret || !verifyTotpCode(row.totp_secret, code)) {
    res.status(400).json({ error: 'Invalid 6-digit authenticator code.' });
    return;
  }

  db.prepare(`UPDATE users SET totp_enabled = 1 WHERE id = ?`).run(user.id);
  addNotification(
    user.id,
    'Two-Factor Authentication Enabled',
    'Authenticator-based 2FA is now active on your CCI account.',
    'security',
  );
  void sendAdminNotificationEmail({
    emailType: 'admin_security_alert',
    userId: user.id,
    subject: `CCI Security Notice: Two-Factor Authentication Enabled (${user.accountCode})`,
    headline: 'Two-Factor Authentication Activated',
    badgeLabel: '2FA ENABLED',
    reference: user.accountCode,
    details: [
      { label: 'CCI User ID', value: user.accountCode },
      { label: 'Account Email', value: user.email },
      { label: 'Source IP', value: getClientIp(req) },
    ],
    baseUrl: getAppBaseUrl(req),
  }).catch(() => {});
  res.json({ ok: true });
});

app.post('/api/security/totp/disable', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.user!;
  const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
  const row = db
    .prepare(`SELECT totp_secret FROM users WHERE id = ?`)
    .get(user.id) as { totp_secret: string | null };

  if (!row.totp_secret || !verifyTotpCode(row.totp_secret, code)) {
    res.status(400).json({ error: 'Valid 2FA code required to disable two-factor security.' });
    return;
  }

  db.prepare(`UPDATE users SET totp_enabled = 0, totp_secret = NULL WHERE id = ?`).run(user.id);
  addNotification(
    user.id,
    'Two-Factor Authentication Disabled',
    'Authenticator 2FA has been removed from your account.',
    'security',
  );
  void sendAdminNotificationEmail({
    emailType: 'admin_security_alert',
    userId: user.id,
    subject: `CCI Security Alert: Two-Factor Authentication Disabled (${user.accountCode})`,
    headline: 'Two-Factor Authentication Removed',
    badgeLabel: '2FA DISABLED',
    reference: user.accountCode,
    details: [
      { label: 'CCI User ID', value: user.accountCode },
      { label: 'Account Email', value: user.email },
      { label: 'Source IP', value: getClientIp(req) },
    ],
    baseUrl: getAppBaseUrl(req),
  }).catch(() => {});
  res.json({ ok: true });
});

app.post('/api/security/sessions/:id/revoke', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.user!;
  const sessionId = String(req.params.id || '');
  db.prepare(`UPDATE sessions SET revoked = 1 WHERE id = ? AND user_id = ?`).run(
    sessionId,
    user.id,
  );
  res.json({ ok: true });
});

app.post('/api/security/login-history/:id/report-suspicious', requireAuth, async (req: AuthedRequest, res: Response) => {
  const user = req.user!;
  const loginId = String(req.params.id || '').trim();
  const note =
    typeof req.body?.note === 'string' && req.body.note.trim().length > 0
      ? req.body.note.trim().slice(0, 300)
      : 'User reported this sign-in as unrecognised.';
  const revokeOtherSessions = req.body?.revokeOtherSessions !== false;
  const ip = getClientIp(req);

  const loginRow = db
    .prepare(`SELECT * FROM login_history WHERE id = ? AND user_id = ?`)
    .get(loginId, user.id) as Record<string, unknown> | undefined;

  if (!loginRow) {
    res.status(404).json({ error: 'Login history record not found for your account.' });
    return;
  }

  const now = new Date().toISOString();
  let revokedSessionsCount = 0;

  runInTransaction(() => {
    db.prepare(`
      UPDATE login_history
      SET suspicious_reported = 1, suspicious_note = ?, reported_at = COALESCE(reported_at, ?)
      WHERE id = ? AND user_id = ?
    `).run(note, now, loginId, user.id);

    if (revokeOtherSessions && req.sessionId) {
      const rev = db
        .prepare(`UPDATE sessions SET revoked = 1 WHERE user_id = ? AND id != ? AND revoked = 0`)
        .run(user.id, req.sessionId);
      revokedSessionsCount = Number(rev.changes || 0);
    }

    addNotification(
      user.id,
      'Unrecognised Sign-In Reported',
      `We flagged sign-in (${String(loginRow.device_label || loginRow.method)}) for CCI Security Review${revokedSessionsCount > 0 ? ` and revoked ${revokedSessionsCount} other session(s)` : ''}.`,
      'security',
      loginId.slice(0, 8).toUpperCase(),
      'Reported to Security',
    );

    addAuditLog(
      user.id,
      user.email,
      'USER_REPORTED_SUSPICIOUS_LOGIN',
      user.id,
      `User ${user.accountCode} flagged login ${loginId} (${String(loginRow.device_label || loginRow.method)}) as unrecognised. Revoked other sessions: ${revokedSessionsCount}.`,
      ip,
      { targetAccountCode: user.accountCode, reference: loginId },
    );
  });

  const adminNotif = createAdminActivityNotification({
    notificationType: 'suspicious_report',
    severity: 'critical',
    userId: user.id,
    userAccountCode: user.accountCode,
    userEmail: user.email,
    userName: user.fullName,
    authMethod: String(loginRow.method || 'unknown'),
    deviceCategory: (String(loginRow.device_category || 'unknown') as 'mobile' | 'tablet' | 'desktop' | 'unknown'),
    browser: String(loginRow.browser || 'Unknown Browser'),
    os: String(loginRow.os || 'Unknown OS'),
    deviceLabel: String(loginRow.device_label || 'Unknown Device'),
    reference: user.accountCode,
    title: `URGENT Unrecognised Sign-In Reported: ${user.accountCode}`,
    summary: `${user.email} flagged a ${String(loginRow.method)} login from ${String(loginRow.device_label || 'Unknown Device')} (${note}).`,
    idempotencyKey: `suspicious:${loginId}`,
  });

  const adminUid = getAdminUserId();
  if (adminNotif.created && adminUid && adminUid !== user.id) {
    addNotification(
      adminUid,
      `URGENT: Suspicious Sign-In Reported (${user.accountCode})`,
      `${user.email} reported an unrecognised ${String(loginRow.method)} sign-in (${String(loginRow.device_label)}).`,
      'security',
      user.accountCode,
      'Urgent Security Review',
    );
  }

  const emailRes = await sendAdminNotificationEmail({
    emailType: 'admin_security_alert',
    userId: user.id,
    subject: `URGENT: Unrecognised Sign-In Reported by ${user.accountCode}`,
    headline: 'Customer Reported Unrecognised Sign-In',
    badgeLabel: 'SUSPICIOUS SIGN-IN',
    reference: user.accountCode,
    submittedAt: now,
    baseUrl: getAppBaseUrl(req),
    idempotencyKey: `suspicious_email:${loginId}`,
    details: [
      { label: 'CCI User ID', value: user.accountCode },
      { label: 'Account Email', value: user.email },
      { label: 'Flagged Login Method', value: String(loginRow.method) },
      { label: 'Flagged Device', value: String(loginRow.device_label || 'Unknown Device') },
      { label: 'Original Login Time', value: String(loginRow.created_at) },
      { label: 'Other Sessions Revoked', value: String(revokedSessionsCount) },
    ],
    messageBody: note,
  }).catch((err) => ({
    id: '',
    status: 'failed' as const,
    error: err instanceof Error ? err.message : 'Admin alert failed.',
  }));

  updateAdminActivityNotificationEmailStatus(adminNotif.id, emailRes.status);
  emitAdminEvent('admin_activity_update', {
    type: 'suspicious_report',
    accountCode: user.accountCode,
  });

  res.json({
    ok: true,
    revokedSessionsCount,
    emailDeliveryStatus: emailRes.status,
    message:
      'Sign-in flagged for CCI Security Review' +
      (revokedSessionsCount > 0 ? ` and ${revokedSessionsCount} other session(s) revoked.` : '.'),
  });
});

// ================= USER DASHBOARD (STRICTLY VERIFIED REAL DATA ONLY) =================
app.get('/api/dashboard', requireAuth, async (req: AuthedRequest, res: Response) => {
  const user = req.user!;
  ensureUserRealBalanceRows(user.id);

  const wallets = getWallets(false);
  const market = await getLiveMarketQuotes();
  const priceMap = new Map(market.quotes.map((q) => [q.ticker, q.priceUsd]));
  const settings = getPlatformSettings();

  const balanceRows = db
    .prepare(`SELECT ticker, amount FROM real_balances WHERE user_id = ?`)
    .all(user.id) as Array<{ ticker: string; amount: number }>;
  const amountByTicker = new Map(balanceRows.map((b) => [b.ticker, Number(b.amount)]));

  let realUsdTotal = 0;
  const holdings: AssetHolding[] = wallets.map((w) => {
    const realAmount = amountByTicker.get(w.ticker) ?? 0;
    const price = priceMap.get(w.ticker as AssetTicker) ?? null;
    const realUsdValue = price !== null ? realAmount * price : null;
    if (realUsdValue !== null) {
      realUsdTotal += realUsdValue;
    }
    return {
      ticker: w.ticker,
      name: w.name,
      network: w.network,
      realAmount,
      realUsdValue,
    };
  });

  const verifiedAvailableBalanceUsd = Number(realUsdTotal.toFixed(2));
  const tierSummary = computeTierSummary(
    user.id,
    user.unlockedTier,
    verifiedAvailableBalanceUsd,
    settings,
  );
  const depositRequests = getUserDepositRequests(user.id);
  const investments = getUserInvestments(user.id);
  const transactions = getUserTransactions(user.id);
  const withdrawals = getUserWithdrawals(user.id);
  const notifications = getUserNotifications(user.id);

  // Portfolio metrics strictly separated
  const activeInvestments = investments.filter((inv) => inv.status === 'Active');
  const activeInvestmentPrincipalUsd = Number(
    activeInvestments.reduce((sum, inv) => sum + inv.principalUsd, 0).toFixed(2),
  );
  const realisedInvestmentEarningsUsd = Number(
    investments.reduce((sum, inv) => sum + inv.realisedEarningsUsd, 0).toFixed(2),
  );
  const estimatedInvestmentOutcomeUsd = Number(
    activeInvestments.reduce((sum, inv) => sum + inv.estimatedTotalUsd, 0).toFixed(2),
  );

  const pendingDepositsUsd = Number(
    transactions
      .filter((t) => t.txType === 'deposit' && (t.status === 'pending' || t.status === 'verifying'))
      .reduce((sum, t) => sum + t.usdValueAtTx, 0)
      .toFixed(2),
  );

  const pendingWithdrawalsUsd = Number(
    withdrawals
      .filter((w) => w.status === 'pending_review' || w.status === 'approved')
      .reduce((sum, w) => {
        const spot = priceMap.get(w.ticker as AssetTicker);
        const val = spot ? w.amount * spot : w.usdValueAtRequest;
        return sum + val;
      }, 0)
      .toFixed(2),
  );

  const portfolio: PortfolioSummary = {
    verifiedAvailableBalanceUsd,
    activeInvestmentPrincipalUsd,
    realisedInvestmentEarningsUsd,
    estimatedInvestmentOutcomeUsd,
    pendingDepositsUsd,
    pendingWithdrawalsUsd,
    currentAccountTier: tierSummary.currentTierLabel,
  };

  res.json({
    user,
    portfolio,
    holdings,
    wallets,
    depositRequests,
    transactions,
    withdrawals,
    tierSummary,
    tierApprovals: tierSummary.approvalHistory,
    investments,
    platformSettings: settings,
    notifications,
    unreadNotifications: notifications.filter((n) => !n.isRead).length,
    loginHistory: getUserLoginHistory(user.id),
    sessions: getUserSessions(user.id, req.sessionId!),
    humanSupportAvailable: settings.humanSupportAvailable,
  });
});

app.get('/api/mining/demo', requireAuth, (req: AuthedRequest, res: Response) => {
  res.status(410).json({ error: 'Mining has been disabled.' });
});

app.post('/api/mining/demo/start', requireAuth, (req: AuthedRequest, res: Response) => {
  res.status(410).json({ error: 'Mining has been disabled.' });
});

app.post('/api/mining/demo/complete', requireAuth, (req: AuthedRequest, res: Response) => {
  res.status(410).json({ error: 'Mining has been disabled.' });
});

app.post('/api/events/ticket', requireAuth, (req: AuthedRequest, res: Response) => {
  const now = Date.now();
  for (const [k, v] of sseTickets.entries()) {
    if (v.expiresAt <= now) sseTickets.delete(k);
  }
  const ticket = crypto.randomBytes(24).toString('hex');
  sseTickets.set(ticket, {
    userId: req.user!.id,
    role: req.user!.role,
    expiresAt: now + 60_000,
  });
  res.json({ ticket, expiresInMs: 60_000 });
});

app.get('/api/events/stream', (req: Request, res: Response) => {
  const ticket = typeof req.query.ticket === 'string' ? req.query.ticket.trim() : '';
  const entry = ticket ? sseTickets.get(ticket) : undefined;
  if (ticket) sseTickets.delete(ticket);

  if (!entry || entry.expiresAt <= Date.now()) {
    res.status(401).json({ error: 'Invalid or expired live event ticket.' });
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  let userListeners = sseClients.get(entry.userId);
  if (!userListeners) {
    userListeners = new Set<Response>();
    sseClients.set(entry.userId, userListeners);
  }
  userListeners.add(res);
  if (entry.role === 'admin') {
    sseAdminClients.add(res);
  }

  res.write(
    `event: connected\ndata: ${JSON.stringify({ userId: entry.userId, timestamp: new Date().toISOString() })}\n\n`,
  );

  const heartbeat = setInterval(() => {
    try {
      res.write(`: ping\n\n`);
    } catch {
      clearInterval(heartbeat);
    }
  }, 25_000);

  req.on('close', () => {
    clearInterval(heartbeat);
    userListeners?.delete(res);
    if (userListeners && userListeners.size === 0) {
      sseClients.delete(entry.userId);
    }
    sseAdminClients.delete(res);
  });
});

app.post('/api/tiers/request', requireAuth, async (req: AuthedRequest, res: Response) => {
  const user = req.user!;
  const requestedTier = Math.round(Number(req.body?.tier)) as 1 | 2 | 3;
  const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 300) : '';
  const ip = getClientIp(req);

  if (![1, 2, 3].includes(requestedTier)) {
    res.status(400).json({ error: 'Requested tier must be Tier 1, Tier 2, or Tier 3.' });
    return;
  }
  if (user.unlockedTier >= requestedTier) {
    res.status(400).json({
      error: `Tier ${requestedTier} is already approved and unlocked on your account.`,
    });
    return;
  }

  const existingPending = db
    .prepare(`SELECT id, requested_tier FROM tier_approvals WHERE user_id = ? AND status = 'pending_review' LIMIT 1`)
    .get(user.id) as { id: string; requested_tier: number } | undefined;

  if (existingPending) {
    res.status(409).json({
      error: `A Tier ${existingPending.requested_tier} approval request is already pending administrator review.`,
    });
    return;
  }

  const settings = getPlatformSettings();
  const tierRefAmountUsd = getTierReferenceAmountUsd(requestedTier, settings);
  const depositRefs = getUserVerifiedDepositReferences(user.id);
  const requestId = crypto.randomUUID();
  const reference = generateReference('CCI-TREQ');
  const now = new Date().toISOString();

  runInTransaction(() => {
    db.prepare(`
      INSERT INTO tier_approvals (
        id, reference, user_id, user_account_code, previous_tier, requested_tier, approved_tier,
        tier_reference_amount_usd, status, admin_user_id, admin_email, deposit_verification_refs,
        decision_reason, approved_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending_review', NULL, NULL, ?, ?, NULL, ?, ?)
    `).run(
      requestId,
      reference,
      user.id,
      user.accountCode,
      user.unlockedTier,
      requestedTier,
      user.unlockedTier,
      tierRefAmountUsd,
      JSON.stringify(depositRefs),
      note || `User requested Tier ${requestedTier} review ($${tierRefAmountUsd.toLocaleString('en-US')} tier threshold)`,
      now,
      now,
    );

    addNotification(
      user.id,
      `Tier ${requestedTier} Approval Requested`,
      `Your Tier ${requestedTier} qualification review request (${reference}) has been submitted to CCI administrators.`,
      'tier',
      reference,
      'Pending Admin Review',
    );

    addAuditLog(
      user.id,
      user.email,
      'USER_TIER_APPROVAL_REQUESTED',
      user.id,
      `Account ${user.accountCode} submitted Tier ${requestedTier} approval request (${reference}).`,
      ip,
      {
        targetAccountCode: user.accountCode,
        reference,
        reason: note || `Tier ${requestedTier} verification review requested`,
        beforeValue: `Tier ${user.unlockedTier}`,
        afterValue: `Pending Tier ${requestedTier}`,
      },
    );
  });

  emitUserEvent(user.id, 'dashboard_refresh', { source: 'tier_request_submitted', reference });
  emitAdminEvent('tier_request_submitted', {
    requestId,
    reference,
    userAccountCode: user.accountCode,
    requestedTier,
  });
  emitAdminEvent('admin_activity_update', {
    type: 'tier_request',
    accountCode: user.accountCode,
    reference,
  });

  res.status(201).json({
    ok: true,
    requestId,
    reference,
    requestedTier,
    tierReferenceAmountUsd: tierRefAmountUsd,
  });
});

app.post('/api/notifications/read-all', requireAuth, (req: AuthedRequest, res: Response) => {
  db.prepare(`UPDATE notifications SET is_read = 1 WHERE user_id = ?`).run(req.user!.id);
  res.json({ ok: true });
});

// ================= DEPOSIT INTENT ATTRIBUTION & REAL BLOCKCHAIN VERIFICATION =================
app.post('/api/deposits/intent', requireAuth, async (req: AuthedRequest, res: Response) => {
  const user = req.user!;
  const ticker = typeof req.body?.ticker === 'string' ? req.body.ticker.trim().toUpperCase() : '';
  const intendedAmountRaw = Number(req.body?.intendedAmount);
  const intendedAmount =
    Number.isFinite(intendedAmountRaw) && intendedAmountRaw > 0 ? intendedAmountRaw : null;
  const intendedTier = Math.min(3, Math.max(0, Math.round(Number(req.body?.intendedTier || 0)))) as
    | 0
    | 1
    | 2
    | 3;
  const intendedMiningLevel = 0;

  if (!['BTC', 'ETH', 'SOL', 'XRP'].includes(ticker)) {
    res.status(400).json({ error: 'Only BTC, ETH, SOL, and XRP are supported.' });
    return;
  }

  const wallet = getWallets(false).find((w) => w.ticker === ticker);
  if (!wallet) {
    res.status(404).json({ error: 'Active deposit wallet not found.' });
    return;
  }

  const market = await getLiveMarketQuotes();
  const unitPrice = market.quotes.find((q) => q.ticker === wallet.ticker)?.priceUsd ?? null;
  const valuationTs = unitPrice ? new Date().toISOString() : null;
  const estUsd =
    intendedAmount !== null && unitPrice !== null
      ? Number((intendedAmount * unitPrice).toFixed(2))
      : null;

  const id = crypto.randomUUID();
  const reference = generateReference('CCI-REQ');
  const now = new Date().toISOString();

  db.prepare(`
    INSERT INTO deposit_requests (
      id, reference, user_id, user_account_code, ticker, network, destination_address,
      intended_amount, verified_amount, estimated_usd_value, conversion_rate_usd, valuation_timestamp,
      intended_tier, intended_mining_level, tx_hash, confirmations, required_confirmations,
      verification_status, attribution_status, review_note, detected_at, credited_at, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, NULL, 0, ?, 'Deposit awaiting confirmation', 'matched', ?, ?, NULL, ?, ?)
  `).run(
    id,
    reference,
    user.id,
    user.accountCode,
    wallet.ticker,
    wallet.network,
    wallet.address,
    intendedAmount,
    estUsd,
    unitPrice,
    valuationTs,
    intendedTier,
    intendedMiningLevel,
    wallet.minConfirmations,
    'Deposit intent registered by user before/alongside transfer broadcast.',
    now,
    now,
    now,
  );

  const row = db
    .prepare(`SELECT * FROM deposit_requests WHERE id = ?`)
    .get(id) as Record<string, unknown>;

  emitAdminEvent('admin_activity_update', {
    type: 'deposit_intent',
    accountCode: user.accountCode,
    reference,
  });

  res.status(201).json({ request: mapDepositRequestRow(row) });
});

app.post('/api/deposits/verify', requireAuth, async (req: AuthedRequest, res: Response) => {
  const user = req.user!;
  const ticker = typeof req.body?.ticker === 'string' ? req.body.ticker.trim().toUpperCase() : '';
  const txHash = typeof req.body?.txHash === 'string' ? req.body.txHash.trim() : '';
  const depositRequestId =
    typeof req.body?.depositRequestId === 'string' && req.body.depositRequestId.trim()
      ? req.body.depositRequestId.trim()
      : null;
  const intendedTier = Math.min(3, Math.max(0, Math.round(Number(req.body?.intendedTier || 0)))) as
    | 0
    | 1
    | 2
    | 3;
  const intendedMiningLevel = 0;

  if (!ticker || ticker === 'USDT') {
    res.status(400).json({ error: 'Unsupported cryptocurrency selected.' });
    return;
  }

  const wallet = getWallets(false).find((w) => w.ticker === ticker);
  if (!wallet) {
    res.status(404).json({ error: 'Active deposit wallet not found for selected asset.' });
    return;
  }

  if (!txHash) {
    res.status(400).json({ error: 'Please provide the blockchain transaction hash.' });
    return;
  }

  const existingHash = db
    .prepare(`SELECT user_id FROM verified_deposit_hashes WHERE tx_hash = ? AND network = ?`)
    .get(txHash.toLowerCase(), wallet.network) as { user_id: string } | undefined;

  if (existingHash) {
    res.status(409).json({
      error:
        'This blockchain transaction hash has already been credited and cannot be credited twice.',
    });
    return;
  }

  const verification = await verifyBlockchainDeposit(
    wallet.ticker,
    wallet.network,
    wallet.address,
    txHash,
    wallet.minConfirmations,
  );

  const market = await getLiveMarketQuotes();
  const unitPrice = market.quotes.find((q) => q.ticker === wallet.ticker)?.priceUsd ?? 0;
  const valuationTs = new Date().toISOString();
  const now = valuationTs;

  const existingIntent = depositRequestId
    ? (db
        .prepare(`SELECT * FROM deposit_requests WHERE id = ? AND user_id = ?`)
        .get(depositRequestId, user.id) as Record<string, unknown> | undefined)
    : undefined;

  const effectiveTier = existingIntent
    ? Math.max(intendedTier, Number(existingIntent.intended_tier || 0))
    : intendedTier;
  const effectiveMining = 0;

  if (!verification.verified) {
    const reqId = existingIntent ? String(existingIntent.id) : crypto.randomUUID();
    const ref = existingIntent ? String(existingIntent.reference) : generateReference('CCI-PND');
    const pendingUsd = Number((verification.amount * unitPrice).toFixed(2));
    const statusText: DepositVerificationStatus = verification.pendingConfirmation
      ? 'Deposit awaiting confirmation'
      : 'Deposit rejected or requiring investigation';

    if (verification.pendingConfirmation && verification.amount > 0) {
      runInTransaction(() => {
        if (existingIntent) {
          db.prepare(`
            UPDATE deposit_requests
            SET tx_hash = ?, verified_amount = ?, estimated_usd_value = ?, conversion_rate_usd = ?,
                valuation_timestamp = ?, confirmations = ?, verification_status = 'Deposit awaiting confirmation',
                review_note = ?, updated_at = ?
            WHERE id = ?
          `).run(
            txHash,
            verification.amount,
            pendingUsd,
            unitPrice || null,
            valuationTs,
            verification.confirmations,
            verification.message,
            now,
            reqId,
          );
        } else {
          db.prepare(`
            INSERT OR IGNORE INTO deposit_requests (
              id, reference, user_id, user_account_code, ticker, network, destination_address,
              intended_amount, verified_amount, estimated_usd_value, conversion_rate_usd, valuation_timestamp,
              intended_tier, intended_mining_level, tx_hash, confirmations, required_confirmations,
              verification_status, attribution_status, review_note, detected_at, credited_at, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Deposit awaiting confirmation', 'matched', ?, ?, NULL, ?, ?)
          `).run(
            reqId,
            ref,
            user.id,
            user.accountCode,
            wallet.ticker,
            wallet.network,
            wallet.address,
            verification.amount,
            verification.amount,
            pendingUsd,
            unitPrice || null,
            valuationTs,
            effectiveTier,
            effectiveMining,
            txHash,
            verification.confirmations,
            wallet.minConfirmations,
            verification.message,
            now,
            now,
            now,
          );
        }

        const existingPending = db
          .prepare(
            `SELECT id FROM real_transactions WHERE tx_hash = ? AND user_id = ? AND status = 'verifying'`,
          )
          .get(txHash, user.id);
        if (!existingPending) {
          db.prepare(`
            INSERT INTO real_transactions (
              id, reference, user_id, counterparty_user_id, tx_type,
              ticker, network, amount, usd_value_at_tx, conversion_rate_usd, valuation_timestamp,
              fee, destination_address, tx_hash, confirmations, status, description, created_at
            ) VALUES (?, ?, ?, NULL, 'deposit', ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, 'verifying', ?, ?)
          `).run(
            crypto.randomUUID(),
            ref,
            user.id,
            wallet.ticker,
            wallet.network,
            verification.amount,
            pendingUsd,
            unitPrice || null,
            valuationTs,
            wallet.address,
            txHash,
            verification.confirmations,
            `Pending ${wallet.ticker} deposit (${verification.confirmations}/${wallet.minConfirmations} confirmations)`,
            now,
          );
        }

        addNotification(
          user.id,
          `${wallet.ticker} Deposit Detected`,
          `Inbound ${verification.amount} ${wallet.ticker} detected (${verification.confirmations}/${wallet.minConfirmations} confirmations). Ref: ${ref}.`,
          'deposit',
          ref,
          'Deposit awaiting confirmation',
        );

        createAdminDepositNotification({
          depositRequestId: reqId,
          reference: ref,
          userId: user.id,
          userAccountCode: user.accountCode,
          ticker: wallet.ticker,
          network: wallet.network,
          amount: verification.amount,
          estimatedUsdValue: pendingUsd,
          destinationAddress: wallet.address,
          txHash,
          detectedAt: now,
          confirmationStatus: `${verification.confirmations}/${wallet.minConfirmations} confirmations`,
          selectedTier: effectiveTier,
          selectedMiningLevel: effectiveMining,
          verificationStatus: statusText,
        });
      });

      void sendAdminNotificationEmail({
        emailType: 'admin_deposit_alert',
        userId: user.id,
        subject: `CCI Deposit Alert: ${wallet.ticker} Pending Confirmation (${ref})`,
        headline: `${wallet.ticker} Deposit Detected — Awaiting Confirmations`,
        badgeLabel: 'DEPOSIT PENDING',
        reference: ref,
        submittedAt: now,
        details: [
          { label: 'CCI User ID', value: user.accountCode },
          { label: 'Customer Email', value: user.email },
          { label: 'Asset & Network', value: `${wallet.ticker} · ${wallet.network}` },
          { label: 'Detected Amount', value: `${verification.amount} ${wallet.ticker}` },
          { label: 'Estimated USD', value: `$${pendingUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` },
          { label: 'Confirmations', value: `${verification.confirmations}/${wallet.minConfirmations}` },
          { label: 'Transaction Hash', value: txHash },
        ],
        baseUrl: getAppBaseUrl(req),
      }).catch(() => {});
    } else {
      const checkRef = existingIntent ? String(existingIntent.reference) : generateReference('CCI-CHK');
      createAdminDepositNotification({
        depositRequestId: existingIntent ? String(existingIntent.id) : null,
        reference: checkRef,
        userId: user.id,
        userAccountCode: user.accountCode,
        ticker: wallet.ticker,
        network: wallet.network,
        amount: 0,
        estimatedUsdValue: null,
        destinationAddress: wallet.address,
        txHash,
        detectedAt: now,
        confirmationStatus: verification.message,
        selectedTier: effectiveTier,
        selectedMiningLevel: effectiveMining,
        verificationStatus: 'Deposit rejected or requiring investigation',
      });

      void sendAdminNotificationEmail({
        emailType: 'admin_deposit_alert',
        userId: user.id,
        subject: `CCI Deposit Investigation Needed: ${wallet.ticker} (${checkRef})`,
        headline: 'Deposit Verification Rejected or Requires Review',
        badgeLabel: 'DEPOSIT REVIEW',
        reference: checkRef,
        submittedAt: now,
        details: [
          { label: 'CCI User ID', value: user.accountCode },
          { label: 'Customer Email', value: user.email },
          { label: 'Asset & Network', value: `${wallet.ticker} · ${wallet.network}` },
          { label: 'Transaction Hash', value: txHash },
          { label: 'Reason', value: verification.message },
        ],
        baseUrl: getAppBaseUrl(req),
      }).catch(() => {});
    }

    emitAdminEvent('admin_activity_update', {
      type: 'deposit_alert',
      accountCode: user.accountCode,
    });

    res.status(verification.pendingConfirmation ? 202 : 400).json({
      verified: false,
      pendingConfirmation: verification.pendingConfirmation,
      confirmations: verification.confirmations,
      message: verification.message,
    });
    return;
  }

  const usdValue = Number((verification.amount * unitPrice).toFixed(2));
  const reference = existingIntent ? String(existingIntent.reference) : generateReference('CCI-DEP');
  const reqId = existingIntent ? String(existingIntent.id) : crypto.randomUUID();
  const ip = getClientIp(req);

  try {
    runInTransaction(() => {
      const doubleCheck = db
        .prepare(`SELECT user_id FROM verified_deposit_hashes WHERE tx_hash = ? AND network = ?`)
        .get(txHash.toLowerCase(), wallet.network);
      if (doubleCheck) {
        throw new Error('DUPLICATE_DEPOSIT');
      }

      const prevBalRow = db
        .prepare(`SELECT amount FROM real_balances WHERE user_id = ? AND ticker = ?`)
        .get(user.id, wallet.ticker) as { amount: number } | undefined;
      const beforeAmt = Number(prevBalRow?.amount ?? 0);
      const afterAmt = beforeAmt + verification.amount;

      db.prepare(`DELETE FROM real_transactions WHERE tx_hash = ? AND status = 'verifying'`).run(
        txHash,
      );

      db.prepare(`
        INSERT INTO verified_deposit_hashes (tx_hash, network, user_id, created_at)
        VALUES (?, ?, ?, ?)
      `).run(txHash.toLowerCase(), wallet.network, user.id, now);

      ensureUserRealBalanceRows(user.id);
      db.prepare(`
        UPDATE real_balances SET amount = amount + ? WHERE user_id = ? AND ticker = ?
      `).run(verification.amount, user.id, wallet.ticker);

      db.prepare(`
        INSERT INTO real_transactions (
          id, reference, user_id, counterparty_user_id, tx_type,
          ticker, network, amount, usd_value_at_tx, conversion_rate_usd, valuation_timestamp,
          fee, destination_address, tx_hash, confirmations, status, description, created_at
        ) VALUES (?, ?, ?, NULL, 'deposit', ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, 'confirmed', ?, ?)
      `).run(
        crypto.randomUUID(),
        reference,
        user.id,
        wallet.ticker,
        wallet.network,
        verification.amount,
        usdValue,
        unitPrice || null,
        valuationTs,
        wallet.address,
        txHash,
        verification.confirmations,
        `Verified ${wallet.ticker} deposit (${verification.confirmations} confirmations)`,
        now,
      );

      if (existingIntent) {
        db.prepare(`
          UPDATE deposit_requests
          SET verified_amount = ?, estimated_usd_value = ?, conversion_rate_usd = ?, valuation_timestamp = ?,
              intended_tier = ?, intended_mining_level = ?, tx_hash = ?, confirmations = ?,
              verification_status = 'Deposit credited', attribution_status = 'matched',
              review_note = ?, credited_at = ?, updated_at = ?
          WHERE id = ?
        `).run(
          verification.amount,
          usdValue,
          unitPrice || null,
          valuationTs,
          effectiveTier,
          effectiveMining,
          txHash,
          verification.confirmations,
          verification.message,
          now,
          now,
          reqId,
        );
      } else {
        db.prepare(`
          INSERT INTO deposit_requests (
            id, reference, user_id, user_account_code, ticker, network, destination_address,
            intended_amount, verified_amount, estimated_usd_value, conversion_rate_usd, valuation_timestamp,
            intended_tier, intended_mining_level, tx_hash, confirmations, required_confirmations,
            verification_status, attribution_status, review_note, detected_at, credited_at, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Deposit credited', 'matched', ?, ?, ?, ?, ?)
        `).run(
          reqId,
          reference,
          user.id,
          user.accountCode,
          wallet.ticker,
          wallet.network,
          wallet.address,
          verification.amount,
          verification.amount,
          usdValue,
          unitPrice || null,
          valuationTs,
          effectiveTier,
          effectiveMining,
          txHash,
          verification.confirmations,
          wallet.minConfirmations,
          verification.message,
          now,
          now,
          now,
          now,
        );
      }

      addNotification(
        user.id,
        `${wallet.ticker} Deposit Credited`,
        `Verified ${verification.amount} ${wallet.ticker} ($${usdValue.toFixed(2)}) credited on ${wallet.network}. Reference: ${reference}. Account tier eligibility updated.`,
        'deposit',
        reference,
        'Deposit credited',
      );

      createAdminDepositNotification({
        depositRequestId: reqId,
        reference,
        userId: user.id,
        userAccountCode: user.accountCode,
        ticker: wallet.ticker,
        network: wallet.network,
        amount: verification.amount,
        estimatedUsdValue: usdValue,
        destinationAddress: wallet.address,
        txHash,
        detectedAt: now,
        confirmationStatus: `${verification.confirmations} confirmations (Confirmed)`,
        selectedTier: effectiveTier,
        selectedMiningLevel: effectiveMining,
        verificationStatus: 'Deposit credited',
      });

      addAuditLog(
        user.id,
        user.email,
        'DEPOSIT_VERIFIED_AND_CREDITED',
        user.id,
        `Credited ${verification.amount} ${wallet.ticker} ($${usdValue.toFixed(2)} @ $${unitPrice}) via ${txHash}`,
        ip,
        {
          targetAccountCode: user.accountCode,
          reference,
          reason: 'On-chain blockchain verification passed',
          beforeValue: `${beforeAmt} ${wallet.ticker}`,
          afterValue: `${afterAmt} ${wallet.ticker}`,
        },
      );
    });
  } catch (err) {
    if (err instanceof Error && err.message === 'DUPLICATE_DEPOSIT') {
      res.status(409).json({ error: 'This deposit hash has already been credited.' });
      return;
    }
    throw err;
  }

  emitUserEvent(user.id, 'dashboard_refresh', { source: 'deposit_verified', reference });
  emitAdminEvent('admin_activity_update', {
    type: 'deposit_verified',
    accountCode: user.accountCode,
    reference,
  });

  void sendAdminNotificationEmail({
    emailType: 'admin_deposit_alert',
    userId: user.id,
    subject: `CCI Verified Deposit Credited: ${verification.amount} ${wallet.ticker} (${reference})`,
    headline: `Verified ${wallet.ticker} Deposit Credited`,
    badgeLabel: 'DEPOSIT CREDITED',
    reference,
    submittedAt: now,
    details: [
      { label: 'CCI User ID', value: user.accountCode },
      { label: 'Customer Email', value: user.email },
      { label: 'Asset & Network', value: `${wallet.ticker} · ${wallet.network}` },
      { label: 'Verified Amount', value: `${verification.amount} ${wallet.ticker}` },
      { label: 'USD Valuation', value: `$${usdValue.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` },
      { label: 'Confirmations', value: `${verification.confirmations}` },
      { label: 'Destination Wallet', value: wallet.address },
      { label: 'Transaction Hash', value: txHash },
    ],
    baseUrl: getAppBaseUrl(req),
  }).catch(() => {});

  res.json({
    verified: true,
    reference,
    amount: verification.amount,
    ticker: wallet.ticker,
    confirmations: verification.confirmations,
    message: verification.message,
  });
});

// ================= CRYPTOCURRENCY INVESTMENTS (BTC, ETH, SOL, XRP ONLY) =================
app.post('/api/investments', requireAuth, async (req: AuthedRequest, res: Response) => {
  const user = req.user!;
  const ticker = typeof req.body?.ticker === 'string' ? req.body.ticker.trim().toUpperCase() : '';
  const principalUsd = Number(req.body?.principalUsd);
  const durationMonths = Number(req.body?.durationMonths);
  const acceptedTerms = Boolean(req.body?.acceptedTerms);
  const ip = getClientIp(req);

  if (!['BTC', 'ETH', 'SOL', 'XRP'].includes(ticker)) {
    res.status(400).json({ error: 'Only BTC, ETH, SOL, and XRP are supported for investments.' });
    return;
  }

  const settings = getPlatformSettings();

  if (
    !Number.isFinite(principalUsd) ||
    principalUsd < settings.minInvestmentUsd ||
    principalUsd > settings.maxInvestmentUsd
  ) {
    res.status(400).json({
      error: `Investment principal must be between $${settings.minInvestmentUsd.toLocaleString('en-US')} and $${settings.maxInvestmentUsd.toLocaleString('en-US')}.`,
    });
    return;
  }

  if (
    !Number.isInteger(durationMonths) ||
    durationMonths < settings.minDurationMonths ||
    durationMonths > settings.maxDurationMonths
  ) {
    res.status(400).json({
      error: `Investment duration must be an integer between ${settings.minDurationMonths} and ${settings.maxDurationMonths} months.`,
    });
    return;
  }

  if (!acceptedTerms) {
    res.status(400).json({
      error: 'Please review and accept the investment risk, fee, and lock-up disclosure terms.',
    });
    return;
  }

  const wallet = getWallets(false).find((w) => w.ticker === ticker);
  if (!wallet) {
    res.status(400).json({ error: 'Selected cryptocurrency wallet is not active.' });
    return;
  }

  const market = await getLiveMarketQuotes();
  const quote = market.quotes.find((q) => q.ticker === ticker);
  if (!quote || !quote.priceUsd || quote.priceUsd <= 0) {
    res.status(503).json({
      error: `Live ${ticker} spot pricing is currently unavailable. Investments require live verified market pricing.`,
    });
    return;
  }

  const spotPriceUsd = quote.priceUsd;
  const requiredAssetAmount = Number((principalUsd / spotPriceUsd).toFixed(8));
  const projection = calculateInvestmentProjection({
    principalUsd,
    durationMonths,
    dailyRateMode: settings.dailyRateMode,
    interestMethod: settings.interestMethod,
    feePercent: settings.investmentFeePercent,
  });

  const reference = generateReference('CCI-INV');
  const nowDate = new Date();
  const nowIso = nowDate.toISOString();
  const maturityDate = new Date(
    nowDate.getTime() + projection.durationDays * 24 * 60 * 60 * 1000,
  ).toISOString();

  const withdrawalTerms = `Principal locked for ${durationMonths} month(s) (${projection.durationDays} days). Early release or maturity settlement subject to custody verification and disclosed fee schedule (${settings.investmentFeePercent}% performance fee). Projected returns are illustrative estimates, not guaranteed.`;

  try {
    runInTransaction(() => {
      ensureUserRealBalanceRows(user.id);
      const bal = db
        .prepare(`SELECT amount FROM real_balances WHERE user_id = ? AND ticker = ?`)
        .get(user.id, ticker) as { amount: number };

      if (Number(bal.amount) < requiredAssetAmount) {
        throw new Error('INSUFFICIENT_VERIFIED_BALANCE');
      }

      // Lock principal out of unallocated real balance into Pending investment custody awaiting admin/custody confirmation
      db.prepare(`UPDATE real_balances SET amount = amount - ? WHERE user_id = ? AND ticker = ?`).run(
        requiredAssetAmount,
        user.id,
        ticker,
      );

      db.prepare(`
        INSERT INTO investments (
          id, reference, user_id, ticker, network, principal_usd, asset_amount,
          entry_spot_price_usd, duration_months, duration_days, daily_rate_mode,
          daily_rate_factor, interest_method, fee_percent, estimated_return_usd,
          estimated_total_usd, realised_earnings_usd, status, start_date, maturity_date,
          withdrawal_terms, funding_verified, supporting_source_note, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'Pending', ?, ?, ?, 1, NULL, ?, ?)
      `).run(
        crypto.randomUUID(),
        reference,
        user.id,
        ticker,
        wallet.network,
        principalUsd,
        requiredAssetAmount,
        spotPriceUsd,
        durationMonths,
        projection.durationDays,
        settings.dailyRateMode,
        projection.dailyRateFactor,
        settings.interestMethod,
        settings.investmentFeePercent,
        projection.netEstimatedReturnUsd,
        projection.estimatedTotalUsd,
        nowIso,
        maturityDate,
        withdrawalTerms,
        nowIso,
        nowIso,
      );

      db.prepare(`
        INSERT INTO real_transactions (
          id, reference, user_id, counterparty_user_id, tx_type,
          ticker, network, amount, usd_value_at_tx, fee, destination_address,
          tx_hash, confirmations, status, description, created_at
        ) VALUES (?, ?, ?, NULL, 'investment_allocation', ?, ?, ?, ?, 0, NULL, NULL, 0, 'pending', ?, ?)
      `).run(
        crypto.randomUUID(),
        reference,
        user.id,
        ticker,
        wallet.network,
        requiredAssetAmount,
        principalUsd,
        `Investment principal allocated (${durationMonths} mo · Pending custody activation)`,
        nowIso,
      );

      addAuditLog(
        user.id,
        user.email,
        'USER_INVESTMENT_SUBMITTED',
        user.id,
        `Allocated ${requiredAssetAmount} ${ticker} ($${principalUsd.toFixed(2)}) for ${durationMonths} months. Status: Pending custody confirmation.`,
        ip,
      );

      addNotification(
        user.id,
        'Investment Allocation Submitted',
        `Your ${principalUsd.toLocaleString('en-US', { style: 'currency', currency: 'USD' })} ${ticker} investment (${reference}) is Pending custody activation.`,
        'investment',
        reference,
        'Pending',
      );
    });
  } catch (err) {
    if (err instanceof Error && err.message === 'INSUFFICIENT_VERIFIED_BALANCE') {
      res.status(400).json({
        error: `Insufficient verified ${ticker} balance. Requires ${requiredAssetAmount} ${ticker} ($${principalUsd.toFixed(2)} at current spot $${spotPriceUsd.toFixed(2)}). Please deposit and verify ${ticker} funds first.`,
      });
      return;
    }
    throw err;
  }

  emitAdminEvent('admin_activity_update', {
    type: 'investment_created',
    accountCode: user.accountCode,
    reference,
  });

  res.status(201).json({
    ok: true,
    reference,
    status: 'Pending',
    message:
      'Investment principal has been verified and allocated in Pending status awaiting custody activation.',
  });
});

// ================= REAL INTERNAL TRANSFERS (NO DEMO CREDITS ALLOWED) =================
app.post('/api/transfers/internal', requireAuth, disableInternalTransfers, async (req: AuthedRequest, res: Response) => {
  const user = req.user!;
  const recipientIdentifier =
    typeof req.body?.recipient === 'string' ? req.body.recipient.trim() : '';
  const ticker = typeof req.body?.ticker === 'string' ? req.body.ticker.trim().toUpperCase() : '';
  const amount = Number(req.body?.amount);

  if (!recipientIdentifier) {
    res.status(400).json({ error: 'Recipient account ID or email is required.' });
    return;
  }
  if (!Number.isFinite(amount) || amount <= 0) {
    res.status(400).json({ error: 'Transfer amount must be greater than zero.' });
    return;
  }
  if (!['BTC', 'ETH', 'SOL', 'XRP'].includes(ticker)) {
    res.status(400).json({ error: 'Only BTC, ETH, SOL, and XRP real balances can be transferred.' });
    return;
  }

  const recipient = db
    .prepare(`SELECT * FROM users WHERE LOWER(email) = LOWER(?) OR UPPER(account_code) = UPPER(?)`)
    .get(recipientIdentifier, recipientIdentifier) as Record<string, unknown> | undefined;

  if (!recipient) {
    res.status(404).json({ error: 'Recipient CCI account not found.' });
    return;
  }
  const recipientId = String(recipient.id);
  if (recipientId === user.id) {
    res.status(400).json({ error: 'Cannot transfer funds to your own account.' });
    return;
  }

  const wallet = getWallets(false).find((w) => w.ticker === ticker);
  if (!wallet) {
    res.status(400).json({ error: 'Unsupported asset selected for real transfer.' });
    return;
  }

  const reference = generateReference('CCI-INT');
  const now = new Date().toISOString();
  const market = await getLiveMarketQuotes();
  const unitPrice = market.quotes.find((q) => q.ticker === wallet.ticker)?.priceUsd ?? 0;
  const usdValue = Number((amount * unitPrice).toFixed(2));

  try {
    runInTransaction(() => {
      ensureUserRealBalanceRows(user.id);
      ensureUserRealBalanceRows(recipientId);

      const bal = db
        .prepare(`SELECT amount FROM real_balances WHERE user_id = ? AND ticker = ?`)
        .get(user.id, wallet.ticker) as { amount: number };

      if (Number(bal.amount) < amount) {
        throw new Error('INSUFFICIENT_REAL_BALANCE');
      }

      db.prepare(`UPDATE real_balances SET amount = amount - ? WHERE user_id = ? AND ticker = ?`).run(
        amount,
        user.id,
        wallet.ticker,
      );
      db.prepare(`UPDATE real_balances SET amount = amount + ? WHERE user_id = ? AND ticker = ?`).run(
        amount,
        recipientId,
        wallet.ticker,
      );

      db.prepare(`
        INSERT INTO real_transactions (
          id, reference, user_id, counterparty_user_id, tx_type,
          ticker, network, amount, usd_value_at_tx, fee, destination_address,
          tx_hash, confirmations, status, description, created_at
        ) VALUES (?, ?, ?, ?, 'internal_transfer_out', ?, ?, ?, ?, 0, ?, NULL, 0, 'completed', ?, ?)
      `).run(
        crypto.randomUUID(),
        `${reference}-OUT`,
        user.id,
        recipientId,
        wallet.ticker,
        wallet.network,
        amount,
        usdValue,
        String(recipient.account_code),
        `Internal real transfer to ${String(recipient.account_code)}`,
        now,
      );

      db.prepare(`
        INSERT INTO real_transactions (
          id, reference, user_id, counterparty_user_id, tx_type,
          ticker, network, amount, usd_value_at_tx, fee, destination_address,
          tx_hash, confirmations, status, description, created_at
        ) VALUES (?, ?, ?, ?, 'internal_transfer_in', ?, ?, ?, ?, 0, ?, NULL, 0, 'completed', ?, ?)
      `).run(
        crypto.randomUUID(),
        `${reference}-IN`,
        recipientId,
        user.id,
        wallet.ticker,
        wallet.network,
        amount,
        usdValue,
        user.accountCode,
        `Internal real transfer received from ${user.accountCode}`,
        now,
      );

      addNotification(
        recipientId,
        `${wallet.ticker} Internal Transfer Received`,
        `Received ${amount} ${wallet.ticker} from ${user.accountCode}. Ref: ${reference}`,
        'transaction',
      );
    });
  } catch (err) {
    if (err instanceof Error && err.message === 'INSUFFICIENT_REAL_BALANCE') {
      res.status(400).json({ error: `Insufficient verified ${wallet.ticker} balance.` });
      return;
    }
    throw err;
  }

  emitUserEvent(recipientId, 'dashboard_refresh', { source: 'internal_transfer_in', reference });
  emitAdminEvent('admin_activity_update', {
    type: 'internal_transfer',
    accountCode: user.accountCode,
    reference,
  });
  res.json({ ok: true, reference });
});

// ================= WITHDRAWAL REQUESTS =================
app.post('/api/withdrawals', requireAuth, async (req: AuthedRequest, res: Response) => {
  const user = req.user!;
  const ticker = typeof req.body?.ticker === 'string' ? req.body.ticker.trim().toUpperCase() : '';
  const network = typeof req.body?.network === 'string' ? req.body.network.trim() : '';
  const destinationAddress =
    typeof req.body?.destinationAddress === 'string' ? req.body.destinationAddress.trim() : '';
  const destinationTag =
    typeof req.body?.destinationTag === 'string' ? req.body.destinationTag.trim() : null;
  const amount = Number(req.body?.amount);

  if (ticker === 'USDT') {
    res.status(400).json({ error: 'USDT is not supported.' });
    return;
  }

  const wallet = getWallets(false).find((w) => w.ticker === ticker);
  if (!wallet) {
    res.status(400).json({ error: 'Selected cryptocurrency is not active.' });
    return;
  }
  if (network !== wallet.network) {
    res.status(400).json({ error: `Invalid network. Expected ${wallet.network}.` });
    return;
  }
  if (!Number.isFinite(amount) || amount <= 0) {
    res.status(400).json({ error: 'Withdrawal amount must be greater than zero.' });
    return;
  }

  const settings = getPlatformSettings();
  const addrCheck = validateCryptoAddress(wallet.ticker, destinationAddress);
  if (!addrCheck.valid) {
    res.status(400).json({ error: addrCheck.reason });
    return;
  }

  const fee = wallet.estimatedFee;
  const totalDebit = amount + fee;
  const reference = generateReference('CCI-WDL');
  const now = new Date().toISOString();

  const market = await getLiveMarketQuotes();
  const unitPrice = market.quotes.find((q) => q.ticker === wallet.ticker)?.priceUsd ?? 0;
  const usdValue = Number((amount * unitPrice).toFixed(2));

  try {
    runInTransaction(() => {
      ensureUserRealBalanceRows(user.id);
      const bal = db
        .prepare(`SELECT amount FROM real_balances WHERE user_id = ? AND ticker = ?`)
        .get(user.id, wallet.ticker) as { amount: number };

      if (Number(bal.amount) < totalDebit) {
        throw new Error('INSUFFICIENT_REAL_BALANCE');
      }

      db.prepare(`UPDATE real_balances SET amount = amount - ? WHERE user_id = ? AND ticker = ?`).run(
        totalDebit,
        user.id,
        wallet.ticker,
      );

      db.prepare(`
        INSERT INTO withdrawal_requests (
          id, reference, user_id, ledger_type, ticker, network,
          destination_address, destination_tag, amount, fee, usd_value_at_request, status,
          tx_hash, reviewed_by, review_note, created_at, updated_at
        ) VALUES (?, ?, ?, 'real', ?, ?, ?, ?, ?, ?, ?, 'pending_review', NULL, NULL, NULL, ?, ?)
      `).run(
        crypto.randomUUID(),
        reference,
        user.id,
        wallet.ticker,
        wallet.network,
        destinationAddress,
        destinationTag,
        amount,
        fee,
        usdValue,
        now,
        now,
      );

      db.prepare(`
        INSERT INTO real_transactions (
          id, reference, user_id, counterparty_user_id, tx_type,
          ticker, network, amount, usd_value_at_tx, fee, destination_address,
          tx_hash, confirmations, status, description, created_at
        ) VALUES (?, ?, ?, NULL, 'withdrawal', ?, ?, ?, ?, ?, ?, NULL, 0, 'pending', ?, ?)
      `).run(
        crypto.randomUUID(),
        reference,
        user.id,
        wallet.ticker,
        wallet.network,
        amount,
        usdValue,
        fee,
        destinationAddress,
        `Withdrawal request queued for custody verification (${wallet.network})`,
        now,
      );

      addNotification(
        user.id,
        'Withdrawal Request Submitted',
        `Your ${amount} ${wallet.ticker} withdrawal (${reference}) is pending administrator & custody security confirmation.`,
        'withdrawal',
        reference,
        'Pending review',
      );
    });
  } catch (err) {
    if (err instanceof Error && err.message === 'INSUFFICIENT_REAL_BALANCE') {
      res.status(400).json({
        error: `Insufficient verified ${wallet.ticker} balance (requires ${totalDebit} ${wallet.ticker} including ${fee} ${wallet.ticker} network fee).`,
      });
      return;
    }
    throw err;
  }

  await sendAdminNotificationEmail({
    emailType: 'admin_withdrawal_alert',
    userId: user.id,
    subject: `CCI Withdrawal Request: ${amount} ${wallet.ticker} (${reference})`,
    headline: `New ${wallet.ticker} Withdrawal Request Submitted`,
    badgeLabel: 'WITHDRAWAL REQUEST',
    reference,
    submittedAt: now,
    details: [
      { label: 'CCI User ID', value: user.accountCode },
      { label: 'Customer Email', value: user.email },
      { label: 'Asset & Network', value: `${wallet.ticker} · ${wallet.network}` },
      { label: 'Requested Amount', value: `${amount} ${wallet.ticker}` },
      { label: 'Network Fee', value: `${fee} ${wallet.ticker}` },
      { label: 'Estimated USD Value', value: `$${usdValue.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` },
      { label: 'Destination Address', value: destinationAddress },
      ...(destinationTag ? [{ label: 'Destination Tag', value: destinationTag }] : []),
    ],
    baseUrl: getAppBaseUrl(req),
  }).catch(() => {});

  emitAdminEvent('admin_activity_update', {
    type: 'withdrawal_requested',
    accountCode: user.accountCode,
    reference,
  });

  res.status(201).json({
    ok: true,
    reference,
    status: 'pending_review',
    message:
      'Withdrawal request submitted and locked in pending review until custody confirmation.',
  });
});

// ================= ADMINISTRATOR ENDPOINTS =================

app.get('/api/admin/overview', requireAdmin, async (req: AuthedRequest, res: Response) => {
  const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
  const userRows = db
    .prepare(`SELECT * FROM users ORDER BY created_at DESC`)
    .all() as Array<Record<string, unknown>>;

  const market = await getLiveMarketQuotes();
  const priceMap = new Map(market.quotes.map((q) => [q.ticker, q.priceUsd]));
  const settings = getPlatformSettings();

  const users = userRows
    .filter((u) => {
      if (!search) return true;
      return (
        String(u.email).toLowerCase().includes(search) ||
        String(u.full_name).toLowerCase().includes(search) ||
        String(u.account_code).toLowerCase().includes(search)
      );
    })
    .map((u) => {
      const uid = String(u.id);
      const bals = db
        .prepare(`SELECT ticker, amount FROM real_balances WHERE user_id = ?`)
        .all(uid) as Array<{ ticker: string; amount: number }>;

      let realUsd = 0;
      const realBalances: Record<string, number> = {};
      for (const b of bals) {
        realBalances[b.ticker] = Number(b.amount);
        const price = priceMap.get(b.ticker as AssetTicker);
        if (price) realUsd += Number(b.amount) * price;
      }

      const acct = rowToUserAccount(u);
      const verifiedDepositUsd = getUserVerifiedCumulativeDepositUsd(uid);
      const tierSummary = computeTierSummary(
        uid,
        acct.unlockedTier,
        Number(realUsd.toFixed(2)),
        settings,
      );
      const metrics = getUserDirectoryMetrics(uid);

      const dirRow: AdminUserDirectoryRow = {
        ...acct,
        accountStatus: acct.accountStatus === 'suspended' ? 'suspended' : 'active',
        realBalances,
        realUsdEstimate: Number(realUsd.toFixed(2)),
        verifiedDepositUsd,
        currentTierLabel: tierSummary.currentTierLabel,
        eligibleTier: tierSummary.eligibleTier,
        ...metrics,
      };
      return dirRow;
    });

  const transactions = (
    db
      .prepare(`
        SELECT t.*, u.account_code AS user_account_code, u.email AS user_email, u.full_name AS user_name
        FROM real_transactions t
        JOIN users u ON u.id = t.user_id
        ORDER BY t.created_at DESC
        LIMIT 150
      `)
      .all() as Array<Record<string, unknown>>
  ).map(mapTransactionRow);

  const withdrawals = (
    db
      .prepare(`
        SELECT w.*, u.account_code AS user_account_code, u.email AS user_email, u.full_name AS user_name
        FROM withdrawal_requests w
        JOIN users u ON u.id = w.user_id
        ORDER BY w.created_at DESC
        LIMIT 100
      `)
      .all() as Array<Record<string, unknown>>
  ).map(mapWithdrawalRow);

  const investments = (
    db
      .prepare(`
        SELECT i.*, u.account_code AS user_account_code, u.email AS user_email, u.full_name AS user_name
        FROM investments i
        JOIN users u ON u.id = i.user_id
        ORDER BY i.created_at DESC
        LIMIT 150
      `)
      .all() as Array<Record<string, unknown>>
  ).map(mapInvestmentRow);

  const depositRequests = (
    db
      .prepare(`
        SELECT d.*, u.email AS user_email
        FROM deposit_requests d
        LEFT JOIN users u ON u.id = d.user_id
        ORDER BY d.updated_at DESC
        LIMIT 150
      `)
      .all() as Array<Record<string, unknown>>
  ).map(mapDepositRequestRow);

  const { devOrigin, sharedOrigin } = getKnownRuntimeOrigins(req);
  const emailInfo = getEmailProviderStatus();

  res.json({
    users,
    transactions,
    withdrawals,
    investments,
    depositRequests,
    tierApprovals: getAllTierApprovalsForAdmin(150),
    adminDepositNotifications: getAdminDepositNotifications(120),
    supportTickets: getAllSupportTicketsForAdmin(),
    wallets: getWallets(true),
    platformSettings: settings,
    auditLogs: getAdminAuditLogs(150),
    authOverview: {
      googleClientIdConfigured: isGoogleClientIdConfigured(),
      googleClientSecretConfigured: Boolean(process.env.GOOGLE_CLIENT_SECRET?.trim()),
      googleReady: isGoogleOAuthConfigured(),
      appleClientIdConfigured: isAppleOAuthConfigured(),
      appleTeamIdConfigured: Boolean(process.env.APPLE_TEAM_ID?.trim()),
      appleKeyIdConfigured: Boolean(process.env.APPLE_KEY_ID?.trim()),
      applePrivateKeyConfigured: Boolean(process.env.APPLE_PRIVATE_KEY?.trim()),
      appleDomainAssociationConfigured: Boolean(process.env.APPLE_DOMAIN_ASSOCIATION?.trim()),
      emailProvider: emailInfo.provider,
      mailFromConfigured: Boolean(emailInfo.mailFrom),
      mailFrom: emailInfo.mailFrom,
      emailProviderDiagnostic: emailInfo.diagnostic,
      resendWebhookConfigured: Boolean(process.env.RESEND_WEBHOOK_SECRET?.trim()),
      officialContactEmail: getOfficialContactEmail(),
      adminNotificationEmail: getAdminNotificationEmail(),
      designatedAdminLoginEmail: getDesignatedAdminEmail(),
      devOrigin,
      sharedOrigin,
      googleAuthorizedOrigins: Array.from(new Set([devOrigin, sharedOrigin, 'http://localhost:3002'])),
      googleAuthorizedRedirectUris: Array.from(
        new Set([
          `${devOrigin}/api/auth/google/callback`,
          `${sharedOrigin}/api/auth/google/callback`,
          'http://localhost:3002/api/auth/google/callback',
        ]),
      ),
      appleReturnUrls: Array.from(
        new Set([
          `${devOrigin}/api/auth/apple/callback`,
          `${sharedOrigin}/api/auth/apple/callback`,
        ]),
      ),
      emailDeliveries: getRecentEmailDeliveries(50),
    },
  });
});

app.get('/api/admin/activity-overview', requireAdmin, (req: AuthedRequest, res: Response) => {
  const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
  const overview: AdminActivityOverview = {
    unreadAlerts: getUnreadAdminActivityNotificationsCount(),
    registrations: getAdminRegistrationsOverview(200, search),
    recentLogins: getAdminLoginActivity({ limit: 80, search }),
    newDeviceLogins: getAdminLoginActivity({ limit: 40, search, onlyNewDevices: true }),
    activityNotifications: getAdminActivityNotifications({ limit: 80, search }),
    supportTickets: getAllSupportTicketsForAdmin(),
    emailDeliveries: getRecentEmailDeliveries(80),
    verificationEvents: getRecentVerificationEvents(80, search),
    emailProvider: getEmailProviderStatus().provider,
    adminNotificationEmail: getAdminNotificationEmail(),
  };
  res.json({ overview });
});

app.post('/api/admin/activity-notifications/read', requireAdmin, (req: AuthedRequest, res: Response) => {
  const admin = req.user!;
  const ids = Array.isArray(req.body?.ids)
    ? req.body.ids.filter((v: unknown): v is string => typeof v === 'string' && v.trim().length > 0)
    : undefined;
  markAdminActivityNotificationsRead(ids);
  addAuditLog(
    admin.id,
    admin.email,
    'ADMIN_ACTIVITY_NOTIFICATIONS_MARKED_READ',
    null,
    ids && ids.length > 0
      ? `Marked ${ids.length} activity notification(s) as read.`
      : 'Marked all Account Activity & Security notifications as read.',
    getClientIp(req),
  );
  res.json({ ok: true, unreadAlerts: getUnreadAdminActivityNotificationsCount() });
});

app.post('/api/admin/emails/verify', requireAdmin, async (_req: AuthedRequest, res: Response) => {
  const result = await verifyEmailTransportConnection();
  res.json(result);
});

app.post('/api/admin/emails/retry-pending', requireAdmin, async (req: AuthedRequest, res: Response) => {
  const admin = req.user!;
  const result = await retryAllPendingEmails();
  addAuditLog(
    admin.id,
    admin.email,
    'ADMIN_EMAIL_RETRY_PENDING',
    null,
    `Retried pending/queued emails: processed=${result.processed}, sent=${result.sent}${result.error ? ` (${result.error})` : ''}`,
    getClientIp(req),
  );
  res.json({ ok: !result.error, ...result });
});

app.post('/api/admin/emails/:id/retry', requireAdmin, async (req: AuthedRequest, res: Response) => {
  const admin = req.user!;
  const id = String(req.params.id || '');
  const outcome = await retryEmailDeliveryById(id);
  addAuditLog(
    admin.id,
    admin.email,
    'ADMIN_EMAIL_RETRY',
    null,
    `Retried email delivery ${id}: status=${outcome.status}${outcome.error ? ` (${outcome.error})` : ''}`,
    getClientIp(req),
  );
  res.json({ ok: true, ...outcome });
});

app.post('/api/admin/emails/:id/sync-status', requireAdmin, async (req: AuthedRequest, res: Response) => {
  const id = String(req.params.id || '');
  const outcome = await syncResendDeliveryStatus(id);
  res.json(outcome);
});

// Admin: Request verified change of administrator account login email
app.post('/api/admin/account-email/request', requireAdmin, async (req: AuthedRequest, res: Response) => {
  const admin = req.user!;
  const newEmail = sanitizeEmail(req.body?.newEmail);
  const currentPassword =
    typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
  const totpCode = typeof req.body?.totpCode === 'string' ? req.body.totpCode.trim() : '';
  const ip = getClientIp(req);

  if (!isValidEmail(newEmail)) {
    res.status(400).json({ error: 'Please enter a valid new administrator email address.' });
    return;
  }
  if (newEmail === LEGACY_REMOVED_ADMIN_EMAIL) {
    res.status(400).json({ error: 'The retired legacy email address cannot be restored as an admin login.' });
    return;
  }

  const adminRow = db
    .prepare(`SELECT * FROM users WHERE id = ? AND role = 'admin'`)
    .get(admin.id) as Record<string, unknown> | undefined;
  if (!adminRow) {
    res.status(404).json({ error: 'Administrator record not found.' });
    return;
  }

  const currentEmail = String(adminRow.email).trim().toLowerCase();
  if (newEmail === currentEmail) {
    res.status(400).json({ error: 'New administrator email matches your current active login email.' });
    return;
  }

  const envPasscode = process.env.ADMIN_PASSCODE?.trim();
  let passwordValid = false;
  if (envPasscode) {
    const a = Buffer.from(currentPassword);
    const b = Buffer.from(envPasscode);
    passwordValid = a.length === b.length && crypto.timingSafeEqual(a, b);
  } else if (adminRow.password_hash) {
    passwordValid = verifyPassword(currentPassword, String(adminRow.password_hash));
  }

  if (!passwordValid) {
    res.status(401).json({ error: 'Current administrator password is incorrect.' });
    return;
  }

  if (Number(adminRow.totp_enabled) === 1 && adminRow.totp_secret) {
    if (!totpCode || !verifyTotpCode(String(adminRow.totp_secret), totpCode)) {
      res.status(401).json({ error: 'Valid Two-Factor Authentication code is required.' });
      return;
    }
  }

  const collision = db
    .prepare(`SELECT id, account_code FROM users WHERE LOWER(email) = ? AND id != ?`)
    .get(newEmail, admin.id) as { id: string; account_code: string } | undefined;
  if (collision) {
    res.status(409).json({
      error: `Email ${newEmail} is already registered to another CCI account (${collision.account_code}).`,
    });
    return;
  }

  const requestId = crypto.randomUUID();
  const code = String(crypto.randomInt(100000, 999999));
  const now = new Date().toISOString();
  const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();

  runInTransaction(() => {
    db.prepare(`
      UPDATE admin_email_change_requests
      SET used = 1
      WHERE admin_user_id = ? AND used = 0
    `).run(admin.id);

    db.prepare(`
      INSERT INTO admin_email_change_requests (
        id, admin_user_id, new_email, code_hash, attempts, expires_at, used, created_at
      ) VALUES (?, ?, ?, ?, 0, ?, 0, ?)
    `).run(requestId, admin.id, newEmail, sha256Hex(code), expiresAt, now);

    addAuditLog(
      admin.id,
      currentEmail,
      'ADMIN_EMAIL_CHANGE_REQUESTED',
      admin.id,
      `Administrator requested verified login email update to ${newEmail}.`,
      ip,
      {
        targetAccountCode: admin.accountCode,
        beforeValue: currentEmail,
        afterValue: newEmail,
      },
    );
  });

  const emailInfo = getEmailProviderStatus();
  const outcome = await sendSecurityCodeEmail({
    userId: admin.id,
    recipientEmail: newEmail,
    accountCode: admin.accountCode,
    emailType: 'admin_email_change',
    code,
    baseUrl: getAppBaseUrl(req),
    contextLine: `Use this 6-digit verification code within 15 minutes to confirm changing your CCI administrator login email (${admin.accountCode}) to ${newEmail}.`,
  });

  res.json({
    ok: true,
    requestId,
    targetEmail: newEmail,
    emailConfigured: emailInfo.configured,
    emailDispatched: outcome.status === 'sent',
    deliveryStatus: outcome.status,
    deliveryError: outcome.error,
    message:
      outcome.status === 'sent'
        ? `Verification code sent to ${newEmail}. Enter the 6-digit code below to finalize the administrator email change.`
        : emailInfo.configured
          ? `Verification request recorded, but outbound email delivery returned status "${outcome.status}". Check Email Diagnostics below.`
          : 'Verification request recorded, but outbound email transport is not configured (set SMTP_URL / SMTP_HOST or RESEND_API_KEY in Secrets) so the verification email could not be sent yet.',
  });
});

// Admin: Confirm verified change of administrator account login email
app.post('/api/admin/account-email/confirm', requireAdmin, async (req: AuthedRequest, res: Response) => {
  const admin = req.user!;
  const requestId = typeof req.body?.requestId === 'string' ? req.body.requestId.trim() : '';
  const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
  const syncContactSettings = req.body?.syncContactSettings !== false;
  const ip = getClientIp(req);

  if (!requestId || !/^\d{6}$/.test(code)) {
    res.status(400).json({ error: 'Valid request ID and 6-digit verification code are required.' });
    return;
  }

  const reqRow = db
    .prepare(`
      SELECT * FROM admin_email_change_requests
      WHERE id = ? AND admin_user_id = ? AND used = 0
      LIMIT 1
    `)
    .get(requestId, admin.id) as Record<string, unknown> | undefined;

  if (!reqRow) {
    res.status(400).json({ error: 'Verification request not found or already completed.' });
    return;
  }

  const now = new Date().toISOString();
  if (String(reqRow.expires_at) <= now) {
    db.prepare(`UPDATE admin_email_change_requests SET used = 1 WHERE id = ?`).run(requestId);
    res.status(400).json({ error: 'Verification code has expired. Please start a new request.' });
    return;
  }

  const attempts = Number(reqRow.attempts || 0);
  if (attempts >= 5) {
    db.prepare(`UPDATE admin_email_change_requests SET used = 1 WHERE id = ?`).run(requestId);
    res.status(429).json({ error: 'Too many invalid verification attempts. Request cancelled.' });
    return;
  }

  if (sha256Hex(code) !== String(reqRow.code_hash)) {
    db.prepare(`UPDATE admin_email_change_requests SET attempts = attempts + 1 WHERE id = ?`).run(requestId);
    res.status(400).json({ error: 'Invalid verification code.' });
    return;
  }

  const newEmail = String(reqRow.new_email).trim().toLowerCase();
  const adminRow = db
    .prepare(`SELECT * FROM users WHERE id = ? AND role = 'admin'`)
    .get(admin.id) as Record<string, unknown> | undefined;
  if (!adminRow) {
    res.status(404).json({ error: 'Administrator record not found.' });
    return;
  }
  const oldEmail = String(adminRow.email).trim().toLowerCase();

  const collision = db
    .prepare(`SELECT id, account_code FROM users WHERE LOWER(email) = ? AND id != ?`)
    .get(newEmail, admin.id) as { id: string; account_code: string } | undefined;
  if (collision) {
    res.status(409).json({
      error: `Email ${newEmail} is already assigned to account ${collision.account_code}.`,
    });
    return;
  }

  runInTransaction(() => {
    db.prepare(`UPDATE admin_email_change_requests SET used = 1 WHERE id = ?`).run(requestId);
    db.prepare(`
      UPDATE users
      SET email = ?,
          email_verified = 1,
          google_sub = CASE WHEN LOWER(COALESCE(google_email, '')) = ? THEN NULL ELSE google_sub END,
          google_email = CASE WHEN LOWER(COALESCE(google_email, '')) = ? THEN NULL ELSE google_email END,
          apple_sub = CASE WHEN LOWER(COALESCE(apple_email, '')) = ? THEN NULL ELSE apple_sub END,
          apple_email = CASE WHEN LOWER(COALESCE(apple_email, '')) = ? THEN NULL ELSE apple_email END
      WHERE id = ?
    `).run(newEmail, oldEmail, oldEmail, oldEmail, oldEmail, admin.id);

    if (syncContactSettings) {
      db.prepare(`
        UPDATE platform_settings
        SET official_contact_email = ?,
            admin_notification_email = ?,
            updated_at = ?
        WHERE id = 'default'
      `).run(newEmail, newEmail, now);
    }

    addAuditLog(
      admin.id,
      newEmail,
      'ADMIN_EMAIL_CHANGE_VERIFIED',
      admin.id,
      `Verified administrator login email updated from ${oldEmail} to ${newEmail}.`,
      ip,
      {
        targetAccountCode: admin.accountCode,
        beforeValue: oldEmail,
        afterValue: newEmail,
      },
    );

    addNotification(
      admin.id,
      'Administrator Login Email Verified',
      `Your CCI administrator login email has been updated from ${oldEmail} to ${newEmail}.`,
      'security',
      admin.accountCode,
      'Email Verified',
    );
  });

  const updatedRow = db
    .prepare(`SELECT * FROM users WHERE id = ?`)
    .get(admin.id) as Record<string, unknown>;

  void sendAdminNotificationEmail({
    emailType: 'admin_security_alert',
    userId: admin.id,
    subject: `CCI Security Alert: Administrator Login Email Updated (${admin.accountCode})`,
    headline: 'Administrator Login Identity Changed',
    badgeLabel: 'ADMIN SECURITY',
    reference: admin.accountCode,
    details: [
      { label: 'Account ID', value: admin.accountCode },
      { label: 'Previous Email', value: oldEmail },
      { label: 'New Active Email', value: newEmail },
      { label: 'Contact & Alerts Synced', value: syncContactSettings ? 'Yes' : 'No' },
      { label: 'Source IP', value: ip },
    ],
    baseUrl: getAppBaseUrl(req),
  }).catch(() => {});

  res.json({
    ok: true,
    newEmail,
    user: rowToUserAccount(updatedRow),
    message: `Administrator login email verified and updated to ${newEmail}.`,
  });
});

// Admin: Configure Platform Tiers and Investment Terms
app.post('/api/admin/settings', requireAdmin, (req: AuthedRequest, res: Response) => {
  const admin = req.user!;
  const body = req.body || {};
  const ip = getClientIp(req);

  const tierQualificationMode =
    body.tierQualificationMode === 'current_qualifying_balance'
      ? 'current_qualifying_balance'
      : 'cumulative_deposits';
  const dailyRateMode = 'percent_0_02';
  const interestMethod = body.interestMethod === 'compound' ? 'compound' : 'simple';

  const t1 = Math.max(100, Number(body.tier1ThresholdUsd) || 5000);
  const t2 = Math.max(t1, Number(body.tier2ThresholdUsd) || 30000);
  const t3 = Math.max(t2, Number(body.tier3ThresholdUsd) || 50000);

  const minInv = Math.max(100, Number(body.minInvestmentUsd) || 1500);
  const maxInv = Math.max(minInv, Number(body.maxInvestmentUsd) || 20000);
  const minDur = Math.max(1, Math.min(6, Math.round(Number(body.minDurationMonths) || 1)));
  const maxDur = Math.max(minDur, Math.min(6, Math.round(Number(body.maxDurationMonths) || 6)));
  const feePct = Math.max(0, Math.min(50, Number(body.investmentFeePercent) || 0));
  const humanSupportAvailable =
    body.humanSupportAvailable === undefined ? 1 : body.humanSupportAvailable ? 1 : 0;

  const currentSettings = getPlatformSettings();
  const nextOfficialContactEmail =
    typeof body.officialContactEmail === 'string' && body.officialContactEmail.trim()
      ? sanitizeEmail(body.officialContactEmail)
      : currentSettings.officialContactEmail;
  const nextAdminNotificationEmail =
    typeof body.adminNotificationEmail === 'string' && body.adminNotificationEmail.trim()
      ? sanitizeEmail(body.adminNotificationEmail)
      : currentSettings.adminNotificationEmail;

  if (!isValidEmail(nextOfficialContactEmail) || !isValidEmail(nextAdminNotificationEmail)) {
    res.status(400).json({ error: 'Official contact and admin notification emails must be valid.' });
    return;
  }
  if (
    nextOfficialContactEmail === LEGACY_REMOVED_ADMIN_EMAIL ||
    nextAdminNotificationEmail === LEGACY_REMOVED_ADMIN_EMAIL
  ) {
    res.status(400).json({ error: 'The retired legacy email address cannot be configured for active platform use.' });
    return;
  }

  const now = new Date().toISOString();

  runInTransaction(() => {
    db.prepare(`
      UPDATE platform_settings SET
        tier_qualification_mode = ?,
        tier1_threshold_usd = ?,
        tier2_threshold_usd = ?,
        tier3_threshold_usd = ?,
        min_investment_usd = ?,
        max_investment_usd = ?,
        min_duration_months = ?,
        max_duration_months = ?,
        daily_rate_mode = ?,
        interest_method = ?,
        investment_fee_percent = ?,
        human_support_available = ?,
        official_contact_email = ?,
        admin_notification_email = ?,
        updated_at = ?
      WHERE id = 'default'
    `).run(
      tierQualificationMode,
      t1,
      t2,
      t3,
      minInv,
      maxInv,
      minDur,
      maxDur,
      dailyRateMode,
      interestMethod,
      feePct,
      humanSupportAvailable,
      nextOfficialContactEmail,
      nextAdminNotificationEmail,
      now,
    );

    addAuditLog(
      admin.id,
      admin.email,
      'ADMIN_PLATFORM_SETTINGS_UPDATED',
      null,
      `Updated platform rules: tierMode=${tierQualificationMode}, dailyRateMode=${dailyRateMode}, interestMethod=${interestMethod}, tiers=[${t1},${t2},${t3}], humanSupport=${Boolean(humanSupportAvailable)}, officialContactEmail=${nextOfficialContactEmail}, adminNotificationEmail=${nextAdminNotificationEmail}. Existing investments retain creation-time terms.`,
      ip,
    );
  });

  res.json({ ok: true, platformSettings: getPlatformSettings() });
});

// Admin: Manage Investment Status & Verifiable Realised Earnings
app.post('/api/admin/investments/:id/status', requireAdmin, (req: AuthedRequest, res: Response) => {
  const admin = req.user!;
  const id = String(req.params.id || '');
  const nextStatus = req.body?.status;
  const addRealisedUsd = Number(req.body?.addRealisedEarningsUsd || 0);
  const supportingSourceNote =
    typeof req.body?.supportingSourceNote === 'string'
      ? req.body.supportingSourceNote.trim()
      : '';
  const ip = getClientIp(req);

  if (!['Active', 'Matured', 'Cancelled'].includes(nextStatus)) {
    res.status(400).json({ error: 'Invalid target investment status (Active, Matured, or Cancelled).' });
    return;
  }

  const inv = db
    .prepare(`SELECT * FROM investments WHERE id = ?`)
    .get(id) as Record<string, unknown> | undefined;
  if (!inv) {
    res.status(404).json({ error: 'Investment record not found.' });
    return;
  }

  if (addRealisedUsd > 0 && supportingSourceNote.length < 6) {
    res.status(400).json({
      error:
        'A verifiable supporting revenue source reference is required before recording realised earnings.',
    });
    return;
  }

  const currentStatus = String(inv.status);
  if (currentStatus === 'Cancelled' || currentStatus === 'Matured') {
    res.status(400).json({ error: `Cannot modify an investment already marked ${currentStatus}.` });
    return;
  }

  const now = new Date().toISOString();
  const userId = String(inv.user_id);
  const ticker = String(inv.ticker);
  const assetAmount = Number(inv.asset_amount);
  const spotPrice = Number(inv.entry_spot_price_usd);

  runInTransaction(() => {
    if (nextStatus === 'Active') {
      if (!Boolean(inv.funding_verified)) {
        throw new Error('Investment principal has not been verified.');
      }
      db.prepare(`
        UPDATE investments SET status = 'Active', updated_at = ? WHERE id = ?
      `).run(now, id);
      db.prepare(`UPDATE real_transactions SET status = 'confirmed' WHERE reference = ?`).run(
        String(inv.reference),
      );
      addNotification(
        userId,
        'Investment Activated',
        `Your ${ticker} investment (${String(inv.reference)}) is now Active.`,
        'investment',
        String(inv.reference),
        'Active',
      );
    }

    if (nextStatus === 'Cancelled') {
      // Return locked principal back to verified real balance
      db.prepare(`UPDATE real_balances SET amount = amount + ? WHERE user_id = ? AND ticker = ?`).run(
        assetAmount,
        userId,
        ticker,
      );
      db.prepare(`
        UPDATE investments SET status = 'Cancelled', updated_at = ? WHERE id = ?
      `).run(now, id);
      db.prepare(`
        INSERT INTO real_transactions (
          id, reference, user_id, counterparty_user_id, tx_type,
          ticker, network, amount, usd_value_at_tx, fee, destination_address,
          tx_hash, confirmations, status, description, created_at
        ) VALUES (?, ?, ?, NULL, 'investment_release', ?, ?, ?, ?, 0, NULL, NULL, 0, 'completed', ?, ?)
      `).run(
        crypto.randomUUID(),
        generateReference('CCI-REL'),
        userId,
        ticker,
        String(inv.network),
        assetAmount,
        Number(inv.principal_usd),
        `Investment ${String(inv.reference)} cancelled — principal returned to verified balance`,
        now,
      );
      addNotification(
        userId,
        'Investment Cancelled & Principal Returned',
        `Investment ${String(inv.reference)} was cancelled and ${assetAmount} ${ticker} was returned to your available balance.`,
        'investment',
        String(inv.reference),
        'Cancelled',
      );
    }

    if (nextStatus === 'Matured') {
      // Release principal + any verified realised earnings (converted at entry spot or recorded asset amount)
      const earningsAsset = addRealisedUsd > 0 ? Number((addRealisedUsd / spotPrice).toFixed(8)) : 0;
      const totalReleaseAsset = assetAmount + earningsAsset;

      db.prepare(`UPDATE real_balances SET amount = amount + ? WHERE user_id = ? AND ticker = ?`).run(
        totalReleaseAsset,
        userId,
        ticker,
      );
      db.prepare(`
        UPDATE investments
        SET status = 'Matured',
            realised_earnings_usd = realised_earnings_usd + ?,
            supporting_source_note = COALESCE(?, supporting_source_note),
            updated_at = ?
        WHERE id = ?
      `).run(addRealisedUsd, supportingSourceNote || null, now, id);

      db.prepare(`
        INSERT INTO real_transactions (
          id, reference, user_id, counterparty_user_id, tx_type,
          ticker, network, amount, usd_value_at_tx, fee, destination_address,
          tx_hash, confirmations, status, description, created_at
        ) VALUES (?, ?, ?, NULL, 'investment_release', ?, ?, ?, ?, 0, NULL, NULL, 0, 'completed', ?, ?)
      `).run(
        crypto.randomUUID(),
        generateReference('CCI-MAT'),
        userId,
        ticker,
        String(inv.network),
        totalReleaseAsset,
        Number(inv.principal_usd) + addRealisedUsd,
        `Investment ${String(inv.reference)} matured — principal${addRealisedUsd > 0 ? ` + $${addRealisedUsd.toFixed(2)} verified earnings` : ''} released`,
        now,
      );
      addNotification(
        userId,
        'Investment Matured & Released',
        `Investment ${String(inv.reference)} matured. Released ${totalReleaseAsset} ${ticker}.`,
        'investment',
        String(inv.reference),
        'Matured',
      );
    }

    addAuditLog(
      admin.id,
      admin.email,
      `ADMIN_INVESTMENT_${nextStatus.toUpperCase()}`,
      userId,
      `Investment ${String(inv.reference)} transitioned to ${nextStatus}. Realised earnings recorded: $${addRealisedUsd.toFixed(2)}. ${supportingSourceNote}`,
      ip,
      {
        reference: String(inv.reference),
        reason: supportingSourceNote || `Status transition to ${nextStatus}`,
        beforeValue: currentStatus,
        afterValue: nextStatus,
      },
    );
  });

  res.json({ ok: true });
});

// Admin: Record Verifiable Genuine Mining Reward (requires activated level + verifiable revenue source)
app.post('/api/admin/mining-rewards', requireAdmin, disableMining, async (req: AuthedRequest, res: Response) => {
  const admin = req.user!;
  const targetUserId = typeof req.body?.userId === 'string' ? req.body.userId.trim() : '';
  const ticker = typeof req.body?.ticker === 'string' ? req.body.ticker.trim().toUpperCase() : '';
  const amountAsset = Number(req.body?.amountAsset);
  const revenueSource =
    typeof req.body?.revenueSource === 'string' ? req.body.revenueSource.trim() : '';
  const calculationNote =
    typeof req.body?.calculationNote === 'string' ? req.body.calculationNote.trim() : '';
  const txHash = typeof req.body?.txHash === 'string' && req.body.txHash.trim() ? req.body.txHash.trim() : null;
  const ip = getClientIp(req);

  if (!['BTC', 'ETH', 'SOL', 'XRP'].includes(ticker)) {
    res.status(400).json({ error: 'Only BTC, ETH, SOL, and XRP are supported.' });
    return;
  }
  if (!Number.isFinite(amountAsset) || amountAsset <= 0) {
    res.status(400).json({ error: 'Reward amount must be positive.' });
    return;
  }
  if (revenueSource.length < 6 || calculationNote.length < 6) {
    res.status(400).json({
      error:
        'Verifiable revenue source reference and calculation explanation are mandatory for genuine mining rewards.',
    });
    return;
  }

  const targetUser = db
    .prepare(`SELECT * FROM users WHERE id = ?`)
    .get(targetUserId) as Record<string, unknown> | undefined;
  if (!targetUser) {
    res.status(404).json({ error: 'Target user not found.' });
    return;
  }

  const targetAcct = rowToUserAccount(targetUser);
  const settings = getPlatformSettings();
  const mining = computeMiningSummary(targetUserId, targetAcct.activatedMiningLevel, settings);
  if (mining.currentLevel < 1) {
    res.status(400).json({
      error: `Target account (${targetAcct.accountCode}) has not been administrator-activated for Mining Level 1 ($${settings.miningLevel1ThresholdUsd} verified deposit threshold).`,
    });
    return;
  }

  const market = await getLiveMarketQuotes();
  const spotPrice = market.quotes.find((q) => q.ticker === ticker)?.priceUsd ?? 0;
  const amountUsd = Number((amountAsset * spotPrice).toFixed(2));
  const reference = generateReference('CCI-MNR');
  const now = new Date().toISOString();

  runInTransaction(() => {
    ensureUserRealBalanceRows(targetUserId);
    db.prepare(`UPDATE real_balances SET amount = amount + ? WHERE user_id = ? AND ticker = ?`).run(
      amountAsset,
      targetUserId,
      ticker,
    );

    db.prepare(`
      INSERT INTO mining_rewards (
        id, reference, user_id, level, ticker, amount_asset, amount_usd,
        revenue_source, calculation_note, tx_hash, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      crypto.randomUUID(),
      reference,
      targetUserId,
      mining.currentLevel,
      ticker,
      amountAsset,
      amountUsd,
      revenueSource,
      calculationNote,
      txHash,
      now,
    );

    db.prepare(`
      INSERT INTO real_transactions (
        id, reference, user_id, counterparty_user_id, tx_type,
        ticker, network, amount, usd_value_at_tx, fee, destination_address,
        tx_hash, confirmations, status, description, created_at
      ) VALUES (?, ?, ?, NULL, 'mining_reward', ?, NULL, ?, ?, 0, NULL, ?, 0, 'confirmed', ?, ?)
    `).run(
      crypto.randomUUID(),
      reference,
      targetUserId,
      ticker,
      amountAsset,
      amountUsd,
      txHash,
      `Verified Mining Level ${mining.currentLevel} reward — Source: ${revenueSource}`,
      now,
    );

    addAuditLog(
      admin.id,
      admin.email,
      'ADMIN_MINING_REWARD_RECORDED',
      targetUserId,
      `Recorded genuine mining reward ${amountAsset} ${ticker} ($${amountUsd.toFixed(2)}) for Level ${mining.currentLevel}. Source: ${revenueSource}`,
      ip,
    );

    addNotification(
      targetUserId,
      'Verified Mining Reward Credited',
      `Mining Level ${mining.currentLevel} reward of ${amountAsset} ${ticker} (${reference}) credited from verified source: ${revenueSource}.`,
      'mining',
      reference,
      'Credited',
    );
  });

  res.json({ ok: true, reference });
});

// Admin: Manage Wallet Configurations (USDT strictly blocked)
app.post('/api/admin/wallets', requireAdmin, (req: AuthedRequest, res: Response) => {
  const admin = req.user!;
  const ticker = typeof req.body?.ticker === 'string' ? req.body.ticker.trim().toUpperCase() : '';
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  const network = typeof req.body?.network === 'string' ? req.body.network.trim() : '';
  const address = typeof req.body?.address === 'string' ? req.body.address.trim() : '';
  const destinationTagRequired = Boolean(req.body?.destinationTagRequired);
  const destinationTag =
    typeof req.body?.destinationTag === 'string' && req.body.destinationTag.trim()
      ? req.body.destinationTag.trim()
      : null;
  const minConfirmations = Math.max(1, Number(req.body?.minConfirmations) || 1);
  const estimatedFee = Math.max(0, Number(req.body?.estimatedFee) || 0);
  const status =
    req.body?.status === 'active' || req.body?.status === 'testing' || req.body?.status === 'disabled'
      ? req.body.status
      : 'testing';
  const ip = getClientIp(req);

  if (!ticker || ticker.length < 2 || ticker.length > 10 || !/^[A-Z0-9]+$/.test(ticker)) {
    res.status(400).json({ error: 'Invalid ticker symbol.' });
    return;
  }
  if (ticker === 'USDT') {
    res.status(400).json({ error: 'USDT is prohibited in this wallet configuration.' });
    return;
  }
  if (!name || !network || !address) {
    res.status(400).json({ error: 'Asset name, network, and deposit address are required.' });
    return;
  }
  const addrCheck = validateCryptoAddress(ticker, address);
  if (!addrCheck.valid) {
    res.status(400).json({ error: addrCheck.reason });
    return;
  }

  const now = new Date().toISOString();
  const instructions = [
    `Send only ${name} (${ticker}) over ${network}.`,
    'Verify network compatibility before broadcasting.',
    `Deposits require ${minConfirmations} confirmations.`,
  ];

  db.prepare(`
    INSERT INTO wallets (
      ticker, name, network, address, destination_tag_required, destination_tag,
      destination_tag_note, min_confirmations, estimated_fee, deposit_instructions,
      status, address_validated, is_initial, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0, ?)
    ON CONFLICT(ticker) DO UPDATE SET
      name = excluded.name,
      network = excluded.network,
      address = excluded.address,
      destination_tag_required = excluded.destination_tag_required,
      destination_tag = excluded.destination_tag,
      min_confirmations = excluded.min_confirmations,
      estimated_fee = excluded.estimated_fee,
      status = excluded.status
  `).run(
    ticker,
    name,
    network,
    address,
    destinationTagRequired ? 1 : 0,
    destinationTag,
    destinationTagRequired
      ? `Destination tag/memo required: ${destinationTag || 'Verify tag before deposit'}`
      : 'No destination tag configured.',
    minConfirmations,
    estimatedFee,
    JSON.stringify(instructions),
    status,
    now,
  );

  addAuditLog(
    admin.id,
    admin.email,
    'ADMIN_WALLET_CONFIG_SAVED',
    null,
    `Configured wallet ${ticker} (${network}) with status '${status}'.`,
    ip,
  );

  res.json({ ok: true, wallets: getWallets(true) });
});

// Admin: Review Real Withdrawal Request
app.post('/api/admin/withdrawals/:id/review', requireAdmin, (req: AuthedRequest, res: Response) => {
  const admin = req.user!;
  const id = String(req.params.id || '');
  const decision =
    req.body?.decision === 'approve' ? 'approve' : req.body?.decision === 'reject' ? 'reject' : '';
  const txHash = typeof req.body?.txHash === 'string' ? req.body.txHash.trim() : null;
  const note = typeof req.body?.note === 'string' ? req.body.note.trim() : '';
  const ip = getClientIp(req);

  if (!decision) {
    res.status(400).json({ error: 'Specify decision: approve or reject.' });
    return;
  }

  const w = db
    .prepare(`SELECT * FROM withdrawal_requests WHERE id = ?`)
    .get(id) as Record<string, unknown> | undefined;
  if (!w) {
    res.status(404).json({ error: 'Withdrawal request not found.' });
    return;
  }
  if (String(w.status) !== 'pending_review') {
    res.status(400).json({ error: 'Withdrawal request has already been processed.' });
    return;
  }

  const now = new Date().toISOString();

  runInTransaction(() => {
    if (decision === 'reject') {
      const refundTotal = Number(w.amount) + Number(w.fee);
      db.prepare(`UPDATE real_balances SET amount = amount + ? WHERE user_id = ? AND ticker = ?`).run(
        refundTotal,
        String(w.user_id),
        String(w.ticker),
      );
      db.prepare(`
        UPDATE withdrawal_requests
        SET status = 'rejected', reviewed_by = ?, review_note = ?, updated_at = ?
        WHERE id = ?
      `).run(admin.email, note || 'Rejected by administrator', now, id);
      db.prepare(`UPDATE real_transactions SET status = 'rejected' WHERE reference = ?`).run(
        String(w.reference),
      );
      addNotification(
        String(w.user_id),
        'Withdrawal Rejected & Refunded',
        `Withdrawal ${String(w.reference)} was rejected and ${refundTotal} ${String(w.ticker)} was returned to your verified balance.`,
        'withdrawal',
        String(w.reference),
        'Rejected & Refunded',
      );
    } else {
      const nextStatus = txHash ? 'completed' : 'approved';
      const txLedgerStatus = txHash ? 'completed' : 'pending';
      db.prepare(`
        UPDATE withdrawal_requests
        SET status = ?, tx_hash = ?, reviewed_by = ?, review_note = ?, updated_at = ?
        WHERE id = ?
      `).run(nextStatus, txHash || null, admin.email, note || 'Approved by administrator', now, id);
      db.prepare(`UPDATE real_transactions SET status = ?, tx_hash = ? WHERE reference = ?`).run(
        txLedgerStatus,
        txHash || null,
        String(w.reference),
      );
      addNotification(
        String(w.user_id),
        txHash ? 'Withdrawal Completed' : 'Withdrawal Approved',
        txHash
          ? `Withdrawal ${String(w.reference)} broadcast with hash ${txHash}.`
          : `Withdrawal ${String(w.reference)} approved and awaiting custody broadcast.`,
        'withdrawal',
        String(w.reference),
        txHash ? 'Completed' : 'Approved',
      );
    }

    addAuditLog(
      admin.id,
      admin.email,
      `ADMIN_WITHDRAWAL_${decision.toUpperCase()}`,
      String(w.user_id),
      `Withdrawal ${String(w.reference)} (${String(w.amount)} ${String(w.ticker)}) ${decision}ed. ${note}`,
      ip,
    );
  });

  emitUserEvent(String(w.user_id), 'dashboard_refresh', {
    source: 'withdrawal_reviewed',
    reference: String(w.reference),
  });
  emitAdminEvent('admin_activity_update', {
    type: 'withdrawal_reviewed',
    reference: String(w.reference),
  });

  res.json({ ok: true });
});

// ================= ISOLATED ADMIN-ONLY DEMO ACCOUNT ROUTES =================
// Never accessible to regular users; never touches real_balances or real_transactions
app.get('/api/admin/demo', requireAdmin, (req: AuthedRequest, res: Response) => {
  const state = getAdminDemoState(req.user!.id);
  res.json({
    label: 'ADMIN DEMO FUNDS — SIMULATED — NO REAL VALUE',
    ...state,
  });
});

app.post('/api/admin/demo/test', requireAdmin, async (req: AuthedRequest, res: Response) => {
  const admin = req.user!;
  const category = req.body?.category;
  const ticker = typeof req.body?.ticker === 'string' ? req.body.ticker.trim().toUpperCase() : 'BTC';
  const amountUsd = Number(req.body?.amountUsd);
  const destinationAddress =
    typeof req.body?.destinationAddress === 'string' ? req.body.destinationAddress.trim() : null;
  const durationMonths = Number(req.body?.durationMonths || 1);
  const ip = getClientIp(req);

  if (category === 'demo_mining') {
    res.status(410).json({ error: 'Mining has been disabled.' });
    return;
  }
  if (
    !['demo_deposit', 'demo_investment', 'demo_external_transfer'].includes(category)
  ) {
    res.status(400).json({ error: 'Invalid admin demo test category.' });
    return;
  }

  if (!['BTC', 'ETH', 'SOL', 'XRP'].includes(ticker)) {
    res.status(400).json({ error: 'Only BTC, ETH, SOL, and XRP are supported.' });
    return;
  }

  if (!Number.isFinite(amountUsd) || amountUsd <= 0) {
    res.status(400).json({ error: 'Simulation amount must be positive.' });
    return;
  }

  const wallet = getWallets(false).find((w) => w.ticker === ticker);
  if (!wallet) {
    res.status(400).json({ error: 'Wallet not found.' });
    return;
  }

  if (category === 'demo_external_transfer') {
    if (!destinationAddress) {
      res.status(400).json({ error: 'Destination address is required for external workflow test.' });
      return;
    }
    const check = validateCryptoAddress(ticker, destinationAddress);
    if (!check.valid) {
      res.status(400).json({ error: check.reason });
      return;
    }
  }

  const market = await getLiveMarketQuotes();
  const spotPrice = market.quotes.find((q) => q.ticker === ticker)?.priceUsd ?? null;
  const assetAmount = spotPrice ? Number((amountUsd / spotPrice).toFixed(8)) : null;
  const settings = getPlatformSettings();
  const reference = generateReference('CCI-ADM-DEMO');
  const now = new Date().toISOString();

  let description = '';
  let balanceDelta = 0;

  if (category === 'demo_deposit') {
    balanceDelta = amountUsd;
    description = `ADMIN DEMO FUNDS — SIMULATED — NO REAL VALUE: Simulated ${ticker} deposit test (+$${amountUsd.toFixed(2)})`;
  } else if (category === 'demo_investment') {
    const proj = calculateInvestmentProjection({
      principalUsd: amountUsd,
      durationMonths: Math.max(1, Math.min(6, durationMonths)),
      dailyRateMode: settings.dailyRateMode,
      interestMethod: settings.interestMethod,
      feePercent: settings.investmentFeePercent,
    });
    balanceDelta = -amountUsd;
    description = `ADMIN DEMO FUNDS — SIMULATED — NO REAL VALUE: Simulated ${durationMonths}mo ${ticker} investment projection test ($${amountUsd.toFixed(2)} -> Est. $${proj.estimatedTotalUsd.toFixed(2)} at ${settings.dailyRateMode})`;
  } else if (category === 'demo_external_transfer') {
    balanceDelta = -amountUsd;
    description = `ADMIN DEMO FUNDS — SIMULATED — NO REAL VALUE: Simulated external transfer workflow to ${destinationAddress} (no crypto broadcast, no fake tx hash)`;
  }

  try {
    runInTransaction(() => {
      const acct = db
        .prepare(`SELECT demo_usd_balance FROM admin_demo_accounts WHERE user_id = ?`)
        .get(admin.id) as { demo_usd_balance: number };

      if (Number(acct.demo_usd_balance) + balanceDelta < 0) {
        throw new Error('INSUFFICIENT_ADMIN_DEMO_FUNDS');
      }

      if (balanceDelta !== 0) {
        db.prepare(
          `UPDATE admin_demo_accounts SET demo_usd_balance = demo_usd_balance + ?, updated_at = ? WHERE user_id = ?`,
        ).run(balanceDelta, now, admin.id);
      }

      db.prepare(`
        INSERT INTO admin_demo_transactions (
          id, reference, admin_user_id, category, ticker, network,
          amount_usd, asset_amount, destination_address, description, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        crypto.randomUUID(),
        reference,
        admin.id,
        category,
        ticker,
        wallet.network,
        amountUsd,
        assetAmount,
        destinationAddress,
        description,
        now,
      );

      addAuditLog(
        admin.id,
        admin.email,
        'ADMIN_DEMO_SANDBOX_ACTION',
        null,
        `${category} (${reference}) executed in isolated Admin Demo Account. Zero impact on real user ledgers.`,
        ip,
      );
    });
  } catch (err) {
    if (err instanceof Error && err.message === 'INSUFFICIENT_ADMIN_DEMO_FUNDS') {
      res.status(400).json({ error: 'Insufficient ADMIN DEMO FUNDS balance for this test.' });
      return;
    }
    throw err;
  }

  res.json({
    ok: true,
    reference,
    label: 'ADMIN DEMO FUNDS — SIMULATED — NO REAL VALUE',
    description,
  });
});

// ================= ADMIN DEPOSIT SCAN, ATTRIBUTION & CREDITING =================
app.post('/api/admin/deposits/scan', requireAdmin, async (_req: AuthedRequest, res: Response) => {
  const wallets = getWallets(false);
  const market = await getLiveMarketQuotes();
  const priceMap = new Map(market.quotes.map((q) => [q.ticker, q.priceUsd]));
  const now = new Date().toISOString();

  let newlyDetected = 0;
  let updatedCount = 0;

  for (const w of wallets) {
    const inbound = await scanRecentVaultDeposits(w.ticker, w.network, w.address, w.minConfirmations);
    const unitPrice = priceMap.get(w.ticker as AssetTicker) ?? null;

    for (const tx of inbound) {
      const estUsd =
        unitPrice !== null ? Number((tx.amount * unitPrice).toFixed(2)) : null;
      const existingReq = db
        .prepare(`SELECT * FROM deposit_requests WHERE LOWER(tx_hash) = LOWER(?) AND ticker = ?`)
        .get(tx.txHash, w.ticker) as Record<string, unknown> | undefined;

      if (!existingReq) {
        const reqId = crypto.randomUUID();
        const ref = generateReference('CCI-SCAN');
        const status: DepositVerificationStatus = tx.confirmed
          ? 'Deposit confirmed'
          : 'Deposit awaiting confirmation';

        db.prepare(`
          INSERT INTO deposit_requests (
            id, reference, user_id, user_account_code, ticker, network, destination_address,
            intended_amount, verified_amount, estimated_usd_value, conversion_rate_usd, valuation_timestamp,
            intended_tier, intended_mining_level, tx_hash, confirmations, required_confirmations,
            verification_status, attribution_status, review_note, detected_at, credited_at, created_at, updated_at
          ) VALUES (?, ?, NULL, NULL, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?, ?, ?, 'unmatched', ?, ?, NULL, ?, ?)
        `).run(
          reqId,
          ref,
          w.ticker,
          w.network,
          w.address,
          tx.amount,
          tx.amount,
          estUsd,
          unitPrice,
          unitPrice ? now : null,
          tx.txHash,
          tx.confirmations,
          w.minConfirmations,
          status,
          'Detected at official vault address via blockchain scan; queued for administrator attribution before crediting.',
          tx.detectedAt,
          now,
          now,
        );

        createAdminDepositNotification({
          depositRequestId: reqId,
          reference: ref,
          userId: null,
          userAccountCode: null,
          ticker: w.ticker,
          network: w.network,
          amount: tx.amount,
          estimatedUsdValue: estUsd,
          destinationAddress: w.address,
          txHash: tx.txHash,
          detectedAt: tx.detectedAt,
          confirmationStatus: `${tx.confirmations}/${w.minConfirmations} confirmations`,
          selectedTier: 0,
          selectedMiningLevel: 0,
          verificationStatus: status,
        });
        newlyDetected += 1;
      } else if (
        String(existingReq.verification_status) === 'Deposit awaiting confirmation' &&
        tx.confirmed
      ) {
        db.prepare(`
          UPDATE deposit_requests
          SET confirmations = ?, verification_status = 'Deposit confirmed', updated_at = ?
          WHERE id = ?
        `).run(tx.confirmations, now, String(existingReq.id));

        createAdminDepositNotification({
          depositRequestId: String(existingReq.id),
          reference: String(existingReq.reference),
          userId: existingReq.user_id ? String(existingReq.user_id) : null,
          userAccountCode: existingReq.user_account_code
            ? String(existingReq.user_account_code)
            : null,
          ticker: w.ticker,
          network: w.network,
          amount: tx.amount,
          estimatedUsdValue: estUsd,
          destinationAddress: w.address,
          txHash: tx.txHash,
          detectedAt: String(existingReq.detected_at),
          confirmationStatus: `${tx.confirmations}/${w.minConfirmations} confirmations (Confirmed)`,
          selectedTier: Number(existingReq.intended_tier || 0),
          selectedMiningLevel: Number(existingReq.intended_mining_level || 0),
          verificationStatus: 'Deposit confirmed',
        });
        updatedCount += 1;
      }
    }
  }

  res.json({ ok: true, newlyDetected, updatedCount });
});

app.post(
  '/api/admin/deposits/:id/credit',
  requireAdmin,
  async (req: AuthedRequest, res: Response) => {
    const admin = req.user!;
    const id = String(req.params.id || '');
    const targetIdentifier =
      typeof req.body?.targetUserIdentifier === 'string'
        ? req.body.targetUserIdentifier.trim()
        : '';
    const reason =
      typeof req.body?.reason === 'string' && req.body.reason.trim()
        ? req.body.reason.trim()
        : 'Administrator verified blockchain attribution and credited deposit';
    const ip = getClientIp(req);

    const depReq = db
      .prepare(`SELECT * FROM deposit_requests WHERE id = ?`)
      .get(id) as Record<string, unknown> | undefined;

    if (!depReq) {
      res.status(404).json({ error: 'Deposit request record not found.' });
      return;
    }
    if (String(depReq.verification_status) === 'Deposit credited') {
      res.status(409).json({ error: 'This deposit has already been credited.' });
      return;
    }

    const txHash = depReq.tx_hash ? String(depReq.tx_hash).trim() : '';
    if (!txHash) {
      res.status(400).json({
        error: 'Cannot credit a deposit record without a verified blockchain transaction hash.',
      });
      return;
    }

    const lookupValue = targetIdentifier || (depReq.user_id ? String(depReq.user_id) : '');
    if (!lookupValue) {
      res.status(400).json({ error: 'Please specify the CCI User ID or email to attribute this deposit.' });
      return;
    }

    const targetRow = db
      .prepare(
        `SELECT * FROM users WHERE id = ? OR UPPER(account_code) = UPPER(?) OR LOWER(email) = LOWER(?)`,
      )
      .get(lookupValue, lookupValue, lookupValue) as Record<string, unknown> | undefined;
    if (!targetRow) {
      res.status(404).json({ error: `Target CCI account "${lookupValue}" not found.` });
      return;
    }
    const targetUser = rowToUserAccount(targetRow);
    const ticker = String(depReq.ticker);
    const wallet = getWallets(true).find((w) => w.ticker === ticker);
    if (!wallet) {
      res.status(400).json({ error: 'Configured vault wallet not found.' });
      return;
    }

    const dup = db
      .prepare(`SELECT user_id FROM verified_deposit_hashes WHERE tx_hash = ? AND network = ?`)
      .get(txHash.toLowerCase(), wallet.network);
    if (dup) {
      res.status(409).json({ error: 'This blockchain tx hash has already been credited.' });
      return;
    }

    // Re-verify directly against public blockchain before crediting
    const onChain = await verifyBlockchainDeposit(
      wallet.ticker,
      wallet.network,
      wallet.address,
      txHash,
      wallet.minConfirmations,
    );
    if (!onChain.verified || onChain.amount <= 0) {
      res.status(400).json({
        error: `On-chain verification failed before crediting: ${onChain.message}`,
      });
      return;
    }

    const market = await getLiveMarketQuotes();
    const unitPrice = market.quotes.find((q) => q.ticker === wallet.ticker)?.priceUsd ?? 0;
    const valuationTs = new Date().toISOString();
    const usdValue = Number((onChain.amount * unitPrice).toFixed(2));
    const reference = String(depReq.reference);
    const now = valuationTs;

    runInTransaction(() => {
      const prevBal = db
        .prepare(`SELECT amount FROM real_balances WHERE user_id = ? AND ticker = ?`)
        .get(targetUser.id, ticker) as { amount: number } | undefined;
      const beforeAmt = Number(prevBal?.amount ?? 0);
      const afterAmt = beforeAmt + onChain.amount;

      db.prepare(`
        INSERT INTO verified_deposit_hashes (tx_hash, network, user_id, created_at)
        VALUES (?, ?, ?, ?)
      `).run(txHash.toLowerCase(), wallet.network, targetUser.id, now);

      ensureUserRealBalanceRows(targetUser.id);
      db.prepare(`UPDATE real_balances SET amount = amount + ? WHERE user_id = ? AND ticker = ?`).run(
        onChain.amount,
        targetUser.id,
        ticker,
      );

      db.prepare(`DELETE FROM real_transactions WHERE tx_hash = ? AND status = 'verifying'`).run(
        txHash,
      );

      db.prepare(`
        INSERT INTO real_transactions (
          id, reference, user_id, counterparty_user_id, tx_type,
          ticker, network, amount, usd_value_at_tx, conversion_rate_usd, valuation_timestamp,
          fee, destination_address, tx_hash, confirmations, status, description, created_at
        ) VALUES (?, ?, ?, NULL, 'deposit', ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, 'confirmed', ?, ?)
      `).run(
        crypto.randomUUID(),
        reference,
        targetUser.id,
        wallet.ticker,
        wallet.network,
        onChain.amount,
        usdValue,
        unitPrice || null,
        valuationTs,
        wallet.address,
        txHash,
        onChain.confirmations,
        `Admin-verified ${wallet.ticker} deposit (${onChain.confirmations} confirmations)`,
        now,
      );

      db.prepare(`
        UPDATE deposit_requests
        SET user_id = ?, user_account_code = ?, verified_amount = ?, estimated_usd_value = ?,
            conversion_rate_usd = ?, valuation_timestamp = ?, confirmations = ?,
            verification_status = 'Deposit credited', attribution_status = 'matched',
            review_note = ?, credited_at = ?, updated_at = ?
        WHERE id = ?
      `).run(
        targetUser.id,
        targetUser.accountCode,
        onChain.amount,
        usdValue,
        unitPrice || null,
        valuationTs,
        onChain.confirmations,
        reason,
        now,
        now,
        id,
      );

      addNotification(
        targetUser.id,
        `${wallet.ticker} Deposit Credited`,
        `Your ${onChain.amount} ${wallet.ticker} ($${usdValue.toFixed(2)}) deposit has been verified and credited. Reference: ${reference}.`,
        'deposit',
        reference,
        'Deposit credited',
      );

      createAdminDepositNotification({
        depositRequestId: id,
        reference,
        userId: targetUser.id,
        userAccountCode: targetUser.accountCode,
        ticker: wallet.ticker,
        network: wallet.network,
        amount: onChain.amount,
        estimatedUsdValue: usdValue,
        destinationAddress: wallet.address,
        txHash,
        detectedAt: String(depReq.detected_at),
        confirmationStatus: `${onChain.confirmations} confirmations (Credited)`,
        selectedTier: Number(depReq.intended_tier || 0),
        selectedMiningLevel: Number(depReq.intended_mining_level || 0),
        verificationStatus: 'Deposit credited',
      });

      addAuditLog(
        admin.id,
        admin.email,
        'ADMIN_DEPOSIT_ATTRIBUTED_AND_CREDITED',
        targetUser.id,
        `Attributed and credited ${onChain.amount} ${ticker} ($${usdValue.toFixed(2)}) to ${targetUser.accountCode} via ${txHash}`,
        ip,
        {
          targetAccountCode: targetUser.accountCode,
          reference,
          reason,
          beforeValue: `${beforeAmt} ${ticker}`,
          afterValue: `${afterAmt} ${ticker}`,
        },
      );
    });

    emitUserEvent(targetUser.id, 'dashboard_refresh', {
      source: 'admin_deposit_credit',
      reference,
    });
    emitAdminEvent('admin_activity_update', {
      type: 'admin_deposit_credit',
      accountCode: targetUser.accountCode,
      reference,
    });

    res.json({ ok: true, reference, accountCode: targetUser.accountCode });
  },
);

app.post('/api/admin/deposits/:id/reject', requireAdmin, (req: AuthedRequest, res: Response) => {
  const admin = req.user!;
  const id = String(req.params.id || '');
  const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
  const ip = getClientIp(req);

  if (reason.length < 6) {
    res.status(400).json({ error: 'A review reason (minimum 6 characters) is required.' });
    return;
  }

  const depReq = db
    .prepare(`SELECT * FROM deposit_requests WHERE id = ?`)
    .get(id) as Record<string, unknown> | undefined;
  if (!depReq) {
    res.status(404).json({ error: 'Deposit record not found.' });
    return;
  }
  if (String(depReq.verification_status) === 'Deposit credited') {
    res.status(400).json({ error: 'Already credited deposits cannot be rejected.' });
    return;
  }

  const now = new Date().toISOString();
  const prevStatus = String(depReq.verification_status);
  const nextStatus: DepositVerificationStatus = 'Deposit rejected or requiring investigation';

  runInTransaction(() => {
    db.prepare(`
      UPDATE deposit_requests
      SET verification_status = ?, review_note = ?, updated_at = ?
      WHERE id = ?
    `).run(nextStatus, reason, now, id);

    if (depReq.user_id) {
      addNotification(
        String(depReq.user_id),
        'Deposit Requiring Investigation',
        `Deposit ${String(depReq.reference)} (${String(depReq.ticker)}) was flagged for investigation: ${reason}`,
        'deposit',
        String(depReq.reference),
        nextStatus,
      );
    }

    createAdminDepositNotification({
      depositRequestId: id,
      reference: String(depReq.reference),
      userId: depReq.user_id ? String(depReq.user_id) : null,
      userAccountCode: depReq.user_account_code ? String(depReq.user_account_code) : null,
      ticker: String(depReq.ticker),
      network: String(depReq.network),
      amount: Number(depReq.verified_amount || depReq.intended_amount || 0),
      estimatedUsdValue:
        depReq.estimated_usd_value !== null ? Number(depReq.estimated_usd_value) : null,
      destinationAddress: String(depReq.destination_address),
      txHash: depReq.tx_hash ? String(depReq.tx_hash) : null,
      detectedAt: String(depReq.detected_at),
      confirmationStatus: 'Flagged by Administrator',
      selectedTier: Number(depReq.intended_tier || 0),
      selectedMiningLevel: Number(depReq.intended_mining_level || 0),
      verificationStatus: nextStatus,
    });

    addAuditLog(
      admin.id,
      admin.email,
      'ADMIN_DEPOSIT_REJECTED_OR_FLAGGED',
      depReq.user_id ? String(depReq.user_id) : null,
      `Deposit ${String(depReq.reference)} marked "${nextStatus}": ${reason}`,
      ip,
      {
        targetAccountCode: depReq.user_account_code ? String(depReq.user_account_code) : null,
        reference: String(depReq.reference),
        reason,
        beforeValue: prevStatus,
        afterValue: nextStatus,
      },
    );
  });

  res.json({ ok: true });
});

app.post('/api/admin/notifications/read-all', requireAdmin, (_req: AuthedRequest, res: Response) => {
  db.prepare(`UPDATE admin_deposit_notifications SET is_read = 1`).run();
  res.json({ ok: true });
});

// ================= ADMIN USER ACCOUNT MANAGEMENT (EXACT ID LOOKUP, TIERS, MINING, AUDITED ADJUSTMENT) =================
app.get('/api/admin/users/:identifier/dossier', requireAdmin, async (req: AuthedRequest, res: Response) => {
  const identifier = decodeURIComponent(String(req.params.identifier || '')).trim();
  if (!identifier) {
    res.status(400).json({ error: 'CCI User ID, email, or record ID is required.' });
    return;
  }

  const row = db
    .prepare(
      `SELECT * FROM users WHERE UPPER(account_code) = UPPER(?) OR LOWER(email) = LOWER(?) OR id = ?`,
    )
    .get(identifier, identifier, identifier) as Record<string, unknown> | undefined;

  if (!row) {
    res.status(404).json({ error: `No CCI account matches "${identifier}".` });
    return;
  }

  const user = rowToUserAccount(row);
  ensureUserRealBalanceRows(user.id);
  const market = await getLiveMarketQuotes();
  const priceMap = new Map(market.quotes.map((q) => [q.ticker, q.priceUsd]));
  const settings = getPlatformSettings();

  const bals = db
    .prepare(`SELECT ticker, amount FROM real_balances WHERE user_id = ?`)
    .all(user.id) as Array<{ ticker: string; amount: number }>;

  let realUsd = 0;
  const realBalances: Record<string, number> = {};
  for (const b of bals) {
    realBalances[b.ticker] = Number(b.amount);
    const p = priceMap.get(b.ticker as AssetTicker);
    if (p) realUsd += Number(b.amount) * p;
  }
  const realUsdEstimate = Number(realUsd.toFixed(2));
  const verifiedDepositUsd = getUserVerifiedCumulativeDepositUsd(user.id);

  const auditRows = db
    .prepare(`SELECT * FROM audit_logs WHERE target_user_id = ? ORDER BY created_at DESC LIMIT 80`)
    .all(user.id) as Array<Record<string, unknown>>;

  const tierSummary = computeTierSummary(user.id, user.unlockedTier, realUsdEstimate, settings);

  const dossier: AdminUserDossier = {
    user,
    realBalances,
    realUsdEstimate,
    verifiedDepositUsd,
    tierSummary,
    tierApprovals: tierSummary.approvalHistory,
    depositRequests: getUserDepositRequests(user.id),
    transactions: getUserTransactions(user.id, 100),
    withdrawals: getUserWithdrawals(user.id),
    investments: getUserInvestments(user.id),
    supportTickets: getSupportTicketsForUser(user.id),
    auditLogs: auditRows.map(mapAuditRow),
    loginHistory: getUserLoginHistory(user.id, 40),
    knownDevices: getUserKnownDevices(user.id),
    activityNotifications: getAdminActivityNotifications({ limit: 40, userId: user.id }),
    depositAlerts: getAdminDepositNotificationsForUser(user.id, 40),
  };

  res.json({ dossier });
});

async function executeAdminTierDecision(params: {
  admin: UserAccount;
  targetUser: UserAccount;
  tier: 0 | 1 | 2 | 3;
  decision: 'approve' | 'reject';
  reason: string;
  isCorrection: boolean;
  evidenceReference: string;
  requestId?: string | null;
  ip: string;
}): Promise<{
  statusCode: number;
  error?: string;
  reference?: string;
  approvedTier?: 0 | 1 | 2 | 3;
  tierReferenceAmountUsd?: number;
}> {
  const {
    admin,
    targetUser,
    tier,
    decision,
    reason,
    isCorrection,
    evidenceReference,
    requestId,
    ip,
  } = params;

  if (![0, 1, 2, 3].includes(tier)) {
    return { statusCode: 400, error: 'Account tier must be 0, 1, 2, or 3.' };
  }
  if (reason.length < 6) {
    return {
      statusCode: 400,
      error: 'A clear reason (min 6 characters) is required for audit logs.',
    };
  }
  if (isCorrection && evidenceReference.length < 4) {
    return {
      statusCode: 400,
      error: 'Supporting evidence reference is required for tier corrections.',
    };
  }
  if (decision === 'reject' && tier === 0) {
    return { statusCode: 400, error: 'Cannot reject Tier 0.' };
  }

  if (decision === 'approve' && !isCorrection && targetUser.unlockedTier === tier) {
    return {
      statusCode: 409,
      error: `Account ${targetUser.accountCode} already has Tier ${tier} approved and unlocked. Duplicate approval blocked.`,
    };
  }

  const settings = getPlatformSettings();
  const market = await getLiveMarketQuotes();
  const priceMap = new Map(market.quotes.map((q) => [q.ticker, q.priceUsd]));
  const bals = db
    .prepare(`SELECT ticker, amount FROM real_balances WHERE user_id = ?`)
    .all(targetUser.id) as Array<{ ticker: string; amount: number }>;
  let realUsd = 0;
  for (const b of bals) {
    const p = priceMap.get(b.ticker as AssetTicker);
    if (p) realUsd += Number(b.amount) * p;
  }

  const tierSummary = computeTierSummary(
    targetUser.id,
    targetUser.unlockedTier,
    Number(realUsd.toFixed(2)),
    settings,
  );

  if (decision === 'approve' && !isCorrection && tier > 0) {
    const card = tierSummary.tiers.find((t) => t.tierNumber === tier);
    if (!card || !card.eligible) {
      return {
        statusCode: 400,
        error: `Account ${targetUser.accountCode} has $${tierSummary.qualifyingUsdTotal.toFixed(2)} in qualifying verified deposits, which has not met the $${card?.requiredDepositUsd.toLocaleString('en-US')} Tier ${tier} threshold.`,
      };
    }
  }

  const verifiedRefs = getUserVerifiedDepositReferences(targetUser.id);
  const depositRefs = Array.from(
    new Set(evidenceReference ? [...verifiedRefs, evidenceReference] : verifiedRefs),
  );

  const prevTier = targetUser.unlockedTier;
  const now = new Date().toISOString();
  const tierReferenceAmountUsd = getTierReferenceAmountUsd(tier, settings);
  const existingRequest = requestId
    ? (db
        .prepare(`SELECT * FROM tier_approvals WHERE id = ? AND user_id = ?`)
        .get(requestId, targetUser.id) as Record<string, unknown> | undefined)
    : (db
        .prepare(
          `SELECT * FROM tier_approvals WHERE user_id = ? AND status = 'pending_review' AND requested_tier = ? ORDER BY created_at DESC LIMIT 1`,
        )
        .get(targetUser.id, tier) as Record<string, unknown> | undefined);

  if (requestId && !existingRequest) {
    return { statusCode: 404, error: 'Tier approval request not found for this account.' };
  }
  if (existingRequest && String(existingRequest.status) !== 'pending_review') {
    return {
      statusCode: 409,
      error: `Tier request ${String(existingRequest.reference)} has already been ${String(existingRequest.status)}. Duplicate processing prevented.`,
    };
  }

  const ref = existingRequest
    ? String(existingRequest.reference)
    : evidenceReference || generateReference('CCI-TIER');

  runInTransaction(() => {
    if (decision === 'approve') {
      // Strictly updates unlocked_tier ONLY — never touches real_balances or spendable funds.
      db.prepare(`UPDATE users SET unlocked_tier = ? WHERE id = ?`).run(tier, targetUser.id);

      if (existingRequest) {
        db.prepare(`
          UPDATE tier_approvals
          SET previous_tier = ?, approved_tier = ?, tier_reference_amount_usd = ?,
              status = 'approved', admin_user_id = ?, admin_email = ?,
              deposit_verification_refs = ?, decision_reason = ?, approved_at = ?, updated_at = ?
          WHERE id = ?
        `).run(
          prevTier,
          tier,
          tierReferenceAmountUsd,
          admin.id,
          admin.email,
          JSON.stringify(depositRefs),
          reason,
          now,
          now,
          String(existingRequest.id),
        );
      } else {
        db.prepare(`
          INSERT INTO tier_approvals (
            id, reference, user_id, user_account_code, previous_tier, requested_tier, approved_tier,
            tier_reference_amount_usd, status, admin_user_id, admin_email, deposit_verification_refs,
            decision_reason, approved_at, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'approved', ?, ?, ?, ?, ?, ?, ?)
        `).run(
          crypto.randomUUID(),
          ref,
          targetUser.id,
          targetUser.accountCode,
          prevTier,
          tier,
          tier,
          tierReferenceAmountUsd,
          admin.id,
          admin.email,
          JSON.stringify(depositRefs),
          reason,
          now,
          now,
          now,
        );
      }

      // Close any other superseded pending requests cleanly so queue stays accurate
      db.prepare(`
        UPDATE tier_approvals
        SET status = 'approved', approved_tier = ?, tier_reference_amount_usd = ?,
            admin_user_id = ?, admin_email = ?, deposit_verification_refs = ?,
            decision_reason = ?, approved_at = ?, updated_at = ?
        WHERE user_id = ? AND status = 'pending_review' AND requested_tier <= ?
      `).run(
        tier,
        tierReferenceAmountUsd,
        admin.id,
        admin.email,
        JSON.stringify(depositRefs),
        `Superseded & fulfilled by Tier ${tier} approval (${ref}): ${reason}`,
        now,
        now,
        targetUser.id,
        tier,
      );

      addAuditLog(
        admin.id,
        admin.email,
        isCorrection ? 'ADMIN_TIER_CORRECTION' : 'ADMIN_TIER_APPROVED',
        targetUser.id,
        `Account ${targetUser.accountCode} tier changed from Tier ${prevTier} to Tier ${tier} (Tier Reference Amount: $${tierReferenceAmountUsd.toFixed(2)}, Non-Spendable). ${reason}`,
        ip,
        {
          targetAccountCode: targetUser.accountCode,
          reference: ref,
          reason,
          beforeValue: `Tier ${prevTier}`,
          afterValue:
            tier > 0
              ? `Tier ${tier} — APPROVED (Ref Amount: $${tierReferenceAmountUsd.toFixed(2)})`
              : 'Standard (Tier 0)',
        },
      );

      addNotification(
        targetUser.id,
        tier > 0 ? `Account Tier ${tier} Approved — Unlocked` : `Account Tier Updated`,
        tier > 0
          ? `Your account has been approved for Tier ${tier} (Approved Tier Amount: $${tierReferenceAmountUsd.toLocaleString('en-US', { minimumFractionDigits: 2 })} — non-spendable tier reference, separate from your Available Balance). Status: Unlocked. Ref: ${ref}.`
          : `Your Account Tier status was adjusted to Standard (Tier 0) by an administrator. Reference: ${ref}.`,
        'tier',
        ref,
        tier > 0 ? `Tier ${tier} — APPROVED` : 'Standard',
      );
    } else {
      // Rejection: never changes users.unlocked_tier or real_balances
      const requestedRefUsd = getTierReferenceAmountUsd(tier, settings);
      if (existingRequest) {
        db.prepare(`
          UPDATE tier_approvals
          SET status = 'rejected', approved_tier = ?, tier_reference_amount_usd = ?,
              admin_user_id = ?, admin_email = ?, deposit_verification_refs = ?,
              decision_reason = ?, updated_at = ?
          WHERE id = ?
        `).run(
          prevTier,
          requestedRefUsd,
          admin.id,
          admin.email,
          JSON.stringify(depositRefs),
          reason,
          now,
          String(existingRequest.id),
        );
      } else {
        db.prepare(`
          INSERT INTO tier_approvals (
            id, reference, user_id, user_account_code, previous_tier, requested_tier, approved_tier,
            tier_reference_amount_usd, status, admin_user_id, admin_email, deposit_verification_refs,
            decision_reason, approved_at, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'rejected', ?, ?, ?, ?, NULL, ?, ?)
        `).run(
          crypto.randomUUID(),
          ref,
          targetUser.id,
          targetUser.accountCode,
          prevTier,
          tier,
          prevTier,
          requestedRefUsd,
          admin.id,
          admin.email,
          JSON.stringify(depositRefs),
          reason,
          now,
          now,
        );
      }

      addAuditLog(
        admin.id,
        admin.email,
        'ADMIN_TIER_REJECTED',
        targetUser.id,
        `Account ${targetUser.accountCode} Tier ${tier} request rejected (remains Tier ${prevTier}). ${reason}`,
        ip,
        {
          targetAccountCode: targetUser.accountCode,
          reference: ref,
          reason,
          beforeValue: `Tier ${prevTier}`,
          afterValue: `Tier ${tier} Rejected (Remains Tier ${prevTier})`,
        },
      );

      addNotification(
        targetUser.id,
        `Tier ${tier} Request Not Approved`,
        `Your Tier ${tier} review (${ref}) was not approved: ${reason}. Your account remains on Tier ${prevTier}.`,
        'tier',
        ref,
        'Rejected',
      );
    }
  });

  const finalTier = decision === 'approve' ? tier : prevTier;
  const finalRefAmountUsd = getTierReferenceAmountUsd(finalTier, settings);

  emitUserEvent(targetUser.id, 'tier_updated', {
    reference: ref,
    decision,
    requestedTier: tier,
    approvedTier: finalTier,
    approvedTierDisplay: finalTier > 0 ? `Tier ${finalTier} — APPROVED` : 'Standard — Not Approved',
    approvedTierReferenceAmountUsd: finalRefAmountUsd,
    tierStatusLabel: finalTier > 0 ? 'Unlocked' : 'Standard',
    approvedAt: decision === 'approve' ? now : null,
  });
  emitAdminEvent('admin_activity_update', {
    type: 'tier_updated',
    accountCode: targetUser.accountCode,
    reference: ref,
  });

  return {
    statusCode: 200,
    reference: ref,
    approvedTier: finalTier,
    tierReferenceAmountUsd: finalRefAmountUsd,
  };
}

app.post('/api/admin/users/:id/tier', requireAdmin, async (req: AuthedRequest, res: Response) => {
  const admin = req.user!;
  const targetId = String(req.params.id || '');
  const tier = Math.round(Number(req.body?.tier)) as 0 | 1 | 2 | 3;
  const decision = req.body?.decision === 'reject' ? 'reject' : 'approve';
  const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
  const isCorrection = Boolean(req.body?.isCorrection);
  const evidenceReference =
    typeof req.body?.evidenceReference === 'string' ? req.body.evidenceReference.trim() : '';
  const requestId =
    typeof req.body?.requestId === 'string' && req.body.requestId.trim()
      ? req.body.requestId.trim()
      : null;
  const ip = getClientIp(req);

  const row = db
    .prepare(`SELECT * FROM users WHERE id = ? OR UPPER(account_code) = UPPER(?)`)
    .get(targetId, targetId) as Record<string, unknown> | undefined;
  if (!row) {
    res.status(404).json({ error: 'Target user not found.' });
    return;
  }
  const targetUser = rowToUserAccount(row);

  const outcome = await executeAdminTierDecision({
    admin,
    targetUser,
    tier,
    decision,
    reason,
    isCorrection,
    evidenceReference,
    requestId,
    ip,
  });

  if (outcome.statusCode !== 200) {
    res.status(outcome.statusCode).json({ error: outcome.error });
    return;
  }

  res.json({
    ok: true,
    reference: outcome.reference,
    approvedTier: outcome.approvedTier,
    tierReferenceAmountUsd: outcome.tierReferenceAmountUsd,
  });
});

app.post(
  '/api/admin/tier-requests/:id/review',
  requireAdmin,
  async (req: AuthedRequest, res: Response) => {
    const admin = req.user!;
    const requestId = String(req.params.id || '').trim();
    const decision = req.body?.decision === 'reject' ? 'reject' : 'approve';
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
    const isCorrection = Boolean(req.body?.isCorrection);
    const evidenceReference =
      typeof req.body?.evidenceReference === 'string' ? req.body.evidenceReference.trim() : '';
    const ip = getClientIp(req);

    const reqRow = db
      .prepare(`SELECT * FROM tier_approvals WHERE id = ?`)
      .get(requestId) as Record<string, unknown> | undefined;
    if (!reqRow) {
      res.status(404).json({ error: 'Tier approval request not found.' });
      return;
    }
    if (String(reqRow.status) !== 'pending_review') {
      res.status(409).json({
        error: `Tier request ${String(reqRow.reference)} has already been ${String(reqRow.status)}. Duplicate review blocked.`,
      });
      return;
    }

    const userRow = db
      .prepare(`SELECT * FROM users WHERE id = ?`)
      .get(String(reqRow.user_id)) as Record<string, unknown> | undefined;
    if (!userRow) {
      res.status(404).json({ error: 'Associated user account not found.' });
      return;
    }

    const targetUser = rowToUserAccount(userRow);
    const requestedTier = Math.min(3, Math.max(0, Number(reqRow.requested_tier || 0))) as
      | 0
      | 1
      | 2
      | 3;

    const outcome = await executeAdminTierDecision({
      admin,
      targetUser,
      tier: requestedTier,
      decision,
      reason,
      isCorrection,
      evidenceReference,
      requestId,
      ip,
    });

    if (outcome.statusCode !== 200) {
      res.status(outcome.statusCode).json({ error: outcome.error });
      return;
    }

    res.json({
      ok: true,
      reference: outcome.reference,
      approvedTier: outcome.approvedTier,
      tierReferenceAmountUsd: outcome.tierReferenceAmountUsd,
    });
  },
);

app.post('/api/admin/users/:id/mining-level', requireAdmin, disableMining, (req: AuthedRequest, res: Response) => {
  const admin = req.user!;
  const targetId = String(req.params.id || '');
  const decision = req.body?.decision === 'reject' ? 'reject' : 'approve';
  const level = Math.round(Number(req.body?.level));
  const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
  const isCorrection = Boolean(req.body?.isCorrection);
  const evidenceReference =
    typeof req.body?.evidenceReference === 'string' ? req.body.evidenceReference.trim() : '';
  const ip = getClientIp(req);

  if (![0, 1, 2, 3, 4, 5].includes(level)) {
    res.status(400).json({ error: 'Mining level must be between 0 and 5.' });
    return;
  }
  if (reason.length < 6) {
    res.status(400).json({ error: 'A clear reason (min 6 characters) is required.' });
    return;
  }
  if (isCorrection && evidenceReference.length < 4) {
    res.status(400).json({ error: 'Supporting evidence reference is required for mining corrections.' });
    return;
  }

  const row = db
    .prepare(`SELECT * FROM users WHERE id = ? OR UPPER(account_code) = UPPER(?)`)
    .get(targetId, targetId) as Record<string, unknown> | undefined;
  if (!row) {
    res.status(404).json({ error: 'Target user not found.' });
    return;
  }
  const targetUser = rowToUserAccount(row);
  const settings = getPlatformSettings();
  const miningSummary = computeMiningSummary(
    targetUser.id,
    targetUser.activatedMiningLevel,
    settings,
  );

  if (decision === 'reject') {
    const ref = evidenceReference || generateReference('CCI-MREJ');
    runInTransaction(() => {
      addAuditLog(
        admin.id,
        admin.email,
        'ADMIN_MINING_LEVEL_REJECTED',
        targetUser.id,
        `Account ${targetUser.accountCode} Mining Level ${level} upgrade rejected (remains Level ${targetUser.activatedMiningLevel}). ${reason}`,
        ip,
        {
          targetAccountCode: targetUser.accountCode,
          reference: ref,
          reason,
          beforeValue: `Level ${targetUser.activatedMiningLevel}`,
          afterValue: `Level ${level} Rejected`,
        },
      );
      addNotification(
        targetUser.id,
        `Mining Level ${level} Not Approved`,
        `Your Mining Level ${level} qualification review (${ref}) was not approved: ${reason}. Current level remains Level ${targetUser.activatedMiningLevel}.`,
        'mining',
        ref,
        'Rejected',
      );
    });
    emitUserEvent(targetUser.id, 'dashboard_refresh', { source: 'mining_level_rejected', reference: ref });
    emitAdminEvent('admin_activity_update', {
      type: 'mining_level_rejected',
      accountCode: targetUser.accountCode,
      reference: ref,
    });
    res.json({ ok: true, reference: ref, rejected: true });
    return;
  }

  if (!isCorrection && level > 0) {
    const lvlInfo = miningSummary.levels.find((l) => l.level === level);
    if (!lvlInfo || !lvlInfo.eligible) {
      res.status(400).json({
        error: `Account ${targetUser.accountCode} has $${miningSummary.verifiedQualifyingDepositUsd.toFixed(2)} in verified deposits, below Mining Level ${level} threshold ($${lvlInfo?.thresholdUsd}).`,
      });
      return;
    }
  }

  const ref = evidenceReference || generateReference('CCI-MACT');
  const prevLevel = targetUser.activatedMiningLevel;

  runInTransaction(() => {
    db.prepare(`UPDATE users SET activated_mining_level = ? WHERE id = ?`).run(level, targetUser.id);

    addAuditLog(
      admin.id,
      admin.email,
      isCorrection ? 'ADMIN_MINING_LEVEL_CORRECTION' : 'ADMIN_MINING_LEVEL_ACTIVATED',
      targetUser.id,
      `Account ${targetUser.accountCode} mining level changed from Level ${prevLevel} to Level ${level}. ${reason}`,
      ip,
      {
        targetAccountCode: targetUser.accountCode,
        reference: ref,
        reason,
        beforeValue: `Level ${prevLevel}`,
        afterValue: `Level ${level}`,
      },
    );

    addNotification(
      targetUser.id,
      level > prevLevel ? `Mining Level ${level} Activated` : `Mining Level Updated`,
      level > 0
        ? `Your Mining Level ${level} is now administrator-activated based on verified qualifying deposits. Reference: ${ref}.`
        : `Your Mining Level was adjusted to Level 0 by an administrator. Reference: ${ref}.`,
      'mining',
      ref,
      level > 0 ? `Level ${level} Active` : 'Inactive',
    );
  });

  emitUserEvent(targetUser.id, 'dashboard_refresh', { source: 'mining_level_updated', reference: ref });
  emitAdminEvent('admin_activity_update', {
    type: 'mining_level_updated',
    accountCode: targetUser.accountCode,
    reference: ref,
  });
  res.json({ ok: true, reference: ref });
});

app.post('/api/admin/users/:id/status', requireAdmin, (req: AuthedRequest, res: Response) => {
  const admin = req.user!;
  const targetId = String(req.params.id || '').trim();
  const nextStatus =
    req.body?.status === 'suspended'
      ? 'suspended'
      : req.body?.status === 'active'
        ? 'active'
        : '';
  const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
  const ip = getClientIp(req);

  if (!nextStatus) {
    res.status(400).json({ error: 'Specify target account status: active or suspended.' });
    return;
  }
  if (reason.length < 6) {
    res.status(400).json({
      error: 'A clear administrative reason (min 6 characters) is required to suspend or reactivate an account.',
    });
    return;
  }

  const row = db
    .prepare(`SELECT * FROM users WHERE id = ? OR UPPER(account_code) = UPPER(?)`)
    .get(targetId, targetId) as Record<string, unknown> | undefined;
  if (!row) {
    res.status(404).json({ error: 'Target user account not found.' });
    return;
  }
  const targetUser = rowToUserAccount(row);

  if (targetUser.id === admin.id || targetUser.role === 'admin') {
    res.status(400).json({
      error: 'Administrator accounts cannot be suspended from the user management console.',
    });
    return;
  }

  const prevStatus = targetUser.accountStatus === 'suspended' ? 'suspended' : 'active';
  if (prevStatus === nextStatus) {
    res.status(409).json({
      error: `Account ${targetUser.accountCode} is already ${nextStatus}.`,
    });
    return;
  }

  const now = new Date().toISOString();
  const ref = generateReference(nextStatus === 'suspended' ? 'CCI-SUSP' : 'CCI-ACTV');

  runInTransaction(() => {
    if (nextStatus === 'suspended') {
      db.prepare(
        `UPDATE users SET account_status = 'suspended', suspended_reason = ?, suspended_at = ?, suspended_by = ? WHERE id = ?`,
      ).run(reason, now, admin.email, targetUser.id);
      db.prepare(`UPDATE sessions SET revoked = 1 WHERE user_id = ?`).run(targetUser.id);
      addNotification(
        targetUser.id,
        'Account Suspended',
        `Your CCI account (${targetUser.accountCode}) has been suspended by an administrator: ${reason}. Contact ${getOfficialContactEmail()} for review.`,
        'security',
        ref,
        'Suspended',
      );
    } else {
      db.prepare(
        `UPDATE users SET account_status = 'active', suspended_reason = NULL, suspended_at = NULL, suspended_by = NULL WHERE id = ?`,
      ).run(targetUser.id);
      addNotification(
        targetUser.id,
        'Account Reactivated',
        `Your CCI account (${targetUser.accountCode}) has been reactivated (${ref}).`,
        'security',
        ref,
        'Active',
      );
    }

    addAuditLog(
      admin.id,
      admin.email,
      nextStatus === 'suspended' ? 'ADMIN_ACCOUNT_SUSPENDED' : 'ADMIN_ACCOUNT_REACTIVATED',
      targetUser.id,
      `Account ${targetUser.accountCode} (${targetUser.email}) transitioned from ${prevStatus} to ${nextStatus}. Reason: ${reason}`,
      ip,
      {
        targetAccountCode: targetUser.accountCode,
        reference: ref,
        reason,
        beforeValue: prevStatus === 'suspended' ? 'Suspended' : 'Active',
        afterValue: nextStatus === 'suspended' ? 'Suspended' : 'Active',
      },
    );
  });

  emitUserEvent(targetUser.id, 'dashboard_refresh', {
    source: 'account_status_changed',
    status: nextStatus,
    reference: ref,
  });
  emitAdminEvent('admin_activity_update', {
    type: 'user_status',
    accountCode: targetUser.accountCode,
    status: nextStatus,
  });

  const updatedRow = db
    .prepare(`SELECT * FROM users WHERE id = ?`)
    .get(targetUser.id) as Record<string, unknown>;
  res.json({
    ok: true,
    reference: ref,
    accountStatus: nextStatus,
    user: rowToUserAccount(updatedRow),
  });
});

app.post('/api/admin/users/:id/adjustment', requireAdmin, async (req: AuthedRequest, res: Response) => {
  const admin = req.user!;
  const targetId = String(req.params.id || '');
  const ticker = typeof req.body?.ticker === 'string' ? req.body.ticker.trim().toUpperCase() : '';
  const deltaAmount = Number(req.body?.deltaAmount);
  const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
  const evidenceReference =
    typeof req.body?.evidenceReference === 'string' ? req.body.evidenceReference.trim() : '';
  const ip = getClientIp(req);

  if (!['BTC', 'ETH', 'SOL', 'XRP'].includes(ticker)) {
    res.status(400).json({ error: 'Only BTC, ETH, SOL, and XRP adjustments are supported.' });
    return;
  }
  if (!Number.isFinite(deltaAmount) || deltaAmount === 0) {
    res.status(400).json({ error: 'Adjustment delta amount must be non-zero.' });
    return;
  }
  if (reason.length < 8) {
    res.status(400).json({ error: 'Mandatory justification reason (min 8 characters) is required.' });
    return;
  }
  if (evidenceReference.length < 4) {
    res.status(400).json({ error: 'Supporting ticket/evidence reference is mandatory.' });
    return;
  }

  const row = db
    .prepare(`SELECT * FROM users WHERE id = ?`)
    .get(targetId) as Record<string, unknown> | undefined;
  if (!row) {
    res.status(404).json({ error: 'Target user not found.' });
    return;
  }
  const targetUser = rowToUserAccount(row);
  const wallet = getWallets(true).find((w) => w.ticker === ticker);

  const market = await getLiveMarketQuotes();
  const unitPrice = market.quotes.find((q) => q.ticker === ticker)?.priceUsd ?? 0;
  const usdValue = Number((Math.abs(deltaAmount) * unitPrice).toFixed(2));
  const reference = generateReference('CCI-ADJ');
  const now = new Date().toISOString();

  try {
    runInTransaction(() => {
      ensureUserRealBalanceRows(targetUser.id);
      const bal = db
        .prepare(`SELECT amount FROM real_balances WHERE user_id = ? AND ticker = ?`)
        .get(targetUser.id, ticker) as { amount: number };

      const beforeAmt = Number(bal.amount);
      const afterAmt = Number((beforeAmt + deltaAmount).toFixed(8));
      if (afterAmt < 0) {
        throw new Error('NEGATIVE_RESULTING_BALANCE');
      }

      db.prepare(`UPDATE real_balances SET amount = ? WHERE user_id = ? AND ticker = ?`).run(
        afterAmt,
        targetUser.id,
        ticker,
      );

      db.prepare(`
        INSERT INTO real_transactions (
          id, reference, user_id, counterparty_user_id, tx_type,
          ticker, network, amount, usd_value_at_tx, conversion_rate_usd, valuation_timestamp,
          fee, destination_address, tx_hash, confirmations, status, description, created_at
        ) VALUES (?, ?, ?, NULL, 'admin_adjustment', ?, ?, ?, ?, ?, ?, 0, NULL, NULL, 0, 'completed', ?, ?)
      `).run(
        crypto.randomUUID(),
        reference,
        targetUser.id,
        ticker,
        wallet?.network || null,
        deltaAmount,
        usdValue,
        unitPrice || null,
        now,
        `Audited Admin Correction (${evidenceReference}): ${reason}`,
        now,
      );

      addAuditLog(
        admin.id,
        admin.email,
        'ADMIN_AUDITED_BALANCE_ADJUSTMENT',
        targetUser.id,
        `Adjusted ${targetUser.accountCode} ${ticker} by ${deltaAmount > 0 ? `+${deltaAmount}` : deltaAmount} (${evidenceReference}). ${reason}`,
        ip,
        {
          targetAccountCode: targetUser.accountCode,
          reference,
          reason: `${reason} [Evidence: ${evidenceReference}]`,
          beforeValue: `${beforeAmt} ${ticker}`,
          afterValue: `${afterAmt} ${ticker}`,
        },
      );

      addNotification(
        targetUser.id,
        `Audited Balance Adjustment (${ticker})`,
        `An administrator recorded an audited correction of ${deltaAmount > 0 ? `+${deltaAmount}` : deltaAmount} ${ticker}. Reference: ${reference}.`,
        'security',
        reference,
        'Adjustment Recorded',
      );
    });
  } catch (err) {
    if (err instanceof Error && err.message === 'NEGATIVE_RESULTING_BALANCE') {
      res.status(400).json({ error: 'Adjustment would result in a negative verified balance.' });
      return;
    }
    throw err;
  }

  emitUserEvent(targetUser.id, 'dashboard_refresh', { source: 'balance_adjustment', reference });
  emitAdminEvent('admin_activity_update', {
    type: 'balance_adjustment',
    accountCode: targetUser.accountCode,
    reference,
  });
  res.json({ ok: true, reference });
});

// ================= 24/7 CUSTOMER CARE SYSTEM (AI ASSISTANT + HUMAN AGENT ESCALATION) =================
app.get('/api/support/status', (_req: Request, res: Response) => {
  const settings = getPlatformSettings();
  res.json({
    online247: true,
    tagline: 'CCI Customer Care — Here to Help, 24/7.',
    humanAgentAvailable: settings.humanSupportAvailable,
    officialContactEmail: getOfficialContactEmail(),
  });
});

app.post('/api/support/guest-chat', async (req: Request, res: Response) => {
  const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
  const rawHistory = Array.isArray(req.body?.history) ? req.body.history : [];
  if (!message || message.length > 2000) {
    res.status(400).json({ error: 'Please enter a support question (1–2000 characters).' });
    return;
  }

  const settings = getPlatformSettings();
  const history = rawHistory
    .slice(-8)
    .map((m: unknown) => {
      const item = m as { senderRole?: string; content?: string };
      return {
        senderRole: String(item.senderRole || 'user'),
        content: String(item.content || '').slice(0, 1200),
      };
    });

  try {
    const ai = await generateSupportAssistantReply({
      history,
      userMessage: message,
      context: {
        userAccountCode: null,
        userVerifiedDepositUsd: null,
        userUnlockedTier: null,
        userActivatedMiningLevel: null,
        humanAgentAvailable: settings.humanSupportAvailable,
        settings,
      },
    });
    res.json({
      reply: ai.reply,
      recommendEscalation: ai.recommendEscalation,
      isAiGenerated: true,
      humanAgentAvailable: settings.humanSupportAvailable,
    });
  } catch (err) {
    res.status(503).json({
      error:
        err instanceof Error
          ? err.message
          : 'AI Customer Care assistant is temporarily unavailable. You may open a human support ticket below.',
    });
  }
});

app.post('/api/support/ai-chat', requireAuth, async (req: AuthedRequest, res: Response) => {
  const user = req.user!;
  const ip = getClientIp(req);
  const limit = checkRateLimit(`support_ai:${user.id}:${ip}`, 25, 10 * 60 * 1000);
  if (!limit.allowed) {
    res.status(429).json({
      error: `Too many AI chat requests. Please wait ${limit.retryAfterSeconds} seconds.`,
    });
    return;
  }

  const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
  const rawHistory = Array.isArray(req.body?.history) ? req.body.history : [];
  if (!message || message.length > 2000) {
    res.status(400).json({ error: 'Please enter a support question (1–2000 characters).' });
    return;
  }

  const settings = getPlatformSettings();
  const history = rawHistory
    .slice(-8)
    .map((m: unknown) => {
      const item = m as { senderRole?: string; content?: string };
      return {
        senderRole: String(item.senderRole || 'user'),
        content: String(item.content || '').slice(0, 1200),
      };
    });

  try {
    const ai = await generateSupportAssistantReply({
      history,
      userMessage: message,
      context: {
        userAccountCode: user.accountCode,
        userVerifiedDepositUsd: getUserVerifiedCumulativeDepositUsd(user.id),
        userUnlockedTier: user.unlockedTier,
        userActivatedMiningLevel: user.activatedMiningLevel,
        humanAgentAvailable: settings.humanSupportAvailable,
        settings,
      },
    });
    res.json({
      reply: ai.reply,
      recommendEscalation: ai.recommendEscalation,
      isAiGenerated: true,
      humanAgentAvailable: settings.humanSupportAvailable,
    });
  } catch (err) {
    res.status(503).json({
      error:
        err instanceof Error
          ? err.message
          : 'AI Customer Support is temporarily unavailable. Please use Option B: Submit a Support Ticket.',
    });
  }
});

const SUPPORTED_TICKET_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'application/pdf',
  'text/plain',
]);
const MAX_TICKET_ATTACHMENTS = 2;
const MAX_TICKET_ATTACHMENT_BYTES = 750 * 1024; // 750 KB per file

function sanitizeAttachmentFilename(raw: string, mimeType: string): string {
  const base = raw
    .replace(/[/\\?%*:|"<>]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
  if (base && base.length >= 1) return base;
  const extMap: Record<string, string> = {
    'image/png': 'attachment.png',
    'image/jpeg': 'attachment.jpg',
    'image/webp': 'attachment.webp',
    'application/pdf': 'attachment.pdf',
    'text/plain': 'attachment.txt',
  };
  return extMap[mimeType] || 'attachment.bin';
}

function parseAndValidateTicketAttachments(
  raw: unknown,
): { ok: boolean; attachments?: Array<EmailAttachmentInput & { sizeBytes: number }>; error?: string } {
  if (raw === undefined || raw === null) {
    return { ok: true, attachments: [] };
  }
  if (!Array.isArray(raw)) {
    return { ok: false, error: 'Attachments must be provided as an array.' };
  }
  if (raw.length > MAX_TICKET_ATTACHMENTS) {
    return {
      ok: false,
      error: `Up to ${MAX_TICKET_ATTACHMENTS} supported attachments are allowed per ticket.`,
    };
  }
  const parsed: Array<EmailAttachmentInput & { sizeBytes: number }> = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') {
      return { ok: false, error: 'Invalid attachment entry.' };
    }
    const rec = item as Record<string, unknown>;
    const mimeType = typeof rec.mimeType === 'string' ? rec.mimeType.trim().toLowerCase() : '';
    if (!SUPPORTED_TICKET_MIME_TYPES.has(mimeType)) {
      return {
        ok: false,
        error: 'Unsupported attachment type. Supported formats: PNG, JPG, WEBP, PDF, or TXT.',
      };
    }
    const rawBase64 = typeof rec.contentBase64 === 'string' ? rec.contentBase64.trim() : '';
    const cleanedBase64 = rawBase64.replace(/^data:[^;]+;base64,/, '').replace(/\s+/g, '');
    if (!cleanedBase64 || !/^[A-Za-z0-9+/=]+$/.test(cleanedBase64)) {
      return { ok: false, error: 'Attachment file content is invalid or empty.' };
    }
    const buf = Buffer.from(cleanedBase64, 'base64');
    if (buf.byteLength === 0 || buf.byteLength > MAX_TICKET_ATTACHMENT_BYTES) {
      return {
        ok: false,
        error: 'Each attachment must be between 1 byte and 750 KB.',
      };
    }
    const filename = sanitizeAttachmentFilename(
      typeof rec.filename === 'string' ? rec.filename : '',
      mimeType,
    );
    parsed.push({
      filename,
      mimeType,
      contentBase64: buf.toString('base64'),
      sizeBytes: buf.byteLength,
    });
  }
  return { ok: true, attachments: parsed };
}

app.post('/api/support/guest-ticket', async (req: Request, res: Response) => {
  const ip = getClientIp(req);
  const limit = checkRateLimit(`support_ticket:${ip}`, 10, 15 * 60 * 1000);
  if (!limit.allowed) {
    res.status(429).json({
      error: `Too many support ticket submissions. Please wait ${limit.retryAfterSeconds} seconds.`,
    });
    return;
  }

  const customerName = typeof req.body?.customerName === 'string' ? req.body.customerName.trim() : '';
  const email = sanitizeEmail(req.body?.email);
  const accountCode =
    typeof req.body?.accountCode === 'string' ? req.body.accountCode.trim().toUpperCase().slice(0, 32) : '';
  const subject = typeof req.body?.subject === 'string' ? req.body.subject.trim() : '';
  const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
  const category = typeof req.body?.category === 'string' ? req.body.category.trim() : 'General';
  const attachmentCheck = parseAndValidateTicketAttachments(req.body?.attachments);

  if (customerName.length < 2 || customerName.length > 100) {
    res.status(400).json({ error: 'Please provide your full name (2–100 characters).' });
    return;
  }
  if (!isValidEmail(email)) {
    res.status(400).json({ error: 'Please provide a valid registered or contact email address.' });
    return;
  }
  if (subject.length < 3 || message.length < 5) {
    res.status(400).json({ error: 'Please provide both a subject and a detailed description of your problem.' });
    return;
  }
  if (!attachmentCheck.ok) {
    res.status(400).json({ error: attachmentCheck.error });
    return;
  }
  const attachments = attachmentCheck.attachments;

  const now = new Date().toISOString();
  const ticketId = crypto.randomUUID();
  const submittedAccountCode = accountCode || null;
  const ticketNumber = runInTransaction(() => {
    const tNum = generateTicketNumber();
    db.prepare(`
      INSERT INTO support_tickets (
        id, ticket_number, user_id, user_account_code, guest_email,
        customer_name, submitted_account_code, subject, category, status, created_at, updated_at
      ) VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, 'escalated_human', ?, ?)
    `).run(
      ticketId,
      tNum,
      submittedAccountCode,
      email,
      customerName,
      submittedAccountCode,
      subject.slice(0, 140),
      category.slice(0, 60),
      now,
      now,
    );

    db.prepare(`
      INSERT INTO support_messages (id, ticket_id, sender_role, sender_label, is_ai_generated, content, created_at)
      VALUES (?, ?, 'user', ?, 0, ?, ?)
    `).run(
      crypto.randomUUID(),
      ticketId,
      `${customerName}${submittedAccountCode ? ` (${submittedAccountCode})` : ''}`,
      message.slice(0, 3000),
      now,
    );

    for (const att of attachments) {
      db.prepare(`
        INSERT INTO support_ticket_attachments (id, ticket_id, filename, mime_type, size_bytes, content_base64, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(crypto.randomUUID(), ticketId, att.filename, att.mimeType, att.sizeBytes, att.contentBase64, now);
    }
    return tNum;
  });

  const supNotif = createAdminActivityNotification({
    notificationType: 'support_ticket',
    severity: 'warning',
    userId: null,
    userAccountCode: submittedAccountCode || 'Guest',
    userEmail: email,
    userName: customerName,
    reference: ticketNumber,
    title: `New Support Ticket (${ticketNumber})`,
    summary: `${customerName} (${email}${submittedAccountCode ? ` · ${submittedAccountCode}` : ''}) submitted "${subject.slice(0, 120)}" (${category.slice(0, 60)}).`,
    idempotencyKey: `support_notif:${ticketId}`,
  });

  const adminUid = getAdminUserId();
  if (supNotif.created && adminUid) {
    addNotification(
      adminUid,
      `New Support Ticket (${ticketNumber})`,
      `${customerName} (${email}): ${subject.slice(0, 100)}`,
      'support',
      ticketNumber,
      'Support Ticket',
    );
  }

  const officialDesk = getAdminNotificationEmail();
  const attachmentSummary =
    attachments.length > 0
      ? attachments.map((a) => `${a.filename} (${Math.max(1, Math.round(a.sizeBytes / 1024))} KB)`).join(', ')
      : 'None';

  const emailDelivery = await sendAdminNotificationEmail({
    emailType: 'admin_support_ticket',
    userId: null,
    replyTo: email,
    subject: `New CCI Support Ticket — ${ticketNumber}: ${subject.slice(0, 90)}`,
    headline: `New CCI Support Ticket — ${ticketNumber}`,
    badgeLabel: 'SUPPORT TICKET',
    reference: ticketNumber,
    submittedAt: now,
    details: [
      { label: 'Ticket Reference', value: ticketNumber },
      { label: 'Customer Name', value: customerName },
      { label: 'Submitted Email', value: email },
      { label: 'CCI User ID', value: submittedAccountCode || 'Not provided (Guest)' },
      { label: 'Problem Category', value: category.slice(0, 60) },
      { label: 'Subject', value: subject.slice(0, 140) },
      { label: 'Attachments', value: attachmentSummary },
      { label: 'Submitted At (UTC)', value: now },
    ],
    messageBody: message.slice(0, 3000),
    attachments: attachments.map(({ filename, mimeType, contentBase64 }) => ({
      filename,
      mimeType,
      contentBase64,
    })),
    baseUrl: getAppBaseUrl(req),
    idempotencyKey: `support_admin_email:${ticketId}`,
  }).catch((err) => ({
    id: '',
    status: 'failed' as const,
    provider: getEmailProviderStatus().provider,
    providerMessageId: null,
    error: err instanceof Error ? err.message : 'Email notification failed.',
  }));
  updateAdminActivityNotificationEmailStatus(supNotif.id, emailDelivery.status);

  console.info(
    `[CCI-SUPPORT-TICKET] saved ref=${ticketNumber} user=guest attachments=${attachments.length} to=${officialDesk} emailStatus=${emailDelivery.status} provider=${emailDelivery.provider} messageId=${emailDelivery.providerMessageId || 'none'}${emailDelivery.error ? ` error=${emailDelivery.error}` : ''}`,
  );

  const customerConfirmation = await sendSupportTicketCustomerConfirmation({
    userId: null,
    recipientEmail: email,
    accountCode: submittedAccountCode,
    ticketNumber,
    subject: subject.slice(0, 140),
    category: category.slice(0, 60),
    messageBody: message.slice(0, 3000),
    createdAt: now,
    baseUrl: getAppBaseUrl(req),
    idempotencyKey: `support_confirm:${ticketId}`,
  }).catch((err) => ({
    id: null,
    status: 'failed' as const,
    error: err instanceof Error ? err.message : 'Customer confirmation email failed.',
  }));

  emitAdminEvent('admin_activity_update', { type: 'support_ticket', reference: ticketNumber });

  const emailDelivered = emailDelivery.status === 'sent';
  const customerConfirmationDelivered = customerConfirmation.status === 'sent';
  const responseMessage =
    emailDelivered && customerConfirmationDelivered
      ? `Support ticket ${ticketNumber} has been saved, dispatched directly to ${officialDesk}, and a confirmation email was sent to ${email}.`
      : emailDelivered
        ? `Support ticket ${ticketNumber} has been saved and dispatched directly to ${officialDesk}.`
        : `Support ticket ${ticketNumber} was saved to the central CCI database, but email delivery to ${officialDesk} failed (${emailDelivery.status}): ${emailDelivery.error || 'Email service not configured.'}`;

  res.status(201).json({
    ok: true,
    ticketNumber,
    attachmentCount: attachments.length,
    emailDelivered,
    emailDeliveryStatus: emailDelivery.status,
    emailProvider: emailDelivery.provider,
    emailMessageId: emailDelivery.providerMessageId,
    emailDeliveryError: emailDelivery.error,
    customerConfirmationDelivered,
    customerConfirmationStatus: customerConfirmation.status,
    customerConfirmationError: customerConfirmation.error,
    message: responseMessage,
  });
});

app.get('/api/support/tickets', requireAuth, (req: AuthedRequest, res: Response) => {
  const settings = getPlatformSettings();
  res.json({
    tickets: getSupportTicketsForUser(req.user!.id),
    humanAgentAvailable: settings.humanSupportAvailable,
  });
});

app.get('/api/support/attachments/:attachmentId', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.user!;
  const attachmentId = String(req.params.attachmentId || '');
  const row = db
    .prepare(`
      SELECT a.id, a.filename, a.mime_type, a.size_bytes, a.content_base64, t.user_id
      FROM support_ticket_attachments a
      JOIN support_tickets t ON t.id = a.ticket_id
      WHERE a.id = ?
      LIMIT 1
    `)
    .get(attachmentId) as
    | {
        id: string;
        filename: string;
        mime_type: string;
        size_bytes: number;
        content_base64: string;
        user_id: string | null;
      }
    | undefined;

  if (!row) {
    res.status(404).json({ error: 'Attachment not found.' });
    return;
  }
  if (user.role !== 'admin' && row.user_id !== user.id) {
    res.status(403).json({ error: 'Not authorized to access this attachment.' });
    return;
  }

  const buffer = Buffer.from(row.content_base64, 'base64');
  res.setHeader('Content-Type', row.mime_type);
  res.setHeader('Content-Disposition', `attachment; filename="${row.filename.replace(/"/g, '')}"`);
  res.setHeader('Content-Length', String(buffer.byteLength));
  res.send(buffer);
});

app.post('/api/support/tickets', requireAuth, async (req: AuthedRequest, res: Response) => {
  const user = req.user!;
  const customerName =
    typeof req.body?.customerName === 'string' && req.body.customerName.trim().length >= 2
      ? req.body.customerName.trim().slice(0, 100)
      : user.fullName;
  const submittedEmailRaw = sanitizeEmail(req.body?.email);
  const contactEmail = submittedEmailRaw && isValidEmail(submittedEmailRaw) ? submittedEmailRaw : user.email;
  const submittedAccountCode =
    typeof req.body?.accountCode === 'string' && req.body.accountCode.trim().length > 0
      ? req.body.accountCode.trim().toUpperCase().slice(0, 32)
      : user.accountCode;
  const subject = typeof req.body?.subject === 'string' ? req.body.subject.trim() : '';
  const category = typeof req.body?.category === 'string' ? req.body.category.trim() : 'General';
  const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
  const requestHuman = req.body?.requestHuman !== false;
  const attachmentCheck = parseAndValidateTicketAttachments(req.body?.attachments);

  if (subject.length < 3 || subject.length > 140) {
    res.status(400).json({ error: 'Please provide a concise subject (3–140 characters).' });
    return;
  }
  if (message.length < 2 || message.length > 3000) {
    res.status(400).json({ error: 'Please enter a detailed description (2–3000 characters).' });
    return;
  }
  if (!attachmentCheck.ok) {
    res.status(400).json({ error: attachmentCheck.error });
    return;
  }
  const attachments = attachmentCheck.attachments;

  const ticketId = crypto.randomUUID();
  const now = new Date().toISOString();

  const ticketNumber = runInTransaction(() => {
    const tNum = generateTicketNumber();
    db.prepare(`
      INSERT INTO support_tickets (
        id, ticket_number, user_id, user_account_code, guest_email,
        customer_name, submitted_account_code, subject, category, status, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      ticketId,
      tNum,
      user.id,
      user.accountCode,
      contactEmail !== user.email ? contactEmail : null,
      customerName,
      submittedAccountCode,
      subject,
      category.slice(0, 60),
      requestHuman ? 'escalated_human' : 'open',
      now,
      now,
    );

    db.prepare(`
      INSERT INTO support_messages (id, ticket_id, sender_role, sender_label, is_ai_generated, content, created_at)
      VALUES (?, ?, 'user', ?, 0, ?, ?)
    `).run(crypto.randomUUID(), ticketId, `${customerName} (${submittedAccountCode})`, message, now);

    for (const att of attachments) {
      db.prepare(`
        INSERT INTO support_ticket_attachments (id, ticket_id, filename, mime_type, size_bytes, content_base64, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(crypto.randomUUID(), ticketId, att.filename, att.mimeType, att.sizeBytes, att.contentBase64, now);
    }
    return tNum;
  });

  const tickets = getSupportTicketsForUser(user.id);
  const ticket = tickets.find((t) => t.id === ticketId) || null;
  const finalStatus = ticket?.status || 'escalated_human';

  const supNotif = createAdminActivityNotification({
    notificationType: 'support_ticket',
    severity: 'warning',
    userId: user.id,
    userAccountCode: user.accountCode,
    userEmail: contactEmail,
    userName: customerName,
    reference: ticketNumber,
    title: `New Support Ticket (${ticketNumber})`,
    summary: `${customerName} (${submittedAccountCode} · ${user.email}) submitted "${subject}" (${category.slice(0, 60)}).`,
    idempotencyKey: `support_notif:${ticketId}`,
  });

  const adminUid = getAdminUserId();
  if (supNotif.created && adminUid && adminUid !== user.id) {
    addNotification(
      adminUid,
      `New Support Ticket ${ticketNumber} (${user.accountCode})`,
      `${customerName}: ${subject}`,
      'support',
      ticketNumber,
      'Support Ticket',
    );
  }

  const officialDesk = getAdminNotificationEmail();
  const attachmentSummary =
    attachments.length > 0
      ? attachments.map((a) => `${a.filename} (${Math.max(1, Math.round(a.sizeBytes / 1024))} KB)`).join(', ')
      : 'None';

  const details: Array<{ label: string; value: string }> = [
    { label: 'Ticket Reference', value: ticketNumber },
    { label: 'Customer Name', value: customerName },
    { label: 'Registered Account Email', value: user.email },
    ...(contactEmail !== user.email
      ? [{ label: 'Submitted Contact Email', value: contactEmail }]
      : []),
    { label: 'CCI User ID', value: submittedAccountCode },
    { label: 'Problem Category', value: category.slice(0, 60) },
    { label: 'Subject', value: subject },
    { label: 'Attachments', value: attachmentSummary },
    { label: 'Submitted At (UTC)', value: now },
    { label: 'Queue Status', value: finalStatus === 'escalated_human' ? 'Escalated to Human Support' : 'Open' },
  ];

  const emailDelivery = await sendAdminNotificationEmail({
    emailType: 'admin_support_ticket',
    userId: user.id,
    replyTo: contactEmail,
    subject: `New CCI Support Ticket — ${ticketNumber}: ${subject.slice(0, 90)}`,
    headline: `New CCI Support Ticket — ${ticketNumber}`,
    badgeLabel: 'SUPPORT TICKET',
    reference: ticketNumber,
    submittedAt: now,
    details,
    messageBody: message,
    attachments: attachments.map(({ filename, mimeType, contentBase64 }) => ({
      filename,
      mimeType,
      contentBase64,
    })),
    baseUrl: getAppBaseUrl(req),
    idempotencyKey: `support_admin_email:${ticketId}`,
  }).catch((err) => ({
    id: '',
    status: 'failed' as const,
    provider: getEmailProviderStatus().provider,
    providerMessageId: null,
    error: err instanceof Error ? err.message : 'Email notification failed.',
  }));
  updateAdminActivityNotificationEmailStatus(supNotif.id, emailDelivery.status);

  console.info(
    `[CCI-SUPPORT-TICKET] saved ref=${ticketNumber} userId=${user.accountCode} attachments=${attachments.length} to=${officialDesk} emailStatus=${emailDelivery.status} provider=${emailDelivery.provider} messageId=${emailDelivery.providerMessageId || 'none'}${emailDelivery.error ? ` error=${emailDelivery.error}` : ''}`,
  );

  const customerConfirmation = await sendSupportTicketCustomerConfirmation({
    userId: user.id,
    recipientEmail: contactEmail,
    accountCode: submittedAccountCode,
    ticketNumber,
    subject,
    category: category.slice(0, 60),
    messageBody: message,
    createdAt: now,
    baseUrl: getAppBaseUrl(req),
    idempotencyKey: `support_confirm:${ticketId}`,
  }).catch((err) => ({
    id: null,
    status: 'failed' as const,
    error: err instanceof Error ? err.message : 'Customer confirmation email failed.',
  }));

  emitAdminEvent('admin_activity_update', { type: 'support_ticket', reference: ticketNumber });

  const emailDelivered = emailDelivery.status === 'sent';
  const customerConfirmationDelivered = customerConfirmation.status === 'sent';
  const responseMessage =
    emailDelivered && customerConfirmationDelivered
      ? `Support ticket ${ticketNumber} has been saved, dispatched directly to ${officialDesk}, and a confirmation email was sent to ${contactEmail}.`
      : emailDelivered
        ? `Support ticket ${ticketNumber} has been saved and dispatched directly to ${officialDesk}.`
        : `Support ticket ${ticketNumber} was saved to the central CCI database, but email delivery to ${officialDesk} failed (${emailDelivery.status}): ${emailDelivery.error || 'Email service not configured.'}`;

  res.status(201).json({
    ok: true,
    ticketNumber,
    ticket,
    attachmentCount: attachments.length,
    emailDelivered,
    emailDeliveryStatus: emailDelivery.status,
    emailProvider: emailDelivery.provider,
    emailMessageId: emailDelivery.providerMessageId,
    emailDeliveryError: emailDelivery.error,
    customerConfirmationDelivered,
    customerConfirmationStatus: customerConfirmation.status,
    customerConfirmationError: customerConfirmation.error,
    message: responseMessage,
  });
});

app.post('/api/support/tickets/:id/messages', requireAuth, async (req: AuthedRequest, res: Response) => {
  const user = req.user!;
  const ticketId = String(req.params.id || '');
  const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';

  if (message.length < 1 || message.length > 3000) {
    res.status(400).json({ error: 'Message cannot be empty.' });
    return;
  }

  const ticketRow = db
    .prepare(`SELECT * FROM support_tickets WHERE id = ? AND user_id = ?`)
    .get(ticketId, user.id) as Record<string, unknown> | undefined;
  if (!ticketRow) {
    res.status(404).json({ error: 'Support ticket not found.' });
    return;
  }

  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO support_messages (id, ticket_id, sender_role, sender_label, is_ai_generated, content, created_at)
    VALUES (?, ?, 'user', ?, 0, ?, ?)
  `).run(crypto.randomUUID(), ticketId, `${user.fullName} (${user.accountCode})`, message, now);

  const nextStatus = String(ticketRow.status) === 'resolved' ? 'open' : String(ticketRow.status);
  db.prepare(`UPDATE support_tickets SET status = ?, updated_at = ? WHERE id = ?`).run(
    nextStatus,
    now,
    ticketId,
  );

  let aiError: string | null = null;
  let recommendEscalation = nextStatus === 'escalated_human';

  if (nextStatus !== 'escalated_human') {
    const settings = getPlatformSettings();
    const priorMsgs = db
      .prepare(`SELECT sender_role, content FROM support_messages WHERE ticket_id = ? ORDER BY created_at ASC`)
      .all(ticketId) as Array<{ sender_role: string; content: string }>;

    try {
      const ai = await generateSupportAssistantReply({
        history: priorMsgs.slice(0, -1).map((m) => ({
          senderRole: m.sender_role,
          content: m.content,
        })),
        userMessage: message,
        context: {
          userAccountCode: user.accountCode,
          userVerifiedDepositUsd: getUserVerifiedCumulativeDepositUsd(user.id),
          userUnlockedTier: user.unlockedTier,
          userActivatedMiningLevel: user.activatedMiningLevel,
          humanAgentAvailable: settings.humanSupportAvailable,
          settings,
        },
      });
      recommendEscalation = ai.recommendEscalation;
      db.prepare(`
        INSERT INTO support_messages (id, ticket_id, sender_role, sender_label, is_ai_generated, content, created_at)
        VALUES (?, ?, 'ai_assistant', 'CCI AI Support Assistant (AI-Generated)', 1, ?, ?)
      `).run(crypto.randomUUID(), ticketId, ai.reply, new Date().toISOString());
    } catch (err) {
      aiError =
        err instanceof Error ? err.message : 'AI assistant error; you may escalate to a human agent.';
    }
  }

  let emailDelivery: { status: string; error: string | null } | null = null;
  if (nextStatus === 'escalated_human' || recommendEscalation) {
    emailDelivery = await sendAdminNotificationEmail({
      emailType: 'admin_support_ticket',
      userId: user.id,
      replyTo: user.email,
      subject: `CCI Support Follow-Up (${String(ticketRow.ticket_number)}): ${String(ticketRow.subject)}`,
      headline:
        nextStatus === 'escalated_human'
          ? 'Customer Reply on Escalated Ticket'
          : 'Support Ticket Recommended for Human Escalation',
      badgeLabel: nextStatus === 'escalated_human' ? 'HUMAN DESK REPLY' : 'ESCALATION RECOMMENDED',
      reference: String(ticketRow.ticket_number),
      submittedAt: now,
      details: [
        { label: 'CCI User ID', value: user.accountCode },
        { label: 'Customer Email', value: user.email },
        { label: 'Category', value: String(ticketRow.category) },
        { label: 'Subject', value: String(ticketRow.subject) },
      ],
      messageBody: message,
      baseUrl: getAppBaseUrl(req),
    }).catch((err) => ({
      id: '',
      status: 'failed',
      error: err instanceof Error ? err.message : 'Email notification failed.',
    }));
  }

  const tickets = getSupportTicketsForUser(user.id);
  const ticket = tickets.find((t) => t.id === ticketId) || null;
  res.json({
    ok: true,
    ticket,
    recommendEscalation,
    aiError,
    ...(emailDelivery
      ? {
          emailDelivered: emailDelivery.status === 'sent',
          emailDeliveryStatus: emailDelivery.status,
          emailDeliveryError: emailDelivery.error,
        }
      : {}),
  });
});

app.post('/api/support/tickets/:id/escalate', requireAuth, async (req: AuthedRequest, res: Response) => {
  const user = req.user!;
  const ticketId = String(req.params.id || '');
  const row = db
    .prepare(`SELECT * FROM support_tickets WHERE id = ? AND user_id = ?`)
    .get(ticketId, user.id) as Record<string, unknown> | undefined;
  if (!row) {
    res.status(404).json({ error: 'Support ticket not found.' });
    return;
  }

  const now = new Date().toISOString();
  const settings = getPlatformSettings();
  runInTransaction(() => {
    db.prepare(`UPDATE support_tickets SET status = 'escalated_human', updated_at = ? WHERE id = ?`).run(
      now,
      ticketId,
    );
    addNotification(
      user.id,
      `Support Ticket Escalated`,
      `Ticket ${String(row.ticket_number)} has been escalated to CCI Human Support (${settings.humanSupportAvailable ? 'Agent Available' : 'Queued for Next Available Agent'}).`,
      'support',
      String(row.ticket_number),
      'Escalated to Human Support',
    );
  });

  const latestUserMsg = db
    .prepare(
      `SELECT content FROM support_messages WHERE ticket_id = ? AND sender_role = 'user' ORDER BY created_at DESC LIMIT 1`,
    )
    .get(ticketId) as { content: string } | undefined;

  const escNotif = createAdminActivityNotification({
    notificationType: 'support_ticket',
    severity: 'critical',
    userId: user.id,
    userAccountCode: user.accountCode,
    userEmail: user.email,
    userName: user.fullName,
    reference: String(row.ticket_number),
    title: `Customer Escalated Ticket (${String(row.ticket_number)})`,
    summary: `${user.accountCode} (${user.email}) escalated "${String(row.subject)}" to Human Support.`,
    idempotencyKey: `support_escalate_notif:${ticketId}`,
  });

  const emailDelivery = await sendAdminNotificationEmail({
    emailType: 'admin_support_ticket',
    userId: user.id,
    replyTo: user.email,
    subject: `URGENT Escalation (${String(row.ticket_number)}): ${String(row.subject)}`,
    headline: 'Customer Escalated Ticket to Human Support',
    badgeLabel: 'ESCALATED TO HUMAN',
    reference: String(row.ticket_number),
    submittedAt: now,
    details: [
      { label: 'CCI User ID', value: user.accountCode },
      { label: 'Customer Email', value: user.email },
      { label: 'Category', value: String(row.category) },
      { label: 'Subject', value: String(row.subject) },
    ],
    messageBody: latestUserMsg?.content || '(See full ticket conversation inside Admin Console -> Customer Care Desk)',
    baseUrl: getAppBaseUrl(req),
    idempotencyKey: `support_escalate_email:${ticketId}`,
  }).catch((err) => ({
    id: '',
    status: 'failed' as const,
    error: err instanceof Error ? err.message : 'Email notification failed.',
  }));

  updateAdminActivityNotificationEmailStatus(escNotif.id, emailDelivery.status);
  emitAdminEvent('admin_activity_update', {
    type: 'support_ticket',
    reference: String(row.ticket_number),
  });

  const tickets = getSupportTicketsForUser(user.id);
  res.json({
    ok: true,
    ticket: tickets.find((t) => t.id === ticketId) || null,
    emailDelivered: emailDelivery.status === 'sent',
    emailDeliveryStatus: emailDelivery.status,
    emailDeliveryError: emailDelivery.error,
  });
});

app.get('/api/admin/support/tickets', requireAdmin, (_req: AuthedRequest, res: Response) => {
  const settings = getPlatformSettings();
  res.json({
    tickets: getAllSupportTicketsForAdmin(),
    humanAgentAvailable: settings.humanSupportAvailable,
  });
});

app.post('/api/admin/support/tickets/:id/reply', requireAdmin, async (req: AuthedRequest, res: Response) => {
  const admin = req.user!;
  const ticketId = String(req.params.id || '');
  const content = typeof req.body?.content === 'string' ? req.body.content.trim() : '';
  const status =
    req.body?.status === 'resolved' || req.body?.status === 'open' || req.body?.status === 'escalated_human'
      ? req.body.status
      : 'escalated_human';
  const ip = getClientIp(req);

  if (content.length < 2) {
    res.status(400).json({ error: 'Reply message is required.' });
    return;
  }

  const ticketRow = db
    .prepare(`SELECT * FROM support_tickets WHERE id = ?`)
    .get(ticketId) as Record<string, unknown> | undefined;
  if (!ticketRow) {
    res.status(404).json({ error: 'Support ticket not found.' });
    return;
  }

  const now = new Date().toISOString();
  runInTransaction(() => {
    db.prepare(`
      INSERT INTO support_messages (id, ticket_id, sender_role, sender_label, is_ai_generated, content, created_at)
      VALUES (?, ?, 'human_agent', 'CCI Human Support Agent', 0, ?, ?)
    `).run(crypto.randomUUID(), ticketId, content, now);

    db.prepare(`UPDATE support_tickets SET status = ?, updated_at = ? WHERE id = ?`).run(
      status,
      now,
      ticketId,
    );

    if (ticketRow.user_id) {
      addNotification(
        String(ticketRow.user_id),
        `Customer Care Reply (${String(ticketRow.ticket_number)})`,
        `A human support agent replied to ticket ${String(ticketRow.ticket_number)}.`,
        'support',
        String(ticketRow.ticket_number),
        status === 'resolved' ? 'Resolved' : 'Agent Replied',
      );
    }

    addAuditLog(
      admin.id,
      admin.email,
      'ADMIN_SUPPORT_TICKET_REPLY',
      ticketRow.user_id ? String(ticketRow.user_id) : null,
      `Replied to support ticket ${String(ticketRow.ticket_number)} (Status: ${status}).`,
      ip,
      {
        targetAccountCode: ticketRow.user_account_code ? String(ticketRow.user_account_code) : null,
        reference: String(ticketRow.ticket_number),
      },
    );
  });

  if (ticketRow.user_id) {
    emitUserEvent(String(ticketRow.user_id), 'dashboard_refresh', {
      source: 'support_agent_reply',
      reference: String(ticketRow.ticket_number),
    });
  }

  let recipientEmail: string | null = ticketRow.guest_email ? String(ticketRow.guest_email) : null;
  if (!recipientEmail && ticketRow.user_id) {
    const uRow = db
      .prepare(`SELECT email FROM users WHERE id = ?`)
      .get(String(ticketRow.user_id)) as { email: string } | undefined;
    if (uRow?.email) recipientEmail = uRow.email;
  }

  let customerEmailDelivery: { status: string; error: string | null } | null = null;
  if (recipientEmail && !recipientEmail.endsWith('.invalid')) {
    customerEmailDelivery = await sendSupportReplyCustomerNotification({
      userId: ticketRow.user_id ? String(ticketRow.user_id) : null,
      recipientEmail,
      ticketNumber: String(ticketRow.ticket_number),
      subject: String(ticketRow.subject),
      statusLabel:
        status === 'resolved'
          ? 'Resolved'
          : status === 'escalated_human'
            ? 'Human Agent Responded'
            : 'Open',
      replyMessage: content,
      baseUrl: getAppBaseUrl(req),
    }).catch((err) => ({
      id: '',
      status: 'failed',
      error: err instanceof Error ? err.message : 'Customer notification email failed.',
    }));
  }

  res.json({
    ok: true,
    emailDelivered: customerEmailDelivery?.status === 'sent',
    emailDeliveryStatus: customerEmailDelivery?.status || 'skipped',
    emailDeliveryError: customerEmailDelivery?.error || null,
  });
});

app.post('/api/admin/support/availability', requireAdmin, (req: AuthedRequest, res: Response) => {
  const admin = req.user!;
  const available = Boolean(req.body?.humanSupportAvailable);
  const ip = getClientIp(req);
  const now = new Date().toISOString();

  runInTransaction(() => {
    db.prepare(`UPDATE platform_settings SET human_support_available = ?, updated_at = ? WHERE id = 'default'`).run(
      available ? 1 : 0,
      now,
    );
    addAuditLog(
      admin.id,
      admin.email,
      'ADMIN_SUPPORT_AVAILABILITY_UPDATED',
      null,
      `Human Support Agent availability set to ${available ? 'ONLINE' : 'OFFLINE'}.`,
      ip,
    );
  });

  res.json({ ok: true, humanSupportAvailable: available });
});

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`CCI Platform server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start CCI server:', err);
  process.exit(1);
});
