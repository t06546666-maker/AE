import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2, MessageCircle, Phone, Send, X } from 'lucide-react';
import { apiFetch } from '../api';
import { isSalonCategory } from '../salonUtils';
import { uiText } from '../uiText';

export type ShopChatMessage = {
  id: string;
  message: string;
  role: 'customer' | 'merchant';
  senderName?: string;
  createdAt: number;
};

type ShopChatResponse = {
  enabled: boolean;
  shop: { id: string; name: string; category?: string; phone?: string };
  messages: ShopChatMessage[];
};

export function ShopChatModal({
  merchantId,
  merchantName,
  merchantCategory,
  merchantPhone,
  onClose,
}: {
  merchantId: string;
  merchantName: string;
  merchantCategory?: string;
  merchantPhone?: string;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState('');
  const [sendError, setSendError] = useState('');
  const listRef = useRef<HTMLDivElement | null>(null);

  const chatQuery = useQuery({
    queryKey: ['customer-shop-chat', merchantId],
    queryFn: ({ signal }) =>
      apiFetch<ShopChatResponse>(`/api/customer/shop-chats/${encodeURIComponent(merchantId)}`, { signal }),
    refetchInterval: 4000,
  });

  const sendMutation = useMutation({
    mutationFn: (message: string) =>
      apiFetch<ShopChatMessage>(`/api/customer/shop-chats/${encodeURIComponent(merchantId)}`, {
        method: 'POST',
        body: JSON.stringify({ message }),
      }),
    onSuccess: () => {
      setDraft('');
      setSendError('');
      void queryClient.invalidateQueries({ queryKey: ['customer-shop-chat', merchantId] });
      void queryClient.invalidateQueries({ queryKey: ['customer-shop-chats'] });
    },
    onError: (err: Error) => {
      setSendError(err.message || 'Unable to send message.');
    },
  });

  const messages = chatQuery.data?.messages || [];
  const enabled = chatQuery.data?.enabled !== false;
  const resolvedPhone = merchantPhone || chatQuery.data?.shop?.phone || '';
  const quickPrompts = isSalonCategory(merchantCategory || chatQuery.data?.shop?.category)
    ? ['Are slots available today?', 'Can I book a haircut slot?', 'Can I walk in now?']
    : ['Is this item in stock?', 'What are your shop timings?', 'Do you offer pickup or delivery?'];

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages.length]);

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const text = draft.trim();
    if (!text || sendMutation.isPending || !enabled) return;
    sendMutation.mutate(text);
  }

  return (
    <div
      className="fixed inset-0 z-[10010] grid place-items-end bg-black/50 backdrop-blur-[2px] p-0 sm:place-items-center sm:p-4"
      onClick={onClose}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-label={`Chat with ${merchantName}`}
        className="w-full max-w-[440px] h-[82vh] max-h-[640px] bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="flex items-center justify-between gap-3 px-4 py-3.5 border-b border-gray-100 bg-gradient-to-r from-[#087a4b] to-[#059669] text-white">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-full bg-white/15 flex items-center justify-center shrink-0">
              <MessageCircle size={18} />
            </div>
            <div className="min-w-0">
              <h2 className="text-[15px] font-extrabold truncate m-0">{merchantName}</h2>
              <p className="text-[11px] text-emerald-100 truncate m-0">
                {uiText(merchantCategory || 'Direct chat with shop')}
                {resolvedPhone ? ` · ${resolvedPhone}` : ''}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {resolvedPhone && (
              <a
                href={`tel:${resolvedPhone}`}
                aria-label={uiText('Call Shop')}
                className="px-2.5 h-8 rounded-full bg-white/20 hover:bg-white/30 flex items-center justify-center gap-1 text-white text-xs font-bold no-underline"
              >
                <Phone size={14} />
                <span>{uiText('Call')}</span>
              </a>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label={uiText('Close chat')}
              className="w-8 h-8 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center border-0 text-white cursor-pointer"
            >
              <X size={18} />
            </button>
          </div>
        </header>

        <div ref={listRef} className="flex-1 overflow-y-auto p-4 space-y-2.5 bg-[#f4f7fb]">
          {chatQuery.isPending ? (
            <div className="py-12 flex items-center justify-center gap-2 text-xs text-gray-500">
              <Loader2 size={16} className="animate-spin" />
              <span>{uiText('Loading conversation...')}</span>
            </div>
          ) : chatQuery.isError ? (
            <div className="p-3 rounded-xl bg-red-50 text-red-700 text-xs font-semibold">
              {(chatQuery.error as Error)?.message || uiText('Chat is unavailable right now.')}
            </div>
          ) : !enabled ? (
            <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-semibold text-center">
              {uiText('Direct chat is currently paused by this shop.')}
            </div>
          ) : messages.length === 0 ? (
            <div className="text-center py-6 space-y-3">
              <p className="text-xs text-gray-500 font-medium m-0">
                {uiText('Start a direct conversation with this merchant.')}
              </p>
              <div className="flex flex-wrap justify-center gap-1.5">
                {quickPrompts.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => setDraft(prompt)}
                    className="px-3 py-1.5 rounded-full bg-white border border-emerald-200 text-[#065f46] text-[11px] font-bold hover:bg-emerald-50 cursor-pointer"
                  >
                    {uiText(prompt)}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((m) => {
              const mine = m.role === 'customer';
              return (
                <div key={m.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                  <div
                    className={`max-w-[82%] rounded-2xl px-3.5 py-2 text-[13px] shadow-xs ${
                      mine
                        ? 'bg-[#087a4b] text-white rounded-br-sm'
                        : 'bg-white text-gray-800 border border-gray-100 rounded-bl-sm'
                    }`}
                  >
                    <p className="m-0 whitespace-pre-wrap break-words">{m.message}</p>
                    <span
                      className={`block text-[10px] mt-1 ${
                        mine ? 'text-emerald-100 text-right' : 'text-gray-400'
                      }`}
                    >
                      {new Date(m.createdAt).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' }).replace(/\b(am|pm)\b/gi, p => p.toUpperCase())}
                    </span>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {sendError && (
          <div className="px-4 py-1.5 bg-red-50 text-red-700 text-xs font-semibold border-t border-red-100">
            {sendError}
          </div>
        )}

        <form onSubmit={handleSubmit} className="p-3 border-t border-gray-100 bg-white flex items-center gap-2">
          <input
            type="text"
            value={draft}
            disabled={!enabled || sendMutation.isPending}
            maxLength={1000}
            placeholder={uiText('Ask the shop a question...')}
            onChange={(e) => setDraft(e.target.value)}
            className="flex-1 rounded-full border border-gray-200 bg-gray-50 px-4 py-2.5 text-[13px] outline-none focus:border-[#087a4b] focus:bg-white"
          />
          <button
            type="submit"
            disabled={!enabled || !draft.trim() || sendMutation.isPending}
            aria-label={uiText('Send message')}
            className="w-10 h-10 rounded-full bg-[#087a4b] hover:bg-[#065f46] disabled:opacity-45 text-white border-0 flex items-center justify-center cursor-pointer shrink-0"
          >
            {sendMutation.isPending ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}
          </button>
        </form>
      </section>
    </div>
  );
}
