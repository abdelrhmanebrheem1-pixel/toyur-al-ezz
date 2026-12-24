// التحقق من المدخلات وتنظيفها
import { fail } from './http.js';

const AR_DIGITS = '٠١٢٣٤٥٦٧٨٩', FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
export const latinDigits = (s) => String(s ?? '').replace(/[٠-٩۰-۹]/g, (d) => { const i = AR_DIGITS.indexOf(d); return String(i >= 0 ? i : FA_DIGITS.indexOf(d)); });

export function str(v, { min = 0, max = 500, label = 'الحقل', required = false } = {}) {
  let s = typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim() : (v == null ? '' : String(v).trim());
  if (!s && required) fail(422, `${label} مطلوب`, 'validation', { field: label });
  if (s && s.length < min) fail(422, `${label} قصير جدًا`, 'validation', { field: label });
  if (s.length > max) fail(422, `${label} طويل جدًا (الحد ${max} حرف)`, 'validation', { field: label });
  return s;
}
export function int(v, { min = -Infinity, max = Infinity, label = 'القيمة', def } = {}) {
  if ((v === undefined || v === null || v === '') && def !== undefined) return def;
  const n = Number(latinDigits(v));
  if (!Number.isInteger(n)) fail(422, `${label} يجب أن تكون عددًا صحيحًا`, 'validation', { field: label });
  if (n < min || n > max) fail(422, `${label} خارج النطاق المسموح`, 'validation', { field: label });
  return n;
}
export function num(v, { min = -Infinity, max = Infinity, label = 'القيمة', def } = {}) {
  if ((v === undefined || v === null || v === '') && def !== undefined) return def;
  const n = Number(latinDigits(v));
  if (!Number.isFinite(n)) fail(422, `${label} يجب أن تكون رقمًا`, 'validation', { field: label });
  if (n < min || n > max) fail(422, `${label} خارج النطاق المسموح`, 'validation', { field: label });
  return n;
}
export const flag = (v, def = 0) => (v === undefined || v === null ? def : (v === true || v === 1 || v === '1' || v === 'true') ? 1 : 0);
export function oneOf(v, list, label = 'القيمة', def) {
  if ((v === undefined || v === '') && def !== undefined) return def;
  if (!list.includes(v)) fail(422, `${label} غير صالح`, 'validation', { field: label });
  return v;
}
export function phone(v, label = 'رقم الهاتف', required = true) {
  const raw = latinDigits(v).replace(/[\s\-().]/g, '');
  if (!raw && !required) return '';
  if (!/^\+?\d{8,15}$/.test(raw)) fail(422, `${label} غير صحيح`, 'validation', { field: label });
  return raw;
}
export function password(v, label = 'كلمة المرور') {
  const s = typeof v === 'string' ? v : '';
  if (s.length < 8) fail(422, `${label} يجب ألا تقل عن 8 أحرف`, 'validation', { field: label });
  if (s.length > 128) fail(422, `${label} طويلة جدًا`, 'validation', { field: label });
  return s;
}
export const isMediaId = (v) => typeof v === 'string' && /^[a-f0-9]{24}$/.test(v);
export const color = (v, def) => (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v.toLowerCase() : def);
export function safeLink(v) {
  const s = str(v, { max: 300 });
  if (!s) return '';
  if (/^(\/(?!\/)|#|https:\/\/|tel:|mailto:)/i.test(s)) return s;
  fail(422, 'الرابط غير آمن. استخدم رابطًا يبدأ بـ / أو https://', 'validation');
}
export const escapeHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// تطبيع النص العربي للبحث: إزالة التشكيل وتوحيد الألف والياء والتاء المربوطة
export function normalizeAr(s) {
  return latinDigits(String(s ?? '')).toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي')
    .replace(/\s+/g, ' ').trim();
}
export function slugify(s) {
  const base = latinDigits(String(s ?? '')).toLowerCase().trim()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 80);
  return base || 'item';
}
export const likeEscape = (s) => s.replace(/[\\%_]/g, (c) => '\\' + c);
export const nowIso = () => new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
export const jsonParse = (s, def) => { try { return JSON.parse(s); } catch { return def; } };
