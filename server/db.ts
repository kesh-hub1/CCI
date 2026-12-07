import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  INITIAL_TICKERS,
  INITIAL_WALLETS,
  type AdminActivityNotification,
  type AdminActivityNotificationType,
  type AdminDemoTransaction,
  type AdminDepositNotification,
  type AdminRegistrationRecord,
  type AssetTicker,
  type AuditLogEntry,
  type DailyRateMode,
  type DepositRequestRecord,
  type DepositVerificationStatus,
  type DeviceCategory,
  type EmailDeliveryRecord,
  type KnownDeviceRecord,
  type InterestMethod,
  type InvestmentRecord,
  type InvestmentStatus,
  type LedgerTransaction,
  type LoginHistoryEntry,
  type MiningLevelStatus,
  type MiningRewardRecord,
  type MiningSummary,
  type NotificationItem,
  type PlatformSettings,
  type SessionInfo,
  type SupportAttachmentMeta,
  type SupportMessage,
  type SupportTicket,
  type TierApprovalRecord,
  type TierApprovalStatus,
  type TierCardStatus,
  type TierSummary,
  type UserAccount,
  type VerificationEventRecord,
  type WalletConfig,
  type WithdrawalRecord,
} from '../shared/types.ts';

const DATA_DIR = path.resolve(process.env.CCI_DATA_DIR?.trim() || path.join(process.cwd(), 'data'));
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const DB_PATH = path.join(DATA_DIR, 'cci.db');
export const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

export function runInTransaction<T>(fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore rollback failure
    }
    throw err;
  }
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derivedBuf = crypto.scryptSync(password, salt, 64);
  if (keyBuf.length !== derivedBuf.length) return false;
  return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

export function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

export function generateReference(prefix: string): string {
  const rand = crypto.randomBytes(4).toString('hex').toUpperCase();
  const stamp = Date.now().toString(36).toUpperCase().slice(-5);
  return `${prefix}-${stamp}-${rand}`;
}

/**
 * Generates sequential, permanent, collision-free User IDs: CCI-100001, CCI-100002, ...
 * Must be called inside an active transaction or atomically.
 */
export function generateAccountCode(): string {
  const row = db
    .prepare(`SELECT next_val FROM id_sequences WHERE name = 'user_account_code'`)
    .get() as { next_val: number } | undefined;

  let seq = row ? Number(row.next_val) : 100001;
  while (true) {
    const candidate = `CCI-${seq}`;
    const exists = db
      .prepare(`SELECT 1 FROM users WHERE account_code = ?`)
      .get(candidate);
    if (!exists) {
      db.prepare(`
        INSERT INTO id_sequences (name, next_val) VALUES ('user_account_code', ?)
        ON CONFLICT(name) DO UPDATE SET next_val = excluded.next_val
      `).run(seq + 1);
      return candidate;
    }
    seq += 1;
  }
}

export function generateTicketNumber(): string {
  const row = db
    .prepare(`SELECT next_val FROM id_sequences WHERE name = 'support_ticket'`)
    .get() as { next_val: number } | undefined;
  const seq = row ? Number(row.next_val) : 100001;
  db.prepare(`
    INSERT INTO id_sequences (name, next_val) VALUES ('support_ticket', ?)
    ON CONFLICT(name) DO UPDATE SET next_val = excluded.next_val
  `).run(seq + 1);
  return `CCI-SUP-${seq}`;
}

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function generateTotpSecret(): string {
  const bytes = crypto.randomBytes(20);
  let bits = '';
  for (const b of bytes) {
    bits += b.toString(2).padStart(8, '0');
  }
  let out = '';
  for (let i = 0; i < bits.length; i += 5) {
    const chunk = bits.slice(i, i + 5);
    if (chunk.length === 5) {
      out += BASE32_ALPHABET[parseInt(chunk, 2)];
    }
  }
  return out;
}

function base32ToBuffer(secret: string): Buffer {
  const cleaned = secret.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = '';
  for (const ch of cleaned) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx !== -1) {
      bits += idx.toString(2).padStart(5, '0');
    }
  }
  const bytes: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) {
    bytes.push(parseInt(bits.slice(i, i + 8), 2));
  }
  return Buffer.from(bytes);
}

export function verifyTotpCode(secret: string, token: string): boolean {
  const cleanToken = token.trim();
  if (!/^\d{6}$/.test(cleanToken)) return false;
  const key = base32ToBuffer(secret);
  const currentStep = Math.floor(Date.now() / 1000 / 30);

  for (let offset = -1; offset <= 1; offset++) {
    const counter = BigInt(currentStep + offset);
    const msg = Buffer.alloc(8);
    msg.writeBigUInt64BE(counter);
    const hmac = crypto.createHmac('sha1', key).update(msg).digest();
    const pos = hmac[hmac.length - 1] & 0x0f;
    const code =
      (((hmac[pos] & 0x7f) << 24) |
        ((hmac[pos + 1] & 0xff) << 16) |
        ((hmac[pos + 2] & 0xff) << 8) |
        (hmac[pos + 3] & 0xff)) %
      1000000;
    const padded = String(code).padStart(6, '0');
    if (crypto.timingSafeEqual(Buffer.from(padded), Buffer.from(cleanToken))) {
      return true;
    }
  }
  return false;
}

export function initDatabase(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS id_sequences (
      name TEXT PRIMARY KEY,
      next_val INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      account_code TEXT UNIQUE NOT NULL,
      full_name TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT,
      role TEXT NOT NULL DEFAULT 'user' CHECK(role IN ('user', 'admin')),
      email_verified INTEGER NOT NULL DEFAULT 0,
      google_sub TEXT UNIQUE,
      google_email TEXT,
      apple_sub TEXT UNIQUE,
      apple_email TEXT,
      apple_is_private_email INTEGER NOT NULL DEFAULT 0,
      totp_secret TEXT,
      totp_enabled INTEGER NOT NULL DEFAULT 0,
      unlocked_tier INTEGER NOT NULL DEFAULT 0 CHECK(unlocked_tier >= 0 AND unlocked_tier <= 3),
      activated_mining_level INTEGER NOT NULL DEFAULT 0 CHECK(activated_mining_level >= 0 AND activated_mining_level <= 5),
      demo_usd_balance REAL NOT NULL DEFAULT 0,
      welcome_email_sent_at TEXT,
      account_status TEXT NOT NULL DEFAULT 'active' CHECK(account_status IN ('active', 'suspended')),
      suspended_reason TEXT,
      suspended_at TEXT,
      suspended_by TEXT,
      terms_accepted_at TEXT,
      privacy_accepted_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      token_hash TEXT UNIQUE NOT NULL,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      device_label TEXT NOT NULL,
      ip_address TEXT NOT NULL,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      revoked INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS email_tokens (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      purpose TEXT NOT NULL CHECK(purpose IN ('verify_email', 'password_reset', 'link_verification')),
      code_hash TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      used INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS oauth_states (
      state TEXT PRIMARY KEY,
      provider TEXT NOT NULL CHECK(provider IN ('google', 'apple')),
      nonce TEXT NOT NULL,
      code_verifier TEXT,
      redirect_uri TEXT NOT NULL,
      link_user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
      flow_mode TEXT NOT NULL DEFAULT 'popup',
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS oauth_handoffs (
      code_hash TEXT PRIMARY KEY,
      payload_json TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      used INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS oauth_link_challenges (
      id TEXT PRIMARY KEY,
      token_hash TEXT UNIQUE NOT NULL,
      provider TEXT NOT NULL CHECK(provider IN ('google', 'apple')),
      provider_sub TEXT NOT NULL,
      provider_email TEXT NOT NULL,
      provider_name TEXT,
      is_private_email INTEGER NOT NULL DEFAULT 0,
      target_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      email_code_hash TEXT,
      attempts INTEGER NOT NULL DEFAULT 0,
      expires_at TEXT NOT NULL,
      used INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS email_deliveries (
      id TEXT PRIMARY KEY,
      user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      recipient_email TEXT NOT NULL,
      reply_to TEXT,
      email_type TEXT NOT NULL CHECK(email_type IN (
        'welcome',
        'verify_email',
        'login_verification',
        'password_reset',
        'link_verification',
        'login_security_alert',
        'support_ticket_confirmation',
        'admin_email_change',
        'admin_registration_alert',
        'admin_deposit_alert',
        'admin_withdrawal_alert',
        'admin_support_ticket',
        'admin_security_alert',
        'support_reply_notice'
      )),
      subject TEXT NOT NULL,
      html_body TEXT NOT NULL,
      text_body TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('pending', 'sent', 'delivered', 'bounced', 'retrying', 'failed', 'not_configured')),
      provider TEXT NOT NULL,
      provider_message_id TEXT,
      attempts INTEGER NOT NULL DEFAULT 0,
      max_attempts INTEGER NOT NULL DEFAULT 3,
      last_error TEXT,
      next_retry_at TEXT,
      sent_at TEXT,
      idempotency_key TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS auth_challenges (
      id TEXT PRIMARY KEY,
      token_hash TEXT UNIQUE NOT NULL,
      flow_type TEXT NOT NULL CHECK(flow_type IN (
        'register',
        'login',
        'google_login',
        'google_register',
        'apple_login',
        'apple_register'
      )),
      user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
      target_email TEXT NOT NULL,
      pending_full_name TEXT,
      pending_password_hash TEXT,
      auth_method TEXT NOT NULL DEFAULT 'email',
      provider TEXT,
      provider_sub TEXT,
      provider_name TEXT,
      provider_email TEXT,
      is_private_email INTEGER NOT NULL DEFAULT 0,
      code_hash TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      resend_available_at TEXT NOT NULL,
      resend_count INTEGER NOT NULL DEFAULT 0,
      attempts INTEGER NOT NULL DEFAULT 0,
      max_attempts INTEGER NOT NULL DEFAULT 5,
      used INTEGER NOT NULL DEFAULT 0,
      verified_at TEXT,
      ip_address TEXT NOT NULL,
      user_agent TEXT NOT NULL DEFAULT 'Web Browser',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS verification_events (
      id TEXT PRIMARY KEY,
      user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      account_code TEXT,
      email TEXT NOT NULL,
      flow_type TEXT NOT NULL,
      outcome TEXT NOT NULL CHECK(outcome IN (
        'issued',
        'verified',
        'failed_code',
        'expired',
        'already_used',
        'locked',
        'resent',
        'delivery_bounced'
      )),
      detail TEXT NOT NULL,
      ip_address TEXT NOT NULL,
      user_agent TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS admin_email_change_requests (
      id TEXT PRIMARY KEY,
      admin_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      new_email TEXT NOT NULL,
      code_hash TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      expires_at TEXT NOT NULL,
      used INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS wallets (
      ticker TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      network TEXT NOT NULL,
      address TEXT NOT NULL,
      destination_tag_required INTEGER NOT NULL DEFAULT 0,
      destination_tag TEXT,
      destination_tag_note TEXT NOT NULL,
      min_confirmations INTEGER NOT NULL DEFAULT 1,
      estimated_fee REAL NOT NULL DEFAULT 0,
      deposit_instructions TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'testing', 'disabled')),
      address_validated INTEGER NOT NULL DEFAULT 1,
      is_initial INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS real_balances (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      ticker TEXT NOT NULL REFERENCES wallets(ticker),
      amount REAL NOT NULL DEFAULT 0 CHECK(amount >= 0),
      PRIMARY KEY (user_id, ticker)
    );

    CREATE TABLE IF NOT EXISTS admin_demo_accounts (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      demo_usd_balance REAL NOT NULL DEFAULT 1000000.00 CHECK(demo_usd_balance >= 0),
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS admin_demo_transactions (
      id TEXT PRIMARY KEY,
      reference TEXT UNIQUE NOT NULL,
      admin_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      category TEXT NOT NULL CHECK(category IN ('demo_init', 'demo_deposit', 'demo_mining', 'demo_investment', 'demo_external_transfer')),
      ticker TEXT NOT NULL,
      network TEXT,
      amount_usd REAL NOT NULL,
      asset_amount REAL,
      destination_address TEXT,
      description TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_demo_mining (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      demo_balance_usd INTEGER NOT NULL DEFAULT 0 CHECK(demo_balance_usd >= 0),
      active_started_at TEXT,
      active_completes_at TEXT,
      completed_sessions INTEGER NOT NULL DEFAULT 0 CHECK(completed_sessions >= 0),
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS verified_deposit_hashes (
      tx_hash TEXT NOT NULL,
      network TEXT NOT NULL,
      user_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (tx_hash, network)
    );

    CREATE TABLE IF NOT EXISTS deposit_requests (
      id TEXT PRIMARY KEY,
      reference TEXT UNIQUE NOT NULL,
      user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      user_account_code TEXT,
      ticker TEXT NOT NULL CHECK(ticker IN ('BTC', 'ETH', 'SOL', 'XRP')),
      network TEXT NOT NULL,
      destination_address TEXT NOT NULL,
      intended_amount REAL,
      verified_amount REAL,
      estimated_usd_value REAL,
      conversion_rate_usd REAL,
      valuation_timestamp TEXT,
      intended_tier INTEGER NOT NULL DEFAULT 0,
      intended_mining_level INTEGER NOT NULL DEFAULT 0,
      tx_hash TEXT,
      confirmations INTEGER NOT NULL DEFAULT 0,
      required_confirmations INTEGER NOT NULL DEFAULT 1,
      verification_status TEXT NOT NULL DEFAULT 'Deposit detected',
      attribution_status TEXT NOT NULL DEFAULT 'matched' CHECK(attribution_status IN ('matched', 'unmatched', 'disputed')),
      review_note TEXT,
      detected_at TEXT NOT NULL,
      credited_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS admin_deposit_notifications (
      id TEXT PRIMARY KEY,
      deposit_request_id TEXT REFERENCES deposit_requests(id) ON DELETE SET NULL,
      reference TEXT NOT NULL,
      user_id TEXT,
      user_account_code TEXT,
      ticker TEXT NOT NULL,
      network TEXT NOT NULL,
      amount REAL NOT NULL DEFAULT 0,
      estimated_usd_value REAL,
      destination_address TEXT NOT NULL,
      tx_hash TEXT,
      detected_at TEXT NOT NULL,
      confirmation_status TEXT NOT NULL,
      selected_tier INTEGER NOT NULL DEFAULT 0,
      selected_mining_level INTEGER NOT NULL DEFAULT 0,
      verification_status TEXT NOT NULL,
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS withdrawal_requests (
      id TEXT PRIMARY KEY,
      reference TEXT UNIQUE NOT NULL,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      ledger_type TEXT NOT NULL DEFAULT 'real',
      ticker TEXT NOT NULL,
      network TEXT NOT NULL,
      destination_address TEXT NOT NULL,
      destination_tag TEXT,
      amount REAL NOT NULL CHECK(amount > 0),
      fee REAL NOT NULL DEFAULT 0,
      usd_value_at_request REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL CHECK(status IN ('pending_review', 'approved', 'completed', 'rejected')),
      tx_hash TEXT,
      reviewed_by TEXT,
      review_note TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS platform_settings (
      id TEXT PRIMARY KEY,
      tier_qualification_mode TEXT NOT NULL DEFAULT 'cumulative_deposits' CHECK(tier_qualification_mode IN ('cumulative_deposits', 'current_qualifying_balance')),
      tier1_threshold_usd REAL NOT NULL DEFAULT 5000,
      tier2_threshold_usd REAL NOT NULL DEFAULT 30000,
      tier3_threshold_usd REAL NOT NULL DEFAULT 50000,
      mining1_threshold_usd REAL NOT NULL DEFAULT 100,
      mining2_threshold_usd REAL NOT NULL DEFAULT 200,
      mining3_threshold_usd REAL NOT NULL DEFAULT 300,
      mining4_threshold_usd REAL NOT NULL DEFAULT 400,
      mining5_threshold_usd REAL NOT NULL DEFAULT 500,
      min_investment_usd REAL NOT NULL DEFAULT 1500,
      max_investment_usd REAL NOT NULL DEFAULT 20000,
      min_duration_months INTEGER NOT NULL DEFAULT 1,
      max_duration_months INTEGER NOT NULL DEFAULT 6,
      daily_rate_mode TEXT NOT NULL DEFAULT 'percent_0_02' CHECK(daily_rate_mode IN ('percent_0_02', 'decimal_0_02')),
      interest_method TEXT NOT NULL DEFAULT 'simple' CHECK(interest_method IN ('simple', 'compound')),
      investment_fee_percent REAL NOT NULL DEFAULT 0,
      enforce_mining_level3_withdrawals INTEGER NOT NULL DEFAULT 0,
      human_support_available INTEGER NOT NULL DEFAULT 1,
      official_contact_email TEXT NOT NULL DEFAULT 'cryptocloudinvestment18@gmail.com',
      admin_notification_email TEXT NOT NULL DEFAULT 'cryptocloudinvestment18@gmail.com',
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS investments (
      id TEXT PRIMARY KEY,
      reference TEXT UNIQUE NOT NULL,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      ticker TEXT NOT NULL CHECK(ticker IN ('BTC', 'ETH', 'SOL', 'XRP')),
      network TEXT NOT NULL,
      principal_usd REAL NOT NULL CHECK(principal_usd > 0),
      asset_amount REAL NOT NULL CHECK(asset_amount > 0),
      entry_spot_price_usd REAL NOT NULL CHECK(entry_spot_price_usd > 0),
      duration_months INTEGER NOT NULL CHECK(duration_months >= 1 AND duration_months <= 6),
      duration_days INTEGER NOT NULL,
      daily_rate_mode TEXT NOT NULL CHECK(daily_rate_mode IN ('percent_0_02', 'decimal_0_02')),
      daily_rate_factor REAL NOT NULL,
      interest_method TEXT NOT NULL CHECK(interest_method IN ('simple', 'compound')),
      fee_percent REAL NOT NULL DEFAULT 0,
      estimated_return_usd REAL NOT NULL,
      estimated_total_usd REAL NOT NULL,
      realised_earnings_usd REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL CHECK(status IN ('Pending', 'Active', 'Matured', 'Cancelled')),
      start_date TEXT NOT NULL,
      maturity_date TEXT NOT NULL,
      withdrawal_terms TEXT NOT NULL,
      funding_verified INTEGER NOT NULL DEFAULT 0,
      supporting_source_note TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS mining_rewards (
      id TEXT PRIMARY KEY,
      reference TEXT UNIQUE NOT NULL,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      level INTEGER NOT NULL CHECK(level >= 1 AND level <= 5),
      ticker TEXT NOT NULL CHECK(ticker IN ('BTC', 'ETH', 'SOL', 'XRP')),
      amount_asset REAL NOT NULL CHECK(amount_asset > 0),
      amount_usd REAL NOT NULL CHECK(amount_usd > 0),
      revenue_source TEXT NOT NULL,
      calculation_note TEXT NOT NULL,
      tx_hash TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      actor_user_id TEXT NOT NULL,
      actor_email TEXT NOT NULL,
      action TEXT NOT NULL,
      target_user_id TEXT,
      target_account_code TEXT,
      reference TEXT,
      reason TEXT,
      before_value TEXT,
      after_value TEXT,
      details TEXT NOT NULL,
      ip_address TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      category TEXT NOT NULL,
      reference TEXT,
      status_label TEXT,
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS login_history (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      method TEXT NOT NULL,
      ip_address TEXT NOT NULL,
      user_agent TEXT NOT NULL,
      device_category TEXT NOT NULL DEFAULT 'unknown',
      browser TEXT NOT NULL DEFAULT 'Unknown Browser',
      os TEXT NOT NULL DEFAULT 'Unknown OS',
      device_label TEXT NOT NULL DEFAULT 'Unknown Device',
      device_hash TEXT,
      is_new_device INTEGER NOT NULL DEFAULT 0,
      suspicious_reported INTEGER NOT NULL DEFAULT 0,
      suspicious_note TEXT,
      reported_at TEXT,
      idempotency_key TEXT,
      success INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS known_devices (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      device_hash TEXT NOT NULL,
      device_category TEXT NOT NULL,
      browser TEXT NOT NULL,
      os TEXT NOT NULL,
      device_label TEXT NOT NULL,
      first_seen_at TEXT NOT NULL,
      last_seen_at TEXT NOT NULL,
      trusted INTEGER NOT NULL DEFAULT 1,
      UNIQUE(user_id, device_hash)
    );

    CREATE TABLE IF NOT EXISTS admin_notifications (
      id TEXT PRIMARY KEY,
      notification_type TEXT NOT NULL CHECK(notification_type IN (
        'registration',
        'login_security',
        'new_device',
        'suspicious_report',
        'support_ticket'
      )),
      severity TEXT NOT NULL DEFAULT 'info' CHECK(severity IN ('info', 'warning', 'critical')),
      user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      user_account_code TEXT,
      user_email TEXT,
      user_name TEXT,
      auth_method TEXT,
      device_category TEXT,
      browser TEXT,
      os TEXT,
      device_label TEXT,
      reference TEXT,
      title TEXT NOT NULL,
      summary TEXT NOT NULL,
      email_delivery_status TEXT,
      idempotency_key TEXT,
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS support_tickets (
      id TEXT PRIMARY KEY,
      ticket_number TEXT UNIQUE NOT NULL,
      user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      user_account_code TEXT,
      guest_email TEXT,
      customer_name TEXT,
      submitted_account_code TEXT,
      subject TEXT NOT NULL,
      category TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open', 'escalated_human', 'resolved')),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS support_messages (
      id TEXT PRIMARY KEY,
      ticket_id TEXT NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
      sender_role TEXT NOT NULL CHECK(sender_role IN ('user', 'ai_assistant', 'human_agent')),
      sender_label TEXT NOT NULL,
      is_ai_generated INTEGER NOT NULL DEFAULT 0,
      content TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS support_ticket_attachments (
      id TEXT PRIMARY KEY,
      ticket_id TEXT NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
      filename TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      content_base64 TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS real_transactions (
      id TEXT PRIMARY KEY,
      reference TEXT UNIQUE NOT NULL,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      counterparty_user_id TEXT,
      tx_type TEXT NOT NULL,
      ticker TEXT NOT NULL,
      network TEXT,
      amount REAL NOT NULL,
      usd_value_at_tx REAL NOT NULL DEFAULT 0,
      conversion_rate_usd REAL,
      valuation_timestamp TEXT,
      fee REAL NOT NULL DEFAULT 0,
      destination_address TEXT,
      tx_hash TEXT,
      confirmations INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL CHECK(status IN ('pending', 'verifying', 'confirmed', 'completed', 'rejected')),
      description TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS tier_approvals (
      id TEXT PRIMARY KEY,
      reference TEXT UNIQUE NOT NULL,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      user_account_code TEXT NOT NULL,
      previous_tier INTEGER NOT NULL DEFAULT 0 CHECK(previous_tier >= 0 AND previous_tier <= 3),
      requested_tier INTEGER NOT NULL DEFAULT 0 CHECK(requested_tier >= 0 AND requested_tier <= 3),
      approved_tier INTEGER NOT NULL DEFAULT 0 CHECK(approved_tier >= 0 AND approved_tier <= 3),
      tier_reference_amount_usd REAL NOT NULL DEFAULT 0 CHECK(tier_reference_amount_usd >= 0),
      status TEXT NOT NULL CHECK(status IN ('pending_review', 'approved', 'rejected')),
      admin_user_id TEXT,
      admin_email TEXT,
      deposit_verification_refs TEXT NOT NULL DEFAULT '[]',
      decision_reason TEXT,
      approved_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);

  // Safe column upgrades for pre-existing SQLite DBs
  const userCols = db.prepare(`PRAGMA table_info(users)`).all() as Array<{ name: string }>;
  if (!userCols.some((c) => c.name === 'unlocked_tier')) {
    db.exec(`ALTER TABLE users ADD COLUMN unlocked_tier INTEGER NOT NULL DEFAULT 0;`);
  }
  if (!userCols.some((c) => c.name === 'activated_mining_level')) {
    db.exec(`ALTER TABLE users ADD COLUMN activated_mining_level INTEGER NOT NULL DEFAULT 0;`);
  }
  if (!userCols.some((c) => c.name === 'google_email')) {
    db.exec(`ALTER TABLE users ADD COLUMN google_email TEXT;`);
  }
  if (!userCols.some((c) => c.name === 'apple_email')) {
    db.exec(`ALTER TABLE users ADD COLUMN apple_email TEXT;`);
  }
  if (!userCols.some((c) => c.name === 'apple_is_private_email')) {
    db.exec(`ALTER TABLE users ADD COLUMN apple_is_private_email INTEGER NOT NULL DEFAULT 0;`);
  }
  if (!userCols.some((c) => c.name === 'welcome_email_sent_at')) {
    db.exec(`ALTER TABLE users ADD COLUMN welcome_email_sent_at TEXT;`);
  }
  if (!userCols.some((c) => c.name === 'account_status')) {
    db.exec(`ALTER TABLE users ADD COLUMN account_status TEXT NOT NULL DEFAULT 'active';`);
  }
  if (!userCols.some((c) => c.name === 'suspended_reason')) {
    db.exec(`ALTER TABLE users ADD COLUMN suspended_reason TEXT;`);
  }
  if (!userCols.some((c) => c.name === 'suspended_at')) {
    db.exec(`ALTER TABLE users ADD COLUMN suspended_at TEXT;`);
  }
  if (!userCols.some((c) => c.name === 'suspended_by')) {
    db.exec(`ALTER TABLE users ADD COLUMN suspended_by TEXT;`);
  }

  const authChallengeCols = db
    .prepare(`PRAGMA table_info(auth_challenges)`)
    .all() as Array<{ name: string }>;
  if (!authChallengeCols.some((c) => c.name === 'auth_method')) {
    db.exec(`ALTER TABLE auth_challenges ADD COLUMN auth_method TEXT NOT NULL DEFAULT 'email';`);
  }
  if (!authChallengeCols.some((c) => c.name === 'provider_email')) {
    db.exec(`ALTER TABLE auth_challenges ADD COLUMN provider_email TEXT;`);
  }
  if (!authChallengeCols.some((c) => c.name === 'max_attempts')) {
    db.exec(`ALTER TABLE auth_challenges ADD COLUMN max_attempts INTEGER NOT NULL DEFAULT 5;`);
  }
  if (!authChallengeCols.some((c) => c.name === 'verified_at')) {
    db.exec(`ALTER TABLE auth_challenges ADD COLUMN verified_at TEXT;`);
  }
  if (!authChallengeCols.some((c) => c.name === 'user_agent')) {
    db.exec(
      `ALTER TABLE auth_challenges ADD COLUMN user_agent TEXT NOT NULL DEFAULT 'Web Browser';`,
    );
  }

  // Upgrade email_tokens CHECK constraint if created before link_verification
  const emailTokensSql = db
    .prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'email_tokens'`)
    .get() as { sql?: string } | undefined;
  if (emailTokensSql?.sql && !emailTokensSql.sql.includes('link_verification')) {
    db.exec(`
      CREATE TABLE email_tokens_v2 (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        purpose TEXT NOT NULL CHECK(purpose IN ('verify_email', 'password_reset', 'link_verification')),
        code_hash TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        used INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );
      INSERT INTO email_tokens_v2 SELECT * FROM email_tokens;
      DROP TABLE email_tokens;
      ALTER TABLE email_tokens_v2 RENAME TO email_tokens;
    `);
  }

  const emailDeliveryCols = db.prepare(`PRAGMA table_info(email_deliveries)`).all() as Array<{ name: string }>;
  if (!emailDeliveryCols.some((c) => c.name === 'reply_to')) {
    db.exec(`ALTER TABLE email_deliveries ADD COLUMN reply_to TEXT;`);
  }
  if (!emailDeliveryCols.some((c) => c.name === 'idempotency_key')) {
    db.exec(`ALTER TABLE email_deliveries ADD COLUMN idempotency_key TEXT;`);
  }
  if (!emailDeliveryCols.some((c) => c.name === 'attachments_json')) {
    db.exec(`ALTER TABLE email_deliveries ADD COLUMN attachments_json TEXT;`);
  }

  const emailDeliveriesSql = db
    .prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'email_deliveries'`)
    .get() as { sql?: string } | undefined;
  if (
    emailDeliveriesSql?.sql &&
    (!emailDeliveriesSql.sql.includes('admin_support_ticket') ||
      !emailDeliveriesSql.sql.includes('admin_email_change') ||
      !emailDeliveriesSql.sql.includes('login_security_alert') ||
      !emailDeliveriesSql.sql.includes('support_ticket_confirmation') ||
      !emailDeliveriesSql.sql.includes('admin_registration_alert') ||
      !emailDeliveriesSql.sql.includes('login_verification') ||
      !emailDeliveriesSql.sql.includes("'bounced'"))
  ) {
    db.exec(`
      CREATE TABLE email_deliveries_v4 (
        id TEXT PRIMARY KEY,
        user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
        recipient_email TEXT NOT NULL,
        reply_to TEXT,
        email_type TEXT NOT NULL CHECK(email_type IN (
          'welcome',
          'verify_email',
          'login_verification',
          'password_reset',
          'link_verification',
          'login_security_alert',
          'support_ticket_confirmation',
          'admin_email_change',
          'admin_registration_alert',
          'admin_deposit_alert',
          'admin_withdrawal_alert',
          'admin_support_ticket',
          'admin_security_alert',
          'support_reply_notice'
        )),
        subject TEXT NOT NULL,
        html_body TEXT NOT NULL,
        text_body TEXT NOT NULL,
        status TEXT NOT NULL CHECK(status IN ('pending', 'sent', 'delivered', 'bounced', 'retrying', 'failed', 'not_configured')),
        provider TEXT NOT NULL,
        provider_message_id TEXT,
        attempts INTEGER NOT NULL DEFAULT 0,
        max_attempts INTEGER NOT NULL DEFAULT 3,
        last_error TEXT,
        next_retry_at TEXT,
        sent_at TEXT,
        idempotency_key TEXT,
        created_at TEXT NOT NULL
      );
      INSERT INTO email_deliveries_v4 (
        id, user_id, recipient_email, reply_to, email_type, subject, html_body, text_body,
        status, provider, provider_message_id, attempts, max_attempts, last_error,
        next_retry_at, sent_at, idempotency_key, created_at
      )
      SELECT
        id, user_id, recipient_email, reply_to, email_type, subject, html_body, text_body,
        status, provider, provider_message_id, attempts, max_attempts, last_error,
        next_retry_at, sent_at, idempotency_key, created_at
      FROM email_deliveries;
      DROP TABLE email_deliveries;
      ALTER TABLE email_deliveries_v4 RENAME TO email_deliveries;
    `);
  }

  const refreshedEmailDeliveryCols = db
    .prepare(`PRAGMA table_info(email_deliveries)`)
    .all() as Array<{ name: string }>;
  if (!refreshedEmailDeliveryCols.some((c) => c.name === 'attachments_json')) {
    db.exec(`ALTER TABLE email_deliveries ADD COLUMN attachments_json TEXT;`);
  }

  const verificationEventsSql = db
    .prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'verification_events'`)
    .get() as { sql?: string } | undefined;
  if (verificationEventsSql?.sql && !verificationEventsSql.sql.includes("'delivery_bounced'")) {
    db.exec(`
      CREATE TABLE verification_events_v2 (
        id TEXT PRIMARY KEY,
        user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
        account_code TEXT,
        email TEXT NOT NULL,
        flow_type TEXT NOT NULL,
        outcome TEXT NOT NULL CHECK(outcome IN (
          'issued',
          'verified',
          'failed_code',
          'expired',
          'already_used',
          'locked',
          'resent',
          'delivery_bounced'
        )),
        detail TEXT NOT NULL,
        ip_address TEXT NOT NULL,
        user_agent TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      INSERT INTO verification_events_v2 (
        id, user_id, account_code, email, flow_type, outcome, detail, ip_address, user_agent, created_at
      )
      SELECT
        id, user_id, account_code, email, flow_type, outcome, detail, ip_address, user_agent, created_at
      FROM verification_events;
      DROP TABLE verification_events;
      ALTER TABLE verification_events_v2 RENAME TO verification_events;
    `);
  }

  const supportTicketCols = db.prepare(`PRAGMA table_info(support_tickets)`).all() as Array<{ name: string }>;
  if (!supportTicketCols.some((c) => c.name === 'customer_name')) {
    db.exec(`ALTER TABLE support_tickets ADD COLUMN customer_name TEXT;`);
  }
  if (!supportTicketCols.some((c) => c.name === 'submitted_account_code')) {
    db.exec(`ALTER TABLE support_tickets ADD COLUMN submitted_account_code TEXT;`);
  }
  db.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_email_deliveries_idemp
    ON email_deliveries(idempotency_key)
    WHERE idempotency_key IS NOT NULL;
  `);

  const loginCols = db.prepare(`PRAGMA table_info(login_history)`).all() as Array<{ name: string }>;
  const loginColAdds: Array<[string, string]> = [
    ['device_category', "TEXT NOT NULL DEFAULT 'unknown'"],
    ['browser', "TEXT NOT NULL DEFAULT 'Unknown Browser'"],
    ['os', "TEXT NOT NULL DEFAULT 'Unknown OS'"],
    ['device_label', "TEXT NOT NULL DEFAULT 'Unknown Device'"],
    ['device_hash', 'TEXT'],
    ['is_new_device', 'INTEGER NOT NULL DEFAULT 0'],
    ['suspicious_reported', 'INTEGER NOT NULL DEFAULT 0'],
    ['suspicious_note', 'TEXT'],
    ['reported_at', 'TEXT'],
    ['idempotency_key', 'TEXT'],
  ];
  for (const [col, def] of loginColAdds) {
    if (!loginCols.some((c) => c.name === col)) {
      db.exec(`ALTER TABLE login_history ADD COLUMN ${col} ${def};`);
    }
  }
  db.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_login_history_idemp
    ON login_history(idempotency_key)
    WHERE idempotency_key IS NOT NULL;
    CREATE INDEX IF NOT EXISTS idx_login_history_user_created
    ON login_history(user_id, created_at DESC);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_admin_notifications_idemp
    ON admin_notifications(idempotency_key)
    WHERE idempotency_key IS NOT NULL;
  `);

  const settingsCols = db.prepare(`PRAGMA table_info(platform_settings)`).all() as Array<{ name: string }>;
  if (!settingsCols.some((c) => c.name === 'human_support_available')) {
    db.exec(`ALTER TABLE platform_settings ADD COLUMN human_support_available INTEGER NOT NULL DEFAULT 1;`);
  }
  if (!settingsCols.some((c) => c.name === 'official_contact_email')) {
    db.exec(`ALTER TABLE platform_settings ADD COLUMN official_contact_email TEXT NOT NULL DEFAULT 'cryptocloudinvestment18@gmail.com';`);
  }
  if (!settingsCols.some((c) => c.name === 'admin_notification_email')) {
    db.exec(`ALTER TABLE platform_settings ADD COLUMN admin_notification_email TEXT NOT NULL DEFAULT 'cryptocloudinvestment18@gmail.com';`);
  }

  const notifCols = db.prepare(`PRAGMA table_info(notifications)`).all() as Array<{ name: string }>;
  if (!notifCols.some((c) => c.name === 'reference')) {
    // Recreate notifications without restrictive legacy CHECK so all 9 notification categories work
    db.exec(`
      CREATE TABLE notifications_v2 (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        message TEXT NOT NULL,
        category TEXT NOT NULL,
        reference TEXT,
        status_label TEXT,
        is_read INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );
      INSERT INTO notifications_v2 (id, user_id, title, message, category, is_read, created_at)
      SELECT id, user_id, title, message, category, is_read, created_at FROM notifications;
      DROP TABLE notifications;
      ALTER TABLE notifications_v2 RENAME TO notifications;
    `);
  }

  const auditCols = db.prepare(`PRAGMA table_info(audit_logs)`).all() as Array<{ name: string }>;
  for (const col of ['target_account_code', 'reference', 'reason', 'before_value', 'after_value']) {
    if (!auditCols.some((c) => c.name === col)) {
      db.exec(`ALTER TABLE audit_logs ADD COLUMN ${col} TEXT;`);
    }
  }

  const txCols = db.prepare(`PRAGMA table_info(real_transactions)`).all() as Array<{ name: string }>;
  if (!txCols.some((c) => c.name === 'conversion_rate_usd')) {
    db.exec(`
      CREATE TABLE real_transactions_v2 (
        id TEXT PRIMARY KEY,
        reference TEXT UNIQUE NOT NULL,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        counterparty_user_id TEXT,
        tx_type TEXT NOT NULL,
        ticker TEXT NOT NULL,
        network TEXT,
        amount REAL NOT NULL,
        usd_value_at_tx REAL NOT NULL DEFAULT 0,
        conversion_rate_usd REAL,
        valuation_timestamp TEXT,
        fee REAL NOT NULL DEFAULT 0,
        destination_address TEXT,
        tx_hash TEXT,
        confirmations INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL CHECK(status IN ('pending', 'verifying', 'confirmed', 'completed', 'rejected')),
        description TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      INSERT INTO real_transactions_v2 (
        id, reference, user_id, counterparty_user_id, tx_type, ticker, network,
        amount, usd_value_at_tx, fee, destination_address, tx_hash, confirmations,
        status, description, created_at
      )
      SELECT id, reference, user_id, counterparty_user_id, tx_type, ticker, network,
        amount, usd_value_at_tx, fee, destination_address, tx_hash, confirmations,
        status, description, created_at FROM real_transactions;
      DROP TABLE real_transactions;
      ALTER TABLE real_transactions_v2 RENAME TO real_transactions;
    `);
  }

  // Ensure no regular user carries legacy demo_usd_balance
  db.exec(`UPDATE users SET demo_usd_balance = 0;`);

  // Strictly block USDT
  db.prepare(`DELETE FROM wallets WHERE UPPER(ticker) = 'USDT'`).run();

  const now = new Date().toISOString();
  const upsertWallet = db.prepare(`
    INSERT INTO wallets (
      ticker, name, network, address, destination_tag_required, destination_tag,
      destination_tag_note, min_confirmations, estimated_fee, deposit_instructions,
      status, address_validated, is_initial, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', 1, 1, ?)
    ON CONFLICT(ticker) DO UPDATE SET
      name = excluded.name,
      network = excluded.network,
      address = excluded.address,
      destination_tag_note = excluded.destination_tag_note,
      min_confirmations = excluded.min_confirmations,
      estimated_fee = excluded.estimated_fee,
      deposit_instructions = excluded.deposit_instructions,
      is_initial = 1
  `);

  for (const ticker of INITIAL_TICKERS) {
    const spec = INITIAL_WALLETS[ticker];
    upsertWallet.run(
      spec.ticker,
      spec.name,
      spec.network,
      spec.address,
      spec.destinationTagRequired ? 1 : 0,
      spec.destinationTag,
      spec.destinationTagNote,
      spec.minConfirmations,
      spec.estimatedFee,
      JSON.stringify(spec.depositInstructions),
      now,
    );
  }

  db.prepare(`INSERT OR IGNORE INTO platform_settings (id, updated_at) VALUES ('default', ?)`).run(now);
  db.prepare(`UPDATE platform_settings SET daily_rate_mode = 'percent_0_02' WHERE id = 'default'`).run();
  db.prepare(`INSERT OR IGNORE INTO id_sequences (name, next_val) VALUES ('user_account_code', 100001)`).run();
  db.prepare(`INSERT OR IGNORE INTO id_sequences (name, next_val) VALUES ('support_ticket', 100001)`).run();

  ensureDesignatedAdmin();
}

export const DEFAULT_OFFICIAL_CONTACT_EMAIL = 'cryptocloudinvestment18@gmail.com';
export const LEGACY_REMOVED_ADMIN_EMAIL = 'convickystore9@gmail.com';

export function getOfficialContactEmail(): string {
  const envVal = process.env.OFFICIAL_CONTACT_EMAIL?.trim().toLowerCase();
  if (envVal && envVal !== LEGACY_REMOVED_ADMIN_EMAIL) return envVal;
  try {
    const row = db
      .prepare(`SELECT official_contact_email FROM platform_settings WHERE id = 'default'`)
      .get() as { official_contact_email?: string | null } | undefined;
    const dbVal = row?.official_contact_email?.trim().toLowerCase();
    if (dbVal && dbVal !== LEGACY_REMOVED_ADMIN_EMAIL) {
      return dbVal;
    }
  } catch {
    // fallback before initDatabase
  }
  return DEFAULT_OFFICIAL_CONTACT_EMAIL;
}

export function getAdminNotificationEmail(): string {
  const envVal = process.env.ADMIN_NOTIFICATION_EMAIL?.trim().toLowerCase();
  if (envVal && envVal !== LEGACY_REMOVED_ADMIN_EMAIL) return envVal;
  try {
    const row = db
      .prepare(`SELECT admin_notification_email FROM platform_settings WHERE id = 'default'`)
      .get() as { admin_notification_email?: string | null } | undefined;
    const dbVal = row?.admin_notification_email?.trim().toLowerCase();
    if (dbVal && dbVal !== LEGACY_REMOVED_ADMIN_EMAIL) {
      return dbVal;
    }
  } catch {
    // fallback before initDatabase
  }
  return DEFAULT_OFFICIAL_CONTACT_EMAIL;
}

export function getDesignatedAdminEmail(): string {
  const envEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  if (envEmail && envEmail !== LEGACY_REMOVED_ADMIN_EMAIL) return envEmail;
  try {
    const adminRow = db
      .prepare(`SELECT email FROM users WHERE account_code = 'CCI-ADMIN-01' AND role = 'admin' LIMIT 1`)
      .get() as { email?: string | null } | undefined;
    const currentEmail = adminRow?.email?.trim().toLowerCase();
    if (currentEmail && currentEmail !== LEGACY_REMOVED_ADMIN_EMAIL) {
      return currentEmail;
    }
  } catch {
    // fallback before initDatabase
  }
  return DEFAULT_OFFICIAL_CONTACT_EMAIL;
}

function ensureDesignatedAdmin(): void {
  const now = new Date().toISOString();

  // Scrub any residual legacy admin email from platform_settings
  db.prepare(`
    UPDATE platform_settings
    SET official_contact_email = CASE
          WHEN LOWER(COALESCE(official_contact_email, '')) = ? THEN ?
          ELSE official_contact_email
        END,
        admin_notification_email = CASE
          WHEN LOWER(COALESCE(admin_notification_email, '')) = ? THEN ?
          ELSE admin_notification_email
        END,
        updated_at = CASE
          WHEN LOWER(COALESCE(official_contact_email, '')) = ?
            OR LOWER(COALESCE(admin_notification_email, '')) = ? THEN ?
          ELSE updated_at
        END
    WHERE id = 'default'
  `).run(
    LEGACY_REMOVED_ADMIN_EMAIL,
    DEFAULT_OFFICIAL_CONTACT_EMAIL,
    LEGACY_REMOVED_ADMIN_EMAIL,
    DEFAULT_OFFICIAL_CONTACT_EMAIL,
    LEGACY_REMOVED_ADMIN_EMAIL,
    LEGACY_REMOVED_ADMIN_EMAIL,
    now,
  );

  const envAdminEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const targetAdminEmail =
    envAdminEmail && envAdminEmail !== LEGACY_REMOVED_ADMIN_EMAIL
      ? envAdminEmail
      : DEFAULT_OFFICIAL_CONTACT_EMAIL;

  const existingByCode = db
    .prepare('SELECT id, account_code, email, role FROM users WHERE account_code = ? LIMIT 1')
    .get('CCI-ADMIN-01') as { id: string; account_code: string; email: string; role: string } | undefined;

  const existingByTarget = db
    .prepare('SELECT id, account_code, email, role FROM users WHERE LOWER(email) = ? LIMIT 1')
    .get(targetAdminEmail) as { id: string; account_code: string; email: string; role: string } | undefined;

  let adminId: string | undefined;

  if (existingByCode) {
    adminId = existingByCode.id;
    const currentCodeEmail = String(existingByCode.email).trim().toLowerCase();

    if (currentCodeEmail === LEGACY_REMOVED_ADMIN_EMAIL && targetAdminEmail !== LEGACY_REMOVED_ADMIN_EMAIL) {
      if (existingByTarget && existingByTarget.id !== existingByCode.id) {
        throw new Error(
          `Cannot migrate administrator CCI-ADMIN-01 to ${targetAdminEmail}: email already assigned to another account (${existingByTarget.account_code}).`,
        );
      }
      runInTransaction(() => {
        db.prepare(`
          UPDATE users
          SET email = ?,
              role = 'admin',
              email_verified = 1,
              google_sub = CASE WHEN LOWER(COALESCE(google_email, '')) = ? THEN NULL ELSE google_sub END,
              google_email = CASE WHEN LOWER(COALESCE(google_email, '')) = ? THEN NULL ELSE google_email END,
              apple_sub = CASE WHEN LOWER(COALESCE(apple_email, '')) = ? THEN NULL ELSE apple_sub END,
              apple_email = CASE WHEN LOWER(COALESCE(apple_email, '')) = ? THEN NULL ELSE apple_email END
          WHERE id = ?
        `).run(
          targetAdminEmail,
          LEGACY_REMOVED_ADMIN_EMAIL,
          LEGACY_REMOVED_ADMIN_EMAIL,
          LEGACY_REMOVED_ADMIN_EMAIL,
          LEGACY_REMOVED_ADMIN_EMAIL,
          existingByCode.id,
        );

        // Revoke active sessions created under the retired admin email
        db.prepare(`UPDATE sessions SET revoked = 1 WHERE user_id = ?`).run(existingByCode.id);

        addAuditLog(
          existingByCode.id,
          targetAdminEmail,
          'ADMIN_IDENTITY_MIGRATED',
          existingByCode.id,
          `Securely migrated primary administrator CCI-ADMIN-01 login email from ${LEGACY_REMOVED_ADMIN_EMAIL} to ${targetAdminEmail}; existing permissions, vault records, demo sandbox, and audit trail preserved.`,
          '127.0.0.1',
          {
            targetAccountCode: existingByCode.account_code,
            beforeValue: LEGACY_REMOVED_ADMIN_EMAIL,
            afterValue: targetAdminEmail,
          },
        );

        addNotification(
          existingByCode.id,
          'Administrator Login Email Updated',
          `Your CCI-ADMIN-01 administrator login email has been securely migrated to ${targetAdminEmail}. All prior audit logs, balances, and Admin Demo Sandbox funds were preserved.`,
          'security',
          existingByCode.account_code,
          'Identity Migrated',
        );
      });
    } else if (existingByCode.role !== 'admin') {
      db.prepare(`UPDATE users SET role = 'admin' WHERE id = ?`).run(existingByCode.id);
    }
    ensureUserRealBalanceRows(adminId);
  } else if (existingByTarget) {
    adminId = existingByTarget.id;
    if (existingByTarget.role !== 'admin') {
      db.prepare(`UPDATE users SET role = 'admin' WHERE id = ?`).run(existingByTarget.id);
    }
    ensureUserRealBalanceRows(adminId);
  } else {
    adminId = crypto.randomUUID();
    const accountCode = 'CCI-ADMIN-01';
    const envPasscode = process.env.ADMIN_PASSCODE?.trim();
    const passwordHash = envPasscode ? hashPassword(envPasscode) : null;

    runInTransaction(() => {
      db.prepare(`
        INSERT INTO users (
          id, account_code, full_name, email, password_hash, role,
          email_verified, unlocked_tier, activated_mining_level, demo_usd_balance,
          terms_accepted_at, privacy_accepted_at, created_at
        ) VALUES (?, ?, ?, ?, ?, 'admin', 1, 0, 0, 0, ?, ?, ?)
      `).run(
        adminId!,
        accountCode,
        'CCI Platform Administrator',
        targetAdminEmail,
        passwordHash,
        now,
        now,
        now,
      );

      ensureUserRealBalanceRows(adminId!);

      addNotification(
        adminId!,
        'Administrator Vault Ready',
        'Your administrator real vault starts at $0.00. Your isolated Admin Demo Account ($1,000,000.00 ADMIN DEMO FUNDS — SIMULATED — NO REAL VALUE) is available strictly inside the Admin Console.',
        'system',
        accountCode,
        'Initialized',
      );
    });
  }

  const demoRow = db
    .prepare(`SELECT user_id FROM admin_demo_accounts WHERE user_id = ?`)
    .get(adminId!);
  if (!demoRow) {
    runInTransaction(() => {
      db.prepare(`
        INSERT INTO admin_demo_accounts (user_id, demo_usd_balance, updated_at)
        VALUES (?, 1000000.00, ?)
      `).run(adminId!, now);

      db.prepare(`
        INSERT INTO admin_demo_transactions (
          id, reference, admin_user_id, category, ticker, network,
          amount_usd, asset_amount, destination_address, description, created_at
        ) VALUES (?, ?, ?, 'demo_init', 'USD_DEMO', 'CCI Isolated Admin Demo Ledger', 1000000.00, NULL, NULL, ?, ?)
      `).run(
        crypto.randomUUID(),
        'CCI-ADM-DEMO-001',
        adminId!,
        'ADMIN DEMO FUNDS — SIMULATED — NO REAL VALUE: Initial $1,000,000.00 Administrator testing reserve',
        now,
      );
    });
  }
}

export function ensureUserRealBalanceRows(userId: string): void {
  const wallets = db.prepare(`SELECT ticker FROM wallets`).all() as Array<{ ticker: string }>;
  const insertBal = db.prepare(`
    INSERT OR IGNORE INTO real_balances (user_id, ticker, amount) VALUES (?, ?, 0)
  `);
  for (const w of wallets) {
    insertBal.run(userId, w.ticker);
  }
}

export function rowToUserAccount(row: Record<string, unknown>): UserAccount {
  const providers: Array<'email' | 'google' | 'apple'> = [];
  if (row.password_hash) providers.push('email');
  if (row.google_sub) providers.push('google');
  if (row.apple_sub) providers.push('apple');
  return {
    id: String(row.id),
    accountCode: String(row.account_code),
    fullName: String(row.full_name),
    email: String(row.email),
    role: row.role === 'admin' ? 'admin' : 'user',
    emailVerified: Boolean(row.email_verified),
    totpEnabled: Boolean(row.totp_enabled),
    unlockedTier: Math.min(3, Math.max(0, Number(row.unlocked_tier || 0))) as 0 | 1 | 2 | 3,
    activatedMiningLevel: Math.min(5, Math.max(0, Number(row.activated_mining_level || 0))) as
      | 0
      | 1
      | 2
      | 3
      | 4
      | 5,
    providers,
    googleEmail: row.google_email ? String(row.google_email) : null,
    appleEmail: row.apple_email ? String(row.apple_email) : null,
    applePrivateRelay: Boolean(row.apple_is_private_email),
    welcomeEmailSentAt: row.welcome_email_sent_at ? String(row.welcome_email_sent_at) : null,
    accountStatus: row.account_status === 'suspended' ? 'suspended' : 'active',
    suspendedReason: row.suspended_reason ? String(row.suspended_reason) : null,
    suspendedAt: row.suspended_at ? String(row.suspended_at) : null,
    createdAt: String(row.created_at),
  };
}

export function getPlatformSettings(): PlatformSettings {
  const r = db
    .prepare(`SELECT * FROM platform_settings WHERE id = 'default'`)
    .get() as Record<string, unknown>;

  return {
    tierQualificationMode:
      r.tier_qualification_mode === 'current_qualifying_balance'
        ? 'current_qualifying_balance'
        : 'cumulative_deposits',
    tier1ThresholdUsd: Number(r.tier1_threshold_usd),
    tier2ThresholdUsd: Number(r.tier2_threshold_usd),
    tier3ThresholdUsd: Number(r.tier3_threshold_usd),
    miningLevel1ThresholdUsd: Number(r.mining1_threshold_usd),
    miningLevel2ThresholdUsd: Number(r.mining2_threshold_usd),
    miningLevel3ThresholdUsd: Number(r.mining3_threshold_usd),
    miningLevel4ThresholdUsd: Number(r.mining4_threshold_usd),
    miningLevel5ThresholdUsd: Number(r.mining5_threshold_usd),
    minInvestmentUsd: Number(r.min_investment_usd),
    maxInvestmentUsd: Number(r.max_investment_usd),
    minDurationMonths: Number(r.min_duration_months),
    maxDurationMonths: Number(r.max_duration_months),
    dailyRateMode: r.daily_rate_mode === 'decimal_0_02' ? 'decimal_0_02' : 'percent_0_02',
    interestMethod: r.interest_method === 'compound' ? 'compound' : 'simple',
    investmentFeePercent: Number(r.investment_fee_percent),
    enforceMiningLevel3ForWithdrawals: Boolean(r.enforce_mining_level3_withdrawals),
    humanSupportAvailable:
      r.human_support_available === undefined ? true : Boolean(r.human_support_available),
    officialContactEmail:
      process.env.OFFICIAL_CONTACT_EMAIL?.trim().toLowerCase() ||
      (r.official_contact_email ? String(r.official_contact_email).trim().toLowerCase() : DEFAULT_OFFICIAL_CONTACT_EMAIL),
    adminNotificationEmail:
      process.env.ADMIN_NOTIFICATION_EMAIL?.trim().toLowerCase() ||
      (r.admin_notification_email ? String(r.admin_notification_email).trim().toLowerCase() : DEFAULT_OFFICIAL_CONTACT_EMAIL),
  };
}

export function getDailyRateFactor(mode: DailyRateMode): number {
  return mode === 'decimal_0_02' ? 0.02 : 0.0005;
}

export function calculateInvestmentProjection(params: {
  principalUsd: number;
  durationMonths: number;
  dailyRateMode: DailyRateMode;
  interestMethod: InterestMethod;
  feePercent: number;
}): {
  durationDays: number;
  dailyRateFactor: number;
  grossReturnUsd: number;
  netEstimatedReturnUsd: number;
  estimatedTotalUsd: number;
} {
  const durationDays = params.durationMonths * 30;
  const dailyRateFactor = getDailyRateFactor(params.dailyRateMode);
  const grossReturnUsd =
    params.interestMethod === 'compound'
      ? params.principalUsd * (Math.pow(1 + dailyRateFactor, durationDays) - 1)
      : params.principalUsd * dailyRateFactor * durationDays;

  const feeDeduction = grossReturnUsd * (params.feePercent / 100);
  const netEstimatedReturnUsd = Math.max(0, Number((grossReturnUsd - feeDeduction).toFixed(2)));
  const estimatedTotalUsd = Number((params.principalUsd + netEstimatedReturnUsd).toFixed(2));

  return {
    durationDays,
    dailyRateFactor,
    grossReturnUsd: Number(grossReturnUsd.toFixed(2)),
    netEstimatedReturnUsd,
    estimatedTotalUsd,
  };
}

export function getUserVerifiedCumulativeDepositUsd(userId: string): number {
  const row = db
    .prepare(`
      SELECT COALESCE(SUM(usd_value_at_tx), 0) AS total
      FROM real_transactions
      WHERE user_id = ?
        AND tx_type = 'deposit'
        AND status = 'confirmed'
        AND tx_hash IS NOT NULL
    `)
    .get(userId) as { total: number };
  return Number(Number(row?.total ?? 0).toFixed(2));
}

export function getTierReferenceAmountUsd(tier: number, settings: PlatformSettings): number {
  if (tier === 1) return Number(settings.tier1ThresholdUsd);
  if (tier === 2) return Number(settings.tier2ThresholdUsd);
  if (tier === 3) return Number(settings.tier3ThresholdUsd);
  return 0;
}

export function mapTierApprovalRow(r: Record<string, unknown>): TierApprovalRecord {
  let refs: string[] = [];
  if (r.deposit_verification_refs) {
    try {
      const parsed = JSON.parse(String(r.deposit_verification_refs));
      if (Array.isArray(parsed)) {
        refs = parsed.map((x) => String(x)).filter(Boolean);
      }
    } catch {
      refs = String(r.deposit_verification_refs)
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
    }
  }
  return {
    id: String(r.id),
    reference: String(r.reference),
    userId: String(r.user_id),
    userAccountCode: String(r.user_account_code),
    userEmail: r.user_email ? String(r.user_email) : undefined,
    userName: r.user_name ? String(r.user_name) : undefined,
    previousTier: Math.min(3, Math.max(0, Number(r.previous_tier || 0))) as 0 | 1 | 2 | 3,
    requestedTier: Math.min(3, Math.max(0, Number(r.requested_tier || 0))) as 0 | 1 | 2 | 3,
    approvedTier: Math.min(3, Math.max(0, Number(r.approved_tier || 0))) as 0 | 1 | 2 | 3,
    tierReferenceAmountUsd: Number(r.tier_reference_amount_usd || 0),
    status: String(r.status) as TierApprovalStatus,
    adminUserId: r.admin_user_id ? String(r.admin_user_id) : null,
    adminEmail: r.admin_email ? String(r.admin_email) : null,
    depositVerificationRefs: refs,
    decisionReason: r.decision_reason ? String(r.decision_reason) : null,
    approvedAt: r.approved_at ? String(r.approved_at) : null,
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  };
}

export function getUserTierApprovals(userId: string, limit = 30): TierApprovalRecord[] {
  const rows = db
    .prepare(`
      SELECT ta.*, u.email AS user_email, u.full_name AS user_name
      FROM tier_approvals ta
      LEFT JOIN users u ON u.id = ta.user_id
      WHERE ta.user_id = ?
      ORDER BY ta.updated_at DESC, ta.created_at DESC
      LIMIT ?
    `)
    .all(userId, limit) as Array<Record<string, unknown>>;
  return rows.map(mapTierApprovalRow);
}

export function getAllTierApprovalsForAdmin(limit = 100): TierApprovalRecord[] {
  const rows = db
    .prepare(`
      SELECT ta.*, u.email AS user_email, u.full_name AS user_name
      FROM tier_approvals ta
      LEFT JOIN users u ON u.id = ta.user_id
      ORDER BY CASE WHEN ta.status = 'pending_review' THEN 0 ELSE 1 END, ta.updated_at DESC
      LIMIT ?
    `)
    .all(limit) as Array<Record<string, unknown>>;
  return rows.map(mapTierApprovalRow);
}

export function computeTierSummary(
  userId: string,
  unlockedTier: 0 | 1 | 2 | 3,
  currentVerifiedBalanceUsd: number,
  settings: PlatformSettings,
): TierSummary {
  const cumulativeDepositsUsd = getUserVerifiedCumulativeDepositUsd(userId);
  const qualifyingUsdTotal =
    settings.tierQualificationMode === 'current_qualifying_balance'
      ? currentVerifiedBalanceUsd
      : cumulativeDepositsUsd;

  const specs: Array<{ num: 1 | 2 | 3; name: string; req: number; benefits: string }> = [
    {
      num: 1,
      name: 'Tier 1',
      req: settings.tier1ThresholdUsd,
      benefits: 'Priority custody deposit verification & standard portfolio limits across BTC, ETH, SOL, and XRP.',
    },
    {
      num: 2,
      name: 'Tier 2',
      req: settings.tier2ThresholdUsd,
      benefits: 'Dedicated client desk routing, expedited custody review, and Tier 2 investment reporting.',
    },
    {
      num: 3,
      name: 'Tier 3',
      req: settings.tier3ThresholdUsd,
      benefits: 'Highest institutional support priority and full multi-asset account reporting.',
    },
  ];

  const tiers: TierCardStatus[] = specs.map((s) => {
    const eligible = qualifyingUsdTotal >= s.req;
    const unlocked = unlockedTier >= s.num;
    const remainingUsd = Math.max(0, Number((s.req - qualifyingUsdTotal).toFixed(2)));
    const progressPercent = Math.min(100, Math.round((qualifyingUsdTotal / Math.max(1, s.req)) * 100));
    return {
      tierNumber: s.num,
      name: s.name,
      requiredDepositUsd: s.req,
      currentQualifyingUsd: qualifyingUsdTotal,
      remainingUsd,
      progressPercent,
      eligible,
      unlocked,
      qualified: unlocked,
      benefits: s.benefits,
    };
  });

  let eligibleTier: 0 | 1 | 2 | 3 = 0;
  if (tiers[2].eligible) eligibleTier = 3;
  else if (tiers[1].eligible) eligibleTier = 2;
  else if (tiers[0].eligible) eligibleTier = 1;

  const approvalHistory = getUserTierApprovals(userId, 30);
  const pendingApproval = approvalHistory.find((a) => a.status === 'pending_review') || null;
  const latestApproval = approvalHistory.find((a) => a.status === 'approved') || approvalHistory[0] || null;
  const approvedTierReferenceAmountUsd = getTierReferenceAmountUsd(unlockedTier, settings);

  return {
    currentTier: unlockedTier,
    approvedTier: unlockedTier,
    approvedTierDisplay: unlockedTier > 0 ? `Tier ${unlockedTier} — APPROVED` : 'Standard — Not Approved',
    approvedTierReferenceAmountUsd,
    tierStatusLabel:
      unlockedTier > 0
        ? 'Unlocked'
        : pendingApproval
          ? 'Pending Admin Approval'
          : eligibleTier > 0
            ? 'Eligible — Pending Admin Approval'
            : 'Locked',
    eligibleTier,
    currentTierLabel:
      unlockedTier === 0
        ? pendingApproval
          ? `Standard (Tier ${pendingApproval.requestedTier} Pending Review)`
          : eligibleTier > 0
            ? `Standard (Tier ${eligibleTier} Eligible · Pending Approval)`
            : 'Standard (Pre-Tier 1)'
        : `Tier ${unlockedTier} — APPROVED`,
    qualificationMode: settings.tierQualificationMode,
    qualifyingUsdTotal,
    pendingRequestedTier: pendingApproval ? pendingApproval.requestedTier : null,
    latestApproval,
    approvalHistory,
    tiers,
  };
}

export function computeMiningSummary(
  userId: string,
  activatedMiningLevel: 0 | 1 | 2 | 3 | 4 | 5,
  settings: PlatformSettings,
): MiningSummary {
  const verifiedQualifyingDepositUsd = getUserVerifiedCumulativeDepositUsd(userId);
  const thresholds: Array<{ level: 1 | 2 | 3 | 4 | 5; threshold: number }> = [
    { level: 1, threshold: settings.miningLevel1ThresholdUsd },
    { level: 2, threshold: settings.miningLevel2ThresholdUsd },
    { level: 3, threshold: settings.miningLevel3ThresholdUsd },
    { level: 4, threshold: settings.miningLevel4ThresholdUsd },
    { level: 5, threshold: settings.miningLevel5ThresholdUsd },
  ];

  let eligibleLevel: 0 | 1 | 2 | 3 | 4 | 5 = 0;
  for (const t of thresholds) {
    if (verifiedQualifyingDepositUsd >= t.threshold) {
      eligibleLevel = t.level;
    }
  }

  const levels: MiningLevelStatus[] = thresholds.map((t) => {
    const eligible = verifiedQualifyingDepositUsd >= t.threshold;
    const active = activatedMiningLevel >= t.level;
    return {
      level: t.level,
      thresholdUsd: t.threshold,
      eligible,
      active,
      remainingUsd: Math.max(0, Number((t.threshold - verifiedQualifyingDepositUsd).toFixed(2))),
      conditions:
        t.level === 3
          ? 'Meets proposed Level 3 withdrawal eligibility threshold once activated (subject to verified balance, fees, and security checks).'
          : `Requires $${t.threshold.toLocaleString('en-US')} in blockchain-verified deposits and administrator activation.`,
    };
  });

  const rewardRows = db
    .prepare(`SELECT * FROM mining_rewards WHERE user_id = ? ORDER BY created_at DESC LIMIT 50`)
    .all(userId) as Array<Record<string, unknown>>;

  const rewardHistory: MiningRewardRecord[] = rewardRows.map((r) => ({
    id: String(r.id),
    reference: String(r.reference),
    userId: String(r.user_id),
    level: Number(r.level),
    ticker: String(r.ticker) as AssetTicker,
    amountAsset: Number(r.amount_asset),
    amountUsd: Number(r.amount_usd),
    revenueSource: String(r.revenue_source),
    calculationNote: String(r.calculation_note),
    txHash: r.tx_hash ? String(r.tx_hash) : null,
    createdAt: String(r.created_at),
  }));

  const genuineRewardsUsdTotal = Number(
    rewardHistory.reduce((acc, item) => acc + item.amountUsd, 0).toFixed(2),
  );

  const withdrawalEligibleByMiningLevel = activatedMiningLevel >= 3;

  return {
    currentLevel: activatedMiningLevel,
    eligibleLevel,
    eligible: eligibleLevel >= 1,
    statusLabel:
      activatedMiningLevel === 0
        ? eligibleLevel > 0
          ? `Level ${eligibleLevel} Eligible — Pending Administrator Activation`
          : 'Inactive — Verified deposit threshold ($100) not yet met'
        : genuineRewardsUsdTotal > 0
          ? `Level ${activatedMiningLevel} Active · Verifiable reward ledger active`
          : `Level ${activatedMiningLevel} Active · Awaiting verifiable revenue pool allocation`,
    verifiedQualifyingDepositUsd,
    withdrawalEligibilityThresholdLevel: 3,
    withdrawalEligibleByMiningLevel,
    withdrawalPolicyNote: settings.enforceMiningLevel3ForWithdrawals
      ? 'Withdrawal policy requires activated Mining Level 3 ($300 verified deposit threshold) alongside sufficient verified balance, network fees, and security verification.'
      : 'Proposed withdrawal eligibility threshold begins at Mining Level 3 ($300). Reaching Level 3 does not guarantee a withdrawal on its own, and legitimately owned available funds remain subject to standard balance, fee, and security checks.',
    genuineRewardsUsdTotal,
    levels,
    rewardHistory,
  };
}

export function mapInvestmentRow(r: Record<string, unknown>): InvestmentRecord {
  return {
    id: String(r.id),
    reference: String(r.reference),
    userId: String(r.user_id),
    userAccountCode: r.user_account_code ? String(r.user_account_code) : undefined,
    userEmail: r.user_email ? String(r.user_email) : undefined,
    userName: r.user_name ? String(r.user_name) : undefined,
    ticker: String(r.ticker) as AssetTicker,
    network: String(r.network),
    principalUsd: Number(r.principal_usd),
    assetAmount: Number(r.asset_amount),
    entrySpotPriceUsd: Number(r.entry_spot_price_usd),
    durationMonths: Number(r.duration_months),
    durationDays: Number(r.duration_days),
    dailyRateMode: r.daily_rate_mode === 'decimal_0_02' ? 'decimal_0_02' : 'percent_0_02',
    dailyRateFactor: Number(r.daily_rate_factor),
    interestMethod: r.interest_method === 'compound' ? 'compound' : 'simple',
    feePercent: Number(r.fee_percent),
    estimatedReturnUsd: Number(r.estimated_return_usd),
    estimatedTotalUsd: Number(r.estimated_total_usd),
    realisedEarningsUsd: Number(r.realised_earnings_usd),
    status: String(r.status) as InvestmentStatus,
    startDate: String(r.start_date),
    maturityDate: String(r.maturity_date),
    withdrawalTerms: String(r.withdrawal_terms),
    fundingVerified: Boolean(r.funding_verified),
    supportingSourceNote: r.supporting_source_note ? String(r.supporting_source_note) : null,
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  };
}

export function mapDepositRequestRow(r: Record<string, unknown>): DepositRequestRecord {
  return {
    id: String(r.id),
    reference: String(r.reference),
    userId: r.user_id ? String(r.user_id) : null,
    userAccountCode: r.user_account_code ? String(r.user_account_code) : null,
    userEmail: r.user_email ? String(r.user_email) : null,
    ticker: String(r.ticker),
    network: String(r.network),
    destinationAddress: String(r.destination_address),
    intendedAmount: r.intended_amount !== null && r.intended_amount !== undefined ? Number(r.intended_amount) : null,
    verifiedAmount: r.verified_amount !== null && r.verified_amount !== undefined ? Number(r.verified_amount) : null,
    estimatedUsdValue:
      r.estimated_usd_value !== null && r.estimated_usd_value !== undefined
        ? Number(r.estimated_usd_value)
        : null,
    conversionRateUsd:
      r.conversion_rate_usd !== null && r.conversion_rate_usd !== undefined
        ? Number(r.conversion_rate_usd)
        : null,
    valuationTimestamp: r.valuation_timestamp ? String(r.valuation_timestamp) : null,
    intendedTier: Math.min(3, Math.max(0, Number(r.intended_tier || 0))) as 0 | 1 | 2 | 3,
    intendedMiningLevel: Math.min(5, Math.max(0, Number(r.intended_mining_level || 0))) as
      | 0
      | 1
      | 2
      | 3
      | 4
      | 5,
    txHash: r.tx_hash ? String(r.tx_hash) : null,
    confirmations: Number(r.confirmations || 0),
    requiredConfirmations: Number(r.required_confirmations || 1),
    verificationStatus: String(r.verification_status) as DepositVerificationStatus,
    attributionStatus: String(r.attribution_status) as DepositRequestRecord['attributionStatus'],
    reviewNote: r.review_note ? String(r.review_note) : null,
    detectedAt: String(r.detected_at),
    creditedAt: r.credited_at ? String(r.credited_at) : null,
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  };
}

export function createAdminDepositNotification(params: {
  depositRequestId: string | null;
  reference: string;
  userId: string | null;
  userAccountCode: string | null;
  ticker: string;
  network: string;
  amount: number;
  estimatedUsdValue: number | null;
  destinationAddress: string;
  txHash: string | null;
  detectedAt: string;
  confirmationStatus: string;
  selectedTier: number;
  selectedMiningLevel: number;
  verificationStatus: DepositVerificationStatus;
}): void {
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO admin_deposit_notifications (
      id, deposit_request_id, reference, user_id, user_account_code,
      ticker, network, amount, estimated_usd_value, destination_address,
      tx_hash, detected_at, confirmation_status, selected_tier,
      selected_mining_level, verification_status, is_read, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
  `).run(
    crypto.randomUUID(),
    params.depositRequestId,
    params.reference,
    params.userId,
    params.userAccountCode,
    params.ticker,
    params.network,
    params.amount,
    params.estimatedUsdValue,
    params.destinationAddress,
    params.txHash,
    params.detectedAt,
    params.confirmationStatus,
    params.selectedTier,
    params.selectedMiningLevel,
    params.verificationStatus,
    now,
  );

  // Also send an in-app notification directly to the designated administrator user(s)
  const admins = db.prepare(`SELECT id FROM users WHERE role = 'admin'`).all() as Array<{ id: string }>;
  for (const admin of admins) {
    addNotification(
      admin.id,
      `${params.verificationStatus} (${params.ticker})`,
      `Ref ${params.reference} · User: ${params.userAccountCode || 'Unmatched (Review Required)'} · ${params.amount} ${params.ticker} (${params.confirmationStatus})`,
      'deposit',
      params.reference,
      params.verificationStatus,
    );
  }
}

export function getAdminDepositNotifications(limit = 100): AdminDepositNotification[] {
  const rows = db
    .prepare(`SELECT * FROM admin_deposit_notifications ORDER BY created_at DESC LIMIT ?`)
    .all(limit) as Array<Record<string, unknown>>;

  return rows.map((r) => ({
    id: String(r.id),
    depositRequestId: r.deposit_request_id ? String(r.deposit_request_id) : null,
    reference: String(r.reference),
    userId: r.user_id ? String(r.user_id) : null,
    userAccountCode: r.user_account_code ? String(r.user_account_code) : null,
    ticker: String(r.ticker),
    network: String(r.network),
    amount: Number(r.amount),
    estimatedUsdValue:
      r.estimated_usd_value !== null && r.estimated_usd_value !== undefined
        ? Number(r.estimated_usd_value)
        : null,
    destinationAddress: String(r.destination_address),
    txHash: r.tx_hash ? String(r.tx_hash) : null,
    detectedAt: String(r.detected_at),
    confirmationStatus: String(r.confirmation_status),
    selectedTier: Number(r.selected_tier || 0),
    selectedMiningLevel: Number(r.selected_mining_level || 0),
    verificationStatus: String(r.verification_status) as DepositVerificationStatus,
    isRead: Boolean(r.is_read),
    createdAt: String(r.created_at),
  }));
}

export function getAdminDepositNotificationsForUser(
  userId: string,
  limit = 40,
): AdminDepositNotification[] {
  const rows = db
    .prepare(`SELECT * FROM admin_deposit_notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT ?`)
    .all(userId, limit) as Array<Record<string, unknown>>;

  return rows.map((r) => ({
    id: String(r.id),
    depositRequestId: r.deposit_request_id ? String(r.deposit_request_id) : null,
    reference: String(r.reference),
    userId: r.user_id ? String(r.user_id) : null,
    userAccountCode: r.user_account_code ? String(r.user_account_code) : null,
    ticker: String(r.ticker),
    network: String(r.network),
    amount: Number(r.amount),
    estimatedUsdValue:
      r.estimated_usd_value !== null && r.estimated_usd_value !== undefined
        ? Number(r.estimated_usd_value)
        : null,
    destinationAddress: String(r.destination_address),
    txHash: r.tx_hash ? String(r.tx_hash) : null,
    detectedAt: String(r.detected_at),
    confirmationStatus: String(r.confirmation_status),
    selectedTier: Number(r.selected_tier || 0),
    selectedMiningLevel: Number(r.selected_mining_level || 0),
    verificationStatus: String(r.verification_status) as DepositVerificationStatus,
    isRead: Boolean(r.is_read),
    createdAt: String(r.created_at),
  }));
}

export function getUserDirectoryMetrics(userId: string): {
  lastLoginAt: string | null;
  lastLoginMethod: string | null;
  lastDeviceLabel: string | null;
  lastDeviceCategory: DeviceCategory | null;
  depositCount: number;
  latestDepositStatus: string | null;
  withdrawalCount: number;
  pendingWithdrawalCount: number;
  latestWithdrawalStatus: string | null;
  investmentCount: number;
  activeInvestmentCount: number;
  latestInvestmentStatus: string | null;
  supportTicketCount: number;
} {
  const lastLogin = db
    .prepare(
      `SELECT created_at, method, device_label, device_category
       FROM login_history
       WHERE user_id = ? AND success = 1
       ORDER BY created_at DESC
       LIMIT 1`,
    )
    .get(userId) as
    | {
        created_at?: string;
        method?: string;
        device_label?: string;
        device_category?: string;
      }
    | undefined;

  const depStats = db
    .prepare(
      `SELECT COUNT(*) AS cnt,
              (SELECT verification_status FROM deposit_requests dr2 WHERE dr2.user_id = ? ORDER BY dr2.updated_at DESC, dr2.created_at DESC LIMIT 1) AS latest_status
       FROM deposit_requests
       WHERE user_id = ?`,
    )
    .get(userId, userId) as { cnt: number; latest_status?: string | null };

  const depTxFallback =
    Number(depStats?.cnt || 0) === 0
      ? (db
          .prepare(
            `SELECT COUNT(*) AS cnt,
                    (SELECT status FROM real_transactions rt2 WHERE rt2.user_id = ? AND rt2.tx_type = 'deposit' ORDER BY rt2.created_at DESC LIMIT 1) AS latest_status
             FROM real_transactions
             WHERE user_id = ? AND tx_type = 'deposit'`,
          )
          .get(userId, userId) as { cnt: number; latest_status?: string | null })
      : null;

  const wdStats = db
    .prepare(
      `SELECT COUNT(*) AS cnt,
              SUM(CASE WHEN status = 'pending_review' THEN 1 ELSE 0 END) AS pending_cnt,
              (SELECT status FROM withdrawal_requests w2 WHERE w2.user_id = ? ORDER BY w2.created_at DESC LIMIT 1) AS latest_status
       FROM withdrawal_requests
       WHERE user_id = ?`,
    )
    .get(userId, userId) as { cnt: number; pending_cnt?: number; latest_status?: string | null };

  const invStats = db
    .prepare(
      `SELECT COUNT(*) AS cnt,
              SUM(CASE WHEN status = 'Active' THEN 1 ELSE 0 END) AS active_cnt,
              (SELECT status FROM investments i2 WHERE i2.user_id = ? ORDER BY i2.created_at DESC LIMIT 1) AS latest_status
       FROM investments
       WHERE user_id = ?`,
    )
    .get(userId, userId) as { cnt: number; active_cnt?: number; latest_status?: string | null };

  const supStats = db
    .prepare(`SELECT COUNT(*) AS cnt FROM support_tickets WHERE user_id = ?`)
    .get(userId) as { cnt: number };

  const effectiveDepCount =
    Number(depStats?.cnt || 0) > 0
      ? Number(depStats.cnt)
      : Number(depTxFallback?.cnt || 0);
  const effectiveLatestDep =
    depStats?.latest_status
      ? String(depStats.latest_status)
      : depTxFallback?.latest_status
        ? String(depTxFallback.latest_status)
        : null;

  return {
    lastLoginAt: lastLogin?.created_at ? String(lastLogin.created_at) : null,
    lastLoginMethod: lastLogin?.method ? String(lastLogin.method) : null,
    lastDeviceLabel: lastLogin?.device_label ? String(lastLogin.device_label) : null,
    lastDeviceCategory: lastLogin?.device_category
      ? (String(lastLogin.device_category) as DeviceCategory)
      : null,
    depositCount: effectiveDepCount,
    latestDepositStatus: effectiveLatestDep,
    withdrawalCount: Number(wdStats?.cnt || 0),
    pendingWithdrawalCount: Number(wdStats?.pending_cnt || 0),
    latestWithdrawalStatus: wdStats?.latest_status ? String(wdStats.latest_status) : null,
    investmentCount: Number(invStats?.cnt || 0),
    activeInvestmentCount: Number(invStats?.active_cnt || 0),
    latestInvestmentStatus: invStats?.latest_status ? String(invStats.latest_status) : null,
    supportTicketCount: Number(supStats?.cnt || 0),
  };
}

export function getUserDepositRequests(userId: string): DepositRequestRecord[] {
  const rows = db
    .prepare(`SELECT * FROM deposit_requests WHERE user_id = ? ORDER BY created_at DESC LIMIT 50`)
    .all(userId) as Array<Record<string, unknown>>;
  return rows.map(mapDepositRequestRow);
}

export function getUserInvestments(userId: string): InvestmentRecord[] {
  const rows = db
    .prepare(`SELECT * FROM investments WHERE user_id = ? ORDER BY created_at DESC LIMIT 100`)
    .all(userId) as Array<Record<string, unknown>>;
  return rows.map(mapInvestmentRow);
}

export function getWallets(includeNonActive = false): WalletConfig[] {
  const rows = (
    includeNonActive
      ? db.prepare(`SELECT * FROM wallets ORDER BY is_initial DESC, created_at ASC`).all()
      : db.prepare(`SELECT * FROM wallets WHERE status = 'active' ORDER BY is_initial DESC, created_at ASC`).all()
  ) as Array<Record<string, unknown>>;

  return rows
    .filter((r) => String(r.ticker).toUpperCase() !== 'USDT')
    .map((r) => ({
      ticker: String(r.ticker),
      name: String(r.name),
      network: String(r.network),
      address: String(r.address),
      destinationTagRequired: Boolean(r.destination_tag_required),
      destinationTag: r.destination_tag ? String(r.destination_tag) : null,
      destinationTagNote: String(r.destination_tag_note),
      minConfirmations: Number(r.min_confirmations),
      estimatedFee: Number(r.estimated_fee),
      depositInstructions: JSON.parse(String(r.deposit_instructions || '[]')) as string[],
      status: String(r.status) as 'active' | 'testing' | 'disabled',
      addressValidated: Boolean(r.address_validated),
      isInitial: Boolean(r.is_initial),
    }));
}

export function createSession(
  userId: string,
  deviceLabel: string,
  ipAddress: string,
  rememberMe = false,
): { token: string; sessionId: string } {
  const rawToken = crypto.randomBytes(32).toString('base64url');
  const tokenHash = sha256Hex(rawToken);
  const sessionId = crypto.randomUUID();
  const now = new Date();
  const sessionDurationMs = (rememberMe ? 30 : 7) * 24 * 60 * 60 * 1000;
  const expires = new Date(now.getTime() + sessionDurationMs);

  db.prepare(`
    INSERT INTO sessions (id, token_hash, user_id, device_label, ip_address, created_at, expires_at, revoked)
    VALUES (?, ?, ?, ?, ?, ?, ?, 0)
  `).run(
    sessionId,
    tokenHash,
    userId,
    deviceLabel.slice(0, 120),
    ipAddress.slice(0, 64),
    now.toISOString(),
    expires.toISOString(),
  );

  return { token: rawToken, sessionId };
}

export function getSessionUser(rawToken: string): {
  user: UserAccount;
  sessionId: string;
} | null {
  if (!rawToken) return null;
  const tokenHash = sha256Hex(rawToken);
  const row = db
    .prepare(`
      SELECT s.id AS session_id, s.expires_at, s.revoked, u.*
      FROM sessions s
      JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ?
    `)
    .get(tokenHash) as Record<string, unknown> | undefined;

  if (!row) return null;
  if (Number(row.revoked) === 1) return null;
  if (new Date(String(row.expires_at)).getTime() < Date.now()) return null;

  return {
    user: rowToUserAccount(row),
    sessionId: String(row.session_id),
  };
}

export function getAdminDemoState(adminUserId: string): {
  demoUsdBalance: number;
  transactions: AdminDemoTransaction[];
} {
  const acct = db
    .prepare(`SELECT demo_usd_balance FROM admin_demo_accounts WHERE user_id = ?`)
    .get(adminUserId) as { demo_usd_balance: number } | undefined;

  const rows = db
    .prepare(`SELECT * FROM admin_demo_transactions WHERE admin_user_id = ? ORDER BY created_at DESC LIMIT 100`)
    .all(adminUserId) as Array<Record<string, unknown>>;

  return {
    demoUsdBalance: Number(acct?.demo_usd_balance ?? 1000000.0),
    transactions: rows.map((r) => ({
      id: String(r.id),
      reference: String(r.reference),
      adminUserId: String(r.admin_user_id),
      category: String(r.category) as AdminDemoTransaction['category'],
      ticker: String(r.ticker),
      network: r.network ? String(r.network) : null,
      amountUsd: Number(r.amount_usd),
      assetAmount: r.asset_amount !== null && r.asset_amount !== undefined ? Number(r.asset_amount) : null,
      destinationAddress: r.destination_address ? String(r.destination_address) : null,
      description: String(r.description),
      label: 'ADMIN DEMO FUNDS — SIMULATED — NO REAL VALUE',
      createdAt: String(r.created_at),
    })),
  };
}

export function addAuditLog(
  actorUserId: string,
  actorEmail: string,
  action: string,
  targetUserId: string | null,
  details: string,
  ipAddress: string,
  extra?: {
    targetAccountCode?: string | null;
    reference?: string | null;
    reason?: string | null;
    beforeValue?: string | null;
    afterValue?: string | null;
  },
): void {
  db.prepare(`
    INSERT INTO audit_logs (
      id, actor_user_id, actor_email, action, target_user_id,
      target_account_code, reference, reason, before_value, after_value,
      details, ip_address, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    crypto.randomUUID(),
    actorUserId,
    actorEmail,
    action,
    targetUserId,
    extra?.targetAccountCode ?? null,
    extra?.reference ?? null,
    extra?.reason ?? null,
    extra?.beforeValue ?? null,
    extra?.afterValue ?? null,
    details,
    ipAddress.slice(0, 64),
    new Date().toISOString(),
  );
}

export function addNotification(
  userId: string,
  title: string,
  message: string,
  category: NotificationItem['category'],
  reference: string | null = null,
  statusLabel: string | null = null,
): void {
  db.prepare(`
    INSERT INTO notifications (id, user_id, title, message, category, reference, status_label, is_read, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)
  `).run(
    crypto.randomUUID(),
    userId,
    title,
    message,
    category,
    reference,
    statusLabel,
    new Date().toISOString(),
  );
}

export function recordLoginAttempt(
  userId: string,
  method: string,
  ipAddress: string,
  userAgent: string,
  success: boolean,
  meta?: {
    deviceCategory?: DeviceCategory;
    browser?: string;
    os?: string;
    deviceLabel?: string;
    deviceHash?: string | null;
    isNewDevice?: boolean;
    idempotencyKey?: string | null;
  },
): { id: string; inserted: boolean } {
  const idempotencyKey = meta?.idempotencyKey?.trim() || null;
  if (idempotencyKey) {
    const existing = db
      .prepare(`SELECT id FROM login_history WHERE idempotency_key = ? LIMIT 1`)
      .get(idempotencyKey) as { id: string } | undefined;
    if (existing) {
      return { id: existing.id, inserted: false };
    }
  }
  const id = crypto.randomUUID();
  const res = db
    .prepare(`
      INSERT OR IGNORE INTO login_history (
        id, user_id, method, ip_address, user_agent,
        device_category, browser, os, device_label, device_hash,
        is_new_device, idempotency_key, success, created_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .run(
      id,
      userId,
      method,
      ipAddress.slice(0, 64),
      userAgent.slice(0, 180),
      meta?.deviceCategory || 'unknown',
      (meta?.browser || 'Unknown Browser').slice(0, 80),
      (meta?.os || 'Unknown OS').slice(0, 80),
      (meta?.deviceLabel || 'Unknown Device').slice(0, 140),
      meta?.deviceHash ?? null,
      meta?.isNewDevice ? 1 : 0,
      idempotencyKey,
      success ? 1 : 0,
      new Date().toISOString(),
    );
  if (res.changes === 0 && idempotencyKey) {
    const existing = db
      .prepare(`SELECT id FROM login_history WHERE idempotency_key = ? LIMIT 1`)
      .get(idempotencyKey) as { id: string } | undefined;
    if (existing) {
      return { id: existing.id, inserted: false };
    }
  }
  return { id, inserted: true };
}

export function mapTransactionRow(r: Record<string, unknown>): LedgerTransaction {
  return {
    id: String(r.id),
    reference: String(r.reference),
    userId: String(r.user_id),
    userAccountCode: r.user_account_code ? String(r.user_account_code) : undefined,
    userEmail: r.user_email ? String(r.user_email) : undefined,
    userName: r.user_name ? String(r.user_name) : undefined,
    counterpartyUserId: r.counterparty_user_id ? String(r.counterparty_user_id) : null,
    ledgerType: 'real',
    txType: String(r.tx_type) as LedgerTransaction['txType'],
    ticker: String(r.ticker),
    network: r.network ? String(r.network) : null,
    amount: Number(r.amount),
    usdValueAtTx: Number(r.usd_value_at_tx),
    conversionRateUsd:
      r.conversion_rate_usd !== null && r.conversion_rate_usd !== undefined
        ? Number(r.conversion_rate_usd)
        : null,
    valuationTimestamp: r.valuation_timestamp ? String(r.valuation_timestamp) : null,
    fee: Number(r.fee),
    destinationAddress: r.destination_address ? String(r.destination_address) : null,
    txHash: r.tx_hash ? String(r.tx_hash) : null,
    confirmations: Number(r.confirmations),
    status: String(r.status) as LedgerTransaction['status'],
    description: String(r.description),
    createdAt: String(r.created_at),
  };
}

export function getUserTransactions(userId: string, limit = 100): LedgerTransaction[] {
  const rows = db
    .prepare(`
      SELECT * FROM real_transactions
      WHERE user_id = ?
      ORDER BY created_at DESC
      LIMIT ?
    `)
    .all(userId, limit) as Array<Record<string, unknown>>;

  return rows.map(mapTransactionRow);
}

export function mapWithdrawalRow(r: Record<string, unknown>): WithdrawalRecord {
  return {
    id: String(r.id),
    reference: String(r.reference),
    userId: String(r.user_id),
    userAccountCode: r.user_account_code ? String(r.user_account_code) : undefined,
    userEmail: r.user_email ? String(r.user_email) : undefined,
    userName: r.user_name ? String(r.user_name) : undefined,
    ticker: String(r.ticker),
    network: String(r.network),
    destinationAddress: String(r.destination_address),
    destinationTag: r.destination_tag ? String(r.destination_tag) : null,
    amount: Number(r.amount),
    fee: Number(r.fee),
    usdValueAtRequest: Number(r.usd_value_at_request ?? 0),
    status: String(r.status) as WithdrawalRecord['status'],
    txHash: r.tx_hash ? String(r.tx_hash) : null,
    reviewedBy: r.reviewed_by ? String(r.reviewed_by) : null,
    reviewNote: r.review_note ? String(r.review_note) : null,
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  };
}

export function getUserWithdrawals(userId: string): WithdrawalRecord[] {
  const rows = db
    .prepare(`SELECT * FROM withdrawal_requests WHERE user_id = ? ORDER BY created_at DESC LIMIT 50`)
    .all(userId) as Array<Record<string, unknown>>;
  return rows.map(mapWithdrawalRow);
}

export function getUserNotifications(userId: string): NotificationItem[] {
  const rows = db
    .prepare(`SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 50`)
    .all(userId) as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    id: String(r.id),
    title: String(r.title),
    message: String(r.message),
    category: String(r.category) as NotificationItem['category'],
    reference: r.reference ? String(r.reference) : null,
    statusLabel: r.status_label ? String(r.status_label) : null,
    isRead: Boolean(r.is_read),
    createdAt: String(r.created_at),
  }));
}

export function mapLoginHistoryRow(r: Record<string, unknown>): LoginHistoryEntry {
  return {
    id: String(r.id),
    userId: r.user_id ? String(r.user_id) : undefined,
    userAccountCode: r.user_account_code ? String(r.user_account_code) : null,
    userEmail: r.user_email ? String(r.user_email) : null,
    userName: r.user_name ? String(r.user_name) : null,
    method: String(r.method),
    ipAddress: String(r.ip_address),
    userAgent: String(r.user_agent),
    deviceCategory: (String(r.device_category || 'unknown') as DeviceCategory) || 'unknown',
    browser: String(r.browser || 'Unknown Browser'),
    os: String(r.os || 'Unknown OS'),
    deviceLabel: String(r.device_label || 'Unknown Device'),
    isNewDevice: Boolean(r.is_new_device),
    suspiciousReported: Boolean(r.suspicious_reported),
    suspiciousNote: r.suspicious_note ? String(r.suspicious_note) : null,
    reportedAt: r.reported_at ? String(r.reported_at) : null,
    success: Boolean(r.success),
    createdAt: String(r.created_at),
  };
}

export function getUserLoginHistory(userId: string, limit = 25): LoginHistoryEntry[] {
  const rows = db
    .prepare(`SELECT * FROM login_history WHERE user_id = ? ORDER BY created_at DESC LIMIT ?`)
    .all(userId, limit) as Array<Record<string, unknown>>;
  return rows.map(mapLoginHistoryRow);
}

export function getUserSessions(userId: string, currentSessionId: string): SessionInfo[] {
  const rows = db
    .prepare(`
      SELECT * FROM sessions
      WHERE user_id = ? AND revoked = 0 AND expires_at > ?
      ORDER BY created_at DESC
    `)
    .all(userId, new Date().toISOString()) as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    id: String(r.id),
    deviceLabel: String(r.device_label),
    ipAddress: String(r.ip_address),
    createdAt: String(r.created_at),
    expiresAt: String(r.expires_at),
    isCurrent: String(r.id) === currentSessionId,
  }));
}

export function mapAuditRow(r: Record<string, unknown>): AuditLogEntry {
  return {
    id: String(r.id),
    actorUserId: String(r.actor_user_id),
    actorEmail: String(r.actor_email),
    action: String(r.action),
    targetUserId: r.target_user_id ? String(r.target_user_id) : null,
    targetAccountCode: r.target_account_code ? String(r.target_account_code) : null,
    reference: r.reference ? String(r.reference) : null,
    reason: r.reason ? String(r.reason) : null,
    beforeValue: r.before_value ? String(r.before_value) : null,
    afterValue: r.after_value ? String(r.after_value) : null,
    details: String(r.details),
    ipAddress: String(r.ip_address),
    createdAt: String(r.created_at),
  };
}

export function getAdminAuditLogs(limit = 150): AuditLogEntry[] {
  const rows = db
    .prepare(`SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT ?`)
    .all(limit) as Array<Record<string, unknown>>;
  return rows.map(mapAuditRow);
}

export function getSupportTicketsForUser(userId: string): SupportTicket[] {
  const tickets = db
    .prepare(`
      SELECT t.*, u.email AS user_email, u.full_name AS user_name
      FROM support_tickets t
      LEFT JOIN users u ON u.id = t.user_id
      WHERE t.user_id = ?
      ORDER BY t.updated_at DESC
      LIMIT 30
    `)
    .all(userId) as Array<Record<string, unknown>>;
  return attachSupportMessages(tickets);
}

export function getAllSupportTicketsForAdmin(): SupportTicket[] {
  const tickets = db
    .prepare(`
      SELECT t.*, COALESCE(u.email, t.guest_email) AS user_email, u.full_name AS user_name
      FROM support_tickets t
      LEFT JOIN users u ON u.id = t.user_id
      ORDER BY CASE WHEN t.status = 'escalated_human' THEN 0 WHEN t.status = 'open' THEN 1 ELSE 2 END, t.updated_at DESC
      LIMIT 100
    `)
    .all() as Array<Record<string, unknown>>;
  return attachSupportMessages(tickets);
}

function attachSupportMessages(tickets: Array<Record<string, unknown>>): SupportTicket[] {
  const getMsgs = db.prepare(`
    SELECT * FROM support_messages WHERE ticket_id = ? ORDER BY created_at ASC
  `);
  const getAttachments = db.prepare(`
    SELECT id, ticket_id, filename, mime_type, size_bytes, created_at
    FROM support_ticket_attachments
    WHERE ticket_id = ?
    ORDER BY created_at ASC
  `);
  return tickets.map((t) => {
    const id = String(t.id);
    const msgs = getMsgs.all(id) as Array<Record<string, unknown>>;
    const atts = getAttachments.all(id) as Array<Record<string, unknown>>;
    return {
      id,
      ticketNumber: String(t.ticket_number),
      userId: t.user_id ? String(t.user_id) : null,
      userAccountCode: t.user_account_code ? String(t.user_account_code) : null,
      userEmail: t.user_email ? String(t.user_email) : null,
      userName: t.user_name ? String(t.user_name) : null,
      customerName: t.customer_name
        ? String(t.customer_name)
        : t.user_name
          ? String(t.user_name)
          : null,
      submittedAccountCode: t.submitted_account_code
        ? String(t.submitted_account_code)
        : t.user_account_code
          ? String(t.user_account_code)
          : null,
      subject: String(t.subject),
      category: String(t.category),
      status: String(t.status) as SupportTicket['status'],
      createdAt: String(t.created_at),
      updatedAt: String(t.updated_at),
      messages: msgs.map((m): SupportMessage => ({
        id: String(m.id),
        ticketId: String(m.ticket_id),
        senderRole: String(m.sender_role) as SupportMessage['senderRole'],
        senderLabel: String(m.sender_label),
        isAiGenerated: Boolean(m.is_ai_generated),
        content: String(m.content),
        createdAt: String(m.created_at),
      })),
      attachments: atts.map((a): SupportAttachmentMeta => ({
        id: String(a.id),
        ticketId: String(a.ticket_id),
        filename: String(a.filename),
        mimeType: String(a.mime_type),
        sizeBytes: Number(a.size_bytes || 0),
        createdAt: String(a.created_at),
      })),
    };
  });
}

export function isAdminPasswordClaimed(): boolean {
  if (process.env.ADMIN_PASSCODE?.trim()) return true;
  const adminEmail = getDesignatedAdminEmail();
  const row = db
    .prepare(`SELECT password_hash FROM users WHERE LOWER(email) = ?`)
    .get(adminEmail) as { password_hash: string | null } | undefined;
  return Boolean(row?.password_hash);
}

export function mapEmailDeliveryRow(r: Record<string, unknown>): EmailDeliveryRecord {
  return {
    id: String(r.id),
    userId: r.user_id ? String(r.user_id) : null,
    recipientEmail: String(r.recipient_email),
    emailType: String(r.email_type) as EmailDeliveryRecord['emailType'],
    subject: String(r.subject),
    status: String(r.status) as EmailDeliveryRecord['status'],
    provider: String(r.provider),
    providerMessageId: r.provider_message_id ? String(r.provider_message_id) : null,
    attempts: Number(r.attempts || 0),
    maxAttempts: Number(r.max_attempts || 3),
    lastError: r.last_error ? String(r.last_error) : null,
    nextRetryAt: r.next_retry_at ? String(r.next_retry_at) : null,
    sentAt: r.sent_at ? String(r.sent_at) : null,
    createdAt: String(r.created_at),
  };
}

export function getRecentEmailDeliveries(limit = 50): EmailDeliveryRecord[] {
  const rows = db
    .prepare(`SELECT * FROM email_deliveries ORDER BY created_at DESC LIMIT ?`)
    .all(limit) as Array<Record<string, unknown>>;
  return rows.map(mapEmailDeliveryRow);
}

export function upsertKnownDevice(params: {
  userId: string;
  deviceHash: string;
  deviceCategory: DeviceCategory;
  browser: string;
  os: string;
  deviceLabel: string;
}): {
  isNewDevice: boolean;
  priorKnownCount: number;
  priorSuccessLogins: number;
  deviceRecordId: string;
} {
  const now = new Date().toISOString();
  const priorKnownRow = db
    .prepare(`SELECT COUNT(*) AS cnt FROM known_devices WHERE user_id = ?`)
    .get(params.userId) as { cnt: number };
  const priorLoginRow = db
    .prepare(`SELECT COUNT(*) AS cnt FROM login_history WHERE user_id = ? AND success = 1`)
    .get(params.userId) as { cnt: number };

  const priorKnownCount = Number(priorKnownRow?.cnt || 0);
  const priorSuccessLogins = Number(priorLoginRow?.cnt || 0);

  const existing = db
    .prepare(`SELECT id FROM known_devices WHERE user_id = ? AND device_hash = ? LIMIT 1`)
    .get(params.userId, params.deviceHash) as { id: string } | undefined;

  if (existing) {
    db.prepare(`
      UPDATE known_devices
      SET last_seen_at = ?, device_category = ?, browser = ?, os = ?, device_label = ?
      WHERE id = ?
    `).run(now, params.deviceCategory, params.browser, params.os, params.deviceLabel, existing.id);
    return {
      isNewDevice: false,
      priorKnownCount,
      priorSuccessLogins,
      deviceRecordId: existing.id,
    };
  }

  const deviceRecordId = crypto.randomUUID();
  db.prepare(`
    INSERT INTO known_devices (
      id, user_id, device_hash, device_category, browser, os, device_label,
      first_seen_at, last_seen_at, trusted
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
  `).run(
    deviceRecordId,
    params.userId,
    params.deviceHash,
    params.deviceCategory,
    params.browser,
    params.os,
    params.deviceLabel,
    now,
    now,
  );

  const isNewDevice = priorKnownCount > 0 || priorSuccessLogins > 0;
  return {
    isNewDevice,
    priorKnownCount,
    priorSuccessLogins,
    deviceRecordId,
  };
}

export function getUserKnownDevices(userId: string): KnownDeviceRecord[] {
  const rows = db
    .prepare(`SELECT * FROM known_devices WHERE user_id = ? ORDER BY last_seen_at DESC LIMIT 30`)
    .all(userId) as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    id: String(r.id),
    userId: String(r.user_id),
    deviceHash: String(r.device_hash),
    deviceCategory: (String(r.device_category || 'unknown') as DeviceCategory) || 'unknown',
    browser: String(r.browser),
    os: String(r.os),
    deviceLabel: String(r.device_label),
    firstSeenAt: String(r.first_seen_at),
    lastSeenAt: String(r.last_seen_at),
    trusted: Boolean(r.trusted),
  }));
}

export function getAdminLoginActivity(options?: {
  limit?: number;
  search?: string;
  onlyNewDevices?: boolean;
  onlySuccess?: boolean;
}): LoginHistoryEntry[] {
  const limit = Math.min(Math.max(options?.limit ?? 60, 1), 200);
  const search = options?.search?.trim().toLowerCase() || '';
  const where: string[] = [];
  const params: Array<string | number> = [];

  if (options?.onlyNewDevices) {
    where.push('lh.is_new_device = 1 AND lh.success = 1');
  }
  if (options?.onlySuccess) {
    where.push('lh.success = 1');
  }
  if (search) {
    where.push(
      '(LOWER(u.account_code) LIKE ? OR LOWER(u.email) LIKE ? OR LOWER(u.full_name) LIKE ? OR LOWER(lh.method) LIKE ? OR LOWER(lh.device_label) LIKE ?)',
    );
    const pat = `%${search}%`;
    params.push(pat, pat, pat, pat, pat);
  }

  const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
  const rows = db
    .prepare(`
      SELECT lh.*, u.account_code AS user_account_code, u.email AS user_email, u.full_name AS user_name
      FROM login_history lh
      LEFT JOIN users u ON u.id = lh.user_id
      ${whereSql}
      ORDER BY lh.created_at DESC
      LIMIT ?
    `)
    .all(...params, limit) as Array<Record<string, unknown>>;
  return rows.map(mapLoginHistoryRow);
}

export function createAdminActivityNotification(params: {
  notificationType: AdminActivityNotificationType;
  severity: 'info' | 'warning' | 'critical';
  userId?: string | null;
  userAccountCode?: string | null;
  userEmail?: string | null;
  userName?: string | null;
  authMethod?: string | null;
  deviceCategory?: DeviceCategory | null;
  browser?: string | null;
  os?: string | null;
  deviceLabel?: string | null;
  reference?: string | null;
  title: string;
  summary: string;
  emailDeliveryStatus?: string | null;
  idempotencyKey?: string | null;
}): { id: string; created: boolean } {
  const idemp = params.idempotencyKey?.trim() || null;
  if (idemp) {
    const existing = db
      .prepare(`SELECT id FROM admin_notifications WHERE idempotency_key = ? LIMIT 1`)
      .get(idemp) as { id: string } | undefined;
    if (existing) {
      return { id: existing.id, created: false };
    }
  }
  const id = crypto.randomUUID();
  const res = db
    .prepare(`
      INSERT OR IGNORE INTO admin_notifications (
        id, notification_type, severity, user_id, user_account_code, user_email, user_name,
        auth_method, device_category, browser, os, device_label, reference, title, summary,
        email_delivery_status, idempotency_key, is_read, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
    `)
    .run(
      id,
      params.notificationType,
      params.severity,
      params.userId ?? null,
      params.userAccountCode ?? null,
      params.userEmail ?? null,
      params.userName ?? null,
      params.authMethod ?? null,
      params.deviceCategory ?? null,
      params.browser ?? null,
      params.os ?? null,
      params.deviceLabel ?? null,
      params.reference ?? null,
      params.title,
      params.summary,
      params.emailDeliveryStatus ?? null,
      idemp,
      new Date().toISOString(),
    );

  if (res.changes === 0 && idemp) {
    const existing = db
      .prepare(`SELECT id FROM admin_notifications WHERE idempotency_key = ? LIMIT 1`)
      .get(idemp) as { id: string } | undefined;
    if (existing) {
      return { id: existing.id, created: false };
    }
  }
  return { id, created: true };
}

export function updateAdminActivityNotificationEmailStatus(id: string, emailDeliveryStatus: string): void {
  db.prepare(`UPDATE admin_notifications SET email_delivery_status = ? WHERE id = ?`).run(
    emailDeliveryStatus,
    id,
  );
}

export function mapAdminActivityNotificationRow(r: Record<string, unknown>): AdminActivityNotification {
  return {
    id: String(r.id),
    notificationType: String(r.notification_type) as AdminActivityNotificationType,
    severity: (String(r.severity || 'info') as AdminActivityNotification['severity']) || 'info',
    userId: r.user_id ? String(r.user_id) : null,
    userAccountCode: r.user_account_code ? String(r.user_account_code) : null,
    userEmail: r.user_email ? String(r.user_email) : null,
    userName: r.user_name ? String(r.user_name) : null,
    authMethod: r.auth_method ? String(r.auth_method) : null,
    deviceCategory: r.device_category ? (String(r.device_category) as DeviceCategory) : null,
    browser: r.browser ? String(r.browser) : null,
    os: r.os ? String(r.os) : null,
    deviceLabel: r.device_label ? String(r.device_label) : null,
    reference: r.reference ? String(r.reference) : null,
    title: String(r.title),
    summary: String(r.summary),
    emailDeliveryStatus: r.email_delivery_status ? String(r.email_delivery_status) : null,
    isRead: Boolean(r.is_read),
    createdAt: String(r.created_at),
  };
}

export function getAdminActivityNotifications(options?: {
  limit?: number;
  userId?: string;
  search?: string;
}): AdminActivityNotification[] {
  const limit = Math.min(Math.max(options?.limit ?? 80, 1), 200);
  const where: string[] = [];
  const params: Array<string | number> = [];

  if (options?.userId) {
    where.push('user_id = ?');
    params.push(options.userId);
  }
  const search = options?.search?.trim().toLowerCase() || '';
  if (search) {
    where.push(
      '(LOWER(COALESCE(user_account_code, \'\')) LIKE ? OR LOWER(COALESCE(user_email, \'\')) LIKE ? OR LOWER(COALESCE(reference, \'\')) LIKE ? OR LOWER(title) LIKE ? OR LOWER(summary) LIKE ?)',
    );
    const pat = `%${search}%`;
    params.push(pat, pat, pat, pat, pat);
  }

  const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
  const rows = db
    .prepare(`SELECT * FROM admin_notifications ${whereSql} ORDER BY created_at DESC LIMIT ?`)
    .all(...params, limit) as Array<Record<string, unknown>>;
  return rows.map(mapAdminActivityNotificationRow);
}

export function getUnreadAdminActivityNotificationsCount(): number {
  const row = db
    .prepare(`SELECT COUNT(*) AS cnt FROM admin_notifications WHERE is_read = 0`)
    .get() as { cnt: number };
  return Number(row?.cnt || 0);
}

export function markAdminActivityNotificationsRead(ids?: string[]): void {
  if (ids && ids.length > 0) {
    const placeholders = ids.map(() => '?').join(', ');
    db.prepare(`UPDATE admin_notifications SET is_read = 1 WHERE id IN (${placeholders})`).run(...ids);
    return;
  }
  db.exec(`UPDATE admin_notifications SET is_read = 1 WHERE is_read = 0`);
}

export function getAdminRegistrationsOverview(limit = 50, search = ''): AdminRegistrationRecord[] {
  const safeLimit = Math.min(Math.max(limit, 1), 200);
  const q = search.trim().toLowerCase();
  const whereSql = q
    ? `WHERE (LOWER(u.account_code) LIKE ? OR LOWER(u.email) LIKE ? OR LOWER(u.full_name) LIKE ?)`
    : '';
  const params: Array<string | number> = q ? [`%${q}%`, `%${q}%`, `%${q}%`, safeLimit] : [safeLimit];

  const rows = db
    .prepare(`
      SELECT
        u.*,
        lh.method AS first_login_method,
        lh.device_category AS reg_device_category,
        lh.browser AS reg_browser,
        lh.os AS reg_os,
        lh.device_label AS reg_device_label
      FROM users u
      LEFT JOIN login_history lh ON lh.id = (
        SELECT lh2.id FROM login_history lh2
        WHERE lh2.user_id = u.id AND lh2.success = 1
        ORDER BY lh2.created_at ASC
        LIMIT 1
      )
      ${whereSql}
      ORDER BY u.created_at DESC
      LIMIT ?
    `)
    .all(...params) as Array<Record<string, unknown>>;

  return rows.map((u) => {
    const providers: Array<'email' | 'google' | 'apple'> = [];
    if (u.password_hash) providers.push('email');
    if (u.google_sub) providers.push('google');
    if (u.apple_sub) providers.push('apple');

    let registrationMethod: 'email' | 'google' | 'apple' = 'email';
    const firstMethod = String(u.first_login_method || '').toLowerCase();
    if (firstMethod.includes('google') || (!u.password_hash && u.google_sub)) {
      registrationMethod = 'google';
    } else if (firstMethod.includes('apple') || (!u.password_hash && u.apple_sub)) {
      registrationMethod = 'apple';
    }

    return {
      userId: String(u.id),
      accountCode: String(u.account_code),
      fullName: String(u.full_name),
      email: String(u.email),
      role: (String(u.role) === 'admin' ? 'admin' : 'user') as AdminRegistrationRecord['role'],
      accountStatus: u.account_status === 'suspended' ? 'suspended' : 'active',
      emailVerified: Boolean(u.email_verified),
      registrationMethod,
      providers,
      deviceCategory: u.reg_device_category ? (String(u.reg_device_category) as DeviceCategory) : null,
      browser: u.reg_browser ? String(u.reg_browser) : null,
      os: u.reg_os ? String(u.reg_os) : null,
      deviceLabel: u.reg_device_label ? String(u.reg_device_label) : null,
      createdAt: String(u.created_at),
    };
  });
}

export function recordVerificationEvent(params: {
  userId?: string | null;
  accountCode?: string | null;
  email: string;
  flowType: string;
  outcome: VerificationEventRecord['outcome'];
  detail?: string;
  details?: string;
  deliveryStatus?: string | null;
  ipAddress: string;
  userAgent: string;
}): void {
  const baseDetail = (params.detail ?? params.details ?? '').trim();
  const fullDetail = params.deliveryStatus
    ? `${baseDetail}${baseDetail ? ' ' : ''}[Email: ${params.deliveryStatus}]`
    : baseDetail;
  db.prepare(`
    INSERT INTO verification_events (
      id, user_id, account_code, email, flow_type, outcome, detail, ip_address, user_agent, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    crypto.randomUUID(),
    params.userId ?? null,
    params.accountCode ?? null,
    params.email.trim().toLowerCase(),
    params.flowType,
    params.outcome,
    fullDetail.slice(0, 320),
    params.ipAddress,
    params.userAgent.slice(0, 180),
    new Date().toISOString(),
  );
}

export function getRecentVerificationEvents(limit = 60, search = ''): VerificationEventRecord[] {
  const safeLimit = Math.min(Math.max(limit, 1), 200);
  const q = search.trim().toLowerCase();
  const whereSql = q
    ? `WHERE LOWER(email) LIKE ? OR LOWER(COALESCE(account_code, '')) LIKE ? OR LOWER(flow_type) LIKE ? OR LOWER(outcome) LIKE ?`
    : '';
  const params: Array<string | number> = q
    ? [`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`, safeLimit]
    : [safeLimit];

  const rows = db
    .prepare(`SELECT * FROM verification_events ${whereSql} ORDER BY created_at DESC LIMIT ?`)
    .all(...params) as Array<Record<string, unknown>>;

  return rows.map((r) => ({
    id: String(r.id),
    userId: r.user_id ? String(r.user_id) : null,
    accountCode: r.account_code ? String(r.account_code) : null,
    email: String(r.email),
    flowType: String(r.flow_type),
    outcome: String(r.outcome) as VerificationEventRecord['outcome'],
    detail: String(r.detail),
    ipAddress: String(r.ip_address),
    userAgent: String(r.user_agent),
    createdAt: String(r.created_at),
  }));
}
