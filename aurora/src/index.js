// AURORA — نقطة الدخول: الراوتر، الأمان، الصفحات، المهام المجدولة
import { json, HttpError, secure as secureHeaders } from './lib/http.js';
import { requireAdmin } from './lib/auth.js';
import { routes as storeRoutes } from './routes/store.js';
import { routes as accountRoutes } from './routes/account.js';
import { routes as adminRoutes, PUBLIC_ADMIN, cleanup } from './routes/admin.js';
import { serveShell, manifest, sitemap, robots } from './routes/pages.js';

const compile = (list) => list.map(([method, path, handler]) => ({ method, path, handler, re: new RegExp('^' + path.replace(/:([a-z]+)/g, '(?<$1>[^/]+)') + '/?$') }));
const ROUTES = compile([...storeRoutes, ...accountRoutes, ...adminRoutes]);
const SHELL = /^\/(?:$|categories\/?$|c\/|p\/|search\/?$|cart\/?$|checkout\/?$|order\/|track\/?$|account(?:\/|$)|login\/?$|register\/?$|favorites\/?$)/;

async function handleApi(request, env, url) {
  const method = request.method === 'HEAD' ? 'GET' : request.method;
  let matched = null, pathHit = false;
  for (const r of ROUTES) {
    const m = r.re.exec(url.pathname);
    if (!m) continue;
    pathHit = true;
    if (r.method === method) { matched = { r, params: m.groups || {} }; break; }
  }
  if (!matched) return json({ error: { message: pathHit ? 'الطريقة غير مسموحة' : 'المسار غير موجود', code: pathHit ? 'method_not_allowed' : 'not_found' } }, pathHit ? 405 : 404);
  if (method !== 'GET') {
    // حماية CSRF: ترويسة مخصصة (لا يمكن إرسالها من نموذج خارجي) + فحص Origin
    if (request.headers.get('x-requested-with') !== 'aurora') return json({ error: { message: 'طلب غير مصرّح به', code: 'csrf' } }, 403);
    const origin = request.headers.get('origin');
    if (origin && new URL(origin).host !== url.host) return json({ error: { message: 'مصدر الطلب غير مسموح', code: 'csrf' } }, 403);
  }
  const ctx = { env, request, url, params: matched.params, secure: url.protocol === 'https:', adminId: null };
  if (url.pathname.startsWith('/api/admin/') && !PUBLIC_ADMIN.has(url.pathname.replace(/\/$/, ''))) ctx.adminId = await requireAdmin(env, request);
  return matched.r.handler(ctx);
}

async function handle(request, env) {
  const url = new URL(request.url);
  const p = url.pathname;
  if (p.startsWith('/api/')) return handleApi(request, env, url);
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method Not Allowed', { status: 405 });
  if (p === '/manifest.webmanifest') return manifest(env);
  if (p === '/sitemap.xml') return sitemap(env, url);
  if (p === '/robots.txt') return robots(url);
  // افصل لوحة الإدارة عن واجهة المتجر: الجذر دائمًا متجر العملاء.
  if (p === '/admin') return Response.redirect(new URL('/admin/', url), 308);
  if (p === '/admin/') {
    const adminUrl = new URL('/admin/index.html', url);
    return env.ASSETS.fetch(new Request(adminUrl, { method: request.method, headers: request.headers }));
  }
  if (SHELL.test(p)) return serveShell(env, request, url);
  let res = await env.ASSETS.fetch(request);
  if (res.status === 404) {
    const nf = await env.ASSETS.fetch(new Request(new URL('/404.html', url)));
    return new Response(nf.body, { status: 404, headers: { 'content-type': 'text/html; charset=utf-8' } });
  }
  if (p === '/sw.js') { res = new Response(res.body, res); res.headers.set('cache-control', 'no-cache'); }
  return res;
}

export default {
  async fetch(request, env) {
    try { return secureHeaders(await handle(request, env)); }
    catch (e) {
      if (e instanceof HttpError) return secureHeaders(json({ error: { message: e.message, code: e.code, ...e.extra } }, e.status));
      console.error('Unhandled error', e?.stack || e);
      return secureHeaders(json({ error: { message: 'حدث خطأ غير متوقع. حاول مرة أخرى.', code: 'internal' } }, 500));
    }
  },
  async scheduled(_event, env) { await cleanup(env); },
};
