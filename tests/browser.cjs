const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {launch,ROOT} = require('./browser-tools.cjs');
const fixtures = require('./fixtures.cjs');
const checks=[];
const check = (name,fn) => fn().then(()=>{checks.push({name,pass:true});console.log('PASS '+name);});
(async()=>{
  const {context,worker,id}=await launch('fixtures');
  const errors=[];worker.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  context.on('page',p=>p.on('pageerror',e=>errors.push(e.message)));
  const output=path.join(ROOT,'output/playwright');fs.mkdirSync(output,{recursive:true});
  const soldout=fs.readFileSync(path.join(__dirname,'fixtures/jp-120050401-soldout.html'),'utf8');
  const usedOnly=locale=>fixtures.intl('120050401',{locale,single:true}).replace('<label>'+fixtures.labels[locale][0]+'</label>','<label>'+fixtures.labels[locale][1]+'</label>').replace('1,848JPY','1,680JPY');
  let regression=false;
  let delayedVisits=0;
  const headerProof={};
  const records={};for(const productId of ['185000556','120050401','ZHORO46837','999999999','888888888']) for(const site of ['jp','intl']) records[site+':'+productId]=fixtures[site](productId);
  await worker.evaluate(records=>{
    const nativeFetch=fetch.bind(globalThis);
    globalThis.testMode='direct';globalThis.testCalls=[];globalThis.testRecords=records;
    globalThis.fetch=async(input,options)=>{
      const url=String(input), page=SG.page(url);
      if(!page?.productId)return nativeFetch(input,options);
      testCalls.push({site:page.site,id:page.productId,at:Date.now()});
      if(testMode==='native')return nativeFetch(input,options);
      if(testMode==='fail')throw new Error('Fixture network failure');
      if(testMode==='rate')return new Response('rate limited',{status:429});
      const response=new Response(testRecords[page.site+':'+page.productId]||'<title>404 Not found</title>',{headers:{'content-type':'text/html'}});
      Object.defineProperty(response,'url',{value:url});return response;
    };
  },records);
  await context.route(/^https:\/\/www\.suruga-ya\.(jp|com)\//,async route=>{
    const url=new URL(route.request().url()),site=url.hostname.endsWith('.jp')?'jp':'intl';
    if(site==='intl'&&url.pathname.startsWith('/pt-pt/')) {
      const canonical=url.pathname.replace('/pt-pt/','/pt/')+url.search;
      await route.fulfill({status:200,contentType:'text/html',body:'<script>location.replace('+JSON.stringify(canonical)+')</script>'});
      return;
    }
    const detail=url.pathname.match(/\/product\/(?:detail\/|other\/)?([A-Za-z0-9_-]+)$/);
    const locale=site==='jp'?'ja':url.pathname.split('/')[1];
    if(detail?.[1]==='DELAYED'&&delayedVisits++===0){
      await route.fulfill({status:200,contentType:'text/html',body:'<title>Just a moment...</title><form id="challenge-form"></form><script>setTimeout(()=>location.reload(),500)</script>'});
      return;
    }
    if(detail&&['HEADERTEST','138010878'].includes(detail[1])) {
      const headers=await route.request().allHeaders();
      headerProof[detail[1]]=Object.fromEntries(Object.entries(headers).filter(([name])=>['user-agent','accept','accept-language','sec-fetch-mode','sec-fetch-site','sec-fetch-dest'].includes(name)));
    }
    let html=detail?fixtures[site](detail[1],{locale}):fixtures.list(site,locale,url.searchParams.get('search_word')==='tall'?['888888888']:undefined);
    if(regression&&detail?.[1]==='120050401')html=site==='jp'?soldout:usedOnly(locale);
    if(url.searchParams.get('search_word')==='tall')html=html.replace('</head>','<style>.product img{height:900px}</style></head>');
    await route.fulfill({status:200,contentType:'text/html',body:html});
  });
  const page=context.pages()[0]||await context.newPage();
  let popup;
  try {
    await check('Production extension loads and direct fetch is parsed offscreen',async()=>{
      await page.goto('https://www.suruga-ya.jp/product/detail/185000556');
      await page.locator('surugaya-compare').getByText('\u00a51,848',{exact:true}).waitFor({timeout:30000});
      const text=await page.locator('surugaya-compare section').innerText();
      assert.match(text,/528/);assert.match(text,/540/);assert.match(text,/290/);
      await page.locator('surugaya-compare').scrollIntoViewIfNeeded();
      await page.screenshot({path:path.join(output,'fixture-japan-detail.png')});
    });
    for(const locale of Object.keys(fixtures.labels))await check('Interface and quote loading: '+locale,async()=>{
      await page.goto('https://www.suruga-ya.com/'+locale+'/product/185000556');
      await page.locator('surugaya-compare').getByText('\u00a51,000',{exact:true}).waitFor();
      const translations=JSON.parse(fs.readFileSync(path.join(ROOT,'extension/locales',locale+'.json')));
      assert.equal(await page.locator('surugaya-compare h2').innerText(),translations.title);
      if(locale==='pt-pt')assert.match(page.url(),/\/pt\/product\//);
      assert.match(await page.locator('surugaya-compare section').innerText(),/540/);
      await page.locator('surugaya-compare').scrollIntoViewIfNeeded();
      if(locale==='en')await page.screenshot({path:path.join(output,'fixture-international-detail.png')});
      const storeDirectory=path.join(ROOT,'store',locale);fs.mkdirSync(storeDirectory,{recursive:true});
      await page.screenshot({path:path.join(storeDirectory,'screenshot-1280x800.png')});
    });
    await check('Keyboard Refresh preserves focus during loading and after both responses',async()=>{
      const button=page.locator('surugaya-compare button');
      await button.focus();await button.press('Enter');
      assert.equal(await page.evaluate(()=>document.querySelector('surugaya-compare').shadowRoot.activeElement?.dataset.focusKey),'refresh');
      await page.waitForFunction(()=>document.querySelector('surugaya-compare').shadowRoot.querySelector('button').getAttribute('aria-disabled')==='false');
      assert.equal(await page.evaluate(()=>document.querySelector('surugaya-compare').shadowRoot.activeElement?.dataset.focusKey),'refresh');
    });
    await check('Narrow comparison fits and ordinary cart controls remain functional',async()=>{
      await page.setViewportSize({width:390,height:900});
      await page.goto('https://www.suruga-ya.com/zh-hant/product/185000556');
      await page.locator('surugaya-compare').getByText('\u00a51,000',{exact:true}).waitFor();
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      await page.locator('#add-cart-btn').click();
      await page.screenshot({path:path.join(output,'fixture-narrow.png'),fullPage:true});
      await page.setViewportSize({width:1440,height:1000});
    });
    await check('Visible list cards only, duplicate requests shared, dynamic cards detected',async()=>{
      await worker.evaluate(()=>{cache.items.clear();testCalls=[];});
      await page.goto('https://www.suruga-ya.jp/search?search_word=fixture');
      await page.locator('surugaya-compare .amount').first().waitFor({timeout:30000});
      await page.waitForFunction(()=>[...document.querySelectorAll('.grid:first-of-type .product')].every(e=>e.querySelector('surugaya-compare')?.shadowRoot.querySelectorAll('.amount').length===4));
      const calls=await worker.evaluate(()=>testCalls);
      assert.equal(calls.filter(x=>x.id==='185000556'&&x.site==='jp').length,1);
      assert.equal(calls.filter(x=>x.id==='185000556'&&x.site==='intl').length,1);
      assert.equal(calls.some(x=>x.id==='999999999'),false);
      await page.screenshot({path:path.join(output,'fixture-list.png')});
      await page.evaluate(()=>{const card=document.querySelector('.product').cloneNode(true);card.querySelector('surugaya-compare')?.remove();card.querySelectorAll('a').forEach(a=>a.href=a.href.replace('185000556','888888888'));document.querySelector('.grid').prepend(card);});
      await page.waitForFunction(()=>document.querySelector('.product').querySelector('surugaya-compare')?.shadowRoot.querySelectorAll('.amount').length===4);
    });
    await check('A visible tall card queries even while its appended comparison is below the viewport',async()=>{
      await worker.evaluate(()=>{cache.items.clear();testCalls=[];});
      await page.goto('https://www.suruga-ya.jp/search?search_word=tall');
      await page.locator('surugaya-compare .amount').first().waitFor({timeout:20000});
      assert.ok((await page.locator('surugaya-compare').first().boundingBox()).y>800);
      assert.ok((await worker.evaluate(()=>testCalls)).some(x=>x.id==='888888888'));
    });
    await check('Toolbar pause, resume, cache clear and help links work',async()=>{
      popup=await context.newPage();await popup.goto('chrome-extension://'+id+'/popup.html');
      await popup.locator('#toggle').click();
      assert.equal(await worker.evaluate(()=>enabled),false);
      await page.waitForFunction(()=>document.querySelector('surugaya-compare')?.shadowRoot.querySelector('td')?.textContent==='\u4e00\u6642\u505c\u6b62\u4e2d');
      await popup.locator('#toggle').click();assert.equal(await worker.evaluate(()=>enabled),true);
      await popup.locator('#clear').click();
      assert.equal(await worker.evaluate(()=>cache.items.size),0);
      assert.match(await popup.locator('nav a').first().getAttribute('href'),/help.html\?lang=/);
      await popup.screenshot({path:path.join(output,'fixture-popup.png'),clip:{x:0,y:0,width:340,height:400}});
    });
    await check('Failed direct request uses one inactive reader, prevents recursion and closes it',async()=>{
      await worker.evaluate(()=>{cache.items.clear();blocked={};testMode='fail';});
      await page.goto('https://www.suruga-ya.com/en/product/185000556');
      await page.locator('surugaya-compare').getByText('\u00a51,000',{exact:true}).waitFor({timeout:30000});
      await page.waitForTimeout(1800);
      assert.equal(await worker.evaluate(()=>reader),null);
      assert.equal(context.pages().filter(p=>/suruga-ya\.jp\/product/.test(p.url())).length,0);
    });
    await check('A rate limit pauses that host, manual refresh can retry',async()=>{
      await worker.evaluate(()=>{cache.items.clear();blocked={};testMode='rate';});
      await page.goto('https://www.suruga-ya.com/en/product/120050401');
      await page.locator('surugaya-compare').getByText('Visit site to verify').first().waitFor({timeout:30000});
      assert.equal(await worker.evaluate(()=>blocked.jp),true);
      const before=await worker.evaluate(()=>testCalls.length);
      await worker.evaluate(()=>query({site:'jp',productId:'888888888',locale:'en'}));
      assert.equal(await worker.evaluate(()=>testCalls.length),before);
      await worker.evaluate(()=>{testMode='direct';});
      await page.locator('surugaya-compare button').click();
      await page.locator('surugaya-compare').getByText('\u00a51,000',{exact:true}).waitFor({timeout:30000});
    });
    await check('A native extension request sends real Chrome UA and an HTML Accept header',async()=>{
      await worker.evaluate(()=>{cache.items.clear();blocked={};testMode='native';});
      const result=await worker.evaluate(()=>query({site:'jp',productId:'HEADERTEST',locale:'en'}));
      assert.equal(result.status,'ok');assert.equal(result.transport,'fetch');
      assert.match(headerProof.HEADERTEST['user-agent'],/Chrome\//);
      assert.match(headerProof.HEADERTEST.accept,/text\/html/);
      await worker.evaluate(()=>{testMode='direct';});
    });
    let sourcePage;
    await check('The reported 120050401 page shows sold-out self stock and the 740 JPY other-shop option without fallback',async()=>{
      regression=true;
      await worker.evaluate(({soldout,intl})=>{cache.items.clear();blocked={};testRecords['jp:120050401']=soldout;testRecords['intl:120050401']=intl;},{soldout,intl:usedOnly('en')});
      sourcePage=await context.newPage();await sourcePage.goto('https://www.suruga-ya.jp/product/detail/120050401');
      await sourcePage.locator('surugaya-compare section[data-intl-status="ok"]').waitFor();
      await worker.evaluate(()=>{cache.items.clear();testCalls=[];});
      const before=context.pages().length;
      await page.goto('https://www.suruga-ya.com/ja/product/120050401');
      await page.locator('surugaya-compare section[data-jp-status="out_of_stock"]').waitFor();
      assert.match(await page.locator('surugaya-compare section').innerText(),/740/);
      assert.match(await page.locator('surugaya-compare section').innerText(),/1,680/);
      assert.match(await page.locator('surugaya-compare section').innerText(),/\u54c1\u5207\u308c/);
      assert.equal(await page.locator('surugaya-compare section').getAttribute('data-jp-transport'),'open_page');
      assert.equal(context.pages().length,before);
      assert.equal((await worker.evaluate(()=>testCalls)).filter(call=>call.site==='jp').length,0);
      await page.screenshot({path:path.join(output,'regression-soldout-marketplace.png')});
    });
    await check('Existing same-site Chrome session fetch succeeds before any new reader tab',async()=>{
      await worker.evaluate(()=>{cache.items.clear();blocked={};testMode='fail';});
      const before=context.pages().length;
      const result=await worker.evaluate(()=>query({site:'jp',productId:'138010878',locale:'ja'}));
      assert.equal(result.status,'ok');assert.equal(result.transport,'session_fetch');assert.equal(context.pages().length,before);
      assert.match(headerProof['138010878']['user-agent'],/Chrome\//);
      assert.match(headerProof['138010878'].accept,/text\/html/);
      await sourcePage.close();
    });
    await check('Direct requests recover after one browser fallback instead of staying locked to fallback',async()=>{
      await worker.evaluate(()=>{cache.items.clear();blocked={};testMode='fail';});
      const first=await worker.evaluate(()=>query({site:'jp',productId:'138010878',locale:'ja'}));
      assert.equal(first.transport,'tab');assert.equal(first.status,'ok');
      await page.waitForTimeout(1800);
      const before=context.pages().length;
      await worker.evaluate(()=>{testMode='direct';});
      const next=await worker.evaluate(()=>query({site:'jp',productId:'ZHORO46837',locale:'ja'}));
      assert.equal(next.transport,'fetch');assert.equal(next.status,'ok');assert.equal(context.pages().length,before);
    });
    await check('A reader waits for an automatic loading check instead of immediately reporting a blocked page',async()=>{
      await worker.evaluate(()=>{cache.items.clear();blocked={};testMode='fail';});
      const result=await worker.evaluate(()=>query({site:'jp',productId:'DELAYED',locale:'ja'}));
      assert.equal(result.status,'ok');assert.equal(result.transport,'tab');assert.ok(delayedVisits>=2);
      await page.waitForTimeout(1800);
    });
    await check('Taking over a reader keeps the tab and initializes the regular comparison automatically',async()=>{
      await worker.evaluate(()=>{cache.items.clear();blocked={};testMode='fail';});
      const newPage=context.waitForEvent('page');
      const result=worker.evaluate(()=>query({site:'jp',productId:'888888888',locale:'ja'}));
      const takenOver=await newPage;
      await takenOver.locator('h1').waitFor();await takenOver.bringToFront();
      await takenOver.locator('surugaya-compare section').waitFor({timeout:10000});
      await result;await page.waitForTimeout(1800);
      assert.equal(takenOver.isClosed(),false);assert.equal(await worker.evaluate(()=>reader),null);
      assert.equal(await takenOver.locator('surugaya-compare').count(),1);
      await takenOver.close();
    });
    assert.deepEqual(errors,[]);
    fs.writeFileSync(path.join(output,'request-headers.json'),JSON.stringify(headerProof,null,2));
    fs.writeFileSync(path.join(output,'browser-results.json'),JSON.stringify({checks,errors},null,2));
  } catch(error) {
    const state=await page.evaluate(()=>({url:location.href,title:document.title,widgets:[...document.querySelectorAll('surugaya-compare')].map(el=>el.shadowRoot.querySelector('section')?.innerText),pageText:document.body.innerText.slice(0,1200)})).catch(()=>null);
    console.error('Browser failure state: '+JSON.stringify({state,errors}));
    throw error;
  } finally {await context.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
