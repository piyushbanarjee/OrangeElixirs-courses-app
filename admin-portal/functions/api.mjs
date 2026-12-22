import express from 'express';
import { randomUUID } from 'node:crypto';
import { testerEmail, testerGrantRef } from './tester-grants.mjs';
import { normalizeChapters } from './course-access.mjs';
import { AppError, requireValue, text, id, courseInput, moderatorAction, assertRole } from './domain.mjs';

export function createApi({ db, auth, storage, allowedOrigins = [], chapterCourseId, logger = console }) {
  const app = express();
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    res.set('X-Content-Type-Options', 'nosniff');
    const origin = req.get('origin');
    if (origin) {
      if (!allowedOrigins.includes(origin)) return res.status(403).json({ error: 'This portal address is not authorized.' });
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
    const chronological = ['admin_audit', 'reports', 'forum_posts', 'courses'].includes(path) || path.endsWith('/comments');
    let query = db.collection(path);
    if (chronological) query = query.orderBy('createdAt', path.endsWith('/comments') ? 'asc' : 'desc');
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
  app.get('/overview', route(async (req, res) => {
    const collections = ['users', 'courses', 'reports'];
    const [counts, openReportsSnap, coursesSnap, recentForumSnap, conversionsSnap] = await Promise.all([
      Promise.all(collections.map(c => db.collection(c).count().get())),
      db.collection('reports').where('status', '==', 'open').count().get(),
      db.collection('courses').limit(20).get(),
      db.collection('forum_posts').orderBy('createdAt', 'desc').limit(10).get(),
      req.actor.role === 'owner'
        ? db.collection('store_transactions').orderBy('updatedAt', 'desc').limit(8).get().catch(() => ({ docs: [] }))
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
    const recentForum = recentForumSnap.docs
      .map(d => ({ ...d.data(), id: d.id }))
      .filter(p => p.deleted !== true && p.hidden !== true)
      .slice(0, 5)
      .map(p => ({ id: p.id, title: p.title, username: p.username, official: Boolean(p.official), comments: p.comments || 0, createdAt: p.createdAt }));
    const recentConversions = conversionsSnap.docs.map(d => {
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
      openReports: openReportsSnap.data().count,
      publishedCourses,
      freeChapters,
      paidChapters,
      recentForum,
      recentConversions,
    });
  }));
  const redactUserForActor = (record, actor) => {
    if (!record || actor.role === 'owner') return record;
    const { email: _email, ...rest } = record;
    return rest;
  };
  const redactReportForActor = (record, actor) => {
    if (!record || actor.role === 'owner') return record;
    const { reportedUserEmail: _reportedUserEmail, ...rest } = record;
    return rest;
  };
  for (const name of ['courses', 'reports', 'users', 'staff', 'admin_audit']) {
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
      const status = typeof req.query.status === 'string' ? req.query.status.trim() : '';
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
      if (name === 'reports') {
        if (q || (status && ['open', 'resolved', 'dismissed'].includes(status))) {
          let query = db.collection('reports');
          if (status && ['open', 'resolved', 'dismissed'].includes(status)) query = query.where('status', '==', status);
          const snapshot = await query.orderBy('createdAt', 'desc').limit(q ? 250 : 50).get();
          const items = snapshot.docs
            .map(d => ({ ...d.data(), id: d.id }))
            .filter(item => {
              if (!q) return true;
              const hay = req.actor.role === 'owner'
                ? `${item.reportedUsername || ''} ${item.reportedUserEmail || ''} ${item.reason || ''} ${item.content || ''}`
                : `${item.reportedUsername || ''} ${item.reason || ''} ${item.content || ''}`;
              return hay.toLowerCase().includes(q);
            })
            .slice(0, 50)
            .map(item => redactReportForActor(item, req.actor));
          return res.json({ items, next: null });
        }
        const result = await page('reports', req.query.cursor);
        return res.json({ ...result, items: result.items.map(item => redactReportForActor(item, req.actor)) });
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
    await commit(req.actor, true, 'moderator.grant', target.uid, async tx => {
      const current = await tx.get(db.doc(`staff/${target.uid}`));
      requireValue(current.data()?.role !== 'owner', 'Owner access cannot be changed here.', 403);
      tx.set(db.doc(`staff/${target.uid}`), { role: 'admin', email, displayName: target.displayName || email, active: true, grantedBy: req.actor.uid, updatedAt: new Date().toISOString() });
    });
    res.json({ ok: true });
  }));
  app.delete('/staff/:id', route(async (req, res) => {
    const uid = id(req.params.id); requireValue(uid !== req.actor.uid, 'You cannot remove your own access.');
    await commit(req.actor, true, 'moderator.revoke', uid, async tx => {
      const ref = db.doc(`staff/${uid}`); const current = await tx.get(ref);
      requireValue(current.exists && current.data().role !== 'owner', 'Only moderator access can be removed.', 403);
      tx.update(ref, { active: false, updatedAt: new Date().toISOString() });
    });
    res.json({ ok: true });
  }));
  app.post('/users/:id/moderate', route(async (req, res) => {
    const uid = id(req.params.id); const action = moderatorAction(req.body);
    const reportId = req.body.reportId ? id(req.body.reportId) : null;
    await commit(req.actor, false, `user.${req.body.action}`, uid, async tx => {
      const ref = db.doc(`users/${uid}`); const target = await tx.get(ref);
      const staff = await tx.get(db.doc(`staff/${uid}`));
      const reportRef = reportId ? db.doc(`reports/${reportId}`) : null;
      const reportSnap = reportRef ? await tx.get(reportRef) : null;
      requireValue(target.exists, 'Student not found.', 404);
      requireValue(!staff.exists || staff.data().active === false, 'Staff accounts cannot be moderated through student controls.', 403);
      if (req.body.action !== 'warn') tx.update(ref, { blockedUntil: action.blockedUntil, isBlockedIndefinitely: action.isBlockedIndefinitely });
      tx.create(ref.collection('notifications').doc(), { message: `${req.body.action === 'warn' ? 'Warning' : req.body.action === 'restore' ? 'Forum access restored' : 'Forum access suspended'}: ${action.reason}`,
        read: false, createdAt: new Date().toISOString(), type: 'moderation' });
      if (reportSnap?.exists) {
        tx.update(reportRef, { status: 'resolved', resolution: action.reason, resolvedBy: req.actor.uid, resolvedAt: new Date().toISOString() });
      }
    });
    res.json({ ok: true });
  }));
  app.get('/forum', route(async (req, res) => res.json(await page('forum_posts', req.query.cursor))));
  app.get('/forum/:id', route(async (req, res) => {
    const post = await db.doc(`forum_posts/${id(req.params.id)}`).get();
    requireValue(post.exists, 'This discussion has been deleted.', 404);
    res.json({ ...post.data(), id: post.id });
  }));
  app.get('/forum/:id/comments', route(async (req, res) => res.json(await page(`forum_posts/${id(req.params.id)}/comments`, req.query.cursor))));
  app.post('/forum', route(async (req, res) => {
    const ref = db.collection('forum_posts').doc();
    const title = text(req.body.title, 'Title', 160); const preview = text(req.body.text, 'Post', 6000);
    await commit(req.actor, false, 'forum.official-post', ref.id, async tx => {
      tx.create(ref, { title, preview, username: 'Orange Elixirs', photoURL: null, official: true, authorUid: req.actor.uid,
        likes: 0, comments: 0, deleted: false, createdAt: new Date().toISOString() });
    });
    res.status(201).json({ id: ref.id });
  }));
  app.post('/forum/:id/reply', route(async (req, res) => {
    const postId = id(req.params.id); const body = text(req.body.text, 'Reply', 6000);
    await commit(req.actor, false, 'forum.official-reply', postId, async tx => {
      const post = await tx.get(db.doc(`forum_posts/${postId}`)); requireValue(post.exists && !post.data().deleted, 'Discussion is unavailable.', 404);
      const parentId = req.body.parentId ? id(req.body.parentId) : null;
      let parent;
      if (parentId) { parent = await tx.get(db.doc(`forum_posts/${postId}/comments/${parentId}`)); requireValue(parent.exists, 'Parent reply not found.', 404); }
      tx.create(db.collection(`forum_posts/${postId}/comments`).doc(), { text: body, username: 'Orange Elixirs', official: true,
        authorUid: req.actor.uid, photoURL: null, likes: 0, deleted: false, createdAt: new Date().toISOString(),
        ...(parentId ? { parentId, replyToUsername: parent.data().username } : {}) });
    });
    res.json({ ok: true });
  }));
  app.post('/content/hide', route(async (req, res) => {
    const postId = id(req.body.postId); const commentId = req.body.commentId ? id(req.body.commentId) : null;
    const reason = text(req.body.reason || 'Hidden by moderator', 'Reason', 1500);
    const reportId = req.body.reportId ? id(req.body.reportId) : null;
    const path = commentId ? `forum_posts/${postId}/comments/${commentId}` : `forum_posts/${postId}`;
    await commit(req.actor, false, 'content.hide', path, async tx => {
      const ref = db.doc(path);
      const reportRef = reportId ? db.doc(`reports/${reportId}`) : null;
      const [target, reportSnap] = reportRef ? await tx.getAll(ref, reportRef) : [await tx.get(ref), null];
      requireValue(target.exists, 'Content not found.', 404);
      tx.update(ref, { hidden: true, moderatedAt: new Date().toISOString(), moderationReason: reason });
      if (reportSnap?.exists) {
        tx.update(reportRef, { status: 'resolved', resolution: reason, resolvedBy: req.actor.uid, resolvedAt: new Date().toISOString() });
      }
    });
    res.json({ ok: true });
  }));
  app.post('/content/remove', route(async (req, res) => {
    const postId = id(req.body.postId); const commentId = req.body.commentId ? id(req.body.commentId) : null;
    const reason = text(req.body.reason, 'Removal reason', 1500);
    const reportId = req.body.reportId ? id(req.body.reportId) : null;
    const path = commentId ? `forum_posts/${postId}/comments/${commentId}` : `forum_posts/${postId}`;
    await commit(req.actor, false, 'content.remove', path, async tx => {
      const ref = db.doc(path);
      const postRef = db.doc(`forum_posts/${postId}`);
      const reportRef = reportId ? db.doc(`reports/${reportId}`) : null;
      const target = await tx.get(ref); requireValue(target.exists, 'Content not found.', 404);
      const post = commentId ? await tx.get(postRef) : null;
      const reportSnap = reportRef ? await tx.get(reportRef) : null;
      const wasDeleted = target.data().deleted === true;
      tx.update(ref, { deleted: true, ...(commentId ? { text: '[removed by moderator]' } : { title: '[removed by moderator]', preview: '' }), moderatedAt: new Date().toISOString() });
      if (commentId && !wasDeleted && post?.exists) {
        tx.update(postRef, { comments: Math.max(0, (post.data().comments || 0) - 1) });
      }
      if (reportSnap?.exists) {
        tx.update(reportRef, { status: 'resolved', resolution: reason, resolvedBy: req.actor.uid, resolvedAt: new Date().toISOString() });
      }
      const uid = target.data().authorUid;
      if (uid && uid !== req.actor.uid) tx.create(db.collection(`users/${uid}/notifications`).doc(), { type: 'moderation', read: false,
        message: `Your ${commentId ? 'reply' : 'post'} was removed: ${reason}`, createdAt: new Date().toISOString() });
    });
    res.json({ ok: true });
  }));
  app.post('/reports/:id/resolve', route(async (req, res) => {
    const ref = db.doc(`reports/${id(req.params.id)}`);
    const nextStatus = req.body.status === 'dismissed' ? 'dismissed' : 'resolved';
    const note = text(req.body.note || (nextStatus === 'dismissed' ? 'Dismissed by moderator.' : ''), 'Resolution note', 1500);
    await commit(req.actor, false, nextStatus === 'dismissed' ? 'report.dismiss' : 'report.resolve', ref.id, async tx => {
      const report = await tx.get(ref); requireValue(report.exists, 'Report not found.', 404);
      tx.update(ref, { status: nextStatus, resolution: note, resolvedBy: req.actor.uid, resolvedAt: new Date().toISOString() });
    });
    res.json({ ok: true, status: nextStatus });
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
