import test from 'node:test';
import assert from 'node:assert/strict';
import { hashPassword, verifyPassword, safeEqual } from '../src/lib/crypto.js';
import { phone, normalizeAr, slugify, safeLink, escapeHtml, int } from '../src/lib/validate.js';
import { priceProduct, computeCart, resolveOptions, deliveryFor } from '../src/lib/pricing.js';
import { imageInfo } from '../src/lib/image.js';
import { sanitizeSetting, DEFAULTS } from '../src/lib/settings.js';
import { fx } from './helpers.js';

test('كلمات المرور: hash + verify', async () => {
  const h = await hashPassword('كلمة-سر-قوية-123');
  assert.match(h, /^pbkdf2\$100000\$/);
  assert.equal(await verifyPassword('كلمة-سر-قوية-123', h), true);
  assert.equal(await verifyPassword('خطأ', h), false);
  assert.notEqual(h, await hashPassword('كلمة-سر-قوية-123'), 'salt مختلف');
  assert.equal(safeEqual('a', 'a'), true); assert.equal(safeEqual('a', 'b'), false);
});
test('التحقق: هاتف/روابط/تطبيع عربي', () => {
  assert.equal(phone('٠١٠٠ ١٢٣-٤٥٦٧'), '01001234567');
  assert.throws(() => phone('12'));
  assert.equal(normalizeAr('أَحمدُ ٣'), 'احمد 3');
  assert.equal(slugify('قهوة  مختصة!'), 'قهوة-مختصة'); assert.equal(slugify('!!!'), 'item');
  assert.equal(safeLink('/c/x'), '/c/x'); assert.equal(safeLink('https://a.b'), 'https://a.b');
  assert.throws(() => safeLink('javascript:alert(1)')); assert.throws(() => safeLink('//evil.com'));
  assert.equal(escapeHtml('<a href="x">&\'</a>'), '&lt;a href=&quot;x&quot;&gt;&amp;&#39;&lt;/a&gt;');
  assert.throws(() => int('1.5'));
});
test('التسعير: عروض نسبة/مبلغ/سعر ثابت وأفضل عرض', () => {
  const p = { id: 1, category_id: 5, price_minor: 10000, compare_price_minor: null };
  assert.equal(priceProduct(p, []).price_minor, 10000);
  const r = priceProduct(p, [{ id: 1, product_id: 1, discount_type: 'percent', value: 20 }, { id: 2, category_id: 5, discount_type: 'amount', value: 3000 }, { id: 3, product_id: 2, discount_type: 'price', value: 1 }]);
  assert.equal(r.price_minor, 7000); assert.equal(r.compare_price_minor, 10000); assert.equal(r.discount_percent, 30); assert.equal(r.offer_id, 2);
  assert.equal(priceProduct({ ...p, compare_price_minor: 12000 }, []).discount_percent, 17);
});
const prod = (o = {}) => ({ id: 1, name: 'بن', slug: 'b', category_id: 1, price_minor: 5000, compare_price_minor: null, is_active: 1, is_available: 1, track_stock: 1, stock: 10, min_qty: 0.25, qty_step: 0.25, max_qty: null, unit_label: 'كجم', images: [], options: [{ name: 'التحميص', required: true, values: [{ label: 'فاتح', delta_minor: 0 }, { label: 'غامق', delta_minor: 500 }] }], ...o });
const commerce = { delivery_areas: [{ name: 'أ', fee_minor: 2000 }], delivery_fee_minor: 0, free_delivery_over_minor: 20000, min_order_minor: 0 };
test('السلة: كميات الوزن، الخيارات، المخزون، التوصيل', () => {
  const m = new Map([[1, prod()]]);
  let c = computeCart([{ product_id: 1, qty: 1.5, options: { 'التحميص': 'غامق' } }], m, [], commerce, 'أ');
  assert.equal(c.issues.length, 0); assert.equal(c.lines[0].unit_price_minor, 5500); assert.equal(c.subtotal_minor, 8250); assert.equal(c.delivery_minor, 2000); assert.equal(c.total_minor, 10250);
  c = computeCart([{ product_id: 1, qty: 0.3, options: { 'التحميص': 'فاتح' } }], m, [], commerce, 'أ'); assert.equal(c.issues[0].code, 'qty');
  c = computeCart([{ product_id: 1, qty: 1 }], m, [], commerce, 'أ'); assert.match(c.issues[0].message, /اختر/);
  c = computeCart([{ product_id: 1, qty: 1, options: { 'التحميص': 'وهمي' } }], m, [], commerce, 'أ'); assert.equal(c.issues[0].code, 'options');
  c = computeCart([{ product_id: 1, qty: 6, options: { 'التحميص': 'فاتح' } }, { product_id: 1, qty: 5, options: { 'التحميص': 'غامق' } }], m, [], commerce, 'أ');
  assert.ok(c.issues.some((i) => i.code === 'stock'), 'مجموع نفس المنتج يتجاوز المخزون');
  c = computeCart([{ product_id: 1, qty: 5, options: { 'التحميص': 'فاتح' } }], m, [], commerce, 'أ'); assert.equal(c.delivery_minor, 0, 'توصيل مجاني فوق الحد');
  c = computeCart([{ product_id: 1, qty: 1, options: { 'التحميص': 'فاتح' } }], m, [], commerce, 'غير موجودة'); assert.ok(c.delivery_error);
  c = computeCart([{ product_id: 99, qty: 1 }], m, [], commerce, 'أ'); assert.equal(c.issues[0].code, 'unavailable');
  assert.equal(deliveryFor({ delivery_areas: [], delivery_fee_minor: 700, free_delivery_over_minor: 0 }, '', 1).fee, 700);
});
test('الصور: قراءة النوع والأبعاد من البايتات', () => {
  assert.deepEqual(imageInfo(fx('a.png')), { mime: 'image/png', width: 64, height: 48 });
  assert.deepEqual(imageInfo(fx('a.jpg')), { mime: 'image/jpeg', width: 64, height: 48 });
  assert.deepEqual(imageInfo(fx('a.webp')), { mime: 'image/webp', width: 64, height: 48 });
  assert.deepEqual(imageInfo(fx('lossless.webp')), { mime: 'image/webp', width: 64, height: 48 });
  assert.equal(imageInfo(fx('fake.png')), null);
});
test('الإعدادات: تنظيف الألوان والروابط والخطوط', () => {
  const t = sanitizeSetting('theme', { colors: { primary: 'red; background:url(x)' }, font_display: 'Cairo', radius: 8 });
  assert.equal(t.colors.primary, DEFAULTS.theme.colors.primary); assert.equal(t.font_display, 'Cairo');
  assert.throws(() => sanitizeSetting('theme', { font_display: "x'}body{display:none" }));
  assert.throws(() => sanitizeSetting('hero', { slides: [{ cta_link: 'javascript:alert(1)' }] }));
  assert.throws(() => sanitizeSetting('commerce', { payment_methods: [{ label: 'x', enabled: false }] }));
  const h = sanitizeSetting('home', { sections: [{ id: 'best', enabled: true, title: 'x' }, { id: 'hack', enabled: true }] });
  assert.equal(h.sections.length, 7); assert.equal(h.sections[0].id, 'best');
});
