import { h, icon, api, toast, clear, ctx, field, input, errMsg, guard } from './core.js';

const NAV = [['dashboard', 'لوحة المؤشرات', 'grid'], ['orders', 'الطلبات', 'orders'], ['products', 'المنتجات', 'box'], ['categories', 'الأقسام', 'tag'], ['offers', 'العروض', 'tag'], ['customers', 'العملاء', 'users'], ['reports', 'التقارير', 'chart'], ['customize', 'تخصيص المتجر', 'brush'], ['media', 'مكتبة الصور', 'image'], ['account', 'حسابي', 'gear']];
const TITLES = Object.fromEntries(NAV.map(([k, l]) => [k, l]));
const LOADERS = {
  dashboard: () => import('./views-a.js').then((m) => m.dashboard()), orders: () => import('./views-a.js').then((m) => m.orders()), customers: () => import('./views-a.js').then((m) => m.customers()), reports: () => import('./views-a.js').then((m) => m.reports()),
  products: () => import('./views-b.js').then((m) => m.products()), categories: () => import('./views-b.js').then((m) => m.categories()), offers: () => import('./views-b.js').then((m) => m.offers()), media: () => import('./views-b.js').then((m) => m.media()),
  customize: () => import('./views-c.js').then((m) => m.customizer()), account: () => import('./views-c.js').then((m) => m.account()),
};
const app = document.getElementById('app');

function authScreen(needsSetup) {
  const err = h('div', { class: 'err-box', hidden: true, role: 'alert' });
  const f = { token: input({ type: 'password', autocomplete: 'off', dir: 'ltr' }), username: input({ autocomplete: 'username', dir: 'ltr', required: true }), password: input({ type: 'password', autocomplete: needsSetup ? 'new-password' : 'current-password', required: true }) };
  const form = h('form', { class: 'card', novalidate: true, onsubmit: (e) => { e.preventDefault(); err.hidden = true; const btn = form.querySelector('button'); btn.disabled = true;
    api(needsSetup ? '/api/admin/setup' : '/api/admin/login', { method: 'POST', body: needsSetup ? { token: f.token.value, username: f.username.value, password: f.password.value } : { username: f.username.value, password: f.password.value } })
      .then(start).catch((x) => { err.textContent = errMsg(x); err.hidden = false; btn.disabled = false; }); } },
    h('h1', {}, needsSetup ? 'إعداد لوحة الإدارة' : 'تسجيل دخول الإدارة'), needsSetup ? h('p', { class: 'hint', style: { margin: 0 } }, 'أنشئ حساب المدير الأول. رمز الإعداد هو قيمة السر ADMIN_SETUP_TOKEN المضبوط في Cloudflare.') : null,
    needsSetup ? field('رمز الإعداد', f.token) : null, field('اسم المستخدم', f.username), field('كلمة المرور', f.password, needsSetup ? '10 أحرف على الأقل' : null), err, h('button', { class: 'btn btn-primary', type: 'submit' }, needsSetup ? 'إنشاء الحساب والدخول' : 'دخول'));
  clear(app).append(h('div', { class: 'login' }, form)); f[needsSetup ? 'token' : 'username'].focus();
}

async function shell() {
  const route = () => (location.hash.replace(/^#\/?/, '').split('/')[0] || 'dashboard');
  const main = h('main', { class: 'main' }), title = h('h1', {}), content = h('div', {});
  const side = h('aside', { class: 'side' }), scrim = h('div', { class: 'scrim' });
  const closeSide = () => { side.classList.remove('open'); scrim.classList.remove('open'); };
  const logout = async () => { await api('/api/admin/logout', { method: 'POST' }).catch(() => {}); location.hash = ''; location.reload(); };
  let badge;
  side.append(h('div', { class: 'side-brand' }, h('i'), ctx.settings.brand.name || 'لوحة الإدارة'), h('nav', {}, NAV.map(([k, l, ic]) => h('a', { href: '#/' + k, 'data-r': k }, icon(ic), l, k === 'orders' ? (badge = h('span', { class: 'n', hidden: true })) : null))),
    h('div', { class: 'side-foot' }, h('a', { href: '/', target: '_blank' }, icon('home'), 'عرض المتجر'), h('button', { onclick: logout }, icon('out'), 'تسجيل الخروج')));
  scrim.addEventListener('click', closeSide);
  main.append(h('header', { class: 'top' }, h('button', { class: 'btn-icon burger', 'aria-label': 'القائمة', onclick: () => { side.classList.add('open'); scrim.classList.add('open'); } }, icon('menu')), title), content);
  clear(app).append(h('div', { class: 'shell' }, side, main), scrim);
  let token = 0;
  async function render() {
    const r = route(), my = ++token; closeSide();
    side.querySelectorAll('a[data-r]').forEach((a) => a.classList.toggle('on', a.dataset.r === r));
    title.textContent = TITLES[r] || 'غير موجود'; document.title = `${TITLES[r] || ''} — لوحة الإدارة`;
    clear(content).append(h('div', { class: 'splash', style: { minHeight: '40vh' } }, h('div', { class: 'spinner' })));
    try {
      if (!LOADERS[r]) { content.replaceChildren(h('div', { class: 'content' }, h('div', { class: 'card empty' }, 'الصفحة غير موجودة'))); return; }
      const node = await LOADERS[r]();
      if (my === token) content.replaceChildren(node);
    } catch (e) {
      if (e.status === 401) { location.reload(); return; }
      if (my === token) content.replaceChildren(h('div', { class: 'content' }, h('div', { class: 'card' }, h('div', { class: 'err-box' }, errMsg(e)), h('button', { class: 'btn btn-ghost', style: { marginTop: '12px' }, onclick: render }, 'إعادة المحاولة'))));
    }
    api('/api/admin/orders?status=new&limit=1').then((x) => { badge.hidden = !x.total; badge.textContent = x.total; }).catch(() => {});
  }
  window.addEventListener('hashchange', render); await render();
}

async function start() {
  try {
    const st = await api('/api/admin/status');
    if (!st.authenticated) return authScreen(st.needs_setup);
    const [me, s] = await Promise.all([api('/api/admin/me'), api('/api/admin/settings')]);
    ctx.admin = me.admin; ctx.settings = s.settings;
    const t = ctx.settings.theme; const r = document.documentElement.style; // الألوان من هوية المتجر
    await shell();
  } catch (e) { clear(app).append(h('div', { class: 'login' }, h('div', { class: 'card' }, h('h1', {}, 'تعذر التحميل'), h('div', { class: 'err-box' }, errMsg(e)), h('button', { class: 'btn btn-primary', onclick: start }, 'إعادة المحاولة')))); }
}
start();
