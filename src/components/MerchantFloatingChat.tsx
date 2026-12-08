import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useLocation } from 'react-router-dom';
import { Loader2, MessageCircle, Minus, Send, X } from 'lucide-react';
import { apiFetch } from '../api';
import { uiText } from '../uiText';

type FloatingThread = {
  id: string;
  customerId: string;
  customerName: string;
  lastMessage?: string;
  lastSenderRole?: 'customer' | 'merchant';
  updatedAt?: number;
  unreadForMerchant?: number;
};

type FloatingMessage = {
  id: string;
  message: string;
  role: 'customer' | 'merchant';
  senderName?: string;
  createdAt: number;
};

function initialsForName(name?: string): string {
  const parts = String(name || 'AE')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'AE';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] || ''}${parts[1][0] || ''}`.toUpperCase();
}

export function MerchantFloatingChat() {
  const location = useLocation();
  const queryClient = useQueryClient();
  const onInboxPage = location.pathname === '/shop-chats';

  const [expanded, setExpanded] = useState(false);
  const [selectedCustomerId, setSelectedCustomerId] = useState('');
  const [dismissedAtMap, setDismissedAtMap] = useState<Record<string, number>>({});
  const [draft, setDraft] = useState('');
  const [sendError, setSendError] = useState('');
  const [isNarrow, setIsNarrow] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth <= 900 : true
  );
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onResize = () => setIsNarrow(window.innerWidth <= 900);
    window.addEventListener('resize', onResize, { passive: true });
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const threadsQuery = useQuery({
    queryKey: ['merchant-shop-chats'],
    enabled: !onInboxPage,
    queryFn: ({ signal }) => apiFetch<{ threads: FloatingThread[] }>('/api/merchant/shop-chats', { signal }),
    refetchInterval: 5000,
  });

  const threads = threadsQuery.data?.threads || [];

  const unreadThreads = useMemo(
    () =>
      threads.filter((t) => {
        const unread = Number(t.unreadForMerchant || 0);
        if (unread <= 0) return false;
        const dismissedStamp = dismissedAtMap[t.customerId] || 0;
        return Number(t.updatedAt || 0) > dismissedStamp;
      }),
    [threads, dismissedAtMap]
  );

  const totalUnread = unreadThreads.reduce((sum, t) => sum + Number(t.unreadForMerchant || 0), 0);

  const targetThread = useMemo(() => {
    if (selectedCustomerId) {
      const exact = threads.find((t) => t.customerId === selectedCustomerId);
      if (exact) return exact;
    }
    return unreadThreads[0] || threads[0] || null;
  }, [selectedCustomerId, threads, unreadThreads]);

  useEffect(() => {
    if (unreadThreads.length > 0 && !expanded && !selectedCustomerId) {
      setSelectedCustomerId(unreadThreads[0].customerId);
    }
  }, [unreadThreads, expanded, selectedCustomerId]);

  const activeCustomerId = targetThread?.customerId || '';

  const messagesQuery = useQuery({
    queryKey: ['merchant-shop-chat-messages', activeCustomerId],
    enabled: !onInboxPage && expanded && Boolean(activeCustomerId),
    queryFn: ({ signal }) =>
      apiFetch<{ thread: FloatingThread | null; messages: FloatingMessage[] }>(
        `/api/merchant/shop-chats/${encodeURIComponent(activeCustomerId)}`,
        { signal }
      ),
    refetchInterval: expanded ? 4000 : false,
  });

  const sendMutation = useMutation({
    mutationFn: (message: string) =>
      apiFetch<FloatingMessage>(`/api/merchant/shop-chats/${encodeURIComponent(activeCustomerId)}`, {
        method: 'POST',
        body: JSON.stringify({ message }),
      }),
    onSuccess: () => {
      setDraft('');
      setSendError('');
      void queryClient.invalidateQueries({ queryKey: ['merchant-shop-chat-messages', activeCustomerId] });
      void queryClient.invalidateQueries({ queryKey: ['merchant-shop-chats'] });
    },
    onError: (err: Error) => {
      setSendError(err.message || 'Unable to send reply.');
    },
  });

  const messages = messagesQuery.data?.messages || [];

  useEffect(() => {
    if (expanded) {
      endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [messages.length, expanded, activeCustomerId]);

  if (onInboxPage) return null;

  const topAlertThread = unreadThreads[0] || null;
  if (!expanded && !topAlertThread) {
    return null;
  }

  const bottomOffset = isNarrow ? 'calc(84px + env(safe-area-inset-bottom, 0px))' : '22px';

  function handleDismissPopup(thread: FloatingThread) {
    setDismissedAtMap((prev) => ({
      ...prev,
      [thread.customerId]: Math.max(Number(thread.updatedAt || 0), Date.now()),
    }));
    if (selectedCustomerId === thread.customerId) {
      setSelectedCustomerId('');
    }
    setExpanded(false);
  }

  function handleSend(e: FormEvent) {
    e.preventDefault();
    const clean = draft.trim();
    if (!clean || !activeCustomerId || sendMutation.isPending) return;
    sendMutation.mutate(clean);
  }

  if (!expanded && topAlertThread) {
    return (
      <div
        role="region"
        aria-label={uiText('Incoming customer message')}
        style={{
          position: 'fixed',
          right: 14,
          bottom: bottomOffset,
          zIndex: 85,
          maxWidth: 'calc(100vw - 28px)',
          display: 'flex',
          alignItems: 'center',
          gap: 8,
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            background: '#ffffff',
            border: '1.5px solid #bfdbfe',
            borderRadius: 999,
            padding: '6px 10px 6px 6px',
            boxShadow: '0 10px 26px rgba(15, 23, 42, 0.16)',
            maxWidth: 'min(320px, calc(100vw - 28px))',
          }}
        >
          <button
            type="button"
            onClick={() => {
              setSelectedCustomerId(topAlertThread.customerId);
              setExpanded(true);
            }}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 9,
              border: 'none',
              background: 'transparent',
              padding: 0,
              cursor: 'pointer',
              minWidth: 0,
              textAlign: 'left',
            }}
          >
            <span
              style={{
                position: 'relative',
                width: 40,
                height: 40,
                borderRadius: '50%',
                background: 'linear-gradient(135deg, #3158f5 0%, #1d4ed8 100%)',
                color: '#ffffff',
                fontWeight: 900,
                fontSize: 13,
                display: 'grid',
                placeItems: 'center',
                flexShrink: 0,
                boxShadow: '0 3px 10px rgba(49, 88, 245, 0.35)',
              }}
            >
              {initialsForName(topAlertThread.customerName)}
              <span
                style={{
                  position: 'absolute',
                  top: -4,
                  right: -4,
                  minWidth: 18,
                  height: 18,
                  padding: '0 4px',
                  borderRadius: 999,
                  background: '#ef4444',
                  color: '#ffffff',
                  fontSize: 10,
                  fontWeight: 800,
                  display: 'grid',
                  placeItems: 'center',
                  border: '2px solid #ffffff',
                }}
              >
                {totalUnread}
              </span>
            </span>

            <div style={{ minWidth: 0, flex: 1 }}>
              <div
                style={{
                  fontSize: 13,
                  fontWeight: 800,
                  color: '#0f172a',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {topAlertThread.customerName}
              </div>
              <div
                style={{
                  fontSize: 11.5,
                  color: '#475569',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {topAlertThread.lastMessage || uiText('New message — tap to reply')}
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => handleDismissPopup(topAlertThread)}
            aria-label={uiText('Dismiss chat popup')}
            style={{
              width: 24,
              height: 24,
              borderRadius: '50%',
              border: 'none',
              background: '#f1f5f9',
              color: '#64748b',
              display: 'grid',
              placeItems: 'center',
              cursor: 'pointer',
              flexShrink: 0,
            }}
          >
            <X size={13} />
          </button>
        </div>
      </div>
    );
  }

  return (
    <section
      role="dialog"
      aria-label={uiText('Quick customer reply')}
      style={{
        position: 'fixed',
        right: 12,
        bottom: bottomOffset,
        zIndex: 90,
        width: 'min(360px, calc(100vw - 24px))',
        background: '#ffffff',
        borderRadius: 18,
        border: '1px solid #cbd5e1',
        boxShadow: '0 16px 38px rgba(15, 23, 42, 0.22)',
        overflow: 'hidden',
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      <header
        style={{
          padding: '10px 12px',
          background: 'linear-gradient(135deg, #1e3a8a 0%, #3158f5 100%)',
          color: '#ffffff',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 9, minWidth: 0 }}>
          <span
            style={{
              width: 34,
              height: 34,
              borderRadius: '50%',
              background: 'rgba(255, 255, 255, 0.2)',
              color: '#ffffff',
              fontSize: 12,
              fontWeight: 900,
              display: 'grid',
              placeItems: 'center',
              flexShrink: 0,
            }}
          >
            {initialsForName(targetThread?.customerName)}
          </span>
          <div style={{ minWidth: 0 }}>
            <div
              style={{
                fontSize: 13.5,
                fontWeight: 800,
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {targetThread?.customerName || uiText('Customer Chat')}
            </div>
            <div style={{ fontSize: 10.5, opacity: 0.85 }}>
              {uiText('Quick reply · Privacy protected')}
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
          <Link
            to={activeCustomerId ? `/shop-chats?customerId=${encodeURIComponent(activeCustomerId)}` : '/shop-chats'}
            onClick={() => setExpanded(false)}
            style={{
              color: '#ffffff',
              fontSize: 11,
              fontWeight: 700,
              textDecoration: 'none',
              background: 'rgba(255, 255, 255, 0.16)',
              padding: '4px 8px',
              borderRadius: 8,
            }}
          >
            {uiText('Full Chat')}
          </Link>
          <button
            type="button"
            onClick={() => setExpanded(false)}
            aria-label={uiText('Minimize chat')}
            style={{
              width: 26,
              height: 26,
              borderRadius: 8,
              border: 'none',
              background: 'rgba(255, 255, 255, 0.16)',
              color: '#ffffff',
              display: 'grid',
              placeItems: 'center',
              cursor: 'pointer',
            }}
          >
            <Minus size={14} />
          </button>
          {targetThread && (
            <button
              type="button"
              onClick={() => handleDismissPopup(targetThread)}
              aria-label={uiText('Close chat popup')}
              style={{
                width: 26,
                height: 26,
                borderRadius: 8,
                border: 'none',
                background: 'rgba(255, 255, 255, 0.16)',
                color: '#ffffff',
                display: 'grid',
                placeItems: 'center',
                cursor: 'pointer',
              }}
            >
              <X size={14} />
            </button>
          )}
        </div>
      </header>

      {unreadThreads.length > 1 && (
        <div
          style={{
            display: 'flex',
            gap: 6,
            padding: '6px 10px',
            background: '#eff6ff',
            borderBottom: '1px solid #dbeafe',
            overflowX: 'auto',
          }}
        >
          {unreadThreads.map((t) => {
            const active = t.customerId === activeCustomerId;
            return (
              <button
                key={t.customerId}
                type="button"
                onClick={() => setSelectedCustomerId(t.customerId)}
                style={{
                  border: active ? '1px solid #2563eb' : '1px solid #bfdbfe',
                  background: active ? '#2563eb' : '#ffffff',
                  color: active ? '#ffffff' : '#1e40af',
                  borderRadius: 999,
                  padding: '3px 9px',
                  fontSize: 11,
                  fontWeight: 700,
                  whiteSpace: 'nowrap',
                  cursor: 'pointer',
                }}
              >
                {t.customerName} ({t.unreadForMerchant})
              </button>
            );
          })}
        </div>
      )}

      <div
        style={{
          padding: 12,
          background: '#f8fafc',
          maxHeight: 210,
          minHeight: 120,
          overflowY: 'auto',
          display: 'flex',
          flexDirection: 'column',
          gap: 7,
        }}
      >
        {messagesQuery.isPending ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: '#64748b', fontSize: 12 }}>
            <Loader2 size={14} className="animate-spin" /> {uiText('Loading messages...')}
          </div>
        ) : messages.length === 0 ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: '#64748b', fontSize: 12 }}>
            <MessageCircle size={14} /> {uiText('No messages yet.')}
          </div>
        ) : (
          messages.map((m) => {
            const mine = m.role === 'merchant';
            return (
              <div key={m.id} style={{ display: 'flex', justifyContent: mine ? 'flex-end' : 'flex-start' }}>
                <div
                  style={{
                    maxWidth: '82%',
                    padding: '7px 11px',
                    borderRadius: 12,
                    fontSize: 12.5,
                    background: mine ? '#3158f5' : '#ffffff',
                    color: mine ? '#ffffff' : '#0f172a',
                    border: mine ? 'none' : '1px solid #e2e8f0',
                  }}
                >
                  <div style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{m.message}</div>
                  <small style={{ display: 'block', marginTop: 2, fontSize: 9.5, opacity: 0.75, textAlign: mine ? 'right' : 'left' }}>
                    {new Date(m.createdAt).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' }).replace(/\b(am|pm)\b/gi, p => p.toUpperCase())}
                  </small>
                </div>
              </div>
            );
          })
        )}
        <div ref={endRef} />
      </div>

      {sendError && (
        <div style={{ padding: '5px 12px', background: '#fef2f2', color: '#b91c1c', fontSize: 11.5, fontWeight: 700 }}>
          {sendError}
        </div>
      )}

      <form
        onSubmit={handleSend}
        style={{
          padding: '8px 10px',
          borderTop: '1px solid #e2e8f0',
          display: 'flex',
          gap: 6,
          background: '#ffffff',
          alignItems: 'center',
        }}
      >
        <input
          type="text"
          value={draft}
          maxLength={1000}
          disabled={!activeCustomerId || sendMutation.isPending}
          placeholder={uiText('Reply quickly...')}
          onChange={(e) => setDraft(e.target.value)}
          style={{ flex: 1, minWidth: 0, fontSize: 13 }}
        />
        <button
          type="submit"
          disabled={!activeCustomerId || !draft.trim() || sendMutation.isPending}
          aria-label={uiText('Send reply')}
          style={{
            width: 36,
            height: 36,
            borderRadius: '50%',
            border: 'none',
            background: '#3158f5',
            color: '#ffffff',
            display: 'grid',
            placeItems: 'center',
            cursor: !activeCustomerId || !draft.trim() || sendMutation.isPending ? 'not-allowed' : 'pointer',
            opacity: !activeCustomerId || !draft.trim() || sendMutation.isPending ? 0.5 : 1,
            flexShrink: 0,
          }}
        >
          <Send size={15} />
        </button>
      </form>
    </section>
  );
}
