import { h, api, fmtDate } from '/js/lib.js';
const sheet = document.getElementById('sheet');
document.getElementById('print').addEventListener('click', () => window.print());
try {
  const id = new URLSearchParams(location.search).get('id');
  const [{ order: o, items }, { settings: s }] = await Promise.all([api('/api/admin/orders/' + Number(id)), api('/api/admin/settings')]);
  const cur = s.commerce.currency, m = (v) => `${(v / 100).toLocaleString('en-US', { maximumFractionDigits: 2 })} ${cur}`;
  const pay = s.commerce.payment_methods.find((p) => p.id === o.payment_method)?.label || o.payment_method;
  sheet.replaceChildren(
    h('div', { class: 'top' }, h('div', {}, s.brand.logo ? h('img', { src: '/api/media/' + s.brand.logo, alt: '', style: { height: '48px' } }) : null, h('h1', {}, s.brand.name || 'فاتورة'), h('div', { class: 'muted' }, [s.contact.phone, s.contact.address].filter(Boolean).join(' — '))), h('div', { style: { textAlign: 'end' } }, h('h2', { style: { margin: 0 } }, 'فاتورة'), h('div', { dir: 'ltr', style: { fontWeight: 700 } }, o.order_no), h('div', { class: 'muted' }, fmtDate(o.created_at)))),
    h('div', { class: 'meta' }, h('div', {}, h('b', {}, 'العميل: '), o.customer_name), h('div', {}, h('b', {}, 'الهاتف: '), h('span', { dir: 'ltr' }, o.phone + (o.alt_phone ? ' / ' + o.alt_phone : ''))), h('div', {}, h('b', {}, 'العنوان: '), `${o.address}${o.area ? ' — ' + o.area : ''}`), h('div', {}, h('b', {}, 'الدفع: '), pay), o.notes ? h('div', {}, h('b', {}, 'ملاحظات: '), o.notes) : null),
    h('table', {}, h('thead', {}, h('tr', {}, ['المنتج', 'الكمية', 'السعر', 'الإجمالي'].map((t) => h('th', {}, t)))), h('tbody', {}, items.map((i) => h('tr', {}, h('td', {}, i.name, i.options_text ? h('div', { class: 'muted' }, i.options_text) : null), h('td', {}, `${i.qty} ${i.unit_label || ''}`), h('td', {}, m(i.unit_price_minor)), h('td', {}, m(i.line_total_minor)))))),
    h('div', { class: 'tot' }, h('div', {}, h('span', {}, 'المجموع'), h('span', {}, m(o.subtotal_minor))), h('div', {}, h('span', {}, 'التوصيل'), h('span', {}, m(o.delivery_minor))), h('div', { class: 'grand' }, h('span', {}, 'الإجمالي'), h('span', {}, m(o.total_minor)))),
    h('p', { class: 'muted', style: { textAlign: 'center', marginTop: '28px' } }, s.texts.footer_note || 'شكرًا لتعاملكم معنا'));
  document.title = 'فاتورة ' + o.order_no;
} catch (e) { sheet.textContent = e.message || 'تعذر تحميل الفاتورة (سجّل الدخول للوحة الإدارة أولًا)'; }
