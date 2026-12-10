import React, { useEffect, useState } from 'react';
import { Send, MessageSquare } from 'lucide-react';
import { apiFetch } from '../api';

interface ChatMessage {
  id: string;
  text: string;
  channel: 'all' | 'sales' | 'admin';
  senderName: string;
  senderRole: string;
  createdAt: string;
}

export const DigitalMarketingChat: React.FC<{ defaultChannel?: 'all' | 'sales' | 'admin' }> = ({
  defaultChannel = 'all',
}) => {
  const [channel, setChannel] = useState<'all' | 'sales' | 'admin'>(defaultChannel);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);

  const load = async () => {
    try {
      const res = await apiFetch<{ messages: ChatMessage[] }>(`/api/digital-marketing/chat?channel=${channel}`);
      setMessages(res.messages || []);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    load();
    const t = setInterval(load, 10000);
    return () => clearInterval(t);
  }, [channel]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    setSending(true);
    try {
      await apiFetch('/api/digital-marketing/chat', {
        method: 'POST',
        body: JSON.stringify({ text: text.trim(), channel }),
      });
      setText('');
      await load();
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden flex flex-col h-[460px]">
      <div className="px-4 py-3 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 font-bold text-slate-900 text-sm">
          <MessageSquare className="w-4 h-4 text-indigo-600" />
          <span>Team Chat (Marketing ↔ Sales &amp; Admin)</span>
        </div>
        <div className="flex gap-1">
          {(['all', 'sales', 'admin'] as const).map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setChannel(c)}
              className={`px-2.5 py-1 rounded-full text-xs font-semibold capitalize ${
                channel === c ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {c}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-slate-50">
        {messages.length === 0 ? (
          <div className="text-center text-xs text-slate-400 py-12">No messages yet. Start the conversation!</div>
        ) : (
          messages.map((m) => (
            <div key={m.id} className="bg-white rounded-xl border border-slate-200 p-3 space-y-1">
              <div className="flex items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2">
                  <span className="font-bold text-slate-800">{m.senderName}</span>
                  <span className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 capitalize">
                    {m.senderRole.replace('_', ' ')}
                  </span>
                </div>
                <span className="text-slate-400">
                  {new Date(m.createdAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12: true })}
                </span>
              </div>
              <p className="text-sm text-slate-700 whitespace-pre-wrap">{m.text}</p>
            </div>
          ))
        )}
      </div>

      <form onSubmit={handleSend} className="p-3 border-t border-slate-100 bg-white flex gap-2">
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={`Message ${channel === 'all' ? 'Sales & Admin' : channel}...`}
          className="flex-1 rounded-xl border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
        />
        <button
          type="submit"
          disabled={sending || !text.trim()}
          className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-sm font-semibold hover:bg-indigo-700 disabled:opacity-50 flex items-center gap-1.5"
        >
          <Send className="w-4 h-4" />
          Send
        </button>
      </form>
    </div>
  );
};

export default DigitalMarketingChat;
