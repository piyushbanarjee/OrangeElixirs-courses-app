import React, { useEffect, useState, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import { onAuthStateChanged } from 'firebase/auth';
import { LayoutDashboard, BookOpen, MessagesSquare, ShieldCheck, Users, Settings2, LogOut, Plus, ArrowUpRight, ArrowLeft, X, ChevronRight, Search, Check, UploadCloud, FileText, Play, Trash2, GripVertical, Menu, History, AlertCircle, LoaderCircle, RefreshCw, ArrowUp, ArrowDown } from 'lucide-react';
import { auth, api, login, logout, configured, resolveRedirectLogin } from './firebase';
import { createDemoApi } from './demo';
import { rupees, toPaise, blankCourse, dateLabel, normalizeChapters, chapterCounts } from './model.mjs';
import AccountDeletionPage from './AccountDeletionPage';
import TesterAccess from './TesterAccess';
import './style.css';

const navigation = [ ['overview', 'Overview', LayoutDashboard], ['courses', 'Course', BookOpen], ['forum', 'Community', MessagesSquare], ['reports', 'Moderation', ShieldCheck], ['users', 'Students', Users], ['staff', 'Team access', Settings2], ['admin_audit', 'Activity log', History] ];
const json = (method, body) => ({ method, body: JSON.stringify(body) });
const sortNewest = items => [...items].sort((a, b) => (b.createdAt || b.updatedAt || '').localeCompare(a.createdAt || a.updatedAt || ''));
function Brand({ compact = false }) { return <div className="brand"><span className="brand-icon">o<span>e</span></span><div>Orange Elixirs{!compact && <small>STUDIO</small>}</div></div>; }
function Badge({ value }) { return <span className={`badge ${value || 'draft'}`}><span/>{value === 'admin' ? 'Moderator' : value || 'draft'}</span>; }
function Empty({ title, text, children }) { return <div className="empty"><BookOpen size={30}/><h3>{title}</h3><p>{text}</p>{children}</div>; }
function Field({ label, children, hint }) { return <label className="field"><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>; }
function Dialog({ title, children, close, wide = false }) {
  const ref = useRef(null);
  useEffect(() => { const element = ref.current; element.showModal(); const cancel = e => { e.preventDefault(); close(); }; element.addEventListener('cancel', cancel); return () => element.removeEventListener('cancel', cancel); }, []);
  return <dialog ref={ref} className={wide ? 'wide' : ''}><div className="dialog-head"><h2>{title}</h2><button className="icon" aria-label="Close" onClick={close}><X size={20}/></button></div>{children}</dialog>;
}
function App() {
  const [user, setUser] = useState(null), [session, setSession] = useState(null), [loading, setLoading] = useState(true);
  const [error, setError] = useState(''), [notice, setNotice] = useState(''), [page, setPage] = useState('overview'), [initialSearch, setInitialSearch] = useState('');
  const [demo, setDemo] = useState(false), [menu, setMenu] = useState(false), [pending, setPending] = useState(false);
  const demoApi = useRef(null), [version, setVersion] = useState(0);
  const request = demo ? demoApi.current : api;
  const navigateTo = (targetPage, query = '') => { setInitialSearch(query); setPage(targetPage); setMenu(false); setError(''); };
  useEffect(() => {
    if (!auth) { setLoading(false); return; }
    let current = true; let generation = 0;
    resolveRedirectLogin().catch(e => { if (current) setError(e.message); });
    const unsubscribe = onAuthStateChanged(auth, async account => {
      const attempt = ++generation;
      if (!current) return;
      setUser(account); setSession(null); setError('');
      if (!account) { setLoading(false); return; }
      setLoading(true);
      try { const result = await api('/session'); if (current && attempt === generation) setSession(result); }
      catch (e) { if (current && attempt === generation) setError(e.message); }
      finally { if (current && attempt === generation) setLoading(false); }
    });
    return () => { current = false; unsubscribe(); };
  }, []);
  useEffect(() => { if (!notice) return; const timer = setTimeout(() => setNotice(''), 5000); return () => clearTimeout(timer); }, [notice]);
  // Check staff access regularly; the server checks it for every operation regardless.
  useEffect(() => { if (demo || !session) return; const timer = setInterval(() => api('/session').then(setSession).catch(e => { setSession(null); setError(e.message); }), 60000); return () => clearInterval(timer); }, [demo, Boolean(session)]);
  const run = async (task, message = 'Changes saved.') => {
    setPending(true); setError('');
    try { const result = await task(); setNotice(message); setVersion(v => v + 1); return result || true; }
    catch (e) { setError(e.message); return false; }
    finally { setPending(false); }
  };
  const startDemo = async () => { demoApi.current = createDemoApi(); setDemo(true); setSession(await demoApi.current('/session')); setError(''); setLoading(false); };
  const signOut = async () => { setDemo(false); setSession(null); setUser(null); setPage('overview'); setError(''); await logout(); };
  if (loading) return <main className="loading"><Brand/><LoaderCircle className="spin"/><p>Opening your workspace…</p></main>;
  if (!session) return <main className="login"><div className="login-top"><Brand/></div><div className="login-grid"><section><span className="eyebrow">YOUR COMMUNITY. YOUR CLASSROOM.</span><h1>A little structure.<br/>A lot of possibility.</h1><p>One calm place to publish your courses,<br/>care for your community, and keep learning moving.</p><div className="login-feature"><BookOpen/><span>Courses made yours</span><ShieldCheck/><span>A community in good hands</span></div></section><section className="login-card"><span className="mini-label">OWNER & MODERATOR PORTAL</span><h2>Welcome to Studio.</h2><p>Sign in with your authorized Google account.</p>{error && <div role="alert" className="error"><AlertCircle size={18}/>{error}</div>}<button className="primary full" disabled={pending || !configured} onClick={() => run(async () => { await login(); if (auth?.currentUser) { const result = await api('/session'); setSession(result); } }, 'Signed in.')}><span className="google">G</span>Continue with Google</button>{!configured && <p className="hint">Google sign-in will be available once the portal is connected.</p>}{user && <button className="text-button full" onClick={signOut}>Use a different account</button>}<div className="login-divider"/><button className="secondary full" onClick={startDemo}>Explore sample workspace <ArrowUpRight size={16}/></button><small className="hint">Sample data only. Nothing changes in the live app.</small></section></div><footer>Orange Elixirs <span>Thoughtful learning starts here.</span></footer></main>;
  const owner = session.role === 'owner';
  const allowedNav = navigation.filter(([id]) => owner || !['courses', 'staff', 'admin_audit'].includes(id));
  const current = allowedNav.find(([id]) => id === page) || allowedNav[0];
  return <div className="shell">
    <aside className={menu ? 'sidebar open' : 'sidebar'}><Brand/><div className="workspace"><span className="workspace-dot"/><div>Learning workspace<small>{demo ? 'Sample workspace' : 'Connected to Firebase'}</small></div></div><span className="nav-label">WORKSPACE</span><nav>{allowedNav.map(([id, label, Icon]) => <button key={id} className={current[0] === id ? 'nav-item active' : 'nav-item'} onClick={() => navigateTo(id)}><Icon size={19}/>{label}{id === 'reports' && <span className="nav-mark"/>}</button>)}</nav><div className="sidebar-bottom"><div className="brand-note"><span className="tiny-orange">✦</span><strong>Make room for learning.</strong><p>Good courses. Better conversations.</p></div><button className="nav-item" onClick={signOut}><LogOut size={18}/>Sign out</button><div className="account"><div className="account-avatar">{owner ? 'O' : 'M'}</div><div><strong>{owner ? 'Workspace owner' : 'Community moderator'}</strong><small>{session.email}</small></div></div></div></aside>
    {menu && <button className="menu-scrim" aria-label="Close navigation" onClick={() => setMenu(false)}/>}
    <div className="main"><header className="topbar"><div><button className="mobile-menu icon" aria-label="Open navigation" onClick={() => setMenu(true)}><Menu/></button><span>Workspace</span><ChevronRight size={14}/><strong>{current[1]}</strong></div><div><span className="status-dot"/>{demo ? 'Sample mode' : 'Live workspace'}<span className="top-divider"/><Badge value={session.role}/></div></header>
      {demo && <div className="demo-banner">Sample workspace · Changes stay in this browser session.<button onClick={signOut}>Exit sample</button></div>}
      <main className="content">{error && <div className="error" role="alert"><AlertCircle size={18}/><span>{error}</span><button className="icon" aria-label="Dismiss error" onClick={() => setError('')}><X size={16}/></button></div>}{notice && <div className="toast" role="status"><Check size={18}/>{notice}</div>}
      <Workspace key={`${demo}-${current[0]}-${initialSearch}`} page={current[0]} initialSearch={initialSearch} request={request} owner={owner} demo={demo} session={session} run={run} pending={pending} version={version} navigate={navigateTo}/>
      </main><footer className="main-footer">ORANGE ELIXERS STUDIO <span>Educational content only — not investment advice.</span></footer></div></div>;
}

function Workspace({ page, initialSearch = '', request, owner, demo, session, run, pending, version, navigate }) {
  const [items, setItems] = useState([]), [next, setNext] = useState(null), [stats, setStats] = useState(null), [loading, setLoading] = useState(true), [error, setError] = useState('');
  const [search, setSearch] = useState(initialSearch), [filter, setFilter] = useState('all'), [discussion, setDiscussion] = useState(null), [action, setAction] = useState(null);
  const serverSearch = page === 'users' || page === 'reports';
  const buildPath = (append = false) => {
    const params = new URLSearchParams();
    if (append && next) params.set('cursor', next);
    if (serverSearch && search.trim()) params.set('q', search.trim());
    if (page === 'reports' && filter !== 'all') params.set('status', filter);
    const qs = params.toString();
    return `/${page}${qs ? `?${qs}` : ''}`;
  };
  const load = async (append = false) => {
    setLoading(true); setError('');
    try {
      if (page === 'overview') { const [overview, courses] = await Promise.all([request('/overview'), request('/courses')]); setStats(overview); setItems(sortNewest(courses.items)); }
      else { const result = await request(buildPath(append)); setItems(old => append ? [...old, ...result.items] : sortNewest(result.items)); setNext(result.next); }
    } catch (e) { setError(e.message); } finally { setLoading(false); }
  };
  useEffect(() => {
    let active = true;
    const delay = serverSearch && search.trim() ? 250 : 0;
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        if (page === 'overview') { const [overview, courses] = await Promise.all([request('/overview'), request('/courses')]); if (active) { setStats(overview); setItems(sortNewest(courses.items)); } }
        else { const result = await request(buildPath(false)); if (active) { setItems(sortNewest(result.items)); setNext(result.next); } }
        if (active) setError('');
      } catch (e) { if (active) setError(e.message); } finally { if (active) setLoading(false); }
    }, delay);
    return () => { active = false; clearTimeout(timer); };
  }, [page, version, ...(serverSearch ? [search, filter] : [])]);
  const filtered = items.filter(item => JSON.stringify([item.title, item.displayName, item.email, item.username, item.reportedUsername, item.reason, item.action, item.actorEmail]).toLowerCase().includes(search.toLowerCase())).filter(item => filter === 'all' || (page === 'reports' ? (item.status || 'open') === filter : (item.status || 'published') === filter));
  const names = { courses: ['Your course library', 'Build thoughtful courses. Publish when you’re ready.'], forum: ['Good conversations start here.', 'Stay close to the questions your community is asking.'], reports: ['Keep the community welcoming.', 'Review reports, act thoughtfully, and leave a clear record.'], users: ['The people behind the progress.', 'Google identities, forum access, and a little peace of mind.'], staff: ['A trusted team.', 'Give moderators the tools to care for your community.'], admin_audit: ['A clear record.', 'Every administrative change, attributed to a real account.'] };
  if (page === 'overview') return <><div className="page-heading"><div><span className="eyebrow">A LITTLE PERSPECTIVE</span><h1>Your classroom, at a glance.</h1><p>Welcome back. Let’s keep good things moving.</p></div>{owner && <button className="primary" onClick={() => navigate('courses')}>Manage course</button>}</div>{error && <div role="alert" className="error">{error}<button className="secondary" onClick={() => load()}>Retry</button></div>}<div className="stats"><Stat icon={Users} label="Students" value={stats?.users} text="Google-connected learners"/><Stat icon={BookOpen} label="Courses" value={stats?.courses} text="Room for your next big idea"/><Stat icon={ShieldCheck} label="Reports" value={stats?.reports} text="Community reports received"/></div><div className="overview-grid"><section className="panel"><div className="section-head"><div><span className="mini-label">TEACH SOMETHING THAT MATTERS</span><h2>Your course</h2></div>{owner && <button className="text-button" onClick={() => navigate('courses')}>Open course</button>}</div>{loading ? <Loading/> : items.length ? items.slice(0, 3).map((c, index) => <div className="course-strip" key={c.id}><div className={`course-tile tile-${index % 3}`}><BookOpen/></div><div><h3>{c.title}</h3><p>{c.modules?.length || 0} chapters <span>·</span> {c.accessDays || '—'} days of access</p></div><Badge value={c.status || 'published'}/></div>) : <Empty title="Your first course starts here" text="Create a draft, add lessons, and publish when it’s ready."/>}</section><section className="community-card"><div className="community-art"><MessagesSquare size={42}/><span className="spark one">✦</span><span className="spark two">✦</span></div><span className="mini-label">MORE THAN A CLASSROOM</span><h2>Be part of<br/>the conversation.</h2><p>Answer a question. Share a perspective. Help someone take their next step.</p><button className="secondary" onClick={() => navigate('forum')}>Visit the community <ArrowUpRight size={16}/></button></section></div><div className="gentle-note"><ShieldCheck size={20}/><div><strong>Clear roles. A calmer workspace.</strong><p>{owner ? 'You manage courses and team access. Moderators focus on the community.' : 'Your access is focused on community moderation. The owner manages courses and team access.'}</p></div></div></>;
  if (page === 'courses') {
    const course = items[0];
    if (loading && !course) return <Loading/>;
    if (error && !course) return <div className="error" role="alert">{error} <button onClick={() => load()}>Retry</button></div>;
    return <><CourseEditor key={course ? course.id + ':' + course.revision : 'setup'}
      course={course || { ...blankCourse(), accessDays: 30 }}
      request={request} run={run} pending={pending} session={session}/>{owner && !demo && <TesterAccess request={request}/>}</>;
  }
  return <><div className="page-heading"><div><span className="eyebrow">{page === 'courses' ? 'MADE FOR YOUR LEARNERS' : 'YOUR WORKSPACE'}</span><h1>{names[page][0]}</h1><p>{names[page][1]}</p></div>{page === 'staff' && <button className="primary" onClick={() => setAction({ kind: 'invite' })}><Plus size={17}/>Add moderator</button>}{page === 'forum' && <button className="primary" onClick={() => setAction({ kind: 'post' })}><Plus size={17}/>Official post</button>}</div>
    <div className="toolbar"><div className="search"><Search size={17}/><input aria-label="Search this page" placeholder={`Search ${page === 'admin_audit' ? 'activity' : page}…`} value={search} onChange={e => setSearch(e.target.value)}/></div>{['courses', 'reports'].includes(page) && <div className="filters">{(page === 'courses' ? ['all', 'published', 'draft', 'archived'] : ['all', 'open', 'resolved']).map(value => <button className={filter === value ? 'selected' : ''} key={value} onClick={() => setFilter(value)}>{value}</button>)}</div>}<button className="icon refresh" aria-label="Refresh" onClick={() => load()} disabled={loading}><RefreshCw size={17} className={loading ? 'spin' : ''}/></button></div>
    {error && <div className="error" role="alert">{error}<button onClick={() => load()}>Retry</button></div>}
    {loading && !items.length ? <Loading/> : !filtered.length ? <Empty title="Nothing here yet" text={search ? 'Try a different search.' : 'New items will appear here as your workspace grows.'}/> : <>
    {page === 'forum' && <div className="panel list">{filtered.map(post => <button className="discussion-row" key={post.id} onClick={() => setDiscussion(post)}><div className={post.official ? 'avatar official' : 'avatar'}>{post.official ? 'oe' : post.username?.[0] || 'S'}</div><div><small>{post.username} {post.official && <Check size={12}/>} · {dateLabel(post.createdAt)}</small><h3>{post.title}</h3><p className="clamp">{post.preview}</p><span className="reply-count"><MessagesSquare size={13}/>{post.comments || 0} replies</span></div><ChevronRight size={18}/></button>)}</div>}
    {page === 'reports' && <div className="panel list">{filtered.map(report => <article className="report-row" key={report.id}><div className="report-icon"><ShieldCheck size={20}/></div><div><div className="row-title"><h3>{report.reportedUsername || 'Community report'}</h3><Badge value={report.status || 'open'}/></div>{(report.reportedUserUid || report.reportedUserEmail) && <small className="mono">{[report.reportedUserUid && `UID: ${report.reportedUserUid}`, report.reportedUserEmail].filter(Boolean).join(' · ')}</small>}<p>{report.reason}</p><blockquote>{report.content || 'Open the discussion to review the content.'}</blockquote><small>{report.type === 'post' ? 'Post' : 'Reply'} · {dateLabel(report.createdAt)}</small><div className="row-actions"><button className="secondary" onClick={() => setDiscussion({ id: report.postId || report.targetId, title: 'Reported discussion', preview: report.content, report })}>Review discussion <ArrowUpRight size={14}/></button>{(report.reportedUserUid || report.reportedUserEmail) && <button className="text-button" onClick={() => navigate('users', report.reportedUserUid || report.reportedUserEmail)}>View student <ArrowUpRight size={14}/></button>}{report.status !== 'resolved' && <button className="text-button" onClick={() => setAction({ kind: 'resolve', record: report })}>Resolve report <Check size={15}/></button>}</div></div></article>)}</div>}
    {page === 'users' && <div className="panel table-wrap"><table><thead><tr><th>Student</th><th>Forum access</th><th>Last profile update</th><th><span className="sr-only">Actions</span></th></tr></thead><tbody>{filtered.map(student => <tr key={student.id}><td><div className="person"><div className="avatar">{student.displayName?.[0] || 'S'}</div><div><strong>{student.displayName || 'Student'}</strong>{student.email && <small>{student.email}</small>}</div></div></td><td><Badge value={student.isBlockedIndefinitely || student.blockedUntil > Date.now() ? 'suspended' : 'active'}/></td><td>{dateLabel(student.updatedAt)}</td><td><button className="text-button" onClick={() => setAction({ kind: 'moderate', record: student })}>Manage <ChevronRight size={15}/></button></td></tr>)}</tbody></table></div>}
    {page === 'staff' && <div className="panel table-wrap"><table><thead><tr><th>Team member</th><th>Role</th><th>Status</th><th/></tr></thead><tbody>{filtered.map(member => <tr key={member.id}><td><div className="person"><div className="avatar official">{member.role === 'owner' ? 'O' : 'M'}</div><div><strong>{member.displayName || member.email}</strong><small>{member.email}</small></div></div></td><td><Badge value={member.role}/></td><td><Badge value={member.active === false ? 'revoked' : 'active'}/></td><td>{member.role !== 'owner' && member.active !== false && <button className="danger-text" onClick={() => setAction({ kind: 'revoke', record: member })}>Remove access</button>}</td></tr>)}</tbody></table></div>}
    {page === 'admin_audit' && <div className="panel table-wrap"><table><thead><tr><th>Action</th><th>Performed by</th><th>Record</th><th>Date</th></tr></thead><tbody>{filtered.map(event => <tr key={event.id}><td><strong>{event.action}</strong></td><td>{event.actorEmail}</td><td className="mono">{event.target}</td><td>{dateLabel(event.createdAt)}</td></tr>)}</tbody></table></div>}
    {next && <button className="secondary load-more" disabled={loading} onClick={() => load(true)}>Load more</button>}</>}
    {discussion && <Discussion post={discussion} close={() => setDiscussion(null)} request={request} run={run} pending={pending} version={version} setAction={setAction}/>}
    {action && <ActionDialog action={action} close={() => setAction(null)} request={request} run={run} pending={pending}/>}
  </>;
}

function Stat({ icon: Icon, label, value, text }) { return <section className="stat-card"><div className="stat-top"><span>{label}</span><div><Icon size={19}/></div></div><strong>{value ?? '—'}</strong><p>{text}</p></section>; }
function Loading() { return <div className="loading-inline"><LoaderCircle className="spin" size={22}/>Loading workspace…</div>; }

function CourseEditor({ course, request, run, pending, session }) {
  const initialModules = normalizeChapters(course.modules);
  const [form, setForm] = useState({ ...structuredClone(course), modules: initialModules }), [error, setError] = useState('');
  const [revision, setRevision] = useState(course.revision || 0);
  const [savedIds, setSavedIds] = useState(() => new Set(initialModules.map(m => m.id)));
  const [price, setPrice] = useState(course.plannedPricePaise == null ? '' : String(course.plannedPricePaise / 100));
  const [uploading, setUploading] = useState(null);
  const [chapterBusy, setChapterBusy] = useState(false);
  const [dragIndex, setDragIndex] = useState(null);
  const counts = chapterCounts(form.modules);
  const change = (key, value) => setForm(old => ({ ...old, [key]: value }));
  const lesson = (index, key, value) => setForm(old => ({ ...old, modules: old.modules.map((m, i) => i === index ? { ...m, [key]: value } : m) }));
  const reorderTo = async (fromIndex, toIndex) => {
    if (fromIndex === toIndex || toIndex < 0 || toIndex >= form.modules.length || chapterBusy) return;
    const prevModules = form.modules;
    const nextModules = [...prevModules];
    const [moved] = nextModules.splice(fromIndex, 1);
    nextModules.splice(toIndex, 0, moved);
    const reindexed = nextModules.map((m, idx) => ({ ...m, order: idx }));
    setForm(old => ({ ...old, modules: reindexed }));
    const allSaved = Boolean(course.id) && reindexed.every(m => savedIds.has(m.id));
    if (!allSaved) return;
    setError('');
    setChapterBusy(true);
    try {
      const res = await request(`/courses/${course.id}/chapters/reorder`, json('PUT', {
        chapterIds: reindexed.map(m => m.id),
        expectedRevision: revision,
      }));
      if (Number.isInteger(res?.revision)) setRevision(res.revision);
      if (Array.isArray(res?.modules)) setForm(old => ({ ...old, modules: normalizeChapters(res.modules) }));
    } catch (e) {
      setForm(old => ({ ...old, modules: prevModules }));
      setError(e.message || 'Could not reorder chapters. Changes were reverted.');
    } finally {
      setChapterBusy(false);
    }
  };
  const toggleChapterAccess = async (index) => {
    if (chapterBusy) return;
    const prevModules = form.modules;
    const target = prevModules[index];
    const nextIsFree = !target.isFree;
    setForm(old => ({
      ...old,
      modules: old.modules.map((m, i) => (i === index ? { ...m, isFree: nextIsFree } : m)),
    }));
    if (!course.id || !savedIds.has(target.id)) return;
    setError('');
    setChapterBusy(true);
    try {
      const res = await request(`/courses/${course.id}/chapters/${target.id}/access`, json('PUT', {
        isFree: nextIsFree,
        expectedRevision: revision,
      }));
      if (Number.isInteger(res?.revision)) setRevision(res.revision);
      if (Array.isArray(res?.modules)) setForm(old => ({ ...old, modules: normalizeChapters(res.modules) }));
    } catch (e) {
      setForm(old => ({ ...old, modules: prevModules }));
      setError(e.message || 'Could not update chapter access. Changes were reverted.');
    } finally {
      setChapterBusy(false);
    }
  };
  const upload = async (index, type, file) => {
    if (!file) return;
    setError(''); setUploading({ index, type, progress: 0 });
    try {

        if (file.size > 10 * 1024 * 1024) throw new Error('Choose a PDF smaller than 10 MB.');
        const base64 = await new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result.split(',')[1]); reader.onerror = reject; reader.readAsDataURL(file); });
        const result = await request('/media/pdf', json('POST', { base64 })); lesson(index, 'pdfUrl', result.pdfUrl);
    } catch (e) { setError(e.message || 'Upload failed. Please retry.'); } finally { setUploading(null); }
  };
  const save = async e => { e.preventDefault(); setError(''); try {
    const ordered = form.modules.map((m, idx) => ({ ...m, isFree: Boolean(m.isFree), order: idx }));
    const data = { ...form, modules: ordered, accessDays: Number(form.accessDays ?? 30), plannedPricePaise: price.trim() ? toPaise(price.trim()) : null, expectedRevision: revision };
    const ok = await run(() => request(course.id ? `/courses/${course.id}` : '/courses', json(course.id ? 'PUT' : 'POST', data)).catch(e => { setError(e.message); throw e; }), 'Course saved. Existing purchase terms are unchanged.');
    if (ok) setSavedIds(new Set(ordered.map(m => m.id)));
  } catch (e) { setError(e.message); } };
  return <div className="single-course">
  <div className="page-heading"><div><h1>{course.title || 'Course setup'}</h1><p>Manage the course, pass, and PDF chapters · {counts.free} free · {counts.paid} paid chapters</p></div><Badge value={course.status}/></div>
  <div className="stats">
    <Stat icon={BookOpen} label="PDF chapters" value={(form.modules || []).filter(chapter => chapter.pdfUrl).length} text={`${counts.free} free · ${counts.paid} paid chapters`}/>
    <Stat icon={History} label="Pass validity" value={(course.accessDays ?? 30) + ' days'} text="Access starts at purchase"/>
    <Stat icon={Settings2} label="Planned price" value={course.plannedPricePaise == null ? '—' : rupees(course.plannedPricePaise)} text="Checkout price is set by each store"/>
  </div>
  <form onSubmit={save}><div className="panel course-settings-panel"><h2>Course details</h2>{error && <div className="error" role="alert">{error}</div>}<Field label="Course title"><input required maxLength={160} value={form.title} onChange={e => change('title', e.target.value)} placeholder="What will your students learn?"/></Field><Field label="Description"><textarea required maxLength={6000} rows={3} value={form.description} onChange={e => change('description', e.target.value)}/></Field><div className="form-grid"><Field label="Category"><input maxLength={80} value={form.category} onChange={e => change('category', e.target.value)}/></Field><Field label="Visibility"><select value={form.status} onChange={e => change('status', e.target.value)}><option value="draft">Draft</option><option value="published">Published</option><option value="archived">Archived</option></select></Field></div></div>
<section className="panel course-settings-panel">
  <h2>Pricing and access</h2>
  <div className="form-grid">
    <Field label="Planned price (INR)" hint="Save your intended price here, then update checkout in each store console.">
      <input inputMode="decimal" placeholder="Enter a price" value={price} onChange={e => setPrice(e.target.value)}/>
    </Field>
    <Field label="Access validity (days)" hint="Changes apply to future purchases. Existing passes keep their expiry.">
      <input type="number" min="1" max="3650" step="1" required value={form.accessDays ?? 30} onChange={e => change('accessDays', e.target.value)}/>
    </Field>
  </div>
  <div className="course-store-links">
    <a href="https://play.google.com/console/" target="_blank" rel="noreferrer">Google Play Console</a>
    <a href="https://appstoreconnect.apple.com/" target="_blank" rel="noreferrer">App Store Connect</a>
  </div>
</section>
<section className="panel course-settings-panel"><div className="section-head lessons-head"><div><h3>Chapters ({form.modules.length})</h3><p className="chapter-summary">{counts.free} free · {counts.paid} paid chapters{chapterBusy ? ' · Saving chapter order…' : ''}</p></div><button className="secondary" type="button" disabled={Boolean(uploading) || chapterBusy} onClick={() => change('modules', [...form.modules, { id: crypto.randomUUID(), title: '', duration: '', videoUrl: '', pdfUrl: '', isFree: false, order: form.modules.length }])}><Plus size={15}/>Add chapter</button></div>{!form.modules.length && <p className="lesson-empty">Add the first chapter and upload its PDF.</p>}{form.modules.map((m, index) => <section className={`lesson-editor ${dragIndex === index ? 'dragging' : ''}`} key={m.id} draggable={!uploading && !chapterBusy} onDragStart={() => setDragIndex(index)} onDragOver={e => e.preventDefault()} onDrop={() => { const from = dragIndex; setDragIndex(null); if (from !== null) reorderTo(from, index); }} onDragEnd={() => setDragIndex(null)}><div className="lesson-heading"><GripVertical size={15} className="drag-handle-icon"/><span className="lesson-number">{String(index + 1).padStart(2, '0')}</span><strong>Chapter {index + 1}</strong><span className={`badge ${m.isFree ? 'free' : 'paid'}`}><span/>{m.isFree ? 'FREE' : 'PAID'}</span><button type="button" className="chapter-toggle" disabled={Boolean(uploading) || chapterBusy} onClick={() => toggleChapterAccess(index)}>{m.isFree ? 'Set Paid' : 'Set Free'}</button><div className="lesson-actions"><button className="icon" type="button" aria-label="Move chapter up" disabled={index === 0 || Boolean(uploading) || chapterBusy} onClick={() => reorderTo(index, index - 1)}><ArrowUp size={16}/></button><button className="icon" type="button" aria-label="Move chapter down" disabled={index === form.modules.length - 1 || Boolean(uploading) || chapterBusy} onClick={() => reorderTo(index, index + 1)}><ArrowDown size={16}/></button><button className="icon danger-text" type="button" aria-label="Remove chapter" disabled={Boolean(uploading) || chapterBusy} onClick={() => change('modules', form.modules.filter((_, i) => i !== index).map((ch, idx) => ({ ...ch, order: idx })))}><Trash2 size={16}/></button></div></div><div className="form-grid"><Field label="Chapter title"><input required maxLength={160} value={m.title} onChange={e => lesson(index, 'title', e.target.value)}/></Field></div><label className="upload-button"><FileText size={16}/>{m.pdfUrl ? 'Replace PDF' : 'Upload PDF'}<input type="file" accept="application/pdf" disabled={!session.media.pdf || Boolean(uploading)} onChange={e => upload(index, 'pdf', e.target.files?.[0])}/></label>{uploading?.index === index && <div className="upload-progress"><LoaderCircle size={15} className="spin"/>Uploading PDF · Keep this window open.</div>}</section>)}</section><div className="course-save">{course.id && <button type="button" className="danger-text" disabled={pending || Boolean(uploading) || chapterBusy} onClick={async () => { if (window.confirm('Archive this course? Purchase and learning history will be preserved.')) { const ok = await run(() => request(`/courses/${course.id}`, json('DELETE', { expectedRevision: revision })), 'Course archived.'); } }}>Archive course</button>}<div className="footer-spacer"/><button className="primary" disabled={pending || Boolean(uploading) || chapterBusy}>{pending ? 'Saving…' : 'Save course'}<Check size={16}/></button></div></form></div>;
}

function Discussion({ post, close, request, run, pending, version, setAction }) {
  const [comments, setComments] = useState([]), [error, setError] = useState(''), [reply, setReply] = useState(''), [parent, setParent] = useState(null), [next, setNext] = useState(null), [details, setDetails] = useState(post);
  useEffect(() => { let active = true; request(`/forum/${post.id}`).then(data => { if (active) setDetails(data); }).catch(e => { if (active) setError(e.message); }); request(`/forum/${post.id}/comments`).then(data => { if (active) { setComments(data.items); setNext(data.next); } }).catch(e => { if (active) setError(e.message); }); return () => { active = false; }; }, [post.id, version]);
  return <Dialog title="Community discussion" wide close={close}><div className="dialog-content"><span className="mini-label">{details.username || 'REPORTED DISCUSSION'}</span><h2>{details.title}</h2><p className="preserve">{details.preview}</p><button className="danger-text" onClick={() => setAction({ kind: 'remove', record: { postId: post.id } })}>Remove post</button>{error && <div className="error">{error}</div>}<div className="thread">{comments.length ? comments.map(comment => <article key={comment.id} className={`thread-comment ${comment.official ? 'official-comment' : ''}`}><div className="row-title"><strong>{comment.username} {comment.official && <Check size={14}/>}</strong><small>{dateLabel(comment.createdAt)}</small></div>{comment.parentId && <small>Reply to {comment.replyToUsername || 'a comment'}</small>}<p className="preserve">{comment.text || comment.content}</p><div className="row-actions"><button className="text-button" onClick={() => setParent(comment)}>Reply</button>{!comment.deleted && <button className="danger-text" onClick={() => setAction({ kind: 'remove', record: { postId: post.id, commentId: comment.id } })}>Remove</button>}</div></article>) : <p className="muted">No replies yet.</p>}</div>{next && <button className="secondary" onClick={async () => { try { const result = await request(`/forum/${post.id}/comments?cursor=${next}`); setComments(old => [...old, ...result.items]); setNext(result.next); } catch (e) { setError(e.message); } }}>Load more replies</button>}<form onSubmit={async e => { e.preventDefault(); const ok = await run(() => request(`/forum/${post.id}/reply`, json('POST', { text: reply, parentId: parent?.id })).catch(e => { setError(e.message); throw e; }), 'Official reply posted.'); if (ok) { setReply(''); setParent(null); } }}><div className="official-note"><ShieldCheck size={16}/>Posting as Orange Elixirs · Official</div>{parent && <p>Replying to {parent.username} <button type="button" className="text-button" onClick={() => setParent(null)}>Cancel</button></p>}<Field label="Your reply"><textarea required maxLength={6000} rows={3} value={reply} onChange={e => setReply(e.target.value)}/></Field><button className="primary" disabled={pending}>Post official reply <ArrowUpRight size={16}/></button></form></div></Dialog>;
}

function ActionDialog({ action, close, request, run, pending }) {
  const [reason, setReason] = useState(''), [email, setEmail] = useState(''), [title, setTitle] = useState(''), [type, setType] = useState('warn'), [days, setDays] = useState('7'), [error, setError] = useState('');
  const titles = { invite: 'Add a community moderator', revoke: 'Remove moderator access', moderate: 'Manage forum access', resolve: 'Resolve this report', remove: 'Remove community content', post: 'Create an official post' };
  const submit = async e => { e.preventDefault(); const record = action.record;
    const operations = {
      invite: () => request('/staff', json('POST', { email })), revoke: () => request(`/staff/${record.id}`, json('DELETE', {})),
      moderate: () => request(`/users/${record.id}/moderate`, json('POST', { action: type, reason, days: days === 'indefinite' ? null : Number(days) })),
      resolve: () => request(`/reports/${record.id}/resolve`, json('POST', { note: reason })), remove: () => request('/content/remove', json('POST', { ...record, reason })),
      post: () => request('/forum', json('POST', { title, text: reason })),
    };
    const ok = await run(async () => { try { return await operations[action.kind](); } catch (e) { setError(e.message); throw e; } }, action.kind === 'invite' ? 'Moderator access granted.' : 'Action completed.'); if (ok) close();
  };
  return <Dialog title={titles[action.kind]} close={() => { if (!pending) close(); }}><form onSubmit={submit}><div className="dialog-content">{error && <div className="error" role="alert">{error}</div>}{action.kind === 'invite' && <><p className="muted">Moderators can review reports, manage forum access, and post as Orange Elixirs. Course publishing and team management stay with the owner.</p><Field label="Google account email" hint="They must have signed in with Google at least once."><input required type="email" value={email} onChange={e => setEmail(e.target.value)}/></Field></>}{action.kind === 'revoke' && <p>Remove access for <strong>{action.record.email}</strong>? Their student account will remain available.</p>}{action.kind === 'moderate' && <><p><strong>{action.record.displayName}</strong>{action.record.email ? <><br/>{action.record.email}</> : null}</p><Field label="Action"><select value={type} onChange={e => setType(e.target.value)}><option value="warn">Send a warning</option><option value="suspend">Suspend forum participation</option><option value="restore">Restore forum access</option></select></Field>{type === 'suspend' && <Field label="Duration"><select value={days} onChange={e => setDays(e.target.value)}><option value="1">1 day</option><option value="7">7 days</option><option value="30">30 days</option><option value="indefinite">Until restored manually</option></select></Field>}<p className="hint">This affects forum participation, not purchased course access.</p></>}{action.kind === 'post' && <><div className="official-note"><ShieldCheck size={16}/>Orange Elixirs · Official</div><Field label="Post title"><input required maxLength={160} value={title} onChange={e => setTitle(e.target.value)}/></Field></>}{!['invite', 'revoke'].includes(action.kind) && <Field label={action.kind === 'post' ? 'Post' : action.kind === 'resolve' ? 'Resolution note' : 'Reason'}><textarea required rows={4} maxLength={action.kind === 'post' ? 6000 : 1500} value={reason} onChange={e => setReason(e.target.value)}/></Field>}</div><div className="dialog-footer"><button className="secondary" type="button" disabled={pending} onClick={close}>Cancel</button><button className="primary" disabled={pending}>{pending ? 'Saving…' : 'Confirm'}<Check size={16}/></button></div></form></Dialog>;
}

createRoot(document.getElementById('root')).render(location.pathname.replace(/\/$/, '') === '/delete-account' ? <AccountDeletionPage/> : <App/>);
