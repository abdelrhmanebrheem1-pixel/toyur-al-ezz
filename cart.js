import { h, api, icon, toast, uuid, fmtDate, store, ApiError } from '../lib.js';
import { S, state, fm, go, setQty, removeLine, clearCart, lineKey, renderChrome } from '../app.js';
import { qtyStepper, emptyState } from './shared.js';

const FLOW = ['new', 'reviewing', 'preparing', 'out_for_delivery', 'delivered'];
const LABEL = { new: 'جديد', reviewing: 'قيد المراجعة', preparing: 'جاري التجهيز', out_for_delivery: 'خرج للتوصيل', delivered: 'تم التسليم', cancelled: 'ملغي' };
const itemsPayload = () => state.cart.map(({ product_id, qty, options }) => ({ product_id, qty, options }));
const quote = (area) => api('/api/cart/quote', { method: 'POST', body: { items: itemsPayload(), area } });
const summary = (cart, { showDelivery = true } = {}) => h('div', { class: 'sum' },
  h('div', {}, h('span', {}, 'المجموع'), h('b', {}, fm(cart.subtotal_minor))),
  cart.savings_minor ? h('div', { class: 'save' }, h('span', {}, 'وفّرت'), h('span', {}, fm(cart.savings_minor))) : null,
  showDelivery ? h('div', {}, h('span', {}, 'التوصيل'), h('span', {}, cart.delivery_error ? 'اختر المنطقة' : cart.delivery_minor ? fm(cart.delivery_minor) : 'مجاني')) : null,
  h('div', { class: 'grand' }, h('span', {}, 'الإجمالي'), h('span', {}, fm(cart.total_minor))));

/* ---------------- السلة ---------------- */
async function cartView() {
  const root = h('div', { class: 'container' }, h('div', { class: 'page-head' }, h('h1', {}, 'سلة التسوق')));
  const body = h('div', {}); root.append(body);
  let t;
  async function draw() {
    if (!state.cart.length) { body.replaceChildren(emptyState('سلتك فارغة', 'أضف منتجات لتبدأ الطلب.', h('a', { class: 'btn btn-primary', href: '/', 'data-link': '' }, 'ابدأ التسوق'))); return; }
    let cart; try { cart = (await quote('')).cart; } catch (e) { body.replaceChildren(h('div', { class: 'issue' }, e.message)); return; }
    const byKey = new Map(state.cart.map((l) => [l.key, l]));
    const lines = cart.lines.map((l) => {
      const entry = byKey.get(lineKey(l.product_id, l.options));
      return { l, entry };
    });
    const minOrder = cart.issues.find((i) => i.code === 'min_order'), bad = cart.issues.filter((i) => i.code !== 'min_order');
    const list = h('div', { class: 'panel' }, h('h2', {}, `المنتجات (${state.cart.length})`),
      bad.map((i) => h('div', { class: 'issue', role: 'alert' }, i.message)),
      bad.some((i) => i.code === 'unavailable' || i.code === 'options') ? h('button', { class: 'btn btn-danger btn-sm', style: { marginBottom: '10px' }, onclick: () => { const ok = new Set(cart.lines.map((l) => lineKey(l.product_id, l.options))); state.cart.filter((x) => !ok.has(x.key)).forEach((x) => removeLine(x.key)); draw(); } }, 'إزالة المنتجات غير المتاحة') : null,
      lines.map(({ l, entry }) => {
        if (!entry) return null;
        const step = entry.step || 1;
        const st = qtyStepper({ step, min: entry.min || (step < 1 ? step : 1), value: l.qty, onChange: (n) => { setQty(entry.key, n); clearTimeout(t); t = setTimeout(draw, 350); } });
        return h('div', { class: 'line' },
          l.image ? h('img', { src: l.image, alt: '', loading: 'lazy', width: 84, height: 84 }) : h('span', { class: 'noimg' }, icon('image')),
          h('div', {}, h('h4', {}, h('a', { href: '/p/' + encodeURIComponent(l.slug), 'data-link': '' }, l.name)), l.options_text && h('small', {}, l.options_text), h('small', {}, `${fm(l.unit_price_minor)}${l.unit_label ? ' / ' + l.unit_label : ''}`),
            h('div', { class: 'ctl' }, st, h('button', { class: 'rm', onclick: () => { removeLine(entry.key); draw(); } }, icon('trash'), 'حذف'))),
          h('div', { class: 'tot' }, fm(l.line_total_minor)));
      }));
    const side = h('aside', { class: 'panel sticky-sum' }, h('h3', {}, 'ملخص الطلب'), summary(cart, { showDelivery: false }),
      minOrder ? h('p', { class: 'note', style: { marginTop: '12px' } }, `الحد الأدنى للطلب ${fm(minOrder.min_order_minor)}`) : h('p', { class: 'muted', style: { fontSize: '14px' } }, 'تُحسب رسوم التوصيل في الخطوة التالية حسب منطقتك.'),
      h('a', { class: 'btn btn-primary btn-block', style: { marginTop: '14px' }, href: '/checkout', 'data-link': '', 'aria-disabled': String(!!(bad.length || minOrder)), onclick: (e) => { if (bad.length || minOrder) { e.preventDefault(); e.stopPropagation(); toast(bad[0]?.message || 'لم يتم الوصول للحد الأدنى للطلب', 'err'); } } }, S().texts.checkout_button));
    body.replaceChildren(h('div', { class: 'cols' }, list, side));
  }
  await draw(); return root;
}

/* ---------------- Checkout ---------------- */
async function checkoutView() {
  if (!state.cart.length) { go('/cart', { replace: true }); return h('div'); }
  const c = S().commerce, u = state.user;
  if (!u && !c.guest_checkout) { go('/login?next=/checkout', { replace: true }); return h('div'); }
  let addrs = []; if (u) { try { addrs = (await api('/api/account/addresses')).addresses; } catch { /* تجاهل */ } }
  const def = addrs.find((a) => a.is_default) || addrs[0];
  const f = { name: u?.name || '', phone: u?.phone || '', alt_phone: u?.alt_phone || '', address: def?.address || '', area: def?.area || '', notes: '' };
  const pays = c.payment_methods.filter((m) => m.enabled); f.pm = pays[0].id;
  const errs = {}; let cart = (await quote(f.area)).cart; let busy = false;
  const side = h('aside', { class: 'panel sticky-sum' });
  const issuesBox = h('div', {});
  const submit = h('button', { class: 'btn btn-primary btn-block', style: { marginTop: '14px' }, type: 'submit', form: 'checkout-form' }, 'تأكيد الطلب');
  const drawSide = () => { side.replaceChildren(h('h3', {}, 'ملخص الطلب'), ...cart.lines.map((l) => h('div', { class: 'sum', style: { marginBottom: '6px' } }, h('div', {}, h('span', {}, `${l.name} × ${l.qty}`), h('span', {}, fm(l.line_total_minor))))), h('hr', { style: { border: 0, borderTop: '1px solid var(--line)', margin: '12px 0' } }), summary(cart), issuesBox, submit); issuesBox.replaceChildren(...cart.issues.map((i) => h('div', { class: 'issue', role: 'alert' }, i.message))); submit.disabled = !!(cart.issues.length || cart.delivery_error || busy); };
  const field = (key, label, props = {}, tag = 'input') => h('div', { class: 'field' }, h('label', { for: 'f-' + key }, label), h(tag, { id: 'f-' + key, class: tag === 'textarea' ? 'textarea' : 'input', value: f[key], oninput: (e) => { f[key] = e.target.value; }, ...props }), h('span', { class: 'err', id: 'e-' + key }));
  const areaField = c.delivery_areas.length ? h('div', { class: 'field' }, h('label', { for: 'f-area' }, 'منطقة التوصيل'), h('select', { id: 'f-area', class: 'select', onchange: async (e) => { f.area = e.target.value; cart = (await quote(f.area)).cart; drawSide(); } }, h('option', { value: '' }, 'اختر المنطقة'), c.delivery_areas.map((a) => h('option', { value: a.name, selected: a.name === f.area }, `${a.name} — ${a.fee_minor ? fm(a.fee_minor) : 'مجاني'}`))), h('span', { class: 'err', id: 'e-area' }))
    : field('area', 'المنطقة (اختياري)', { autocomplete: 'address-level2' });
  const form = h('form', { id: 'checkout-form', class: 'form', novalidate: true, onsubmit: onSubmit },
    h('div', { class: 'panel' }, h('h2', {}, 'بيانات التوصيل'), h('div', { class: 'form' },
      addrs.length ? h('div', { class: 'field' }, h('label', {}, 'عناوينك المحفوظة'), h('select', { class: 'select', onchange: (e) => { const a = addrs.find((x) => String(x.id) === e.target.value); if (a) { f.address = a.address; f.area = a.area; document.getElementById('f-address').value = a.address; const sel = document.getElementById('f-area'); if (sel) sel.value = a.area; quote(f.area).then((r) => { cart = r.cart; drawSide(); }); } } }, h('option', { value: '' }, 'اختر عنوانًا'), addrs.map((a) => h('option', { value: a.id }, `${a.label || 'عنوان'} — ${a.address.slice(0, 30)}`)))) : null,
      field('name', 'الاسم الكامل', { autocomplete: 'name' }), h('div', { class: 'two' }, field('phone', 'رقم الهاتف', { type: 'tel', inputmode: 'tel', autocomplete: 'tel', dir: 'ltr' }), field('alt_phone', 'هاتف بديل (اختياري)', { type: 'tel', inputmode: 'tel', dir: 'ltr' })),
      areaField, field('address', 'العنوان بالتفصيل', { autocomplete: 'street-address' }, 'textarea'), field('notes', 'ملاحظات (اختياري)', {}, 'textarea'))),
    h('div', { class: 'panel' }, h('h2', {}, 'طريقة الدفع'), h('div', { class: 'pay' }, pays.map((m) => h('label', {}, h('input', { type: 'radio', name: 'pm', value: m.id, checked: m.id === f.pm, onchange: () => { f.pm = m.id; } }), h('span', {}, h('b', {}, m.label), m.note && h('small', {}, m.note))))))
  );
  if (!u && c.guest_checkout) form.prepend(h('p', { class: 'note' }, 'تطلب كضيف. ', h('a', { class: 'link', href: '/login?next=/checkout', 'data-link': '' }, 'سجّل الدخول'), ' لحفظ بياناتك ومتابعة طلباتك.'));
  function validate() {
    const E = {}; const ph = (s) => /^\+?\d{8,15}$/.test(String(s).replace(/[\s\-().]/g, '').replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
    if (f.name.trim().length < 2) E.name = 'اكتب الاسم'; if (!ph(f.phone)) E.phone = 'رقم هاتف غير صحيح'; if (f.alt_phone && !ph(f.alt_phone)) E.alt_phone = 'رقم غير صحيح';
    if (f.address.trim().length < 5) E.address = 'اكتب العنوان بالتفصيل'; if (c.delivery_areas.length && !f.area) E.area = 'اختر المنطقة';
    for (const k of ['name', 'phone', 'alt_phone', 'address', 'area']) { const el = document.getElementById('e-' + k); if (el) el.textContent = E[k] || ''; }
    const first = Object.keys(E)[0]; if (first) document.getElementById('f-' + first)?.focus(); return !first;
  }
  async function onSubmit(e) {
    e.preventDefault(); if (busy || !validate()) return;
    busy = true; submit.disabled = true; submit.textContent = 'جارٍ إرسال الطلب…';
    let key = sessionStorage.getItem('aurora_idem'); if (!key) { key = uuid(); sessionStorage.setItem('aurora_idem', key); }
    try {
      const r = await api('/api/orders', { method: 'POST', body: { idempotency_key: key, items: itemsPayload(), payment_method: f.pm, expected_total_minor: cart.total_minor, save_address: !!u, customer: { name: f.name, phone: f.phone, alt_phone: f.alt_phone, address: f.address, area: f.area, notes: f.notes } } });
      sessionStorage.removeItem('aurora_idem'); sessionStorage.setItem('aurora_last', JSON.stringify({ no: r.order.order_no, phone: f.phone }));
      clearCart(); go('/order/' + r.order.order_no, { replace: true });
    } catch (err) {
      busy = false; submit.textContent = 'تأكيد الطلب';
      if (err instanceof ApiError && err.data?.cart) { cart = err.data.cart; toast(err.message, 'err'); sessionStorage.removeItem('aurora_idem'); }
      else { toast(err.message, 'err'); if (['stock_changed', 'cart_issue'].includes(err.code)) { cart = (await quote(f.area)).cart; sessionStorage.removeItem('aurora_idem'); } }
      drawSide();
    }
  }
  drawSide();
  return h('div', { class: 'container' }, h('div', { class: 'page-head' }, h('h1', {}, 'إتمام الطلب')), h('div', { class: 'cols' }, form, side));
}

/* ---------------- تفاصيل الطلب والتتبع ---------------- */
export function whatsappLink(o) {
  const num = S().contact.whatsapp; if (!num || !S().commerce.whatsapp_button) return null;
  const lines = [`طلب جديد رقم ${o.order_no}`, '', ...o.items.map((i) => `• ${i.name}${i.options_text ? ' (' + i.options_text + ')' : ''} × ${i.qty} = ${fm(i.line_total_minor)}`), '', `الإجمالي: ${fm(o.total_minor)}`, `الاسم: ${o.customer_name}`, `الهاتف: ${o.phone}`, `العنوان: ${o.address}${o.area ? ' — ' + o.area : ''}`, o.notes ? `ملاحظات: ${o.notes}` : ''].filter((x) => x !== undefined);
  return `https://wa.me/${num}?text=${encodeURIComponent(lines.join('\n'))}`;
}
export function orderDetails(o) {
  const idx = FLOW.indexOf(o.status), cancelled = o.status === 'cancelled';
  const ev = (s) => o.events.find((e) => e.status === s);
  const steps = cancelled ? o.events : FLOW.map((s) => ({ status: s, label: LABEL[s], created_at: ev(s)?.created_at, on: FLOW.indexOf(s) <= idx }));
  return h('div', { class: 'cols' },
    h('div', { class: 'panel' }, h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' } }, h('h2', { style: { margin: 0 } }, 'حالة الطلب'), h('span', { class: 'status ' + o.status }, o.status_label)),
      cancelled && o.cancel_reason ? h('p', { class: 'issue', style: { marginTop: '12px' } }, `سبب الإلغاء: ${o.cancel_reason}`) : null,
      h('ol', { class: 'timeline', style: { marginTop: '16px' } }, steps.map((s) => h('li', { class: cancelled || s.on ? 'on' : '' }, h('b', {}, s.label || LABEL[s.status]), s.created_at ? h('small', {}, fmtDate(s.created_at)) : null, s.note && cancelled ? h('small', {}, s.note) : null))),
      h('h3', { style: { marginTop: '10px' } }, 'المنتجات'), o.items.map((i) => h('div', { class: 'line', style: { gridTemplateColumns: '1fr auto' } }, h('div', {}, h('h4', {}, i.name), i.options_text && h('small', {}, i.options_text), h('small', {}, `${i.qty} ${i.unit_label || ''} × ${fm(i.unit_price_minor)}`)), h('div', { class: 'tot' }, fm(i.line_total_minor))))),
    h('aside', { class: 'panel' }, h('h3', {}, 'الملخص'), summary({ subtotal_minor: o.subtotal_minor, savings_minor: o.discount_minor, delivery_minor: o.delivery_minor, total_minor: o.total_minor }),
      h('hr', { style: { border: 0, borderTop: '1px solid var(--line)', margin: '14px 0' } }),
      h('div', { class: 'sum', style: { fontSize: '14.5px' } }, h('div', {}, h('span', { class: 'muted' }, 'العميل'), h('span', {}, o.customer_name)), h('div', {}, h('span', { class: 'muted' }, 'الهاتف'), h('span', { dir: 'ltr' }, o.phone)), h('div', {}, h('span', { class: 'muted' }, 'العنوان'), h('span', { style: { textAlign: 'end' } }, `${o.address}${o.area ? ' — ' + o.area : ''}`)), h('div', {}, h('span', { class: 'muted' }, 'التاريخ'), h('span', {}, fmtDate(o.created_at)))),
      (() => { const w = whatsappLink(o); return w ? h('a', { class: 'btn btn-ghost btn-block', style: { marginTop: '14px' }, href: w, target: '_blank', rel: 'noopener noreferrer' }, icon('whatsapp'), 'أرسل تفاصيل الطلب عبر واتساب') : null; })()));
}
async function orderView(no) {
  let order, last = store.get('x', null);
  if (state.user) { try { order = (await api('/api/account/orders/' + encodeURIComponent(no))).order; } catch { /* ليس صاحب الحساب */ } }
  if (!order) { try { const l = JSON.parse(sessionStorage.getItem('aurora_last') || 'null'); if (l && l.no === no) order = (await api(`/api/orders/track?order_no=${encodeURIComponent(no)}&phone=${encodeURIComponent(l.phone)}`)).order; } catch { /* تجاهل */ } }
  if (!order) return trackView(no);
  const fresh = sessionStorage.getItem('aurora_last') && JSON.parse(sessionStorage.getItem('aurora_last')).no === no && order.status === 'new';
  document.title = `طلب ${no}`;
  return h('div', { class: 'container' },
    fresh ? h('div', { class: 'panel success', style: { marginBlock: '18px' } }, h('div', { class: 'tick' }, icon('check')), h('h1', {}, 'تم استلام طلبك'), h('p', { class: 'muted' }, S().texts.order_success_note), h('span', { class: 'onum' }, order.order_no), h('p', { class: 'muted', style: { fontSize: '14px' } }, 'احتفظ برقم الطلب لتتبّعه في أي وقت.')) : h('div', { class: 'page-head' }, h('h1', {}, `الطلب ${order.order_no}`)),
    orderDetails(order), h('div', { class: 'more' }, h('a', { class: 'btn btn-ghost', href: '/', 'data-link': '' }, 'متابعة التسوق')));
}
async function trackView(prefillNo = '') {
  const root = h('div', { class: 'container' }, h('div', { class: 'page-head' }, h('h1', {}, 'تتبّع طلبك')));
  const out = h('div', {});
  const no = h('input', { class: 'input', id: 't-no', value: prefillNo, dir: 'ltr', placeholder: 'مثال: 250101-AB12C', autocomplete: 'off' }), ph = h('input', { class: 'input', id: 't-ph', type: 'tel', dir: 'ltr', placeholder: 'رقم الهاتف المستخدم في الطلب', autocomplete: 'tel' });
  const err = h('div', { class: 'issue', hidden: true, role: 'alert' });
  root.append(h('form', { class: 'panel form', style: { maxWidth: '520px', marginBottom: '18px' }, onsubmit: async (e) => { e.preventDefault(); err.hidden = true; out.replaceChildren(); try { const r = await api(`/api/orders/track?order_no=${encodeURIComponent(no.value.trim())}&phone=${encodeURIComponent(ph.value.trim())}`); out.replaceChildren(orderDetails(r.order)); } catch (x) { err.textContent = x.message; err.hidden = false; } } },
    h('div', { class: 'field' }, h('label', { for: 't-no' }, 'رقم الطلب'), no), h('div', { class: 'field' }, h('label', { for: 't-ph' }, 'رقم الهاتف'), ph), err, h('button', { class: 'btn btn-primary', type: 'submit' }, 'تتبّع')), out);
  return root;
}

export async function render({ mode, params }) {
  if (mode === 'cart') return cartView();
  if (mode === 'checkout') return checkoutView();
  if (mode === 'order') return orderView(params[0]);
  return trackView();
}
