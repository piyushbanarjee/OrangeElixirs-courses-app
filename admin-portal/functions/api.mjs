import express from 'express';
import { randomUUID } from 'node:crypto';
import { testerEmail, testerGrantRef } from './tester-grants.mjs';
import { normalizeChapters } from './course-access.mjs';
import { AppError, requireValue, text, plainText, id, courseInput, assertRole, APP_CONTENT_KEYS, LEGAL_DOC_TYPES } from './domain.mjs';

export function createApi({ db, auth, storage, allowedOrigins = [], chapterCourseId, logger = console }) {
  const app = express();
  app.disable('x-powered-by');
  const resolveOrigins = () => (typeof allowedOrigins === 'function' ? allowedOrigins() : allowedOrigins);
  app.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    res.set('X-Content-Type-Options', 'nosniff');
    const origin = req.get('origin');
    if (origin) {
      if (!resolveOrigins().includes(origin)) return res.status(403).json({ error: 'This portal address is not authorized.' });
      res.set('Access-Control-Allow-Origin', origin); res.vary('Origin');
      res.set('Access-Control-Allow-Headers', 'Authorization, Content-Type');
      res.set('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    }
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    next();
  });
  const route = (fn) => (req, res, next) => Promise.resolve(fn(req, res)).catch(next);
  app.use((req, res, next) => {
    (async () => {
      const token = /^Bearer (.+)$/.exec(req.get('authorization') || '')?.[1];
      requireValue(token, 'Please sign in with Google.', 401);
      let decoded;
      try { decoded = await auth.verifyIdToken(token, true); } catch { throw new AppError(401, 'Your session expired. Please sign in again.'); }
      requireValue(decoded.email_verified === true && decoded.firebase?.sign_in_provider === 'google.com', 'Use a verified Google account.', 403);
      const staff = (await db.doc(`staff/${decoded.uid}`).get()).data();
      assertRole(staff);
      req.actor = { ...staff, uid: decoded.uid, email: decoded.email };
    })().then(() => next(), next);
  });
  app.use(express.json({ limit: '15mb' }));

  const commit = (actor, ownerOnly, action, target, work) => db.runTransaction(async (tx) => {
    const staff = (await tx.get(db.doc(`staff/${actor.uid}`))).data();
    assertRole(staff, ownerOnly);
    const result = await work(tx);
    tx.create(db.collection('admin_audit').doc(), { actorUid: actor.uid, actorEmail: actor.email, action, target, createdAt: new Date().toISOString() });
    return result;
  });
  const page = async (path, cursor) => {
    const chronological = ['admin_audit', 'courses'].includes(path);
    let query = db.collection(path);
    if (chronological) query = query.orderBy('createdAt', 'desc');
    query = query.orderBy('__name__').limit(51);
    if (cursor) {
      const last = await db.doc(`${path}/${id(cursor)}`).get();
      requireValue(last.exists, 'This page changed. Refresh the list.', 409);
      query = query.startAfter(last);
    }
    const snapshot = await query.get();
    const docs = snapshot.docs.slice(0, 50);
    return { items: docs.map(d => ({ ...d.data(), id: d.id })), next: snapshot.size > 50 ? docs.at(-1).id : null };
  };
  app.get('/session', route(async (req, res) => res.json({ uid: req.actor.uid, email: req.actor.email, role: req.actor.role,
    media: { pdf: Boolean(storage?.configured) } })));
  app.get('/tester-grants', route(async (req, res) => {
    assertRole(req.actor, true);
    const grants = await page('tester_grants', req.query.cursor);
    if (req.query.includeAudit !== '1') return res.json(grants);
    const auditSnap = await db.collection('admin_audit').orderBy('createdAt', 'desc').limit(50).get();
    const audit = auditSnap.docs
      .map(d => ({ ...d.data(), id: d.id }))
      .filter(entry => entry.action === 'tester.invite' || entry.action === 'tester.revoke')
      .slice(0, 20);
    res.json({ ...grants, audit });
  }));
  app.post('/tester-grants', route(async (req, res) => {
    const email = testerEmail(req.body.email);
    const validity = req.body.accessDays;
    requireValue(chapterCourseId && email, 'Enter a valid tester email address.');
    requireValue(Number.isInteger(validity) && validity >= 1 && validity <= 365,
      'Choose 1 to 365 days of tester access.');
    const ref = testerGrantRef(db, email);
    await commit(req.actor, true, 'tester.invite', ref.id, async tx => {
      const existing = await tx.get(ref);
      const time = Date.now();
      tx.set(ref, {
        email,
        courseId: chapterCourseId,
        expiresAtMs: time + validity * 86400000,
        updatedAtMs: time,
        grantedBy: req.actor.uid,
        grantedByEmail: req.actor.email || null,
        revokedAtMs: null,
        revokedBy: null,
        revokedByEmail: null,
        ...(!existing.exists ? { createdAtMs: time } : {}),
      }, { merge: true });
    });
    res.status(201).json({ ok: true });
  }));
  app.delete('/tester-grants/:id', route(async (req, res) => {
    const ref = db.doc('tester_grants/' + id(req.params.id));
    await commit(req.actor, true, 'tester.revoke', ref.id, async tx => {
      requireValue((await tx.get(ref)).exists, 'Tester invitation not found.', 404);
      tx.update(ref, {
        revokedAtMs: Date.now(),
        revokedBy: req.actor.uid,
        revokedByEmail: req.actor.email || null,
      });
    });
    res.json({ ok: true });
  }));
  app.get('/sandbox-testers', route(async (req, res) => {
    assertRole(req.actor, true);
    res.json(await page('sandbox_testers', req.query.cursor));
  }));
  app.post('/sandbox-testers', route(async (req, res) => {
    const uid = id(req.body.uid);
    const note = plainText(req.body.note || '', 'Note', 200, false);
    const ref = db.doc(`sandbox_testers/${uid}`);
    const saved = await commit(req.actor, true, 'sandbox_tester.add', uid, async tx => {
      const record = {
        uid,
        allowed: true,
        ...(note ? { note } : {}),
        addedBy: req.actor.uid,
        createdAt: new Date().toISOString(),
      };
      tx.set(ref, record);
      return record;
    });
    res.status(201).json({ ok: true, item: saved });
  }));
  app.delete('/sandbox-testers/:uid', route(async (req, res) => {
    const uid = id(req.params.uid);
    const ref = db.doc(`sandbox_testers/${uid}`);
    await commit(req.actor, true, 'sandbox_tester.remove', uid, async tx => {
      requireValue((await tx.get(ref)).exists, 'Sandbox tester not found.', 404);
      tx.delete(ref);
    });
    res.json({ ok: true });
  }));
  app.get('/overview', route(async (req, res) => {
    const collections = ['users', 'courses'];
    const [counts, coursesSnap, conversionsSnap] = await Promise.all([
      Promise.all(collections.map(c => db.collection(c).count().get())),
      db.collection('courses').limit(20).get(),
      req.actor.role === 'owner'
        ? db.collection('store_transactions').orderBy('updatedAt', 'desc').limit(20).get().catch(() => ({ docs: [] }))
        : Promise.resolve({ docs: [] }),
    ]);
    const summary = Object.fromEntries(collections.map((c, i) => [c, counts[i].data().count]));
    const courseDocs = coursesSnap.docs.map(d => ({ ...d.data(), id: d.id }));
    const publishedCourses = courseDocs.filter(c => !c.status || c.status === 'published').length;
    let freeChapters = 0;
    let paidChapters = 0;
    for (const course of courseDocs) {
      for (const ch of normalizeChapters(course.modules)) {
        if (ch.isFree) freeChapters += 1;
        else paidChapters += 1;
      }
    }
    const recentConversions = conversionsSnap.docs
      .filter(d => d.data()?.environment !== 'SANDBOX')
      .slice(0, 8)
      .map(d => {
        const tx = d.data();
        return {
          id: d.id.slice(0, 10),
          courseId: tx.courseId || chapterCourseId || null,
          source: tx.source || null,
          type: tx.type || null,
          status: tx.status || 'completed',
          environment: tx.environment || null,
          pricePaise: tx.pricePaise ?? null,
          currency: tx.currency || null,
          updatedAt: tx.updatedAt || null,
        };
      });
    res.json({
      ...summary,
      publishedCourses,
      freeChapters,
      paidChapters,
      recentConversions,
    });
  }));
  const redactUserForActor = (record, actor) => {
    if (!record || actor.role === 'owner') return record;
    const { email: _email, ...rest } = record;
    return rest;
  };
  for (const name of ['courses', 'users', 'staff', 'admin_audit']) {
    app.get(`/${name}`, route(async (req, res) => {
      if (['staff', 'admin_audit'].includes(name)) assertRole(req.actor, true);
      if (name === 'courses' && chapterCourseId) {
        const course = await db.doc('courses/' + chapterCourseId).get();
        if (!course.exists) return res.json({ items: [], next: null });
        const data = course.data();
        return res.json({ items: [{ ...data, id: course.id, modules: normalizeChapters(data.modules) }], next: null });
      }
      const raw = typeof req.query.q === 'string' ? req.query.q.trim() : '';
      const q = raw.toLowerCase();
      if (name === 'users') {
        let result;
        if (raw) {
          const byEmail = req.actor.role === 'owner'
            ? await db.collection('users')
              .where('email', '>=', q)
              .where('email', '<=', q + '\uf8ff')
              .orderBy('email')
              .limit(50)
              .get()
            : { docs: [] };
          const byId = /^[a-zA-Z0-9_-]{1,128}$/.test(raw)
            ? await db.doc(`users/${id(raw)}`).get()
            : null;
          const seen = new Map(byEmail.docs.map(d => [d.id, { ...d.data(), id: d.id }]));
          if (byId?.exists) seen.set(byId.id, { ...byId.data(), id: byId.id });
          if (seen.size === 0) {
            const batch = await db.collection('users').limit(250).get();
            for (const d of batch.docs) {
              const data = d.data();
              const searchable = req.actor.role === 'owner' ? `${data.displayName || ''} ${data.email || ''}` : `${data.displayName || ''}`;
              if (searchable.toLowerCase().includes(q)) {
                seen.set(d.id, { ...data, id: d.id });
                if (seen.size >= 50) break;
              }
            }
          }
          result = { items: [...seen.values()], next: null };
        } else {
          result = await page('users', req.query.cursor);
        }
        const items = result.items.map(item => redactUserForActor(item, req.actor));
        logger.info?.('admin.users.view', {
          actorUid: req.actor.uid,
          actorRole: req.actor.role,
          mode: raw ? 'search' : 'list',
          resultCount: items.length,
        });
        return res.json({ ...result, items });
      }
      res.json(await page(name, req.query.cursor));
    }));
  }
  const readCourseInput = input => {
    if (!chapterCourseId) return courseInput(input);
    const data = courseInput({ ...input, pricePaise: 0, accessDays: input.accessDays ?? 30, playProductId: '' });
    if (data.status === 'published') {
      requireValue(data.modules.every(chapter => storage.ownsPdf(chapter.pdfUrl)), 'Upload a PDF for every chapter before publishing.');
    }
    const plannedPricePaise = input.plannedPricePaise ?? null;
    requireValue(plannedPricePaise === null || (Number.isSafeInteger(plannedPricePaise) &&
      plannedPricePaise >= 0 && plannedPricePaise <= 100000000), 'Enter a valid planned price.');
    return {
      ...data,
      storeBilling: true,
      plannedPricePaise,
      pricePaise: null,
      modules: data.modules.map(({ id, title, pdfUrl, isFree, order }) => ({ id, title, pdfUrl, isFree, order })),
    };
  };
  app.post('/courses', route(async (req, res) => {
    const data = readCourseInput(req.body);
    const ref = chapterCourseId ? db.doc("courses/" + chapterCourseId) : db.collection('courses').doc();
    await commit(req.actor, true, 'course.create', ref.id, async tx => {
      if (chapterCourseId) data.accessTerms = [{ effectiveAtMs: 0, accessDays: data.accessDays }];
      if (chapterCourseId) requireValue(!(await tx.get(ref)).exists, 'The course already exists. Edit it instead.', 409);
      tx.create(ref, { ...data, revision: 1, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
    });
    res.status(201).json({ id: ref.id });
  }));
  app.put('/courses/:id', route(async (req, res) => {
    const ref = db.doc(`courses/${id(req.params.id)}`);
    const data = readCourseInput(req.body);
    await commit(req.actor, true, 'course.update', ref.id, async tx => {
      const current = await tx.get(ref);
      requireValue(current.exists, 'Course not found.', 404);
      requireValue((current.data().revision || 0) === req.body.expectedRevision, 'This course changed elsewhere. Reload before saving.', 409);
      const previous = current.data();
      const effectiveAtMs = Date.now();
      if (chapterCourseId && data.accessDays !== (previous.accessDays ?? 30)) {
        data.accessTerms = [
          ...(previous.accessTerms || [{ effectiveAtMs: 0, accessDays: previous.accessDays ?? 30 }]),
          { effectiveAtMs, accessDays: data.accessDays },
        ];
      }
      tx.update(ref, { ...data, revision: (previous.revision || 0) + 1, updatedAt: new Date(effectiveAtMs).toISOString() });
    });
    res.json({ ok: true });
  }));
  app.put('/courses/:id/chapters/reorder', route(async (req, res) => {
    const ref = db.doc(`courses/${id(req.params.id)}`);
    const chapterIds = req.body.chapterIds;
    requireValue(Array.isArray(chapterIds) && chapterIds.length > 0, 'Provide an ordered list of chapter IDs.');
    const requestedIds = chapterIds.map(value => id(value));
    const unique = new Set(requestedIds);
    requireValue(unique.size === requestedIds.length, 'Chapter identifiers must be unique.');
    const updated = await commit(req.actor, true, 'course.chapters.reorder', ref.id, async tx => {
      const current = await tx.get(ref);
      requireValue(current.exists, 'Course not found.', 404);
      const previous = current.data();
      if (req.body.expectedRevision !== undefined) {
        requireValue((previous.revision || 0) === req.body.expectedRevision, 'This course changed elsewhere. Reload before saving.', 409);
      }
      const existingModules = normalizeChapters(previous.modules);
      requireValue(existingModules.length === requestedIds.length && existingModules.every(m => unique.has(m.id)),
        'Chapter list does not match the saved course chapters.');
      const byId = new Map(existingModules.map(m => [m.id, m]));
      const modules = requestedIds.map((chapterId, index) => ({ ...byId.get(chapterId), order: index }));
      const revision = (previous.revision || 0) + 1;
      tx.update(ref, { modules, revision, updatedAt: new Date().toISOString() });
      return { revision, modules };
    });
    res.json({ ok: true, ...updated });
  }));
  app.put('/courses/:id/chapters/:chapterId/access', route(async (req, res) => {
    const ref = db.doc(`courses/${id(req.params.id)}`);
    const chapterId = id(req.params.chapterId);
    requireValue(typeof req.body.isFree === 'boolean', 'Specify whether the chapter is free or paid.');
    const isFree = req.body.isFree;
    const updated = await commit(req.actor, true, 'course.chapter.access', `${ref.id}/${chapterId}`, async tx => {
      const current = await tx.get(ref);
      requireValue(current.exists, 'Course not found.', 404);
      const previous = current.data();
      if (req.body.expectedRevision !== undefined) {
        requireValue((previous.revision || 0) === req.body.expectedRevision, 'This course changed elsewhere. Reload before saving.', 409);
      }
      const existingModules = normalizeChapters(previous.modules);
      requireValue(existingModules.some(m => m.id === chapterId), 'Chapter not found.', 404);
      const modules = existingModules.map(m => (m.id === chapterId ? { ...m, isFree } : m));
      const revision = (previous.revision || 0) + 1;
      tx.update(ref, { modules, revision, updatedAt: new Date().toISOString() });
      return { revision, modules };
    });
    res.json({ ok: true, ...updated });
  }));
  // Archive instead of destroying courses or their purchase/progress history.
  app.delete('/courses/:id', route(async (req, res) => {
    const ref = db.doc(`courses/${id(req.params.id)}`);
    await commit(req.actor, true, 'course.archive', ref.id, async tx => {
      const current = await tx.get(ref); requireValue(current.exists, 'Course not found.', 404);
      requireValue((current.data().revision || 0) === req.body.expectedRevision, 'This course changed elsewhere. Reload before archiving.', 409);
      tx.update(ref, { status: 'archived', revision: (current.data().revision || 0) + 1, updatedAt: new Date().toISOString() });
    });
    res.json({ ok: true });
  }));
  app.post('/staff', route(async (req, res) => {
    const email = text(req.body.email, 'Google email', 254).toLowerCase();
    let target;
    try { target = await auth.getUserByEmail(email); } catch { throw new AppError(404, 'Ask this person to sign into the student app or portal with Google first.'); }
    requireValue(target.uid !== req.actor.uid, 'You cannot change your own access.');
    await commit(req.actor, true, 'admin.grant', target.uid, async tx => {
      const current = await tx.get(db.doc(`staff/${target.uid}`));
      requireValue(current.data()?.role !== 'owner', 'Owner access cannot be changed here.', 403);
      tx.set(db.doc(`staff/${target.uid}`), { role: 'admin', email, displayName: target.displayName || email, active: true, grantedBy: req.actor.uid, updatedAt: new Date().toISOString() });
    });
    res.json({ ok: true });
  }));
  app.delete('/staff/:id', route(async (req, res) => {
    const uid = id(req.params.id); requireValue(uid !== req.actor.uid, 'You cannot remove your own access.');
    await commit(req.actor, true, 'admin.revoke', uid, async tx => {
      const ref = db.doc(`staff/${uid}`); const current = await tx.get(ref);
      requireValue(current.exists && current.data().role !== 'owner', 'Only admin access can be removed.', 403);
      tx.update(ref, { active: false, updatedAt: new Date().toISOString() });
    });
    res.json({ ok: true });
  }));
  const buildAndPublishBundle = async () => {
    if (typeof storage?.uploadPublicBundle !== 'function') return null;
    const [contentSnaps, announcementsSnap, legalMetaSnaps] = await Promise.all([
      Promise.all(APP_CONTENT_KEYS.map(key => db.doc(`app_content/${key}`).get())),
      db.collection('announcements').where('status', '==', 'published').orderBy('publishedAt', 'desc').limit(20).get(),
      Promise.all(LEGAL_DOC_TYPES.map(type => db.doc(`legal_docs/${type}`).get())),
    ]);
    const content = {};
    APP_CONTENT_KEYS.forEach((key, index) => {
      const snap = contentSnaps[index];
      const data = snap.exists ? snap.data() : null;
      if (data?.status === 'published') {
        content[key] = {
          title: data.title || '',
          body: data.body || '',
          revision: data.revision || 0,
          publishedAt: data.publishedAt || null,
        };
      }
    });
    const announcements = announcementsSnap.docs.map(d => {
      const a = d.data();
      return {
        id: d.id,
        title: a.title || '',
        body: a.body || '',
        publishedAt: a.publishedAt || null,
        ...(a.legalType ? { legalType: a.legalType, legalVersion: a.legalVersion } : {}),
      };
    });
    const legal = {};
    const versionSnaps = await Promise.all(LEGAL_DOC_TYPES.map((type, index) => {
      const meta = legalMetaSnaps[index].exists ? legalMetaSnaps[index].data() : null;
      return meta?.latestVersion > 0 ? db.doc(`legal_docs/${type}/versions/${meta.latestVersion}`).get() : Promise.resolve(null);
    }));
    LEGAL_DOC_TYPES.forEach((type, index) => {
      const snap = versionSnaps[index];
      if (snap?.exists) {
        const v = snap.data();
        legal[type] = {
          type,
          version: v.version,
          title: v.title || '',
          body: v.body || '',
          changeSummary: v.changeSummary || '',
          material: Boolean(v.material),
          effectiveAt: v.effectiveAt || v.publishedAt || null,
          publishedAt: v.publishedAt || null,
        };
      }
    });
    const bundle = { generatedAt: new Date().toISOString(), content, announcements, legal };
    return storage.uploadPublicBundle(bundle);
  };

  app.get('/app-content', route(async (req, res) => {
    assertRole(req.actor, true);
    const snaps = await Promise.all(APP_CONTENT_KEYS.map(key => db.doc(`app_content/${key}`).get()));
    const items = APP_CONTENT_KEYS.map((key, index) => {
      const snap = snaps[index];
      const data = snap.exists ? snap.data() : {};
      return {
        id: key,
        title: data.title || '',
        body: data.body || '',
        draftTitle: data.draftTitle ?? data.title ?? '',
        draftBody: data.draftBody ?? data.body ?? '',
        status: data.status || 'draft',
        revision: data.revision || 0,
        publishedAt: data.publishedAt || null,
        updatedAt: data.updatedAt || null,
      };
    });
    res.json({ items });
  }));

  app.put('/app-content/:id', route(async (req, res) => {
    const key = id(req.params.id);
    requireValue(APP_CONTENT_KEYS.includes(key), 'Unknown app content section.');
    const mode = req.body.mode === 'publish' ? 'publish' : 'draft';
    const title = plainText(req.body.title, 'Title', 160, mode === 'publish');
    const body = plainText(req.body.body, 'Body', 10000, mode === 'publish');
    const ref = db.doc(`app_content/${key}`);
    const saved = await commit(req.actor, true, `app_content.${mode}`, key, async tx => {
      const current = await tx.get(ref);
      const prev = current.exists ? current.data() : {};
      if (req.body.expectedRevision !== undefined) {
        requireValue((prev.revision || 0) === req.body.expectedRevision, 'This content changed elsewhere. Reload before saving.', 409);
      }
      const nowIso = new Date().toISOString();
      const next = {
        id: key,
        draftTitle: title,
        draftBody: body,
        title: mode === 'publish' ? title : (prev.title || ''),
        body: mode === 'publish' ? body : (prev.body || ''),
        status: mode === 'publish' ? 'published' : (prev.status || 'draft'),
        revision: (prev.revision || 0) + 1,
        publishedAt: mode === 'publish' ? nowIso : (prev.publishedAt || null),
        updatedAt: nowIso,
      };
      tx.set(ref, next);
      return next;
    });
    const bundle = mode === 'publish' ? await buildAndPublishBundle() : null;
    res.json({ ok: true, item: saved, ...(bundle ? { bundle } : {}) });
  }));

  app.get('/announcements', route(async (req, res) => {
    assertRole(req.actor, true);
    const snap = await db.collection('announcements').orderBy('updatedAt', 'desc').limit(50).get();
    res.json({ items: snap.docs.map(d => ({ ...d.data(), id: d.id })), next: null });
  }));

  app.post('/announcements', route(async (req, res) => {
    const mode = req.body.mode === 'publish' ? 'publish' : 'draft';
    const title = plainText(req.body.title, 'Title', 160);
    const body = plainText(req.body.body, 'Message', 2000);
    const ref = db.collection('announcements').doc();
    const saved = await commit(req.actor, true, `announcement.${mode}`, ref.id, async tx => {
      const nowIso = new Date().toISOString();
      const next = {
        id: ref.id,
        title,
        body,
        status: mode === 'publish' ? 'published' : 'draft',
        revision: 1,
        createdAt: nowIso,
        publishedAt: mode === 'publish' ? nowIso : null,
        updatedAt: nowIso,
      };
      tx.create(ref, next);
      return next;
    });
    const bundle = mode === 'publish' ? await buildAndPublishBundle() : null;
    res.status(201).json({ ok: true, item: saved, ...(bundle ? { bundle } : {}) });
  }));

  app.put('/announcements/:id', route(async (req, res) => {
    const ref = db.doc(`announcements/${id(req.params.id)}`);
    const mode = req.body.mode === 'publish' ? 'publish' : 'draft';
    const title = plainText(req.body.title, 'Title', 160);
    const body = plainText(req.body.body, 'Message', 2000);
    const saved = await commit(req.actor, true, `announcement.${mode}`, ref.id, async tx => {
      const current = await tx.get(ref);
      requireValue(current.exists, 'Announcement not found.', 404);
      const prev = current.data();
      if (req.body.expectedRevision !== undefined) {
        requireValue((prev.revision || 0) === req.body.expectedRevision, 'This announcement changed elsewhere. Reload before saving.', 409);
      }
      const nowIso = new Date().toISOString();
      const next = {
        ...prev,
        title,
        body,
        status: mode === 'publish' ? 'published' : prev.status,
        revision: (prev.revision || 0) + 1,
        publishedAt: mode === 'publish' ? (prev.publishedAt || nowIso) : (prev.publishedAt || null),
        updatedAt: nowIso,
      };
      tx.set(ref, next);
      return next;
    });
    const bundle = mode === 'publish' ? await buildAndPublishBundle() : null;
    res.json({ ok: true, item: saved, ...(bundle ? { bundle } : {}) });
  }));

  app.get('/legal-docs', route(async (req, res) => {
    assertRole(req.actor, true);
    const docs = await Promise.all(LEGAL_DOC_TYPES.map(async type => {
      const [metaSnap, versionsSnap] = await Promise.all([
        db.doc(`legal_docs/${type}`).get(),
        db.collection(`legal_docs/${type}/versions`).orderBy('version', 'desc').limit(20).get(),
      ]);
      const data = metaSnap.exists ? metaSnap.data() : {};
      return {
        type,
        latestVersion: data.latestVersion || 0,
        draftTitle: data.draftTitle || '',
        draftBody: data.draftBody || '',
        revision: data.revision || 0,
        updatedAt: data.updatedAt || null,
        versions: versionsSnap.docs.map(d => ({ ...d.data(), id: d.id })),
      };
    }));
    res.json({ items: docs });
  }));

  app.put('/legal-docs/:type/draft', route(async (req, res) => {
    const type = id(req.params.type);
    requireValue(LEGAL_DOC_TYPES.includes(type), 'Unknown legal document type.');
    const draftTitle = plainText(req.body.title, 'Title', 160, false);
    const draftBody = plainText(req.body.body, 'Document text', 20000, false);
    const ref = db.doc(`legal_docs/${type}`);
    const saved = await commit(req.actor, true, 'legal.draft', type, async tx => {
      const current = await tx.get(ref);
      const prev = current.exists ? current.data() : {};
      if (req.body.expectedRevision !== undefined) {
        requireValue((prev.revision || 0) === req.body.expectedRevision, 'This draft changed elsewhere. Reload before saving.', 409);
      }
      const next = {
        type,
        latestVersion: prev.latestVersion || 0,
        draftTitle,
        draftBody,
        revision: (prev.revision || 0) + 1,
        updatedAt: new Date().toISOString(),
      };
      tx.set(ref, next);
      return next;
    });
    res.json({ ok: true, item: saved });
  }));

  app.post('/legal-docs/:type/publish', route(async (req, res) => {
    const type = id(req.params.type);
    requireValue(LEGAL_DOC_TYPES.includes(type), 'Unknown legal document type.');
    const title = plainText(req.body.title, 'Title', 160);
    const body = plainText(req.body.body, 'Document text', 20000);
    const changeSummary = plainText(req.body.changeSummary || '', 'Change summary', 500, false);
    const material = Boolean(req.body.material);
    let effectiveAtInput = '';
    if (typeof req.body.effectiveAt === 'string' && req.body.effectiveAt.trim()) {
      const parsedMs = Date.parse(req.body.effectiveAt.trim());
      requireValue(Number.isFinite(parsedMs), 'Enter a valid effective date.');
      effectiveAtInput = new Date(parsedMs).toISOString();
    }
    const ref = db.doc(`legal_docs/${type}`);
    const announcementRef = db.collection('announcements').doc();
    const published = await commit(req.actor, true, 'legal.publish', type, async tx => {
      const current = await tx.get(ref);
      const prev = current.exists ? current.data() : {};
      if (req.body.expectedRevision !== undefined) {
        requireValue((prev.revision || 0) === req.body.expectedRevision, 'This draft changed elsewhere. Reload before publishing.', 409);
      }
      const nextVersion = (prev.latestVersion || 0) + 1;
      const versionRef = db.doc(`legal_docs/${type}/versions/${nextVersion}`);
      const existingVersion = await tx.get(versionRef);
      requireValue(!existingVersion.exists, 'Legal version already exists and cannot be overwritten.', 409);
      const nowIso = new Date().toISOString();
      const effectiveAt = effectiveAtInput || nowIso;
      const versionDoc = {
        type,
        version: nextVersion,
        title,
        body,
        changeSummary,
        material,
        effectiveAt,
        publishedAt: nowIso,
        publishedBy: req.actor.uid,
      };
      tx.create(versionRef, versionDoc);
      tx.set(ref, {
        type,
        latestVersion: nextVersion,
        draftTitle: title,
        draftBody: body,
        revision: (prev.revision || 0) + 1,
        updatedAt: nowIso,
        publishedAt: nowIso,
      });
      tx.create(announcementRef, {
        id: announcementRef.id,
        title: `${title} updated (v${nextVersion})`,
        body: changeSummary || `A new version (v${nextVersion}) of ${title} has been published.`,
        status: 'published',
        revision: 1,
        legalType: type,
        legalVersion: nextVersion,
        material,
        effectiveAt,
        createdAt: nowIso,
        publishedAt: nowIso,
        updatedAt: nowIso,
      });
      return { version: versionDoc, announcementId: announcementRef.id };
    });
    const bundle = await buildAndPublishBundle();
    res.status(201).json({ ok: true, ...published, ...(bundle ? { bundle } : {}) });
  }));

  app.post('/media/pdf', route(async (req, res) => { assertRole(req.actor, true); res.status(201).json(await storage.uploadPdf(req.body.base64)); }));
  app.use((req, res) => res.status(404).json({ error: 'This operation does not exist.' }));
  app.use((error, req, res, next) => {
    const status = error.status || (error.type === 'entity.too.large' ? 413 : 500);
    if (status >= 500) logger.error('Admin API error', { requestId: randomUUID(), message: error.message });
    res.status(status).json({ error: status === 500 ? 'Something went wrong. Please retry.' : error.message });
  });
  return app;
}
