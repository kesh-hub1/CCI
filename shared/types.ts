export type AssetTicker = 'BTC' | 'ETH' | 'SOL' | 'XRP';

export interface InitialWalletSpec {
  ticker: AssetTicker;
  name: string;
  network: string;
  address: string;
  destinationTagRequired: boolean;
  destinationTag: string | null;
  destinationTagNote: string;
  minConfirmations: number;
  estimatedFee: number;
  depositInstructions: string[];
}

export const INITIAL_WALLETS: Record<AssetTicker, InitialWalletSpec> = {
  BTC: {
    ticker: 'BTC',
    name: 'Bitcoin',
    network: 'Bitcoin mainnet',
    address: 'bc1q5qwzqtsarr4p40knn2yr84wuts994a4d7pe4fz',
    destinationTagRequired: false,
    destinationTag: null,
    destinationTagNote: 'Not applicable on Bitcoin mainnet.',
    minConfirmations: 2,
    estimatedFee: 0.00015,
    depositInstructions: [
      'Send only native Bitcoin (BTC) over the Bitcoin mainnet (Bech32 SegWit).',
      'Do not send wrapped BTC, Lightning invoices, or testnet coins to this address.',
      'Register a deposit reference or submit your tx hash after broadcasting for verification and crediting.',
    ],
  },
  ETH: {
    ticker: 'ETH',
    name: 'Ethereum',
    network: 'Ethereum mainnet',
    address: '0xF0c1251d37E82716df86ea2C7c31d0372d559f1C',
    destinationTagRequired: false,
    destinationTag: null,
    destinationTagNote: 'Not applicable on Ethereum mainnet.',
    minConfirmations: 12,
    estimatedFee: 0.0025,
    depositInstructions: [
      'Send only native Ether (ETH) on Ethereum mainnet (ERC-20 / Layer-1).',
      'Do not send Arbitrum, Optimism, Polygon, BSC, or unsupported ERC-20 tokens without prior network verification.',
      'Deposits credit after 12 block confirmations and on-chain receipt validation.',
    ],
  },
  SOL: {
    ticker: 'SOL',
    name: 'Solana',
    network: 'Solana mainnet',
    address: '3avHRUouxC8zvP6ys31pviL1mdGtcAdQpZ3JEXPDcbBr',
    destinationTagRequired: false,
    destinationTag: null,
    destinationTagNote: 'Not applicable on Solana mainnet.',
    minConfirmations: 32,
    estimatedFee: 0.0005,
    depositInstructions: [
      'Send only native Solana (SOL) over the Solana mainnet-beta network.',
      'Do not transfer SPL tokens or assets from incompatible chains to this vault address.',
      'Deposits credit once finalized on Solana mainnet and verified by the CCI settlement monitor.',
    ],
  },
  XRP: {
    ticker: 'XRP',
    name: 'XRP',
    network: 'XRP Ledger mainnet',
    address: 'rf3JeC2X1e61W9ZiBeHd6jWBEA3iKGdJA6',
    destinationTagRequired: false,
    destinationTag: null,
    destinationTagNote:
      'Ledger check: RequireDestTag is not enforced on this dedicated vault address; no destination tag is required unless explicitly issued for a future wallet.',
    minConfirmations: 1,
    estimatedFee: 0.25,
    depositInstructions: [
      'Send only native XRP over the XRP Ledger mainnet.',
      'Destination Tag check: Verify whether a tag is listed above before broadcasting. None is required for this dedicated receiving address.',
      'Deposits credit after ledger validation (tesSUCCESS) and hash verification.',
    ],
  },
};

export const INITIAL_TICKERS: AssetTicker[] = ['BTC', 'ETH', 'SOL', 'XRP'];

export type UserRole = 'user' | 'admin';

export interface WalletConfig {
  ticker: string;
  name: string;
  network: string;
  address: string;
  destinationTagRequired: boolean;
  destinationTag: string | null;
  destinationTagNote: string;
  minConfirmations: number;
  estimatedFee: number;
  depositInstructions: string[];
  status: 'active' | 'testing' | 'disabled';
  addressValidated: boolean;
  isInitial: boolean;
  qrVerified?: boolean;
}

export interface UserAccount {
  id: string;
  accountCode: string;
  fullName: string;
  email: string;
  role: UserRole;
  emailVerified: boolean;
  totpEnabled: boolean;
  unlockedTier: 0 | 1 | 2 | 3;
  activatedMiningLevel: 0 | 1 | 2 | 3 | 4 | 5;
  providers: Array<'email' | 'google' | 'apple'>;
  googleEmail?: string | null;
  appleEmail?: string | null;
  applePrivateRelay?: boolean;
  welcomeEmailSentAt?: string | null;
  accountStatus?: 'active' | 'suspended';
  suspendedReason?: string | null;
  suspendedAt?: string | null;
  createdAt: string;
}

export interface AdminUserDirectoryRow extends UserAccount {
  accountStatus: 'active' | 'suspended';
  realBalances: Record<string, number>;
  realUsdEstimate: number;
  verifiedDepositUsd: number;
  currentTierLabel: string;
  eligibleTier: number;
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
}

export interface AssetHolding {
  ticker: string;
  name: string;
  network: string;
  realAmount: number;
  realUsdValue: number | null;
}

export interface LedgerTransaction {
  id: string;
  reference: string;
  userId: string;
  userAccountCode?: string;
  userEmail?: string;
  userName?: string;
  counterpartyUserId: string | null;
  ledgerType: 'real';
  txType:
    | 'deposit'
    | 'withdrawal'
    | 'internal_transfer_out'
    | 'internal_transfer_in'
    | 'investment_allocation'
    | 'investment_release'
    | 'investment_earning'
    | 'mining_reward'
    | 'admin_adjustment';
  ticker: string;
  network: string | null;
  amount: number;
  usdValueAtTx: number;
  conversionRateUsd?: number | null;
  valuationTimestamp?: string | null;
  fee: number;
  destinationAddress: string | null;
  txHash: string | null;
  confirmations: number;
  status: 'pending' | 'verifying' | 'confirmed' | 'completed' | 'rejected';
  description: string;
  createdAt: string;
}

export type DepositVerificationStatus =
  | 'Deposit detected'
  | 'Deposit awaiting confirmation'
  | 'Deposit confirmed'
  | 'Deposit credited'
  | 'Deposit rejected or requiring investigation';

export interface DepositRequestRecord {
  id: string;
  reference: string;
  userId: string | null;
  userAccountCode: string | null;
  userEmail: string | null;
  ticker: string;
  network: string;
  destinationAddress: string;
  intendedAmount: number | null;
  verifiedAmount: number | null;
  estimatedUsdValue: number | null;
  conversionRateUsd: number | null;
  valuationTimestamp: string | null;
  intendedTier: 0 | 1 | 2 | 3;
  intendedMiningLevel: 0 | 1 | 2 | 3 | 4 | 5;
  txHash: string | null;
  confirmations: number;
  requiredConfirmations: number;
  verificationStatus: DepositVerificationStatus;
  attributionStatus: 'matched' | 'unmatched' | 'disputed';
  reviewNote: string | null;
  detectedAt: string;
  creditedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AdminDepositNotification {
  id: string;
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
  isRead: boolean;
  createdAt: string;
}

export interface AdminDemoTransaction {
  id: string;
  reference: string;
  adminUserId: string;
  category: 'demo_init' | 'demo_deposit' | 'demo_mining' | 'demo_investment' | 'demo_external_transfer';
  ticker: string;
  network: string | null;
  amountUsd: number;
  assetAmount: number | null;
  destinationAddress: string | null;
  description: string;
  label: 'ADMIN DEMO FUNDS — SIMULATED — NO REAL VALUE';
  createdAt: string;
}

export interface WithdrawalRecord {
  id: string;
  reference: string;
  userId: string;
  userAccountCode?: string;
  userEmail?: string;
  userName?: string;
  ticker: string;
  network: string;
  destinationAddress: string;
  destinationTag: string | null;
  amount: number;
  fee: number;
  usdValueAtRequest: number;
  status: 'pending_review' | 'approved' | 'completed' | 'rejected';
  txHash: string | null;
  reviewedBy: string | null;
  reviewNote: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AuditLogEntry {
  id: string;
  actorUserId: string;
  actorEmail: string;
  action: string;
  targetUserId: string | null;
  targetAccountCode?: string | null;
  reference?: string | null;
  reason?: string | null;
  beforeValue?: string | null;
  afterValue?: string | null;
  details: string;
  ipAddress: string;
  createdAt: string;
}

export interface NotificationItem {
  id: string;
  title: string;
  message: string;
  category:
    | 'deposit'
    | 'tier'
    | 'mining'
    | 'investment'
    | 'withdrawal'
    | 'support'
    | 'security'
    | 'transaction'
    | 'system';
  reference: string | null;
  statusLabel: string | null;
  isRead: boolean;
  createdAt: string;
}

export type DeviceCategory = 'mobile' | 'tablet' | 'desktop' | 'unknown';

export interface LoginHistoryEntry {
  id: string;
  userId?: string;
  userAccountCode?: string | null;
  userEmail?: string | null;
  userName?: string | null;
  method: string;
  ipAddress: string;
  userAgent: string;
  deviceCategory: DeviceCategory;
  browser: string;
  os: string;
  deviceLabel: string;
  isNewDevice: boolean;
  suspiciousReported: boolean;
  suspiciousNote?: string | null;
  reportedAt?: string | null;
  success: boolean;
  createdAt: string;
}

export interface KnownDeviceRecord {
  id: string;
  userId: string;
  deviceHash: string;
  deviceCategory: DeviceCategory;
  browser: string;
  os: string;
  deviceLabel: string;
  firstSeenAt: string;
  lastSeenAt: string;
  trusted: boolean;
}

export type AdminActivityNotificationType =
  | 'registration'
  | 'login_security'
  | 'new_device'
  | 'suspicious_report'
  | 'support_ticket';

export interface AdminActivityNotification {
  id: string;
  notificationType: AdminActivityNotificationType;
  severity: 'info' | 'warning' | 'critical';
  userId: string | null;
  userAccountCode: string | null;
  userEmail: string | null;
  userName: string | null;
  authMethod: string | null;
  deviceCategory: DeviceCategory | null;
  browser: string | null;
  os: string | null;
  deviceLabel: string | null;
  reference: string | null;
  title: string;
  summary: string;
  emailDeliveryStatus: string | null;
  isRead: boolean;
  createdAt: string;
}

export interface AdminRegistrationRecord {
  userId: string;
  accountCode: string;
  fullName: string;
  email: string;
  role: UserRole;
  accountStatus: 'active' | 'suspended';
  emailVerified: boolean;
  registrationMethod: 'email' | 'google' | 'apple';
  providers: Array<'email' | 'google' | 'apple'>;
  deviceCategory: DeviceCategory | null;
  browser: string | null;
  os: string | null;
  deviceLabel: string | null;
  createdAt: string;
}

export interface VerificationEventRecord {
  id: string;
  userId: string | null;
  accountCode: string | null;
  email: string;
  flowType: string;
  outcome:
    | 'issued'
    | 'verified'
    | 'failed_code'
    | 'expired'
    | 'already_used'
    | 'locked'
    | 'resent'
    | 'delivery_bounced';
  detail: string;
  ipAddress: string;
  userAgent: string;
  createdAt: string;
}

export interface AdminActivityOverview {
  unreadAlerts: number;
  registrations: AdminRegistrationRecord[];
  recentLogins: LoginHistoryEntry[];
  newDeviceLogins: LoginHistoryEntry[];
  activityNotifications: AdminActivityNotification[];
  verificationEvents?: VerificationEventRecord[];
  supportTickets: SupportTicket[];
  emailDeliveries: EmailDeliveryRecord[];
  emailProvider: 'resend' | 'sendgrid' | 'brevo' | 'smtp' | 'none';
  adminNotificationEmail: string;
}

export interface SessionInfo {
  id: string;
  deviceLabel: string;
  ipAddress: string;
  createdAt: string;
  expiresAt: string;
  isCurrent: boolean;
}

export interface MarketAssetQuote {
  ticker: AssetTicker;
  name: string;
  network: string;
  priceUsd: number | null;
  change24h: number | null;
  change7d: number | null;
  marketCapUsd: number | null;
  volume24hUsd: number | null;
  high24hUsd: number | null;
  low24hUsd: number | null;
  sparkline7d: number[];
  provider: string;
  updatedAt: string | null;
}

export type TierQualificationMode = 'cumulative_deposits' | 'current_qualifying_balance';
export type DailyRateMode = 'percent_0_02' | 'decimal_0_02';
export type InterestMethod = 'simple' | 'compound';

export interface PlatformSettings {
  tierQualificationMode: TierQualificationMode;
  tier1ThresholdUsd: number;
  tier2ThresholdUsd: number;
  tier3ThresholdUsd: number;
  miningLevel1ThresholdUsd: number;
  miningLevel2ThresholdUsd: number;
  miningLevel3ThresholdUsd: number;
  miningLevel4ThresholdUsd: number;
  miningLevel5ThresholdUsd: number;
  minInvestmentUsd: number;
  maxInvestmentUsd: number;
  minDurationMonths: number;
  maxDurationMonths: number;
  dailyRateMode: DailyRateMode;
  interestMethod: InterestMethod;
  investmentFeePercent: number;
  enforceMiningLevel3ForWithdrawals: boolean;
  humanSupportAvailable: boolean;
  officialContactEmail: string;
  adminNotificationEmail: string;
}

export type TierApprovalStatus = 'pending_review' | 'approved' | 'rejected';

export interface TierApprovalRecord {
  id: string;
  reference: string;
  userId: string;
  userAccountCode: string;
  userEmail?: string;
  userName?: string;
  previousTier: 0 | 1 | 2 | 3;
  requestedTier: 0 | 1 | 2 | 3;
  approvedTier: 0 | 1 | 2 | 3;
  tierReferenceAmountUsd: number;
  status: TierApprovalStatus;
  adminUserId: string | null;
  adminEmail: string | null;
  depositVerificationRefs: string[];
  decisionReason: string | null;
  approvedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TierCardStatus {
  tierNumber: 1 | 2 | 3;
  name: string;
  requiredDepositUsd: number;
  currentQualifyingUsd: number;
  remainingUsd: number;
  progressPercent: number;
  eligible: boolean;
  unlocked: boolean;
  qualified: boolean;
  benefits: string;
}

export interface TierSummary {
  currentTier: 0 | 1 | 2 | 3;
  approvedTier: 0 | 1 | 2 | 3;
  approvedTierDisplay: string;
  approvedTierReferenceAmountUsd: number;
  tierStatusLabel: string;
  eligibleTier: 0 | 1 | 2 | 3;
  currentTierLabel: string;
  qualificationMode: TierQualificationMode;
  qualifyingUsdTotal: number;
  pendingRequestedTier: 0 | 1 | 2 | 3 | null;
  latestApproval: TierApprovalRecord | null;
  approvalHistory: TierApprovalRecord[];
  tiers: TierCardStatus[];
}

export interface MiningLevelStatus {
  level: 1 | 2 | 3 | 4 | 5;
  thresholdUsd: number;
  eligible: boolean;
  active: boolean;
  remainingUsd: number;
  conditions: string;
}

export interface MiningRewardRecord {
  id: string;
  reference: string;
  userId: string;
  userEmail?: string;
  level: number;
  ticker: AssetTicker;
  amountAsset: number;
  amountUsd: number;
  revenueSource: string;
  calculationNote: string;
  txHash: string | null;
  createdAt: string;
}

export interface MiningSummary {
  currentLevel: 0 | 1 | 2 | 3 | 4 | 5;
  eligibleLevel: 0 | 1 | 2 | 3 | 4 | 5;
  eligible: boolean;
  statusLabel: string;
  verifiedQualifyingDepositUsd: number;
  withdrawalEligibilityThresholdLevel: 3;
  withdrawalEligibleByMiningLevel: boolean;
  withdrawalPolicyNote: string;
  genuineRewardsUsdTotal: number;
  levels: MiningLevelStatus[];
  rewardHistory: MiningRewardRecord[];
}

export type InvestmentStatus = 'Pending' | 'Active' | 'Matured' | 'Cancelled';

export interface InvestmentRecord {
  id: string;
  reference: string;
  userId: string;
  userAccountCode?: string;
  userEmail?: string;
  userName?: string;
  ticker: AssetTicker;
  network: string;
  principalUsd: number;
  assetAmount: number;
  entrySpotPriceUsd: number;
  durationMonths: number;
  durationDays: number;
  dailyRateMode: DailyRateMode;
  dailyRateFactor: number;
  interestMethod: InterestMethod;
  feePercent: number;
  estimatedReturnUsd: number;
  estimatedTotalUsd: number;
  realisedEarningsUsd: number;
  status: InvestmentStatus;
  startDate: string;
  maturityDate: string;
  withdrawalTerms: string;
  fundingVerified: boolean;
  supportingSourceNote: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PortfolioSummary {
  verifiedAvailableBalanceUsd: number;
  activeInvestmentPrincipalUsd: number;
  realisedInvestmentEarningsUsd: number;
  estimatedInvestmentOutcomeUsd: number;
  pendingDepositsUsd: number;
  pendingWithdrawalsUsd: number;
  currentAccountTier: string;
}

export interface SupportAttachmentMeta {
  id: string;
  ticketId: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: string;
}

export interface SupportMessage {
  id: string;
  ticketId: string;
  senderRole: 'user' | 'ai_assistant' | 'human_agent';
  senderLabel: string;
  isAiGenerated: boolean;
  content: string;
  createdAt: string;
}

export interface SupportTicket {
  id: string;
  ticketNumber: string;
  userId: string | null;
  userAccountCode: string | null;
  userEmail: string | null;
  userName: string | null;
  customerName?: string | null;
  submittedAccountCode?: string | null;
  subject: string;
  category: string;
  status: 'open' | 'escalated_human' | 'resolved';
  createdAt: string;
  updatedAt: string;
  messages: SupportMessage[];
  attachments?: SupportAttachmentMeta[];
}

export interface AdminUserDossier {
  user: UserAccount;
  realBalances: Record<string, number>;
  realUsdEstimate: number;
  verifiedDepositUsd: number;
  tierSummary: TierSummary;
  depositRequests: DepositRequestRecord[];
  transactions: LedgerTransaction[];
  withdrawals: WithdrawalRecord[];
  investments: InvestmentRecord[];
  supportTickets: SupportTicket[];
  auditLogs: AuditLogEntry[];
  tierApprovals?: TierApprovalRecord[];
  loginHistory?: LoginHistoryEntry[];
  knownDevices?: KnownDeviceRecord[];
  activityNotifications?: AdminActivityNotification[];
  depositAlerts?: AdminDepositNotification[];
}

export interface DashboardPayload {
  user: UserAccount;
  portfolio: PortfolioSummary;
  holdings: AssetHolding[];
  wallets: WalletConfig[];
  depositRequests: DepositRequestRecord[];
  transactions: LedgerTransaction[];
  withdrawals: WithdrawalRecord[];
  tierSummary: TierSummary;
  tierApprovals?: TierApprovalRecord[];
  investments: InvestmentRecord[];
  platformSettings: PlatformSettings;
  notifications: NotificationItem[];
  unreadNotifications: number;
  loginHistory: LoginHistoryEntry[];
  sessions: SessionInfo[];
  humanSupportAvailable: boolean;
}

export type TransactionalEmailType =
  | 'welcome'
  | 'verify_email'
  | 'login_verification'
  | 'password_reset'
  | 'link_verification'
  | 'login_security_alert'
  | 'support_ticket_confirmation'
  | 'admin_email_change'
  | 'admin_registration_alert'
  | 'admin_deposit_alert'
  | 'admin_withdrawal_alert'
  | 'admin_support_ticket'
  | 'admin_security_alert'
  | 'support_reply_notice';

export type EmailVerificationFlowType =
  | 'register'
  | 'login'
  | 'google_login'
  | 'google_register'
  | 'apple_login'
  | 'apple_register';

export interface EmailVerificationChallengeInfo {
  challengeToken: string;
  flowType: EmailVerificationFlowType;
  maskedEmail: string;
  expiresAt: string;
  resendAvailableAt: string;
  attemptsRemaining: number;
  maxAttempts: number;
  emailSent: boolean;
  deliveryStatus: string;
  deliveryError?: string | null;
  providerLabel: string;
  providerMessageId?: string | null;
  providerName?: string | null;
}

export interface EmailDeliveryRecord {
  id: string;
  userId: string | null;
  recipientEmail: string;
  emailType: TransactionalEmailType;
  subject: string;
  status: 'pending' | 'sent' | 'delivered' | 'bounced' | 'retrying' | 'failed' | 'not_configured';
  provider: string;
  providerMessageId: string | null;
  attempts: number;
  maxAttempts: number;
  lastError: string | null;
  nextRetryAt: string | null;
  sentAt: string | null;
  createdAt: string;
}

export interface OAuthLinkChallengeInfo {
  challengeToken: string;
  provider: 'google' | 'apple';
  maskedEmail: string;
  hasPassword: boolean;
  requiresTwoFactor: boolean;
  emailCodeSent: boolean;
  emailDeliveryNote: string;
}

export interface AuthRuntimeOverview {
  googleClientIdConfigured: boolean;
  googleClientSecretConfigured: boolean;
  googleReady: boolean;
  appleClientIdConfigured: boolean;
  appleTeamIdConfigured: boolean;
  appleKeyIdConfigured: boolean;
  applePrivateKeyConfigured: boolean;
  appleDomainAssociationConfigured: boolean;
  emailProvider: 'resend' | 'sendgrid' | 'brevo' | 'smtp' | 'none';
  mailFromConfigured: boolean;
  mailFrom?: string | null;
  emailProviderDiagnostic?: string | null;
  resendWebhookConfigured?: boolean;
  officialContactEmail?: string;
  adminNotificationEmail?: string;
  designatedAdminLoginEmail?: string;
  devOrigin: string;
  sharedOrigin: string;
  googleAuthorizedOrigins: string[];
  googleAuthorizedRedirectUris: string[];
  appleReturnUrls: string[];
  emailDeliveries: EmailDeliveryRecord[];
}
