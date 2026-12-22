import React, { useState } from 'react';
import { BookOpen, Check, History, Settings2 } from 'lucide-react';
import { Badge, Field, Stat, json } from '../components/UiPrimitives';
import { chapterCounts, normalizeChapters, rupees, toPaise } from '../model.mjs';
import ChaptersEditor from './ChaptersEditor';
import TesterAccess from '../TesterAccess';

export default function CoursesPanel({ course, request, run, pending, session, owner }) {
  const initialModules = normalizeChapters(course.modules);
  const [form, setForm] = useState({ ...structuredClone(course), modules: initialModules });
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(course.revision || 0);
  const [savedIds, setSavedIds] = useState(() => new Set(initialModules.map(m => m.id)));
  const [price, setPrice] = useState(course.plannedPricePaise == null ? '' : String(course.plannedPricePaise / 100));
  const [uploading, setUploading] = useState(null);
  const [chapterBusy, setChapterBusy] = useState(false);
  const [dragIndex, setDragIndex] = useState(null);

  const counts = chapterCounts(form.modules);
  const change = (key, value) => setForm(old => ({ ...old, [key]: value }));
  const lesson = (index, key, value) => setForm(old => ({ ...old, modules: old.modules.map((m, i) => i === index ? { ...m, [key]: value } : m) }));

  const reorderTo = async (fromIndex, toIndex) => {
    if (fromIndex === toIndex || toIndex < 0 || toIndex >= form.modules.length || chapterBusy) return;
    const prevModules = form.modules;
    const nextModules = [...prevModules];
    const [moved] = nextModules.splice(fromIndex, 1);
    nextModules.splice(toIndex, 0, moved);
    const reindexed = nextModules.map((m, idx) => ({ ...m, order: idx }));
    setForm(old => ({ ...old, modules: reindexed }));
    const allSaved = Boolean(course.id) && reindexed.every(m => savedIds.has(m.id));
    if (!allSaved) return;
    setError('');
    setChapterBusy(true);
    try {
      const res = await request(`/courses/${course.id}/chapters/reorder`, json('PUT', {
        chapterIds: reindexed.map(m => m.id),
        expectedRevision: revision,
      }));
      if (Number.isInteger(res?.revision)) setRevision(res.revision);
      if (Array.isArray(res?.modules)) {
        const byId = new Map(normalizeChapters(res.modules).map(m => [m.id, m]));
        setForm(old => ({
          ...old,
          modules: normalizeChapters(old.modules.map(m => {
            const synced = byId.get(m.id);
            return synced ? { ...m, order: synced.order, isFree: synced.isFree } : m;
          })),
        }));
      }
    } catch (e) {
      setForm(old => ({ ...old, modules: prevModules }));
      setError(e.message || 'Could not reorder chapters. Changes were reverted.');
    } finally {
      setChapterBusy(false);
    }
  };

  const toggleChapterAccess = async index => {
    if (chapterBusy) return;
    const prevModules = form.modules;
    const target = prevModules[index];
    const nextIsFree = !target.isFree;
    setForm(old => ({
      ...old,
      modules: old.modules.map((m, i) => (i === index ? { ...m, isFree: nextIsFree } : m)),
    }));
    if (!course.id || !savedIds.has(target.id)) return;
    setError('');
    setChapterBusy(true);
    try {
      const res = await request(`/courses/${course.id}/chapters/${target.id}/access`, json('PUT', {
        isFree: nextIsFree,
        expectedRevision: revision,
      }));
      if (Number.isInteger(res?.revision)) setRevision(res.revision);
      if (Array.isArray(res?.modules)) {
        const byId = new Map(normalizeChapters(res.modules).map(m => [m.id, m]));
        setForm(old => ({
          ...old,
          modules: normalizeChapters(old.modules.map(m => {
            const synced = byId.get(m.id);
            return synced ? { ...m, order: synced.order, isFree: synced.isFree } : m;
          })),
        }));
      }
    } catch (e) {
      setForm(old => ({ ...old, modules: prevModules }));
      setError(e.message || 'Could not update chapter access. Changes were reverted.');
    } finally {
      setChapterBusy(false);
    }
  };

  const upload = async (index, file) => {
    if (!file) return;
    setError('');
    setUploading({ index, progress: 10 });
    try {
      if (file.size > 10 * 1024 * 1024) throw new Error('Choose a PDF smaller than 10 MB.');
      const base64 = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onprogress = evt => {
          if (evt.lengthComputable && evt.total > 0) {
            setUploading({ index, progress: Math.min(75, Math.round((evt.loaded / evt.total) * 75)) });
          }
        };
        reader.onload = () => resolve(reader.result.split(',')[1]);
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
      setUploading({ index, progress: 85 });
      const result = await request('/media/pdf', json('POST', { base64 }));
      lesson(index, 'pdfUrl', result.pdfUrl);
    } catch (e) {
      setError(e.message || 'Upload failed. Please retry.');
    } finally {
      setUploading(null);
    }
  };

  const save = async e => {
    e.preventDefault();
    setError('');
    try {
      const ordered = form.modules.map((m, idx) => ({ ...m, isFree: Boolean(m.isFree), order: idx }));
      const data = {
        ...form,
        modules: ordered,
        accessDays: Number(form.accessDays ?? 30),
        plannedPricePaise: price.trim() ? toPaise(price.trim()) : null,
        expectedRevision: revision,
      };
      const ok = await run(
        () => request(course.id ? `/courses/${course.id}` : '/courses', json(course.id ? 'PUT' : 'POST', data))
          .catch(err => { setError(err.message); throw err; }),
        'Course saved. Existing purchase terms are unchanged.',
      );
      if (ok) setSavedIds(new Set(ordered.map(m => m.id)));
    } catch (e) {
      setError(e.message);
    }
  };

  return (
    <>
      <div className="single-course">
        <div className="page-heading">
          <div>
            <h1>{course.title || 'Course setup'}</h1>
            <p>Manage the course, pass, and PDF chapters · {counts.free} free · {counts.paid} paid chapters</p>
          </div>
          <Badge value={course.status}/>
        </div>
        <div className="stats">
          <Stat icon={BookOpen} label="PDF chapters" value={(form.modules || []).filter(chapter => chapter.pdfUrl).length} text={`${counts.free} free · ${counts.paid} paid chapters`}/>
          <Stat icon={History} label="Pass validity" value={(course.accessDays ?? 30) + ' days'} text="Access starts at purchase"/>
          <Stat icon={Settings2} label="Planned price" value={course.plannedPricePaise == null ? '—' : rupees(course.plannedPricePaise)} text="Checkout price is set by each store"/>
        </div>
        <form onSubmit={save}>
          <div className="panel course-settings-panel">
            <h2>Course details</h2>
            {error && <div className="error" role="alert">{error}</div>}
            <Field label="Course title"><input required maxLength={160} value={form.title} onChange={e => change('title', e.target.value)} placeholder="What will your students learn?"/></Field>
            <Field label="Description"><textarea required maxLength={6000} rows={3} value={form.description} onChange={e => change('description', e.target.value)}/></Field>
            <div className="form-grid">
              <Field label="Category"><input maxLength={80} value={form.category} onChange={e => change('category', e.target.value)}/></Field>
              <Field label="Visibility">
                <select value={form.status} onChange={e => change('status', e.target.value)}>
                  <option value="draft">Draft</option>
                  <option value="published">Published</option>
                  <option value="archived">Archived</option>
                </select>
              </Field>
            </div>
          </div>

          <section className="panel course-settings-panel">
            <h2>Pricing and access</h2>
            <div className="form-grid">
              <Field label="Planned price (INR)" hint="Save your intended price here, then update checkout in each store console.">
                <input inputMode="decimal" placeholder="Enter a price" value={price} onChange={e => setPrice(e.target.value)}/>
              </Field>
              <Field label="Access validity (days)" hint="Changes apply to future purchases. Existing passes keep their expiry.">
                <input type="number" min="1" max="3650" step="1" required value={form.accessDays ?? 30} onChange={e => change('accessDays', e.target.value)}/>
              </Field>
            </div>
            <div className="course-store-links">
              <a href="https://play.google.com/console/" target="_blank" rel="noreferrer">Google Play Console</a>
              <a href="https://appstoreconnect.apple.com/" target="_blank" rel="noreferrer">App Store Connect</a>
            </div>
          </section>

          <ChaptersEditor
            modules={form.modules}
            counts={counts}
            courseTitle={form.title}
            chapterBusy={chapterBusy}
            uploading={uploading}
            dragIndex={dragIndex}
            setDragIndex={setDragIndex}
            sessionMediaPdf={session.media.pdf}
            onAddChapter={() => change('modules', [...form.modules, {
              id: crypto.randomUUID(),
              title: '',
              duration: '',
              videoUrl: '',
              pdfUrl: '',
              isFree: false,
              order: form.modules.length,
            }])}
            onReorder={reorderTo}
            onToggleAccess={toggleChapterAccess}
            onRemoveChapter={index => change('modules', form.modules.filter((_, i) => i !== index).map((ch, idx) => ({ ...ch, order: idx })))}
            onChangeChapterTitle={(index, value) => lesson(index, 'title', value)}
            onUploadPdf={upload}
          />

          <div className="course-save">
            {course.id && (
              <button
                type="button"
                className="danger-text"
                disabled={pending || Boolean(uploading) || chapterBusy}
                onClick={async () => {
                  if (window.confirm('Archive this course? Purchase and learning history will be preserved.')) {
                    await run(() => request(`/courses/${course.id}`, json('DELETE', { expectedRevision: revision })), 'Course archived.');
                  }
                }}
              >Archive course</button>
            )}
            <div className="footer-spacer"/>
            <button className="primary" disabled={pending || Boolean(uploading) || chapterBusy}>
              {pending ? 'Saving…' : 'Save course'}<Check size={16}/>
            </button>
          </div>
        </form>
      </div>
      {owner && <TesterAccess request={request}/>}
    </>
  );
}
