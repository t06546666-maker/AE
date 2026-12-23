const crypto = require('node:crypto');

const CODE_CHARS = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

const eligibleSalonCategory = (name) =>
  /\b(saloo?n|beauty|parlou?r|barber|spa|grooming)\b/i.test(String(name || ''));

const DEFAULT_SERVICES = [
  { id: 'srv-haircut', name: 'Haircut & Styling', durationMins: 30, chairs: 2, price: 0, active: true },
  { id: 'srv-beard', name: 'Beard Trim & Shave', durationMins: 15, chairs: 2, price: 0, active: true },
  { id: 'srv-facial', name: 'Facial / Clean-up', durationMins: 45, chairs: 1, price: 0, active: true },
  { id: 'srv-spa', name: 'Hair Spa & Massage', durationMins: 60, chairs: 1, price: 0, active: true },
];

const DEFAULT_SETTINGS = {
  services: DEFAULT_SERVICES,
  slotStepMins: 30,
  capacity: 2,
  breakStart: '13:00',
  breakEnd: '14:00',
  offDays: [],
  advanceDays: 14,
  autoConfirm: false,
  stylists: [],
};

function randomCode(prefix = 'BK-', len = 6) {
  const bytes = crypto.randomBytes(len);
  let out = prefix;
  for (let i = 0; i < len; i++) {
    out += CODE_CHARS[bytes[i] % CODE_CHARS.length];
  }
  return out;
}

function toMinutes(hhmm) {
  const m = /^(\d{2}):(\d{2})$/.exec(String(hhmm || '').slice(0, 5));
  if (!m) return null;
  const h = Number(m[1]), min = Number(m[2]);
  if (h < 0 || h > 23 || min < 0 || min > 59) return null;
  return h * 60 + min;
}

function fromMinutes(total) {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(total)));
  const h = String(Math.floor(clamped / 60)).padStart(2, '0');
  const m = String(clamped % 60).padStart(2, '0');
  return `${h}:${m}`;
}

function formatSlotLabel(hhmm) {
  const mins = toMinutes(hhmm);
  if (mins === null) return hhmm;
  const h24 = Math.floor(mins / 60);
  const m = String(mins % 60).padStart(2, '0');
  const suffix = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 || 12;
  return `${h12}:${m} ${suffix}`;
}

function todayIST(now = new Date()) {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return fmt.format(now);
}

function nowMinutesIST(now = new Date()) {
  const timeStr = now.toLocaleTimeString('en-GB', { timeZone: 'Asia/Kolkata', hour12: false });
  return toMinutes(timeStr.slice(0, 5)) ?? 0;
}

function dayOfWeek(dateStr) {
  return new Date(`${dateStr}T12:00:00Z`).getUTCDay();
}

function addDaysIST(dateStr, days) {
  const d = new Date(`${dateStr}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function isValidDateStr(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ''))) return false;
  const parsed = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(parsed) && new Date(parsed).toISOString().slice(0, 10) === value;
}

function slotTimestampMs(dateStr, hhmm) {
  // Construct Asia/Kolkata (+05:30) epoch timestamp deterministically
  return Date.parse(`${dateStr}T${hhmm}:00+05:30`);
}

function sanitizeSettings(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const step = Number(src.slotStepMins);
  const slotStepMins = Number.isInteger(step) && step >= 5 && step <= 180 ? step : DEFAULT_SETTINGS.slotStepMins;
  const cap = Number(src.capacity);
  const capacity = Number.isInteger(cap) && cap >= 1 && cap <= 20 ? cap : DEFAULT_SETTINGS.capacity;
  const adv = Number(src.advanceDays);
  const advanceDays = Number.isInteger(adv) && adv >= 1 && adv <= 30 ? adv : DEFAULT_SETTINGS.advanceDays;

  const offDays = Array.isArray(src.offDays)
    ? [...new Set(src.offDays.map(Number).filter(n => Number.isInteger(n) && n >= 0 && n <= 6))]
    : [];

  const breakStart = toMinutes(src.breakStart) !== null ? String(src.breakStart).slice(0, 5) : '';
  const breakEnd = toMinutes(src.breakEnd) !== null ? String(src.breakEnd).slice(0, 5) : '';
  const validBreak = breakStart && breakEnd && toMinutes(breakEnd) > toMinutes(breakStart);

  const rawServices = Array.isArray(src.services) && src.services.length ? src.services : DEFAULT_SETTINGS.services;
  const services = rawServices
    .slice(0, 50)
    .map((s, idx) => {
      const name = String(s?.name || '').trim().slice(0, 80);
      const duration = Number(s?.durationMins);
      const chairsNum = Number(s?.chairs);
      const price = Number(s?.price);
      return {
        id: String(s?.id || `srv-${idx + 1}`).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40) || `srv-${idx + 1}`,
        name: name || `Service ${idx + 1}`,
        durationMins: Number.isInteger(duration) && duration >= 5 && duration <= 360 ? duration : 30,
        chairs: Number.isInteger(chairsNum) && chairsNum >= 1 && chairsNum <= 20 ? chairsNum : capacity,
        price: Number.isFinite(price) && price >= 0 && price <= 100000 ? Math.round(price) : 0,
        active: s?.active !== false,
        stylistNames: Array.isArray(s?.stylistNames) ? [...new Set(s.stylistNames.map(n => String(n).trim().slice(0, 50)).filter(Boolean))] : [],
      };
    });

  const stylists = Array.isArray(src.stylists)
    ? src.stylists.map(s => String(s || '').trim().slice(0, 50)).filter(Boolean).slice(0, 20)
    : [];

  return {
    services,
    slotStepMins,
    capacity,
    breakStart: validBreak ? breakStart : '',
    breakEnd: validBreak ? breakEnd : '',
    offDays,
    advanceDays,
    autoConfirm: src.autoConfirm !== false,
    stylists,
    updatedAt: src.updatedAt || null,
  };
}

function getMerchantHours(shop) {
  const openMin = toMinutes(shop?.opening_time) ?? toMinutes('09:00');
  const closeRaw = toMinutes(shop?.closing_time) ?? toMinutes('21:00');
  const closeMin = closeRaw > openMin ? closeRaw : toMinutes('21:00');
  return {
    openMin,
    closeMin,
    open: fromMinutes(openMin),
    close: fromMinutes(closeMin),
  };
}

function coveredSlotKeys(startMin, durationMins, stepMins) {
  const count = Math.max(1, Math.ceil(durationMins / stepMins));
  const keys = [];
  for (let i = 0; i < count; i++) {
    keys.push(fromMinutes(startMin + i * stepMins));
  }
  return keys;
}

function isBreakRangeOverlap(startMin, endMin, settings) {
  if (!settings.breakStart || !settings.breakEnd) return false;
  const bStart = toMinutes(settings.breakStart);
  const bEnd = toMinutes(settings.breakEnd);
  if (bStart === null || bEnd === null) return false;
  return startMin < bEnd && endMin > bStart;
}

function serviceChairCapacity(service, settings) {
  const c = Number(service?.chairs);
  return Number.isInteger(c) && c >= 1 && c <= 20 ? c : Number(settings?.capacity || 2);
}

function bookingEntriesFromDocs(docs = []) {
  const map = {};
  for (const b of docs) {
    if (!b || !['pending', 'confirmed'].includes(b.status)) continue;
    const startMin = toMinutes(b.startTime);
    const endMin = toMinutes(b.endTime) ?? (startMin !== null ? startMin + Number(b.totalDurationMins || 30) : null);
    if (startMin === null || endMin === null) continue;
    map[b.id] = {
      startMin,
      endMin,
      serviceIds: Array.isArray(b.services) ? b.services.map((s) => String(s.id || '')) : [],
      stylistName: b.stylistName || b.stylistPreference || '',
    };
  }
  return map;
}

function countOverlappingForService({ activeBookings, startMin, endMin, serviceId }) {
  let count = 0;
  for (const entry of Object.values(activeBookings || {})) {
    if (!entry) continue;
    const bStart = Number(entry.startMin);
    const bEnd = Number(entry.endMin);
    if (!Number.isFinite(bStart) || !Number.isFinite(bEnd)) continue;
    if (!(bStart < endMin && bEnd > startMin)) continue;
    const sids = Array.isArray(entry.serviceIds) ? entry.serviceIds : [];
    if (!serviceId || sids.length === 0 || sids.includes('custom') || sids.includes(serviceId)) {
      count += 1;
    }
  }
  return count;
}

function availableStylists(settings, services, bookings, startMin, endMin, preferred = '') {
  const names = settings.stylists.filter(name => services.every(s => !s.stylistNames?.length || s.stylistNames.includes(name)));
  return names.filter(name => (!preferred || name === preferred) && !Object.values(bookings || {}).some(b => {
    if (!(Number(b.startMin) < endMin && Number(b.endMin) > startMin)) return false;
    // Legacy reservations without an assigned person cannot safely share a named stylist.
    return !b.stylistName || b.stylistName === name;
  }));
}

function buildDaySlots({
  date,
  settings,
  hours,
  usageMap = {},
  blockedBreaks = {},
  activeBookings = null,
  selectedServices = [],
  preferredStylist = '',
  durationMins = settings.slotStepMins,
  alignToDuration = false,
  now = new Date(),
}) {
  const today = todayIST(now);
  const nowMin = nowMinutesIST(now);
  const isToday = date === today;
  const isOffDay = settings.offDays.includes(dayOfWeek(date));

  const slots = [];
  if (isOffDay) {
    return { isOffDay: true, slots };
  }

  const effectiveStep = alignToDuration ? Math.max(10, Math.min(360, Number(durationMins) || settings.slotStepMins)) : settings.slotStepMins;
  const checkSpan = Math.max(alignToDuration ? effectiveStep : settings.slotStepMins, Number(durationMins) || settings.slotStepMins);
  const serviceCap = selectedServices.length
    ? Math.min(...selectedServices.map((s) => serviceChairCapacity(s, settings)))
    : settings.capacity;

  const schedBreakStart = settings.breakStart ? toMinutes(settings.breakStart) : null;
  const schedBreakEnd = settings.breakEnd ? toMinutes(settings.breakEnd) : null;

  let t = hours.openMin;
  while (t + (alignToDuration ? checkSpan : settings.slotStepMins) <= hours.closeMin) {
    const time = fromMinutes(t);
    const endCheckMin = t + checkSpan;
    const customBreakLabel = blockedBreaks[time] || '';
    const isBreak = Boolean(customBreakLabel) || isBreakRangeOverlap(t, t + (alignToDuration ? checkSpan : settings.slotStepMins), settings);
    const covered = coveredSlotKeys(t, durationMins, settings.slotStepMins);
    const spansCustomBreak = covered.some((k) => {
      if (blockedBreaks[k]) return true;
      const km = toMinutes(k);
      return km !== null && km >= t && km < endCheckMin && Boolean(blockedBreaks[k]);
    }) || Object.keys(blockedBreaks).some((bk) => {
      const bm = toMinutes(bk);
      return bm !== null && bm >= t && bm < endCheckMin;
    });
    const spansBreak = spansCustomBreak || isBreakRangeOverlap(t, endCheckMin, settings);

    if (alignToDuration && schedBreakStart !== null && schedBreakEnd !== null && t < schedBreakEnd && endCheckMin > schedBreakStart && !spansCustomBreak) {
      t = Math.max(t + effectiveStep, schedBreakEnd);
      continue;
    }

    const exceedsClose = endCheckMin > hours.closeMin;
    const isPast = (date < today) || (isToday && t <= nowMin);

    let bookedAtStart = Number(usageMap[time] || 0);
    let remainingForDuration = 0;

    if (activeBookings && selectedServices.length > 0) {
      let minRemaining = Infinity;
      let maxBooked = 0;
      for (const srv of selectedServices) {
        const cap = serviceChairCapacity(srv, settings);
        const used = countOverlappingForService({
          activeBookings,
          startMin: t,
          endMin: endCheckMin,
          serviceId: srv.id,
        });
        if (used > maxBooked) maxBooked = used;
        minRemaining = Math.min(minRemaining, Math.max(0, cap - used));
      }
      bookedAtStart = maxBooked;
      remainingForDuration = Number.isFinite(minRemaining) ? minRemaining : 0;
    } else {
      let maxBookedInSpan = 0;
      for (const k of covered) {
        const cnt = Number(usageMap[k] || 0);
        if (cnt > maxBookedInSpan) maxBookedInSpan = cnt;
      }
      remainingForDuration = Math.max(0, settings.capacity - maxBookedInSpan);
    }

    if (settings.stylists.length) {
      remainingForDuration = availableStylists(settings, selectedServices, activeBookings, t, endCheckMin, preferredStylist).length;
    }
    const remainingAtStart = settings.stylists.length ? remainingForDuration : Math.max(0, serviceCap - bookedAtStart);
    const endTimeStr = fromMinutes(endCheckMin);
    const isAvailable = !isBreak && !spansBreak && !exceedsClose && !isPast && remainingForDuration > 0;

    slots.push({
      time,
      endTime: endTimeStr,
      label: formatSlotLabel(time),
      endLabel: formatSlotLabel(endTimeStr),
      bookedCount: bookedAtStart,
      capacity: serviceCap,
      remaining: remainingAtStart,
      remainingForDuration,
      isBreak,
      isManualBreak: Boolean(customBreakLabel),
      breakLabel: customBreakLabel || (isBreak ? 'Scheduled Break' : ''),
      isPast,
      exceedsClose,
      isAvailable,
    });

    t += effectiveStep;
  }
  return { isOffDay: false, slots };
}

function validateBookingWindow({ date, startTime, durationMins, settings, hours, allowPast = false, now = new Date() }) {
  if (!isValidDateStr(date)) throw Object.assign(Error('Select a valid date.'), { status: 400 });
  const today = todayIST(now);
  const maxDate = addDaysIST(today, settings.advanceDays);
  if (!allowPast && date < today) throw Object.assign(Error('Cannot book a past date.'), { status: 400 });
  if (date > maxDate && !allowPast) {
    throw Object.assign(Error(`Bookings are open up to ${settings.advanceDays} days in advance.`), { status: 400 });
  }
  if (settings.offDays.includes(dayOfWeek(date))) {
    throw Object.assign(Error('This salon is closed on the selected day.'), { status: 400 });
  }

  const startMin = toMinutes(startTime);
  if (startMin === null) throw Object.assign(Error('Select a valid time slot.'), { status: 400 });
  const endMin = startMin + durationMins;

  if (startMin < hours.openMin || endMin > hours.closeMin) {
    throw Object.assign(Error(`Slot must finish within salon hours (${formatSlotLabel(hours.open)} - ${formatSlotLabel(hours.close)}).`), { status: 400 });
  }
  if (isBreakRangeOverlap(startMin, endMin, settings)) {
    throw Object.assign(Error(`Selected time overlaps with salon break (${formatSlotLabel(settings.breakStart)} - ${formatSlotLabel(settings.breakEnd)}).`), { status: 400 });
  }
  if (!allowPast && date === today && startMin <= nowMinutesIST(now)) {
    throw Object.assign(Error('Please choose an upcoming time slot.'), { status: 400 });
  }

  return {
    startMin,
    endMin,
    endTime: fromMinutes(endMin),
    covered: coveredSlotKeys(startMin, durationMins, settings.slotStepMins),
  };
}

function registerSalonBookings(app, { auth, customerAuth, merchantRole, database, supabase, pushCustomer, pushMerchant, sendWhatsApp, onboard, getNow, background, subscriptionAccess = async () => {} }) {
  const nowFn = getNow || (() => new Date());
  const notifications = require('./salon-notification-delivery.cjs').createSalonNotificationDelivery({ database, background, now: nowFn });

  async function sendBookingUtilityWhatsApp(shop, booking, event = 'confirmation') {
    if (!sendWhatsApp || !booking?.customerPhone) return false;
    const rawDigits = String(booking.customerPhone).replace(/\D/g, '');
    const national = rawDigits.length >= 10 ? rawDigits.slice(-10) : '';
    if (!/^[6-9]\d{9}$/.test(national)) return false;
    const recipient = `91${national}`;
    const dateFormatted = String(booking.date || '').split('-').reverse().join('-');
    const timeFormatted = formatSlotLabel(booking.startTime);
    const servicesLabel = (booking.services || []).map((s) => s.name).join(', ') || 'Salon Appointment';
    const values = [
      String(booking.customerName || 'Customer').trim(),
      String(shop?.name || booking.merchantName || 'AE Salon').trim(),
      dateFormatted,
      timeFormatted,
      servicesLabel,
      String(booking.bookingNo || '').trim(),
    ];
    if (event === 'rejected') values.push(booking.cancelReason || 'The salon is unavailable at the selected time.');
    const params = values.map((text) => ({ type: 'text', text: text.slice(0, 150).replace(/[\r\n\t]+/g, ' ') || '-' }));
    try {
      const delivery = await notifications.run(booking, event, 'customer_whatsapp', () => sendWhatsApp({
        event,
        customerId: booking.customerId || null,
        merchantId: shop?.id || booking.merchantId,
        recipient,
        components: [{ type: 'body', parameters: params }],
      }));
      return delivery?.sent === true;
    } catch {
      return false;
    }
  }

  const wrap = fn => async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      await fn(req, res);
    } catch (e) {
      res.status(e.status || 503).json({ error: e.message || 'Salon booking service unavailable.' });
    }
  };

  async function fetchMerchant(merchantId) {
    await subscriptionAccess(merchantId, '/api/merchant/salon');
    if (!/^[0-9a-f-]{36}$/i.test(String(merchantId || ''))) {
      throw Object.assign(Error('Invalid salon shop ID.'), { status: 400 });
    }
    const result = await supabase
      .from('active_merchants')
      .select('id, name, address, phone, opening_time, closing_time, earn_points_per_100, merchant_categories(name)')
      .eq('id', merchantId)
      .maybeSingle();
    if (result.error) throw new Error('Salon information is unavailable.');
    return result.data;
  }

  async function getSettingsDoc(db, merchantId) {
    const snap = await db.collection('ae_salon_settings').doc(merchantId).get();
    return sanitizeSettings(snap.exists ? snap.data() : null);
  }

  async function createLockedBooking({ db, shop, settings, hours, bookingPayload, allowPast = false }) {
    const { startMin, endMin, endTime, covered } = validateBookingWindow({
      date: bookingPayload.date,
      startTime: bookingPayload.startTime,
      durationMins: bookingPayload.totalDurationMins,
      settings,
      hours,
      allowPast,
      now: nowFn(),
    });
    const date = bookingPayload.date;
    const startTime = bookingPayload.startTime;

    const usageRef = db.collection('ae_salon_slot_usage').doc(`${shop.id}_${bookingPayload.date}`);
    const bookingId = crypto.randomUUID();
    const bookingNo = randomCode('BK-', 6);
    const nowIso = nowFn().toISOString();

    const record = {
      id: bookingId,
      bookingNo,
      merchantId: shop.id,
      merchantName: shop.name,
      merchantAddress: shop.address || '',
      merchantPhone: shop.phone || '',
      customerId: bookingPayload.customerId || null,
      customerCode: bookingPayload.customerCode || null,
      customerName: bookingPayload.customerName,
      customerPhone: bookingPayload.customerPhone || '',
      source: bookingPayload.source || 'app',
      services: bookingPayload.services,
      totalDurationMins: bookingPayload.totalDurationMins,
      estimatedPrice: bookingPayload.estimatedPrice,
      date: bookingPayload.date,
      startTime: bookingPayload.startTime,
      endTime,
      coveredSlots: covered,
      stylistPreference: bookingPayload.stylistPreference || '',
      notes: bookingPayload.notes || '',
      status: bookingPayload.status,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const bookingRef = db.collection('ae_salon_bookings').doc(bookingId);
    const chosenServiceIds = (bookingPayload.services || []).map((s) => String(s.id || '')).filter(Boolean);

    await db.runTransaction(async tx => {
      const usageSnap = await tx.get(usageRef);
      const usageData = usageSnap.exists ? usageSnap.data() : {};
      const usage = { ...(usageData.slots || {}) };
      const activeBookings = { ...(usageData.bookings || {}) };
      const blockedBreaks = usageData.blockedBreaks || {};
      if (settings.stylists.length) {
        const selected = availableStylists(settings, bookingPayload.services || [], activeBookings, startMin, endMin, bookingPayload.stylistPreference || '')[0];
        if (!selected) throw Object.assign(Error('The selected stylist is unavailable for these services and time. Choose another stylist or time.'), { status: 409 });
        record.stylistName = selected;
        record.stylistPreference = selected;
      }
      for (const slotKey of covered) {
        if (blockedBreaks[slotKey]) {
          throw Object.assign(
            Error(`Slot ${formatSlotLabel(slotKey)} is blocked for a break (${blockedBreaks[slotKey]}).`),
            { status: 400 }
          );
        }
      }
      for (const bk of Object.keys(blockedBreaks)) {
        const bm = toMinutes(bk);
        if (bm !== null && bm >= startMin && bm < endMin) {
          throw Object.assign(
            Error(`Slot ${formatSlotLabel(bk)} is blocked for a break (${blockedBreaks[bk]}).`),
            { status: 400 }
          );
        }
      }

      const catalogServices = (bookingPayload.services || []).filter((s) => s.id && s.id !== 'custom');
      if (Object.keys(activeBookings).length > 0 && catalogServices.length > 0) {
        for (const srv of catalogServices) {
          const cap = serviceChairCapacity(srv, settings);
          const cur = countOverlappingForService({ activeBookings, startMin, endMin, serviceId: srv.id });
          if (cur + 1 > cap) {
            throw Object.assign(
              Error(`${srv.name} is full from ${formatSlotLabel(startTime)} to ${formatSlotLabel(endTime)} (${cur}/${cap} chairs). Choose another time.`),
              { status: 409 }
            );
          }
        }
      } else {
        for (const slotKey of covered) {
          const maxCap = catalogServices.length
            ? Math.min(...catalogServices.map((s) => serviceChairCapacity(s, settings)))
            : settings.capacity;
          const current = Number(usage[slotKey] || 0);
          if (current + 1 > maxCap) {
            throw Object.assign(
              Error(`Slot ${formatSlotLabel(slotKey)} is already full (${current}/${maxCap}). Choose another open slot.`),
              { status: 409 }
            );
          }
        }
      }

      for (const slotKey of covered) {
        usage[slotKey] = Number(usage[slotKey] || 0) + 1;
      }
      activeBookings[bookingId] = {
        startMin,
        endMin,
        serviceIds: chosenServiceIds,
        stylistName: record.stylistName || '',
      };
      tx.set(usageRef, { merchantId: shop.id, date: bookingPayload.date, slots: usage, bookings: activeBookings, updatedAt: nowIso }, { merge: true });
      tx.set(bookingRef, record);
    });

    return record;
  }

  // ==================== CUSTOMER ROUTES ====================

  app.get('/api/customer/salons/:merchantId/availability', customerAuth, wrap(async (req, res) => {
    const shop = await fetchMerchant(req.params.merchantId);
    if (!shop || !eligibleSalonCategory(shop.merchant_categories?.name)) {
      return res.status(403).json({ error: 'Appointment booking is only available for salon category shops.' });
    }
    const db = await database();
    const settings = await getSettingsDoc(db, shop.id);
    const hours = getMerchantHours(shop);
    const currentNow = nowFn();
    const date = isValidDateStr(req.query.date) ? String(req.query.date) : todayIST(currentNow);
    const reqServiceIds = String(req.query.serviceIds || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const activeServices = settings.services.filter((s) => s.active);
    const selectedServices = reqServiceIds.length
      ? activeServices.filter((s) => reqServiceIds.includes(s.id))
      : [];
    const durationMins = selectedServices.length
      ? selectedServices.reduce((sum, s) => sum + Number(s.durationMins || 30), 0)
      : Math.max(
          5,
          Math.min(360, Number(req.query.durationMins) || settings.slotStepMins)
        );

    const [usageSnap, bookingsSnap] = await Promise.all([
      db.collection('ae_salon_slot_usage').doc(`${shop.id}_${date}`).get(),
      db.collection('ae_salon_bookings').where('merchantId', '==', shop.id).where('date', '==', date).limit(200).get(),
    ]);
    const usageData = usageSnap.exists ? usageSnap.data() : {};
    const usageMap = usageData.slots || {};
    const blockedBreaks = usageData.blockedBreaks || {};
    const dayBookingDocs = bookingsSnap.docs.map((d) => d.data());
    const activeBookings = dayBookingDocs.length ? bookingEntriesFromDocs(dayBookingDocs) : (usageData.bookings || null);
    const day = buildDaySlots({
      date,
      settings,
      hours,
      usageMap,
      blockedBreaks,
      activeBookings,
      selectedServices,
      preferredStylist: String(req.query.stylistPreference || '').trim(),
      durationMins,
      alignToDuration: selectedServices.length > 0,
      now: currentNow,
    });

    res.json({
      merchant: {
        id: shop.id,
        name: shop.name,
        phone: shop.phone || '',
        address: shop.address || '',
        hours: { open: hours.open, close: hours.close },
      },
      date,
      durationMins,
      settings: {
        services: settings.services.filter(s => s.active),
        slotStepMins: settings.slotStepMins,
        capacity: settings.capacity,
        breakStart: settings.breakStart,
        breakEnd: settings.breakEnd,
        offDays: settings.offDays,
        advanceDays: settings.advanceDays,
        autoConfirm: settings.autoConfirm,
        stylists: settings.stylists,
      },
      isOffDay: day.isOffDay,
      slots: day.slots,
    });
  }));

  app.post('/api/customer/salon-bookings', customerAuth, wrap(async (req, res) => {
    const body = req.body || {};
    const shop = await fetchMerchant(body.merchantId);
    if (!shop || !eligibleSalonCategory(shop.merchant_categories?.name)) {
      return res.status(403).json({ error: 'Appointment booking is only available for salon category shops.' });
    }
    const db = await database();
    const settings = await getSettingsDoc(db, shop.id);
    const hours = getMerchantHours(shop);

    const activeServices = settings.services.filter(s => s.active);
    const requestedIds = Array.isArray(body.serviceIds) ? body.serviceIds.map(String) : [];
    const chosenServices = activeServices.filter(s => requestedIds.includes(s.id));
    if (!chosenServices.length) {
      return res.status(400).json({ error: 'Please select at least one salon service.' });
    }

    const totalDurationMins = chosenServices.reduce((sum, s) => sum + Number(s.durationMins || 30), 0);
    const estimatedPrice = chosenServices.reduce((sum, s) => sum + Number(s.price || 0), 0);
    const startTime = String(body.startTime || '').slice(0, 5);
    const date = String(body.date || '');

    const booking = await createLockedBooking({
      db,
      shop,
      settings,
      hours,
      bookingPayload: {
        customerId: req.customer.id,
        customerCode: req.customer.customer_code || null,
        customerName: req.customer.name || 'AE Customer',
        customerPhone: req.customer.phone || '',
        source: 'app',
        services: chosenServices.map(s => ({ id: s.id, name: s.name, durationMins: s.durationMins, chairs: serviceChairCapacity(s, settings), price: s.price })),
        totalDurationMins,
        estimatedPrice,
        date,
        startTime,
        stylistPreference: String(body.stylistPreference || '').trim().slice(0, 60),
        notes: String(body.notes || '').trim().slice(0, 200),
        status: settings.autoConfirm ? 'confirmed' : 'pending',
      },
    });

    if (pushMerchant) {
      const srvNames = chosenServices.map(s => s.name).join(', ');
      notifications.queue(() => notifications.run(booking, 'created', 'merchant_push', () => pushMerchant(
        shop.id,
        settings.autoConfirm ? 'New Salon Booking ✓' : 'New Salon Booking Request',
        `Someone booked your salon (${srvNames}) for ${date} at ${formatSlotLabel(startTime)}. Check your Slot Board.`,
        { url: `/salon-bookings?date=${encodeURIComponent(date)}`, type: 'salon_booking', bookingId: booking.id }
      )));
    }

    if (booking.status === 'confirmed') {
      notifications.queue(() => sendBookingUtilityWhatsApp(shop, booking));
    }

    res.status(201).json({ success: true, booking });
  }));

  app.get('/api/customer/salon-bookings', customerAuth, wrap(async (req, res) => {
    const db = await database();
    const snap = await db.collection('ae_salon_bookings')
      .where('customerId', '==', req.customer.id)
      .limit(100)
      .get();

    const bookings = snap.docs
      .map(d => d.data())
      .sort((a, b) => `${b.date} ${b.startTime}`.localeCompare(`${a.date} ${a.startTime}`));

    res.json({ bookings });
  }));

  app.post('/api/customer/salon-bookings/:id/cancel', customerAuth, wrap(async (req, res) => {
    const bookingId = String(req.params.id || '').trim();
    const db = await database();
    const bookingRef = db.collection('ae_salon_bookings').doc(bookingId);
    const currentNow = nowFn();

    const cancelled = await db.runTransaction(async tx => {
      const snap = await tx.get(bookingRef);
      if (!snap.exists) throw Object.assign(Error('Booking not found.'), { status: 404 });
      const b = snap.data();
      if (b.customerId !== req.customer.id) throw Object.assign(Error('Access denied.'), { status: 403 });
      if (!['pending', 'confirmed'].includes(b.status)) {
        throw Object.assign(Error('Only active appointments can be cancelled.'), { status: 400 });
      }
      const startEpoch = slotTimestampMs(b.date, b.startTime);
      if (Number.isFinite(startEpoch) && startEpoch - currentNow.getTime() < 30 * 60 * 1000) {
        throw Object.assign(Error('Appointments can only be cancelled at least 30 minutes before the slot time. Please call the salon directly.'), { status: 400 });
      }

      const usageRef = db.collection('ae_salon_slot_usage').doc(`${b.merchantId}_${b.date}`);
      const usageSnap = await tx.get(usageRef);
      const usageData = usageSnap.exists ? usageSnap.data() : {};
      const usage = { ...(usageData.slots || {}) };
      const activeBookings = { ...(usageData.bookings || {}) };
      delete activeBookings[b.id];
      for (const slotKey of (b.coveredSlots || [b.startTime])) {
        usage[slotKey] = Math.max(0, Number(usage[slotKey] || 0) - 1);
      }
      const nowIso = currentNow.toISOString();
      tx.set(usageRef, { slots: usage, bookings: activeBookings, updatedAt: nowIso }, { merge: true });
      tx.update(bookingRef, { status: 'cancelled', cancelledBy: 'customer', updatedAt: nowIso });
      return { ...b, status: 'cancelled' };
    });

    if (pushMerchant) {
      notifications.queue(() => notifications.run(cancelled, 'customer_cancelled', 'merchant_push', () => pushMerchant(
        cancelled.merchantId,
        `Booking Cancelled (${cancelled.bookingNo})`,
        `${cancelled.customerName} cancelled ${cancelled.date} at ${formatSlotLabel(cancelled.startTime)}. The slot is now open again.`,
        { url: `/salon-bookings?date=${encodeURIComponent(cancelled.date)}`, type: 'salon_booking_cancelled', bookingId }
      )));
    }

    res.json({ success: true, booking: cancelled });
  }));

  // ==================== MERCHANT ROUTES ====================

  async function requireSalonMerchant(req) {
    const shop = await fetchMerchant(req.auth.profile.merchant_id);
    if (!shop || !eligibleSalonCategory(shop.merchant_categories?.name)) {
      return null;
    }
    return shop;
  }

  app.get('/api/merchant/salon/config', auth, merchantRole, wrap(async (req, res) => {
    const shop = await requireSalonMerchant(req);
    if (!shop) return res.json({ eligible: false });
    const db = await database();
    const settings = await getSettingsDoc(db, shop.id);
    const hours = getMerchantHours(shop);
    res.json({
      eligible: true,
      shopName: shop.name,
      fixedEarnPoints: shop.earn_points_per_100 || 10,
      hours: { open: hours.open, close: hours.close },
      settings,
    });
  }));

  app.put('/api/merchant/salon/settings', auth, merchantRole, wrap(async (req, res) => {
    const shop = await requireSalonMerchant(req);
    if (!shop) return res.status(403).json({ error: 'Salon category access required.' });
    const db = await database();
    const nextSettings = sanitizeSettings({ ...(req.body || {}), updatedAt: nowFn().toISOString() });
    await db.collection('ae_salon_settings').doc(shop.id).set(nextSettings);
    res.json({ success: true, settings: nextSettings });
  }));

  // Live Visual Slot Grid for Direct Call / Walk-in Management
  app.get('/api/merchant/salon/slots', auth, merchantRole, wrap(async (req, res) => {
    const shop = await requireSalonMerchant(req);
    if (!shop) return res.status(403).json({ error: 'Salon category access required.' });
    const db = await database();
    const settings = await getSettingsDoc(db, shop.id);
    const hours = getMerchantHours(shop);
    const currentNow = nowFn();
    const date = isValidDateStr(req.query.date) ? String(req.query.date) : todayIST(currentNow);

    const [usageSnap, bookingsSnap] = await Promise.all([
      db.collection('ae_salon_slot_usage').doc(`${shop.id}_${date}`).get(),
      db.collection('ae_salon_bookings').where('merchantId', '==', shop.id).where('date', '==', date).limit(200).get(),
    ]);

    const usageData = usageSnap.exists ? usageSnap.data() : {};
    const usageMap = usageData.slots || {};
    const blockedBreaks = usageData.blockedBreaks || {};
    const dayBookings = bookingsSnap.docs
      .map(d => d.data())
      .sort((a, b) => a.startTime.localeCompare(b.startTime));

    const activeHolding = dayBookings.filter(b => ['pending', 'confirmed'].includes(b.status));
    const day = buildDaySlots({ date, settings, hours, usageMap, blockedBreaks, durationMins: settings.slotStepMins, now: currentNow });

    const enrichedSlots = day.slots.map(slot => {
      const occupants = activeHolding.filter(b => (b.coveredSlots || [b.startTime]).includes(slot.time));
      return {
        ...slot,
        occupants: occupants.map(b => ({
          id: b.id,
          bookingNo: b.bookingNo,
          customerName: b.customerName,
          customerPhone: b.customerPhone || '',
          source: b.source,
          status: b.status,
          servicesLabel: (b.services || []).map(s => s.name).join(', ') || 'Booked',
        })),
      };
    });

    res.json({
      date,
      hours: { open: hours.open, close: hours.close },
      isOffDay: day.isOffDay,
      settings,
      slots: enrichedSlots,
      bookings: dayBookings,
    });
  }));

  app.get('/api/merchant/salon/bookings', auth, merchantRole, wrap(async (req, res) => {
    const shop = await requireSalonMerchant(req);
    if (!shop) return res.status(403).json({ error: 'Salon category access required.' });
    const db = await database();
    const snap = await db.collection('ae_salon_bookings')
      .where('merchantId', '==', shop.id)
      .limit(300)
      .get();
    const bookings = snap.docs
      .map(d => d.data())
      .sort((a, b) => `${b.date} ${b.startTime}`.localeCompare(`${a.date} ${a.startTime}`));
    res.json({ bookings });
  }));

  // Merchant Toggle Break on Individual Slot (Tap to Block Break / Unblock Break)
  app.post('/api/merchant/salon/breaks/toggle', auth, merchantRole, wrap(async (req, res) => {
    const shop = await requireSalonMerchant(req);
    if (!shop) return res.status(403).json({ error: 'Salon category access required.' });
    const body = req.body || {};
    const date = String(body.date || todayIST(nowFn()));
    const time = String(body.time || '').slice(0, 5);
    const action = String(body.action || 'block').toLowerCase();
    const label = String(body.label || '').trim().slice(0, 60) || 'Break';
    if (!isValidDateStr(date) || toMinutes(time) === null) {
      return res.status(400).json({ error: 'Select a valid date and time slot.' });
    }

    const db = await database();
    const usageRef = db.collection('ae_salon_slot_usage').doc(`${shop.id}_${date}`);
    const nowIso = nowFn().toISOString();

    await db.runTransaction(async tx => {
      const snap = await tx.get(usageRef);
      const data = snap.exists ? snap.data() : {};
      const slots = { ...(data.slots || {}) };
      const blockedBreaks = { ...(data.blockedBreaks || {}) };

      if (action === 'unblock') {
        delete blockedBreaks[time];
      } else {
        if (Number(slots[time] || 0) > 0) {
          throw Object.assign(Error('Cannot mark break: existing appointment is already booked in this slot.'), { status: 409 });
        }
        blockedBreaks[time] = label;
      }
      tx.set(usageRef, { merchantId: shop.id, date, slots, blockedBreaks, updatedAt: nowIso }, { merge: true });
    });

    res.json({ success: true, date, time, action });
  }));

  // Merchant Direct Call / Walk-in Booking (Requires Customer Name & Proper 10-digit Mobile)
  app.post('/api/merchant/salon/bookings', auth, merchantRole, wrap(async (req, res) => {
    const shop = await requireSalonMerchant(req);
    if (!shop) return res.status(403).json({ error: 'Salon category access required.' });
    const body = req.body || {};
    const db = await database();
    const settings = await getSettingsDoc(db, shop.id);
    const hours = getMerchantHours(shop);

    const customerName = String(body.customerName || '').trim().slice(0, 80);
    const rawDigits = String(body.customerPhone || '').replace(/\D/g, '');
    const customerPhone = rawDigits.length >= 10 ? rawDigits.slice(-10) : rawDigits;
    if (customerName.length < 2 || !/^[6-9]\d{9}$/.test(customerPhone)) {
      return res.status(400).json({ error: 'Enter caller name and a proper 10-digit Indian mobile number.' });
    }

    const requestedIds = Array.isArray(body.serviceIds) ? body.serviceIds.map(String) : [];
    const chosenServices = settings.services.filter(s => requestedIds.includes(s.id));

    let durationMins = Number(body.durationMins);
    if (!Number.isInteger(durationMins) || durationMins < 5 || durationMins > 360) {
      durationMins = chosenServices.length
        ? chosenServices.reduce((sum, s) => sum + Number(s.durationMins || settings.slotStepMins), 0)
        : settings.slotStepMins;
    }

    const estimatedPrice = chosenServices.length
      ? chosenServices.reduce((sum, s) => sum + Number(s.price || 0), 0)
      : Number(body.estimatedPrice || 0) || 0;

      const servicesList = chosenServices.length
      ? chosenServices.map(s => ({ id: s.id, name: s.name, durationMins: s.durationMins, chairs: serviceChairCapacity(s, settings), price: s.price }))
      : [{
          id: 'custom',
          name: String(body.customService || 'Salon Appointment').trim().slice(0, 80),
          durationMins,
          chairs: settings.capacity,
          price: estimatedPrice,
        }];

    const booking = await createLockedBooking({
      db,
      shop,
      settings,
      hours,
      allowPast: false,
      bookingPayload: {
        customerId: null,
        customerCode: null,
        customerName,
        customerPhone,
        source: body.source === 'walk_in' ? 'walk_in' : 'call',
        services: servicesList,
        totalDurationMins: durationMins,
        estimatedPrice,
        date: String(body.date || todayIST(nowFn())),
        startTime: String(body.startTime || '').slice(0, 5),
        stylistPreference: String(body.stylistPreference || '').trim().slice(0, 60),
        notes: String(body.notes || '').trim().slice(0, 200),
        status: 'confirmed',
      },
    });

    if (booking.status === 'confirmed') {
      notifications.queue(() => sendBookingUtilityWhatsApp(shop, booking));
    }

    res.status(201).json({ success: true, booking });
  }));

  // Merchant Status Update: confirm / cancel / no_show / reschedule / complete (+ award AE points)
  app.patch('/api/merchant/salon/bookings/:id/status', auth, merchantRole, wrap(async (req, res) => {
    const shop = await requireSalonMerchant(req);
    if (!shop) return res.status(403).json({ error: 'Salon category access required.' });
    const bookingId = String(req.params.id || '').trim();
    const body = req.body || {};
    const action = String(body.action || '').toLowerCase();
    if (!['confirm', 'cancel', 'no_show', 'reschedule', 'complete'].includes(action)) {
      return res.status(400).json({ error: 'Choose confirm, cancel, no_show, reschedule, or complete.' });
    }

    const db = await database();
    const settings = await getSettingsDoc(db, shop.id);
    const hours = getMerchantHours(shop);
    const bookingRef = db.collection('ae_salon_bookings').doc(bookingId);
    const currentNow = nowFn();
    const nowIso = currentNow.toISOString();

    let updated = await db.runTransaction(async tx => {
      const snap = await tx.get(bookingRef);
      if (!snap.exists) throw Object.assign(Error('Booking not found.'), { status: 404 });
      const b = snap.data();
      if (b.merchantId !== shop.id) throw Object.assign(Error('Access denied.'), { status: 403 });

      const holdsSlots = ['pending', 'confirmed'].includes(b.status);

      if (action === 'confirm') {
        if (b.status !== 'pending') throw Object.assign(Error('Only pending bookings can be confirmed.'), { status: 400 });
        tx.update(bookingRef, { status: 'confirmed', updatedAt: nowIso });
        return { ...b, status: 'confirmed', updatedAt: nowIso };
      }

      if (action === 'cancel' || action === 'no_show') {
        if (!holdsSlots) throw Object.assign(Error('Only active bookings can be updated.'), { status: 400 });
        const usageRef = db.collection('ae_salon_slot_usage').doc(`${shop.id}_${b.date}`);
        const usageSnap = await tx.get(usageRef);
        const usageData = usageSnap.exists ? usageSnap.data() : {};
        const usage = { ...(usageData.slots || {}) };
        const activeBookings = { ...(usageData.bookings || {}) };
        delete activeBookings[b.id];
        for (const k of (b.coveredSlots || [b.startTime])) {
          usage[k] = Math.max(0, Number(usage[k] || 0) - 1);
        }
        const nextStatus = action === 'cancel' ? 'cancelled' : 'no_show';
        tx.set(usageRef, { slots: usage, bookings: activeBookings, updatedAt: nowIso }, { merge: true });
        const bookingUpdate = {
          status: nextStatus,
          updatedAt: nowIso,
        };
        if (action === 'cancel') bookingUpdate.cancelledBy = 'merchant';
        const reason = String(body.reason || '').trim().slice(0, 150);
        if (action === 'cancel') bookingUpdate.cancelReason = reason || 'The salon is unavailable at the selected time.';
        else if (reason) bookingUpdate.cancelReason = reason;
        tx.update(bookingRef, bookingUpdate);
        return { ...b, ...bookingUpdate };
      }

      if (action === 'reschedule') {
        if (!holdsSlots) throw Object.assign(Error('Only active bookings can be rescheduled.'), { status: 400 });
        const newDate = String(body.newDate || b.date);
        const newStart = String(body.newStartTime || '').slice(0, 5);
        const win = validateBookingWindow({
          date: newDate,
          startTime: newStart,
          durationMins: b.totalDurationMins,
          settings,
          hours,
          allowPast: false,
          now: currentNow,
        });

        const oldUsageRef = db.collection('ae_salon_slot_usage').doc(`${shop.id}_${b.date}`);
        const newUsageRef = newDate === b.date ? oldUsageRef : db.collection('ae_salon_slot_usage').doc(`${shop.id}_${newDate}`);
        const oldSnap = await tx.get(oldUsageRef);
        const oldData = oldSnap.exists ? oldSnap.data() : {};
        const oldUsage = { ...(oldData.slots || {}) };
        const oldBookings = { ...(oldData.bookings || {}) };
        delete oldBookings[b.id];
        for (const k of (b.coveredSlots || [b.startTime])) {
          oldUsage[k] = Math.max(0, Number(oldUsage[k] || 0) - 1);
        }

        const newSnap = newDate === b.date ? oldSnap : await tx.get(newUsageRef);
        const newUsageData = newDate === b.date ? oldData : (newSnap.exists ? newSnap.data() : {});
        const newUsage = newDate === b.date ? oldUsage : { ...(newUsageData.slots || {}) };
        const newBookings = newDate === b.date ? oldBookings : { ...(newUsageData.bookings || {}) };
        const newBreaks = newUsageData.blockedBreaks || {};
        for (const k of win.covered) {
          if (newBreaks[k]) {
            throw Object.assign(Error(`New slot ${formatSlotLabel(k)} is blocked for a break.`), { status: 400 });
          }
          const cur = Number(newUsage[k] || 0);
          if (cur + 1 > settings.capacity) {
            throw Object.assign(Error(`New slot ${formatSlotLabel(k)} is full.`), { status: 409 });
          }
          newUsage[k] = cur + 1;
        }
        const assignedStylist = b.stylistName || b.stylistPreference || '';
        if (settings.stylists.length && !availableStylists(settings, b.services || [], newBookings, win.startMin, win.endMin, assignedStylist).length) {
          throw Object.assign(Error('This stylist is unavailable at the new time.'), { status: 409 });
        }
        newBookings[b.id] = {
          startMin: win.startMin,
          endMin: win.endMin,
          serviceIds: Array.isArray(b.services) ? b.services.map((s) => String(s.id || '')) : [],
          stylistName: assignedStylist,
        };

        if (newDate === b.date) {
          tx.set(oldUsageRef, { slots: newUsage, bookings: newBookings, updatedAt: nowIso }, { merge: true });
        } else {
          tx.set(oldUsageRef, { slots: oldUsage, bookings: oldBookings, updatedAt: nowIso }, { merge: true });
          tx.set(newUsageRef, { merchantId: shop.id, date: newDate, slots: newUsage, bookings: newBookings, updatedAt: nowIso }, { merge: true });
        }

        tx.update(bookingRef, {
          date: newDate,
          startTime: newStart,
          endTime: win.endTime,
          coveredSlots: win.covered,
          status: 'confirmed',
          updatedAt: nowIso,
        });
        return { ...b, date: newDate, startTime: newStart, endTime: win.endTime, coveredSlots: win.covered, status: 'confirmed', updatedAt: nowIso };
      }

      // action === 'complete'
      if (!holdsSlots) throw Object.assign(Error('Booking is already finalized.'), { status: 400 });
      tx.update(bookingRef, { status: 'completed', completedAt: nowIso, updatedAt: nowIso });
      return { ...b, status: 'completed', completedAt: nowIso, updatedAt: nowIso };
    });

    // Optional AE Points award on completion
    let billingResult = null;
    let billingError = null;
    if (action === 'complete' && body.awardPoints === true && onboard) {
      const amount = Number(body.billAmount ?? updated.estimatedPrice);
      const phone = String(body.customerPhone || updated.customerPhone || '').replace(/\D/g, '').slice(-10);
      const rate = Number(body.rate || shop.earn_points_per_100 || 10);
      if (Number.isFinite(amount) && amount >= 1 && /^[6-9]\d{9}$/.test(phone)) {
        try {
          const onboardRes = await onboard(
            req,
            {
              name: updated.customerName || 'Salon Customer',
              phone,
              amount,
              rate,
              location: `Salon Booking ${updated.bookingNo}`,
            },
            `salon-${bookingId}`
          );
          if (onboardRes.status < 400 && onboardRes.body?.success) {
            billingResult = {
              orderId: onboardRes.body.order?.order_id || null,
              orderNo: onboardRes.body.order?.order_no || null,
              pointsAwarded: Number(onboardRes.body.order?.points_earned || 0),
              billAmount: amount,
            };
            await bookingRef.update({ ...billingResult, updatedAt: new Date().toISOString() });
            updated = { ...updated, ...billingResult };
          } else {
            billingError = onboardRes.body?.error || 'Could not credit AE points automatically.';
          }
        } catch (err) {
          billingError = err.message || 'Could not credit AE points automatically.';
        }
      } else {
        billingError = 'Valid ₹1+ bill and 10-digit Indian mobile needed for points.';
      }
    }

    if (pushCustomer && updated.customerId) {
      if (action === 'confirm') {
        notifications.queue(() => pushCustomer(
          updated.customerId,
          `Appointment Confirmed ✓ (${shop.name})`,
          `Your salon booking ${updated.bookingNo} is confirmed for ${updated.date} at ${formatSlotLabel(updated.startTime)}.`,
          { url: '/customer/bookings', type: 'salon_booking_confirmed', bookingId }
        ));
      } else if (action === 'cancel') {
        notifications.queue(() => pushCustomer(
          updated.customerId,
          `Appointment Rejected (${shop.name})`,
          `Your booking ${updated.bookingNo} for ${updated.date} at ${formatSlotLabel(updated.startTime)} was rejected. Reason: ${updated.cancelReason}`,
          { url: '/customer/bookings', type: 'salon_booking_cancelled', bookingId }
        ));
      } else if (action === 'reschedule') {
        notifications.queue(() => pushCustomer(
          updated.customerId,
          `Appointment Rescheduled (${shop.name})`,
          `Your booking ${updated.bookingNo} moved to ${updated.date} at ${formatSlotLabel(updated.startTime)}.`,
          { url: '/customer/bookings', type: 'salon_booking_rescheduled', bookingId }
        ));
      }
    }

    let whatsapp = null;
    if (['confirm','reschedule','cancel'].includes(action)) {
      const event = action === 'cancel' ? 'rejected' : action === 'reschedule' ? 'rescheduled' : 'confirmation';
      whatsapp = { event, accepted: await sendBookingUtilityWhatsApp(shop, updated, event) };
    }

    res.json({ success: true, booking: updated, billingResult, billingError, whatsapp });
  }));
}

module.exports = {
  registerSalonBookings,
  eligibleSalonCategory,
  buildDaySlots,
  coveredSlotKeys,
  DEFAULT_SERVICES,
  DEFAULT_SETTINGS,
  availableStylists,
};
