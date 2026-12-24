import { h, icon } from '../lib.js';
import { state, S, fm, addToCart, isFav, toggleFav, mediaSrc } from '../app.js';

export const pHref = (p) => '/p/' + encodeURIComponent(p.slug);
export function productCard(p) {
  const needsChoice = p.options.length > 0;
  const fav = S().commerce.favorites && h('button', { class: 'fav' + (isFav(p.id) ? ' on' : ''), 'aria-label': 'المفضلة', 'aria-pressed': String(isFav(p.id)), onclick: (e) => { e.preventDefault(); toggleFav(p.id); e.currentTarget.classList.toggle('on', isFav(p.id)); e.currentTarget.setAttribute('aria-pressed', String(isFav(p.id))); const ic = e.currentTarget.firstChild; ic.classList.toggle('fill', isFav(p.id)); } }, icon('heart', isFav(p.id) ? 'fill' : ''));
  const btn = !p.available ? h('button', { class: 'btn btn-ghost', disabled: true }, 'غير متوفر')
    : needsChoice ? h('a', { class: 'btn btn-ghost', href: pHref(p), 'data-link': '' }, 'اختر الخيارات')
    : h('button', { class: 'btn btn-primary', onclick: () => addToCart(p.id, p.min_qty, {}, { step: p.qty_step, min: p.min_qty }) }, icon('cart'), S().texts.add_to_cart);
  return h('article', { class: 'pcard' },
    h('a', { class: 'pcard-img', href: pHref(p), 'data-link': '', tabindex: '-1', 'aria-hidden': 'true' }, p.images[0] ? h('img', { src: p.images[0].url, alt: '', loading: 'lazy', width: 400, height: 400 }) : h('span', { class: 'noimg' }, icon('image'))),
    p.discount_percent ? h('span', { class: 'badge' }, `-${p.discount_percent}%`) : (!p.available ? h('span', { class: 'badge soldout' }, 'نفد') : null), fav,
    h('div', { class: 'pcard-body' },
      h('a', { class: 'pcard-name', href: pHref(p), 'data-link': '' }, p.name),
      h('span', { class: 'unit' }, p.unit_label ? `لكل ${p.unit_label}` : ''),
      p.low_stock ? h('span', { class: 'low' }, `متبقي ${p.low_stock} فقط`) : null,
      h('div', { class: 'price' + (p.compare_price_minor ? ' sale' : '') }, h('b', {}, fm(p.price_minor)), p.compare_price_minor ? h('s', {}, fm(p.compare_price_minor)) : null), btn));
}
export function catCard(c, layout = 'cards') {
  const href = '/c/' + encodeURIComponent(c.slug);
  if (layout === 'circles') return h('a', { class: 'cat-card', href, 'data-link': '' }, c.image ? h('img', { src: c.image, alt: '', loading: 'lazy' }) : h('span', { class: 'cat-ph', style: { borderRadius: '50%' } }), h('span', { class: 'lbl' }, c.name));
  return h('a', { class: 'cat-card', href, 'data-link': '' }, c.image ? h('img', { src: c.image, alt: '', loading: 'lazy' }) : h('span', { class: 'cat-ph' }), h('span', {}, c.name, h('small', {}, `${c.product_count} منتج`)));
}
export const skeletonGrid = (n = 8) => h('div', { class: 'grid' }, Array.from({ length: n }, () => h('div', { class: 'skel card' })));
export function sectionHead(title, href) { return h('div', { class: 'section-head' }, h('h2', {}, title), href && h('a', { href, 'data-link': '' }, 'عرض الكل', icon('chev'))); }
export function emptyState(title, text, cta) { return h('div', { class: 'empty' }, icon('image'), h('h3', {}, title), text && h('p', { class: 'muted' }, text), cta); }

// عداد كمية يحترم خطوة البيع والحدود
export function qtyStepper({ step = 1, min = 1, max = null, value = min, onChange }) {
  const dec = step < 1 ? 3 : 0, round = (n) => Math.round(n * 1000) / 1000;
  const input = h('input', { type: 'number', inputmode: 'decimal', step: String(step), min: String(min), value: String(value), 'aria-label': 'الكمية' });
  const clamp = (v) => { v = Number(v); if (!Number.isFinite(v) || v < min) v = min; if (max != null && v > max) v = max; return round(min + Math.round((v - min) / step) * step); };
  const set = (v) => { const n = clamp(v); input.value = String(n); onChange?.(n); };
  input.addEventListener('change', () => set(input.value));
  const wrap = h('div', { class: 'stepper' }, h('button', { type: 'button', 'aria-label': 'زيادة', onclick: () => set(Number(input.value) + step) }, icon('plus')), input, h('button', { type: 'button', 'aria-label': 'إنقاص', onclick: () => set(Number(input.value) - step) }, icon('minus')));
  wrap.get = () => clamp(input.value); wrap.set = set; return wrap;
}
