import { h, icon, api, toast, fmtDate, debounce, ctx, STATUS, TZ, money, pill, field, input, select, modal, confirmBox, pager, errMsg, guard, barChart } from './core.js';

const kpi = (label, value, ic, warn) => h('div', { class: 'kpi' + (warn ? ' warn' : '') }, h('span', { class: 'ic' }, icon(ic)), h('small', {}, label), h('b', {}, value));
const table = (head, rows, empty = 'لا توجد بيانات') => rows.length ? h('div', { class: 'table-wrap' }, h('table', {}, h('thead', {}, h('tr', {}, head.map((x) => h('th', {}, x)))), h('tbody', {}, rows))) : h('div', { class: 'empty' }, empty);

export async function dashboard() {
  const d = await api('/api/admin/dashboard?tz=' + TZ), t = d.totals;
  return h('div', { class: 'content' },
    h('div', { class: 'kpis' }, kpi('إجمالي المبيعات', money(t.sales), 'chart'), kpi('الطلبات الجديدة', t.new_orders, 'orders'), kpi('إجمالي الطلبات', t.orders, 'cart'), kpi('العملاء', t.customers, 'users'), kpi('المنتجات', t.products, 'box'), kpi('غير متوفرة', t.out_of_stock, 'box', t.out_of_stock > 0)),
    h('div', { class: 'grid2' },
      h('div', { class: 'card' }, h('h2', {}, 'أداء المبيعات — آخر 14 يومًا'), barChart(d.series)),
      h('div', { class: 'card' }, h('h2', {}, 'أفضل المنتجات'), d.top_products.length ? h('div', { style: { display: 'grid', gap: '12px' } }, d.top_products.map((p, i) => h('div', { class: 'row sb' }, h('span', {}, `${i + 1}. ${p.name}`), h('b', {}, money(p.sales))))) : h('div', { class: 'empty' }, 'ستظهر هنا بعد أول مبيعات'), d.low_stock.length ? [h('h3', { style: { margin: '20px 0 10px' } }, 'مخزون منخفض'), d.low_stock.map((p) => h('div', { class: 'row sb' }, h('span', {}, p.name), h('span', { class: 'pill bad' }, p.quantity)))] : null)),
    h('div', { class: 'card' }, h('div', { class: 'row sb' }, h('h2', {}, 'آخر الطلبات'), h('a', { class: 'btn btn-ghost btn-sm', href: '#/orders' }, 'كل الطلبات')),
      table(['رقم الطلب', 'العميل', 'الإجمالي', 'الحالة', 'التاريخ'], d.latest.map((o) => h('tr', { class: 'click', onclick: () => openOrder(o.id) }, h('td', { dir: 'ltr' }, o.order_no), h('td', {}, o.customer_name), h('td', {}, money(o.total_minor)), h('td', {}, pill(o.status)), h('td', {}, fmtDate(o.created_at)))), 'لا توجد طلبات بعد')));
}

/* ---------- الطلبات ---------- */
export async function openOrder(id, onChange) {
  const r = await api('/api/admin/orders/' + id), o = r.order;
  const body = h('div', { style: { display: 'grid', gap: '16px' } });
  const m = modal(`طلب ${o.order_no}`, body, { wide: true });
  const final = o.status === 'cancelled' || o.status === 'delivered';
  const stSel = select(Object.entries(r.statuses).filter(([k]) => k !== 'cancelled'), o.status), note = input({ placeholder: 'ملاحظة داخلية (اختياري)' });
  body.append(
    h('div', { class: 'row sb' }, pill(o.status), h('div', { class: 'row' }, h('a', { class: 'btn btn-ghost btn-sm', href: `/admin/invoice.html?id=${o.id}`, target: '_blank' }, icon('print'), 'طباعة الفاتورة'))),
    h('div', { class: 'form-grid' },
      h('div', { class: 'card', style: { background: '#f7f8fc' } }, h('h3', {}, 'بيانات العميل'), h('div', {}, o.customer_name), h('div', {}, h('a', { class: 'pill', href: 'tel:' + o.phone, dir: 'ltr' }, o.phone), o.alt_phone ? h('a', { class: 'pill gray', href: 'tel:' + o.alt_phone, dir: 'ltr', style: { marginInlineStart: '6px' } }, o.alt_phone) : null), h('p', { style: { marginBottom: 0 } }, `${o.address}${o.area ? ' — ' + o.area : ''}`), o.notes ? h('p', { class: 'hint' }, 'ملاحظات العميل: ' + o.notes) : null),
      h('div', { class: 'card', style: { background: '#f7f8fc' } }, h('h3', {}, 'الدفع والإجمالي'), h('div', { class: 'row sb' }, 'طريقة الدفع', h('b', {}, (ctx.settings.commerce.payment_methods.find((p) => p.id === o.payment_method)?.label) || o.payment_method)), h('div', { class: 'row sb' }, 'المجموع', money(o.subtotal_minor)), h('div', { class: 'row sb' }, 'التوصيل', money(o.delivery_minor)), h('div', { class: 'row sb', style: { fontWeight: 700, fontSize: '18px' } }, 'الإجمالي', money(o.total_minor)))),
    table(['المنتج', 'الكمية', 'السعر', 'الإجمالي'], r.items.map((i) => h('tr', {}, h('td', {}, i.name, i.options_text ? h('div', { class: 'hint' }, i.options_text) : null), h('td', {}, `${i.qty} ${i.unit_label || ''}`), h('td', {}, money(i.unit_price_minor)), h('td', {}, money(i.line_total_minor))))),
    final ? h('div', { class: 'hint' }, o.status === 'cancelled' ? `الطلب ملغي${o.cancel_reason ? ' — ' + o.cancel_reason : ''}. أُعيد المخزون تلقائيًا.` : 'الطلب مُسلَّم ولا يمكن تغيير حالته.')
      : h('div', { class: 'card', style: { background: '#f7f8fc' } }, h('h3', {}, 'تغيير الحالة'), h('div', { class: 'row' }, h('div', { style: { minWidth: '200px' } }, stSel), h('div', { class: 'grow' }, note), h('button', { class: 'btn btn-primary', onclick: (e) => guard(async () => { await api(`/api/admin/orders/${id}/status`, { method: 'PATCH', body: { status: stSel.value, note: note.value } }); toast('تم تحديث الحالة', 'ok'); m.close(); onChange?.(); }, e.currentTarget) }, 'تحديث'), h('button', { class: 'btn btn-danger', onclick: async () => { const reason = prompt('سبب الإلغاء؟ (سيُعاد المخزون تلقائيًا)'); if (reason === null) return; await guard(async () => { await api(`/api/admin/orders/${id}/cancel`, { method: 'POST', body: { reason } }); toast('تم إلغاء الطلب وإعادة المخزون', 'ok'); m.close(); onChange?.(); }); } }, 'إلغاء الطلب'))),
    h('div', {}, h('h3', { style: { marginBottom: '8px' } }, 'سجل العمليات'), h('div', { style: { display: 'grid', gap: '6px' } }, r.events.map((e) => h('div', { class: 'row', style: { fontSize: '14px' } }, pill(e.status), h('span', {}, e.note || ''), h('span', { class: 'hint', style: { marginInlineStart: 'auto' } }, `${e.actor === 'admin' ? 'الإدارة' : e.actor === 'customer' ? 'العميل' : 'النظام'} • ${fmtDate(e.created_at)}`))))));
}
export async function orders() {
  const st = { status: '', q: '', from: '', to: '', page: 1 };
  const root = h('div', { class: 'content' }), tabs = h('div', { class: 'tabs' }), box = h('div', { class: 'card' });
  const f = {
    q: input({ placeholder: 'بحث برقم الطلب أو الاسم أو الهاتف', oninput: debounce((e) => { st.q = e.target.value; st.page = 1; load(); }, 300) }),
    from: input({ type: 'date', onchange: (e) => { st.from = e.target.value; st.page = 1; load(); } }), to: input({ type: 'date', onchange: (e) => { st.to = e.target.value; st.page = 1; load(); } }),
  };
  root.append(tabs, h('div', { class: 'card' }, h('div', { class: 'row' }, h('div', { class: 'grow', style: { minWidth: '220px' } }, f.q), h('div', { class: 'row' }, h('label', { class: 'hint' }, 'من'), f.from, h('label', { class: 'hint' }, 'إلى'), f.to))), box);
  async function load() {
    const sp = new URLSearchParams({ page: st.page }); ['status', 'q', 'from', 'to'].forEach((k) => st[k] && sp.set(k, st[k]));
    let r; try { r = await api('/api/admin/orders?' + sp); } catch (e) { toast(errMsg(e), 'err'); return; }
    const total = Object.values(r.counts).reduce((a, b) => a + b, 0);
    tabs.replaceChildren(h('button', { class: 'tab' + (!st.status ? ' on' : ''), onclick: () => { st.status = ''; st.page = 1; load(); } }, 'الكل', h('small', {}, total)), ...Object.entries(STATUS).map(([k, l]) => h('button', { class: 'tab' + (st.status === k ? ' on' : ''), onclick: () => { st.status = k; st.page = 1; load(); } }, l, h('small', {}, r.counts[k] || 0))));
    box.replaceChildren(table(['رقم الطلب', 'العميل', 'الهاتف', 'المنطقة', 'المنتجات', 'الإجمالي', 'الحالة', 'التاريخ'], r.orders.map((o) => h('tr', { class: 'click', onclick: () => openOrder(o.id, load) }, h('td', { dir: 'ltr' }, o.order_no), h('td', {}, o.customer_name), h('td', { dir: 'ltr' }, o.phone), h('td', {}, o.area || '—'), h('td', {}, o.items_count), h('td', {}, money(o.total_minor)), h('td', {}, pill(o.status)), h('td', {}, fmtDate(o.created_at)))), 'لا توجد طلبات مطابقة'), pager(r.page, r.pages, (p) => { st.page = p; load(); }));
  }
  await load(); return root;
}

/* ---------- العملاء ---------- */
export async function customers() {
  let q = '', page = 1; const box = h('div', { class: 'card' });
  const root = h('div', { class: 'content' }, h('div', { class: 'card' }, input({ placeholder: 'بحث بالاسم أو الهاتف', oninput: debounce((e) => { q = e.target.value; page = 1; load(); }, 300) })), box);
  async function load() {
    const r = await api(`/api/admin/customers?page=${page}&q=${encodeURIComponent(q)}`);
    box.replaceChildren(table(['الاسم', 'الهاتف', 'العنوان', 'عدد الطلبات', 'إجمالي المشتريات', 'تاريخ التسجيل'], r.customers.map((c) => h('tr', { class: 'click', onclick: () => detail(c.id) }, h('td', {}, c.name), h('td', { dir: 'ltr' }, c.phone), h('td', {}, c.address || '—'), h('td', {}, c.orders_count), h('td', {}, money(c.total_spent_minor)), h('td', {}, fmtDate(c.created_at)))), 'لا يوجد عملاء مسجلون بعد'), pager(r.page, r.pages, (p) => { page = p; load(); }));
  }
  async function detail(id) {
    const r = await api('/api/admin/customers/' + id);
    modal(r.customer.name, [h('div', { class: 'row' }, h('a', { class: 'pill', dir: 'ltr', href: 'tel:' + r.customer.phone }, r.customer.phone), r.customer.alt_phone && h('span', { class: 'pill gray', dir: 'ltr' }, r.customer.alt_phone)),
      h('h3', {}, 'العناوين'), r.addresses.length ? r.addresses.map((a) => h('div', {}, `${a.label ? a.label + ': ' : ''}${a.address}${a.area ? ' — ' + a.area : ''}`)) : h('div', { class: 'hint' }, 'لا توجد عناوين'),
      h('h3', {}, 'الطلبات'), table(['الطلب', 'الحالة', 'الإجمالي', 'التاريخ'], r.orders.map((o) => h('tr', { class: 'click', onclick: () => openOrder(o.id) }, h('td', { dir: 'ltr' }, o.order_no), h('td', {}, pill(o.status)), h('td', {}, money(o.total_minor)), h('td', {}, fmtDate(o.created_at)))), 'لا توجد طلبات')], { wide: true });
  }
  await load(); return root;
}

/* ---------- التقارير ---------- */
export async function reports() {
  const today = new Date().toISOString().slice(0, 10), ago = new Date(Date.now() - 29 * 864e5).toISOString().slice(0, 10);
  const st = { from: ago, to: today }, out = h('div', { style: { display: 'grid', gap: '16px' } });
  const root = h('div', { class: 'content' }, h('div', { class: 'card row' }, h('label', { class: 'hint' }, 'من'), input({ type: 'date', value: st.from, onchange: (e) => { st.from = e.target.value; load(); } }), h('label', { class: 'hint' }, 'إلى'), input({ type: 'date', value: st.to, onchange: (e) => { st.to = e.target.value; load(); } }),
    ...[['اليوم', 0], ['7 أيام', 6], ['30 يومًا', 29], ['90 يومًا', 89]].map(([l, d]) => h('button', { class: 'btn btn-ghost btn-sm', onclick: () => { st.to = today; st.from = new Date(Date.now() - d * 864e5).toISOString().slice(0, 10); root.querySelectorAll('input[type=date]')[0].value = st.from; root.querySelectorAll('input[type=date]')[1].value = st.to; load(); } }, l))), out);
  async function load() {
    let r; try { r = await api(`/api/admin/reports?from=${st.from}&to=${st.to}&tz=${TZ}`); } catch (e) { toast(errMsg(e), 'err'); return; }
    const t = r.totals;
    out.replaceChildren(
      h('div', { class: 'kpis' }, kpi('إجمالي المبيعات', money(t.sales), 'chart'), kpi('الطلبات الصالحة', t.valid_orders, 'orders'), kpi('متوسط الطلب', money(t.avg_order), 'cart'), kpi('الطلبات الملغاة', `${t.cancelled} (${money(t.cancelled_value)})`, 'close', t.cancelled > 0)),
      h('div', { class: 'card' }, h('h2', {}, 'المبيعات اليومية'), r.daily.length ? barChart(r.daily.map((d) => ({ day: d.day, sales: d.sales })), {}) : h('div', { class: 'empty' }, 'لا مبيعات في هذه الفترة')),
      h('div', { class: 'card' }, h('h2', {}, 'المبيعات الشهرية (آخر 12 شهرًا)'), r.monthly.length ? barChart(r.monthly.map((d) => ({ day: d.month, sales: d.sales })), { label: (d) => d.day }) : h('div', { class: 'empty' }, 'لا بيانات')),
      h('div', { class: 'grid2', style: { gridTemplateColumns: '1fr 1fr' } },
        h('div', { class: 'card' }, h('h2', {}, 'المنتجات الأكثر مبيعًا'), table(['المنتج', 'الكمية', 'المبيعات'], r.top_products.map((p) => h('tr', {}, h('td', {}, p.name), h('td', {}, p.qty), h('td', {}, money(p.sales)))), 'لا بيانات')),
        h('div', { class: 'card' }, h('h2', {}, 'الأقسام الأكثر طلبًا'), table(['القسم', 'الكمية', 'المبيعات'], r.top_categories.map((p) => h('tr', {}, h('td', {}, p.name), h('td', {}, p.qty), h('td', {}, money(p.sales)))), 'لا بيانات'))),
      h('div', { class: 'card' }, h('h2', {}, 'الطلبات الملغاة'), table(['الطلب', 'العميل', 'القيمة', 'السبب', 'التاريخ'], r.cancelled.map((c) => h('tr', {}, h('td', { dir: 'ltr' }, c.order_no), h('td', {}, c.customer_name), h('td', {}, money(c.total_minor)), h('td', {}, c.cancel_reason || '—'), h('td', {}, fmtDate(c.created_at)))), 'لا توجد طلبات ملغاة')));
  }
  await load(); return root;
}
export { table, kpi };
