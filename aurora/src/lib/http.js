// أدوات HTTP: ردود JSON، أخطاء موحدة، كوكيز، ترويسات أمان
export class HttpError extends Error {
  constructor(status, message, code = 'error', extra = {}) {
    super(message); this.status = status; this.code = code; this.extra = extra;
  }
}
export const fail = (status, message, code, extra) => { throw new HttpError(status, message, code, extra); };

export const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers },
  });

export async function readJson(request, max = 256 * 1024) {
  const len = Number(request.headers.get('content-length') || 0);
  if (len > max) fail(413, 'حجم الطلب كبير جدًا', 'too_large');
  const text = await request.text();
  if (text.length > max) fail(413, 'حجم الطلب كبير جدًا', 'too_large');
  if (!text) return {};
  try { const v = JSON.parse(text); return v && typeof v === 'object' ? v : fail(400, 'صيغة البيانات غير صحيحة', 'bad_json'); }
  catch (e) { if (e instanceof HttpError) throw e; fail(400, 'صيغة JSON غير صالحة', 'bad_json'); }
}

export function parseCookies(header = '') {
  const out = {};
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}
export function setCookie(name, value, { maxAge, secure = true } = {}) {
  let c = `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Strict`;
  if (secure) c += '; Secure';
  if (maxAge !== undefined) c += `; Max-Age=${maxAge}`;
  return c;
}
export const clearCookie = (name, secure = true) => setCookie(name, '', { maxAge: 0, secure });

export const clientIp = (request) => request.headers.get('cf-connecting-ip') || request.headers.get('x-forwarded-for')?.split(',')[0].trim() || 'local';

export const CSP = [
  "default-src 'self'",
  "img-src 'self' data: blob:",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "script-src 'self'",
  "connect-src 'self'",
  "manifest-src 'self'",
  "worker-src 'self'",
  "frame-ancestors 'self'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join('; ');

export function secure(response) {
  const r = new Response(response.body, response);
  r.headers.set('content-security-policy', CSP);
  r.headers.set('x-content-type-options', 'nosniff');
  r.headers.set('referrer-policy', 'strict-origin-when-cross-origin');
  r.headers.set('permissions-policy', 'camera=(), microphone=(), geolocation=()');
  r.headers.set('x-frame-options', 'SAMEORIGIN');
  r.headers.set('strict-transport-security', 'max-age=31536000; includeSubDomains');
  return r;
}
