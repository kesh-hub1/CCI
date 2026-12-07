import crypto from 'node:crypto';
import type { Request, Response } from 'express';
import type { DeviceCategory, UserAccount } from '../shared/types.ts';
import {
  addNotification,
  createAdminActivityNotification,
  db,
  getDesignatedAdminEmail,
  recordLoginAttempt,
  sha256Hex,
  updateAdminActivityNotificationEmailStatus,
  upsertKnownDevice,
} from './db.ts';
import { sendAdminNotificationEmail, sendUserLoginSecurityEmail } from './mailer.ts';

export interface ParsedClientDevice {
  deviceCategory: DeviceCategory;
  browser: string;
  os: string;
  deviceLabel: string;
  rawUa: string;
}

export interface DeviceContext extends ParsedClientDevice {
  deviceHash: string;
  hasCookie: boolean;
}

export function getClientIp(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.length > 0) {
    return fwd.split(',')[0].trim();
  }
  return req.socket.remoteAddress || 'unknown';
}

export function getBaseUrlFromRequest(req: Request): string {
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https')
    .split(',')[0]
    .trim();
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '127.0.0.1:3000')
    .split(',')[0]
    .trim();
  return `${proto}://${host}`;
}

export function parseClientDevice(userAgentInput: string): ParsedClientDevice {
  const ua = (userAgentInput || '').trim();
  if (!ua) {
    return {
      deviceCategory: 'unknown',
      browser: 'Unknown Browser',
      os: 'Unknown OS',
      deviceLabel: 'Unknown Device',
      rawUa: 'Unknown UA',
    };
  }

  let os = 'Unknown OS';
  let deviceCategory: DeviceCategory = 'desktop';

  const isIpad = /iPad/i.test(ua) || (/Macintosh/i.test(ua) && /Mobile\/\w+/i.test(ua));
  const isIphone = /iPhone|iPod/i.test(ua);
  const isAndroid = /Android/i.test(ua);

  if (isIpad) {
    os = 'iPadOS';
    deviceCategory = 'tablet';
  } else if (isIphone) {
    os = 'iOS';
    deviceCategory = 'mobile';
  } else if (isAndroid) {
    os = 'Android';
    const isAndroidTablet = !/Mobile/i.test(ua) || /Tablet|SM-T|Tab/i.test(ua);
    deviceCategory = isAndroidTablet ? 'tablet' : 'mobile';
  } else if (/Windows NT 10\.0|Windows NT 11/i.test(ua)) {
    os = 'Windows';
    deviceCategory = 'desktop';
  } else if (/Windows/i.test(ua)) {
    os = 'Windows';
    deviceCategory = 'desktop';
  } else if (/CrOS/i.test(ua)) {
    os = 'ChromeOS';
    deviceCategory = 'desktop';
  } else if (/Macintosh|Mac OS X/i.test(ua)) {
    os = 'macOS';
    deviceCategory = 'desktop';
  } else if (/Linux|X11/i.test(ua)) {
    os = 'Linux';
    deviceCategory = 'desktop';
  } else if (/curl|node|undici|axios|python|fetch|postman/i.test(ua)) {
    os = 'Automated / API Client';
    deviceCategory = 'unknown';
  }

  let browser = 'Unknown Browser';
  if (/EdgA|EdgiOS|Edg\//i.test(ua)) {
    browser = 'Microsoft Edge';
  } else if (/OPR\/|Opera/i.test(ua)) {
    browser = 'Opera';
  } else if (/SamsungBrowser/i.test(ua)) {
    browser = 'Samsung Internet';
  } else if (/CriOS|Chrome\//i.test(ua) && !/Edg/i.test(ua)) {
    browser = 'Google Chrome';
  } else if (/FxiOS|Firefox\//i.test(ua)) {
    browser = 'Mozilla Firefox';
  } else if (/Safari\//i.test(ua) && !/Chrome|Chromium|CriOS|Android/i.test(ua)) {
    browser = 'Apple Safari';
  } else if (/AppleWebKit/i.test(ua) && (isIphone || isIpad)) {
    browser = 'iOS WebKit';
  } else if (/curl\//i.test(ua)) {
    browser = 'curl';
  } else if (/node|undici/i.test(ua)) {
    browser = 'Node HTTP Client';
  }

  const categoryLabel =
    deviceCategory === 'mobile'
      ? 'Mobile'
      : deviceCategory === 'tablet'
        ? 'Tablet'
        : deviceCategory === 'desktop'
          ? 'Desktop'
          : 'Unclassified';

  const deviceLabel = `${browser} · ${os} (${categoryLabel})`;
  return {
    deviceCategory,
    browser,
    os,
    deviceLabel,
    rawUa: ua.slice(0, 180),
  };
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  if (!cookieHeader) return {};
  const map: Record<string, string> = {};
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      map[key] = decodeURIComponent(val);
    }
  }
  return map;
}

export function ensureDeviceCookie(req: Request, res?: Response): {
  cookieId: string;
  hasCookie: boolean;
} {
  const cookies = parseCookies(req.headers.cookie);
  const existing = cookies['cci_device_id'];
  if (existing && /^[A-Za-z0-9_-]{24,80}$/.test(existing)) {
    return { cookieId: existing, hasCookie: true };
  }

  const fresh = crypto.randomBytes(24).toString('base64url');
  if (res) {
    const isHttps =
      req.secure ||
      String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https';
    const attrs = isHttps
      ? 'Path=/; Max-Age=31536000; HttpOnly; Secure; SameSite=None; Partitioned'
      : 'Path=/; Max-Age=31536000; HttpOnly; SameSite=Lax';
    res.append('Set-Cookie', `cci_device_id=${encodeURIComponent(fresh)}; ${attrs}`);
  }
  return { cookieId: fresh, hasCookie: false };
}

export function resolveDeviceContext(req: Request, res?: Response): DeviceContext {
  const ua = String(req.headers['user-agent'] || '');
  const parsed = parseClientDevice(ua);
  const { cookieId, hasCookie } = ensureDeviceCookie(req, res);

  // Privacy-preserving, IP-independent device identifier: uses first-party HttpOnly cookie
  // (existing or newly issued on this response) so subsequent logins from the same browser/device
  // match immediately without triggering a duplicate new-device alert.
  const deviceHash =
    hasCookie || Boolean(res)
      ? sha256Hex(`cid:${cookieId}|${parsed.deviceCategory}|${parsed.os}|${parsed.browser}`)
      : sha256Hex(`ua:${parsed.deviceCategory}|${parsed.os}|${parsed.browser}|${parsed.rawUa.slice(0, 120)}`);

  return {
    ...parsed,
    deviceHash,
    hasCookie,
  };
}

export function getAdminUserId(): string | null {
  const adminEmail = getDesignatedAdminEmail();
  const row = db
    .prepare(`SELECT id FROM users WHERE LOWER(email) = ? OR role = 'admin' ORDER BY CASE WHEN LOWER(email) = ? THEN 0 ELSE 1 END LIMIT 1`)
    .get(adminEmail, adminEmail) as { id: string } | undefined;
  return row?.id || null;
}

export async function handleRegistrationActivity(params: {
  req: Request;
  res: Response;
  user: UserAccount;
  authMethod: 'email' | 'google' | 'apple';
  emitAdminEvent: () => void;
}): Promise<void> {
  const device = resolveDeviceContext(params.req, params.res);
  const ip = getClientIp(params.req);
  const baseUrl = getBaseUrlFromRequest(params.req);
  const methodLabel =
    params.authMethod === 'google'
      ? 'Google OAuth'
      : params.authMethod === 'apple'
        ? 'Apple Sign-In'
        : 'Email & Password';

  // Seed recognized device and record the initial login event idempotently
  upsertKnownDevice({
    userId: params.user.id,
    deviceHash: device.deviceHash,
    deviceCategory: device.deviceCategory,
    browser: device.browser,
    os: device.os,
    deviceLabel: device.deviceLabel,
  });

  recordLoginAttempt(params.user.id, params.authMethod, ip, device.rawUa, true, {
    deviceCategory: device.deviceCategory,
    browser: device.browser,
    os: device.os,
    deviceLabel: device.deviceLabel,
    deviceHash: device.deviceHash,
    isNewDevice: false,
    idempotencyKey: `reg_login:${params.user.id}`,
  });

  const adminUserId = getAdminUserId();
  const regNotif = createAdminActivityNotification({
    notificationType: 'registration',
    severity: 'info',
    userId: params.user.id,
    userAccountCode: params.user.accountCode,
    userEmail: params.user.email,
    userName: params.user.fullName,
    authMethod: methodLabel,
    deviceCategory: device.deviceCategory,
    browser: device.browser,
    os: device.os,
    deviceLabel: device.deviceLabel,
    reference: params.user.accountCode,
    title: `New Account Registered: ${params.user.accountCode}`,
    summary: `${params.user.fullName} (${params.user.email}) registered via ${methodLabel} from ${device.deviceLabel}.`,
    idempotencyKey: `admin_reg_notif:${params.user.id}`,
  });

  if (regNotif.created && adminUserId) {
    addNotification(
      adminUserId,
      `New CCI Registration (${params.user.accountCode})`,
      `${params.user.fullName} registered via ${methodLabel} (${device.deviceLabel}).`,
      'system',
      params.user.accountCode,
      'Registered',
    );
  }

  const emailRes = await sendAdminNotificationEmail({
    emailType: 'admin_registration_alert',
    userId: params.user.id,
    subject: `CCI New Account Registration — ${params.user.accountCode} (${methodLabel})`,
    headline: 'New CCI User Account Created',
    badgeLabel: 'New Registration',
    reference: params.user.accountCode,
    submittedAt: params.user.createdAt,
    baseUrl,
    idempotencyKey: `admin_reg_email:${params.user.id}`,
    details: [
      { label: 'CCI User ID', value: params.user.accountCode },
      { label: 'Full Name', value: params.user.fullName },
      { label: 'Email Address', value: params.user.email },
      { label: 'Email Verification', value: params.user.emailVerified ? 'Verified' : 'Pending Verification' },
      { label: 'Registration Method', value: methodLabel },
      { label: 'Account Status', value: 'Active ($0.00 Initial Balance)' },
      { label: 'Device Environment', value: device.deviceLabel },
    ],
  });
  updateAdminActivityNotificationEmailStatus(regNotif.id, emailRes.status);

  params.emitAdminEvent();
}

export async function handleSuccessfulLoginActivity(params: {
  req: Request;
  res: Response;
  user: UserAccount;
  authMethod: string;
  emitAdminEvent: () => void;
  idempotencyKey?: string | null;
}): Promise<{
  loginId: string;
  isNewDevice: boolean;
  device: DeviceContext;
}> {
  const device = resolveDeviceContext(params.req, params.res);
  const ip = getClientIp(params.req);
  const baseUrl = getBaseUrlFromRequest(params.req);
  const nowIso = new Date().toISOString();

  const knownRes = upsertKnownDevice({
    userId: params.user.id,
    deviceHash: device.deviceHash,
    deviceCategory: device.deviceCategory,
    browser: device.browser,
    os: device.os,
    deviceLabel: device.deviceLabel,
  });

  const loginRec = recordLoginAttempt(params.user.id, params.authMethod, ip, device.rawUa, true, {
    deviceCategory: device.deviceCategory,
    browser: device.browser,
    os: device.os,
    deviceLabel: device.deviceLabel,
    deviceHash: device.deviceHash,
    isNewDevice: knownRes.isNewDevice,
    idempotencyKey: params.idempotencyKey ?? null,
  });

  // Do not emit duplicate notifications/emails if this login event was already processed
  if (!loginRec.inserted) {
    return {
      loginId: loginRec.id,
      isNewDevice: knownRes.isNewDevice,
      device,
    };
  }

  const methodLower = params.authMethod.toLowerCase();
  const methodLabel = methodLower.includes('google')
    ? 'Google OAuth'
    : methodLower.includes('apple')
      ? 'Apple Sign-In'
      : methodLower.includes('admin')
        ? 'Administrator Sign-In'
        : 'Email & Password';

  // Trigger user in-app notification + admin alert for unrecognized/new devices
  if (knownRes.isNewDevice) {
    addNotification(
      params.user.id,
      'New Device Sign-In Detected',
      `A new ${device.deviceCategory} sign-in occurred using ${device.browser} on ${device.os} via ${methodLabel}. If this was not you, review Profile & Security immediately.`,
      'security',
      loginRec.id.slice(0, 8).toUpperCase(),
      'New Device',
    );

    const adminNotif = createAdminActivityNotification({
      notificationType: 'new_device',
      severity: 'warning',
      userId: params.user.id,
      userAccountCode: params.user.accountCode,
      userEmail: params.user.email,
      userName: params.user.fullName,
      authMethod: methodLabel,
      deviceCategory: device.deviceCategory,
      browser: device.browser,
      os: device.os,
      deviceLabel: device.deviceLabel,
      reference: params.user.accountCode,
      title: `New-Device Sign-In: ${params.user.accountCode}`,
      summary: `${params.user.email} signed in from an unseen environment (${device.deviceLabel}) via ${methodLabel}.`,
      idempotencyKey: `admin_new_dev:${loginRec.id}`,
    });

    const adminUserId = getAdminUserId();
    if (adminNotif.created && adminUserId && adminUserId !== params.user.id) {
      addNotification(
        adminUserId,
        `New-Device Sign-In (${params.user.accountCode})`,
        `${params.user.email} signed in from a new ${device.deviceCategory} (${device.browser} / ${device.os}).`,
        'security',
        params.user.accountCode,
        'New Device',
      );
    }

    const adminEmailRes = await sendAdminNotificationEmail({
      emailType: 'admin_security_alert',
      userId: params.user.id,
      subject: `CCI New-Device Sign-In Alert — ${params.user.accountCode}`,
      headline: 'Unrecognised / New Device Sign-In Recorded',
      badgeLabel: 'New Device Login',
      reference: params.user.accountCode,
      submittedAt: nowIso,
      baseUrl,
      idempotencyKey: `admin_new_dev_email:${loginRec.id}`,
      details: [
        { label: 'CCI User ID', value: params.user.accountCode },
        { label: 'Account Email', value: params.user.email },
        { label: 'Auth Method', value: methodLabel },
        { label: 'Device Category', value: device.deviceCategory },
        { label: 'Browser & OS', value: `${device.browser} on ${device.os}` },
        { label: 'Device Environment', value: device.deviceLabel },
      ],
    });
    updateAdminActivityNotificationEmailStatus(adminNotif.id, adminEmailRes.status);
  }

  // Send user login security alert email ONLY on successful auth & verified email
  await sendUserLoginSecurityEmail({
    userId: params.user.id,
    recipientEmail: params.user.email,
    emailVerified: params.user.emailVerified,
    accountCode: params.user.accountCode,
    fullName: params.user.fullName,
    authMethodLabel: methodLabel,
    deviceCategory: device.deviceCategory,
    browser: device.browser,
    os: device.os,
    deviceLabel: device.deviceLabel,
    isNewDevice: knownRes.isNewDevice,
    signedInAt: nowIso,
    baseUrl,
    idempotencyKey: `user_login_email:${loginRec.id}`,
  });

  params.emitAdminEvent();
  return {
    loginId: loginRec.id,
    isNewDevice: knownRes.isNewDevice,
    device,
  };
}
