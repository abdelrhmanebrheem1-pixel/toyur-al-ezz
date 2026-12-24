import { h, api } from '../lib.js';
import { S, state } from '../app.js';
import { productCard, catCard, skeletonGrid, emptyState } from './shared.js';
const TITLES={featured:'مختارات المتجر',deals:'عروض اليوم',best:'الأكثر مبيعًا',latest:'أحدث المنتجات',highlight:'منتجات مميزة',suggested:'منتجات مقترحة'};
export async function render({mode,params,query}){
 if(mode==='categories') return h('div',{class:'container'},h('div',{class:'page-head'},h('h1',{},'كل الأقسام')),state.categories.length?h('div',{class:'cats'},state.categories.map(c=>catCard(c))):emptyState('لا توجد أقسام بعد','ستظهر الأقسام هنا عند إضافتها.'));
 const cat=mode==='category'?state.categories.find(c=>c.slug===params[0]):null;
 if(mode==='category'&&!cat) throw Object.assign(new Error('not found'),{status:404});
 const section=query.get('section')||'',q=query.get('q')||'';
 const title=cat?cat.name:mode==='favorites'?'المفضلة':section?(TITLES[section]||'المنتجات'):q?'نتائج البحث عن «'+q+'»':'البحث';
 const st={q,sort:query.get('sort')||(section==='latest'?'new':'manual'),page:1};
 const grid=h('div',{class:'grid','aria-live':'polite'}),more=h('div',{class:'more'}),count=h('span',{class:'muted'});
 const base=()=>{const p=new URLSearchParams({limit:'24',page:String(st.page),sort:st.sort});if(cat)p.set('category',cat.slug);if(section)p.set('section',section);if(st.q)p.set('q',st.q);if(mode==='favorites')p.set('ids',state.favs.join(','));return '/api/products?'+p;};
 async function load(reset){if(reset){st.page=1;grid.replaceChildren(...skeletonGrid(6).children);}if(mode==='favorites'&&!state.favs.length){grid.replaceChildren(emptyState('لا توجد منتجات مفضلة','اضغط على القلب في أي منتج لحفظه هنا.'));more.replaceChildren();return;}const r=await api(base());if(reset)grid.replaceChildren();r.items.forEach(p=>grid.append(productCard(p)));count.textContent=r.total? r.total+' منتج':'';if(!r.total)grid.append(emptyState('لا توجد منتجات مطابقة','لم تتم إضافة منتجات هنا بعد.'));more.replaceChildren(r.page<r.pages?h('button',{class:'btn btn-ghost',onclick:async e=>{e.currentTarget.disabled=true;st.page++;await load(false);}},'عرض المزيد'):'');}
 const search=mode==='search'&&!section?h('input',{class:'input',type:'search',placeholder:'اكتب اسم المنتج…',value:q,onchange:e=>{st.q=e.target.value.trim();history.replaceState({},'',st.q?'/search?q='+encodeURIComponent(st.q):'/search');load(true);}}):null;
 const sort=h('select',{class:'select',onchange:e=>{st.sort=e.target.value;load(true);}},[['manual','الترتيب الافتراضي'],['new','الأحدث'],['best','الأكثر مبيعًا'],['price_asc','السعر الأقل'],['price_desc','السعر الأعلى']].map(([v,l])=>h('option',{value:v,selected:v===st.sort},l)));
 const root=h('div',{class:'container'},h('div',{class:'page-head'},h('div',{},h('h1',{},title),count),h('div',{class:'toolbar'},search,sort)),cat?h('div',{class:'chips'},state.categories.map(c=>h('a',{class:'chip',href:'/c/'+c.slug,'data-link':''},c.name))):null,grid,more);
 await load(true);if(cat)document.title=cat.name+' — '+(S().brand.name||'');return root;
}