// قراءة المنتجات والأقسام والعروض للواجهة العامة
import { nowIso, jsonParse, normalizeAr, likeEscape } from './validate.js';
import { offerIsLive, priceProduct, parseOptions } from './pricing.js';
import { placeholders } from './db.js';

export const mediaUrl = (id) => (id ? `/api/media/${id}` : null);

export async function loadLiveOffers(env) {
  const { results } = await env.DB.prepare('SELECT * FROM offers WHERE is_active = 1').all();
  const now = nowIso();
  return (results || []).filter((o) => offerIsLive(o, now));
}

const BASE_SQL = `SELECT p.*, c.slug AS category_slug, c.name AS category_name,
  COALESCE(i.quantity, 0) AS stock, COALESCE(i.low_threshold, 5) AS low_threshold
  FROM products p LEFT JOIN categories c ON c.id = p.category_id LEFT JOIN inventory i ON i.product_id = p.id`;
const PUBLIC_WHERE = 'p.is_active = 1 AND (c.id IS NULL OR c.is_active = 1)';

export function hydrate(row) {
  return { ...row, images: jsonParse(row.images, []), options: parseOptions(row.options) };
}

export function toPublic(row, offers) {
  const p = hydrate(row);
  const pr = priceProduct(p, offers);
  const inStock = !p.track_stock || p.stock > 0;
  return {
    id: p.id, slug: p.slug, name: p.name, description: p.description,
    category: p.category_id ? { id: p.category_id, slug: p.category_slug, name: p.category_name } : null,
    images: p.images.map((id) => ({ id, url: mediaUrl(id) })),
    unit_type: p.unit_type, unit_label: p.unit_label, qty_step: p.qty_step, min_qty: p.min_qty, max_qty: p.max_qty,
    options: p.options,
    price_minor: pr.price_minor, compare_price_minor: pr.compare_price_minor, discount_percent: pr.discount_percent, offer_ends_at: pr.offer_ends_at,
    available: !!p.is_available && inStock,
    low_stock: !!p.track_stock && p.stock > 0 && p.stock <= p.low_threshold ? p.stock : null,
    max_orderable: p.track_stock ? Math.min(p.stock, p.max_qty || Infinity) : (p.max_qty || null),
    flags: { featured: !!p.is_featured, highlight: !!p.is_highlight, suggested: !!p.is_suggested, today_deal: !!p.is_today_deal },
    created_at: p.created_at,
  };
}

export async function queryProducts(env, { section, categorySlug, q, sort = 'new', limit = 24, offset = 0, ids, excludeId, categoryId } = {}) {
  const offers = await loadLiveOffers(env);
  const where = [PUBLIC_WHERE], params = [];
  if (categorySlug) { where.push('c.slug = ?'); params.push(categorySlug); }
  if (categoryId) { where.push('p.category_id = ?'); params.push(categoryId); }
  if (excludeId) { where.push('p.id <> ?'); params.push(excludeId); }
  if (ids?.length) { where.push(`p.id IN (${placeholders(ids.length)})`); params.push(...ids); }
  if (q) {
    for (const w of normalizeAr(q).split(' ').filter(Boolean).slice(0, 6)) { where.push("p.search_text LIKE ? ESCAPE '\\'"); params.push(`%${likeEscape(w)}%`); }
  }
  const flagCol = { featured: 'is_featured', highlight: 'is_highlight', suggested: 'is_suggested' }[section];
  if (flagCol) where.push(`p.${flagCol} = 1`);
  if (section === 'best') where.push('p.sold_count > 0');
  if (section === 'deals') {
    const pids = [...new Set(offers.filter((o) => o.product_id).map((o) => o.product_id))];
    const cids = [...new Set(offers.filter((o) => o.category_id).map((o) => o.category_id))];
    const parts = ['p.is_today_deal = 1'];
    if (pids.length) { parts.push(`p.id IN (${placeholders(pids.length)})`); params.push(...pids); }
    if (cids.length) { parts.push(`p.category_id IN (${placeholders(cids.length)})`); params.push(...cids); }
    where.push(`(${parts.join(' OR ')})`);
  }
  if (section === 'best') sort = 'best';
  const order = { new: 'p.created_at DESC, p.id DESC', best: 'p.sold_count DESC, p.id DESC', price_asc: 'p.price_minor ASC, p.id', price_desc: 'p.price_minor DESC, p.id', manual: 'p.sort_order ASC, p.id DESC' }[sort] || 'p.sort_order ASC, p.id DESC';
  const sql = ` FROM products p LEFT JOIN categories c ON c.id = p.category_id WHERE ${where.join(' AND ')}`;
  const total = (await env.DB.prepare('SELECT COUNT(*) AS n' + sql).bind(...params).first()).n;
  const { results } = await env.DB.prepare(`${BASE_SQL} WHERE ${where.join(' AND ')} ORDER BY ${order} LIMIT ? OFFSET ?`).bind(...params, limit, offset).all();
  return { items: (results || []).map((r) => toPublic(r, offers)), total };
}

export async function productBySlug(env, slug) {
  const row = await env.DB.prepare(`${BASE_SQL} WHERE ${PUBLIC_WHERE} AND p.slug = ?`).bind(slug).first();
  if (!row) return null;
  return toPublic(row, await loadLiveOffers(env));
}

export async function publicCategories(env) {
  const { results } = await env.DB.prepare(
    `SELECT c.id, c.slug, c.name, c.description, c.image_id,
      (SELECT COUNT(*) FROM products p WHERE p.category_id = c.id AND p.is_active = 1) AS product_count
     FROM categories c WHERE c.is_active = 1 ORDER BY c.sort_order ASC, c.id ASC`).all();
  return (results || []).map((c) => ({ id: c.id, slug: c.slug, name: c.name, description: c.description, image: mediaUrl(c.image_id), product_count: c.product_count }));
}

// سياق السلة: المنتجات (مع المخزون) + العروض
export async function loadCartContext(env, ids) {
  const uniq = [...new Set(ids)];
  const products = new Map();
  if (uniq.length) {
    const { results } = await env.DB.prepare(`${BASE_SQL} WHERE p.id IN (${placeholders(uniq.length)})`).bind(...uniq).all();
    for (const r of results || []) { const h = hydrate(r); products.set(h.id, { ...h, images: h.images.map(mediaUrl) }); }
  }
  return { products, offers: await loadLiveOffers(env) };
}
