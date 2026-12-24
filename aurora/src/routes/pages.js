// صفحات المتجر (SEO ديناميكي) + manifest + sitemap + robots
import { getSettings, FONTS } from '../lib/settings.js';
import { productBySlug, publicCategories, mediaUrl } from '../lib/catalog.js';
import { escapeHtml } from '../lib/validate.js';

const jsonForHtml = (o) => JSON.stringify(o).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
const major = (m) => (m / 100).toFixed(2);

export function themeCss(theme) {
  const c = theme.colors;
  return `html:root{--ink:${c.ink};--navy:${c.navy};--primary:${c.primary};--primary-bright:${c.primary_bright};--accent:${c.accent};--surface:${c.surface};--white:${c.white};--muted:${c.muted};--radius:${theme.radius}px;--font-display:'${theme.font_display}',system-ui,sans-serif;--font-body:'${theme.font_body}',system-ui,sans-serif}`;
}
export function fontsHref(theme) {
  const fams = [...new Set([theme.font_display, theme.font_body])].filter((f) => FONTS.includes(f));
  return 'https://fonts.googleapis.com/css2?' + fams.map((f) => `family=${f.replace(/ /g, '+')}:wght@400;500;600;700`).join('&') + '&display=swap';
}

async function pageMeta(env, url, settings) {
  const origin = url.origin, b = settings.brand, seo = settings.seo;
  const brand = b.name || 'المتجر';
  let m = { status: 200, title: seo.title || (b.tagline ? `${brand} — ${b.tagline}` : brand), description: seo.description || b.description || b.tagline || '', image: seo.og_image ? mediaUrl(seo.og_image) : (b.logo ? mediaUrl(b.logo) : ''), type: 'website', ld: null, robots: 'index,follow' };
  const path = url.pathname;
  let hit;
  if ((hit = path.match(/^\/p\/([^/]+)\/?$/))) {
    const p = await productBySlug(env, decodeURIComponent(hit[1]));
    if (!p) return { ...m, status: 404, title: `المنتج غير موجود — ${brand}`, robots: 'noindex' };
    m = { ...m, title: `${p.name} — ${brand}`, description: (p.description || `${p.name} من ${brand}`).slice(0, 160), image: p.images[0]?.url || m.image, type: 'product' };
    m.ld = { '@context': 'https://schema.org', '@type': 'Product', name: p.name, description: p.description, image: p.images.map((i) => origin + i.url), sku: String(p.id),
      offers: { '@type': 'Offer', price: major(p.price_minor), priceCurrency: settings.commerce.currency_code, availability: p.available ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock', url: origin + path } };
  } else if ((hit = path.match(/^\/c\/([^/]+)\/?$/))) {
    const c = (await publicCategories(env)).find((x) => x.slug === decodeURIComponent(hit[1]));
    if (!c) return { ...m, status: 404, title: `القسم غير موجود — ${brand}`, robots: 'noindex' };
    m = { ...m, title: `${c.name} — ${brand}`, description: c.description || `تسوّق ${c.name} من ${brand}`, image: c.image || m.image };
  } else if (/^\/(cart|checkout|account|login|register|favorites|order|track)/.test(path)) {
    m.robots = 'noindex,nofollow'; m.title = `${brand}`;
  }
  return m;
}

export async function serveShell(env, request, url) {
  const [settings, categories] = await Promise.all([getSettings(env), publicCategories(env)]);
  const meta = await pageMeta(env, url, settings);
  const asset = await env.ASSETS.fetch(new Request(new URL('/index.html', url), { headers: request.headers }));
  let html = await asset.text();
  const e = escapeHtml, t = settings.theme;
  const icon = settings.brand.favicon ? mediaUrl(settings.brand.favicon) : '/icons/icon-192.png';
  const head = [
    `<title>${e(meta.title)}</title>`,
    meta.description && `<meta name="description" content="${e(meta.description)}">`,
    `<meta name="robots" content="${meta.robots}">`,
    `<link rel="canonical" href="${e(url.origin + url.pathname)}">`,
    `<meta property="og:type" content="${meta.type}"><meta property="og:title" content="${e(meta.title)}"><meta property="og:site_name" content="${e(settings.brand.name)}">`,
    meta.description && `<meta property="og:description" content="${e(meta.description)}">`,
    meta.image && `<meta property="og:image" content="${e(url.origin + meta.image)}">`,
    `<meta name="theme-color" content="${t.colors.navy}">`,
    `<link rel="icon" href="${e(icon)}"><link rel="apple-touch-icon" href="/icons/icon-192.png">`,
    `<link rel="manifest" href="/manifest.webmanifest">`,
    `<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>`,
    `<link rel="stylesheet" href="${fontsHref(t)}">`,
    `<style id="aurora-theme">${themeCss(t)}</style>`,
    meta.ld && `<script type="application/ld+json">${jsonForHtml(meta.ld)}</script>`,
  ].filter(Boolean).join('\n');
  html = html.replace('<!--AURORA_HEAD-->', () => head).replace('<!--AURORA_BOOT-->', () => `<script type="application/json" id="aurora-boot">${jsonForHtml({ settings, categories })}</script>`);
  return new Response(html, { status: meta.status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' } });
}

export async function manifest(env) {
  const s = await getSettings(env), name = s.brand.name || 'المتجر';
  return new Response(JSON.stringify({
    name, short_name: name.slice(0, 12), description: s.brand.tagline || s.brand.description || '', start_url: '/', scope: '/', display: 'standalone', dir: 'rtl', lang: 'ar',
    theme_color: s.theme.colors.navy, background_color: s.theme.colors.surface,
    icons: [{ src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' }, { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' }, { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }],
    shortcuts: [{ name: 'السلة', url: '/cart' }, { name: 'طلباتي', url: '/account/orders' }],
  }), { headers: { 'content-type': 'application/manifest+json; charset=utf-8', 'cache-control': 'public, max-age=300' } });
}

export async function sitemap(env, url) {
  const { results: prods } = await env.DB.prepare('SELECT p.slug, p.updated_at FROM products p LEFT JOIN categories c ON c.id = p.category_id WHERE p.is_active = 1 AND (c.id IS NULL OR c.is_active = 1) ORDER BY p.id DESC LIMIT 5000').all();
  const cats = await publicCategories(env), o = url.origin;
  const u = (loc, last) => `<url><loc>${escapeHtml(o + loc)}</loc>${last ? `<lastmod>${last.slice(0, 10)}</lastmod>` : ''}</url>`;
  const xml = `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${u('/')}${cats.map((c) => u('/c/' + encodeURIComponent(c.slug))).join('')}${(prods || []).map((p) => u('/p/' + encodeURIComponent(p.slug), p.updated_at)).join('')}</urlset>`;
  return new Response(xml, { headers: { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'public, max-age=3600' } });
}
export const robots = (url) => new Response(`User-agent: *\nDisallow: /admin\nDisallow: /api/\nDisallow: /checkout\nDisallow: /account\nDisallow: /cart\nAllow: /\nSitemap: ${url.origin}/sitemap.xml\n`, { headers: { 'content-type': 'text/plain; charset=utf-8' } });
