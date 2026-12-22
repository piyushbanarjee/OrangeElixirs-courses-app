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
  users: [{ id: 'student-1', displayName: 'Aarav Sharma', email: 'aarav@example.com', updatedAt: stamp }, { id: 'student-2', displayName: 'Meera Patel', email: 'meera@example.com', updatedAt: stamp }],
  staff: [{ id: 'sample-owner', displayName: 'Workspace owner', email: 'owner@example.com', role: 'owner', active: true }, { id: 'sample-mod', displayName: 'Workspace admin', email: 'admin@example.com', role: 'admin', active: true }],
  tester_grants: [{ id: 'grant-1', email: 'reviewer@example.com', expiresAtMs: Date.now() + 30 * 86400000, grantedByEmail: 'owner@example.com', createdAt: stamp }],
  store_transactions: [{ id: 'tx-sample-1', source: 'PLAY_STORE', type: 'NON_RENEWING_PURCHASE', status: 'completed', pricePaise: 199900, currency: 'INR', updatedAt: stamp }],
  admin_audit: [{ id: 'audit-1', action: 'tester.invite', actorEmail: 'owner@example.com', target: 'grant-1', createdAt: stamp }],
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
    if (clean.startsWith('/media')) throw new Error('File uploads require the connected Firebase Storage backend. Sample changes stay in this browser session.');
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
    if (parts[0] === 'staff') { if (method === 'POST') data.staff.push({ id: crypto.randomUUID(), email: body.email, role: 'admin', active: true }); else data.staff.find(s => s.id === parts[1]).active = false; }
    data.admin_audit.unshift({ id: crypto.randomUUID(), action: `${parts[0]}.${method.toLowerCase()}`, actorEmail: 'owner@example.com', target: parts[1] || 'new', createdAt: new Date().toISOString() });
    return { ok: true };
  };
}
