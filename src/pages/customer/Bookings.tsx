import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { ArrowLeft, Bell, Calendar, Clock, MapPin, Scissors, XCircle, AlertCircle } from 'lucide-react';
import { apiFetch } from '../../api';
import { uiText } from '../../uiText';
import { syncCustomerBookingReminders } from '../../customerBookingAlerts';
import { formatTime12, todayISTDate, type SalonBooking } from '../../salonUtils';

export function CustomerBookings() {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<'upcoming' | 'past'>('upcoming');
  const [actionMsg, setActionMsg] = useState<{ text: string; ok: boolean } | null>(null);

  const query = useQuery({
    queryKey: ['customer-salon-bookings'],
    queryFn: ({ signal }) => apiFetch<{ bookings: SalonBooking[] }>('/api/customer/salon-bookings', { signal }),
    refetchInterval: 20000,
  });

  const cancelMutation = useMutation({
    mutationFn: (id: string) =>
      apiFetch<{ success: boolean }>(`/api/customer/salon-bookings/${encodeURIComponent(id)}/cancel`, {
        method: 'POST',
      }),
    onSuccess: () => {
      setActionMsg({ text: uiText('Appointment cancelled and slot released.'), ok: true });
      void queryClient.invalidateQueries({ queryKey: ['customer-salon-bookings'] });
    },
    onError: (err: Error) => {
      setActionMsg({ text: err.message, ok: false });
    },
  });

  const today = todayISTDate();
  const all = query.data?.bookings || [];

  useEffect(() => {
    if (!query.data?.bookings) return;
    void syncCustomerBookingReminders(query.data.bookings);
  }, [query.data?.bookings]);
  const upcoming = all.filter((b) => ['pending', 'confirmed'].includes(b.status) && b.date >= today);
  const past = all.filter((b) => !(['pending', 'confirmed'].includes(b.status) && b.date >= today));
  const list = tab === 'upcoming' ? upcoming : past;

  return (
    <main className="customer-modern-page bg-gray-50 min-h-screen pb-[100px] text-gray-900 font-sans">
      <header className="flex items-center justify-between px-5 py-4 bg-white border-b border-gray-100 sticky top-0 z-20">
        <div className="flex items-center gap-3">
          <Link to="/customer/profile" aria-label={uiText('Back to profile')}>
            <ArrowLeft size={22} />
          </Link>
          <h1 className="text-[18px] font-bold">{uiText('My Salon Bookings')}</h1>
        </div>
        <Link to="/customer/explore" className="text-xs font-bold text-[#087a4b]">
          + {uiText('Book New')}
        </Link>
      </header>

      <div className="px-5 pt-4 space-y-4 max-w-[520px] mx-auto">
        <div className="flex gap-2 bg-gray-200/70 p-1 rounded-2xl">
          <button
            type="button"
            onClick={() => setTab('upcoming')}
            className={`flex-1 py-2 rounded-xl text-xs font-extrabold transition-all cursor-pointer ${
              tab === 'upcoming' ? 'bg-white text-gray-900 shadow-xs' : 'text-gray-600'
            }`}
          >
            {uiText('Upcoming')} ({upcoming.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('past')}
            className={`flex-1 py-2 rounded-xl text-xs font-extrabold transition-all cursor-pointer ${
              tab === 'past' ? 'bg-white text-gray-900 shadow-xs' : 'text-gray-600'
            }`}
          >
            {uiText('Past / History')} ({past.length})
          </button>
        </div>

        {actionMsg && (
          <div className={`rounded-2xl px-4 py-3 text-xs font-bold flex items-center gap-2 ${actionMsg.ok ? 'bg-emerald-50 text-[#087a4b] border border-emerald-200' : 'bg-red-50 text-red-700 border border-red-200'}`}>
            <AlertCircle size={15} className="shrink-0" />
            <span>{actionMsg.text}</span>
          </div>
        )}

        {query.isPending ? (
          <p className="text-center text-sm text-gray-400 py-12">{uiText('Loading your bookings...')}</p>
        ) : list.length === 0 ? (
          <div className="rounded-3xl bg-white p-8 text-center border border-gray-100 space-y-3">
            <Scissors size={32} className="mx-auto text-[#087a4b]" />
            <h2 className="text-base font-bold text-gray-900">
              {tab === 'upcoming' ? uiText('No upcoming salon appointments') : uiText('No past bookings yet')}
            </h2>
            <p className="text-xs text-gray-500">
              {uiText('Explore nearby Beauty & Salon partner shops to reserve your slot and earn AE points.')}
            </p>
            <Link
              to="/customer/explore"
              className="inline-block px-5 py-2.5 rounded-xl bg-[#087a4b] text-white text-xs font-bold"
            >
              {uiText('Find a Salon')}
            </Link>
          </div>
        ) : (
          <div className="space-y-3">
            {list.map((b) => (
              <article key={b.id} className="rounded-3xl bg-white p-4 border border-gray-100 shadow-xs space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="text-[11px] font-extrabold text-gray-400">{b.bookingNo}</span>
                    <h3 className="text-[15px] font-black text-gray-900">{b.merchantName}</h3>
                  </div>
                  <span
                    className={`text-[11px] font-bold px-2.5 py-1 rounded-full ${
                      b.status === 'confirmed'
                        ? 'bg-emerald-100 text-emerald-800'
                        : b.status === 'pending'
                          ? 'bg-amber-100 text-amber-800'
                          : b.status === 'completed'
                            ? 'bg-blue-100 text-blue-800'
                            : 'bg-red-100 text-red-700'
                    }`}
                  >
                    {b.status === 'confirmed'
                      ? uiText('Accepted')
                      : b.status === 'pending'
                        ? uiText('Pending')
                        : uiText('Rejected')}
                  </span>
                </div>

                <div className="flex flex-wrap gap-3 text-xs text-gray-700 font-semibold">
                  <span className="flex items-center gap-1"><Calendar size={14} className="text-[#087a4b]" /> {b.date}</span>
                  <span className="flex items-center gap-1"><Clock size={14} className="text-[#087a4b]" /> {formatTime12(b.startTime)} – {formatTime12(b.endTime)}</span>
                </div>

                <div className="text-xs text-gray-600 bg-gray-50 rounded-xl p-2.5">
                  <div><strong>{uiText('Services:')}</strong> {(b.services || []).map((s) => s.name).join(', ')}</div>
                  {b.stylistPreference && <div><strong>{uiText('Stylist:')}</strong> {b.stylistPreference}</div>}
                  <div className="mt-0.5 text-[11px] text-gray-500">
                    {b.totalDurationMins} min
                    {b.pointsAwarded ? ` · +${b.pointsAwarded} AE Pts Earned` : ''}
                  </div>
                </div>

                {b.merchantAddress && (
                  <p className="text-[11px] text-gray-500 flex items-center gap-1">
                    <MapPin size={12} /> {b.merchantAddress}
                  </p>
                )}

                {['pending', 'confirmed'].includes(b.status) && b.date >= today && (
                  <p className="text-[11px] font-semibold text-[#087a4b] flex items-center gap-1 bg-emerald-50 rounded-xl px-2.5 py-1.5">
                    <Bell size={12} className="shrink-0" />
                    <span>{uiText('Alerts set: 1 hr, 30m & 15m before slot')}</span>
                  </p>
                )}

                {['pending', 'confirmed'].includes(b.status) && b.date >= today && (
                  <div className="pt-1 flex justify-end">
                    <button
                      type="button"
                      disabled={cancelMutation.isPending}
                      onClick={() => {
                        if (window.confirm(`Cancel appointment ${b.bookingNo} on ${b.date} at ${formatTime12(b.startTime)}?`)) {
                          cancelMutation.mutate(b.id);
                        }
                      }}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-red-50 hover:bg-red-100 text-red-700 text-xs font-bold cursor-pointer"
                    >
                      <XCircle size={14} /> {uiText('Cancel Booking')}
                    </button>
                  </div>
                )}
              </article>
            ))}
          </div>
        )}
      </div>
    </main>
  );
}
