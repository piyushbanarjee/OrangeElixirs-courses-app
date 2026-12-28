import React, { useCallback, useEffect, useState } from 'react';
import { Eye, FileText, Megaphone, ScrollText } from 'lucide-react';
import { Badge, Field, Loading, json } from '../components/UiPrimitives';
import { dateLabel } from '../model.mjs';

const TABS = [
  ['app-content', 'App content', FileText],
  ['announcements', 'Announcements', Megaphone],
  ['legal-docs', 'Legal documents', ScrollText],
];

const SECTION_LABELS = {
  home: 'Hero (title & text)',
  about: 'Learn bullets',
  educator: 'Educator',
  faq: 'FAQ',
  contact: 'Contact',
  banner: 'Home banner',
  config: 'Pricing & config',
};

const LEGAL_LABELS = {
  terms: 'Terms',
  privacy: 'Privacy',
  disclaimer: 'Disclaimer',
  refund: 'Refund',
};

export default function ContentPanel({ request, run, pending }) {
  const [tab, setTab] = useState('app-content');
  const [contentItems, setContentItems] = useState([]);
  const [announcements, setAnnouncements] = useState([]);
  const [legalItems, setLegalItems] = useState([]);
  const [selectedKey, setSelectedKey] = useState('home');
  const [selectedLegal, setSelectedLegal] = useState('terms');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [changeSummary, setChangeSummary] = useState('');
  const [material, setMaterial] = useState(false);
  const [effectiveAt, setEffectiveAt] = useState('');
  const [editingAnnouncement, setEditingAnnouncement] = useState(null);
  const [preview, setPreview] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [c, a, l] = await Promise.all([
        request('/app-content'),
        request('/announcements'),
        request('/legal-docs'),
      ]);
      setContentItems(c.items || []);
      setAnnouncements(a.items || []);
      setLegalItems(l.items || []);
    } catch (e) {
      setError(e.message || 'Could not load content.');
    } finally {
      setLoading(false);
    }
  }, [request]);

  useEffect(() => { loadAll(); }, [loadAll]);

  useEffect(() => {
    setPreview(false);
    if (tab === 'app-content') {
      const item = contentItems.find(i => i.id === selectedKey);
      setTitle(item?.draftTitle ?? '');
      setBody(item?.draftBody ?? '');
    } else if (tab === 'legal-docs') {
      const item = legalItems.find(i => i.type === selectedLegal);
      setTitle(item?.draftTitle ?? '');
      setBody(item?.draftBody ?? '');
      setChangeSummary('');
      setMaterial(false);
      setEffectiveAt('');
    } else {
      setTitle(editingAnnouncement?.title ?? '');
      setBody(editingAnnouncement?.body ?? '');
    }
  }, [tab, selectedKey, selectedLegal, editingAnnouncement, contentItems, legalItems]);

  const currentContent = contentItems.find(i => i.id === selectedKey) || { id: selectedKey, revision: 0, status: 'draft' };
  const currentLegal = legalItems.find(i => i.type === selectedLegal) || { type: selectedLegal, revision: 0, latestVersion: 0, versions: [] };

  const saveContent = async mode => {
    const ok = await run(
      () => request(`/app-content/${selectedKey}`, json('PUT', {
        title,
        body,
        mode,
        expectedRevision: currentContent.revision || 0,
      })),
      mode === 'publish' ? 'Content published.' : 'Draft saved.',
    );
    if (ok) await loadAll();
  };

  const saveAnnouncement = async mode => {
    const ok = await run(
      () => editingAnnouncement
        ? request(`/announcements/${editingAnnouncement.id}`, json('PUT', {
            title,
            body,
            mode,
            expectedRevision: editingAnnouncement.revision || 0,
          }))
        : request('/announcements', json('POST', { title, body, mode })),
      mode === 'publish' ? 'Announcement published.' : 'Announcement draft saved.',
    );
    if (ok) {
      setEditingAnnouncement(null);
      await loadAll();
    }
  };

  const saveLegalDraft = async () => {
    const ok = await run(
      () => request(`/legal-docs/${selectedLegal}/draft`, json('PUT', {
        title,
        body,
        expectedRevision: currentLegal.revision || 0,
      })),
      'Legal draft saved.',
    );
    if (ok) await loadAll();
  };

  const publishLegal = async () => {
    const ok = await run(
      () => request(`/legal-docs/${selectedLegal}/publish`, json('POST', {
        title,
        body,
        changeSummary,
        material,
        ...(effectiveAt ? { effectiveAt } : {}),
        expectedRevision: currentLegal.revision || 0,
      })),
      'New immutable legal version published and announced.',
    );
    if (ok) await loadAll();
  };

  return (
    <>
      <div className="page-heading">
        <div>
          <span className="eyebrow">OWNER CONTENT & POLICIES</span>
          <h1>App content & announcements.</h1>
          <p>Plain text only. Draft, preview, and publish updates with full version history.</p>
        </div>
      </div>

      <div className="filters" style={{ marginBottom: 16 }}>
        {TABS.map(([id, label, Icon]) => (
          <button key={id} className={tab === id ? 'selected' : ''} onClick={() => setTab(id)}>
            <Icon size={15}/> {label}
          </button>
        ))}
      </div>

      {error && <div className="error" role="alert">{error} <button onClick={loadAll}>Retry</button></div>}
      {loading ? <Loading/> : (
        <section className="panel" style={{ padding: 24, display: 'grid', gap: 16 }}>
          {tab === 'app-content' && (
            <div className="filters">
              {Object.entries(SECTION_LABELS).map(([key, label]) => (
                <button key={key} className={selectedKey === key ? 'selected' : ''} onClick={() => setSelectedKey(key)}>
                  {label}
                </button>
              ))}
            </div>
          )}

          {tab === 'legal-docs' && (
            <div className="filters">
              {Object.entries(LEGAL_LABELS).map(([type, label]) => (
                <button key={type} className={selectedLegal === type ? 'selected' : ''} onClick={() => setSelectedLegal(type)}>
                  {label}
                </button>
              ))}
            </div>
          )}

          <div className="section-head" style={{ marginBottom: 0 }}>
            <div>
              <h2>
                {tab === 'app-content' && `${SECTION_LABELS[selectedKey]} section`}
                {tab === 'announcements' && (editingAnnouncement ? 'Edit announcement' : 'New announcement')}
                {tab === 'legal-docs' && `${LEGAL_LABELS[selectedLegal]} document (v${currentLegal.latestVersion || 0})`}
              </h2>
              <small className="muted">
                {tab === 'app-content' && `Revision ${currentContent.revision || 0}`}
                {tab === 'legal-docs' && 'Published versions are immutable. Publishing auto-creates an announcement.'}
                {tab === 'announcements' && 'Plain text, max 2,000 characters.'}
              </small>
            </div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              {tab === 'app-content' && <Badge value={currentContent.status}/>}
              <button className="secondary" type="button" onClick={() => setPreview(p => !p)}>
                <Eye size={15}/> {preview ? 'Edit' : 'Preview'}
              </button>
            </div>
          </div>

          {preview ? (
            <div style={{ border: '1px solid var(--line)', borderRadius: 12, padding: 18, background: '#fafaf8' }}>
              <h3 style={{ marginBottom: 8 }}>{title || '(No title)'}</h3>
              <p className="preserve">{body || '(No text)'}</p>
            </div>
          ) : (
            <>
              <Field label="Title">
                <input
                  maxLength={160}
                  value={title}
                  placeholder={tab === 'legal-docs' ? 'Enter document title' : 'Enter title'}
                  onChange={e => setTitle(e.target.value)}
                />
              </Field>
              <Field label="Plain text body" hint="HTML tags (< or >) are rejected.">
                <textarea
                  rows={tab === 'legal-docs' ? 10 : 6}
                  maxLength={tab === 'announcements' ? 2000 : tab === 'legal-docs' ? 20000 : 10000}
                  value={body}
                  placeholder={tab === 'legal-docs' ? 'Paste your lawyer-approved plain text here.' : 'Write plain text content…'}
                  onChange={e => setBody(e.target.value)}
                />
              </Field>
              {tab === 'legal-docs' && (
                <>
                  <Field label="Change summary" hint="Plain text, max 500 characters.">
                    <input maxLength={500} value={changeSummary} placeholder="Briefly describe what changed" onChange={e => setChangeSummary(e.target.value)}/>
                  </Field>
                  <Field label="Effective date (optional)">
                    <input type="date" value={effectiveAt} onChange={e => setEffectiveAt(e.target.value)}/>
                  </Field>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer', minHeight: 44 }}>
                    <input type="checkbox" style={{ width: 'auto' }} checked={material} onChange={e => setMaterial(e.target.checked)}/>
                    <span>Mark as a material change (requires renewed consent)</span>
                  </label>
                </>
              )}
            </>
          )}

          <div className="gentle-note" style={{ marginTop: 0 }}>
            <p><strong>Reminder:</strong> If data collection changed, update the Play Data Safety form and Apple Privacy labels.</p>
          </div>

          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            {tab === 'app-content' && (
              <>
                <button className="secondary" disabled={pending} onClick={() => saveContent('draft')}>Save draft</button>
                <button className="primary" disabled={pending} onClick={() => saveContent('publish')}>Publish</button>
              </>
            )}
            {tab === 'announcements' && (
              <>
                <button className="secondary" disabled={pending} onClick={() => saveAnnouncement('draft')}>Save draft</button>
                <button className="primary" disabled={pending} onClick={() => saveAnnouncement('publish')}>Publish</button>
                {editingAnnouncement && (
                  <button className="text-button" onClick={() => setEditingAnnouncement(null)}>Cancel edit</button>
                )}
              </>
            )}
            {tab === 'legal-docs' && (
              <>
                <button className="secondary" disabled={pending} onClick={saveLegalDraft}>Save draft</button>
                <button className="primary" disabled={pending} onClick={publishLegal}>
                  Publish v{(currentLegal.latestVersion || 0) + 1}
                </button>
              </>
            )}
          </div>

          {tab === 'announcements' && announcements.length > 0 && (
            <div style={{ borderTop: '1px solid var(--line)', paddingTop: 16, display: 'grid', gap: 10 }}>
              <h3>Existing announcements</h3>
              {announcements.map(item => (
                <div className="course-strip" key={item.id}>
                  <div style={{ flex: 1 }}>
                    <h3>{item.title}</h3>
                    <p>{dateLabel(item.updatedAt)}</p>
                  </div>
                  <Badge value={item.status}/>
                  <button className="text-button" onClick={() => setEditingAnnouncement(item)}>Edit</button>
                </div>
              ))}
            </div>
          )}

          {tab === 'legal-docs' && currentLegal.versions?.length > 0 && (
            <div style={{ borderTop: '1px solid var(--line)', paddingTop: 16, display: 'grid', gap: 10 }}>
              <h3>Immutable published versions</h3>
              {currentLegal.versions.map(ver => (
                <div className="course-strip" key={ver.id}>
                  <div style={{ flex: 1 }}>
                    <h3>v{ver.version} · {ver.title}</h3>
                    <p>{dateLabel(ver.publishedAt)}</p>
                  </div>
                  <Badge value="published"/>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </>
  );
}
