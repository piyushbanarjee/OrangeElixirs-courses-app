import React, { useCallback, useEffect, useState } from 'react';
import { Clock, LifeBuoy, Lock, RefreshCw, Search, Send } from 'lucide-react';
import { Badge, Empty, Loading, json } from '../components/UiPrimitives';

const STATUSES = ['all', 'open', 'awaiting_user', 'resolved'];
const CATEGORIES = ['all', 'billing', 'access', 'content', 'account', 'grievance', 'other'];

function formatDueTimer(ticket) {
  if (ticket.status === 'resolved') return { label: 'Resolved', overdue: false };
  const dueMs = ticket.dueAt ? Date.parse(ticket.dueAt) : NaN;
  if (!Number.isFinite(dueMs)) return { label: 'No SLA', overdue: false };
  const diffMs = dueMs - Date.now();
  const absHours = Math.ceil(Math.abs(diffMs) / 3600000);
  if (diffMs < 0) return { label: `Overdue ${absHours}h`, overdue: true };
  if (absHours <= 24) return { label: `Due in ${Math.max(1, absHours)}h`, overdue: false };
  const days = Math.ceil(absHours / 24);
  return { label: `Due in ${days}d`, overdue: false };
}

export default function SupportPanel({ request, run, pending, owner }) {
  const [statusFilter, setStatusFilter] = useState('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selectedId, setSelectedId] = useState(null);
  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [replyText, setReplyText] = useState('');
  const [replyStatus, setReplyStatus] = useState('awaiting_user');
  const [noteText, setNoteText] = useState('');
  const [retentionDays, setRetentionDays] = useState('90');

  const loadList = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams();
      if (statusFilter !== 'all') params.set('status', statusFilter);
      if (categoryFilter !== 'all') params.set('category', categoryFilter);
      if (search.trim()) params.set('q', search.trim());
      const qs = params.toString();
      const res = await request(`/support/tickets${qs ? `?${qs}` : ''}`);
      setItems(res.items || []);
      if (res.settings?.retentionDays) setRetentionDays(String(res.settings.retentionDays));
    } catch (e) {
      setError(e.message || 'Could not load support tickets.');
    } finally {
      setLoading(false);
    }
  }, [request, statusFilter, categoryFilter, search]);

  const loadDetail = useCallback(async ticketId => {
    if (!ticketId) { setDetail(null); return; }
    setDetailLoading(true);
    try {
      const res = await request(`/support/tickets/${encodeURIComponent(ticketId)}`);
      setDetail(res);
    } catch (e) {
      setError(e.message || 'Could not open ticket.');
    } finally {
      setDetailLoading(false);
    }
  }, [request]);

  useEffect(() => { loadList(); }, [loadList]);
  useEffect(() => { loadDetail(selectedId); }, [selectedId, loadDetail]);

  const submitReply = async e => {
    e.preventDefault();
    if (!selectedId || !replyText.trim()) return;
    const ok = await run(
      () => request(`/support/tickets/${encodeURIComponent(selectedId)}/reply`, json('POST', { body: replyText.trim(), status: replyStatus })),
      'Reply sent.',
    );
    if (ok) {
      setReplyText('');
      await Promise.all([loadList(), loadDetail(selectedId)]);
    }
  };

  const changeStatus = async nextStatus => {
    if (!selectedId) return;
    const ok = await run(
      () => request(`/support/tickets/${encodeURIComponent(selectedId)}/status`, json('PUT', { status: nextStatus })),
      'Status updated.',
    );
    if (ok) await Promise.all([loadList(), loadDetail(selectedId)]);
  };

  const submitNote = async e => {
    e.preventDefault();
    if (!selectedId || !noteText.trim()) return;
    const ok = await run(
      () => request(`/support/tickets/${encodeURIComponent(selectedId)}/notes`, json('POST', { body: noteText.trim() })),
      'Internal note saved.',
    );
    if (ok) {
      setNoteText('');
      await loadDetail(selectedId);
    }
  };

  const saveRetention = async e => {
    e.preventDefault();
    const parsed = Number.parseInt(retentionDays, 10);
    await run(
      () => request('/support/settings', json('PUT', { retentionDays: parsed })),
      'Retention policy updated.',
    );
  };

  return (
    <>
      <div className="page-heading">
        <div>
          <span className="eyebrow">SUPPORT & GRIEVANCES</span>
          <h1>Take care of every learner.</h1>
          <p>Respond to signed-in and guest requests, track response SLAs, and keep internal notes private.</p>
        </div>
      </div>

      <div className="toolbar support-toolbar">
        <div className="filters" role="group" aria-label="Filter by status">
          {STATUSES.map(status => (
            <button
              key={status}
              className={statusFilter === status ? 'selected' : ''}
              onClick={() => setStatusFilter(status)}
            >
              {status.replace('_', ' ')}
            </button>
          ))}
        </div>
        <select
          aria-label="Filter by category"
          className="support-select"
          value={categoryFilter}
          onChange={e => setCategoryFilter(e.target.value)}
        >
          {CATEGORIES.map(cat => (
            <option key={cat} value={cat}>{cat === 'all' ? 'All categories' : cat}</option>
          ))}
        </select>
        <div className="search">
          <Search size={17}/>
          <input
            aria-label="Search tickets"
            placeholder="Ticket #, subject, email…"
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
        </div>
        <button className="icon refresh" aria-label="Refresh" onClick={loadList} disabled={loading}>
          <RefreshCw size={17} className={loading ? 'spin' : ''}/>
        </button>
      </div>

      {error && <div className="error" role="alert">{error}</div>}

      <div className="support-layout">
        <section className="panel support-inbox">
          {loading && !items.length ? (
            <Loading/>
          ) : !items.length ? (
            <Empty icon={LifeBuoy} title="No requests yet" text="New support and grievance tickets will appear here."/>
          ) : (
            items.map(ticket => {
              const due = formatDueTimer(ticket);
              return (
                <button
                  key={ticket.id}
                  className={`support-row ${selectedId === ticket.id ? 'selected' : ''}`}
                  onClick={() => setSelectedId(ticket.id)}
                >
                  <div className="row-title">
                    <small className="mono">{ticket.ticketNumber}</small>
                    <Badge value={ticket.status}/>
                  </div>
                  <h3>{ticket.subject}</h3>
                  <div className="support-meta">
                    <span className="badge">{ticket.category}</span>
                    {ticket.isGuest && <span className="badge draft">guest</span>}
                    <span className={`due-chip ${due.overdue ? 'overdue' : ''}`}>
                      <Clock size={12}/>{due.label}
                    </span>
                  </div>
                </button>
              );
            })
          )}
        </section>

        <section className="panel support-detail">
          {!selectedId ? (
            <Empty icon={LifeBuoy} title="Select a ticket" text="Choose a request from the inbox to read messages and reply."/>
          ) : detailLoading || !detail ? (
            <Loading/>
          ) : (
            <div className="support-detail-body">
              <div className="support-detail-head">
                <div>
                  <small className="mono">{detail.ticket.ticketNumber} · {detail.ticket.category}</small>
                  <h2>{detail.ticket.subject}</h2>
                  <p className="hint">
                    {detail.ticket.isGuest ? 'Guest' : `User: ${detail.ticket.uid}`}
                    {detail.ticket.contact ? ` · ${detail.ticket.contact}` : ''}
                  </p>
                </div>
                <select
                  aria-label="Ticket status"
                  className="support-select"
                  value={detail.ticket.status}
                  disabled={pending}
                  onChange={e => changeStatus(e.target.value)}
                >
                  <option value="open">Open</option>
                  <option value="awaiting_user">Awaiting user</option>
                  <option value="resolved">Resolved</option>
                </select>
              </div>

              <div className="thread">
                {(detail.messages || []).map(msg => (
                  <div key={msg.id} className={`thread-comment ${msg.sender === 'staff' ? 'official-comment' : ''}`}>
                    <strong>{msg.sender === 'staff' ? 'Support team' : 'Learner'}</strong>
                    <small style={{ marginLeft: 10 }}>{msg.createdAt ? new Date(msg.createdAt).toLocaleString() : ''}</small>
                    <p className="preserve">{msg.body}</p>
                  </div>
                ))}
              </div>

              <form onSubmit={submitReply} className="support-form">
                <label className="field">
                  <span>Reply to learner</span>
                  <textarea
                    rows={4}
                    maxLength={4000}
                    placeholder="Write a clear plain-text reply…"
                    value={replyText}
                    onChange={e => setReplyText(e.target.value)}
                    required
                  />
                </label>
                <div className="support-form-actions">
                  <select
                    aria-label="Status after reply"
                    className="support-select"
                    value={replyStatus}
                    onChange={e => setReplyStatus(e.target.value)}
                  >
                    <option value="awaiting_user">Set status: awaiting user</option>
                    <option value="open">Keep status: open</option>
                    <option value="resolved">Set status: resolved</option>
                  </select>
                  <button type="submit" className="primary" disabled={pending || !replyText.trim()}>
                    <Send size={15}/>Send reply
                  </button>
                </div>
              </form>

              <div className="internal-notes-box">
                <div className="internal-notes-head">
                  <Lock size={15}/>
                  <strong>Internal notes (staff only — never shown to users)</strong>
                </div>
                {(detail.notes || []).length === 0 ? (
                  <p className="hint">No internal notes yet.</p>
                ) : (
                  (detail.notes || []).map(note => (
                    <div key={note.id} className="internal-note-item">
                      <small>{note.actorEmail || 'Staff'} · {note.createdAt ? new Date(note.createdAt).toLocaleString() : ''}</small>
                      <p className="preserve">{note.body}</p>
                    </div>
                  ))
                )}
                <form onSubmit={submitNote} className="support-form">
                  <textarea
                    rows={2}
                    maxLength={2000}
                    placeholder="Add a private staff note…"
                    value={noteText}
                    onChange={e => setNoteText(e.target.value)}
                    required
                  />
                  <button type="submit" className="secondary" disabled={pending || !noteText.trim()}>
                    Add internal note
                  </button>
                </form>
              </div>
            </div>
          )}
        </section>
      </div>

      {owner && (
        <section className="panel support-retention">
          <div>
            <h3>Resolved ticket retention</h3>
            <p className="hint">Resolved tickets older than this many days are auto-deleted by the daily cleanup job (7–3,650 days).</p>
          </div>
          <form onSubmit={saveRetention} className="retention-form">
            <input
              type="number"
              min={7}
              max={3650}
              aria-label="Retention days"
              value={retentionDays}
              onChange={e => setRetentionDays(e.target.value)}
              required
            />
            <button type="submit" className="secondary" disabled={pending}>Save retention</button>
          </form>
        </section>
      )}
    </>
  );
}
