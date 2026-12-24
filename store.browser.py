from playwright.sync_api import sync_playwright
import json
B='http://localhost:8799'
errs=[]
with sync_playwright() as p:
    br=p.chromium.launch()
    ctx=br.new_context(viewport={'width':1366,'height':900}, locale='ar-EG')
    pg=ctx.new_page()
    pg.on('console', lambda m: errs.append(('console',m.type,m.text)) if m.type in('error','warning') else None)
    pg.on('pageerror', lambda e: errs.append(('pageerror',str(e))))
    pg.on('requestfailed', lambda r: errs.append(('reqfail',r.url,r.failure)) if 'fonts.g' not in r.url else None)
    pg.goto(B+'/'); pg.wait_for_selector('.pcard'); pg.wait_for_timeout(600)
    pg.screenshot(path='/tmp/shots/home_desktop.png', full_page=False)
    pg.screenshot(path='/tmp/shots/home_full.png', full_page=True)
    print('title:',pg.title())
    # product page
    pg.click('.pcard-name:has-text("بن برازيلي") >> nth=0'); pg.wait_for_selector('.pd'); pg.wait_for_timeout(400)
    pg.screenshot(path='/tmp/shots/product.png')
    print('url',pg.url)
    # choose option + add
    pg.click('.opt >> nth=1'); pg.click('.pd-info .btn-primary'); pg.wait_for_selector('.toast')
    print('cart dot:', pg.inner_text('#header .dot'))
    pg.goto(B+'/cart'); pg.wait_for_selector('.line'); pg.screenshot(path='/tmp/shots/cart.png')
    pg.click('text=إتمام الطلب'); pg.wait_for_selector('#f-name')
    pg.fill('#f-name','سارة أحمد'); pg.fill('#f-phone','٠١٠١٢٣٤٥٦٧٨'); pg.select_option('#f-area','وسط البلد'); pg.fill('#f-address','شارع الجمهورية، عمارة 5 شقة 3')
    pg.wait_for_timeout(500); pg.screenshot(path='/tmp/shots/checkout.png', full_page=True)
    pg.click('button[type=submit]'); pg.wait_for_selector('.success', timeout=8000); pg.wait_for_timeout(300)
    print('order no:', pg.inner_text('.onum'))
    pg.screenshot(path='/tmp/shots/order_ok.png', full_page=True)
    # mobile
    m=br.new_context(viewport={'width':390,'height':844}, device_scale_factor=2, is_mobile=True, has_touch=True, locale='ar-EG').new_page()
    m.on('pageerror', lambda e: errs.append(('m-pageerror',str(e))))
    m.on('console', lambda x: errs.append(('m-console',x.type,x.text)) if x.type=='error' else None)
    m.goto(B+'/'); m.wait_for_selector('.pcard'); m.wait_for_timeout(500); m.screenshot(path='/tmp/shots/home_mobile.png')
    m.screenshot(path='/tmp/shots/home_mobile_full.png', full_page=True)
    m.goto(B+'/c/'+json.loads(m.evaluate("JSON.stringify(document.getElementById('aurora-boot').textContent)")) .split('"slug":"')[1].split('"')[0]); m.wait_for_selector('.pcard'); m.screenshot(path='/tmp/shots/cat_mobile.png')
    br.close()
print('ERRORS:'); [print(e) for e in errs]
