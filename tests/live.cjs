const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {launch,ROOT}=require('./browser-tools.cjs');
(async()=>{
  const {context,worker}=await launch('live');
  const output=path.join(ROOT,'output/playwright');fs.mkdirSync(output,{recursive:true});
  const checks=[],results=[],readers=new Set();let passed=false;
  context.on('page',page=>{
    const record=()=>{if(/chrome-extension:\/\/[^/]+\/reader\.html/.test(page.url()))readers.add(page);};
    record();page.on('framenavigated',record);
  });
  const page=context.pages()[0]||await context.newPage();
  const visit=async(site,productId,locale='ja')=>{
    const url=site==='jp'?'https://www.suruga-ya.jp/product/detail/'+productId:'https://www.suruga-ya.com/'+locale+'/product/'+productId;
    await page.goto(url,{waitUntil:'domcontentloaded',timeout:30000});
    await page.locator('surugaya-compare section').waitFor({timeout:15000});
    await page.waitForFunction(()=>{
      const panel=document.querySelector('surugaya-compare')?.shadowRoot.querySelector('section');
      return panel&&panel.dataset.jpStatus!=='pending'&&panel.dataset.intlStatus!=='pending';
    },{},{timeout:35000});
    const state=await page.evaluate(()=>{
      const panel=document.querySelector('surugaya-compare').shadowRoot.querySelector('section');
      const market=document.querySelector('a[href*="/product/other/"] .text-red');
      const rawMarket=market?.textContent.normalize('NFKC').match(/[\d,]+/);
      return {title:document.title,heading:document.querySelector('h1')?.textContent.trim(),uiLanguage:panel.lang,text:panel.innerText,
        jpStatus:panel.dataset.jpStatus,intlStatus:panel.dataset.intlStatus,jpTransport:panel.dataset.jpTransport,intlTransport:panel.dataset.intlTransport,
        sourceSoldOut:Boolean(document.querySelector('form.cart .waitbtn[data-instock="0"]')),
        sourceMarketJPY:rawMarket?Number(rawMarket[0].replaceAll(',','')):null};
    });
    results.push({site,productId,locale,url,...state});
    for(const name of ['jpStatus','intlStatus'])assert.ok(['ok','out_of_stock','not_found'].includes(state[name]),JSON.stringify(state));
    if(checks.length>0)for(const name of ['jpTransport','intlTransport'])assert.notEqual(state[name],'tab','Repeated background reader: '+JSON.stringify(state));
    if(site==='jp'&&state.sourceSoldOut)assert.equal(state.jpStatus,'out_of_stock');
    if(site==='jp'&&state.sourceMarketJPY)assert.ok(state.text.includes(state.sourceMarketJPY.toLocaleString('en-US')),JSON.stringify(state));
    checks.push({name:'Live '+site+' '+productId+' '+locale,pass:true});
    console.log('PASS '+checks.at(-1).name+' '+state.jpStatus+'/'+state.intlStatus+' '+state.jpTransport+'/'+state.intlTransport);
    await page.locator('surugaya-compare').scrollIntoViewIfNeeded();
    await page.screenshot({path:path.join(output,'live-'+site+'-'+productId+'-'+locale+'.png')});
  };
  try {
    await visit('jp','120050401');
    await visit('intl','120050401');
    assert.match(results.at(-1).text,/1,680/);
    assert.match(results.at(-1).text,/740/);
    checks.push({name:'Reported item: sold-out Japan plus other shops 740 JPY and international used 1680 JPY',pass:true});
    await visit('jp','185000556');
    await visit('intl','185000556','en');
    for(const locale of ['en','zh-hans','zh-hant','es','pt-pt']){
      await visit('intl','120050401',locale);
      assert.equal(results.at(-1).uiLanguage,locale);
    }
    for(const [site,url] of [['jp','https://www.suruga-ya.jp/search?search_word=ONE%20PIECE%20COLOR%20WALK%201'],['intl','https://www.suruga-ya.com/ja/products']]){
      await page.goto(url,{waitUntil:'domcontentloaded',timeout:30000});
      await page.locator('surugaya-compare').first().waitFor({timeout:15000});
      await page.waitForFunction(()=>{
        const visible=[...document.querySelectorAll('surugaya-compare')].filter(el=>{const bounds=el.getBoundingClientRect();return bounds.top<innerHeight&&bounds.bottom>0;});
        return visible.length>0&&visible.every(el=>{const panel=el.shadowRoot.querySelector('section');return panel&&['ok','out_of_stock','not_found'].includes(panel.dataset.jpStatus)&&['ok','out_of_stock','not_found'].includes(panel.dataset.intlStatus);});
      },{},{timeout:45000});
      const list=await page.evaluate(()=>({title:document.title,cards:document.querySelectorAll('surugaya-compare').length}));
      results.push({site,list});checks.push({name:'Live '+site+' search/category list',pass:true});console.log('PASS '+checks.at(-1).name+' '+list.cards+' cards');
      await page.screenshot({path:path.join(output,'live-'+site+'-list.png')});
    }
    assert.ok(readers.size<=1,'Live checks repeatedly opened background reader tabs');
    const rules=await worker.evaluate(()=>chrome.declarativeNetRequest.getSessionRules());
    assert.equal(rules.length,1);assert.equal(rules[0].condition.initiatorDomains.length,1);
    checks.push({name:'Live checks used at most one cold-session reader and did not stay in fallback',pass:true});
    passed=true;
  }finally{
    fs.writeFileSync(path.join(output,'live-results.json'),JSON.stringify({date:new Date().toISOString(),passed,checks,readerTabs:readers.size,results},null,2));
    await context.close();
  }
})().catch(error=>{console.error(error);process.exitCode=1;});
