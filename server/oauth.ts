import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Request } from 'express';
import { db, sha256Hex } from './db.ts';

export interface FirebaseClientConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  appId: string;
  storageBucket?: string;
  messagingSenderId?: string;
  oAuthClientId?: string;
}

let cachedFirebaseConfig: { mtimeMs: number; config: FirebaseClientConfig | null } | null = null;

export function getFirebaseClientConfig(): FirebaseClientConfig | null {
  try {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (!fs.existsSync(configPath)) return null;
    const stat = fs.statSync(configPath);
    if (cachedFirebaseConfig && cachedFirebaseConfig.mtimeMs === stat.mtimeMs) {
      return cachedFirebaseConfig.config;
    }
    const raw = JSON.parse(fs.readFileSync(configPath, 'utf8')) as Partial<FirebaseClientConfig>;
    if (!raw.apiKey || !raw.authDomain || !raw.projectId || !raw.appId) {
      cachedFirebaseConfig = { mtimeMs: stat.mtimeMs, config: null };
      return null;
    }
    const config: FirebaseClientConfig = {
      apiKey: String(raw.apiKey).trim(),
      authDomain: String(raw.authDomain).trim(),
      projectId: String(raw.projectId).trim(),
      appId: String(raw.appId).trim(),
      storageBucket: raw.storageBucket ? String(raw.storageBucket).trim() : undefined,
      messagingSenderId: raw.messagingSenderId ? String(raw.messagingSenderId).trim() : undefined,
      oAuthClientId: raw.oAuthClientId ? String(raw.oAuthClientId).trim() : undefined,
    };
    cachedFirebaseConfig = { mtimeMs: stat.mtimeMs, config };
    return config;
  } catch {
    return null;
  }
}

interface JwkEntry {
  kty: string;
  kid: string;
  use?: string;
  alg?: string;
  n?: string;
  e?: string;
  crv?: string;
  x?: string;
  y?: string;
}

const jwksCache = new Map<string, { fetchedAt: number; keys: JwkEntry[] }>();

async function getRemoteJwks(jwksUrl: string, forceRefresh = false): Promise<JwkEntry[]> {
  const cached = jwksCache.get(jwksUrl);
  if (!forceRefresh && cached && Date.now() - cached.fetchedAt < 15 * 60 * 1000) {
    return cached.keys;
  }
  const res = await fetch(jwksUrl, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) {
    throw new Error(`Unable to fetch identity provider public keys (${res.status}).`);
  }
  const data = (await res.json()) as { keys?: JwkEntry[] };
  const keys = Array.isArray(data.keys) ? data.keys : [];
  jwksCache.set(jwksUrl, { fetchedAt: Date.now(), keys });
  return keys;
}

function timingSafeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

async function verifyRs256JwtWithJwks<T extends Record<string, unknown>>(
  token: string,
  jwksUrl: string,
): Promise<T> {
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed identity token.');
  }
  const [headerB64, payloadB64, sigB64] = parts;
  const header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8')) as {
    kid?: string;
    alg?: string;
  };
  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Unsupported identity token signing algorithm or missing key ID.');
  }

  let keys = await getRemoteJwks(jwksUrl, false);
  let matchingKey = keys.find((k) => k.kid === header.kid);
  if (!matchingKey) {
    keys = await getRemoteJwks(jwksUrl, true);
    matchingKey = keys.find((k) => k.kid === header.kid);
  }
  if (!matchingKey) {
    throw new Error('No matching signing key found for identity token.');
  }

  const publicKey = crypto.createPublicKey({
    key: matchingKey as unknown as crypto.JsonWebKey,
    format: 'jwk',
  });
  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();

  const signature = Buffer.from(sigB64, 'base64url');
  if (!verifier.verify(publicKey, signature)) {
    throw new Error('Identity token cryptographic signature verification failed.');
  }

  return JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as T;
}

export async function verifyFirebaseGoogleIdToken(idToken: string): Promise<{
  sub: string;
  firebaseUid: string;
  email: string;
  name: string;
  emailVerified: boolean;
}> {
  const fbConfig = getFirebaseClientConfig();
  const projectId = fbConfig?.projectId || process.env.FIREBASE_PROJECT_ID?.trim();
  if (!projectId) {
    throw new Error('Google Sign-In client configuration is missing on the server.');
  }

  const claims = await verifyRs256JwtWithJwks<{
    iss?: string;
    aud?: string;
    exp?: number;
    iat?: number;
    auth_time?: number;
    sub?: string;
    email?: string;
    email_verified?: boolean;
    name?: string;
    firebase?: {
      sign_in_provider?: string;
      identities?: Record<string, string[]>;
    };
  }>(
    idToken,
    'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com',
  );

  const expectedIssuer = `https://securetoken.google.com/${projectId}`;
  if (!claims.iss || !timingSafeStringEqual(claims.iss, expectedIssuer)) {
    throw new Error('Invalid Firebase Google token issuer.');
  }
  if (!claims.aud || !timingSafeStringEqual(claims.aud, projectId)) {
    throw new Error('Firebase Google token project audience mismatch.');
  }
  if (!claims.exp || claims.exp * 1000 <= Date.now()) {
    throw new Error('Expired Google sign-in token. Please try again.');
  }
  if (claims.iat && claims.iat * 1000 > Date.now() + 120_000) {
    throw new Error('Google sign-in token issued-at timestamp is invalid.');
  }
  if (claims.auth_time && claims.auth_time * 1000 > Date.now() + 120_000) {
    throw new Error('Google sign-in token auth_time timestamp is invalid.');
  }
  if (!claims.sub || claims.sub.length > 128) {
    throw new Error('Google sign-in token missing valid subject identifier.');
  }
  if (claims.firebase?.sign_in_provider !== 'google.com') {
    throw new Error('Identity token was not issued via Google authentication.');
  }
  if (!claims.email) {
    throw new Error('Google sign-in token did not include a verified email address.');
  }

  const googleProviderUid = claims.firebase?.identities?.['google.com']?.[0]?.trim();
  const immutableGoogleSub = googleProviderUid || claims.sub;

  return {
    sub: immutableGoogleSub,
    firebaseUid: claims.sub,
    email: claims.email.trim().toLowerCase(),
    name: claims.name?.trim() || claims.email.split('@')[0],
    emailVerified: claims.email_verified === true,
  };
}

function normalizeOriginUrl(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed || trimmed === 'MY_APP_URL') return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

function isTrustedRequestHost(host: string): boolean {
  const cleanHost = host.toLowerCase().split(':')[0];
  return (
    cleanHost === 'localhost' ||
    cleanHost === '127.0.0.1' ||
    cleanHost.endsWith('.run.app')
  );
}

export function getAppBaseUrl(req?: Request): string {
  if (req) {
    const fwdHost = (req.headers['x-forwarded-host'] as string | undefined)?.split(',')[0]?.trim();
    const rawHost = fwdHost || req.get('host') || '';
    if (rawHost && isTrustedRequestHost(rawHost)) {
      const fwdProto = (req.headers['x-forwarded-proto'] as string | undefined)?.split(',')[0]?.trim();
      const proto = rawHost.endsWith('.run.app') ? 'https' : fwdProto || req.protocol || 'http';
      return `${proto}://${rawHost}`;
    }
  }
  return (
    normalizeOriginUrl(process.env.APP_URL) ||
    normalizeOriginUrl(process.env.APP_SHARED_URL) ||
    'http://localhost:3002'
  );
}

export function getKnownRuntimeOrigins(req?: Request): {
  currentOrigin: string;
  devOrigin: string;
  sharedOrigin: string;
} {
  const currentOrigin = getAppBaseUrl(req);
  const envDev = normalizeOriginUrl(process.env.APP_URL);
  const envShared = normalizeOriginUrl(process.env.APP_SHARED_URL);

  const devOrigin =
    envDev ||
    (currentOrigin.includes('ais-dev-') ? currentOrigin : currentOrigin.replace('ais-pre-', 'ais-dev-'));
  const sharedOrigin =
    envShared ||
    (currentOrigin.includes('ais-pre-') ? currentOrigin : currentOrigin.replace('ais-dev-', 'ais-pre-'));

  return { currentOrigin, devOrigin, sharedOrigin };
}

export function createOAuthState(params: {
  provider: 'google' | 'apple';
  redirectUri: string;
  linkUserId?: string | null;
  flowMode?: 'popup' | 'redirect';
}): { state: string; nonce: string; codeVerifier: string } {
  const now = Date.now();
  // Prune expired state tokens (> 10 minutes)
  db.prepare(`DELETE FROM oauth_states WHERE created_at < ?`).run(now - 10 * 60 * 1000);

  const state = crypto.randomBytes(24).toString('base64url');
  const nonce = crypto.randomBytes(24).toString('base64url');
  const codeVerifier = crypto.randomBytes(32).toString('base64url');

  db.prepare(`
    INSERT INTO oauth_states (state, provider, nonce, code_verifier, redirect_uri, link_user_id, flow_mode, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    state,
    params.provider,
    nonce,
    codeVerifier,
    params.redirectUri,
    params.linkUserId || null,
    params.flowMode || 'popup',
    now,
  );

  return { state, nonce, codeVerifier };
}

export function consumeOAuthState(
  state: string,
  expectedProvider: 'google' | 'apple',
): {
  valid: boolean;
  nonce?: string;
  codeVerifier?: string | null;
  redirectUri?: string;
  linkUserId?: string | null;
  flowMode?: 'popup' | 'redirect';
} {
  if (!state || state.length > 256) return { valid: false };
  const row = db
    .prepare(`SELECT * FROM oauth_states WHERE state = ?`)
    .get(state) as Record<string, unknown> | undefined;

  if (!row) return { valid: false };
  db.prepare(`DELETE FROM oauth_states WHERE state = ?`).run(state);

  if (String(row.provider) !== expectedProvider) return { valid: false };
  if (Date.now() - Number(row.created_at) > 10 * 60 * 1000) return { valid: false };

  return {
    valid: true,
    nonce: String(row.nonce),
    codeVerifier: row.code_verifier ? String(row.code_verifier) : null,
    redirectUri: String(row.redirect_uri),
    linkUserId: row.link_user_id ? String(row.link_user_id) : null,
    flowMode: row.flow_mode === 'redirect' ? 'redirect' : 'popup',
  };
}

export function createOAuthHandoff(payload: Record<string, unknown>): string {
  const now = new Date();
  db.prepare(`DELETE FROM oauth_handoffs WHERE used = 1 OR expires_at < ?`).run(now.toISOString());

  const rawCode = crypto.randomBytes(24).toString('base64url');
  const expiresAt = new Date(now.getTime() + 90 * 1000).toISOString();
  db.prepare(`
    INSERT INTO oauth_handoffs (code_hash, payload_json, expires_at, used, created_at)
    VALUES (?, ?, ?, 0, ?)
  `).run(sha256Hex(rawCode), JSON.stringify(payload), expiresAt, now.toISOString());

  return rawCode;
}

export function consumeOAuthHandoff(rawCode: string): Record<string, unknown> | null {
  if (!rawCode || rawCode.length > 256) return null;
  const codeHash = sha256Hex(rawCode);
  const row = db
    .prepare(`SELECT * FROM oauth_handoffs WHERE code_hash = ? AND used = 0`)
    .get(codeHash) as { payload_json: string; expires_at: string } | undefined;

  if (!row) return null;
  db.prepare(`UPDATE oauth_handoffs SET used = 1 WHERE code_hash = ?`).run(codeHash);

  if (new Date(row.expires_at).getTime() < Date.now()) {
    return null;
  }
  return JSON.parse(row.payload_json) as Record<string, unknown>;
}

export function isGoogleClientIdConfigured(): boolean {
  return Boolean(process.env.GOOGLE_CLIENT_ID?.trim());
}

export function isGoogleOAuthConfigured(): boolean {
  return Boolean(process.env.GOOGLE_CLIENT_ID?.trim() && process.env.GOOGLE_CLIENT_SECRET?.trim());
}

export function isAppleOAuthConfigured(): boolean {
  return Boolean(process.env.APPLE_CLIENT_ID?.trim());
}

export function isAppleServerTokenConfigured(): boolean {
  return Boolean(
    process.env.APPLE_CLIENT_ID?.trim() &&
      process.env.APPLE_TEAM_ID?.trim() &&
      process.env.APPLE_KEY_ID?.trim() &&
      process.env.APPLE_PRIVATE_KEY?.trim(),
  );
}

export function buildGoogleAuthUrl(
  redirectUri: string,
  options?: { linkUserId?: string | null; flowMode?: 'popup' | 'redirect' },
): string {
  const { state, nonce, codeVerifier } = createOAuthState({
    provider: 'google',
    redirectUri,
    linkUserId: options?.linkUserId,
    flowMode: options?.flowMode,
  });
  const codeChallenge = crypto.createHash('sha256').update(codeVerifier).digest('base64url');
  const params = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID!.trim(),
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'openid email profile',
    state,
    nonce,
    code_challenge: codeChallenge,
    code_challenge_method: 'S256',
    prompt: 'select_account',
    access_type: 'online',
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

export function buildAppleAuthUrl(
  redirectUri: string,
  options?: { linkUserId?: string | null; flowMode?: 'popup' | 'redirect' },
): string {
  const { state, nonce } = createOAuthState({
    provider: 'apple',
    redirectUri,
    linkUserId: options?.linkUserId,
    flowMode: options?.flowMode,
  });
  const params = new URLSearchParams({
    client_id: process.env.APPLE_CLIENT_ID!.trim(),
    redirect_uri: redirectUri,
    response_type: 'code id_token',
    response_mode: 'form_post',
    scope: 'name email',
    state,
    nonce,
  });
  return `https://appleid.apple.com/auth/authorize?${params.toString()}`;
}

export async function verifyGoogleIdToken(
  idToken: string,
  expectedNonce?: string | null,
): Promise<{ sub: string; email: string; name: string; emailVerified: boolean }> {
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
  if (!clientId) {
    throw new Error('Google Client ID is not configured on the server.');
  }

  const claims = await verifyRs256JwtWithJwks<{
    iss?: string;
    aud?: string;
    exp?: number;
    iat?: number;
    nonce?: string;
    sub?: string;
    email?: string;
    email_verified?: boolean;
    name?: string;
  }>(idToken, 'https://www.googleapis.com/oauth2/v3/certs');

  if (claims.iss !== 'https://accounts.google.com' && claims.iss !== 'accounts.google.com') {
    throw new Error('Invalid Google ID token issuer.');
  }
  if (!claims.aud || !timingSafeStringEqual(claims.aud, clientId)) {
    throw new Error('Google ID token audience mismatch.');
  }
  if (!claims.exp || claims.exp * 1000 <= Date.now()) {
    throw new Error('Expired Google ID token.');
  }
  if (claims.iat && claims.iat * 1000 > Date.now() + 120_000) {
    throw new Error('Google ID token issued-at timestamp is invalid.');
  }
  if (expectedNonce) {
    if (!claims.nonce || !timingSafeStringEqual(claims.nonce, expectedNonce)) {
      throw new Error('Google ID token replay protection check failed (nonce mismatch).');
    }
  }
  if (!claims.sub || !claims.email) {
    throw new Error('Google ID token did not contain required identity claims.');
  }

  return {
    sub: claims.sub,
    email: claims.email.trim().toLowerCase(),
    name: claims.name?.trim() || claims.email.split('@')[0],
    emailVerified: claims.email_verified === true,
  };
}

export async function exchangeGoogleCode(
  code: string,
  redirectUri: string,
  codeVerifier?: string | null,
  expectedNonce?: string | null,
): Promise<{ sub: string; email: string; name: string; emailVerified: boolean }> {
  const params: Record<string, string> = {
    code,
    client_id: process.env.GOOGLE_CLIENT_ID!.trim(),
    client_secret: process.env.GOOGLE_CLIENT_SECRET!.trim(),
    redirect_uri: redirectUri,
    grant_type: 'authorization_code',
  };
  if (codeVerifier) {
    params.code_verifier = codeVerifier;
  }

  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params),
    signal: AbortSignal.timeout(10_000),
  });

  if (!tokenRes.ok) {
    throw new Error('Google authorization code exchange failed.');
  }

  const tokenData = (await tokenRes.json()) as { access_token?: string; id_token?: string };
  if (!tokenData.id_token) {
    throw new Error('Google did not return a signed OpenID identity token.');
  }

  // Cryptographically verify Google ID token (issuer, audience, expiry, nonce, RS256 JWKS signature)
  const verifiedClaims = await verifyGoogleIdToken(tokenData.id_token, expectedNonce);

  // Enrich display name from OIDC userinfo if absent in ID token
  if (tokenData.access_token && (!verifiedClaims.name || verifiedClaims.name === verifiedClaims.email.split('@')[0])) {
    try {
      const userRes = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
        headers: { Authorization: `Bearer ${tokenData.access_token}` },
        signal: AbortSignal.timeout(6000),
      });
      if (userRes.ok) {
        const profile = (await userRes.json()) as { name?: string };
        if (profile.name?.trim()) {
          verifiedClaims.name = profile.name.trim();
        }
      }
    } catch {
      // keep verified ID token claims
    }
  }

  return verifiedClaims;
}

export async function verifyAppleIdToken(
  idToken: string,
  expectedNonce?: string | null,
): Promise<{
  sub: string;
  email: string | null;
  emailVerified: boolean;
  isPrivateEmail: boolean;
}> {
  const appleClientId = process.env.APPLE_CLIENT_ID?.trim();
  if (!appleClientId) {
    throw new Error('Apple Services ID (APPLE_CLIENT_ID) is not configured on the server.');
  }

  const payload = await verifyRs256JwtWithJwks<{
    iss?: string;
    aud?: string;
    exp?: number;
    iat?: number;
    nonce?: string;
    sub?: string;
    email?: string;
    email_verified?: boolean | string;
    is_private_email?: boolean | string;
  }>(idToken, 'https://appleid.apple.com/auth/keys');

  if (payload.iss !== 'https://appleid.apple.com') {
    throw new Error('Invalid Apple ID token issuer.');
  }
  if (!payload.aud || !timingSafeStringEqual(payload.aud, appleClientId)) {
    throw new Error('Apple ID token audience mismatch.');
  }
  if (!payload.exp || payload.exp * 1000 <= Date.now()) {
    throw new Error('Expired Apple ID token.');
  }
  if (payload.iat && payload.iat * 1000 > Date.now() + 120_000) {
    throw new Error('Apple ID token issued-at timestamp is invalid.');
  }
  if (expectedNonce) {
    if (!payload.nonce || !timingSafeStringEqual(payload.nonce, expectedNonce)) {
      throw new Error('Apple ID token replay protection check failed (nonce mismatch).');
    }
  }
  if (!payload.sub) {
    throw new Error('Apple ID token missing subject identifier.');
  }

  const email = payload.email ? payload.email.trim().toLowerCase() : null;
  const emailVerified = payload.email_verified === true || payload.email_verified === 'true';
  const isPrivateEmail =
    payload.is_private_email === true ||
    payload.is_private_email === 'true' ||
    Boolean(email && email.endsWith('@privaterelay.appleid.com'));

  return {
    sub: payload.sub,
    email,
    emailVerified,
    isPrivateEmail,
  };
}

function generateAppleClientSecretJwt(): string {
  const clientId = process.env.APPLE_CLIENT_ID!.trim();
  const teamId = process.env.APPLE_TEAM_ID!.trim();
  const keyId = process.env.APPLE_KEY_ID!.trim();
  const rawPrivateKey = process.env.APPLE_PRIVATE_KEY!.replace(/\\n/g, '\n').trim();

  const header = Buffer.from(JSON.stringify({ alg: 'ES256', kid: keyId, typ: 'JWT' })).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const payload = Buffer.from(
    JSON.stringify({
      iss: teamId,
      iat: now,
      exp: now + 300,
      aud: 'https://appleid.apple.com',
      sub: clientId,
    }),
  ).toString('base64url');

  const signer = crypto.createSign('SHA256');
  signer.update(`${header}.${payload}`);
  signer.end();
  const signature = signer.sign({ key: rawPrivateKey, dsaEncoding: 'ieee-p1363' }).toString('base64url');
  return `${header}.${payload}.${signature}`;
}

export async function verifyAppleAuthorizationCodeIfConfigured(
  code: string,
  redirectUri: string,
): Promise<void> {
  if (!code || !isAppleServerTokenConfigured()) return;
  const clientSecret = generateAppleClientSecretJwt();
  const res = await fetch('https://appleid.apple.com/auth/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: process.env.APPLE_CLIENT_ID!.trim(),
      client_secret: clientSecret,
      code,
      grant_type: 'authorization_code',
      redirect_uri: redirectUri,
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) {
    throw new Error('Apple server-to-server authorization code verification failed.');
  }
}
