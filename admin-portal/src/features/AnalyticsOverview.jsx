import React from 'react';
import { BookOpen, ShieldCheck, Users } from 'lucide-react';
import { Badge, Empty, Loading, Stat } from '../components/UiPrimitives';
import { chapterCounts, dateLabel, rupees } from '../model.mjs';

export default function AnalyticsOverview({ stats, items, loading, error, owner, load, navigate }) {
  const conversions = Array.isArray(stats?.recentConversions) ? stats.recentConversions : [];
  const chapterSummary = Number.isInteger(stats?.freeChapters) || Number.isInteger(stats?.paidChapters)
    ? `${stats.freeChapters || 0} free · ${stats.paidChapters || 0} paid chapters`
    : 'Room for your next big idea';

  return (
    <>
      <div className="page-heading">
        <div>
          <span className="eyebrow">A LITTLE PERSPECTIVE</span>
          <h1>Your classroom, at a glance.</h1>
          <p>Welcome back. Let’s keep good things moving.</p>
        </div>
        {owner && <button className="primary" onClick={() => navigate('courses')}>Manage course</button>}
      </div>
      {error && (
        <div role="alert" className="error">
          {error}
          <button className="secondary" onClick={() => load()}>Retry</button>
        </div>
      )}
      <div className="stats">
        <Stat icon={Users} label="Students" value={stats?.users} text="Google & Apple connected learners"/>
        <Stat icon={BookOpen} label="Published courses" value={stats?.publishedCourses ?? stats?.courses} text={chapterSummary}/>
      </div>
      <div className="overview-activity-grid">
        <section className="panel">
          <div className="section-head">
            <div>
              <span className="mini-label">TEACH SOMETHING THAT MATTERS</span>
              <h2>Your course</h2>
            </div>
            {owner && <button className="text-button" onClick={() => navigate('courses')}>Open course</button>}
          </div>
          {loading ? <Loading/> : items.length ? items.slice(0, 3).map((c, index) => {
            const counts = chapterCounts(c.modules);
            return (
              <div className="course-strip" key={c.id}>
                <div className={`course-tile tile-${index % 3}`}><BookOpen/></div>
                <div>
                  <h3>{c.title}</h3>
                  <p>{c.modules?.length || 0} chapters ({counts.free} free · {counts.paid} paid) <span>·</span> {c.accessDays || '—'} days</p>
                </div>
                <Badge value={c.status || 'published'}/>
              </div>
            );
          }) : <Empty icon={BookOpen} title="Your first course starts here" text="Create a draft, add lessons, and publish when it’s ready."/>}
        </section>

        {owner && (
          <section className="panel">
            <div className="section-head">
              <div>
                <span className="mini-label">REVENUECAT WEBHOOK SYNC</span>
                <h2>Recent conversions</h2>
              </div>
            </div>
            {conversions.length === 0 ? (
              <p className="muted overview-empty-copy">Recent production store purchase and renewal events will appear here.</p>
            ) : (
              conversions.map(tx => (
                <div className="course-strip" key={tx.id}>
                  <div>
                    <h3>{tx.source || 'Store'} · {tx.type || 'PURCHASE'}</h3>
                    <p>{tx.pricePaise != null ? rupees(tx.pricePaise) : 'Price synced'} <span>·</span> {dateLabel(tx.updatedAt)}</p>
                  </div>
                  <Badge value={tx.status}/>
                </div>
              ))
            )}
          </section>
        )}
      </div>

      <div className="gentle-note">
        <ShieldCheck size={20}/>
        <div>
          <strong>Clear roles. A calmer workspace.</strong>
          <p>{owner ? 'You manage courses, tester grants, conversions, and team access.' : 'Your access allows viewing the student directory and workspace overview.'}</p>
        </div>
      </div>
    </>
  );
}
