import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Award,
  BellRing,
  Briefcase,
  Check,
  CheckCircle2,
  Copy,
  Download,
  FlaskConical,
  Headphones,
  History,
  KeyRound,
  Laptop,
  Mail,
  PlusCircle,
  RefreshCw,
  Search,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Tablet,
  UserCheck,
  UserPlus,
  UserX,
  Wallet,
  X,
} from 'lucide-react';
import type {
  AdminActivityOverview,
  AdminDemoTransaction,
  AdminDepositNotification,
  AdminUserDirectoryRow,
  AdminUserDossier,
  AssetTicker,
  AuditLogEntry,
  AuthRuntimeOverview,
  DepositRequestRecord,
  InvestmentRecord,
  LedgerTransaction,
  PlatformSettings,
  SupportTicket,
  TierApprovalRecord,
  WalletConfig,
  WithdrawalRecord,
} from '../../shared/types';
import { CryptoAssetIcon } from './CryptoIcons';

interface AdminOverviewData {
  users: AdminUserDirectoryRow[];
  transactions: LedgerTransaction[];
  withdrawals: WithdrawalRecord[];
  investments: InvestmentRecord[];
  depositRequests: DepositRequestRecord[];
  tierApprovals?: TierApprovalRecord[];
  adminDepositNotifications: AdminDepositNotification[];
  supportTickets: SupportTicket[];
  wallets: WalletConfig[];
  platformSettings: PlatformSettings;
  auditLogs: AuditLogEntry[];
  authOverview?: AuthRuntimeOverview;
}

interface AdminDemoStateData {
  label: 'ADMIN DEMO FUNDS — SIMULATED — NO REAL VALUE';
  demoUsdBalance: number;
  updatedAt: string;
  transactions: AdminDemoTransaction[];
}

interface AdminConsoleViewProps {
  token: string;
  onRefreshDashboard: () => Promise<void>;
  refreshSignal?: number;
}

type AdminTab =
  | 'users'
  | 'activity_security'
  | 'deposit_alerts'
  | 'support_desk'
  | 'investments'
  | 'settings'
  | 'withdrawals'
  | 'wallets'
  | 'audit'
  | 'demo';

export function AdminConsoleView({
  token,
  onRefreshDashboard,
  refreshSignal = 0,
}: AdminConsoleViewProps) {
  const [tab, setTab] = useState<AdminTab>('users');
  const [data, setData] = useState<AdminOverviewData | null>(null);
  const [activityOverview, setActivityOverview] = useState<AdminActivityOverview | null>(null);
  const [activitySearch, setActivitySearch] = useState('');
  const [markAlertsBusy, setMarkAlertsBusy] = useState(false);
  const [demoState, setDemoState] = useState<AdminDemoStateData | null>(null);
  const [loading, setLoading] = useState(true);
  const [userSearch, setUserSearch] = useState('');
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  // Investment status management state
  const [invEarnings, setInvEarnings] = useState<Record<string, string>>({});
  const [invSourceNotes, setInvSourceNotes] = useState<Record<string, string>>({});
  const [invBusyId, setInvBusyId] = useState<string | null>(null);

  // Platform Settings draft state
  const [settingsDraft, setSettingsDraft] = useState<PlatformSettings | null>(null);
  const [settingsBusy, setSettingsBusy] = useState(false);

  // Withdrawal review optional tx hash
  const [reviewTxHashes, setReviewTxHashes] = useState<Record<string, string>>({});

  // Add/Update Wallet Config
  const [newTicker, setNewTicker] = useState('');
  const [newName, setNewName] = useState('');
  const [newNetwork, setNewNetwork] = useState('');
  const [newAddress, setNewAddress] = useState('');
  const [newMinConf, setNewMinConf] = useState('6');
  const [newFee, setNewFee] = useState('0.001');
  const [newStatus, setNewStatus] = useState<'active' | 'testing' | 'disabled'>('testing');

  // Isolated Admin Demo Sandbox form
  const [demoCategory, setDemoCategory] = useState<
    'demo_deposit' | 'demo_investment' | 'demo_external_transfer'
  >('demo_investment');
  const [demoTicker, setDemoTicker] = useState<AssetTicker>('BTC');
  const [demoAmountUsd, setDemoAmountUsd] = useState('5000');
  const [demoDurationMonths, setDemoDurationMonths] = useState('3');
  const [demoDestAddress, setDemoDestAddress] = useState('');
  const [demoBusy, setDemoBusy] = useState(false);

  // User Account Management Dossier State
  const [dossierLookup, setDossierLookup] = useState('');
  const [selectedDossier, setSelectedDossier] = useState<AdminUserDossier | null>(null);
  const [dossierBusy, setDossierBusy] = useState(false);
  const [tierReason, setTierReason] = useState('');
  const [tierCorrection, setTierCorrection] = useState(false);
  const [tierEvidenceRef, setTierEvidenceRef] = useState('');
  const [adjTicker, setAdjTicker] = useState<AssetTicker>('BTC');
  const [adjDelta, setAdjDelta] = useState('');
  const [adjReason, setAdjReason] = useState('');
  const [adjEvidence, setAdjEvidence] = useState('');
  const [statusReason, setStatusReason] = useState('');
  const [statusBusy, setStatusBusy] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);

  // Deposit Alerts & Attribution State
  const [scanBusy, setScanBusy] = useState(false);
  const [creditTargetById, setCreditTargetById] = useState<Record<string, string>>({});
  const [creditReasonById, setCreditReasonById] = useState<Record<string, string>>({});
  const [depositBusyId, setDepositBusyId] = useState<string | null>(null);

  // Customer Care Desk State
  const [supportReplies, setSupportReplies] = useState<Record<string, string>>({});
  const [supportStatusById, setSupportStatusById] = useState<Record<string, string>>({});
  const [supportBusyId, setSupportBusyId] = useState<string | null>(null);

  // Auth, OAuth & Email Diagnostics State
  const [retryingEmailId, setRetryingEmailId] = useState<string | null>(null);
  const [syncingEmailId, setSyncingEmailId] = useState<string | null>(null);
  const [copiedAuthUri, setCopiedAuthUri] = useState<string | null>(null);
  const [mailVerifyBusy, setMailVerifyBusy] = useState(false);
  const [mailRetryPendingBusy, setMailRetryPendingBusy] = useState(false);

  // Verified Admin Login Email Change State
  const [newAdminEmail, setNewAdminEmail] = useState('');
  const [adminChangePassword, setAdminChangePassword] = useState('');
  const [adminChangeTotp, setAdminChangeTotp] = useState('');
  const [adminChangeRequestId, setAdminChangeRequestId] = useState<string | null>(null);
  const [adminChangeCode, setAdminChangeCode] = useState('');
  const [syncContactOnEmailChange, setSyncContactOnEmailChange] = useState(true);
  const [adminEmailChangeBusy, setAdminEmailChangeBusy] = useState(false);
  const [adminEmailNotice, setAdminEmailNotice] = useState<{ ok: boolean; text: string } | null>(null);

  const loadActivityOverview = useCallback(
    async (searchQuery = activitySearch) => {
      const qs = searchQuery.trim()
        ? `?search=${encodeURIComponent(searchQuery.trim())}`
        : '';
      const res = await fetch(`/api/admin/activity-overview${qs}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const json = (await res.json()) as { overview?: AdminActivityOverview };
        if (json.overview) {
          setActivityOverview(json.overview);
        }
      }
    },
    [token, activitySearch],
  );

  const loadAdminData = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      setSyncing(true);
      try {
        const qs = activitySearch.trim()
          ? `?search=${encodeURIComponent(activitySearch.trim())}`
          : '';
        const [overviewRes, demoRes, activityRes] = await Promise.all([
          fetch('/api/admin/overview', { headers: { Authorization: `Bearer ${token}` } }),
          fetch('/api/admin/demo', { headers: { Authorization: `Bearer ${token}` } }),
          fetch(`/api/admin/activity-overview${qs}`, {
            headers: { Authorization: `Bearer ${token}` },
          }),
        ]);
        if (overviewRes.ok) {
          const json = (await overviewRes.json()) as AdminOverviewData;
          setData(json);
          setSettingsDraft((prev) => prev || json.platformSettings);
        }
        if (demoRes.ok) {
          const demoJson = (await demoRes.json()) as AdminDemoStateData;
          setDemoState(demoJson);
        }
        if (activityRes.ok) {
          const actJson = (await activityRes.json()) as { overview?: AdminActivityOverview };
          if (actJson.overview) {
            setActivityOverview(actJson.overview);
          }
        }
        setLastSyncedAt(new Date().toISOString());
      } finally {
        setLoading(false);
        setSyncing(false);
      }
    },
    [token, activitySearch],
  );

  const loadUserDossier = useCallback(
    async (identifier: string, silent = false) => {
      const clean = identifier.trim();
      if (!clean) return;
      if (!silent) {
        setDossierBusy(true);
        setFeedback(null);
      }
      try {
        const res = await fetch(`/api/admin/users/${encodeURIComponent(clean)}/dossier`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const json = (await res.json()) as { dossier?: AdminUserDossier; error?: string };
        if (!res.ok || !json.dossier) {
          if (!silent) {
            setFeedback({ ok: false, text: json.error || 'User dossier not found.' });
          }
          return;
        }
        setSelectedDossier(json.dossier);
        setDossierLookup(json.dossier.user.accountCode);
      } finally {
        if (!silent) setDossierBusy(false);
      }
    },
    [token],
  );

  useEffect(() => {
    void loadAdminData(Boolean(data));
    if (selectedDossier?.user.accountCode) {
      void loadUserDossier(selectedDossier.user.accountCode, true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadAdminData, refreshSignal]);

  // Central DB background sync so cross-device registrations, logins, deposits, and withdrawals always appear even if SSE drops
  useEffect(() => {
    const id = window.setInterval(() => {
      void loadAdminData(true);
      if (selectedDossier?.user.accountCode) {
        void loadUserDossier(selectedDossier.user.accountCode, true);
      }
    }, 15000);
    return () => window.clearInterval(id);
  }, [loadAdminData, loadUserDossier, selectedDossier?.user.accountCode]);

  const handleMarkActivityAlertsRead = async () => {
    setMarkAlertsBusy(true);
    try {
      const res = await fetch('/api/admin/activity-notifications/read', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({}),
      });
      if (res.ok) {
        await loadActivityOverview();
        setFeedback({ ok: true, text: 'All activity & security alerts marked as read.' });
      }
    } finally {
      setMarkAlertsBusy(false);
    }
  };

  const filteredUsers = useMemo(() => {
    if (!data) return [];
    const q = userSearch.trim().toLowerCase();
    if (!q) return data.users;
    return data.users.filter(
      (u) =>
        u.email.toLowerCase().includes(q) ||
        u.fullName.toLowerCase().includes(q) ||
        u.accountCode.toLowerCase().includes(q),
    );
  }, [data, userSearch]);

  const unreadDepositAlertCount = useMemo(() => {
    if (!data) return 0;
    return data.adminDepositNotifications.filter((n) => !n.isRead).length;
  }, [data]);

  const openTicketCount = useMemo(() => {
    if (!data) return 0;
    return data.supportTickets.filter((t) => t.status !== 'resolved').length;
  }, [data]);

  const pendingTierRequests = useMemo(() => {
    if (!data?.tierApprovals) return [];
    return data.tierApprovals.filter((t) => t.status === 'pending_review');
  }, [data]);

  const handleManualSync = async () => {
    await Promise.all([
      loadAdminData(true),
      selectedDossier ? loadUserDossier(selectedDossier.user.accountCode, true) : Promise.resolve(),
    ]);
  };

  const handleSetUserTier = async (tier: 0 | 1 | 2 | 3) => {
    if (!selectedDossier) return;
    setDossierBusy(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/admin/users/${selectedDossier.user.id}/tier`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          tier,
          reason:
            tierReason.trim() ||
            `Administrator verified Tier ${tier} deposit qualification for ${selectedDossier.user.accountCode}`,
          isCorrection: tierCorrection,
          evidenceReference: tierEvidenceRef.trim() || undefined,
        }),
      });
      const json = (await res.json()) as { reference?: string; error?: string };
      if (!res.ok) {
        setFeedback({ ok: false, text: json.error || 'Could not update Account Tier.' });
        return;
      }
      setFeedback({
        ok: true,
        text: `Updated ${selectedDossier.user.accountCode} to Tier ${tier} (Ref: ${json.reference}).`,
      });
      setTierReason('');
      setTierEvidenceRef('');
      await Promise.all([
        loadUserDossier(selectedDossier.user.accountCode),
        loadAdminData(),
        onRefreshDashboard(),
      ]);
    } finally {
      setDossierBusy(false);
    }
  };

  const handleReviewTierRequest = async (
    request: TierApprovalRecord,
    decision: 'approve' | 'reject',
  ) => {
    setDossierBusy(true);
    setFeedback(null);
    try {
      const defaultReason =
        decision === 'approve'
          ? `Administrator verified Tier ${request.requestedTier} requirements for ${request.userAccountCode}`
          : `Administrator declined Tier ${request.requestedTier} qualification request for ${request.userAccountCode}`;
      const res = await fetch(`/api/admin/tier-requests/${request.id}/review`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          decision,
          reason: tierReason.trim() || defaultReason,
          isCorrection: tierCorrection,
          evidenceReference: tierEvidenceRef.trim() || undefined,
        }),
      });
      const json = (await res.json()) as {
        reference?: string;
        approvedTier?: number;
        tierReferenceAmountUsd?: number;
        error?: string;
      };
      if (!res.ok) {
        setFeedback({ ok: false, text: json.error || 'Could not process tier request.' });
        return;
      }
      setFeedback({
        ok: true,
        text:
          decision === 'approve'
            ? `Approved Tier ${json.approvedTier} for ${request.userAccountCode} (Ref: ${json.reference}, Tier Reference Amount: $${Number(json.tierReferenceAmountUsd || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })} — dashboard synced live).`
            : `Rejected Tier ${request.requestedTier} request for ${request.userAccountCode} (Ref: ${json.reference}).`,
      });
      setTierReason('');
      setTierEvidenceRef('');
      await Promise.all([
        selectedDossier ? loadUserDossier(selectedDossier.user.accountCode) : Promise.resolve(),
        loadAdminData(),
        onRefreshDashboard(),
      ]);
    } finally {
      setDossierBusy(false);
    }
  };

  const handleToggleAccountStatus = async (nextStatus: 'active' | 'suspended') => {
    if (!selectedDossier) return;
    const reason = statusReason.trim();
    if (reason.length < 6) {
      setFeedback({
        ok: false,
        text: 'Please provide a clear administrative reason (at least 6 characters) before changing account status.',
      });
      return;
    }
    setStatusBusy(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/admin/users/${selectedDossier.user.id}/status`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ status: nextStatus, reason }),
      });
      const json = (await res.json()) as { reference?: string; error?: string };
      if (!res.ok) {
        setFeedback({ ok: false, text: json.error || 'Could not update account status.' });
        return;
      }
      setStatusReason('');
      setFeedback({
        ok: true,
        text:
          nextStatus === 'suspended'
            ? `Account ${selectedDossier.user.accountCode} has been SUSPENDED and active sessions revoked (Ref: ${json.reference}).`
            : `Account ${selectedDossier.user.accountCode} has been REACTIVATED (Ref: ${json.reference}).`,
      });
      await Promise.all([
        loadUserDossier(selectedDossier.user.accountCode),
        loadAdminData(true),
        onRefreshDashboard(),
      ]);
    } finally {
      setStatusBusy(false);
    }
  };

  const handleAuditedAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedDossier) return;
    setDossierBusy(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/admin/users/${selectedDossier.user.id}/adjustment`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          ticker: adjTicker,
          deltaAmount: Number(adjDelta),
          reason: adjReason.trim(),
          evidenceReference: adjEvidence.trim(),
        }),
      });
      const json = (await res.json()) as { reference?: string; error?: string };
      if (!res.ok) {
        setFeedback({ ok: false, text: json.error || 'Audited adjustment failed.' });
        return;
      }
      setFeedback({
        ok: true,
        text: `Audited adjustment recorded for ${selectedDossier.user.accountCode} (Ref: ${json.reference}).`,
      });
      setAdjDelta('');
      setAdjReason('');
      setAdjEvidence('');
      await Promise.all([
        loadUserDossier(selectedDossier.user.accountCode),
        loadAdminData(),
        onRefreshDashboard(),
      ]);
    } finally {
      setDossierBusy(false);
    }
  };

  const handleScanVaults = async () => {
    setScanBusy(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/deposits/scan', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = (await res.json()) as {
        newlyDetected?: number;
        updatedCount?: number;
        error?: string;
      };
      if (!res.ok) {
        setFeedback({ ok: false, text: json.error || 'Vault scan failed.' });
        return;
      }
      setFeedback({
        ok: true,
        text: `Blockchain scan complete: ${json.newlyDetected ?? 0} newly detected inbound transfers, ${json.updatedCount ?? 0} confirmation updates.`,
      });
      await loadAdminData();
    } finally {
      setScanBusy(false);
    }
  };

  const handleMarkDepositAlertsRead = async () => {
    await fetch('/api/admin/notifications/read-all', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    await loadAdminData();
  };

  const handleAdminCreditDeposit = async (dep: DepositRequestRecord) => {
    setDepositBusyId(dep.id);
    setFeedback(null);
    try {
      const res = await fetch(`/api/admin/deposits/${dep.id}/credit`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          targetUserIdentifier:
            creditTargetById[dep.id]?.trim() || dep.userAccountCode || dep.userId || '',
          reason: creditReasonById[dep.id]?.trim() || undefined,
        }),
      });
      const json = (await res.json()) as {
        reference?: string;
        accountCode?: string;
        error?: string;
      };
      if (!res.ok) {
        setFeedback({ ok: false, text: json.error || 'Could not credit deposit.' });
        return;
      }
      setFeedback({
        ok: true,
        text: `Deposit ${json.reference} verified on-chain and credited to ${json.accountCode}.`,
      });
      await Promise.all([
        loadAdminData(true),
        selectedDossier ? loadUserDossier(selectedDossier.user.accountCode, true) : Promise.resolve(),
        onRefreshDashboard(),
      ]);
    } finally {
      setDepositBusyId(null);
    }
  };

  const handleAdminRejectDeposit = async (dep: DepositRequestRecord) => {
    const reason =
      creditReasonById[dep.id]?.trim() || 'Flagged for deposit investigation by administrator.';
    setDepositBusyId(dep.id);
    setFeedback(null);
    try {
      const res = await fetch(`/api/admin/deposits/${dep.id}/reject`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ reason }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setFeedback({ ok: false, text: json.error || 'Could not flag deposit.' });
        return;
      }
      setFeedback({ ok: true, text: `Deposit ${dep.reference} marked for investigation.` });
      await Promise.all([
        loadAdminData(true),
        selectedDossier ? loadUserDossier(selectedDossier.user.accountCode, true) : Promise.resolve(),
      ]);
    } finally {
      setDepositBusyId(null);
    }
  };

  const handleToggleHumanSupport = async () => {
    if (!data) return;
    const nextVal = !data.platformSettings.humanSupportAvailable;
    const res = await fetch('/api/admin/support/availability', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ humanSupportAvailable: nextVal }),
    });
    if (res.ok) {
      setFeedback({
        ok: true,
        text: `Human Support Agent availability set to ${nextVal ? 'ONLINE' : 'OFFLINE'}.`,
      });
      await Promise.all([loadAdminData(), onRefreshDashboard()]);
    }
  };

  const handleSupportReply = async (ticketId: string) => {
    const content = supportReplies[ticketId]?.trim();
    if (!content) return;
    setSupportBusyId(ticketId);
    setFeedback(null);
    try {
      const res = await fetch(`/api/admin/support/tickets/${ticketId}/reply`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          content,
          status: supportStatusById[ticketId] || 'escalated_human',
        }),
      });
      const json = (await res.json()) as {
        error?: string;
        emailDelivered?: boolean;
        emailDeliveryStatus?: string;
      };
      if (!res.ok) {
        setFeedback({ ok: false, text: json.error || 'Could not send support reply.' });
        return;
      }
      setSupportReplies((prev) => ({ ...prev, [ticketId]: '' }));
      setFeedback({
        ok: true,
        text: json.emailDelivered
          ? 'Human support reply posted to ticket and customer notified by email.'
          : json.emailDeliveryStatus === 'not_configured'
            ? 'Human support reply posted to in-app ticket (outbound email alerts await server mail configuration).'
            : `Human support reply posted to ticket (email notice status: ${json.emailDeliveryStatus || 'queued'}).`,
      });
      await Promise.all([loadAdminData(), onRefreshDashboard()]);
    } finally {
      setSupportBusyId(null);
    }
  };

  const handleInvestmentAction = async (
    id: string,
    status: 'Active' | 'Matured' | 'Cancelled',
  ) => {
    setInvBusyId(id);
    setFeedback(null);
    try {
      const res = await fetch(`/api/admin/investments/${id}/status`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          status,
          addRealisedEarningsUsd:
            status === 'Matured' ? Number(invEarnings[id] || 0) : 0,
          supportingSourceNote: invSourceNotes[id] || '',
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setFeedback({ ok: false, text: json.error || 'Could not update investment status.' });
        return;
      }
      setFeedback({ ok: true, text: `Investment status updated to ${status}.` });
      await Promise.all([
        loadAdminData(true),
        selectedDossier ? loadUserDossier(selectedDossier.user.accountCode, true) : Promise.resolve(),
        onRefreshDashboard(),
      ]);
    } finally {
      setInvBusyId(null);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settingsDraft) return;
    setSettingsBusy(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/settings', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(settingsDraft),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setFeedback({ ok: false, text: json.error || 'Could not update platform settings.' });
        return;
      }
      setFeedback({
        ok: true,
        text: 'Platform tier and investment rules updated. Existing active/pending investments retain their original creation-time terms.',
      });
      await Promise.all([loadAdminData(), onRefreshDashboard()]);
    } finally {
      setSettingsBusy(false);
    }
  };

  const handleReviewWithdrawal = async (id: string, decision: 'approve' | 'reject') => {
    setFeedback(null);
    const res = await fetch(`/api/admin/withdrawals/${id}/review`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        decision,
        txHash: reviewTxHashes[id] || undefined,
      }),
    });
    const json = (await res.json()) as { error?: string };
    if (!res.ok) {
      setFeedback({ ok: false, text: json.error || 'Failed to review withdrawal.' });
      return;
    }
    setFeedback({ ok: true, text: `Withdrawal request ${decision}ed.` });
    await Promise.all([
      loadAdminData(true),
      selectedDossier ? loadUserDossier(selectedDossier.user.accountCode, true) : Promise.resolve(),
      onRefreshDashboard(),
    ]);
  };

  const handleSaveWallet = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const res = await fetch('/api/admin/wallets', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        ticker: newTicker,
        name: newName,
        network: newNetwork,
        address: newAddress,
        minConfirmations: Number(newMinConf),
        estimatedFee: Number(newFee),
        status: newStatus,
      }),
    });
    const json = (await res.json()) as { error?: string };
    if (!res.ok) {
      setFeedback({ ok: false, text: json.error || 'Could not save wallet configuration.' });
      return;
    }
    setFeedback({ ok: true, text: `Wallet ${newTicker.toUpperCase()} configuration saved.` });
    setNewTicker('');
    setNewName('');
    setNewNetwork('');
    setNewAddress('');
    await Promise.all([loadAdminData(), onRefreshDashboard()]);
  };

  const handleRunAdminDemoTest = async (e: React.FormEvent) => {
    e.preventDefault();
    setDemoBusy(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/demo/test', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          category: demoCategory,
          ticker: demoTicker,
          amountUsd: Number(demoAmountUsd),
          durationMonths: Number(demoDurationMonths),
          destinationAddress: demoDestAddress || undefined,
        }),
      });
      const json = (await res.json()) as {
        description?: string;
        reference?: string;
        error?: string;
      };
      if (!res.ok) {
        setFeedback({ ok: false, text: json.error || 'Admin demo simulation failed.' });
        return;
      }
      setFeedback({ ok: true, text: `${json.description} (Ref: ${json.reference})` });
      await loadAdminData();
    } finally {
      setDemoBusy(false);
    }
  };

  const handleCopyAuthUri = async (text: string) => {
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
    setCopiedAuthUri(text);
    setTimeout(() => setCopiedAuthUri(null), 2000);
  };

  const handleRetryEmail = async (id: string) => {
    setRetryingEmailId(id);
    setFeedback(null);
    try {
      const res = await fetch(`/api/admin/emails/${id}/retry`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = (await res.json()) as { status?: string; error?: string };
      if (!res.ok) {
        setFeedback({ ok: false, text: json.error || 'Could not retry email delivery.' });
        return;
      }
      setFeedback({
        ok: json.status === 'sent',
        text:
          json.status === 'sent'
            ? 'Email delivery succeeded on retry.'
            : `Email delivery status: ${json.status}${json.error ? ` (${json.error})` : ''}`,
      });
      await loadAdminData();
    } finally {
      setRetryingEmailId(null);
    }
  };

  const handleSyncEmailStatus = async (deliveryId: string) => {
    setSyncingEmailId(deliveryId);
    setFeedback(null);
    try {
      const res = await fetch(`/api/admin/emails/${encodeURIComponent(deliveryId)}/sync-status`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = (await res.json()) as {
        ok?: boolean;
        status?: string;
        lastEvent?: string | null;
        error?: string | null;
      };
      setFeedback({
        ok: Boolean(res.ok && json.ok),
        text: json.ok
          ? `Provider status synced: ${json.status}${json.lastEvent ? ` (${json.lastEvent})` : ''}`
          : json.error || 'Could not sync email delivery status.',
      });
      await loadAdminData();
    } finally {
      setSyncingEmailId(null);
    }
  };

  const handleDownloadSupportAttachment = async (attachmentId: string, filename: string) => {
    try {
      const res = await fetch(`/api/support/attachments/${encodeURIComponent(attachmentId)}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        setFeedback({ ok: false, text: `Unable to download attachment "${filename}".` });
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch {
      setFeedback({ ok: false, text: `Network error downloading attachment "${filename}".` });
    }
  };

  const handleVerifyMailTransport = async () => {
    setMailVerifyBusy(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/emails/verify', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = (await res.json()) as { ok?: boolean; message?: string; error?: string };
      setFeedback({
        ok: Boolean(res.ok && json.ok),
        text: json.message || json.error || 'Mail transport check completed.',
      });
    } finally {
      setMailVerifyBusy(false);
    }
  };

  const handleRetryAllPendingEmails = async () => {
    setMailRetryPendingBusy(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/emails/retry-pending', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = (await res.json()) as {
        ok?: boolean;
        processed?: number;
        sent?: number;
        error?: string | null;
      };
      if (!res.ok || json.error) {
        setFeedback({ ok: false, text: json.error || 'Could not retry queued emails.' });
        return;
      }
      setFeedback({
        ok: true,
        text: `Processed ${json.processed || 0} queued email(s); ${json.sent || 0} delivered.`,
      });
      await loadAdminData();
    } finally {
      setMailRetryPendingBusy(false);
    }
  };

  const handleRequestAdminEmailChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdminEmailChangeBusy(true);
    setAdminEmailNotice(null);
    try {
      const res = await fetch('/api/admin/account-email/request', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          newEmail: newAdminEmail.trim(),
          currentPassword: adminChangePassword,
          totpCode: adminChangeTotp.trim() || undefined,
        }),
      });
      const json = (await res.json()) as {
        requestId?: string;
        emailDispatched?: boolean;
        message?: string;
        error?: string;
      };
      if (!res.ok || !json.requestId) {
        setAdminEmailNotice({ ok: false, text: json.error || 'Could not initiate admin email change.' });
        return;
      }
      setAdminChangeRequestId(json.requestId);
      setAdminEmailNotice({
        ok: Boolean(json.emailDispatched),
        text: json.message || 'Verification request created.',
      });
      await loadAdminData();
    } finally {
      setAdminEmailChangeBusy(false);
    }
  };

  const handleConfirmAdminEmailChange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminChangeRequestId) return;
    setAdminEmailChangeBusy(true);
    setAdminEmailNotice(null);
    try {
      const res = await fetch('/api/admin/account-email/confirm', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          requestId: adminChangeRequestId,
          code: adminChangeCode.trim(),
          syncContactSettings: syncContactOnEmailChange,
        }),
      });
      const json = (await res.json()) as { message?: string; error?: string };
      if (!res.ok) {
        setAdminEmailNotice({ ok: false, text: json.error || 'Verification failed.' });
        return;
      }
      setAdminEmailNotice({
        ok: true,
        text: json.message || 'Administrator login email verified and updated.',
      });
      setAdminChangeRequestId(null);
      setAdminChangeCode('');
      setAdminChangePassword('');
      setAdminChangeTotp('');
      setNewAdminEmail('');
      await Promise.all([loadAdminData(), onRefreshDashboard()]);
    } finally {
      setAdminEmailChangeBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Administrator Console Summary Header */}
      <div className="rounded-xl border border-[#D4AF37]/40 bg-[#15130B] p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#D4AF37]">
            <ShieldAlert className="w-4 h-4" />
            <span>ADMINISTRATOR OPERATIONS &amp; CUSTODY CONTROL</span>
          </div>
          <p className="font-display text-2xl sm:text-3xl font-bold text-white">
            CCI Platform Governance
          </p>
          <p className="text-xs text-[#C7CDD8]">
            Manage user tiers, investment settlements, withdrawal custody approvals, and your
            strictly isolated private Admin Demo Sandbox.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-5 text-xs border-t lg:border-t-0 pt-3 lg:pt-0 border-white/10">
          <div>
            <span className="text-[#9CA3AF] block">Registered Accounts</span>
            <span className="font-mono text-lg font-bold text-white tabular-nums">
              {data?.users.length ?? '—'}
            </span>
          </div>
          <div>
            <span className="text-[#9CA3AF] block">Pending Investments</span>
            <span className="font-mono text-lg font-bold text-[#F5E1A4] tabular-nums">
              {data?.investments.filter((i) => i.status === 'Pending').length ?? '—'}
            </span>
          </div>
          <div>
            <span className="text-[#9CA3AF] block">Pending Withdrawals</span>
            <span className="font-mono text-lg font-bold text-amber-300 tabular-nums">
              {data?.withdrawals.filter((w) => w.status === 'pending_review').length ?? '—'}
            </span>
          </div>
          <div>
            <button
              type="button"
              disabled={syncing}
              onClick={() => void handleManualSync()}
              className="min-h-[38px] px-3.5 rounded-lg border border-[#D4AF37]/45 bg-[#0B0C10] hover:bg-[#D4AF37]/15 text-[#F5E1A4] font-semibold inline-flex items-center gap-1.5"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
              <span>{syncing ? 'Syncing...' : 'Refresh Central DB'}</span>
            </button>
            {lastSyncedAt && (
              <span className="block text-[10px] font-mono text-[#9CA3AF] mt-1 text-right">
                Synced {new Date(lastSyncedAt).toLocaleTimeString()}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Admin Sub-Navigation */}
      <div className="flex flex-wrap items-center gap-1.5 p-1 rounded-xl bg-[#101116] border border-white/10">
        {(
          [
            [
              'users',
              `USER MANAGEMENT${pendingTierRequests.length > 0 ? ` (${pendingTierRequests.length} Tier Req)` : ''}`,
            ],
            [
              'activity_security',
              `Account Activity & Security${(activityOverview?.unreadAlerts ?? 0) > 0 ? ` (${activityOverview?.unreadAlerts})` : ''}`,
            ],
            [
              'deposit_alerts',
              `Deposit Alerts${unreadDepositAlertCount > 0 ? ` (${unreadDepositAlertCount})` : ''}`,
            ],
            [
              'support_desk',
              `Customer Care${openTicketCount > 0 ? ` (${openTicketCount})` : ''}`,
            ],
            ['investments', 'Investments'],
            ['settings', 'Platform Settings'],
            ['withdrawals', 'Withdrawals'],
            ['wallets', 'Wallets'],
            ['audit', 'Audit Logs'],
            ['demo', 'Admin Demo Sandbox'],
          ] as Array<[AdminTab, string]>
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => {
              setTab(key);
              setFeedback(null);
              void loadAdminData(true);
            }}
            className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
              tab === key ? 'bg-[#D4AF37] text-[#070709]' : 'text-[#C7CDD8] hover:text-white'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {feedback && (
        <div
          className={`rounded-xl border px-4 py-3 text-xs ${
            feedback.ok
              ? 'border-emerald-500/40 bg-emerald-950/30 text-emerald-200'
              : 'border-rose-500/40 bg-rose-950/30 text-rose-200'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {loading && !data ? (
        <div className="rounded-xl border border-white/10 bg-[#101116] p-8 text-xs text-[#9CA3AF]">
          Loading administrator console...
        </div>
      ) : null}

      {/* TAB 1: USER MANAGEMENT (CENTRAL DIRECTORY, EXACT ID LOOKUP, FULL PER-USER CONTROLS) */}
      {tab === 'users' && data && (
        <div className="space-y-6">
          <div className="rounded-xl border border-[#D4AF37]/30 bg-[#101116] p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div>
              <h3 className="text-base font-bold tracking-wide text-white uppercase">
                USER MANAGEMENT — Central Client Directory &amp; Exact ID Lookup
              </h3>
              <p className="text-xs text-[#9CA3AF] mt-0.5">
                All accounts across mobile, tablet, and desktop sessions sync automatically to this
                central directory. Click any user row to manage tiers, deposits,
                withdrawals, investments, or account suspension.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative w-full sm:w-72">
                <Search className="w-4 h-4 text-[#9CA3AF] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={dossierLookup}
                  onChange={(e) => {
                    setDossierLookup(e.target.value);
                    setUserSearch(e.target.value);
                  }}
                  placeholder="Search by CCI User ID, email, or name..."
                  className="w-full min-h-[40px] pl-9 pr-3 rounded-lg border border-white/15 bg-[#08090C] text-xs text-white"
                />
              </div>
              <button
                type="button"
                disabled={dossierBusy || !dossierLookup.trim()}
                onClick={() => void loadUserDossier(dossierLookup)}
                className="min-h-[40px] px-4 rounded-lg bg-[#D4AF37] hover:bg-[#E5C65C] disabled:opacity-45 text-[#070709] text-xs font-bold whitespace-nowrap"
              >
                {dossierBusy ? 'Opening...' : 'Open User Account'}
              </button>
            </div>
          </div>

          {pendingTierRequests.length > 0 && (
            <div className="rounded-xl border border-amber-500/40 bg-[#15120A] p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Award className="w-4 h-4 text-[#D4AF37]" />
                  <h4 className="text-sm font-semibold text-[#F5E1A4]">
                    Pending Tier Approval Requests ({pendingTierRequests.length})
                  </h4>
                </div>
                <span className="text-[11px] text-[#9CA3AF]">
                  Approving unlocks tier status &amp; updates user dashboard live (non-spendable reference only)
                </span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                {pendingTierRequests.map((req) => (
                  <div
                    key={req.id}
                    className="rounded-lg border border-white/10 bg-[#0A0B0F] p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="space-y-0.5">
                      <p className="font-semibold text-white">
                        <span className="font-mono text-[#F5E1A4]">{req.userAccountCode}</span> ·{' '}
                        {req.userName || req.userEmail || 'Client'}
                      </p>
                      <p className="text-[11px] text-[#D1D5DB]">
                        Requested: <strong className="text-[#F5E1A4]">Tier {req.requestedTier}</strong>{' '}
                        (${req.tierReferenceAmountUsd.toLocaleString('en-US')}.00 Ref Value) ·{' '}
                        {req.depositVerificationRefs.length} verified deposit refs
                      </p>
                      <p className="text-[10px] font-mono text-[#9CA3AF]">
                        Ref: {req.reference} · Submitted {new Date(req.createdAt).toLocaleString()}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void loadUserDossier(req.userAccountCode)}
                      className="min-h-[34px] px-3 rounded-lg bg-[#D4AF37] hover:bg-[#E5C65C] text-[#070709] text-xs font-bold shrink-0"
                    >
                      Review in Account
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Selected User Account Management Page */}
          {selectedDossier && (
            <section className="rounded-xl border border-[#D4AF37]/50 bg-[#111218] p-6 space-y-6 cci-card-glow">
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-white/10 pb-4">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[11px] font-mono font-bold text-[#D4AF37] tracking-wider">
                      ACCOUNT MANAGEMENT · {selectedDossier.user.accountCode}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                        selectedDossier.user.accountStatus === 'suspended'
                          ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                          : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                      }`}
                    >
                      {selectedDossier.user.accountStatus === 'suspended' ? 'Suspended' : 'Active'}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-white/10 text-[10px] font-mono text-[#D1D5DB] uppercase">
                      {selectedDossier.user.providers.join(' / ')}
                    </span>
                  </div>
                  <h4 className="font-display text-2xl font-bold text-white">
                    {selectedDossier.user.fullName}
                  </h4>
                  <p className="text-xs text-[#9CA3AF]">
                    {selectedDossier.user.email} ·{' '}
                    {selectedDossier.user.emailVerified ? 'Verified Email' : 'Unverified Email'} ·
                    2FA: {selectedDossier.user.totpEnabled ? 'Active' : 'Off'} · Registered:{' '}
                    {new Date(selectedDossier.user.createdAt).toLocaleString()}
                  </p>
                  {selectedDossier.user.accountStatus === 'suspended' && (
                    <p className="text-xs text-rose-300">
                      Suspended{selectedDossier.user.suspendedAt ? ` on ${new Date(selectedDossier.user.suspendedAt).toLocaleString()}` : ''}
                      {selectedDossier.user.suspendedReason ? `: ${selectedDossier.user.suspendedReason}` : ''}
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void loadUserDossier(selectedDossier.user.accountCode)}
                    className="px-3 py-1.5 rounded-lg border border-white/15 text-xs text-[#F5E1A4] hover:bg-white/5 inline-flex items-center gap-1"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${dossierBusy ? 'animate-spin' : ''}`} />
                    Refresh
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedDossier(null)}
                    className="px-3 py-1.5 rounded-lg border border-white/15 text-xs text-[#C7CDD8] hover:text-white inline-flex items-center gap-1"
                  >
                    <X className="w-3.5 h-3.5" />
                    Close Account
                  </button>
                </div>
              </div>

              {/* Account Status Governance (Suspend / Reactivate) */}
              {selectedDossier.user.role !== 'admin' && (
                <div className="rounded-xl border border-white/10 bg-[#0A0B0F] p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 text-xs">
                  <div className="flex items-start gap-2.5">
                    {selectedDossier.user.accountStatus === 'suspended' ? (
                      <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                    ) : (
                      <UserX className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                    )}
                    <div>
                      <p className="font-semibold text-white">
                        Account Status Governance (
                        {selectedDossier.user.accountStatus === 'suspended'
                          ? 'Currently Suspended — Login & API Blocked'
                          : 'Currently Active'}
                        )
                      </p>
                      <p className="text-[11px] text-[#9CA3AF]">
                        Suspending immediately revokes all active device sessions and blocks Email,
                        Google, and Apple sign-in until reactivated.
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      value={statusReason}
                      onChange={(e) => setStatusReason(e.target.value)}
                      placeholder="Mandatory audit reason (min 6 chars)"
                      className="min-h-[36px] w-64 px-2.5 rounded border border-white/15 bg-[#08090C] text-white"
                    />
                    {selectedDossier.user.accountStatus === 'suspended' ? (
                      <button
                        type="button"
                        disabled={statusBusy}
                        onClick={() => void handleToggleAccountStatus('active')}
                        className="min-h-[36px] px-4 rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-45 text-white font-bold whitespace-nowrap"
                      >
                        {statusBusy ? 'Updating...' : 'Reactivate Account'}
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={statusBusy}
                        onClick={() => void handleToggleAccountStatus('suspended')}
                        className="min-h-[36px] px-4 rounded bg-rose-700 hover:bg-rose-600 disabled:opacity-45 text-white font-bold whitespace-nowrap"
                      >
                        {statusBusy ? 'Suspending...' : 'Suspend Account'}
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Real Holdings & Verified Totals */}
              <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
                <div className="rounded-lg border border-white/10 bg-[#0A0B0F] p-3">
                  <span className="text-[#9CA3AF] block">Real USD Estimate</span>
                  <strong className="font-mono text-base text-[#F5E1A4]">
                    ${selectedDossier.realUsdEstimate.toFixed(2)}
                  </strong>
                </div>
                <div className="rounded-lg border border-white/10 bg-[#0A0B0F] p-3">
                  <span className="text-[#9CA3AF] block">Verified Deposits</span>
                  <strong className="font-mono text-base text-emerald-400">
                    ${selectedDossier.verifiedDepositUsd.toFixed(2)}
                  </strong>
                </div>
                {(['BTC', 'ETH', 'SOL', 'XRP'] as const).map((tk) => (
                  <div key={tk} className="rounded-lg border border-white/10 bg-[#0A0B0F] p-3">
                    <span className="text-[#9CA3AF] block">{tk} Balance</span>
                    <strong className="font-mono text-sm text-white">
                      {(selectedDossier.realBalances[tk] ?? 0).toFixed(6)}
                    </strong>
                  </div>
                ))}
              </div>

              {/* Admin-Controlled Tier Unlocking & Audited Balance Adjustment */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 text-xs">
                {/* Tier Control */}
                <div className="rounded-xl border border-white/10 bg-[#0A0B0F] p-4 space-y-3">
                  <div className="flex items-center gap-2 text-[#F5E1A4] font-semibold">
                    <Award className="w-4 h-4 text-[#D4AF37]" />
                    <span>Account Tier Approval &amp; Unlocking</span>
                  </div>
                  <div className="rounded-lg border border-white/10 bg-[#07080B] p-2.5 space-y-1 text-[11px]">
                    <p className="text-[#D1D5DB]">
                      Approved Tier:{' '}
                      <strong className="text-[#F5E1A4]">
                        {selectedDossier.tierSummary.approvedTierDisplay}
                      </strong>
                    </p>
                    <p className="text-[#D1D5DB]">
                      Tier Reference Amount:{' '}
                      <strong className="font-mono text-white">
                        ${selectedDossier.tierSummary.approvedTierReferenceAmountUsd.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                      </strong>{' '}
                      <span className="text-[#9CA3AF]">(Non-spendable)</span>
                    </p>
                    <p className="text-[#D1D5DB]">
                      Deposit-Eligible:{' '}
                      <strong className="text-emerald-400">
                        Tier {selectedDossier.tierSummary.eligibleTier}
                      </strong>{' '}
                      · Status:{' '}
                      <strong className="text-white">
                        {selectedDossier.tierSummary.tierStatusLabel}
                      </strong>
                    </p>
                  </div>

                  {(() => {
                    const activePending = (selectedDossier.tierApprovals || []).find(
                      (t) => t.status === 'pending_review',
                    );
                    if (!activePending) return null;
                    return (
                      <div className="rounded-lg border border-amber-500/45 bg-amber-950/20 p-2.5 space-y-2">
                        <p className="text-[11px] font-semibold text-amber-200">
                          Pending Request: Tier {activePending.requestedTier} ($
                          {activePending.tierReferenceAmountUsd.toLocaleString('en-US')}.00 Ref) ·{' '}
                          <span className="font-mono">{activePending.reference}</span>
                        </p>
                        <div className="grid grid-cols-2 gap-1.5">
                          <button
                            type="button"
                            disabled={dossierBusy}
                            onClick={() => void handleReviewTierRequest(activePending, 'approve')}
                            className="min-h-[34px] rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-45 text-white font-bold text-[11px]"
                          >
                            Approve Tier {activePending.requestedTier}
                          </button>
                          <button
                            type="button"
                            disabled={dossierBusy}
                            onClick={() => void handleReviewTierRequest(activePending, 'reject')}
                            className="min-h-[34px] rounded border border-rose-500/50 bg-rose-950/35 hover:bg-rose-900/50 disabled:opacity-45 text-rose-200 font-bold text-[11px]"
                          >
                            Reject Request
                          </button>
                        </div>
                      </div>
                    );
                  })()}

                  <input
                    type="text"
                    value={tierReason}
                    onChange={(e) => setTierReason(e.target.value)}
                    placeholder="Reason / supporting deposit ref"
                    className="w-full min-h-[36px] px-2.5 rounded border border-white/15 bg-[#08090C] text-white"
                  />
                  <label className="flex items-center gap-2 text-[11px] text-[#9CA3AF]">
                    <input
                      type="checkbox"
                      checked={tierCorrection}
                      onChange={(e) => setTierCorrection(e.target.checked)}
                      className="accent-[#D4AF37]"
                    />
                    <span>Error Correction Mode (Requires Evidence Ref)</span>
                  </label>
                  {tierCorrection && (
                    <input
                      type="text"
                      value={tierEvidenceRef}
                      onChange={(e) => setTierEvidenceRef(e.target.value)}
                      placeholder="Mandatory evidence/ticket ref"
                      className="w-full min-h-[36px] px-2.5 rounded border border-amber-500/40 bg-[#08090C] text-white"
                    />
                  )}
                  <div className="grid grid-cols-4 gap-1.5">
                    {([0, 1, 2, 3] as const).map((t) => (
                      <button
                        key={t}
                        type="button"
                        disabled={dossierBusy}
                        onClick={() => void handleSetUserTier(t)}
                        className={`min-h-[34px] rounded font-bold ${
                          selectedDossier.user.unlockedTier === t
                            ? 'bg-emerald-600 text-white'
                            : 'bg-[#D4AF37] hover:bg-[#E5C65C] text-[#070709]'
                        }`}
                      >
                        {t === 0 ? 'Reset 0' : `Approve T${t}`}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Audited Balance Adjustment */}
                <form
                  onSubmit={handleAuditedAdjustment}
                  className="rounded-xl border border-white/10 bg-[#0A0B0F] p-4 space-y-2.5"
                >
                  <p className="font-semibold text-[#F5E1A4]">
                    Audited Balance Adjustment (Corrections Only)
                  </p>
                  <p className="text-[11px] text-[#9CA3AF]">
                    Requires justification + evidence ref. Never fabricates blockchain deposits.
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={adjTicker}
                      onChange={(e) => setAdjTicker(e.target.value as AssetTicker)}
                      className="min-h-[36px] px-2 rounded border border-white/15 bg-[#08090C] text-white"
                    >
                      {(['BTC', 'ETH', 'SOL', 'XRP'] as const).map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      step="any"
                      required
                      value={adjDelta}
                      onChange={(e) => setAdjDelta(e.target.value)}
                      placeholder="+/- Delta (e.g. -0.05)"
                      className="min-h-[36px] px-2.5 rounded border border-white/15 bg-[#08090C] font-mono text-white"
                    />
                  </div>
                  <input
                    type="text"
                    required
                    minLength={8}
                    value={adjReason}
                    onChange={(e) => setAdjReason(e.target.value)}
                    placeholder="Mandatory justification reason (min 8 chars)"
                    className="w-full min-h-[36px] px-2.5 rounded border border-white/15 bg-[#08090C] text-white"
                  />
                  <input
                    type="text"
                    required
                    minLength={4}
                    value={adjEvidence}
                    onChange={(e) => setAdjEvidence(e.target.value)}
                    placeholder="Ticket / Evidence Reference (e.g. CCI-SUP-100001)"
                    className="w-full min-h-[36px] px-2.5 rounded border border-white/15 bg-[#08090C] font-mono text-white"
                  />
                  <button
                    type="submit"
                    disabled={dossierBusy}
                    className="w-full min-h-[36px] rounded bg-[#D4AF37] hover:bg-[#E5C65C] text-[#070709] font-bold"
                  >
                    Record Audited Adjustment
                  </button>
                </form>
              </div>

              {/* Dossier Actionable Queues: Deposits + Withdrawals + Investments */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 text-xs">
                {/* User Deposit Requests & Alerts */}
                <div className="rounded-xl border border-white/10 bg-[#0A0B0F] p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-semibold text-[#F5E1A4]">
                      Deposits &amp; Blockchain Alerts ({selectedDossier.depositRequests.length})
                    </p>
                    <span className="text-[11px] text-[#9CA3AF]">
                      {selectedDossier.depositAlerts?.length || 0} alert log(s)
                    </span>
                  </div>
                  <div className="max-h-72 overflow-y-auto space-y-2.5 pr-1">
                    {selectedDossier.depositRequests.length === 0 ? (
                      <p className="text-[#9CA3AF]">No deposit requests on record.</p>
                    ) : (
                      selectedDossier.depositRequests.map((d) => (
                        <div key={d.id} className="rounded-lg border border-white/10 bg-[#07080B] p-3 space-y-1.5">
                          <div className="flex flex-wrap justify-between gap-2">
                            <span className="font-mono text-[#F5E1A4] font-semibold">{d.reference}</span>
                            <span
                              className={`font-semibold ${
                                d.verificationStatus === 'Deposit credited'
                                  ? 'text-emerald-400'
                                  : d.verificationStatus === 'Deposit rejected or requiring investigation'
                                    ? 'text-rose-400'
                                    : 'text-amber-300'
                              }`}
                            >
                              {d.verificationStatus}
                            </span>
                          </div>
                          <p className="text-white font-mono">
                            {d.verifiedAmount ?? d.intendedAmount ?? 0} {d.ticker}
                            {d.estimatedUsdValue !== null ? ` (~$${d.estimatedUsdValue.toFixed(2)})` : ''}{' '}
                            · {d.confirmations}/{d.requiredConfirmations} confs
                          </p>
                          {d.txHash && (
                            <p className="font-mono text-[10px] text-[#9CA3AF] break-all">
                              Tx: {d.txHash}
                            </p>
                          )}
                          {d.verificationStatus !== 'Deposit credited' &&
                            d.verificationStatus !== 'Deposit rejected or requiring investigation' && (
                              <div className="space-y-1.5 pt-1">
                                <input
                                  type="text"
                                  value={creditReasonById[d.id] ?? ''}
                                  onChange={(e) =>
                                    setCreditReasonById((p) => ({ ...p, [d.id]: e.target.value }))
                                  }
                                  placeholder="Admin verification note / rejection reason"
                                  className="w-full px-2 py-1 rounded border border-white/15 bg-[#08090C] text-[11px] text-white"
                                />
                                <div className="flex flex-wrap gap-1.5">
                                  <button
                                    type="button"
                                    disabled={depositBusyId === d.id || !d.txHash}
                                    onClick={() => void handleAdminCreditDeposit(d)}
                                    className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-45 text-white font-semibold text-[11px]"
                                  >
                                    Verify &amp; Credit
                                  </button>
                                  <button
                                    type="button"
                                    disabled={depositBusyId === d.id}
                                    onClick={() => void handleAdminRejectDeposit(d)}
                                    className="px-2.5 py-1 rounded bg-rose-700 hover:bg-rose-600 disabled:opacity-45 text-white font-semibold text-[11px]"
                                  >
                                    Investigate / Reject
                                  </button>
                                </div>
                              </div>
                            )}
                        </div>
                      ))
                    )}
                  </div>
                </div>

                {/* User Withdrawal Requests (Approve / Reject Directly) */}
                <div className="rounded-xl border border-white/10 bg-[#0A0B0F] p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-semibold text-[#F5E1A4]">
                      Withdrawal Requests ({selectedDossier.withdrawals.length})
                    </p>
                    <span className="text-[11px] text-amber-300">
                      {selectedDossier.withdrawals.filter((w) => w.status === 'pending_review').length} pending review
                    </span>
                  </div>
                  <div className="max-h-72 overflow-y-auto space-y-2.5 pr-1">
                    {selectedDossier.withdrawals.length === 0 ? (
                      <p className="text-[#9CA3AF]">No withdrawal requests submitted by this account.</p>
                    ) : (
                      selectedDossier.withdrawals.map((w) => (
                        <div key={w.id} className="rounded-lg border border-white/10 bg-[#07080B] p-3 space-y-1.5">
                          <div className="flex flex-wrap justify-between gap-2">
                            <span className="font-mono text-[#F5E1A4] font-semibold">{w.reference}</span>
                            <span
                              className={`font-semibold uppercase text-[10px] ${
                                w.status === 'completed' || w.status === 'approved'
                                  ? 'text-emerald-400'
                                  : w.status === 'rejected'
                                    ? 'text-rose-400'
                                    : 'text-amber-300'
                              }`}
                            >
                              {w.status}
                            </span>
                          </div>
                          <p className="text-white font-mono">
                            {w.amount} {w.ticker} (Fee: {w.fee}) · ~$
                            {w.usdValueAtRequest.toFixed(2)} · Available {w.ticker}:{' '}
                            {(selectedDossier.realBalances[w.ticker] ?? 0).toFixed(6)}
                          </p>
                          <p className="font-mono text-[10px] text-[#9CA3AF] break-all">
                            To: {w.destinationAddress}
                            {w.destinationTag ? ` (Tag: ${w.destinationTag})` : ''}
                          </p>
                          {w.txHash && (
                            <p className="font-mono text-[10px] text-emerald-400 break-all">
                              Broadcast Tx: {w.txHash}
                            </p>
                          )}
                          {w.status === 'pending_review' && (
                            <div className="space-y-1.5 pt-1">
                              <input
                                type="text"
                                value={reviewTxHashes[w.id] || ''}
                                onChange={(e) =>
                                  setReviewTxHashes((p) => ({ ...p, [w.id]: e.target.value }))
                                }
                                placeholder="Optional broadcast txHash (marks completed)"
                                className="w-full px-2 py-1 rounded border border-white/15 bg-[#08090C] font-mono text-[11px] text-white"
                              />
                              <div className="flex flex-wrap gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => void handleReviewWithdrawal(w.id, 'approve')}
                                  className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-[11px]"
                                >
                                  Approve Withdrawal
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleReviewWithdrawal(w.id, 'reject')}
                                  className="px-2.5 py-1 rounded bg-rose-700 hover:bg-rose-600 text-white font-semibold text-[11px]"
                                >
                                  Reject &amp; Refund Balance
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>

              {/* Investment Records + Complete Transaction History */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 text-xs">
                {/* User Investments */}
                <div className="rounded-xl border border-white/10 bg-[#0A0B0F] p-4 space-y-3">
                  <p className="font-semibold text-[#F5E1A4]">
                    Investment Records ({selectedDossier.investments.length})
                  </p>
                  <div className="max-h-72 overflow-y-auto space-y-2.5 pr-1">
                    {selectedDossier.investments.length === 0 ? (
                      <p className="text-[#9CA3AF]">No investment positions submitted yet.</p>
                    ) : (
                      selectedDossier.investments.map((inv) => (
                        <div key={inv.id} className="rounded-lg border border-white/10 bg-[#07080B] p-3 space-y-1.5">
                          <div className="flex flex-wrap justify-between gap-2">
                            <span className="font-mono text-[#F5E1A4] font-semibold">
                              {inv.reference}
                            </span>
                            <span
                              className={`font-semibold ${
                                inv.status === 'Active' || inv.status === 'Matured'
                                  ? 'text-emerald-400'
                                  : inv.status === 'Cancelled'
                                    ? 'text-rose-400'
                                    : 'text-amber-300'
                              }`}
                            >
                              {inv.status}
                            </span>
                          </div>
                          <p className="text-white font-mono">
                            ${inv.principalUsd.toFixed(2)} ({inv.assetAmount.toFixed(6)} {inv.ticker}) ·{' '}
                            {inv.durationMonths} mo · Realised: ${inv.realisedEarningsUsd.toFixed(2)}
                          </p>
                          <p className="text-[10px] text-[#9CA3AF]">
                            Maturity: {new Date(inv.maturityDate).toLocaleDateString()} · Est. Total: $
                            {inv.estimatedTotalUsd.toFixed(2)}
                          </p>
                          {(inv.status === 'Pending' || inv.status === 'Active') && (
                            <div className="space-y-1.5 pt-1">
                              <div className="grid grid-cols-2 gap-1.5">
                                <input
                                  type="number"
                                  step="0.01"
                                  min="0"
                                  value={invEarnings[inv.id] ?? ''}
                                  onChange={(e) =>
                                    setInvEarnings((p) => ({ ...p, [inv.id]: e.target.value }))
                                  }
                                  placeholder="Realised USD"
                                  className="px-2 py-1 rounded border border-white/15 bg-[#08090C] font-mono text-[11px] text-white"
                                />
                                <input
                                  type="text"
                                  value={invSourceNotes[inv.id] ?? ''}
                                  onChange={(e) =>
                                    setInvSourceNotes((p) => ({ ...p, [inv.id]: e.target.value }))
                                  }
                                  placeholder="Source ref note"
                                  className="px-2 py-1 rounded border border-white/15 bg-[#08090C] text-[11px] text-white"
                                />
                              </div>
                              <div className="flex flex-wrap gap-1.5">
                                {inv.status === 'Pending' && (
                                  <button
                                    type="button"
                                    disabled={invBusyId === inv.id}
                                    onClick={() => void handleInvestmentAction(inv.id, 'Active')}
                                    className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-[11px]"
                                  >
                                    Activate
                                  </button>
                                )}
                                {inv.status === 'Active' && (
                                  <button
                                    type="button"
                                    disabled={invBusyId === inv.id}
                                    onClick={() => void handleInvestmentAction(inv.id, 'Matured')}
                                    className="px-2.5 py-1 rounded bg-[#D4AF37] hover:bg-[#E5C65C] text-[#070709] font-semibold text-[11px]"
                                  >
                                    Settle / Mature
                                  </button>
                                )}
                                <button
                                  type="button"
                                  disabled={invBusyId === inv.id}
                                  onClick={() => void handleInvestmentAction(inv.id, 'Cancelled')}
                                  className="px-2.5 py-1 rounded bg-rose-700 hover:bg-rose-600 text-white font-semibold text-[11px]"
                                >
                                  Cancel &amp; Refund
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                </div>

                {/* Complete Account Transaction History */}
                <div className="rounded-xl border border-white/10 bg-[#0A0B0F] p-4 space-y-3">
                  <p className="font-semibold text-white">
                    Complete Transaction History ({selectedDossier.transactions.length})
                  </p>
                  <div className="max-h-72 overflow-y-auto space-y-2 pr-1">
                    {selectedDossier.transactions.length === 0 ? (
                      <p className="text-[#9CA3AF]">No real ledger transactions recorded yet.</p>
                    ) : (
                      selectedDossier.transactions.map((tx) => (
                        <div key={tx.id} className="border-b border-white/10 pb-2 space-y-0.5">
                          <div className="flex justify-between gap-2">
                            <span className="font-mono text-[#F5E1A4]">{tx.reference}</span>
                            <span
                              className={`font-semibold uppercase text-[10px] ${
                                tx.status === 'confirmed' || tx.status === 'completed'
                                  ? 'text-emerald-400'
                                  : tx.status === 'rejected'
                                    ? 'text-rose-400'
                                    : 'text-amber-300'
                              }`}
                            >
                              {tx.txType} · {tx.status}
                            </span>
                          </div>
                          <p className="font-mono text-white">
                            {tx.amount} {tx.ticker} (${tx.usdValueAtTx.toFixed(2)})
                          </p>
                          <p className="text-[11px] text-[#D1D5DB]">{tx.description}</p>
                          <p className="font-mono text-[10px] text-[#9CA3AF]">
                            {new Date(tx.createdAt).toLocaleString()}
                          </p>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>

              {/* Support Tickets, Tier Approval History & Audit Trail */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 text-xs">
                <div className="rounded-lg border border-white/10 bg-[#0A0B0F] p-4 space-y-2">
                  <p className="font-semibold text-white">
                    Customer Support Tickets ({selectedDossier.supportTickets.length})
                  </p>
                  <div className="max-h-48 overflow-y-auto space-y-2">
                    {selectedDossier.supportTickets.length === 0 ? (
                      <p className="text-[#9CA3AF]">No support tickets opened by this user.</p>
                    ) : (
                      selectedDossier.supportTickets.map((tk) => (
                        <div key={tk.id} className="border-b border-white/10 pb-2">
                          <div className="flex justify-between gap-2">
                            <span className="font-mono text-[#F5E1A4]">{tk.ticketNumber}</span>
                            <span className="uppercase text-[10px] text-amber-300">{tk.status}</span>
                          </div>
                          <p className="text-white font-semibold">{tk.subject}</p>
                          <p className="text-[10px] text-[#9CA3AF]">
                            {tk.category} · {new Date(tk.updatedAt).toLocaleString()}
                          </p>
                        </div>
                      ))
                    )}
                  </div>
                </div>

                <div className="rounded-lg border border-[#D4AF37]/25 bg-[#0A0B0F] p-4 space-y-2">
                  <p className="font-semibold text-white">
                    Tier Approval History ({(selectedDossier.tierApprovals || []).length})
                  </p>
                  <div className="max-h-48 overflow-y-auto space-y-2">
                    {(selectedDossier.tierApprovals || []).length === 0 ? (
                      <p className="text-[#9CA3AF]">No tier approvals or requests on record.</p>
                    ) : (
                      (selectedDossier.tierApprovals || []).map((t) => (
                        <div key={t.id} className="border-b border-white/10 pb-2">
                          <div className="flex justify-between gap-2">
                            <span className="font-mono text-[#F5E1A4]">{t.reference}</span>
                            <span
                              className={
                                t.status === 'approved'
                                  ? 'text-emerald-400 font-semibold'
                                  : t.status === 'rejected'
                                    ? 'text-rose-400 font-semibold'
                                    : 'text-amber-300 font-semibold'
                              }
                            >
                              {t.status}
                            </span>
                          </div>
                          <p className="text-[#D1D5DB]">
                            Tier {t.previousTier} → Tier{' '}
                            {t.status === 'approved' ? t.approvedTier : t.requestedTier} · Ref: $
                            {t.tierReferenceAmountUsd.toLocaleString('en-US')} (Non-Spendable)
                          </p>
                          {t.depositVerificationRefs.length > 0 && (
                            <p className="font-mono text-[10px] text-[#9CA3AF] truncate">
                              Deposits: {t.depositVerificationRefs.join(', ')}
                            </p>
                          )}
                          {t.decisionReason && (
                            <p className="text-[10px] text-[#9CA3AF]">{t.decisionReason}</p>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                </div>

                <div className="rounded-lg border border-white/10 bg-[#0A0B0F] p-4 space-y-2">
                  <p className="font-semibold text-white">
                    Account Audit Trail ({selectedDossier.auditLogs.length})
                  </p>
                  <div className="max-h-48 overflow-y-auto space-y-2">
                    {selectedDossier.auditLogs.length === 0 ? (
                      <p className="text-[#9CA3AF]">No admin actions recorded yet.</p>
                    ) : (
                      selectedDossier.auditLogs.map((a) => (
                        <div key={a.id} className="border-b border-white/10 pb-2">
                          <div className="flex justify-between">
                            <span className="font-mono text-[#F5E1A4]">{a.action}</span>
                            <span className="font-mono text-[#9CA3AF]">
                              {new Date(a.createdAt).toLocaleString()}
                            </span>
                          </div>
                          {a.beforeValue && a.afterValue && (
                            <p className="font-mono text-[11px] text-amber-300">
                              {a.beforeValue} → {a.afterValue}
                            </p>
                          )}
                          <p className="text-[#D1D5DB]">{a.details}</p>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>

              {/* Recognised Devices & Cross-Device Login History */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 text-xs">
                <div className="rounded-lg border border-white/10 bg-[#0A0B0F] p-4 space-y-2">
                  <p className="font-semibold text-white">
                    Recognised Devices ({(selectedDossier.knownDevices || []).length})
                  </p>
                  <div className="max-h-48 overflow-y-auto space-y-2">
                    {(selectedDossier.knownDevices || []).length === 0 ? (
                      <p className="text-[#9CA3AF]">No devices recorded yet.</p>
                    ) : (
                      (selectedDossier.knownDevices || []).map((dev) => (
                        <div key={dev.id} className="border-b border-white/10 pb-2 flex items-center justify-between gap-2">
                          <div>
                            <p className="text-white font-semibold">{dev.deviceLabel}</p>
                            <p className="text-[10px] font-mono text-[#9CA3AF]">
                              First seen: {new Date(dev.firstSeenAt).toLocaleString()}
                            </p>
                          </div>
                          <span className="text-[10px] font-mono text-emerald-400">
                            Last: {new Date(dev.lastSeenAt).toLocaleDateString()}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </div>

                <div className="rounded-lg border border-white/10 bg-[#0A0B0F] p-4 space-y-2">
                  <p className="font-semibold text-white">
                    Account Login History ({(selectedDossier.loginHistory || []).length})
                  </p>
                  <div className="max-h-48 overflow-y-auto space-y-2">
                    {(selectedDossier.loginHistory || []).length === 0 ? (
                      <p className="text-[#9CA3AF]">No sign-in records recorded yet.</p>
                    ) : (
                      (selectedDossier.loginHistory || []).map((lh) => (
                        <div key={lh.id} className="border-b border-white/10 pb-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-mono text-[#F5E1A4] uppercase">
                              {lh.method} · {lh.deviceCategory}
                            </span>
                            <div className="flex items-center gap-1.5">
                              {lh.isNewDevice && (
                                <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[10px]">
                                  New Device
                                </span>
                              )}
                              {lh.suspiciousReported && (
                                <span className="px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 text-[10px]">
                                  Reported
                                </span>
                              )}
                              <span className={lh.success ? 'text-emerald-400' : 'text-rose-400'}>
                                {lh.success ? 'Success' : 'Failed'}
                              </span>
                            </div>
                          </div>
                          <p className="text-[#D1D5DB]">{lh.deviceLabel}</p>
                          <p className="font-mono text-[10px] text-[#9CA3AF]">
                            {new Date(lh.createdAt).toLocaleString()} · IP: {lh.ipAddress}
                          </p>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            </section>
          )}

          {/* Central USER MANAGEMENT Directory Table */}
          <div className="rounded-xl border border-white/10 bg-[#101116] overflow-x-auto">
            <div className="px-5 py-3.5 border-b border-white/10 flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-sm font-bold text-[#F5E1A4] uppercase tracking-wider">
                USER MANAGEMENT Directory ({filteredUsers.length} Account{filteredUsers.length === 1 ? '' : 's'})
              </h4>
              <span className="text-[11px] text-[#9CA3AF]">
                Click any row or &ldquo;Manage&rdquo; to open full account controls
              </span>
            </div>
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-white/10 bg-[#0B0C10] text-[#9CA3AF] whitespace-nowrap">
                  <th className="py-3 px-4">CCI User ID</th>
                  <th className="py-3 px-4">Name &amp; Email</th>
                  <th className="py-3 px-4">Registered</th>
                  <th className="py-3 px-4">Last Login &amp; Method</th>
                  <th className="py-3 px-4">Device / Browser</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Tier</th>
                  <th className="py-3 px-4">Deposits</th>
                  <th className="py-3 px-4">Withdrawals</th>
                  <th className="py-3 px-4">Investments</th>
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10">
                {filteredUsers.map((u) => (
                  <tr
                    key={u.id}
                    onClick={() => void loadUserDossier(u.accountCode)}
                    className={`cursor-pointer hover:bg-white/[0.03] transition-colors ${
                      selectedDossier?.user.id === u.id ? 'bg-[#D4AF37]/[0.07]' : ''
                    }`}
                  >
                    <td className="py-3 px-4 font-mono text-[#F5E1A4] whitespace-nowrap font-semibold">
                      {u.accountCode}
                    </td>
                    <td className="py-3 px-4 min-w-[180px]">
                      <span className="font-semibold text-white block">{u.fullName}</span>
                      <span className="text-[#9CA3AF] block">{u.email}</span>
                      <span className="text-[10px] font-mono text-[#9CA3AF] uppercase">
                        {u.role} · {u.providers.join('/')}
                      </span>
                    </td>
                    <td className="py-3 px-4 font-mono text-[11px] text-[#D1D5DB] whitespace-nowrap">
                      {new Date(u.createdAt).toLocaleDateString()}
                      <span className="block text-[10px] text-[#9CA3AF]">
                        {new Date(u.createdAt).toLocaleTimeString()}
                      </span>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      {u.lastLoginAt ? (
                        <>
                          <span className="font-mono text-[11px] text-white block">
                            {new Date(u.lastLoginAt).toLocaleDateString()}
                          </span>
                          <span className="text-[10px] font-mono text-[#F5E1A4] uppercase">
                            {new Date(u.lastLoginAt).toLocaleTimeString()} · {u.lastLoginMethod || 'email'}
                          </span>
                        </>
                      ) : (
                        <span className="text-[11px] text-[#9CA3AF]">No logins yet</span>
                      )}
                    </td>
                    <td className="py-3 px-4 max-w-[190px]">
                      {u.lastDeviceLabel ? (
                        <>
                          <span className="text-[#D1D5DB] block truncate" title={u.lastDeviceLabel}>
                            {u.lastDeviceLabel}
                          </span>
                          <span className="text-[10px] font-mono text-[#9CA3AF] uppercase">
                            {u.lastDeviceCategory || 'unknown'}
                          </span>
                        </>
                      ) : (
                        <span className="text-[11px] text-[#9CA3AF]">—</span>
                      )}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap space-y-1">
                      <span
                        className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                          u.accountStatus === 'suspended'
                            ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                            : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                        }`}
                      >
                        {u.accountStatus === 'suspended' ? 'Suspended' : 'Active'}
                      </span>
                      <span
                        className={`block text-[10px] font-semibold ${
                          u.emailVerified ? 'text-emerald-400' : 'text-amber-300'
                        }`}
                      >
                        {u.emailVerified ? 'Verified' : 'Pending Verification'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-[#F5E1A4] font-medium whitespace-nowrap">
                      <span className="block">{u.unlockedTier > 0 ? `Tier ${u.unlockedTier}` : 'Standard (T0)'}</span>
                      <span className="text-[10px] text-[#9CA3AF]">
                        Elig: T{u.eligibleTier}
                      </span>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap font-mono">
                      <span className="text-emerald-400 block tabular-nums">
                        ${u.verifiedDepositUsd.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                      </span>
                      <span className="text-[10px] font-sans text-[#9CA3AF] block">
                        {u.depositCount} dep{u.latestDepositStatus ? ` · ${u.latestDepositStatus}` : ''}
                      </span>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span className="text-white font-mono block">
                        {u.withdrawalCount} req
                        {u.pendingWithdrawalCount > 0 && (
                          <span className="text-amber-300 ml-1">({u.pendingWithdrawalCount} pend)</span>
                        )}
                      </span>
                      <span className="text-[10px] text-[#9CA3AF]">
                        {u.latestWithdrawalStatus || 'None'}
                      </span>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span className="text-white font-mono block">
                        {u.investmentCount} ({u.activeInvestmentCount} act)
                      </span>
                      <span className="text-[10px] text-[#9CA3AF]">
                        {u.latestInvestmentStatus || 'None'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void loadUserDossier(u.accountCode);
                        }}
                        className="px-3 py-1.5 rounded-lg border border-[#D4AF37]/45 text-[#F5E1A4] hover:bg-[#D4AF37]/15 font-semibold"
                      >
                        Manage
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB: INSTANT DEPOSIT NOTIFICATIONS & ATTRIBUTION QUEUE */}
      {tab === 'deposit_alerts' && data && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <BellRing className="w-4 h-4 text-[#D4AF37]" />
              <h3 className="text-base font-semibold text-white">
                Instant Deposit Notifications &amp; Blockchain Vault Scanner
              </h3>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void handleMarkDepositAlertsRead()}
                className="min-h-[38px] px-3.5 rounded-lg border border-white/15 text-xs text-[#D1D5DB] hover:text-white"
              >
                Mark Notifications Read
              </button>
              <button
                type="button"
                disabled={scanBusy}
                onClick={() => void handleScanVaults()}
                className="min-h-[38px] px-4 rounded-lg bg-[#D4AF37] hover:bg-[#E5C65C] disabled:opacity-50 text-[#070709] text-xs font-bold inline-flex items-center gap-1.5"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${scanBusy ? 'animate-spin' : ''}`} />
                {scanBusy ? 'Scanning Vaults...' : 'Scan Vault Addresses Now'}
              </button>
            </div>
          </div>

          {/* Instant Admin Deposit Alerts Feed */}
          <div className="rounded-xl border border-white/10 bg-[#101116] overflow-x-auto">
            <div className="px-5 py-3.5 border-b border-white/10">
              <h4 className="text-sm font-semibold text-[#F5E1A4]">
                Inbound Deposit Alerts ({data.adminDepositNotifications.length})
              </h4>
            </div>
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-white/10 bg-[#0B0C10] text-[#9CA3AF]">
                  <th className="py-3 px-4">Reference &amp; Detected</th>
                  <th className="py-3 px-4">User ID</th>
                  <th className="py-3 px-4">Asset &amp; Amount</th>
                  <th className="py-3 px-4">Destination &amp; Tx Hash</th>
                  <th className="py-3 px-4">Tier</th>
                  <th className="py-3 px-4">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10">
                {data.adminDepositNotifications.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-[#9CA3AF]">
                      No inbound vault notifications logged yet. Click &ldquo;Scan Vault Addresses Now&rdquo; to poll live chain activity.
                    </td>
                  </tr>
                ) : (
                  data.adminDepositNotifications.map((n) => (
                    <tr key={n.id} className={!n.isRead ? 'bg-[#D4AF37]/[0.05]' : ''}>
                      <td className="py-3 px-4">
                        <span className="font-mono text-[#F5E1A4] block">{n.reference}</span>
                        <span className="text-[11px] text-[#9CA3AF] font-mono">
                          {new Date(n.detectedAt).toLocaleString()}
                        </span>
                      </td>
                      <td className="py-3 px-4 font-mono">
                        {n.userAccountCode ? (
                          <span className="text-emerald-400">{n.userAccountCode}</span>
                        ) : (
                          <span className="text-amber-300">Unmatched Review</span>
                        )}
                      </td>
                      <td className="py-3 px-4 font-mono">
                        <span className="text-white font-bold block">
                          {n.amount} {n.ticker}
                        </span>
                        <span className="text-[11px] text-[#9CA3AF]">
                          {n.estimatedUsdValue !== null
                            ? `~$${n.estimatedUsdValue.toFixed(2)} USD`
                            : n.network}
                        </span>
                      </td>
                      <td className="py-3 px-4 max-w-xs">
                        <code className="text-[10px] font-mono text-[#9CA3AF] break-all block">
                          To: {n.destinationAddress}
                        </code>
                        {n.txHash && (
                          <code className="text-[10px] font-mono text-[#F5E1A4] break-all block">
                            Tx: {n.txHash}
                          </code>
                        )}
                      </td>
                      <td className="py-3 px-4 text-[#D1D5DB]">
                        {n.selectedTier > 0 ? `Tier ${n.selectedTier}` : 'General'}
                      </td>
                      <td className="py-3 px-4">
                        <span className="font-semibold text-white block">
                          {n.verificationStatus}
                        </span>
                        <span className="text-[11px] text-[#9CA3AF]">{n.confirmationStatus}</span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* Deposit Attribution & Crediting Queue */}
          <div className="rounded-xl border border-white/10 bg-[#101116] overflow-x-auto">
            <div className="px-5 py-3.5 border-b border-white/10">
              <h4 className="text-sm font-semibold text-white">
                Deposit Attribution &amp; Verification Queue ({data.depositRequests.length})
              </h4>
            </div>
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-white/10 bg-[#0B0C10] text-[#9CA3AF]">
                  <th className="py-3 px-4">Reference &amp; Asset</th>
                  <th className="py-3 px-4">Attributed User</th>
                  <th className="py-3 px-4">Amount &amp; Confs</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Admin Attribution / Credit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10">
                {data.depositRequests.map((dep) => (
                  <tr key={dep.id}>
                    <td className="py-3 px-4">
                      <span className="font-mono text-[#F5E1A4] block">{dep.reference}</span>
                      <span className="text-[#9CA3AF]">
                        {dep.ticker} ({dep.network})
                      </span>
                    </td>
                    <td className="py-3 px-4 font-mono">
                      {dep.userAccountCode ? (
                        <span className="text-white">
                          {dep.userAccountCode}
                          <span className="block text-[10px] text-[#9CA3AF] font-sans">
                            {dep.userEmail}
                          </span>
                        </span>
                      ) : (
                        <span className="text-amber-300">Unmatched Deposit</span>
                      )}
                    </td>
                    <td className="py-3 px-4 font-mono">
                      <span className="text-white block">
                        {dep.verifiedAmount ?? dep.intendedAmount ?? '—'} {dep.ticker}
                      </span>
                      <span className="text-[11px] text-[#9CA3AF]">
                        {dep.confirmations}/{dep.requiredConfirmations} confs
                      </span>
                    </td>
                    <td className="py-3 px-4">
                      <span className="font-semibold text-[#F5E1A4] block">
                        {dep.verificationStatus}
                      </span>
                      {dep.reviewNote && (
                        <span className="text-[11px] text-[#9CA3AF] block max-w-xs">
                          {dep.reviewNote}
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 min-w-[260px]">
                      {dep.verificationStatus !== 'Deposit credited' &&
                      dep.verificationStatus !== 'Deposit rejected or requiring investigation' ? (
                        <div className="space-y-1.5">
                          <div className="grid grid-cols-2 gap-1.5">
                            <input
                              type="text"
                              value={creditTargetById[dep.id] ?? dep.userAccountCode ?? ''}
                              onChange={(e) =>
                                setCreditTargetById((p) => ({ ...p, [dep.id]: e.target.value }))
                              }
                              placeholder="CCI User ID (e.g. CCI-100001)"
                              className="px-2 py-1 rounded border border-white/15 bg-[#08090C] font-mono text-[11px] text-white"
                            />
                            <input
                              type="text"
                              value={creditReasonById[dep.id] ?? ''}
                              onChange={(e) =>
                                setCreditReasonById((p) => ({ ...p, [dep.id]: e.target.value }))
                              }
                              placeholder="Review note / reason"
                              className="px-2 py-1 rounded border border-white/15 bg-[#08090C] text-[11px] text-white"
                            />
                          </div>
                          <div className="flex gap-1.5">
                            <button
                              type="button"
                              disabled={depositBusyId === dep.id || !dep.txHash}
                              onClick={() => void handleAdminCreditDeposit(dep)}
                              className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-45 text-white font-semibold"
                            >
                              Verify &amp; Credit
                            </button>
                            <button
                              type="button"
                              disabled={depositBusyId === dep.id}
                              onClick={() => void handleAdminRejectDeposit(dep)}
                              className="px-2.5 py-1 rounded bg-rose-700 hover:bg-rose-600 text-white font-semibold"
                            >
                              Investigate / Reject
                            </button>
                          </div>
                        </div>
                      ) : (
                        <span className="text-[11px] font-mono text-[#9CA3AF]">
                          {dep.creditedAt
                            ? `Credited ${new Date(dep.creditedAt).toLocaleString()}`
                            : 'Closed'}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB: 24/7 CUSTOMER CARE SUPPORT DESK */}
      {tab === 'support_desk' && data && (
        <div className="space-y-5">
          <div className="rounded-xl border border-white/10 bg-[#101116] p-5 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-2.5">
              <Headphones className="w-5 h-5 text-[#D4AF37]" />
              <div>
                <h3 className="text-base font-semibold text-white">
                  24/7 Customer Care Support Desk
                </h3>
                <p className="text-xs text-[#9CA3AF]">
                  Review escalated client conversations, respond as a Human Support Agent, and
                  update live agent availability. Alerts &amp; replies route via{' '}
                  <a
                    href={`mailto:${data.platformSettings.officialContactEmail}`}
                    className="font-mono text-[#F5E1A4] underline underline-offset-2"
                  >
                    {data.platformSettings.officialContactEmail}
                  </a>
                  .
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void handleToggleHumanSupport()}
              className={`min-h-[38px] px-4 rounded-lg text-xs font-bold inline-flex items-center gap-2 ${
                data.platformSettings.humanSupportAvailable
                  ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                  : 'border border-amber-500/50 text-amber-300'
              }`}
            >
              <UserCheck className="w-4 h-4" />
              Human Agents:{' '}
              {data.platformSettings.humanSupportAvailable ? 'ONLINE (Click to Set Offline)' : 'OFFLINE (Click to Go Online)'}
            </button>
          </div>

          <div className="space-y-4">
            {data.supportTickets.length === 0 ? (
              <div className="rounded-xl border border-white/10 bg-[#101116] p-8 text-center text-xs text-[#9CA3AF]">
                No customer care support tickets yet.
              </div>
            ) : (
              data.supportTickets.map((t) => (
                <div
                  key={t.id}
                  className="rounded-xl border border-white/10 bg-[#101116] p-5 space-y-4 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
                    <div>
                      <span className="font-mono text-[#F5E1A4] font-bold">{t.ticketNumber}</span>
                      <span className="text-white font-semibold ml-2">{t.subject}</span>
                      <span className="text-[#9CA3AF] ml-2">
                        · {t.customerName || t.userName || 'Client'} (
                        {t.submittedAccountCode || t.userAccountCode || 'Guest'} ·{' '}
                        {t.userEmail || 'Unknown'}) · {t.category}
                      </span>
                    </div>
                    <span
                      className={`font-bold uppercase text-[11px] ${
                        t.status === 'escalated_human'
                          ? 'text-amber-300'
                          : t.status === 'resolved'
                            ? 'text-emerald-400'
                            : 'text-[#D4AF37]'
                      }`}
                    >
                      {t.status}
                    </span>
                  </div>

                  <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                    {t.messages.map((m) => (
                      <div
                        key={m.id}
                        className={`rounded-lg p-3 border ${
                          m.senderRole === 'human_agent'
                            ? 'border-emerald-500/35 bg-emerald-950/25'
                            : m.isAiGenerated
                              ? 'border-white/10 bg-[#15171F]'
                              : 'border-[#D4AF37]/30 bg-[#14120B]'
                        }`}
                      >
                        <div className="flex justify-between text-[10px] text-[#9CA3AF] mb-1">
                          <span className="font-semibold text-[#F5E1A4]">{m.senderLabel}</span>
                          <span>{new Date(m.createdAt).toLocaleString()}</span>
                        </div>
                        <p className="text-[#E5E7EB] whitespace-pre-wrap">{m.content}</p>
                      </div>
                    ))}
                  </div>

                  {t.attachments && t.attachments.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <span className="text-[11px] text-[#9CA3AF]">Attachments:</span>
                      {t.attachments.map((att) => (
                        <button
                          key={att.id}
                          type="button"
                          onClick={() => void handleDownloadSupportAttachment(att.id, att.filename)}
                          className="px-2.5 py-1 rounded-lg border border-[#D4AF37]/35 bg-[#15130B] hover:border-[#D4AF37] text-[11px] text-[#F5E1A4] inline-flex items-center gap-1.5"
                        >
                          <Download className="w-3 h-3" />
                          <span>
                            {att.filename} ({Math.max(1, Math.round(att.sizeBytes / 1024))} KB)
                          </span>
                        </button>
                      ))}
                    </div>
                  )}

                  <div className="flex flex-col sm:flex-row gap-2 pt-2 border-t border-white/10">
                    <input
                      type="text"
                      value={supportReplies[t.id] || ''}
                      onChange={(e) =>
                        setSupportReplies((p) => ({ ...p, [t.id]: e.target.value }))
                      }
                      placeholder="Write official Human Support Agent reply..."
                      className="flex-1 min-h-[38px] px-3 rounded-lg border border-white/15 bg-[#08090C] text-white"
                    />
                    <select
                      value={supportStatusById[t.id] || 'escalated_human'}
                      onChange={(e) =>
                        setSupportStatusById((p) => ({ ...p, [t.id]: e.target.value }))
                      }
                      className="min-h-[38px] px-2.5 rounded-lg border border-white/15 bg-[#08090C] text-white"
                    >
                      <option value="escalated_human">Keep Open (Agent Replied)</option>
                      <option value="resolved">Mark Resolved</option>
                    </select>
                    <button
                      type="button"
                      disabled={supportBusyId === t.id}
                      onClick={() => void handleSupportReply(t.id)}
                      className="min-h-[38px] px-4 rounded-lg bg-[#D4AF37] hover:bg-[#E5C65C] text-[#070709] font-bold whitespace-nowrap"
                    >
                      {supportBusyId === t.id ? 'Sending...' : 'Send Agent Reply'}
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* TAB 2: INVESTMENTS MANAGEMENT */}
      {tab === 'investments' && data && (
        <div className="space-y-4">
          <div className="flex items-center gap-2">
            <Briefcase className="w-4 h-4 text-[#D4AF37]" />
            <h3 className="text-base font-semibold text-white">
              Client Investment Positions &amp; Custody Lifecycle
            </h3>
          </div>
          <div className="rounded-xl border border-white/10 bg-[#101116] overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-white/10 bg-[#0B0C10] text-[#9CA3AF]">
                  <th className="py-3 px-4">Reference &amp; User</th>
                  <th className="py-3 px-4">Asset &amp; Principal</th>
                  <th className="py-3 px-4">Terms &amp; Projection</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Custody Settlement Controls</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10">
                {data.investments.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-[#9CA3AF]">
                      No client investment positions submitted yet.
                    </td>
                  </tr>
                ) : (
                  data.investments.map((inv) => (
                    <tr key={inv.id} className="hover:bg-white/[0.02]">
                      <td className="py-3 px-4">
                        <span className="font-mono text-[#F5E1A4] block">{inv.reference}</span>
                        <span className="text-white block">{inv.userName}</span>
                        <span className="text-[#9CA3AF]">{inv.userEmail}</span>
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2">
                          <CryptoAssetIcon ticker={inv.ticker} size={22} />
                          <div>
                            <span className="font-mono font-bold text-white block tabular-nums">
                              ${inv.principalUsd.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                            </span>
                            <span className="font-mono text-[11px] text-[#9CA3AF]">
                              {inv.assetAmount.toFixed(6)} {inv.ticker}
                            </span>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-4 text-[#D1D5DB]">
                        <span className="block">
                          {inv.durationMonths} mo · {inv.interestMethod} ({inv.dailyRateMode})
                        </span>
                        <span className="text-[11px] font-mono text-amber-300">
                          Est. Return: +${inv.estimatedReturnUsd.toFixed(2)} · Realised: $
                          {inv.realisedEarningsUsd.toFixed(2)}
                        </span>
                      </td>
                      <td className="py-3 px-4 font-semibold text-[#F5E1A4]">{inv.status}</td>
                      <td className="py-3 px-4 min-w-[260px]">
                        {inv.status === 'Pending' || inv.status === 'Active' ? (
                          <div className="space-y-2">
                            <div className="grid grid-cols-2 gap-1.5">
                              <input
                                type="number"
                                step="0.01"
                                min="0"
                                value={invEarnings[inv.id] ?? ''}
                                onChange={(e) =>
                                  setInvEarnings((p) => ({ ...p, [inv.id]: e.target.value }))
                                }
                                placeholder="Realised USD (Maturity)"
                                className="px-2 py-1 rounded border border-white/15 bg-[#08090C] font-mono text-[11px] text-white"
                              />
                              <input
                                type="text"
                                value={invSourceNotes[inv.id] ?? ''}
                                onChange={(e) =>
                                  setInvSourceNotes((p) => ({ ...p, [inv.id]: e.target.value }))
                                }
                                placeholder="Supporting source ref"
                                className="px-2 py-1 rounded border border-white/15 bg-[#08090C] text-[11px] text-white"
                              />
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {inv.status === 'Pending' && (
                                <button
                                  type="button"
                                  disabled={invBusyId === inv.id}
                                  onClick={() => void handleInvestmentAction(inv.id, 'Active')}
                                  className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-semibold"
                                >
                                  Activate
                                </button>
                              )}
                              {inv.status === 'Active' && (
                                <button
                                  type="button"
                                  disabled={invBusyId === inv.id}
                                  onClick={() => void handleInvestmentAction(inv.id, 'Matured')}
                                  className="px-2.5 py-1 rounded bg-[#D4AF37] hover:bg-[#E5C65C] text-[#070709] font-semibold"
                                >
                                  Settle / Mature
                                </button>
                              )}
                              <button
                                type="button"
                                disabled={invBusyId === inv.id}
                                onClick={() => void handleInvestmentAction(inv.id, 'Cancelled')}
                                className="px-2.5 py-1 rounded bg-rose-700 hover:bg-rose-600 text-white font-semibold"
                              >
                                Cancel &amp; Refund
                              </button>
                            </div>
                          </div>
                        ) : (
                          <span className="text-[#9CA3AF]">
                            {inv.supportingSourceNote || 'Settled / Closed'}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 4: PLATFORM SETTINGS + AUTH & EMAIL DIAGNOSTICS */}
      {tab === 'settings' && settingsDraft && (
        <div className="space-y-6">
        <form
          onSubmit={handleSaveSettings}
          className="rounded-xl border border-white/10 bg-[#101116] p-6 space-y-6"
        >
          <div className="flex items-center justify-between flex-wrap gap-3 border-b border-white/10 pb-4">
            <div className="flex items-center gap-2">
              <Settings className="w-4 h-4 text-[#D4AF37]" />
              <h3 className="text-base font-semibold text-white">
                Account Tier &amp; Investment Formula Configuration
              </h3>
            </div>
            <span className="text-xs text-amber-300">
              Changes apply only to future calculations; existing investments retain original terms.
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5 text-xs">
            <div className="space-y-3 rounded-xl border border-white/10 bg-[#0A0B0F] p-4">
              <p className="font-semibold text-[#F5E1A4]">Account Tier Rules</p>
              <div>
                <label className="block text-[#9CA3AF] mb-1">Qualification Mode</label>
                <select
                  value={settingsDraft.tierQualificationMode}
                  onChange={(e) =>
                    setSettingsDraft({
                      ...settingsDraft,
                      tierQualificationMode: e.target.value as
                        | 'cumulative_deposits'
                        | 'current_qualifying_balance',
                    })
                  }
                  className="w-full min-h-[38px] px-2.5 rounded-lg border border-white/15 bg-[#08090C] text-white"
                >
                  <option value="cumulative_deposits">Cumulative Verified Deposits</option>
                  <option value="current_qualifying_balance">Current Qualifying Real Balance</option>
                </select>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-[#9CA3AF] mb-1">Tier 1 ($)</label>
                  <input
                    type="number"
                    value={settingsDraft.tier1ThresholdUsd}
                    onChange={(e) =>
                      setSettingsDraft({
                        ...settingsDraft,
                        tier1ThresholdUsd: Number(e.target.value),
                      })
                    }
                    className="w-full min-h-[38px] px-2 rounded-lg border border-white/15 bg-[#08090C] font-mono text-white"
                  />
                </div>
                <div>
                  <label className="block text-[#9CA3AF] mb-1">Tier 2 ($)</label>
                  <input
                    type="number"
                    value={settingsDraft.tier2ThresholdUsd}
                    onChange={(e) =>
                      setSettingsDraft({
                        ...settingsDraft,
                        tier2ThresholdUsd: Number(e.target.value),
                      })
                    }
                    className="w-full min-h-[38px] px-2 rounded-lg border border-white/15 bg-[#08090C] font-mono text-white"
                  />
                </div>
                <div>
                  <label className="block text-[#9CA3AF] mb-1">Tier 3 ($)</label>
                  <input
                    type="number"
                    value={settingsDraft.tier3ThresholdUsd}
                    onChange={(e) =>
                      setSettingsDraft({
                        ...settingsDraft,
                        tier3ThresholdUsd: Number(e.target.value),
                      })
                    }
                    className="w-full min-h-[38px] px-2 rounded-lg border border-white/15 bg-[#08090C] font-mono text-white"
                  />
                </div>
              </div>
            </div>

            <div className="space-y-3 rounded-xl border border-white/10 bg-[#0A0B0F] p-4">
              <p className="font-semibold text-[#F5E1A4]">Investment Formula &amp; Limits</p>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[#9CA3AF] mb-1">Daily Rate Interpretation</label>
                  <select
                    value={settingsDraft.dailyRateMode}
                    onChange={(e) =>
                      setSettingsDraft({
                        ...settingsDraft,
                        dailyRateMode: e.target.value as 'percent_0_02' | 'decimal_0_02',
                      })
                    }
                    className="w-full min-h-[38px] px-2 rounded-lg border border-white/15 bg-[#08090C] text-white"
                  >
                    <option value="percent_0_02">0.05% / day (0.0005)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[#9CA3AF] mb-1">Interest Method</label>
                  <select
                    value={settingsDraft.interestMethod}
                    onChange={(e) =>
                      setSettingsDraft({
                        ...settingsDraft,
                        interestMethod: e.target.value as 'simple' | 'compound',
                      })
                    }
                    className="w-full min-h-[38px] px-2 rounded-lg border border-white/15 bg-[#08090C] text-white"
                  >
                    <option value="simple">Simple Interest</option>
                    <option value="compound">Compound Daily</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-[#9CA3AF] mb-1">Min ($)</label>
                  <input
                    type="number"
                    value={settingsDraft.minInvestmentUsd}
                    onChange={(e) =>
                      setSettingsDraft({
                        ...settingsDraft,
                        minInvestmentUsd: Number(e.target.value),
                      })
                    }
                    className="w-full min-h-[38px] px-2 rounded-lg border border-white/15 bg-[#08090C] font-mono text-white"
                  />
                </div>
                <div>
                  <label className="block text-[#9CA3AF] mb-1">Max ($)</label>
                  <input
                    type="number"
                    value={settingsDraft.maxInvestmentUsd}
                    onChange={(e) =>
                      setSettingsDraft({
                        ...settingsDraft,
                        maxInvestmentUsd: Number(e.target.value),
                      })
                    }
                    className="w-full min-h-[38px] px-2 rounded-lg border border-white/15 bg-[#08090C] font-mono text-white"
                  />
                </div>
                <div>
                  <label className="block text-[#9CA3AF] mb-1">Fee (%)</label>
                  <input
                    type="number"
                    step="0.1"
                    value={settingsDraft.investmentFeePercent}
                    onChange={(e) =>
                      setSettingsDraft({
                        ...settingsDraft,
                        investmentFeePercent: Number(e.target.value),
                      })
                    }
                    className="w-full min-h-[38px] px-2 rounded-lg border border-white/15 bg-[#08090C] font-mono text-white"
                  />
                </div>
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-[#D4AF37]/25 bg-[#0A0B0F] p-4 space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-semibold text-[#F5E1A4] inline-flex items-center gap-1.5">
                <Mail className="w-3.5 h-3.5" />
                Official Website Contact &amp; Admin Notification Emails
              </p>
              <span className="text-[11px] text-[#9CA3AF]">
                Configures public Contact Us &amp; alert routing only (does not alter admin login privileges)
              </span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-[#9CA3AF] mb-1">
                  Official Contact Email (Customer-Facing Contact Us &amp; Replies)
                </label>
                <input
                  type="email"
                  required
                  value={settingsDraft.officialContactEmail}
                  onChange={(e) =>
                    setSettingsDraft({
                      ...settingsDraft,
                      officialContactEmail: e.target.value,
                    })
                  }
                  className="w-full min-h-[38px] px-3 rounded-lg border border-white/15 bg-[#08090C] font-mono text-white"
                />
              </div>
              <div>
                <label className="block text-[#9CA3AF] mb-1">
                  Admin Notification Recipient (Deposits, Withdrawals, Support, Security)
                </label>
                <input
                  type="email"
                  required
                  value={settingsDraft.adminNotificationEmail}
                  onChange={(e) =>
                    setSettingsDraft({
                      ...settingsDraft,
                      adminNotificationEmail: e.target.value,
                    })
                  }
                  className="w-full min-h-[38px] px-3 rounded-lg border border-white/15 bg-[#08090C] font-mono text-white"
                />
              </div>
            </div>
          </div>

          <button
            type="submit"
            disabled={settingsBusy}
            className="min-h-[44px] px-6 rounded-lg bg-[#D4AF37] hover:bg-[#E5C65C] text-[#070709] text-xs font-bold"
          >
            {settingsBusy ? 'Saving Configuration...' : 'Save Platform Rules'}
          </button>
        </form>

        <section className="rounded-xl border border-[#D4AF37]/30 bg-[#101116] p-6 space-y-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
            <div className="flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-[#D4AF37]" />
              <h3 className="text-base font-semibold text-white">
                Administrator Account Login Email (Verified Change)
              </h3>
            </div>
            <span className="font-mono text-[#F5E1A4]">
              Active Admin: {data?.authOverview?.designatedAdminLoginEmail || 'cryptocloudinvestment18@gmail.com'}
            </span>
          </div>

          <p className="text-[#9CA3AF]">
            Updating the primary administrator login identifier requires your current password (and 2FA if active) plus
            a 6-digit verification code sent to the new address. All permissions, balances, Admin Demo Sandbox funds, and
            audit history are preserved.
          </p>

          {adminEmailNotice && (
            <div
              className={`rounded-lg border px-3 py-2 text-xs ${
                adminEmailNotice.ok
                  ? 'border-emerald-500/40 bg-emerald-950/30 text-emerald-200'
                  : 'border-amber-500/40 bg-amber-950/30 text-amber-200'
              }`}
            >
              {adminEmailNotice.text}
            </div>
          )}

          {!adminChangeRequestId ? (
            <form onSubmit={handleRequestAdminEmailChange} className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <label className="block text-[#9CA3AF] mb-1">New Administrator Email</label>
                <input
                  type="email"
                  required
                  value={newAdminEmail}
                  onChange={(e) => setNewAdminEmail(e.target.value)}
                  placeholder="owner@domain.com"
                  className="w-full min-h-[38px] px-3 rounded-lg border border-white/15 bg-[#08090C] font-mono text-white"
                />
              </div>
              <div>
                <label className="block text-[#9CA3AF] mb-1">Current Admin Password</label>
                <input
                  type="password"
                  required
                  value={adminChangePassword}
                  onChange={(e) => setAdminChangePassword(e.target.value)}
                  placeholder="Enter current password"
                  className="w-full min-h-[38px] px-3 rounded-lg border border-white/15 bg-[#08090C] text-white"
                />
              </div>
              <div>
                <label className="block text-[#9CA3AF] mb-1">2FA Code (if enabled)</label>
                <input
                  type="text"
                  value={adminChangeTotp}
                  onChange={(e) => setAdminChangeTotp(e.target.value)}
                  placeholder="6-digit TOTP (optional)"
                  className="w-full min-h-[38px] px-3 rounded-lg border border-white/15 bg-[#08090C] font-mono text-white"
                />
              </div>
              <div className="md:col-span-3 flex items-center justify-between flex-wrap gap-3 pt-1">
                <label className="inline-flex items-center gap-2 text-[#D1D5DB] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={syncContactOnEmailChange}
                    onChange={(e) => setSyncContactOnEmailChange(e.target.checked)}
                    className="accent-[#D4AF37]"
                  />
                  <span>Also update Official Contact &amp; Admin Notification Email to match</span>
                </label>
                <button
                  type="submit"
                  disabled={adminEmailChangeBusy}
                  className="min-h-[40px] px-5 rounded-lg bg-[#D4AF37] hover:bg-[#E5C65C] disabled:opacity-50 text-[#070709] font-bold"
                >
                  {adminEmailChangeBusy ? 'Sending Code...' : 'Send Verification Code'}
                </button>
              </div>
            </form>
          ) : (
            <form onSubmit={handleConfirmAdminEmailChange} className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
              <div>
                <label className="block text-[#9CA3AF] mb-1">6-Digit Code Sent to New Email</label>
                <input
                  type="text"
                  required
                  pattern="\d{6}"
                  maxLength={6}
                  value={adminChangeCode}
                  onChange={(e) => setAdminChangeCode(e.target.value)}
                  placeholder="123456"
                  className="w-full min-h-[38px] px-3 rounded-lg border border-white/15 bg-[#08090C] font-mono text-white"
                />
              </div>
              <div className="md:col-span-2 flex flex-wrap gap-2">
                <button
                  type="submit"
                  disabled={adminEmailChangeBusy}
                  className="min-h-[38px] px-5 rounded-lg bg-[#D4AF37] hover:bg-[#E5C65C] disabled:opacity-50 text-[#070709] font-bold"
                >
                  {adminEmailChangeBusy ? 'Verifying...' : 'Confirm & Update Admin Email'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAdminChangeRequestId(null);
                    setAdminChangeCode('');
                    setAdminEmailNotice(null);
                  }}
                  className="min-h-[38px] px-4 rounded-lg border border-white/15 text-[#C7CDD8] hover:bg-white/5"
                >
                  Cancel
                </button>
              </div>
            </form>
          )}
        </section>

        {data?.authOverview && (
          <section className="rounded-xl border border-[#D4AF37]/30 bg-[#101116] p-6 space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
              <div className="flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-[#D4AF37]" />
                <h3 className="text-base font-semibold text-white">
                  Google OAuth, Sign in with Apple &amp; Welcome Email Diagnostics
                </h3>
              </div>
              <span className="text-xs text-[#9CA3AF]">
                Authorized origins &amp; callbacks cover both Development and Shared domains
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
              <div className="rounded-xl border border-white/10 bg-[#0A0B0F] p-4 space-y-2">
                <p className="font-semibold text-[#F5E1A4]">Google OAuth 2.0 / OIDC</p>
                <p className="text-[#C7CDD8]">
                  Client ID:{' '}
                  <strong className={data.authOverview.googleClientIdConfigured ? 'text-emerald-400' : 'text-amber-300'}>
                    {data.authOverview.googleClientIdConfigured ? 'Configured' : 'Missing'}
                  </strong>
                </p>
                <p className="text-[#C7CDD8]">
                  Client Secret:{' '}
                  <strong className={data.authOverview.googleClientSecretConfigured ? 'text-emerald-400' : 'text-amber-300'}>
                    {data.authOverview.googleClientSecretConfigured ? 'Configured' : 'Missing'}
                  </strong>
                </p>
                <p className="text-[#9CA3AF]">
                  PKCE (S256), Nonce, and <code className="font-mono text-white">prompt=select_account</code> active when ready.
                </p>
              </div>

              <div className="rounded-xl border border-white/10 bg-[#0A0B0F] p-4 space-y-2">
                <p className="font-semibold text-[#F5E1A4]">Sign in with Apple</p>
                <p className="text-[#C7CDD8]">
                  Services ID:{' '}
                  <strong className={data.authOverview.appleClientIdConfigured ? 'text-emerald-400' : 'text-amber-300'}>
                    {data.authOverview.appleClientIdConfigured ? 'Configured' : 'Missing'}
                  </strong>
                </p>
                <p className="text-[#C7CDD8]">
                  Team / Key / Private Key:{' '}
                  <strong
                    className={
                      data.authOverview.appleTeamIdConfigured &&
                      data.authOverview.appleKeyIdConfigured &&
                      data.authOverview.applePrivateKeyConfigured
                        ? 'text-emerald-400'
                        : 'text-amber-300'
                    }
                  >
                    {data.authOverview.appleTeamIdConfigured &&
                    data.authOverview.appleKeyIdConfigured &&
                    data.authOverview.applePrivateKeyConfigured
                      ? 'All Configured'
                      : 'Incomplete'}
                  </strong>
                </p>
                <p className="text-[#C7CDD8]">
                  Domain Assoc File:{' '}
                  <strong className={data.authOverview.appleDomainAssociationConfigured ? 'text-emerald-400' : 'text-[#9CA3AF]'}>
                    {data.authOverview.appleDomainAssociationConfigured ? 'Active' : 'Not Set'}
                  </strong>
                </p>
              </div>

              <div className="rounded-xl border border-white/10 bg-[#0A0B0F] p-4 space-y-2">
                <p className="font-semibold text-[#F5E1A4] inline-flex items-center gap-1.5">
                  <Mail className="w-3.5 h-3.5" />
                  Transactional &amp; Admin Notification Email
                </p>
                <p className="text-[#C7CDD8]">
                  Transport:{' '}
                  <strong
                    className={
                      data.authOverview.emailProvider !== 'none' && !data.authOverview.emailProviderDiagnostic
                        ? 'text-emerald-400 uppercase'
                        : 'text-amber-300'
                    }
                  >
                    {data.authOverview.emailProvider === 'none'
                      ? 'Not Configured (RESEND_API_KEY + MAIL_FROM, SendGrid/Brevo, or SMTP/Gmail App Password needed)'
                      : data.authOverview.emailProvider}
                  </strong>
                </p>
                <p className="text-[#C7CDD8]">
                  Sender (<code className="font-mono">MAIL_FROM</code>):{' '}
                  <strong className={data.authOverview.mailFromConfigured ? 'text-emerald-400 font-mono' : 'text-amber-300'}>
                    {data.authOverview.mailFrom || 'Missing'}
                  </strong>
                </p>
                {data.authOverview.emailProviderDiagnostic && (
                  <p className="text-[11px] text-amber-200 bg-amber-950/35 border border-amber-500/35 rounded-lg p-2">
                    {data.authOverview.emailProviderDiagnostic}
                  </p>
                )}
                <p className="text-[#C7CDD8]">
                  Resend Webhook (<code className="font-mono">/api/webhooks/resend</code>):{' '}
                  <strong className={data.authOverview.resendWebhookConfigured ? 'text-emerald-400' : 'text-[#9CA3AF]'}>
                    {data.authOverview.resendWebhookConfigured ? 'Signed & Active' : 'Optional (RESEND_WEBHOOK_SECRET unset)'}
                  </strong>
                </p>
                <p className="text-[#C7CDD8]">
                  Official Contact &amp; Alerts:{' '}
                  <strong className="font-mono text-[#F5E1A4]">
                    {data.authOverview.adminNotificationEmail || 'cryptocloudinvestment18@gmail.com'}
                  </strong>
                </p>
                <p className="text-[#9CA3AF]">
                  Admin Console Login Account:{' '}
                  <span className="font-mono text-white">
                    {data.authOverview.designatedAdminLoginEmail || 'cryptocloudinvestment18@gmail.com'}
                  </span>
                </p>
                <div className="pt-2 flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={mailVerifyBusy}
                    onClick={() => void handleVerifyMailTransport()}
                    className="px-2.5 py-1.5 rounded-lg border border-[#D4AF37]/40 text-[#F5E1A4] hover:bg-[#D4AF37]/15 text-[11px] font-semibold"
                  >
                    {mailVerifyBusy ? 'Checking...' : 'Verify Mail Transport'}
                  </button>
                  <button
                    type="button"
                    disabled={mailRetryPendingBusy}
                    onClick={() => void handleRetryAllPendingEmails()}
                    className="px-2.5 py-1.5 rounded-lg border border-white/20 text-[#D1D5DB] hover:bg-white/5 text-[11px] font-semibold"
                  >
                    {mailRetryPendingBusy ? 'Retrying...' : 'Retry Queued Emails'}
                  </button>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
              <div className="rounded-xl border border-white/10 bg-[#0A0B0F] p-4 space-y-2">
                <p className="font-semibold text-white">Authorized Google JavaScript Origins &amp; Redirect URIs</p>
                {[...data.authOverview.googleAuthorizedOrigins, ...data.authOverview.googleAuthorizedRedirectUris].map(
                  (uri) => (
                    <div
                      key={uri}
                      className="flex items-center justify-between gap-2 bg-[#07080B] px-2.5 py-1.5 rounded border border-white/10"
                    >
                      <code className="font-mono text-[11px] text-[#F5E1A4] break-all">{uri}</code>
                      <button
                        type="button"
                        onClick={() => void handleCopyAuthUri(uri)}
                        className="text-[#D4AF37] shrink-0"
                        aria-label="Copy Google URI"
                      >
                        {copiedAuthUri === uri ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  ),
                )}
              </div>

              <div className="rounded-xl border border-white/10 bg-[#0A0B0F] p-4 space-y-2">
                <p className="font-semibold text-white">Apple Services ID Return URLs &amp; Verification Endpoint</p>
                {[
                  ...data.authOverview.appleReturnUrls,
                  `${data.authOverview.sharedOrigin}/.well-known/apple-developer-domain-association.txt`,
                ].map((uri) => (
                  <div
                    key={uri}
                    className="flex items-center justify-between gap-2 bg-[#07080B] px-2.5 py-1.5 rounded border border-white/10"
                  >
                    <code className="font-mono text-[11px] text-[#F5E1A4] break-all">{uri}</code>
                    <button
                      type="button"
                      onClick={() => void handleCopyAuthUri(uri)}
                      className="text-[#D4AF37] shrink-0"
                      aria-label="Copy Apple URL"
                    >
                      {copiedAuthUri === uri ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                ))}
              </div>
            </div>

            {/* Persistent Email Delivery Audit Table */}
            <div className="space-y-3">
              <h4 className="text-sm font-semibold text-white">
                Transactional Email Delivery &amp; Retry Audit Log
              </h4>
              <div className="rounded-xl border border-white/10 bg-[#0A0B0F] overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-white/10 text-[#9CA3AF]">
                      <th className="py-2.5 px-3">Recipient</th>
                      <th className="py-2.5 px-3">Type</th>
                      <th className="py-2.5 px-3">Provider</th>
                      <th className="py-2.5 px-3">Status</th>
                      <th className="py-2.5 px-3">Attempts</th>
                      <th className="py-2.5 px-3">Details</th>
                      <th className="py-2.5 px-3">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/10">
                    {data.authOverview.emailDeliveries.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-6 text-center text-[#9CA3AF]">
                          No outbound welcome or security emails recorded yet.
                        </td>
                      </tr>
                    ) : (
                      data.authOverview.emailDeliveries.map((em) => (
                        <tr key={em.id}>
                          <td className="py-2.5 px-3 font-mono text-white">{em.recipientEmail}</td>
                          <td className="py-2.5 px-3 capitalize text-[#F5E1A4]">
                            {em.emailType.replaceAll('_', ' ')}
                          </td>
                          <td className="py-2.5 px-3 uppercase text-[#9CA3AF]">{em.provider}</td>
                          <td className="py-2.5 px-3">
                            <span
                              className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                                em.status === 'sent' || em.status === 'delivered'
                                  ? 'bg-emerald-950/60 text-emerald-300 border border-emerald-500/30'
                                  : em.status === 'retrying'
                                    ? 'bg-amber-950/50 text-amber-200 border border-amber-500/30'
                                    : em.status === 'not_configured'
                                      ? 'bg-white/10 text-[#C7CDD8]'
                                      : 'bg-rose-950/60 text-rose-300 border border-rose-500/30'
                              }`}
                            >
                              {em.status}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 font-mono text-[#D1D5DB]">
                            {em.attempts}/{em.maxAttempts}
                          </td>
                          <td className="py-2.5 px-3 text-[#9CA3AF] max-w-xs truncate">
                            {em.lastError || (em.providerMessageId ? `ID: ${em.providerMessageId}` : em.subject)}
                          </td>
                          <td className="py-2.5 px-3">
                            {em.status !== 'sent' && em.status !== 'delivered' ? (
                              <button
                                type="button"
                                disabled={retryingEmailId === em.id}
                                onClick={() => void handleRetryEmail(em.id)}
                                className="px-2.5 py-1 rounded border border-[#D4AF37]/40 text-[#F5E1A4] hover:bg-[#D4AF37]/15 font-semibold"
                              >
                                {retryingEmailId === em.id ? 'Retrying...' : 'Retry'}
                              </button>
                            ) : em.provider === 'resend' && em.providerMessageId ? (
                              <button
                                type="button"
                                disabled={syncingEmailId === em.id}
                                onClick={() => void handleSyncEmailStatus(em.id)}
                                className="px-2.5 py-1 rounded border border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/15 font-semibold"
                              >
                                {syncingEmailId === em.id ? 'Syncing...' : 'Sync Status'}
                              </button>
                            ) : (
                              <span className="text-emerald-400">
                                {em.status === 'delivered' ? 'Delivered' : 'Accepted'}
                              </span>
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </section>
        )}
        </div>
      )}

      {/* TAB 5: WITHDRAWAL QUEUE */}
      {tab === 'withdrawals' && data && (
        <div className="rounded-xl border border-white/10 bg-[#101116] overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-white/10 bg-[#0B0C10] text-[#9CA3AF]">
                <th className="py-3 px-4">Reference</th>
                <th className="py-3 px-4">User</th>
                <th className="py-3 px-4">Asset &amp; Destination</th>
                <th className="py-3 px-4 text-right">Amount</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Custody Review</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/10">
              {data.withdrawals.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-[#9CA3AF]">
                    No withdrawal requests submitted yet.
                  </td>
                </tr>
              ) : (
                data.withdrawals.map((w) => (
                  <tr key={w.id}>
                    <td className="py-3 px-4 font-mono text-[#F5E1A4]">{w.reference}</td>
                    <td className="py-3 px-4">
                      <span className="text-white block">{w.userName}</span>
                      <span className="text-[#9CA3AF]">{w.userEmail}</span>
                    </td>
                    <td className="py-3 px-4 max-w-xs">
                      <span className="text-white font-semibold block">
                        {w.ticker} ({w.network})
                      </span>
                      <code className="font-mono text-[11px] text-[#9CA3AF] break-all">
                        {w.destinationAddress}
                      </code>
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-white tabular-nums">
                      {w.amount} {w.ticker}
                    </td>
                    <td className="py-3 px-4 capitalize text-[#F5E1A4]">{w.status}</td>
                    <td className="py-3 px-4">
                      {w.status === 'pending_review' ? (
                        <div className="flex flex-col gap-1.5 min-w-[200px]">
                          <input
                            type="text"
                            value={reviewTxHashes[w.id] || ''}
                            onChange={(e) =>
                              setReviewTxHashes((prev) => ({ ...prev, [w.id]: e.target.value }))
                            }
                            placeholder="Broadcast tx hash (optional)"
                            className="px-2.5 py-1 rounded border border-white/15 bg-[#08090C] font-mono text-[11px] text-white"
                          />
                          <div className="flex gap-2">
                            <button
                              type="button"
                              onClick={() => void handleReviewWithdrawal(w.id, 'approve')}
                              className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-semibold"
                            >
                              Approve
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleReviewWithdrawal(w.id, 'reject')}
                              className="px-2.5 py-1 rounded bg-rose-700 hover:bg-rose-600 text-white font-semibold"
                            >
                              Reject
                            </button>
                          </div>
                        </div>
                      ) : (
                        <span className="text-[#9CA3AF]">
                          {w.txHash ? `Hash: ${w.txHash.slice(0, 14)}...` : w.reviewNote || 'Processed'}
                        </span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* TAB 6: WALLET CONFIGURATIONS */}
      {tab === 'wallets' && data && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 space-y-3">
            <div className="flex items-center gap-2">
              <Wallet className="w-4 h-4 text-[#D4AF37]" />
              <h3 className="text-base font-semibold text-white">Configured Vault Wallets</h3>
            </div>
            {data.wallets.map((w) => (
              <div
                key={w.ticker}
                className="rounded-xl border border-white/10 bg-[#101116] p-4 flex items-start justify-between gap-4 text-xs"
              >
                <div className="flex items-start gap-3">
                  <CryptoAssetIcon ticker={w.ticker} size={32} />
                  <div className="space-y-1">
                    <p className="font-semibold text-white">
                      {w.name} ({w.ticker}) · {w.network}
                    </p>
                    <code className="font-mono text-[11px] text-[#F5E1A4] break-all block">
                      {w.address}
                    </code>
                    <p className="text-[#9CA3AF]">
                      Status: <strong className="text-emerald-400 uppercase">{w.status}</strong> ·
                      Confirmations: {w.minConfirmations}
                    </p>
                  </div>
                </div>
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              </div>
            ))}
          </div>

          <form
            onSubmit={handleSaveWallet}
            className="lg:col-span-5 rounded-xl border border-white/10 bg-[#101116] p-6 space-y-3.5"
          >
            <div className="flex items-center gap-2">
              <PlusCircle className="w-4 h-4 text-[#D4AF37]" />
              <h4 className="text-sm font-semibold text-white">Add Future Wallet Configuration</h4>
            </div>
            <p className="text-xs text-[#9CA3AF]">
              Only tested wallets marked Active appear on the client deposit screen. USDT is
              strictly prohibited by policy.
            </p>
            <input
              type="text"
              required
              value={newTicker}
              onChange={(e) => setNewTicker(e.target.value)}
              placeholder="Ticker (e.g. ADA, AVAX)"
              className="w-full min-h-[40px] px-3 rounded-lg border border-white/15 bg-[#08090C] text-xs text-white"
            />
            <input
              type="text"
              required
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Asset Name"
              className="w-full min-h-[40px] px-3 rounded-lg border border-white/15 bg-[#08090C] text-xs text-white"
            />
            <input
              type="text"
              required
              value={newNetwork}
              onChange={(e) => setNewNetwork(e.target.value)}
              placeholder="Network"
              className="w-full min-h-[40px] px-3 rounded-lg border border-white/15 bg-[#08090C] text-xs text-white"
            />
            <input
              type="text"
              required
              value={newAddress}
              onChange={(e) => setNewAddress(e.target.value)}
              placeholder="Receiving Wallet Address"
              className="w-full min-h-[40px] px-3 rounded-lg border border-white/15 bg-[#08090C] font-mono text-xs text-white"
            />
            <div className="grid grid-cols-3 gap-2">
              <input
                type="number"
                value={newMinConf}
                onChange={(e) => setNewMinConf(e.target.value)}
                placeholder="Confirmations"
                className="min-h-[40px] px-2.5 rounded-lg border border-white/15 bg-[#08090C] text-xs text-white"
              />
              <input
                type="number"
                step="any"
                value={newFee}
                onChange={(e) => setNewFee(e.target.value)}
                placeholder="Fee"
                className="min-h-[40px] px-2.5 rounded-lg border border-white/15 bg-[#08090C] text-xs text-white"
              />
              <select
                value={newStatus}
                onChange={(e) => setNewStatus(e.target.value as 'active' | 'testing' | 'disabled')}
                className="min-h-[40px] px-2 rounded-lg border border-white/15 bg-[#08090C] text-xs text-white"
              >
                <option value="testing">Testing</option>
                <option value="active">Active</option>
                <option value="disabled">Disabled</option>
              </select>
            </div>
            <button
              type="submit"
              className="w-full min-h-[42px] rounded-lg bg-[#D4AF37] text-[#070709] text-xs font-bold"
            >
              Save Wallet Configuration
            </button>
          </form>
        </div>
      )}

      {/* TAB 7: AUDIT LOGS */}
      {tab === 'audit' && data && (
        <div className="rounded-xl border border-white/10 bg-[#101116] overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-white/10 bg-[#0B0C10] text-[#9CA3AF]">
                <th className="py-3 px-4">Timestamp</th>
                <th className="py-3 px-4">Actor</th>
                <th className="py-3 px-4">Target / Ref</th>
                <th className="py-3 px-4">Action</th>
                <th className="py-3 px-4">Before → After &amp; Details</th>
                <th className="py-3 px-4">IP</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/10">
              {data.auditLogs.map((log) => (
                <tr key={log.id}>
                  <td className="py-3 px-4 font-mono text-[#9CA3AF] whitespace-nowrap">
                    {new Date(log.createdAt).toLocaleString()}
                  </td>
                  <td className="py-3 px-4 text-[#F5E1A4]">{log.actorEmail}</td>
                  <td className="py-3 px-4 font-mono text-[#D1D5DB]">
                    {log.targetAccountCode || '—'}
                    {log.reference ? <span className="block text-[10px] text-[#9CA3AF]">{log.reference}</span> : null}
                  </td>
                  <td className="py-3 px-4 font-mono text-white">{log.action}</td>
                  <td className="py-3 px-4 text-[#D1D5DB] max-w-md">
                    {log.beforeValue && log.afterValue && (
                      <span className="block font-mono text-[11px] text-amber-300">
                        {log.beforeValue} → {log.afterValue}
                      </span>
                    )}
                    <span>{log.details}</span>
                  </td>
                  <td className="py-3 px-4 font-mono text-[#9CA3AF]">{log.ipAddress}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* TAB 8: ISOLATED ADMIN DEMO SANDBOX */}
      {tab === 'demo' && demoState && (
        <div className="space-y-6">
          <div className="rounded-xl border border-amber-500/50 bg-[#181308] p-6 space-y-2">
            <div className="flex items-center gap-2 text-xs font-bold tracking-wider text-amber-300">
              <FlaskConical className="w-4 h-4" />
              <span>{demoState.label}</span>
            </div>
            <p className="font-mono text-3xl font-bold text-[#F5E1A4] tabular-nums">
              $
              {demoState.demoUsdBalance.toLocaleString('en-US', {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
              })}
            </p>
            <p className="text-xs text-[#E5E7EB]">
              Private Administrator Demo Sandbox. Regular users can never view, receive, or interact
              with these simulated funds. Simulated actions never enter the blockchain or real user
              ledgers.
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <form
              onSubmit={handleRunAdminDemoTest}
              className="lg:col-span-5 rounded-xl border border-white/10 bg-[#101116] p-6 space-y-4"
            >
              <h4 className="text-sm font-semibold text-white">
                Simulate Platform Workflows (Admin Only)
              </h4>

              <div>
                <label className="block text-xs text-[#9CA3AF] mb-1">Simulation Scenario</label>
                <select
                  value={demoCategory}
                  onChange={(e) =>
                    setDemoCategory(
                      e.target.value as
                        | 'demo_deposit'
                        | 'demo_investment'
                        | 'demo_external_transfer',
                    )
                  }
                  className="w-full min-h-[40px] px-3 rounded-lg border border-white/15 bg-[#08090C] text-xs text-white"
                >
                  <option value="demo_investment">Test Investment Calculation</option>
                  <option value="demo_deposit">Simulate Demo Deposit (+USD)</option>
                  <option value="demo_external_transfer">Test External Transfer Validation</option>
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-[#9CA3AF] mb-1">Asset</label>
                  <select
                    value={demoTicker}
                    onChange={(e) => setDemoTicker(e.target.value as AssetTicker)}
                    className="w-full min-h-[40px] px-3 rounded-lg border border-white/15 bg-[#08090C] text-xs text-white"
                  >
                    {(['BTC', 'ETH', 'SOL', 'XRP'] as const).map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-[#9CA3AF] mb-1">Amount (USD Demo)</label>
                  <input
                    type="number"
                    min="1"
                    step="0.01"
                    required
                    value={demoAmountUsd}
                    onChange={(e) => setDemoAmountUsd(e.target.value)}
                    className="w-full min-h-[40px] px-3 rounded-lg border border-white/15 bg-[#08090C] font-mono text-xs text-white"
                  />
                </div>
              </div>

              {demoCategory === 'demo_investment' && (
                <div>
                  <label className="block text-xs text-[#9CA3AF] mb-1">Duration (Months)</label>
                  <input
                    type="number"
                    min="1"
                    max="6"
                    value={demoDurationMonths}
                    onChange={(e) => setDemoDurationMonths(e.target.value)}
                    className="w-full min-h-[40px] px-3 rounded-lg border border-white/15 bg-[#08090C] font-mono text-xs text-white"
                  />
                </div>
              )}

              {demoCategory === 'demo_external_transfer' && (
                <div>
                  <label className="block text-xs text-[#9CA3AF] mb-1">
                    Destination {demoTicker} Address
                  </label>
                  <input
                    type="text"
                    required
                    value={demoDestAddress}
                    onChange={(e) => setDemoDestAddress(e.target.value)}
                    placeholder={`Valid ${demoTicker} address`}
                    className="w-full min-h-[40px] px-3 rounded-lg border border-white/15 bg-[#08090C] font-mono text-xs text-white"
                  />
                </div>
              )}

              <button
                type="submit"
                disabled={demoBusy}
                className="w-full min-h-[42px] rounded-lg bg-[#D4AF37] hover:bg-[#E5C65C] text-[#070709] text-xs font-bold"
              >
                {demoBusy ? 'Running Simulation...' : 'Execute Isolated Demo Test'}
              </button>
            </form>

            <div className="lg:col-span-7 rounded-xl border border-white/10 bg-[#101116] p-6 space-y-3">
              <h4 className="text-sm font-semibold text-white">
                Isolated Admin Demo Ledger History
              </h4>
              <div className="space-y-3 max-h-[420px] overflow-y-auto text-xs">
                {demoState.transactions.map((tx) => (
                  <div key={tx.id} className="border-b border-white/10 pb-2.5 space-y-1">
                    <div className="flex justify-between">
                      <span className="font-mono text-amber-300">{tx.reference}</span>
                      <span className="font-mono text-[#F5E1A4] tabular-nums">
                        ${tx.amountUsd.toLocaleString('en-US', { minimumFractionDigits: 2 })} SIM
                      </span>
                    </div>
                    <p className="text-white">{tx.description}</p>
                    <p className="text-[11px] text-[#9CA3AF] font-mono">
                      {new Date(tx.createdAt).toLocaleString()} · {tx.label}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB: ACCOUNT ACTIVITY & SECURITY (CENTRALIZED CROSS-DEVICE MONITORING) */}
      {tab === 'activity_security' && (
        <div className="space-y-6">
          {/* Header, Filter Lookup & Mark All Read */}
          <div className="rounded-xl border border-[#D4AF37]/35 bg-[#101116] p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <Activity className="w-5 h-5 text-[#D4AF37]" />
                <h3 className="text-base font-semibold text-white">
                  Account Activity &amp; Security Monitoring
                </h3>
              </div>
              <p className="text-xs text-[#9CA3AF]">
                Centralised cross-device activity across mobile, tablet, and desktop browsers. Security
                alerts and support notifications route to{' '}
                <strong className="font-mono text-[#F5E1A4]">
                  {activityOverview?.adminNotificationEmail || 'cryptocloudinvestment18@gmail.com'}
                </strong>
                .
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative w-full sm:w-64">
                <Search className="w-4 h-4 text-[#9CA3AF] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={activitySearch}
                  onChange={(e) => setActivitySearch(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      void loadActivityOverview(activitySearch);
                    }
                  }}
                  placeholder="Filter by CCI ID, email, device..."
                  className="w-full min-h-[38px] pl-9 pr-3 rounded-lg border border-white/15 bg-[#08090C] text-xs text-white"
                />
              </div>
              <button
                type="button"
                onClick={() => void loadActivityOverview(activitySearch)}
                className="min-h-[38px] px-3.5 rounded-lg border border-white/20 text-xs font-semibold text-white hover:bg-white/5 inline-flex items-center gap-1.5"
              >
                <RefreshCw className="w-3.5 h-3.5 text-[#D4AF37]" />
                Refresh
              </button>
              <button
                type="button"
                disabled={markAlertsBusy || (activityOverview?.unreadAlerts ?? 0) === 0}
                onClick={() => void handleMarkActivityAlertsRead()}
                className="min-h-[38px] px-3.5 rounded-lg bg-[#D4AF37] hover:bg-[#E5C65C] disabled:opacity-45 text-[#070709] text-xs font-bold"
              >
                {markAlertsBusy ? 'Updating...' : 'Mark All Alerts Read'}
              </button>
            </div>
          </div>

          {/* Live Monitoring Summary Metrics */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
            <div className="rounded-xl border border-white/10 bg-[#101116] p-4 space-y-1">
              <span className="text-[#9CA3AF]">Registrations Tracked</span>
              <p className="font-mono text-2xl font-bold text-white">
                {activityOverview?.registrations.length ?? 0}
              </p>
            </div>
            <div className="rounded-xl border border-white/10 bg-[#101116] p-4 space-y-1">
              <span className="text-[#9CA3AF]">Cross-Device Sign-Ins</span>
              <p className="font-mono text-2xl font-bold text-[#F5E1A4]">
                {activityOverview?.recentLogins.length ?? 0}
              </p>
            </div>
            <div className="rounded-xl border border-amber-500/30 bg-[#15120A] p-4 space-y-1">
              <span className="text-amber-200">New-Device Logins</span>
              <p className="font-mono text-2xl font-bold text-amber-300">
                {activityOverview?.newDeviceLogins.length ?? 0}
              </p>
            </div>
            <div className="rounded-xl border border-rose-500/30 bg-[#160D10] p-4 space-y-1">
              <span className="text-rose-200">Unread Admin Alerts</span>
              <p className="font-mono text-2xl font-bold text-rose-300">
                {activityOverview?.unreadAlerts ?? 0}
              </p>
            </div>
          </div>

          {/* Account Security Alerts & Admin Notifications Feed */}
          <div className="rounded-xl border border-white/10 bg-[#101116] overflow-x-auto">
            <div className="px-5 py-3.5 border-b border-white/10 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <BellRing className="w-4 h-4 text-[#D4AF37]" />
                <h4 className="text-sm font-semibold text-white">
                  Admin Security, Registration &amp; Support Notifications ({activityOverview?.activityNotifications.length ?? 0})
                </h4>
              </div>
              <span className="text-[11px] text-[#9CA3AF]">
                Email Transport:{' '}
                <strong className={activityOverview?.emailProvider !== 'none' ? 'text-emerald-400 uppercase' : 'text-amber-300'}>
                  {activityOverview?.emailProvider === 'none'
                    ? 'Not Configured'
                    : activityOverview?.emailProvider || 'none'}
                </strong>
              </span>
            </div>
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-white/10 bg-[#0B0C10] text-[#9CA3AF]">
                  <th className="py-3 px-4">Type &amp; Severity</th>
                  <th className="py-3 px-4">Account / Reference</th>
                  <th className="py-3 px-4">Alert Summary</th>
                  <th className="py-3 px-4">Device Environment</th>
                  <th className="py-3 px-4">Admin Email Status</th>
                  <th className="py-3 px-4">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10">
                {!activityOverview || activityOverview.activityNotifications.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-[#9CA3AF]">
                      No matching registration, security, or support notifications recorded.
                    </td>
                  </tr>
                ) : (
                  activityOverview.activityNotifications.map((n) => (
                    <tr key={n.id} className={!n.isRead ? 'bg-[#D4AF37]/[0.05]' : ''}>
                      <td className="py-3 px-4">
                        <span
                          className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                            n.severity === 'critical'
                              ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                              : n.severity === 'warning'
                                ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                                : 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/35'
                          }`}
                        >
                          {n.notificationType.replace('_', ' ')}
                        </span>
                      </td>
                      <td className="py-3 px-4 font-mono">
                        {n.userAccountCode ? (
                          <button
                            type="button"
                            onClick={() => {
                              setTab('users');
                              void loadUserDossier(n.userAccountCode!);
                            }}
                            className="text-[#F5E1A4] hover:underline font-bold block text-left"
                          >
                            {n.userAccountCode}
                          </button>
                        ) : (
                          <span className="text-[#D1D5DB] block">{n.reference || 'System'}</span>
                        )}
                        {n.userEmail && (
                          <span className="text-[10px] text-[#9CA3AF] font-sans block">
                            {n.userEmail}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 max-w-md">
                        <p className="font-semibold text-white">{n.title}</p>
                        <p className="text-[11px] text-[#C7CDD8]">{n.summary}</p>
                      </td>
                      <td className="py-3 px-4 text-[#D1D5DB]">
                        {n.deviceLabel || n.authMethod || '—'}
                      </td>
                      <td className="py-3 px-4 font-mono">
                        <span
                          className={
                            n.emailDeliveryStatus === 'sent'
                              ? 'text-emerald-400'
                              : n.emailDeliveryStatus === 'not_configured'
                                ? 'text-amber-300'
                                : 'text-[#9CA3AF]'
                          }
                        >
                          {n.emailDeliveryStatus || 'logged'}
                        </span>
                      </td>
                      <td className="py-3 px-4 font-mono text-[11px] text-[#9CA3AF] whitespace-nowrap">
                        {new Date(n.createdAt).toLocaleString()}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* Recent Cross-Device Login Activity & New-Device Sign-Ins */}
          <div className="rounded-xl border border-white/10 bg-[#101116] overflow-x-auto">
            <div className="px-5 py-3.5 border-b border-white/10 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 text-[#D4AF37]" />
                <h4 className="text-sm font-semibold text-white">
                  Recent Sign-Ins &amp; Device Recognition ({activityOverview?.recentLogins.length ?? 0})
                </h4>
              </div>
              <span className="text-[11px] text-[#9CA3AF]">
                Includes Android, iPhone/iPad, Windows, and macOS browser activity
              </span>
            </div>
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-white/10 bg-[#0B0C10] text-[#9CA3AF]">
                  <th className="py-3 px-4">CCI User ID &amp; Email</th>
                  <th className="py-3 px-4">Date &amp; Time</th>
                  <th className="py-3 px-4">Auth Method</th>
                  <th className="py-3 px-4">Device Category</th>
                  <th className="py-3 px-4">Browser &amp; OS</th>
                  <th className="py-3 px-4">Device Status</th>
                  <th className="py-3 px-4">Result</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10">
                {!activityOverview || activityOverview.recentLogins.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-[#9CA3AF]">
                      No sign-in records match your filter.
                    </td>
                  </tr>
                ) : (
                  activityOverview.recentLogins.map((lh) => (
                    <tr
                      key={lh.id}
                      className={
                        lh.suspiciousReported
                          ? 'bg-rose-950/20'
                          : lh.isNewDevice
                            ? 'bg-amber-950/15'
                            : ''
                      }
                    >
                      <td className="py-3 px-4">
                        {lh.userAccountCode ? (
                          <button
                            type="button"
                            onClick={() => {
                              setTab('users');
                              void loadUserDossier(lh.userAccountCode!);
                            }}
                            className="font-mono font-bold text-[#F5E1A4] hover:underline block"
                          >
                            {lh.userAccountCode}
                          </button>
                        ) : (
                          <span className="font-mono text-[#9CA3AF]">Unknown</span>
                        )}
                        <span className="text-[11px] text-[#C7CDD8] block">
                          {lh.userEmail || '—'}
                        </span>
                      </td>
                      <td className="py-3 px-4 font-mono text-[11px] text-[#D1D5DB] whitespace-nowrap">
                        {new Date(lh.createdAt).toLocaleString()}
                      </td>
                      <td className="py-3 px-4 font-mono uppercase text-white">{lh.method}</td>
                      <td className="py-3 px-4 capitalize">
                        <span className="inline-flex items-center gap-1.5 text-[#D1D5DB]">
                          {lh.deviceCategory === 'mobile' ? (
                            <Smartphone className="w-3.5 h-3.5 text-[#D4AF37]" />
                          ) : lh.deviceCategory === 'tablet' ? (
                            <Tablet className="w-3.5 h-3.5 text-[#D4AF37]" />
                          ) : (
                            <Laptop className="w-3.5 h-3.5 text-[#D4AF37]" />
                          )}
                          {lh.deviceCategory}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-[#E5E7EB]">
                        {lh.browser} · <span className="text-[#9CA3AF]">{lh.os}</span>
                      </td>
                      <td className="py-3 px-4">
                        {lh.isNewDevice ? (
                          <span className="px-2 py-0.5 rounded bg-amber-500/20 border border-amber-500/40 text-amber-300 font-semibold text-[11px]">
                            New Device
                          </span>
                        ) : (
                          <span className="text-emerald-400 text-[11px] font-semibold">
                            Recognised
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <span className={lh.success ? 'text-emerald-400 font-semibold' : 'text-rose-400 font-semibold'}>
                          {lh.success ? 'Success' : 'Failed'}
                        </span>
                        {lh.suspiciousReported && (
                          <span className="block text-[10px] text-rose-300 font-bold mt-0.5">
                            Flagged by User
                          </span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* Recent Registrations */}
          <div className="rounded-xl border border-white/10 bg-[#101116] overflow-x-auto">
            <div className="px-5 py-3.5 border-b border-white/10 flex items-center gap-2">
              <UserPlus className="w-4 h-4 text-[#D4AF37]" />
              <h4 className="text-sm font-semibold text-white">
                Recent Registrations ({activityOverview?.registrations.length ?? 0})
              </h4>
            </div>
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-white/10 bg-[#0B0C10] text-[#9CA3AF]">
                  <th className="py-3 px-4">CCI User ID</th>
                  <th className="py-3 px-4">User &amp; Email</th>
                  <th className="py-3 px-4">Method</th>
                  <th className="py-3 px-4">Account Status</th>
                  <th className="py-3 px-4">Email Verification</th>
                  <th className="py-3 px-4">Signup Device</th>
                  <th className="py-3 px-4">Registered At</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10">
                {(activityOverview?.registrations || []).map((r) => (
                  <tr key={r.userId}>
                    <td className="py-3 px-4 font-mono">
                      <button
                        type="button"
                        onClick={() => {
                          setTab('users');
                          void loadUserDossier(r.accountCode);
                        }}
                        className="font-bold text-[#F5E1A4] hover:underline"
                      >
                        {r.accountCode}
                      </button>
                    </td>
                    <td className="py-3 px-4">
                      <span className="font-semibold text-white block">{r.fullName}</span>
                      <span className="text-[11px] text-[#9CA3AF]">{r.email}</span>
                    </td>
                    <td className="py-3 px-4 font-mono uppercase text-[#D4AF37]">
                      {r.registrationMethod}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                          r.accountStatus === 'suspended'
                            ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                            : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                        }`}
                      >
                        {r.accountStatus === 'suspended' ? 'Suspended' : 'Active'}
                      </span>
                    </td>
                    <td className="py-3 px-4">
                      <span className={r.emailVerified ? 'text-emerald-400 font-semibold' : 'text-amber-300'}>
                        {r.emailVerified ? 'Verified' : 'Pending Verification'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-[#D1D5DB]">
                      {r.deviceLabel || 'Recorded pre-upgrade'}
                    </td>
                    <td className="py-3 px-4 font-mono text-[11px] text-[#9CA3AF] whitespace-nowrap">
                      {new Date(r.createdAt).toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Email Verification Code Audit Log */}
          <div className="rounded-xl border border-white/10 bg-[#101116] overflow-x-auto">
            <div className="px-5 py-3.5 border-b border-white/10 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-[#D4AF37]" />
                <h4 className="text-sm font-semibold text-white">
                  Email Verification Code Events ({activityOverview?.verificationEvents?.length ?? 0})
                </h4>
              </div>
              <span className="text-[11px] text-[#9CA3AF]">
                5-minute single-use code issuance, failures, expirations, and confirmations
              </span>
            </div>
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-white/10 bg-[#0B0C10] text-[#9CA3AF]">
                  <th className="py-3 px-4">Outcome</th>
                  <th className="py-3 px-4">Email &amp; CCI ID</th>
                  <th className="py-3 px-4">Flow</th>
                  <th className="py-3 px-4">Detail</th>
                  <th className="py-3 px-4">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10">
                {!activityOverview?.verificationEvents ||
                activityOverview.verificationEvents.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-[#9CA3AF]">
                      No email verification events recorded yet.
                    </td>
                  </tr>
                ) : (
                  activityOverview.verificationEvents.map((ev) => (
                    <tr key={ev.id}>
                      <td className="py-3 px-4">
                        <span
                          className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                            ev.outcome === 'verified'
                              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                              : ev.outcome === 'locked' ||
                                  ev.outcome === 'failed_code' ||
                                  ev.outcome === 'expired' ||
                                  ev.outcome === 'already_used' ||
                                  ev.outcome === 'delivery_bounced'
                                ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                                : 'bg-[#D4AF37]/15 text-[#F5E1A4] border border-[#D4AF37]/35'
                          }`}
                        >
                          {ev.outcome.replace('_', ' ')}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        <span className="font-mono text-white block">{ev.email}</span>
                        {ev.accountCode && (
                          <span className="text-[10px] font-mono text-[#D4AF37]">
                            {ev.accountCode}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 font-mono text-[#D1D5DB]">{ev.flowType}</td>
                      <td className="py-3 px-4 text-[#C7CDD8] max-w-md">{ev.detail}</td>
                      <td className="py-3 px-4 font-mono text-[11px] text-[#9CA3AF] whitespace-nowrap">
                        {new Date(ev.createdAt).toLocaleString()}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* Support Ticket Notifications & Email Delivery Monitoring */}
          <div className="rounded-xl border border-white/10 bg-[#101116] overflow-x-auto">
            <div className="px-5 py-3.5 border-b border-white/10 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Mail className="w-4 h-4 text-[#D4AF37]" />
                <h4 className="text-sm font-semibold text-white">
                  Outbound Login, Support &amp; Admin Email Delivery Log ({activityOverview?.emailDeliveries.length ?? 0})
                </h4>
              </div>
              <button
                type="button"
                disabled={mailRetryPendingBusy}
                onClick={() => void handleRetryAllPendingEmails()}
                className="px-3 py-1.5 rounded-lg border border-[#D4AF37]/40 text-[#F5E1A4] hover:bg-[#D4AF37]/15 text-[11px] font-semibold"
              >
                {mailRetryPendingBusy ? 'Retrying...' : 'Retry Queued Emails'}
              </button>
            </div>
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-white/10 bg-[#0B0C10] text-[#9CA3AF]">
                  <th className="py-3 px-4">Type</th>
                  <th className="py-3 px-4">Recipient</th>
                  <th className="py-3 px-4">Subject</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Error / Detail</th>
                  <th className="py-3 px-4">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10">
                {!activityOverview || activityOverview.emailDeliveries.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-[#9CA3AF]">
                      No transactional email deliveries recorded yet.
                    </td>
                  </tr>
                ) : (
                  activityOverview.emailDeliveries.map((ed) => (
                    <tr key={ed.id}>
                      <td className="py-3 px-4 font-mono text-[#F5E1A4]">{ed.emailType}</td>
                      <td className="py-3 px-4 font-mono text-white">{ed.recipientEmail}</td>
                      <td className="py-3 px-4 text-[#D1D5DB] max-w-xs truncate">{ed.subject}</td>
                      <td className="py-3 px-4 font-semibold">
                        <span
                          className={
                            ed.status === 'sent' || ed.status === 'delivered'
                              ? 'text-emerald-400'
                              : ed.status === 'failed' || ed.status === 'bounced'
                                ? 'text-rose-400'
                                : 'text-amber-300'
                          }
                        >
                          {ed.status}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-[11px] text-[#9CA3AF] max-w-xs truncate">
                        {ed.lastError ||
                          (ed.providerMessageId
                            ? `ID: ${ed.providerMessageId}`
                            : ed.sentAt
                              ? `Sent ${new Date(ed.sentAt).toLocaleString()}`
                              : '—')}
                      </td>
                      <td className="py-3 px-4">
                        {ed.status !== 'sent' && ed.status !== 'delivered' ? (
                          <button
                            type="button"
                            disabled={retryingEmailId === ed.id}
                            onClick={() => void handleRetryEmail(ed.id)}
                            className="px-2.5 py-1 rounded border border-[#D4AF37]/45 text-[#F5E1A4] hover:bg-[#D4AF37]/15 text-[11px] font-semibold"
                          >
                            {retryingEmailId === ed.id ? 'Retrying...' : 'Retry'}
                          </button>
                        ) : ed.provider === 'resend' && ed.providerMessageId ? (
                          <button
                            type="button"
                            disabled={syncingEmailId === ed.id}
                            onClick={() => void handleSyncEmailStatus(ed.id)}
                            className="px-2.5 py-1 rounded border border-emerald-500/45 text-emerald-300 hover:bg-emerald-500/15 text-[11px] font-semibold"
                          >
                            {syncingEmailId === ed.id ? 'Syncing...' : 'Sync Status'}
                          </button>
                        ) : null}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
