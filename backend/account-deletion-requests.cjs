const crypto = require('node:crypto');
const DAY = 86400000;
const REQUESTS = 'ae_account_deletion_requests';
const INDEX = 'ae_account_deletion_actors';
const RECEIPTS = 'ae_account_deletion_receipts';
const active = row => ['pending', 'processing'].includes(row?.status);
const fail = (status, message) => Object.assign(new Error(message), { status });
const publicRequest = row => row ? {
  id: row.id, reference: row.reference, status: row.status,
  createdAt: row.createdAt, dueAt: row.dueAt, completedAt: row.completedAt || null,
  retainedInfo: row.status === 'completed' ? row.retainedInfo || 'No additional retention information was recorded.' : null,
  processingDays: 7,
} : null;

// This is a real, authenticated request for complete account/data deletion.
// Processing is manual: Admin must remove the identity and associated content,
// review lawful retention and stop billing before recording completion.
// Requesting deletion never silently deletes an account or changes a mandate.
function createAccountDeletionRequests({ database, verifyPassword, identityRemoved, notifyAdmin, sendConfirmation, now = Date.now }) {
  const actorKey = actor => {
    if (!actor || !['customer', 'merchant', 'field_manager', 'staff', 'account_head'].includes(actor.role) || !/^[a-zA-Z0-9_-]{1,128}$/.test(actor.id || '')) throw fail(403, 'Account deletion is not available for this account.');
    return actor.role + '_' + actor.id;
  };
  async function current(actor) {
    const db = await database(), index = await db.collection(INDEX).doc(actorKey(actor)).get();
    if (!index.exists) return null;
    const row = await db.collection(REQUESTS).doc(index.data().requestId).get();
    return row.exists ? row.data() : null;
  }
  async function get(actor) { return { request: publicRequest(await current(actor)), processingDays: 7 }; }
  async function submit(actor, body = {}) {
    const key = actorKey(actor);
    if (body.confirmation !== 'DELETE' || body.understood !== true) throw fail(400, 'Confirm that you want to delete your entire account and associated personal data.');
    if (typeof body.password !== 'string' || !body.password || body.password.length > 256 || !await verifyPassword(actor, body.password)) throw fail(400, 'Your current password was not accepted.');
    const email = String(body.confirmationEmail || '').trim().toLowerCase();
    if (email && (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) throw fail(400, 'Enter a valid confirmation email or leave it blank.');
    const db = await database(), index = db.collection(INDEX).doc(key);
    const token = crypto.randomBytes(32).toString('hex'), digest = crypto.createHash('sha256').update(token).digest('hex');
    const result = await db.runTransaction(async tx => {
      const previous = await tx.get(index);
      const prior = previous.exists ? await tx.get(db.collection(REQUESTS).doc(previous.data().requestId)) : null;
      const old = prior?.exists ? prior.data() : null;
      const created = !active(old), id = created ? crypto.randomUUID() : old.id;
      const row = created ? { id, reference: 'AE-DEL-' + id.slice(0, 8).toUpperCase(), actorId: actor.id, actorRole: actor.role, merchantId: actor.merchantId || null, name: actor.name || '', phone: actor.phone || '', email, status: 'pending', createdAt: now(), dueAt: now() + 7 * DAY, updatedAt: now() } : old;
      if (created) {
        tx.set(db.collection(REQUESTS).doc(id), row);
        tx.set(index, { requestId: id, updatedAt: now() });
      }
      tx.set(db.collection(RECEIPTS).doc(digest), { requestId: id, expiresAt: now() + 90 * DAY });
      return { row, created };
    });
    if (result.created && notifyAdmin) { try { await notifyAdmin(result.row); } catch { /* The durable Admin queue remains authoritative. */ } }
    return { request: publicRequest(result.row), receiptToken: token, processingDays: 7 };
  }
  async function cancel(actor, body = {}) {
    if (body.confirmation !== 'CANCEL' || typeof body.password !== 'string' || !body.password || body.password.length > 256 || !await verifyPassword(actor, body.password)) throw fail(400, 'Confirm cancellation with your current password.');
    const db = await database(), indexRef = db.collection(INDEX).doc(actorKey(actor));
    const row = await db.runTransaction(async tx => {
      const index = await tx.get(indexRef);
      if (!index.exists) throw fail(404, 'No deletion request was found.');
      const ref = db.collection(REQUESTS).doc(index.data().requestId);
      const snap = await tx.get(ref), old = snap.data();
      if (!snap.exists || old.actorId !== actor.id || old.actorRole !== actor.role) throw fail(404, 'No deletion request was found.');
      if (old.status === 'cancelled') return old;
      if (old.status !== 'pending') throw fail(409, 'This request is already being processed and cannot be cancelled.');
      const value = { ...old, status: 'cancelled', updatedAt: now(), name: null, phone: null, email: null };
      tx.set(ref, value); return value;
    });
    return { request: publicRequest(row), processingDays: 7 };
  }
  async function receipt(token) {
    if (!/^[a-f0-9]{64}$/.test(token || '')) throw fail(404, 'Deletion receipt not found.');
    const db = await database(), ref = await db.collection(RECEIPTS).doc(crypto.createHash('sha256').update(token).digest('hex')).get();
    if (!ref.exists || ref.data().expiresAt <= now()) throw fail(404, 'Deletion receipt has expired or is unavailable.');
    const row = await db.collection(REQUESTS).doc(ref.data().requestId).get();
    if (!row.exists) throw fail(404, 'Deletion receipt not found.');
    return { request: publicRequest(row.data()), processingDays: 7 };
  }
  async function list(status = 'all') {
    if (!['all', 'pending', 'processing', 'completed', 'cancelled'].includes(status)) throw fail(400, 'Select a valid request status.');
    const db = await database(), page = await db.collection(REQUESTS).orderBy('createdAt', 'desc').limit(200).get();
    return { requests: page.docs.map(doc => doc.data()).filter(row => status === 'all' || row.status === status).map(row => ({ ...row, overdue: active(row) && row.dueAt < now() })), processingDays: 7 };
  }
  async function notifyCompletion(id) {
    const db = await database(), ref = db.collection(REQUESTS).doc(id);
    const row = (await ref.get()).data();
    if (!row || row.status !== 'completed') throw fail(409, 'Complete deletion before sending confirmation.');
    if (!row.email || row.confirmationSentAt) return;
    try {
      if (!sendConfirmation) throw Error('Email delivery is unavailable');
      await sendConfirmation(row);
      await ref.set({ confirmationSentAt: now(), email: null, confirmationError: null }, { merge: true });
    } catch {
      await ref.set({ confirmationError: 'Email confirmation is pending. Retry delivery; the saved receipt already confirms completion.' }, { merge: true });
    }
  }
  async function update(adminId, id, body = {}) {
    if (!/^[a-f0-9-]{36}$/.test(id || '')) throw fail(400, 'Invalid request.');
    const db = await database(), ref = db.collection(REQUESTS).doc(id), snap = await ref.get(), old = snap.data();
    if (!snap.exists) throw fail(404, 'Deletion request not found.');
    if (!['processing', 'completed'].includes(body.status)) throw fail(400, 'Choose processing or completed.');
    if (body.status === 'completed') {
      if (body.dataRemoved !== true || body.retentionReviewed !== true || !String(body.retainedInfo || '').trim() || (old.actorRole === 'merchant' && body.billingStopped !== true)) throw fail(400, 'Confirm removal of personal data/content, lawful retention review and any recurring billing cancellation, and explain what was retained.');
      if (!await identityRemoved(old)) throw fail(409, 'The sign-in identity still exists. Remove the account and associated data before marking this request completed.');
    }
    const row = await db.runTransaction(async tx => {
      const current = (await tx.get(ref)).data();
      if (!active(current)) throw fail(409, 'This request is no longer awaiting processing.');
      const value = { ...current, status: body.status, updatedAt: now(), processedBy: adminId };
      if (body.status === 'completed') Object.assign(value, { completedAt: now(), retainedInfo: String(body.retainedInfo || 'No personal data retained apart from the minimal deletion-request audit.').slice(0, 2000), dataRemoved: true, retentionReviewed: true, billingStopped: old.actorRole === 'merchant' ? true : null, name: null, phone: null });
      tx.set(ref, value); return value;
    });
    if (row.status === 'completed') await notifyCompletion(id);
    return { request: publicRequest(row) };
  }
  return { get, submit, cancel, receipt, list, update, notifyCompletion };
}

function registerAccountDeletionRequests(app, service, { customerAuth, profileAuth, adminRole }) {
  const actor = req => req.customer ? { id: req.customer.id, role: 'customer', name: req.customer.name, phone: req.customer.phone, email: req.customer.email } : { id: req.auth.profile.id, role: req.auth.profile.role, merchantId: req.auth.profile.merchant_id, name: req.auth.profile.full_name, email: req.auth.user.email };
  const wrap = fn => async (req, res) => { res.set('Cache-Control', 'no-store'); try { return res.json(await fn(req)); } catch (e) { return res.status(e.status || 503).json({ error: e.status ? e.message : 'Account deletion is temporarily unavailable. Please retry.' }); } };
  for (const [prefix, auth] of [['customer', customerAuth], ['profile', profileAuth]]) {
    app.get('/api/' + prefix + '/deletion-request', auth, wrap(req => service.get(actor(req))));
    app.post('/api/' + prefix + '/deletion-request', auth, wrap(req => service.submit(actor(req), req.body)));
    app.delete('/api/' + prefix + '/deletion-request', auth, wrap(req => service.cancel(actor(req), req.body)));
  }
  app.get('/api/account-deletion-receipt', wrap(req => service.receipt(req.headers.authorization?.replace(/^Bearer\s+/i, '') || '')));
  app.get('/api/admin/deletion-requests', profileAuth, adminRole, wrap(req => service.list(req.query.status || 'all')));
  app.patch('/api/admin/deletion-requests/:id', profileAuth, adminRole, wrap(req => service.update(req.auth.profile.id, req.params.id, req.body)));
  app.post('/api/admin/deletion-requests/:id/confirmation', profileAuth, adminRole, wrap(async req => { if (!/^[a-f0-9-]{36}$/.test(req.params.id)) throw fail(400, 'Invalid request.'); await service.notifyCompletion(req.params.id); return { success: true }; }));
}
module.exports = { createAccountDeletionRequests, registerAccountDeletionRequests, publicRequest, REQUESTS, INDEX, RECEIPTS };
