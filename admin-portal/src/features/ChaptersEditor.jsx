import React from 'react';
import { ArrowDown, ArrowUp, ChevronRight, FileText, GripVertical, Lock, LoaderCircle, Plus, Trash2 } from 'lucide-react';
import { Field } from '../components/UiPrimitives';

export default function ChaptersEditor({
  modules,
  counts,
  courseTitle,
  chapterBusy,
  uploading,
  dragIndex,
  setDragIndex,
  sessionMediaPdf,
  onAddChapter,
  onReorder,
  onToggleAccess,
  onRemoveChapter,
  onChangeChapterTitle,
  onUploadPdf,
}) {
  return (
    <section className="panel course-settings-panel">
      <div className="section-head lessons-head">
        <div>
          <h3>Chapters ({modules.length})</h3>
          <p className="chapter-summary">
            {counts.free} free · {counts.paid} paid chapters{chapterBusy ? ' · Saving chapter order…' : ''}
          </p>
        </div>
        <button className="secondary" type="button" disabled={Boolean(uploading) || chapterBusy} onClick={onAddChapter}>
          <Plus size={15}/>Add chapter
        </button>
      </div>

      <div className="chapters-split">
        <div className="chapters-list-col">
          {!modules.length && <p className="lesson-empty">Add the first chapter and upload its PDF.</p>}
          {modules.map((m, index) => {
            const isUploadingThis = uploading?.index === index;
            const uploadPct = isUploadingThis ? uploading.progress : null;
            return (
              <section
                className={`lesson-editor ${dragIndex === index ? 'dragging' : ''}`}
                key={m.id}
                draggable={!uploading && !chapterBusy}
                onDragStart={() => setDragIndex(index)}
                onDragOver={e => e.preventDefault()}
                onDrop={() => {
                  const from = dragIndex;
                  setDragIndex(null);
                  if (from !== null) onReorder(from, index);
                }}
                onDragEnd={() => setDragIndex(null)}
              >
                <div className="lesson-heading">
                  <GripVertical size={15} className="drag-handle-icon"/>
                  <span className="lesson-number">{String(index + 1).padStart(2, '0')}</span>
                  <strong>Chapter {index + 1}</strong>
                  <div className="access-segmented" role="group" aria-label={`Access for chapter ${index + 1}`}>
                    <button
                      type="button"
                      className={m.isFree ? 'active free' : ''}
                      aria-pressed={Boolean(m.isFree)}
                      disabled={Boolean(uploading) || chapterBusy}
                      onClick={() => { if (!m.isFree) onToggleAccess(index); }}
                    >
                      Free
                    </button>
                    <button
                      type="button"
                      className={!m.isFree ? 'active paid' : ''}
                      aria-pressed={!m.isFree}
                      disabled={Boolean(uploading) || chapterBusy}
                      onClick={() => { if (m.isFree) onToggleAccess(index); }}
                    >
                      Paid
                    </button>
                  </div>
                  <div className="lesson-actions">
                    <button
                      className="icon"
                      type="button"
                      aria-label={`Move chapter ${index + 1} up`}
                      disabled={index === 0 || Boolean(uploading) || chapterBusy}
                      onClick={() => onReorder(index, index - 1)}
                    >
                      <ArrowUp size={16}/>
                    </button>
                    <button
                      className="icon"
                      type="button"
                      aria-label={`Move chapter ${index + 1} down`}
                      disabled={index === modules.length - 1 || Boolean(uploading) || chapterBusy}
                      onClick={() => onReorder(index, index + 1)}
                    >
                      <ArrowDown size={16}/>
                    </button>
                    <button
                      className="icon danger-text"
                      type="button"
                      aria-label={`Remove chapter ${index + 1}`}
                      disabled={Boolean(uploading) || chapterBusy}
                      onClick={() => onRemoveChapter(index)}
                    >
                      <Trash2 size={16}/>
                    </button>
                  </div>
                </div>
                <div className="form-grid">
                  <Field label="Chapter title">
                    <input
                      required
                      maxLength={160}
                      value={m.title}
                      onChange={e => onChangeChapterTitle(index, e.target.value)}
                    />
                  </Field>
                </div>
                <div className="upload-row">
                  <label className={`upload-button ${!sessionMediaPdf || Boolean(uploading) ? 'disabled' : ''}`}>
                    <FileText size={16}/>
                    {m.pdfUrl ? 'Replace PDF' : 'Upload PDF'}
                    <input
                      type="file"
                      accept="application/pdf"
                      disabled={!sessionMediaPdf || Boolean(uploading)}
                      onChange={e => onUploadPdf(index, e.target.files?.[0])}
                    />
                  </label>
                  <span className={`upload-status ${isUploadingThis ? 'active' : m.pdfUrl ? 'ready' : ''}`}>
                    {isUploadingThis
                      ? `Uploading (${uploadPct ?? 0}%)`
                      : m.pdfUrl
                        ? 'PDF ready'
                        : 'No PDF uploaded'}
                  </span>
                </div>
                {isUploadingThis && (
                  <div className="upload-progress">
                    <LoaderCircle size={15} className="spin"/>
                    Uploading PDF ({uploadPct ?? 0}%) · Keep this window open.
                  </div>
                )}
              </section>
            );
          })}
        </div>

        <aside className="syllabus-preview" aria-label="Mobile syllabus preview">
          <div className="syllabus-preview-head">
            <span className="mini-label">MOBILE SYLLABUS PREVIEW</span>
            <strong>{courseTitle || 'Course syllabus'}</strong>
            <small>{modules.length} chapters · {counts.free} free</small>
          </div>
          {!modules.length ? (
            <p className="muted" style={{ fontSize: 12 }}>Chapters will preview here in mobile display order.</p>
          ) : (
            <div className="syllabus-preview-list">
              {modules.map((m, idx) => (
                <div className="syllabus-preview-row" key={m.id}>
                  <span className="syllabus-num">{idx + 1}</span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="syllabus-title">{m.title || `Chapter ${idx + 1}`}</div>
                    <span className={`badge ${m.isFree ? 'free' : 'paid'}`}>{m.isFree ? 'Free' : 'Paid'}</span>
                  </div>
                  {m.isFree ? <ChevronRight size={15}/> : <Lock size={14}/>}
                </div>
              ))}
            </div>
          )}
        </aside>
      </div>
    </section>
  );
}
