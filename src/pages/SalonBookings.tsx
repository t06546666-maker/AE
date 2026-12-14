import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Calendar,
  CheckCircle2,
  Clock,
  Coffee,
  Lock,
  Pencil,
  PhoneCall,
  Plus,
  Scissors,
  Search,
  Settings,
  Trash2,
  UserPlus,
  X,
  XCircle,
} from 'lucide-react';
import { apiFetch } from '../api';
import { EmptyState, ErrorState, LoadingState } from '../components/Common';
import { TimeInput } from '../components/TimeInput';
import { uiText } from '../uiText';
import '../salon-mobile.css';
import {
  addDaysDate,
  formatTime12,
  todayISTDate,
  type SalonBooking,
  type SalonService,
  type SalonSettings,
  type SalonSlot,
} from '../salonUtils';

type ConfigResponse = {
  eligible: boolean;
  shopName?: string;
  fixedEarnPoints?: number;
  hours?: { open: string; close: string };
  settings?: SalonSettings;
};

type SlotsResponse = {
  date: string;
  hours: { open: string; close: string };
  isOffDay: boolean;
  settings: SalonSettings;
  slots: SalonSlot[];
  bookings: SalonBooking[];
};

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function SalonBookings() {
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const baseToday = useMemo(() => todayISTDate(), []);
  const tomorrow = useMemo(() => addDaysDate(baseToday, 1), [baseToday]);
  const urlDate = searchParams.get('date') || '';
  const initialDate = /^\d{4}-\d{2}-\d{2}$/.test(urlDate) && urlDate >= baseToday ? urlDate : baseToday;

  const [tab, setTab] = useState<'board' | 'settings'>('board');
  const [date, setDateState] = useState(initialDate);
  const [bookingsScope, setBookingsScope] = useState<'selected' | 'upcoming'>('upcoming');
  const [statusFilter, setStatusFilter] = useState<'all' | 'confirmed' | 'pending' | 'cancelled'>('all');

  const setDate = (nextDate: string) => {
    setDateState(nextDate);
    if (nextDate && nextDate !== baseToday) {
      setSearchParams({ date: nextDate }, { replace: true });
    } else {
      setSearchParams({}, { replace: true });
    }
  };

  useEffect(() => {
    if (/^\d{4}-\d{2}-\d{2}$/.test(urlDate) && urlDate >= baseToday && urlDate !== date) {
      setDateState(urlDate);
    }
  }, [urlDate, baseToday]);
  const [search, setSearch] = useState('');
  const [notice, setNotice] = useState<{ text: string; ok: boolean } | null>(null);

  // Quick Slot Modal (Direct Call / Walk-in Booking with Required Phone OR Break Tap-to-Block)
  const [slotModalTime, setSlotModalTime] = useState<string | null>(null);
  const [callerName, setCallerName] = useState('');
  const [callerPhone, setCallerPhone] = useState('');
  const [quickLabel, setQuickLabel] = useState('');
  const [breakLabelInput, setBreakLabelInput] = useState('Tea / Rest Break');
  const [modalDuration, setModalDuration] = useState('30');
  const [modalServiceIds, setModalServiceIds] = useState<string[]>([]);
  const [callSource, setCallSource] = useState<'call' | 'walk_in'>('call');
  const [callFormError, setCallFormError] = useState<string | null>(null);

  // Reschedule Modal
  const [reschedulingBooking, setReschedulingBooking] = useState<SalonBooking | null>(null);
  const [newDate, setNewDate] = useState(baseToday);
  const [newStartTime, setNewStartTime] = useState('');

  // Add / Edit Salon Service Modal
  const [serviceModalOpen, setServiceModalOpen] = useState(false);
  const [editingServiceId, setEditingServiceId] = useState<string | null>(null);
  const [serviceName, setServiceName] = useState('');
  const [serviceDuration, setServiceDuration] = useState('30');
  const [serviceChairs, setServiceChairs] = useState('2');
  const [serviceActive, setServiceActive] = useState(true);
  const [serviceStylistNames, setServiceStylistNames] = useState<string[]>([]);
  const [serviceFormError, setServiceFormError] = useState<string | null>(null);

  // Settings State
  const [services, setServices] = useState<SalonService[]>([]);
  const [slotStepMins, setSlotStepMins] = useState('30');
  const [capacity, setCapacity] = useState('2');
  const [breakStart, setBreakStart] = useState('13:00');
  const [breakEnd, setBreakEnd] = useState('14:00');
  const [offDays, setOffDays] = useState<number[]>([]);
  const [advanceDays, setAdvanceDays] = useState('14');
  const [autoConfirm, setAutoConfirm] = useState(false);
  const [stylistsText, setStylistsText] = useState('');

  const configQuery = useQuery({
    queryKey: ['salon-config'],
    queryFn: ({ signal }) => apiFetch<ConfigResponse>('/api/merchant/salon/config', { signal }),
  });

  const slotsQuery = useQuery({
    queryKey: ['salon-slots', date],
    enabled: Boolean(configQuery.data?.eligible),
    queryFn: ({ signal }) =>
      apiFetch<SlotsResponse>(`/api/merchant/salon/slots?date=${encodeURIComponent(date)}`, { signal }),
    refetchInterval: 15000,
  });

  const allBookingsQuery = useQuery({
    queryKey: ['salon-bookings-all'],
    enabled: Boolean(configQuery.data?.eligible),
    queryFn: ({ signal }) => apiFetch<{ bookings: SalonBooking[] }>('/api/merchant/salon/bookings', { signal }),
    refetchInterval: 20000,
  });

  useEffect(() => {
    const s = configQuery.data?.settings;
    if (!s) return;
    setServices(s.services || []);
    setSlotStepMins(String(s.slotStepMins || 30));
    setCapacity(String(s.capacity || 2));
    setBreakStart(s.breakStart || '');
    setBreakEnd(s.breakEnd || '');
    setOffDays(s.offDays || []);
    setAdvanceDays(String(s.advanceDays || 14));
    setAutoConfirm(Boolean(s.autoConfirm));
    setStylistsText((s.stylists || []).join(', '));
    setModalDuration(String(s.slotStepMins || 30));
  }, [configQuery.data]);

  const invalidateAll = () => {
    void queryClient.invalidateQueries({ queryKey: ['salon-slots'] });
    void queryClient.invalidateQueries({ queryKey: ['salon-bookings-all'] });
    void queryClient.invalidateQueries({ queryKey: ['salon-config'] });
  };

  const quickBookMutation = useMutation({
    mutationFn: (payload: {
      date: string;
      startTime: string;
      durationMins: number;
      customService?: string;
      customerName: string;
      customerPhone: string;
      serviceIds?: string[];
      source?: 'call' | 'walk_in';
    }) =>
      apiFetch<{ success: boolean; booking: SalonBooking }>('/api/merchant/salon/bookings', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    onSuccess: (res) => {
      setNotice({
        text: `Call/Walk-in booking saved (${res.booking.bookingNo} · ${res.booking.customerName} · ${res.booking.customerPhone} at ${formatTime12(res.booking.startTime)}). App users cannot double-book it.`,
        ok: true,
      });
      setSlotModalTime(null);
      setCallerName('');
      setCallerPhone('');
      setQuickLabel('');
      setModalServiceIds([]);
      setCallFormError(null);
      invalidateAll();
    },
    onError: (err: Error) => {
      setCallFormError(err.message);
      setNotice({ text: err.message, ok: false });
    },
  });

  const toggleBreakMutation = useMutation({
    mutationFn: (payload: { date: string; time: string; action: 'block' | 'unblock'; label?: string }) =>
      apiFetch<{ success: boolean; date: string; time: string; action: 'block' | 'unblock' }>(
        '/api/merchant/salon/breaks/toggle',
        {
          method: 'POST',
          body: JSON.stringify(payload),
        }
      ),
    onSuccess: (_res, vars) => {
      setNotice({
        text:
          vars.action === 'block'
            ? `Break blocked at ${formatTime12(vars.time)}. Customers cannot book this time.`
            : `Break cleared at ${formatTime12(vars.time)}. Slot is open again.`,
        ok: true,
      });
      setSlotModalTime(null);
      invalidateAll();
    },
    onError: (err: Error) => {
      setNotice({ text: err.message, ok: false });
    },
  });

  const statusMutation = useMutation({
    mutationFn: ({
      id,
      body,
    }: {
      id: string;
      body: Record<string, unknown>;
    }) =>
      apiFetch<{ success: boolean; billingResult?: { pointsAwarded?: number; orderNo?: string }; billingError?: string; whatsapp?:{accepted:boolean} }>(
        `/api/merchant/salon/bookings/${encodeURIComponent(id)}/status`,
        {
          method: 'PATCH',
          body: JSON.stringify(body),
        }
      ),
    onSuccess: (res, vars) => {
      let msg = 'Appointment updated.';
      if (vars.body.action === 'cancel') msg = 'Appointment rejected and time slot opened again.';
      else if (vars.body.action === 'confirm') msg = 'Appointment accepted and customer notified.';
      else if (vars.body.action === 'reschedule') msg = 'Appointment rescheduled cleanly.';
      if(res.whatsapp?.accepted===false)msg+=' WhatsApp was not accepted; check template approval and messaging settings.';
      setNotice({ text: msg, ok: !res.billingError });
      setReschedulingBooking(null);
      invalidateAll();
    },
    onError: (err: Error) => {
      setNotice({ text: err.message, ok: false });
    },
  });

  const saveSettingsMutation = useMutation({
    mutationFn: (overrideServices?: SalonService[]) =>
      apiFetch<{ success: boolean }>('/api/merchant/salon/settings', {
        method: 'PUT',
        body: JSON.stringify({
          services: overrideServices ?? services,
          slotStepMins: Number(slotStepMins),
          capacity: Number(capacity),
          breakStart,
          breakEnd,
          offDays,
          advanceDays: Number(advanceDays),
          autoConfirm,
          stylists: stylistsText
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
        }),
      }),
    onSuccess: () => {
      setNotice({ text: 'Salon services & stylist slot settings saved.', ok: true });
      setServiceModalOpen(false);
      invalidateAll();
    },
    onError: (err: Error) => {
      setNotice({ text: err.message, ok: false });
      setServiceFormError(err.message);
    },
  });

  if (configQuery.isPending) return <LoadingState label="Loading Salon Workspace..." />;
  if (configQuery.isError) return <ErrorState error={configQuery.error} retry={() => void configQuery.refetch()} />;
  if (!configQuery.data?.eligible) {
    return (
      <section className="panel" style={{ maxWidth: 640, margin: '20px auto' }}>
        <h2>Salon Category Required</h2>
        <p style={{ color: '#64748b' }}>
          Appointment scheduling &amp; stylist availability are enabled for merchants in Beauty &amp; Salon categories.
        </p>
        <Link to="/dashboard" className="button primary" style={{ marginTop: 12, display: 'inline-block' }}>
          Back to Dashboard
        </Link>
      </section>
    );
  }

  const slots = slotsQuery.data?.slots || [];
  const dayBookings = slotsQuery.data?.bookings || [];
  const allBookings = allBookingsQuery.data?.bookings || dayBookings;
  const todayCount = allBookings.filter((b) => b.date === baseToday && b.status !== 'cancelled').length;
  const tomorrowCount = allBookings.filter((b) => b.date === tomorrow && b.status !== 'cancelled').length;
  const upcomingBookings = allBookings
    .filter((b) => b.date >= baseToday)
    .sort((a, b) => `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`));
  const sourceBookings = bookingsScope === 'upcoming' ? upcomingBookings : dayBookings;
  const openChairSlotsCount = slots.filter((s) => s.isAvailable).reduce((n, s) => n + s.remaining, 0);
  const pendingCount = allBookings.filter((b) => b.status === 'pending').length;
  const acceptedCount = allBookings.filter((b) => b.status === 'confirmed').length;

  const filteredBookings = sourceBookings.filter((b) => {
    if (statusFilter !== 'all' && b.status !== statusFilter) return false;
    if (!search.trim()) return true;
    const q = search.trim().toLowerCase();
    return (
      b.customerName.toLowerCase().includes(q) ||
      (b.customerPhone || '').includes(q) ||
      b.bookingNo.toLowerCase().includes(q) ||
      (b.services || []).some((s) => s.name.toLowerCase().includes(q))
    );
  });

  function openQuickSlotModal(slotTime: string, initialSource: 'call' | 'walk_in' = 'call') {
    setSlotModalTime(slotTime);
    setCallSource(initialSource);
    setModalDuration(String(configQuery.data?.settings?.slotStepMins || 30));
    setCallerName('');
    setCallerPhone('');
    setQuickLabel('');
    setBreakLabelInput('Tea / Rest Break');
    setModalServiceIds([]);
    setCallFormError(null);
    setNotice(null);
  }

  function handleDetailedCallSubmit(e: FormEvent) {
    e.preventDefault();
    if (!slotModalTime) return;
    const cleanName = callerName.trim();
    const cleanPhone = callerPhone.replace(/\D/g, '').slice(-10);
    if (cleanName.length < 2) {
      setCallFormError('Please enter the caller or customer name.');
      return;
    }
    if (!/^[6-9]\d{9}$/.test(cleanPhone)) {
      setCallFormError('Please enter a valid 10-digit Indian mobile number (starting with 6-9).');
      return;
    }
    const chosen = services.filter((s) => modalServiceIds.includes(s.id));
    const computedDuration = chosen.length
      ? chosen.reduce((sum, s) => sum + Number(s.durationMins || 30), 0)
      : Math.max(5, Math.min(360, Math.round(Number(modalDuration) || 30)));
    setCallFormError(null);
    quickBookMutation.mutate({
      date,
      startTime: slotModalTime,
      durationMins: computedDuration,
      customerName: cleanName,
      customerPhone: cleanPhone,
      serviceIds: modalServiceIds,
      customService: quickLabel.trim() || undefined,
      source: callSource,
    });
  }

  function openRescheduleModal(b: SalonBooking) {
    setReschedulingBooking(b);
    setNewDate(b.date);
    setNewStartTime(b.startTime);
  }

  function openAddServiceModal() {
    setEditingServiceId(null);
    setServiceName('');
    setServiceDuration(slotStepMins || '30');
    setServiceChairs(capacity || '2');
    setServiceActive(true);
    setServiceStylistNames([]);
    setServiceFormError(null);
    setServiceModalOpen(true);
  }

  function openEditServiceModal(srv: SalonService) {
    setEditingServiceId(srv.id);
    setServiceName(srv.name);
    setServiceDuration(String(srv.durationMins || 30));
    setServiceChairs(String(srv.chairs || capacity || 2));
    setServiceActive(srv.active !== false);
    setServiceStylistNames(srv.stylistNames || []);
    setServiceFormError(null);
    setServiceModalOpen(true);
  }

  function submitServiceModal(e: FormEvent) {
    e.preventDefault();
    const cleanName = serviceName.trim();
    const duration = Math.round(Number(serviceDuration));
    const chairsCount = serviceStylistNames.length || Math.round(Number(serviceChairs));
    if (!serviceStylistNames.length) {
      setServiceFormError('Add stylist names in settings, then select at least one stylist for this service.');
      return;
    }
    if (cleanName.length < 2 || cleanName.length > 80) {
      setServiceFormError('Enter a service name (at least 2 characters).');
      return;
    }
    if (!Number.isFinite(duration) || duration < 5 || duration > 360) {
      setServiceFormError('Enter service duration between 5 and 360 minutes.');
      return;
    }
    if (!Number.isFinite(chairsCount) || chairsCount < 1 || chairsCount > 20) {
      setServiceFormError('Enter stylists available for this service between 1 and 20.');
      return;
    }
    setServiceFormError(null);
    const nextServices: SalonService[] = editingServiceId
      ? services.map((s) =>
          s.id === editingServiceId
            ? { ...s, name: cleanName, durationMins: duration, chairs: chairsCount, stylistNames: serviceStylistNames, price: 0, active: serviceActive }
            : s
        )
      : [
          ...services,
          {
            id: `srv-${Date.now().toString(36)}`,
            name: cleanName,
            durationMins: duration,
            chairs: chairsCount,
            stylistNames: serviceStylistNames,
            price: 0,
            active: serviceActive,
          },
        ];
    setServices(nextServices);
    saveSettingsMutation.mutate(nextServices);
  }

  return (
    <div className="ae-salon-page">
      <section className="ae-salon-hero">
        <div className="ae-salon-hero-top">
          <div>
            <span className="ae-salon-hero-badge">
              <Scissors size={12} /> {uiText('AE Salon Manager')}
            </span>
            <h1>{configQuery.data.shopName}</h1>
            <p>
              Hours {formatTime12(configQuery.data.hours?.open || '09:00')} – {formatTime12(configQuery.data.hours?.close || '21:00')} · Every {configQuery.data.settings?.slotStepMins || 30}m · {configQuery.data.settings?.capacity || 2} Stylists
            </p>
          </div>
        </div>
        <div className="ae-salon-segmented" role="tablist" aria-label="Salon views">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'board'}
            className={tab === 'board' ? 'active' : ''}
            onClick={() => setTab('board')}
          >
            <Calendar size={15} /> Live Slot Board
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'settings'}
            className={tab === 'settings' ? 'active' : ''}
            onClick={() => setTab('settings')}
          >
            <Settings size={15} /> Services &amp; Stylists
          </button>
        </div>
      </section>

      {notice && (
        <div className={`tag ${notice.ok ? 'success' : 'danger'}`} role="status" style={{ padding: '10px 14px', borderRadius: 14, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span>{notice.text}</span>
          <button type="button" onClick={() => setNotice(null)} style={{ background: 'none', border: 'none', cursor: 'pointer', fontWeight: 800 }}>×</button>
        </div>
      )}

      {/* KPI Strip (2x2 on Phone) */}
      <section className="ae-salon-kpi-grid">
        <div className="ae-salon-kpi-card">
          <span className="ae-salon-kpi-label">Bookings ({date === baseToday ? 'Today' : date})</span>
          <strong className="ae-salon-kpi-value">{dayBookings.filter((b) => b.status !== 'cancelled').length}</strong>
        </div>
        <div className="ae-salon-kpi-card">
          <span className="ae-salon-kpi-label" style={{ color: 'var(--green, #059669)' }}>Open Stylist Slots</span>
          <strong className="ae-salon-kpi-value" style={{ color: 'var(--green, #059669)' }}>{openChairSlotsCount}</strong>
        </div>
        <div className="ae-salon-kpi-card">
          <span className="ae-salon-kpi-label" style={{ color: 'var(--amber, #b45309)' }}>Pending</span>
          <strong className="ae-salon-kpi-value" style={{ color: 'var(--amber, #b45309)' }}>{pendingCount}</strong>
        </div>
        <div className="ae-salon-kpi-card">
          <span className="ae-salon-kpi-label" style={{ color: 'var(--blue, #2563eb)' }}>Accepted</span>
          <strong className="ae-salon-kpi-value" style={{ color: 'var(--blue, #2563eb)' }}>{acceptedCount}</strong>
        </div>
      </section>

      {tab === 'board' ? (
        <>
          {/* Live Visual Slot Board */}
          <section className="ae-salon-board-card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 10 }}>
              <div>
                <h2 style={{ margin: 0, fontSize: 16.5, fontWeight: 800, display: 'flex', alignItems: 'center', gap: 7 }}>
                  <PhoneCall size={17} style={{ color: 'var(--green, #059669)' }} />
                  Live Stylist Slots
                </h2>
                <p style={{ margin: '2px 0 0', fontSize: 12, color: 'var(--muted, #64748b)' }}>
                  Tap <strong>+ Add</strong>, <strong>Call</strong> (with customer mobile), or <strong>Break</strong>. Synced live with Customer App.
                </p>
              </div>
              <div className="ae-salon-date-pills">
                <button type="button" className={`button ${date === baseToday ? 'primary' : 'secondary'}`} onClick={() => setDate(baseToday)}>
                  Today{todayCount > 0 ? ` (${todayCount})` : ''}
                </button>
                <button type="button" className={`button ${date === tomorrow ? 'primary' : 'secondary'}`} onClick={() => setDate(tomorrow)}>
                  Tomorrow{tomorrowCount > 0 ? ` (${tomorrowCount})` : ''}
                </button>
                <input
                  type="date"
                  className="ae-salon-date-input"
                  value={date}
                  min={baseToday}
                  onChange={(e) => setDate(e.target.value)}
                />
              </div>
            </div>

            {slotsQuery.isPending ? (
              <LoadingState label="Loading live stylists & slots..." />
            ) : slotsQuery.isError ? (
              <ErrorState error={slotsQuery.error} retry={() => void slotsQuery.refetch()} />
            ) : slotsQuery.data?.isOffDay ? (
              <EmptyState>This day is marked as a Weekly Off-Day in Salon Settings.</EmptyState>
            ) : (
              <div className="ae-salon-slot-grid">
                {slots.map((slot) => {
                  const canBookOpen = !slot.isBreak && !slot.isPast && slot.remaining > 0;
                  const canTapManualBreak = Boolean(slot.isManualBreak && !slot.isPast);
                  const canBreakNow = !slot.isBreak && !slot.isPast && slot.bookedCount === 0;
                  const full = !slot.isBreak && !slot.isPast && slot.remaining === 0;

                  const cardState = slot.isBreak
                    ? 'break'
                    : slot.isPast
                      ? 'past'
                      : full
                        ? 'full'
                        : slot.bookedCount > 0
                          ? 'partial'
                          : 'open';
                  const badgeState = slot.isBreak
                    ? 'break'
                    : slot.isPast
                      ? 'past'
                      : full
                        ? 'full'
                        : 'open';

                  const handleSlotCardClick = () => {
                    if (canTapManualBreak) {
                      toggleBreakMutation.mutate({ date, time: slot.time, action: 'unblock' });
                    } else if (canBookOpen) {
                      openQuickSlotModal(slot.time, 'call');
                    }
                  };

                  return (
                    <div
                      key={slot.time}
                      role={canBookOpen || canTapManualBreak ? 'button' : undefined}
                      tabIndex={canBookOpen || canTapManualBreak ? 0 : -1}
                      className={`ae-salon-slot-card ${cardState} ${canBookOpen || canTapManualBreak ? 'clickable' : ''}`}
                      onClick={handleSlotCardClick}
                      onKeyDown={(e) => {
                        if ((e.key === 'Enter' || e.key === ' ') && (canBookOpen || canTapManualBreak)) {
                          e.preventDefault();
                          handleSlotCardClick();
                        }
                      }}
                      style={{ cursor: canBookOpen || canTapManualBreak ? 'pointer' : 'not-allowed' }}
                    >
                      <div className="ae-salon-slot-head">
                        <strong className="ae-salon-slot-time">{slot.label}</strong>
                        <span className={`ae-salon-slot-badge ${badgeState}`}>
                          {slot.isBreak
                            ? 'BREAK'
                            : slot.isPast
                              ? 'PAST'
                              : full
                                ? 'FULL'
                                : `${slot.remaining}/${slot.capacity} FREE`}
                        </span>
                      </div>

                      {slot.isBreak ? (
                        <div style={{ fontSize: 11, color: 'var(--amber, #92400e)', fontWeight: 700, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 4 }}>
                          <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            <Coffee size={11} style={{ verticalAlign: 'middle', marginRight: 3 }} />
                            {slot.breakLabel || 'Break'}
                          </span>
                          {canTapManualBreak && (
                            <span style={{ textDecoration: 'underline', fontSize: 10.5, flexShrink: 0 }}>
                              Tap to open
                            </span>
                          )}
                        </div>
                      ) : slot.occupants && slot.occupants.length > 0 ? (
                        <div style={{ fontSize: 11, color: 'var(--text, #334155)', lineHeight: 1.35, display: 'flex', flexDirection: 'column', gap: 4 }}>
                          {slot.occupants.map((occ) => (
                            <div key={occ.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 4 }}>
                              <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                • {occ.customerName}{occ.customerPhone ? ` · ${occ.customerPhone}` : ''}
                              </span>
                              {occ.customerPhone && (
                                <a
                                  href={`tel:${occ.customerPhone}`}
                                  onClick={(e) => e.stopPropagation()}
                                  className="ae-salon-mini-pill call"
                                  style={{ padding: '2px 6px', minHeight: 20, fontSize: 9.5 }}
                                  title={`Call ${occ.customerPhone}`}
                                >
                                  <PhoneCall size={9} /> Call
                                </a>
                              )}
                            </div>
                          ))}
                          {canBookOpen && (
                            <div className="ae-salon-pill-row" style={{ justifyContent: 'flex-start', marginTop: 2 }}>
                              <button
                                type="button"
                                className="ae-salon-mini-pill add"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openQuickSlotModal(slot.time, 'walk_in');
                                }}
                              >
                                <Plus size={10} /> Add
                              </button>
                              <button
                                type="button"
                                className="ae-salon-mini-pill call"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openQuickSlotModal(slot.time, 'call');
                                }}
                              >
                                <PhoneCall size={10} /> Call
                              </button>
                            </div>
                          )}
                        </div>
                      ) : (
                        canBookOpen && (
                          <div className="ae-salon-pill-row">
                            <div style={{ display: 'inline-flex', gap: 4 }}>
                              <button
                                type="button"
                                className="ae-salon-mini-pill add"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openQuickSlotModal(slot.time, 'walk_in');
                                }}
                                title="Add Walk-in Booking"
                              >
                                <Plus size={10} /> Add
                              </button>
                              <button
                                type="button"
                                className="ae-salon-mini-pill call"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openQuickSlotModal(slot.time, 'call');
                                }}
                                title="Book Direct Call with Phone Number"
                              >
                                <PhoneCall size={10} /> Call
                              </button>
                            </div>
                            {canBreakNow && (
                              <button
                                type="button"
                                className="ae-salon-mini-pill break"
                                disabled={toggleBreakMutation.isPending}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  toggleBreakMutation.mutate({ date, time: slot.time, action: 'block', label: 'Break' });
                                }}
                                title="Tap to block this slot as a Break"
                              >
                                <Coffee size={10} /> Break
                              </button>
                            )}
                          </div>
                        )
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Bookings List for Selected Date or All Upcoming */}
          <section className="panel" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <h2 style={{ margin: 0, fontSize: 17, fontWeight: 800 }}>
                  {bookingsScope === 'upcoming'
                    ? `Upcoming Appointments (${filteredBookings.length})`
                    : `Appointments on ${date} (${filteredBookings.length})`}
                </h2>
                <div style={{ display: 'inline-flex', gap: 6 }}>
                  <button
                    type="button"
                    className={`button ${bookingsScope === 'upcoming' ? 'primary' : 'secondary'}`}
                    style={{ padding: '4px 10px', fontSize: 12 }}
                    onClick={() => setBookingsScope('upcoming')}
                  >
                    All Upcoming ({upcomingBookings.length})
                  </button>
                  <button
                    type="button"
                    className={`button ${bookingsScope === 'selected' ? 'primary' : 'secondary'}`}
                    style={{ padding: '4px 10px', fontSize: 12 }}
                    onClick={() => setBookingsScope('selected')}
                  >
                    {date === baseToday ? 'Today Only' : date === tomorrow ? 'Tomorrow Only' : date} ({dayBookings.length})
                  </button>
                </div>
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <div style={{ position: 'relative' }}>
                  <Search size={14} style={{ position: 'absolute', left: 10, top: 11, color: '#94a3b8' }} />
                  <input
                    placeholder="Search name, phone, BK-..."
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    style={{ paddingLeft: 30 }}
                  />
                </div>
                <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}>
                  <option value="all">All Statuses</option>
                  <option value="pending">Pending</option>
                  <option value="confirmed">Accepted</option>
                  <option value="cancelled">Rejected</option>
                </select>
              </div>
            </div>

            {filteredBookings.length === 0 ? (
              <EmptyState>No appointments recorded for {date} matching this filter.</EmptyState>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {filteredBookings.map((b) => {
                  const sourceLabel =
                    b.source === 'app'
                      ? 'AE App'
                      : b.source === 'quick_block'
                        ? 'Quick Block'
                        : b.source === 'call'
                          ? 'Direct Call'
                          : 'Walk-in';
                  return (
                    <article
                      key={b.id}
                      style={{
                        border: '1px solid #e2e8f0',
                        borderRadius: 14,
                        padding: 14,
                        display: 'flex',
                        flexWrap: 'wrap',
                        justifyContent: 'space-between',
                        gap: 12,
                        background: '#ffffff',
                      }}
                    >
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 220 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                          <strong style={{ fontSize: 15 }}>{b.customerName}</strong>
                          <code style={{ fontSize: 11.5 }}>{b.bookingNo}</code>
                          <span className="tag info" style={{ fontSize: 11 }}>{sourceLabel}</span>
                          <span
                            className={`tag ${
                              b.status === 'confirmed'
                                ? 'success'
                                : b.status === 'pending'
                                  ? 'warning'
                                  : 'danger'
                            }`}
                          >
                            {b.status === 'confirmed'
                              ? 'Accepted'
                              : b.status === 'pending'
                                ? 'Pending'
                                : 'Rejected'}
                          </span>
                        </div>
                        <div style={{ fontSize: 13, fontWeight: 700, color: '#059669', display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                          <span><Clock size={13} style={{ verticalAlign: 'middle' }} /> {b.date} · {formatTime12(b.startTime)} – {formatTime12(b.endTime)} ({b.totalDurationMins}m)</span>
                          {b.customerPhone && (
                            <a href={`tel:${b.customerPhone}`} style={{ color: '#2563eb', textDecoration: 'none' }}>
                              📞 {b.customerPhone}
                            </a>
                          )}
                        </div>
                        <div style={{ fontSize: 12.5, color: '#475569' }}>
                          <strong>Services:</strong> {(b.services || []).map((s) => s.name).join(', ')}
                          {b.stylistPreference && <div><strong>Stylist:</strong> {b.stylistPreference}</div>}
                          {b.notes && ` · Note: ${b.notes}`}
                        </div>
                      </div>

                      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                        {b.status === 'pending' && (
                          <button
                            type="button"
                            className="button primary"
                            style={{ background: '#059669', borderColor: '#059669' }}
                            disabled={statusMutation.isPending}
                            onClick={() => statusMutation.mutate({ id: b.id, body: { action: 'confirm' } })}
                          >
                            <CheckCircle2 size={14} /> Approve
                          </button>
                        )}
                        {['pending', 'confirmed'].includes(b.status) && (
                          <>
                            <button
                              type="button"
                              className="button secondary"
                              onClick={() => openRescheduleModal(b)}
                            >
                              Reschedule
                            </button>
                            <button
                              type="button"
                              className="button secondary"
                              style={{ color: '#dc2626', borderColor: '#fecaca', background: '#fef2f2' }}
                              disabled={statusMutation.isPending}
                              onClick={() => {
                                const reason=window.prompt(`Reason for rejecting ${b.bookingNo} (sent to the customer):`, 'The salon is unavailable at the selected time.');
                                if (reason !== null && reason.trim()) {
                                  statusMutation.mutate({ id: b.id, body: { action: 'cancel', reason:reason.trim().slice(0,150) } });
                                }
                              }}
                            >
                              <XCircle size={14} /> Reject
                            </button>
                          </>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        </>
      ) : (
        /* TAB 2: Services & Slot Capacity Setup */
        <section className="panel" style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
            <div>
              <h2 style={{ margin: 0, fontSize: 17, fontWeight: 800, display: 'flex', alignItems: 'center', gap: 8 }}>
                <Scissors size={18} /> Salon Service Menu &amp; Stylists
              </h2>
              <p style={{ margin: '2px 0 0', fontSize: 12, color: '#64748b' }}>
                Shop hours ({formatTime12(configQuery.data.hours?.open || '09:00')} – {formatTime12(configQuery.data.hours?.close || '21:00')}) sync automatically from Merchant Profile.
              </p>
            </div>
            <button type="button" className="button secondary" onClick={openAddServiceModal}>
              <Plus size={15} /> Add Service
            </button>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {services.map((srv, idx) => (
              <div
                key={srv.id}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  gap: 10,
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  padding: '10px 12px',
                  borderRadius: 12,
                  background: '#f8fafc',
                  border: '1px solid #e2e8f0',
                }}
              >
                <div style={{ flex: '1 1 180px', minWidth: 0 }}>
                  <strong style={{ display: 'block', fontSize: 14, color: '#0f172a' }}>{srv.name}</strong>
                  <small style={{ color: '#64748b', fontSize: 12 }}>
                    {srv.durationMins} mins · {srv.chairs || capacity} {(srv.chairs || capacity) === 1 ? 'Stylist' : 'Stylists'}
                  </small>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <button
                    type="button"
                    onClick={() => setServices((old) => old.map((x, i) => (i === idx ? { ...x, active: !x.active } : x)))}
                    style={{
                      padding: '6px 10px',
                      borderRadius: 999,
                      fontSize: 11.5,
                      fontWeight: 800,
                      border: `1px solid ${srv.active ? '#34d399' : '#f59e0b'}`,
                      background: srv.active ? '#d1fae5' : '#fef3c7',
                      color: srv.active ? '#065f46' : '#92400e',
                      cursor: 'pointer',
                    }}
                  >
                    {srv.active ? 'Active' : 'Paused'}
                  </button>
                  <button
                    type="button"
                    className="icon-button"
                    onClick={() => openEditServiceModal(srv)}
                    title="Edit service"
                    aria-label={`Edit ${srv.name}`}
                  >
                    <Pencil size={15} />
                  </button>
                  <button
                    type="button"
                    className="icon-button danger-icon"
                    disabled={services.length <= 1}
                    onClick={() => setServices((old) => old.filter((_, i) => i !== idx))}
                    title="Delete service"
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              </div>
            ))}
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12.5, fontWeight: 700 }}>
              <span>Time Slot Interval (Any Minutes Chosen)</span>
              <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', alignItems: 'center' }}>
                {[15, 20, 25, 30, 45, 60].map((m) => {
                  const activeStep = Number(slotStepMins) === m;
                  return (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setSlotStepMins(String(m))}
                      style={{
                        padding: '5px 8px',
                        borderRadius: 7,
                        fontSize: 11.5,
                        fontWeight: 700,
                        border: `1px solid ${activeStep ? '#059669' : '#cbd5e1'}`,
                        background: activeStep ? '#d1fae5' : '#fff',
                        color: activeStep ? '#065f46' : '#334155',
                        cursor: 'pointer',
                      }}
                    >
                      {m}m
                    </button>
                  );
                })}
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <input
                    type="number"
                    min="5"
                    max="180"
                    step="1"
                    value={slotStepMins}
                    onChange={(e) => setSlotStepMins(e.target.value)}
                    style={{ width: 64 }}
                    aria-label="Custom slot interval in minutes"
                  />
                  <span style={{ fontSize: 11.5, color: '#64748b' }}>min</span>
                </div>
              </div>
            </div>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12.5, fontWeight: 700 }}>
              Advance Booking Days
              <input type="number" min="1" max="30" value={advanceDays} onChange={(e) => setAdvanceDays(e.target.value)} />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12.5, fontWeight: 700 }}>
              Lunch Break Start (optional)
              <TimeInput value={breakStart} onChange={setBreakStart} />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12.5, fontWeight: 700 }}>
              Lunch Break End (optional)
              <TimeInput value={breakEnd} onChange={setBreakEnd} />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12.5, fontWeight: 700 }}>
              Stylists (comma separated)
              <input placeholder="e.g. Ravi, Meera" value={stylistsText} onChange={(e) => setStylistsText(e.target.value)} />
            </label>
          </div>

          <div>
            <span style={{ fontSize: 12.5, fontWeight: 700, display: 'block', marginBottom: 6 }}>Weekly Closed Days</span>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {WEEKDAYS.map((dayName, dayIdx) => {
                const checked = offDays.includes(dayIdx);
                return (
                  <label
                    key={dayName}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 5,
                      padding: '6px 10px',
                      borderRadius: 8,
                      border: '1px solid #cbd5e1',
                      background: checked ? '#fee2e2' : '#fff',
                      fontSize: 12,
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setOffDays((prev) => (prev.includes(dayIdx) ? prev.filter((x) => x !== dayIdx) : [...prev, dayIdx]))
                      }
                    />
                    {dayName}
                  </label>
                );
              })}
            </div>
          </div>

          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, fontWeight: 700, cursor: 'pointer' }}>
            <input type="checkbox" checked={autoConfirm} onChange={(e) => setAutoConfirm(e.target.checked)} />
            Auto-confirm customer app bookings immediately (recommended to keep slot board conflict-free)
          </label>

          <div>
            <button
              type="button"
              className="button primary"
              disabled={saveSettingsMutation.isPending}
              onClick={() => saveSettingsMutation.mutate(undefined)}
            >
              {saveSettingsMutation.isPending ? 'Saving...' : 'Save Salon Configuration'}
            </button>
          </div>
        </section>
      )}

      {/* Modal 1: Direct Call / Walk-in Booking (Phone Required) + Tap-to-Block Break */}
      {slotModalTime && (() => {
        const activeModalSlot = slots.find((s) => s.time === slotModalTime);
        const canBreakModalSlot = !activeModalSlot || activeModalSlot.bookedCount === 0;
        const chosenServices = services.filter((s) => modalServiceIds.includes(s.id));
        const effectiveDuration = chosenServices.length
          ? chosenServices.reduce((sum, s) => sum + Number(s.durationMins || 30), 0)
          : Math.max(5, Math.min(360, Math.round(Number(modalDuration) || 30)));

        return (
          <div className="ae-salon-sheet-backdrop" onClick={() => setSlotModalTime(null)}>
            <section className="ae-salon-sheet" onClick={(e) => e.stopPropagation()}>
              <div className="ae-salon-sheet-handle" />
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                <div>
                  <h3 style={{ margin: 0, fontSize: 17, fontWeight: 800 }}>
                    Slot {formatTime12(slotModalTime)} ({date})
                  </h3>
                  <small style={{ color: '#64748b' }}>Lock with proper customer mobile or mark as Break</small>
                </div>
                <button type="button" className="icon-button" onClick={() => setSlotModalTime(null)}><X size={18} /></button>
              </div>

              {/* Direct Call / Walk-in Booking Form (Proper 10-digit Mobile Required) */}
              <form onSubmit={handleDetailedCallSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: 14, borderRadius: 12, background: '#f8fafc', border: '1.5px solid #cbd5e1', marginBottom: 12 }}>
                <div style={{ fontSize: 12.5, fontWeight: 800, color: '#065f46', display: 'flex', alignItems: 'center', gap: 6 }}>
                  <UserPlus size={15} /> Direct Call / Walk-in Booking (Phone Required)
                </div>

                {callFormError && (
                  <div style={{ padding: '7px 10px', borderRadius: 8, background: '#fee2e2', border: '1px solid #fca5a5', color: '#991b1b', fontSize: 12, fontWeight: 700 }}>
                    {callFormError}
                  </div>
                )}

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                  <label style={{ fontSize: 11.5, fontWeight: 700 }}>
                    Customer Name *
                    <input
                      required
                      placeholder="e.g. Karthik Nair"
                      value={callerName}
                      onChange={(e) => setCallerName(e.target.value)}
                    />
                  </label>
                  <label style={{ fontSize: 11.5, fontWeight: 700 }}>
                    10-Digit Mobile *
                    <input
                      required
                      type="tel"
                      inputMode="numeric"
                      placeholder="9876543210"
                      maxLength={10}
                      value={callerPhone}
                      onChange={(e) => setCallerPhone(e.target.value.replace(/\D/g, ''))}
                    />
                  </label>
                </div>

                <div style={{ display: 'flex', gap: 14, fontSize: 12.5, fontWeight: 700 }}>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}>
                    <input type="radio" checked={callSource === 'call'} onChange={() => setCallSource('call')} /> Direct Call
                  </label>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}>
                    <input type="radio" checked={callSource === 'walk_in'} onChange={() => setCallSource('walk_in')} /> Walk-in
                  </label>
                </div>

                {/* Custom Merchant Duration Interval */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                  <span style={{ fontSize: 11.5, fontWeight: 700, color: '#334155' }}>
                    Duration Interval ({effectiveDuration} mins)
                  </span>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, alignItems: 'center' }}>
                    {[15, 20, 25, 30, 45, 60].map((m) => {
                      const activeChip = modalServiceIds.length === 0 && Number(modalDuration) === m;
                      return (
                        <button
                          key={m}
                          type="button"
                          onClick={() => {
                            setModalServiceIds([]);
                            setModalDuration(String(m));
                          }}
                          style={{
                            padding: '4px 9px',
                            borderRadius: 8,
                            fontSize: 11.5,
                            fontWeight: 700,
                            border: `1px solid ${activeChip ? '#059669' : '#cbd5e1'}`,
                            background: activeChip ? '#d1fae5' : '#fff',
                            color: activeChip ? '#065f46' : '#334155',
                            cursor: 'pointer',
                          }}
                        >
                          {m}m
                        </button>
                      );
                    })}
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      <input
                        type="number"
                        min="5"
                        max="360"
                        step="1"
                        disabled={modalServiceIds.length > 0}
                        value={modalServiceIds.length > 0 ? String(effectiveDuration) : modalDuration}
                        onChange={(e) => {
                          setModalServiceIds([]);
                          setModalDuration(e.target.value);
                        }}
                        style={{ width: 62 }}
                        aria-label="Custom booking duration in minutes"
                      />
                      <span style={{ fontSize: 11, color: '#64748b', fontWeight: 700 }}>min</span>
                    </div>
                  </div>
                </div>

                {/* Services */}
                <div style={{ maxHeight: 110, overflowY: 'auto', display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {services.filter((s) => s.active).map((srv) => {
                    const picked = modalServiceIds.includes(srv.id);
                    return (
                      <button
                        type="button"
                        key={srv.id}
                        onClick={() =>
                          setModalServiceIds((prev) => (picked ? prev.filter((x) => x !== srv.id) : [...prev, srv.id]))
                        }
                        style={{
                          padding: '5px 9px',
                          borderRadius: 8,
                          fontSize: 11.5,
                          fontWeight: 700,
                          border: `1px solid ${picked ? '#059669' : '#cbd5e1'}`,
                          background: picked ? '#d1fae5' : '#fff',
                          cursor: 'pointer',
                        }}
                      >
                        {srv.name} ({srv.durationMins}m)
                      </button>
                    );
                  })}
                </div>

                <input
                  placeholder="Optional note / service label (e.g. Beard + Haircut)"
                  value={quickLabel}
                  onChange={(e) => setQuickLabel(e.target.value)}
                />

                <button
                  type="submit"
                  className="button primary"
                  style={{ width: '100%', background: '#059669', borderColor: '#059669' }}
                  disabled={quickBookMutation.isPending}
                >
                  <Lock size={14} /> {quickBookMutation.isPending ? 'Locking Slot...' : `Book ${formatTime12(slotModalTime)} (${effectiveDuration}m)`}
                </button>
              </form>

              {/* Break — Tap to Block Strip */}
              {canBreakModalSlot && (
                <div style={{ padding: 12, borderRadius: 12, background: '#fef3c7', border: '1.5px solid #fbbf24' }}>
                  <div style={{ fontSize: 12, fontWeight: 800, color: '#92400e', marginBottom: 8, display: 'flex', alignItems: 'center', gap: 5 }}>
                    <Coffee size={14} /> Or Block This Time as a Break (No Customer Needed)
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <input
                      placeholder="Break reason (e.g. Tea Break)"
                      value={breakLabelInput}
                      onChange={(e) => setBreakLabelInput(e.target.value)}
                      style={{ flex: 1 }}
                    />
                    <button
                      type="button"
                      className="button secondary"
                      style={{ background: '#f59e0b', borderColor: '#d97706', color: '#fff', fontWeight: 800 }}
                      disabled={toggleBreakMutation.isPending}
                      onClick={() =>
                        toggleBreakMutation.mutate({
                          date,
                          time: slotModalTime,
                          action: 'block',
                          label: breakLabelInput.trim() || 'Break',
                        })
                      }
                    >
                      {toggleBreakMutation.isPending ? 'Blocking...' : 'Block Break'}
                    </button>
                  </div>
                </div>
              )}
            </section>
          </div>
        );
      })()}

      {/* Modal 2: Reschedule */}
      {reschedulingBooking && (
        <div className="ae-salon-sheet-backdrop" onClick={() => setReschedulingBooking(null)}>
          <section className="ae-salon-sheet" style={{ maxWidth: 400 }} onClick={(e) => e.stopPropagation()}>
            <div className="ae-salon-sheet-handle" />
            <h3 style={{ margin: '0 0 10px', fontSize: 16, fontWeight: 800 }}>
              Reschedule {reschedulingBooking.bookingNo}
            </h3>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <label style={{ fontSize: 12, fontWeight: 700 }}>
                New Date
                <input type="date" min={baseToday} value={newDate} onChange={(e) => setNewDate(e.target.value)} />
              </label>
              <label style={{ fontSize: 12, fontWeight: 700 }}>
                New Start Time
                <TimeInput required value={newStartTime} onChange={setNewStartTime} />
              </label>
              <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
                <button type="button" className="button secondary" style={{ flex: 1 }} onClick={() => setReschedulingBooking(null)}>Cancel</button>
                <button
                  type="button"
                  className="button primary"
                  style={{ flex: 1.5 }}
                  disabled={!newDate || !newStartTime || statusMutation.isPending}
                  onClick={() =>
                    statusMutation.mutate({
                      id: reschedulingBooking.id,
                      body: { action: 'reschedule', newDate, newStartTime },
                    })
                  }
                >
                  Move Slot
                </button>
              </div>
            </div>
          </section>
        </div>
      )}

      {/* Modal 4: Add / Edit Salon Service */}
      {serviceModalOpen && (
        <div className="ae-salon-sheet-backdrop" onClick={() => setServiceModalOpen(false)}>
          <section className="ae-salon-sheet" style={{ maxWidth: 420 }} onClick={(e) => e.stopPropagation()}>
            <div className="ae-salon-sheet-handle" />
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <h3 style={{ margin: 0, fontSize: 16.5, fontWeight: 850, display: 'flex', alignItems: 'center', gap: 8 }}>
                <Scissors size={17} style={{ color: '#059669' }} />
                {editingServiceId ? 'Edit Salon Service' : 'Add Salon Service'}
              </h3>
              <button
                type="button"
                className="icon-button"
                aria-label="Close service dialog"
                onClick={() => setServiceModalOpen(false)}
              >
                <X size={18} />
              </button>
            </div>
            <form onSubmit={submitServiceModal} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <label style={{ fontSize: 12.5, fontWeight: 700, display: 'flex', flexDirection: 'column', gap: 4 }}>
                Service Name
                <input
                  required
                  minLength={2}
                  maxLength={80}
                  placeholder="e.g. Haircut & Beard Styling"
                  value={serviceName}
                  onChange={(e) => setServiceName(e.target.value)}
                />
              </label>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <span style={{ fontSize: 12.5, fontWeight: 700 }}>Duration (Minutes)</span>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {[15, 20, 30, 45, 60, 90].map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setServiceDuration(String(m))}
                      style={{
                        padding: '5px 9px',
                        borderRadius: 8,
                        fontSize: 11.5,
                        fontWeight: 700,
                        border: `1px solid ${Number(serviceDuration) === m ? '#059669' : '#cbd5e1'}`,
                        background: Number(serviceDuration) === m ? '#d1fae5' : '#fff',
                        color: Number(serviceDuration) === m ? '#065f46' : '#334155',
                        cursor: 'pointer',
                      }}
                    >
                      {m}m
                    </button>
                  ))}
                </div>
                <input
                  type="number"
                  min={5}
                  max={360}
                  step={1}
                  value={serviceDuration}
                  onChange={(e) => setServiceDuration(e.target.value)}
                  placeholder="Minutes (e.g. 30)"
                />
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <span style={{ fontSize: 12.5, fontWeight: 700 }}>Stylists for This Service</span>
                <p>Select the named stylists who perform this service. An empty selection allows every configured stylist.</p>
                {stylistsText.split(',').map(n => n.trim()).filter(Boolean).map(name => <label key={name}><input type="checkbox" checked={serviceStylistNames.includes(name)} onChange={e => setServiceStylistNames(previous => e.target.checked ? [...previous, name] : previous.filter(n => n !== name))} />{name}</label>)}
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                  {[1, 2, 3, 4].map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setServiceChairs(String(c))}
                      style={{
                        padding: '5px 10px',
                        borderRadius: 8,
                        fontSize: 11.5,
                        fontWeight: 700,
                        border: `1px solid ${Number(serviceChairs) === c ? '#059669' : '#cbd5e1'}`,
                        background: Number(serviceChairs) === c ? '#d1fae5' : '#fff',
                        color: Number(serviceChairs) === c ? '#065f46' : '#334155',
                        cursor: 'pointer',
                      }}
                    >
                      {c} {c === 1 ? 'Stylist' : 'Stylists'}
                    </button>
                  ))}
                  <input
                    type="number"
                    min={1}
                    max={20}
                    step={1}
                    value={serviceChairs}
                    onChange={(e) => setServiceChairs(e.target.value)}
                    style={{ width: 72 }}
                    aria-label="Stylists for this service"
                  />
                </div>
              </div>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, fontWeight: 700, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={serviceActive}
                  onChange={(e) => setServiceActive(e.target.checked)}
                />
                Active (visible to customers when booking)
              </label>
              {serviceFormError && (
                <div role="alert" className="tag danger" style={{ padding: '8px 10px', borderRadius: 10 }}>
                  {serviceFormError}
                </div>
              )}
              <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
                <button
                  type="button"
                  className="button secondary"
                  style={{ flex: 1 }}
                  onClick={() => setServiceModalOpen(false)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="button primary"
                  style={{ flex: 1.5 }}
                  disabled={saveSettingsMutation.isPending}
                >
                  {saveSettingsMutation.isPending ? 'Saving...' : editingServiceId ? 'Save Changes' : 'Add Service'}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
    </div>
  );
}
