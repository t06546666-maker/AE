const crypto = require('node:crypto');
const PREFERENCES = 'ae_customer_whatsapp_preferences';
const EVENTS = 'ae_whatsapp_preference_events';
const FIELDS = 'id,phone,whatsapp_enabled,whatsapp_opt_in_at';
const hash = value => crypto.createHash('sha256').update(String(value)).digest('hex');
function phoneKey(value) {
  const digits = String(value || '').replace(/\D/g, '');
  return /^[6-9]\d{9}$/.test(digits) ? '91' + digits : digits;
}
function classify(customer, preferences = []) {
  const explicit = preferences.filter(p => p && ['opted_in', 'opted_out'].includes(p.status))
    .sort((a, b) => Number(b.updatedAt || 0) - Number(a.updatedAt || 0));
  // An explicit opt-out wins ties and always overrides legacy onboarding consent.
  const latest = explicit.filter(p => Number(p.updatedAt || 0) === Number(explicit[0]?.updatedAt || 0));
  if (latest.some(p => p.status === 'opted_out')) return { eligible: false, status: 'opted_out', source: 'explicit_preference' };
  if (latest.some(p => p.status === 'opted_in')) return { eligible: true, status: 'opted_in', source: 'explicit_preference' };
  if (Number.isFinite(Date.parse(customer?.whatsapp_opt_in_at || ''))) return { eligible: true, status: 'opted_in', source: 'recorded_consent' };
  if (customer?.whatsapp_enabled === true) return { eligible: true, status: 'opted_in', source: 'legacy_enabled' };
  return { eligible: false, status: 'not_recorded', source: 'default_off' };
}
function isStopMessage(message) {
  const text = String(message?.text?.body || message?.button?.payload || message?.button?.text || message?.interactive?.button_reply?.id || '').normalize('NFKC').trim().toLowerCase().replace(/[.!]+$/g, '').trim();
  return ['stop', 'unsubscribe', 'stop messages', 'stop_messages', 'നിർത്തുക', 'സന്ദേശങ്ങൾ നിർത്തുക'].includes(text);
}
function createCustomerWhatsAppPreferences({ db, database, now = () => Date.now() }) {
  async function inspect(customer) {
    const store = await database();
    const refs = [store.collection(PREFERENCES).doc('phone_' + hash(phoneKey(customer.phone)))];
    if (customer.id) refs.push(store.collection(PREFERENCES).doc(customer.id));
    const snapshots = await Promise.all(refs.map(ref => ref.get()));
    return classify(customer, snapshots.filter(s => s.exists).map(s => s.data()));
  }
  async function record({ customerId, phone, enabled, source, eventId = crypto.randomUUID(), occurredAt = now() }) {
    if (typeof enabled !== 'boolean' || !['customer_settings', 'whatsapp_stop'].includes(source)) throw Error('Invalid WhatsApp preference');
    const normalized = phoneKey(phone);
    if (!/^\d{10,15}$/.test(normalized)) throw Error('Invalid customer phone');
    const store = await database(), event = store.collection(EVENTS).doc(hash(source + ':' + eventId + ':' + normalized));
    const refs = [store.collection(PREFERENCES).doc('phone_' + hash(normalized))];
    if (customerId) refs.push(store.collection(PREFERENCES).doc(customerId));
    return store.runTransaction(async tx => {
      const [priorEvent, ...previous] = await Promise.all([tx.get(event), ...refs.map(ref => tx.get(ref))]);
      if (priorEvent.exists) return { duplicate: true };
      const value = { status: enabled ? 'opted_in' : 'opted_out', source, updatedAt: occurredAt };
      previous.forEach((snapshot, i) => { if (!snapshot.exists || Number(snapshot.data().updatedAt || 0) <= occurredAt) tx.set(refs[i], value); });
      tx.set(event, { ...value, customerId: customerId || null, phoneHash: hash(normalized), recordedAt: now() });
      return { duplicate: false };
    });
  }
  async function stop(message) {
    if (!isStopMessage(message)) return false;
    const phone = phoneKey(message.from), timestamp = Number(message.timestamp) * 1000;
    await record({ phone, enabled: false, source: 'whatsapp_stop', eventId: message.id, occurredAt: Number.isFinite(timestamp) && timestamp > 0 ? timestamp : now() });
    if ((await inspect({ phone })).status !== 'opted_out') return true;
    const variants = [phone, '+' + phone, ...(phone.startsWith('91') && phone.length === 12 ? [phone.slice(2)] : [])];
    const result = await db.from('customers').update({ whatsapp_enabled: false }).in('phone', variants);
    if (result.error) throw Error('Could not save WhatsApp opt-out');
    return true;
  }
  return { inspect, record, stop };
}
module.exports = { createCustomerWhatsAppPreferences, classify, isStopMessage, phoneKey, PREFERENCES, EVENTS, FIELDS };
