const {test} = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const {parseHTML} = require('linkedom');
const fixtures = require('./fixtures.cjs');
require('../extension/shared.js');require('../extension/parser.js');
const pause = ms => new Promise(resolve=>setTimeout(resolve,ms));
async function until(fn) {for(let n=0;n<200;n++){if(fn())return;await pause(2);}throw new Error('Condition not reached');}
function harness(initial={}) {
  const listeners={}, tabs=new Map(initial.tabs||[]), removed=[], created=[], calls=[];
  const local={...(initial.local||{})},session={...(initial.session||{})};let nextId=100;
  const event=name=>({addListener:fn=>{listeners[name]=fn;}});
  const area=data=>({get:async keys=>Object.fromEntries(keys.filter(k=>k in data).map(k=>[k,data[k]])),set:async values=>{Object.assign(data,values);},remove:async keys=>{for(const key of [].concat(keys))delete data[key];}});
  const chrome={storage:{local:area(local),session:area(session)},runtime:{id:'fixture',getURL:file=>'chrome-extension://fixture/'+file,getContexts:async()=>[{contextType:'OFFSCREEN_DOCUMENT'}],onMessage:event('message'),sendMessage:async message=>SG.parse(parseHTML(message.html).document,message.request,message.url)},offscreen:{createDocument:async()=>{},closeDocument:async()=>{}},tabs:{onActivated:event('activate'),onRemoved:event('remove'),onUpdated:event('update'),get:async id=>{if(!tabs.has(id))throw Error('Closed');return tabs.get(id);},create:async options=>{const tab={id:nextId++,...options};tabs.set(tab.id,tab);created.push(tab);return tab;},update:async(id,changes)=>{Object.assign(tabs.get(id),changes);return tabs.get(id);},remove:async id=>{removed.push(id);tabs.delete(id);listeners.remove?.(id);}}};
  chrome.tabs.query=async()=>[...tabs.values()];
  chrome.declarativeNetRequest={updateSessionRules:async rules=>{session.headerRules=rules;}};
  chrome.tabs.sendMessage=async(id,message)=>{if(initial.relay)return initial.relay(id,message);throw Error('No receiver');};
  const context=vm.createContext({chrome,console,URL,crypto:require('node:crypto').webcrypto,AbortController,Response,Map,Set,Promise,Date,setTimeout:(fn,ms)=>setTimeout(fn,ms===22000?30:ms===1500?15:ms===25000?5:ms),clearTimeout});
  context.importScripts=(...names)=>names.forEach(name=>vm.runInContext(fs.readFileSync(path.join(__dirname,'../extension',name),'utf8'),context));
  context.fetch=async url=>{
    const item=SG.page(url);calls.push(item);
    const response=new Response(fixtures[item.site](item.productId),{headers:{'content-type':'text/html'}});
    Object.defineProperty(response,'url',{value:url});return response;
  };
  vm.runInContext(fs.readFileSync(path.join(__dirname,'../extension/background.js'),'utf8'),context);
  const run=script=>vm.runInContext(script,context);
  const receive=(message,sender)=>new Promise(resolve=>{if(!listeners.message(message,sender,resolve))resolve(null);});
  const sender=(site='jp',id='185000556',tabId=1)=>({id:'fixture',frameId:0,tab:{id:tabId},url:SG.url(site,id)});
  return {context,run,chrome,listeners,tabs,removed,created,calls,local,session,receive,sender};
}
test('Duplicate queries share the same fetch and cache persists normalized data only',async()=>{
  const h=harness();await h.run('ready');
  const [a,b]=await Promise.all([h.context.query({site:'jp',productId:'185000556'}),h.context.query({site:'jp',productId:'185000556'})]);
  assert.equal(a.status,'ok');assert.equal(b.status,'ok');assert.equal(h.calls.length,1);
  assert.equal((await h.context.query({site:'jp',productId:'185000556'})).cached,true);
  assert.equal(h.local.priceCache.length,1);assert.equal(JSON.stringify(h.local).includes('<html'),false);
});
test('A failed direct request creates an inactive reader and rejects recursive queries',async()=>{
  const h=harness();await h.run('ready');h.context.fetch=async()=>{throw Error('Offline');};
  const pending=h.context.query({site:'jp',productId:'185000556',locale:'en'});
  await until(()=>h.run('Boolean(readerTask)'));
  const record=h.run('reader');assert.equal(h.created[0].active,false);
  assert.equal((await h.receive({type:'SG_HELLO'},h.sender('jp','185000556',record.tabId))).reader,true);
  assert.ok((await h.receive({type:'SG_QUERY',site:'intl',productId:'185000556'},h.sender('jp','185000556',record.tabId))).error);
  const result=SG.parse(parseHTML(fixtures.jp()).document,{site:'jp',productId:'185000556'});
  await h.receive({type:'SG_READER_RESULT',token:record.token,result},h.sender('jp','185000556',record.tabId));
  assert.equal((await pending).status,'ok');await pause(25);assert.deepEqual(h.removed,[record.tabId]);
});
test('Activating a reader hands it to the user without closing or navigating it again',async()=>{
  const h=harness();await h.run('ready');
  const pending=h.context.readInTab({site:'jp',productId:'185000556'});
  await until(()=>h.run('Boolean(readerTask)'));const record=h.run('reader');
  h.tabs.get(record.tabId).active=true;h.listeners.activate({tabId:record.tabId});
  assert.equal((await pending).status,'error');await pause(25);
  assert.deepEqual(h.removed,[]);assert.ok(h.tabs.has(record.tabId));assert.equal(h.run('reader'),null);
});
test('Closing a reader resolves pending work without repeatedly opening replacement tabs',async()=>{
  const h=harness();await h.run('ready');const pending=h.context.readInTab({site:'jp',productId:'185000556'});
  await until(()=>h.run('Boolean(readerTask)'));const record=h.run('reader');await h.chrome.tabs.remove(record.tabId);
  assert.equal((await pending).status,'error');assert.equal(h.created.length,1);assert.equal(h.run('reader'),null);
});
test('Reader timeouts settle and clean up the owned inactive tab',async()=>{
  const h=harness();await h.run('ready');assert.equal((await h.context.readInTab({site:'jp',productId:'185000556'})).status,'error');
  await pause(25);assert.equal(h.removed.length,1);
});
test('Unexpected navigation relinquishes ownership and never closes that tab',async()=>{
  const h=harness();await h.run('ready');const pending=h.context.readInTab({site:'jp',productId:'185000556'});
  await until(()=>h.run('Boolean(readerTask)'));const record=h.run('reader');h.listeners.update(record.tabId,{url:'https://example.com/'});
  assert.equal((await pending).status,'blocked');await pause(25);assert.deepEqual(h.removed,[]);
});
for(const kind of ['owned','active','navigated'])test('Worker restart cleanup: '+kind,async()=>{
  const url=kind==='navigated'?'https://example.com/':SG.url('jp','185000556');
  const h=harness({tabs:[[7,{id:7,url,active:kind==='active'}]],session:{reader:{tabId:7,request:{site:'jp',productId:'185000556'}}}});
  await h.run('ready');assert.equal(h.removed.length,kind==='owned'?1:0);assert.equal(h.session.reader,undefined);
});
test('Rate limiting blocks automatic requests until explicit refresh',async()=>{
  const h=harness();await h.run('ready');let calls=0;h.context.fetch=async()=>{calls++;return new Response('',{status:429});};
  assert.equal((await h.context.query({site:'jp',productId:'185000556'})).status,'blocked');
  assert.equal((await h.context.query({site:'jp',productId:'120050401'})).status,'blocked');assert.equal(calls,1);
  assert.equal((await h.context.query({site:'jp',productId:'120050401',force:true})).status,'blocked');assert.equal(calls,2);
});
test('Web content cannot change settings or fetch arbitrary targets',async()=>{
  const h=harness();await h.run('ready');
  assert.ok((await h.receive({type:'SG_ENABLE',enabled:false},h.sender())).error);
  assert.ok((await h.receive({type:'SG_QUERY',site:'jp',productId:'../account'},h.sender())).error);
  assert.ok((await h.receive({type:'SG_QUERY',site:'jp',productId:'185000556'},{...h.sender(),url:'https://evil.example/'})).error);
  assert.ok((await h.receive({type:'SG_QUERY',site:'jp',productId:'185000556'},{...h.sender(),frameId:1})).error);
  assert.equal(h.calls.length,0);
});
test('Popup pause stops queued work and closes the owned inactive reader',async()=>{
  const h=harness();await h.run('ready');const pending=h.context.readInTab({site:'jp',productId:'185000556'});
  await until(()=>h.run('Boolean(readerTask)'));
  const answer=await h.receive({type:'SG_ENABLE',enabled:false},{id:'fixture',url:'chrome-extension://fixture/popup.html'});
  assert.equal(answer.enabled,false);assert.equal((await pending).status,'paused');assert.equal(h.removed.length,1);
  assert.equal((await h.context.query({site:'jp',productId:'120050401'})).status,'paused');
});
test('Legacy failure flags do not permanently skip Chrome requests after an update',async()=>{
  const h=harness({session:{directFailed:{jp:true}}});await h.run('ready');
  assert.equal((await h.context.query({site:'jp',productId:'185000556'})).status,'ok');
  assert.equal(h.calls.length,1);assert.equal(h.session.directFailed,undefined);assert.equal(h.created.length,0);
});
test('A parse failure does not force later products into tab fallback',async()=>{
  const h=harness();await h.run('ready');const native=h.context.fetch;let attempts=0;
  h.context.fetch=async(url,options)=>{attempts++;if(attempts>1)return native(url,options);const response=new Response('<h1>Unknown product layout</h1>',{headers:{'content-type':'text/html'}});Object.defineProperty(response,'url',{value:url});return response;};
  assert.equal((await h.context.query({site:'jp',productId:'185000556'})).status,'error');
  const next=await h.context.query({site:'jp',productId:'120050401'});
  assert.equal(next.status,'ok');assert.equal(next.transport,'fetch');assert.equal(attempts,2);assert.equal(h.created.length,1);
});
test('An already open sold-out product retains other-shop prices without any request or new tab',async()=>{
  const html=fs.readFileSync(path.join(__dirname,'fixtures/jp-120050401-soldout.html'),'utf8');
  const result={...SG.parse(parseHTML(html).document,{site:'jp',productId:'120050401'}),transport:'open_page'};
  const h=harness({tabs:[[2,{id:2,url:SG.url('jp','120050401'),active:false}]],relay:async()=>result});await h.run('ready');
  const answer=await h.context.query({site:'jp',productId:'120050401'});
  assert.equal(answer.status,'out_of_stock');assert.equal(answer.marketplace.price,740);assert.equal(answer.transport,'open_page');
  assert.equal(h.calls.length,0);assert.equal(h.created.length,0);
});
test('Chrome session fetch is used before opening a reader tab',async()=>{
  const url=SG.url('jp','120050401');
  const h=harness({tabs:[[2,{id:2,url:SG.url('jp','185000556'),active:false}]],relay:async(id,message)=>message.type==='SG_FETCH_PRODUCT'?{httpStatus:200,url,mime:'text/html',html:fixtures.jp('120050401')}:null});
  await h.run('ready');h.context.fetch=async()=>{throw Error('Extension-origin request failed');};
  const result=await h.context.query({site:'jp',productId:'120050401'});
  assert.equal(result.status,'ok');assert.equal(result.transport,'session_fetch');assert.equal(h.created.length,0);
});
test('Normal Chrome headers are preserved instead of hard-coding UA or forbidden Sec headers',()=>{
  const options=SG.requestOptions();assert.equal(options.credentials,'include');assert.match(options.headers.Accept,/text\/html/);
  assert.deepEqual(Object.keys(options.headers),['Accept']);
});
test('Header rules only match this extension GET requests to supported public product paths',async()=>{
  const h=harness();await h.run('ready');const rule=h.session.headerRules.addRules[0];
  assert.deepEqual(Array.from(rule.condition.initiatorDomains),['fixture']);
  assert.deepEqual(Array.from(rule.condition.requestMethods),['get']);
  const matches=new RegExp(rule.condition.regexFilter);
  assert.ok(matches.test(SG.url('jp','120050401')));assert.ok(matches.test(SG.url('intl','120050401','ja')));
  assert.ok(matches.test(SG.url('intl','120050401','pt-pt')));
  assert.equal(matches.test('https://www.suruga-ya.jp/pcmypage'),false);
  assert.equal(matches.test('https://www.suruga-ya.com/ja/cart/detail'),false);
  assert.equal(matches.test('https://evil.example/product/120050401'),false);
  assert.equal(rule.action.requestHeaders.some(header=>header.header.toLowerCase()==='user-agent'),false);
});
