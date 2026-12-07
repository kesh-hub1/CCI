import React from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  Award,
  CheckCircle2,
  Headphones,
  KeyRound,
  Lock,
  MailCheck,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  UserCheck,
} from 'lucide-react';
import { BitcoinIcon, EthereumIcon, SolanaIcon, XrpIcon } from './CryptoIcons';
import { CryptoBackdrop } from './CryptoBackdrop';

interface IntroductionViewProps {
  onNext: () => void;
  onOpenSupport: (preset?: { tab?: 'ai' | 'ticket'; category?: string }) => void;
}

const SUPPORTED_ASSETS = [
  {
    ticker: 'BTC',
    name: 'Bitcoin',
    network: 'Bitcoin Mainnet',
    summary: 'Primary store-of-value digital asset supported for verified deposits, custody, investments, and withdrawals.',
    Icon: BitcoinIcon,
  },
  {
    ticker: 'ETH',
    name: 'Ethereum',
    network: 'Ethereum Mainnet (ERC-20 Native)',
    summary: 'Smart-contract reserve network supported for verified deposits, portfolio custody, and withdrawals.',
    Icon: EthereumIcon,
  },
  {
    ticker: 'SOL',
    name: 'Solana',
    network: 'Solana Mainnet',
    summary: 'High-throughput layer-1 network supported for verified deposits, investment allocations, and withdrawals.',
    Icon: SolanaIcon,
  },
  {
    ticker: 'XRP',
    name: 'XRP',
    network: 'XRP Ledger Mainnet',
    summary: 'Settlement network asset supported for fast on-ledger deposits, custody, and withdrawals.',
    Icon: XrpIcon,
  },
];

export const IntroductionView: React.FC<IntroductionViewProps> = ({
  onNext,
  onOpenSupport,
}) => {
  return (
    <div className="relative min-h-screen bg-[#070709] text-[#F5F5F7]">
      <CryptoBackdrop intensity="intro" />

      {/* Sticky Top Header */}
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#070709]/85 backdrop-blur-xl">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#D4AF37]/50 bg-[#12100B] font-display text-lg font-bold text-[#F5E1A4]">
              CCI
            </div>
            <div>
              <p className="text-xs font-bold tracking-[0.2em] text-[#D4AF37]">
                CRYPTO CLOUD INVESTMENTS
              </p>
              <p className="text-[11px] text-white/60">Platform Architecture & Operating Rules</p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => onOpenSupport({ tab: 'ai' })}
              className="inline-flex items-center gap-2 rounded-xl border border-[#D4AF37]/40 bg-[#12100B]/90 px-3.5 py-2 text-xs font-semibold text-[#F5E1A4] transition hover:border-[#D4AF37] hover:bg-[#1A160D]"
            >
              <Headphones className="h-4 w-4 text-[#D4AF37]" />
              <span>Customer Care</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Scrollable Introduction */}
      <main className="relative z-10 mx-auto max-w-6xl space-y-10 px-4 py-10 sm:px-6 sm:py-14">
        {/* Hero Overview */}
        <section className="rounded-2xl border border-[#D4AF37]/30 bg-[#0C0D12]/88 p-6 shadow-2xl backdrop-blur-md sm:p-10">
          <div className="max-w-3xl space-y-4">
            <p className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.22em] text-[#D4AF37]">
              <Sparkles className="h-3.5 w-3.5" />
              Official Platform Introduction
            </p>
            <h1 className="font-display text-3xl font-bold leading-tight text-white sm:text-5xl">
              Your Gateway to the World of <span className="cci-gold-text">Digital Assets</span>
            </h1>
            <p className="text-sm leading-relaxed text-white/75 sm:text-base">
              <strong className="text-white">Crypto Cloud Investments (CCI)</strong> is a structured
              cryptocurrency custody, verification, investment planning, and account tier
              platform. Read how accounts, deposits, withdrawals, tiers,
              and 24/7 Customer Care operate below before proceeding to authentication.
            </p>
          </div>
        </section>

        {/* Supported Cryptocurrencies */}
        <section className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#D4AF37]">
                Supported Digital Assets
              </p>
              <h2 className="mt-1 font-display text-2xl font-bold text-white sm:text-3xl">
                Exclusively Four Mainnet Cryptocurrencies
              </h2>
            </div>
            <span className="rounded-lg border border-white/15 bg-black/50 px-3 py-1.5 text-xs text-white/75">
              USDT is <strong className="text-amber-300">not</strong> supported on CCI
            </span>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {SUPPORTED_ASSETS.map(({ ticker, name, network, summary, Icon }) => (
              <div
                key={ticker}
                className="rounded-2xl border border-white/12 bg-[#0C0D12]/90 p-5 backdrop-blur-md transition hover:border-[#D4AF37]/45"
              >
                <div className="flex items-center justify-between">
                  <Icon size={34} />
                  <span className="font-mono text-xs font-bold tracking-wider text-[#F5E1A4]">
                    {ticker}
                  </span>
                </div>
                <h3 className="mt-4 text-lg font-bold text-white">{name}</h3>
                <p className="font-mono text-[11px] text-[#D4AF37]">{network}</p>
                <p className="mt-2 text-xs leading-relaxed text-white/70">{summary}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Account Registration, Security & Account Info */}
        <section className="grid gap-6 lg:grid-cols-2">
          <div className="rounded-2xl border border-white/12 bg-[#0C0D12]/90 p-6 backdrop-blur-md">
            <div className="flex items-center gap-2.5 text-[#D4AF37]">
              <MailCheck className="h-5 w-5" />
              <h2 className="font-display text-2xl font-bold text-white">
                Registration, Email Codes & Account Security
              </h2>
            </div>
            <ul className="mt-4 space-y-3 text-sm leading-relaxed text-white/75">
              <li className="flex items-start gap-2.5">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#D4AF37]" />
                <span>
                  <strong className="text-white">Multiple Verified Access Paths:</strong> Create an
                  account with email and password, or continue with Google or Apple Sign-In.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <KeyRound className="mt-0.5 h-4 w-4 shrink-0 text-[#D4AF37]" />
                <span>
                  <strong className="text-white">Email Verification:</strong> New registrations
                  require a single-use 6-digit verification code sent to your email address.
                  Returning accounts sign in with their existing credentials; authenticator
                  two-factor authentication remains required when enabled.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <Lock className="mt-0.5 h-4 w-4 shrink-0 text-[#D4AF37]" />
                <span>
                  <strong className="text-white">Defense-in-Depth Security:</strong> Optional
                  Authenticator Two-Factor Authentication (TOTP), device/login history tracking,
                  one-click session revocation, and unrecognised sign-in reporting.
                </span>
              </li>
            </ul>
          </div>

          <div className="rounded-2xl border border-white/12 bg-[#0C0D12]/90 p-6 backdrop-blur-md">
            <div className="flex items-center gap-2.5 text-[#D4AF37]">
              <UserCheck className="h-5 w-5" />
              <h2 className="font-display text-2xl font-bold text-white">
                Viewing Your Account Information
              </h2>
            </div>
            <ul className="mt-4 space-y-3 text-sm leading-relaxed text-white/75">
              <li className="flex items-start gap-2.5">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#D4AF37]" />
                <span>
                  <strong className="text-white">Permanent CCI User ID:</strong> Each verified account
                  receives a unique permanent ID (such as <span className="font-mono text-[#F5E1A4]">CCI-100001</span>)
                  displayed in your Dashboard and Profile for attribution and support.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#D4AF37]" />
                <span>
                  <strong className="text-white">Clean $0.00 Starting Balance:</strong> New accounts
                  always start with <span className="font-mono text-white">$0.00</span> verified
                  balance—never inflated or simulated numbers.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#D4AF37]" />
                <span>
                  <strong className="text-white">Full Transparent Ledgers:</strong> Inspect asset
                  balances, deposit confirmation states, transaction references, security
                  notifications, and audit status in real time.
                </span>
              </li>
            </ul>
          </div>
        </section>

        {/* Deposits & Withdrawals */}
        <section className="grid gap-6 md:grid-cols-2">
          <div className="rounded-2xl border border-white/12 bg-[#0C0D12]/90 p-6 backdrop-blur-md">
            <div className="flex items-center gap-2.5 text-[#D4AF37]">
              <ArrowDownLeft className="h-5 w-5" />
              <h2 className="font-display text-2xl font-bold text-white">How Deposits Work</h2>
            </div>
            <p className="mt-3 text-sm leading-relaxed text-white/75">
              Register a deposit intent inside the <strong className="text-white">Deposit Funds</strong>{' '}
              section by selecting BTC, ETH, SOL, or XRP and optionally tagging an intended Account
              Tier. Transfer only on the matching mainnet and submit your transaction
              hash. Deposits credit only once verified on-chain or confirmed through administrator
              attribution—unmatched deposits are held safely for administrator review.
            </p>
          </div>

          <div className="rounded-2xl border border-white/12 bg-[#0C0D12]/90 p-6 backdrop-blur-md">
            <div className="flex items-center gap-2.5 text-[#D4AF37]">
              <ArrowUpRight className="h-5 w-5" />
              <h2 className="font-display text-2xl font-bold text-white">How Withdrawals Work</h2>
            </div>
            <p className="mt-3 text-sm leading-relaxed text-white/75">
              Withdrawals can be requested in BTC, ETH, SOL, or XRP from your verified available
              balance after checking network destination compatibility, applicable network fees, and
              published withdrawal eligibility rules. Approved withdrawals record full transaction
              references and custody broadcast tracking inside Transactions.
            </p>
          </div>
        </section>

        {/* Investments & Account Tiers */}
        <section className="grid gap-6 lg:grid-cols-2">
          <div className="rounded-2xl border border-[#D4AF37]/25 bg-[#0C0D12]/90 p-6 backdrop-blur-md">
            <div className="flex items-center gap-2 text-[#D4AF37]">
              <TrendingUp className="h-5 w-5" />
              <h3 className="font-display text-2xl font-bold text-white">Investment Plans</h3>
            </div>
            <p className="mt-3 text-sm leading-relaxed text-white/75">
              Configure digital asset plans in BTC, ETH, SOL, or XRP with principal from{' '}
              <strong className="text-white">$1,500 to $20,000</strong> across{' '}
              <strong className="text-white">1 to 6 months</strong>. Projected estimates are
              calculated transparently from your verified principal using platform formula settings
              (0.05% daily configured rate) and remain illustrative only.
            </p>
          </div>

          <div className="rounded-2xl border border-[#D4AF37]/25 bg-[#0C0D12]/90 p-6 backdrop-blur-md">
            <div className="flex items-center gap-2 text-[#D4AF37]">
              <Award className="h-5 w-5" />
              <h3 className="font-display text-2xl font-bold text-white">Account Tiers</h3>
            </div>
            <div className="mt-3 space-y-2 text-sm text-white/75">
              <p>Published qualifying thresholds reviewed and unlocked by an authorised administrator:</p>
              <div className="space-y-1.5 rounded-xl border border-white/10 bg-black/40 p-3 font-mono text-xs">
                <div className="flex justify-between">
                  <span className="text-white/70">Tier 1 Reference</span>
                  <span className="text-[#F5E1A4]">$5,000 USD</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-white/70">Tier 2 Reference</span>
                  <span className="text-[#F5E1A4]">$30,000 USD</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-white/70">Tier 3 Reference</span>
                  <span className="text-[#F5E1A4]">$50,000 USD</span>
                </div>
              </div>
              <p className="text-xs text-white/60">
                Tier status is separate from your spendable available balance.
              </p>
            </div>
          </div>
        </section>

        {/* Customer Care + Important Risk Disclosure */}
        <section className="grid gap-6 lg:grid-cols-2">
          <div className="rounded-2xl border border-white/12 bg-[#0C0D12]/90 p-6 backdrop-blur-md">
            <div className="flex items-center gap-2.5 text-[#D4AF37]">
              <Headphones className="h-5 w-5" />
              <h2 className="font-display text-2xl font-bold text-white">
                24/7 Customer Care — Two Dedicated Channels
              </h2>
            </div>
            <p className="mt-3 text-sm leading-relaxed text-white/75">
              Need help with verification codes, account recovery, deposits, or navigation? CCI
              Customer Care offers two focused options:
            </p>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-white/10 bg-black/45 p-3.5">
                <p className="text-xs font-bold uppercase tracking-wider text-[#F5E1A4]">
                  Option A · AI Customer Support
                </p>
                <p className="mt-1 text-xs leading-relaxed text-white/70">
                  Instant guidance grounded strictly in CCI features and published platform rules.
                </p>
              </div>
              <div className="rounded-xl border border-white/10 bg-black/45 p-3.5">
                <p className="text-xs font-bold uppercase tracking-wider text-[#F5E1A4]">
                  Option B · Submit a Support Ticket
                </p>
                <p className="mt-1 text-xs leading-relaxed text-white/70">
                  Creates a tracked Ticket Reference and emails our human desk at{' '}
                  <span className="font-mono text-white">cryptocloudinvestment18@gmail.com</span>.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onOpenSupport({ tab: 'ai' })}
              className="mt-4 inline-flex items-center gap-2 text-xs font-semibold text-[#F5E1A4] underline decoration-[#D4AF37]/60 underline-offset-4 hover:text-[#D4AF37]"
            >
              Open Customer Care Now
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="rounded-2xl border border-amber-500/35 bg-[#151008]/90 p-6 backdrop-blur-md">
            <div className="flex items-center gap-2.5 text-amber-300">
              <AlertTriangle className="h-5 w-5 shrink-0" />
              <h2 className="font-display text-2xl font-bold text-white">
                Important Risk & Return Disclosure
              </h2>
            </div>
            <div className="mt-3 space-y-2.5 text-sm leading-relaxed text-amber-100/85">
              <p>
                <strong>Investment returns are NOT guaranteed.</strong> All digital asset valuations
                and projected investment calculations on CCI are
                illustrative or informational only.
              </p>
              <p>
                Cryptocurrency prices fluctuate rapidly and carry risk of partial or total capital
                loss. Never deposit funds you cannot afford to risk, and never share passwords,
                verification codes, 2FA tokens, or private keys with anyone.
              </p>
            </div>
          </div>
        </section>

        {/* Final Manual NEXT Action */}
        <section className="rounded-2xl border border-[#D4AF37]/45 bg-gradient-to-br from-[#13110B]/95 to-[#0A0B0F]/95 p-6 text-center shadow-2xl backdrop-blur-md sm:p-10">
          <div className="mx-auto max-w-xl space-y-4">
            <div className="mx-auto inline-flex items-center gap-2 rounded-lg border border-[#D4AF37]/30 bg-black/40 px-3 py-1.5 text-xs font-semibold text-[#F5E1A4]">
              <ShieldCheck className="h-4 w-4 text-[#D4AF37]" />
              <span>Ready to Access Crypto Cloud Investments</span>
            </div>
            <h2 className="font-display text-2xl font-bold text-white sm:text-3xl">
              Proceed to Secure Authentication
            </h2>
            <p className="text-sm text-white/70">
              Tap <strong className="text-white">NEXT</strong> when you are ready to sign in, register
              a new account, or continue with Google or Apple.
            </p>
            <div className="pt-2">
              <button
                type="button"
                onClick={onNext}
                className="inline-flex w-full items-center justify-center gap-2.5 rounded-xl bg-gradient-to-r from-[#D4AF37] via-[#F0D37A] to-[#C89B2B] px-8 py-4 text-sm font-bold uppercase tracking-[0.18em] text-[#070709] shadow-[0_0_32px_rgba(212,175,55,0.35)] transition hover:brightness-105 active:scale-[0.99] sm:w-auto sm:min-w-[240px]"
              >
                <span>NEXT</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
};
