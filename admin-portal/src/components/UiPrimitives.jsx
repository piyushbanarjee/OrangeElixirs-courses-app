import React, { useEffect, useRef, useState } from 'react';
import { Check, LoaderCircle, X } from 'lucide-react';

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

export function ActionDialog({ action, close, request, run, pending }) {
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');

  const titles = {
    invite: 'Add a workspace admin',
    revoke: 'Remove admin access',
  };

  const submit = async e => {
    e.preventDefault();
    const record = action.record;
    const operations = {
      invite: () => request('/staff', json('POST', { email })),
      revoke: () => request(`/staff/${record.id}`, json('DELETE', {})),
    };
    const ok = await run(
      async () => {
        try { return await operations[action.kind](); }
        catch (err) { setError(err.message); throw err; }
      },
      action.kind === 'invite' ? 'Admin access granted.' : 'Action completed.',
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
              <p className="muted">Admins can view the student directory and workspace overview. Course publishing and team management stay with the owner.</p>
              <Field label="Google account email" hint="They must have signed in with Google at least once.">
                <input required type="email" value={email} onChange={e => setEmail(e.target.value)}/>
              </Field>
            </>
          )}
          {action.kind === 'revoke' && (
            <p>Remove access for <strong>{action.record.email}</strong>? Their student account will remain available.</p>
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
