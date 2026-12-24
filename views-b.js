import { h, icon, api, toast, fmtDate, debounce, ctx, money, pill, field, input, select, check, modal, confirmBox, pager, errMsg, guard, toMinor, fromMinor, mediaPicker, uploadFile, pickFiles } from './core.js';
import { table } from './views-a.js';

const UNITS = [['piece', 'بالقطعة'], ['weight', 'بالوزن'], ['pack', 'بالعبوة'], ['carton', 'بالكرتونة'], ['custom', 'وحدة مخصصة']];

/* ---------- المنتجات ---------- */
export async function products() {
  const st = { q: '', category: '', filter: '', page: 1 }; const box = h('div', { class: 'card' });
  const cats = (await api('/api/admin/categories')).categories;
  const root = h('div', { class: 'content' }, h('div', { class: 'card row' },
    h('div', { class: 'grow', style: { minWidth: '200px' } }, input({ placeholder: 'بحث باسم المنتج', oninput: debounce((e) => { st.q = e.target.value; st.page = 1; load(); }, 300) })),
    select([['', 'كل الأقسام'], ...cats.map((c) => [c.id, c.name])], '', { style: { width: 'auto' }, onchange: (e) => { st.category = e.target.value; st.page = 1; load(); } }),
    select([['', 'الكل'], ['out', 'غير متوفر'], ['hidden', 'مخفي']], '', { style: { width: 'auto' }, onchange: (e) => { st.filter = e.target.value; st.page = 1; load(); } }),
    h('button', { class: 'btn btn-primary', onclick: () => productForm(null, cats, load) }, icon('plus'), 'منتج جديد')), box);
  async function load() {
    const sp = new URLSearchParams({ page: st.page }); ['q', 'category', 'filter'].forEach((k) => st[k] && sp.set(k, st[k]));
    const r = await api('/api/admin/products?' + sp);
    box.replaceChildren(table(['', 'المنتج', 'القسم', 'السعر', 'المخزون', 'الحالة', ''], r.products.map((p) => h('tr', {},
      h('td', {}, p.images[0] ? h('img', { class: 'thumb', src: p.images[0].url, alt: '', loading: 'lazy' }) : h('span', { class: 'thumb' }, icon('image'))),
      h('td', {}, h('b', {}, p.name), h('div', { class: 'hint' }, UNITS.find((u) => u[0] === p.unit_type)?.[1])), h('td', {}, p.category_name || '—'),
      h('td', {}, money(p.price_minor), p.compare_price_minor ? h('div', { class: 'hint' }, h('s', {}, money(p.compare_price_minor))) : null),
      h('td', {}, p.track_stock ? h('span', { class: 'pill ' + (p.stock <= 0 ? 'bad' : p.stock <= p.low_threshold ? 'new' : 'ok') }, p.stock) : h('span', { class: 'pill gray' }, 'غير متتبع')),
      h('td', {}, !p.is_active ? h('span', { class: 'pill gray' }, 'مخفي') : !p.is_available ? h('span', { class: 'pill bad' }, 'غير متوفر') : h('span', { class: 'pill ok' }, 'منشور')),
      h('td', {}, h('div', { class: 'row', style: { flexWrap: 'nowrap' } }, h('button', { class: 'btn-icon', 'aria-label': 'تعديل', onclick: () => productForm(p, cats, load) }, icon('edit')), h('button', { class: 'btn-icon', 'aria-label': 'حذف', style: { color: 'var(--danger)' }, onclick: async () => { if (await confirmBox(`حذف المنتج «${p.name}» نهائيًا؟ تبقى الطلبات السابقة محفوظة. لإخفائه فقط ألغِ خيار النشر.`, { okText: 'حذف' })) guard(async () => { await api('/api/admin/products/' + p.id, { method: 'DELETE' }); toast('تم الحذف', 'ok'); load(); }); } }, icon('trash')))))), 'لا توجد منتجات. أضف أول منتج.'), pager(r.page, r.pages, (p) => { st.page = p; load(); }));
  }
  await load(); return root;
}
function productForm(p, cats, done) {
  const isNew = !p;
  const d = { name: '', description: '', category_id: '', price: '', compare: '', unit_type: 'piece', unit_label: '', qty_step: 1, min_qty: 1, max_qty: '', stock: 0, low_threshold: 5, images: [], options: [], is_active: 1, is_available: 1, is_featured: 0, is_highlight: 0, is_suggested: 0, is_today_deal: 0, track_stock: 1, sort_order: 0, slug: '' };
  if (p) Object.assign(d, { ...p, category_id: p.category_id || '', price: fromMinor(p.price_minor), compare: fromMinor(p.compare_price_minor), max_qty: p.max_qty ?? '', images: p.images.map((i) => ({ ...i })), options: structuredClone(p.options).map((o) => ({ ...o, values: o.values.map((v) => ({ ...v, delta: fromMinor(v.delta_minor) })) })), stock: p.stock });
  const bind = (k, extra = {}) => ({ value: d[k], oninput: (e) => { d[k] = e.target.value; }, ...extra });
  const imgBox = h('div', { class: 'imgs' });
  const drawImgs = () => imgBox.replaceChildren(...d.images.map((im, i) => h('div', { class: 'img-tile' + (i === 0 ? ' first' : '') }, h('img', { src: im.url, alt: '' }), h('button', { type: 'button', class: 'x', 'aria-label': 'حذف', onclick: () => { d.images.splice(i, 1); drawImgs(); } }, icon('close')), h('div', { class: 'mv' }, i > 0 && h('button', { type: 'button', 'aria-label': 'تقديم', onclick: () => { [d.images[i - 1], d.images[i]] = [d.images[i], d.images[i - 1]]; drawImgs(); } }, '›'), i < d.images.length - 1 && h('button', { type: 'button', 'aria-label': 'تأخير', onclick: () => { [d.images[i + 1], d.images[i]] = [d.images[i], d.images[i + 1]]; drawImgs(); } }, '‹')))), d.images.length < 10 ? h('button', { type: 'button', class: 'add-tile', onclick: async () => { const sel = await mediaPicker({ multiple: true }); sel.forEach((x) => { if (!d.images.some((i) => i.id === x.id)) d.images.push({ id: x.id, url: x.url }); }); drawImgs(); } }, icon('plus'), 'إضافة صور') : null);
  const optBox = h('div', { style: { display: 'grid', gap: '10px' } });
  const drawOpts = () => optBox.replaceChildren(...d.options.map((o, oi) => h('div', { class: 'opt-box' },
    h('div', { class: 'row' }, h('div', { class: 'grow' }, input({ placeholder: 'اسم الخيار (مثل: الحجم)', value: o.name, oninput: (e) => { o.name = e.target.value; } })), check('مطلوب', o.required, (v) => { o.required = v; }), h('button', { type: 'button', class: 'btn-icon', onclick: () => { d.options.splice(oi, 1); drawOpts(); } }, icon('trash'))),
    ...o.values.map((v, vi) => h('div', { class: 'val-row' }, input({ placeholder: 'القيمة (مثل: كبير)', value: v.label, oninput: (e) => { v.label = e.target.value; } }), input({ placeholder: 'فرق السعر', inputmode: 'decimal', value: v.delta ?? '', oninput: (e) => { v.delta = e.target.value; } }), h('button', { type: 'button', class: 'btn-icon', onclick: () => { o.values.splice(vi, 1); drawOpts(); } }, icon('close')))),
    h('button', { type: 'button', class: 'btn btn-ghost btn-sm', onclick: () => { o.values.push({ label: '', delta: '' }); drawOpts(); } }, icon('plus'), 'قيمة'))), d.options.length < 6 ? h('button', { type: 'button', class: 'btn btn-ghost btn-sm', style: { justifySelf: 'start' }, onclick: () => { d.options.push({ name: '', required: false, values: [{ label: '', delta: '' }] }); drawOpts(); } }, icon('plus'), 'إضافة خيار') : null);
  drawImgs(); drawOpts();
  const unitSel = select(UNITS, d.unit_type, { onchange: (e) => { d.unit_type = e.target.value; if (e.target.value === 'weight') { d.qty_step = 0.25; d.min_qty = 0.25; stepIn.value = 0.25; minIn.value = 0.25; } } });
  const stepIn = input(bind('qty_step', { type: 'number', step: 'any', min: '0.001' })), minIn = input(bind('min_qty', { type: 'number', step: 'any', min: '0.001' }));
  const stockIn = input({ type: 'number', step: 'any', min: '0', value: d.stock, oninput: (e) => { d.stock = e.target.value; } });
  const flags = [['is_active', 'منشور'], ['is_available', 'متوفر للبيع'], ['is_featured', 'مختارات المتجر'], ['is_highlight', 'منتج مميز'], ['is_suggested', 'مقترح'], ['is_today_deal', 'عرض اليوم'], ['track_stock', 'تتبّع المخزون']];
  const body = h('form', { style: { display: 'grid', gap: '16px' }, onsubmit: (e) => e.preventDefault() },
    h('div', { class: 'form-grid' }, field('اسم المنتج *', input(bind('name', { required: true, maxlength: 120 })), null, 'full'),
      field('القسم', select([['', 'بدون قسم'], ...cats.map((c) => [c.id, c.name])], d.category_id, { onchange: (e) => { d.category_id = e.target.value; } })),
      field('وحدة البيع', unitSel), field('اسم الوحدة (يظهر للعميل)', input(bind('unit_label', { placeholder: 'كجم، علبة…', maxlength: 20 }))), field('السعر *', input(bind('price', { inputmode: 'decimal', placeholder: '0.00' })), `بـ ${ctx.settings.commerce.currency}`),
      field('السعر السابق (قبل الخصم)', input(bind('compare', { inputmode: 'decimal' })), 'اتركه فارغًا إن لم يوجد'), field('خطوة الزيادة', stepIn, 'مثال 0.25 للوزن'), field('أقل كمية', minIn), field('أكبر كمية', input(bind('max_qty', { type: 'number', step: 'any', min: '0' })), 'اختياري')),
    field('الوصف', h('textarea', { class: 'textarea', maxlength: 4000, value: d.description, oninput: (e) => { d.description = e.target.value; } })),
    field('الصور (الأولى هي الرئيسية)', imgBox),
    h('div', {}, h('h3', { style: { marginBottom: '8px' } }, 'خيارات المنتج'), optBox),
    isNew ? h('div', { class: 'form-grid' }, field('المخزون الافتتاحي', stockIn), field('حد تنبيه المخزون المنخفض', input(bind('low_threshold', { type: 'number', min: '0', step: 'any' })))) : stockSection(p, () => done()),
    h('div', { class: 'checks' }, flags.map(([k, l]) => check(l, d[k], (v) => { d[k] = v ? 1 : 0; }))),
    h('div', { class: 'form-grid' }, field('الترتيب (الأصغر أولًا)', input(bind('sort_order', { type: 'number' }))), field('الرابط المختصر (اختياري)', input(bind('slug', { dir: 'ltr' })))));
  const save = h('button', { class: 'btn btn-primary', onclick: (e) => guard(async () => {
    const price = toMinor(d.price); if (!d.name.trim() || Number.isNaN(price) || d.price === '') return toast('أدخل اسم المنتج وسعره', 'err');
    const compare = d.compare === '' ? null : toMinor(d.compare);
    const payload = { name: d.name, description: d.description, category_id: d.category_id || null, price_minor: price, compare_price_minor: compare, unit_type: d.unit_type, unit_label: d.unit_label, qty_step: Number(d.qty_step), min_qty: Number(d.min_qty), max_qty: d.max_qty === '' ? null : Number(d.max_qty),
      images: d.images.map((i) => i.id), options: d.options.map((o) => ({ name: o.name, required: o.required, values: o.values.map((v) => ({ label: v.label, delta_minor: v.delta === '' || v.delta == null ? 0 : toMinor(v.delta) })) })),
      ...Object.fromEntries(flags.map(([k]) => [k, d[k]])), sort_order: Number(d.sort_order) || 0, slug: d.slug || undefined, low_threshold: Number(d.low_threshold) };
    if (isNew) payload.stock = Number(d.stock) || 0;
    await api(isNew ? '/api/admin/products' : '/api/admin/products/' + p.id, { method: isNew ? 'POST' : 'PUT', body: payload });
    toast(isNew ? 'تمت إضافة المنتج' : 'تم حفظ التعديلات', 'ok'); m.close(); done();
  }, e.currentTarget) }, 'حفظ');
  const m = modal(isNew ? 'منتج جديد' : 'تعديل المنتج', body, { wide: true, foot: [h('button', { class: 'btn btn-ghost', onclick: () => m.close() }, 'إلغاء'), save] });
}
function stockSection(p, refresh) {
  const cur = h('b', {}, p.stock), qty = input({ type: 'number', step: 'any', placeholder: 'الكمية' }), note = input({ placeholder: 'ملاحظة (توريد، جرد…)' }), log = h('div', { class: 'hint' });
  const apply = (mode) => guard(async () => { const q = Number(qty.value); if (Number.isNaN(q) || qty.value === '') return toast('أدخل الكمية', 'err'); const r = await api(`/api/admin/products/${p.id}/stock`, { method: 'POST', body: { mode, quantity: q, note: note.value } }); cur.textContent = r.stock; qty.value = ''; toast('تم تحديث المخزون', 'ok'); loadLog(); });
  const loadLog = async () => { const { movements } = await api(`/api/admin/products/${p.id}/movements`); log.replaceChildren(...movements.slice(0, 6).map((x) => h('div', {}, `${x.delta > 0 ? '+' : ''}${x.delta} — ${{ initial: 'افتتاحي', sale: 'بيع', order_cancel: 'إلغاء طلب', adjust: 'تعديل' }[x.reason]}${x.note ? ' (' + x.note + ')' : ''} • ${fmtDate(x.created_at)}`))); };
  loadLog();
  return h('div', { class: 'card', style: { background: '#f7f8fc' } }, h('h3', {}, 'المخزون الحالي: ', cur), h('div', { class: 'row' }, h('div', { style: { width: '130px' } }, qty), h('div', { class: 'grow' }, note), h('button', { type: 'button', class: 'btn btn-ghost btn-sm', onclick: () => apply('add') }, 'إضافة/خصم'), h('button', { type: 'button', class: 'btn btn-ghost btn-sm', onclick: () => apply('set') }, 'ضبط الرصيد')), h('p', { class: 'hint', style: { margin: '8px 0 4px' } }, 'استخدم قيمة سالبة مع «إضافة/خصم» لخصم كمية.'), log);
}

/* ---------- الأقسام ---------- */
export async function categories() {
  const box = h('div', { class: 'card' });
  const root = h('div', { class: 'content' }, h('div', { class: 'row sb' }, h('h2', {}, 'الأقسام'), h('button', { class: 'btn btn-primary', onclick: () => form(null) }, icon('plus'), 'قسم جديد')), box);
  async function load() {
    const { categories: cs } = await api('/api/admin/categories');
    box.replaceChildren(table(['', 'القسم', 'المنتجات', 'الترتيب', 'الحالة', ''], cs.map((c) => h('tr', {}, h('td', {}, c.image ? h('img', { class: 'thumb', src: c.image, alt: '' }) : h('span', { class: 'thumb' }, icon('image'))), h('td', {}, h('b', {}, c.name), h('div', { class: 'hint' }, c.description)), h('td', {}, c.product_count), h('td', {}, c.sort_order), h('td', {}, h('span', { class: 'pill ' + (c.is_active ? 'ok' : 'gray') }, c.is_active ? 'مفعّل' : 'معطّل')),
      h('td', {}, h('div', { class: 'row', style: { flexWrap: 'nowrap' } }, h('button', { class: 'btn-icon', 'aria-label': 'تعديل', onclick: () => form(c) }, icon('edit')), h('button', { class: 'btn-icon', 'aria-label': 'حذف', style: { color: 'var(--danger)' }, onclick: () => del(c) }, icon('trash')))))), 'لا توجد أقسام بعد'));
  }
  async function del(c) {
    try { if (await confirmBox(`حذف القسم «${c.name}»؟`, { okText: 'حذف' })) { await api('/api/admin/categories/' + c.id, { method: 'DELETE' }); toast('تم الحذف', 'ok'); load(); } }
    catch (e) { if (e.code === 'has_products' && await confirmBox(e.message + ' هل تريد المتابعة؟', { okText: 'حذف رغم ذلك' })) { await api('/api/admin/categories/' + c.id + '?force=1', { method: 'DELETE' }); toast('تم الحذف', 'ok'); load(); } else if (e.code !== 'has_products') toast(errMsg(e), 'err'); }
  }
  function form(c) {
    const d = { name: c?.name || '', description: c?.description || '', image_id: c?.image_id || null, sort_order: c?.sort_order || 0, is_active: c ? c.is_active : 1 };
    const body = [field('اسم القسم *', input({ value: d.name, maxlength: 60, oninput: (e) => { d.name = e.target.value; } })), field('الوصف', input({ value: d.description, maxlength: 300, oninput: (e) => { d.description = e.target.value; } })),
      (async () => { const { imageField } = await import('./core.js'); return imageField('الصورة', d.image_id, (v) => { d.image_id = v; }); })(), field('الترتيب', input({ type: 'number', value: d.sort_order, oninput: (e) => { d.sort_order = Number(e.target.value) || 0; } })), check('مفعّل (يظهر في المتجر)', d.is_active, (v) => { d.is_active = v ? 1 : 0; })];
    import('./core.js').then(({ imageField }) => { holder.replaceChildren(imageField('الصورة', d.image_id, (v) => { d.image_id = v; })); });
    const holder = h('div', {});
    const m = modal(c ? 'تعديل القسم' : 'قسم جديد', [body[0], body[1], holder, body[3], body[4]], { foot: [h('button', { class: 'btn btn-ghost', onclick: () => m.close() }, 'إلغاء'), h('button', { class: 'btn btn-primary', onclick: (e) => guard(async () => { await api(c ? '/api/admin/categories/' + c.id : '/api/admin/categories', { method: c ? 'PUT' : 'POST', body: d }); toast('تم الحفظ', 'ok'); m.close(); load(); }, e.currentTarget) }, 'حفظ')] });
  }
  await load(); return root;
}

/* ---------- العروض ---------- */
export async function offers() {
  const box = h('div', { class: 'card' });
  const root = h('div', { class: 'content' }, h('div', { class: 'row sb' }, h('h2', {}, 'العروض والتخفيضات'), h('button', { class: 'btn btn-primary', onclick: () => form(null) }, icon('plus'), 'عرض جديد')), box);
  const desc = (o) => o.discount_type === 'percent' ? `${o.value}%` : o.discount_type === 'amount' ? `خصم ${money(o.value)}` : `سعر ${money(o.value)}`;
  async function load() {
    const { offers: os } = await api('/api/admin/offers');
    box.replaceChildren(table(['العرض', 'يشمل', 'الخصم', 'الفترة', 'الحالة', ''], os.map((o) => h('tr', {}, h('td', {}, h('b', {}, o.title)), h('td', {}, o.product_name ? `منتج: ${o.product_name}` : `قسم: ${o.category_name}`), h('td', {}, desc(o)), h('td', { class: 'hint' }, o.starts_at || o.ends_at ? `${o.starts_at ? fmtDate(o.starts_at) : '…'} ← ${o.ends_at ? fmtDate(o.ends_at) : 'مفتوح'}` : 'دائم'),
      h('td', {}, h('button', { class: 'pill ' + (o.live ? 'ok' : 'gray'), title: 'تفعيل/إيقاف', onclick: () => guard(async () => { await api('/api/admin/offers/' + o.id, { method: 'PATCH', body: { is_active: o.is_active ? 0 : 1 } }); load(); }) }, o.live ? 'يعمل الآن' : o.is_active ? 'مجدول/منتهٍ' : 'موقوف')),
      h('td', {}, h('div', { class: 'row', style: { flexWrap: 'nowrap' } }, h('button', { class: 'btn-icon', 'aria-label': 'تعديل', onclick: () => form(o) }, icon('edit')), h('button', { class: 'btn-icon', 'aria-label': 'حذف', style: { color: 'var(--danger)' }, onclick: async () => { if (await confirmBox('حذف العرض؟', { okText: 'حذف' })) guard(async () => { await api('/api/admin/offers/' + o.id, { method: 'DELETE' }); load(); }); } }, icon('trash')))))), 'لا توجد عروض. أنشئ عرضًا ليظهر في «عروض اليوم».'));
  }
  async function form(o) {
    const [{ products: ps }, { categories: cs }] = await Promise.all([api('/api/admin/products?limit=100'), api('/api/admin/categories')]);
    const local = (iso) => (iso ? new Date(new Date(iso).getTime() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) : '');
    const d = { title: o?.title || '', target: o?.product_id ? 'p' : 'c', product_id: o?.product_id || '', category_id: o?.category_id || '', type: o?.discount_type || 'percent', value: o ? (o.discount_type === 'percent' ? o.value : fromMinor(o.value)) : '', starts: local(o?.starts_at), ends: local(o?.ends_at), active: o ? o.is_active : 1 };
    const tgt = h('div', {}), draw = () => tgt.replaceChildren(d.target === 'p' ? select([['', 'اختر المنتج'], ...ps.map((p) => [p.id, p.name])], d.product_id, { onchange: (e) => { d.product_id = e.target.value; } }) : select([['', 'اختر القسم'], ...cs.map((c) => [c.id, c.name])], d.category_id, { onchange: (e) => { d.category_id = e.target.value; } })); draw();
    const m = modal(o ? 'تعديل العرض' : 'عرض جديد', h('div', { class: 'form-grid' },
      field('عنوان العرض *', input({ value: d.title, oninput: (e) => { d.title = e.target.value; } }), null, 'full'), field('يُطبَّق على', select([['p', 'منتج'], ['c', 'قسم كامل']], d.target, { onchange: (e) => { d.target = e.target.value; draw(); } })), field('الهدف', tgt),
      field('نوع الخصم', select([['percent', 'نسبة مئوية %'], ['amount', 'مبلغ ثابت'], ['price', 'سعر جديد']], d.type, { onchange: (e) => { d.type = e.target.value; } })), field('القيمة *', input({ inputmode: 'decimal', value: d.value, oninput: (e) => { d.value = e.target.value; } }), 'نسبة (1–100) أو مبلغ حسب النوع'),
      field('بداية العرض', input({ type: 'datetime-local', value: d.starts, onchange: (e) => { d.starts = e.target.value; } }), 'اتركه فارغًا للبدء فورًا'), field('نهاية العرض', input({ type: 'datetime-local', value: d.ends, onchange: (e) => { d.ends = e.target.value; } })), h('div', { class: 'full' }, check('مفعّل', d.active, (v) => { d.active = v ? 1 : 0; }))),
      { foot: [h('button', { class: 'btn btn-ghost', onclick: () => m.close() }, 'إلغاء'), h('button', { class: 'btn btn-primary', onclick: (e) => guard(async () => {
        const value = d.type === 'percent' ? Number(d.value) : toMinor(d.value); if (!d.title.trim() || Number.isNaN(value)) return toast('أكمل عنوان العرض وقيمته', 'err');
        await api(o ? '/api/admin/offers/' + o.id : '/api/admin/offers', { method: o ? 'PUT' : 'POST', body: { title: d.title, product_id: d.target === 'p' ? d.product_id || null : null, category_id: d.target === 'c' ? d.category_id || null : null, discount_type: d.type, value, starts_at: d.starts ? new Date(d.starts).toISOString() : null, ends_at: d.ends ? new Date(d.ends).toISOString() : null, is_active: d.active } });
        toast('تم حفظ العرض', 'ok'); m.close(); load(); }, e.currentTarget) }, 'حفظ')] });
  }
  await load(); return root;
}

/* ---------- مكتبة الوسائط ---------- */
export async function media() {
  const box = h('div', {}), meter = h('div', { class: 'card' });
  const root = h('div', { class: 'content' }, h('div', { class: 'row sb' }, h('h2', {}, 'مكتبة الصور'), h('button', { class: 'btn btn-primary', onclick: async (e) => { const btn = e.currentTarget; const files = await pickFiles(true); if (!files.length) return; btn.disabled = true; for (const f of files) { try { await uploadFile(f); toast('تم رفع ' + f.name, 'ok'); } catch (x) { toast(`${f.name}: ${errMsg(x)}`, 'err'); } } btn.disabled = false; load(); } }, icon('up'), 'رفع صور')), meter, box);
  async function load() {
    const r = await api('/api/admin/media?limit=100'), pct = Math.min(100, (r.bytes / r.limits.max_total_bytes) * 100);
    meter.replaceChildren(h('div', { class: 'row sb' }, h('span', {}, `${r.total} صورة — ${(r.bytes / 1048576).toFixed(1)} من ${(r.limits.max_total_bytes / 1048576).toFixed(0)} ميجابايت`), h('span', { class: 'hint' }, `الحد الأقصى للصورة ${(r.limits.max_image_bytes / 1048576).toFixed(1)}MB • تُضغط وتُحوَّل إلى WebP تلقائيًا`)), h('div', { class: 'meter', style: { marginTop: '8px' } }, h('i', { style: { width: pct + '%', background: pct > 85 ? 'var(--danger)' : '' } })));
    box.replaceChildren(r.media.length ? h('div', { class: 'media-grid' }, r.media.map((x) => h('div', { class: 'media-item', onclick: () => detail(x) }, h('img', { src: x.url, alt: x.alt, loading: 'lazy' }), h('small', {}, `${x.width}×${x.height} • ${(x.size / 1024).toFixed(0)}KB`)))) : h('div', { class: 'card empty' }, 'لا توجد صور بعد'));
  }
  function detail(x) {
    const alt = input({ value: x.alt, placeholder: 'وصف الصورة', maxlength: 200 });
    const m = modal('تفاصيل الصورة', [h('img', { src: x.url, alt: x.alt, style: { maxHeight: '320px', objectFit: 'contain', borderRadius: '12px', background: '#eceef5' } }), h('div', { class: 'hint', dir: 'ltr' }, x.url), field('الوصف البديل (للوصولية)', alt), h('div', { class: 'row' },
      h('button', { class: 'btn btn-ghost btn-sm', onclick: (e) => guard(async () => { const [f] = await pickFiles(false); if (!f) return; await uploadFile(f, { replaceId: x.id }); toast('تم استبدال الصورة', 'ok'); m.close(); load(); }, e.currentTarget) }, 'استبدال الملف'),
      h('button', { class: 'btn btn-danger btn-sm', onclick: () => guard(async () => { if (!(await confirmBox('حذف الصورة نهائيًا؟', { okText: 'حذف' }))) return; await api('/api/admin/media/' + x.id, { method: 'DELETE' }); toast('تم الحذف', 'ok'); m.close(); load(); }) }, 'حذف'))], { foot: [h('button', { class: 'btn btn-primary', onclick: (e) => guard(async () => { await api('/api/admin/media/' + x.id, { method: 'PATCH', body: { alt: alt.value } }); toast('تم الحفظ', 'ok'); m.close(); load(); }, e.currentTarget) }, 'حفظ الوصف')] });
  }
  await load(); return root;
}
