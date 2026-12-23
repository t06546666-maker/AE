const assert = require('node:assert/strict');
const fs = require('node:fs');
const { createSalonNotificationDelivery, salonWhatsAppTimeout, salonCallbackLogId } = require('../backend/salon-notification-delivery.cjs');

function memoryDatabase() {
  const rows = new Map();
  let tail = Promise.resolve();
  const db = {
    rows,
    collection: col => ({ doc: id => ({
      path: `${col}/${id}`,
      async set(data, opts) { rows.set(this.path, opts?.merge ? { ...rows.get(this.path), ...data } : data); },
    }) }),
    runTransaction(fn) {
      const work = tail.then(() => fn({
        async get(ref) { return { exists: rows.has(ref.path) }; },
        set(ref, data) { rows.set(ref.path, data); },
      }));
      tail = work.catch(() => {});
      return work;
    },
  };
  return db;
}

async function transportTest({ type = 'salon_confirmation', response, failure, initialStatus = 'queued' } = {}) {
  const row = { status: initialStatus };
  const updates = [], calls = [];
  const db = { from: () => ({
    update(update) {
      const condition = { allowed: null };
      return {
        eq() { return this; },
        in(_field, allowed) { condition.allowed = allowed; return this; },
        then(resolve) {
          if (!condition.allowed || condition.allowed.includes(row.status)) { Object.assign(row, update); updates.push(update); }
          return Promise.resolve({ error: null }).then(resolve);
        },
      };
    },
  }) };
  const axios = { async post(url, body, options) {
    calls.push({ body, options });
    if (failure) throw failure;
    return response || { data: { messages: [{ id: 'wamid.test' }] } };
  } };
  const source = fs.readFileSync(require.resolve('../server.js'), 'utf8');
  const implementation = source.slice(source.indexOf('async function sendWhatsAppTemplate('), source.indexOf('async function sendRegistrationWhatsApp('));
  const send = new Function('require', 'WA_REGISTRATION_ONLY', 'WA_TOKEN', 'WA_PHONE_ID', 'WA_TEMPLATE_LANGUAGE', 'supabaseAdmin', 'axios', 'WA_URL', 'WA_REQUEST_TIMEOUT_MS', implementation + '; return sendWhatsAppTemplate;')(
    () => ({ salonWhatsAppTimeout }), false, 'test', 'test', 'en', db, axios, 'https://example.invalid', 8000,
  );
  const result = await send({ messageType: type, recipient: '919800000001', templateName: 'ae_salon_booking_confirmation', components: [], logId: '11111111-1111-4111-8111-111111111111' });
  return { row, result, calls, updates };
}

(async () => {
  const db = memoryDatabase(), scheduled = [];
  const delivery = createSalonNotificationDelivery({ database: async () => db, background: task => scheduled.push(task) });
  const booking = { id: 'booking', merchantId: 'shop', date: '2026-12-24', startTime: '10:00' };
  let sends = 0;
  delivery.queue(() => delivery.run(booking, 'created', 'merchant_push', async () => { sends++; return { accepted: 1, recipients: 1 }; }));
  assert.equal(scheduled.length, 1, 'Push must be registered with the protected server lifetime');
  assert.equal(sends, 0);
  await scheduled[0]();
  assert.equal(sends, 1);
  assert.equal([...db.rows.values()][0].status, 'accepted');
  const uncertain = () => delivery.run(booking, 'confirmation', 'customer_whatsapp', async () => { sends++; return { sent: false, unconfirmed: true, logId: 'log' }; });
  await Promise.all([uncertain(), uncertain()]);
  assert.equal(sends, 2, 'Concurrent duplicate triggers may make only one WhatsApp attempt');
  await uncertain();
  assert.equal(sends, 2, 'An ambiguous timeout must not be automatically retried');
  await delivery.run({ ...booking, startTime: '11:00' }, 'rescheduled', 'customer_whatsapp', async () => { sends++; return { sent: true, messageId: 'new-time' }; });
  assert.equal(sends, 3, 'A real reschedule gets its own event');
  await delivery.run(booking, 'rejected', 'customer_whatsapp', async () => { throw Error('network'); });
  assert.ok([...db.rows.values()].some(row => row.event === 'rejected' && row.status === 'unconfirmed'));

  const ok = await transportTest();
  assert.equal(ok.calls[0].options.timeout, 30000);
  assert.equal(ok.calls[0].body.biz_opaque_callback_data, 'ae_salon:11111111-1111-4111-8111-111111111111');
  assert.equal(ok.result.sent, true);
  const timeout = await transportTest({ failure: Object.assign(Error('timeout of 30000ms exceeded'), { code: 'ECONNABORTED' }) });
  assert.equal(timeout.result.unconfirmed, true);
  assert.equal(timeout.row.status, 'queued');
  assert.equal(timeout.row.error_code, 'AE_DELIVERY_UNCONFIRMED');
  const noId = await transportTest({ response: { data: {} } });
  assert.equal(noId.result.sent, false);
  assert.equal(noId.result.unconfirmed, true);
  const deliveredFirst = await transportTest({ initialStatus: 'read' });
  assert.equal(deliveredFirst.row.status, 'read', 'An early webhook must not be downgraded to sent');
  const timeoutAfterDelivery = await transportTest({ initialStatus: 'delivered', failure: Error('network disconnected') });
  assert.equal(timeoutAfterDelivery.row.status, 'delivered');
  const rejected = await transportTest({ failure: { response: { status: 400, data: { error: { code: 131048, message: 'Spam restriction' } } } } });
  assert.equal(rejected.row.status, 'failed');
  assert.equal(rejected.result.errorCode, '131048');
  assert.equal(rejected.calls.length, 1, 'Provider restrictions are not retried');
  const other = await transportTest({ type: 'order' });
  assert.equal(other.calls[0].options.timeout, 8000);
  assert.equal(other.calls[0].body.biz_opaque_callback_data, undefined);
  assert.equal(salonWhatsAppTimeout(90000), 45000);
  assert.equal(salonCallbackLogId({ biz_opaque_callback_data: ok.calls[0].body.biz_opaque_callback_data }), '11111111-1111-4111-8111-111111111111');
  assert.equal(salonCallbackLogId({ biz_opaque_callback_data: 'ae_salon:not-an-id' }), null);
  console.log('PASS: protected booking sends, event deduplication, longer scoped timeout, ambiguous outcomes, webhook races and unchanged other message timeout');
})().catch(error => { console.error(error); process.exitCode = 1; });
