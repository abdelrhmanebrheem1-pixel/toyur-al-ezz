// أدوات لوحة الإدارة المشتركة
import { h, icon, api, toast, clear, fmtDate, fmtNum, debounce, ApiError } from '/js/lib.js';
export { h, icon, api, toast, clear, fmtDate, fmtNum, debounce, ApiError };

export const ctx = { settings: null, admin: null };
export const STATUS = { new: 'جديد', reviewing: 'قيد المراجعة', preparing: 'جاري التجهيز', out_for_delivery: 'خرج للتوصيل', delivered: 'تم التسليم', cancelled: 'ملغي' };
export const TZ = -new Date().getTimezoneOffset();
export const cur = () => ctx.settings?.commerce?.currency || '';
export function money(m) { const v = (m || 0) / 100; return `${new Intl.NumberFormat('en-US', { minimumFractionDigits: Number.isInteger(v) ? 0 : 2, maximumFractionDigits: 2 }).format(v)} ${cur()}`.trim(); }
export const toMinor = (v) => { const n = Number(String(v ?? '').replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(',', '.')); return Number.isFinite(n) ? Math.round(n * 100) : NaN; };
export const fromMinor = (m) => (m == null ? '' : String(Math.round(m) / 100));
export const pill = (status) => h('span', { class: 'pill ' + status }, STATUS[status] || status);

export const field = (label, input, hint, cls = '') => h('div', { class: 'field ' + cls }, h('label', {}, label), input, hint && h('span', { class: 'hint' }, hint));
export const input = (props = {}) => h('input', { class: 'input', ...props });
export const select = (opts, value, props = {}) => h('select', { class: 'select', ...props }, opts.map(([v, l]) => h('option', { value: v, selected: String(v) === String(value) }, l)));
export const check = (label, checked, onchange) => h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: !!checked, onchange: (e) => onchange(e.target.checked) }), label);

export function modal(title, body, { foot, wide, onClose } = {}) {
  const root = document.getElementById('modal-root');
  const close = () => { ov.remove(); document.removeEventListener('keydown', esc); onClose?.(); };
  const esc = (e) => { if (e.key === 'Escape') close(); };
  const ov = h('div', { class: 'overlay', onclick: (e) => { if (e.target === ov) close(); } },
    h('div', { class: 'modal' + (wide ? ' wide' : ''), role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
      h('div', { class: 'modal-head' }, h('h3', { style: { margin: 0 } }, title), h('button', { class: 'btn-icon', 'aria-label': 'إغلاق', onclick: close }, icon('close'))),
      h('div', { class: 'modal-body' }, body), foot ? h('div', { class: 'modal-foot' }, foot) : null));
  document.addEventListener('keydown', esc); root.append(ov);
  ov.querySelector('input,select,textarea,button.btn-primary')?.focus?.();
  return { close, el: ov };
}
export function confirmBox(message, { okText = 'تأكيد', danger = true } = {}) {
  return new Promise((res) => {
    const m = modal('تأكيد', h('p', { style: { margin: 0 } }, message), { onClose: () => res(false), foot: [
      h('button', { class: 'btn btn-ghost', onclick: () => { res(false); m.close(); } }, 'تراجع'),
      h('button', { class: 'btn ' + (danger ? 'btn-danger' : 'btn-primary'), onclick: () => { res(true); m.el.remove(); } }, okText)] });
  });
}
export function pager(page, pages, go) {
  if (pages <= 1) return null;
  return h('div', { class: 'pager' }, h('button', { class: 'btn btn-ghost btn-sm', disabled: page <= 1, onclick: () => go(page - 1) }, 'السابق'), h('span', { class: 'hint' }, `${page} / ${pages}`), h('button', { class: 'btn btn-ghost btn-sm', disabled: page >= pages, onclick: () => go(page + 1) }, 'التالي'));
}
export const errMsg = (e) => (e instanceof ApiError ? e.message : 'حدث خطأ غير متوقع');
export async function guard(fn, btn) { if (btn) btn.disabled = true; try { return await fn(); } catch (e) { toast(errMsg(e), 'err'); return undefined; } finally { if (btn) btn.disabled = false; } }

/* ---------- رسوم بيانية SVG ---------- */
const NS = 'http://www.w3.org/2000/svg';
const svg = (tag, attrs = {}, ...kids) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); kids.forEach((k) => k && e.append(typeof k === 'string' ? document.createTextNode(k) : k)); return e; };
export function barChart(data, { value = (d) => d.sales, label = (d) => d.day.slice(5), fmt = (v) => money(v), height = 220 } = {}) {
  const W = 640, H = height, pad = { l: 8, r: 8, t: 14, b: 26 }, max = Math.max(1, ...data.map(value));
  const bw = (W - pad.l - pad.r) / Math.max(1, data.length), s = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart', role: 'img', 'aria-label': 'رسم بياني' });
  [0.25, 0.5, 0.75, 1].forEach((t) => s.append(svg('line', { x1: pad.l, x2: W - pad.r, y1: pad.t + (H - pad.t - pad.b) * (1 - t), y2: pad.t + (H - pad.t - pad.b) * (1 - t), stroke: '#e6e9f2' })));
  data.forEach((d, i) => {
    const v = value(d), bh = (H - pad.t - pad.b) * (v / max), x = pad.l + i * bw + bw * 0.18;
    const r = svg('rect', { class: 'bar', x, y: H - pad.b - bh, width: bw * 0.64, height: Math.max(v ? 2 : 0, bh), rx: 4 }, svg('title', {}, `${label(d)}: ${fmt(v)}`));
    s.append(r);
    if (data.length <= 16 || i % Math.ceil(data.length / 12) === 0) s.append(svg('text', { x: x + bw * 0.32, y: H - 8, 'text-anchor': 'middle' }, label(d)));
  });
  return s;
}

/* ---------- الصور: ضغط + رفع + منتقي الوسائط ---------- */
export async function compressImage(file, maxDim = 1600, quality = 0.82) {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Error('نوع الملف غير مدعوم. المسموح: JPEG أو PNG أو WebP.');
  if (file.size > 25 * 1048576) throw new Error('الملف كبير جدًا (الحد 25 ميجابايت قبل الضغط).');
  const bmp = await createImageBitmap(file).catch(() => { throw new Error('تعذر قراءة الصورة. قد تكون تالفة.'); });
  const k = Math.min(1, maxDim / Math.max(bmp.width, bmp.height)), w = Math.round(bmp.width * k), hh = Math.round(bmp.height * k);
  const cv = document.createElement('canvas'); cv.width = w; cv.height = hh; cv.getContext('2d').drawImage(bmp, 0, 0, w, hh); bmp.close?.();
  let blob = await new Promise((r) => cv.toBlob(r, 'image/webp', quality));
  if (!blob || blob.type !== 'image/webp') blob = await new Promise((r) => cv.toBlob(r, 'image/jpeg', quality));
  return blob;
}
export async function uploadFile(file, { alt = '', replaceId, maxDim } = {}) {
  const blob = await compressImage(file, maxDim);
  const path = replaceId ? `/api/admin/media/${replaceId}` : `/api/admin/media?alt=${encodeURIComponent(alt)}`;
  return (await api(path, { method: replaceId ? 'PUT' : 'POST', raw: blob, headers: { 'content-type': blob.type } })).media;
}
export function pickFiles(multiple = true) {
  return new Promise((res) => {
    const i = h('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp', multiple, style: { display: 'none' }, onchange: () => { res([...i.files]); i.remove(); } });
    i.addEventListener('cancel', () => { res([]); i.remove(); });
    document.body.append(i); i.click();
  });
}
// منتقي من مكتبة الوسائط + رفع جديد. يعيد Promise بقائمة {id,url}
export function mediaPicker({ multiple = false } = {}) {
  return new Promise((resolve) => {
    const picked = new Map(), grid = h('div', { class: 'media-grid' }), info = h('span', { class: 'hint' });
    let done = false;
    const finish = (v) => { if (done) return; done = true; resolve(v); };
    const m = modal('اختيار صورة', [h('div', { class: 'row' }, h('button', { class: 'btn btn-lime', onclick: async (e) => { const btn = e.currentTarget; const files = await pickFiles(multiple); if (!files.length) return; btn.disabled = true; for (const f of files) { try { const up = await uploadFile(f); picked.set(up.id, up); if (!multiple) break; } catch (x) { toast(errMsg(x), 'err'); } } btn.disabled = false; if (picked.size) { finish([...picked.values()]); m.close(); } } }, icon('up'), 'رفع صورة جديدة'), info), grid], { wide: true, onClose: () => finish([]),
      foot: multiple ? [h('button', { class: 'btn btn-primary', onclick: () => { finish([...picked.values()]); m.close(); } }, 'إضافة المحدد')] : null });
    api('/api/admin/media?limit=100').then(({ media }) => {
      if (!media.length) grid.replaceWith(h('div', { class: 'empty' }, 'لا توجد صور بعد. ارفع أول صورة.'));
      media.forEach((x) => { const it = h('div', { class: 'media-item', tabindex: '0', onclick: () => { if (!multiple) { finish([x]); m.close(); return; } picked.has(x.id) ? picked.delete(x.id) : picked.set(x.id, x); it.classList.toggle('sel', picked.has(x.id)); info.textContent = `${picked.size} محددة`; } }, h('img', { src: x.url, alt: x.alt, loading: 'lazy' })); grid.append(it); });
    }).catch((e) => toast(errMsg(e), 'err'));
  });
}
// حقل اختيار صورة واحدة (شعار/Hero…)
export function imageField(label, value, onChange, { hint } = {}) {
  const box = h('div', { class: 'imgs' });
  const draw = () => { box.replaceChildren(value ? h('div', { class: 'img-tile' }, h('img', { src: `/api/media/${value}`, alt: '' }), h('button', { class: 'x', type: 'button', 'aria-label': 'إزالة', onclick: () => { value = null; onChange(null); draw(); } }, icon('close'))) : h('button', { type: 'button', class: 'add-tile', onclick: async () => { const [x] = await mediaPicker(); if (x) { value = x.id; onChange(x.id); draw(); } } }, icon('plus'), 'اختيار')); };
  draw(); return field(label, box, hint);
}
