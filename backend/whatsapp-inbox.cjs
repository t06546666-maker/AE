/**
 * AE WhatsApp Inbox (Server-Only)
 * Two-way Meta WhatsApp Cloud API inbox integrated into the AE Admin Dashboard.
 *
 * - Reuses existing WA_TOKEN, WA_PHONE_ID, WA_API_VERSION, WA_VERIFY_TOKEN, WA_APP_SECRET.
 * - Stores conversations and messages in Firebase Firestore with deterministic IDs
 *   (preventing duplicate messages across Meta webhook retries).
 * - Matches incoming WhatsApp numbers to AE Supabase customers (read-only).
 * - Supports text, image, document, video, audio/voice, and approved template messages.
 * - Enforces Meta's 24-hour customer service window for non-template replies.
 * - Archives media in a private Supabase Storage bucket and streams strictly to admins.
 * - Never exposes Meta access tokens or app secrets to the client.
 */

const crypto = require('node:crypto');
const axios = require('axios');
const FormData = require('form-data');
const multer = require('multer');

const CONVERSATIONS_COL = 'ae_wa_conversations';
const MESSAGE_INDEX_COL = 'ae_wa_message_index';
const SETTINGS_COL = 'ae_wa_settings';
const MEDIA_BUCKET = 'whatsapp-inbox';
const WINDOW_MS = 24 * 60 * 60 * 1000;
const STATUS_RANK = { queued: 0, sent: 1, delivered: 2, read: 3, failed: 4, received: 5 };
const VALID_CONV_STATUSES = new Set(['open', 'pending', 'resolved']);
const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;
const MEDIA_LIMITS = {
  image: 5 * 1024 * 1024,
  audio: 16 * 1024 * 1024,
  video: 16 * 1024 * 1024,
  document: 20 * 1024 * 1024,
};
const TRANSIENT_META_CODES = new Set([1, 2, 4, 17, 32, 341, 368, 131016, 131048, 131056]);

const ALLOWED_MIMES = {
  image: new Set(['image/jpeg', 'image/png', 'image/webp']),
  video: new Set(['video/mp4', 'video/3gpp']),
  audio: new Set([
    'audio/ogg',
    'audio/opus',
    'audio/mpeg',
    'audio/mp3',
    'audio/mp4',
    'audio/m4a',
    'audio/aac',
    'audio/amr',
    'audio/webm',
  ]),
  document: new Set([
    'application/pdf',
    'text/plain',
    'text/csv',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-powerpoint',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  ]),
};

function hashId(value) {
  return crypto.createHash('sha256').update(String(value || '')).digest('hex').slice(0, 40);
}

/**
 * Canonical phone key for WhatsApp conversations (digits only, E.164 without '+').
 * Preserves international numbers while normalizing 10-digit Indian mobiles to 91XXXXXXXXXX.
 */
function canonicalPhone(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '';
  if (/^[6-9]\d{9}$/.test(digits)) return `91${digits}`;
  if (digits.length >= 7 && digits.length <= 15) return digits;
  return '';
}

function formatDisplayPhone(phone) {
  const p = canonicalPhone(phone);
  if (!p) return String(phone || '');
  if (p.length === 12 && p.startsWith('91')) {
    return `+91 ${p.slice(2, 7)} ${p.slice(7)}`;
  }
  return `+${p}`;
}

function phoneLookupCandidates(phone) {
  const p = canonicalPhone(phone);
  if (!p) return [];
  const set = new Set([p]);
  if (p.length === 12 && p.startsWith('91')) {
    set.add(p.slice(2));
    set.add(`+${p}`);
  } else {
    set.add(`+${p}`);
  }
  return Array.from(set);
}

function normalizeMime(mime) {
  return String(mime || '').split(';')[0].trim().toLowerCase();
}

function extensionFromMime(mime, fallback = 'bin') {
  const m = normalizeMime(mime);
  const map = {
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
    'video/mp4': 'mp4',
    'video/3gpp': '3gp',
    'audio/ogg': 'ogg',
    'audio/opus': 'ogg',
    'audio/mpeg': 'mp3',
    'audio/mp3': 'mp3',
    'audio/mp4': 'm4a',
    'audio/m4a': 'm4a',
    'audio/aac': 'aac',
    'audio/amr': 'amr',
    'audio/webm': 'webm',
    'application/pdf': 'pdf',
    'text/plain': 'txt',
    'text/csv': 'csv',
    'application/msword': 'doc',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
    'application/vnd.ms-excel': 'xls',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
    'application/vnd.ms-powerpoint': 'ppt',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx',
  };
  return map[m] || fallback;
}

function safeFilename(name, mime) {
  const base = String(name || '')
    .replace(/[\r\n/\\]+/g, '_')
    .replace(/[^a-zA-Z0-9._ -]/g, '_')
    .trim()
    .slice(0, 120);
  if (base) return base;
  return `file.${extensionFromMime(mime)}`;
}

function verifyMetaWebhookSignature(rawBody, signatureHeader, appSecret) {
  if (!appSecret || !rawBody || typeof signatureHeader !== 'string') return false;
  const expected = `sha256=${crypto.createHmac('sha256', appSecret).update(rawBody).digest('hex')}`;
  if (signatureHeader.length !== expected.length) return false;
  return crypto.timingSafeEqual(Buffer.from(signatureHeader), Buffer.from(expected));
}

function computeWindowInfo(lastCustomerMessageAt, now = Date.now()) {
  const last = Number(lastCustomerMessageAt || 0);
  if (!last || Number.isNaN(last)) {
    return { windowOpen: false, windowExpiresAt: null, windowRemainingMs: 0 };
  }
  const expiresAt = last + WINDOW_MS;
  const remainingMs = Math.max(0, expiresAt - now);
  return {
    windowOpen: remainingMs > 0,
    windowExpiresAt: expiresAt,
    windowRemainingMs: remainingMs,
  };
}

function summarizeInboundMessage(message) {
  const type = String(message?.type || 'unknown').toLowerCase();
  let text = '';
  let media = null;

  if (type === 'text') {
    text = String(message?.text?.body || '').trim();
  } else if (type === 'image') {
    text = String(message?.image?.caption || '').trim() || 'Photo';
    media = {
      id: message?.image?.id || '',
      mimeType: normalizeMime(message?.image?.mime_type) || 'image/jpeg',
      sha256: message?.image?.sha256 || '',
      filename: `image.${extensionFromMime(message?.image?.mime_type, 'jpg')}`,
    };
  } else if (type === 'video') {
    text = String(message?.video?.caption || '').trim() || 'Video';
    media = {
      id: message?.video?.id || '',
      mimeType: normalizeMime(message?.video?.mime_type) || 'video/mp4',
      sha256: message?.video?.sha256 || '',
      filename: `video.${extensionFromMime(message?.video?.mime_type, 'mp4')}`,
    };
  } else if (type === 'audio') {
    const voice = Boolean(message?.audio?.voice);
    text = voice ? 'Voice message' : 'Audio';
    media = {
      id: message?.audio?.id || '',
      mimeType: normalizeMime(message?.audio?.mime_type) || 'audio/ogg',
      sha256: message?.audio?.sha256 || '',
      voice,
      filename: `${voice ? 'voice' : 'audio'}.${extensionFromMime(message?.audio?.mime_type, 'ogg')}`,
    };
  } else if (type === 'document') {
    const filename = safeFilename(message?.document?.filename, message?.document?.mime_type);
    text = String(message?.document?.caption || '').trim() || filename || 'Document';
    media = {
      id: message?.document?.id || '',
      mimeType: normalizeMime(message?.document?.mime_type) || 'application/octet-stream',
      sha256: message?.document?.sha256 || '',
      filename,
    };
  } else if (type === 'sticker') {
    text = 'Sticker';
    media = {
      id: message?.sticker?.id || '',
      mimeType: normalizeMime(message?.sticker?.mime_type) || 'image/webp',
      filename: 'sticker.webp',
    };
  } else if (type === 'interactive') {
    text = message?.interactive?.button_reply?.title
      || message?.interactive?.list_reply?.title
      || message?.interactive?.nfm_reply?.body
      || 'Interactive reply';
  } else if (type === 'button') {
    text = message?.button?.text || message?.button?.payload || 'Button reply';
  } else if (type === 'location') {
    const loc = message?.location || {};
    const parts = [loc.name, loc.address].filter(Boolean);
    const coords = (loc.latitude != null && loc.longitude != null) ? `${loc.latitude}, ${loc.longitude}` : '';
    text = parts.length ? `Location: ${parts.join(' - ')}` : coords ? `Location: ${coords}` : 'Location shared';
  } else if (type === 'contacts') {
    const first = message?.contacts?.[0];
    text = first?.name?.formatted_name ? `Contact: ${first.name.formatted_name}` : 'Contact shared';
  } else if (type === 'reaction') {
    text = message?.reaction?.emoji ? `Reacted ${message.reaction.emoji}` : 'Removed reaction';
  } else if (type === 'order') {
    text = 'WhatsApp order message';
  } else {
    text = `[${type}]`;
  }

  return { type, text, media };
}

function summarizeTemplateText(templateName, components = []) {
  const parts = [];
  if (Array.isArray(components)) {
    for (const c of components) {
      if (String(c?.type || '').toLowerCase() === 'body' && Array.isArray(c.parameters)) {
        for (const p of c.parameters) {
          if (p?.type === 'text' && p.text) parts.push(String(p.text));
        }
      }
    }
  }
  return parts.length
    ? `Template: ${templateName} (${parts.join(' · ').slice(0, 300)})`
    : `Template: ${templateName}`;
}

function parseMetaError(error) {
  const apiError = error?.response?.data?.error;
  const httpStatus = Number(error?.response?.status || 0);
  const code = apiError?.code ? String(apiError.code) : '';
  const details = apiError?.error_data?.details || '';
  const message = [apiError?.message || error?.message || 'WhatsApp API request failed', details]
    .filter(Boolean)
    .join(' - ')
    .slice(0, 400);
  const transient = httpStatus === 429
    || httpStatus >= 500
    || TRANSIENT_META_CODES.has(Number(code))
    || error?.code === 'ECONNABORTED'
    || error?.code === 'ETIMEDOUT'
    || error?.code === 'ECONNRESET';
  const retryAfterHeader = Number(error?.response?.headers?.['retry-after'] || 0);
  return { httpStatus, code, message, transient, retryAfterMs: retryAfterHeader > 0 ? Math.min(5000, retryAfterHeader * 1000) : 0 };
}

async function callMetaWithRetry(fn, { maxRetries = 2 } = {}) {
  let attempt = 0;
  while (true) {
    try {
      return await fn();
    } catch (error) {
      const info = parseMetaError(error);
      if (!info.transient || attempt >= maxRetries) {
        throw Object.assign(new Error(info.message), { meta: info });
      }
      const backoff = info.retryAfterMs || (400 * (2 ** attempt) + Math.floor(Math.random() * 200));
      await new Promise((resolve) => setTimeout(resolve, backoff));
      attempt += 1;
    }
  }
}

function createWhatsAppInboxService({
  database,
  supabase,
  pushToRole,
  getConfig,
  getConfiguredTemplates,
  cleanText,
  httpClient = axios,
}) {
  const clean = typeof cleanText === 'function'
    ? cleanText
    : (v, max = 2000) => String(v || '').trim().slice(0, max);

  let bucketReady = false;
  let templateCache = { at: 0, templates: [] };
  let settingsCache = { at: 0, data: null };
  const customerCache = new Map(); // phone -> { at, customer }

  async function getSettings({ force = false } = {}) {
    const registrationOnlyMode = String(process.env.WA_REGISTRATION_ONLY || 'true').toLowerCase() === 'true';
    if (!force && settingsCache.data && Date.now() - settingsCache.at < 15_000) {
      return { ...settingsCache.data, registrationOnlyMode };
    }
    try {
      const db = await database();
      const snap = await db.collection(SETTINGS_COL).doc('config').get();
      const raw = snap.exists ? snap.data() || {} : {};
      const data = {
        botAutoReplyEnabled: typeof raw.botAutoReplyEnabled === 'boolean'
          ? raw.botAutoReplyEnabled
          : !registrationOnlyMode,
        updatedAt: raw.updatedAt || null,
        updatedBy: raw.updatedBy || null,
      };
      settingsCache = { at: Date.now(), data };
      return { ...data, registrationOnlyMode };
    } catch {
      return { botAutoReplyEnabled: !registrationOnlyMode, updatedAt: null, updatedBy: null, registrationOnlyMode };
    }
  }

  async function updateSettings({ botAutoReplyEnabled }, actor = null) {
    const db = await database();
    const now = new Date().toISOString();
    const patch = {
      updatedAt: now,
      updatedBy: actor ? { id: actor.id || '', name: actor.name || 'Admin' } : null,
    };
    if (typeof botAutoReplyEnabled === 'boolean') {
      patch.botAutoReplyEnabled = botAutoReplyEnabled;
    }
    await db.collection(SETTINGS_COL).doc('config').set(patch, { merge: true });
    settingsCache = { at: 0, data: null };
    return getSettings({ force: true });
  }

  async function isBotAutoReplyEnabled() {
    const s = await getSettings();
    return Boolean(s.botAutoReplyEnabled);
  }

  async function ensureMediaBucket() {
    if (bucketReady || !supabase?.storage) return;
    try {
      await supabase.storage.createBucket(MEDIA_BUCKET, { public: false });
      bucketReady = true;
    } catch (err) {
      if (/already exists/i.test(err?.message || '')) bucketReady = true;
    }
  }

  function cfg() {
    const raw = typeof getConfig === 'function' ? getConfig() : {};
    const apiVersion = String(raw.apiVersion || process.env.WA_API_VERSION || 'v23.0').trim();
    const phoneId = String(raw.phoneId || process.env.WA_PHONE_ID || '').trim();
    const token = String(raw.token || process.env.WA_TOKEN || '').trim();
    const verifyToken = String(raw.verifyToken || process.env.WA_VERIFY_TOKEN || '').trim();
    const appSecret = String(raw.appSecret || process.env.WA_APP_SECRET || '').trim();
    const wabaId = String(raw.wabaId || process.env.WA_BUSINESS_ACCOUNT_ID || process.env.WABA_ID || '').trim();
    const language = String(raw.templateLanguage || process.env.WA_TEMPLATE_LANGUAGE || 'en').trim();
    const timeoutMs = Math.max(3000, Number(raw.timeoutMs || process.env.WA_REQUEST_TIMEOUT_MS || 8000));
    return {
      apiVersion,
      phoneId,
      token,
      verifyToken,
      appSecret,
      wabaId,
      language,
      timeoutMs,
      messagesUrl: phoneId ? `https://graph.facebook.com/${apiVersion}/${phoneId}/messages` : '',
      mediaUploadUrl: phoneId ? `https://graph.facebook.com/${apiVersion}/${phoneId}/media` : '',
    };
  }

  async function matchCustomerByPhone(phone, { force = false } = {}) {
    const p = canonicalPhone(phone);
    if (!p || !supabase) return null;
    const cached = customerCache.get(p);
    if (!force && cached && Date.now() - cached.at < 60_000) return cached.customer;

    const candidates = phoneLookupCandidates(p);
    try {
      const { data, error } = await supabase
        .from('customers')
        .select('id,customer_code,name,phone,email,created_at,registration_source,merchant_id')
        .in('phone', candidates)
        .limit(1)
        .maybeSingle();
      if (error || !data) {
        customerCache.set(p, { at: Date.now(), customer: null });
        return null;
      }
      customerCache.set(p, { at: Date.now(), customer: data });
      return data;
    } catch {
      return null;
    }
  }

  async function loadCustomerDetails(customer) {
    if (!customer?.id || !supabase) {
      return { registered: false, customer: null, totalPoints: 0, memberships: [], recentOrders: [] };
    }
    try {
      const [memRes, ordRes] = await Promise.all([
        supabase
          .from('customer_merchants')
          .select('merchant_id,reward_points,qr_scans,joined_at,merchants(id,name,merchant_code)')
          .eq('customer_id', customer.id)
          .order('joined_at', { ascending: false }),
        supabase
          .from('orders')
          .select('id,order_no,merchant_id,amount,reward_points,reward_percentage,source,created_at,merchants(id,name)')
          .eq('customer_id', customer.id)
          .order('created_at', { ascending: false })
          .limit(15),
      ]);
      const memberships = (!memRes.error && Array.isArray(memRes.data)) ? memRes.data : [];
      const recentOrders = (!ordRes.error && Array.isArray(ordRes.data)) ? ordRes.data : [];
      const totalPoints = memberships.reduce((sum, m) => sum + (Number(m.reward_points) || 0), 0);
      return {
        registered: true,
        customer: {
          id: customer.id,
          customerCode: customer.customer_code || null,
          name: customer.name || '',
          phone: customer.phone || '',
          email: customer.email || '',
          createdAt: customer.created_at || null,
          registrationSource: customer.registration_source || null,
        },
        totalPoints,
        memberships: memberships.map((m) => ({
          merchantId: m.merchant_id,
          merchantName: m.merchants?.name || 'Merchant',
          merchantCode: m.merchants?.merchant_code || '',
          rewardPoints: Number(m.reward_points || 0),
          qrScans: Number(m.qr_scans || 0),
          joinedAt: m.joined_at || null,
        })),
        recentOrders: recentOrders.map((o) => ({
          id: o.id,
          orderNo: o.order_no || '',
          merchantName: o.merchants?.name || 'Merchant',
          amount: Number(o.amount || 0),
          rewardPoints: Number(o.reward_points || 0),
          rewardPercentage: Number(o.reward_percentage || 0),
          source: o.source || '',
          createdAt: o.created_at || null,
        })),
      };
    } catch {
      return {
        registered: true,
        customer: {
          id: customer.id,
          customerCode: customer.customer_code || null,
          name: customer.name || '',
          phone: customer.phone || '',
          email: customer.email || '',
          createdAt: customer.created_at || null,
        },
        totalPoints: 0,
        memberships: [],
        recentOrders: [],
      };
    }
  }

  async function saveMediaToStorage(storagePath, buffer, mimeType) {
    if (!supabase?.storage || !buffer?.length) return null;
    try {
      await ensureMediaBucket();
      const { error } = await supabase.storage.from(MEDIA_BUCKET).upload(storagePath, buffer, {
        contentType: normalizeMime(mimeType) || 'application/octet-stream',
        upsert: true,
      });
      if (error) {
        console.warn('[wa-inbox] media archive error:', error.message);
        return null;
      }
      return storagePath;
    } catch (err) {
      console.warn('[wa-inbox] media archive failed:', err?.message || err);
      return null;
    }
  }

  async function downloadMetaMedia(mediaId) {
    const c = cfg();
    if (!c.token || !mediaId) throw new Error('WhatsApp media download not configured');
    const infoRes = await callMetaWithRetry(() => httpClient.get(
      `https://graph.facebook.com/${c.apiVersion}/${encodeURIComponent(mediaId)}`,
      {
        headers: { Authorization: `Bearer ${c.token}` },
        timeout: Math.max(c.timeoutMs, 15_000),
      },
    ));
    const mediaUrl = infoRes.data?.url;
    const mimeType = normalizeMime(infoRes.data?.mime_type);
    if (!mediaUrl) throw new Error('Meta did not return a downloadable media URL');
    const bytesRes = await callMetaWithRetry(() => httpClient.get(mediaUrl, {
      headers: { Authorization: `Bearer ${c.token}` },
      responseType: 'arraybuffer',
      timeout: Math.max(c.timeoutMs, 25_000),
      maxContentLength: MAX_UPLOAD_BYTES + 1024 * 1024,
    }));
    return {
      buffer: Buffer.from(bytesRes.data),
      mimeType: mimeType || normalizeMime(bytesRes.headers?.['content-type']) || 'application/octet-stream',
    };
  }

  async function archiveInboundMedia(phone, metaMessageId, media) {
    if (!media?.id || !supabase?.storage) return media;
    try {
      const downloaded = await downloadMetaMedia(media.id);
      const mimeType = downloaded.mimeType || media.mimeType || 'application/octet-stream';
      const ext = extensionFromMime(mimeType, 'bin');
      const day = new Date().toISOString().slice(0, 10);
      const storagePath = `inbound/${day}/${hashId(metaMessageId)}.${ext}`;
      const saved = await saveMediaToStorage(storagePath, downloaded.buffer, mimeType);
      if (saved) {
        return {
          ...media,
          mimeType,
          size: downloaded.buffer.length,
          storagePath: saved,
        };
      }
    } catch (err) {
      console.warn('[wa-inbox] inbound media prefetch warning:', err?.message || err);
    }
    return media;
  }

  async function uploadMediaToMeta(buffer, mimeType, filename) {
    const c = cfg();
    if (!c.token || !c.mediaUploadUrl) {
      throw Object.assign(new Error('WhatsApp Cloud API is not configured'), { status: 503 });
    }
    const form = new FormData();
    form.append('messaging_product', 'whatsapp');
    form.append('type', normalizeMime(mimeType));
    form.append('file', buffer, {
      contentType: normalizeMime(mimeType),
      filename: safeFilename(filename, mimeType),
    });
    const res = await callMetaWithRetry(() => httpClient.post(c.mediaUploadUrl, form, {
      headers: { Authorization: `Bearer ${c.token}`, ...form.getHeaders() },
      timeout: Math.max(c.timeoutMs, 25_000),
      maxContentLength: MAX_UPLOAD_BYTES + 1024 * 1024,
      maxBodyLength: MAX_UPLOAD_BYTES + 1024 * 1024,
    }));
    const mediaId = res.data?.id;
    if (!mediaId) throw new Error('Meta did not return a media ID');
    return mediaId;
  }

  function mediaUrlForClient(media) {
    if (!media) return null;
    const key = media.storagePath
      ? `s:${Buffer.from(media.storagePath).toString('base64url')}`
      : media.id
        ? `m:${media.id}`
        : null;
    if (!key) return null;
    return {
      ...media,
      downloadUrl: `/api/admin/whatsapp-inbox/media/${encodeURIComponent(key)}`,
    };
  }

  function decorateConversation(data, id) {
    const win = computeWindowInfo(data.lastCustomerMessageAt);
    return {
      id,
      phone: data.phone || id,
      displayPhone: data.displayPhone || formatDisplayPhone(data.phone || id),
      profileName: data.profileName || '',
      customerId: data.customerId || null,
      customerCode: data.customerCode || null,
      customerName: data.customerName || null,
      isRegisteredCustomer: Boolean(data.isRegisteredCustomer),
      status: VALID_CONV_STATUSES.has(data.status) ? data.status : 'open',
      unreadCount: Number(data.unreadCount || 0),
      lastMessageText: data.lastMessageText || '',
      lastMessageType: data.lastMessageType || 'text',
      lastMessageDirection: data.lastMessageDirection || 'inbound',
      lastMessageSource: data.lastMessageSource || 'customer',
      lastMessageStatus: data.lastMessageStatus || 'received',
      lastMessageAt: Number(data.lastMessageAt || 0),
      lastMessageIso: data.lastMessageIso || null,
      lastCustomerMessageAt: data.lastCustomerMessageAt ? Number(data.lastCustomerMessageAt) : null,
      ...win,
      updatedAt: Number(data.updatedAt || data.lastMessageAt || 0),
      createdAt: Number(data.createdAt || data.lastMessageAt || 0),
    };
  }

  function decorateMessage(data, id) {
    return {
      id,
      metaMessageId: data.metaMessageId || null,
      direction: data.direction || 'inbound',
      source: data.source || (data.direction === 'inbound' ? 'customer' : 'admin'),
      type: data.type || 'text',
      text: data.text || '',
      media: mediaUrlForClient(data.media),
      template: data.template || null,
      contextMessageId: data.contextMessageId || null,
      status: data.status || 'received',
      errorCode: data.errorCode || null,
      errorMessage: data.errorMessage || null,
      sentBy: data.sentBy || null,
      automationType: data.automationType || null,
      timestamp: Number(data.timestamp || data.createdAt || 0),
      timestampIso: data.timestampIso || null,
      statusUpdatedAt: data.statusUpdatedAt ? Number(data.statusUpdatedAt) : null,
      createdAt: Number(data.createdAt || data.timestamp || 0),
    };
  }

  /**
   * Idempotently store an incoming WhatsApp message from Meta webhook.
   * Returns { duplicate: boolean, phone, messageId, conversation }.
   */
  async function recordIncomingMessage(message, contactProfile = null, options = {}) {
    const silent = Boolean(options?.silent);
    if (!message?.id || !message?.from) return { duplicate: true, skipped: true };
    const phone = canonicalPhone(message.from);
    if (!phone) return { duplicate: true, skipped: true };

    const db = await database();
    const metaMessageId = String(message.id);
    const msgDocId = `wamid_${hashId(metaMessageId)}`;
    const idxDocId = hashId(metaMessageId);
    const convRef = db.collection(CONVERSATIONS_COL).doc(phone);
    const msgRef = convRef.collection('messages').doc(msgDocId);
    const idxRef = db.collection(MESSAGE_INDEX_COL).doc(idxDocId);

    const tsMs = message.timestamp ? Number(message.timestamp) * 1000 : Date.now();
    const now = Date.now();
    const summary = summarizeInboundMessage(message);
    const profileName = clean(contactProfile?.profile?.name || '', 120);
    const matched = await matchCustomerByPhone(phone);

    // Check early for duplicate before fetching media from Meta.
    const existingMsg = await msgRef.get();
    if (existingMsg.exists) {
      return { duplicate: true, phone, messageId: msgDocId };
    }

    // Download & archive inbound media while Meta's temporary URL is fresh.
    let archivedMedia = summary.media;
    if (!silent && archivedMedia?.id) {
      archivedMedia = await archiveInboundMedia(phone, metaMessageId, archivedMedia);
    }

    const msgDoc = {
      metaMessageId,
      direction: 'inbound',
      source: 'customer',
      type: summary.type,
      text: summary.text,
      media: archivedMedia || null,
      template: null,
      contextMessageId: message?.context?.id || null,
      status: 'received',
      errorCode: null,
      errorMessage: null,
      sentBy: null,
      automationType: null,
      timestamp: tsMs,
      timestampIso: new Date(tsMs).toISOString(),
      statusUpdatedAt: null,
      createdAt: now,
    };

    const result = await db.runTransaction(async (tx) => {
      const [msgSnap, convSnap] = await Promise.all([tx.get(msgRef), tx.get(convRef)]);
      if (msgSnap.exists) return { duplicate: true };
      const existing = convSnap.exists ? convSnap.data() || {} : {};
      const nextLastAt = Math.max(Number(existing.lastMessageAt || 0), tsMs);
      const nextLastCustAt = Math.max(Number(existing.lastCustomerMessageAt || 0), tsMs);
      const isNewer = tsMs >= Number(existing.lastMessageAt || 0);
      const nextConv = {
        phone,
        displayPhone: formatDisplayPhone(phone),
        profileName: profileName || existing.profileName || '',
        customerId: matched?.id || existing.customerId || null,
        customerCode: matched?.customer_code || existing.customerCode || null,
        customerName: matched?.name || existing.customerName || null,
        isRegisteredCustomer: Boolean(matched || existing.customerId),
        status: silent ? (existing.status || 'open') : 'open',
        unreadCount: silent ? Number(existing.unreadCount || 0) : Number(existing.unreadCount || 0) + 1,
        lastMessageText: isNewer ? summary.text.slice(0, 240) : (existing.lastMessageText || summary.text.slice(0, 240)),
        lastMessageType: isNewer ? summary.type : (existing.lastMessageType || summary.type),
        lastMessageDirection: isNewer ? 'inbound' : (existing.lastMessageDirection || 'inbound'),
        lastMessageSource: isNewer ? 'customer' : (existing.lastMessageSource || 'customer'),
        lastMessageStatus: isNewer ? 'received' : (existing.lastMessageStatus || 'received'),
        lastMessageAt: nextLastAt,
        lastMessageIso: new Date(nextLastAt).toISOString(),
        lastCustomerMessageAt: nextLastCustAt,
        updatedAt: now,
        createdAt: Number(existing.createdAt || now),
      };
      tx.set(msgRef, msgDoc);
      tx.set(convRef, nextConv, { merge: true });
      tx.set(idxRef, { phone, messageDocId: msgDocId, direction: 'inbound', status: 'received', updatedAt: now });
      return { duplicate: false, conversation: nextConv };
    });

    if (result.duplicate) {
      return { duplicate: true, phone, messageId: msgDocId };
    }

    // Notify authorized admins via Firebase push notifications.
    if (!silent && typeof pushToRole === 'function') {
      const displayName = matched?.name || profileName || formatDisplayPhone(phone);
      const preview = summary.text.slice(0, 140) || `New ${summary.type} message`;
      try {
        await pushToRole('admin', `WhatsApp: ${displayName}`, preview, {
          type: 'whatsapp_inbound',
          phone,
          url: `/admin/whatsapp-inbox?phone=${encodeURIComponent(phone)}`,
          entityId: msgDocId,
        });
      } catch (err) {
        console.warn('[wa-inbox] admin push warning:', err?.message || err);
      }
    }

    return {
      duplicate: false,
      phone,
      messageId: msgDocId,
      conversation: decorateConversation(result.conversation, phone),
    };
  }

  /**
   * Store an outgoing WhatsApp message (admin reply OR automated system message).
   * Non-destructive: callers sending automated messages should invoke safely without blocking.
   */
  async function recordOutgoingMessage({
    phone: rawPhone,
    metaMessageId = null,
    type = 'text',
    text = '',
    media = null,
    template = null,
    source = 'automation',
    automationType = null,
    sentBy = null,
    status = 'sent',
    errorCode = null,
    errorMessage = null,
    timestamp = Date.now(),
  }) {
    const phone = canonicalPhone(rawPhone);
    if (!phone) return null;

    const db = await database();
    const now = Date.now();
    const tsMs = Number(timestamp || now);
    const msgDocId = metaMessageId
      ? `wamid_${hashId(metaMessageId)}`
      : `out_${now}_${crypto.randomBytes(4).toString('hex')}`;
    const convRef = db.collection(CONVERSATIONS_COL).doc(phone);
    const msgRef = convRef.collection('messages').doc(msgDocId);
    const matched = await matchCustomerByPhone(phone);
    const safeStatus = STATUS_RANK[status] !== undefined ? status : 'sent';
    const previewText = String(text || (template?.name ? summarizeTemplateText(template.name, template.components) : type)).trim();

    const msgDoc = {
      metaMessageId: metaMessageId ? String(metaMessageId) : null,
      direction: 'outbound',
      source: source === 'admin' ? 'admin' : 'automation',
      type: String(type || 'text'),
      text: previewText,
      media: media || null,
      template: template || null,
      contextMessageId: null,
      status: safeStatus,
      errorCode: errorCode ? String(errorCode) : null,
      errorMessage: errorMessage ? String(errorMessage).slice(0, 400) : null,
      sentBy: sentBy || null,
      automationType: automationType || null,
      timestamp: tsMs,
      timestampIso: new Date(tsMs).toISOString(),
      statusUpdatedAt: now,
      createdAt: now,
    };

    const updatedConv = await db.runTransaction(async (tx) => {
      const [existingMsg, convSnap] = await Promise.all([tx.get(msgRef), tx.get(convRef)]);
      if (existingMsg.exists) {
        return convSnap.exists ? convSnap.data() : null;
      }
      const existing = convSnap.exists ? convSnap.data() || {} : {};
      const isNewer = tsMs >= Number(existing.lastMessageAt || 0);
      const nextLastAt = Math.max(Number(existing.lastMessageAt || 0), tsMs);
      const nextConv = {
        phone,
        displayPhone: formatDisplayPhone(phone),
        profileName: existing.profileName || '',
        customerId: matched?.id || existing.customerId || null,
        customerCode: matched?.customer_code || existing.customerCode || null,
        customerName: matched?.name || existing.customerName || null,
        isRegisteredCustomer: Boolean(matched || existing.customerId),
        status: existing.status || (source === 'admin' ? 'open' : 'resolved'),
        unreadCount: Number(existing.unreadCount || 0),
        lastMessageText: isNewer ? previewText.slice(0, 240) : (existing.lastMessageText || previewText.slice(0, 240)),
        lastMessageType: isNewer ? String(type || 'text') : (existing.lastMessageType || String(type || 'text')),
        lastMessageDirection: isNewer ? 'outbound' : (existing.lastMessageDirection || 'outbound'),
        lastMessageSource: isNewer ? (source === 'admin' ? 'admin' : 'automation') : (existing.lastMessageSource || 'automation'),
        lastMessageStatus: isNewer ? safeStatus : (existing.lastMessageStatus || safeStatus),
        lastMessageAt: nextLastAt,
        lastMessageIso: new Date(nextLastAt).toISOString(),
        lastCustomerMessageAt: existing.lastCustomerMessageAt || null,
        updatedAt: now,
        createdAt: Number(existing.createdAt || now),
      };
      tx.set(msgRef, msgDoc);
      tx.set(convRef, nextConv, { merge: true });
      if (metaMessageId) {
        const idxRef = db.collection(MESSAGE_INDEX_COL).doc(hashId(metaMessageId));
        tx.set(idxRef, { phone, messageDocId: msgDocId, direction: 'outbound', status: safeStatus, updatedAt: now });
      }
      return nextConv;
    });

    return {
      message: decorateMessage(msgDoc, msgDocId),
      conversation: updatedConv ? decorateConversation(updatedConv, phone) : null,
    };
  }

  /**
   * Update outbound message delivery status (sent -> delivered -> read / failed) from Meta webhook.
   */
  async function recordStatusUpdate(statusEvent) {
    const metaMessageId = statusEvent?.id ? String(statusEvent.id) : '';
    const nextStatus = String(statusEvent?.status || '').toLowerCase();
    if (!metaMessageId || !(nextStatus in STATUS_RANK) || nextStatus === 'received') {
      return { updated: false };
    }
    const db = await database();
    const idxRef = db.collection(MESSAGE_INDEX_COL).doc(hashId(metaMessageId));
    const idxSnap = await idxRef.get();
    if (!idxSnap.exists) return { updated: false };
    const { phone, messageDocId } = idxSnap.data() || {};
    if (!phone || !messageDocId) return { updated: false };

    const convRef = db.collection(CONVERSATIONS_COL).doc(phone);
    const msgRef = convRef.collection('messages').doc(messageDocId);
    const statusTs = statusEvent.timestamp ? Number(statusEvent.timestamp) * 1000 : Date.now();
    const err = statusEvent.errors?.[0];
    const errorCode = err?.code ? String(err.code) : null;
    const errorMessage = err?.title || err?.message || err?.error_data?.details || null;

    const updated = await db.runTransaction(async (tx) => {
      const [msgSnap, convSnap] = await Promise.all([tx.get(msgRef), tx.get(convRef)]);
      if (!msgSnap.exists) return false;
      const msg = msgSnap.data() || {};
      const currentRank = STATUS_RANK[msg.status] ?? 0;
      const nextRank = STATUS_RANK[nextStatus];
      if (nextRank < currentRank) return false;

      tx.update(msgRef, {
        status: nextStatus,
        errorCode: nextStatus === 'failed' ? errorCode : null,
        errorMessage: nextStatus === 'failed' ? errorMessage : null,
        statusUpdatedAt: statusTs,
      });
      tx.update(idxRef, { status: nextStatus, updatedAt: statusTs });

      if (convSnap.exists) {
        const conv = convSnap.data() || {};
        if (Math.abs(Number(conv.lastMessageAt || 0) - Number(msg.timestamp || 0)) <= 1000 && conv.lastMessageDirection === 'outbound') {
          tx.update(convRef, { lastMessageStatus: nextStatus, updatedAt: Date.now() });
        }
      }
      return true;
    });

    return { updated, phone, messageDocId, status: nextStatus };
  }

  async function listApprovedTemplates() {
    const c = cfg();
    const defaults = typeof getConfiguredTemplates === 'function' ? getConfiguredTemplates() : [];
    const fallbackList = defaults
      .filter((t) => t && t.name)
      .map((t) => ({
        name: t.name,
        language: t.language || c.language || 'en',
        category: t.category || 'UTILITY',
        bodyText: t.bodyText || '',
        bodyParams: Number(t.bodyParams || 0),
        headerType: t.headerType || null,
        source: 'configured',
      }));

    if (!c.wabaId || !c.token) {
      return { source: 'configured_defaults', templates: fallbackList };
    }
    if (templateCache.templates.length && Date.now() - templateCache.at < 5 * 60_000) {
      return { source: 'meta_live', templates: templateCache.templates };
    }
    try {
      const res = await callMetaWithRetry(() => httpClient.get(
        `https://graph.facebook.com/${c.apiVersion}/${encodeURIComponent(c.wabaId)}/message_templates`,
        {
          params: { status: 'APPROVED', limit: 100, fields: 'name,language,category,status,components' },
          headers: { Authorization: `Bearer ${c.token}` },
          timeout: c.timeoutMs,
        },
      ));
      const items = Array.isArray(res.data?.data) ? res.data.data : [];
      const parsed = items
        .filter((t) => t.status === 'APPROVED' && t.name)
        .map((t) => {
          const bodyComp = (t.components || []).find((comp) => comp.type === 'BODY');
          const headerComp = (t.components || []).find((comp) => comp.type === 'HEADER');
          const bodyText = bodyComp?.text || '';
          const matches = bodyText.match(/\{\{\d+\}\}/g) || [];
          const bodyParams = matches.length
            ? Math.max(...matches.map((m) => Number(m.replace(/\D/g, '')) || 0))
            : 0;
          return {
            name: t.name,
            language: t.language || c.language || 'en',
            category: t.category || 'UTILITY',
            bodyText,
            bodyParams,
            headerType: headerComp?.format || null,
            source: 'meta_live',
          };
        });
      templateCache = { at: Date.now(), templates: parsed };
      return { source: 'meta_live', templates: parsed };
    } catch (err) {
      console.warn('[wa-inbox] Meta template list failed, using configured defaults:', err?.message || err);
      return { source: 'configured_defaults', templates: fallbackList, warning: err?.message || 'Meta template sync failed' };
    }
  }

  function registerRoutes(app, { auth, adminRole }) {
    const admin = adminRole ? [auth, adminRole] : [auth];
    const upload = multer({
      storage: multer.memoryStorage(),
      limits: { fileSize: MAX_UPLOAD_BYTES },
    });

    // 1. Health & configuration status (booleans only, never leaks secrets)
    app.get('/api/admin/whatsapp-inbox/status', ...admin, async (_req, res) => {
      res.set('Cache-Control', 'no-store');
      try {
        const c = cfg();
        const [db, settings] = await Promise.all([database(), getSettings()]);
        const snap = await db.collection(CONVERSATIONS_COL).limit(200).get();
        const now = Date.now();
        let unreadMessages = 0;
        let unreadConversations = 0;
        let openWindowsCount = 0;
        const all = snap.docs.map((d) => decorateConversation(d.data() || {}, d.id));
        all.forEach((conv) => {
          if (conv.unreadCount > 0) {
            unreadConversations += 1;
            unreadMessages += conv.unreadCount;
          }
          if (conv.windowExpiresAt && conv.windowExpiresAt > now) {
            openWindowsCount += 1;
          }
        });
        const recentConversations = all
          .sort((a, b) => b.lastMessageAt - a.lastMessageAt)
          .slice(0, 5);
        res.json({
          configured: Boolean(c.token && c.phoneId),
          webhookVerifyConfigured: Boolean(c.verifyToken),
          webhookSignatureConfigured: Boolean(c.appSecret),
          wabaConfigured: Boolean(c.wabaId),
          apiVersion: c.apiVersion,
          registrationOnlyMode: settings.registrationOnlyMode,
          botAutoReplyEnabled: settings.botAutoReplyEnabled,
          botSettingsUpdatedAt: settings.updatedAt,
          totalConversations: all.length,
          openWindowsCount,
          unreadConversations,
          unreadMessages,
          recentConversations,
        });
      } catch (err) {
        res.status(503).json({ error: err?.message || 'WhatsApp Inbox status unavailable' });
      }
    });

    // 1b. Read & update Bot Auto-Reply settings (keeps WA_REGISTRATION_ONLY protecting bulk blasts)
    app.get('/api/admin/whatsapp-inbox/settings', ...admin, async (_req, res) => {
      res.set('Cache-Control', 'no-store');
      const settings = await getSettings({ force: true });
      res.json(settings);
    });

    app.patch('/api/admin/whatsapp-inbox/settings', ...admin, async (req, res) => {
      res.set('Cache-Control', 'no-store');
      try {
        if (typeof req.body?.botAutoReplyEnabled !== 'boolean') {
          return res.status(400).json({ error: 'botAutoReplyEnabled must be true or false' });
        }
        const actor = {
          id: req.auth?.profile?.id || req.auth?.user?.id || '',
          name: req.auth?.profile?.full_name || req.auth?.user?.email || 'Admin',
        };
        const settings = await updateSettings({ botAutoReplyEnabled: req.body.botAutoReplyEnabled }, actor);
        res.json({ ok: true, ...settings });
      } catch (err) {
        res.status(503).json({ error: err?.message || 'Could not update bot settings' });
      }
    });

    // 1c. Backfill recent inbound messages from Supabase whatsapp_inbound_messages silently
    app.post('/api/admin/whatsapp-inbox/sync-history', ...admin, async (_req, res) => {
      res.set('Cache-Control', 'no-store');
      try {
        if (!supabase) return res.status(503).json({ error: 'Supabase is not configured' });
        const { data: rows, error } = await supabase
          .from('whatsapp_inbound_messages')
          .select('meta_message_id,sender,message_type,payload,received_at')
          .order('received_at', { ascending: false })
          .limit(100);
        if (error) return res.status(500).json({ error: error.message });
        let imported = 0;
        let duplicates = 0;
        for (const row of (rows || []).reverse()) {
          const payload = row.payload && typeof row.payload === 'object' ? row.payload : null;
          const msg = payload || {
            id: row.meta_message_id,
            from: row.sender,
            type: row.message_type || 'unknown',
            timestamp: row.received_at ? Math.floor(new Date(row.received_at).getTime() / 1000) : Math.floor(Date.now() / 1000),
          };
          if (!msg.id || !msg.from) continue;
          const out = await recordIncomingMessage(msg, null, { silent: true });
          if (out?.duplicate) duplicates += 1;
          else imported += 1;
        }
        res.json({ ok: true, scanned: (rows || []).length, imported, duplicates });
      } catch (err) {
        res.status(503).json({ error: err?.message || 'Could not sync past messages' });
      }
    });

    // 2. Lightweight unread count for Admin sidebar badge
    app.get('/api/admin/whatsapp-inbox/unread-count', ...admin, async (_req, res) => {
      res.set('Cache-Control', 'no-store');
      try {
        const db = await database();
        const snap = await db.collection(CONVERSATIONS_COL).where('unreadCount', '>', 0).limit(200).get();
        let unreadMessages = 0;
        snap.docs.forEach((d) => { unreadMessages += Number(d.data()?.unreadCount || 0); });
        res.json({ unreadConversations: snap.size, unreadMessages });
      } catch {
        res.json({ unreadConversations: 0, unreadMessages: 0 });
      }
    });

    // 3. List conversations (with search, status filter, counts, live 24h window)
    app.get('/api/admin/whatsapp-inbox/conversations', ...admin, async (req, res) => {
      res.set('Cache-Control', 'no-store');
      try {
        const statusFilter = String(req.query.status || 'all').toLowerCase();
        const search = String(req.query.search || '').trim().toLowerCase();
        const limit = Math.min(200, Math.max(1, Number(req.query.limit || 100)));
        const db = await database();
        let snap;
        try {
          snap = await db.collection(CONVERSATIONS_COL).orderBy('lastMessageAt', 'desc').limit(500).get();
        } catch {
          snap = await db.collection(CONVERSATIONS_COL).limit(500).get();
        }
        const byId = new Map();
        snap.docs.forEach((d) => byId.set(d.id, decorateConversation(d.data() || {}, d.id)));
        if (search) {
          const exactPhone = canonicalPhone(search);
          if (exactPhone && !byId.has(exactPhone)) {
            const direct = await db.collection(CONVERSATIONS_COL).doc(exactPhone).get();
            if (direct.exists) byId.set(direct.id, decorateConversation(direct.data() || {}, direct.id));
          }
        }
        const all = Array.from(byId.values()).sort((a, b) => b.lastMessageAt - a.lastMessageAt);

        const counts = {
          all: all.length,
          open: all.filter((c) => c.status === 'open').length,
          pending: all.filter((c) => c.status === 'pending').length,
          resolved: all.filter((c) => c.status === 'resolved').length,
          unread: all.filter((c) => c.unreadCount > 0).length,
          unreadMessages: all.reduce((sum, c) => sum + c.unreadCount, 0),
        };

        let filtered = all;
        if (statusFilter === 'unread') {
          filtered = filtered.filter((c) => c.unreadCount > 0);
        } else if (VALID_CONV_STATUSES.has(statusFilter)) {
          filtered = filtered.filter((c) => c.status === statusFilter);
        }
        if (search) {
          const digits = search.replace(/\D/g, '');
          filtered = filtered.filter((c) =>
            (c.customerName || '').toLowerCase().includes(search)
            || (c.profileName || '').toLowerCase().includes(search)
            || (c.customerCode || '').toLowerCase().includes(search)
            || (c.lastMessageText || '').toLowerCase().includes(search)
            || (c.displayPhone || '').toLowerCase().includes(search)
            || (digits && c.phone.includes(digits)),
          );
        }

        res.json({ conversations: filtered.slice(0, limit), counts });
      } catch (err) {
        res.status(503).json({ error: err?.message || 'Could not load conversations' });
      }
    });

    // 4. Get single conversation + matched AE customer profile + message history
    app.get('/api/admin/whatsapp-inbox/conversations/:phone', ...admin, async (req, res) => {
      res.set('Cache-Control', 'no-store');
      try {
        const phone = canonicalPhone(req.params.phone);
        if (!phone) return res.status(400).json({ error: 'Invalid phone number' });
        const limit = Math.min(250, Math.max(10, Number(req.query.limit || 150)));
        const db = await database();
        const convRef = db.collection(CONVERSATIONS_COL).doc(phone);
        const [convSnap, msgSnap, matched] = await Promise.all([
          convRef.get(),
          convRef.collection('messages').orderBy('timestamp', 'desc').limit(limit).get(),
          matchCustomerByPhone(phone, { force: true }),
        ]);

        const base = convSnap.exists
          ? convSnap.data() || {}
          : { phone, displayPhone: formatDisplayPhone(phone), status: 'open', unreadCount: 0 };

        if (matched && (!base.customerId || base.customerName !== matched.name || !base.isRegisteredCustomer)) {
          await convRef.set({
            phone,
            displayPhone: formatDisplayPhone(phone),
            customerId: matched.id,
            customerCode: matched.customer_code || null,
            customerName: matched.name || null,
            isRegisteredCustomer: true,
          }, { merge: true });
          base.customerId = matched.id;
          base.customerCode = matched.customer_code || null;
          base.customerName = matched.name || null;
          base.isRegisteredCustomer = true;
        }

        const messages = msgSnap.docs
          .map((d) => decorateMessage(d.data() || {}, d.id))
          .reverse();
        const customerInfo = await loadCustomerDetails(matched);

        res.json({
          conversation: decorateConversation(base, phone),
          messages,
          customer: customerInfo,
        });
      } catch (err) {
        res.status(503).json({ error: err?.message || 'Could not load conversation' });
      }
    });

    // 5. Start or open a conversation with any phone number (registered or unregistered)
    app.post('/api/admin/whatsapp-inbox/conversations/start', ...admin, async (req, res) => {
      res.set('Cache-Control', 'no-store');
      try {
        const phone = canonicalPhone(req.body?.phone);
        if (!phone) return res.status(400).json({ error: 'Enter a valid WhatsApp phone number (e.g. 9876543210 or 919876543210)' });
        const db = await database();
        const convRef = db.collection(CONVERSATIONS_COL).doc(phone);
        const snap = await convRef.get();
        const matched = await matchCustomerByPhone(phone, { force: true });
        const now = Date.now();
        if (!snap.exists) {
          const doc = {
            phone,
            displayPhone: formatDisplayPhone(phone),
            profileName: clean(req.body?.name || '', 120),
            customerId: matched?.id || null,
            customerCode: matched?.customer_code || null,
            customerName: matched?.name || null,
            isRegisteredCustomer: Boolean(matched),
            status: 'open',
            unreadCount: 0,
            lastMessageText: '',
            lastMessageType: 'text',
            lastMessageDirection: 'outbound',
            lastMessageSource: 'admin',
            lastMessageStatus: 'sent',
            lastMessageAt: now,
            lastMessageIso: new Date(now).toISOString(),
            lastCustomerMessageAt: null,
            updatedAt: now,
            createdAt: now,
          };
          await convRef.set(doc);
          return res.status(201).json({ conversation: decorateConversation(doc, phone) });
        }
        const existing = snap.data() || {};
        if (matched && !existing.customerId) {
          await convRef.set({
            customerId: matched.id,
            customerCode: matched.customer_code || null,
            customerName: matched.name || null,
            isRegisteredCustomer: true,
            updatedAt: now,
          }, { merge: true });
          Object.assign(existing, {
            customerId: matched.id,
            customerCode: matched.customer_code || null,
            customerName: matched.name || null,
            isRegisteredCustomer: true,
          });
        }
        return res.json({ conversation: decorateConversation(existing, phone) });
      } catch (err) {
        return res.status(503).json({ error: err?.message || 'Could not start conversation' });
      }
    });

    // 6. Search AE customers to quickly start a WhatsApp chat
    app.get('/api/admin/whatsapp-inbox/customers/lookup', ...admin, async (req, res) => {
      res.set('Cache-Control', 'no-store');
      try {
        const q = clean(req.query.q || '', 80).replace(/[%_,()]/g, ' ');
        if (!q || !supabase) return res.json({ customers: [] });
        const digits = q.replace(/\D/g, '');
        let query = supabase
          .from('customers')
          .select('id,customer_code,name,phone,email')
          .limit(15);
        if (digits.length >= 4) {
          query = query.or(`phone.ilike.%${digits}%,name.ilike.%${q}%,customer_code.ilike.%${q}%`);
        } else {
          query = query.or(`name.ilike.%${q}%,customer_code.ilike.%${q}%`);
        }
        const { data, error } = await query;
        if (error) return res.status(500).json({ error: error.message });
        res.json({
          customers: (data || []).map((c) => ({
            id: c.id,
            customerCode: c.customer_code || '',
            name: c.name || 'Customer',
            phone: canonicalPhone(c.phone),
            displayPhone: formatDisplayPhone(c.phone),
            email: c.email || '',
          })),
        });
      } catch (err) {
        res.status(503).json({ error: err?.message || 'Customer search failed' });
      }
    });

    // 7. Update conversation status (open | pending | resolved) and/or mark read
    app.patch('/api/admin/whatsapp-inbox/conversations/:phone/status', ...admin, async (req, res) => {
      res.set('Cache-Control', 'no-store');
      try {
        const phone = canonicalPhone(req.params.phone);
        if (!phone) return res.status(400).json({ error: 'Invalid phone number' });
        const updates = { updatedAt: Date.now() };
        if (req.body?.status !== undefined) {
          const st = String(req.body.status).toLowerCase();
          if (!VALID_CONV_STATUSES.has(st)) {
            return res.status(400).json({ error: 'Status must be open, pending, or resolved' });
          }
          updates.status = st;
        }
        if (req.body?.markRead === true) {
          updates.unreadCount = 0;
        }
        const db = await database();
        const convRef = db.collection(CONVERSATIONS_COL).doc(phone);
        const snap = await convRef.get();
        if (!snap.exists) return res.status(404).json({ error: 'Conversation not found' });
        await convRef.set(updates, { merge: true });
        const updated = (await convRef.get()).data() || {};
        res.json({ conversation: decorateConversation(updated, phone) });
      } catch (err) {
        res.status(503).json({ error: err?.message || 'Could not update conversation' });
      }
    });

    // 8. List approved WhatsApp templates
    app.get('/api/admin/whatsapp-inbox/templates', ...admin, async (req, res) => {
      res.set('Cache-Control', 'no-store');
      if (req.query.refresh === '1') templateCache = { at: 0, templates: [] };
      const result = await listApprovedTemplates();
      res.json(result);
    });

    // 9. Send text, approved template, image, document, video, or voice/audio message
    app.post('/api/admin/whatsapp-inbox/conversations/:phone/send', ...admin, upload.single('file'), async (req, res) => {
      res.set('Cache-Control', 'no-store');
      try {
        const phone = canonicalPhone(req.params.phone);
        if (!phone) return res.status(400).json({ error: 'Invalid phone number' });
        const c = cfg();
        if (!c.token || !c.messagesUrl) {
          return res.status(503).json({ error: 'WhatsApp Cloud API is not configured on the server' });
        }

        const msgType = String(req.body?.type || (req.file ? 'document' : 'text')).toLowerCase();
        if (!['text', 'template', 'image', 'document', 'video', 'audio'].includes(msgType)) {
          return res.status(400).json({ error: 'Unsupported message type' });
        }

        const db = await database();
        const convSnap = await db.collection(CONVERSATIONS_COL).doc(phone).get();
        const win = computeWindowInfo(convSnap.exists ? convSnap.data()?.lastCustomerMessageAt : null);

        // Enforce Meta's 24-hour customer service window for non-template replies.
        if (msgType !== 'template' && !win.windowOpen) {
          return res.status(409).json({
            error: 'The 24-hour customer service window has expired. Send an approved WhatsApp template to message this customer.',
            code: 'WINDOW_EXPIRED',
            ...win,
          });
        }

        const sentBy = {
          id: req.auth?.profile?.id || req.auth?.user?.id || '',
          name: req.auth?.profile?.full_name || req.auth?.user?.email || 'Admin',
        };

        let metaPayload;
        let storedText = '';
        let storedMedia = null;
        let storedTemplate = null;

        if (msgType === 'text') {
          const text = String(req.body?.text || '').trim();
          if (!text) return res.status(400).json({ error: 'Enter a message to send' });
          if (text.length > 4096) return res.status(400).json({ error: 'Message cannot exceed 4096 characters' });
          metaPayload = {
            messaging_product: 'whatsapp',
            recipient_type: 'individual',
            to: phone,
            type: 'text',
            text: { preview_url: true, body: text },
          };
          storedText = text;
        } else if (msgType === 'template') {
          const templateName = String(req.body?.templateName || '').trim();
          const languageCode = String(req.body?.languageCode || c.language || 'en').trim();
          if (!templateName || !/^[a-z0-9_]{1,512}$/i.test(templateName)) {
            return res.status(400).json({ error: 'Select a valid approved template' });
          }
          let bodyParams = [];
          if (Array.isArray(req.body?.bodyParams)) {
            bodyParams = req.body.bodyParams;
          } else if (typeof req.body?.bodyParams === 'string' && req.body.bodyParams.trim()) {
            try {
              const parsed = JSON.parse(req.body.bodyParams);
              if (Array.isArray(parsed)) bodyParams = parsed;
            } catch {
              return res.status(400).json({ error: 'Invalid template parameters' });
            }
          }
          let components = [];
          if (typeof req.body?.components === 'string' && req.body.components.trim()) {
            try {
              const parsed = JSON.parse(req.body.components);
              if (Array.isArray(parsed)) components = parsed;
            } catch {
              return res.status(400).json({ error: 'Invalid template components' });
            }
          } else if (Array.isArray(req.body?.components)) {
            components = req.body.components;
          } else if (bodyParams.length > 0) {
            components = [{
              type: 'body',
              parameters: bodyParams.map((val) => ({
                type: 'text',
                text: String(val ?? '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, 1024),
              })),
            }];
          }
          metaPayload = {
            messaging_product: 'whatsapp',
            to: phone,
            type: 'template',
            template: {
              name: templateName,
              language: { code: languageCode },
              ...(components.length ? { components } : {}),
            },
          };
          storedTemplate = { name: templateName, language: languageCode, components };
          storedText = summarizeTemplateText(templateName, components);
        } else {
          // Media message: image | document | video | audio (voice)
          const file = req.file;
          if (!file || !file.buffer?.length) {
            return res.status(400).json({ error: `Attach a ${msgType} file to send` });
          }
          const mimeType = normalizeMime(file.mimetype);
          const maxBytes = MEDIA_LIMITS[msgType];
          if (file.buffer.length > maxBytes) {
            return res.status(413).json({
              error: `${msgType[0].toUpperCase() + msgType.slice(1)} must be ${Math.round(maxBytes / (1024 * 1024))} MB or less`,
            });
          }
          if (!ALLOWED_MIMES[msgType].has(mimeType)) {
            return res.status(400).json({
              error: `Unsupported ${msgType} format (${mimeType || 'unknown'}).`,
            });
          }
          const isVoice = msgType === 'audio' && String(req.body?.voice || '') === 'true';
          const filename = safeFilename(file.originalname, mimeType);
          const caption = String(req.body?.caption || '').trim().slice(0, 1024);

          const mediaId = await uploadMediaToMeta(file.buffer, mimeType, filename);
          const day = new Date().toISOString().slice(0, 10);
          const storagePath = `outbound/${day}/${hashId(mediaId)}.${extensionFromMime(mimeType)}`;
          const savedPath = await saveMediaToStorage(storagePath, file.buffer, mimeType);

          if (msgType === 'image') {
            metaPayload = {
              messaging_product: 'whatsapp',
              to: phone,
              type: 'image',
              image: { id: mediaId, ...(caption ? { caption } : {}) },
            };
            storedText = caption || 'Photo';
          } else if (msgType === 'video') {
            metaPayload = {
              messaging_product: 'whatsapp',
              to: phone,
              type: 'video',
              video: { id: mediaId, ...(caption ? { caption } : {}) },
            };
            storedText = caption || 'Video';
          } else if (msgType === 'audio') {
            metaPayload = {
              messaging_product: 'whatsapp',
              to: phone,
              type: 'audio',
              audio: { id: mediaId, ...(isVoice ? { voice: true } : {}) },
            };
            storedText = isVoice ? 'Voice message' : 'Audio';
          } else {
            metaPayload = {
              messaging_product: 'whatsapp',
              to: phone,
              type: 'document',
              document: { id: mediaId, filename, ...(caption ? { caption } : {}) },
            };
            storedText = caption || filename;
          }

          storedMedia = {
            id: mediaId,
            mimeType,
            filename,
            size: file.buffer.length,
            voice: isVoice,
            storagePath: savedPath || undefined,
          };
        }

        // Send via Meta Cloud API with safe retries for transient failures / rate limits.
        let metaMessageId = null;
        try {
          const response = await callMetaWithRetry(() => httpClient.post(c.messagesUrl, metaPayload, {
            headers: { Authorization: `Bearer ${c.token}`, 'Content-Type': 'application/json' },
            timeout: c.timeoutMs,
          }));
          metaMessageId = response.data?.messages?.[0]?.id || null;
        } catch (sendErr) {
          const info = sendErr.meta || parseMetaError(sendErr);
          const failedRecord = await recordOutgoingMessage({
            phone,
            metaMessageId: null,
            type: msgType,
            text: storedText,
            media: storedMedia,
            template: storedTemplate,
            source: 'admin',
            sentBy,
            status: 'failed',
            errorCode: info.code,
            errorMessage: info.message,
          });
          const statusCode = info.httpStatus === 429 ? 429 : (info.httpStatus >= 400 && info.httpStatus < 500 ? 400 : 502);
          return res.status(statusCode).json({
            error: info.message,
            code: info.code || undefined,
            message: failedRecord?.message || null,
          });
        }

        const saved = await recordOutgoingMessage({
          phone,
          metaMessageId,
          type: msgType,
          text: storedText,
          media: storedMedia,
          template: storedTemplate,
          source: 'admin',
          sentBy,
          status: 'sent',
        });

        return res.status(200).json({
          success: true,
          message: saved?.message || null,
          conversation: saved?.conversation || null,
        });
      } catch (err) {
        if (err?.code === 'LIMIT_FILE_SIZE') {
          return res.status(413).json({ error: 'Attachment exceeds the 20 MB limit' });
        }
        return res.status(err?.status || 500).json({ error: err?.message || 'Could not send WhatsApp message' });
      }
    });

    // 10. Admin-only media proxy (reads private Supabase Storage or Meta Graph API)
    app.get('/api/admin/whatsapp-inbox/media/:key', ...admin, async (req, res) => {
      try {
        const key = decodeURIComponent(String(req.params.key || ''));
        if (key.startsWith('s:')) {
          const storagePath = Buffer.from(key.slice(2), 'base64url').toString('utf8');
          if (!storagePath || storagePath.includes('..') || !/^(inbound|outbound)\//.test(storagePath)) {
            return res.status(400).json({ error: 'Invalid media path' });
          }
          if (!supabase?.storage) return res.status(503).json({ error: 'Media storage unavailable' });
          const { data, error } = await supabase.storage.from(MEDIA_BUCKET).download(storagePath);
          if (error || !data) return res.status(404).json({ error: 'Media not found' });
          const buf = Buffer.from(await data.arrayBuffer());
          res.set('Content-Type', data.type || 'application/octet-stream');
          res.set('Cache-Control', 'private, max-age=3600');
          return res.send(buf);
        }
        if (key.startsWith('m:')) {
          const mediaId = key.slice(2);
          if (!/^[a-zA-Z0-9._-]{3,128}$/.test(mediaId)) {
            return res.status(400).json({ error: 'Invalid media ID' });
          }
          const downloaded = await downloadMetaMedia(mediaId);
          res.set('Content-Type', downloaded.mimeType);
          res.set('Cache-Control', 'private, max-age=3600');
          return res.send(downloaded.buffer);
        }
        return res.status(400).json({ error: 'Invalid media reference' });
      } catch (err) {
        return res.status(502).json({ error: err?.message || 'Could not load WhatsApp media' });
      }
    });
  }

  return {
    recordIncomingMessage,
    recordOutgoingMessage,
    recordStatusUpdate,
    listApprovedTemplates,
    matchCustomerByPhone,
    getSettings,
    updateSettings,
    isBotAutoReplyEnabled,
    registerRoutes,
    canonicalPhone,
    formatDisplayPhone,
    verifyMetaWebhookSignature,
    computeWindowInfo,
    summarizeInboundMessage,
    summarizeTemplateText,
  };
}

module.exports = {
  createWhatsAppInboxService,
  canonicalPhone,
  formatDisplayPhone,
  phoneLookupCandidates,
  verifyMetaWebhookSignature,
  computeWindowInfo,
  summarizeInboundMessage,
  summarizeTemplateText,
  CONVERSATIONS_COL,
  MESSAGE_INDEX_COL,
  MEDIA_BUCKET,
  WINDOW_MS,
};
