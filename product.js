import { h, api, icon } from '../lib.js';
import { S, fm, addToCart, isFav, toggleFav, go } from '../app.js';
import { productCard, qtyStepper } from './shared.js';

export async function render({ params }) {
  const { product: p, related } = await api('/api/products/' + encodeURIComponent(params[0]));
  const c = S().commerce, imgs = p.images;
  document.title = `${p.name} — ${S().brand.name || ''}`;
  let idx = 0;
  const main = h('img', { src: imgs[0]?.url || '', alt: p.name, width: 800, height: 800 });
  const mainBox = h('div', { class: 'g-main', role: 'button', tabindex: '0', 'aria-label': 'تكبير الصورة' }, imgs.length ? main : h('span', { class: 'noimg' }, icon('image')));
  const thumbs = h('div', { class: 'g-thumbs' }, imgs.length > 1 ? imgs.map((im, i) => h('button', { class: i === 0 ? 'on' : '', 'aria-label': `صورة ${i + 1}`, onclick: (e) => { idx = i; main.src = im.url; thumbs.querySelectorAll('button').forEach((b) => b.classList.remove('on')); e.currentTarget.classList.add('on'); } }, h('img', { src: im.url, alt: '' }))) : []);
  const zoom = () => { if (!imgs.length) return; const lb = document.getElementById('lightbox'); lb.replaceChildren(h('button', { class: 'x', 'aria-label': 'إغلاق', onclick: () => lb.classList.remove('open') }, icon('close')), h('img', { src: imgs[idx].url, alt: p.name, onclick: (e) => e.currentTarget.classList.toggle('z') })); lb.classList.add('open'); lb.onclick = (e) => { if (e.target === lb) lb.classList.remove('open'); }; };
  mainBox.addEventListener('click', zoom); mainBox.addEventListener('keydown', (e) => { if (e.key === 'Enter') zoom(); });

  const chosen = {};
  const optNodes = p.options.map((o, oi) => h('fieldset', { class: 'opt-group', style: { border: 0, padding: 0, margin: 0 } }, h('legend', {}, o.name, o.required ? ' *' : ''),
    h('div', { class: 'opts' }, o.values.map((v, vi) => h('label', { class: 'opt' }, h('input', { type: 'radio', name: 'o' + oi, value: v.label, onchange: () => { chosen[o.name] = v.label; refresh(); } }), h('span', {}, v.label, v.delta_minor ? ` (${v.delta_minor > 0 ? '+' : ''}${fm(v.delta_minor)})` : ''))))));
  const priceNode = h('div', { class: 'pd-price' });
  const unitPrice = () => p.price_minor + p.options.reduce((s, o) => s + (o.values.find((v) => v.label === chosen[o.name])?.delta_minor || 0), 0);
  const totalNode = h('div', { class: 'muted' });
  const maxQ = p.max_orderable;
  const stepper = qtyStepper({ step: p.qty_step, min: p.min_qty, max: maxQ, value: p.min_qty, onChange: () => refresh() });
  function refresh() { const u = unitPrice(); priceNode.replaceChildren(h('b', {}, fm(u)), p.unit_label ? h('span', { class: 'muted' }, ` / ${p.unit_label}`) : '', p.compare_price_minor ? h('s', {}, fm(p.compare_price_minor + (u - p.price_minor))) : '', p.discount_percent ? h('span', { class: 'save' }, `وفّر ${p.discount_percent}%`) : ''); totalNode.textContent = `الإجمالي: ${fm(Math.round(u * stepper.get()))}`; }
  const add = h('button', { class: 'btn btn-primary', disabled: !p.available, onclick: () => {
    const miss = p.options.find((o) => o.required && !chosen[o.name]); if (miss) { import('../lib.js').then((m) => m.toast(`اختر ${miss.name}`, 'err')); return; }
    addToCart(p.id, stepper.get(), { ...chosen }, { step: p.qty_step, min: p.min_qty });
  } }, icon('cart'), p.available ? S().texts.add_to_cart : 'غير متوفر حاليًا');
  const buy = h('button', { class: 'btn btn-ghost', disabled: !p.available, onclick: () => { add.click(); if (!p.options.find((o) => o.required && !chosen[o.name])) go('/cart'); } }, 'اشترِ الآن');
  const favBtn = c.favorites ? h('button', { class: 'btn btn-ghost', 'aria-label': 'المفضلة', 'aria-pressed': String(isFav(p.id)), onclick: (e) => { toggleFav(p.id); e.currentTarget.setAttribute('aria-pressed', String(isFav(p.id))); e.currentTarget.firstChild.classList.toggle('fill', isFav(p.id)); } }, icon('heart', isFav(p.id) ? 'fill' : '')) : null;
  refresh();
  const info = h('div', { class: 'pd-info' },
    h('h1', {}, p.name), priceNode,
    h('div', {}, p.available ? h('span', { class: 'stock-ok' }, p.low_stock ? `متوفر — متبقي ${p.low_stock} فقط` : 'متوفر') : h('span', { class: 'stock-out' }, 'غير متوفر حاليًا')),
    p.description && h('p', { class: 'desc' }, p.description), ...optNodes,
    p.available ? h('div', { class: 'opt-group' }, h('b', {}, `الكمية${p.unit_label ? ' (' + p.unit_label + ')' : ''}`), h('div', { class: 'buy-row' }, stepper, totalNode)) : null,
    h('div', { class: 'buy-row' }, add, buy, favBtn),
    h('div', { class: 'facts' }, p.min_qty !== 1 || p.qty_step !== 1 ? h('div', {}, icon('tag'), `أقل كمية ${p.min_qty} وخطوة الزيادة ${p.qty_step}`) : null, c.free_delivery_over_minor ? h('div', {}, icon('truck'), `توصيل مجاني للطلبات فوق ${fm(c.free_delivery_over_minor)}`) : null, S().contact.hours ? h('div', {}, icon('clock'), S().contact.hours) : null));
  return h('div', { class: 'container' },
    h('nav', { class: 'crumbs', 'aria-label': 'مسار التنقل' }, h('a', { href: '/', 'data-link': '' }, 'الرئيسية'), '/', p.category ? [h('a', { href: '/c/' + encodeURIComponent(p.category.slug), 'data-link': '' }, p.category.name), '/'] : null, h('span', {}, p.name)),
    h('div', { class: 'pd' }, h('div', { class: 'gallery' }, mainBox, thumbs), info),
    related.length ? h('section', { class: 'section', 'aria-label': 'منتجات مشابهة' }, h('div', { class: 'section-head' }, h('h2', {}, 'منتجات مشابهة')), h('div', { class: 'carousel' }, related.map(productCard))) : null);
}
