import crypto from 'node:crypto';
import nodemailer from 'nodemailer';
import {
  db,
  getAdminNotificationEmail,
  getOfficialContactEmail,
  recordVerificationEvent,
} from './db.ts';
import type { EmailDeliveryRecord } from '../shared/types.ts';

export type EmailProviderType = 'resend' | 'sendgrid' | 'brevo' | 'smtp' | 'none';

export interface EmailAttachmentInput {
  filename: string;
  mimeType: string;
  contentBase64: string;
}

const RETRY_BACKOFF_SECONDS = [30, 120, 600];
const FREE_WEBMAIL_DOMAINS = new Set([
  'gmail.com',
  'googlemail.com',
  'yahoo.com',
  'ymail.com',
  'outlook.com',
  'hotmail.com',
  'live.com',
  'msn.com',
  'icloud.com',
  'me.com',
  'aol.com',
  'proton.me',
  'protonmail.com',
]);
const TIME_SENSITIVE_OTP_TYPES = new Set<EmailDeliveryRecord['emailType']>([
  'verify_email',
  'login_verification',
  'link_verification',
  'password_reset',
  'admin_email_change',
]);
let retryWorkerStarted = false;

function maskEmailForLog(email: string): string {
  const clean = email.trim().toLowerCase();
  const at = clean.indexOf('@');
  if (at <= 1) return clean.replace(/^[^@]+/, '***');
  return `${clean.slice(0, 2)}***${clean.slice(at)}`;
}

function parseEmailAddress(raw: string): { displayName: string | null; email: string; domain: string } {
  const trimmed = raw.trim();
  const bracketMatch = trimmed.match(/^(.*?)\s*<([^<>@\s]+@[^<>@\s]+)>$/);
  const email = (bracketMatch ? bracketMatch[2] : trimmed).trim().toLowerCase();
  const displayName = bracketMatch?.[1]?.replace(/^["']|["']$/g, '').trim() || null;
  const domain = email.includes('@') ? email.split('@')[1].toLowerCase() : '';
  return { displayName, email, domain };
}

function formatCompanySender(email: string): string {
  return `Crypto Cloud Investments <${email.trim().toLowerCase()}>`;
}

export function getEmailProviderStatus(): {
  provider: EmailProviderType;
  mailFrom: string | null;
  configured: boolean;
  diagnostic: string | null;
} {
  const rawMailFrom = process.env.MAIL_FROM?.trim() || null;
  const parsedFrom = rawMailFrom ? parseEmailAddress(rawMailFrom) : null;
  const formattedFrom = parsedFrom?.email ? formatCompanySender(parsedFrom.email) : null;

  if (process.env.RESEND_API_KEY?.trim()) {
    if (!parsedFrom || !parsedFrom.email.includes('@')) {
      return {
        provider: 'resend',
        mailFrom: null,
        configured: false,
        diagnostic:
          'RESEND_API_KEY is set, but MAIL_FROM is missing. Set MAIL_FROM to a verified domain sender (e.g. "Crypto Cloud Investments <no-reply@yourdomain.com>"). Public @gmail.com addresses cannot send via Resend.',
      };
    }
    if (FREE_WEBMAIL_DOMAINS.has(parsedFrom.domain)) {
      return {
        provider: 'resend',
        mailFrom: formattedFrom,
        configured: false,
        diagnostic: `Resend rejects unverified public domains (${parsedFrom.domain}). Verify your own domain in Resend and set MAIL_FROM="Crypto Cloud Investments <no-reply@yourdomain.com>", or use SMTP (e.g. Gmail App Password).`,
      };
    }
    return {
      provider: 'resend',
      mailFrom: formattedFrom,
      configured: true,
      diagnostic:
        parsedFrom.domain === 'resend.dev'
          ? 'Using Resend sandbox domain (resend.dev) — note that Resend restricts sandbox delivery to the Resend account owner email until a custom domain is verified.'
          : null,
    };
  }

  if (process.env.SENDGRID_API_KEY?.trim()) {
    if (!parsedFrom || !parsedFrom.email.includes('@')) {
      return {
        provider: 'sendgrid',
        mailFrom: null,
        configured: false,
        diagnostic:
          'SENDGRID_API_KEY is set, but MAIL_FROM is missing. Set MAIL_FROM to your verified SendGrid Sender Identity email.',
      };
    }
    return { provider: 'sendgrid', mailFrom: formattedFrom, configured: true, diagnostic: null };
  }

  if (process.env.BREVO_API_KEY?.trim()) {
    if (!parsedFrom || !parsedFrom.email.includes('@')) {
      return {
        provider: 'brevo',
        mailFrom: null,
        configured: false,
        diagnostic:
          'BREVO_API_KEY is set, but MAIL_FROM is missing. Set MAIL_FROM to your verified Brevo sender email.',
      };
    }
    return { provider: 'brevo', mailFrom: formattedFrom, configured: true, diagnostic: null };
  }

  const smtpUser = process.env.SMTP_USER?.trim() || getOfficialContactEmail();
  const gmailAppPass = process.env.GMAIL_APP_PASSWORD?.trim();
  const smtpPass = process.env.SMTP_PASS?.trim();
  const isGmailUser = smtpUser.toLowerCase().endsWith('@gmail.com');
  if (
    process.env.SMTP_URL?.trim() ||
    (process.env.SMTP_HOST?.trim() && process.env.SMTP_USER?.trim() && (smtpPass || gmailAppPass)) ||
    ((gmailAppPass || (isGmailUser && smtpPass)) && smtpUser.includes('@'))
  ) {
    const resolvedFrom =
      formattedFrom ||
      (smtpUser.includes('@') ? formatCompanySender(smtpUser) : formatCompanySender(getOfficialContactEmail()));
    return { provider: 'smtp', mailFrom: resolvedFrom, configured: true, diagnostic: null };
  }

  return {
    provider: 'none',
    mailFrom: formattedFrom,
    configured: false,
    diagnostic:
      'No transactional email provider configured. Set RESEND_API_KEY + verified MAIL_FROM, SENDGRID_API_KEY + MAIL_FROM, BREVO_API_KEY + MAIL_FROM, or SMTP credentials (SMTP_URL / SMTP_HOST + SMTP_USER + SMTP_PASS / GMAIL_APP_PASSWORD).',
  };
}

function createSmtpTransporter() {
  if (process.env.SMTP_URL?.trim()) {
    return nodemailer.createTransport(process.env.SMTP_URL.trim());
  }
  const gmailAppPass = process.env.GMAIL_APP_PASSWORD?.trim();
  const smtpPass = process.env.SMTP_PASS?.trim();
  const effectivePass = gmailAppPass || smtpPass || '';
  if (effectivePass && !process.env.SMTP_HOST?.trim()) {
    const user = process.env.SMTP_USER?.trim() || getOfficialContactEmail();
    return nodemailer.createTransport({
      host: 'smtp.gmail.com',
      port: 465,
      secure: true,
      auth: { user, pass: effectivePass },
    });
  }
  const host = process.env.SMTP_HOST?.trim() || '';
  const port = Number(process.env.SMTP_PORT || 465);
  const secure =
    process.env.SMTP_SECURE !== undefined
      ? process.env.SMTP_SECURE.trim().toLowerCase() === 'true'
      : port === 465;
  return nodemailer.createTransport({
    host,
    port,
    secure,
    auth: {
      user: process.env.SMTP_USER?.trim() || '',
      pass: smtpPass || gmailAppPass || '',
    },
  });
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function resolveSenderAddress(mailFrom: string | null, provider: EmailProviderType): string {
  if (mailFrom && mailFrom.length > 0) {
    const parsed = parseEmailAddress(mailFrom);
    if (parsed.email.includes('@')) {
      return formatCompanySender(parsed.email);
    }
  }
  const smtpUser = process.env.SMTP_USER?.trim();
  if (provider === 'smtp' && smtpUser && smtpUser.includes('@')) {
    return formatCompanySender(smtpUser);
  }
  return formatCompanySender(getOfficialContactEmail());
}

export function isRealEmailDeliverable(email: string | null | undefined): boolean {
  const trimmed = typeof email === 'string' ? email.trim().toLowerCase() : '';
  return Boolean(trimmed && trimmed.includes('@') && !trimmed.endsWith('.invalid'));
}

class PermanentMailError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PermanentMailError';
  }
}

async function sendViaResend(params: {
  from: string;
  to: string;
  replyTo?: string | null;
  subject: string;
  html: string;
  text: string;
  attachments?: EmailAttachmentInput[];
}): Promise<string> {
  const apiKey = process.env.RESEND_API_KEY!.trim();
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      from: params.from,
      to: [params.to],
      ...(params.replyTo ? { reply_to: params.replyTo } : {}),
      subject: params.subject,
      html: params.html,
      text: params.text,
      ...(params.attachments && params.attachments.length > 0
        ? {
            attachments: params.attachments.map((att) => ({
              filename: att.filename,
              content: att.contentBase64,
            })),
          }
        : {}),
    }),
    signal: AbortSignal.timeout(12_000),
  });

  const data = (await res.json().catch(() => ({}))) as { id?: string; message?: string; name?: string };
  if (!res.ok || !data.id) {
    const errText = data.message || `Resend delivery failed (HTTP ${res.status}).`;
    if (res.status >= 400 && res.status < 500 && res.status !== 429) {
      throw new PermanentMailError(errText);
    }
    throw new Error(errText);
  }
  return data.id;
}

async function sendViaSendGrid(params: {
  from: string;
  to: string;
  replyTo?: string | null;
  subject: string;
  html: string;
  text: string;
  attachments?: EmailAttachmentInput[];
}): Promise<string> {
  const apiKey = process.env.SENDGRID_API_KEY!.trim();
  const sender = parseEmailAddress(params.from);
  const res = await fetch('https://api.sendgrid.com/v3/mail/send', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      personalizations: [{ to: [{ email: params.to }] }],
      from: { email: sender.email, name: sender.displayName || 'Crypto Cloud Investments' },
      ...(params.replyTo ? { reply_to: { email: params.replyTo } } : {}),
      subject: params.subject,
      content: [
        { type: 'text/plain', value: params.text },
        { type: 'text/html', value: params.html },
      ],
      ...(params.attachments && params.attachments.length > 0
        ? {
            attachments: params.attachments.map((att) => ({
              filename: att.filename,
              type: att.mimeType,
              content: att.contentBase64,
              disposition: 'attachment',
            })),
          }
        : {}),
    }),
    signal: AbortSignal.timeout(12_000),
  });

  if (!res.ok) {
    const errJson = (await res.json().catch(() => ({}))) as { errors?: Array<{ message?: string }> };
    const errText = errJson.errors?.[0]?.message || `SendGrid delivery failed (HTTP ${res.status}).`;
    if (res.status >= 400 && res.status < 500 && res.status !== 429) {
      throw new PermanentMailError(errText);
    }
    throw new Error(errText);
  }
  return res.headers.get('x-message-id') || `sendgrid-${crypto.randomUUID()}`;
}

async function sendViaBrevo(params: {
  from: string;
  to: string;
  replyTo?: string | null;
  subject: string;
  html: string;
  text: string;
  attachments?: EmailAttachmentInput[];
}): Promise<string> {
  const apiKey = process.env.BREVO_API_KEY!.trim();
  const sender = parseEmailAddress(params.from);
  const res = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'api-key': apiKey,
    },
    body: JSON.stringify({
      sender: { email: sender.email, name: sender.displayName || 'Crypto Cloud Investments' },
      to: [{ email: params.to }],
      ...(params.replyTo ? { replyTo: { email: params.replyTo } } : {}),
      subject: params.subject,
      htmlContent: params.html,
      textContent: params.text,
      ...(params.attachments && params.attachments.length > 0
        ? {
            attachment: params.attachments.map((att) => ({
              name: att.filename,
              content: att.contentBase64,
            })),
          }
        : {}),
    }),
    signal: AbortSignal.timeout(12_000),
  });

  const data = (await res.json().catch(() => ({}))) as { messageId?: string; message?: string };
  if (!res.ok || !data.messageId) {
    const errText = data.message || `Brevo delivery failed (HTTP ${res.status}).`;
    if (res.status >= 400 && res.status < 500 && res.status !== 429) {
      throw new PermanentMailError(errText);
    }
    throw new Error(errText);
  }
  return data.messageId;
}

async function sendViaSmtp(params: {
  from: string;
  to: string;
  replyTo?: string | null;
  subject: string;
  html: string;
  text: string;
  attachments?: EmailAttachmentInput[];
}): Promise<string> {
  const transporter = createSmtpTransporter();
  try {
    const info = await transporter.sendMail({
      from: params.from,
      to: params.to,
      ...(params.replyTo ? { replyTo: params.replyTo } : {}),
      subject: params.subject,
      html: params.html,
      text: params.text,
      ...(params.attachments && params.attachments.length > 0
        ? {
            attachments: params.attachments.map((att) => ({
              filename: att.filename,
              content: Buffer.from(att.contentBase64, 'base64'),
              contentType: att.mimeType,
            })),
          }
        : {}),
    });
    if (!info.accepted || info.accepted.length === 0) {
      throw new PermanentMailError('SMTP server did not accept the recipient address.');
    }
    return info.messageId || `smtp-${crypto.randomUUID()}`;
  } catch (err) {
    const code = (err as { responseCode?: number })?.responseCode;
    if (typeof code === 'number' && code >= 500 && code < 600) {
      throw new PermanentMailError(err instanceof Error ? err.message : `SMTP rejected message (${code}).`);
    }
    throw err;
  }
}

async function attemptSendDeliveryRow(deliveryId: string): Promise<{
  status: EmailDeliveryRecord['status'];
  provider: EmailProviderType;
  providerMessageId: string | null;
  error: string | null;
}> {
  const row = db
    .prepare(`SELECT * FROM email_deliveries WHERE id = ?`)
    .get(deliveryId) as Record<string, unknown> | undefined;

  if (!row) {
    return { status: 'failed', provider: 'none', providerMessageId: null, error: 'Delivery record missing.' };
  }

  const emailType = String(row.email_type) as EmailDeliveryRecord['emailType'];
  const recipientEmail = String(row.recipient_email);
  const providerInfo = getEmailProviderStatus();
  const now = new Date().toISOString();
  const attempts = Number(row.attempts || 0) + 1;
  const isTimeSensitiveOtp = TIME_SENSITIVE_OTP_TYPES.has(emailType);
  const maxAttempts = isTimeSensitiveOtp ? 1 : Number(row.max_attempts || 3);

  if (!providerInfo.configured) {
    const msg =
      providerInfo.diagnostic ||
      'No transactional email provider configured (set SMTP_URL, SMTP_HOST/SMTP_USER/SMTP_PASS, GMAIL_APP_PASSWORD, or RESEND_API_KEY and verified MAIL_FROM).';
    db.prepare(`
      UPDATE email_deliveries
      SET status = 'not_configured', provider = ?, attempts = ?, last_error = ?, next_retry_at = NULL
      WHERE id = ?
    `).run(providerInfo.provider, attempts, msg, deliveryId);
    console.warn(
      `[CCI-MAIL] NOT_CONFIGURED type=${emailType} provider=${providerInfo.provider} to=${maskEmailForLog(recipientEmail)} reason=${msg}`,
    );
    return { status: 'not_configured', provider: providerInfo.provider, providerMessageId: null, error: msg };
  }

  try {
    const from = resolveSenderAddress(providerInfo.mailFrom, providerInfo.provider);
    const replyTo = row.reply_to ? String(row.reply_to) : null;
    let attachments: EmailAttachmentInput[] | undefined;
    if (row.attachments_json) {
      try {
        const parsed = JSON.parse(String(row.attachments_json));
        if (Array.isArray(parsed)) {
          attachments = parsed.filter(
            (item): item is EmailAttachmentInput =>
              Boolean(
                item &&
                  typeof item.filename === 'string' &&
                  typeof item.mimeType === 'string' &&
                  typeof item.contentBase64 === 'string',
              ),
          );
        }
      } catch {
        // ignore malformed attachment metadata
      }
    }
    const payload = {
      from,
      to: recipientEmail,
      replyTo,
      subject: String(row.subject),
      html: String(row.html_body),
      text: String(row.text_body),
      attachments,
    };

    const messageId =
      providerInfo.provider === 'resend'
        ? await sendViaResend(payload)
        : providerInfo.provider === 'sendgrid'
          ? await sendViaSendGrid(payload)
          : providerInfo.provider === 'brevo'
            ? await sendViaBrevo(payload)
            : await sendViaSmtp(payload);

    db.prepare(`
      UPDATE email_deliveries
      SET status = 'sent', provider = ?, provider_message_id = ?, attempts = ?, last_error = NULL, next_retry_at = NULL, sent_at = ?, attachments_json = NULL
      WHERE id = ?
    `).run(providerInfo.provider, messageId, attempts, now, deliveryId);

    console.info(
      `[CCI-MAIL] ACCEPTED type=${emailType} provider=${providerInfo.provider} messageId=${messageId} to=${maskEmailForLog(recipientEmail)}`,
    );

    if (String(row.email_type) === 'welcome' && row.user_id) {
      db.prepare(`UPDATE users SET welcome_email_sent_at = COALESCE(welcome_email_sent_at, ?) WHERE id = ?`).run(
        now,
        String(row.user_id),
      );
    }

    return { status: 'sent', provider: providerInfo.provider, providerMessageId: messageId, error: null };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message.slice(0, 320) : 'Email dispatch failed.';
    const isPermanent = err instanceof PermanentMailError || isTimeSensitiveOtp;
    console.error(
      `[CCI-MAIL] FAILED type=${emailType} provider=${providerInfo.provider} to=${maskEmailForLog(recipientEmail)} attempt=${attempts}/${maxAttempts} error=${errMsg}`,
    );

    if (!isPermanent && attempts < maxAttempts) {
      const delaySec = RETRY_BACKOFF_SECONDS[Math.min(attempts - 1, RETRY_BACKOFF_SECONDS.length - 1)];
      const nextRetry = new Date(Date.now() + delaySec * 1000).toISOString();
      db.prepare(`
        UPDATE email_deliveries
        SET status = 'retrying', provider = ?, attempts = ?, last_error = ?, next_retry_at = ?
        WHERE id = ?
      `).run(providerInfo.provider, attempts, errMsg, nextRetry, deliveryId);
      return { status: 'retrying', provider: providerInfo.provider, providerMessageId: null, error: errMsg };
    }

    db.prepare(`
      UPDATE email_deliveries
      SET status = 'failed', provider = ?, attempts = ?, last_error = ?, next_retry_at = NULL
      WHERE id = ?
    `).run(providerInfo.provider, attempts, errMsg, deliveryId);
    return { status: 'failed', provider: providerInfo.provider, providerMessageId: null, error: errMsg };
  }
}

export async function dispatchTransactionalEmail(params: {
  userId: string | null;
  recipientEmail: string;
  replyTo?: string | null;
  emailType: EmailDeliveryRecord['emailType'];
  subject: string;
  htmlBody: string;
  textBody: string;
  attachments?: EmailAttachmentInput[];
  idempotencyKey?: string | null;
}): Promise<{
  id: string;
  status: EmailDeliveryRecord['status'];
  provider: EmailProviderType;
  providerMessageId: string | null;
  error: string | null;
  deduplicated?: boolean;
}> {
  const idemp = params.idempotencyKey?.trim() || null;
  if (idemp) {
    const existing = db
      .prepare(`SELECT id, status, provider, provider_message_id, last_error FROM email_deliveries WHERE idempotency_key = ? LIMIT 1`)
      .get(idemp) as
      | {
          id: string;
          status: EmailDeliveryRecord['status'];
          provider: EmailProviderType;
          provider_message_id: string | null;
          last_error: string | null;
        }
      | undefined;
    if (existing) {
      return {
        id: existing.id,
        status: existing.status,
        provider: existing.provider,
        providerMessageId: existing.provider_message_id,
        error: existing.last_error,
        deduplicated: true,
      };
    }
  }

  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const providerInfo = getEmailProviderStatus();
  const maxAttempts = TIME_SENSITIVE_OTP_TYPES.has(params.emailType) ? 1 : 3;
  const attachmentsJson =
    params.attachments && params.attachments.length > 0
      ? JSON.stringify(params.attachments)
      : null;

  const insertRes = db
    .prepare(`
      INSERT OR IGNORE INTO email_deliveries (
        id, user_id, recipient_email, reply_to, email_type, subject, html_body, text_body,
        status, provider, attempts, max_attempts, idempotency_key, attachments_json, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, 0, ?, ?, ?, ?)
    `)
    .run(
      id,
      params.userId,
      params.recipientEmail.trim().toLowerCase(),
      params.replyTo ? params.replyTo.trim().toLowerCase() : null,
      params.emailType,
      params.subject,
      params.htmlBody,
      params.textBody,
      providerInfo.provider,
      maxAttempts,
      idemp,
      attachmentsJson,
      now,
    );

  if (insertRes.changes === 0 && idemp) {
    const existing = db
      .prepare(`SELECT id, status, provider, provider_message_id, last_error FROM email_deliveries WHERE idempotency_key = ? LIMIT 1`)
      .get(idemp) as
      | {
          id: string;
          status: EmailDeliveryRecord['status'];
          provider: EmailProviderType;
          provider_message_id: string | null;
          last_error: string | null;
        }
      | undefined;
    if (existing) {
      return {
        id: existing.id,
        status: existing.status,
        provider: existing.provider,
        providerMessageId: existing.provider_message_id,
        error: existing.last_error,
        deduplicated: true,
      };
    }
  }

  const outcome = await attemptSendDeliveryRow(id);
  return {
    id,
    status: outcome.status,
    provider: outcome.provider,
    providerMessageId: outcome.providerMessageId,
    error: outcome.error,
  };
}

export async function sendWelcomeEmailIfEligible(params: {
  userId: string;
  accountCode: string;
  fullName: string;
  email: string;
  authMethodLabel: string;
  baseUrl: string;
}): Promise<{ dispatched: boolean; status: EmailDeliveryRecord['status'] | 'skipped'; error?: string | null }> {
  // Never deliver to synthetic non-routable internal placeholders if Apple suppressed email completely
  if (!params.email || params.email.endsWith('.invalid')) {
    return { dispatched: false, status: 'skipped' };
  }

  const userRow = db
    .prepare(`SELECT welcome_email_sent_at FROM users WHERE id = ?`)
    .get(params.userId) as { welcome_email_sent_at: string | null } | undefined;
  if (!userRow || userRow.welcome_email_sent_at) {
    return { dispatched: false, status: 'skipped' };
  }

  const existingDelivery = db
    .prepare(`SELECT id FROM email_deliveries WHERE user_id = ? AND email_type = 'welcome' LIMIT 1`)
    .get(params.userId);
  if (existingDelivery) {
    return { dispatched: false, status: 'skipped' };
  }

  const subject = 'Welcome to Crypto Cloud Investments (CCI)';
  const safeName = escapeHtml(params.fullName);
  const safeCode = escapeHtml(params.accountCode);
  const safeMethod = escapeHtml(params.authMethodLabel);
  const safeUrl = escapeHtml(params.baseUrl);

  const contactEmail = getOfficialContactEmail();
  const safeContactEmail = escapeHtml(contactEmail);

  const htmlBody = `
  <div style="background:#070709;color:#F5F5F7;font-family:Inter,Arial,sans-serif;padding:32px 20px;">
    <div style="max-width:580px;margin:0 auto;background:#101116;border:1px solid #D4AF37;border-radius:14px;padding:28px;">
      <p style="color:#D4AF37;font-size:12px;letter-spacing:2px;margin:0 0 8px;">CRYPTO CLOUD INVESTMENTS (CCI)</p>
      <h1 style="color:#FFFFFF;font-size:22px;margin:0 0 16px;">Welcome to Crypto Cloud Investments (CCI)</h1>
      <p style="font-size:14px;line-height:1.6;color:#E5E7EB;">Hello ${safeName},</p>
      <p style="font-size:14px;line-height:1.6;color:#D1D5DB;">
        Your registration with Crypto Cloud Investments has been completed successfully via <strong>${safeMethod}</strong>.
        Your initial verified account balance starts at <strong>$0.00</strong>.
      </p>
      <div style="background:#16140D;border:1px solid rgba(212,175,55,0.45);border-radius:10px;padding:16px;margin:18px 0;">
        <p style="margin:0 0 6px;font-size:12px;color:#9CA3AF;">Your Permanent CCI User ID</p>
        <p style="margin:0;font-size:18px;font-weight:700;font-family:monospace;color:#F5E1A4;">${safeCode}</p>
      </div>
      <h2 style="color:#F5E1A4;font-size:15px;margin:20px 0 8px;">Accessing Your Account Securely</h2>
      <ul style="font-size:13px;line-height:1.7;color:#D1D5DB;padding-left:18px;">
        <li>Sign in only through the official CCI website: <a href="${safeUrl}" style="color:#D4AF37;">${safeUrl}</a></li>
        <li>Enable Two-Factor Authentication (TOTP) in Profile &amp; Security.</li>
        <li>Verify wallet network compatibility before depositing BTC, ETH, SOL, or XRP.</li>
      </ul>
      <h2 style="color:#F5E1A4;font-size:15px;margin:20px 0 8px;">24/7 Customer Care</h2>
      <p style="font-size:13px;line-height:1.6;color:#D1D5DB;">
        <strong>CCI Customer Care — Here to Help, 24/7.</strong> Open the in-app Customer Care chat from any page or write to <a href="mailto:${safeContactEmail}" style="color:#D4AF37;">${safeContactEmail}</a> and cite your User ID (<strong>${safeCode}</strong>).
      </p>
      <div style="border-top:1px solid rgba(255,255,255,0.12);margin-top:20px;padding-top:16px;font-size:12px;color:#FBBF24;line-height:1.6;">
        <strong>Security Reminder:</strong> Never share your password, two-factor authentication codes, recovery codes, or cryptocurrency wallet private keys with anyone. CCI personnel will never ask for these credentials.
      </div>
    </div>
  </div>`;

  const textBody = [
    'Welcome to Crypto Cloud Investments (CCI)',
    '',
    `Hello ${params.fullName},`,
    `Your CCI registration completed successfully via ${params.authMethodLabel}. Your verified account balance starts at $0.00.`,
    '',
    `Permanent CCI User ID: ${params.accountCode}`,
    `Official CCI Website: ${params.baseUrl}`,
    `Official Contact Email: ${contactEmail}`,
    '',
    'Security Guidance:',
    '- Always verify you are on the official CCI URL before signing in.',
    '- Enable Two-Factor Authentication (TOTP) in Profile & Security.',
    '- CCI supports Bitcoin (BTC), Ethereum (ETH), Solana (SOL), and XRP only.',
    '',
    'Customer Care:',
    `CCI Customer Care — Here to Help, 24/7. Open Customer Care in-app or email ${contactEmail} and cite your User ID.`,
    '',
    'SECURITY REMINDER: Never share your password, authentication codes, recovery phrases, or wallet private keys with anyone.',
  ].join('\n');

  const result = await dispatchTransactionalEmail({
    userId: params.userId,
    recipientEmail: params.email,
    emailType: 'welcome',
    subject,
    htmlBody,
    textBody,
  });

  return { dispatched: result.status === 'sent', status: result.status, error: result.error };
}

export async function sendSecurityCodeEmail(params: {
  userId: string | null;
  recipientEmail: string;
  accountCode?: string | null;
  emailType:
    | 'verify_email'
    | 'login_verification'
    | 'password_reset'
    | 'link_verification'
    | 'admin_email_change';
  code: string;
  baseUrl: string;
  contextLine: string;
  expiryMinutes?: number;
}): Promise<{
  status: EmailDeliveryRecord['status'];
  provider: EmailProviderType;
  providerMessageId: string | null;
  error: string | null;
}> {
  const subjectMap: Record<typeof params.emailType, string> = {
    verify_email: 'Your Crypto Cloud Investments Verification Code',
    login_verification: 'Your Crypto Cloud Investments Login Verification Code',
    password_reset: 'CCI Password Recovery Code',
    link_verification: 'CCI Account Linking Confirmation Code',
    admin_email_change: 'CCI Administrator Email Verification Code',
  };
  const subject = subjectMap[params.emailType];
  const contactEmail = getOfficialContactEmail();
  const safeContactEmail = escapeHtml(contactEmail);
  const expiryMins = params.expiryMinutes ?? 5;
  const metaLine = params.accountCode
    ? `Account ID: ${params.accountCode} · Expires in ${expiryMins} minutes · Single-use code`
    : `Expires in ${expiryMins} minutes · Single-use verification code`;
  const htmlBody = `
  <div style="background:#070709;color:#F5F5F7;font-family:Inter,Arial,sans-serif;padding:28px 20px;">
    <div style="max-width:560px;margin:0 auto;background:#101116;border:1px solid #D4AF37;border-radius:14px;padding:26px;">
      <p style="color:#D4AF37;font-size:12px;font-weight:700;letter-spacing:2px;margin:0 0 8px;">CRYPTO CLOUD INVESTMENTS (CCI)</p>
      <h1 style="color:#FFFFFF;font-size:20px;margin:0 0 12px;">${escapeHtml(subject)}</h1>
      <p style="font-size:13px;color:#D1D5DB;line-height:1.6;margin:0 0 14px;">${escapeHtml(params.contextLine)}</p>
      <div style="background:#16140D;border:1px solid rgba(212,175,55,0.55);border-radius:10px;padding:18px;margin:16px 0;text-align:center;">
        <p style="margin:0 0 6px;font-size:11px;letter-spacing:1.5px;text-transform:uppercase;color:#D4AF37;">One-Time Verification Code</p>
        <span style="font-family:monospace;font-size:30px;font-weight:700;letter-spacing:6px;color:#F5E1A4;">${escapeHtml(params.code)}</span>
      </div>
      <div style="background:#0B0C10;border:1px solid rgba(255,255,255,0.1);border-radius:10px;padding:12px 14px;margin:14px 0;font-size:12px;color:#D1D5DB;line-height:1.6;">
        <strong style="color:#F5E1A4;">How to verify:</strong> Return to the <strong>VERIFY YOUR EMAIL</strong> screen on Crypto Cloud Investments (CCI) and enter this 6-digit code before it expires.<br/>
        <span style="color:#9CA3AF;">${escapeHtml(metaLine)}</span>
      </div>
      <p style="font-size:12px;color:#9CA3AF;margin:8px 0 4px;">Website: <a href="${escapeHtml(params.baseUrl)}" style="color:#D4AF37;">${escapeHtml(params.baseUrl)}</a></p>
      <p style="font-size:12px;color:#C7CDD8;margin:4px 0 12px;">Official Customer Care: <a href="mailto:${safeContactEmail}" style="color:#D4AF37;">${safeContactEmail}</a></p>
      <div style="border-top:1px solid rgba(255,255,255,0.12);padding-top:12px;font-size:12px;color:#FBBF24;line-height:1.55;">
        <strong>Security Warning:</strong> Do not share this verification code with anyone. Crypto Cloud Investments (CCI) staff will never ask you for this code, your password, or wallet recovery phrases.
      </div>
    </div>
  </div>`;
  const textBody = [
    'CRYPTO CLOUD INVESTMENTS (CCI)',
    subject,
    '',
    params.contextLine,
    '',
    `Verification Code: ${params.code}`,
    metaLine,
    '',
    'How to verify: Return to the VERIFY YOUR EMAIL screen on the Crypto Cloud Investments website and enter this 6-digit code.',
    `Website: ${params.baseUrl}`,
    `Official Customer Care: ${contactEmail}`,
    '',
    'SECURITY WARNING: Do not share this code with anyone. Crypto Cloud Investments (CCI) will never ask for this code, your password, or wallet recovery phrases.',
  ].join('\n');

  const res = await dispatchTransactionalEmail({
    userId: params.userId,
    recipientEmail: params.recipientEmail,
    replyTo: contactEmail,
    emailType: params.emailType,
    subject,
    htmlBody,
    textBody,
  });
  return {
    status: res.status,
    provider: res.provider,
    providerMessageId: res.providerMessageId,
    error: res.error,
  };
}

export async function sendAdminNotificationEmail(params: {
  emailType:
    | 'admin_registration_alert'
    | 'admin_deposit_alert'
    | 'admin_withdrawal_alert'
    | 'admin_support_ticket'
    | 'admin_security_alert';
  userId?: string | null;
  replyTo?: string | null;
  subject: string;
  headline: string;
  badgeLabel: string;
  reference: string;
  submittedAt?: string;
  details: Array<{ label: string; value: string }>;
  messageBody?: string | null;
  attachments?: EmailAttachmentInput[];
  baseUrl?: string;
  idempotencyKey?: string | null;
}): Promise<{
  id: string;
  status: EmailDeliveryRecord['status'];
  provider: EmailProviderType;
  providerMessageId: string | null;
  error: string | null;
}> {
  const recipientEmail = getAdminNotificationEmail();
  const submittedAt = params.submittedAt || new Date().toISOString();

  const detailRowsHtml = params.details
    .map(
      (d) =>
        `<tr>
          <td style="padding:7px 10px;border-bottom:1px solid rgba(255,255,255,0.08);color:#9CA3AF;font-size:12px;width:36%;vertical-align:top;">${escapeHtml(d.label)}</td>
          <td style="padding:7px 10px;border-bottom:1px solid rgba(255,255,255,0.08);color:#FFFFFF;font-size:12px;font-family:monospace,Arial,sans-serif;">${escapeHtml(d.value)}</td>
        </tr>`,
    )
    .join('');

  const messageSectionHtml = params.messageBody
    ? `<div style="background:#0B0C10;border:1px solid rgba(255,255,255,0.12);border-radius:10px;padding:14px;margin-top:16px;">
        <p style="margin:0 0 6px;font-size:11px;color:#D4AF37;text-transform:uppercase;letter-spacing:1px;">Submitted Details / Message</p>
        <p style="margin:0;font-size:13px;line-height:1.6;color:#E5E7EB;white-space:pre-wrap;">${escapeHtml(params.messageBody)}</p>
      </div>`
    : '';

  const htmlBody = `
  <div style="background:#070709;color:#F5F5F7;font-family:Inter,Arial,sans-serif;padding:28px 20px;">
    <div style="max-width:620px;margin:0 auto;background:#101116;border:1px solid #D4AF37;border-radius:14px;padding:26px;">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
        <span style="color:#D4AF37;font-size:11px;font-weight:700;letter-spacing:2px;">CRYPTO CLOUD INVESTMENTS · ADMIN ALERT</span>
        <span style="background:#1A1508;border:1px solid rgba(212,175,55,0.5);color:#F5E1A4;font-size:11px;padding:3px 9px;border-radius:6px;">${escapeHtml(params.badgeLabel)}</span>
      </div>
      <h1 style="color:#FFFFFF;font-size:19px;margin:6px 0 14px;">${escapeHtml(params.headline)}</h1>
      <table style="width:100%;border-collapse:collapse;background:#0A0B0F;border-radius:10px;overflow:hidden;">
        <tr>
          <td style="padding:7px 10px;border-bottom:1px solid rgba(255,255,255,0.08);color:#9CA3AF;font-size:12px;">Reference</td>
          <td style="padding:7px 10px;border-bottom:1px solid rgba(255,255,255,0.08);color:#F5E1A4;font-size:12px;font-weight:700;font-family:monospace;">${escapeHtml(params.reference)}</td>
        </tr>
        <tr>
          <td style="padding:7px 10px;border-bottom:1px solid rgba(255,255,255,0.08);color:#9CA3AF;font-size:12px;">Timestamp (UTC)</td>
          <td style="padding:7px 10px;border-bottom:1px solid rgba(255,255,255,0.08);color:#FFFFFF;font-size:12px;font-family:monospace;">${escapeHtml(submittedAt)}</td>
        </tr>
        ${detailRowsHtml}
      </table>
      ${messageSectionHtml}
      ${params.baseUrl ? `<p style="margin:18px 0 0;font-size:12px;color:#9CA3AF;">Review securely in the CCI Admin Console: <a href="${escapeHtml(params.baseUrl)}" style="color:#D4AF37;">${escapeHtml(params.baseUrl)}</a></p>` : ''}
      <p style="margin:14px 0 0;font-size:11px;color:#9CA3AF;border-top:1px solid rgba(255,255,255,0.1);padding-top:12px;">
        Security Policy: Administrative alerts never transmit customer passwords, private keys, recovery phrases, or two-factor authentication codes.
      </p>
    </div>
  </div>`;

  const textBody = [
    `CRYPTO CLOUD INVESTMENTS · ADMIN ALERT [${params.badgeLabel}]`,
    params.headline,
    `Reference: ${params.reference}`,
    `Timestamp: ${submittedAt}`,
    ...params.details.map((d) => `${d.label}: ${d.value}`),
    ...(params.messageBody ? ['', 'Details:', params.messageBody] : []),
    ...(params.baseUrl ? ['', `Admin Console URL: ${params.baseUrl}`] : []),
    '',
    'Security Policy: Passwords, private keys, recovery phrases, and authentication codes are never included in notifications.',
  ].join('\n');

  const res = await dispatchTransactionalEmail({
    userId: params.userId ?? null,
    recipientEmail,
    replyTo: params.replyTo ?? null,
    emailType: params.emailType,
    subject: params.subject,
    htmlBody,
    textBody,
    attachments: params.attachments,
    idempotencyKey: params.idempotencyKey ?? null,
  });
  return {
    id: res.id,
    status: res.status,
    provider: res.provider,
    providerMessageId: res.providerMessageId,
    error: res.error,
  };
}

export async function sendUserLoginSecurityEmail(params: {
  userId: string;
  recipientEmail: string;
  emailVerified: boolean;
  accountCode: string;
  fullName: string;
  authMethodLabel: string;
  deviceCategory: string;
  browser: string;
  os: string;
  deviceLabel: string;
  isNewDevice: boolean;
  signedInAt: string;
  baseUrl: string;
  idempotencyKey?: string | null;
}): Promise<{ id: string | null; status: EmailDeliveryRecord['status'] | 'skipped'; error: string | null }> {
  if (!params.emailVerified || !params.recipientEmail || params.recipientEmail.endsWith('.invalid')) {
    return { id: null, status: 'skipped', error: null };
  }

  const contactEmail = getOfficialContactEmail();
  const safeContactEmail = escapeHtml(contactEmail);
  const securityUrl = `${params.baseUrl.replace(/\/$/, '')}/?view=security`;
  const subject = 'New Sign-In to Your Crypto Cloud Investments Account';

  const newDeviceCalloutHtml = params.isNewDevice
    ? `<div style="background:#1F1607;border:1px solid rgba(245,158,11,0.55);border-radius:10px;padding:13px;margin:14px 0;">
        <p style="margin:0;font-size:12px;color:#FDE68A;font-weight:700;">New Device or Browser Environment Detected</p>
        <p style="margin:4px 0 0;font-size:12px;color:#FEF3C7;line-height:1.5;">
          This sign-in occurred from a device or browser not previously recorded on your CCI account.
        </p>
      </div>`
    : '';

  const htmlBody = `
  <div style="background:#070709;color:#F5F5F7;font-family:Inter,Arial,sans-serif;padding:28px 20px;">
    <div style="max-width:580px;margin:0 auto;background:#101116;border:1px solid #D4AF37;border-radius:14px;padding:26px;">
      <p style="color:#D4AF37;font-size:12px;letter-spacing:2px;margin:0 0 8px;">CRYPTO CLOUD INVESTMENTS · SECURITY NOTICE</p>
      <h1 style="color:#FFFFFF;font-size:20px;margin:0 0 12px;">New Sign-In to Your Crypto Cloud Investments Account</h1>
      <p style="font-size:13px;line-height:1.6;color:#D1D5DB;">
        Hello ${escapeHtml(params.fullName)}, a successful sign-in to your Crypto Cloud Investments account (<strong>${escapeHtml(params.accountCode)}</strong>) was recorded.
      </p>
      ${newDeviceCalloutHtml}
      <table style="width:100%;border-collapse:collapse;background:#0A0B0F;border-radius:10px;overflow:hidden;margin:14px 0;">
        <tr>
          <td style="padding:7px 10px;border-bottom:1px solid rgba(255,255,255,0.08);color:#9CA3AF;font-size:12px;width:38%;">Timestamp (UTC)</td>
          <td style="padding:7px 10px;border-bottom:1px solid rgba(255,255,255,0.08);color:#FFFFFF;font-size:12px;font-family:monospace;">${escapeHtml(params.signedInAt)}</td>
        </tr>
        <tr>
          <td style="padding:7px 10px;border-bottom:1px solid rgba(255,255,255,0.08);color:#9CA3AF;font-size:12px;">Authentication Method</td>
          <td style="padding:7px 10px;border-bottom:1px solid rgba(255,255,255,0.08);color:#F5E1A4;font-size:12px;font-weight:700;">${escapeHtml(params.authMethodLabel)}</td>
        </tr>
        <tr>
          <td style="padding:7px 10px;border-bottom:1px solid rgba(255,255,255,0.08);color:#9CA3AF;font-size:12px;">Device Category</td>
          <td style="padding:7px 10px;border-bottom:1px solid rgba(255,255,255,0.08);color:#FFFFFF;font-size:12px;text-transform:capitalize;">${escapeHtml(params.deviceCategory)}</td>
        </tr>
        <tr>
          <td style="padding:7px 10px;border-bottom:1px solid rgba(255,255,255,0.08);color:#9CA3AF;font-size:12px;">Browser &amp; Operating System</td>
          <td style="padding:7px 10px;border-bottom:1px solid rgba(255,255,255,0.08);color:#FFFFFF;font-size:12px;">${escapeHtml(params.browser)} on ${escapeHtml(params.os)}</td>
        </tr>
        <tr>
          <td style="padding:7px 10px;color:#9CA3AF;font-size:12px;">Device Status</td>
          <td style="padding:7px 10px;color:${params.isNewDevice ? '#FBBF24' : '#34D399'};font-size:12px;font-weight:700;">${params.isNewDevice ? 'New / Unrecognised Device' : 'Recognised Device'}</td>
        </tr>
      </table>
      <div style="margin:18px 0;">
        <a href="${escapeHtml(securityUrl)}" style="display:inline-block;background:#D4AF37;color:#070709;text-decoration:none;font-weight:700;font-size:13px;padding:10px 18px;border-radius:8px;">
          Review Profile &amp; Security Settings
        </a>
      </div>
      <div style="background:#0B0C10;border:1px solid rgba(255,255,255,0.12);border-radius:10px;padding:14px;font-size:12px;color:#D1D5DB;line-height:1.6;">
        <strong style="color:#F5E1A4;">Did you not recognise this sign-in?</strong>
        <ul style="margin:6px 0 0;padding-left:18px;">
          <li>Open <a href="${escapeHtml(securityUrl)}" style="color:#D4AF37;">CCI Security Settings</a> immediately to revoke unfamiliar sessions, change your password, and enable Two-Factor Authentication (TOTP).</li>
          <li>Click <strong>Report Unrecognised Sign-In</strong> on the entry in your Login History to alert our security desk.</li>
          <li>Contact 24/7 CCI Customer Care at <a href="mailto:${safeContactEmail}" style="color:#D4AF37;">${safeContactEmail}</a> and cite User ID <strong>${escapeHtml(params.accountCode)}</strong>.</li>
        </ul>
      </div>
      <p style="margin:14px 0 0;font-size:11px;color:#9CA3AF;">
        CCI will never ask for your password, 2FA verification codes, recovery phrases, or wallet private keys.
      </p>
    </div>
  </div>`;

  const textBody = [
    'New Sign-In to Your Crypto Cloud Investments Account',
    '',
    `Hello ${params.fullName},`,
    `A successful sign-in occurred on your CCI account (${params.accountCode}).`,
    ...(params.isNewDevice ? ['NOTICE: This sign-in came from a new or unrecognised device/browser.'] : []),
    '',
    `Timestamp (UTC): ${params.signedInAt}`,
    `Method: ${params.authMethodLabel}`,
    `Device Category: ${params.deviceCategory}`,
    `Browser & OS: ${params.browser} on ${params.os}`,
    `Device Status: ${params.isNewDevice ? 'New Device' : 'Recognised Device'}`,
    '',
    `Security Settings: ${securityUrl}`,
    'If you do not recognise this sign-in:',
    '1. Revoke all unfamiliar sessions and update your password immediately in CCI Security Settings.',
    '2. Enable Two-Factor Authentication (TOTP).',
    `3. Contact CCI Customer Care 24/7 at ${contactEmail} citing User ID ${params.accountCode}.`,
  ].join('\n');

  return dispatchTransactionalEmail({
    userId: params.userId,
    recipientEmail: params.recipientEmail,
    replyTo: contactEmail,
    emailType: 'login_security_alert',
    subject,
    htmlBody,
    textBody,
    idempotencyKey: params.idempotencyKey ?? null,
  });
}

export async function sendSupportTicketCustomerConfirmation(params: {
  userId: string | null;
  recipientEmail: string;
  accountCode?: string | null;
  ticketNumber: string;
  subject: string;
  category: string;
  messageBody: string;
  createdAt: string;
  baseUrl: string;
  idempotencyKey?: string | null;
}): Promise<{ id: string | null; status: EmailDeliveryRecord['status'] | 'skipped'; error: string | null }> {
  if (!params.recipientEmail || params.recipientEmail.endsWith('.invalid')) {
    return { id: null, status: 'skipped', error: null };
  }

  const contactEmail = getOfficialContactEmail();
  const safeContactEmail = escapeHtml(contactEmail);
  const emailSubject = `CCI Support Request Received (${params.ticketNumber}): ${params.subject}`;

  const htmlBody = `
  <div style="background:#070709;color:#F5F5F7;font-family:Inter,Arial,sans-serif;padding:28px 20px;">
    <div style="max-width:580px;margin:0 auto;background:#101116;border:1px solid #D4AF37;border-radius:14px;padding:26px;">
      <p style="color:#D4AF37;font-size:12px;letter-spacing:2px;margin:0 0 8px;">CCI CUSTOMER CARE — HERE TO HELP, 24/7.</p>
      <h1 style="color:#FFFFFF;font-size:19px;margin:0 0 12px;">Your Support Request Has Been Received</h1>
      <p style="font-size:13px;color:#D1D5DB;line-height:1.6;">
        Thank you for contacting Crypto Cloud Investments Customer Care. Your request has been logged and routed to our support team.
      </p>
      <table style="width:100%;border-collapse:collapse;background:#0A0B0F;border-radius:10px;overflow:hidden;margin:14px 0;">
        <tr>
          <td style="padding:7px 10px;border-bottom:1px solid rgba(255,255,255,0.08);color:#9CA3AF;font-size:12px;width:36%;">Ticket Reference</td>
          <td style="padding:7px 10px;border-bottom:1px solid rgba(255,255,255,0.08);color:#F5E1A4;font-size:12px;font-weight:700;font-family:monospace;">${escapeHtml(params.ticketNumber)}</td>
        </tr>
        <tr>
          <td style="padding:7px 10px;border-bottom:1px solid rgba(255,255,255,0.08);color:#9CA3AF;font-size:12px;">Account ID</td>
          <td style="padding:7px 10px;border-bottom:1px solid rgba(255,255,255,0.08);color:#FFFFFF;font-size:12px;font-family:monospace;">${escapeHtml(params.accountCode || 'Pre-Sign-In Guest')}</td>
        </tr>
        <tr>
          <td style="padding:7px 10px;border-bottom:1px solid rgba(255,255,255,0.08);color:#9CA3AF;font-size:12px;">Category</td>
          <td style="padding:7px 10px;border-bottom:1px solid rgba(255,255,255,0.08);color:#FFFFFF;font-size:12px;">${escapeHtml(params.category)}</td>
        </tr>
        <tr>
          <td style="padding:7px 10px;color:#9CA3AF;font-size:12px;">Submitted (UTC)</td>
          <td style="padding:7px 10px;color:#FFFFFF;font-size:12px;font-family:monospace;">${escapeHtml(params.createdAt)}</td>
        </tr>
      </table>
      <div style="background:#14120B;border:1px solid rgba(212,175,55,0.35);border-radius:10px;padding:14px;margin:14px 0;">
        <p style="margin:0 0 6px;font-size:11px;color:#F5E1A4;font-weight:700;">Subject: ${escapeHtml(params.subject)}</p>
        <p style="margin:0;font-size:12px;color:#E5E7EB;line-height:1.6;white-space:pre-wrap;">${escapeHtml(params.messageBody.slice(0, 800))}</p>
      </div>
      <p style="font-size:12px;color:#D1D5DB;line-height:1.6;">
        You can view replies in the CCI Customer Care drawer or reply directly to
        <a href="mailto:${safeContactEmail}" style="color:#D4AF37;">${safeContactEmail}</a> citing reference <strong>${escapeHtml(params.ticketNumber)}</strong>.
      </p>
      <p style="font-size:12px;color:#9CA3AF;">Official Website: <a href="${escapeHtml(params.baseUrl)}" style="color:#D4AF37;">${escapeHtml(params.baseUrl)}</a></p>
      <p style="font-size:11px;color:#FBBF24;margin-top:14px;">Security Reminder: Never share passwords, private keys, recovery phrases, or 2FA codes.</p>
    </div>
  </div>`;

  const textBody = [
    'CCI Customer Care — Here to Help, 24/7.',
    `Ticket Reference: ${params.ticketNumber}`,
    `Account ID: ${params.accountCode || 'Pre-Sign-In Guest'}`,
    `Category: ${params.category}`,
    `Submitted: ${params.createdAt}`,
    `Subject: ${params.subject}`,
    '',
    'Your Message:',
    params.messageBody.slice(0, 800),
    '',
    `Website: ${params.baseUrl}`,
    `Support Email: ${contactEmail}`,
    'Never share passwords, private keys, recovery phrases, or 2FA codes.',
  ].join('\n');

  return dispatchTransactionalEmail({
    userId: params.userId,
    recipientEmail: params.recipientEmail,
    replyTo: contactEmail,
    emailType: 'support_ticket_confirmation',
    subject: emailSubject,
    htmlBody,
    textBody,
    idempotencyKey: params.idempotencyKey ?? null,
  });
}

export async function sendSupportReplyCustomerNotification(params: {
  userId: string | null;
  recipientEmail: string;
  ticketNumber: string;
  subject: string;
  statusLabel: string;
  replyMessage: string;
  baseUrl: string;
}): Promise<{ id: string; status: EmailDeliveryRecord['status']; error: string | null }> {
  const contactEmail = getOfficialContactEmail();
  const safeContactEmail = escapeHtml(contactEmail);
  const emailSubject = `CCI Customer Care Reply (${params.ticketNumber}): ${params.subject}`;

  const htmlBody = `
  <div style="background:#070709;color:#F5F5F7;font-family:Inter,Arial,sans-serif;padding:28px 20px;">
    <div style="max-width:580px;margin:0 auto;background:#101116;border:1px solid #D4AF37;border-radius:14px;padding:26px;">
      <p style="color:#D4AF37;font-size:12px;letter-spacing:2px;margin:0 0 8px;">CCI CUSTOMER CARE — HERE TO HELP, 24/7.</p>
      <h1 style="color:#FFFFFF;font-size:19px;margin:0 0 12px;">Update on Support Ticket ${escapeHtml(params.ticketNumber)}</h1>
      <p style="font-size:13px;color:#D1D5DB;line-height:1.6;">
        A CCI Human Support Agent has posted a new response to your ticket (<strong>${escapeHtml(params.subject)}</strong> · Status: <strong>${escapeHtml(params.statusLabel)}</strong>).
      </p>
      <div style="background:#14120B;border:1px solid rgba(212,175,55,0.4);border-radius:10px;padding:16px;margin:16px 0;">
        <p style="margin:0 0 6px;font-size:11px;color:#F5E1A4;font-weight:700;">Agent Response</p>
        <p style="margin:0;font-size:13px;color:#FFFFFF;line-height:1.6;white-space:pre-wrap;">${escapeHtml(params.replyMessage)}</p>
      </div>
      <p style="font-size:12px;color:#D1D5DB;line-height:1.6;">
        Sign in to your CCI Dashboard to continue this conversation, or reach our official support desk at
        <a href="mailto:${safeContactEmail}" style="color:#D4AF37;">${safeContactEmail}</a>.
      </p>
      <p style="font-size:12px;color:#9CA3AF;">Official Website: <a href="${escapeHtml(params.baseUrl)}" style="color:#D4AF37;">${escapeHtml(params.baseUrl)}</a></p>
      <p style="font-size:11px;color:#FBBF24;margin-top:14px;">Never share passwords, private keys, recovery phrases, or 2FA codes via email or chat.</p>
    </div>
  </div>`;

  const textBody = [
    'CCI Customer Care — Here to Help, 24/7.',
    `Ticket: ${params.ticketNumber} (${params.subject})`,
    `Status: ${params.statusLabel}`,
    '',
    'Agent Response:',
    params.replyMessage,
    '',
    `Website: ${params.baseUrl}`,
    `Official Support Email: ${contactEmail}`,
    'Never share passwords, private keys, recovery phrases, or 2FA codes.',
  ].join('\n');

  return dispatchTransactionalEmail({
    userId: params.userId,
    recipientEmail: params.recipientEmail,
    replyTo: contactEmail,
    emailType: 'support_reply_notice',
    subject: emailSubject,
    htmlBody,
    textBody,
  });
}

export async function processDueEmailRetries(): Promise<number> {
  const providerInfo = getEmailProviderStatus();
  const now = new Date().toISOString();
  const due = providerInfo.configured
    ? (db
        .prepare(`
          SELECT id, email_type, created_at FROM email_deliveries
          WHERE ((status = 'retrying' AND next_retry_at IS NOT NULL AND next_retry_at <= ?)
             OR status = 'not_configured')
            AND email_type NOT IN ('verify_email', 'login_verification', 'link_verification', 'password_reset', 'admin_email_change')
          ORDER BY created_at ASC
          LIMIT 10
        `)
        .all(now) as Array<{ id: string }>)
    : (db
        .prepare(`
          SELECT id FROM email_deliveries
          WHERE status = 'retrying' AND next_retry_at IS NOT NULL AND next_retry_at <= ?
            AND email_type NOT IN ('verify_email', 'login_verification', 'link_verification', 'password_reset', 'admin_email_change')
          ORDER BY next_retry_at ASC
          LIMIT 10
        `)
        .all(now) as Array<{ id: string }>);

  let processed = 0;
  for (const row of due) {
    await attemptSendDeliveryRow(row.id);
    processed += 1;
  }
  return processed;
}

export async function retryEmailDeliveryById(deliveryId: string): Promise<{
  status: EmailDeliveryRecord['status'];
  error: string | null;
}> {
  const row = db
    .prepare(`SELECT email_type, created_at FROM email_deliveries WHERE id = ?`)
    .get(deliveryId) as { email_type: EmailDeliveryRecord['emailType']; created_at: string } | undefined;
  if (
    row &&
    TIME_SENSITIVE_OTP_TYPES.has(row.email_type) &&
    Date.now() - new Date(row.created_at).getTime() > 5 * 60 * 1000
  ) {
    return {
      status: 'failed',
      error: 'Verification codes expire after 5 minutes and are not resent later. Ask the user to click RESEND CODE on the verification page.',
    };
  }
  const outcome = await attemptSendDeliveryRow(deliveryId);
  return { status: outcome.status, error: outcome.error };
}

export async function retryAllPendingEmails(): Promise<{
  processed: number;
  sent: number;
  error: string | null;
}> {
  const providerInfo = getEmailProviderStatus();
  if (!providerInfo.configured) {
    return {
      processed: 0,
      sent: 0,
      error:
        providerInfo.diagnostic ||
        'Email transport is not configured yet (set SMTP_URL, SMTP_HOST/SMTP_USER/SMTP_PASS, GMAIL_APP_PASSWORD, or RESEND_API_KEY and verified MAIL_FROM).',
    };
  }
  const rows = db
    .prepare(`
      SELECT id FROM email_deliveries
      WHERE status IN ('retrying', 'not_configured', 'failed')
        AND email_type NOT IN ('verify_email', 'login_verification', 'link_verification', 'password_reset', 'admin_email_change')
      ORDER BY created_at DESC
      LIMIT 25
    `)
    .all() as Array<{ id: string }>;

  let sent = 0;
  for (const row of rows) {
    const res = await attemptSendDeliveryRow(row.id);
    if (res.status === 'sent') sent += 1;
  }
  return { processed: rows.length, sent, error: null };
}

export async function verifyEmailTransportConnection(): Promise<{
  ok: boolean;
  provider: EmailProviderType;
  mailFrom: string | null;
  message: string;
}> {
  const providerInfo = getEmailProviderStatus();
  if (!providerInfo.configured) {
    return {
      ok: false,
      provider: providerInfo.provider,
      mailFrom: providerInfo.mailFrom,
      message:
        providerInfo.diagnostic ||
        'No outbound email transport configured. Set SMTP_URL (or SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, GMAIL_APP_PASSWORD) or RESEND_API_KEY and verified MAIL_FROM in environment secrets.',
    };
  }
  try {
    if (providerInfo.provider === 'smtp') {
      const transporter = createSmtpTransporter();
      await transporter.verify();
      return {
        ok: true,
        provider: 'smtp',
        mailFrom: providerInfo.mailFrom,
        message: `SMTP connection and credentials verified (${providerInfo.mailFrom || 'configured sender'}).`,
      };
    }

    if (providerInfo.provider === 'sendgrid') {
      const res = await fetch('https://api.sendgrid.com/v3/user/profile', {
        headers: { Authorization: `Bearer ${process.env.SENDGRID_API_KEY!.trim()}` },
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) {
        return {
          ok: false,
          provider: 'sendgrid',
          mailFrom: providerInfo.mailFrom,
          message: `SendGrid API rejected credentials (HTTP ${res.status}).`,
        };
      }
      return {
        ok: true,
        provider: 'sendgrid',
        mailFrom: providerInfo.mailFrom,
        message: `SendGrid API key verified. Sender: ${providerInfo.mailFrom}.`,
      };
    }

    if (providerInfo.provider === 'brevo') {
      const res = await fetch('https://api.brevo.com/v3/account', {
        headers: { 'api-key': process.env.BREVO_API_KEY!.trim(), Accept: 'application/json' },
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) {
        return {
          ok: false,
          provider: 'brevo',
          mailFrom: providerInfo.mailFrom,
          message: `Brevo API rejected credentials (HTTP ${res.status}).`,
        };
      }
      return {
        ok: true,
        provider: 'brevo',
        mailFrom: providerInfo.mailFrom,
        message: `Brevo API key verified. Sender: ${providerInfo.mailFrom}.`,
      };
    }

    const res = await fetch('https://api.resend.com/domains', {
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY!.trim()}` },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      return {
        ok: false,
        provider: 'resend',
        mailFrom: providerInfo.mailFrom,
        message: `Resend API rejected credentials (HTTP ${res.status}).`,
      };
    }
    const domainsData = (await res.json().catch(() => ({}))) as {
      data?: Array<{ name?: string; status?: string }>;
    };
    const senderDomain = providerInfo.mailFrom ? parseEmailAddress(providerInfo.mailFrom).domain : '';
    if (senderDomain === 'resend.dev') {
      return {
        ok: true,
        provider: 'resend',
        mailFrom: providerInfo.mailFrom,
        message:
          'Resend API verified in sandbox mode (resend.dev). Note: Resend sandbox only sends to your own Resend account email until you verify a custom domain in MAIL_FROM.',
      };
    }
    const matchedDomain = (domainsData.data || []).find(
      (d) => (d.name || '').toLowerCase() === senderDomain,
    );
    if (!matchedDomain) {
      return {
        ok: false,
        provider: 'resend',
        mailFrom: providerInfo.mailFrom,
        message: `Resend API key works, but sending domain "${senderDomain}" is not added/verified in your Resend account.`,
      };
    }
    if (matchedDomain.status !== 'verified') {
      return {
        ok: false,
        provider: 'resend',
        mailFrom: providerInfo.mailFrom,
        message: `Resend domain "${senderDomain}" status is "${matchedDomain.status || 'pending'}". Complete DNS verification in Resend before live sending.`,
      };
    }
    return {
      ok: true,
      provider: 'resend',
      mailFrom: providerInfo.mailFrom,
      message: `Resend API key and sending domain "${senderDomain}" are verified (${providerInfo.mailFrom}).`,
    };
  } catch (err) {
    return {
      ok: false,
      provider: providerInfo.provider,
      mailFrom: providerInfo.mailFrom,
      message: err instanceof Error ? err.message.slice(0, 280) : 'Mail transport verification failed.',
    };
  }
}

export async function syncResendDeliveryStatus(deliveryId: string): Promise<{
  ok: boolean;
  status: EmailDeliveryRecord['status'];
  lastEvent: string | null;
  error: string | null;
}> {
  const row = db
    .prepare(`SELECT id, status, provider, provider_message_id, last_error FROM email_deliveries WHERE id = ?`)
    .get(deliveryId) as
    | {
        id: string;
        status: EmailDeliveryRecord['status'];
        provider: string;
        provider_message_id: string | null;
        last_error: string | null;
      }
    | undefined;
  if (!row) {
    return { ok: false, status: 'failed', lastEvent: null, error: 'Delivery record not found.' };
  }
  if (row.provider !== 'resend' || !row.provider_message_id) {
    return {
      ok: false,
      status: row.status,
      lastEvent: null,
      error: 'Live status lookup is available for sent Resend messages with a provider message ID.',
    };
  }
  const apiKey = process.env.RESEND_API_KEY?.trim();
  if (!apiKey) {
    return { ok: false, status: row.status, lastEvent: null, error: 'RESEND_API_KEY is not configured.' };
  }

  const res = await fetch(`https://api.resend.com/emails/${encodeURIComponent(row.provider_message_id)}`, {
    headers: { Authorization: `Bearer ${apiKey}` },
    signal: AbortSignal.timeout(10_000),
  });
  const data = (await res.json().catch(() => ({}))) as {
    last_event?: string;
    message?: string;
  };
  if (!res.ok) {
    return {
      ok: false,
      status: row.status,
      lastEvent: null,
      error: data.message || `Resend status query failed (HTTP ${res.status}).`,
    };
  }

  const lastEvent = (data.last_event || '').toLowerCase();
  let nextStatus: EmailDeliveryRecord['status'] = row.status;
  let nextError: string | null = row.last_error;

  if (lastEvent === 'delivered') {
    nextStatus = 'delivered';
    nextError = null;
  } else if (lastEvent === 'bounced' || lastEvent === 'complained') {
    nextStatus = 'bounced';
    nextError = `Resend reported ${lastEvent}.`;
  } else if (lastEvent === 'failed' || lastEvent === 'delivery_delayed') {
    nextStatus = lastEvent === 'failed' ? 'failed' : row.status;
    nextError = `Resend event: ${lastEvent}.`;
  }

  db.prepare(`UPDATE email_deliveries SET status = ?, last_error = ? WHERE id = ?`).run(
    nextStatus,
    nextError,
    row.id,
  );
  return { ok: true, status: nextStatus, lastEvent: lastEvent || null, error: nextError };
}

export function verifyAndProcessResendWebhook(params: {
  rawBody: Buffer;
  svixId: string;
  svixTimestamp: string;
  svixSignature: string;
}): { ok: boolean; statusCode: number; message: string } {
  const secret = process.env.RESEND_WEBHOOK_SECRET?.trim();
  if (!secret) {
    return { ok: false, statusCode: 503, message: 'RESEND_WEBHOOK_SECRET is not configured.' };
  }
  if (!params.svixId || !params.svixTimestamp || !params.svixSignature) {
    return { ok: false, statusCode: 400, message: 'Missing webhook signature headers.' };
  }

  const tsNum = Number(params.svixTimestamp);
  if (!Number.isFinite(tsNum) || Math.abs(Date.now() / 1000 - tsNum) > 300) {
    return { ok: false, statusCode: 401, message: 'Stale webhook timestamp.' };
  }

  const rawSecret = secret.startsWith('whsec_') ? secret.slice(6) : secret;
  const keyBuf = Buffer.from(rawSecret, 'base64');
  const signedContent = `${params.svixId}.${params.svixTimestamp}.${params.rawBody.toString('utf8')}`;
  const expectedSig = crypto.createHmac('sha256', keyBuf).update(signedContent).digest('base64');
  const signatures = params.svixSignature
    .split(/\s+/)
    .map((part) => part.trim())
    .filter((part) => part.startsWith('v1,'))
    .map((part) => part.slice(3));

  const valid = signatures.some((sig) => {
    const a = Buffer.from(sig, 'utf8');
    const b = Buffer.from(expectedSig, 'utf8');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  });

  if (!valid) {
    return { ok: false, statusCode: 401, message: 'Invalid webhook signature.' };
  }

  let evt: {
    type?: string;
    data?: {
      email_id?: string;
      to?: string[];
      bounce?: { message?: string };
      reason?: string;
    };
  };
  try {
    evt = JSON.parse(params.rawBody.toString('utf8')) as typeof evt;
  } catch {
    return { ok: false, statusCode: 400, message: 'Malformed JSON payload.' };
  }

  const emailId = evt.data?.email_id?.trim();
  const evtType = (evt.type || '').toLowerCase();
  if (!emailId || !evtType) {
    return { ok: true, statusCode: 200, message: 'Ignored event without email_id.' };
  }

  const row = db
    .prepare(`SELECT id, user_id, recipient_email, email_type FROM email_deliveries WHERE provider_message_id = ? LIMIT 1`)
    .get(emailId) as
    | { id: string; user_id: string | null; recipient_email: string; email_type: string }
    | undefined;

  if (!row) {
    return { ok: true, statusCode: 200, message: 'No matching delivery record.' };
  }

  if (evtType === 'email.delivered') {
    db.prepare(`UPDATE email_deliveries SET status = 'delivered', last_error = NULL WHERE id = ?`).run(row.id);
    console.info(`[CCI-MAIL-WEBHOOK] DELIVERED messageId=${emailId} to=${maskEmailForLog(row.recipient_email)}`);
  } else if (evtType === 'email.bounced' || evtType === 'email.complained' || evtType === 'email.failed') {
    const reason =
      evt.data?.bounce?.message || evt.data?.reason || `Provider reported ${evtType}.`;
    const nextStatus = evtType === 'email.failed' ? 'failed' : 'bounced';
    db.prepare(`UPDATE email_deliveries SET status = ?, last_error = ? WHERE id = ?`).run(
      nextStatus,
      reason.slice(0, 320),
      row.id,
    );
    console.error(
      `[CCI-MAIL-WEBHOOK] ${nextStatus.toUpperCase()} messageId=${emailId} to=${maskEmailForLog(row.recipient_email)} reason=${reason.slice(0, 180)}`,
    );
    recordVerificationEvent({
      userId: row.user_id,
      email: row.recipient_email,
      flowType: row.email_type,
      outcome: 'delivery_bounced',
      deliveryStatus: nextStatus,
      ipAddress: 'webhook',
      userAgent: 'Resend-Webhook',
      details: `Post-send failure (${evtType}): ${reason.slice(0, 180)}`,
    });
  } else if (evtType === 'email.delivery_delayed') {
    db.prepare(`UPDATE email_deliveries SET last_error = ? WHERE id = ?`).run(
      'Provider reported temporary delivery delay.',
      row.id,
    );
  }

  return { ok: true, statusCode: 200, message: 'Processed webhook event.' };
}

export function startEmailRetryWorker(): void {
  if (retryWorkerStarted) return;
  retryWorkerStarted = true;
  const timer = setInterval(() => {
    void processDueEmailRetries().catch(() => {});
  }, 20_000);
  timer.unref();
}
