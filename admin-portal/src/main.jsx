import React, { useEffect, useState, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import { onAuthStateChanged } from 'firebase/auth';
import { LayoutDashboard, BookOpen, MessagesSquare, ShieldCheck, Users, Settings2, LogOut, Plus, ArrowUpRight, X, ChevronRight, Search, Check, Menu, History, AlertCircle, LoaderCircle, RefreshCw } from 'lucide-react';
import { auth, api, login, logout, configured, resolveRedirectLogin } from './firebase';
import { createDemoApi } from './demo';
import { blankCourse } from './model.mjs';
import AccountDeletionPage from './AccountDeletionPage';
import { ActionDialog, Badge, Brand, Discussion, Empty, Loading, sortNewest } from './components/UiPrimitives';
import AnalyticsOverview from './features/AnalyticsOverview';
import CoursesPanel from './features/CoursesPanel';
import ModerationQueue from './features/ModerationQueue';
import { AuditLogPanel, ForumPanel, StaffPanel, UsersPanel } from './features/DirectoryPanels';
import './style.css';

const navigation = [
  ['overview', 'Overview', LayoutDashboard],
  ['courses', 'Course', BookOpen],
  ['forum', 'Community', MessagesSquare],
  ['reports', 'Moderation Queue', ShieldCheck],
  ['users', 'Students', Users],
  ['staff', 'Team access', Settings2],
  ['admin_audit', 'Activity log', History],
];

function App() {
  const [user, setUser] = useState(null);
  const [session, setSession] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [page, setPage] = useState('overview');
  const [initialSearch, setInitialSearch] = useState('');
  const [demo, setDemo] = useState(false);
  const [menu, setMenu] = useState(false);
  const [pending, setPending] = useState(false);
  const demoApi = useRef(null);
  const [version, setVersion] = useState(0);

  const request = demo ? demoApi.current : api;
  const navigateTo = (targetPage, query = '') => {
    setInitialSearch(query);
    setPage(targetPage);
    setMenu(false);
    setError('');
  };

  useEffect(() => {
    if (!auth) { setLoading(false); return; }
    let current = true;
    let generation = 0;
    resolveRedirectLogin().catch(e => { if (current) setError(e.message); });
    const unsubscribe = onAuthStateChanged(auth, async account => {
      const attempt = ++generation;
      if (!current) return;
      setUser(account);
      setSession(null);
      setError('');
      if (!account) { setLoading(false); return; }
      setLoading(true);
      try {
        const result = await api('/session');
        if (current && attempt === generation) setSession(result);
      } catch (e) {
        if (current && attempt === generation) setError(e.message);
      } finally {
        if (current && attempt === generation) setLoading(false);
      }
    });
    return () => { current = false; unsubscribe(); };
  }, []);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(''), 5000);
    return () => clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    if (demo || !session) return;
    const timer = setInterval(() => api('/session').then(setSession).catch(e => { setSession(null); setError(e.message); }), 60000);
    return () => clearInterval(timer);
  }, [demo, Boolean(session)]);

  const run = async (task, message = 'Changes saved.') => {
    setPending(true);
    setError('');
    try {
      const result = await task();
      setNotice(message);
      setVersion(v => v + 1);
      return result || true;
    } catch (e) {
      setError(e.message);
      return false;
    } finally {
      setPending(false);
    }
  };

  const startDemo = async () => {
    demoApi.current = createDemoApi();
    setDemo(true);
    setSession(await demoApi.current('/session'));
    setError('');
    setLoading(false);
  };

  const signOut = async () => {
    setDemo(false);
    setSession(null);
    setUser(null);
    setPage('overview');
    setError('');
    await logout();
  };

  if (loading) return <main className="loading"><Brand/><LoaderCircle className="spin"/><p>Opening your workspace…</p></main>;
  if (!session) {
    return (
      <main className="login">
        <div className="login-top"><Brand/></div>
        <div className="login-grid">
          <section>
            <span className="eyebrow">YOUR COMMUNITY. YOUR CLASSROOM.</span>
            <h1>A little structure.<br/>A lot of possibility.</h1>
            <p>One calm place to publish your courses,<br/>care for your community, and keep learning moving.</p>
            <div className="login-feature">
              <BookOpen/><span>Courses made yours</span>
              <ShieldCheck/><span>A community in good hands</span>
            </div>
          </section>
          <section className="login-card">
            <span className="mini-label">OWNER & MODERATOR PORTAL</span>
            <h2>Welcome to Studio.</h2>
            <p>Sign in with your authorized Google account.</p>
            {error && <div role="alert" className="error"><AlertCircle size={18}/>{error}</div>}
            <button
              className="primary full"
              disabled={pending || !configured}
              onClick={() => run(async () => {
                await login();
                if (auth?.currentUser) {
                  const result = await api('/session');
                  setSession(result);
                }
              }, 'Signed in.')}
            >
              <span className="google">G</span>Continue with Google
            </button>
            {!configured && <p className="hint">Google sign-in will be available once the portal is connected.</p>}
            {user && <button className="text-button full" onClick={signOut}>Use a different account</button>}
            <div className="login-divider"/>
            <button className="secondary full" onClick={startDemo}>Explore sample workspace <ArrowUpRight size={16}/></button>
            <small className="hint">Sample data only. Nothing changes in the live app.</small>
          </section>
        </div>
        <footer>Orange Elixirs <span>Thoughtful learning starts here.</span></footer>
      </main>
    );
  }

  const owner = session.role === 'owner';
  const allowedNav = navigation.filter(([id]) => owner || !['courses', 'staff', 'admin_audit'].includes(id));
  const current = allowedNav.find(([id]) => id === page) || allowedNav[0];

  return (
    <div className="shell">
      <aside className={menu ? 'sidebar open' : 'sidebar'}>
        <Brand/>
        <div className="workspace">
          <span className="workspace-dot"/>
          <div>Learning workspace<small>{demo ? 'Sample workspace' : 'Connected to Firebase'}</small></div>
        </div>
        <span className="nav-label">WORKSPACE</span>
        <nav>
          {allowedNav.map(([id, label, Icon]) => (
            <button key={id} className={current[0] === id ? 'nav-item active' : 'nav-item'} onClick={() => navigateTo(id)}>
              <Icon size={19}/>{label}{id === 'reports' && <span className="nav-mark"/>}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="brand-note">
            <span className="tiny-orange">✦</span>
            <strong>Make room for learning.</strong>
            <p>Good courses. Better conversations.</p>
          </div>
          <button className="nav-item" onClick={signOut}><LogOut size={18}/>Sign out</button>
          <div className="account">
            <div className="account-avatar">{owner ? 'O' : 'M'}</div>
            <div><strong>{owner ? 'Workspace owner' : 'Community moderator'}</strong><small>{session.email}</small></div>
          </div>
        </div>
      </aside>
      {menu && <button className="menu-scrim" aria-label="Close navigation" onClick={() => setMenu(false)}/>}
      <div className="main">
        <header className="topbar">
          <div>
            <button className="mobile-menu icon" aria-label="Open navigation" onClick={() => setMenu(true)}><Menu/></button>
            <span>Workspace</span>
            <ChevronRight size={14}/>
            <strong>{current[1]}</strong>
          </div>
          <div>
            <span className="status-dot"/>{demo ? 'Sample mode' : 'Live workspace'}
            <span className="top-divider"/>
            <Badge value={session.role}/>
          </div>
        </header>
        {demo && <div className="demo-banner">Sample workspace · Changes stay in this browser session.<button onClick={signOut}>Exit sample</button></div>}
        <main className="content">
          {error && <div className="error" role="alert"><AlertCircle size={18}/><span>{error}</span><button className="icon" aria-label="Dismiss error" onClick={() => setError('')}><X size={16}/></button></div>}
          {notice && <div className="toast" role="status"><Check size={18}/>{notice}</div>}
          <Workspace
            key={`${demo}-${current[0]}-${initialSearch}`}
            page={current[0]}
            initialSearch={initialSearch}
            request={request}
            owner={owner}
            demo={demo}
            session={session}
            run={run}
            pending={pending}
            version={version}
            navigate={navigateTo}
          />
        </main>
        <footer className="main-footer">ORANGE ELIXERS STUDIO <span>Educational content only — not investment advice.</span></footer>
      </div>
    </div>
  );
}

function Workspace({ page, initialSearch = '', request, owner, session, run, pending, version, navigate }) {
  const [items, setItems] = useState([]);
  const [next, setNext] = useState(null);
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState(initialSearch);
  const [filter, setFilter] = useState('all');
  const [discussion, setDiscussion] = useState(null);
  const [action, setAction] = useState(null);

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
    setLoading(true);
    setError('');
    try {
      if (page === 'overview') {
        const [overview, courses] = await Promise.all([request('/overview'), request('/courses')]);
        setStats(overview);
        setItems(sortNewest(courses.items));
      } else {
        const result = await request(buildPath(append));
        setItems(old => append ? [...old, ...result.items] : sortNewest(result.items));
        setNext(result.next);
      }
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let active = true;
    const delay = serverSearch && search.trim() ? 250 : 0;
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        if (page === 'overview') {
          const [overview, courses] = await Promise.all([request('/overview'), request('/courses')]);
          if (active) { setStats(overview); setItems(sortNewest(courses.items)); }
        } else {
          const result = await request(buildPath(false));
          if (active) { setItems(sortNewest(result.items)); setNext(result.next); }
        }
        if (active) setError('');
      } catch (e) {
        if (active) setError(e.message);
      } finally {
        if (active) setLoading(false);
      }
    }, delay);
    return () => { active = false; clearTimeout(timer); };
  }, [page, version, ...(serverSearch ? [search, filter] : [])]);

  const filtered = items
    .filter(item => JSON.stringify([item.title, item.displayName, item.email, item.username, item.reportedUsername, item.reportedUserUid, item.reason, item.action, item.actorEmail]).toLowerCase().includes(search.toLowerCase()))
    .filter(item => filter === 'all' || (page === 'reports' ? (item.status || 'open') === filter : (item.status || 'published') === filter));

  const names = {
    forum: ['Good conversations start here.', 'Stay close to the questions your community is asking.'],
    reports: ['Moderation queue', 'Review reported posts and replies, act in one click, and leave a clear audit record.'],
    users: ['The people behind the progress.', 'Student identities, forum access, and moderation history.'],
    staff: ['A trusted team.', 'Give moderators the tools to care for your community.'],
    admin_audit: ['A clear record.', 'Every administrative change, attributed to a real account.'],
  };

  if (page === 'overview') {
    return <AnalyticsOverview stats={stats} items={items} loading={loading} error={error} owner={owner} load={load} navigate={navigate}/>;
  }

  if (page === 'courses') {
    const course = items[0];
    if (loading && !course) return <Loading/>;
    if (error && !course) return <div className="error" role="alert">{error} <button onClick={() => load()}>Retry</button></div>;
    return (
      <CoursesPanel
        key={course ? course.id + ':' + course.revision : 'setup'}
        course={course || { ...blankCourse(), accessDays: 30 }}
        request={request}
        run={run}
        pending={pending}
        session={session}
        owner={owner}
      />
    );
  }

  return (
    <>
      <div className="page-heading">
        <div>
          <span className="eyebrow">YOUR WORKSPACE</span>
          <h1>{names[page][0]}</h1>
          <p>{names[page][1]}</p>
        </div>
        {page === 'staff' && <button className="primary" onClick={() => setAction({ kind: 'invite' })}><Plus size={17}/>Add moderator</button>}
        {page === 'forum' && <button className="primary" onClick={() => setAction({ kind: 'post' })}><Plus size={17}/>Official post</button>}
      </div>
      <div className="toolbar">
        <div className="search">
          <Search size={17}/>
          <input aria-label="Search this page" placeholder={`Search ${page === 'admin_audit' ? 'activity' : page}…`} value={search} onChange={e => setSearch(e.target.value)}/>
        </div>
        {page === 'reports' && (
          <div className="filters">
            {['all', 'open', 'resolved', 'dismissed'].map(value => (
              <button className={filter === value ? 'selected' : ''} key={value} onClick={() => setFilter(value)}>{value}</button>
            ))}
          </div>
        )}
        <button className="icon refresh" aria-label="Refresh" onClick={() => load()} disabled={loading}>
          <RefreshCw size={17} className={loading ? 'spin' : ''}/>
        </button>
      </div>
      {error && <div className="error" role="alert">{error}<button onClick={() => load()}>Retry</button></div>}
      {loading && !items.length ? (
        <Loading/>
      ) : !filtered.length ? (
        <Empty icon={BookOpen} title="Nothing here yet" text={search ? 'Try a different search.' : 'New items will appear here as your workspace grows.'}/>
      ) : (
        <>
          {page === 'forum' && <ForumPanel items={filtered} setDiscussion={setDiscussion}/>}
          {page === 'reports' && (
            <ModerationQueue
              items={filtered}
              request={request}
              run={run}
              pending={pending}
              navigate={navigate}
              setDiscussion={setDiscussion}
              setAction={setAction}
            />
          )}
          {page === 'users' && <UsersPanel items={filtered} setAction={setAction}/>}
          {page === 'staff' && <StaffPanel items={filtered} setAction={setAction}/>}
          {page === 'admin_audit' && <AuditLogPanel items={filtered}/>}
          {next && <button className="secondary load-more" disabled={loading} onClick={() => load(true)}>Load more</button>}
        </>
      )}
      {discussion && <Discussion post={discussion} close={() => setDiscussion(null)} request={request} run={run} pending={pending} version={version} setAction={setAction}/>}
      {action && <ActionDialog action={action} close={() => setAction(null)} request={request} run={run} pending={pending}/>}
    </>
  );
}

createRoot(document.getElementById('root')).render(location.pathname.replace(/\/$/, '') === '/delete-account' ? <AccountDeletionPage/> : <App/>);
