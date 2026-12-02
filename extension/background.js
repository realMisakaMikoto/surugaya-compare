'use strict';
importScripts('shared.js', 'queue.js');
const directQueue = new SG.Queue(2, 1000);
const readerQueue = new SG.Queue(1, 1000);
const pending = new Map();
const controllers = new Set();
let cache, enabled = true, blocked = {}, lastLocale = 'en';
let reader = null, readerTask = null, closeTimer, offscreenCreating, offscreenTimer;
let cacheGeneration = 0;
const ready = initialize();

async function initialize() {
  await chrome.declarativeNetRequest.updateSessionRules({removeRuleIds:[1],addRules:[{
    id:1,priority:1,
    action:{type:'modifyHeaders',requestHeaders:[
      {header:'Sec-Fetch-Dest',operation:'set',value:'document'},
      {header:'Sec-Fetch-Mode',operation:'set',value:'navigate'},
      {header:'Sec-Fetch-Site',operation:'set',value:'none'},
      {header:'Sec-Fetch-Storage-Access',operation:'remove'},
      {header:'Upgrade-Insecure-Requests',operation:'set',value:'1'}
    ]},
    condition:{initiatorDomains:[chrome.runtime.id],requestMethods:['get'],resourceTypes:['xmlhttprequest'],
      regexFilter:'^https://www\\.suruga-ya\\.(jp/product/detail/|com/(en|ja|zh-hans|zh-hant|es|pt|pt-pt)/product/)[A-Za-z0-9_-]+/?$'}
  }]});
  const [local, session] = await Promise.all([
    chrome.storage.local.get(['enabled', 'priceCache', 'lastLocale']),
    chrome.storage.session.get(['reader', 'blocked'])
  ]);
  enabled = local.enabled !== false;
  lastLocale = SG.locale(local.lastLocale);
  cache = new SG.Cache(local.priceCache || []);
  blocked = session.blocked || {};
  await chrome.storage.session.remove('directFailed');
  const orphan = session.reader;
  if (orphan) {
    try {
      const tab = await chrome.tabs.get(orphan.tabId);
      const page = SG.page(tab.url);
      const sameProduct = page?.productId === orphan.request?.productId && page?.site === orphan.request?.site;
      if (!tab.active && (sameProduct || tab.url === chrome.runtime.getURL('reader.html'))) await chrome.tabs.remove(tab.id);
    } catch { /* The user may already have closed the tab. */ }
    await chrome.storage.session.remove('reader');
  }
}

async function rememberSession() {
  await chrome.storage.session.set({blocked});
}

async function parseHTML(html, request, url) {
  clearTimeout(offscreenTimer);
  if (html.length > 3000000) return SG.result(request.site, request.productId);
  if (!offscreenCreating) {
    offscreenCreating = (async () => {
      const contexts = await chrome.runtime.getContexts({contextTypes: ['OFFSCREEN_DOCUMENT']});
      if (!contexts.length) await chrome.offscreen.createDocument({url: 'offscreen.html', reasons: ['DOM_PARSER'], justification: 'Parse public product HTML into price and stock data.'});
    })().finally(() => { offscreenCreating = null; });
  }
  await offscreenCreating;
  try {
    return await chrome.runtime.sendMessage({target: 'sg-offscreen', html, request, url});
  } finally {
    offscreenTimer = setTimeout(async () => {
      try { await chrome.offscreen.closeDocument(); } catch { /* Already closed. */ }
    }, 25000);
  }
}

async function decodePage(data, request, transport) {
  if (data.httpStatus === 404 || data.httpStatus === 410) return {...SG.result(request.site,request.productId,'not_found'),transport};
  if (data.httpStatus === 429) return {...SG.result(request.site,request.productId,'blocked'),rateLimited:true,transport};
  if (data.httpStatus < 200 || data.httpStatus >= 300 || !/^text\/html/i.test(data.mime)) throw new Error('Unreadable response');
  const page = SG.page(data.url);
  if (page?.site !== request.site || page.productId !== request.productId) throw new Error('Unexpected redirect');
  return {...await parseHTML(data.html,request,data.url),transport};
}

async function existingTabs(request) {
  const origin = new URL(SG.url(request.site,request.productId)).origin;
  return (await chrome.tabs.query({url:origin+'/*'})).filter(tab => {
    const page = SG.page(tab.url);
    return tab.id !== reader?.tabId && page?.site === request.site && (page.productId || page.list);
  }).sort((a,b) => Number(b.active)-Number(a.active));
}

async function openPage(request, tabs) {
  if (request.force) return null;
  for (const tab of tabs) {
    const page = SG.page(tab.url);
    if (page.productId !== request.productId || page.seller) continue;
    try {
      const result = await chrome.tabs.sendMessage(tab.id,{type:'SG_READ_CURRENT',site:request.site,productId:request.productId});
      if (result?.site === request.site && result.productId === request.productId && (['ok','out_of_stock','not_found'].includes(result.status) || result.marketplace)) return result;
    } catch { /* A page opened before the extension update may have no receiver. */ }
  }
  return null;
}

async function sessionRequest(request, tabs) {
  for (const tab of tabs.slice(0,2)) {
    try {
      const data = await chrome.tabs.sendMessage(tab.id,{type:'SG_FETCH_PRODUCT',site:request.site,productId:request.productId,locale:request.locale});
      if (data && !data.error) return await decodePage(data,request,'session_fetch');
    } catch { /* Try another existing supported tab before opening a reader. */ }
  }
  return null;
}

async function direct(request) {
  const controller = new AbortController();
  controllers.add(controller);
  const timeout = setTimeout(() => controller.abort(), 12000);
  try {
    const response = await fetch(SG.url(request.site, request.productId, request.locale), SG.requestOptions(controller.signal));
    return await decodePage({httpStatus:response.status,url:response.url,mime:response.headers.get('content-type') || '',html:response.ok ? await response.text() : ''},request,'fetch');
  } finally {
    clearTimeout(timeout); controllers.delete(controller);
  }
}

async function closeReader() {
  clearTimeout(closeTimer);
  if (!reader || readerTask) return;
  const owned = reader;
  reader = null;
  await chrome.storage.session.remove('reader');
  try {
    const tab = await chrome.tabs.get(owned.tabId);
    const page = SG.page(tab.url);
    if (!tab.active && page?.site === owned.request.site && page.productId === owned.request.productId) await chrome.tabs.remove(tab.id);
  } catch { /* The user owns the tab lifecycle after takeover. */ }
}

function settleReader(value, relinquish = false) {
  const task = readerTask;
  if (!task) return;
  clearTimeout(task.timeout);
  readerTask = null;
  if (relinquish) {
    reader = null;
    clearTimeout(closeTimer);
    chrome.storage.session.remove('reader');
  } else {
    closeTimer = setTimeout(() => { void closeReader(); }, 1500);
  }
  task.resolve(value);
}

async function readInTab(request) {
  if (!enabled) return SG.result(request.site, request.productId, 'paused');
  if (blocked[request.site]) return SG.result(request.site, request.productId, 'blocked');
  clearTimeout(closeTimer);
  const token = crypto.randomUUID();
  try {
    if (!reader) {
      const tab = await chrome.tabs.create({url: chrome.runtime.getURL('reader.html'), active: false});
      reader = {tabId: tab.id, request, token};
    } else {
      const tab = await chrome.tabs.get(reader.tabId);
      if (tab.active) { reader = null; return SG.result(request.site, request.productId); }
      reader = {...reader, request, token};
    }
    await chrome.storage.session.set({reader});
    const promise = new Promise(resolve => {
      readerTask = {resolve, timeout: setTimeout(() => settleReader(SG.result(request.site, request.productId)), 22000)};
    });
    await chrome.tabs.update(reader.tabId, {url: SG.url(request.site, request.productId, request.locale)});
    return await promise;
  } catch {
    settleReader(SG.result(request.site, request.productId));
    if (reader) { readerTask = null; await closeReader(); }
    return SG.result(request.site, request.productId);
  }
}

chrome.tabs.onActivated.addListener(info => {
  if (reader?.tabId !== info.tabId) return;
  const request = reader.request;
  settleReader(SG.result(request.site, request.productId), true);
  reader = null; clearTimeout(closeTimer);
  void chrome.storage.session.remove('reader');
  void chrome.tabs.sendMessage(info.tabId,{type:'SG_READER_RELEASED'}).catch(() => {});
});
chrome.tabs.onRemoved.addListener(tabId => {
  if (reader?.tabId !== tabId) return;
  const request = reader.request;
  settleReader(SG.result(request.site, request.productId), true);
  reader = null; clearTimeout(closeTimer);
  void chrome.storage.session.remove('reader');
});
chrome.tabs.onUpdated.addListener((tabId, changes) => {
  if (reader?.tabId !== tabId || !changes.url) return;
  const page = SG.page(changes.url);
  if (page?.site === reader.request.site && page.productId === reader.request.productId) return;
  // Never navigate or close a tab that has left the expected product.
  const request = reader.request;
  settleReader(SG.result(request.site, request.productId, 'blocked'), true);
  reader = null;
  void chrome.storage.session.remove('reader');
});

async function query(request) {
  await ready;
  const key = request.site + ':' + request.productId;
  if (!enabled) return SG.result(request.site, request.productId, 'paused');
  if (request.force) {
    cache.items.delete(key);
    delete blocked[request.site];
    await rememberSession();
  }
  const hit = cache.get(key);
  if (hit) return {...hit, cached: true};
  if (pending.has(key)) return pending.get(key);
  const generation = cacheGeneration;
  const promise = directQueue.run(request.site, async () => {
    if (!enabled) return SG.result(request.site, request.productId, 'paused');
    const tabs = await existingTabs(request);
    const visible = await openPage(request,tabs);
    let result = visible;
    if (!result || result.status === 'error') {
      if (blocked[request.site]) return visible || SG.result(request.site,request.productId,'blocked');
      try { result = await direct(request); } catch { result = null; }
    }
    if (!enabled) return SG.result(request.site, request.productId, 'paused');
    if (!result || result.status === 'error' || (result.status === 'blocked' && !result.rateLimited)) {
      result = await sessionRequest(request,tabs) || result;
    }
    if (!enabled) return SG.result(request.site, request.productId, 'paused');
    if (!result || result.status === 'error' || (result.status === 'blocked' && !result.rateLimited)) {
      const partial = result;
      result = {...await readerQueue.run('reader', () => readInTab(request)),transport:'tab'};
      if (!result.marketplace && partial?.marketplace) result.marketplace = partial.marketplace;
    }
    if (!result.marketplace && visible?.marketplace) result.marketplace = visible.marketplace;
    if (result.status === 'blocked') {
      blocked[request.site] = true;
      await rememberSession();
    }
    if (['ok', 'out_of_stock', 'not_found'].includes(result.status) && generation === cacheGeneration) {
      cache.set(key, result);
      await chrome.storage.local.set({priceCache: [...cache.items]});
    }
    return result;
  }).finally(() => pending.delete(key));
  pending.set(key, promise);
  return promise;
}

const extensionSender = sender => sender.id === chrome.runtime.id && sender.url?.startsWith(chrome.runtime.getURL(''));
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (message?.target === 'sg-offscreen') return false;
  if (!message || typeof message.type !== 'string' || !message.type.startsWith('SG_')) return false;
  (async () => {
    await ready;
    const page = SG.page(sender.url || sender.tab?.url);
    const internal = extensionSender(sender);
    if (sender.id !== chrome.runtime.id || (!internal && (!page || sender.frameId !== 0))) throw new Error('Unsupported sender');
    if (message.type === 'SG_HELLO') {
      if (reader?.tabId === sender.tab?.id) return {reader: true, request: reader.request, token: reader.token};
      if (page?.site === 'intl') {
        lastLocale = page.locale;
        await chrome.storage.local.set({lastLocale});
      }
      return {enabled, locale: page?.locale || SG.locale(message.locale), internationalLocale: lastLocale};
    }
    if (message.type === 'SG_READER_RESULT') {
      if (!readerTask || reader?.tabId !== sender.tab?.id || message.token !== reader.token || page?.site !== reader.request.site || page.productId !== reader.request.productId) throw new Error('Invalid reader');
      const result = message.result;
      if (result?.site !== reader.request.site || result.productId !== reader.request.productId || !['ok', 'out_of_stock', 'not_found', 'blocked', 'error'].includes(result.status)) throw new Error('Invalid result');
      settleReader(result);
      return {ok: true};
    }
    if (message.type === 'SG_QUERY') {
      if (internal || reader?.tabId === sender.tab?.id || !SG.validId(message.productId) || !['jp', 'intl'].includes(message.site) || (!page.productId && !page.list)) throw new Error('Invalid query');
      return query({site: message.site, productId: message.productId, locale: page.site === 'intl' ? page.locale : lastLocale, force: message.force === true});
    }
    if (message.type === 'SG_SETTINGS' && internal) return {enabled, count: cache.items.size};
    if (message.type === 'SG_ENABLE' && internal) {
      enabled = message.enabled === true;
      await chrome.storage.local.set({enabled});
      if (!enabled) {
        controllers.forEach(controller => controller.abort());
        if (readerTask) settleReader(SG.result(reader.request.site, reader.request.productId, 'paused'));
        await closeReader();
      }
      return {enabled};
    }
    if (message.type === 'SG_CLEAR' && internal) {
      cacheGeneration++; cache.items.clear(); blocked = {};
      await Promise.all([chrome.storage.local.remove('priceCache'), rememberSession()]);
      return {ok: true};
    }
    throw new Error('Unknown message');
  })().then(respond, () => respond({error: 'Request unavailable'}));
  return true;
});
