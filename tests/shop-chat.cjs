const assert = require('node:assert/strict');
const http = require('node:http');
const express = require('express');
const { registerShopChat } = require('../backend/shop-chat.cjs');

const SHOP_ID = '11111111-1111-4111-8111-111111111111';
const CUST_ID = '22222222-2222-4222-8222-222222222222';
const CUST2_ID = '33333333-3333-4333-8333-333333333333';

function makeMockFirestore() {
  const store = new Map();
  function collectionProxy(prefix) {
    return {
      doc(id = 'auto-' + Math.random().toString(36).slice(2, 10)) {
        const key = `${prefix}/${id}`;
        return {
          id,
          _key: key,
          async get() {
            return { exists: store.has(key), id, data: () => store.get(key) };
          },
          async set(val, opts) {
            const prev = opts?.merge && store.has(key) ? store.get(key) : {};
            store.set(key, { ...prev, ...val });
          },
          collection(sub) {
            return collectionProxy(`${key}/${sub}`);
          },
        };
      },
      where(field, op, val) {
        return {
          limit() { return this; },
          async get() {
            const docs = [];
            for (const [k, v] of store.entries()) {
              if (!k.startsWith(`${prefix}/`)) continue;
              if (k.slice(prefix.length + 1).includes('/')) continue;
              if (op === '==' && v[field] === val) docs.push({ id: k.split('/').pop(), data: () => v });
            }
            return { docs };
          },
        };
      },
      orderBy(field, dir = 'asc') {
        return {
          limit() { return this; },
          async get() {
            const docs = [];
            for (const [k, v] of store.entries()) {
              if (!k.startsWith(`${prefix}/`)) continue;
              if (k.slice(prefix.length + 1).includes('/')) continue;
              docs.push({ id: k.split('/').pop(), data: () => v });
            }
            docs.sort((a, b) => (dir === 'asc' ? a.data()[field] - b.data()[field] : b.data()[field] - a.data()[field]));
            return { docs };
          },
        };
      },
    };
  }
  return {
    collection: (name) => collectionProxy(name),
    async runTransaction(fn) {
      return fn({
        get: (ref) => ref.get(),
        set: (ref, val, opts) => ref.set(val, opts),
      });
    },
  };
}

async function run() {
  const db = makeMockFirestore();
  const pushes = [];
  const supabase = {
    from(table) {
      return {
        select() { return this; },
        eq(col, val) {
          this._id = val;
          return this;
        },
        order() { return this; },
        async limit() {
          if (table === 'customer_merchants' && this._id === SHOP_ID) {
            return {
              error: null,
              data: [
                { customer_id: CUST_ID, joined_at: '2026-12-01T10:00:00Z', customers: { id: CUST_ID, customer_code: 'CUST-1', name: 'Ravi Kumar', phone: '919876543210' } },
                { customer_id: CUST2_ID, joined_at: '2026-12-02T10:00:00Z', customers: { id: CUST2_ID, customer_code: 'CUST-2', name: 'Anas K.', phone: '919745001122' } },
              ],
            };
          }
          return { data: [], error: null };
        },
        async maybeSingle() {
          if (table === 'active_merchants' && this._id === SHOP_ID) {
            return { data: { id: SHOP_ID, name: 'AE Salon Test', phone: '919000000099', merchant_categories: { name: 'Beauty & Salon' } }, error: null };
          }
          if (table === 'customers' && this._id === CUST_ID) {
            return { data: { id: CUST_ID, customer_code: 'CUST-1', name: 'Ravi Kumar', phone: '919876543210' }, error: null };
          }
          return { data: null, error: null };
        },
      };
    },
  };

  const app = express();
  app.use(express.json());
  registerShopChat(app, {
    auth: (req, res, next) => { req.auth = { profile: { role: 'merchant', merchant_id: SHOP_ID } }; next(); },
    customerAuth: (req, res, next) => { req.customer = { id: CUST_ID, customer_code: 'CUST-1', name: 'Ravi Kumar', phone: '919876543210' }; next(); },
    merchantRole: (req, res, next) => next(),
    database: async () => db,
    supabase,
    pushCustomer: async (cid, title, body, data) => { pushes.push({ target: 'customer', cid, title, body, data }); },
    pushMerchant: async (mid, title, body, data) => { pushes.push({ target: 'merchant', mid, title, body, data }); },
  });

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  const base = `http://127.0.0.1:${server.address().port}`;

  try {
    // 1. Invalid empty message -> 400
    const badMsg = await fetch(`${base}/api/customer/shop-chats/${SHOP_ID}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: '   ' }),
    });
    assert.equal(badMsg.status, 400);

    // 2. Customer sends message -> 201 + pushMerchant
    const sent = await fetch(`${base}/api/customer/shop-chats/${SHOP_ID}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'Are slots free at 5 PM?' }),
    });
    assert.equal(sent.status, 201);
    const sentBody = await sent.json();
    assert.equal(sentBody.role, 'customer');
    assert.equal(pushes.some((p) => p.target === 'merchant' && p.mid === SHOP_ID), true);

    // 3. Merchant lists threads & replies
    const listRes = await fetch(`${base}/api/merchant/shop-chats`);
    assert.equal(listRes.status, 200);
    const listBody = await listRes.json();
    assert.equal(listBody.threads.length, 1);
    assert.equal(listBody.threads[0].customerId, CUST_ID);
    assert.equal(listBody.threads[0].customerPhone, undefined);
    assert.equal(listBody.customers.length, 2);
    assert.equal(listBody.customers.find((c) => c.id === CUST2_ID)?.phone, undefined);
    assert.equal(listBody.customers.find((c) => c.id === CUST2_ID)?.hasThread, false);

    const merchThreadRes = await fetch(`${base}/api/merchant/shop-chats/${CUST_ID}`);
    assert.equal(merchThreadRes.status, 200);
    const merchThreadBody = await merchThreadRes.json();
    assert.equal(merchThreadBody.thread?.customerPhone, undefined);

    const replyRes = await fetch(`${base}/api/merchant/shop-chats/${CUST_ID}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'Yes, 5:00 PM chair 1 is open!' }),
    });
    assert.equal(replyRes.status, 201);
    assert.equal(pushes.some((p) => p.target === 'customer' && p.cid === CUST_ID), true);

    // 4. Customer lists threads & fetches conversation in chronological order
    const custListRes = await fetch(`${base}/api/customer/shop-chats`);
    assert.equal(custListRes.status, 200);
    const custListBody = await custListRes.json();
    assert.equal(custListBody.threads.length, 1);
    assert.equal(custListBody.threads[0].merchantId, SHOP_ID);
    assert.equal(custListBody.threads[0].unreadForCustomer, 1);

    const threadRes = await fetch(`${base}/api/customer/shop-chats/${SHOP_ID}`);
    assert.equal(threadRes.status, 200);
    const threadBody = await threadRes.json();
    assert.equal(threadBody.enabled, true);
    assert.equal(threadBody.shop.phone, '919000000099');
    assert.equal(threadBody.messages.length, 2);
    assert.equal(threadBody.messages[0].role, 'customer');
    assert.equal(threadBody.messages[1].role, 'merchant');

    // 5. Explicit chat_enabled=false blocks messaging
    await db.collection('ae_merchant_profile_settings').doc(SHOP_ID).set({ chat_enabled: false });
    const blockedRes = await fetch(`${base}/api/customer/shop-chats/${SHOP_ID}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'Hello?' }),
    });
    assert.equal(blockedRes.status, 403);

    console.log('PASS: Direct customer-to-merchant shop chat tests passed');
  } finally {
    server.close();
  }
}

run().catch((e) => { console.error(e); process.exit(1); });
