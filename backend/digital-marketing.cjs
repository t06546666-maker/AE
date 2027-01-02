/**
 * Digital Marketing & Poster Workflow API (Server-Only)
 * Connects Sales / Field Managers, Digital Marketers, Merchants, and Super Admin.
 */

const crypto = require('crypto');
const express = require('express');

function registerDigitalMarketing(app, { auth, adminRole, database, supabase, bcrypt }) {
  const admin = adminRole ? [auth, adminRole] : [auth];
  // Resolve Firestore only for a request, after Firebase initialization completes.
  const col = async () => (await database()).collection('poster_requests');
  const usersCol = async () => (await database()).collection('users');

  const ensureSupabaseProfile = async (email, fullName, password, role) => {
    if (!supabase) return;
    try {
      let userId = null;
      if (password) {
        const created = await supabase.auth.admin.createUser({ email, password, email_confirm: true });
        if (!created.error && created.data?.user?.id) {
          userId = created.data.user.id;
        }
      }
      if (!userId) {
        const listed = await supabase.auth.admin.listUsers({ page: 1, perPage: 1000 });
        const found = (listed?.data?.users || []).find((u) => String(u.email || '').toLowerCase() === email);
        if (found) {
          userId = found.id;
          if (password) {
            await supabase.auth.admin.updateUserById(userId, { password, email_confirm: true }).catch(() => {});
          }
        }
      }
      if (userId) {
        const profileRole = role === 'field_manager' ? 'field_manager' : 'staff';
        const { error: profErr } = await supabase.from('profiles').upsert({
          id: userId,
          full_name: fullName,
          role: profileRole,
          merchant_id: null,
          must_change_password: false,
        }, { onConflict: 'id' });
        if (profErr) {
          console.error('[DM] profiles upsert error:', profErr.message);
        } else if (profileRole === 'staff') {
          try {
            await supabase.from('expense_members').upsert({
              profile_id: userId,
              department: role === 'sales' ? 'Sales' : 'Digital Marketing',
              active: true,
            }, { onConflict: 'profile_id' });
          } catch {}
        }
      }
    } catch (e) {
      console.error('[DM] ensureSupabaseProfile error:', e?.message || e);
    }
  };

  // 1. List Digital Marketing & Sales staff
  app.get('/api/digital-marketing/staff', auth, async (req, res) => {
    try {
      const empty = { docs: [] };
      const uCol = await usersCol();
      const [dmSnap, salesSnap, fmSnap, linkedSnap] = await Promise.all([
        uCol.where('role', '==', 'digital_marketing').get().catch(() => empty),
        uCol.where('role', '==', 'sales').get().catch(() => empty),
        uCol.where('role', '==', 'field_manager').get().catch(() => empty),
        uCol.where('digitalMarketingCategory', 'in', ['digital_marketing', 'sales', 'field_manager']).get().catch(() => empty),
      ]);
      const byId = new Map();
      [...dmSnap.docs, ...salesSnap.docs, ...fmSnap.docs, ...linkedSnap.docs].forEach((d) => {
        if (byId.has(d.id)) return;
        const u = d.data() || {};
        byId.set(d.id, {
          id: d.id,
          name: u.name || u.displayName || 'Staff',
          email: u.email || '',
          phone: u.phone || '',
          role: u.role,
          category: u.digitalMarketingCategory || (u.role === 'sales' ? 'sales' : 'digital_marketing'),
          active: u.active !== false,
          createdAt: u.createdAt || null,
        });
      });
      res.json({ ok: true, staff: Array.from(byId.values()) });
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // 2. Admin adds or links a Digital Marketing / Sales staff member
  app.post('/api/digital-marketing/staff', ...admin, async (req, res) => {
    try {
      const { name, email, phone, password, category } = req.body || {};
      const staffCategory = category === 'sales' ? 'sales' : 'digital_marketing';
      if (!name || !email) {
        return res.status(400).json({ ok: false, error: 'Name and email are required' });
      }
      const normalizedEmail = String(email).trim().toLowerCase();
      const existing = await (await usersCol()).where('email', '==', normalizedEmail).limit(1).get();
      const now = new Date().toISOString();
      if (!existing.empty) {
        const doc = existing.docs[0];
        const updateData = {
          name: String(name).trim(),
          phone: phone ? String(phone).trim() : (doc.data()?.phone || ''),
          digitalMarketingCategory: staffCategory,
          active: true,
          updatedAt: now,
        };
        if (password) {
          updateData.password = bcrypt ? await bcrypt.hash(String(password), 10) : String(password);
        }
        await doc.ref.update(updateData);
        await ensureSupabaseProfile(normalizedEmail, String(name).trim(), password ? String(password) : '', staffCategory);
        return res.status(200).json({
          ok: true,
          staff: {
            id: doc.id,
            name: String(name).trim(),
            email: normalizedEmail,
            phone: updateData.phone,
            role: doc.data()?.role || staffCategory,
            category: staffCategory,
            active: true,
            createdAt: doc.data()?.createdAt || now,
          },
        });
      }
      if (!password) {
        return res.status(400).json({ ok: false, error: 'Password is required for a new staff account' });
      }
      const passwordHash = bcrypt ? await bcrypt.hash(String(password), 10) : String(password);
      const docRef = (await usersCol()).doc();
      const userDoc = {
        name: String(name).trim(),
        email: normalizedEmail,
        phone: phone ? String(phone).trim() : '',
        password: passwordHash,
        role: staffCategory,
        digitalMarketingCategory: staffCategory,
        active: true,
        createdAt: now,
        updatedAt: now,
      };
      await docRef.set(userDoc);
      await ensureSupabaseProfile(normalizedEmail, userDoc.name, String(password), staffCategory);
      res.status(201).json({
        ok: true,
        staff: { id: docRef.id, name: userDoc.name, email: userDoc.email, phone: userDoc.phone, role: userDoc.role, category: staffCategory, active: true, createdAt: now },
      });
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // Resolve both Supabase Auth id and Firestore users doc id/name/email for accurate per-marketer filtering.
  const resolveIdentity = async (req) => {
    const uid = req.auth?.user?.id || req.auth?.profile?.id || req.user?.id || req.user?.uid || '';
    const email = String(req.auth?.user?.email || req.user?.email || '').trim().toLowerCase();
    const profileName = String(req.auth?.profile?.full_name || req.user?.name || '').trim().toLowerCase();
    let fsId = '';
    let fsName = '';
    if (email) {
      try {
        const snap = await (await usersCol()).where('email', '==', email).limit(1).get();
        if (!snap.empty) {
          fsId = snap.docs[0].id;
          fsName = String(snap.docs[0].data()?.name || '').trim().toLowerCase();
        }
      } catch {}
    }
    const names = Array.from(new Set([profileName, fsName].filter(Boolean)));
    return { uid, email, fsId, names };
  };

  const matchesMarketer = (ident, targetUid, targetEmail, targetName) => {
    const tUid = String(targetUid || '').trim();
    const tEmail = String(targetEmail || '').trim().toLowerCase();
    const tName = String(targetName || '').trim().toLowerCase();
    if (tUid && (tUid === ident.uid || (ident.fsId && tUid === ident.fsId))) return true;
    if (tEmail && ident.email && tEmail === ident.email) return true;
    if (tName && (ident.names.includes(tName) || (ident.email && tName === ident.email))) return true;
    return false;
  };

  // 3. List poster requests (role-aware)
  app.get('/api/digital-marketing/requests', auth, async (req, res) => {
    try {
      const snap = await (await col()).orderBy('createdAt', 'desc').limit(200).get();
      let items = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      const role = req.auth?.profile?.role || req.user?.role;
      const uid = req.auth?.user?.id || req.auth?.profile?.id || req.user?.id || req.user?.uid || '';

      if (role === 'digital_marketing' || role === 'staff') {
        const ident = await resolveIdentity(req);
        items = items.filter((r) => {
          const isUnassigned = !String(r.assignedToUid || '').trim() && !String(r.assignedToName || '').trim();
          if (isUnassigned) return true;
          return matchesMarketer(ident, r.assignedToUid, r.assignedToEmail, r.assignedToName);
        });
      } else if (role === 'merchant') {
        items = items.filter((r) => r.createdByUid === uid || r.status === 'approved');
      } else if (role !== 'admin') {
        items = items.filter((r) => r.createdByUid === uid);
      }

      res.json({ ok: true, requests: items });
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // 4. Create a poster request (Sales / Admin / Merchant)
  app.post('/api/digital-marketing/requests', auth, async (req, res) => {
    try {
      const { title, category, platforms, details, deadline, referenceImageUrl, assignedToUid, assignedToName } = req.body || {};
      if (!title) {
        return res.status(400).json({ ok: false, error: 'Campaign title is required' });
      }
      const now = new Date().toISOString();
      const id = `PR-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
      const role = req.auth?.profile?.role || req.user?.role || 'sales';
      const uid = req.auth?.user?.id || req.auth?.profile?.id || req.user?.id || req.user?.uid || '';
      const creatorName = req.auth?.profile?.full_name || req.auth?.user?.email || req.user?.name || req.user?.email || 'Team Member';
      const source = role === 'admin' ? 'admin' : role === 'merchant' ? 'merchant' : 'sales';
      let assignedToEmail = '';
      if (assignedToUid) {
        try {
          const assignedDoc = await (await usersCol()).doc(String(assignedToUid)).get();
          if (assignedDoc.exists) assignedToEmail = String(assignedDoc.data()?.email || '').trim().toLowerCase();
        } catch {}
      }
      const doc = {
        id,
        title: String(title).trim(),
        category: category || 'Offer',
        platforms: Array.isArray(platforms) && platforms.length ? platforms : ['Instagram', 'WhatsApp'],
        details: details ? String(details).trim() : '',
        deadline: deadline || '',
        referenceImageUrl: referenceImageUrl || '',
        source,
        createdByUid: uid,
        createdByName: creatorName,
        createdByRole: role,
        assignedToUid: assignedToUid || '',
        assignedToName: assignedToName || '',
        assignedToEmail,
        finalPosterUrl: '',
        caption: '',
        marketerNotes: '',
        status: assignedToUid ? 'assigned' : 'pending',
        adminFeedback: '',
        reviewedBy: '',
        reviewedAt: null,
        createdAt: now,
        updatedAt: now,
      };
      await (await col()).doc(id).set(doc);
      res.status(201).json({ ok: true, request: doc });
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // 5. Admin assigns project to Digital Marketer
  // Allow the original sales author to repair a missing attachment without creating another brief.
  app.patch('/api/digital-marketing/requests/:id/reference', auth, async (req, res) => {
    try {
      const uid = req.auth?.user?.id || req.auth?.profile?.id || req.user?.id || req.user?.uid || '';
      const role = req.auth?.profile?.role || req.user?.role;
      const ref = (await col()).doc(req.params.id);
      const saved = await ref.get();
      if (!saved.exists) return res.status(404).json({error:'Poster request not found'});
      if (role !== 'admin' && (!uid || saved.data().createdByUid !== uid)) return res.status(403).json({error:'Only the creator or Admin can change this reference'});
      const url = String(req.body?.referenceImageUrl || '').trim();
      if (!/^https:\/\//i.test(url)) return res.status(400).json({error:'Upload and attach a saved reference file first'});
      await ref.update({referenceImageUrl:url,updatedAt:new Date().toISOString()});
      res.json({ok:true});
    } catch (err) { res.status(500).json({error:err.message}); }
  });

  app.patch('/api/digital-marketing/requests/:id/assign', ...admin, async (req, res) => {
    try {
      const { assignedToUid, assignedToName } = req.body || {};
      if (!assignedToUid) {
        return res.status(400).json({ ok: false, error: 'assignedToUid is required' });
      }
      let assignedToEmail = '';
      try {
        const assignedDoc = await (await usersCol()).doc(String(assignedToUid)).get();
        if (assignedDoc.exists) assignedToEmail = String(assignedDoc.data()?.email || '').trim().toLowerCase();
      } catch {}
      const now = new Date().toISOString();
      await (await col()).doc(req.params.id).update({
        assignedToUid,
        assignedToName: assignedToName || 'Digital Marketer',
        assignedToEmail,
        status: 'assigned',
        updatedAt: now,
      });
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // 6. Digital Marketer delivers final poster for Admin review
  app.patch('/api/digital-marketing/requests/:id/deliver', auth, async (req, res) => {
    try {
      const { finalPosterUrl, caption, marketerNotes } = req.body || {};
      if (!finalPosterUrl) {
        return res.status(400).json({ ok: false, error: 'Final poster image is required' });
      }
      const now = new Date().toISOString();
      await (await col()).doc(req.params.id).update({
        finalPosterUrl,
        caption: caption ? String(caption).trim() : '',
        marketerNotes: marketerNotes ? String(marketerNotes).trim() : '',
        status: 'admin_review',
        updatedAt: now,
      });
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // 7. Admin reviews poster (Approve or Request Revision)
  app.patch('/api/digital-marketing/requests/:id/review', ...admin, async (req, res) => {
    try {
      const { decision, adminFeedback } = req.body || {};
      if (!['approved', 'revision_needed'].includes(decision)) {
        return res.status(400).json({ ok: false, error: 'decision must be approved or revision_needed' });
      }
      const now = new Date().toISOString();
      await (await col()).doc(req.params.id).update({
        status: decision,
        adminFeedback: adminFeedback ? String(adminFeedback).trim() : '',
        reviewedBy: req.user?.name || req.user?.email || 'Admin',
        reviewedAt: now,
        updatedAt: now,
      });
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // 8. Save pending work note on a request
  app.patch('/api/digital-marketing/requests/:id/pending-note', auth, async (req, res) => {
    try {
      const { pendingNote } = req.body || {};
      const now = new Date().toISOString();
      await (await col()).doc(req.params.id).update({
        pendingNote: pendingNote ? String(pendingNote).trim() : '',
        updatedAt: now,
      });
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // 9. Attendance: Get today's punch-in / punch-out + recent history
  app.get('/api/digital-marketing/attendance', auth, async (req, res) => {
    try {
      const uid = req.auth?.user?.id || req.auth?.profile?.id || req.user?.id || req.user?.uid || 'unknown';
      const today = new Date().toISOString().slice(0, 10);
      const attCol = (await database()).collection('dm_attendance');
      const [doc, histSnap] = await Promise.all([
        attCol.doc(`${uid}_${today}`).get(),
        attCol.where('uid', '==', uid).limit(60).get(),
      ]);
      const history = histSnap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')))
        .slice(0, 30);
      res.json({ ok: true, today: doc.exists ? { id: doc.id, ...doc.data() } : null, history });
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // 10. Attendance: Punch In (start time)
  app.post('/api/digital-marketing/attendance/punch-in', auth, async (req, res) => {
    try {
      const uid = req.auth?.user?.id || req.auth?.profile?.id || req.user?.id || req.user?.uid || 'unknown';
      const name = req.auth?.profile?.full_name || req.auth?.user?.email || req.user?.name || req.user?.email || 'Digital Marketer';
      const today = new Date().toISOString().slice(0, 10);
      const now = new Date().toISOString();
      const attCol = (await database()).collection('dm_attendance');
      const ref = attCol.doc(`${uid}_${today}`);
      const existing = await ref.get();
      if (existing.exists && existing.data()?.punchInAt) {
        return res.json({ ok: true, today: { id: existing.id, ...existing.data() } });
      }
      const record = {
        uid,
        name,
        email: String(req.auth?.user?.email || req.user?.email || '').trim().toLowerCase(),
        date: today,
        punchInAt: now,
        punchOutAt: null,
        updatedAt: now,
      };
      await ref.set(record, { merge: true });
      res.json({ ok: true, today: { id: ref.id, ...record } });
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // 11. Attendance: Punch Out (ending time)
  app.post('/api/digital-marketing/attendance/punch-out', auth, async (req, res) => {
    try {
      const uid = req.auth?.user?.id || req.auth?.profile?.id || req.user?.id || req.user?.uid || 'unknown';
      const today = new Date().toISOString().slice(0, 10);
      const now = new Date().toISOString();
      const attCol = (await database()).collection('dm_attendance');
      const ref = attCol.doc(`${uid}_${today}`);
      await ref.set({ punchOutAt: now, updatedAt: now }, { merge: true });
      const updated = await ref.get();
      res.json({ ok: true, today: { id: updated.id, ...updated.data() } });
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  const DM_DOC_MIMES = {
    pdf: 'application/pdf',
    csv: 'text/csv',
    xls: 'application/vnd.ms-excel',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    doc: 'application/msword',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  };
  const DM_ALLOWED_DOC_MIMES = new Set(Object.values(DM_DOC_MIMES));

  function resolveDmMime(fileName, rawMime) {
    let detectedMime = String(rawMime || 'application/octet-stream').split(';')[0].trim().toLowerCase() || 'application/octet-stream';
    const extLower = (String(fileName || '').split('.').pop() || '').toLowerCase();
    const mediaMimes = { jpg:'image/jpeg', jpeg:'image/jpeg', png:'image/png', webp:'image/webp', gif:'image/gif', heic:'image/heic', heif:'image/heif', mp4:'video/mp4', mov:'video/quicktime', webm:'video/webm' };
    if (detectedMime === 'application/octet-stream' && mediaMimes[extLower]) detectedMime = mediaMimes[extLower];
    if (detectedMime === 'application/octet-stream' && DM_DOC_MIMES[extLower]) {
      detectedMime = DM_DOC_MIMES[extLower];
    }
    const allowed = detectedMime.startsWith('image/') || detectedMime.startsWith('video/') || DM_ALLOWED_DOC_MIMES.has(detectedMime);
    const ext = (extLower || detectedMime.split('/')[1] || 'bin').replace(/[^a-z0-9]/gi, '').slice(0, 8) || 'bin';
    return { detectedMime, allowed, ext };
  }

  // 12a. Create signed direct upload URL (bypasses Vercel 4.5 MB body limit; supports up to 20 MB)
  app.post('/api/digital-marketing/upload-url', auth, async (req, res) => {
    try {
      const { fileName, mimeType, size } = req.body || {};
      const fileSize = Number(size || 0);
      if (fileSize > 20 * 1024 * 1024) {
        return res.status(413).json({ ok: false, error: 'File exceeds 20 MB limit' });
      }
      const { detectedMime, allowed, ext } = resolveDmMime(fileName, mimeType);
      if (!allowed) {
        return res.status(400).json({ ok: false, error: 'Only image, video, PDF, CSV, Excel, and Word files are allowed' });
      }
      if (!supabase?.storage) {
        return res.status(503).json({ ok: false, error: 'Storage is not configured for direct uploads' });
      }
      const today = new Date().toISOString().slice(0, 10);
      const bucket = 'digital-marketing';
      await supabase.storage.createBucket(bucket, { public: true }).catch(() => {});
      const cleanName = `${Date.now()}-${crypto.randomBytes(4).toString('hex')}.${ext}`;
      const path = `${today}/${cleanName}`;
      const { data: signed, error: signErr } = await supabase.storage.from(bucket).createSignedUploadUrl(path);
      if (signErr || !signed?.signedUrl) {
        return res.status(500).json({ ok: false, error: signErr?.message || 'Could not create upload URL' });
      }
      const { data: pub } = supabase.storage.from(bucket).getPublicUrl(path);
      return res.json({
        ok: true,
        signedUrl: signed.signedUrl,
        token: signed.token || '',
        path,
        publicUrl: pub.publicUrl,
        mimeType: detectedMime,
        folder: today,
      });
    } catch (err) {
      return res.status(500).json({ ok: false, error: err.message });
    }
  });

  // 12b. Upload Image or Video (up to 20 MB) to Supabase Storage for exact-quality download
  app.post('/api/digital-marketing/upload', express.raw({ type: 'application/octet-stream', limit: '25mb' }), express.json({ limit: '28mb' }), auth, async (req, res) => {
    try {
      let buffer;
      let detectedMime = 'application/octet-stream';
      let fileName = '';
      if (Buffer.isBuffer(req.body)) {
        buffer = req.body;
        detectedMime = String(req.headers['x-mime-type'] || 'application/octet-stream');
        fileName = decodeURIComponent(String(req.headers['x-file-name'] || ''));
      } else {
        const { dataUrl, fileName: fn, mimeType } = req.body || {};
        if (!dataUrl || typeof dataUrl !== 'string' || !dataUrl.includes(',')) {
          return res.status(400).json({ ok: false, error: 'Invalid file payload' });
        }
        const [meta, b64] = dataUrl.split(',');
        detectedMime = mimeType || (meta.match(/data:([^;]+)/) || [])[1] || 'application/octet-stream';
        fileName = fn || '';
        buffer = Buffer.from(b64, 'base64');
      }
      const resolved = resolveDmMime(fileName, detectedMime);
      detectedMime = resolved.detectedMime;
      if (!resolved.allowed) {
        return res.status(400).json({ ok: false, error: 'Only image, video, PDF, CSV, Excel, and Word files are allowed' });
      }
      if (buffer.length > 20 * 1024 * 1024) {
        return res.status(413).json({ ok: false, error: 'File exceeds 20 MB limit' });
      }
      if (!supabase?.storage) {
        if (buffer.length <= 700 * 1024) {
          return res.json({ ok: true, url: `data:${detectedMime};base64,${buffer.toString('base64')}`, mimeType: detectedMime, size: buffer.length });
        }
        return res.status(503).json({ ok: false, error: 'Storage is not configured for large files' });
      }
      const today = new Date().toISOString().slice(0, 10);
      const bucket = 'digital-marketing';
      await supabase.storage.createBucket(bucket, { public: true }).catch(() => {});
      const ext = resolved.ext;
      const cleanName = `${Date.now()}-${crypto.randomBytes(4).toString('hex')}.${ext}`;
      const path = `${today}/${cleanName}`;
      const { error: upErr } = await supabase.storage.from(bucket).upload(path, buffer, {
        contentType: detectedMime,
        upsert: false,
      });
      if (upErr) {
        return res.status(500).json({ ok: false, error: upErr.message });
      }
      const { data: pub } = supabase.storage.from(bucket).getPublicUrl(path);

      // Optional non-blocking Google Drive daily folder sync
      if (process.env.GOOGLE_DRIVE_FOLDER_ID && process.env.GOOGLE_SERVICE_ACCOUNT_JSON) {
        (async () => {
          const sa = JSON.parse(process.env.GOOGLE_SERVICE_ACCOUNT_JSON);
          const nowSec = Math.floor(Date.now() / 1000);
          const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
          const claim = Buffer.from(JSON.stringify({
            iss: sa.client_email,
            scope: 'https://www.googleapis.com/auth/drive.file',
            aud: 'https://oauth2.googleapis.com/token',
            exp: nowSec + 3600,
            iat: nowSec,
          })).toString('base64url');
          const sig = crypto.sign('RSA-SHA256', Buffer.from(`${header}.${claim}`), sa.private_key).toString('base64url');
          const tokRes = await fetch('https://oauth2.googleapis.com/token', {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: `grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer&assertion=${header}.${claim}.${sig}`,
          }).then((r) => r.json());
          if (!tokRes.access_token) return;
          const authHdr = { Authorization: `Bearer ${tokRes.access_token}` };
          const q = encodeURIComponent(`name='${today}' and '${process.env.GOOGLE_DRIVE_FOLDER_ID}' in parents and mimeType='application/vnd.google-apps.folder' and trashed=false`);
          const list = await fetch(`https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id)`, { headers: authHdr }).then((r) => r.json());
          let folderId = list.files?.[0]?.id;
          if (!folderId) {
            const created = await fetch('https://www.googleapis.com/drive/v3/files', {
              method: 'POST',
              headers: { ...authHdr, 'Content-Type': 'application/json' },
              body: JSON.stringify({ name: today, mimeType: 'application/vnd.google-apps.folder', parents: [process.env.GOOGLE_DRIVE_FOLDER_ID] }),
            }).then((r) => r.json());
            folderId = created.id;
          }
          if (!folderId) return;
          const boundary = `ae_${crypto.randomBytes(6).toString('hex')}`;
          const metaPart = Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name: fileName || cleanName, parents: [folderId] })}\r\n--${boundary}\r\nContent-Type: ${detectedMime}\r\n\r\n`);
          const endPart = Buffer.from(`\r\n--${boundary}--`);
          await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart', {
            method: 'POST',
            headers: { ...authHdr, 'Content-Type': `multipart/related; boundary=${boundary}` },
            body: Buffer.concat([metaPart, buffer, endPart]),
          });
        })().catch(() => {});
      }

      res.json({ ok: true, url: pub.publicUrl, mimeType: detectedMime, size: buffer.length, folder: today });
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // 13. Delete / Cancel a poster request
  app.delete('/api/digital-marketing/requests/:id', auth, async (req, res) => {
    try {
      await (await col()).doc(req.params.id).delete();
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // 14. Admin: List all Digital Marketer attendance records
  app.get('/api/digital-marketing/attendance/all', ...admin, async (req, res) => {
    try {
      const attCol = (await database()).collection('dm_attendance');
      const snap = await attCol.orderBy('date', 'desc').limit(60).get();
      const records = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      res.json({ ok: true, records });
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // 15. Meta Ads: List Meta Ads (role-aware)
  app.get('/api/digital-marketing/meta-ads', auth, async (req, res) => {
    try {
      const adsCol = (await database()).collection('dm_meta_ads');
      const snap = await adsCol.orderBy('createdAt', 'desc').limit(100).get();
      let ads = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      const role = req.auth?.profile?.role || req.user?.role;
      if (role === 'digital_marketing' || role === 'staff') {
        const ident = await resolveIdentity(req);
        ads = ads.filter((ad) => matchesMarketer(ident, ad.createdByUid, ad.createdByEmail, ad.createdByName));
      } else if (role === 'sales' || role === 'field_manager') {
        const ident = await resolveIdentity(req);
        ads = ads.filter((ad) => {
          if (ad.sharedTo !== 'sales_and_admin') return false;
          if (!String(ad.sharedSalesUid || '').trim() && !String(ad.sharedSalesName || '').trim()) return true;
          return matchesMarketer(ident, ad.sharedSalesUid, ad.sharedSalesEmail, ad.sharedSalesName);
        });
      }
      res.json({ ok: true, ads });
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // 16. Meta Ads: Create / Log a Meta Ad (post, budget, leads, screenshot)
  app.post('/api/digital-marketing/meta-ads', auth, async (req, res) => {
    try {
      const { adName, postUrl, budget, leadsCount, leadsText, screenshotUrl, notes } = req.body || {};
      if (!adName) {
        return res.status(400).json({ ok: false, error: 'Ad name is required' });
      }
      const now = new Date().toISOString();
      const adsCol = (await database()).collection('dm_meta_ads');
      const docRef = adsCol.doc();
      const ad = {
        id: docRef.id,
        adName: String(adName).trim(),
        postUrl: postUrl || '',
        budget: Number(budget) || 0,
        leadsCount: Number(leadsCount) || 0,
        leadsText: leadsText ? String(leadsText).trim() : '',
        screenshotUrl: screenshotUrl || '',
        notes: notes ? String(notes).trim() : '',
        createdByUid: req.auth?.user?.id || req.auth?.profile?.id || '',
        createdByEmail: String(req.auth?.user?.email || req.user?.email || '').trim().toLowerCase(),
        createdByName: req.auth?.profile?.full_name || req.auth?.user?.email || 'Digital Marketer',
        createdAt: now,
      };
      await docRef.set(ad);
      res.status(201).json({ ok: true, ad });
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // 17. Meta Ads: Delete a Meta Ad
  app.delete('/api/digital-marketing/meta-ads/:id', auth, async (req, res) => {
    try {
      await (await database()).collection('dm_meta_ads').doc(req.params.id).delete();
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // 18. Meta Ads: Share Leads to selected Sales person (auto-copy to Admin) or Admin Only
  app.post('/api/digital-marketing/meta-ads/:id/share-leads', auth, async (req, res) => {
    try {
      const target = req.body?.target === 'admin' ? 'admin' : 'sales';
      const salesUid = req.body?.salesUid ? String(req.body.salesUid) : '';
      const salesName = req.body?.salesName ? String(req.body.salesName) : '';
      if (target === 'sales' && !salesUid) {
        return res.status(400).json({ ok: false, error: 'Please select a Sales person' });
      }
      const sharedTo = target === 'sales' ? 'sales_and_admin' : 'admin_only';
      const now = new Date().toISOString();
      const db = await database();
      const adRef = db.collection('dm_meta_ads').doc(req.params.id);
      const adSnap = await adRef.get();
      if (!adSnap.exists) {
        return res.status(404).json({ ok: false, error: 'Meta Ad not found' });
      }
      let salesEmail = '';
      if (target === 'sales' && salesUid) {
        const sDoc = await (await usersCol()).doc(salesUid).get().catch(() => null);
        salesEmail = sDoc?.exists ? String(sDoc.data()?.email || '').trim().toLowerCase() : '';
      }
      const adData = adSnap.data();
      await adRef.update({
        sharedTo,
        sharedAt: now,
        sharedSalesUid: target === 'sales' ? salesUid : '',
        sharedSalesName: target === 'sales' ? salesName : '',
        sharedSalesEmail: target === 'sales' ? salesEmail : '',
      });

      const notifCol = db.collection('dm_notifications');
      const senderName = req.auth?.profile?.full_name || req.auth?.user?.email || 'Digital Marketer';
      const leadsSummary = `${adData.leadsCount || 0} leads from "${adData.adName}"`;

      if (target === 'sales') {
        await Promise.all([
          notifCol.doc().set({
            audience: 'sales',
            recipientUid: salesUid,
            recipientName: salesName,
            recipientEmail: salesEmail,
            title: 'New Meta Ads Leads Shared',
            message: `${senderName} shared ${leadsSummary} to ${salesName || 'Sales'}.`,
            adId: req.params.id,
            read: false,
            createdAt: now,
          }),
          notifCol.doc().set({
            audience: 'admin',
            title: 'Leads Shared to Sales (Auto-copy)',
            message: `${senderName} shared ${leadsSummary} to ${salesName || 'Sales'} (auto-copied to Admin).`,
            adId: req.params.id,
            read: false,
            createdAt: now,
          }),
        ]);
      } else {
        await notifCol.doc().set({
          audience: 'admin',
          title: 'Meta Ads Leads (Admin Only)',
          message: `${senderName} shared ${leadsSummary} to Admin only.`,
          adId: req.params.id,
          read: false,
          createdAt: now,
        });
      }

      // Send email to selected Sales person (if target === 'sales') and Admin (always)
      try {
        const smtpUser = process.env.TITAN_SMTP_USER || process.env.SMTP_USER;
        const smtpPass = process.env.TITAN_SMTP_PASS || process.env.SMTP_PASS;
        if (smtpUser && smtpPass) {
          const nodemailer = require('nodemailer');
          const host = process.env.TITAN_SMTP_HOST || 'smtpout.secureserver.net';
          const port = Number(process.env.TITAN_SMTP_PORT || 465);
          const transport = nodemailer.createTransport({
            host,
            port,
            secure: port === 465,
            auth: { user: smtpUser, pass: smtpPass },
          });
          const uCol = await usersCol();
          const adminSnap = await uCol.where('role', '==', 'admin').limit(5).get().catch(() => ({ docs: [] }));
          const adminEmails = adminSnap.docs.map((d) => d.data()?.email).filter(Boolean);
          if (!adminEmails.includes('info@affiliateinnovations.co.in')) {
            adminEmails.push('info@affiliateinnovations.co.in');
          }

          const toList = target === 'sales'
            ? Array.from(new Set([salesEmail, ...adminEmails].filter(Boolean)))
            : Array.from(new Set(adminEmails.filter(Boolean)));

          if (toList.length > 0) {
            const subject = target === 'sales'
              ? `Meta Ads Leads Shared to ${salesName || 'Sales'}: ${adData.adName}`
              : `Meta Ads Leads (Admin Only): ${adData.adName}`;
            const textBody = [
              `Shared by: ${senderName}`,
              `Ad Name: ${adData.adName}`,
              `Leads Count: ${adData.leadsCount || 0}`,
              `Budget: ₹${adData.budget || 0}`,
              adData.leadsText ? `\nLeads:\n${adData.leadsText}` : '',
              adData.screenshotUrl ? `\nAttachment: ${adData.screenshotUrl}` : '',
            ].filter(Boolean).join('\n');
            const marketerEmail = req.auth?.user?.email || smtpUser;
            transport.sendMail({
              from: `${senderName} <${smtpUser}>`,
              replyTo: marketerEmail,
              to: toList,
              subject,
              text: textBody,
            }).catch(() => {});
          }
        }
      } catch {}

      res.json({ ok: true, sharedTo, sharedAt: now, sharedSalesUid: salesUid, sharedSalesName: salesName });
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // 19. Notifications: List recent notifications (role-aware)
  app.get('/api/digital-marketing/notifications', auth, async (req, res) => {
    try {
      const db = await database();
      const snap = await db.collection('dm_notifications').limit(100).get();
      const role = req.auth?.profile?.role || req.user?.role;
      let notifications = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      if (role === 'admin') {
        notifications = notifications.filter((n) => !n.audience || n.audience === 'admin' || n.audience === 'all');
      } else if (role === 'sales' || role === 'field_manager') {
        const ident = await resolveIdentity(req);
        notifications = notifications.filter((n) => {
          if (n.audience !== 'sales' && n.audience !== 'all') return false;
          if (!String(n.recipientUid || '').trim() && !String(n.recipientName || '').trim()) return true;
          return matchesMarketer(ident, n.recipientUid, n.recipientEmail, n.recipientName);
        });
      } else {
        const ident = await resolveIdentity(req);
        notifications = notifications.filter((n) => {
          if (n.audience === 'all' || n.audience === 'digital_marketing') {
            if (!String(n.recipientUid || '').trim() && !String(n.recipientName || '').trim()) return true;
            return matchesMarketer(ident, n.recipientUid, n.recipientEmail, n.recipientName);
          }
          if (n.recipientUid || n.recipientEmail) {
            return matchesMarketer(ident, n.recipientUid, n.recipientEmail, n.recipientName);
          }
          return false;
        });
      }
      notifications = notifications
        .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
        .slice(0, 30);
      res.json({ ok: true, notifications });
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // 20. Notifications: Mark visible notifications as read
  app.post('/api/digital-marketing/notifications/mark-read', auth, async (req, res) => {
    try {
      const db = await database();
      const snap = await db.collection('dm_notifications').where('read', '==', false).limit(100).get();
      const role = req.auth?.profile?.role || req.user?.role;
      let docs = snap.docs;
      if (role === 'admin') {
        docs = docs.filter((d) => {
          const n = d.data() || {};
          return !n.audience || n.audience === 'admin' || n.audience === 'all';
        });
      } else if (role === 'sales' || role === 'field_manager') {
        const ident = await resolveIdentity(req);
        docs = docs.filter((d) => {
          const n = d.data() || {};
          if (n.audience !== 'sales' && n.audience !== 'all') return false;
          if (!String(n.recipientUid || '').trim() && !String(n.recipientName || '').trim()) return true;
          return matchesMarketer(ident, n.recipientUid, n.recipientEmail, n.recipientName);
        });
      } else {
        const ident = await resolveIdentity(req);
        docs = docs.filter((d) => {
          const n = d.data() || {};
          if (n.audience === 'all' || n.audience === 'digital_marketing') {
            if (!String(n.recipientUid || '').trim() && !String(n.recipientName || '').trim()) return true;
            return matchesMarketer(ident, n.recipientUid, n.recipientEmail, n.recipientName);
          }
          if (n.recipientUid || n.recipientEmail) {
            return matchesMarketer(ident, n.recipientUid, n.recipientEmail, n.recipientName);
          }
          return false;
        });
      }
      await Promise.all(docs.map((d) => d.ref.update({ read: true })));
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // 21. Admin: Remove a Digital Marketing staff member (Firestore + Supabase Auth/profile)
  app.delete('/api/digital-marketing/staff/:id', ...admin, async (req, res) => {
    try {
      const ref = (await usersCol()).doc(req.params.id);
      const snap = await ref.get();
      if (!snap.exists) {
        return res.status(404).json({ ok: false, error: 'Staff member not found' });
      }
      const u = snap.data() || {};
      if (u.role === 'admin') {
        return res.status(403).json({ ok: false, error: 'Cannot delete an admin account' });
      }
      if (u.role === 'field_manager' || u.role === 'sales') {
        return res.status(403).json({ ok: false, error: 'Manage Field Managers from the Field Managers page' });
      }
      const email = String(u.email || '').trim().toLowerCase();
      await ref.delete();
      if (supabase && email) {
        try {
          const listed = await supabase.auth.admin.listUsers({ page: 1, perPage: 1000 });
          const found = (listed?.data?.users || []).find((x) => String(x.email || '').toLowerCase() === email);
          if (found) {
            try { await supabase.from('expense_members').delete().eq('profile_id', found.id); } catch {}
            try { await supabase.from('profiles').delete().eq('id', found.id); } catch {}
            try { await supabase.auth.admin.deleteUser(found.id); } catch {}
          }
        } catch (e) {
          console.error('[DM] Supabase staff delete error:', e?.message || e);
        }
      }
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // 22. Admin: Delete a single attendance log
  app.delete('/api/digital-marketing/attendance/:id', ...admin, async (req, res) => {
    try {
      await (await database()).collection('dm_attendance').doc(req.params.id).delete();
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // 23. Admin: Clear all Digital Marketing data (requests, Meta Ads, attendance, notifications, storage files)
  app.post('/api/digital-marketing/admin/clear-all', ...admin, async (req, res) => {
    try {
      if (req.body?.confirm !== 'CLEAR_DM_DATA') {
        return res.status(400).json({ ok: false, error: 'Confirmation required' });
      }
      const db = await database();
      const counts = {};
      for (const name of ['poster_requests', 'dm_meta_ads', 'dm_attendance', 'dm_notifications']) {
        let deleted = 0;
        while (true) {
          const snap = await db.collection(name).limit(200).get();
          if (snap.empty) break;
          await Promise.all(snap.docs.map((d) => d.ref.delete()));
          deleted += snap.size;
          if (snap.size < 200) break;
        }
        counts[name] = deleted;
      }
      let storageDeleted = 0;
      if (supabase?.storage) {
        try {
          const bucket = 'digital-marketing';
          const paths = [];
          const { data: top } = await supabase.storage.from(bucket).list('', { limit: 1000 });
          for (const item of (top || [])) {
            if (!item.id) {
              const { data: nested } = await supabase.storage.from(bucket).list(item.name, { limit: 1000 });
              for (const f of (nested || [])) paths.push(`${item.name}/${f.name}`);
            } else {
              paths.push(item.name);
            }
          }
          if (paths.length > 0) {
            const { data: rm } = await supabase.storage.from(bucket).remove(paths);
            storageDeleted = rm?.length || 0;
          }
        } catch (e) {
          console.error('[DM] storage clear error:', e?.message || e);
        }
      }
      res.json({ ok: true, counts, storageDeleted });
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });
}

module.exports = { registerDigitalMarketing };
