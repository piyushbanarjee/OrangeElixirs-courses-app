import React from 'react';
import { ArrowUpRight, BookOpen, Check, MessagesSquare, ShieldCheck, Users } from 'lucide-react';
import { Badge, Empty, Loading, Stat } from '../components/UiPrimitives';
import { chapterCounts, dateLabel, rupees } from '../model.mjs';

export default function AnalyticsOverview({ stats, items, loading, error, owner, load, navigate }) {
  const conversions = Array.isArray(stats?.recentConversions) ? stats.recentConversions : [];
  const recentForum = Array.isArray(stats?.recentForum) ? stats.recentForum : [];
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
        <Stat icon={ShieldCheck} label="Open reports" value={stats?.openReports ?? stats?.reports} text="Community moderation queue"/>
      </div>
      <div className="overview-grid">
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
        <section className="community-card">
          <div className="community-art"><MessagesSquare size={42}/><span className="spark one">✦</span><span className="spark two">✦</span></div>
          <span className="mini-label">MORE THAN A CLASSROOM</span>
          <h2>Be part of<br/>the conversation.</h2>
          <p>Answer a question. Share a perspective. Help someone take their next step.</p>
          <button className="secondary" onClick={() => navigate('forum')}>Visit the community <ArrowUpRight size={16}/></button>
        </section>
      </div>

      <div className="overview-activity-grid">
        {owner && (
          <section className="panel">
            <div className="section-head">
              <div>
                <span className="mini-label">REVENUECAT WEBHOOK SYNC</span>
                <h2>Recent conversions</h2>
              </div>
            </div>
            {conversions.length === 0 ? (
              <p className="muted overview-empty-copy">Recent store purchase and renewal events will appear here.</p>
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
        <section className="panel">
          <div className="section-head">
            <div>
              <span className="mini-label">RECENT FORUM ACTIVITY</span>
              <h2>Latest discussions</h2>
            </div>
            <button className="text-button" onClick={() => navigate('forum')}>Open community</button>
          </div>
          {recentForum.length === 0 ? (
            <p className="muted overview-empty-copy">New student posts and official updates will appear here.</p>
          ) : (
            recentForum.map(post => (
              <div className="course-strip" key={post.id}>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <h3 className="clamp">{post.title}</h3>
                  <p>{post.username} {post.official ? '✓' : ''} <span>·</span> {post.comments || 0} replies <span>·</span> {dateLabel(post.createdAt)}</p>
                </div>
              </div>
            ))
          )}
        </section>
      </div>

      <div className="gentle-note">
        <ShieldCheck size={20}/>
        <div>
          <strong>Clear roles. A calmer workspace.</strong>
          <p>{owner ? 'You manage courses, tester grants, conversions, and team access. Moderators focus on the community.' : 'Your access is focused on community moderation. The owner manages courses and team access.'}</p>
        </div>
      </div>
    </>
  );
}
