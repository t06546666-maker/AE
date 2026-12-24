import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  Bot,
  Check,
  CheckCheck,
  Clock,
  Download,
  FileText,
  Film,
  Image as ImageIcon,
  Info,
  Loader2,
  MessageCircle,
  Mic,
  Paperclip,
  Plus,
  RefreshCw,
  Search,
  Send,
  Square,
  Trash2,
  UserCheck,
  UserX,
  X,
} from 'lucide-react';
import { apiFetch, getAccessToken } from '../api';
import { useToast } from '../toast';
import './whatsapp-inbox.css';

type ConvStatus = 'open' | 'pending' | 'resolved';

type WaConversation = {
  id: string;
  phone: string;
  displayPhone: string;
  profileName: string;
  customerId: string | null;
  customerCode: string | null;
  customerName: string | null;
  isRegisteredCustomer: boolean;
  status: ConvStatus;
  unreadCount: number;
  lastMessageText: string;
  lastMessageType: string;
  lastMessageDirection: 'inbound' | 'outbound';
  lastMessageSource: 'customer' | 'admin' | 'automation';
  lastMessageStatus: string;
  lastMessageAt: number;
  lastCustomerMessageAt: number | null;
  windowOpen: boolean;
  windowExpiresAt: number | null;
  windowRemainingMs: number;
};

type WaMedia = {
  id?: string;
  mimeType?: string;
  filename?: string;
  size?: number;
  voice?: boolean;
  downloadUrl?: string;
};

type WaMessage = {
  id: string;
  metaMessageId: string | null;
  direction: 'inbound' | 'outbound';
  source: 'customer' | 'admin' | 'automation';
  type: string;
  text: string;
  media: WaMedia | null;
  template: { name: string; language?: string; components?: unknown[] } | null;
  status: 'received' | 'queued' | 'sent' | 'delivered' | 'read' | 'failed';
  errorCode: string | null;
  errorMessage: string | null;
  sentBy: { id: string; name: string } | null;
  automationType: string | null;
  timestamp: number;
};

type WaCustomerDetails = {
  registered: boolean;
  customer: {
    id: string;
    customerCode: string | null;
    name: string;
    phone: string;
    email: string;
    createdAt: string | null;
    registrationSource?: string | null;
  } | null;
  totalPoints: number;
  memberships: Array<{
    merchantId: string;
    merchantName: string;
    merchantCode: string;
    rewardPoints: number;
    qrScans: number;
  }>;
  recentOrders: Array<{
    id: string;
    orderNo: string;
    merchantName: string;
    amount: number;
    rewardPoints: number;
    rewardPercentage: number;
    source: string;
    createdAt: string | null;
  }>;
};

type WaTemplate = {
  name: string;
  language: string;
  category: string;
  bodyText: string;
  bodyParams: number;
  headerType: string | null;
  source: string;
};

type WaStatus = {
  configured: boolean;
  webhookVerifyConfigured: boolean;
  webhookSignatureConfigured: boolean;
  wabaConfigured: boolean;
  apiVersion: string;
  unreadConversations: number;
  unreadMessages: number;
};

function formatTime(ms: number) {
  if (!ms) return '';
  return new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

function formatListTime(ms: number) {
  if (!ms) return '';
  const d = new Date(ms);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return formatTime(ms);
  const y = new Date(now);
  y.setDate(now.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return 'Yesterday';
  return d.toLocaleDateString([], { day: '2-digit', month: 'short' });
}

function formatDateHeading(ms: number) {
  const d = new Date(ms);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return 'Today';
  const y = new Date(now);
  y.setDate(now.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return 'Yesterday';
  return d.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
}

function formatRemaining(ms: number) {
  if (ms <= 0) return 'Expired';
  const totalSec = Math.floor(ms / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) return `${h}h ${m}m left`;
  if (m > 0) return `${m}m ${s}s left`;
  return `${s}s left`;
}

function formatBytes(bytes?: number) {
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function initialsOf(name: string) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '#';
  return parts.slice(0, 2).map((p) => p[0]).join('').toUpperCase();
}

function renderStatusIcon(status: WaMessage['status']) {
  if (status === 'queued') return <Clock size={12} />;
  if (status === 'sent') return <Check size={13} />;
  if (status === 'delivered') return <CheckCheck size={13} />;
  if (status === 'read') return <CheckCheck size={13} color="#2563eb" />;
  if (status === 'failed') return <AlertCircle size={13} color="#dc2626" />;
  return null;
}

function SecureMedia({
  media,
  type,
  onZoom,
}: {
  media: WaMedia;
  type: string;
  onZoom: (url: string) => void;
}) {
  const [blobUrl, setBlobUrl] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!media.downloadUrl) return;
    let active = true;
    let created = '';
    setLoading(true);
    setError('');
    const token = getAccessToken();
    fetch(media.downloadUrl, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    })
      .then(async (res) => {
        if (!res.ok) throw new Error('Media unavailable');
        const blob = await res.blob();
        created = URL.createObjectURL(blob);
        if (active) setBlobUrl(created);
      })
      .catch((err) => {
        if (active) setError(err?.message || 'Could not load media');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      if (created) URL.revokeObjectURL(created);
    };
  }, [media.downloadUrl]);

  if (loading) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--muted)' }}>
        <Loader2 size={14} className="animate-spin" /> Loading media...
      </div>
    );
  }
  if (error || !blobUrl) {
    return (
      <div style={{ fontSize: 12, color: 'var(--danger)' }}>
        {error || 'Media unavailable'}
      </div>
    );
  }

  if (type === 'image' || type === 'sticker') {
    return <img src={blobUrl} alt={media.filename || 'WhatsApp image'} className="wa-media-img" onClick={() => onZoom(blobUrl)} />;
  }
  if (type === 'video') {
    return <video src={blobUrl} controls className="wa-media-video" />;
  }
  if (type === 'audio') {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        {media.voice ? (
          <span className="wa-source-chip"><Mic size={11} /> Voice message</span>
        ) : null}
        <audio src={blobUrl} controls className="wa-media-audio" />
      </div>
    );
  }
  return (
    <div className="wa-doc-card">
      <FileText size={20} color="var(--primary)" />
      <div className="wa-doc-info">
        <div className="wa-doc-name">{media.filename || 'Document'}</div>
        {media.size ? <div className="wa-doc-size">{formatBytes(media.size)}</div> : null}
      </div>
      <a
        href={blobUrl}
        download={media.filename || 'document'}
        className="icon-button"
        title="Download file"
      >
        <Download size={15} />
      </a>
    </div>
  );
}

export function AdminWhatsAppInbox() {
  const queryClient = useQueryClient();
  const { showToast } = useToast();
  const [params, setParams] = useSearchParams();
  const initialPhone = params.get('phone') || '';

  const [selectedPhone, setSelectedPhone] = useState(initialPhone);
  const [statusFilter, setStatusFilter] = useState<'all' | 'open' | 'pending' | 'resolved' | 'unread'>('all');
  const [search, setSearch] = useState('');
  const [showCustomerPanel, setShowCustomerPanel] = useState(() => window.innerWidth > 1180);
  const [draft, setDraft] = useState('');
  const [attachMenuOpen, setAttachMenuOpen] = useState(false);
  const [pendingAttachment, setPendingAttachment] = useState<{ file: File; type: 'image' | 'video' | 'document' | 'audio'; voice?: boolean } | null>(null);
  const [lightboxUrl, setLightboxUrl] = useState('');
  const [nowTick, setNowTick] = useState(() => Date.now());

  // Modals
  const [showNewChat, setShowNewChat] = useState(false);
  const [newChatPhone, setNewChatPhone] = useState('');
  const [newChatQuery, setNewChatQuery] = useState('');
  const [showTemplateModal, setShowTemplateModal] = useState(false);
  const [selectedTemplate, setSelectedTemplate] = useState<WaTemplate | null>(null);
  const [templateParams, setTemplateParams] = useState<string[]>([]);
  const [extraParamCount, setExtraParamCount] = useState(0);

  // Voice recording state
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputTypeRef = useRef<'image' | 'video' | 'document' | 'audio'>('image');
  const endRef = useRef<HTMLDivElement | null>(null);
  const lastMsgCountRef = useRef(0);

  useEffect(() => {
    const t = window.setInterval(() => setNowTick(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);

  useEffect(() => {
    const p = params.get('phone');
    if (p && p !== selectedPhone) setSelectedPhone(p);
  }, [params]);

  const statusQuery = useQuery({
    queryKey: ['wa-inbox-status'],
    queryFn: ({ signal }) => apiFetch<WaStatus>('/api/admin/whatsapp-inbox/status', { signal }),
    staleTime: 30_000,
  });

  const convsQuery = useQuery({
    queryKey: ['wa-inbox-convs', statusFilter, search],
    queryFn: ({ signal }) => {
      const qs = new URLSearchParams();
      qs.set('status', statusFilter);
      if (search.trim()) qs.set('search', search.trim());
      return apiFetch<{
        conversations: WaConversation[];
        counts: { all: number; open: number; pending: number; resolved: number; unread: number; unreadMessages: number };
      }>(`/api/admin/whatsapp-inbox/conversations?${qs.toString()}`, { signal });
    },
    refetchInterval: 3000,
  });

  const detailQuery = useQuery({
    queryKey: ['wa-inbox-detail', selectedPhone],
    enabled: Boolean(selectedPhone),
    queryFn: ({ signal }) =>
      apiFetch<{ conversation: WaConversation; messages: WaMessage[]; customer: WaCustomerDetails }>(
        `/api/admin/whatsapp-inbox/conversations/${encodeURIComponent(selectedPhone)}`,
        { signal },
      ),
    refetchInterval: 2500,
  });

  const templatesQuery = useQuery({
    queryKey: ['wa-inbox-templates'],
    enabled: showTemplateModal,
    queryFn: ({ signal }) =>
      apiFetch<{ source: string; templates: WaTemplate[]; warning?: string }>('/api/admin/whatsapp-inbox/templates', { signal }),
    staleTime: 60_000,
  });

  const customerLookupQuery = useQuery({
    queryKey: ['wa-inbox-customer-lookup', newChatQuery],
    enabled: showNewChat && newChatQuery.trim().length >= 2,
    queryFn: ({ signal }) =>
      apiFetch<{ customers: Array<{ id: string; customerCode: string; name: string; phone: string; displayPhone: string }> }>(
        `/api/admin/whatsapp-inbox/customers/lookup?q=${encodeURIComponent(newChatQuery.trim())}`,
        { signal },
      ),
  });

  const conversations = convsQuery.data?.conversations || [];
  const counts = convsQuery.data?.counts || { all: 0, open: 0, pending: 0, resolved: 0, unread: 0, unreadMessages: 0 };
  const activeConv = detailQuery.data?.conversation || null;
  const messages = detailQuery.data?.messages || [];
  const customerInfo = detailQuery.data?.customer || null;

  const liveWindowRemainingMs = activeConv?.windowExpiresAt
    ? Math.max(0, activeConv.windowExpiresAt - nowTick)
    : 0;
  const liveWindowOpen = liveWindowRemainingMs > 0;

  useEffect(() => {
    if (messages.length !== lastMsgCountRef.current) {
      lastMsgCountRef.current = messages.length;
      endRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages.length, selectedPhone]);

  // Clear unread when opening a conversation that has unread messages
  useEffect(() => {
    if (!activeConv || activeConv.unreadCount <= 0) return;
    void apiFetch(`/api/admin/whatsapp-inbox/conversations/${encodeURIComponent(activeConv.phone)}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ markRead: true }),
    }).then(() => {
      void queryClient.invalidateQueries({ queryKey: ['wa-inbox-convs'] });
      void queryClient.invalidateQueries({ queryKey: ['wa-inbox-unread'] });
    }).catch(() => {});
  }, [activeConv?.phone, activeConv?.unreadCount, queryClient]);

  const selectConversation = (phone: string) => {
    setSelectedPhone(phone);
    setPendingAttachment(null);
    setDraft('');
    lastMsgCountRef.current = 0;
    const next = new URLSearchParams(params);
    next.set('phone', phone);
    setParams(next, { replace: true });
  };

  const updateStatusMutation = useMutation({
    mutationFn: (payload: { status?: ConvStatus; markRead?: boolean }) =>
      apiFetch(`/api/admin/whatsapp-inbox/conversations/${encodeURIComponent(selectedPhone)}/status`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['wa-inbox-convs'] });
      void queryClient.invalidateQueries({ queryKey: ['wa-inbox-detail', selectedPhone] });
      void queryClient.invalidateQueries({ queryKey: ['wa-inbox-unread'] });
    },
    onError: (err: Error) => showToast(err.message || 'Could not update conversation', 'error'),
  });

  const sendMutation = useMutation({
    mutationFn: async (formDataOrJson: FormData | Record<string, unknown>) => {
      const target = `/api/admin/whatsapp-inbox/conversations/${encodeURIComponent(selectedPhone)}/send`;
      if (formDataOrJson instanceof FormData) {
        return apiFetch(target, { method: 'POST', body: formDataOrJson });
      }
      return apiFetch(target, { method: 'POST', body: JSON.stringify(formDataOrJson) });
    },
    onSuccess: () => {
      setDraft('');
      setPendingAttachment(null);
      setShowTemplateModal(false);
      setSelectedTemplate(null);
      setTemplateParams([]);
      setExtraParamCount(0);
      void queryClient.invalidateQueries({ queryKey: ['wa-inbox-detail', selectedPhone] });
      void queryClient.invalidateQueries({ queryKey: ['wa-inbox-convs'] });
    },
    onError: (err: Error) => {
      showToast(err.message || 'Message failed to send', 'error');
      void queryClient.invalidateQueries({ queryKey: ['wa-inbox-detail', selectedPhone] });
    },
  });

  const startChatMutation = useMutation({
    mutationFn: (payload: { phone: string; name?: string }) =>
      apiFetch<{ conversation: WaConversation }>('/api/admin/whatsapp-inbox/conversations/start', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    onSuccess: (res) => {
      setShowNewChat(false);
      setNewChatPhone('');
      setNewChatQuery('');
      selectConversation(res.conversation.phone);
      void queryClient.invalidateQueries({ queryKey: ['wa-inbox-convs'] });
    },
    onError: (err: Error) => showToast(err.message || 'Could not start conversation', 'error'),
  });

  const handleSendTextOrAttachment = (e?: FormEvent) => {
    e?.preventDefault();
    if (!selectedPhone || sendMutation.isPending) return;
    if (!liveWindowOpen) {
      setShowTemplateModal(true);
      return;
    }
    if (pendingAttachment) {
      const form = new FormData();
      form.append('type', pendingAttachment.type);
      form.append('file', pendingAttachment.file, pendingAttachment.file.name);
      if (pendingAttachment.voice) form.append('voice', 'true');
      if (draft.trim()) form.append('caption', draft.trim());
      sendMutation.mutate(form);
      return;
    }
    if (!draft.trim()) return;
    sendMutation.mutate({ type: 'text', text: draft.trim() });
  };

  const handleSendTemplate = (e: FormEvent) => {
    e.preventDefault();
    if (!selectedTemplate || !selectedPhone) return;
    const count = Math.max(selectedTemplate.bodyParams, extraParamCount);
    const paramsList = templateParams.slice(0, count).map((p) => p.trim());
    sendMutation.mutate({
      type: 'template',
      templateName: selectedTemplate.name,
      languageCode: selectedTemplate.language || 'en',
      bodyParams: paramsList.filter((p) => p.length > 0),
    });
  };

  const openFilePicker = (type: 'image' | 'video' | 'document' | 'audio') => {
    fileInputTypeRef.current = type;
    setAttachMenuOpen(false);
    if (!fileInputRef.current) return;
    const acceptMap = {
      image: 'image/jpeg,image/png,image/webp',
      video: 'video/mp4,video/3gpp',
      audio: 'audio/ogg,audio/mpeg,audio/mp4,audio/aac,audio/amr',
      document: '.pdf,.txt,.csv,.doc,.docx,.xls,.xlsx,.ppt,.pptx',
    };
    fileInputRef.current.accept = acceptMap[type];
    fileInputRef.current.value = '';
    fileInputRef.current.click();
  };

  const startVoiceRecording = async () => {
    if (!liveWindowOpen) {
      setShowTemplateModal(true);
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      showToast('Voice recording is not supported in this browser. Use Audio file attach instead.', 'error');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const preferredTypes = ['audio/ogg;codecs=opus', 'audio/ogg', 'audio/mp4', 'audio/webm;codecs=opus', 'audio/webm'];
      const mimeType = preferredTypes.find((t) => MediaRecorder.isTypeSupported(t)) || '';
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      recordChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data?.size > 0) recordChunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecording(true);
      setRecordSeconds(0);
      recordTimerRef.current = window.setInterval(() => setRecordSeconds((s) => s + 1), 1000);
    } catch {
      showToast('Microphone permission denied or unavailable.', 'error');
    }
  };

  const stopVoiceRecording = (send: boolean) => {
    if (recordTimerRef.current) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    const recorder = mediaRecorderRef.current;
    if (!recorder) {
      setRecording(false);
      return;
    }
    recorder.onstop = () => {
      recorder.stream.getTracks().forEach((t) => t.stop());
      const mime = recorder.mimeType || 'audio/ogg';
      const baseMime = mime.split(';')[0].trim();
      if (send && recordChunksRef.current.length > 0) {
        const blob = new Blob(recordChunksRef.current, { type: baseMime });
        const ext = baseMime.includes('ogg') ? 'ogg' : baseMime.includes('mp4') ? 'm4a' : 'webm';
        const file = new File([blob], `voice-${Date.now()}.${ext}`, { type: baseMime });
        const form = new FormData();
        form.append('type', 'audio');
        form.append('voice', 'true');
        form.append('file', file, file.name);
        sendMutation.mutate(form);
      }
      recordChunksRef.current = [];
      setRecording(false);
      setRecordSeconds(0);
    };
    recorder.stop();
  };

  const groupedMessages = useMemo(() => {
    const out: Array<{ heading: string; items: WaMessage[] }> = [];
    for (const msg of messages) {
      const heading = formatDateHeading(msg.timestamp);
      const last = out[out.length - 1];
      if (!last || last.heading !== heading) {
        out.push({ heading, items: [msg] });
      } else {
        last.items.push(msg);
      }
    }
    return out;
  }, [messages]);

  const statusMissing = statusQuery.data && (!statusQuery.data.configured || !statusQuery.data.webhookVerifyConfigured || !statusQuery.data.webhookSignatureConfigured);

  return (
    <div className="wa-inbox-page">
      {statusMissing && (
        <div className="wa-inbox-banner">
          <span>
            WhatsApp Cloud API setup check:{' '}
            {!statusQuery.data?.configured && 'WA_TOKEN / WA_PHONE_ID missing. '}
            {!statusQuery.data?.webhookVerifyConfigured && 'WA_VERIFY_TOKEN missing. '}
            {!statusQuery.data?.webhookSignatureConfigured && 'WA_APP_SECRET missing. '}
          </span>
          <small>Configure on backend environment variables only.</small>
        </div>
      )}

      <div className={`wa-inbox-shell ${selectedPhone ? 'has-selection' : ''} ${showCustomerPanel && selectedPhone ? '' : 'panel-closed'}`}>
        {/* Left Pane: Conversation List */}
        <section className="wa-conv-pane" aria-label="WhatsApp conversations">
          <div className="wa-conv-header">
            <div className="wa-conv-title-row">
              <div className="wa-conv-title">
                <MessageCircle size={20} color="#087f42" />
                <span>WhatsApp Inbox</span>
                {counts.unreadMessages > 0 && <span className="wa-unread-pill">{counts.unreadMessages}</span>}
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                <button
                  type="button"
                  className="icon-button"
                  title="Sync past WhatsApp chats"
                  onClick={() => {
                    void apiFetch<{ scanned: number; imported: number; duplicates: number }>('/api/admin/whatsapp-inbox/sync-history', { method: 'POST' })
                      .then((res) => {
                        showToast(`Synced ${res.imported} past chats (${res.duplicates} already in inbox)`);
                        void queryClient.invalidateQueries({ queryKey: ['wa-inbox-convs'] });
                        void queryClient.invalidateQueries({ queryKey: ['wa-inbox-status'] });
                      })
                      .catch((err: Error) => showToast(err.message || 'Could not sync past chats', 'error'));
                  }}
                >
                  <RefreshCw size={15} />
                </button>
                <button
                  type="button"
                  className="icon-button"
                  title="Start new conversation"
                  onClick={() => setShowNewChat(true)}
                >
                  <Plus size={16} />
                </button>
              </div>
            </div>

            <div className="wa-search-box">
              <Search size={15} />
              <input
                placeholder="Search customer, phone, message…"
                value={search}
                onChange={(e) => {
                  const next = e.target.value;
                  setSearch(next);
                  if (next.trim() && statusFilter !== 'all') {
                    setStatusFilter('all');
                  }
                }}
              />
            </div>

            <div className="wa-filter-row">
              {([
                ['all', `All (${counts.all})`],
                ['unread', `Unread (${counts.unread})`],
                ['open', `Open (${counts.open})`],
                ['pending', `Pending (${counts.pending})`],
                ['resolved', `Resolved (${counts.resolved})`],
              ] as const).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  className={`wa-filter-chip ${statusFilter === key ? 'active' : ''}`}
                  onClick={() => setStatusFilter(key)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="wa-conv-list">
            {convsQuery.isLoading ? (
              <div className="wa-empty-chat"><Loader2 size={20} /> Loading conversations…</div>
            ) : conversations.length === 0 ? (
              <div className="wa-empty-chat">
                <MessageCircle size={28} />
                <div style={{ fontWeight: 700, color: 'var(--text)' }}>
                  {search.trim()
                    ? `No match for "${search.trim()}" in ${statusFilter}`
                    : statusFilter !== 'all'
                      ? `No ${statusFilter} conversations`
                      : 'No conversations yet'}
                </div>
                <small>
                  {statusFilter !== 'all'
                    ? `Try switching to All (${counts.all}) to view every conversation.`
                    : 'Incoming WhatsApp messages and outgoing AE templates will appear here automatically.'}
                </small>
                {statusFilter !== 'all' && (
                  <button
                    type="button"
                    className="button secondary"
                    onClick={() => setStatusFilter('all')}
                  >
                    Show All ({counts.all})
                  </button>
                )}
              </div>
            ) : (
              conversations.map((conv) => {
                const name = conv.customerName || conv.profileName || conv.displayPhone;
                const convOpen = conv.windowExpiresAt ? conv.windowExpiresAt > nowTick : false;
                return (
                  <button
                    key={conv.phone}
                    type="button"
                    className={`wa-conv-item ${selectedPhone === conv.phone ? 'active' : ''}`}
                    onClick={() => selectConversation(conv.phone)}
                  >
                    <div className={`wa-avatar ${conv.isRegisteredCustomer ? 'registered' : ''}`}>
                      {initialsOf(name)}
                    </div>
                    <div className="wa-conv-meta">
                      <div className="wa-conv-top">
                        <span className="wa-conv-name">{name}</span>
                        <span className="wa-conv-time">{formatListTime(conv.lastMessageAt)}</span>
                      </div>
                      <div className="wa-conv-preview">
                        <span className="wa-conv-snippet">
                          {conv.lastMessageDirection === 'outbound' && (
                            <span style={{ marginRight: 4, verticalAlign: 'middle', display: 'inline-flex' }}>
                              {renderStatusIcon(conv.lastMessageStatus as WaMessage['status'])}
                            </span>
                          )}
                          {conv.lastMessageText || conv.displayPhone}
                        </span>
                        {conv.unreadCount > 0 && <span className="wa-unread-pill">{conv.unreadCount}</span>}
                      </div>
                      <div className="wa-conv-tags">
                        <span className={`wa-tag ${conv.status}`}>{conv.status}</span>
                        {!conv.isRegisteredCustomer && <span className="wa-tag guest">Guest</span>}
                        <span className={`wa-tag ${convOpen ? 'window-open' : 'window-closed'}`}>
                          {convOpen ? '24h Open' : 'Template only'}
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </section>

        {/* Center Pane: Chat Thread */}
        <section className="wa-chat-pane" aria-label="Chat thread">
          {!selectedPhone ? (
            <div className="wa-empty-chat">
              <MessageCircle size={40} color="#087f42" />
              <div style={{ fontSize: 16, fontWeight: 800, color: 'var(--text)' }}>AE WhatsApp Inbox</div>
              <p style={{ maxWidth: 360 }}>
                Select a conversation to reply directly, view automated AE messages, check customer points, or send approved templates.
              </p>
              <button type="button" className="button whatsapp" onClick={() => setShowNewChat(true)}>
                <Plus size={15} /> Start new chat
              </button>
            </div>
          ) : (
            <>
              <header className="wa-chat-header">
                <div className="wa-chat-identity">
                  <button
                    type="button"
                    className="icon-button wa-mobile-back"
                    title="Back to list"
                    onClick={() => {
                      setSelectedPhone('');
                      const next = new URLSearchParams(params);
                      next.delete('phone');
                      setParams(next, { replace: true });
                    }}
                  >
                    <ArrowLeft size={16} />
                  </button>
                  <div className={`wa-avatar ${activeConv?.isRegisteredCustomer ? 'registered' : ''}`}>
                    {initialsOf(activeConv?.customerName || activeConv?.profileName || selectedPhone)}
                  </div>
                  <div style={{ minWidth: 0 }}>
                    <div className="wa-chat-name-line">
                      <span className="wa-chat-name">
                        {activeConv?.customerName || activeConv?.profileName || activeConv?.displayPhone || selectedPhone}
                      </span>
                      {activeConv?.isRegisteredCustomer ? (
                        <span className="wa-tag resolved"><UserCheck size={10} style={{ display: 'inline', marginRight: 2 }} /> AE Customer</span>
                      ) : (
                        <span className="wa-tag guest"><UserX size={10} style={{ display: 'inline', marginRight: 2 }} /> Unregistered</span>
                      )}
                    </div>
                    <div className="wa-chat-sub">
                      <span>{activeConv?.displayPhone || `+${selectedPhone}`}</span>
                      {activeConv?.customerCode && <span>• {activeConv.customerCode}</span>}
                    </div>
                  </div>
                </div>

                <div className="wa-chat-actions">
                  <span className={`wa-window-pill ${liveWindowOpen ? 'open' : 'expired'}`}>
                    <Clock size={12} />
                    {liveWindowOpen ? `24h window: ${formatRemaining(liveWindowRemainingMs)}` : '24h window expired'}
                  </span>
                  <select
                    className="wa-status-select"
                    value={activeConv?.status || 'open'}
                    aria-label="Conversation status"
                    onChange={(e) => updateStatusMutation.mutate({ status: e.target.value as ConvStatus })}
                  >
                    <option value="open">Open</option>
                    <option value="pending">Pending</option>
                    <option value="resolved">Resolved</option>
                  </select>
                  {activeConv && activeConv.unreadCount > 0 && (
                    <button
                      type="button"
                      className="button secondary"
                      onClick={() => updateStatusMutation.mutate({ markRead: true })}
                    >
                      Mark read
                    </button>
                  )}
                  <button
                    type="button"
                    className="icon-button"
                    title="Toggle customer details"
                    onClick={() => setShowCustomerPanel((v) => !v)}
                  >
                    <Info size={16} />
                  </button>
                </div>
              </header>

              <div className="wa-messages-scroll">
                {detailQuery.isLoading ? (
                  <div className="wa-empty-chat"><Loader2 size={20} /> Loading messages…</div>
                ) : groupedMessages.length === 0 ? (
                  <div className="wa-empty-chat">
                    <p>No messages yet in this conversation.</p>
                    <button type="button" className="button whatsapp" onClick={() => setShowTemplateModal(true)}>
                      Send approved template
                    </button>
                  </div>
                ) : (
                  groupedMessages.map((group) => (
                    <div key={group.heading} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      <div className="wa-date-divider">{group.heading}</div>
                      {group.items.map((msg) => (
                        <div
                          key={msg.id}
                          className={`wa-msg-row ${msg.direction} ${msg.source === 'automation' ? 'automation' : ''} ${msg.status === 'failed' ? 'failed' : ''}`}
                        >
                          <div className="wa-bubble">
                            {msg.source === 'automation' && (
                              <span className="wa-source-chip">
                                <Bot size={11} /> Automated{msg.automationType ? ` · ${msg.automationType.replace(/_/g, ' ')}` : ''}
                              </span>
                            )}
                            {msg.source === 'admin' && msg.sentBy?.name && (
                              <span className="wa-source-chip" style={{ color: '#087f42' }}>
                                {msg.sentBy.name}
                              </span>
                            )}
                            {msg.media?.downloadUrl && (
                              <SecureMedia media={msg.media} type={msg.type} onZoom={setLightboxUrl} />
                            )}
                            {msg.text && <div style={{ whiteSpace: 'pre-wrap' }}>{msg.text}</div>}
                            {msg.status === 'failed' && msg.errorMessage && (
                              <div className="wa-msg-error">{msg.errorMessage}</div>
                            )}
                            <div className="wa-msg-meta">
                              <span>{formatTime(msg.timestamp)}</span>
                              {msg.direction === 'outbound' && (
                                <span title={msg.status}>{renderStatusIcon(msg.status)}</span>
                              )}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  ))
                )}
                <div ref={endRef} />
              </div>

              {/* Composer */}
              <div className="wa-composer">
                {!liveWindowOpen ? (
                  <div className="wa-window-locked">
                    <span>
                      The 24-hour customer service window has expired. Meta requires an approved WhatsApp template to message this contact.
                    </span>
                    <button
                      type="button"
                      className="button whatsapp"
                      onClick={() => setShowTemplateModal(true)}
                    >
                      <FileText size={15} /> Send Approved Template
                    </button>
                  </div>
                ) : (
                  <>
                    {pendingAttachment && (
                      <div className="wa-attachment-bar">
                        <span>
                          <strong>{pendingAttachment.type.toUpperCase()}:</strong> {pendingAttachment.file.name} ({formatBytes(pendingAttachment.file.size)})
                        </span>
                        <button type="button" className="icon-button" onClick={() => setPendingAttachment(null)} title="Remove attachment">
                          <X size={14} />
                        </button>
                      </div>
                    )}
                    <form className="wa-composer-row" onSubmit={handleSendTextOrAttachment}>
                      <input
                        ref={fileInputRef}
                        type="file"
                        hidden
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (!file) return;
                          setPendingAttachment({ file, type: fileInputTypeRef.current });
                        }}
                      />
                      <button
                        type="button"
                        className="icon-button"
                        title="Attach file"
                        onClick={() => setAttachMenuOpen((v) => !v)}
                        disabled={recording}
                      >
                        <Paperclip size={16} />
                      </button>
                      {attachMenuOpen && (
                        <div className="wa-attach-menu">
                          <button type="button" className="wa-attach-option" onClick={() => openFilePicker('image')}>
                            <ImageIcon size={15} /> Image (max 5 MB)
                          </button>
                          <button type="button" className="wa-attach-option" onClick={() => openFilePicker('video')}>
                            <Film size={15} /> Video (max 16 MB)
                          </button>
                          <button type="button" className="wa-attach-option" onClick={() => openFilePicker('document')}>
                            <FileText size={15} /> Document (max 20 MB)
                          </button>
                          <button type="button" className="wa-attach-option" onClick={() => openFilePicker('audio')}>
                            <Mic size={15} /> Audio file (max 16 MB)
                          </button>
                          <button
                            type="button"
                            className="wa-attach-option"
                            onClick={() => {
                              setAttachMenuOpen(false);
                              setShowTemplateModal(true);
                            }}
                          >
                            <Bot size={15} /> Approved Template
                          </button>
                        </div>
                      )}

                      {recording ? (
                        <div className="wa-recording-bar">
                          <span>
                            <span className="wa-rec-dot" />
                            Recording voice… {Math.floor(recordSeconds / 60)}:{String(recordSeconds % 60).padStart(2, '0')}
                          </span>
                          <div style={{ display: 'flex', gap: 6 }}>
                            <button type="button" className="icon-button danger-icon" title="Cancel recording" onClick={() => stopVoiceRecording(false)}>
                              <Trash2 size={15} />
                            </button>
                            <button type="button" className="button whatsapp" onClick={() => stopVoiceRecording(true)}>
                              <Square size={12} /> Send Voice
                            </button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <textarea
                            className="wa-composer-textarea"
                            rows={1}
                            placeholder={pendingAttachment ? 'Add an optional caption…' : 'Type a WhatsApp reply…'}
                            value={draft}
                            onChange={(e) => setDraft(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' && !e.shiftKey) {
                                e.preventDefault();
                                handleSendTextOrAttachment();
                              }
                            }}
                          />
                          {!draft.trim() && !pendingAttachment ? (
                            <button
                              type="button"
                              className="icon-button"
                              title="Record voice message"
                              onClick={() => void startVoiceRecording()}
                            >
                              <Mic size={16} />
                            </button>
                          ) : null}
                          <button
                            type="submit"
                            className="button whatsapp"
                            disabled={sendMutation.isPending || (!draft.trim() && !pendingAttachment)}
                          >
                            {sendMutation.isPending ? <Loader2 size={15} /> : <Send size={15} />}
                            Send
                          </button>
                        </>
                      )}
                    </form>
                  </>
                )}
              </div>
            </>
          )}
        </section>

        {/* Right Pane: Matched AE Customer Info */}
        {selectedPhone && showCustomerPanel && (
          <aside className="wa-customer-pane" aria-label="Customer details">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <strong style={{ fontSize: 14 }}>Customer Profile</strong>
              <button type="button" className="icon-button" title="Close panel" onClick={() => setShowCustomerPanel(false)}>
                <X size={15} />
              </button>
            </div>

            {customerInfo?.registered && customerInfo.customer ? (
              <>
                <div className="wa-points-hero">
                  <small>Total AE Points</small>
                  <strong>{customerInfo.totalPoints.toLocaleString('en-IN')} pts</strong>
                  <small>{customerInfo.memberships.length} linked merchant{customerInfo.memberships.length === 1 ? '' : 's'}</small>
                </div>

                <div className="wa-info-card">
                  <div className="wa-info-row"><span>Name</span><strong>{customerInfo.customer.name}</strong></div>
                  <div className="wa-info-row"><span>Code</span><strong>{customerInfo.customer.customerCode || '—'}</strong></div>
                  <div className="wa-info-row"><span>Phone</span><strong>{activeConv?.displayPhone || customerInfo.customer.phone}</strong></div>
                  {customerInfo.customer.email && (
                    <div className="wa-info-row"><span>Email</span><strong>{customerInfo.customer.email}</strong></div>
                  )}
                  <Link
                    to={`/customers/${encodeURIComponent(customerInfo.customer.id)}`}
                    className="button secondary full-button"
                    style={{ marginTop: 6 }}
                  >
                    Open Full AE Profile
                  </Link>
                </div>

                {customerInfo.memberships.length > 0 && (
                  <div className="wa-info-card">
                    <strong style={{ fontSize: 12.5 }}>Merchant Points</strong>
                    {customerInfo.memberships.map((m) => (
                      <div key={m.merchantId} className="wa-txn-item">
                        <div>
                          <div style={{ fontWeight: 700 }}>{m.merchantName}</div>
                          <div style={{ color: 'var(--muted)', fontSize: 11 }}>{m.qrScans} scans</div>
                        </div>
                        <strong style={{ color: 'var(--green)' }}>{m.rewardPoints} pts</strong>
                      </div>
                    ))}
                  </div>
                )}

                <div className="wa-info-card">
                  <strong style={{ fontSize: 12.5 }}>Recent Transactions</strong>
                  {customerInfo.recentOrders.length === 0 ? (
                    <small style={{ color: 'var(--muted)' }}>No transactions yet.</small>
                  ) : (
                    customerInfo.recentOrders.map((o) => (
                      <div key={o.id} className="wa-txn-item">
                        <div>
                          <div style={{ fontWeight: 700 }}>{o.merchantName}</div>
                          <div style={{ color: 'var(--muted)', fontSize: 11 }}>
                            {o.orderNo || 'Order'} · {o.createdAt ? new Date(o.createdAt).toLocaleDateString() : ''}
                          </div>
                        </div>
                        <div style={{ textAlign: 'right' }}>
                          <div style={{ fontWeight: 700 }}>₹{o.amount.toLocaleString('en-IN')}</div>
                          <div style={{ color: 'var(--green)', fontSize: 11 }}>+{o.rewardPoints} pts</div>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </>
            ) : (
              <div className="wa-info-card">
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--muted)' }}>
                  <UserX size={18} />
                  <strong>Unregistered Contact</strong>
                </div>
                <small style={{ color: 'var(--muted)', lineHeight: 1.45 }}>
                  This WhatsApp number is not linked to an AE customer account yet. You can still message them directly here.
                </small>
                <div className="wa-info-row"><span>WhatsApp Name</span><strong>{activeConv?.profileName || '—'}</strong></div>
                <div className="wa-info-row"><span>Phone</span><strong>{activeConv?.displayPhone || `+${selectedPhone}`}</strong></div>
              </div>
            )}
          </aside>
        )}
      </div>

      {/* New Chat Modal */}
      {showNewChat && (
        <div className="wa-modal-backdrop" onClick={() => setShowNewChat(false)}>
          <div className="wa-modal" onClick={(e) => e.stopPropagation()}>
            <div className="wa-modal-header">
              <strong>Start WhatsApp Conversation</strong>
              <button type="button" className="icon-button" onClick={() => setShowNewChat(false)}><X size={15} /></button>
            </div>
            <form
              style={{ display: 'flex', gap: 8 }}
              onSubmit={(e) => {
                e.preventDefault();
                if (!newChatPhone.trim()) return;
                startChatMutation.mutate({ phone: newChatPhone.trim() });
              }}
            >
              <input
                className="wa-composer-textarea"
                placeholder="Any phone number (e.g. 9876543210 or 919876543210)"
                value={newChatPhone}
                onChange={(e) => setNewChatPhone(e.target.value)}
              />
              <button type="submit" className="button whatsapp" disabled={startChatMutation.isPending}>
                Open Chat
              </button>
            </form>
            <div className="wa-search-box">
              <Search size={15} />
              <input
                placeholder="Or search AE customer by name, phone, code…"
                value={newChatQuery}
                onChange={(e) => setNewChatQuery(e.target.value)}
              />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 260, overflowY: 'auto' }}>
              {(customerLookupQuery.data?.customers || []).map((c) => (
                <button
                  key={c.id}
                  type="button"
                  className="wa-template-item"
                  onClick={() => startChatMutation.mutate({ phone: c.phone, name: c.name })}
                >
                  <strong>{c.name} {c.customerCode ? `(${c.customerCode})` : ''}</strong>
                  <small style={{ color: 'var(--muted)' }}>{c.displayPhone}</small>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Approved Templates Modal */}
      {showTemplateModal && (
        <div className="wa-modal-backdrop" onClick={() => setShowTemplateModal(false)}>
          <div className="wa-modal" onClick={(e) => e.stopPropagation()}>
            <div className="wa-modal-header">
              <div>
                <strong>Send Approved WhatsApp Template</strong>
                <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                  Source: {templatesQuery.data?.source === 'meta_live' ? 'Synced from Meta' : 'Configured AE templates'}
                </div>
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                <button
                  type="button"
                  className="icon-button"
                  title="Refresh templates"
                  onClick={() => {
                    void apiFetch<{ source: string; templates: WaTemplate[]; warning?: string }>('/api/admin/whatsapp-inbox/templates?refresh=1')
                      .then((data) => queryClient.setQueryData(['wa-inbox-templates'], data))
                      .catch((err: Error) => showToast(err.message || 'Could not refresh templates', 'error'));
                  }}
                >
                  <RefreshCw size={14} />
                </button>
                <button type="button" className="icon-button" onClick={() => setShowTemplateModal(false)}><X size={15} /></button>
              </div>
            </div>

            {templatesQuery.isLoading ? (
              <div style={{ padding: 20, textAlign: 'center' }}><Loader2 size={18} /> Loading approved templates…</div>
            ) : (
              <form onSubmit={handleSendTemplate} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 220, overflowY: 'auto' }}>
                  {(templatesQuery.data?.templates || []).map((tpl) => (
                    <button
                      key={`${tpl.name}_${tpl.language}`}
                      type="button"
                      className={`wa-template-item ${selectedTemplate?.name === tpl.name ? 'selected' : ''}`}
                      onClick={() => {
                        setSelectedTemplate(tpl);
                        setTemplateParams(Array.from({ length: tpl.bodyParams }, () => ''));
                        setExtraParamCount(tpl.bodyParams);
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                        <strong style={{ fontSize: 13 }}>{tpl.name}</strong>
                        <span className="wa-tag open">{tpl.language}</span>
                      </div>
                      {tpl.bodyText && <small style={{ color: 'var(--muted)' }}>{tpl.bodyText}</small>}
                    </button>
                  ))}
                </div>

                {selectedTemplate && (
                  <div className="wa-info-card">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <strong style={{ fontSize: 12.5 }}>Parameters for {selectedTemplate.name}</strong>
                      <button
                        type="button"
                        className="button secondary"
                        style={{ minHeight: 28, padding: '2px 8px', fontSize: 11.5 }}
                        onClick={() => setExtraParamCount((n) => n + 1)}
                      >
                        + Add variable
                      </button>
                    </div>
                    {Array.from({ length: Math.max(selectedTemplate.bodyParams, extraParamCount) }).map((_, i) => (
                      <input
                        key={i}
                        className="wa-composer-textarea"
                        placeholder={`Value for {{${i + 1}}}`}
                        value={templateParams[i] || ''}
                        onChange={(e) => {
                          const next = [...templateParams];
                          next[i] = e.target.value;
                          setTemplateParams(next);
                        }}
                      />
                    ))}
                  </div>
                )}

                <button
                  type="submit"
                  className="button whatsapp full-button"
                  disabled={!selectedTemplate || sendMutation.isPending}
                >
                  {sendMutation.isPending ? <Loader2 size={15} /> : <Send size={15} />}
                  Send Template
                </button>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Image Lightbox */}
      {lightboxUrl && (
        <div className="wa-lightbox" onClick={() => setLightboxUrl('')}>
          <img src={lightboxUrl} alt="Preview" onClick={(e) => e.stopPropagation()} />
        </div>
      )}
    </div>
  );
}

export default AdminWhatsAppInbox;
