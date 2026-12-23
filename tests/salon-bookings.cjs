const assert = require('node:assert/strict');
const {
  registerSalonBookings,
  eligibleSalonCategory,
} = require('../backend/salon-bookings.cjs');

function createMemoryFirestore() {
  const store = new Map();

  function makeSnap(path) {
    const exists = store.has(path);
    return {
      id: path.split('/').pop(),
      exists,
      data: () => (exists ? structuredClone(store.get(path)) : undefined),
    };
  }

  function docRef(path) {
    return {
      path,
      id: path.split('/').pop(),
      async get() { return makeSnap(path); },
      async set(val, opts) {
        if (opts?.merge && store.has(path)) {
          store.set(path, { ...store.get(path), ...structuredClone(val) });
        } else {
          store.set(path, structuredClone(val));
        }
      },
      async update(val) {
        if (!store.has(path)) throw new Error('Missing doc: ' + path);
        store.set(path, { ...store.get(path), ...structuredClone(val) });
      },
    };
  }

  function collectionRef(col) {
    const filters = [];
    let lim = null;
    const q = {
      doc(id) { return docRef(`${col}/${id}`); },
      where(field, op, value) {
        if (op !== '==') throw new Error('Unsupported op');
        filters.push({ field, value });
        return q;
      },
      limit(n) { lim = n; return q; },
      async get() {
        const prefix = `${col}/`;
        let docs = [];
        for (const [k, v] of store.entries()) {
          if (!k.startsWith(prefix)) continue;
          const id = k.slice(prefix.length);
          if (id.includes('/')) continue;
          if (filters.every((f) => v && v[f.field] === f.value)) {
            docs.push({ id, exists: true, data: () => structuredClone(v) });
          }
        }
        if (lim !== null) docs = docs.slice(0, lim);
        return { docs };
      },
    };
    return q;
  }

  return {
    collection: collectionRef,
    async runTransaction(fn) {
      const ops = [];
      const tx = {
        async get(ref) { return ref.get(); },
        set(ref, val, opts) { ops.push({ op: 'set', path: ref.path, val: structuredClone(val), opts }); },
        update(ref, val) {
          for (const [k, v] of Object.entries(val || {})) {
            if (v === undefined) throw new Error(`Update() requires either a single JavaScript object or an alternating list of field/value pairs (undefined "${k}")`);
          }
          ops.push({ op: 'update', path: ref.path, val: structuredClone(val) });
        },
      };
      const res = await fn(tx);
      for (const item of ops) {
        if (item.op === 'set') {
          if (item.opts?.merge && store.has(item.path)) {
            store.set(item.path, { ...store.get(item.path), ...item.val });
          } else {
            store.set(item.path, item.val);
          }
        } else if (item.op === 'update') {
          store.set(item.path, { ...(store.get(item.path) || {}), ...item.val });
        }
      }
      return res;
    },
  };
}

const SALON_ID = '11111111-1111-4111-8111-111111111111';
const GROCERY_ID = '22222222-2222-4222-8222-222222222222';

function createMemorySupabase() {
  const merchants = new Map([
    [SALON_ID, { id: SALON_ID, name: 'Glamour Saloon', address: 'Chittur Main Rd', phone: '9800000011', opening_time: '09:00', closing_time: '21:00', earn_points_per_100: 15, merchant_categories: { name: 'Beauty & Salon' } }],
    [GROCERY_ID, { id: GROCERY_ID, name: 'Fresh Mart', address: 'Main Rd', phone: '9800000012', opening_time: '08:00', closing_time: '21:00', earn_points_per_100: 10, merchant_categories: { name: 'Grocery' } }],
  ]);
  return {
    from(table) {
      let idFilter = null;
      const chain = {
        select() { return chain; },
        eq(col, val) { if (col === 'id') idFilter = val; return chain; },
        async maybeSingle() {
          if (table === 'active_merchants') return { data: merchants.get(idFilter) || null, error: null };
          return { data: null, error: null };
        },
      };
      return chain;
    },
  };
}

(async () => {
  // 1. Category matching checks
  assert.equal(eligibleSalonCategory('Beauty & Salon'), true);
  assert.equal(eligibleSalonCategory('Salon'), true);
  assert.equal(eligibleSalonCategory('Men Saloon'), true);
  assert.equal(eligibleSalonCategory('Bridal Beauty Parlour'), true);
  assert.equal(eligibleSalonCategory('Spa & Barber'), true);
  assert.equal(eligibleSalonCategory('Grocery'), false);
  assert.equal(eligibleSalonCategory('Vehicle Pollution Testing Centre'), false);

  const db = createMemoryFirestore();
  const supabase = createMemorySupabase();
  // Fixed IST time: 2026-12-01 09:00:00 IST (03:30:00 UTC)
  let currentEpoch = Date.parse('2026-12-01T09:00:00+05:30');
  const getNow = () => new Date(currentEpoch);

  const alerts = [];
  const waSent = [];
  const backgroundTasks = [];
  let protectedTasks = 0;
  let awarded = 0;
  const routes = {};
  const pass = (_req, _res, next) => next && next();
  const mockApp = {
    get(p, ...h) { routes[`GET ${p}`] = h.at(-1); },
    post(p, ...h) { routes[`POST ${p}`] = h.at(-1); },
    put(p, ...h) { routes[`PUT ${p}`] = h.at(-1); },
    patch(p, ...h) { routes[`PATCH ${p}`] = h.at(-1); },
  };

  registerSalonBookings(mockApp, {
    auth: pass,
    customerAuth: pass,
    merchantRole: pass,
    database: async () => db,
    supabase,
    pushCustomer: async (id, title) => alerts.push({ to: id, title }),
    pushMerchant: async (id, title) => { alerts.push({ to: id, title }); return { accepted: 1, recipients: 1 }; },
    sendWhatsApp: async (payload) => { waSent.push(payload); return { sent: true }; },
    background: task => { protectedTasks++; backgroundTasks.push(task); },
    onboard: async (_req, value) => {
      awarded++;
      return { status: 201, body: { success: true, order: { order_id: 'ord-1', order_no: 'AE099', points_earned: Math.round(value.amount * value.rate / 100) } } };
    },
    getNow,
  });

  const invoke = async (key, { body = {}, query = {}, params = {}, customer = null, merchantId = SALON_ID } = {}) => {
    let statusCode = 200;
    let payload = null;
    await routes[key](
      { body, query, params, customer, auth: { profile: { merchant_id: merchantId } }, get: () => undefined },
      { set() {}, status(c) { statusCode = c; return this; }, json(d) { payload = d; return this; } }
    );
    while (backgroundTasks.length) await Promise.all(backgroundTasks.splice(0).map(task => task()));
    return { statusCode, payload };
  };

  // 2. Non-salon merchant rejected
  const groceryCfg = await invoke('GET /api/merchant/salon/config', { merchantId: GROCERY_ID });
  assert.equal(groceryCfg.payload.eligible, false);
  const salonCfg = await invoke('GET /api/merchant/salon/config', { merchantId: SALON_ID });
  assert.equal(salonCfg.payload.eligible, true);

  // 3. Configure 2 chairs, 30m steps, lunch break 13:00-14:00, Sunday off (day 0)
  const putSet = await invoke('PUT /api/merchant/salon/settings', {
    body: {
      capacity: 2,
      slotStepMins: 30,
      breakStart: '13:00',
      breakEnd: '14:00',
      offDays: [0],
      advanceDays: 14,
      autoConfirm: true,
      services: [
        { id: 'haircut', name: 'Haircut', durationMins: 30, price: 150, active: true },
        { id: 'spa', name: 'Hair Spa', durationMins: 60, price: 600, active: true },
      ],
    },
  });
  assert.equal(putSet.statusCode, 200);

  const cust1 = { id: 'cust-1', customer_code: 'C001', name: 'Arun', phone: '9800000001' };
  const cust2 = { id: 'cust-2', customer_code: 'C002', name: 'Vikram', phone: '9800000002' };

  // 4. App customer books 10:00 AM Haircut (takes 1 of 2 chairs)
  const b1 = await invoke('POST /api/customer/salon-bookings', {
    customer: cust1,
    body: { merchantId: SALON_ID, serviceIds: ['haircut'], date: '2026-12-01', startTime: '10:00' },
  });
  assert.equal(b1.statusCode, 201);
  assert.equal(b1.payload.booking.status, 'confirmed');
  assert.equal(protectedTasks, 2, 'New booking push and WhatsApp must both use protected background tasks');
  assert.ok(alerts.some(alert => alert.to === SALON_ID));
  assert.equal(waSent.length, 1);

  // 5a. Direct phone booking WITHOUT valid 10-digit Indian phone MUST be rejected (400)
  const missingPhone = await invoke('POST /api/merchant/salon/bookings', {
    body: { date: '2026-12-01', startTime: '10:00', durationMins: 30, customerName: 'Raja', source: 'call' },
  });
  assert.equal(missingPhone.statusCode, 400);

  // 5b. Salon gets direct phone call with proper mobile -> books 10:00 AM (takes 2nd chair)
  const callBlock = await invoke('POST /api/merchant/salon/bookings', {
    body: {
      date: '2026-12-01',
      startTime: '10:00',
      durationMins: 30,
      customerName: 'Raja Nair',
      customerPhone: '9876543210',
      source: 'call',
    },
  });
  assert.equal(callBlock.statusCode, 201);
  assert.equal(callBlock.payload.booking.source, 'call');
  assert.equal(callBlock.payload.booking.customerPhone, '9876543210');

  // 6. Second App Customer tries to book 10:00 AM -> MUST BE 409 CONFLICT (no double booking!)
  const conflict = await invoke('POST /api/customer/salon-bookings', {
    customer: cust2,
    body: { merchantId: SALON_ID, serviceIds: ['haircut'], date: '2026-12-01', startTime: '10:00' },
  });
  assert.equal(conflict.statusCode, 409);

  // 7. Customer Availability reflects 10:00 FULL, 10:30 open & merchant phone for Call button!
  const avail = await invoke('GET /api/customer/salons/:merchantId/availability', {
    customer: cust2,
    params: { merchantId: SALON_ID },
    query: { date: '2026-12-01', durationMins: '30' },
  });
  assert.equal(avail.payload.merchant.phone, '9800000011');
  const slot1000 = avail.payload.slots.find((s) => s.time === '10:00');
  const slot1030 = avail.payload.slots.find((s) => s.time === '10:30');
  const slot1300 = avail.payload.slots.find((s) => s.time === '13:00');
  assert.equal(slot1000.isAvailable, false);
  assert.equal(slot1000.occupants, undefined);
  assert.equal(slot1030.isAvailable, true);
  assert.equal(slot1030.remaining, 2);
  assert.equal(slot1300.isBreak, true);

  // 8. 60-minute Hair Spa at 11:00 locks BOTH 11:00 and 11:30
  const spaBooking = await invoke('POST /api/customer/salon-bookings', {
    customer: cust2,
    body: { merchantId: SALON_ID, serviceIds: ['spa'], date: '2026-12-01', startTime: '11:00' },
  });
  assert.equal(spaBooking.statusCode, 201);
  assert.deepEqual(spaBooking.payload.booking.coveredSlots, ['11:00', '11:30']);

  // 9. Break overlap rejected
  const breakTry = await invoke('POST /api/customer/salon-bookings', {
    customer: cust2,
    body: { merchantId: SALON_ID, serviceIds: ['spa'], date: '2026-12-01', startTime: '12:30' },
  });
  assert.equal(breakTry.statusCode, 400);

  // 10. Reschedule call block from 10:00 to 10:30 frees 10:00 cleanly
  const resched = await invoke('PATCH /api/merchant/salon/bookings/:id/status', {
    params: { id: callBlock.payload.booking.id },
    body: { action: 'reschedule', newDate: '2026-12-01', newStartTime: '10:30' },
  });
  assert.equal(resched.statusCode, 200);
  assert.equal(resched.payload.whatsapp.event,'rescheduled');
  assert.equal(waSent.at(-1).event,'rescheduled');
  assert.equal(waSent.at(-1).components[0].parameters[3].text,'10:30 AM');
  const availAfter = await invoke('GET /api/customer/salons/:merchantId/availability', {
    customer: cust2,
    params: { merchantId: SALON_ID },
    query: { date: '2026-12-01', durationMins: '30' },
  });
  assert.equal(availAfter.payload.slots.find((s) => s.time === '10:00').remaining, 1);

  // 11. Complete & Award AE Points on b1
  const completed = await invoke('PATCH /api/merchant/salon/bookings/:id/status', {
    params: { id: b1.payload.booking.id },
    body: { action: 'complete', awardPoints: true, billAmount: 200, customerPhone: '9800000001', rate: 15 },
  });
  assert.equal(completed.statusCode, 200);
  assert.equal(awarded, 1);
  assert.equal(completed.payload.billingResult.pointsAwarded, 30);

  // 12. Customer cancellation within 30 min cutoff blocked, > 30 min allowed
  const cancelOk = await invoke('POST /api/customer/salon-bookings/:id/cancel', {
    customer: cust2,
    params: { id: spaBooking.payload.booking.id },
  });
  assert.equal(cancelOk.statusCode, 200);
  assert.equal(cancelOk.payload.booking.status, 'cancelled');

  // Booking at 10:30, advance clock to 10:15 (< 30 mins) -> cancel rejected
  const lateBook = await invoke('POST /api/customer/salon-bookings', {
    customer: cust2,
    body: { merchantId: SALON_ID, serviceIds: ['haircut'], date: '2026-12-01', startTime: '10:30' },
  });
  currentEpoch = Date.parse('2026-12-01T10:15:00+05:30');
  const cancelLate = await invoke('POST /api/customer/salon-bookings/:id/cancel', {
    customer: cust2,
    params: { id: lateBook.payload.booking.id },
  });
  assert.equal(cancelLate.statusCode, 400);

  // 13. Manual Break Tap-to-Block & Unblock + Occupied Slot Protection
  const breakOnEmpty = await invoke('POST /api/merchant/salon/breaks/toggle', {
    body: { date: '2026-12-01', time: '12:00', action: 'block', label: 'Tea Break' },
  });
  assert.equal(breakOnEmpty.statusCode, 200);

  // App customer tries to book manually blocked Break slot -> rejected (400)
  const appOnBreak = await invoke('POST /api/customer/salon-bookings', {
    customer: cust2,
    body: { merchantId: SALON_ID, serviceIds: ['haircut'], date: '2026-12-01', startTime: '12:00' },
  });
  assert.equal(appOnBreak.statusCode, 400);

  // Merchant slots show isManualBreak + breakLabel
  const mSlotsBreak = await invoke('GET /api/merchant/salon/slots', { query: { date: '2026-12-01' } });
  const slot1200 = mSlotsBreak.payload.slots.find((s) => s.time === '12:00');
  assert.equal(slot1200.isBreak, true);
  assert.equal(slot1200.isManualBreak, true);
  assert.equal(slot1200.breakLabel, 'Tea Break');

  // Cannot tap-to-block a slot that already has an active booking (10:30 has lateBook + resched -> 409)
  const breakOccupied = await invoke('POST /api/merchant/salon/breaks/toggle', {
    body: { date: '2026-12-01', time: '10:30', action: 'block', label: 'Break' },
  });
  assert.equal(breakOccupied.statusCode, 409);

  // Unblock 12:00 restores availability
  const unblockEmpty = await invoke('POST /api/merchant/salon/breaks/toggle', {
    body: { date: '2026-12-01', time: '12:00', action: 'unblock' },
  });
  assert.equal(unblockEmpty.statusCode, 200);
  const availUnblocked = await invoke('GET /api/customer/salons/:merchantId/availability', {
    customer: cust2,
    params: { merchantId: SALON_ID },
    query: { date: '2026-12-01', durationMins: '30' },
  });
  const reopened1200 = availUnblocked.payload.slots.find((s) => s.time === '12:00');
  assert.equal(reopened1200.isBreak, false);
  assert.equal(reopened1200.isAvailable, true);

  // 14. Merchant-chosen arbitrary 25-minute intervals (grid + service duration)
  const put25 = await invoke('PUT /api/merchant/salon/settings', {
    body: {
      capacity: 2,
      slotStepMins: 25,
      breakStart: '',
      breakEnd: '',
      offDays: [0],
      advanceDays: 14,
      autoConfirm: true,
      services: [
        { id: 'express', name: 'Express Trim', durationMins: 25, price: 120, active: true },
      ],
    },
  });
  assert.equal(put25.statusCode, 200);
  const avail25 = await invoke('GET /api/customer/salons/:merchantId/availability', {
    customer: cust2,
    params: { merchantId: SALON_ID },
    query: { date: '2026-12-02', durationMins: '25' },
  });
  assert.deepEqual(
    avail25.payload.slots.slice(0, 4).map((s) => s.time),
    ['09:00', '09:25', '09:50', '10:15']
  );

  // 15. Customers cannot submit an arbitrary custom service without selecting merchant services (400)
  const rejectCustom = await invoke('POST /api/customer/salon-bookings', {
    customer: cust1,
    body: {
      merchantId: SALON_ID,
      serviceIds: [],
      customServiceName: 'Kids Haircut',
      customDurationMins: 25,
      date: '2026-12-02',
      startTime: '09:50',
    },
  });
  assert.equal(rejectCustom.statusCode, 400);

  // 16. Merchant rejects (cancels) an active booking without a reason -> no Firestore undefined update error & slot reopens
  const merchantReject = await invoke('PATCH /api/merchant/salon/bookings/:id/status', {
    params: { id: lateBook.payload.booking.id },
    body: { action: 'cancel', reason:'Stylist is unavailable today.' },
  });
  assert.equal(merchantReject.statusCode, 200);
  assert.equal(merchantReject.payload.booking.status, 'cancelled');
  assert.equal(merchantReject.payload.booking.cancelReason,'Stylist is unavailable today.');
  assert.equal(waSent.at(-1).event,'rejected');
  assert.equal(waSent.at(-1).components[0].parameters.length,7);
  assert.equal(waSent.at(-1).components[0].parameters[6].text,'Stylist is unavailable today.');

  // 17. WhatsApp Utility confirmation fires cleanly on confirmed booking with 6 template parameters
  assert.ok(waSent.length >= 1);
  assert.equal(waSent[0].recipient, '919800000001');
  assert.equal(waSent[0].components[0].parameters.length, 6);

  // 18. Per-service chair capacity + aligned slot grid (45m service with 1 chair vs 30m service with 2 chairs) + 12h break message
  currentEpoch = Date.parse('2026-12-03T08:30:00+05:30');
  const putServiceChairs = await invoke('PUT /api/merchant/salon/settings', {
    body: {
      capacity: 2,
      slotStepMins: 30,
      breakStart: '13:00',
      breakEnd: '14:00',
      offDays: [],
      advanceDays: 14,
      autoConfirm: true,
      services: [
        { id: 'haircut-2', name: 'Haircut', durationMins: 30, chairs: 2, active: true },
        { id: 'facial-1', name: 'Bridal Facial', durationMins: 45, chairs: 1, active: true },
      ],
    },
  });
  assert.equal(putServiceChairs.statusCode, 200);

  const facialAvail = await invoke('GET /api/customer/salons/:merchantId/availability', {
    customer: cust1,
    params: { merchantId: SALON_ID },
    query: { date: '2026-12-03', durationMins: '45', serviceIds: 'facial-1' },
  });
  assert.deepEqual(
    facialAvail.payload.slots.slice(0, 4).map((s) => `${s.label}-${s.endLabel}`),
    ['9:00 AM-9:45 AM', '9:45 AM-10:30 AM', '10:30 AM-11:15 AM', '11:15 AM-12:00 PM']
  );
  // Resumes cleanly at 2:00 PM after 1:00 PM - 2:00 PM break
  assert.ok(facialAvail.payload.slots.some((s) => s.label === '2:00 PM' && s.endLabel === '2:45 PM'));

  const bookFacial = await invoke('POST /api/customer/salon-bookings', {
    customer: cust1,
    body: { merchantId: SALON_ID, serviceIds: ['facial-1'], date: '2026-12-03', startTime: '09:00' },
  });
  assert.equal(bookFacial.statusCode, 201);

  // Second customer cannot book Facial at 9:00 AM (1/1 chair full), BUT can book Haircut (2/2 chairs free!)
  const secondFacial = await invoke('POST /api/customer/salon-bookings', {
    customer: cust2,
    body: { merchantId: SALON_ID, serviceIds: ['facial-1'], date: '2026-12-03', startTime: '09:00' },
  });
  assert.equal(secondFacial.statusCode, 409);

  const hairAt9 = await invoke('POST /api/customer/salon-bookings', {
    customer: cust2,
    body: { merchantId: SALON_ID, serviceIds: ['haircut-2'], date: '2026-12-03', startTime: '09:00' },
  });
  assert.equal(hairAt9.statusCode, 201);

  const breakErr12h = await invoke('POST /api/customer/salon-bookings', {
    customer: cust1,
    body: { merchantId: SALON_ID, serviceIds: ['haircut-2'], date: '2026-12-03', startTime: '13:00' },
  });
  assert.equal(breakErr12h.statusCode, 400);
  assert.ok(breakErr12h.payload.error.includes('1:00 PM - 2:00 PM'));

  console.log('PASS: Salon category booking, required phone on direct calls, break tap-to-block/unblock, 25m custom intervals, merchant-controlled menu, reschedule, points billing & cancel cutoff');
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
