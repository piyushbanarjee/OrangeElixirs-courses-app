import { chapterCounts } from './model.mjs';

const stamp = new Date().toISOString();
const seed = {
  courses: [
    {
      id: 'sample-1',
      title: 'The foundations of investing',
      category: 'FOUNDATION',
      description: 'Build confidence with the essentials of saving, investing, and making informed decisions.',
      plannedPricePaise: 200000,
      accessDays: 30,
      status: 'published',
      playProductId: 'foundations',
      revision: 1,
      modules: [
        { id: 'lesson-1', title: 'Start with your financial goals', duration: '12 min', pdfUrl: 'https://example.com/chapter-1.pdf', isFree: true, order: 0 },
        { id: 'lesson-2', title: 'Asset allocation & risk balance', duration: '18 min', pdfUrl: 'https://example.com/chapter-2.pdf', isFree: false, order: 1 },
      ],
      createdAt: stamp,
    },
  ],
  users: [{ id: 'student-1', email: 'aarav@example.com', updatedAt: stamp }, { id: 'student-2', email: 'meera@example.com', updatedAt: stamp }],
  staff: [{ id: 'sample-owner', email: 'owner@example.com', role: 'owner', active: true }, { id: 'sample-viewer', email: 'viewer@example.com', role: 'viewer', active: true }],
  tester_grants: [{ id: 'grant-1', email: 'reviewer@example.com', expiresAtMs: Date.now() + 30 * 86400000, grantedByEmail: 'owner@example.com', createdAt: stamp }],
  store_transactions: [{ id: 'tx-sample-1', source: 'PLAY_STORE', type: 'NON_RENEWING_PURCHASE', status: 'completed', pricePaise: 199900, currency: 'INR', updatedAt: stamp }],
  admin_audit: [{ id: 'audit-1', action: 'tester.invite', actorEmail: 'owner@example.com', target: 'grant-1', createdAt: stamp }],
  support_settings: { retentionDays: 90 },
  support_tickets: [
    {
      id: 'ticket-1',
      ticketNumber: 'SUP-1A2B3C',
      category: 'access',
      subject: 'Unable to open chapter 3',
      status: 'open',
      isGuest: false,
      uid: 'student-1',
      contact: 'aarav@example.com',
      createdAt: stamp,
      lastMessageAt: stamp,
      dueAt: new Date(Date.now() + 36 * 3600000).toISOString(),
      messages: [{ id: 'm1', sender: 'user', body: 'My chapter fails to load offline.', createdAt: stamp }],
      notes: [{ id: 'n1', actorEmail: 'owner@example.com', body: 'Checking signed URL logs.', createdAt: stamp }],
    },
  ],
  app_content: [
    { id: 'home', title: '', body: '', draftTitle: '', draftBody: '', status: 'draft', revision: 0 },
    { id: 'about', title: '', body: '', draftTitle: '', draftBody: '', status: 'draft', revision: 0 },
    { id: 'educator', title: '', body: '', draftTitle: '', draftBody: '', status: 'draft', revision: 0 },
    { id: 'faq', title: '', body: '', draftTitle: '', draftBody: '', status: 'draft', revision: 0 },
    { id: 'contact', title: '', body: '', draftTitle: '', draftBody: '', status: 'draft', revision: 0 },
    { id: 'banner', title: '', body: '', draftTitle: '', draftBody: '', status: 'draft', revision: 0 },
    { id: 'config', title: '', body: '', draftTitle: '', draftBody: '', status: 'draft', revision: 0 },
  ],
  announcements: [],
  legal_docs: [
    { type: 'terms', latestVersion: 0, draftTitle: '', draftBody: '', revision: 0, versions: [] },
    { type: 'privacy', latestVersion: 0, draftTitle: '', draftBody: '', revision: 0, versions: [] },
    { type: 'disclaimer', latestVersion: 0, draftTitle: '', draftBody: '', revision: 0, versions: [] },
    { type: 'refund', latestVersion: 0, draftTitle: '', draftBody: '', revision: 0, versions: [] },
  ],
};

export function createDemoApi() {
  const data = structuredClone(seed);
  return async (path, options = {}) => {
    const [clean] = path.split('?');
    const parts = clean.split('/').filter(Boolean);
    const body = options.body ? JSON.parse(options.body) : {};
    const method = options.method || 'GET';

    if (clean === '/session') return { uid: 'sample-owner', role: 'owner', email: 'owner@example.com', media: { pdf: false, video: false } };
    if (clean === '/overview') {
      const counts = chapterCounts(data.courses[0]?.modules);
      return {
        users: data.users.length,
        courses: data.courses.length,
        publishedCourses: data.courses.filter(c => c.status === 'published').length,
        freeChapters: counts.free,
        paidChapters: counts.paid,
        recentConversions: structuredClone(data.store_transactions),
      };
    }
    if (clean === '/revenue') {
      return {
        counts: { active: 1, expiringSoon: 0, lapsed: 0, billingIssues: 0, refunds: 0 },
        estimatedMrrPaise: 199900,
        mrrCurrency: 'INR',
        revenueCatUrl: 'https://app.revenuecat.com/',
      };
    }
    if (parts[0] === 'users' && parts[2] === 'billing' && method === 'GET') {
      const user = data.users.find(u => u.id === parts[1]) || { id: parts[1] };
      return {
        user: structuredClone(user),
        enrollments: [{ id: 'sample-1', status: 'active', expiresAt: new Date(Date.now() + 20 * 86400000).toISOString() }],
        purchases: structuredClone(data.store_transactions),
      };
    }
    if (parts[0] === 'users' && parts[2] === 'access' && method === 'POST') {
      data.admin_audit.unshift({
        id: crypto.randomUUID(),
        action: `access.${parts[3]}`,
        actorEmail: 'owner@example.com',
        target: `${parts[1]}:sample-1`,
        createdAt: new Date().toISOString(),
      });
      return { ok: true };
    }
    if (clean.startsWith('/media')) throw new Error('File uploads require the connected Firebase Storage backend. Sample changes stay in this browser session.');
    if (parts[0] === 'support') {
      if (parts[1] === 'settings') {
        if (method === 'PUT') {
          data.support_settings.retentionDays = Number(body.retentionDays);
          return { ok: true, ...data.support_settings };
        }
        return { ...data.support_settings };
      }
      if (parts[1] === 'tickets' && !parts[2] && method === 'GET') {
        const qs = new URLSearchParams(path.split('?')[1] || '');
        const status = qs.get('status');
        const category = qs.get('category');
        const q = (qs.get('q') || '').trim().toLowerCase();
        let items = data.support_tickets.map(({ messages, notes, ...t }) => structuredClone(t));
        if (status) items = items.filter(t => t.status === status);
        if (category) items = items.filter(t => t.category === category);
        if (q) items = items.filter(t => JSON.stringify(t).toLowerCase().includes(q));
        return { items, settings: { ...data.support_settings } };
      }
      if (parts[1] === 'tickets' && parts[2]) {
        const ticket = data.support_tickets.find(t => t.id === parts[2]);
        if (!ticket) throw new Error('Support ticket not found.');
        if (method === 'GET') {
          const { messages, notes, ...rest } = ticket;
          return { ticket: structuredClone(rest), messages: structuredClone(messages), notes: structuredClone(notes) };
        }
        if (parts[3] === 'reply' && method === 'POST') {
          const msg = { id: crypto.randomUUID(), sender: 'staff', body: body.body, createdAt: new Date().toISOString() };
          ticket.messages.push(msg);
          ticket.status = body.status || 'awaiting_user';
          ticket.lastMessageAt = msg.createdAt;
          return { ok: true, message: msg };
        }
        if (parts[3] === 'status' && method === 'PUT') {
          ticket.status = body.status;
          ticket.resolvedAt = body.status === 'resolved' ? new Date().toISOString() : null;
          return { ok: true };
        }
        if (parts[3] === 'notes' && method === 'POST') {
          const note = { id: crypto.randomUUID(), actorEmail: 'owner@example.com', body: body.body, createdAt: new Date().toISOString() };
          ticket.notes.push(note);
          return { ok: true, note };
        }
      }
    }
    if (method === 'GET') {
      const qs = new URLSearchParams(path.split('?')[1] || '');
      const q = (qs.get('q') || '').trim().toLowerCase();
      const key = parts[0].replace('-', '_');
      let list = structuredClone(data[key] || data[parts[0]] || []);
      if (q) list = list.filter(item => JSON.stringify(item).toLowerCase().includes(q));
      const audit = parts[0] === 'tester-grants' && qs.get('includeAudit') === '1'
        ? data.admin_audit.filter(a => a.action === 'tester.invite' || a.action === 'tester.revoke')
        : undefined;
      return { items: list, next: null, ...(audit ? { audit } : {}) };
    }
    if (parts[0] === 'courses') {
      if (method === 'POST') {
        data.courses.push({ ...body, id: crypto.randomUUID(), revision: 1 });
      } else if (parts[2] === 'chapters' && parts[3] === 'reorder') {
        const course = data.courses.find(c => c.id === parts[1]);
        const byId = new Map(course.modules.map(m => [m.id, m]));
        course.modules = body.chapterIds.map((cid, idx) => ({ ...byId.get(cid), order: idx }));
        course.revision += 1;
        return { ok: true, revision: course.revision, modules: structuredClone(course.modules) };
      } else if (parts[2] === 'chapters' && parts[4] === 'access') {
        const course = data.courses.find(c => c.id === parts[1]);
        course.modules = course.modules.map(m => (m.id === parts[3] ? { ...m, isFree: Boolean(body.isFree) } : m));
        course.revision += 1;
        return { ok: true, revision: course.revision, modules: structuredClone(course.modules) };
      } else {
        const index = data.courses.findIndex(c => c.id === parts[1]);
        if (method === 'DELETE') data.courses[index].status = 'archived';
        else data.courses[index] = { ...data.courses[index], ...body, revision: data.courses[index].revision + 1 };
      }
    }
    if (parts[0] === 'tester-grants') {
      if (method === 'POST') {
        const grantId = crypto.randomUUID();
        data.tester_grants.unshift({ id: grantId, email: body.email.trim().toLowerCase(), expiresAtMs: Date.now() + body.accessDays * 86400000, grantedByEmail: 'owner@example.com' });
        data.admin_audit.unshift({ id: crypto.randomUUID(), action: 'tester.invite', actorEmail: 'owner@example.com', target: grantId, createdAt: new Date().toISOString() });
        return { ok: true };
      }
      if (method === 'DELETE') {
        const grant = data.tester_grants.find(g => g.id === parts[1]);
        if (grant) { grant.revokedAtMs = Date.now(); grant.revokedByEmail = 'owner@example.com'; }
        data.admin_audit.unshift({ id: crypto.randomUUID(), action: 'tester.revoke', actorEmail: 'owner@example.com', target: parts[1], createdAt: new Date().toISOString() });
        return { ok: true };
      }
    }
    if (parts[0] === 'staff') { if (method === 'POST') data.staff.push({ id: crypto.randomUUID(), email: body.email, role: 'viewer', active: true }); else data.staff.find(s => s.id === parts[1]).active = false; }
    if (parts[0] === 'app-content' && method === 'PUT') {
      const idx = data.app_content.findIndex(i => i.id === parts[1]);
      if (idx !== -1) {
        const prev = data.app_content[idx];
        const publish = body.mode === 'publish';
        data.app_content[idx] = {
          ...prev,
          draftTitle: body.title,
          draftBody: body.body,
          title: publish ? body.title : prev.title,
          body: publish ? body.body : prev.body,
          status: publish ? 'published' : prev.status,
          revision: prev.revision + 1,
          updatedAt: new Date().toISOString(),
        };
      }
    }
    if (parts[0] === 'announcements') {
      const nowIso = new Date().toISOString();
      if (method === 'POST') {
        data.announcements.unshift({ id: crypto.randomUUID(), title: body.title, body: body.body, status: body.mode === 'publish' ? 'published' : 'draft', revision: 1, createdAt: nowIso, updatedAt: nowIso });
      } else if (method === 'PUT') {
        const item = data.announcements.find(a => a.id === parts[1]);
        if (item) { item.title = body.title; item.body = body.body; item.status = body.mode === 'publish' ? 'published' : item.status; item.revision += 1; item.updatedAt = nowIso; }
      }
    }
    if (parts[0] === 'legal-docs') {
      const doc = data.legal_docs.find(d => d.type === parts[1]);
      const nowIso = new Date().toISOString();
      if (doc && parts[2] === 'draft' && method === 'PUT') {
        doc.draftTitle = body.title; doc.draftBody = body.body; doc.revision += 1; doc.updatedAt = nowIso;
      } else if (doc && parts[2] === 'publish' && method === 'POST') {
        const nextVersion = doc.latestVersion + 1;
        doc.latestVersion = nextVersion; doc.draftTitle = body.title; doc.draftBody = body.body; doc.revision += 1; doc.updatedAt = nowIso;
        doc.versions.unshift({ id: String(nextVersion), type: doc.type, version: nextVersion, title: body.title, body: body.body, publishedAt: nowIso });
        data.announcements.unshift({ id: crypto.randomUUID(), title: `${body.title} updated (v${nextVersion})`, body: `A new version (v${nextVersion}) of ${body.title} has been published.`, status: 'published', revision: 1, legalType: doc.type, legalVersion: nextVersion, createdAt: nowIso, updatedAt: nowIso });
      }
    }
    data.admin_audit.unshift({ id: crypto.randomUUID(), action: `${parts[0]}.${method.toLowerCase()}`, actorEmail: 'owner@example.com', target: parts[1] || 'new', createdAt: new Date().toISOString() });
    return { ok: true };
  };
}
