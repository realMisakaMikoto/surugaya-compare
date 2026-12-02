const {test} = require('node:test');
const assert = require('node:assert/strict');
const {parseHTML} = require('linkedom');
require('../extension/shared.js');
require('../extension/parser.js');
require('../extension/queue.js');
const fixtures = require('./fixtures.cjs');
function parse(html, site='jp', productId='185000556') {return SG.parse(parseHTML(html).document,{site,productId},SG.url(site,productId));}
test('Japan sale prices, purchase and list prices stay separate', () => {
  const result = parse(fixtures.jp());
  assert.equal(result.status,'ok');
  assert.deepEqual(result.offers.map(o=>[o.condition,o.price,o.available]),[['new',1320,true],['used',1000,true]]);
  assert.equal(result.marketplace.price,290);
});
for (const locale of SG.locales) test('International offers: '+locale, () => {
  const result = parse(fixtures.intl(undefined,{locale}),'intl');
  assert.deepEqual(result.offers.map(o=>[o.condition,o.price]),[['new',1848],['used',1540]]);
});
test('Single offer ignores list price, reference currencies and recommendations', () => {
  const result = parse(fixtures.intl(undefined,{single:true}),'intl');
  assert.equal(result.offers[0].price,1848);
});
test('Currency option names cannot turn an unknown single offer into a new offer', () => {
  const html=fixtures.intl(undefined,{single:true}).replace('<label>New</label>','<label>Price</label><select><option>New Zealand dollar</option></select>');
  assert.equal(parse(html,'intl').offers.length,0);
});
test('An out-of-stock recommendation does not label an unreadable main product as sold out',()=>{
  assert.equal(parse('<h1>Collection</h1><aside class="related_product"><span class="out-stock">Sold out</span></aside>').status,'error');
});
test('Actual sold-out cart outside an empty price group preserves the 740 JPY other-shop option',()=>{
  const html=require('node:fs').readFileSync(require('node:path').join(__dirname,'fixtures/jp-120050401-soldout.html'),'utf8');
  const result=parse(html,'jp','120050401');
  assert.equal(result.status,'out_of_stock');assert.equal(result.marketplace.price,740);
  assert.deepEqual(result.knownConditions,['used']);assert.equal(result.offers.length,0);
  assert.equal(SG.compare(result,parse(fixtures.intl(),'intl'),'used').delta,null);
});
test('Saved real Japan HTTP response identifies sold-out self stock and the other-shop quote',()=>{
  const html=require('node:fs').readFileSync(require('node:path').join(__dirname,'fixtures/live-jp-120050401.html'),'utf8');
  const result=parse(html,'jp','120050401');
  assert.equal(result.status,'out_of_stock');assert.equal(result.marketplace.price,740);
});
test('Saved real international HTTP response reads used 1680 JPY rather than the list price',()=>{
  const html=require('node:fs').readFileSync(require('node:path').join(__dirname,'fixtures/live-intl-120050401.html'),'utf8');
  const result=parse(html,'intl','120050401');
  assert.equal(result.status,'ok');assert.deepEqual(result.offers.map(o=>[o.condition,o.price]),[['used',1680]]);
});
test('Sold out is different from blocked, unlisted and malformed', () => {
  assert.equal(parse(fixtures.jp(undefined,{out:true})).status,'out_of_stock');
  assert.equal(parse(fixtures.intl(undefined,{out:true}),'intl').status,'out_of_stock');
  assert.equal(parse('<title>Just a moment...</title><form id="challenge-form"></form>').status,'blocked');
  assert.equal(parse('<title>404 Not found</title>').status,'not_found');
  assert.equal(parse('<title>Product not found</title><h1>Product not found</h1>').status,'not_found');
  assert.equal(parse('<title>Maintenance</title>').status,'error');
});
test('Different conditions and preorders never declare a winner', () => {
  const japan = parse(fixtures.jp(undefined,{special:true}));
  const international = parse(fixtures.intl(),'intl');
  assert.equal(SG.compare(japan,international,'used').delta,null);
  assert.equal(SG.condition('\u4e88\u7d04 \u65b0\u54c1'),'preorder');
});
test('Comparisons use the same condition and direct sale only', () => {
  const jp = parse(fixtures.jp()), intl = parse(fixtures.intl(),'intl');
  assert.equal(SG.compare(jp,intl,'new').delta,528);
  assert.equal(SG.compare(jp,intl,'used').delta,540);
  intl.offers[1].available=false;
  assert.equal(SG.compare(jp,intl,'used').delta,null);
});
test('Identifiers remain complete and seller query strings are removed', () => {
  assert.equal(SG.page('https://www.suruga-ya.jp/product/detail/ZHORO46837?tenpo_cd=410118').productId,'ZHORO46837');
  assert.equal(SG.page('https://www.suruga-ya.jp/product/other/185000556').seller,true);
  assert.equal(SG.url('jp','185000556001'),'https://www.suruga-ya.jp/product/detail/185000556001');
  assert.equal(SG.page('https://evil.example/product/detail/185000556'),null);
  assert.equal(SG.page('https://www.suruga-ya.com/fr/product/185000556'),null);
  assert.throws(()=>SG.url('jp','../account'));
});
test('Portuguese pt-pt redirects remain supported on the canonical pt path',()=>{
  assert.equal(SG.page('https://www.suruga-ya.com/pt/product/120050401').locale,'pt-pt');
  assert.equal(SG.page('https://www.suruga-ya.com/pt-pt/product/120050401').productId,'120050401');
  assert.equal(SG.url('intl','120050401','pt-pt'),'https://www.suruga-ya.com/pt/product/120050401');
  const result=parse(fixtures.intl('120050401',{locale:'pt'}),'intl','120050401');
  assert.equal(result.status,'ok');assert.equal(result.offers[1].condition,'used');
});
test('Canonical identity mismatches do not produce a quote', () => {
  assert.equal(parse('<link rel="canonical" href="https://www.suruga-ya.jp/product/detail/123"><h1>Other</h1>'+fixtures.jp()).status,'error');
});
test('Cache expires, replaces and evicts oldest entries', () => {
  const cache = new SG.Cache([],300000,2);
  cache.set('a',{checkedAt:Date.now()-300001});assert.equal(cache.get('a'),null);
  cache.set('a',{checkedAt:Date.now()});cache.set('b',{checkedAt:Date.now()});cache.get('a');cache.set('c',{checkedAt:Date.now()});
  assert.equal(cache.get('b'),null);assert.ok(cache.get('a'));
});
test('Queue bounds concurrency and spaces starts for each host', async () => {
  const queue = new SG.Queue(2,25), starts=[], running=new Set(); let active=0,max=0;
  const tasks = ['jp','jp','intl','intl'].map(site=>queue.run(site,async()=>{
    assert.equal(running.has(site),false);running.add(site);max=Math.max(max,++active);starts.push([site,Date.now()]);
    await new Promise(r=>setTimeout(r,10));active--;running.delete(site);
  }));
  await Promise.all(tasks);assert.equal(max,2);
  for(const site of ['jp','intl']) {const times=starts.filter(x=>x[0]===site);assert.ok(times[1][1]-times[0][1]>=24);}
});
test('All six message dictionaries have the same complete keys and placeholders', () => {
  const data=require('../resources/messages.json'), keys=Object.keys(data.en).sort();
  for(const [locale,messages] of Object.entries(data)) {
    assert.deepEqual(Object.keys(messages).sort(),keys,locale);
    for(const key of keys) assert.deepEqual((messages[key].match(/\{\w+\}/g)||[]).sort(),(data.en[key].match(/\{\w+\}/g)||[]).sort(),locale+':'+key);
  }
});
