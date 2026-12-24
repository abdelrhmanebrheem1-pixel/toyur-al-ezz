// حسابات العملاء: تسجيل، دخول، عناوين، سجل الطلبات، إعادة الطلب
import { json, fail, readJson } from '../lib/http.js';
import { str, phone, password, int, flag } from '../lib/validate.js';
import { hashPassword, verifyPassword } from '../lib/crypto.js';
import { createSession, destroySession, requireCustomer, getSessionUserId } from '../lib/auth.js';
import { rateLimit } from '../lib/ratelimit.js';
import { isUnique } from '../lib/db.js';
import { loadOrder, publicOrder } from './store.js';
import { cancelOrder } from './admin.js';

const me = async (env, id) => {
  const c = await env.DB.prepare('SELECT id, name, phone, alt_phone, created_at FROM customers WHERE id = ?').bind(id).first();
  return c;
};
const addrs = async (env, id) => (await env.DB.prepare('SELECT id, label, address, area, is_default FROM customer_addresses WHERE customer_id = ? ORDER BY is_default DESC, id DESC').bind(id).all()).results || [];

function addressBody(b) {
  return { label: str(b.label, { max: 40 }), address: str(b.address, { min: 5, max: 300, required: true, label: 'العنوان' }), area: str(b.area, { max: 60 }), is_default: flag(b.is_default, 0) };
}

export const routes = [
  ['POST', '/api/account/register', async ({ env, request, secure }) => {
    await rateLimit(env, request, 'register', 8, 3600);
    const b = await readJson(request);
    const name = str(b.name, { min: 2, max: 80, required: true, label: 'الاسم' }), ph = phone(b.phone), alt = phone(b.alt_phone, 'الهاتف البديل', false), pw = password(b.password);
    const hash = await hashPassword(pw);
    let id;
    try { id = (await env.DB.prepare('INSERT INTO customers(name, phone, alt_phone, password_hash) VALUES(?,?,?,?) RETURNING id').bind(name, ph, alt, hash).first()).id; }
    catch (e) { if (isUnique(e, 'phone')) fail(409, 'هذا الرقم مسجل بالفعل. سجّل الدخول بدلًا من إنشاء حساب جديد.', 'exists'); throw e; }
    const cookie = await createSession(env, 'customer', id, { secure });
    return json({ customer: await me(env, id) }, 201, { 'set-cookie': cookie });
  }],

  ['POST', '/api/account/login', async ({ env, request, secure }) => {
    const b = await readJson(request);
    const ph = phone(b.phone);
    await rateLimit(env, request, 'clogin', 10, 600, ph);
    const row = await env.DB.prepare('SELECT id, password_hash FROM customers WHERE phone = ?').bind(ph).first();
    const ok = row ? await verifyPassword(String(b.password || ''), row.password_hash) : (await verifyPassword('x', 'pbkdf2$100000$AAAAAAAAAAAAAAAAAAAAAA==$AAAA'), false);
    if (!ok) fail(401, 'رقم الهاتف أو كلمة المرور غير صحيحة', 'bad_credentials');
    await env.DB.prepare("UPDATE customers SET last_login_at = strftime('%Y-%m-%dT%H:%M:%SZ','now') WHERE id = ?").bind(row.id).run();
    return json({ customer: await me(env, row.id) }, 200, { 'set-cookie': await createSession(env, 'customer', row.id, { secure }) });
  }],

  ['POST', '/api/account/logout', async ({ env, request, secure }) => json({ ok: true }, 200, { 'set-cookie': await destroySession(env, request, 'customer', secure) })],

  // حالة الجلسة بدون 401 (لا ضوضاء في Console للزوار)
  ['GET', '/api/account/session', async ({ env, request }) => {
    const id = await getSessionUserId(env, request, 'customer');
    return json({ customer: id ? await me(env, id) : null });
  }],

  ['GET', '/api/account/me', async ({ env, request }) => {
    const id = await requireCustomer(env, request);
    return json({ customer: await me(env, id), addresses: await addrs(env, id) });
  }],

  ['PATCH', '/api/account/me', async ({ env, request }) => {
    const id = await requireCustomer(env, request);
    const b = await readJson(request);
    const name = str(b.name, { min: 2, max: 80, required: true, label: 'الاسم' }), alt = phone(b.alt_phone, 'الهاتف البديل', false);
    if (b.new_password) {
      const row = await env.DB.prepare('SELECT password_hash FROM customers WHERE id = ?').bind(id).first();
      if (!(await verifyPassword(String(b.current_password || ''), row.password_hash))) fail(403, 'كلمة المرور الحالية غير صحيحة', 'bad_credentials');
      await env.DB.prepare('UPDATE customers SET password_hash = ? WHERE id = ?').bind(await hashPassword(password(b.new_password, 'كلمة المرور الجديدة')), id).run();
    }
    await env.DB.prepare("UPDATE customers SET name = ?, alt_phone = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%SZ','now') WHERE id = ?").bind(name, alt, id).run();
    return json({ customer: await me(env, id) });
  }],

  ['GET', '/api/account/addresses', async ({ env, request }) => json({ addresses: await addrs(env, await requireCustomer(env, request)) })],

  ['POST', '/api/account/addresses', async ({ env, request }) => {
    const id = await requireCustomer(env, request);
    const a = addressBody(await readJson(request));
    const count = (await env.DB.prepare('SELECT COUNT(*) AS n FROM customer_addresses WHERE customer_id = ?').bind(id).first()).n;
    if (count >= 10) fail(422, 'الحد الأقصى 10 عناوين', 'validation');
    const makeDefault = a.is_default || count === 0 ? 1 : 0;
    const st = [];
    if (makeDefault) st.push(env.DB.prepare('UPDATE customer_addresses SET is_default = 0 WHERE customer_id = ?').bind(id));
    st.push(env.DB.prepare('INSERT INTO customer_addresses(customer_id, label, address, area, is_default) VALUES(?,?,?,?,?)').bind(id, a.label, a.address, a.area, makeDefault));
    await env.DB.batch(st);
    return json({ addresses: await addrs(env, id) }, 201);
  }],

  ['PUT', '/api/account/addresses/:id', async ({ env, request, params }) => {
    const id = await requireCustomer(env, request);
    const aid = int(params.id, { min: 1 });
    const a = addressBody(await readJson(request));
    const own = await env.DB.prepare('SELECT 1 AS x FROM customer_addresses WHERE id = ? AND customer_id = ?').bind(aid, id).first();
    if (!own) fail(404, 'العنوان غير موجود', 'not_found');
    const st = [];
    if (a.is_default) st.push(env.DB.prepare('UPDATE customer_addresses SET is_default = 0 WHERE customer_id = ?').bind(id));
    st.push(env.DB.prepare('UPDATE customer_addresses SET label = ?, address = ?, area = ?, is_default = CASE WHEN ? = 1 THEN 1 ELSE is_default END WHERE id = ? AND customer_id = ?').bind(a.label, a.address, a.area, a.is_default, aid, id));
    await env.DB.batch(st);
    return json({ addresses: await addrs(env, id) });
  }],

  ['DELETE', '/api/account/addresses/:id', async ({ env, request, params }) => {
    const id = await requireCustomer(env, request);
    await env.DB.prepare('DELETE FROM customer_addresses WHERE id = ? AND customer_id = ?').bind(int(params.id, { min: 1 }), id).run();
    const list = await addrs(env, id);
    if (list.length && !list.some((a) => a.is_default)) await env.DB.prepare('UPDATE customer_addresses SET is_default = 1 WHERE id = ?').bind(list[0].id).run();
    return json({ addresses: await addrs(env, id) });
  }],

  ['GET', '/api/account/orders', async ({ env, request }) => {
    const id = await requireCustomer(env, request);
    const { results } = await env.DB.prepare(`SELECT o.order_no, o.status, o.total_minor, o.created_at, (SELECT COUNT(*) FROM order_items i WHERE i.order_id = o.id) AS items_count
      FROM orders o WHERE o.customer_id = ? ORDER BY o.id DESC LIMIT 100`).bind(id).all();
    return json({ orders: results || [] });
  }],

  ['GET', '/api/account/orders/:no', async ({ env, request, params }) => {
    const id = await requireCustomer(env, request);
    const data = await loadOrder(env, 'order_no', params.no.toUpperCase());
    if (!data || data.order.customer_id !== id) fail(404, 'الطلب غير موجود', 'not_found');
    return json({ order: publicOrder(data) });
  }],

  ['POST', '/api/account/orders/:no/cancel', async ({ env, request, params }) => {
    const id = await requireCustomer(env, request);
    const data = await loadOrder(env, 'order_no', params.no.toUpperCase());
    if (!data || data.order.customer_id !== id) fail(404, 'الطلب غير موجود', 'not_found');
    if (data.order.status !== 'new') fail(409, 'لا يمكن إلغاء الطلب بعد بدء مراجعته. تواصل مع المتجر.', 'not_cancellable');
    await cancelOrder(env, data.order.id, 'ألغاه العميل', 'customer');
    return json({ order: publicOrder(await loadOrder(env, 'order_no', data.order.order_no)) });
  }],

  // إعادة الطلب: يعيد عناصر السلة الصالحة حاليًا (السعر والمخزون يُتحققان لاحقًا من السيرفر)
  ['POST', '/api/account/orders/:no/reorder', async ({ env, request, params }) => {
    const id = await requireCustomer(env, request);
    const data = await loadOrder(env, 'order_no', params.no.toUpperCase());
    if (!data || data.order.customer_id !== id) fail(404, 'الطلب غير موجود', 'not_found');
    const items = [], skipped = [];
    for (const i of data.items) {
      const p = i.product_id ? await env.DB.prepare('SELECT id, is_active, is_available FROM products WHERE id = ?').bind(i.product_id).first() : null;
      if (p && p.is_active && p.is_available) items.push({ product_id: i.product_id, qty: i.qty, options: JSON.parse(i.options_json || '{}') }); else skipped.push(i.name);
    }
    return json({ items, skipped });
  }],
];
