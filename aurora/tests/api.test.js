import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp, fx } from './helpers.js';

const A = createApp();
const { call, env } = A;
const ok = (r, s = 200) => { assert.equal(r.status, s, `${r.status}: ${r.text.slice(0, 300)}`); return r.data; };
let cat, p1, p2, img;
const key = () => 'k' + crypto.randomUUID().replace(/-/g, '');
const stock = async (id) => (await env.DB.prepare('SELECT quantity FROM inventory WHERE product_id = ?').bind(id).first()).quantity;
const order = (items, over = {}) => ({ idempotency_key: key(), items, payment_method: 'cod', customer: { name: 'عميل تجريبي', phone: '01012345678', address: 'شارع الاختبار 5', area: '' }, ...over });

test('الأمان: CSRF وحماية الإدارة قبل الإعداد', async () => {
  assert.equal((await call('POST', '/api/admin/login', { body: {}, csrf: false })).status, 403);
  assert.equal((await call('GET', '/api/admin/orders')).status, 401);
  assert.equal((await call('POST', '/api/admin/login', { body: { username: 'a', password: 'b' }, headers: { origin: 'https://evil.example' } })).status, 403);
  assert.equal(ok(await call('GET', '/api/admin/status')).needs_setup, true);
});
test('الإعداد الأول وتسجيل الدخول', async () => {
  assert.equal((await call('POST', '/api/admin/setup', { body: { token: 'wrong', username: 'owner', password: 'long-password-1' } })).status, 403);
  assert.equal((await call('POST', '/api/admin/setup', { body: { token: env.ADMIN_SETUP_TOKEN, username: 'owner', password: 'short' } })).status, 422);
  ok(await call('POST', '/api/admin/setup', { body: { token: env.ADMIN_SETUP_TOKEN, username: 'owner', password: 'long-password-1' } }), 201);
  assert.equal((await call('POST', '/api/admin/setup', { body: { token: env.ADMIN_SETUP_TOKEN, username: 'owner2', password: 'long-password-2' }, jar: 'b' })).status, 409, 'لا يُنشأ مدير ثانٍ');
  assert.equal(ok(await call('GET', '/api/admin/me')).admin.username, 'owner');
  ok(await call('POST', '/api/admin/logout')); assert.equal((await call('GET', '/api/admin/me')).status, 401);
  assert.equal((await call('POST', '/api/admin/login', { body: { username: 'owner', password: 'wrong-password' } })).status, 401);
  ok(await call('POST', '/api/admin/login', { body: { username: 'OWNER', password: 'long-password-1' } }));
  const pw = await env.DB.prepare('SELECT password_hash FROM admin_users').first(); assert.ok(!pw.password_hash.includes('long-password'));
  const s = await env.DB.prepare('SELECT id FROM admin_sessions').first(); assert.equal(s.id.length, 64, 'يخزن SHA-256 للتوكن فقط');
});
test('Rate limiting لتسجيل الدخول', async () => {
  let last; for (let i = 0; i < 10; i++) last = await call('POST', '/api/admin/login', { body: { username: 'rl', password: 'x' }, ip: '9.9.9.9', jar: 'rl' });
  assert.equal(last.status, 429);
});
test('الوسائط: رفع/تحقق/استبدال/حذف', async () => {
  img = ok(await call('POST', '/api/admin/media?alt=اختبار', { raw: fx('a.webp'), headers: { 'content-type': 'image/webp' } }), 201).media;
  assert.equal(img.width, 64);
  assert.equal((await call('POST', '/api/admin/media', { raw: fx('fake.png') })).status, 415, 'يرفض الملف المزيف');
  assert.equal((await call('POST', '/api/admin/media', { raw: fx('wide.png') })).status, 422, 'يرفض الأبعاد الكبيرة');
  assert.equal((await call('POST', '/api/admin/media', { raw: Buffer.alloc(300000, 1) })).status, 413, 'يرفض الحجم الكبير');
  const pub = await call('GET', img.url, { jar: 'anon' }); assert.equal(pub.status, 200); assert.equal(pub.headers.get('content-type'), 'image/webp');
  assert.equal((await call('GET', img.url, { jar: 'anon', headers: { 'if-none-match': pub.headers.get('etag') } })).status, 304);
  ok(await call('PUT', `/api/admin/media/${img.id}`, { raw: fx('a.jpg') }));
  assert.equal((await call('GET', img.url, { jar: 'anon' })).headers.get('content-type'), 'image/jpeg');
  assert.equal((await call('GET', '/api/media/zzzz', { jar: 'anon' })).status, 404);
  const extra = ok(await call('POST', '/api/admin/media', { raw: fx('a.png') }), 201).media;
  ok(await call('DELETE', `/api/admin/media/${extra.id}`)); assert.equal(env.MEDIA_KV.m.has(`img/${extra.id}`), false);
});
test('الأقسام والمنتجات (CRUD + تحقق)', async () => {
  assert.equal((await call('POST', '/api/admin/categories', { body: { name: 'x' } })).status, 422);
  cat = ok(await call('POST', '/api/admin/categories', { body: { name: 'مشروبات', image_id: img.id } }), 201).category;
  p1 = ok(await call('POST', '/api/admin/products', { body: { name: 'بن برازيلي', description: 'تحميص وسط', category_id: cat.id, price_minor: 10000, compare_price_minor: 12500, unit_type: 'weight', qty_step: 0.25, min_qty: 0.25, images: [img.id], stock: 10, options: [{ name: 'الطحن', required: true, values: [{ label: 'حبوب', delta_minor: 0 }, { label: 'ناعم', delta_minor: 300 }] }], is_featured: 1 } }), 201).product;
  p2 = ok(await call('POST', '/api/admin/products', { body: { name: 'كوب زجاجي', category_id: cat.id, price_minor: 4500, stock: 3, unit_type: 'piece' } }), 201).product;
  assert.equal((await call('POST', '/api/admin/products', { body: { name: 'سالب', price_minor: -5 } })).status, 422);
  assert.equal((await call('POST', '/api/admin/products', { body: { name: 'صورة وهمية', price_minor: 5, images: ['0'.repeat(24)] } })).status, 422);
  assert.equal(p1.stock, 10);
  ok(await call('PUT', `/api/admin/products/${p2.id}`, { body: { name: 'كوب زجاجي كبير', category_id: cat.id, price_minor: 5000, unit_type: 'piece' } }));
  assert.equal(ok(await call('GET', `/api/admin/products/${p2.id}`)).product.price_minor, 5000);
  const dup = ok(await call('POST', '/api/admin/products', { body: { name: 'بن برازيلي', price_minor: 1 } }), 201).product; assert.notEqual(dup.slug, p1.slug);
  ok(await call('DELETE', `/api/admin/products/${dup.id}`));
});
test('الواجهة العامة: القوائم والبحث والصفحة والعروض', async () => {
  const a = { jar: 'anon' };
  const list = ok(await call('GET', '/api/products', a)); assert.equal(list.total, 2);
  assert.equal(ok(await call('GET', '/api/products?q=' + encodeURIComponent('برازيلى'), a)).total, 1, 'بحث مطبّع');
  assert.equal(ok(await call('GET', '/api/products?q=%25', a)).total, 0, 'LIKE wildcard مُهرَّب');
  assert.equal(ok(await call('GET', `/api/products?category=${cat.slug}`, a)).total, 2);
  const d = ok(await call('GET', `/api/products/${encodeURIComponent(p1.slug)}`, a));
  assert.equal(d.product.price_minor, 10000); assert.equal(d.product.discount_percent, 20); assert.equal(d.related.length, 1); assert.equal(d.product.max_orderable, 10);
  assert.equal((await call('GET', '/api/products/nope', a)).status, 404);
  const home = ok(await call('GET', '/api/home', a)); assert.ok(home.sections.find((s) => s.id === 'featured').items.length === 1);
  // عرض نسبة على القسم
  ok(await call('POST', '/api/admin/offers', { body: { title: 'خصم القسم', category_id: cat.id, discount_type: 'percent', value: 10, is_active: 1 } }), 201);
  assert.equal(ok(await call('GET', `/api/products/${p2.slug}`, a)).product.price_minor, 4500);
  assert.equal(ok(await call('GET', '/api/products?section=deals', a)).total, 2);
  assert.equal((await call('POST', '/api/admin/offers', { body: { title: 'x1', product_id: p1.id, discount_type: 'percent', value: 150 } })).status, 422);
  assert.equal((await call('POST', '/api/admin/offers', { body: { title: 'x1', product_id: p1.id, discount_type: 'amount', value: 5, starts_at: '2030-01-02', ends_at: '2030-01-01' } })).status, 422);
  // عرض منتهٍ لا يؤثر
  ok(await call('POST', '/api/admin/offers', { body: { title: 'قديم', product_id: p1.id, discount_type: 'price', value: 1, starts_at: '2020-01-01', ends_at: '2020-01-02' } }), 201);
  assert.equal(ok(await call('GET', `/api/products/${p1.slug}`, a)).product.price_minor, 9000);
});
test('السلة: التحقق من السيرفر', async () => {
  const q = ok(await call('POST', '/api/cart/quote', { body: { items: [{ product_id: p1.id, qty: 1.5, options: { 'الطحن': 'ناعم' } }, { product_id: p2.id, qty: 2 }] } }));
  assert.equal(q.cart.issues.length, 0); assert.equal(q.cart.lines[0].unit_price_minor, 9300); assert.equal(q.cart.subtotal_minor, 13950 + 9000, 'خصم القسم 10% مطبّق على الكوب');
  const bad = ok(await call('POST', '/api/cart/quote', { body: { items: [{ product_id: p2.id, qty: 9 }] } })).cart;
  assert.equal(bad.issues[0].code, 'stock');
  assert.equal((await call('POST', '/api/cart/quote', { body: { items: [] } })).status, 422);
});
test('Checkout: إنشاء الطلب وخصم المخزون ومنع التكرار والتجاوز', async () => {
  const items = [{ product_id: p1.id, qty: 2, options: { 'الطحن': 'حبوب' } }, { product_id: p2.id, qty: 2 }];
  assert.equal((await call('POST', '/api/orders', { body: order(items, { idempotency_key: 'short' }) })).status, 422);
  assert.equal((await call('POST', '/api/orders', { body: order(items, { payment_method: 'visa' }) })).status, 422);
  assert.equal((await call('POST', '/api/orders', { body: order(items, { customer: { name: 'أ', phone: '1', address: 'x' } }) })).status, 422);
  const k = key();
  const body = order(items, { idempotency_key: k, expected_total_minor: 18000 + 9000 });
  const r = ok(await call('POST', '/api/orders', { body }), 201).order;
  assert.match(r.order_no, /^\d{6}-[A-Z0-9]{5}$/); assert.equal(r.total_minor, 27000); assert.equal(r.status, 'new'); assert.equal(r.items.length, 2);
  assert.equal(await stock(p1.id), 8); assert.equal(await stock(p2.id), 1);
  const again = ok(await call('POST', '/api/orders', { body })); assert.equal(again.duplicate, true); assert.equal(again.order.order_no, r.order_no);
  assert.equal((await env.DB.prepare('SELECT COUNT(*) AS n FROM orders').first()).n, 1, 'لا طلب مكرر'); assert.equal(await stock(p2.id), 1, 'لا خصم مكرر');
  // تجاوز المخزون: يفشل كاملًا ولا يترك أثرًا
  const over = await call('POST', '/api/orders', { body: order([{ product_id: p1.id, qty: 1, options: { 'الطحن': 'حبوب' } }, { product_id: p2.id, qty: 2 }]) });
  assert.equal(over.status, 409); assert.equal(await stock(p1.id), 8); assert.equal((await env.DB.prepare('SELECT COUNT(*) AS n FROM orders').first()).n, 1);
  // تغيّر السعر المتوقع
  const pc = await call('POST', '/api/orders', { body: order([{ product_id: p1.id, qty: 1, options: { 'الطحن': 'حبوب' } }], { expected_total_minor: 1 }) });
  assert.equal(pc.status, 409); assert.equal(pc.data.error.code, 'price_changed');
  // تجاوز على مستوى القيد (محاكاة سباق): الـ CHECK يمنع السالب حتى لو تجاوزنا فحص التطبيق
  await assert.rejects(() => env.DB.prepare('UPDATE inventory SET quantity = quantity - 100 WHERE product_id = ?').bind(p2.id).run(), /CHECK/);
  A.orderNo = r.order_no; A.orderId = (await env.DB.prepare('SELECT id FROM orders').first()).id;
});
test('الطلب: الحالات والإلغاء وإعادة المخزون مرة واحدة', async () => {
  const id = A.orderId;
  const list = ok(await call('GET', '/api/admin/orders?status=new')); assert.equal(list.total, 1); assert.equal(list.counts.new, 1);
  assert.equal(ok(await call('GET', '/api/admin/orders?q=0101234')).total, 1);
  assert.equal((await call('PATCH', `/api/admin/orders/${id}/status`, { body: { status: 'bogus' } })).status, 422);
  ok(await call('PATCH', `/api/admin/orders/${id}/status`, { body: { status: 'preparing', note: 'بدأ التجهيز' } }));
  assert.equal(ok(await call('GET', `/api/admin/orders/${id}`)).events.length, 2);
  ok(await call('POST', `/api/admin/orders/${id}/cancel`, { body: { reason: 'طلب العميل' } }));
  assert.equal(await stock(p1.id), 10); assert.equal(await stock(p2.id), 3);
  ok(await call('POST', `/api/admin/orders/${id}/cancel`, { body: { reason: 'مرة ثانية' } }));
  assert.equal(await stock(p1.id), 10, 'لا إعادة مخزون مكررة'); assert.equal(await stock(p2.id), 3);
  assert.equal((await env.DB.prepare("SELECT COUNT(*) AS n FROM inventory_movements WHERE reason = 'order_cancel'").first()).n, 2);
  assert.equal((await env.DB.prepare('SELECT sold_count FROM products WHERE id = ?').bind(p1.id).first()).sold_count, 0);
  assert.equal((await call('PATCH', `/api/admin/orders/${id}/status`, { body: { status: 'new' } })).status, 409, 'الملغي نهائي');
  assert.equal(ok(await call('GET', `/api/admin/orders/${id}`)).events.filter((e) => e.status === 'cancelled').length, 1);
});
test('التتبع العام', async () => {
  const a = { jar: 'anon' };
  const t = ok(await call('GET', `/api/orders/track?order_no=${A.orderNo.toLowerCase()}&phone=${encodeURIComponent('٠١٠١٢٣٤٥٦٧٨')}`, a));
  assert.equal(t.order.status, 'cancelled'); assert.equal(t.order.events.length >= 2, true);
  assert.equal((await call('GET', `/api/orders/track?order_no=${A.orderNo}&phone=01099999999`, a)).status, 404);
  assert.ok(!('customer_id' in t.order) && !('idempotency_key' in t.order));
});
test('حسابات العملاء: تسجيل، عناوين، طلبات، إعادة الطلب، إلغاء', async () => {
  const c = { jar: 'cust' };
  assert.equal((await call('GET', '/api/account/me', c)).status, 401);
  assert.equal(ok(await call('GET', '/api/account/session', c)).customer, null, 'الزائر بدون 401');
  assert.equal((await call('POST', '/api/account/register', { ...c, body: { name: 'منى', phone: '01155550000', password: '123' } })).status, 422);
  ok(await call('POST', '/api/account/register', { ...c, body: { name: 'منى', phone: '01155550000', password: 'password-ok-1' } }), 201);
  assert.equal((await call('POST', '/api/account/register', { jar: 'c2', body: { name: 'منى', phone: '01155550000', password: 'password-ok-1' } })).status, 409);
  ok(await call('POST', '/api/account/addresses', { ...c, body: { label: 'المنزل', address: 'عنوان المنزل 12', area: '' } }), 201);
  const o = ok(await call('POST', '/api/orders', { ...c, body: order([{ product_id: p1.id, qty: 1, options: { 'الطحن': 'حبوب' } }], { save_address: true, customer: { name: 'منى', phone: '01155550000', address: 'عنوان جديد 9', area: '' } }) }), 201).order;
  assert.equal(ok(await call('GET', '/api/account/orders', c)).orders.length, 1);
  assert.equal(ok(await call('GET', '/api/account/addresses', c)).addresses.length, 2);
  assert.equal((await call('GET', `/api/account/orders/${o.order_no}`, { jar: 'other' })).status, 401);
  const ro = ok(await call('POST', `/api/account/orders/${o.order_no}/reorder`, c)); assert.equal(ro.items.length, 1);
  assert.equal(await stock(p1.id), 9);
  ok(await call('POST', `/api/account/orders/${o.order_no}/cancel`, c)); assert.equal(await stock(p1.id), 10);
  ok(await call('POST', '/api/account/logout', c)); assert.equal((await call('GET', '/api/account/me', c)).status, 401);
  ok(await call('POST', '/api/account/login', { ...c, body: { phone: '٠١١٥٥٥٥٠٠٠٠', password: 'password-ok-1' } }));
  assert.equal((await call('POST', '/api/account/login', { jar: 'z', body: { phone: '01155550000', password: 'bad-bad-bad' } })).status, 401);
});
test('المخزون اليدوي والتقارير والعملاء والـ Dashboard', async () => {
  ok(await call('POST', `/api/admin/products/${p2.id}/stock`, { body: { mode: 'add', quantity: 5, note: 'توريد' } }));
  assert.equal(await stock(p2.id), 8);
  assert.equal((await call('POST', `/api/admin/products/${p2.id}/stock`, { body: { mode: 'add', quantity: -50 } })).status, 409);
  ok(await call('POST', `/api/admin/products/${p2.id}/stock`, { body: { mode: 'set', quantity: 0 } })); assert.equal(await stock(p2.id), 0);
  const pub = ok(await call('GET', `/api/products/${p2.slug}`, { jar: 'anon' })).product; assert.equal(pub.available, false);
  const bad = await call('POST', '/api/orders', { body: order([{ product_id: p2.id, qty: 1 }]) }); assert.equal(bad.status, 409);
  const o = ok(await call('POST', '/api/orders', { body: order([{ product_id: p1.id, qty: 2, options: { 'الطحن': 'حبوب' } }]) }), 201).order;
  ok(await call('PATCH', `/api/admin/orders/${(await env.DB.prepare('SELECT id FROM orders WHERE order_no = ?').bind(o.order_no).first()).id}/status`, { body: { status: 'delivered' } }));
  const d = ok(await call('GET', '/api/admin/dashboard'));
  assert.equal(d.totals.sales, 18000); assert.equal(d.totals.orders, 3); assert.equal(d.totals.customers, 1); assert.equal(d.totals.out_of_stock, 1); assert.equal(d.series.length, 14);
  assert.equal(d.top_products[0].qty, 2);
  const today = new Date().toISOString().slice(0, 10);
  const r = ok(await call('GET', `/api/admin/reports?from=${today}&to=${today}`));
  assert.equal(r.totals.valid_orders, 1); assert.equal(r.totals.cancelled, 2); assert.equal(r.totals.sales, 18000); assert.equal(r.totals.avg_order, 18000); assert.equal(r.daily[0].sales, 18000);
  assert.equal(r.top_categories[0].name, 'مشروبات'); assert.ok(r.cancelled.length === 2); assert.equal((await call('GET', '/api/admin/reports?from=2020-01-01&to=2026-01-01')).status, 422);
  const cs = ok(await call('GET', '/api/admin/customers')); assert.equal(cs.customers[0].orders_count, 1);
  assert.equal(ok(await call('GET', `/api/admin/customers/${cs.customers[0].id}`)).addresses.length, 2);
  assert.equal((await call('DELETE', `/api/admin/media/${img.id}`)).status, 409, 'صورة مستخدمة');
  assert.equal(ok(await call('GET', `/api/admin/products/${p1.id}/movements`)).movements.length >= 3, true);
});
test('تخصيص الهوية: يُحفظ ويظهر فورًا ويُنظَّف', async () => {
  const w = ok(await call('PUT', '/api/admin/settings', { body: { changes: {
    brand: { name: 'متجر الاختبار', tagline: 'شعار تجريبي', logo: img.id },
    theme: { colors: { primary: '#ff0066' }, font_display: 'Cairo', font_body: 'Tajawal', radius: 20 },
    hero: { slides: [{ title: 'مرحبًا', cta_link: '/c/' + cat.slug, image_desktop: img.id }] },
    commerce: { delivery_areas: [{ name: 'وسط البلد', fee_minor: 2500 }], free_delivery_over_minor: 50000, payment_methods: [{ id: 'cod', label: 'عند الاستلام', enabled: true }, { id: 'wallet', label: 'محفظة', enabled: true, note: '010' }], currency: 'ر.س', currency_code: 'sar' },
  } } }));
  assert.equal(w.settings.brand.name, 'متجر الاختبار');
  const pub = ok(await call('GET', '/api/store', { jar: 'anon' })).settings; assert.equal(pub.theme.colors.primary, '#ff0066'); assert.equal(pub.commerce.currency_code, 'SAR');
  assert.equal((await call('PUT', '/api/admin/settings', { body: { changes: { hero: { slides: [{ cta_link: 'javascript:1' }] } } } })).status, 422);
  assert.equal((await call('PUT', '/api/admin/settings', { body: { changes: { nope: {} } } })).status, 422);
  // مناطق التوصيل تُلزم اختيار منطقة وتحسب الرسوم
  const noArea = ok(await call('POST', '/api/cart/quote', { body: { items: [{ product_id: p1.id, qty: 1, options: { 'الطحن': 'حبوب' } }] } })).cart; assert.ok(noArea.delivery_error);
  const q = ok(await call('POST', '/api/cart/quote', { body: { items: [{ product_id: p1.id, qty: 1, options: { 'الطحن': 'حبوب' } }], area: 'وسط البلد' } })).cart; assert.equal(q.delivery_minor, 2500);
  const wal = ok(await call('POST', '/api/orders', { body: order([{ product_id: p1.id, qty: 1, options: { 'الطحن': 'حبوب' } }], { payment_method: 'wallet', customer: { name: 'عميل', phone: '01000000000', address: 'عنوان طويل', area: 'وسط البلد' } }) }), 201).order;
  assert.equal(wal.delivery_minor, 2500); assert.equal(wal.payment_method, 'wallet');
});
test('XSS: النصوص المخزّنة لا تُحقن في الـ HTML الخام للصفحات', async () => {
  const evil = '</script><img src=x onerror=alert(1)>';
  ok(await call('PUT', '/api/admin/settings', { body: { changes: { brand: { name: evil, tagline: '"><svg onload=1>' } } } }));
  const page = await call('GET', '/', { jar: 'anon', csrf: false });
  assert.equal(page.status, 200); assert.ok(!page.text.includes('<img src=x'), 'لا وسم مُحقَن'); assert.ok(!page.text.includes('<svg onload'));
  assert.ok(page.text.includes('id="aurora-boot"') && page.text.includes('<title>')); assert.match(page.headers.get('content-security-policy'), /script-src 'self'/);
});
test('الصفحات: SEO للمنتج، 404، sitemap، manifest، robots', async () => {
  const a = { jar: 'anon', csrf: false };
  const p = await call('GET', `/p/${encodeURIComponent(p1.slug)}`, a);
  assert.equal(p.status, 200); assert.ok(p.text.includes('application/ld+json') && p.text.includes('"@type":"Product"') && p.text.includes('SAR') && p.text.includes('og:image'));
  assert.equal((await call('GET', '/p/غير-موجود', a)).status, 404);
  assert.equal((await call('GET', '/definitely/missing.png', a)).status, 404);
  const sm = await call('GET', '/sitemap.xml', a); assert.ok(sm.text.includes(encodeURIComponent(p1.slug)));
  const mf = JSON.parse((await call('GET', '/manifest.webmanifest', a)).text); assert.equal(mf.display, 'standalone'); assert.equal(mf.dir, 'rtl'); assert.ok(mf.icons.length >= 3);
  assert.match((await call('GET', '/robots.txt', a)).text, /Disallow: \/admin/);
  assert.equal((await call('GET', '/admin/', a)).status, 200);
});
test('تنظيف الجلسات المنتهية', async () => {
  const { cleanup } = await import('../src/routes/admin.js');
  await env.DB.prepare("INSERT INTO admin_sessions(id, admin_id, expires_at) VALUES('old', 1, '2000-01-01T00:00:00Z')").run();
  await cleanup(env); assert.equal(await env.DB.prepare("SELECT 1 AS x FROM admin_sessions WHERE id = 'old'").first(), null);
});
