import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, MessageCircle, Store } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { apiFetch } from '../../api';
import { ShopChatModal } from '../../components/ShopChatModal';
import { uiText } from '../../uiText';

type CustomerChatThread = {
  id: string;
  merchantId: string;
  merchantName: string;
  merchantCategory?: string;
  lastMessage?: string;
  lastSenderRole?: 'customer' | 'merchant';
  updatedAt?: number;
  unreadForCustomer?: number;
};

export function CustomerChats() {
  const [params, setParams] = useSearchParams();
  const urlMerchantId = params.get('merchantId') || '';
  const [activeShop, setActiveShop] = useState<{ id: string; name: string; category?: string } | null>(null);

  const threadsQuery = useQuery({
    queryKey: ['customer-shop-chats'],
    queryFn: ({ signal }) => apiFetch<{ threads: CustomerChatThread[] }>('/api/customer/shop-chats', { signal }),
    refetchInterval: 5000,
  });

  const threads = threadsQuery.data?.threads || [];

  useEffect(() => {
    if (!urlMerchantId || activeShop) return;
    const match = threads.find((t) => t.merchantId === urlMerchantId);
    setActiveShop({
      id: urlMerchantId,
      name: match?.merchantName || uiText('Shop Chat'),
      category: match?.merchantCategory,
    });
  }, [urlMerchantId, threads, activeShop]);

  function closeChat() {
    setActiveShop(null);
    if (urlMerchantId) {
      params.delete('merchantId');
      setParams(params, { replace: true });
    }
    void threadsQuery.refetch();
  }

  return (
    <div className="customer-modern-page bg-[#f4f9fd] min-h-screen text-gray-900 font-sans pb-[110px]">
      <header className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-gray-100 bg-white px-5 py-4">
        <div className="flex items-center gap-3">
          <Link to="/customer/profile" aria-label={uiText('Back to profile')} className="text-gray-700">
            <ArrowLeft size={22} />
          </Link>
          <div>
            <h1 className="text-[18px] font-bold m-0">{uiText('My Shop Chats')}</h1>
            <p className="text-[11px] text-gray-500 m-0">{uiText('Direct conversations with AE partner stores')}</p>
          </div>
        </div>
        <Link
          to="/customer/explore"
          className="px-3 py-1.5 rounded-full bg-[#3158f5] text-white text-xs font-bold no-underline"
        >
          {uiText('Explore Shops')}
        </Link>
      </header>

      <main className="p-4 space-y-2.5">
        {threadsQuery.isPending ? (
          <p className="py-12 text-center text-sm text-gray-400">{uiText('Loading your shop chats...')}</p>
        ) : threadsQuery.isError ? (
          <div className="rounded-2xl bg-white p-5 text-center border border-red-100">
            <p className="text-sm text-red-600 font-semibold">{(threadsQuery.error as Error).message}</p>
            <button
              type="button"
              onClick={() => void threadsQuery.refetch()}
              className="mt-3 px-4 py-2 rounded-full bg-[#087a4b] text-white text-xs font-bold border-0 cursor-pointer"
            >
              {uiText('Retry')}
            </button>
          </div>
        ) : threads.length === 0 ? (
          <div className="rounded-3xl bg-white px-5 py-12 text-center shadow-xs border border-gray-100">
            <MessageCircle className="mx-auto mb-3 text-blue-300" size={38} />
            <p className="font-bold text-gray-800 m-0">{uiText('No shop conversations yet')}</p>
            <p className="mt-1.5 text-xs text-gray-500 m-0">
              {uiText('Open any shop in Explore or Offers and tap "Chat with Shop" to ask about products, prices, or salon slots.')}
            </p>
            <Link
              to="/customer/explore"
              className="mt-5 inline-block rounded-full bg-[#3158f5] px-5 py-2.5 text-xs font-bold text-white no-underline"
            >
              {uiText('Find a Shop')}
            </Link>
          </div>
        ) : (
          threads.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() =>
                setActiveShop({
                  id: t.merchantId,
                  name: t.merchantName,
                  category: t.merchantCategory,
                })
              }
              className="w-full text-left bg-white rounded-2xl p-4 border border-gray-100 shadow-xs hover:border-blue-300 transition flex items-center justify-between gap-3 cursor-pointer"
            >
              <div className="flex items-center gap-3 min-w-0">
                <span className="w-11 h-11 rounded-2xl bg-blue-50 text-[#3158f5] flex items-center justify-center shrink-0">
                  <Store size={20} />
                </span>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <strong className="text-[14px] text-gray-900 truncate">{t.merchantName}</strong>
                    {t.merchantCategory && (
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 font-semibold shrink-0">
                        {t.merchantCategory}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-gray-500 truncate mt-0.5 m-0">
                    {t.lastSenderRole === 'customer' ? `${uiText('You')}: ` : ''}
                    {t.lastMessage || ''}
                  </p>
                </div>
              </div>
              <div className="flex flex-col items-end gap-1 shrink-0">
                {t.updatedAt ? (
                  <span className="text-[10px] text-gray-400 font-semibold">
                    {new Date(t.updatedAt).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' }).replace(/\b(am|pm)\b/gi, p => p.toUpperCase())}
                  </span>
                ) : null}
                {Number(t.unreadForCustomer || 0) > 0 && (
                  <span className="px-2 py-0.5 rounded-full bg-[#087a4b] text-white text-[10px] font-extrabold">
                    {t.unreadForCustomer} {uiText('new')}
                  </span>
                )}
              </div>
            </button>
          ))
        )}
      </main>

      {activeShop && (
        <ShopChatModal
          merchantId={activeShop.id}
          merchantName={activeShop.name}
          merchantCategory={activeShop.category}
          onClose={closeChat}
        />
      )}
    </div>
  );
}
