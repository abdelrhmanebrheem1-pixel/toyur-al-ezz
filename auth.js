// الجلسات: توكن عشوائي في كوكي HttpOnly، ويُخزَّن في D1 كـ SHA-256 فقط
import { randomToken, sha256hex } from './crypto.js';
import { parseCookies, setCookie, clearCookie, fail } from './http.js';

export const COOKIES = { admin: 'aurora_admin', customer: 'aurora_cust' };
const TABLES = { admin: ['admin_sessions', 'admin_id'], customer: ['customer_sessions', 'customer_id'] };
const days = (env) => Math.min(60, Math.max(1, Number(env.SESSION_DAYS) || 14));

export async function createSession(env, kind, userId, extra = {}) {
  const [table, col] = TABLES[kind];
  const token = randomToken(32);
  const maxAge = days(env) * 86400;
  const expires = new Date(Date.now() + maxAge * 1000).toISOString();
  const id = await sha256hex(token);
  if (kind === 'admin') {
    await env.DB.prepare(`INSERT INTO ${table}(id, ${col}, expires_at, ip, user_agent) VALUES(?,?,?,?,?)`)
      .bind(id, userId, expires, extra.ip || '', (extra.ua || '').slice(0, 200)).run();
  } else {
    await env.DB.prepare(`INSERT INTO ${table}(id, ${col}, expires_at) VALUES(?,?,?)`).bind(id, userId, expires).run();
  }
  return setCookie(COOKIES[kind], token, { maxAge, secure: extra.secure !== false });
}
export async function getSessionUserId(env, request, kind) {
  const token = parseCookies(request.headers.get('cookie') || '')[COOKIES[kind]];
  if (!token || token.length < 20) return null;
  const [table, col] = TABLES[kind];
  const row = await env.DB.prepare(`SELECT ${col} AS uid FROM ${table} WHERE id = ? AND expires_at > ?`)
    .bind(await sha256hex(token), new Date().toISOString()).first();
  return row ? row.uid : null;
}
export async function destroySession(env, request, kind, secure = true) {
  const token = parseCookies(request.headers.get('cookie') || '')[COOKIES[kind]];
  if (token) await env.DB.prepare(`DELETE FROM ${TABLES[kind][0]} WHERE id = ?`).bind(await sha256hex(token)).run();
  return clearCookie(COOKIES[kind], secure);
}
export async function requireAdmin(env, request) {
  const id = await getSessionUserId(env, request, 'admin');
  if (!id) fail(401, 'يجب تسجيل الدخول إلى لوحة الإدارة', 'unauthorized');
  return id;
}
export async function requireCustomer(env, request) {
  const id = await getSessionUserId(env, request, 'customer');
  if (!id) fail(401, 'يجب تسجيل الدخول', 'unauthorized');
  return id;
}
