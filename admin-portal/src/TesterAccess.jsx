import React, { useEffect, useState } from 'react';
import { Badge } from './components/UiPrimitives';
import { dateLabel } from './model.mjs';

export default function TesterAccess({ request }) {
  const [entries, setEntries] = useState([]);
  const [audit, setAudit] = useState([]);
  const [showAudit, setShowAudit] = useState(true);
  const [cursor, setCursor] = useState(null);
  const [email, setEmail] = useState('');
  const [days, setDays] = useState('30');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let active = true;
    request('/tester-grants?includeAudit=1').then(result => {
      if (active) {
        setEntries(result.items || []);
        setAudit(result.audit || []);
        setCursor(result.next || null);
      }
    }).catch(error => { if (active) setMessage(error.message); });
    return () => { active = false; };
  }, [request, version]);

  async function run(work, success) {
    setBusy(true);
    setMessage('');
    try { await work(); setMessage(success); setVersion(value => value + 1); }
    catch (error) { setMessage(error.message); }
    finally { setBusy(false); }
  }

  return (
    <section className="panel course-settings-panel">
      <h2>Tester access</h2>
      <p>Enter the email the tester will use to sign in. Share the test build separately. This gives them course access without checkout.</p>
      <form onSubmit={event => {
        event.preventDefault();
        run(async () => {
          await request('/tester-grants', { method: 'POST', body: JSON.stringify({ email, accessDays: Number(days) }) });
          setEmail('');
        }, 'Tester access saved. Share the test build with the invited email address.');
      }}>
        <div className="form-grid">
          <label className="field"><span>Tester email</span><input type="email" value={email} onChange={e => setEmail(e.target.value)} required/></label>
          <label className="field"><span>Access days</span><input type="number" value={days} min="1" max="365" required onChange={e => setDays(e.target.value)}/></label>
        </div>
        <button className="primary" type="submit" disabled={busy}>Invite tester</button>
      </form>
      {message && <p role="status">{message}</p>}
      {entries.map(entry => {
        const status = entry.revokedAtMs ? 'Revoked' : entry.expiresAtMs <= Date.now() ? 'Expired' : 'Active';
        const statusKey = status.toLowerCase();
        return (
          <div className="course-strip" key={entry.id}>
            <div style={{ minWidth: 0, overflowWrap: 'anywhere', flex: 1 }}>
              <strong>{entry.email}</strong>
              <p>
                {status} · Ends {new Date(entry.expiresAtMs).toLocaleDateString()}
                {entry.grantedByEmail ? ` · Granted by ${entry.grantedByEmail}` : ''}
                {entry.revokedByEmail ? ` · Revoked by ${entry.revokedByEmail}` : ''}
              </p>
            </div>
            <Badge value={statusKey}/>
            {status === 'Active' && (
              <button
                className="secondary"
                type="button"
                disabled={busy}
                onClick={() => run(() => request('/tester-grants/' + entry.id, { method: 'DELETE' }), 'Tester access revoked.')}
              >
                Revoke
              </button>
            )}
          </div>
        );
      })}
      {cursor && (
        <button
          className="secondary"
          type="button"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              const result = await request('/tester-grants?cursor=' + encodeURIComponent(cursor));
              setEntries(old => [...old, ...result.items]);
              setCursor(result.next);
            } catch (error) { setMessage(error.message); }
            finally { setBusy(false); }
          }}
        >Load more</button>
      )}

      <div className="grant-audit-box">
        <div className="section-head" style={{ padding: '12px 0' }}>
          <div>
            <span className="mini-label">GRANT & REVOCATION AUDIT</span>
            <h3>Recent tester & reviewer grant activity</h3>
          </div>
          <button type="button" className="text-button" onClick={() => setShowAudit(v => !v)}>
            {showAudit ? 'Hide audit' : 'Show audit'}
          </button>
        </div>
        {showAudit && (
          audit.length === 0 ? (
            <p className="muted" style={{ fontSize: 12 }}>No grant or revocation audit events recorded yet.</p>
          ) : (
            <div className="grant-audit-list">
              {audit.map(item => (
                <div className="grant-audit-row" key={item.id}>
                  <strong>{item.action === 'tester.revoke' ? 'Revoked tester grant' : 'Invited tester'}</strong>
                  <span className="mono">{item.target}</span>
                  <span>{item.actorEmail || item.actorUid}</span>
                  <span>{dateLabel(item.createdAt)}</span>
                </div>
              ))}
            </div>
          )
        )}
      </div>
    </section>
  );
}
