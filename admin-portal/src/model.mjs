export function rupees(paise) {
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }).format((paise || 0) / 100);
}
export function toPaise(value) {
  if (!/^\d+(\.\d{1,2})?$/.test(String(value))) throw new Error('Enter a price with up to two decimal places.');
  const [whole, fraction = ''] = String(value).split('.');
  const result = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  if (!Number.isSafeInteger(result) || result > 100000000) throw new Error('Enter a valid course price.');
  return result;
}
export function blankCourse() {
  return { title: '', description: '', category: 'FOUNDATION', pricePaise: 200000, accessDays: 22, playProductId: '', status: 'draft', modules: [] };
}
export function dateLabel(value) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}
export function normalizeChapters(modules = []) {
  if (!Array.isArray(modules)) return [];
  return modules
    .map((m, idx) => ({
      ...m,
      isFree: Boolean(m?.isFree),
      _order: Number.isInteger(m?.order) && m.order >= 0 ? m.order : idx,
      _idx: idx,
    }))
    .sort((a, b) => a._order - b._order || a._idx - b._idx)
    .map(({ _order, _idx, ...m }, index) => ({ ...m, order: index }));
}
export function chapterCounts(modules = []) {
  const list = Array.isArray(modules) ? modules : [];
  const free = list.filter(m => m?.isFree === true).length;
  return { free, paid: list.length - free };
}
