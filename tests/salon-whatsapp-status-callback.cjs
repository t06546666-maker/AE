const assert = require('node:assert/strict');
const fs = require('node:fs');
const helper = require('../backend/salon-notification-delivery.cjs');
const source = fs.readFileSync(require.resolve('../server.js'), 'utf8');
const start = source.indexOf('    const statusRank =', source.indexOf("app.post('/api/webhooks/whatsapp'"));
const end = source.indexOf('    for (const message of messages)', start);
const applyStatuses = new Function('supabaseAdmin', 'require', 'normalizePhone', 'WA_SALON_CONFIRM_TEMPLATE', 'WA_SALON_REJECT_TEMPLATE', 'WA_SALON_RESCHEDULE_TEMPLATE', 'statuses', 'whatsappInbox','videoHandledIds','return (async()=>{' + source.slice(start, end) + '})();');

async function runStatus({ row, item }) {
  const changes = [];
  const db = { from: table => {
    assert.equal(table, 'whatsapp_messages');
    let filters = [], update;
    const q = {
      select() { return q; },
      eq(key, value) { filters.push(r => r[key] === value); return q; },
      in(key, values) { filters.push(r => values.includes(r[key])); return q; },
      update(value) { update = value; return q; },
      async maybeSingle() { return { data: filters.every(f => f(row)) ? { ...row } : null, error: null }; },
      then(resolve) {
        if (update && filters.every(f => f(row))) { Object.assign(row, update); changes.push(update); }
        return Promise.resolve({ error: null }).then(resolve);
      },
    };
    return q;
  } };
  await applyStatuses(db, () => helper, v => String(v).replace(/\D/g, ''), 'confirm', 'reject', 'reschedule', [item],{recordStatusUpdate:async()=>{}},new Set());
  return changes;
}

(async () => {
  const id = '11111111-1111-4111-8111-111111111111';
  const initial = { id, status: 'queued', meta_message_id: null, recipient: '919800000001', template_name: 'confirm', error_code: 'AE_DELIVERY_UNCONFIRMED' };
  const item = { id: 'wamid.accepted-before-timeout', status: 'delivered', recipient_id: '919800000001', timestamp: '1798012800', biz_opaque_callback_data: `ae_salon:${id}` };
  const row = { ...initial };
  await runStatus({ row, item });
  assert.equal(row.status, 'delivered');
  assert.equal(row.meta_message_id, item.id);
  assert.equal(row.error_code, null);
  await runStatus({ row, item: { ...item, status: 'read' } });
  await runStatus({ row, item: { ...item, status: 'sent' } });
  assert.equal(row.status, 'read', 'Late sent webhook must not replace read');
  for (const change of [
    { recipient: '919800000002' },
    { template_name: 'marketing' },
    { meta_message_id: 'wamid.different-message' },
  ]) {
    const mismatch = { ...initial, ...change };
    assert.equal((await runStatus({ row: mismatch, item })).length, 0, 'Callback must match the exact booking log and recipient');
  }
  const failed = { ...initial };
  await runStatus({ row: failed, item: { ...item, status: 'failed', errors: [{ code: 131048, title: 'Spam restriction' }] } });
  assert.equal(failed.status, 'failed');
  assert.equal(failed.error_code, '131048');
  const ordinary = { id: 'other', status: 'sent', meta_message_id: 'wamid.ordinary', template_name: 'order' };
  await runStatus({ row: ordinary, item: { id: 'wamid.ordinary', status: 'delivered' } });
  assert.equal(ordinary.status, 'delivered', 'Other template delivery callbacks must retain existing behavior');
  console.log('PASS: real webhook booking correlation after HTTP timeout, recipient/template guards, read ordering and ordinary message compatibility');
})().catch(error => { console.error(error); process.exitCode = 1; });
