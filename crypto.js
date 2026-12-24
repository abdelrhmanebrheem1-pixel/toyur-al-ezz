// تشفير كلمات المرور (PBKDF2-SHA256) وتوكنات الجلسات
const ITER = 100000; // أقصى قيمة تدعمها Workers لـ PBKDF2
const enc = new TextEncoder();
const b64 = (buf) => { let s = ''; new Uint8Array(buf).forEach((b) => (s += String.fromCharCode(b))); return btoa(s); };
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

async function derive(password, salt, iterations) {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  return crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256);
}
export function safeEqual(a, b) {
  const x = enc.encode(String(a)), y = enc.encode(String(b));
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] || 0) ^ (y[i] || 0);
  return diff === 0;
}
export async function hashPassword(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `pbkdf2$${ITER}$${b64(salt)}$${b64(await derive(password, salt, ITER))}`;
}
export async function verifyPassword(password, stored) {
  try {
    const [algo, it, salt, hash] = String(stored).split('$');
    if (algo !== 'pbkdf2') return false;
    return safeEqual(b64(await derive(password, unb64(salt), Number(it))), hash);
  } catch { return false; }
}
export async function sha256hex(text) { return hex(await crypto.subtle.digest('SHA-256', enc.encode(text))); }
export function randomToken(bytes = 32) {
  return b64(crypto.getRandomValues(new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function randomId(bytes = 12) { return hex(crypto.getRandomValues(new Uint8Array(bytes))); }
