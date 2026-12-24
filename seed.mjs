// بيانات اختبار (للمعاينة فقط — ليست جزءًا من المنتج): تُنشأ عبر الـ API الحقيقي
import { readFileSync } from 'node:fs';
const base = process.env.BASE || 'http://localhost:8799';
let cookie = '';
async function call(method, path, body, raw) {
  const h = { 'x-requested-with': 'aurora', cookie };
  if (!raw) h['content-type'] = 'application/json';
  const r = await fetch(base + path, { method, headers: h, body: raw ?? (body ? JSON.stringify(body) : undefined) });
  const sc = r.headers.getSetCookie?.(); if (sc?.length) cookie = sc.map((c) => c.split(';')[0]).join('; ');
  const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(`${method} ${path} ${r.status} ${JSON.stringify(j)}`); return j;
}
await call('POST', '/api/admin/setup', { token: 'test-setup-token-1234567890', username: 'owner', password: 'long-password-1' });
const up = async (f) => (await call('POST', '/api/admin/media', null, readFileSync(new URL('./img/' + f + '.png', import.meta.url)))).media.id;
// صور PNG للاختبار فقط (الواجهة تضغطها إلى WebP عند الرفع من المتصفح)
const [p0, p1, p2, p3, p4, h1, h2, h1m, c1, c2] = await Promise.all(['p0', 'p1', 'p2', 'p3', 'p4', 'hero1', 'hero2', 'hero1m', 'cat1', 'cat2'].map(up));
const cat1 = (await call('POST', '/api/admin/categories', { name: 'مشروبات ساخنة', description: 'قهوة وشاي', image_id: c1 })).category;
const cat2 = (await call('POST', '/api/admin/categories', { name: 'أدوات التحضير', image_id: c2 })).category;
await call('POST', '/api/admin/categories', { name: 'هدايا', sort_order: 3 });
const mk = (b) => call('POST', '/api/admin/products', b).then((r) => r.product);
const prods = [];
prods.push(await mk({ name: 'بن برازيلي محمص', description: 'تحميص وسط بنكهة الشوكولاتة والمكسرات.\nمناسب للإسبريسو والفلتر.', category_id: cat1.id, price_minor: 18500, compare_price_minor: 21000, unit_type: 'weight', qty_step: 0.25, min_qty: 0.25, images: [p0, p1], stock: 12, is_featured: 1, is_highlight: 1, options: [{ name: 'الطحن', required: true, values: [{ label: 'حبوب', delta_minor: 0 }, { label: 'ناعم', delta_minor: 500 }] }] }));
prods.push(await mk({ name: 'شاي أخضر عضوي', category_id: cat1.id, price_minor: 6500, unit_type: 'pack', unit_label: 'علبة', images: [p1], stock: 40, is_featured: 1, is_suggested: 1 }));
prods.push(await mk({ name: 'ابريق تحضير زجاجي', category_id: cat2.id, price_minor: 32000, images: [p2], stock: 2, is_today_deal: 1, is_featured: 1 }));
prods.push(await mk({ name: 'مطحنة بن يدوية', category_id: cat2.id, price_minor: 54000, compare_price_minor: 62000, images: [p3], stock: 8, is_highlight: 1 }));
prods.push(await mk({ name: 'كوب سيراميك', category_id: cat2.id, price_minor: 4500, images: [p4], stock: 0, is_suggested: 1 }));
for (let i = 0; i < 6; i++) prods.push(await mk({ name: `منتج إضافي ${i + 1}`, category_id: cat1.id, price_minor: 5000 + i * 700, images: [[p0, p1, p2, p3, p4][i % 5]], stock: 20 }));
await call('POST', '/api/admin/offers', { title: 'خصم المطحنة', product_id: prods[2].id, discount_type: 'percent', value: 15, is_active: 1 });
await call('PUT', '/api/admin/settings', { changes: {
  brand: { name: 'متجر تجريبي', tagline: 'قهوة مختصة تصلك طازجة', description: 'متجر تجريبي لاختبار المنصة فقط.', logo: null },
  hero: { slides: [{ title: 'حبوب مختارة بعناية', text: 'تحميص يومي وتوصيل سريع', badge: 'وصل حديثًا', cta_label: 'تسوّق الآن', cta_link: '/c/' + cat1.slug, image_desktop: h1, image_mobile: h1m, overlay: 40 }, { title: 'أدوات التحضير', text: 'كل ما تحتاجه لفنجان مثالي', cta_label: 'اكتشف', cta_link: '/c/' + cat2.slug, image_desktop: h2, overlay: 35, align: 'end' }], autoplay: true, interval: 6 },
  contact: { phone: '01000000000', whatsapp: '201000000000', email: 'hello@example.com', address: 'المنصورة، الدقهلية', hours: 'يوميًا من 9 ص إلى 11 م', instagram: 'https://instagram.com/example' },
  commerce: { delivery_areas: [{ name: 'وسط البلد', fee_minor: 2500 }, { name: 'الجامعة', fee_minor: 3500 }], free_delivery_over_minor: 60000, payment_methods: [{ id: 'cod', label: 'الدفع عند الاستلام', enabled: true }, { id: 'wallet', label: 'محفظة إلكترونية', enabled: true, note: 'حوّل على 01000000000 وأرسل الإيصال عبر واتساب' }], currency: 'ج.م', currency_code: 'EGP' },
  texts: { announcement: 'توصيل مجاني للطلبات فوق 600 ج.م' }, meta: { setup_done: true },
} });
console.log('seeded', prods.length);
