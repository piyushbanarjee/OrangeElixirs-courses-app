// Explicit sample workspace: never talks to Firebase or the production API.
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
  reports: [{ id: 'report-1', postId: 'post-1', targetId: 'comment-1', type: 'reply', reportedUserUid: 'student-1', reportedUsername: 'Aarav Sharma', reportedUserEmail: 'aarav@example.com', content: 'A reply was flagged by a community member.', reason: 'Off-topic and disrespectful', status: 'open', createdAt: stamp }],
  forum: [{ id: 'post-1', title: 'How do you start building an emergency fund?', preview: 'What is a sensible first step before I begin investing?', username: 'Meera Patel', authorUid: 'student-2', authorEmail: 'meera@example.com', comments: 1, likes: 4, createdAt: stamp }],
  comments: [{ id: 'comment-1', text: 'I started with a small monthly savings goal.', username: 'Aarav Sharma', authorUid: 'student-1', createdAt: stamp }],
  staff: [{ id: 'sample-owner', displayName: 'Workspace owner', email: 'owner@example.com', role: 'owner', active: true }, { id: 'sample-mod', displayName: 'Community moderator', email: 'moderator@example.com', role: 'admin', active: true }], admin_audit: [],
};
export function createDemoApi() {
  const data = structuredClone(seed);
  return async (path, options = {}) => {
    const [clean] = path.split('?'); const parts = clean.split('/').filter(Boolean);
    const body = options.body ? JSON.parse(options.body) : {}; const method = options.method || 'GET';
    if (clean === '/session') return { uid: 'sample-owner', role: 'owner', email: 'owner@example.com', media: { pdf: false, video: false } };
    if (clean === '/overview') return { users: data.users.length, courses: data.courses.length, reports: data.reports.length };
    if (clean.startsWith('/media')) throw new Error('File uploads require the connected Firebase Storage backend. Sample changes stay in this browser session.');
    if (method === 'GET' && parts[0] === 'forum' && parts.length === 2) return structuredClone(data.forum.find(p => p.id === parts[1]) || {});
    if (method === 'GET') {
      const qs = new URLSearchParams(path.split('?')[1] || '');
      const q = (qs.get('q') || '').trim().toLowerCase();
      const status = qs.get('status') || '';
      let list = structuredClone(parts[2] === 'comments' ? data.comments : data[parts[0]] || []);
      if (status) list = list.filter(item => (item.status || 'open') === status);
      if (q) list = list.filter(item => JSON.stringify(item).toLowerCase().includes(q));
      return { items: list, next: null };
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
    if (parts[0] === 'staff') { if (method === 'POST') data.staff.push({ id: crypto.randomUUID(), email: body.email, role: 'admin', active: true }); else data.staff.find(s => s.id === parts[1]).active = false; }
    if (parts[0] === 'reports') { const report = data.reports.find(r => r.id === parts[1]); report.status = 'resolved'; report.resolution = body.note; }
    if (parts[0] === 'users') { const user = data.users.find(u => u.id === parts[1]); user.isBlockedIndefinitely = body.action === 'suspend' && body.days === null; user.blockedUntil = body.action === 'suspend' && body.days ? Date.now() + body.days * 86400000 : null; }
    if (parts[0] === 'forum') { if (parts.length === 1) data.forum.unshift({ id: crypto.randomUUID(), title: body.title, preview: body.text, official: true, username: 'Orange Elixirs', createdAt: stamp }); else data.comments.push({ id: crypto.randomUUID(), text: body.text, username: 'Orange Elixirs', official: true, createdAt: stamp }); }
    if (parts[0] === 'content') { const item = (body.commentId ? data.comments : data.forum).find(i => i.id === (body.commentId || body.postId)); if (item) { item.deleted = true; item.text = '[removed by moderator]'; if (!body.commentId) { item.title = '[removed by moderator]'; item.preview = ''; } } }
    data.admin_audit.unshift({ id: crypto.randomUUID(), action: `${parts[0]}.${method.toLowerCase()}`, actorEmail: 'owner@example.com', target: parts[1] || 'new', createdAt: new Date().toISOString() });
    return { ok: true };
  };
}
