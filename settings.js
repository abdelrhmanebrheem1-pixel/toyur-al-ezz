// إعدادات المتجر القابلة للتخصيص بالكامل من لوحة الإدارة (لا توجد بيانات نشاط ثابتة)
import { fail } from './http.js';
import { str, int, flag, oneOf, color, safeLink, isMediaId, phone, slugify } from './validate.js';

export const FONTS = ['Readex Pro', 'IBM Plex Sans Arabic', 'Cairo', 'Tajawal', 'Almarai', 'Noto Kufi Arabic', 'Alexandria', 'Changa', 'El Messiri', 'Rubik'];
export const SECTION_IDS = ['categories', 'featured', 'deals', 'best', 'latest', 'highlight', 'suggested'];
export const COLOR_KEYS = ['ink', 'navy', 'primary', 'primary_bright', 'accent', 'surface', 'white', 'muted'];

export const DEFAULTS = {
  brand: { name: 'طيور العز', tagline: '', description: '', logo: null, favicon: null },
  theme: {
    colors: { ink: '#172820', navy: '#173D30', primary: '#246348', primary_bright: '#347D5B', accent: '#D6A84B', surface: '#F4F7F2', white: '#FFFFFF', muted: '#66766D' },
    font_display: 'Readex Pro', font_body: 'IBM Plex Sans Arabic', radius: 14,
  },
  hero: { slides: [], autoplay: true, interval: 6 },
  home: {
    sections: [
      { id: 'categories', enabled: true, title: 'تسوّق حسب القسم', layout: 'cards', limit: 12 },
      { id: 'featured', enabled: true, title: 'مختارات المتجر', layout: 'carousel', limit: 12 },
      { id: 'deals', enabled: true, title: 'عروض اليوم', layout: 'carousel', limit: 12 },
      { id: 'best', enabled: true, title: 'الأكثر مبيعًا', layout: 'grid', limit: 8 },
      { id: 'latest', enabled: true, title: 'أحدث المنتجات', layout: 'grid', limit: 8 },
      { id: 'highlight', enabled: true, title: 'منتجات مميزة', layout: 'carousel', limit: 12 },
      { id: 'suggested', enabled: true, title: 'مقترحة لك', layout: 'grid', limit: 8 },
    ],
  },
  contact: { phone: '', whatsapp: '', email: '', address: '', hours: '', facebook: '', instagram: '', x: '', tiktok: '', youtube: '' },
  commerce: {
    currency: 'ج.م', currency_code: 'EGP', decimals: 2, delivery_areas: [], delivery_fee_minor: 0, free_delivery_over_minor: 0, min_order_minor: 0,
    payment_methods: [{ id: 'cod', label: 'الدفع عند الاستلام', enabled: true, note: '' }],
    guest_checkout: true, favorites: true, whatsapp_button: true, low_stock_threshold: 5,
  },
  texts: { announcement: '', hero_cta: 'تسوّق الآن', add_to_cart: 'أضف للسلة', checkout_button: 'إتمام الطلب', footer_note: '', order_success_note: 'سنتواصل معك قريبًا لتأكيد الطلب.' },
  seo: { title: '', description: '', og_image: null },
  meta: { setup_done: false },
};
export const KEYS = Object.keys(DEFAULTS);

const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
export function deepMerge(base, over) {
  if (!isObj(base) || !isObj(over)) return over === undefined ? base : over;
  const out = { ...base };
  for (const k of Object.keys(over)) out[k] = isObj(base[k]) ? deepMerge(base[k], over[k]) : over[k];
  return out;
}
const media = (v) => (v == null || v === '' ? null : isMediaId(v) ? v : fail(422, 'معرّف الصورة غير صالح', 'validation'));
const url = (v) => { const s = safeLink(v); return s && !/^https:\/\//i.test(s) ? fail(422, 'روابط التواصل الاجتماعي يجب أن تبدأ بـ https://', 'validation') : s; };

const SANITIZERS = {
  brand: (v) => ({ name: str(v.name, { max: 60, label: 'اسم المتجر' }), tagline: str(v.tagline, { max: 120 }), description: str(v.description, { max: 400 }), logo: media(v.logo), favicon: media(v.favicon) }),
  theme: (v) => {
    const colors = {}; for (const k of COLOR_KEYS) colors[k] = color(v.colors?.[k], DEFAULTS.theme.colors[k]);
    return { colors, font_display: oneOf(v.font_display, FONTS, 'الخط', DEFAULTS.theme.font_display), font_body: oneOf(v.font_body, FONTS, 'الخط', DEFAULTS.theme.font_body), radius: int(v.radius, { min: 0, max: 28, def: 14, label: 'استدارة الحواف' }) };
  },
  hero: (v) => {
    const slides = (Array.isArray(v.slides) ? v.slides : []).slice(0, 8).map((s) => ({
      title: str(s.title, { max: 120 }), text: str(s.text, { max: 300 }), badge: str(s.badge, { max: 40 }),
      cta_label: str(s.cta_label, { max: 40 }), cta_link: safeLink(s.cta_link),
      image_desktop: media(s.image_desktop), image_mobile: media(s.image_mobile),
      text_color: color(s.text_color, '#ffffff'), overlay: int(s.overlay, { min: 0, max: 90, def: 45 }), align: oneOf(s.align, ['start', 'center', 'end'], 'المحاذاة', 'start'),
    }));
    return { slides, autoplay: !!flag(v.autoplay, 1), interval: int(v.interval, { min: 3, max: 20, def: 6 }) };
  },
  home: (v) => {
    const seen = new Set(), sections = [];
    for (const s of Array.isArray(v.sections) ? v.sections : []) {
      if (!SECTION_IDS.includes(s.id) || seen.has(s.id)) continue; seen.add(s.id);
      const isCat = s.id === 'categories';
      sections.push({ id: s.id, enabled: !!flag(s.enabled, 1), title: str(s.title, { max: 60 }), layout: oneOf(s.layout, isCat ? ['cards', 'circles', 'wide'] : ['grid', 'carousel'], 'شكل العرض', isCat ? 'cards' : 'grid'), limit: int(s.limit, { min: 2, max: 24, def: 8 }) });
    }
    for (const d of DEFAULTS.home.sections) if (!seen.has(d.id)) sections.push({ ...d, enabled: false });
    return { sections };
  },
  contact: (v) => ({
    phone: str(v.phone, { max: 30 }), whatsapp: phone(v.whatsapp, 'رقم واتساب', false).replace(/^\+/, ''), email: str(v.email, { max: 120 }),
    address: str(v.address, { max: 200 }), hours: str(v.hours, { max: 120 }),
    facebook: url(v.facebook), instagram: url(v.instagram), x: url(v.x), tiktok: url(v.tiktok), youtube: url(v.youtube),
  }),
  commerce: (v) => {
    const areas = (Array.isArray(v.delivery_areas) ? v.delivery_areas : []).slice(0, 200).map((a) => ({ name: str(a.name, { max: 60, required: true, label: 'اسم المنطقة' }), fee_minor: int(a.fee_minor, { min: 0, max: 1e8, def: 0, label: 'رسوم التوصيل' }) }));
    const pm = (Array.isArray(v.payment_methods) ? v.payment_methods : []).slice(0, 10).map((m, i) => ({ id: slugify(m.id || m.label || 'm' + i), label: str(m.label, { max: 60, required: true, label: 'اسم طريقة الدفع' }), enabled: !!flag(m.enabled, 1), note: str(m.note, { max: 300 }) }));
    if (!pm.some((m) => m.enabled)) fail(422, 'يجب تفعيل طريقة دفع واحدة على الأقل', 'validation');
    if (new Set(pm.map((m) => m.id)).size !== pm.length) fail(422, 'أسماء طرق الدفع مكررة', 'validation');
    return {
      currency: str(v.currency, { max: 12 }) || 'ج.م', currency_code: (/^[A-Za-z]{3}$/.test(v.currency_code || '') ? v.currency_code.toUpperCase() : 'EGP'), decimals: int(v.decimals, { min: 0, max: 2, def: 2 }),
      delivery_areas: areas, delivery_fee_minor: int(v.delivery_fee_minor, { min: 0, max: 1e8, def: 0 }),
      free_delivery_over_minor: int(v.free_delivery_over_minor, { min: 0, max: 1e10, def: 0 }), min_order_minor: int(v.min_order_minor, { min: 0, max: 1e10, def: 0 }),
      payment_methods: pm, guest_checkout: !!flag(v.guest_checkout, 1), favorites: !!flag(v.favorites, 1), whatsapp_button: !!flag(v.whatsapp_button, 1),
      low_stock_threshold: int(v.low_stock_threshold, { min: 0, max: 10000, def: 5 }),
    };
  },
  texts: (v) => Object.fromEntries(Object.keys(DEFAULTS.texts).map((k) => [k, str(v[k], { max: 200 }) || (k === 'announcement' || k === 'footer_note' ? '' : DEFAULTS.texts[k])])),
  seo: (v) => ({ title: str(v.title, { max: 70 }), description: str(v.description, { max: 200 }), og_image: media(v.og_image) }),
  meta: (v) => ({ setup_done: !!flag(v.setup_done, 0) }),
};
export function sanitizeSetting(key, value) {
  if (!SANITIZERS[key]) fail(404, 'قسم إعدادات غير معروف', 'not_found');
  if (!isObj(value)) fail(422, 'صيغة الإعدادات غير صحيحة', 'validation');
  return SANITIZERS[key](value);
}
export async function getSettings(env) {
  const { results } = await env.DB.prepare('SELECT key, value FROM settings').all();
  const out = structuredClone(DEFAULTS);
  for (const r of results || []) { if (!KEYS.includes(r.key)) continue; try { out[r.key] = deepMerge(DEFAULTS[r.key], JSON.parse(r.value)); } catch { /* تجاهل قيمة تالفة */ } }
  return out;
}
export async function saveSetting(env, key, value) {
  const clean = sanitizeSetting(key, value);
  await env.DB.prepare("INSERT INTO settings(key, value, updated_at) VALUES(?1, ?2, strftime('%Y-%m-%dT%H:%M:%SZ','now')) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at")
    .bind(key, JSON.stringify(clean)).run();
  return clean;
}
