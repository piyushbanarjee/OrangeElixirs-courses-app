import React, { useCallback, useEffect, useState } from 'react';
import { ExternalLink, IndianRupee, RefreshCw, ShieldAlert, ShieldCheck, Search } from 'lucide-react';
import { Badge, Loading, Field, json } from '../components/UiPrimitives';
import { dateLabel, rupees } from '../model.mjs';

export default function RevenuePanel({ request, run, pending, owner }) {
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [lookupUid, setLookupUid] = useState('');
  const [billing, setBilling] = useState(null);
  const [billingLoading, setBillingLoading] = useState(false);
  const [grantDays, setGrantDays] = useState('30');
  const [grantReason, setGrantReason] = useState('');
  const [revokeReason, setRevokeReason] = useState('');

  const loadSummary = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await request('/revenue');
      setSummary(res);
    } catch (e) {
      setError(e.message || 'Could not load revenue metrics.');
    } finally {
      setLoading(false);
    }
  }, [request]);

  useEffect(() => { loadSummary(); }, [loadSummary]);

  const loadStudentBilling = async e => {
    if (e) e.preventDefault();
    const target = lookupUid.trim();
    if (!target) return;
    setBillingLoading(true);
    setError('');
    try {
      const res = await request(`/users/${encodeURIComponent(target)}/billing`);
      setBilling(res);
    } catch (err) {
      setBilling(null);
      setError(err.message || 'Could not load student billing history.');
    } finally {
      setBillingLoading(false);
    }
  };

  const handleGrant = async e => {
    e.preventDefault();
    if (!billing?.user?.id || !grantReason.trim()) return;
    const days = Number.parseInt(grantDays, 10);
    const ok = await run(
      () => request(`/users/${encodeURIComponent(billing.user.id)}/access/grant`, json('POST', {
        days,
        reason: grantReason.trim(),
      })),
      'Access granted and audited.',
    );
    if (ok) {
      setGrantReason('');
      await Promise.all([loadSummary(), loadStudentBilling()]);
    }
  };

  const handleRevoke = async e => {
    e.preventDefault();
    if (!billing?.user?.id || !revokeReason.trim()) return;
    const ok = await run(
      () => request(`/users/${encodeURIComponent(billing.user.id)}/access/revoke`, json('POST', {
        reason: revokeReason.trim(),
      })),
      'Access revoked and audited.',
    );
    if (ok) {
      setRevokeReason('');
      await Promise.all([loadSummary(), loadStudentBilling()]);
    }
  };

  return (
    <>
      <div className="page-heading">
        <div>
          <span className="eyebrow">PRODUCTION METRICS · SANDBOX EXCLUDED</span>
          <h1>Revenue & subscriptions.</h1>
          <p>Live production enrollment counts, estimated MRR, and owner-audited billing actions.</p>
        </div>
        <div style={{ display: 'flex', gap: 10 }}>
          <a
            className="secondary"
            href={summary?.revenueCatUrl || 'https://app.revenuecat.com/'}
            target="_blank"
            rel="noreferrer"
          >
            RevenueCat Dashboard <ExternalLink size={15}/>
          </a>
          <button className="icon refresh" aria-label="Refresh metrics" onClick={loadSummary} disabled={loading}>
            <RefreshCw size={17} className={loading ? 'spin' : ''}/>
          </button>
        </div>
      </div>

      {error && <div className="error" role="alert">{error}</div>}

      {loading && !summary ? <Loading/> : summary && (
        <>
          <div className="revenue-stats">
            <section className="stat-card">
              <div className="stat-top"><span>Active</span></div>
              <strong>{summary.counts?.active ?? 0}</strong>
              <p>Active production subscribers</p>
            </section>
            <section className="stat-card">
              <div className="stat-top"><span>Expiring (7d)</span></div>
              <strong>{summary.counts?.expiringSoon ?? 0}</strong>
              <p>Ending within 7 days</p>
            </section>
            <section className="stat-card">
              <div className="stat-top"><span>Lapsed</span></div>
              <strong>{summary.counts?.lapsed ?? 0}</strong>
              <p>Expired production passes</p>
            </section>
            <section className="stat-card">
              <div className="stat-top"><span>Billing issues</span></div>
              <strong>{summary.counts?.billingIssues ?? 0}</strong>
              <p>Payment retries / grace</p>
            </section>
            <section className="stat-card">
              <div className="stat-top"><span>Refunds</span></div>
              <strong>{summary.counts?.refunds ?? 0}</strong>
              <p>Production refunds</p>
            </section>
          </div>

          <section className="panel mrr-card">
            <div>
              <span className="mini-label">ESTIMATED MONTHLY RECURRING REVENUE</span>
              <h2 className="mrr-value">
                <IndianRupee size={24}/>
                {rupees(summary.estimatedMrrPaise ?? 0)}
              </h2>
              <p className="hint">
                Estimated from active auto-renewing production subscriptions (SANDBOX excluded). Use{' '}
                <a href={summary.revenueCatUrl || 'https://app.revenuecat.com/'} target="_blank" rel="noreferrer">
                  RevenueCat
                </a>{' '}
                for official settled revenue, taxes, and store fees.
              </p>
            </div>
          </section>
        </>
      )}

      <section className="panel billing-lookup-panel">
        <div className="section-head">
          <div>
            <span className="mini-label">PER-STUDENT BILLING</span>
            <h2>Lookup purchase history & manage access</h2>
          </div>
        </div>
        <form onSubmit={loadStudentBilling} className="billing-search-form">
          <div className="search" style={{ maxWidth: 420 }}>
            <Search size={17}/>
            <input
              aria-label="Student Account ID"
              placeholder="Enter Firebase UID (Account ID)…"
              value={lookupUid}
              onChange={e => setLookupUid(e.target.value)}
            />
          </div>
          <button type="submit" className="secondary" disabled={billingLoading || !lookupUid.trim()}>
            {billingLoading ? 'Loading…' : 'Load history'}
          </button>
        </form>

        {billing && (
          <div className="billing-detail">
            <div className="billing-user-head">
              <div>
                <strong>Account ID: <code>{billing.user.id}</code></strong>
                {billing.user.email && <p className="hint">{billing.user.email}</p>}
              </div>
              <div className="billing-enroll-badges">
                {(billing.enrollments || []).length === 0 ? (
                  <Badge value="not_enrolled"/>
                ) : (
                  billing.enrollments.map(en => (
                    <span key={en.id} style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
                      <Badge value={en.status || 'unknown'}/>
                      <small>{en.expiresAt ? `until ${dateLabel(en.expiresAt)}` : ''}</small>
                    </span>
                  ))
                )}
              </div>
            </div>

            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Purchased</th>
                    <th>Expires</th>
                    <th>Source</th>
                    <th>Env</th>
                    <th>Amount</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {(billing.purchases || []).length === 0 ? (
                    <tr><td colSpan={6} className="hint">No purchase records for this account.</td></tr>
                  ) : (
                    billing.purchases.map(p => (
                      <tr key={p.id}>
                        <td>{dateLabel(p.purchasedAt)}</td>
                        <td>{dateLabel(p.expiresAt)}</td>
                        <td>{p.source || '—'}</td>
                        <td><Badge value={(p.environment || 'PRODUCTION').toLowerCase()}/></td>
                        <td>{p.pricePaise != null ? rupees(p.pricePaise) : '—'}</td>
                        <td><Badge value={p.status || 'completed'}/></td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {owner && (
              <div className="owner-actions-grid">
                <form onSubmit={handleGrant} className="owner-action-box">
                  <h3><ShieldCheck size={16}/> Grant / extend access (owner only)</h3>
                  <Field label="Days to add (1–3,650)">
                    <input
                      type="number"
                      min={1}
                      max={3650}
                      required
                      value={grantDays}
                      onChange={e => setGrantDays(e.target.value)}
                    />
                  </Field>
                  <Field label="Audit reason (required)">
                    <input
                      required
                      maxLength={300}
                      placeholder="e.g. Support compensation for billing delay"
                      value={grantReason}
                      onChange={e => setGrantReason(e.target.value)}
                    />
                  </Field>
                  <button type="submit" className="primary" disabled={pending || !grantReason.trim()}>
                    Grant / extend
                  </button>
                </form>

                <form onSubmit={handleRevoke} className="owner-action-box danger">
                  <h3><ShieldAlert size={16}/> Revoke access (owner only)</h3>
                  <Field label="Audit reason (required)">
                    <input
                      required
                      maxLength={300}
                      placeholder="e.g. Chargeback or policy violation"
                      value={revokeReason}
                      onChange={e => setRevokeReason(e.target.value)}
                    />
                  </Field>
                  <button type="submit" className="secondary danger-text" disabled={pending || !revokeReason.trim()}>
                    Revoke access
                  </button>
                </form>
              </div>
            )}
          </div>
        )}
      </section>
    </>
  );
}
