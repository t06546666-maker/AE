import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { Loader2, MessageCircle, Phone, Search, Send, User } from 'lucide-react';
import { apiFetch } from '../api';
import { EmptyState, ErrorState, LoadingState, PageHeader } from '../components/Common';
import { uiText } from '../uiText';

type ChatThread = {
  id: string;
  customerId: string;
  customerName: string;
  customerPhone?: string;
  lastMessage?: string;
  lastSenderRole?: 'customer' | 'merchant';
  updatedAt?: number;
  unreadForMerchant?: number;
};

type MerchantChatCustomer = {
  id: string;
  customerCode?: string | null;
  name: string;
  phone?: string;
  hasThread?: boolean;
  lastMessage?: string;
  lastSenderRole?: 'customer' | 'merchant' | null;
  updatedAt?: number | null;
  unreadForMerchant?: number;
};

type ChatMessage = {
  id: string;
  message: string;
  role: 'customer' | 'merchant';
  senderName?: string;
  createdAt: number;
};

export function MerchantShopChats() {
  const queryClient = useQueryClient();
  const [params, setParams] = useSearchParams();
  const requestedCustomerId = params.get('customerId') || '';
  const [selectedCustomerId, setSelectedCustomerId] = useState(requestedCustomerId);
  const [listMode, setListMode] = useState<'all' | 'active'>('all');
  const [search, setSearch] = useState('');
  const [replyDraft, setReplyDraft] = useState('');
  const [replyError, setReplyError] = useState('');
  const endRef = useRef<HTMLDivElement | null>(null);

  const threadsQuery = useQuery({
    queryKey: ['merchant-shop-chats'],
    queryFn: ({ signal }) =>
      apiFetch<{ threads: ChatThread[]; customers?: MerchantChatCustomer[] }>('/api/merchant/shop-chats', { signal }),
    refetchInterval: 5000,
  });

  const threads = threadsQuery.data?.threads || [];
  const allCustomers = useMemo<MerchantChatCustomer[]>(() => {
    const raw = threadsQuery.data?.customers;
    if (Array.isArray(raw) && raw.length > 0) return raw;
    return threads.map((t) => ({
      id: t.customerId,
      customerCode: null,
      name: t.customerName || 'AE Customer',
      phone: t.customerPhone || '',
      hasThread: true,
      lastMessage: t.lastMessage || '',
      lastSenderRole: t.lastSenderRole || null,
      updatedAt: t.updatedAt || null,
      unreadForMerchant: Number(t.unreadForMerchant || 0),
    }));
  }, [threadsQuery.data, threads]);

  const activeCustomerId = selectedCustomerId || threads[0]?.customerId || allCustomers[0]?.id || '';

  useEffect(() => {
    if (requestedCustomerId) setSelectedCustomerId(requestedCustomerId);
  }, [requestedCustomerId]);

  const filteredList = useMemo(() => {
    const base = listMode === 'active'
      ? allCustomers.filter((c) => c.hasThread)
      : [...allCustomers].sort((a, b) => Number(b.updatedAt || 0) - Number(a.updatedAt || 0));
    const q = search.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        String(c.phone || '').toLowerCase().includes(q) ||
        String(c.customerCode || '').toLowerCase().includes(q)
    );
  }, [allCustomers, listMode, search]);

  const messagesQuery = useQuery({
    queryKey: ['merchant-shop-chat-messages', activeCustomerId],
    enabled: Boolean(activeCustomerId),
    queryFn: ({ signal }) =>
      apiFetch<{ thread: ChatThread | null; messages: ChatMessage[] }>(
        `/api/merchant/shop-chats/${encodeURIComponent(activeCustomerId)}`,
        { signal }
      ),
    refetchInterval: 4000,
  });

  const replyMutation = useMutation({
    mutationFn: (message: string) =>
      apiFetch<ChatMessage>(`/api/merchant/shop-chats/${encodeURIComponent(activeCustomerId)}`, {
        method: 'POST',
        body: JSON.stringify({ message }),
      }),
    onSuccess: () => {
      setReplyDraft('');
      setReplyError('');
      void queryClient.invalidateQueries({ queryKey: ['merchant-shop-chat-messages', activeCustomerId] });
      void queryClient.invalidateQueries({ queryKey: ['merchant-shop-chats'] });
    },
    onError: (err: Error) => {
      setReplyError(err.message || 'Unable to send reply.');
    },
  });

  const messages = messagesQuery.data?.messages || [];
  const listedCustomer = allCustomers.find((c) => c.id === activeCustomerId) || null;
  const activeThread = threads.find((t) => t.customerId === activeCustomerId) || messagesQuery.data?.thread || null;
  const activeCustomerName = activeThread?.customerName || listedCustomer?.name || uiText('Select a customer');
  const activeCustomerPhone = activeThread?.customerPhone || listedCustomer?.phone || '';

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, activeCustomerId]);

  function selectCustomer(customerId: string) {
    setSelectedCustomerId(customerId);
    setParams({ customerId }, { replace: true });
  }

  function handleReply(e: FormEvent) {
    e.preventDefault();
    const text = replyDraft.trim();
    if (!text || !activeCustomerId || replyMutation.isPending) return;
    replyMutation.mutate(text);
  }

  return (
    <div style={{ paddingBottom: 90 }}>
      <PageHeader
        title={uiText('Customer Chat')}
        subtitle={uiText('Chat with or call any onboarded customer directly from your inbox.')}
      />

      {threadsQuery.isPending ? (
        <LoadingState />
      ) : threadsQuery.isError ? (
        <ErrorState error={threadsQuery.error} retry={() => void threadsQuery.refetch()} />
      ) : allCustomers.length === 0 ? (
        <section className="panel">
          <EmptyState>
            {uiText('No onboarded customers or chats yet.')}
          </EmptyState>
        </section>
      ) : (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 290px), 1fr))',
            gap: 14,
            alignItems: 'stretch',
          }}
        >
          <section className="panel" style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={() => setListMode('all')}
                style={{
                  flex: 1,
                  padding: '7px 10px',
                  borderRadius: 10,
                  fontSize: 12,
                  fontWeight: 800,
                  border: `1.5px solid ${listMode === 'all' ? '#3158f5' : '#e2e8f0'}`,
                  background: listMode === 'all' ? '#eff6ff' : '#fff',
                  color: listMode === 'all' ? '#1e40af' : '#475569',
                  cursor: 'pointer',
                }}
              >
                {uiText('All Customers')} ({allCustomers.length})
              </button>
              <button
                type="button"
                onClick={() => setListMode('active')}
                style={{
                  flex: 1,
                  padding: '7px 10px',
                  borderRadius: 10,
                  fontSize: 12,
                  fontWeight: 800,
                  border: `1.5px solid ${listMode === 'active' ? '#3158f5' : '#e2e8f0'}`,
                  background: listMode === 'active' ? '#eff6ff' : '#fff',
                  color: listMode === 'active' ? '#1e40af' : '#475569',
                  cursor: 'pointer',
                }}
              >
                {uiText('Active Chats')} ({threads.length})
              </button>
            </div>

            <label style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
              <Search size={15} style={{ position: 'absolute', left: 10, color: '#94a3b8' }} />
              <input
                type="search"
                value={search}
                placeholder={uiText('Search customer name or phone...')}
                onChange={(e) => setSearch(e.target.value)}
                style={{ width: '100%', paddingLeft: 32 }}
              />
            </label>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 460, overflowY: 'auto' }}>
              {filteredList.length === 0 ? (
                <p style={{ fontSize: 12.5, color: '#64748b', margin: '8px 0', textAlign: 'center' }}>
                  {uiText('No matching customers found.')}
                </p>
              ) : (
                filteredList.map((c) => {
                  const active = c.id === activeCustomerId;
                  return (
                    <div
                      key={c.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                        padding: '10px 11px',
                        borderRadius: 12,
                        border: `1.5px solid ${active ? '#3158f5' : '#e2e8f0'}`,
                        background: active ? '#eff6ff' : '#fff',
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => selectCustomer(c.id)}
                        style={{
                          flex: 1,
                          minWidth: 0,
                          display: 'flex',
                          alignItems: 'center',
                          gap: 9,
                          textAlign: 'left',
                          background: 'transparent',
                          border: 'none',
                          padding: 0,
                          cursor: 'pointer',
                        }}
                      >
                        <span
                          style={{
                            width: 34,
                            height: 34,
                            borderRadius: '50%',
                            background: '#e0e7ff',
                            color: '#3158f5',
                            display: 'grid',
                            placeItems: 'center',
                            flexShrink: 0,
                          }}
                        >
                          <User size={16} />
                        </span>
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div style={{ fontWeight: 800, fontSize: 13.5, color: '#0f172a', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {c.name}
                          </div>
                          <div style={{ fontSize: 11.5, color: '#087a4b', fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {c.phone || uiText('No phone')}
                          </div>
                          {c.lastMessage && (
                            <div style={{ fontSize: 11.5, color: '#64748b', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                              {c.lastMessage}
                            </div>
                          )}
                        </div>
                      </button>

                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                        {Number(c.unreadForMerchant || 0) > 0 && (
                          <span
                            style={{
                              background: '#ef4444',
                              color: '#fff',
                              borderRadius: 999,
                              padding: '2px 7px',
                              fontSize: 11,
                              fontWeight: 800,
                            }}
                          >
                            {c.unreadForMerchant}
                          </span>
                        )}
                        {c.phone && (
                          <a
                            href={`tel:${c.phone}`}
                            title={`Call ${c.phone}`}
                            aria-label={`Call ${c.name}`}
                            style={{
                              width: 30,
                              height: 30,
                              borderRadius: 8,
                              background: '#ecfdf5',
                              color: '#059669',
                              display: 'grid',
                              placeItems: 'center',
                              textDecoration: 'none',
                            }}
                          >
                            <Phone size={14} />
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={() => selectCustomer(c.id)}
                          style={{
                            padding: '5px 9px',
                            borderRadius: 8,
                            border: 'none',
                            background: '#3158f5',
                            color: '#fff',
                            fontSize: 11,
                            fontWeight: 800,
                            cursor: 'pointer',
                          }}
                        >
                          {uiText('Chat')}
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </section>

          <section className="panel" style={{ padding: 0, overflow: 'hidden', display: 'flex', flexDirection: 'column', minHeight: 420 }}>
            <header style={{ padding: '12px 16px', borderBottom: '1px solid #e2e8f0', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                <MessageCircle size={18} color="#3158f5" />
                <div style={{ minWidth: 0 }}>
                  <strong style={{ display: 'block', fontSize: 14.5, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {activeCustomerName}
                  </strong>
                  {activeCustomerPhone && (
                    <small style={{ color: '#087a4b', fontWeight: 700 }}>{activeCustomerPhone}</small>
                  )}
                </div>
              </div>
              {activeCustomerPhone && (
                <a
                  href={`tel:${activeCustomerPhone}`}
                  className="button secondary"
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '6px 12px', fontSize: 12, fontWeight: 800, textDecoration: 'none' }}
                >
                  <Phone size={14} />
                  <span>{uiText('Call')}</span>
                </a>
              )}
            </header>

            <div style={{ flex: 1, padding: 14, background: '#f8fafc', overflowY: 'auto', maxHeight: 380, display: 'flex', flexDirection: 'column', gap: 8 }}>
              {messagesQuery.isPending ? (
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: '#64748b', fontSize: 12.5 }}>
                  <Loader2 size={15} className="animate-spin" /> {uiText('Loading messages...')}
                </div>
              ) : messages.length === 0 ? (
                <p style={{ color: '#64748b', fontSize: 12.5, margin: 0 }}>
                  {uiText('No messages yet. Type below to start chatting with this customer.')}
                </p>
              ) : (
                messages.map((m) => {
                  const mine = m.role === 'merchant';
                  return (
                    <div key={m.id} style={{ display: 'flex', justifyContent: mine ? 'flex-end' : 'flex-start' }}>
                      <div
                        style={{
                          maxWidth: '80%',
                          padding: '9px 13px',
                          borderRadius: 14,
                          background: mine ? '#3158f5' : '#ffffff',
                          color: mine ? '#ffffff' : '#0f172a',
                          border: mine ? 'none' : '1px solid #e2e8f0',
                          fontSize: 13,
                        }}
                      >
                        <div style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{m.message}</div>
                        <small style={{ display: 'block', marginTop: 4, fontSize: 10, opacity: 0.78, textAlign: mine ? 'right' : 'left' }}>
                          {new Date(m.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </small>
                      </div>
                    </div>
                  );
                })
              )}
              <div ref={endRef} />
            </div>

            {replyError && (
              <div style={{ padding: '6px 14px', background: '#fef2f2', color: '#b91c1c', fontSize: 12, fontWeight: 700 }}>
                {replyError}
              </div>
            )}

            <form onSubmit={handleReply} style={{ padding: 12, borderTop: '1px solid #e2e8f0', display: 'flex', gap: 8, background: '#fff' }}>
              <input
                type="text"
                value={replyDraft}
                maxLength={1000}
                disabled={!activeCustomerId || replyMutation.isPending}
                placeholder={uiText('Type a reply or message to customer...')}
                onChange={(e) => setReplyDraft(e.target.value)}
                style={{ flex: 1 }}
              />
              <button
                type="submit"
                className="button primary"
                disabled={!activeCustomerId || !replyDraft.trim() || replyMutation.isPending}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
              >
                <Send size={15} />
                <span>{uiText('Send')}</span>
              </button>
            </form>
          </section>
        </div>
      )}
    </div>
  );
}
