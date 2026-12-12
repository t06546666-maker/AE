import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Calendar, CheckCircle2, Clock, PhoneCall, Scissors, Sparkles, X, AlertCircle } from 'lucide-react';
import { apiFetch } from '../api';
import { uiText } from '../uiText';
import { scheduleBookingCountdownAlerts } from '../customerBookingAlerts';
import {
  addDaysDate,
  formatShortDay,
  formatTime12,
  todayISTDate,
  type SalonBooking,
  type SalonSettings,
  type SalonSlot,
} from '../salonUtils';

type AvailabilityResponse = {
  merchant: { id: string; name: string; phone?: string; address: string; hours: { open: string; close: string } };
  date: string;
  durationMins: number;
  settings: SalonSettings;
  isOffDay: boolean;
  slots: SalonSlot[];
};

export function SalonBookingModal({
  merchantId,
  merchantName,
  onClose,
}: {
  merchantId: string;
  merchantName: string;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const baseToday = useMemo(() => todayISTDate(), []);
  const [date, setDate] = useState(baseToday);
  const [selectedServiceIds, setSelectedServiceIds] = useState<string[]>([]);
  const [startTime, setStartTime] = useState('');
  const [stylistPreference, setStylistPreference] = useState('');
  const [notes, setNotes] = useState('');
  const [confirmedBooking, setConfirmedBooking] = useState<SalonBooking | null>(null);

  const prelimQuery = useQuery({
    queryKey: ['customer-salon-availability', merchantId, date, 30],
    queryFn: ({ signal }) =>
      apiFetch<AvailabilityResponse>(
        `/api/customer/salons/${encodeURIComponent(merchantId)}/availability?date=${encodeURIComponent(date)}&durationMins=30`,
        { signal }
      ),
  });

  const services = prelimQuery.data?.settings.services || [];
  const chosenServices = useMemo(
    () => services.filter((s) => selectedServiceIds.includes(s.id)),
    [services, selectedServiceIds]
  );

  // Auto-select first service once loaded if none selected
  useEffect(() => {
    if (services.length > 0 && selectedServiceIds.length === 0) {
      setSelectedServiceIds([services[0].id]);
    }
  }, [services, selectedServiceIds.length]);

  const totalDurationMins = chosenServices.reduce((sum, s) => sum + Number(s.durationMins || 30), 0) || 30;

  const availQuery = useQuery({
    queryKey: ['customer-salon-availability', merchantId, date, totalDurationMins, selectedServiceIds.join(','), stylistPreference],
    queryFn: ({ signal }) =>
      apiFetch<AvailabilityResponse>(
        `/api/customer/salons/${encodeURIComponent(merchantId)}/availability?date=${encodeURIComponent(date)}&durationMins=${totalDurationMins}&serviceIds=${encodeURIComponent(selectedServiceIds.join(','))}&stylistPreference=${encodeURIComponent(stylistPreference)}`,
        { signal }
      ),
    refetchInterval: 15000,
  });

  useEffect(() => {
    setStartTime('');
  }, [date, totalDurationMins, stylistPreference, selectedServiceIds.join(',')]);

  const settings = availQuery.data?.settings || prelimQuery.data?.settings;
  const merchantPhone = availQuery.data?.merchant?.phone || prelimQuery.data?.merchant?.phone || '';
  const advanceDays = settings?.advanceDays || 14;
  const offDays = settings?.offDays || [];
  const slots = availQuery.data?.slots || [];

  const datePills = useMemo(() => {
    const arr = [];
    for (let i = 0; i <= advanceDays; i++) {
      const d = addDaysDate(baseToday, i);
      const meta = formatShortDay(d, baseToday);
      arr.push({ date: d, ...meta, closed: offDays.includes(meta.weekdayNum) });
    }
    return arr;
  }, [baseToday, advanceDays, offDays]);

  const bookMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ success: boolean; booking: SalonBooking }>('/api/customer/salon-bookings', {
        method: 'POST',
        body: JSON.stringify({
          merchantId,
          serviceIds: selectedServiceIds,
          date,
          startTime,
          stylistPreference: stylistPreference.trim() || undefined,
          notes: notes.trim() || undefined,
        }),
      }),
    onSuccess: (res) => {
      setConfirmedBooking(res.booking);
      void scheduleBookingCountdownAlerts(res.booking);
      void queryClient.invalidateQueries({ queryKey: ['customer-salon-availability', merchantId] });
      void queryClient.invalidateQueries({ queryKey: ['customer-salon-bookings'] });
    },
  });

  function toggleService(id: string) {
    setSelectedServiceIds((prev) =>
      prev.includes(id) ? (prev.length > 1 ? prev.filter((x) => x !== id) : prev) : [...prev, id]
    );
  }

  return (
    <div className="fixed inset-0 z-[120] flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-xs p-0 sm:p-4" onClick={onClose}>
      <section
        className="w-full max-w-[440px] max-h-[92vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-white text-gray-900 shadow-2xl flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sm:hidden w-10 h-1 rounded-full bg-gray-300 mx-auto mt-2.5 shrink-0" />
        <header className="sticky top-0 z-10 bg-white border-b border-gray-100 px-5 py-4 flex items-center justify-between">
          <div className="min-w-0">
            <h2 className="text-[17px] font-black text-gray-900 truncate flex items-center gap-1.5">
              <Scissors size={18} className="text-[#087a4b] shrink-0" />
              <span>{confirmedBooking ? uiText('Appointment Booked!') : uiText('Book Salon Slot')}</span>
            </h2>
            <p className="text-[12px] text-gray-500 truncate">{availQuery.data?.merchant.name || merchantName}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={uiText('Close')}
            className="w-8 h-8 rounded-full bg-gray-100 hover:bg-gray-200 flex items-center justify-center text-gray-600 cursor-pointer"
          >
            <X size={18} />
          </button>
        </header>

        {confirmedBooking ? (
          <div className="p-6 text-center space-y-4">
            <div className="w-16 h-16 rounded-full bg-emerald-100 text-[#087a4b] mx-auto flex items-center justify-center">
              <CheckCircle2 size={34} />
            </div>
            <div>
              <span className="inline-block px-3 py-1 rounded-full bg-emerald-50 text-[#087a4b] text-xs font-extrabold border border-emerald-200">
                {confirmedBooking.status === 'confirmed' ? uiText('Instant Confirmed ✓') : uiText('Awaiting Salon Confirmation')}
              </span>
              <h3 className="text-xl font-black mt-2">{confirmedBooking.bookingNo}</h3>
              <p className="text-xs text-gray-500 mt-1">
                {confirmedBooking.date} · {formatTime12(confirmedBooking.startTime)} – {formatTime12(confirmedBooking.endTime)}
              </p>
            </div>
            <div className="rounded-2xl bg-gray-50 border border-gray-100 p-4 text-left text-xs space-y-1.5">
              <div><strong>{uiText('Salon:')}</strong> {confirmedBooking.merchantName}</div>
              <div><strong>{uiText('Services:')}</strong> {confirmedBooking.services.map((s) => s.name).join(', ')}</div>
              <div><strong>{uiText('Duration:')}</strong> {confirmedBooking.totalDurationMins} mins</div>
            </div>
            <div className="flex gap-2.5 pt-1">
              {merchantPhone && (
                <a
                  href={`tel:${merchantPhone}`}
                  className="px-4 py-3 rounded-xl bg-blue-50 text-blue-700 border border-blue-200 font-bold text-xs flex items-center justify-center gap-1.5"
                >
                  <PhoneCall size={14} /> {uiText('Call')}
                </a>
              )}
              <button
                type="button"
                onClick={onClose}
                className="flex-1 py-3 rounded-xl bg-gray-100 text-gray-700 font-bold text-xs cursor-pointer"
              >
                {uiText('Done')}
              </button>
              <Link
                to="/customer/bookings"
                onClick={onClose}
                className="flex-[1.4] py-3 rounded-xl bg-[#087a4b] text-white font-bold text-xs flex items-center justify-center"
              >
                {uiText('View My Bookings')}
              </Link>
            </div>
          </div>
        ) : (
          <div className="p-5 space-y-5 pb-8">
            {/* Step 1: Select Services */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <label className="text-xs font-extrabold uppercase tracking-wider text-gray-500 flex items-center gap-1">
                  <Sparkles size={13} className="text-[#087a4b]" /> {uiText('1. Choose Services')}
                </label>
                <span className="text-xs font-bold text-[#087a4b]">
                  {totalDurationMins} min
                </span>
              </div>
              {services.length === 0 && prelimQuery.isPending ? (
                <p className="text-xs text-gray-400 py-2">{uiText('Loading services...')}</p>
              ) : (
                <div className="space-y-2">
                  {services.map((srv) => {
                    const checked = selectedServiceIds.includes(srv.id);
                    const srvChairs = srv.chairs || settings?.capacity || 2;
                    return (
                      <button
                        type="button"
                        key={srv.id}
                        onClick={() => toggleService(srv.id)}
                        className={`w-full text-left px-3.5 py-2.5 rounded-2xl border flex items-center justify-between transition-all cursor-pointer ${
                          checked
                            ? 'border-[#087a4b] bg-emerald-50/70'
                            : 'border-gray-200 bg-white hover:bg-gray-50'
                        }`}
                      >
                        <div>
                          <div className="text-[13.5px] font-bold text-gray-900">{srv.name}</div>
                          <div className="text-[11px] text-gray-500">
                            {srv.durationMins} mins · {srvChairs} {srvChairs === 1 ? uiText('stylist') : uiText('stylists')}
                          </div>
                        </div>
                        <div className="flex items-center gap-2.5">
                          <span
                            className={`w-5 h-5 rounded-md border flex items-center justify-center text-xs font-bold ${
                              checked ? 'bg-[#087a4b] border-[#087a4b] text-white' : 'border-gray-300 bg-white'
                            }`}
                          >
                            {checked ? '✓' : ''}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Step 2: Select Date */}
            <div>
              <label className="text-xs font-extrabold uppercase tracking-wider text-gray-500 mb-2 flex items-center gap-1">
                <Calendar size={13} className="text-[#087a4b]" /> {uiText('2. Pick Date')}
              </label>
              <div className="flex gap-2 overflow-x-auto pb-1">
                {datePills.map((d) => {
                  const active = d.date === date;
                  return (
                    <button
                      type="button"
                      key={d.date}
                      disabled={d.closed}
                      onClick={() => setDate(d.date)}
                      className={`shrink-0 px-3 py-2 rounded-2xl border text-center min-w-[74px] transition-all cursor-pointer ${
                        d.closed
                          ? 'bg-gray-100 border-gray-200 text-gray-400 opacity-60 cursor-not-allowed'
                          : active
                            ? 'bg-[#087a4b] border-[#087a4b] text-white shadow-sm'
                            : 'bg-white border-gray-200 text-gray-800 hover:border-gray-300'
                      }`}
                    >
                      <span className="block text-[10.5px] font-bold opacity-85">{d.top}</span>
                      <strong className="block text-[12.5px] font-extrabold">{d.closed ? uiText('Closed') : d.num}</strong>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Step 3: Available Time Slots */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <label className="text-xs font-extrabold uppercase tracking-wider text-gray-500 flex items-center gap-1">
                  <Clock size={13} className="text-[#087a4b]" /> {uiText('3. Available Time Slots')}
                </label>
                {availQuery.data && (
                  <span className="text-[11px] text-gray-500">
                    {(() => {
                      const effChairs = chosenServices.length
                        ? Math.min(...chosenServices.map((s) => s.chairs || availQuery.data!.settings.capacity))
                        : availQuery.data.settings.capacity;
                      return `${effChairs} ${effChairs === 1 ? uiText('stylist') : uiText('stylists')}`;
                    })()}
                  </span>
                )}
              </div>

              {availQuery.isPending ? (
                <p className="text-xs text-gray-400 py-4 text-center">{uiText('Checking live stylist availability...')}</p>
              ) : availQuery.data?.isOffDay ? (
                <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-800 font-semibold text-center">
                  {uiText('Salon is closed on this day. Please pick another date.')}
                </div>
              ) : (
                <div className="grid grid-cols-3 gap-2">
                  {slots.map((slot) => {
                    const selected = startTime === slot.time;
                    return (
                      <button
                        type="button"
                        key={slot.time}
                        disabled={!slot.isAvailable}
                        onClick={() => setStartTime(slot.time)}
                        className={`px-2 py-2.5 rounded-xl border text-center transition-all ${
                          !slot.isAvailable
                            ? 'bg-gray-100 border-gray-200 text-gray-400 opacity-55 cursor-not-allowed'
                            : selected
                              ? 'bg-[#087a4b] border-[#087a4b] text-white shadow-sm cursor-pointer'
                              : 'bg-white border-gray-200 text-gray-900 hover:border-[#087a4b] cursor-pointer'
                        }`}
                      >
                        <strong className="block text-[12px] font-extrabold">{slot.label}</strong>
                        {slot.endLabel && (
                          <span className="block text-[9.5px] opacity-75">
                            {uiText('till')} {slot.endLabel}
                          </span>
                        )}
                        <span className="block text-[10px] font-semibold opacity-80">
                          {slot.isBreak
                            ? uiText('Break')
                            : slot.isPast
                              ? uiText('Passed')
                              : !slot.isAvailable
                                ? uiText('Full')
                                : `${slot.remainingForDuration} ${uiText('open')}`}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
              {slots.length > 0 && slots.every((s) => !s.isAvailable) && !availQuery.data?.isOffDay && (
                <p className="text-xs text-amber-700 font-semibold mt-2 text-center">
                  {uiText('No open slots left today for this duration. Try tomorrow.')}
                </p>
              )}
            </div>

            {/* Optional Stylist & Notes */}
            <div className="space-y-2.5">
              {settings && settings.stylists.length > 0 && (
                <div>
                  <label className="text-xs font-bold text-gray-600 block mb-1">{uiText('Preferred Stylist (optional)')}</label>
                  <select
                    value={stylistPreference}
                    onChange={(e) => setStylistPreference(e.target.value)}
                    className="w-full rounded-xl border border-gray-200 px-3 py-2.5 text-xs font-semibold bg-gray-50"
                  >
                    <option value="">{uiText('Any available stylist')}</option>
                    {settings.stylists.map((st) => (
                      <option key={st} value={st}>{st}</option>
                    ))}
                  </select>
                </div>
              )}
              <div>
                <label className="text-xs font-bold text-gray-600 block mb-1">{uiText('Note for salon (optional)')}</label>
                <input
                  type="text"
                  maxLength={200}
                  placeholder={uiText('e.g. Fade haircut, arriving 5 min early...')}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full rounded-xl border border-gray-200 px-3 py-2.5 text-xs bg-gray-50"
                />
              </div>
            </div>

            {bookMutation.isError && (
              <div role="alert" className="rounded-xl bg-red-50 border border-red-200 p-3 text-xs text-red-700 font-semibold flex items-center gap-2">
                <AlertCircle size={15} className="shrink-0" />
                <span>{(bookMutation.error as Error).message}</span>
              </div>
            )}

            <div className="flex gap-2">
              {merchantPhone && (
                <a
                  href={`tel:${merchantPhone}`}
                  className="px-4 py-3.5 rounded-2xl border border-blue-200 bg-blue-50 text-blue-700 font-extrabold text-sm flex items-center justify-center gap-1.5 shrink-0"
                  title={uiText('Call salon directly')}
                >
                  <PhoneCall size={16} />
                  <span>{uiText('Call')}</span>
                </a>
              )}
              <button
                type="button"
                disabled={!startTime || selectedServiceIds.length === 0 || bookMutation.isPending}
                onClick={() => bookMutation.mutate()}
                className="flex-1 py-3.5 rounded-2xl bg-[#087a4b] disabled:bg-gray-200 disabled:text-gray-400 text-white font-extrabold text-sm shadow-md transition-all cursor-pointer"
              >
                {bookMutation.isPending
                  ? uiText('Reserving Slot...')
                  : startTime
                    ? `${uiText('Confirm Slot')} · ${formatTime12(startTime)}`
                    : uiText('Select a Time Slot')}
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
