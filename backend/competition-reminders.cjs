const crypto = require('node:crypto');
const CAMPAIGN_ID = 'competition-2026-day04-23';
const ENDPOINT = 'https://www.affiliateae.co.in/api/internal/competition-reminders';
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const indiaDate = now => new Date(now.getTime() + 330 * 60000).toISOString().slice(0, 10);

function dayFor(config, now) {
  const date = indiaDate(now);
  const elapsed = Math.floor((Date.parse(date) - Date.parse(config.startDate)) / 86400000);
  return config.days?.find(day => day.day === config.startDay + elapsed && day.date === date) || null;
}
function readyAt(morning) {
  const finished = Date.parse(morning?.finished_at || '');
  return morning?.completed === true && Number.isFinite(finished) ? finished + 5 * 60000 : null;
}

async function collectRecipients({ db, supabase, getTarget }) {
  const recipients = [];
  let after = null;
  do {
    let query = supabase.from('profiles').select('id,role,merchant_id,push_token,push_enabled').eq('role', 'merchant').order('id').limit(500);
    if (after) query = query.gt('id', after);
    const result = await query;
    if (result.error) throw Error('Merchant audience unavailable');
    for (const profile of result.data || []) {
      const target = await getTarget(profile.id, profile);
      // The authoritative Supabase role determines the audience, never a legacy token role.
      recipients.push({ id: profile.id, role: 'merchant', token: target.push_token, enabled: target.push_enabled !== false, merchantId: profile.merchant_id || null });
    }
    after = result.data?.length === 500 ? result.data.at(-1).id : null;
  } while (after);
  const staff = await db.collection('ae_counter_staff').where('enabled', '==', true).get();
  for (const doc of staff.docs) {
    const row = doc.data();
    recipients.push({ id: doc.id, role: 'counter_staff', token: row.push_token, enabled: row.push_enabled !== false && !row.mustChangePassword, merchantId: row.merchantId || null });
  }
  return recipients;
}

function pushMessage(recipient, day, token) {
  const url = recipient.role === 'counter_staff' ? '/counter' : '/dashboard';
  return {
    token,
    notification: { title: day.title, body: day.body, imageUrl: day.imageUrl },
    data: { type: 'announcement', campaignId: CAMPAIGN_ID, day: String(day.day), imageUrl: day.imageUrl, url: url + '?viewImage=' + encodeURIComponent(day.imageUrl), push_only: 'false' },
    android: { priority: 'high', ttl: 12 * 60 * 60 * 1000, notification: { channelId: 'ae_notifications', sound: 'default', imageUrl: day.imageUrl, tag: CAMPAIGN_ID + '-day-' + day.day } },
    apns: { payload: { aps: { sound: 'default', 'mutable-content': 1 } }, fcmOptions: { imageUrl: day.imageUrl } },
    webpush: { notification: { image: day.imageUrl } },
  };
}

async function runCompetition({ db, supabase, getTarget, messaging, now = () => new Date(), immediate = false }) {
  const configRef = db.collection('ae_competition_reminder_campaigns').doc(CAMPAIGN_ID);
  const configDoc = await configRef.get();
  const config = configDoc.exists ? configDoc.data() : null;
  if (!config || config.enabled !== true) return { status: 'disabled' };
  const instant = now(), day = dayFor(config, instant);
  if (!day) return { status: 'outside_campaign' };
  if (!/^https:\/\/storage\.googleapis\.com\/ae-app-media-storage-2026\/announcements\//.test(day.imageUrl || '')) throw Error('Unapproved campaign image');
  let dueAt = null;
  if (immediate) {
    if (day.day !== config.startDay || indiaDate(instant) !== config.startDate) throw Error('Immediate delivery is only allowed for the approved first day');
  } else {
    // Day 4 is exclusively the explicit manual send, never a scheduler catch-up.
    if (day.day === config.startDay) return { status: 'first_day_manual_only' };
    const morning = await db.collection('ae_merchant_daily_reminder_runs').doc(day.date + '-morning').get();
    dueAt = readyAt(morning.exists ? morning.data() : null);
    if (dueAt === null || instant.getTime() < dueAt) return { status: 'waiting_for_morning_plus_five_minutes', day: day.day };
  }
  const runRef = configRef.collection('runs').doc('day-' + day.day);
  const claim = await db.runTransaction(async tx => {
    const snapshot = await tx.get(runRef), row = snapshot.exists ? snapshot.data() : {};
    if (row.status === 'completed') return 'completed';
    if (row.status === 'sending' && Date.parse(row.leaseUntil || '') > instant.getTime()) return 'busy';
    tx.set(runRef, { day: day.day, date: day.date, title: day.title, body: day.body, imageUrl: day.imageUrl, status: 'sending', startedAt: row.startedAt || instant.toISOString(), leaseUntil: new Date(instant.getTime() + 10 * 60000).toISOString(), ...(dueAt ? { dueAt: new Date(dueAt).toISOString() } : {}) }, { merge: true });
    return 'claimed';
  });
  if (claim !== 'claimed') return { status: claim, day: day.day };
  const counts = { merchants: 0, counterStaff: 0, accepted: 0, failedOrUnconfirmed: 0, disabled: 0, missingToken: 0, duplicate: 0, inboxes: 0 };
  try {
    const recipients = await collectRecipients({ db, supabase, getTarget });
    const createdAt = instant.toISOString(), itemId = CAMPAIGN_ID + '-day-' + day.day;
    await db.collection('ae_merchant_announcements').doc(itemId).set({ title: day.title, body: day.body, image_url: day.imageUrl, target: 'merchants', url: '/dashboard?viewImage=' + encodeURIComponent(day.imageUrl), campaign_id: CAMPAIGN_ID, day: day.day, created_at: require('firebase-admin/firestore').Timestamp.fromDate(instant) });
    for (const recipient of recipients) {
      counts[recipient.role === 'merchant' ? 'merchants' : 'counterStaff']++;
      if (recipient.role === 'merchant') {
        await db.collection('ae_profile_notification_inboxes').doc(recipient.id).collection('items').doc(itemId).set({ title: day.title, body: day.body, image_url: day.imageUrl, target_url: '/dashboard?viewImage=' + encodeURIComponent(day.imageUrl), event_type: 'admin_broadcast', entity_id: itemId, read_at: null, created_at: createdAt });
        counts.inboxes++;
      }
      if (!recipient.enabled) { counts.disabled++; continue; }
      if (!recipient.token) { counts.missingToken++; continue; }
      const delivery = runRef.collection('deliveries').doc(hash(recipient.token));
      try { await delivery.create({ recipientId: recipient.id, role: recipient.role, status: 'sending', createdAt }); }
      catch (error) { if (error.code === 6 || error.code === 'already-exists') { counts.duplicate++; continue; } throw error; }
      // Reserve before FCM. An ambiguous failure is logged, never automatically resent.
      let accepted = false;
      try { await messaging.send(pushMessage(recipient, day, recipient.token)); accepted = true; } catch { /* Do not expose tokens or phone numbers in logs. */ }
      counts[accepted ? 'accepted' : 'failedOrUnconfirmed']++;
      await delivery.set({ status: accepted ? 'accepted' : 'failed_or_unconfirmed', finishedAt: now().toISOString() }, { merge: true });
    }
    await db.collection('ae_notification_history').doc(itemId).set({ title: day.title, body: day.body, image_url: day.imageUrl, target: 'merchants_and_counter_staff', target_summary: 'Merchants and counter staff only', push_only: false, campaign_id: CAMPAIGN_ID, day: day.day, scheduled_id: itemId, delivered: counts.accepted, failed: counts.failedOrUnconfirmed, total: counts.accepted + counts.failedOrUnconfirmed, sent_at: require('firebase-admin/firestore').Timestamp.fromDate(instant), ...counts });
    await runRef.set({ status: 'completed', finishedAt: now().toISOString(), counts }, { merge: true });
    return { status: 'completed', day: day.day, date: day.date, counts };
  } catch (error) {
    await runRef.set({ status: 'interrupted', failedAt: now().toISOString(), counts }, { merge: true });
    throw error;
  }
}

function registerCompetitionReminders(app, deps) {
  app.post('/api/internal/competition-reminders', async (req, res) => {
    try {
      const { OAuth2Client } = require('google-auth-library');
      const ticket = await new OAuth2Client().verifyIdToken({ idToken: String(req.headers.authorization || '').replace(/^Bearer /, ''), audience: ENDPOINT });
      const identity = ticket.getPayload();
      if (!identity?.email_verified || identity.email !== '51093633292-compute@developer.gserviceaccount.com') return res.status(403).json({ error: 'Untrusted scheduler' });
    } catch { return res.status(401).json({ error: 'Scheduler authentication required' }); }
    try {
      const db = await deps.firestore();
      const { getMessaging } = require('firebase-admin/messaging');
      res.json(await runCompetition({ ...deps, db, messaging: getMessaging() }));
    } catch { res.status(503).json({ error: 'Competition reminder processing unavailable. Check delivery records before retrying.' }); }
  });
}
module.exports = { CAMPAIGN_ID, ENDPOINT, indiaDate, dayFor, readyAt, collectRecipients, pushMessage, runCompetition, registerCompetitionReminders };
