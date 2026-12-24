import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bot, Clock, MessageCircle, RefreshCw, ArrowRight, ShieldCheck } from 'lucide-react';
import { Link } from 'react-router-dom';
import { apiFetch } from '../api';
import { useToast } from '../toast';
import { uiText } from '../uiText';

type RecentConv = {
  phone: string;
  displayPhone: string;
  profileName: string;
  customerName: string | null;
  customerCode: string | null;
  isRegisteredCustomer: boolean;
  unreadCount: number;
  lastMessageText: string;
  lastMessageAt: number;
  windowOpen: boolean;
};

type WaOverviewStatus = {
  configured: boolean;
  webhookVerifyConfigured: boolean;
  webhookSignatureConfigured: boolean;
  wabaConfigured: boolean;
  apiVersion: string;
  registrationOnlyMode: boolean;
  botAutoReplyEnabled: boolean;
  totalConversations: number;
  openWindowsCount: number;
  unreadConversations: number;
  unreadMessages: number;
  recentConversations: RecentConv[];
};

function shortTime(ms: number) {
  if (!ms) return '';
  const diffMin = Math.floor((Date.now() - ms) / 60_000);
  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffH = Math.floor(diffMin / 60);
  if (diffH < 24) return `${diffH}h ago`;
  return new Date(ms).toLocaleDateString([], { day: '2-digit', month: 'short' });
}

export function AdminWhatsAppCard() {
  const queryClient = useQueryClient();
  const { showToast } = useToast();

  const status = useQuery({
    queryKey: ['wa-inbox-status'],
    queryFn: ({ signal }) => apiFetch<WaOverviewStatus>('/api/admin/whatsapp-inbox/status', { signal }),
    refetchInterval: 15_000,
  });

  const toggleBot = useMutation({
    mutationFn: (enabled: boolean) =>
      apiFetch('/api/admin/whatsapp-inbox/settings', {
        method: 'PATCH',
        body: JSON.stringify({ botAutoReplyEnabled: enabled }),
      }),
    onSuccess: (_res, enabled) => {
      showToast(enabled ? 'WhatsApp Bot Auto-Reply is now LIVE' : 'WhatsApp Bot Auto-Reply paused');
      void queryClient.invalidateQueries({ queryKey: ['wa-inbox-status'] });
    },
    onError: (err: Error) => showToast(err.message || 'Could not update bot setting', 'error'),
  });

  const syncHistory = useMutation({
    mutationFn: () =>
      apiFetch<{ scanned: number; imported: number; duplicates: number }>('/api/admin/whatsapp-inbox/sync-history', {
        method: 'POST',
      }),
    onSuccess: (res) => {
      showToast(`Synced ${res.imported} past chats (${res.duplicates} already in inbox)`);
      void queryClient.invalidateQueries({ queryKey: ['wa-inbox-status'] });
      void queryClient.invalidateQueries({ queryKey: ['wa-inbox-convs'] });
    },
    onError: (err: Error) => showToast(err.message || 'Could not sync past chats', 'error'),
  });

  const data = status.data;
  const webhookHealthy = Boolean(data?.configured && data?.webhookVerifyConfigured && data?.webhookSignatureConfigured);
  const recents = data?.recentConversations || [];

  return (
    <section
      className="admin-card"
      style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 14 }}
      aria-label={uiText('WhatsApp Bot & Cloud API Status')}
    >
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <span
            style={{
              width: 42,
              height: 42,
              borderRadius: 12,
              background: 'var(--green-soft)',
              color: 'var(--green)',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <Bot size={22} />
          </span>
          <div>
            <h2 style={{ fontSize: 16, fontWeight: 800, margin: 0 }}>{uiText('WhatsApp Bot & Cloud API Status')}</h2>
            <p style={{ fontSize: 12.5, color: 'var(--muted)', margin: '2px 0 0' }}>
              {uiText('Real-time webhook health, bot auto-reply toggle, and incoming customer threads')}
            </p>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="button secondary"
            disabled={syncHistory.isPending}
            onClick={() => syncHistory.mutate()}
            title="Import recent inbound WhatsApp history from Supabase without sending push alerts"
          >
            <RefreshCw size={14} />
            {syncHistory.isPending ? 'Syncing…' : uiText('Sync Past Chats')}
          </button>
          <Link to="/admin/whatsapp-inbox" className="button whatsapp">
            <MessageCircle size={15} />
            {uiText('Open WhatsApp Inbox')}
            {data?.unreadMessages ? ` (${data.unreadMessages})` : ''}
          </Link>
        </div>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <span
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 5,
            fontSize: 12,
            fontWeight: 700,
            padding: '5px 10px',
            borderRadius: 999,
            background: webhookHealthy ? 'var(--green-soft)' : 'var(--amber-soft)',
            color: webhookHealthy ? 'var(--green)' : 'var(--amber)',
          }}
        >
          <ShieldCheck size={13} />
          {status.isPending ? 'Checking…' : webhookHealthy ? 'Webhook Connected' : 'Setup Incomplete'}
        </span>

        {data?.registrationOnlyMode && (
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
              fontSize: 12,
              fontWeight: 700,
              padding: '5px 10px',
              borderRadius: 999,
              background: 'var(--primary-soft)',
              color: 'var(--primary)',
            }}
          >
            Outbound Blast Guard: Registration-Only
          </span>
        )}

        <span
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 5,
            fontSize: 12,
            fontWeight: 700,
            padding: '5px 10px',
            borderRadius: 999,
            background: 'var(--surface-alt)',
            border: '1px solid var(--border)',
            color: 'var(--text)',
          }}
        >
          <Clock size={13} />
          {data?.openWindowsCount ?? '—'} 24h Open Windows
        </span>

        <button
          type="button"
          disabled={toggleBot.isPending || status.isPending}
          onClick={() => toggleBot.mutate(!data?.botAutoReplyEnabled)}
          style={{
            marginLeft: 'auto',
            display: 'inline-flex',
            alignItems: 'center',
            gap: 8,
            padding: '5px 12px',
            borderRadius: 999,
            border: `1px solid ${data?.botAutoReplyEnabled ? '#087f42' : 'var(--border)'}`,
            background: data?.botAutoReplyEnabled ? 'var(--green-soft)' : 'var(--surface-alt)',
            color: data?.botAutoReplyEnabled ? '#087f42' : 'var(--muted)',
            fontSize: 12,
            fontWeight: 800,
            cursor: 'pointer',
          }}
          aria-pressed={Boolean(data?.botAutoReplyEnabled)}
        >
          <span>Bot Auto-Reply:</span>
          <span>{data?.botAutoReplyEnabled ? 'LIVE' : 'PAUSED'}</span>
        </button>
      </div>

      <div style={{ borderTop: '1px solid var(--border)', paddingTop: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <strong style={{ fontSize: 13 }}>{uiText('Recent Incoming WhatsApp Chats')}</strong>
          <Link to="/admin/whatsapp-inbox" style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--primary)' }}>
            {uiText('View all conversations →')}
          </Link>
        </div>

        {status.isPending ? (
          <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>Loading WhatsApp chats…</div>
        ) : recents.length === 0 ? (
          <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>
            No conversations synced yet. Click <strong>Sync Past Chats</strong> to load recent incoming WhatsApp messages.
          </div>
        ) : (
          recents.map((conv) => {
            const label = conv.customerName || conv.profileName || conv.displayPhone;
            return (
              <div
                key={conv.phone}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                  padding: '8px 10px',
                  borderRadius: 12,
                  background: 'var(--surface-alt)',
                  border: '1px solid var(--border)',
                }}
              >
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <strong style={{ fontSize: 13 }}>{label}</strong>
                    {conv.isRegisteredCustomer ? (
                      <span style={{ fontSize: 10.5, fontWeight: 700, padding: '1px 7px', borderRadius: 999, background: 'var(--primary-soft)', color: 'var(--primary)' }}>
                        AE Customer
                      </span>
                    ) : (
                      <span style={{ fontSize: 10.5, fontWeight: 700, padding: '1px 7px', borderRadius: 999, background: 'var(--surface)', border: '1px solid var(--border)', color: 'var(--muted)' }}>
                        Guest
                      </span>
                    )}
                    {conv.unreadCount > 0 && (
                      <span style={{ fontSize: 10.5, fontWeight: 800, padding: '1px 7px', borderRadius: 999, background: '#087f42', color: '#fff' }}>
                        {conv.unreadCount}
                      </span>
                    )}
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', marginTop: 2 }}>
                    {conv.lastMessageText || conv.displayPhone}
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                  <span style={{ fontSize: 11, color: 'var(--muted)' }}>{shortTime(conv.lastMessageAt)}</span>
                  <Link
                    to={`/admin/whatsapp-inbox?phone=${encodeURIComponent(conv.phone)}`}
                    className="button secondary"
                    style={{ minHeight: 30, padding: '4px 10px', fontSize: 12 }}
                  >
                    Reply <ArrowRight size={13} />
                  </Link>
                </div>
              </div>
            );
          })
        )}
      </div>
    </section>
  );
}
