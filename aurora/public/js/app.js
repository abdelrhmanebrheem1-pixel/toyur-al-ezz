// نواة المتجر: الحالة، الراوتر، الهيدر/الفوتر/التنقل السفلي، السلة والمفضلة، المعاينة الحية
import { h, $, clear, icon, api, money, debounce, store, toast, ApiError } from './lib.js';

const boot = JSON.parse(document.getElementById('aurora-boot')?.textContent || '{}');
export const state = { settings: boot.settings, categories: boot.categories || [], user: null, cart: store.get('aurora_cart_v1', []), favs: store.get('aurora_favs_v1', []), preview: new URLSearchParams(location.search).has('preview') };
export const S = () => state.settings;
export const fm = (m) => money(m, state.settings.commerce);
export const mediaSrc = (id) => (id ? `/api/media/${id}` : null);

/* ---------- السلة ---------- */
export const lineKey = (pid, opts) => pid + ':' + JSON.stringify(Object.keys(opts || {}).sort().map((k) => [k, opts[k]]));
const saveCart = () => { store.set('aurora_cart_v1', state.cart); renderChrome(); };
export const cartCount = () => state.cart.length;
export function addToCart(pid, qty, options = {}, meta = {}) {
  const key = lineKey(pid, options), ex = state.cart.find((l) => l.key === key);
  if (ex) ex.qty = Math.round((ex.qty + qty) * 1000) / 1000; else state.cart.push({ key, product_id: pid, qty, options, step: meta.step || 1, min: meta.min || 1 });
  saveCart(); if (!meta.silent) toast('تمت الإضافة إلى السلة', 'ok');
}
export function setQty(key, qty) { const l = state.cart.find((x) => x.key === key); if (l) { l.qty = qty; saveCart(); } }
export function removeLine(key) { state.cart = state.cart.filter((l) => l.key !== key); saveCart(); }
export function clearCart() { state.cart = []; saveCart(); }
export function replaceCart(items) { state.cart = items.map((i) => ({ key: lineKey(i.product_id, i.options), ...i })); saveCart(); }

/* ---------- المفضلة ---------- */
export const isFav = (id) => state.favs.includes(id);
export function toggleFav(id) { state.favs = isFav(id) ? state.favs.filter((x) => x !== id) : [...state.favs, id]; store.set('aurora_favs_v1', state.favs); renderChrome(); }

/* ---------- الراوتر ---------- */
const ROUTES = [
  [/^\/$/, () => import('./views/home.js')],
  [/^\/categories\/?$/, () => import('./views/catalog.js'), 'categories'],
  [/^\/c\/([^/]+)\/?$/, () => import('./views/catalog.js'), 'category'],
  [/^\/search\/?$/, () => import('./views/catalog.js'), 'search'],
  [/^\/p\/([^/]+)\/?$/, () => import('./views/product.js')],
  [/^\/favorites\/?$/, () => import('./views/catalog.js'), 'favorites'],
  [/^\/cart\/?$/, () => import('./views/cart.js'), 'cart'],
  [/^\/checkout\/?$/, () => import('./views/cart.js'), 'checkout'],
  [/^\/order\/([^/]+)\/?$/, () => import('./views/cart.js'), 'order'],
  [/^\/track\/?$/, () => import('./views/cart.js'), 'track'],
  [/^\/(login|register)\/?$/, () => import('./views/account.js'), 'auth'],
  [/^\/account(?:\/([a-z]+))?(?:\/([^/]+))?\/?$/, () => import('./views/account.js'), 'account'],
];
let navToken = 0;
export function go(path, { replace = false } = {}) { (replace ? history.replaceState : history.pushState).call(history, {}, '', path); render(); }
export async function loadUser() {
  try { state.user = (await api('/api/account/session')).customer; } catch { state.user = null; }
}
export const requireLogin = (to) => { go('/login?next=' + encodeURIComponent(to || location.pathname), { replace: true }); };

async function render() {
  const token = ++navToken, view = $('#view'), path = location.pathname;
  closeDrawer(); renderChrome();
  const hit = ROUTES.map((r) => ({ r, m: r[0].exec(path) })).find((x) => x.m);
  clear(view).append(h('div', { class: 'loading' }, h('div', { class: 'spinner', role: 'status', 'aria-label': 'جارٍ التحميل' })));
  try {
    if (!hit) return void showError(view, 404);
    const mod = await hit.r[1]();
    const node = await mod.render({ mode: hit.r[2], params: hit.m.slice(1).map(decodeURIComponent), query: new URLSearchParams(location.search), token, isStale: () => token !== navToken });
    if (token !== navToken) return;
    clear(view).append(node); if (!state.preview || true) window.scrollTo({ top: 0, behavior: 'instant' });
  } catch (e) {
    if (token !== navToken) return;
    showError(view, e instanceof ApiError ? e.status : 500, e.message);
  }
  updateTitle();
}
function updateTitle() { const t = $('#view h1'); if (t && !/^\/(p|c)\//.test(location.pathname) && location.pathname !== '/') document.title = `${t.textContent} — ${S().brand.name || 'المتجر'}`; }
export function showError(view, status, msg) {
  clear(view).append(h('div', { class: 'container page-error' },
    icon('image'), h('h1', {}, status === 404 ? 'الصفحة غير موجودة' : 'تعذر تحميل الصفحة'),
    h('p', { class: 'muted' }, status === 404 ? 'ربما تغيّر الرابط أو لم يعد المنتج متاحًا.' : (msg || 'حدث خطأ. حاول مرة أخرى.')),
    h('div', { class: 'buy-row' }, h('a', { class: 'btn btn-primary', href: '/', 'data-link': '' }, 'العودة للرئيسية'), status !== 404 && h('button', { class: 'btn btn-ghost', onclick: () => render() }, 'إعادة المحاولة'))));
}
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[data-link]');
  if (!a || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || a.target === '_blank') return;
  const u = new URL(a.href, location.href); if (u.origin !== location.origin) return;
  e.preventDefault(); go(u.pathname + u.search);
});
window.addEventListener('popstate', render);

/* ---------- الهيكل: هيدر / فوتر / تنقل سفلي / درج ---------- */
const A = (href, cls, ...k) => h('a', { href, class: cls, 'data-link': '' }, ...k);
export function logoNode() {
  const b = S().brand;
  return h('a', { class: 'brand', href: '/', 'data-link': '', 'aria-label': b.name || 'الرئيسية' }, b.logo && h('img', { src: mediaSrc(b.logo), alt: b.name || 'الشعار', width: 120, height: 40 }), b.name && h('span', {}, b.name));
}
function searchBox() {
  const input = h('input', { type: 'search', placeholder: 'ابحث عن منتج…', 'aria-label': 'بحث', autocomplete: 'off', value: new URLSearchParams(location.search).get('q') || '' });
  const box = h('div', { class: 'suggest', role: 'listbox' });
  const run = debounce(async () => {
    const q = input.value.trim(); if (q.length < 2) return box.classList.remove('open');
    try {
      const { items } = await api('/api/products?limit=6&q=' + encodeURIComponent(q));
      clear(box);
      if (!items.length) box.append(h('p', { class: 'muted', style: { padding: '12px' } }, 'لا توجد نتائج مطابقة'));
      items.forEach((p) => box.append(h('a', { href: '/p/' + encodeURIComponent(p.slug), 'data-link': '' }, p.images[0] ? h('img', { src: p.images[0].url, alt: '', loading: 'lazy' }) : h('span', { class: 'noimg', style: { width: '44px' } }), h('div', {}, h('b', {}, p.name), h('small', {}, fm(p.price_minor))))));
      box.append(h('a', { href: '/search?q=' + encodeURIComponent(q), 'data-link': '', class: 'link', style: { justifyContent: 'center' } }, 'عرض كل النتائج'));
      box.classList.add('open');
    } catch { /* تجاهل أخطاء الاقتراحات */ }
  });
  input.addEventListener('input', run);
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && input.value.trim()) { box.classList.remove('open'); go('/search?q=' + encodeURIComponent(input.value.trim())); input.blur(); } if (e.key === 'Escape') box.classList.remove('open'); });
  document.addEventListener('click', (e) => { if (!box.contains(e.target) && e.target !== input) box.classList.remove('open'); });
  return h('div', { class: 'search', role: 'search' }, icon('search'), input, box);
}
function renderHeader() {
  const s = S(), hd = $('#header'); clear(hd);
  const cc = cartCount();
  hd.append(h('div', { class: 'container header-row' },
    h('button', { class: 'icon-btn', 'aria-label': 'القائمة', onclick: openDrawer }, icon('menu')),
    logoNode(), searchBox(),
    h('div', { class: 'actions' },
      s.commerce.favorites && A('/favorites', 'icon-btn desk', { 'aria-label': 'المفضلة' } && icon('heart'), state.favs.length ? h('span', { class: 'dot' }, state.favs.length) : null),
      A(state.user ? '/account' : '/login', 'icon-btn', icon('user'), h('span', { class: 'sr' }, 'حسابي')),
      h('a', { class: 'icon-btn', href: '/cart', 'data-link': '', 'aria-label': `السلة (${cc})` }, icon('cart'), cc ? h('span', { class: 'dot' }, cc) : null))));
  if (state.categories.length) hd.append(h('nav', { class: 'catnav', 'aria-label': 'الأقسام' }, h('div', { class: 'container' }, state.categories.slice(0, 14).map((c) => h('a', { href: '/c/' + encodeURIComponent(c.slug), 'data-link': '', class: location.pathname === '/c/' + encodeURIComponent(c.slug) ? 'on' : '' }, c.name)))));
}
function renderBottomNav() {
  const p = location.pathname, cc = cartCount();
  const item = (href, ic, label, on, extra) => h('a', { href, 'data-link': '', class: on ? 'on' : '', 'aria-current': on ? 'page' : null }, icon(ic), label, extra);
  clear($('#bottomnav')).append(
    item('/', 'home', 'الرئيسية', p === '/'), item('/categories', 'grid', 'الأقسام', p === '/categories' || p.startsWith('/c/')),
    item('/search', 'search', 'البحث', p === '/search'), item('/cart', 'cart', 'السلة', p === '/cart' || p === '/checkout', cc ? h('span', { class: 'dot' }, cc) : null),
    item(state.user ? '/account/orders' : '/track', 'orders', 'طلباتي', p.startsWith('/account') || p.startsWith('/order') || p === '/track'));
}
function renderFooter() {
  const s = S(), c = s.contact, f = $('#footer'); clear(f);
  const soc = [['facebook', 'فيسبوك'], ['instagram', 'إنستغرام'], ['x', 'إكس'], ['tiktok', 'تيك توك'], ['youtube', 'يوتيوب']].filter(([k]) => c[k]);
  f.append(h('div', { class: 'container' },
    h('div', { class: 'footer-grid' },
      h('div', {}, h('h4', {}, s.brand.name || 'المتجر'), h('p', {}, s.brand.description || s.brand.tagline || ''), soc.length ? h('div', { class: 'social' }, soc.map(([k, l]) => h('a', { href: c[k], target: '_blank', rel: 'noopener noreferrer' }, l))) : null),
      h('div', {}, h('h4', {}, 'تسوّق'), h('ul', {}, state.categories.slice(0, 6).map((x) => h('li', {}, A('/c/' + encodeURIComponent(x.slug), '', x.name))), h('li', {}, A('/track', '', 'تتبّع طلبك')))),
      h('div', {}, h('h4', {}, 'تواصل معنا'), h('ul', {}, c.phone && h('li', {}, h('a', { href: 'tel:' + c.phone, dir: 'ltr' }, c.phone)), c.whatsapp && h('li', {}, h('a', { href: 'https://wa.me/' + c.whatsapp, target: '_blank', rel: 'noopener noreferrer' }, 'واتساب')), c.email && h('li', {}, h('a', { href: 'mailto:' + c.email }, c.email)), c.address && h('li', {}, c.address), c.hours && h('li', {}, c.hours)))),
    h('div', { class: 'copy' }, h('span', {}, s.texts.footer_note || `© ${new Date().getFullYear()} ${s.brand.name || ''}`.trim()))));
}
function renderAnnounce() { const t = S().texts.announcement, a = $('#announce'); clear(a); if (t) a.append(h('div', { class: 'announce' }, t)); }
export function renderChrome() { renderAnnounce(); renderHeader(); renderBottomNav(); renderFooter(); applyBrandHead(); }
function applyBrandHead() {
  const t = S().theme; let st = $('#aurora-theme');
  const c = t.colors, css = `html:root{--ink:${c.ink};--navy:${c.navy};--primary:${c.primary};--primary-bright:${c.primary_bright};--accent:${c.accent};--surface:${c.surface};--white:${c.white};--muted:${c.muted};--radius:${t.radius}px;--font-display:'${t.font_display}',system-ui,sans-serif;--font-body:'${t.font_body}',system-ui,sans-serif}`;
  if (!st) { st = h('style', { id: 'aurora-theme' }); document.head.append(st); }
  if (st.textContent !== css) st.textContent = css;
  const fams = [...new Set([t.font_display, t.font_body])].map((f) => `family=${f.replace(/ /g, '+')}:wght@400;500;600;700`).join('&');
  const href = `https://fonts.googleapis.com/css2?${fams}&display=swap`; const l = document.querySelector('link[href^="https://fonts.googleapis.com/css2"]');
  if (l && l.href !== href) l.href = href;
}
function openDrawer() {
  const s = S(), c = s.contact, d = $('#drawer'); clear(d);
  d.append(h('div', { class: 'drawer-head' }, h('b', {}, s.brand.name || 'القائمة'), h('button', { class: 'icon-btn', 'aria-label': 'إغلاق', onclick: closeDrawer }, icon('close'))),
    h('nav', {}, A('/', '', icon('home'), 'الرئيسية'), A('/categories', '', icon('grid'), 'كل الأقسام'), A('/favorites', '', icon('heart'), 'المفضلة'), A('/track', '', icon('truck'), 'تتبّع الطلب'), A(state.user ? '/account' : '/login', '', icon('user'), state.user ? 'حسابي' : 'تسجيل الدخول')),
    state.categories.length ? h('h4', {}, 'الأقسام') : null, h('nav', {}, state.categories.map((x) => A('/c/' + encodeURIComponent(x.slug), '', x.name))),
    h('h4', {}, 'بيانات التواصل'),
    h('div', { class: 'contact-list' }, c.phone && h('a', { href: 'tel:' + c.phone }, icon('phone'), h('span', { dir: 'ltr' }, c.phone)), c.whatsapp && h('a', { href: 'https://wa.me/' + c.whatsapp, target: '_blank', rel: 'noopener noreferrer' }, icon('whatsapp'), 'واتساب'), c.address && h('span', {}, c.address), c.hours && h('span', {}, c.hours), !(c.phone || c.whatsapp || c.address) && h('span', {}, 'لم تتم إضافة بيانات التواصل بعد.')));
  d.classList.add('open'); $('#scrim').classList.add('open'); d.setAttribute('aria-hidden', 'false'); d.querySelector('button')?.focus();
}
function closeDrawer() { $('#drawer').classList.remove('open'); $('#scrim').classList.remove('open'); $('#drawer').setAttribute('aria-hidden', 'true'); }
$('#scrim').addEventListener('click', closeDrawer);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { closeDrawer(); $('#lightbox').classList.remove('open'); } });
window.addEventListener('scroll', () => $('#header').classList.toggle('scrolled', window.scrollY > 90), { passive: true });

/* ---------- معاينة التخصيص الحي (داخل لوحة الإدارة فقط) ---------- */
if (state.preview) {
  window.addEventListener('message', (e) => {
    if (e.origin !== location.origin || e.data?.type !== 'aurora:preview') return;
    state.settings = e.data.settings; renderChrome(); render();
  });
  parent.postMessage({ type: 'aurora:preview-ready' }, location.origin);
}

/* ---------- PWA ---------- */
if ('serviceWorker' in navigator && !state.preview) window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
let deferredInstall = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferredInstall = e; });
export const canInstall = () => !!deferredInstall;
export async function installApp() { if (!deferredInstall) return; deferredInstall.prompt(); await deferredInstall.userChoice; deferredInstall = null; }

loadUser().then(() => { renderChrome(); });
render();
