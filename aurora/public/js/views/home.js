import { h, api, icon } from '../lib.js';
import { S, state, mediaSrc } from '../app.js';
import { productCard, catCard, sectionHead, skeletonGrid } from './shared.js';

function hero() {
  const hs = S().hero, slides = hs.slides;
  const box = h('div', { class: 'hero-box', style: { '--dur': hs.interval + 's' } });
  if (!slides.length) {
    const b = S().brand;
    box.append(h('div', { class: 'hero-slide on a-start' }, h('div', { class: 'hero-copy', style: { color: '#fff' } }, b.tagline ? h('h1', {}, b.tagline) : h('h1', {}, b.name || 'مرحبًا بك'), b.description && h('p', {}, b.description), h('a', { class: 'btn btn-lime', href: '/categories', 'data-link': '' }, S().texts.hero_cta))));
    return h('section', { class: 'hero container' }, box);
  }
  const els = slides.map((s, i) => {
    const cta = s.cta_label && s.cta_link ? (/^\//.test(s.cta_link) ? h('a', { class: 'btn btn-lime', href: s.cta_link, 'data-link': '' }, s.cta_label) : h('a', { class: 'btn btn-lime', href: s.cta_link }, s.cta_label)) : null;
    const Title = i === 0 ? 'h1' : 'h2';
    return h('div', { class: `hero-slide a-${s.align}` + (i === 0 ? ' on' : ''), style: { '--ov': s.overlay, color: s.text_color }, 'aria-hidden': i === 0 ? null : 'true' },
      s.image_desktop ? h('picture', {}, s.image_mobile && h('source', { media: '(max-width:720px)', srcset: mediaSrc(s.image_mobile) }), h('img', { src: mediaSrc(s.image_desktop), alt: '', fetchpriority: i === 0 ? 'high' : 'low', loading: i === 0 ? 'eager' : 'lazy' })) : null,
      h('div', { class: 'hero-copy' }, s.badge && h('span', { class: 'tag' }, s.badge), s.title && h(Title, {}, s.title), s.text && h('p', {}, s.text), cta));
  });
  box.append(...els);
  if (slides.length > 1) {
    let cur = 0, timer;
    const bars = slides.map((_, i) => h('button', { 'aria-label': `الشريحة ${i + 1}`, onclick: () => show(i, true) }));
    const show = (i, manual) => { cur = i; els.forEach((e, k) => { e.classList.toggle('on', k === i); e.setAttribute('aria-hidden', k === i ? 'false' : 'true'); }); bars.forEach((b, k) => { b.classList.toggle('on', k === i); b.classList.toggle('done', k < i); b.style.animation = 'none'; void b.offsetWidth; b.style.animation = ''; }); schedule(); };
    const schedule = () => { clearTimeout(timer); if (hs.autoplay && !matchMedia('(prefers-reduced-motion: reduce)').matches) timer = setTimeout(() => { if (!document.body.contains(box)) return; show((cur + 1) % slides.length); }, hs.interval * 1000); };
    box.append(h('div', { class: 'hero-bar' }, bars));
    box.addEventListener('mouseenter', () => { clearTimeout(timer); box.classList.add('paused'); }); box.addEventListener('mouseleave', () => { box.classList.remove('paused'); schedule(); });
    show(0);
  }
  return h('section', { class: 'hero container', 'aria-roledescription': 'carousel' }, box);
}
const HREF = { featured: '/search?section=featured', deals: '/search?section=deals', best: '/search?section=best', latest: '/search?section=latest', highlight: '/search?section=highlight', suggested: '/search?section=suggested' };

export async function render() {
  const root = h('div', {});
  if (!S().meta.setup_done && !state.preview && !S().brand.name) root.append(h('div', { class: 'container' }, h('div', { class: 'setup-note' }, h('b', {}, 'المتجر قيد الإعداد. '), 'أضف اسم المتجر والمنتجات من لوحة الإدارة /admin ثم أعد تحميل الصفحة.')));
  root.append(hero());
  const holder = h('div', {}, h('div', { class: 'container section' }, skeletonGrid(4)));
  root.append(holder);
  const { sections } = await api('/api/home');
  holder.replaceChildren();
  if (!sections.length) holder.append(h('div', { class: 'container section' }, h('div', { class: 'empty' }, icon('image'), h('h3', {}, 'لا توجد منتجات بعد'), h('p', { class: 'muted' }, 'ستظهر المنتجات هنا بعد إضافتها من لوحة الإدارة.'))));
  for (const s of sections) {
    const body = s.id === 'categories' ? h('div', { class: 'cats ' + (s.layout === 'cards' ? '' : s.layout) }, s.items.map((c) => catCard(c, s.layout)))
      : h('div', { class: s.layout === 'carousel' ? 'carousel' : 'grid' }, s.items.map(productCard));
    holder.append(h('section', { class: 'container section', 'aria-label': s.title }, sectionHead(s.title, s.id === 'categories' ? '/categories' : HREF[s.id]), body));
  }
  document.title = S().seo.title || [S().brand.name, S().brand.tagline].filter(Boolean).join(' — ') || document.title;
  return root;
}
