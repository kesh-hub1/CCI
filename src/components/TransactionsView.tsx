import React, { useMemo, useState } from 'react';
import type { LedgerTransaction, TierApprovalRecord } from '../../shared/types';
import { CryptoAssetIcon } from './CryptoIcons';

interface TransactionsViewProps {
  transactions: LedgerTransaction[];
  tierApprovals?: TierApprovalRecord[];
  onGoDeposit?: () => void;
}

type TxFilter = 'all' | 'deposit' | 'withdrawal' | 'investment' | 'tier';

export function TransactionsView({
  transactions,
  tierApprovals = [],
  onGoDeposit,
}: TransactionsViewProps) {
  const [filter, setFilter] = useState<TxFilter>('all');
  const [search, setSearch] = useState('');

  const filtered = useMemo(() => {
    if (filter === 'tier') return [];
    const q = search.trim().toLowerCase();
    return transactions.filter((tx) => {
      if (filter === 'deposit' && tx.txType !== 'deposit') return false;
      if (filter === 'withdrawal' && tx.txType !== 'withdrawal') return false;
      if (
        filter === 'investment' &&
        tx.txType !== 'investment_allocation' &&
        tx.txType !== 'investment_release' &&
        tx.txType !== 'investment_earning'
      ) {
        return false;
      }
      if (!q) return true;
      return (
        tx.reference.toLowerCase().includes(q) ||
        tx.ticker.toLowerCase().includes(q) ||
        tx.description.toLowerCase().includes(q) ||
        (tx.txHash || '').toLowerCase().includes(q)
      );
    });
  }, [transactions, filter, search]);

  const filteredTierApprovals = useMemo(() => {
    if (filter !== 'all' && filter !== 'tier') return [];
    const q = search.trim().toLowerCase();
    return tierApprovals.filter((a) => {
      if (!q) return true;
      return (
        a.reference.toLowerCase().includes(q) ||
        `tier ${a.approvedTier}`.includes(q) ||
        `tier ${a.requestedTier}`.includes(q) ||
        (a.decisionReason || '').toLowerCase().includes(q) ||
        a.depositVerificationRefs.some((r) => r.toLowerCase().includes(q))
      );
    });
  }, [tierApprovals, filter, search]);

  const formatTypeLabel = (tx: LedgerTransaction): string => {
    switch (tx.txType) {
      case 'deposit':
        return 'Blockchain Deposit';
      case 'withdrawal':
        return 'Withdrawal Request';
      case 'internal_transfer_in':
        return 'Internal Transfer In';
      case 'internal_transfer_out':
        return 'Internal Transfer Out';
      case 'investment_allocation':
        return 'Investment Allocation';
      case 'investment_release':
        return 'Investment Settlement';
      case 'investment_earning':
        return 'Realised Investment Earning';
      case 'mining_reward':
        return 'Verified Mining Reward';
      default:
        return tx.txType;
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-white/10 pb-5">
        <div>
          <h2 className="font-display text-2xl sm:text-3xl font-bold text-white">
            Verified Transaction History &amp; Activity Ledger
          </h2>
          <p className="text-xs sm:text-sm text-[#9CA3AF] mt-1">
            Immutable audit record of verified deposits, withdrawals, investment allocations, and
            non-spendable account tier approvals.
          </p>
        </div>

        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search reference, asset, tier, or tx hash..."
          aria-label="Search transactions"
          className="min-h-[42px] w-full md:w-72 px-3.5 rounded-lg border border-white/15 bg-[#0A0B0F] text-xs text-white placeholder:text-[#6B7280] focus-visible:outline-2 focus-visible:outline-[#D4AF37]"
        />
      </div>

      {/* Filter Tabs */}
      <div className="flex flex-wrap items-center gap-1.5 p-1 rounded-xl bg-[#101116] border border-white/10 w-fit">
        {(
          [
            ['all', 'All Records'],
            ['deposit', 'Deposits'],
            ['withdrawal', 'Withdrawals'],
            ['investment', 'Investments'],
            ['tier', `Tier Approvals (${tierApprovals.length})`],
          ] as Array<[TxFilter, string]>
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setFilter(key)}
            className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
              filter === key
                ? 'bg-[#D4AF37] text-[#070709]'
                : 'text-[#C7CDD8] hover:text-white'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {filter !== 'tier' &&
        (filtered.length === 0 ? (
          filter !== 'all' || filteredTierApprovals.length === 0 ? (
            <div className="rounded-xl border border-white/10 bg-[#101116] p-10 text-center space-y-3">
              <p className="text-base font-semibold text-white">No ledger transactions found</p>
              <p className="text-xs text-[#9CA3AF] max-w-md mx-auto">
                Verified deposits, withdrawals, investments, and account tier approvals appear here
                with full reference IDs.
              </p>
              {onGoDeposit && (
                <button
                  type="button"
                  onClick={onGoDeposit}
                  className="mt-2 min-h-[42px] px-5 py-2 rounded-lg bg-[#D4AF37] text-[#070709] text-xs font-bold hover:bg-[#E5C65C]"
                >
                  Open Deposit Wallets
                </button>
              )}
            </div>
          ) : null
        ) : (
          <div className="rounded-xl border border-white/10 bg-[#101116] overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-white/10 text-[#9CA3AF] bg-[#0B0C10]">
                  <th className="py-3.5 px-4 font-semibold">Date &amp; Time</th>
                  <th className="py-3.5 px-4 font-semibold">Asset</th>
                  <th className="py-3.5 px-4 font-semibold">Transaction Type</th>
                  <th className="py-3.5 px-4 font-semibold text-right">Amount</th>
                  <th className="py-3.5 px-4 font-semibold text-right">Fee</th>
                  <th className="py-3.5 px-4 font-semibold">Reference / Hash</th>
                  <th className="py-3.5 px-4 font-semibold">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10">
                {filtered.map((tx) => (
                  <tr key={tx.id} className="hover:bg-white/[0.02] transition-colors">
                    <td className="py-3.5 px-4 text-[#D1D5DB] whitespace-nowrap font-mono">
                      {new Date(tx.createdAt).toLocaleString()}
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <div className="flex items-center gap-2.5">
                        <CryptoAssetIcon ticker={tx.ticker} size={24} />
                        <div>
                          <span className="font-semibold text-white block">{tx.ticker}</span>
                          <span className="text-[11px] text-[#9CA3AF]">{tx.network || 'CCI'}</span>
                        </div>
                      </div>
                    </td>
                    <td className="py-3.5 px-4">
                      <span className="font-medium text-white block">{formatTypeLabel(tx)}</span>
                      <span className="text-[11px] text-emerald-400">Verified Real Ledger</span>
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono font-semibold text-white tabular-nums whitespace-nowrap">
                      {tx.amount} {tx.ticker}
                      {tx.usdValueAtTx > 0 && (
                        <span className="block text-[11px] text-[#9CA3AF]">
                          ${tx.usdValueAtTx.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                        </span>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono text-[#9CA3AF] tabular-nums whitespace-nowrap">
                      {tx.fee > 0 ? `${tx.fee} ${tx.ticker}` : '0'}
                    </td>
                    <td className="py-3.5 px-4 max-w-[230px]">
                      <span className="font-mono text-[#F5E1A4] block truncate">{tx.reference}</span>
                      {tx.txHash ? (
                        <span className="font-mono text-[11px] text-[#9CA3AF] block truncate">
                          Hash: {tx.txHash}
                        </span>
                      ) : (
                        <span className="text-[11px] text-[#6B7280] block truncate">
                          {tx.description}
                        </span>
                      )}
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <span
                        className={`font-semibold ${
                          tx.status === 'confirmed' || tx.status === 'completed'
                            ? 'text-emerald-400'
                            : tx.status === 'rejected'
                              ? 'text-rose-400'
                              : 'text-[#F5E1A4]'
                        }`}
                      >
                        {tx.status.charAt(0).toUpperCase() + tx.status.slice(1)}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}

      {(filter === 'tier' || (filter === 'all' && filteredTierApprovals.length > 0)) && (
        <div className="space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <h3 className="text-base font-semibold text-white">
              Account Tier Approval &amp; Review Activity
            </h3>
            <span className="text-[11px] text-[#D4AF37]">
              Tier Reference Amounts reflect account tier level only — never added to spendable Available Balance
            </span>
          </div>

          {filteredTierApprovals.length === 0 ? (
            <div className="rounded-xl border border-white/10 bg-[#101116] p-8 text-center text-xs text-[#9CA3AF]">
              No tier approval requests or administrator tier decisions recorded yet.
            </div>
          ) : (
            <div className="rounded-xl border border-[#D4AF37]/25 bg-[#101116] overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-white/10 text-[#9CA3AF] bg-[#0B0C10]">
                    <th className="py-3.5 px-4 font-semibold">Timestamp</th>
                    <th className="py-3.5 px-4 font-semibold">Tier Change</th>
                    <th className="py-3.5 px-4 font-semibold text-right">
                      Tier Reference Amount
                    </th>
                    <th className="py-3.5 px-4 font-semibold">Reference &amp; Deposit Refs</th>
                    <th className="py-3.5 px-4 font-semibold">Reviewer &amp; Notes</th>
                    <th className="py-3.5 px-4 font-semibold">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/10">
                  {filteredTierApprovals.map((a) => (
                    <tr key={a.id} className="hover:bg-white/[0.02]">
                      <td className="py-3.5 px-4 text-[#D1D5DB] whitespace-nowrap font-mono">
                        {new Date(a.approvedAt || a.updatedAt || a.createdAt).toLocaleString()}
                      </td>
                      <td className="py-3.5 px-4">
                        <span className="font-semibold text-white block">
                          {a.status === 'approved'
                            ? a.approvedTier > 0
                              ? `Tier ${a.approvedTier} — APPROVED`
                              : 'Standard (Tier 0)'
                            : `Tier ${a.requestedTier} Request`}
                        </span>
                        <span className="text-[11px] text-[#9CA3AF]">
                          Previous: Tier {a.previousTier} · Non-Financial Tier Record
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                        <span className="font-semibold text-[#F5E1A4] block">
                          ${a.tierReferenceAmountUsd.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                        </span>
                        <span className="text-[10px] text-[#9CA3AF]">
                          Reference Only (Not Spendable)
                        </span>
                      </td>
                      <td className="py-3.5 px-4 max-w-[230px]">
                        <span className="font-mono text-[#F5E1A4] block truncate">
                          {a.reference}
                        </span>
                        <span className="text-[11px] text-[#9CA3AF] block truncate">
                          {a.depositVerificationRefs.length > 0
                            ? `Deposits: ${a.depositVerificationRefs.join(', ')}`
                            : 'Admin audit verification'}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 max-w-[240px]">
                        <span className="text-white block truncate">
                          {a.adminEmail ? `Admin: ${a.adminEmail}` : 'Awaiting Administrator'}
                        </span>
                        {a.decisionReason && (
                          <span className="text-[11px] text-[#9CA3AF] block truncate">
                            {a.decisionReason}
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <span
                          className={`font-semibold ${
                            a.status === 'approved'
                              ? 'text-emerald-400'
                              : a.status === 'rejected'
                                ? 'text-rose-400'
                                : 'text-amber-300'
                          }`}
                        >
                          {a.status === 'approved'
                            ? 'Approved (Unlocked)'
                            : a.status === 'rejected'
                              ? 'Rejected'
                              : 'Pending Review'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
