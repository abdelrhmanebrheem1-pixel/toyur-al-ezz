// واجهات المتجر العامة: الإعدادات، الكتالوج، السلة، الطلبات، التتبع، الصور
import { json, fail, readJson } from '../lib/http.js';
import { str, int, phone, nowIso } from '../lib/validate.js';
import { getSettings } from '../lib/settings.js';
import { queryProducts, productBySlug, publicCategories, loadCartContext } from '../lib/catalog.js';
import { computeCart, mustBeValid, round3, STATUSES } from '../lib/pricing.js';
import { rateLimit } from '../lib/ratelimit.js';
import { getSessionUserId } from '../lib/auth.js';
import { isUnique, isCheck, placeholders } from '../lib/db.js';
import { getStorage } from '../lib/storage.js';

const ALPHA = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export function newOrderNo() {
  const d = new Date(), p = (n) => String(n).padStart(2, '0');
  const r = [...crypto.getRandomValues(new Uint8Array(5))].map((b) => ALPHA[b % ALPHA.length]).join('');
  return `${String(d.getUTCFullYear()).slice(2)}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}-${r}`;
}
export const phoneTail = (p) => String(p).replace(/\D/g, '').slice(-9);

export async function loadOrder(env, where, value) {
  const o = await env.DB.prepare(`SELECT * FROM orders WHERE ${where} = ?`).bind(value).first();
  if (!o) return null;
  const items = (await env.DB.prepare('SELECT * FROM order_items WHERE order_id = ? ORDER BY id').bind(o.id).all()).results || [];
  const events = (await env.DB.prepare('SELECT status, note, actor, created_at FROM order_events WHERE order_id = ? ORDER BY id').bind(o.id).all()).results || [];
  return { order: o, items, events };
}
export const publicOrder = ({ order: o, items, events }) => ({
  order_no: o.order_no, status: o.status, status_label: STATUSES[o.status], created_at: o.created_at, updated_at: o.updated_at,
  customer_name: o.customer_name, phone: o.phone, alt_phone: o.alt_phone, address: o.address, area: o.area, notes: o.notes,
  payment_method: o.payment_method, subtotal_minor: o.subtotal_minor, discount_minor: o.discount_minor, delivery_minor: o.delivery_minor, total_minor: o.total_minor,
  cancel_reason: o.cancel_reason, can_cancel: o.status === 'new',
  items: items.map((i) => ({ product_id: i.product_id, name: i.name, unit_label: i.unit_label, qty: i.qty, unit_price_minor: i.unit_price_minor, compare_price_minor: i.compare_price_minor, options_text: i.options_text, line_total_minor: i.line_total_minor })),
  events: events.map((e) => ({ status: e.status, label: STATUSES[e.status] || e.status, note: e.note, created_at: e.created_at })),
});

export function parseItems(raw) {
  if (!Array.isArray(raw) || !raw.length) fail(422, 'السلة فارغة', 'empty_cart');
  if (raw.length > 100) fail(422, 'عدد عناصر السلة كبير جدًا', 'validation');
  return raw.map((it) => ({ product_id: int(it?.product_id, { min: 1, label: 'المنتج' }), qty: Number(it?.qty), options: it?.options && typeof it.options === 'object' ? it.options : {} }));
}
const cartView = (cart) => ({ ...cart, lines: cart.lines.map((l) => ({ ...l, image: l.image })) });

export async function quote(env, rawItems, area) {
  const items = parseItems(rawItems);
  const settings = await getSettings(env);
  const ctx = await loadCartContext(env, items.map((i) => i.product_id));
  return { cart: computeCart(items, ctx.products, ctx.offers, settings.commerce, area), settings };
}

// خصم المخزون وإنشاء الطلب في Batch واحد (Atomic): أي فشل يلغي كل شيء
export async function createOrderRecord(env, { cart, customer, customerId, paymentMethod, key }) {
  const agg = new Map(), sold = new Map();
  for (const l of cart.lines) {
    sold.set(l.product_id, round3((sold.get(l.product_id) || 0) + l.qty));
    if (l.stock_tracked) agg.set(l.product_id, round3((agg.get(l.product_id) || 0) + l.qty));
  }
  for (let attempt = 0; attempt < 4; attempt++) {
    const no = newOrderNo();
    const st = [];
    st.push(env.DB.prepare(`INSERT INTO orders(order_no, idempotency_key, customer_id, customer_name, phone, alt_phone, address, area, notes, payment_method, subtotal_minor, discount_minor, delivery_minor, total_minor, status)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?, 'new')`).bind(no, key, customerId, customer.name, customer.phone, customer.alt_phone, customer.address, customer.area, customer.notes, paymentMethod, cart.subtotal_minor, cart.savings_minor, cart.delivery_minor, cart.total_minor));
    for (const l of cart.lines) {
      st.push(env.DB.prepare(`INSERT INTO order_items(order_id, product_id, category_id, name, unit_label, qty, unit_price_minor, compare_price_minor, options_text, options_json, line_total_minor, stock_tracked)
        VALUES((SELECT id FROM orders WHERE order_no = ?),?,?,?,?,?,?,?,?,?,?,?)`).bind(no, l.product_id, l.category_id, l.name, l.unit_label, l.qty, l.unit_price_minor, l.compare_price_minor, l.options_text, JSON.stringify(l.options), l.line_total_minor, l.stock_tracked));
    }
    for (const [pid, qty] of agg) {
      st.push(env.DB.prepare("UPDATE inventory SET quantity = ROUND(quantity - ?, 3), updated_at = strftime('%Y-%m-%dT%H:%M:%SZ','now') WHERE product_id = ?").bind(qty, pid));
      st.push(env.DB.prepare("INSERT INTO inventory_movements(product_id, delta, reason, order_id, note) VALUES(?, ?, 'sale', (SELECT id FROM orders WHERE order_no = ?), 'طلب جديد')").bind(pid, -qty, no));
    }
    for (const [pid, qty] of sold) st.push(env.DB.prepare('UPDATE products SET sold_count = ROUND(sold_count + ?, 3) WHERE id = ?').bind(qty, pid));
    st.push(env.DB.prepare("INSERT INTO order_events(order_id, status, note, actor) VALUES((SELECT id FROM orders WHERE order_no = ?), 'new', 'تم استلام الطلب', 'customer')").bind(no));
    try { await env.DB.batch(st); return no; }
    catch (e) {
      if (isUnique(e, 'orders.order_no')) continue;
      if (isUnique(e, 'idempotency_key')) return { duplicate: true };
      if (isCheck(e)) fail(409, 'نفدت كمية أحد المنتجات أثناء إتمام الطلب. راجع السلة وحاول مجددًا.', 'stock_changed');
      throw e;
    }
  }
  fail(500, 'تعذر إنشاء رقم طلب فريد. حاول مرة أخرى.', 'order_no');
}

export const routes = [
  ['GET', '/api/store', async ({ env }) => {
    const [settings, categories] = await Promise.all([getSettings(env), publicCategories(env)]);
    return json({ settings, categories }, 200, { 'cache-control': 'no-cache' });
  }],

  ['GET', '/api/home', async ({ env }) => {
    const [settings, categories] = await Promise.all([getSettings(env), publicCategories(env)]);
    const sections = [];
    for (const s of settings.home.sections) {
      if (!s.enabled) continue;
      if (s.id === 'categories') { sections.push({ ...s, items: categories.slice(0, s.limit) }); continue; }
      const { items } = await queryProducts(env, { section: s.id, limit: s.limit, sort: s.id === 'latest' ? 'new' : 'manual' });
      if (items.length) sections.push({ ...s, items });
    }
    return json({ sections }, 200, { 'cache-control': 'no-cache' });
  }],

  ['GET', '/api/categories', async ({ env }) => json({ categories: await publicCategories(env) })],

  ['GET', '/api/products', async ({ env, url }) => {
    const sp = url.searchParams;
    const limit = Math.min(48, Math.max(1, Number(sp.get('limit')) || 24));
    const page = Math.max(1, Number(sp.get('page')) || 1);
    const ids = (sp.get('ids') || '').split(',').map(Number).filter((n) => Number.isInteger(n) && n > 0).slice(0, 60);
    if (sp.has('ids') && !ids.length) return json({ items: [], total: 0, page: 1, pages: 1 });
    const r = await queryProducts(env, {
      section: sp.get('section') || undefined, categorySlug: sp.get('category') || undefined, q: (sp.get('q') || '').slice(0, 80),
      sort: sp.get('sort') || 'manual', limit, offset: (page - 1) * limit, ids: ids.length ? ids : undefined,
    });
    return json({ items: r.items, total: r.total, page, pages: Math.max(1, Math.ceil(r.total / limit)) });
  }],

  ['GET', '/api/products/:slug', async ({ env, params }) => {
    const product = await productBySlug(env, decodeURIComponent(params.slug));
    if (!product) fail(404, 'المنتج غير موجود', 'not_found');
    const related = product.category ? (await queryProducts(env, { categoryId: product.category.id, excludeId: product.id, limit: 8, sort: 'manual' })).items : [];
    return json({ product, related });
  }],

  // عرض سعر السلة من السيرفر (الأسعار/المخزون/التوصيل)
  ['POST', '/api/cart/quote', async ({ env, request }) => {
    const b = await readJson(request);
    const { cart } = await quote(env, b.items, str(b.area, { max: 60 }));
    return json({ cart: cartView(cart) });
  }],

  ['POST', '/api/orders', async ({ env, request }) => {
    await rateLimit(env, request, 'checkout', 12, 600);
    const b = await readJson(request);
    const key = typeof b.idempotency_key === 'string' && /^[A-Za-z0-9_-]{16,64}$/.test(b.idempotency_key) ? b.idempotency_key : fail(422, 'مفتاح الطلب غير صالح', 'validation');
    const dup = await env.DB.prepare('SELECT order_no FROM orders WHERE idempotency_key = ?').bind(key).first();
    if (dup) return json({ order: publicOrder(await loadOrder(env, 'order_no', dup.order_no)), duplicate: true });

    const customerId = await getSessionUserId(env, request, 'customer');
    const settings = await getSettings(env);
    if (!customerId && !settings.commerce.guest_checkout) fail(401, 'سجّل الدخول لإتمام الطلب', 'login_required');
    const c = b.customer || {};
    const customer = {
      name: str(c.name, { min: 2, max: 80, required: true, label: 'الاسم' }), phone: phone(c.phone), alt_phone: phone(c.alt_phone, 'الهاتف البديل', false),
      address: str(c.address, { min: 5, max: 300, required: true, label: 'العنوان' }), area: str(c.area, { max: 60 }), notes: str(c.notes, { max: 500 }),
    };
    const pm = settings.commerce.payment_methods.find((m) => m.id === b.payment_method && m.enabled);
    if (!pm) fail(422, 'طريقة الدفع غير متاحة', 'validation');
    const { cart } = await quote(env, b.items, customer.area);
    mustBeValid(cart);
    if (cart.delivery_error) fail(422, cart.delivery_error, 'validation');
    if (b.expected_total_minor !== undefined && Number(b.expected_total_minor) !== cart.total_minor)
      fail(409, 'تغيّرت الأسعار أو رسوم التوصيل. راجع الإجمالي الجديد.', 'price_changed', { cart: cartView(cart) });

    const res = await createOrderRecord(env, { cart, customer, customerId, paymentMethod: pm.id, key });
    if (res.duplicate) {
      const d = await env.DB.prepare('SELECT order_no FROM orders WHERE idempotency_key = ?').bind(key).first();
      return json({ order: publicOrder(await loadOrder(env, 'order_no', d.order_no)), duplicate: true });
    }
    if (customerId && b.save_address) {
      const has = await env.DB.prepare('SELECT 1 AS x FROM customer_addresses WHERE customer_id = ? AND address = ?').bind(customerId, customer.address).first();
      if (!has) await env.DB.prepare('INSERT INTO customer_addresses(customer_id, label, address, area, is_default) VALUES(?,?,?,?, (SELECT CASE WHEN COUNT(*)=0 THEN 1 ELSE 0 END FROM customer_addresses WHERE customer_id = ?))').bind(customerId, 'عنوان التوصيل', customer.address, customer.area, customerId).run();
    }
    return json({ order: publicOrder(await loadOrder(env, 'order_no', res)), duplicate: false }, 201);
  }],

  // تتبع الطلب: رقم الطلب + آخر 9 أرقام من الهاتف
  ['GET', '/api/orders/track', async ({ env, request, url }) => {
    await rateLimit(env, request, 'track', 20, 600);
    const no = str(url.searchParams.get('order_no'), { max: 30 }).toUpperCase();
    const ph = phone(url.searchParams.get('phone'));
    const data = no ? await loadOrder(env, 'order_no', no) : null;
    if (!data || phoneTail(data.order.phone) !== phoneTail(ph)) fail(404, 'لم نجد طلبًا بهذه البيانات. تأكد من رقم الطلب والهاتف.', 'not_found');
    return json({ order: publicOrder(data) });
  }],

  ['GET', '/api/media/:id', async ({ env, request, params }) => {
    if (!/^[a-f0-9]{24}$/.test(params.id)) fail(404, 'الصورة غير موجودة', 'not_found');
    const row = await env.DB.prepare('SELECT kv_key, mime, version FROM media WHERE id = ?').bind(params.id).first();
    if (!row) fail(404, 'الصورة غير موجودة', 'not_found');
    const etag = `"${params.id}-${row.version}"`;
    const headers = { etag, 'cache-control': 'public, max-age=3600, stale-while-revalidate=86400', 'content-type': row.mime };
    if (request.headers.get('if-none-match') === etag) return new Response(null, { status: 304, headers });
    const obj = await getStorage(env).get(row.kv_key);
    if (!obj) fail(404, 'الصورة غير موجودة', 'not_found');
    return new Response(obj.body, { headers });
  }],
];
