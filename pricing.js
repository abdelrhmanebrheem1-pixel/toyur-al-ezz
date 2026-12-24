// منطق الأسعار والعروض والسلة — يُنفَّذ دائمًا على السيرفر
import { fail } from './http.js';
import { jsonParse } from './validate.js';

export const STATUSES = {
  new: 'جديد', reviewing: 'قيد المراجعة', preparing: 'جاري التجهيز',
  out_for_delivery: 'خرج للتوصيل', delivered: 'تم التسليم', cancelled: 'ملغي',
};
export const round3 = (n) => Math.round(n * 1000) / 1000;

export const offerIsLive = (o, nowIso) =>
  o.is_active === 1 && (!o.starts_at || o.starts_at <= nowIso) && (!o.ends_at || o.ends_at >= nowIso);

export function priceProduct(p, offers) {
  let price = p.price_minor, offer = null;
  let compare = p.compare_price_minor && p.compare_price_minor > p.price_minor ? p.compare_price_minor : null;
  for (const o of offers) {
    if (!(o.product_id === p.id || (o.category_id != null && o.category_id === p.category_id))) continue;
    const np = o.discount_type === 'percent' ? Math.round((p.price_minor * (100 - o.value)) / 100)
      : o.discount_type === 'amount' ? Math.max(0, p.price_minor - o.value) : o.value;
    if (np < price) { price = np; offer = o; }
  }
  if (offer) compare = Math.max(compare || 0, p.price_minor);
  const discount_percent = compare && compare > price ? Math.round(((compare - price) / compare) * 100) : 0;
  return { price_minor: price, compare_price_minor: compare && compare > price ? compare : null, discount_percent, offer_id: offer?.id ?? null, offer_ends_at: offer?.ends_at ?? null };
}

export function parseOptions(raw) {
  const arr = typeof raw === 'string' ? jsonParse(raw, []) : raw;
  return Array.isArray(arr) ? arr : [];
}

// اختيار خيارات المنتج وحساب فرق السعر (يرفض أي قيمة غير موجودة)
export function resolveOptions(product, selected = {}) {
  const defs = parseOptions(product.options);
  let delta = 0; const chosen = {}; const parts = [];
  for (const def of defs) {
    const val = selected && typeof selected === 'object' ? selected[def.name] : undefined;
    if (val === undefined || val === null || val === '') {
      if (def.required) return { error: `اختر ${def.name}` };
      continue;
    }
    const hit = (def.values || []).find((v) => v.label === val);
    if (!hit) return { error: `قيمة غير صالحة للخيار ${def.name}` };
    delta += hit.delta_minor || 0; chosen[def.name] = hit.label; parts.push(`${def.name}: ${hit.label}`);
  }
  return { delta, chosen, text: parts.join('، ') };
}

export function deliveryFor(commerce, area, subtotal) {
  const areas = commerce.delivery_areas || [];
  let fee = commerce.delivery_fee_minor || 0;
  if (areas.length) {
    const hit = areas.find((a) => a.name === area);
    if (!hit) return { error: 'اختر منطقة التوصيل من القائمة' };
    fee = hit.fee_minor;
  }
  if (commerce.free_delivery_over_minor > 0 && subtotal >= commerce.free_delivery_over_minor) fee = 0;
  return { fee };
}

/**
 * items: [{product_id, qty, options}]
 * products: Map(id -> row مع stock)
 * يعيد الأسطر والإجماليات و issues (لا يرمي خطأ؛ المستدعي يقرر)
 */
export function computeCart(items, products, offers, commerce, area) {
  const issues = [], lines = [];
  const demand = new Map();
  for (const it of items) {
    const p = products.get(Number(it.product_id));
    const base = { product_id: Number(it.product_id), options: it.options || {} };
    if (!p || !p.is_active) { issues.push({ ...base, code: 'unavailable', message: 'منتج لم يعد متاحًا' }); continue; }
    const qty = round3(Number(it.qty));
    if (!Number.isFinite(qty) || qty <= 0) { issues.push({ ...base, code: 'qty', message: `كمية غير صحيحة: ${p.name}` }); continue; }
    if (!p.is_available) { issues.push({ ...base, code: 'unavailable', message: `${p.name} غير متوفر حاليًا` }); continue; }
    if (qty < p.min_qty - 1e-9) { issues.push({ ...base, code: 'qty', message: `أقل كمية لـ ${p.name} هي ${p.min_qty}` }); continue; }
    if (p.max_qty && qty > p.max_qty + 1e-9) { issues.push({ ...base, code: 'qty', message: `أكبر كمية لـ ${p.name} هي ${p.max_qty}` }); continue; }
    const steps = (qty - p.min_qty) / p.qty_step;
    if (Math.abs(steps - Math.round(steps)) > 1e-6) { issues.push({ ...base, code: 'qty', message: `الكمية غير مطابقة لخطوة البيع (${p.qty_step}) في ${p.name}` }); continue; }
    const opt = resolveOptions(p, it.options);
    if (opt.error) { issues.push({ ...base, code: 'options', message: `${p.name}: ${opt.error}` }); continue; }
    const pr = priceProduct(p, offers);
    const unit = pr.price_minor + opt.delta;
    const compare = pr.compare_price_minor ? pr.compare_price_minor + opt.delta : null;
    lines.push({
      product_id: p.id, category_id: p.category_id, name: p.name, unit_label: p.unit_label, slug: p.slug, image: p.images?.[0] || null,
      qty, unit_price_minor: unit, compare_price_minor: compare, options: opt.chosen, options_text: opt.text,
      line_total_minor: Math.round(unit * qty), savings_minor: compare ? Math.round((compare - unit) * qty) : 0,
      stock_tracked: p.track_stock ? 1 : 0,
    });
    if (p.track_stock) demand.set(p.id, round3((demand.get(p.id) || 0) + qty));
  }
  for (const [pid, qty] of demand) {
    const p = products.get(pid);
    if (qty > p.stock + 1e-9) issues.push({ product_id: pid, code: 'stock', available: p.stock, message: p.stock > 0 ? `المتاح من ${p.name} هو ${p.stock} فقط` : `${p.name} نفد من المخزون` });
  }
  const subtotal = lines.reduce((s, l) => s + l.line_total_minor, 0);
  const savings = lines.reduce((s, l) => s + l.savings_minor, 0);
  let delivery = 0, delivery_error = null;
  if (lines.length) {
    const d = deliveryFor(commerce, area, subtotal);
    if (d.error) delivery_error = d.error; else delivery = d.fee;
  }
  if (commerce.min_order_minor > 0 && subtotal < commerce.min_order_minor && lines.length)
    issues.push({ code: 'min_order', message: 'لم يتم الوصول للحد الأدنى للطلب', min_order_minor: commerce.min_order_minor });
  return { lines, subtotal_minor: subtotal, savings_minor: savings, delivery_minor: delivery, total_minor: subtotal + delivery, issues, delivery_error };
}
export const mustBeValid = (cart) => {
  if (!cart.lines.length) fail(422, 'السلة فارغة', 'empty_cart');
  if (cart.issues.length) fail(409, cart.issues[0].message, 'cart_issue', { issues: cart.issues });
};
