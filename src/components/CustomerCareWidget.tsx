import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Bot,
  CheckCircle2,
  Download,
  FileText,
  Headphones,
  Loader2,
  MessageSquare,
  Paperclip,
  Send,
  ShieldAlert,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import type { SupportTicket, UserAccount } from '../../shared/types';

export interface CustomerCarePreset {
  tab?: 'ai' | 'ticket';
  category?: string;
}

interface CustomerCarePanelProps {
  token: string | null;
  user?: UserAccount | null;
  initialHumanAvailable?: boolean;
  embedded?: boolean;
  preset?: CustomerCarePreset | null;
  onConsumePreset?: () => void;
  onClose?: () => void;
}

interface CustomerCareWidgetProps {
  token: string | null;
  user?: UserAccount | null;
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  initialHumanAvailable?: boolean;
  preset?: CustomerCarePreset | null;
  onConsumePreset?: () => void;
}

interface AiChatMessage {
  id: string;
  senderRole: 'user' | 'ai_assistant';
  content: string;
  recommendEscalation?: boolean;
  createdAt: string;
}

const PROBLEM_CATEGORIES = [
  'Account Registration & Login',
  'Email Verification Code',
  'Account Recovery / Lost Email',
  'Deposits & Deposit Status',
  'Withdrawals & Withdrawal Status',
  'Investments & Account Tiers',
  'Account Security & Technical Issue',
  'Website Navigation & General',
];

const QUICK_AI_PROMPTS = [
  'How do 5-minute email verification codes work?',
  'How do deposits, withdrawals, and statuses work?',
  'Explain account tiers.',
  'How do I view my account info and balances?',
];

export function CustomerCarePanel({
  token,
  user,
  initialHumanAvailable = true,
  embedded = false,
  preset,
  onConsumePreset,
  onClose,
}: CustomerCarePanelProps) {
  // Strictly TWO main options: Option A ('ai') and Option B ('ticket')
  const [activeOption, setActiveOption] = useState<'ai' | 'ticket'>('ai');
  const [humanAvailable, setHumanAvailable] = useState(initialHumanAvailable);
  const [officialContactEmail, setOfficialContactEmail] = useState(
    'cryptocloudinvestment18@gmail.com',
  );

  // Option A: AI Customer Support state
  const [aiMessages, setAiMessages] = useState<AiChatMessage[]>([]);
  const [aiInput, setAiInput] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  // Option B: Submit a Support Ticket state
  const [customerName, setCustomerName] = useState(user?.fullName || '');
  const [email, setEmail] = useState(user?.email || '');
  const [accountCode, setAccountCode] = useState(user?.accountCode || '');
  const [category, setCategory] = useState(PROBLEM_CATEGORIES[0]);
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [attachments, setAttachments] = useState<
    Array<{ filename: string; mimeType: string; sizeBytes: number; contentBase64: string }>
  >([]);
  const [ticketBusy, setTicketBusy] = useState(false);
  const [ticketError, setTicketError] = useState<string | null>(null);
  const [ticketSuccess, setTicketSuccess] = useState<{
    ticketNumber: string;
    attachmentCount: number;
    emailDelivered: boolean;
    emailDeliveryStatus?: string;
    emailProvider?: string;
    emailMessageId?: string | null;
    emailDeliveryError?: string | null;
    customerConfirmationDelivered?: boolean;
    customerConfirmationStatus?: string;
    message: string;
  } | null>(null);

  // Authenticated user's previously submitted tickets (compact tracker inside Option B)
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);
  const [ticketFollowUp, setTicketFollowUp] = useState('');
  const [followUpBusy, setFollowUpBusy] = useState(false);

  const chatScrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (user) {
      setCustomerName((prev) => prev || user.fullName || '');
      setEmail((prev) => prev || user.email || '');
      setAccountCode((prev) => prev || user.accountCode || '');
    }
  }, [user]);

  useEffect(() => {
    if (preset) {
      if (preset.tab === 'ai' || preset.tab === 'ticket') {
        setActiveOption(preset.tab);
      }
      if (preset.category && PROBLEM_CATEGORIES.includes(preset.category)) {
        setCategory(preset.category);
      }
      onConsumePreset?.();
    }
  }, [preset, onConsumePreset]);

  const loadStatusAndTickets = useCallback(async () => {
    try {
      const statusRes = await fetch('/api/support/status');
      if (statusRes.ok) {
        const s = (await statusRes.json()) as {
          humanAgentAvailable?: boolean;
          officialContactEmail?: string;
        };
        if (typeof s.humanAgentAvailable === 'boolean') {
          setHumanAvailable(s.humanAgentAvailable);
        }
        if (typeof s.officialContactEmail === 'string' && s.officialContactEmail.trim()) {
          setOfficialContactEmail(s.officialContactEmail.trim());
        }
      }
      if (token) {
        const res = await fetch('/api/support/tickets', {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.ok) {
          const data = (await res.json()) as {
            tickets: SupportTicket[];
            humanAgentAvailable: boolean;
          };
          setTickets(data.tickets);
          setHumanAvailable(data.humanAgentAvailable);
          if (data.tickets.length > 0 && !selectedTicketId) {
            setSelectedTicketId(data.tickets[0].id);
          }
        }
      }
    } catch {
      // ignore transient network check
    }
  }, [token, selectedTicketId]);

  useEffect(() => {
    void loadStatusAndTickets();
  }, [loadStatusAndTickets]);

  useEffect(() => {
    const refreshTickets = () => {
      void loadStatusAndTickets();
    };
    window.addEventListener('cci:dashboard-refresh', refreshTickets);
    return () => window.removeEventListener('cci:dashboard-refresh', refreshTickets);
  }, [loadStatusAndTickets]);

  useEffect(() => {
    if (chatScrollRef.current) {
      chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
    }
  }, [aiMessages, activeOption]);

  const sendAiPrompt = async (rawText: string) => {
    const clean = rawText.trim();
    if (!clean || aiBusy) return;

    const userMsg: AiChatMessage = {
      id: `u-${Date.now()}`,
      senderRole: 'user',
      content: clean,
      createdAt: new Date().toISOString(),
    };
    const prevHistory = aiMessages;
    setAiMessages((prev) => [...prev, userMsg]);
    setAiInput('');
    setAiBusy(true);
    setAiError(null);

    try {
      const endpoint = token ? '/api/support/ai-chat' : '/api/support/guest-chat';
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }
      const res = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          message: clean,
          history: prevHistory.slice(-8).map((m) => ({
            senderRole: m.senderRole,
            content: m.content,
          })),
        }),
      });
      const json = (await res.json()) as {
        reply?: string;
        recommendEscalation?: boolean;
        error?: string;
      };
      if (!res.ok || !json.reply) {
        setAiError(
          json.error ||
            'AI Customer Support is temporarily unavailable. Please switch to Option B: Submit a Support Ticket.',
        );
        return;
      }
      setAiMessages((prev) => [
        ...prev,
        {
          id: `ai-${Date.now()}`,
          senderRole: 'ai_assistant',
          content: json.reply!,
          recommendEscalation: Boolean(json.recommendEscalation),
          createdAt: new Date().toISOString(),
        },
      ]);
    } catch {
      setAiError(
        'Network error contacting AI Customer Support. Please use Option B: Submit a Support Ticket.',
      );
    } finally {
      setAiBusy(false);
    }
  };

  const handleAiFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void sendAiPrompt(aiInput);
  };

  const SUPPORTED_ATTACHMENT_TYPES = new Set([
    'image/png',
    'image/jpeg',
    'image/webp',
    'application/pdf',
    'text/plain',
  ]);
  const MAX_ATTACHMENT_COUNT = 2;
  const MAX_ATTACHMENT_SIZE_BYTES = 750 * 1024;

  const handleAttachmentSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;
    setTicketError(null);

    const next = [...attachments];
    for (const file of Array.from(fileList)) {
      if (next.length >= MAX_ATTACHMENT_COUNT) {
        setTicketError(`Up to ${MAX_ATTACHMENT_COUNT} supported attachments are allowed per ticket.`);
        break;
      }
      const mimeType = file.type.toLowerCase();
      if (!SUPPORTED_ATTACHMENT_TYPES.has(mimeType)) {
        setTicketError(
          `Unsupported file "${file.name}". Allowed formats: PNG, JPG, WEBP, PDF, or TXT.`,
        );
        continue;
      }
      if (file.size <= 0 || file.size > MAX_ATTACHMENT_SIZE_BYTES) {
        setTicketError(`File "${file.name}" must be between 1 byte and 750 KB.`);
        continue;
      }
      const buffer = await file.arrayBuffer();
      const bytes = new Uint8Array(buffer);
      let binary = '';
      for (let i = 0; i < bytes.length; i += 0x8000) {
        binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      }
      const contentBase64 = btoa(binary);
      next.push({
        filename: file.name,
        mimeType,
        sizeBytes: file.size,
        contentBase64,
      });
    }
    setAttachments(next);
    e.target.value = '';
  };

  const handleDownloadAttachment = async (attachmentId: string, filename: string) => {
    if (!token) return;
    try {
      const res = await fetch(`/api/support/attachments/${encodeURIComponent(attachmentId)}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) return;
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
      // ignore transient download error
    }
  };

  const handleSubmitTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (ticketBusy) return;
    setTicketBusy(true);
    setTicketError(null);
    setTicketSuccess(null);

    try {
      const endpoint = token ? '/api/support/tickets' : '/api/support/guest-ticket';
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }
      const res = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          customerName: customerName.trim(),
          email: email.trim(),
          accountCode: accountCode.trim() || undefined,
          category,
          subject: subject.trim(),
          message: description.trim(),
          attachments: attachments.map(({ filename, mimeType, contentBase64 }) => ({
            filename,
            mimeType,
            contentBase64,
          })),
          requestHuman: true,
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        ticketNumber?: string;
        ticket?: SupportTicket;
        attachmentCount?: number;
        emailDelivered?: boolean;
        emailDeliveryStatus?: string;
        emailProvider?: string;
        emailMessageId?: string | null;
        emailDeliveryError?: string | null;
        customerConfirmationDelivered?: boolean;
        customerConfirmationStatus?: string;
        message?: string;
        error?: string;
      };
      if (!res.ok || !json.ticketNumber) {
        setTicketError(json.error || 'Could not submit your support ticket. Please check the form.');
        return;
      }
      setTicketSuccess({
        ticketNumber: json.ticketNumber,
        attachmentCount: Number(json.attachmentCount || 0),
        emailDelivered: Boolean(json.emailDelivered),
        emailDeliveryStatus: json.emailDeliveryStatus,
        emailProvider: json.emailProvider,
        emailMessageId: json.emailMessageId ?? null,
        emailDeliveryError: json.emailDeliveryError ?? null,
        customerConfirmationDelivered: Boolean(json.customerConfirmationDelivered),
        customerConfirmationStatus: json.customerConfirmationStatus,
        message:
          json.message ||
          `Support ticket ${json.ticketNumber} has been saved to our central support desk.`,
      });
      setSubject('');
      setDescription('');
      setAttachments([]);
      if (token) {
        await loadStatusAndTickets();
        if (json.ticket?.id) {
          setSelectedTicketId(json.ticket.id);
        }
      }
    } catch {
      setTicketError('Network error submitting support ticket. Please try again.');
    } finally {
      setTicketBusy(false);
    }
  };

  const handleFollowUpSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token || !selectedTicketId || !ticketFollowUp.trim() || followUpBusy) return;
    setFollowUpBusy(true);
    setTicketError(null);
    try {
      const res = await fetch(`/api/support/tickets/${selectedTicketId}/messages`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ message: ticketFollowUp.trim() }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setTicketError(json.error || 'Could not post follow-up message.');
        return;
      }
      setTicketFollowUp('');
      await loadStatusAndTickets();
    } finally {
      setFollowUpBusy(false);
    }
  };

  const activeTicket = tickets.find((t) => t.id === selectedTicketId) || null;

  return (
    <div
      className={
        embedded
          ? 'rounded-2xl border border-[#D4AF37]/30 bg-[#0D0E13] overflow-hidden flex flex-col'
          : 'flex-1 flex flex-col min-h-0'
      }
    >
      {/* Header */}
      <div className="px-5 py-4 bg-gradient-to-r from-[#17140A] to-[#0E0F14] border-b border-[#D4AF37]/30 flex items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Headphones className="w-4 h-4 text-[#D4AF37]" />
            <h2 className="text-sm sm:text-base font-bold text-[#F5E1A4]">
              CCI Customer Care
            </h2>
          </div>
          <p className="text-[11px] text-[#B5BCC9]">
            Choose one of our two official support channels below: AI Customer Support or Submit a
            Support Ticket.
          </p>
        </div>

        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Customer Care"
            className="w-8 h-8 rounded-lg border border-white/10 hover:bg-white/10 flex items-center justify-center text-[#9CA3AF] hover:text-white shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Security Reminder */}
      <div className="px-4 py-2 bg-[#14120B] border-b border-white/10 text-[11px] text-[#C7CDD8] flex items-center gap-2">
        <ShieldAlert className="w-3.5 h-3.5 text-[#D4AF37] shrink-0" />
        <span>
          Never share passwords, wallet private keys, recovery phrases, or verification/2FA codes in
          support conversations.
        </span>
      </div>

      {/* STRICTLY TWO MAIN OPTIONS ONLY: Option A (AI) & Option B (Submit Ticket) */}
      <div
        role="tablist"
        aria-label="Customer Care Options"
        className="grid grid-cols-2 gap-2.5 p-3 border-b border-white/10 bg-[#090A0E]"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeOption === 'ai'}
          onClick={() => setActiveOption('ai')}
          className={`min-h-[54px] px-3 py-2.5 rounded-xl border text-left transition-colors flex items-center gap-2.5 ${
            activeOption === 'ai'
              ? 'border-[#D4AF37] bg-[#1B170B] text-white'
              : 'border-white/10 bg-[#101218] text-[#C7CDD8] hover:border-white/25'
          }`}
        >
          <div
            className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
              activeOption === 'ai'
                ? 'bg-[#D4AF37] text-[#070709]'
                : 'bg-white/5 text-[#D4AF37]'
            }`}
          >
            <Bot className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <span className="block text-[10px] font-bold uppercase tracking-wider text-[#D4AF37]">
              Option A
            </span>
            <span className="block text-xs font-bold truncate">AI Customer Support</span>
          </div>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeOption === 'ticket'}
          onClick={() => setActiveOption('ticket')}
          className={`min-h-[54px] px-3 py-2.5 rounded-xl border text-left transition-colors flex items-center gap-2.5 ${
            activeOption === 'ticket'
              ? 'border-[#D4AF37] bg-[#1B170B] text-white'
              : 'border-white/10 bg-[#101218] text-[#C7CDD8] hover:border-white/25'
          }`}
        >
          <div
            className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
              activeOption === 'ticket'
                ? 'bg-[#D4AF37] text-[#070709]'
                : 'bg-white/5 text-[#D4AF37]'
            }`}
          >
            <FileText className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <span className="block text-[10px] font-bold uppercase tracking-wider text-[#D4AF37]">
              Option B
            </span>
            <span className="block text-xs font-bold truncate">Submit a Support Ticket</span>
          </div>
        </button>
      </div>

      {/* OPTION A: AI CUSTOMER SUPPORT */}
      {activeOption === 'ai' && (
        <div className="flex-1 flex flex-col min-h-0">
          <div
            ref={chatScrollRef}
            className={`flex-1 overflow-y-auto p-4 space-y-3 ${
              embedded ? 'min-h-[340px] max-h-[520px]' : 'min-h-[240px]'
            }`}
          >
            {aiMessages.length === 0 ? (
              <div className="space-y-4 py-2">
                <div className="rounded-xl border border-white/10 bg-[#12141C] p-4 space-y-2 text-xs">
                  <p className="font-semibold text-[#F5E1A4] flex items-center gap-2">
                    <MessageSquare className="w-4 h-4 text-[#D4AF37]" />
                    CCI AI Customer Support Assistant
                  </p>
                  <p className="text-[#C7CDD8] leading-relaxed">
                    Ask about account registration and login, 5-minute email verification codes,
                    deposit and withdrawal rules, investment features ($1,500–$20,000), account tiers
                    ($5k/$30k/$50k), or navigation. Need human review? Use{' '}
                    <button
                      type="button"
                      onClick={() => setActiveOption('ticket')}
                      className="text-[#D4AF37] font-semibold underline underline-offset-2"
                    >
                      Option B: Submit a Support Ticket
                    </button>
                    .
                  </p>
                </div>

                <div className="space-y-1.5">
                  <p className="text-[11px] font-semibold text-[#9CA3AF]">Common Questions:</p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {QUICK_AI_PROMPTS.map((q) => (
                      <button
                        key={q}
                        type="button"
                        disabled={aiBusy}
                        onClick={() => void sendAiPrompt(q)}
                        className="text-left p-2.5 rounded-lg border border-white/10 bg-[#0A0B0F] hover:border-[#D4AF37]/45 text-[11px] text-[#E5E7EB] transition-colors"
                      >
                        {q}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              aiMessages.map((m) => (
                <div
                  key={m.id}
                  className={`flex flex-col ${m.senderRole === 'user' ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`max-w-[90%] rounded-xl px-3.5 py-2.5 text-xs space-y-1.5 ${
                      m.senderRole === 'user'
                        ? 'bg-[#D4AF37]/20 border border-[#D4AF37]/40 text-white'
                        : 'bg-[#14161E] border border-white/10 text-[#E5E7EB]'
                    }`}
                  >
                    {m.senderRole === 'ai_assistant' && (
                      <div className="flex items-center justify-between gap-2 text-[10px]">
                        <span className="font-semibold text-[#F5E1A4] inline-flex items-center gap-1">
                          <Bot className="w-3 h-3 text-[#D4AF37]" />
                          CCI AI Customer Support
                        </span>
                        <span className="text-[#9CA3AF] uppercase tracking-wider">AI-Generated</span>
                      </div>
                    )}
                    <p className="leading-relaxed whitespace-pre-wrap">{m.content}</p>
                    {m.recommendEscalation && (
                      <div className="pt-1 border-t border-white/10">
                        <button
                          type="button"
                          onClick={() => setActiveOption('ticket')}
                          className="px-3 py-1.5 rounded-lg bg-[#D4AF37] hover:bg-[#E5C65C] text-[#070709] font-bold text-[11px] inline-flex items-center gap-1.5"
                        >
                          <FileText className="w-3.5 h-3.5" />
                          Proceed to Option B: Submit a Support Ticket →
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              ))
            )}

            {aiError && (
              <div className="rounded-xl border border-amber-500/45 bg-[#1B1408] p-3 text-xs text-amber-200 space-y-2">
                <p className="flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                  <span>{aiError}</span>
                </p>
                <button
                  type="button"
                  onClick={() => setActiveOption('ticket')}
                  className="px-3 py-1.5 rounded-lg bg-[#D4AF37] text-[#070709] font-bold text-[11px]"
                >
                  Open Option B: Submit a Support Ticket →
                </button>
              </div>
            )}
          </div>

          <form
            onSubmit={handleAiFormSubmit}
            className="p-3 border-t border-white/10 bg-[#090A0E] flex items-center gap-2"
          >
            <input
              type="text"
              value={aiInput}
              onChange={(e) => setAiInput(e.target.value)}
              placeholder="Ask AI Customer Support about CCI..."
              className="flex-1 min-h-[40px] px-3.5 rounded-lg border border-white/15 bg-[#101116] text-xs text-white placeholder:text-[#6B7280]"
            />
            <button
              type="submit"
              disabled={aiBusy || !aiInput.trim()}
              aria-label="Send question to AI Customer Support"
              className="min-h-[40px] px-4 rounded-lg bg-[#D4AF37] hover:bg-[#E5C65C] disabled:opacity-45 text-[#070709] font-bold inline-flex items-center justify-center gap-1.5 text-xs"
            >
              {aiBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              <span className="hidden sm:inline">Ask AI</span>
            </button>
          </form>
        </div>
      )}

      {/* OPTION B: SUBMIT A SUPPORT TICKET */}
      {activeOption === 'ticket' && (
        <div
          className={`flex-1 overflow-y-auto p-4 sm:p-5 space-y-5 text-xs ${
            embedded ? '' : 'max-h-[62vh]'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-[#0A0B0F] px-3.5 py-2.5 text-[11px]">
            <span className="text-[#C7CDD8]">
              Tickets log to the central CCI database and route directly to{' '}
              <strong className="font-mono text-[#F5E1A4]">{officialContactEmail}</strong>.
            </span>
            <span className={humanAvailable ? 'text-emerald-300 font-semibold' : 'text-amber-300'}>
              Support Desk: {humanAvailable ? 'Online' : '24/7 Email Queue'}
            </span>
          </div>

          {ticketSuccess && (
            <div role="status" className="space-y-2.5">
              {/* 1. Database Persistence Confirmation */}
              <div className="rounded-xl border border-emerald-500/45 bg-emerald-950/30 p-3.5 text-emerald-100 space-y-1">
                <div className="flex items-center gap-2 font-bold text-sm">
                  <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
                  <span>Ticket Saved to CCI Database — Ref: {ticketSuccess.ticketNumber}</span>
                </div>
                <p className="text-xs leading-relaxed text-emerald-200/95">
                  Your support request{ticketSuccess.attachmentCount > 0 ? ` (${ticketSuccess.attachmentCount} attachment${ticketSuccess.attachmentCount === 1 ? '' : 's'})` : ''} is stored in the CCI Admin Ticket Dashboard.
                </p>
              </div>

              {/* 2. Separate Email Delivery Status to cryptocloudinvestment18@gmail.com */}
              {ticketSuccess.emailDelivered ? (
                <div className="rounded-xl border border-emerald-500/40 bg-emerald-950/20 px-3.5 py-2.5 text-xs text-emerald-200 space-y-1">
                  <p className="font-semibold text-emerald-100">
                    Email Dispatched to {officialContactEmail}
                    {ticketSuccess.emailProvider && ticketSuccess.emailProvider !== 'none'
                      ? ` via ${ticketSuccess.emailProvider.toUpperCase()}`
                      : ''}
                  </p>
                  {ticketSuccess.emailMessageId && (
                    <p className="font-mono text-[11px] text-emerald-300 break-all">
                      Delivery Ref: {ticketSuccess.emailMessageId}
                    </p>
                  )}
                  <p className="text-[11px] text-emerald-200/90">
                    Customer confirmation email:{' '}
                    {ticketSuccess.customerConfirmationDelivered
                      ? 'Sent to your email address.'
                      : `Pending / ${ticketSuccess.customerConfirmationStatus || 'not delivered'}.`}
                  </p>
                </div>
              ) : (
                <div
                  role="alert"
                  className="rounded-xl border border-rose-500/45 bg-rose-950/30 px-3.5 py-2.5 text-xs text-rose-200 space-y-1"
                >
                  <p className="font-semibold text-rose-100">
                    Email Delivery Failed ({ticketSuccess.emailDeliveryStatus || 'error'}) — Not Sent to {officialContactEmail}
                  </p>
                  <p className="text-[11px] leading-relaxed">
                    {ticketSuccess.emailDeliveryError ||
                      'No working transactional email provider is configured on the server yet. Your ticket remains saved in the Admin Console.'}
                  </p>
                </div>
              )}
            </div>
          )}

          {ticketError && (
            <div
              role="alert"
              className="rounded-xl border border-rose-500/45 bg-rose-950/35 px-3.5 py-2.5 text-xs text-rose-200 flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <span>{ticketError}</span>
            </div>
          )}

          <form onSubmit={handleSubmitTicket} className="space-y-3.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[#D1D5DB] font-medium mb-1">
                  Customer Name <span className="text-[#D4AF37]">*</span>
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={100}
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="Your full name"
                  className="w-full min-h-[40px] px-3 rounded-lg border border-white/15 bg-[#08090C] text-white"
                />
              </div>
              <div>
                <label className="block text-[#D1D5DB] font-medium mb-1">
                  Registered Email Address <span className="text-[#D4AF37]">*</span>
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@domain.com"
                  className="w-full min-h-[40px] px-3 rounded-lg border border-white/15 bg-[#08090C] text-white"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[#D1D5DB] font-medium mb-1">
                  CCI User ID (when available)
                </label>
                <input
                  type="text"
                  value={accountCode}
                  onChange={(e) => setAccountCode(e.target.value.toUpperCase())}
                  placeholder="e.g. CCI-545756 (optional)"
                  className="w-full min-h-[40px] px-3 rounded-lg border border-white/15 bg-[#08090C] font-mono text-white"
                />
              </div>
              <div>
                <label className="block text-[#D1D5DB] font-medium mb-1">
                  Problem Category <span className="text-[#D4AF37]">*</span>
                </label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full min-h-[40px] px-3 rounded-lg border border-white/15 bg-[#08090C] text-white"
                >
                  {PROBLEM_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-[#D1D5DB] font-medium mb-1">
                Subject <span className="text-[#D4AF37]">*</span>
              </label>
              <input
                type="text"
                required
                minLength={3}
                maxLength={140}
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="Concise summary of your issue"
                className="w-full min-h-[40px] px-3 rounded-lg border border-white/15 bg-[#08090C] text-white"
              />
            </div>

            <div>
              <label className="block text-[#D1D5DB] font-medium mb-1">
                Detailed Description of the Problem <span className="text-[#D4AF37]">*</span>
              </label>
              <textarea
                required
                minLength={5}
                maxLength={3000}
                rows={4}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Include relevant details such as tx hash, deposit/withdrawal reference, or steps to reproduce..."
                className="w-full p-3 rounded-lg border border-white/15 bg-[#08090C] text-white resize-y"
              />
            </div>

            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-[#D1D5DB] font-medium inline-flex items-center gap-1.5">
                  <Paperclip className="w-3.5 h-3.5 text-[#D4AF37]" />
                  <span>Attachments (Optional — PNG, JPG, WEBP, PDF, TXT · max 2 files, 750 KB each)</span>
                </label>
                {attachments.length < MAX_ATTACHMENT_COUNT && (
                  <label className="cursor-pointer px-3 py-1.5 rounded-lg border border-[#D4AF37]/40 bg-[#14120B] hover:border-[#D4AF37] text-[#F5E1A4] font-semibold text-[11px] inline-flex items-center gap-1.5">
                    <Paperclip className="w-3 h-3" />
                    <span>Attach File</span>
                    <input
                      type="file"
                      multiple
                      accept=".png,.jpg,.jpeg,.webp,.pdf,.txt,image/png,image/jpeg,image/webp,application/pdf,text/plain"
                      onChange={(e) => void handleAttachmentSelect(e)}
                      className="sr-only"
                    />
                  </label>
                )}
              </div>
              {attachments.length > 0 && (
                <div className="space-y-1.5">
                  {attachments.map((att, idx) => (
                    <div
                      key={`${att.filename}-${idx}`}
                      className="flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-[#08090C] px-3 py-1.5 text-[11px]"
                    >
                      <span className="text-white truncate">
                        {att.filename}{' '}
                        <span className="text-[#9CA3AF]">
                          ({Math.max(1, Math.round(att.sizeBytes / 1024))} KB)
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setAttachments((prev) => prev.filter((_, itemIdx) => itemIdx !== idx))
                        }
                        aria-label={`Remove ${att.filename}`}
                        className="text-rose-400 hover:text-rose-300 p-1"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <button
              type="submit"
              disabled={ticketBusy}
              className="w-full min-h-[46px] px-5 rounded-xl bg-[#D4AF37] hover:bg-[#E5C65C] disabled:opacity-50 text-[#070709] font-bold text-sm tracking-wide inline-flex items-center justify-center gap-2 transition-colors"
            >
              {ticketBusy ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Submitting Ticket...
                </>
              ) : (
                'SUBMIT TICKET'
              )}
            </button>
          </form>

          {/* Authenticated Client's Previous Tickets & Agent Replies */}
          {token && tickets.length > 0 && (
            <div className="border-t border-white/10 pt-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <p className="font-semibold text-[#F5E1A4]">Your Submitted Support Tickets</p>
                <select
                  value={selectedTicketId || ''}
                  onChange={(e) => setSelectedTicketId(e.target.value)}
                  className="max-w-[240px] min-h-[34px] px-2.5 rounded-lg border border-white/15 bg-[#08090C] text-[11px] text-white"
                >
                  {tickets.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.ticketNumber} · {t.subject.slice(0, 24)} ({t.status})
                    </option>
                  ))}
                </select>
              </div>

              {activeTicket && (
                <div className="rounded-xl border border-white/10 bg-[#090A0E] p-3.5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] border-b border-white/10 pb-2">
                    <span className="font-mono font-bold text-[#F5E1A4]">
                      {activeTicket.ticketNumber} · {activeTicket.category}
                    </span>
                    <span className="uppercase font-semibold text-[#D4AF37]">
                      {activeTicket.status === 'escalated_human'
                        ? 'Submitted to Support'
                        : activeTicket.status}
                    </span>
                  </div>

                  <div className="space-y-2 max-h-48 overflow-y-auto">
                    {activeTicket.messages.map((m) => (
                      <div
                        key={m.id}
                        className={`rounded-lg p-2.5 border text-[11px] space-y-1 ${
                          m.senderRole === 'human_agent'
                            ? 'border-emerald-500/35 bg-emerald-950/25 text-emerald-100'
                            : 'border-white/10 bg-[#12141B] text-[#E5E7EB]'
                        }`}
                      >
                        <div className="flex items-center justify-between text-[10px] text-[#9CA3AF]">
                          <span className="font-semibold text-[#F5E1A4] inline-flex items-center gap-1">
                            {m.senderRole === 'human_agent' && (
                              <UserCheck className="w-3 h-3 text-emerald-400" />
                            )}
                            {m.senderLabel}
                          </span>
                          <span>{new Date(m.createdAt).toLocaleString()}</span>
                        </div>
                        <p className="whitespace-pre-wrap leading-relaxed">{m.content}</p>
                      </div>
                    ))}
                  </div>

                  {activeTicket.attachments && activeTicket.attachments.length > 0 && (
                    <div className="flex flex-wrap gap-2 pt-1">
                      {activeTicket.attachments.map((att) => (
                        <button
                          key={att.id}
                          type="button"
                          onClick={() => void handleDownloadAttachment(att.id, att.filename)}
                          className="px-2.5 py-1 rounded-lg border border-white/15 bg-[#12141B] hover:border-[#D4AF37]/50 text-[11px] text-[#F5E1A4] inline-flex items-center gap-1.5"
                        >
                          <Download className="w-3 h-3" />
                          <span>{att.filename}</span>
                        </button>
                      ))}
                    </div>
                  )}

                  {activeTicket.status !== 'resolved' && (
                    <form onSubmit={handleFollowUpSend} className="flex items-center gap-2 pt-1">
                      <input
                        type="text"
                        value={ticketFollowUp}
                        onChange={(e) => setTicketFollowUp(e.target.value)}
                        placeholder="Add a follow-up update to this ticket..."
                        className="flex-1 min-h-[36px] px-3 rounded-lg border border-white/15 bg-[#101116] text-xs text-white"
                      />
                      <button
                        type="submit"
                        disabled={followUpBusy || !ticketFollowUp.trim()}
                        className="min-h-[36px] px-3 rounded-lg bg-[#D4AF37] text-[#070709] font-bold text-xs"
                      >
                        {followUpBusy ? '...' : 'Send'}
                      </button>
                    </form>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function CustomerCareWidget({
  token,
  user,
  isOpen,
  onOpenChange,
  initialHumanAvailable = true,
  preset,
  onConsumePreset,
}: CustomerCareWidgetProps) {
  return (
    <>
      {!isOpen && (
        <button
          type="button"
          onClick={() => onOpenChange(true)}
          aria-label="Open CCI Customer Care"
          className="fixed bottom-5 right-5 z-50 min-h-[48px] px-4 py-2.5 rounded-full bg-[#D4AF37] hover:bg-[#E5C65C] text-[#070709] font-bold text-xs shadow-[0_8px_32px_rgba(212,175,55,0.35)] border border-[#F5E1A4]/60 flex items-center gap-2 transition-transform hover:scale-[1.03]"
        >
          <Headphones className="w-4 h-4 shrink-0" />
          <span>Customer Care</span>
        </button>
      )}

      {isOpen && (
        <div
          role="dialog"
          aria-label="CCI Customer Care"
          className="fixed bottom-4 right-4 z-50 w-[calc(100vw-2rem)] sm:w-[460px] max-h-[88vh] rounded-2xl border border-[#D4AF37]/45 bg-[#0C0D12] shadow-[0_16px_64px_rgba(0,0,0,0.88)] flex flex-col overflow-hidden"
        >
          <CustomerCarePanel
            token={token}
            user={user}
            initialHumanAvailable={initialHumanAvailable}
            preset={preset}
            onConsumePreset={onConsumePreset}
            onClose={() => onOpenChange(false)}
          />
        </div>
      )}
    </>
  );
}
