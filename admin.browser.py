from playwright.sync_api import sync_playwright
B='http://localhost:8799'; errs=[]
def log(*a): print(*a, flush=True)
with sync_playwright() as p:
    br=p.chromium.launch(); ctx=br.new_context(viewport={'width':1366,'height':900}, locale='ar-EG'); pg=ctx.new_page()
    pg.on('console', lambda m: errs.append((m.type,m.text)) if m.type=='error' and 'ERR_NAME_NOT_RESOLVED' not in m.text else None)
    pg.on('pageerror', lambda e: errs.append(('pageerror',str(e))))
    # guest store pass: no 401 noise
    g=br.new_context().new_page(); g.on('console', lambda m: errs.append(('guest',m.text)) if m.type=='error' and 'ERR_NAME' not in m.text else None)
    g.goto(B+'/'); g.wait_for_selector('.pcard'); g.goto(B+'/cart'); g.wait_for_timeout(500)
    # make an order as guest through UI API
    r=g.evaluate("""async()=>{const ps=(await (await fetch('/api/products?limit=3')).json()).items; const p=ps.find(x=>!x.options.length&&x.available);
      const r=await fetch('/api/orders',{method:'POST',headers:{'content-type':'application/json','x-requested-with':'aurora'},body:JSON.stringify({idempotency_key:'abcdefghijklmnop1234',items:[{product_id:p.id,qty:p.min_qty}],payment_method:'cod',customer:{name:'عميل',phone:'01099998888',address:'عنوان اختبار 12',area:'الجامعة'}})}); return r.status}""")
    log('guest order status',r)
    # admin login
    pg.goto(B+'/admin/'); pg.wait_for_selector('.login form'); pg.screenshot(path='/tmp/shots/admin_login.png')
    pg.fill('input[autocomplete=username]','owner'); pg.fill('input[type=password]','long-password-1'); pg.click('button[type=submit]')
    pg.wait_for_selector('.kpis'); pg.wait_for_timeout(500); pg.screenshot(path='/tmp/shots/admin_dash.png', full_page=True)
    log('kpi:', pg.inner_text('.kpi >> nth=1'))
    # orders
    pg.click('a[data-r=orders]'); pg.wait_for_selector('tbody tr'); pg.click('tbody tr >> nth=0'); pg.wait_for_selector('.modal'); pg.wait_for_timeout(300)
    pg.screenshot(path='/tmp/shots/admin_order.png')
    pg.select_option('.modal select','preparing'); pg.click('.modal >> text=تحديث'); pg.wait_for_selector('.toast'); pg.wait_for_timeout(500)
    log('tab after status:', pg.inner_text('.tabs'))
    # product with upload
    pg.click('a[data-r=products]'); pg.wait_for_selector('tbody tr'); pg.click('text=منتج جديد'); pg.wait_for_selector('.modal')
    pg.fill('.modal input[maxlength="120"]','منتج مرفوع من المتصفح'); pg.fill('.modal input[placeholder="0.00"]','99.5')
    pg.click('.add-tile'); pg.wait_for_selector('.modal >> nth=1')
    with pg.expect_file_chooser() as fc: pg.click('text=رفع صورة جديدة')
    fc.value.set_files('/home/claude/aurora/tests/e2e/img/p3.png'); pg.wait_for_timeout(1500)
    log('tiles:', pg.locator('.img-tile').count())
    pg.fill('.modal input[type=number] >> nth=0','7') if False else None
    pg.click('.modal-foot >> text=حفظ'); pg.wait_for_selector('.toast'); pg.wait_for_timeout(600)
    log('product row present:', pg.locator('text=منتج مرفوع من المتصفح').count())
    pg.screenshot(path='/tmp/shots/admin_products.png')
    # media info
    pg.click('a[data-r=media]'); pg.wait_for_selector('.media-grid'); log('media meter:', pg.inner_text('.card >> nth=0')[:80]); pg.screenshot(path='/tmp/shots/admin_media.png')
    # customizer live preview
    pg.click('a[data-r=customize]'); pg.wait_for_selector('.cz-frame iframe'); pg.wait_for_timeout(1500)
    fr=pg.frame_locator('.cz-frame iframe')
    pg.fill('.cz-panel details[open] input >> nth=0','اسم جديد للمعاينة'); pg.wait_for_timeout(600)
    log('preview brand:', fr.locator('.header .brand span').inner_text())
    pg.locator('.cz-panel details >> nth=1').click(); pg.wait_for_timeout(200)
    pg.evaluate("""()=>{const i=document.querySelector('.color-row input[type=color]:nth-of-type(1)'); const el=document.querySelectorAll('.color-row input[type=color]')[2]; el.value='#ff0066'; el.dispatchEvent(new Event('input',{bubbles:true}))}"""); pg.wait_for_timeout(500)
    log('preview primary:', fr.locator('body').evaluate("b=>getComputedStyle(document.documentElement).getPropertyValue('--primary')"))
    pg.screenshot(path='/tmp/shots/admin_customize.png')
    pg.click('.sticky-save .btn-primary'); pg.wait_for_selector('.toast'); pg.wait_for_timeout(300)
    s=ctx.new_page(); s.goto(B+'/'); s.wait_for_selector('.pcard'); log('store brand now:', s.inner_text('.header .brand'), '| primary:', s.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--primary')"))
    # reports
    pg.click('a[data-r=reports]'); pg.wait_for_selector('.kpis'); pg.wait_for_timeout(300); pg.screenshot(path='/tmp/shots/admin_reports.png', full_page=True)
    # mobile admin
    m=br.new_context(viewport={'width':390,'height':844}, is_mobile=True).new_page()
    m.goto(B+'/admin/'); m.fill('input[autocomplete=username]','owner'); m.fill('input[type=password]','long-password-1'); m.click('button[type=submit]'); m.wait_for_selector('.kpis'); m.screenshot(path='/tmp/shots/admin_mobile.png')
    m.click('.burger'); m.wait_for_timeout(400); m.screenshot(path='/tmp/shots/admin_mobile_menu.png')
    br.close()
log('ERRORS:', errs)
