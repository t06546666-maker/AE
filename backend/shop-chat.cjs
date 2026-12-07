const crypto = require('node:crypto');

function registerShopChat(app, { auth, customerAuth, merchantRole, database, supabase, pushCustomer, pushMerchant, cleanText }) {
  const clean = typeof cleanText === 'function'
    ? cleanText
    : (v, max = 1000) => String(v || '').replace(/\s+/g, ' ').trim().slice(0, max);

  const validUuid = (id) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(id || ''));

  const threadDocId = (merchantId, customerId) =>
    crypto.createHash('sha256').update(`${merchantId}:${customerId}`).digest('hex');

  async function loadShop(merchantId) {
    if (!validUuid(merchantId)) {
      throw Object.assign(new Error('Invalid merchant ID.'), { status: 400 });
    }
    const { data, error } = await supabase
      .from('active_merchants')
      .select('id, name, phone, merchant_categories(name)')
      .eq('id', merchantId)
      .maybeSingle();
    if (error) throw new Error('Shop lookup unavailable.');
    if (!data) throw Object.assign(new Error('Shop not found.'), { status: 404 });
    return data;
  }

  async function isChatEnabled(db, merchantId) {
    try {
      const snap = await db.collection('ae_merchant_profile_settings').doc(merchantId).get();
      if (snap.exists && snap.data()?.chat_enabled === false) return false;
    } catch {
      /* default enabled if profile settings doc missing */
    }
    return true;
  }

  // ==================== CUSTOMER ROUTES ====================

  app.get('/api/customer/shop-chats', customerAuth, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      const db = await database();
      const snap = await db.collection('ae_shop_chats')
        .where('customerId', '==', req.customer.id)
        .limit(100)
        .get();
      const threads = snap.docs
        .map((d) => {
          const { customerPhone: _hiddenPhone, ...rest } = d.data() || {};
          return { id: d.id, ...rest };
        })
        .sort((a, b) => Number(b.updatedAt || 0) - Number(a.updatedAt || 0));
      const byCustomer = new Map(threads.map((t) => [t.customerId, t]));
      let customers = [];
      try {
        const cmRes = await supabase
          .from('customer_merchants')
          .select('customer_id,joined_at,customers(id,customer_code,name)')
          .eq('merchant_id', merchantId)
          .order('joined_at', { ascending: false })
          .limit(1000);
        if (!cmRes.error && Array.isArray(cmRes.data)) {
          const seen = new Set();
          for (const row of cmRes.data) {
            const c = row.customers;
            if (!c?.id || seen.has(c.id)) continue;
            seen.add(c.id);
            const t = byCustomer.get(c.id);
            customers.push({
              id: c.id,
              customerCode: c.customer_code || null,
              name: c.name || 'AE Customer',
              hasThread: Boolean(t),
              lastMessage: t?.lastMessage || '',
              lastSenderRole: t?.lastSenderRole || null,
              updatedAt: t?.updatedAt || null,
              unreadForMerchant: Number(t?.unreadForMerchant || 0),
            });
          }
        }
      } catch {
        /* fallback cleanly if customer list unavailable */
      }
      for (const t of threads) {
        if (!customers.some((c) => c.id === t.customerId)) {
          customers.push({
            id: t.customerId,
            customerCode: t.customerCode || null,
            name: t.customerName || 'AE Customer',
            hasThread: true,
            lastMessage: t.lastMessage || '',
            lastSenderRole: t.lastSenderRole || null,
            updatedAt: t.updatedAt || null,
            unreadForMerchant: Number(t.unreadForMerchant || 0),
          });
        }
      }
      return res.json({ threads, customers });
    } catch {
      return res.status(503).json({ error: 'Shop chats are temporarily unavailable.' });
    }
  });

  app.get('/api/customer/shop-chats/:merchantId', customerAuth, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      const shop = await loadShop(req.params.merchantId);
      const db = await database();
      const enabled = await isChatEnabled(db, shop.id);
      if (!enabled) {
        return res.json({ enabled: false, shop: { id: shop.id, name: shop.name }, messages: [] });
      }
      const tid = threadDocId(shop.id, req.customer.id);
      const threadRef = db.collection('ae_shop_chats').doc(tid);
      const [threadSnap, msgSnap] = await Promise.all([
        threadRef.get(),
        threadRef.collection('messages').orderBy('createdAt', 'asc').limit(100).get(),
      ]);
      if (threadSnap.exists && Number(threadSnap.data()?.unreadForCustomer || 0) > 0) {
        void threadRef.set({ unreadForCustomer: 0 }, { merge: true }).catch(() => {});
      }
      return res.json({
        enabled: true,
        shop: {
          id: shop.id,
          name: shop.name,
          category: shop.merchant_categories?.name || '',
          phone: shop.phone || '',
        },
        messages: msgSnap.docs.map((d) => ({ id: d.id, ...d.data() })),
      });
    } catch (e) {
      return res.status(e.status || 503).json({ error: e.message || 'Shop chat is temporarily unavailable.' });
    }
  });

  app.post('/api/customer/shop-chats/:merchantId', customerAuth, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      const shop = await loadShop(req.params.merchantId);
      const message = clean(req.body?.message, 1000);
      if (!message) return res.status(400).json({ error: 'Enter a message to send.' });

      const db = await database();
      if (!(await isChatEnabled(db, shop.id))) {
        return res.status(403).json({ error: 'Chat is currently disabled for this shop.' });
      }

      const now = Date.now();
      const tid = threadDocId(shop.id, req.customer.id);
      const threadRef = db.collection('ae_shop_chats').doc(tid);
      const msgRef = threadRef.collection('messages').doc();

      const msgPayload = {
        message,
        role: 'customer',
        senderName: req.customer.name || 'Customer',
        createdAt: now,
        reported: false,
      };

      await db.runTransaction(async (tx) => {
        const snap = await tx.get(threadRef);
        const prevUnread = snap.exists ? Number(snap.data()?.unreadForMerchant || 0) : 0;
        tx.set(
          threadRef,
          {
            id: tid,
            merchantId: shop.id,
            merchantName: shop.name,
            merchantCategory: shop.merchant_categories?.name || '',
            merchantPhone: shop.phone || '',
            customerId: req.customer.id,
            customerCode: req.customer.customer_code || null,
            customerName: req.customer.name || 'AE Customer',
            customerPhone: req.customer.phone || '',
            lastMessage: message.slice(0, 160),
            lastSenderRole: 'customer',
            updatedAt: now,
            unreadForMerchant: prevUnread + 1,
          },
          { merge: true }
        );
        tx.set(msgRef, msgPayload);
      });

      if (pushMerchant) {
        const who = req.customer.name || 'A customer';
        void pushMerchant(
          shop.id,
          `Message from ${who}`,
          message.slice(0, 140),
          { url: `/shop-chats?customerId=${req.customer.id}`, type: 'shop_chat', customerId: req.customer.id }
        );
      }

      return res.status(201).json({ id: msgRef.id, ...msgPayload });
    } catch (e) {
      return res.status(e.status || 503).json({ error: e.message || 'Message could not be sent.' });
    }
  });

  // ==================== MERCHANT ROUTES ====================

  app.get('/api/merchant/shop-chats', auth, merchantRole, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      const merchantId = req.auth.profile.merchant_id;
      if (!validUuid(merchantId)) return res.status(403).json({ error: 'Merchant access required.' });
      const db = await database();
      const snap = await db.collection('ae_shop_chats')
        .where('merchantId', '==', merchantId)
        .limit(100)
        .get();
      const threads = snap.docs
        .map((d) => {
          const { customerPhone: _hiddenPhone, ...rest } = d.data() || {};
          return { id: d.id, ...rest };
        })
        .sort((a, b) => Number(b.updatedAt || 0) - Number(a.updatedAt || 0));
      const byCustomer = new Map(threads.map((t) => [t.customerId, t]));
      let customers = [];
      try {
        const cmRes = await supabase
          .from('customer_merchants')
          .select('customer_id,joined_at,customers(id,customer_code,name)')
          .eq('merchant_id', merchantId)
          .order('joined_at', { ascending: false })
          .limit(1000);
        if (!cmRes.error && Array.isArray(cmRes.data)) {
          const seen = new Set();
          for (const row of cmRes.data) {
            const c = row.customers;
            if (!c?.id || seen.has(c.id)) continue;
            seen.add(c.id);
            const t = byCustomer.get(c.id);
            customers.push({
              id: c.id,
              customerCode: c.customer_code || null,
              name: c.name || 'AE Customer',
              hasThread: Boolean(t),
              lastMessage: t?.lastMessage || '',
              lastSenderRole: t?.lastSenderRole || null,
              updatedAt: t?.updatedAt || null,
              unreadForMerchant: Number(t?.unreadForMerchant || 0),
            });
          }
        }
      } catch {
        /* fallback cleanly if customer list unavailable */
      }
      for (const t of threads) {
        if (!customers.some((c) => c.id === t.customerId)) {
          customers.push({
            id: t.customerId,
            customerCode: t.customerCode || null,
            name: t.customerName || 'AE Customer',
            hasThread: true,
            lastMessage: t.lastMessage || '',
            lastSenderRole: t.lastSenderRole || null,
            updatedAt: t.updatedAt || null,
            unreadForMerchant: Number(t.unreadForMerchant || 0),
          });
        }
      }
      return res.json({ threads, customers });
    } catch {
      return res.status(503).json({ error: 'Customer chats are temporarily unavailable.' });
    }
  });

  app.get('/api/merchant/shop-chats/:customerId', auth, merchantRole, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      const merchantId = req.auth.profile.merchant_id;
      const customerId = String(req.params.customerId || '').trim();
      if (!validUuid(merchantId) || !validUuid(customerId)) {
        return res.status(400).json({ error: 'Invalid chat participant.' });
      }
      const db = await database();
      const tid = threadDocId(merchantId, customerId);
      const threadRef = db.collection('ae_shop_chats').doc(tid);
      const [threadSnap, msgSnap] = await Promise.all([
        threadRef.get(),
        threadRef.collection('messages').orderBy('createdAt', 'asc').limit(100).get(),
      ]);
      if (threadSnap.exists && Number(threadSnap.data()?.unreadForMerchant || 0) > 0) {
        void threadRef.set({ unreadForMerchant: 0 }, { merge: true }).catch(() => {});
      }
      let thread = threadSnap.exists
        ? (() => {
            const { customerPhone: _hiddenPhone, ...rest } = threadSnap.data() || {};
            return { id: threadSnap.id, ...rest };
          })()
        : null;
      if (!thread) {
        try {
          const { data: cust } = await supabase
            .from('customers')
            .select('id, customer_code, name')
            .eq('id', customerId)
            .maybeSingle();
          if (cust) {
            thread = {
              id: tid,
              merchantId,
              customerId: cust.id,
              customerCode: cust.customer_code || null,
              customerName: cust.name || 'AE Customer',
            };
          }
        } catch {
          /* ignore customer fallback error */
        }
      }
      return res.json({
        thread,
        messages: msgSnap.docs.map((d) => ({ id: d.id, ...d.data() })),
      });
    } catch {
      return res.status(503).json({ error: 'Chat messages are unavailable.' });
    }
  });

  app.post('/api/merchant/shop-chats/:customerId', auth, merchantRole, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      const merchantId = req.auth.profile.merchant_id;
      const customerId = String(req.params.customerId || '').trim();
      if (!validUuid(merchantId) || !validUuid(customerId)) {
        return res.status(400).json({ error: 'Invalid customer chat target.' });
      }
      const message = clean(req.body?.message, 1000);
      if (!message) return res.status(400).json({ error: 'Enter a reply message.' });

      const shop = await loadShop(merchantId);
      const { data: customer } = await supabase
        .from('customers')
        .select('id, customer_code, name, phone')
        .eq('id', customerId)
        .maybeSingle();
      if (!customer) return res.status(404).json({ error: 'Customer not found.' });

      const db = await database();
      const now = Date.now();
      const tid = threadDocId(merchantId, customerId);
      const threadRef = db.collection('ae_shop_chats').doc(tid);
      const msgRef = threadRef.collection('messages').doc();

      const msgPayload = {
        message,
        role: 'merchant',
        senderName: shop.name || 'Merchant',
        createdAt: now,
        reported: false,
      };

      await db.runTransaction(async (tx) => {
        const snap = await tx.get(threadRef);
        const prevUnread = snap.exists ? Number(snap.data()?.unreadForCustomer || 0) : 0;
        tx.set(
          threadRef,
          {
            id: tid,
            merchantId: shop.id,
            merchantName: shop.name,
            customerId: customer.id,
            customerCode: customer.customer_code || null,
            customerName: customer.name || 'AE Customer',
            customerPhone: customer.phone || '',
            lastMessage: message.slice(0, 160),
            lastSenderRole: 'merchant',
            updatedAt: now,
            unreadForMerchant: 0,
            unreadForCustomer: prevUnread + 1,
          },
          { merge: true }
        );
        tx.set(msgRef, msgPayload);
      });

      if (pushCustomer) {
        void pushCustomer(
          customer.id,
          `${shop.name} replied`,
          message.slice(0, 140),
          { url: `/customer/chats?merchantId=${shop.id}`, type: 'shop_chat_reply', merchantId: shop.id }
        );
      }

      return res.status(201).json({ id: msgRef.id, ...msgPayload });
    } catch (e) {
      return res.status(e.status || 503).json({ error: e.message || 'Reply could not be sent.' });
    }
  });
}

module.exports = { registerShopChat };
