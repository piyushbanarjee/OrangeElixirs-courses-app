import React, { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, Check, LoaderCircle, ShieldCheck, X } from 'lucide-react';
import { dateLabel } from '../model.mjs';

export const json = (method, body) => ({ method, body: JSON.stringify(body) });

export const sortNewest = items =>
  [...items].sort((a, b) => (b.createdAt || b.updatedAt || '').localeCompare(a.createdAt || a.updatedAt || ''));

export function Brand({ compact = false }) {
  return (
    <div className="brand">
      <span className="brand-icon">o<span>e</span></span>
      <div>Orange Elixirs{!compact && <small>STUDIO</small>}</div>
    </div>
  );
}

export function Badge({ value }) {
  return (
    <span className={`badge ${value || 'draft'}`}>
      <span/>{value === 'admin' ? 'Moderator' : value || 'draft'}
    </span>
  );
}

export function Empty({ title, text, icon: Icon, children }) {
  return (
    <div className="empty">
      {Icon && <Icon size={30}/>}
      <h3>{title}</h3>
      <p>{text}</p>
      {children}
    </div>
  );
}

export function Field({ label, children, hint }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
      {hint && <small>{hint}</small>}
    </label>
  );
}

export function Dialog({ title, children, close, wide = false }) {
  const ref = useRef(null);
  useEffect(() => {
    const element = ref.current;
    element.showModal();
    const cancel = e => { e.preventDefault(); close(); };
    element.addEventListener('cancel', cancel);
    return () => element.removeEventListener('cancel', cancel);
  }, []);
  return (
    <dialog ref={ref} className={wide ? 'wide' : ''}>
      <div className="dialog-head">
        <h2>{title}</h2>
        <button className="icon" aria-label="Close" onClick={close}><X size={20}/></button>
      </div>
      {children}
    </dialog>
  );
}

export function Stat({ icon: Icon, label, value, text }) {
  return (
    <section className="stat-card">
      <div className="stat-top"><span>{label}</span><div><Icon size={19}/></div></div>
      <strong>{value ?? '—'}</strong>
      <p>{text}</p>
    </section>
  );
}

export function Loading() {
  return <div className="loading-inline"><LoaderCircle className="spin" size={22}/>Loading workspace…</div>;
}

export function Discussion({ post, close, request, run, pending, version, setAction }) {
  const [comments, setComments] = useState([]);
  const [error, setError] = useState('');
  const [reply, setReply] = useState('');
  const [parent, setParent] = useState(null);
  const [next, setNext] = useState(null);
  const [details, setDetails] = useState(post);

  useEffect(() => {
    let active = true;
    request(`/forum/${post.id}`).then(data => { if (active) setDetails(data); }).catch(e => { if (active) setError(e.message); });
    request(`/forum/${post.id}/comments`).then(data => { if (active) { setComments(data.items); setNext(data.next); } }).catch(e => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [post.id, version]);

  return (
    <Dialog title="Community discussion" wide close={close}>
      <div className="dialog-content">
        <span className="mini-label">{details.username || 'REPORTED DISCUSSION'}</span>
        <h2>{details.title}</h2>
        <p className="preserve">{details.preview}</p>
        <div className="row-actions">
          <button className="secondary" onClick={() => setAction({ kind: 'hide', record: { postId: post.id, reportId: post.report?.id } })}>Hide post</button>
          <button className="danger-text" onClick={() => setAction({ kind: 'remove', record: { postId: post.id, reportId: post.report?.id } })}>Delete post</button>
        </div>
        {error && <div className="error">{error}</div>}
        <div className="thread">
          {comments.length ? comments.map(comment => (
            <article key={comment.id} className={`thread-comment ${comment.official ? 'official-comment' : ''}`}>
              <div className="row-title">
                <strong>{comment.username} {comment.official && <Check size={14}/>}</strong>
                <small>{dateLabel(comment.createdAt)}</small>
              </div>
              {comment.parentId && <small>Reply to {comment.replyToUsername || 'a comment'}</small>}
              <p className="preserve">{comment.text || comment.content}</p>
              <div className="row-actions">
                <button className="text-button" onClick={() => setParent(comment)}>Reply</button>
                {!comment.deleted && !comment.hidden && (
                  <button className="text-button" onClick={() => setAction({ kind: 'hide', record: { postId: post.id, commentId: comment.id, reportId: post.report?.id } })}>Hide</button>
                )}
                {!comment.deleted && (
                  <button className="danger-text" onClick={() => setAction({ kind: 'remove', record: { postId: post.id, commentId: comment.id, reportId: post.report?.id } })}>Delete</button>
                )}
              </div>
            </article>
          )) : <p className="muted">No replies yet.</p>}
        </div>
        {next && (
          <button className="secondary" onClick={async () => {
            try {
              const result = await request(`/forum/${post.id}/comments?cursor=${next}`);
              setComments(old => [...old, ...result.items]);
              setNext(result.next);
            } catch (e) { setError(e.message); }
          }}>Load more replies</button>
        )}
        <form onSubmit={async e => {
          e.preventDefault();
          const ok = await run(() => request(`/forum/${post.id}/reply`, json('POST', { text: reply, parentId: parent?.id })).catch(e => { setError(e.message); throw e; }), 'Official reply posted.');
          if (ok) { setReply(''); setParent(null); }
        }}>
          <div className="official-note"><ShieldCheck size={16}/>Posting as Orange Elixirs · Official</div>
          {parent && <p>Replying to {parent.username} <button type="button" className="text-button" onClick={() => setParent(null)}>Cancel</button></p>}
          <Field label="Your reply"><textarea required maxLength={6000} rows={3} value={reply} onChange={e => setReply(e.target.value)}/></Field>
          <button className="primary" disabled={pending}>Post official reply <ArrowUpRight size={16}/></button>
        </form>
      </div>
    </Dialog>
  );
}

export function ActionDialog({ action, close, request, run, pending }) {
  const [reason, setReason] = useState(action.defaultReason || '');
  const [email, setEmail] = useState('');
  const [title, setTitle] = useState('');
  const [type, setType] = useState(action.defaultAction || 'warn');
  const [days, setDays] = useState('7');
  const [error, setError] = useState('');

  const titles = {
    invite: 'Add a community moderator',
    revoke: 'Remove moderator access',
    moderate: 'Manage forum access',
    resolve: 'Resolve this report',
    dismiss: 'Dismiss this report',
    hide: 'Hide community content',
    remove: 'Delete community content',
    post: 'Create an official post',
  };

  const submit = async e => {
    e.preventDefault();
    const record = action.record;
    const operations = {
      invite: () => request('/staff', json('POST', { email })),
      revoke: () => request(`/staff/${record.id}`, json('DELETE', {})),
      moderate: () => request(`/users/${record.id}/moderate`, json('POST', {
        action: type,
        reason,
        days: days === 'indefinite' ? null : Number(days),
        ...(record.reportId ? { reportId: record.reportId } : {}),
      })),
      resolve: () => request(`/reports/${record.id}/resolve`, json('POST', { status: 'resolved', note: reason })),
      dismiss: () => request(`/reports/${record.id}/resolve`, json('POST', { status: 'dismissed', note: reason })),
      hide: () => request('/content/hide', json('POST', { ...record, reason })),
      remove: () => request('/content/remove', json('POST', { ...record, reason })),
      post: () => request('/forum', json('POST', { title, text: reason })),
    };
    const ok = await run(
      async () => {
        try { return await operations[action.kind](); }
        catch (err) { setError(err.message); throw err; }
      },
      action.kind === 'invite' ? 'Moderator access granted.' : 'Action completed.',
    );
    if (ok) close();
  };

  return (
    <Dialog title={titles[action.kind]} close={() => { if (!pending) close(); }}>
      <form onSubmit={submit}>
        <div className="dialog-content">
          {error && <div className="error" role="alert">{error}</div>}
          {action.kind === 'invite' && (
            <>
              <p className="muted">Moderators can review reports, manage forum access, and post as Orange Elixirs. Course publishing and team management stay with the owner.</p>
              <Field label="Google account email" hint="They must have signed in with Google at least once.">
                <input required type="email" value={email} onChange={e => setEmail(e.target.value)}/>
              </Field>
            </>
          )}
          {action.kind === 'revoke' && (
            <p>Remove access for <strong>{action.record.email}</strong>? Their student account will remain available.</p>
          )}
          {action.kind === 'moderate' && (
            <>
              <p><strong>{action.record.displayName || action.record.reportedUsername || action.record.id}</strong>{action.record.email ? <><br/>{action.record.email}</> : null}</p>
              <Field label="Action">
                <select value={type} onChange={e => setType(e.target.value)}>
                  <option value="warn">Send a warning</option>
                  <option value="suspend">Suspend forum participation</option>
                  <option value="restore">Restore forum access</option>
                </select>
              </Field>
              {type === 'suspend' && (
                <Field label="Duration">
                  <select value={days} onChange={e => setDays(e.target.value)}>
                    <option value="1">1 day</option>
                    <option value="7">7 days</option>
                    <option value="30">30 days</option>
                    <option value="indefinite">Until restored manually</option>
                  </select>
                </Field>
              )}
              <p className="hint">This affects forum participation, not purchased course access.</p>
            </>
          )}
          {action.kind === 'post' && (
            <>
              <div className="official-note"><ShieldCheck size={16}/>Orange Elixirs · Official</div>
              <Field label="Post title"><input required maxLength={160} value={title} onChange={e => setTitle(e.target.value)}/></Field>
            </>
          )}
          {!['invite', 'revoke'].includes(action.kind) && (
            <Field label={action.kind === 'post' ? 'Post' : ['resolve', 'dismiss'].includes(action.kind) ? 'Resolution note' : 'Reason'}>
              <textarea required rows={4} maxLength={action.kind === 'post' ? 6000 : 1500} value={reason} onChange={e => setReason(e.target.value)}/>
            </Field>
          )}
        </div>
        <div className="dialog-footer">
          <button className="secondary" type="button" disabled={pending} onClick={close}>Cancel</button>
          <button className="primary" disabled={pending}>{pending ? 'Saving…' : 'Confirm'}<Check size={16}/></button>
        </div>
      </form>
    </Dialog>
  );
}
