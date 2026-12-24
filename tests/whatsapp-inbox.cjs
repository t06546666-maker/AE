const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const express = require('express');
const {
  createWhatsAppInboxService,
  canonicalPhone,
  verifyMetaWebhookSignature,
  computeWindowInfo,
  summarizeInboundMessage,
  CONVERSATIONS_COL,
  MESSAGE_INDEX_COL,
  WINDOW_MS,
} = require('../backend/whatsapp-inbox.cjs');

function createFakeFirestore() {
  const store = new Map(); // path -> object
  const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

  function makeDocRef(docPath) {
    return {
      path: docPath,
      id: docPath.split('/').pop(),
      async get() {
        const exists = store.has(docPath);
        return { id: this.id, exists, data: () => (exists ? clone(store.get(docPath)) : undefined) };
      },
      async set(data, opts = {}) {
        if (opts.merge && store.has(docPath)) {
          store.set(docPath, { ...store.get(docPath), ...clone(data) });
        } else {
          store.set(docPath, clone(data));
        }
      },
      async update(data) {
        if (!store.has(docPath)) throw new Error(`Missing doc ${docPath}`);
        store.set(docPath, { ...store.get(docPath), ...clone(data) });
      },
      collection(subName) {
        return makeCol(`${docPath}/${subName}`);
      },
    };
  }

  function docsInCol(colPath) {
    const prefix = `${colPath}/`;
    const out = [];
    for (const [k, v] of store.entries()) {
      if (!k.startsWith(prefix)) continue;
      const rest = k.slice(prefix.length);
      if (rest.includes('/')) continue; // direct children only
      out.push({ id: rest, data: () => clone(v), ref: makeDocRef(k) });
    }
    return out;
  }

  function makeQuery(colPath, filters = [], order = null, max = null) {
    return {
      where(field, op, val) {
        return makeQuery(colPath, [...filters, { field, op, val }], order, max);
      },
      orderBy(field, dir = 'asc') {
        return makeQuery(colPath, filters, { field, dir }, max);
      },
      limit(n) {
        return makeQuery(colPath, filters, order, n);
      },
      async get() {
        let docs = docsInCol(colPath).filter((d) => {
          const data = d.data();
          return filters.every(({ field, op, val }) => {
            if (op === '>') return Number(data[field] || 0) > Number(val);
            if (op === '==') return data[field] === val;
            return true;
          });
        });
        if (order) {
          docs.sort((a, b) => {
            const av = a.data()[order.field] ?? 0;
            const bv = b.data()[order.field] ?? 0;
            return order.dir === 'desc' ? bv - av : av - bv;
          });
        }
        if (max != null) docs = docs.slice(0, max);
        return { docs, size: docs.length, empty: docs.length === 0 };
      },
    };
  }

  function makeCol(colPath) {
    return {
      doc: (id) => makeDocRef(`${colPath}/${id || crypto.randomUUID()}`),
      where: (f, o, v) => makeQuery(colPath).where(f, o, v),
      orderBy: (f, d) => makeQuery(colPath).orderBy(f, d),
      limit: (n) => makeQuery(colPath).limit(n),
    };
  }

  return {
    store,
    collection: (name) => makeCol(name),
    async runTransaction(fn) {
      const tx = {
        get: (ref) => ref.get(),
        set: (ref, data, opts) => ref.set(data, opts),
        update: (ref, data) => ref.update(data),
      };
      return fn(tx);
    },
  };
}

function createFakeSupabase(customers, memberships, orders) {
  const storageMap = new Map();
  return {
    storageMap,
    storage: {
      async createBucket() { return { error: null }; },
      from: () => ({
        async upload(p, buf, opts) {
          storageMap.set(p, { buffer: Buffer.from(buf), contentType: opts.contentType });
          return { error: null };
        },
        async download(p) {
          const item = storageMap.get(p);
          if (!item) return { data: null, error: { message: 'Not found' } };
          return {
            error: null,
            data: {
              type: item.contentType,
              async arrayBuffer() { return item.buffer; },
            },
          };
        },
      }),
    },
    from(table) {
      let rows = table === 'customers' ? [...customers] : table === 'customer_merchants' ? [...memberships] : [...orders];
      const builder = {
        select() { return builder; },
        eq(col, val) { rows = rows.filter((r) => r[col] === val); return builder; },
        in(col, vals) { rows = rows.filter((r) => vals.includes(r[col])); return builder; },
        or(expr) {
          const terms = expr.split(',').map((t) => {
            const parts = t.split('.ilike.');
            return { col: parts[0], needle: (parts[1] || '').replace(/%/g, '').toLowerCase() };
          });
          rows = rows.filter((r) => terms.some((t) => String(r[t.col] || '').toLowerCase().includes(t.needle)));
          return builder;
        },
        order() { return builder; },
        limit(n) { rows = rows.slice(0, n); return builder; },
        async maybeSingle() { return { data: rows[0] || null, error: null }; },
        then(resolve, reject) { return Promise.resolve({ data: rows, error: null }).then(resolve, reject); },
      };
      return builder;
    },
  };
}

async function run() {
  // 1. Phone normalization
  assert.equal(canonicalPhone('9876543210'), '919876543210');
  assert.equal(canonicalPhone('+91 98765 43210'), '919876543210');
  assert.equal(canonicalPhone('+971501234567'), '971501234567');
  assert.equal(canonicalPhone('123'), '');

  // 2. Webhook signature verification
  const secret = 'test_app_secret_123';
  const rawBody = Buffer.from(JSON.stringify({ entry: [] }));
  const goodSig = `sha256=${crypto.createHmac('sha256', secret).update(rawBody).digest('hex')}`;
  assert.equal(verifyMetaWebhookSignature(rawBody, goodSig, secret), true);
  assert.equal(verifyMetaWebhookSignature(rawBody, 'sha256=deadbeef', secret), false);
  assert.equal(verifyMetaWebhookSignature(rawBody, goodSig, 'wrong_secret'), false);
  assert.equal(verifyMetaWebhookSignature(null, goodSig, secret), false);

  // 3. 24-hour window helper
  const now = Date.now();
  assert.equal(computeWindowInfo(now - 1000, now).windowOpen, true);
  assert.equal(computeWindowInfo(now - WINDOW_MS - 1000, now).windowOpen, false);
  assert.equal(computeWindowInfo(null, now).windowOpen, false);

  // 4. Inbound media summaries
  assert.equal(summarizeInboundMessage({ type: 'text', text: { body: 'Hello AE' } }).text, 'Hello AE');
  assert.equal(summarizeInboundMessage({ type: 'audio', audio: { id: 'a1', voice: true, mime_type: 'audio/ogg; codecs=opus' } }).text, 'Voice message');
  assert.equal(summarizeInboundMessage({ type: 'document', document: { id: 'd1', filename: 'bill.pdf', mime_type: 'application/pdf' } }).text, 'bill.pdf');
  assert.equal(summarizeInboundMessage({ type: 'image', image: { id: 'i1', caption: 'My receipt', mime_type: 'image/jpeg' } }).text, 'My receipt');

  // 5. Full service integration with fake Firestore, Supabase, push, and Meta HTTP
  const db = createFakeFirestore();
  const sb = createFakeSupabase(
    [{ id: 'cust-1', customer_code: 'AE1001', name: 'Asha Nair', phone: '919876543210', email: 'asha@example.com', created_at: '2026-01-01T00:00:00Z' }],
    [{ customer_id: 'cust-1', merchant_id: 'm-1', reward_points: 245, qr_scans: 4, joined_at: '2026-01-01T00:00:00Z', merchants: { id: 'm-1', name: 'Cafe One', merchant_code: 'CF1' } }],
    [{ id: 'ord-1', customer_id: 'cust-1', order_no: 'ORD-9', merchant_id: 'm-1', amount: 500, reward_points: 50, reward_percentage: 10, source: 'manual', created_at: '2026-12-20T10:00:00Z', merchants: { id: 'm-1', name: 'Cafe One' } }],
  );
  const pushes = [];
  const metaCalls = [];
  let postAttempt = 0;
  const fakeHttp = {
    async get(url) {
      if (url.endsWith('/media-img-1')) return { data: { url: 'https://meta-media.test/img1', mime_type: 'image/jpeg' } };
      if (url === 'https://meta-media.test/img1') return { data: Buffer.from('fake-jpeg-bytes'), headers: { 'content-type': 'image/jpeg' } };
      throw new Error(`Unexpected GET ${url}`);
    },
    async post(url, payload) {
      metaCalls.push({ url, payload });
      if (url.endsWith('/media')) return { data: { id: 'uploaded-media-1' } };
      postAttempt += 1;
      if (postAttempt === 1) {
        // Simulate transient Meta HTTP 429 rate-limit to verify retry logic.
        throw Object.assign(new Error('Rate limited'), { response: { status: 429, headers: { 'retry-after': '0' }, data: { error: { code: 4, message: 'Too many calls' } } } });
      }
      return { data: { messages: [{ id: `wamid.out.${postAttempt}` }] } };
    },
  };

  const service = createWhatsAppInboxService({
    database: async () => db,
    supabase: sb,
    pushToRole: async (role, title, body, data) => { pushes.push({ role, title, body, data }); },
    getConfig: () => ({ token: 'tok', phoneId: '12345', apiVersion: 'v23.0', verifyToken: 'vt', appSecret: secret, templateLanguage: 'en', timeoutMs: 5000 }),
    getConfiguredTemplates: () => [{ name: 'welcome', language: 'en', category: 'UTILITY', bodyText: 'Welcome to AE', bodyParams: 1 }],
    httpClient: fakeHttp,
  });

  // 6. Inbound message from registered customer + duplicate retry
  const regMsg = { id: 'wamid.in.1', from: '919876543210', timestamp: String(Math.floor(now / 1000)), type: 'text', text: { body: 'Hi, checking my points' } };
  const first = await service.recordIncomingMessage(regMsg, { profile: { name: 'Asha WA' } });
  const dup = await service.recordIncomingMessage(regMsg, { profile: { name: 'Asha WA' } });
  assert.equal(first.duplicate, false);
  assert.equal(dup.duplicate, true);
  assert.equal(first.conversation.isRegisteredCustomer, true);
  assert.equal(first.conversation.customerName, 'Asha Nair');
  assert.equal(first.conversation.unreadCount, 1);
  assert.equal(pushes.length, 1, 'duplicate webhook must not send second admin push');
  assert.equal(pushes[0].role, 'admin');

  // 7. Inbound image archived to private storage bucket
  const imgMsg = { id: 'wamid.in.2', from: '919876543210', timestamp: String(Math.floor(now / 1000) + 1), type: 'image', image: { id: 'media-img-1', caption: 'Bill photo', mime_type: 'image/jpeg' } };
  const imgRes = await service.recordIncomingMessage(imgMsg, null);
  assert.equal(imgRes.duplicate, false);
  assert.equal(sb.storageMap.size, 1, 'inbound media must be archived in storage');

  // 8. Inbound message from unregistered contact
  const guestMsg = { id: 'wamid.in.3', from: '971501234567', timestamp: String(Math.floor(now / 1000)), type: 'text', text: { body: 'Hello from abroad' } };
  const guestRes = await service.recordIncomingMessage(guestMsg, { profile: { name: 'Guest User' } });
  assert.equal(guestRes.conversation.isRegisteredCustomer, false);
  assert.equal(guestRes.conversation.profileName, 'Guest User');
  assert.equal(pushes.length, 3);

  // 9. Automated outgoing message logged + status progression (no regression)
  const auto = await service.recordOutgoingMessage({
    phone: '919876543210',
    metaMessageId: 'wamid.auto.1',
    type: 'template',
    template: { name: 'welcome', language: 'en', components: [{ type: 'body', parameters: [{ type: 'text', text: 'Asha' }] }] },
    source: 'automation',
    automationType: 'registration',
    status: 'sent',
  });
  assert.equal(auto.message.source, 'automation');
  assert.equal((await service.recordStatusUpdate({ id: 'wamid.auto.1', status: 'delivered', timestamp: String(Math.floor(now / 1000) + 5) })).updated, true);
  assert.equal((await service.recordStatusUpdate({ id: 'wamid.auto.1', status: 'read', timestamp: String(Math.floor(now / 1000) + 8) })).updated, true);
  assert.equal((await service.recordStatusUpdate({ id: 'wamid.auto.1', status: 'sent', timestamp: String(Math.floor(now / 1000) + 10) })).updated, false, 'status must not regress');

  // 10. Express route tests (24h window enforcement, retry on 429, template outside window, non-admin 403)
  const app = express();
  app.use(express.json());
  const mockAuth = (req, res, next) => {
    const role = req.headers['x-test-role'] || 'admin';
    req.auth = { user: { id: 'u1', email: 'admin@ae.test' }, profile: { id: 'u1', role, full_name: 'Admin User' } };
    next();
  };
  const mockAdmin = (req, res, next) => (req.auth.profile.role === 'admin' ? next() : res.status(403).json({ error: 'Forbidden' }));
  service.registerRoutes(app, { auth: mockAuth, adminRole: mockAdmin });

  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    // Non-admin blocked
    const denied = await fetch(`${base}/api/admin/whatsapp-inbox/conversations`, { headers: { 'x-test-role': 'merchant' } });
    assert.equal(denied.status, 403);

    // Admin sees 2 conversations and matched customer points
    const detail = await fetch(`${base}/api/admin/whatsapp-inbox/conversations/919876543210`).then((r) => r.json());
    assert.equal(detail.customer.registered, true);
    assert.equal(detail.customer.totalPoints, 245);
    assert.equal(detail.customer.recentOrders.length, 1);
    assert.equal(detail.messages.length, 3);

    // Send text within 24h window (first attempt returns 429, retries and succeeds!)
    const sent = await fetch(`${base}/api/admin/whatsapp-inbox/conversations/919876543210/send`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'text', text: 'Your total balance is 245 points!' }),
    });
    assert.equal(sent.status, 200);
    const sentJson = await sent.json();
    assert.equal(sentJson.success, true);
    assert.equal(sentJson.message.source, 'admin');
    assert.equal(postAttempt, 2, 'should retry after transient 429');

    // Expire window and verify free-form text is blocked with 409 WINDOW_EXPIRED
    await db.collection(CONVERSATIONS_COL).doc('919876543210').update({ lastCustomerMessageAt: now - WINDOW_MS - 5000 });
    const blocked = await fetch(`${base}/api/admin/whatsapp-inbox/conversations/919876543210/send`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'text', text: 'Too late reply' }),
    });
    assert.equal(blocked.status, 409);
    assert.equal((await blocked.json()).code, 'WINDOW_EXPIRED');

    // Approved template allowed even after window expiry
    const tplSent = await fetch(`${base}/api/admin/whatsapp-inbox/conversations/919876543210/send`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'template', templateName: 'welcome', languageCode: 'en', bodyParams: ['Asha'] }),
    });
    assert.equal(tplSent.status, 200);

    // Mark conversation pending & read
    const upd = await fetch(`${base}/api/admin/whatsapp-inbox/conversations/919876543210/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'pending', markRead: true }),
    }).then((r) => r.json());
    assert.equal(upd.conversation.status, 'pending');
    assert.equal(upd.conversation.unreadCount, 0);

    // Media proxy streams archived inbound image
    const imgMediaUrl = detail.messages.find((m) => m.type === 'image').media.downloadUrl;
    const mediaRes = await fetch(`${base}${imgMediaUrl}`);
    assert.equal(mediaRes.status, 200);
    assert.equal(Buffer.from(await mediaRes.arrayBuffer()).toString(), 'fake-jpeg-bytes');

    // Verify Bot Auto-Reply toggle and status summary
    const statusBefore = await fetch(`${base}/api/admin/whatsapp-inbox/status`).then((r) => r.json());
    assert.equal(statusBefore.totalConversations, 2);
    assert.equal(typeof statusBefore.botAutoReplyEnabled, 'boolean');
    const toggled = await fetch(`${base}/api/admin/whatsapp-inbox/settings`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ botAutoReplyEnabled: true }),
    }).then((r) => r.json());
    assert.equal(toggled.botAutoReplyEnabled, true);
    assert.equal(await service.isBotAutoReplyEnabled(), true);

    // Verify status index created
    assert.ok(db.store.size > 0);
    assert.ok([...db.store.keys()].some((k) => k.startsWith(`${MESSAGE_INDEX_COL}/`)));
    console.log('PASS: All WhatsApp Inbox unit & integration tests passed');
  } finally {
    server.close();
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
