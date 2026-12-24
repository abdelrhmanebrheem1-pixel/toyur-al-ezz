// واجهات لوحة الإدارة (كلها محمية بجلسة إدارة ما عدا status/setup/login)
import { json, fail, readJson, clientIp } from '../lib/http.js';
import { str, int, num, flag, oneOf, phone, password, slugify, normalizeAr, jsonParse, isMediaId, nowIso, likeEscape } from '../lib/validate.js';
import { hashPassword, verifyPassword, safeEqual, randomId } from '../lib/crypto.js';
import { createSession, destroySession, getSessionUserId } from '../lib/auth.js';
import { rateLimit } from '../lib/ratelimit.js';
import { isUnique, isCheck, placeholders } from '../lib/db.js';
import { STATUSES, round3, parseOptions } from '../lib/pricing.js';
import { getSettings, saveSetting, sanitizeSetting, KEYS } from '../lib/settings.js';
import { getStorage } from '../lib/storage.js';
import { imageInfo } from '../lib/image.js';
import { mediaUrl } from '../lib/catalog.js';
import { loadOrder } from './store.js';

const TS = "strftime('%Y-%m-%dT%H:%M:%SZ','now')";
const pageOf = (url, def = 20) => { const limit = Math.min(100, Math.max(1, Number(url.searchParams.get('limit')) || def)); const page = Math.max(1, Number(url.searchParams.get('page')) || 1); return { limit, page, offset: (page - 1) * limit }; };
const date = (v, label) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : fail(422, `${label} غير صالح`, 'validation'));
const dayAfter = (d) => new Date(Date.parse(d + 'T00:00:00Z') + 86400000).toISOString().slice(0, 10);

// ---------- الطلبات ----------
export async function cancelOrder(env, orderId, reason, actor = 'admin') {
  const o = await env.DB.prepare('SELECT status FROM orders WHERE id = ?').bind(orderId).first();
  if (!o) fail(404, 'الطلب غير موجود', 'not_found');
  if (o.status === 'cancelled') return { already: true };
  if (o.status === 'delivered') fail(409, 'لا يمكن إلغاء طلب تم تسليمه', 'final');
  const pending = 'EXISTS(SELECT 1 FROM orders o2 WHERE o2.id = ?1 AND o2.restock_pending = 1)';
  await env.DB.batch([
    env.DB.prepare(`UPDATE orders SET status = 'cancelled', cancel_reason = ?2, restock_pending = 1, updated_at = ${TS} WHERE id = ?1 AND status NOT IN ('cancelled','delivered')`).bind(orderId, reason),
    env.DB.prepare(`INSERT OR IGNORE INTO inventory_movements(product_id, delta, reason, order_id, note)
      SELECT oi.product_id, ROUND(SUM(oi.qty), 3), 'order_cancel', oi.order_id, 'إلغاء الطلب' FROM order_items oi
      WHERE oi.order_id = ?1 AND oi.stock_tracked = 1 AND oi.product_id IS NOT NULL AND ${pending} AND EXISTS(SELECT 1 FROM inventory iv WHERE iv.product_id = oi.product_id)
      GROUP BY oi.product_id`).bind(orderId),
    env.DB.prepare(`UPDATE inventory SET quantity = ROUND(quantity + (SELECT SUM(oi.qty) FROM order_items oi WHERE oi.order_id = ?1 AND oi.stock_tracked = 1 AND oi.product_id = inventory.product_id), 3), updated_at = ${TS}
      WHERE ${pending} AND product_id IN (SELECT product_id FROM order_items WHERE order_id = ?1 AND stock_tracked = 1)`).bind(orderId),
    env.DB.prepare(`UPDATE products SET sold_count = MAX(0, ROUND(sold_count - (SELECT SUM(oi.qty) FROM order_items oi WHERE oi.order_id = ?1 AND oi.product_id = products.id), 3))
      WHERE ${pending} AND id IN (SELECT product_id FROM order_items WHERE order_id = ?1 AND product_id IS NOT NULL)`).bind(orderId),
    env.DB.prepare(`INSERT INTO order_events(order_id, status, note, actor) SELECT id, 'cancelled', ?2, ?3 FROM orders WHERE id = ?1 AND restock_pending = 1`).bind(orderId, reason || 'تم إلغاء الطلب', actor),
    env.DB.prepare('UPDATE orders SET restock_pending = 0 WHERE id = ?').bind(orderId),
  ]);
  return { already: false };
}

async function changeStatus(env, id, status, note, actor) {
  oneOf(status, Object.keys(STATUSES), 'الحالة');
  if (status === 'cancelled') return cancelOrder(env, id, note || 'تم الإلغاء من الإدارة', actor);
  const o = await env.DB.prepare('SELECT status FROM orders WHERE id = ?').bind(id).first();
  if (!o) fail(404, 'الطلب غير موجود', 'not_found');
  if (o.status === 'cancelled' || o.status === 'delivered') fail(409, 'لا يمكن تغيير حالة طلب منتهٍ (ملغي أو مُسلَّم)', 'final');
  if (o.status === status) return { unchanged: true };
  await env.DB.batch([
    env.DB.prepare(`UPDATE orders SET status = ?, updated_at = ${TS} WHERE id = ? AND status NOT IN ('cancelled','delivered')`).bind(status, id),
    env.DB.prepare('INSERT INTO order_events(order_id, status, note, actor) VALUES(?,?,?,?)').bind(id, status, note, actor),
  ]);
  return { unchanged: false };
}

// ---------- المنتجات ----------
const UNIT_DEFAULT = { piece: 'قطعة', weight: 'كجم', pack: 'عبوة', carton: 'كرتونة', custom: '' };
async function mediaExists(env, ids) {
  if (!ids.length) return;
  const { results } = await env.DB.prepare(`SELECT id FROM media WHERE id IN (${placeholders(ids.length)})`).bind(...ids).all();
  if ((results || []).length !== new Set(ids).size) fail(422, 'إحدى الصور غير موجودة في مكتبة الوسائط', 'validation');
}
async function productBody(env, b) {
  const unit_type = oneOf(b.unit_type, Object.keys(UNIT_DEFAULT), 'وحدة البيع', 'piece');
  const images = (Array.isArray(b.images) ? b.images : []).slice(0, 10).map((x) => (isMediaId(x) ? x : fail(422, 'معرّف صورة غير صالح', 'validation')));
  await mediaExists(env, images);
  const options = (Array.isArray(b.options) ? b.options : []).slice(0, 6).map((o) => ({
    name: str(o.name, { max: 40, required: true, label: 'اسم الخيار' }), required: !!flag(o.required, 0),
    values: (Array.isArray(o.values) ? o.values : []).slice(0, 30).map((v) => ({ label: str(v.label, { max: 40, required: true, label: 'قيمة الخيار' }), delta_minor: int(v.delta_minor, { min: -1e9, max: 1e9, def: 0, label: 'فرق السعر' }) })),
  }));
  for (const o of options) if (!o.values.length) fail(422, `أضف قيمة واحدة على الأقل للخيار ${o.name}`, 'validation');
  let category_id = b.category_id === null || b.category_id === '' || b.category_id === undefined ? null : int(b.category_id, { min: 1, label: 'القسم' });
  if (category_id && !(await env.DB.prepare('SELECT 1 AS x FROM categories WHERE id = ?').bind(category_id).first())) fail(422, 'القسم غير موجود', 'validation');
  const price_minor = int(b.price_minor, { min: 0, max: 1e10, label: 'السعر' });
  const compare = b.compare_price_minor === null || b.compare_price_minor === '' || b.compare_price_minor === undefined ? null : int(b.compare_price_minor, { min: 0, max: 1e10, label: 'السعر السابق' });
  const min_qty = num(b.min_qty, { min: 0.001, max: 1e6, def: 1, label: 'أقل كمية' });
  const body = {
    name: str(b.name, { min: 2, max: 120, required: true, label: 'اسم المنتج' }), description: str(b.description, { max: 4000 }),
    category_id, price_minor, compare_price_minor: compare, unit_type, unit_label: str(b.unit_label, { max: 20 }) || UNIT_DEFAULT[unit_type],
    qty_step: num(b.qty_step, { min: 0.001, max: 1e6, def: 1, label: 'خطوة الكمية' }), min_qty,
    max_qty: b.max_qty === null || b.max_qty === '' || b.max_qty === undefined ? null : num(b.max_qty, { min: min_qty, max: 1e6, label: 'أكبر كمية' }),
    images: JSON.stringify(images), options: JSON.stringify(options),
    is_active: flag(b.is_active, 1), is_available: flag(b.is_available, 1), is_featured: flag(b.is_featured), is_highlight: flag(b.is_highlight), is_suggested: flag(b.is_suggested), is_today_deal: flag(b.is_today_deal),
    track_stock: flag(b.track_stock, 1), sort_order: int(b.sort_order, { min: -1e6, max: 1e6, def: 0 }),
  };
  return body;
}
async function searchText(env, body) {
  let cat = ''; if (body.category_id) cat = (await env.DB.prepare('SELECT name FROM categories WHERE id = ?').bind(body.category_id).first())?.name || '';
  return normalizeAr(`${body.name} ${cat} ${body.description}`);
}
async function uniqueSlug(env, table, base, exceptId) {
  let slug = slugify(base), n = 1;
  while (await env.DB.prepare(`SELECT id FROM ${table} WHERE slug = ? AND id <> ?`).bind(slug, exceptId || 0).first()) slug = `${slugify(base)}-${++n}`;
  return slug;
}
const adminProduct = (r) => ({
  ...r, images: jsonParse(r.images, []).map((id) => ({ id, url: mediaUrl(id) })), options: parseOptions(r.options),
});
const PRODUCT_SELECT = `SELECT p.*, c.name AS category_name, COALESCE(i.quantity, 0) AS stock, COALESCE(i.low_threshold, 5) AS low_threshold
  FROM products p LEFT JOIN categories c ON c.id = p.category_id LEFT JOIN inventory i ON i.product_id = p.id`;
const PCOLS = ['name', 'description', 'category_id', 'price_minor', 'compare_price_minor', 'unit_type', 'unit_label', 'qty_step', 'min_qty', 'max_qty', 'images', 'options', 'is_active', 'is_available', 'is_featured', 'is_highlight', 'is_suggested', 'is_today_deal', 'track_stock', 'sort_order'];

// ---------- التقارير ----------
async function report(env, from, to, tz) {
  const lo = from, hi = dayAfter(to);
  const shift = `datetime(o.created_at, '${tz >= 0 ? '+' : ''}${tz} minutes')`;
  const range = `o.created_at >= ?1 AND o.created_at < ?2`;
  const fmt = (r) => r;
  const q = (sql, ...p) => env.DB.prepare(sql).bind(lo, hi, ...p).all().then((r) => r.results || []);
  const [totals] = await q(`SELECT COUNT(*) AS orders, COALESCE(SUM(CASE WHEN o.status <> 'cancelled' THEN o.total_minor END),0) AS sales,
      SUM(o.status = 'cancelled') AS cancelled, COALESCE(SUM(CASE WHEN o.status = 'cancelled' THEN o.total_minor END),0) AS cancelled_value,
      SUM(o.status <> 'cancelled') AS valid_orders FROM orders o WHERE ${range}`);
  const daily = await q(`SELECT substr(${shift}, 1, 10) AS day, COUNT(*) AS orders, SUM(o.total_minor) AS sales FROM orders o WHERE ${range} AND o.status <> 'cancelled' GROUP BY day ORDER BY day`);
  const top_products = await q(`SELECT COALESCE(oi.product_id, 0) AS product_id, oi.name, ROUND(SUM(oi.qty),3) AS qty, SUM(oi.line_total_minor) AS sales FROM order_items oi JOIN orders o ON o.id = oi.order_id
      WHERE ${range} AND o.status <> 'cancelled' GROUP BY oi.product_id, oi.name ORDER BY sales DESC LIMIT 10`);
  const top_categories = await q(`SELECT COALESCE(c.name, 'بدون قسم') AS name, ROUND(SUM(oi.qty),3) AS qty, SUM(oi.line_total_minor) AS sales FROM order_items oi JOIN orders o ON o.id = oi.order_id
      LEFT JOIN categories c ON c.id = oi.category_id WHERE ${range} AND o.status <> 'cancelled' GROUP BY c.id ORDER BY sales DESC LIMIT 10`);
  const cancelled = await q(`SELECT o.order_no, o.customer_name, o.total_minor, o.cancel_reason, o.created_at FROM orders o WHERE ${range} AND o.status = 'cancelled' ORDER BY o.id DESC LIMIT 30`);
  const monthly = (await env.DB.prepare(`SELECT substr(datetime(created_at, '${tz >= 0 ? '+' : ''}${tz} minutes'), 1, 7) AS month, COUNT(*) AS orders, SUM(total_minor) AS sales FROM orders
      WHERE status <> 'cancelled' AND created_at >= ? GROUP BY month ORDER BY month`).bind(new Date(Date.now() - 366 * 86400000).toISOString()).all()).results || [];
  return fmt({ range: { from, to }, totals: { ...totals, cancelled: totals.cancelled || 0, valid_orders: totals.valid_orders || 0, avg_order: totals.valid_orders ? Math.round(totals.sales / totals.valid_orders) : 0 }, daily, monthly, top_products, top_categories, cancelled });
}

export async function cleanup(env) {
  const now = new Date().toISOString();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM admin_sessions WHERE expires_at < ?').bind(now),
    env.DB.prepare('DELETE FROM customer_sessions WHERE expires_at < ?').bind(now),
    env.DB.prepare('DELETE FROM rate_limits WHERE window < ?').bind(Math.floor(Date.now() / 1000 / 60) - 2000),
  ]);
}

export const PUBLIC_ADMIN = new Set(['/api/admin/status', '/api/admin/setup', '/api/admin/login']);

export const routes = [
  // ----- الدخول والإعداد الأول -----
  ['GET', '/api/admin/status', async ({ env, request }) => {
    const n = (await env.DB.prepare('SELECT COUNT(*) AS n FROM admin_users').first()).n;
    return json({ needs_setup: n === 0, authenticated: !!(await getSessionUserId(env, request, 'admin')) });
  }],
  ['POST', '/api/admin/setup', async ({ env, request, secure }) => {
    await rateLimit(env, request, 'asetup', 6, 3600);
    const b = await readJson(request);
    if (!env.ADMIN_SETUP_TOKEN || env.ADMIN_SETUP_TOKEN.length < 16) fail(500, 'لم يتم ضبط السر ADMIN_SETUP_TOKEN (16 حرفًا على الأقل) في Cloudflare.', 'no_secret');
    if (!safeEqual(String(b.token || ''), env.ADMIN_SETUP_TOKEN)) fail(403, 'رمز الإعداد غير صحيح', 'bad_token');
    const username = str(b.username, { min: 3, max: 40, required: true, label: 'اسم المستخدم' });
    if (!/^[A-Za-z0-9_.-]+$/.test(username)) fail(422, 'اسم المستخدم: حروف إنجليزية وأرقام و . _ - فقط', 'validation');
    const pw = password(b.password); if (pw.length < 10) fail(422, 'كلمة مرور الإدارة يجب ألا تقل عن 10 أحرف', 'validation');
    const hash = await hashPassword(pw);
    const r = await env.DB.prepare('INSERT INTO admin_users(username, password_hash) SELECT ?, ? WHERE NOT EXISTS (SELECT 1 FROM admin_users) RETURNING id').bind(username, hash).first();
    if (!r) fail(409, 'تم إنشاء مدير بالفعل', 'exists');
    return json({ ok: true }, 201, { 'set-cookie': await createSession(env, 'admin', r.id, { ip: clientIp(request), ua: request.headers.get('user-agent'), secure }) });
  }],
  ['POST', '/api/admin/login', async ({ env, request, secure }) => {
    const b = await readJson(request);
    const username = str(b.username, { max: 40 });
    await rateLimit(env, request, 'alogin', 8, 600, username.toLowerCase());
    const row = await env.DB.prepare('SELECT id, password_hash FROM admin_users WHERE username = ? COLLATE NOCASE').bind(username).first();
    const ok = row ? await verifyPassword(String(b.password || ''), row.password_hash) : (await verifyPassword('x', 'pbkdf2$100000$AAAAAAAAAAAAAAAAAAAAAA==$AAAA'), false);
    if (!ok) fail(401, 'اسم المستخدم أو كلمة المرور غير صحيحة', 'bad_credentials');
    return json({ ok: true }, 200, { 'set-cookie': await createSession(env, 'admin', row.id, { ip: clientIp(request), ua: request.headers.get('user-agent'), secure }) });
  }],
  ['POST', '/api/admin/logout', async ({ env, request, secure }) => json({ ok: true }, 200, { 'set-cookie': await destroySession(env, request, 'admin', secure) })],
  ['GET', '/api/admin/me', async ({ env, adminId }) => json({ admin: await env.DB.prepare('SELECT id, username FROM admin_users WHERE id = ?').bind(adminId).first() })],
  ['POST', '/api/admin/change-password', async ({ env, request, adminId }) => {
    const b = await readJson(request);
    const row = await env.DB.prepare('SELECT password_hash FROM admin_users WHERE id = ?').bind(adminId).first();
    if (!(await verifyPassword(String(b.current_password || ''), row.password_hash))) fail(403, 'كلمة المرور الحالية غير صحيحة', 'bad_credentials');
    const pw = password(b.new_password, 'كلمة المرور الجديدة'); if (pw.length < 10) fail(422, 'يجب ألا تقل عن 10 أحرف', 'validation');
    await env.DB.batch([
      env.DB.prepare('UPDATE admin_users SET password_hash = ? WHERE id = ?').bind(await hashPassword(pw), adminId),
      env.DB.prepare('DELETE FROM admin_sessions WHERE admin_id = ?').bind(adminId),
    ]);
    return json({ ok: true, relogin: true });
  }],

  // ----- لوحة المؤشرات -----
  ['GET', '/api/admin/dashboard', async ({ env, url }) => {
    const tz = int(url.searchParams.get('tz'), { min: -840, max: 840, def: 0 });
    const one = (sql, ...p) => env.DB.prepare(sql).bind(...p).first();
    const since = new Date(Date.now() - 13 * 86400000).toISOString().slice(0, 10) + 'T00:00:00Z';
    const [t, newOrders, customers, products, oos, daily, latest, top, low] = await Promise.all([
      one("SELECT COUNT(*) AS orders, COALESCE(SUM(CASE WHEN status <> 'cancelled' THEN total_minor END), 0) AS sales FROM orders"),
      one("SELECT COUNT(*) AS n FROM orders WHERE status = 'new'"),
      one('SELECT COUNT(*) AS n FROM customers'),
      one('SELECT COUNT(*) AS n FROM products'),
      one(`SELECT COUNT(*) AS n FROM products p LEFT JOIN inventory i ON i.product_id = p.id WHERE p.is_active = 1 AND (p.is_available = 0 OR (p.track_stock = 1 AND COALESCE(i.quantity, 0) <= 0))`),
      env.DB.prepare(`SELECT substr(datetime(created_at, '${tz >= 0 ? '+' : ''}${tz} minutes'), 1, 10) AS day, COUNT(*) AS orders, SUM(total_minor) AS sales FROM orders WHERE status <> 'cancelled' AND created_at >= ? GROUP BY day`).bind(since).all(),
      env.DB.prepare('SELECT order_no, id, customer_name, total_minor, status, created_at FROM orders ORDER BY id DESC LIMIT 8').all(),
      env.DB.prepare(`SELECT oi.name, ROUND(SUM(oi.qty),3) AS qty, SUM(oi.line_total_minor) AS sales FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE o.status <> 'cancelled' GROUP BY oi.product_id, oi.name ORDER BY sales DESC LIMIT 5`).all(),
      env.DB.prepare(`SELECT p.id, p.name, i.quantity, i.low_threshold FROM products p JOIN inventory i ON i.product_id = p.id WHERE p.is_active = 1 AND p.track_stock = 1 AND i.quantity > 0 AND i.quantity <= i.low_threshold ORDER BY i.quantity LIMIT 6`).all(),
    ]);
    const map = new Map((daily.results || []).map((d) => [d.day, d]));
    const series = [];
    for (let i = 13; i >= 0; i--) { const d = new Date(Date.now() + tz * 60000 - i * 86400000).toISOString().slice(0, 10); series.push({ day: d, sales: map.get(d)?.sales || 0, orders: map.get(d)?.orders || 0 }); }
    return json({ totals: { sales: t.sales, orders: t.orders, new_orders: newOrders.n, customers: customers.n, products: products.n, out_of_stock: oos.n }, series, latest: latest.results || [], top_products: top.results || [], low_stock: low.results || [] });
  }],

  // ----- الطلبات -----
  ['GET', '/api/admin/orders', async ({ env, url }) => {
    const { limit, page, offset } = pageOf(url);
    const sp = url.searchParams, where = ['1=1'], p = [];
    const status = sp.get('status'); if (status) { oneOf(status, Object.keys(STATUSES), 'الحالة'); where.push('o.status = ?'); p.push(status); }
    const q = (sp.get('q') || '').trim().slice(0, 60); if (q) { where.push("(o.order_no LIKE ? ESCAPE '\\' OR o.customer_name LIKE ? ESCAPE '\\' OR o.phone LIKE ? ESCAPE '\\')"); const l = `%${likeEscape(q)}%`; p.push(l, l, l); }
    if (sp.get('from')) { where.push('o.created_at >= ?'); p.push(date(sp.get('from'), 'تاريخ البداية')); }
    if (sp.get('to')) { where.push('o.created_at < ?'); p.push(dayAfter(date(sp.get('to'), 'تاريخ النهاية'))); }
    const w = where.join(' AND ');
    const total = (await env.DB.prepare(`SELECT COUNT(*) AS n FROM orders o WHERE ${w}`).bind(...p).first()).n;
    const { results } = await env.DB.prepare(`SELECT o.id, o.order_no, o.customer_name, o.phone, o.area, o.total_minor, o.status, o.payment_method, o.created_at,
      (SELECT COUNT(*) FROM order_items i WHERE i.order_id = o.id) AS items_count FROM orders o WHERE ${w} ORDER BY o.id DESC LIMIT ? OFFSET ?`).bind(...p, limit, offset).all();
    const counts = Object.fromEntries(((await env.DB.prepare('SELECT status, COUNT(*) AS n FROM orders GROUP BY status').all()).results || []).map((r) => [r.status, r.n]));
    return json({ orders: results || [], total, page, pages: Math.max(1, Math.ceil(total / limit)), counts });
  }],
  ['GET', '/api/admin/orders/:id', async ({ env, params }) => {
    const data = await loadOrder(env, 'id', int(params.id, { min: 1 }));
    if (!data) fail(404, 'الطلب غير موجود', 'not_found');
    const customer = data.order.customer_id ? await env.DB.prepare('SELECT id, name, phone FROM customers WHERE id = ?').bind(data.order.customer_id).first() : null;
    const { restock_pending, idempotency_key, ...order } = data.order;
    return json({ order: { ...order, status_label: STATUSES[order.status] }, items: data.items, events: data.events.map((e) => ({ ...e, label: STATUSES[e.status] || e.status })), customer, statuses: STATUSES });
  }],
  ['PATCH', '/api/admin/orders/:id/status', async ({ env, request, params }) => {
    const id = int(params.id, { min: 1 }), b = await readJson(request);
    await changeStatus(env, id, b.status, str(b.note, { max: 300 }), 'admin');
    return json({ ok: true });
  }],
  ['POST', '/api/admin/orders/:id/cancel', async ({ env, request, params }) => {
    const b = await readJson(request);
    return json({ ok: true, ...(await cancelOrder(env, int(params.id, { min: 1 }), str(b.reason, { max: 300 }) || 'تم الإلغاء من الإدارة', 'admin')) });
  }],

  // ----- المنتجات -----
  ['GET', '/api/admin/products', async ({ env, url }) => {
    const { limit, page, offset } = pageOf(url);
    const sp = url.searchParams, where = ['1=1'], p = [];
    const q = normalizeAr(sp.get('q') || '').slice(0, 60); if (q) { where.push("p.search_text LIKE ? ESCAPE '\\'"); p.push(`%${likeEscape(q)}%`); }
    if (sp.get('category')) { where.push('p.category_id = ?'); p.push(int(sp.get('category'), { min: 1 })); }
    const f = sp.get('filter');
    if (f === 'out') where.push('(p.is_available = 0 OR (p.track_stock = 1 AND COALESCE(i.quantity,0) <= 0))');
    if (f === 'hidden') where.push('p.is_active = 0');
    const w = where.join(' AND ');
    const total = (await env.DB.prepare(`SELECT COUNT(*) AS n FROM products p LEFT JOIN inventory i ON i.product_id = p.id WHERE ${w}`).bind(...p).first()).n;
    const { results } = await env.DB.prepare(`${PRODUCT_SELECT} WHERE ${w} ORDER BY p.id DESC LIMIT ? OFFSET ?`).bind(...p, limit, offset).all();
    return json({ products: (results || []).map(adminProduct), total, page, pages: Math.max(1, Math.ceil(total / limit)) });
  }],
  ['GET', '/api/admin/products/:id', async ({ env, params }) => {
    const r = await env.DB.prepare(`${PRODUCT_SELECT} WHERE p.id = ?`).bind(int(params.id, { min: 1 })).first();
    if (!r) fail(404, 'المنتج غير موجود', 'not_found');
    return json({ product: adminProduct(r) });
  }],
  ['POST', '/api/admin/products', async ({ env, request }) => {
    const b = await readJson(request, 512 * 1024), body = await productBody(env, b);
    const stock = num(b.stock, { min: 0, max: 1e9, def: 0, label: 'المخزون' }), low = num(b.low_threshold, { min: 0, max: 1e9, def: 5, label: 'حد التنبيه' });
    const slug = await uniqueSlug(env, 'products', b.slug || body.name);
    const search = await searchText(env, body);
    const cols = [...PCOLS, 'slug', 'search_text'];
    const st = [env.DB.prepare(`INSERT INTO products(${cols.join(',')}) VALUES(${placeholders(cols.length)})`).bind(...PCOLS.map((c) => body[c]), slug, search),
      env.DB.prepare('INSERT INTO inventory(product_id, quantity, low_threshold) VALUES((SELECT id FROM products WHERE slug = ?), ?, ?)').bind(slug, stock, low)];
    if (stock > 0) st.push(env.DB.prepare("INSERT INTO inventory_movements(product_id, delta, reason, note) VALUES((SELECT id FROM products WHERE slug = ?), ?, 'initial', 'رصيد افتتاحي')").bind(slug, stock));
    try { await env.DB.batch(st); } catch (e) { if (isUnique(e, 'slug')) fail(409, 'الرابط المختصر مستخدم', 'exists'); throw e; }
    const r = await env.DB.prepare(`${PRODUCT_SELECT} WHERE p.slug = ?`).bind(slug).first();
    return json({ product: adminProduct(r) }, 201);
  }],
  ['PUT', '/api/admin/products/:id', async ({ env, request, params }) => {
    const id = int(params.id, { min: 1 }), b = await readJson(request, 512 * 1024);
    const cur = await env.DB.prepare('SELECT slug FROM products WHERE id = ?').bind(id).first();
    if (!cur) fail(404, 'المنتج غير موجود', 'not_found');
    const body = await productBody(env, b);
    const slug = b.slug && slugify(b.slug) !== cur.slug ? await uniqueSlug(env, 'products', b.slug, id) : cur.slug;
    const search = await searchText(env, body);
    const sets = [...PCOLS, 'slug', 'search_text'].map((c) => `${c} = ?`).join(', ');
    const st = [env.DB.prepare(`UPDATE products SET ${sets}, updated_at = ${TS} WHERE id = ?`).bind(...PCOLS.map((c) => body[c]), slug, search, id)];
    if (b.low_threshold !== undefined) st.push(env.DB.prepare('UPDATE inventory SET low_threshold = ? WHERE product_id = ?').bind(num(b.low_threshold, { min: 0, max: 1e9, label: 'حد التنبيه' }), id));
    await env.DB.batch(st);
    return json({ product: adminProduct(await env.DB.prepare(`${PRODUCT_SELECT} WHERE p.id = ?`).bind(id).first()) });
  }],
  ['POST', '/api/admin/products/:id/stock', async ({ env, request, params }) => {
    const id = int(params.id, { min: 1 }), b = await readJson(request);
    const mode = oneOf(b.mode, ['set', 'add'], 'نوع التعديل'), q = num(b.quantity, { min: mode === 'add' ? -1e9 : 0, max: 1e9, label: 'الكمية' }), note = str(b.note, { max: 200 }) || 'تعديل يدوي';
    const inv = await env.DB.prepare('SELECT quantity FROM inventory WHERE product_id = ?').bind(id).first();
    if (!inv) fail(404, 'المنتج غير موجود', 'not_found');
    try {
      await env.DB.batch([
        env.DB.prepare(mode === 'set' ? `UPDATE inventory SET quantity = ROUND(?, 3), updated_at = ${TS} WHERE product_id = ?` : `UPDATE inventory SET quantity = ROUND(quantity + ?, 3), updated_at = ${TS} WHERE product_id = ?`).bind(q, id),
        env.DB.prepare("INSERT INTO inventory_movements(product_id, delta, reason, note) VALUES(?, ?, 'adjust', ?)").bind(id, mode === 'set' ? round3(q - inv.quantity) : q, note),
      ]);
    } catch (e) { if (isCheck(e)) fail(409, 'لا يمكن أن يصبح المخزون سالبًا', 'validation'); throw e; }
    return json({ stock: (await env.DB.prepare('SELECT quantity FROM inventory WHERE product_id = ?').bind(id).first()).quantity });
  }],
  ['GET', '/api/admin/products/:id/movements', async ({ env, params }) => json({ movements: (await env.DB.prepare('SELECT delta, reason, note, order_id, created_at FROM inventory_movements WHERE product_id = ? ORDER BY id DESC LIMIT 50').bind(int(params.id, { min: 1 })).all()).results || [] })],
  ['DELETE', '/api/admin/products/:id', async ({ env, params }) => {
    await env.DB.prepare('DELETE FROM products WHERE id = ?').bind(int(params.id, { min: 1 })).run();
    return json({ ok: true });
  }],

  // ----- الأقسام -----
  ['GET', '/api/admin/categories', async ({ env }) => {
    const { results } = await env.DB.prepare('SELECT c.*, (SELECT COUNT(*) FROM products p WHERE p.category_id = c.id) AS product_count FROM categories c ORDER BY c.sort_order, c.id').all();
    return json({ categories: (results || []).map((c) => ({ ...c, image: mediaUrl(c.image_id) })) });
  }],
  ['POST', '/api/admin/categories', async ({ env, request }) => {
    const b = await readJson(request);
    const name = str(b.name, { min: 2, max: 60, required: true, label: 'اسم القسم' });
    const image_id = b.image_id ? (isMediaId(b.image_id) ? b.image_id : fail(422, 'صورة غير صالحة', 'validation')) : null;
    await mediaExists(env, image_id ? [image_id] : []);
    const slug = await uniqueSlug(env, 'categories', b.slug || name);
    await env.DB.prepare('INSERT INTO categories(slug, name, description, image_id, sort_order, is_active) VALUES(?,?,?,?,?,?)').bind(slug, name, str(b.description, { max: 300 }), image_id, int(b.sort_order, { min: -1e6, max: 1e6, def: 0 }), flag(b.is_active, 1)).run();
    return json({ category: await env.DB.prepare('SELECT * FROM categories WHERE slug = ?').bind(slug).first() }, 201);
  }],
  ['PUT', '/api/admin/categories/:id', async ({ env, request, params }) => {
    const id = int(params.id, { min: 1 }), b = await readJson(request);
    const cur = await env.DB.prepare('SELECT slug FROM categories WHERE id = ?').bind(id).first();
    if (!cur) fail(404, 'القسم غير موجود', 'not_found');
    const name = str(b.name, { min: 2, max: 60, required: true, label: 'اسم القسم' });
    const image_id = b.image_id ? (isMediaId(b.image_id) ? b.image_id : fail(422, 'صورة غير صالحة', 'validation')) : null;
    await mediaExists(env, image_id ? [image_id] : []);
    const slug = b.slug && slugify(b.slug) !== cur.slug ? await uniqueSlug(env, 'categories', b.slug, id) : cur.slug;
    await env.DB.batch([
      env.DB.prepare(`UPDATE categories SET slug=?, name=?, description=?, image_id=?, sort_order=?, is_active=?, updated_at=${TS} WHERE id=?`).bind(slug, name, str(b.description, { max: 300 }), image_id, int(b.sort_order, { min: -1e6, max: 1e6, def: 0 }), flag(b.is_active, 1), id),
      env.DB.prepare('UPDATE products SET search_text = ? || \' \' || search_text WHERE category_id = ? AND instr(search_text, ?) = 0').bind(normalizeAr(name), id, normalizeAr(name)),
    ]);
    return json({ category: await env.DB.prepare('SELECT * FROM categories WHERE id = ?').bind(id).first() });
  }],
  ['DELETE', '/api/admin/categories/:id', async ({ env, params, url }) => {
    const id = int(params.id, { min: 1 });
    const n = (await env.DB.prepare('SELECT COUNT(*) AS n FROM products WHERE category_id = ?').bind(id).first()).n;
    if (n && url.searchParams.get('force') !== '1') fail(409, `يحتوي القسم على ${n} منتج. سيصبحون بدون قسم عند الحذف.`, 'has_products', { count: n });
    await env.DB.prepare('DELETE FROM categories WHERE id = ?').bind(id).run();
    return json({ ok: true });
  }],

  // ----- العروض -----
  ['GET', '/api/admin/offers', async ({ env }) => {
    const { results } = await env.DB.prepare(`SELECT o.*, p.name AS product_name, c.name AS category_name FROM offers o LEFT JOIN products p ON p.id = o.product_id LEFT JOIN categories c ON c.id = o.category_id ORDER BY o.id DESC`).all();
    const now = nowIso();
    return json({ offers: (results || []).map((o) => ({ ...o, live: o.is_active === 1 && (!o.starts_at || o.starts_at <= now) && (!o.ends_at || o.ends_at >= now) })) });
  }],
  ...['POST:/api/admin/offers', 'PUT:/api/admin/offers/:id'].map((spec) => {
    const [method, path] = spec.split(':');
    return [method, path, async ({ env, request, params }) => {
      const b = await readJson(request);
      const type = oneOf(b.discount_type, ['percent', 'amount', 'price'], 'نوع الخصم');
      const value = int(b.value, { min: type === 'percent' ? 1 : 0, max: type === 'percent' ? 100 : 1e10, label: 'قيمة الخصم' });
      const product_id = b.product_id ? int(b.product_id, { min: 1 }) : null, category_id = !product_id && b.category_id ? int(b.category_id, { min: 1 }) : null;
      if (!product_id && !category_id) fail(422, 'اختر منتجًا أو قسمًا للعرض', 'validation');
      if (product_id && !(await env.DB.prepare('SELECT 1 AS x FROM products WHERE id = ?').bind(product_id).first())) fail(422, 'المنتج غير موجود', 'validation');
      if (category_id && !(await env.DB.prepare('SELECT 1 AS x FROM categories WHERE id = ?').bind(category_id).first())) fail(422, 'القسم غير موجود', 'validation');
      const iso = (v, l) => { if (!v) return null; const t = Date.parse(v); if (Number.isNaN(t)) fail(422, `${l} غير صالح`, 'validation'); return new Date(t).toISOString().replace(/\.\d{3}Z$/, 'Z'); };
      const starts = iso(b.starts_at, 'بداية العرض'), ends = iso(b.ends_at, 'نهاية العرض');
      if (starts && ends && ends <= starts) fail(422, 'نهاية العرض يجب أن تكون بعد بدايته', 'validation');
      const vals = [str(b.title, { min: 2, max: 80, required: true, label: 'عنوان العرض' }), product_id, category_id, type, value, starts, ends, flag(b.is_active, 1)];
      if (method === 'POST') { const r = await env.DB.prepare('INSERT INTO offers(title, product_id, category_id, discount_type, value, starts_at, ends_at, is_active) VALUES(?,?,?,?,?,?,?,?) RETURNING id').bind(...vals).first(); return json({ id: r.id }, 201); }
      const id = int(params.id, { min: 1 });
      const r = await env.DB.prepare('UPDATE offers SET title=?, product_id=?, category_id=?, discount_type=?, value=?, starts_at=?, ends_at=?, is_active=? WHERE id=?').bind(...vals, id).run();
      if (!r.meta.changes) fail(404, 'العرض غير موجود', 'not_found');
      return json({ ok: true });
    }];
  }),
  ['PATCH', '/api/admin/offers/:id', async ({ env, request, params }) => {
    const b = await readJson(request);
    await env.DB.prepare('UPDATE offers SET is_active = ? WHERE id = ?').bind(flag(b.is_active, 0), int(params.id, { min: 1 })).run();
    return json({ ok: true });
  }],
  ['DELETE', '/api/admin/offers/:id', async ({ env, params }) => { await env.DB.prepare('DELETE FROM offers WHERE id = ?').bind(int(params.id, { min: 1 })).run(); return json({ ok: true }); }],

  // ----- العملاء -----
  ['GET', '/api/admin/customers', async ({ env, url }) => {
    const { limit, page, offset } = pageOf(url);
    const q = (url.searchParams.get('q') || '').trim().slice(0, 60), where = ['1=1'], p = [];
    if (q) { where.push("(c.name LIKE ? ESCAPE '\\' OR c.phone LIKE ? ESCAPE '\\')"); const l = `%${likeEscape(q)}%`; p.push(l, l); }
    const w = where.join(' AND ');
    const total = (await env.DB.prepare(`SELECT COUNT(*) AS n FROM customers c WHERE ${w}`).bind(...p).first()).n;
    const { results } = await env.DB.prepare(`SELECT c.id, c.name, c.phone, c.alt_phone, c.created_at,
      (SELECT COUNT(*) FROM orders o WHERE o.customer_id = c.id) AS orders_count,
      COALESCE((SELECT SUM(o.total_minor) FROM orders o WHERE o.customer_id = c.id AND o.status <> 'cancelled'), 0) AS total_spent_minor,
      (SELECT address FROM customer_addresses a WHERE a.customer_id = c.id ORDER BY is_default DESC, id DESC LIMIT 1) AS address
      FROM customers c WHERE ${w} ORDER BY c.id DESC LIMIT ? OFFSET ?`).bind(...p, limit, offset).all();
    return json({ customers: results || [], total, page, pages: Math.max(1, Math.ceil(total / limit)) });
  }],
  ['GET', '/api/admin/customers/:id', async ({ env, params }) => {
    const id = int(params.id, { min: 1 });
    const c = await env.DB.prepare('SELECT id, name, phone, alt_phone, created_at, last_login_at FROM customers WHERE id = ?').bind(id).first();
    if (!c) fail(404, 'العميل غير موجود', 'not_found');
    return json({
      customer: c,
      addresses: (await env.DB.prepare('SELECT label, address, area, is_default FROM customer_addresses WHERE customer_id = ?').bind(id).all()).results || [],
      orders: (await env.DB.prepare('SELECT id, order_no, status, total_minor, created_at FROM orders WHERE customer_id = ? ORDER BY id DESC LIMIT 50').bind(id).all()).results || [],
    });
  }],

  // ----- التقارير -----
  ['GET', '/api/admin/reports', async ({ env, url }) => {
    const to = url.searchParams.get('to') ? date(url.searchParams.get('to'), 'تاريخ النهاية') : new Date().toISOString().slice(0, 10);
    const from = url.searchParams.get('from') ? date(url.searchParams.get('from'), 'تاريخ البداية') : new Date(Date.parse(to) - 29 * 86400000).toISOString().slice(0, 10);
    if (from > to) fail(422, 'تاريخ البداية بعد النهاية', 'validation');
    if (Date.parse(to) - Date.parse(from) > 366 * 86400000) fail(422, 'أقصى مدة للتقرير سنة', 'validation');
    return json(await report(env, from, to, int(url.searchParams.get('tz'), { min: -840, max: 840, def: 0 })));
  }],

  // ----- الوسائط (KV) -----
  ['GET', '/api/admin/media', async ({ env, url }) => {
    const { limit, page, offset } = pageOf(url, 30);
    const total = (await env.DB.prepare('SELECT COUNT(*) AS n, COALESCE(SUM(size),0) AS bytes FROM media').first());
    const { results } = await env.DB.prepare('SELECT id, mime, size, width, height, alt, version, created_at FROM media ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?').bind(limit, offset).all();
    return json({ media: (results || []).map((m) => ({ ...m, url: mediaUrl(m.id) + `?v=${m.version}` })), total: total.n, bytes: total.bytes, page, pages: Math.max(1, Math.ceil(total.n / limit)), limits: { max_image_bytes: Number(env.MAX_IMAGE_BYTES) || 2000000, max_total_bytes: (Number(env.MAX_TOTAL_MEDIA_MB) || 800) * 1048576 } });
  }],
  ['POST', '/api/admin/media', async ({ env, request, url }) => json({ media: await saveImage(env, request, url, null) }, 201)],
  ['PUT', '/api/admin/media/:id', async ({ env, request, url, params }) => json({ media: await saveImage(env, request, url, params.id) })],
  ['PATCH', '/api/admin/media/:id', async ({ env, request, params }) => {
    const b = await readJson(request);
    await env.DB.prepare('UPDATE media SET alt = ? WHERE id = ?').bind(str(b.alt, { max: 200 }), params.id).run();
    return json({ ok: true });
  }],
  ['DELETE', '/api/admin/media/:id', async ({ env, params }) => {
    const id = params.id; if (!isMediaId(id)) fail(404, 'غير موجود', 'not_found');
    const row = await env.DB.prepare('SELECT kv_key FROM media WHERE id = ?').bind(id).first();
    if (!row) fail(404, 'الصورة غير موجودة', 'not_found');
    const used = [
      (await env.DB.prepare('SELECT COUNT(*) AS n FROM products WHERE images LIKE ?').bind(`%${id}%`).first()).n,
      (await env.DB.prepare('SELECT COUNT(*) AS n FROM categories WHERE image_id = ?').bind(id).first()).n,
      (await env.DB.prepare('SELECT COUNT(*) AS n FROM settings WHERE value LIKE ?').bind(`%${id}%`).first()).n,
    ].reduce((a, b) => a + b, 0);
    if (used) fail(409, 'الصورة مستخدمة في منتج أو قسم أو إعدادات المتجر. استبدلها بدلًا من حذفها أو أزل استخدامها أولًا.', 'in_use');
    await env.DB.prepare('DELETE FROM media WHERE id = ?').bind(id).run();
    await getStorage(env).delete(row.kv_key);
    return json({ ok: true });
  }],

  // ----- إعدادات المتجر / المخصص -----
  ['GET', '/api/admin/settings', async ({ env }) => json({ settings: await getSettings(env) })],
  ['PUT', '/api/admin/settings', async ({ env, request }) => {
    const b = await readJson(request, 512 * 1024);
    const changes = b.changes && typeof b.changes === 'object' ? b.changes : {};
    const clean = {};
    for (const k of Object.keys(changes)) { if (!KEYS.includes(k)) fail(422, `قسم غير معروف: ${k}`, 'validation'); clean[k] = sanitizeSetting(k, changes[k]); }
    await env.DB.batch(Object.entries(clean).map(([k, v]) => env.DB.prepare(`INSERT INTO settings(key, value, updated_at) VALUES(?1, ?2, ${TS}) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`).bind(k, JSON.stringify(v))));
    return json({ settings: await getSettings(env) });
  }],
];

async function saveImage(env, request, url, replaceId) {
  await rateLimit(env, request, 'upload', 80, 600);
  const max = Number(env.MAX_IMAGE_BYTES) || 2000000;
  const declared = Number(request.headers.get('content-length') || 0);
  if (declared > max) fail(413, `حجم الصورة يتجاوز الحد المسموح (${(max / 1048576).toFixed(1)} ميجابايت). الواجهة تضغط الصور تلقائيًا؛ جرّب صورة أصغر.`, 'too_large');
  const buf = await request.arrayBuffer();
  if (!buf.byteLength) fail(400, 'لم يتم إرسال ملف', 'empty');
  if (buf.byteLength > max) fail(413, `حجم الصورة يتجاوز الحد المسموح (${(max / 1048576).toFixed(1)} ميجابايت)`, 'too_large');
  const info = imageInfo(buf);
  if (!info || !['image/webp', 'image/jpeg', 'image/png'].includes(info.mime)) fail(415, 'نوع الملف غير مدعوم. المسموح: WebP أو JPEG أو PNG.', 'bad_type');
  if (!info.width || !info.height || info.width > 4096 || info.height > 4096) fail(422, 'أبعاد الصورة غير مقبولة (الحد 4096 بكسل)', 'bad_dimensions');
  const limitBytes = (Number(env.MAX_TOTAL_MEDIA_MB) || 800) * 1048576;
  const used = (await env.DB.prepare('SELECT COALESCE(SUM(size),0) AS b FROM media' + (replaceId ? ' WHERE id <> ?' : '')).bind(...(replaceId ? [replaceId] : [])).first()).b;
  if (used + buf.byteLength > limitBytes) fail(507, 'تم الوصول إلى سقف مساحة الصور المخصص (حد KV). احذف صورًا غير مستخدمة.', 'quota');
  const alt = str(url.searchParams.get('alt'), { max: 200 });
  const storage = getStorage(env);
  try {
    if (replaceId) {
      if (!isMediaId(replaceId)) fail(404, 'غير موجود', 'not_found');
      const row = await env.DB.prepare('SELECT kv_key FROM media WHERE id = ?').bind(replaceId).first();
      if (!row) fail(404, 'الصورة غير موجودة', 'not_found');
      await storage.put(row.kv_key, buf, { mime: info.mime });
      await env.DB.prepare('UPDATE media SET mime=?, size=?, width=?, height=?, version=version+1 WHERE id=?').bind(info.mime, buf.byteLength, info.width, info.height, replaceId).run();
      return { id: replaceId, url: mediaUrl(replaceId), ...info, size: buf.byteLength };
    }
    const id = randomId(12), key = `img/${id}`;
    await storage.put(key, buf, { mime: info.mime });
    try { await env.DB.prepare('INSERT INTO media(id, kv_key, mime, size, width, height, alt) VALUES(?,?,?,?,?,?,?)').bind(id, key, info.mime, buf.byteLength, info.width, info.height, alt).run(); }
    catch (e) { await storage.delete(key).catch(() => {}); throw e; }
    return { id, url: mediaUrl(id), ...info, size: buf.byteLength, alt };
  } catch (e) {
    if (e?.status) throw e;
    fail(502, 'تعذر حفظ الصورة في KV (قد يكون حد الكتابة اليومي قد استُنفد). حاول لاحقًا.', 'storage_error');
  }
}
