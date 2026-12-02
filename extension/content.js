(async function initialize() {
  'use strict';
  const page = SG.page(location.href);
  if (!page || window.top !== window || (!page.productId && !page.list)) return;
  const send = message => chrome.runtime.sendMessage(message);
  const relayHandler = (message, sender, respond) => {
    if (sender.id !== chrome.runtime.id || !['SG_READ_CURRENT','SG_FETCH_PRODUCT'].includes(message?.type)) return false;
    if (message.site !== page.site || !SG.validId(message.productId)) return false;
    if (message.type === 'SG_READ_CURRENT') {
      if (message.productId !== page.productId || page.seller) return false;
      respond({...SG.parse(document, message, location.href), transport:'open_page'});
      return false;
    }
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12000);
    (async () => {
      const response = await fetch(SG.url(page.site,message.productId,message.locale), SG.requestOptions(controller.signal));
      const html = response.ok ? await response.text() : '';
      if (html.length > 3000000) throw new Error('Response too large');
      return {httpStatus:response.status,url:response.url,mime:response.headers.get('content-type') || '',html};
    })().then(respond, () => respond({error:'Session request unavailable'})).finally(() => clearTimeout(timeout));
    return true;
  };
  chrome.runtime.onMessage.addListener(relayHandler);
  let hello;
  try { hello = await send({type: 'SG_HELLO'}); } catch { return; }
  if (hello?.reader) {
    let released = false;
    chrome.runtime.onMessage.addListener((message,sender) => {
      if (sender.id === chrome.runtime.id && message?.type === 'SG_READER_RELEASED' && !released) {
        released = true;
        chrome.runtime.onMessage.removeListener(relayHandler);
        void initialize();
      }
      return false;
    });
    const deadline = Date.now() + 20000;
    let result;
    do {
      result = SG.parse(document, hello.request, location.href);
      if (result.status !== 'error' && result.status !== 'blocked') break;
      await new Promise(resolve => setTimeout(resolve, 300));
    } while (Date.now() < deadline && !released);
    if (!released) try { await send({type: 'SG_READER_RESULT', token: hello.token, result}); } catch { /* A user takeover ends this reader. */ }
    return;
  }
  if (!hello || hello.error) return;
  let enabled = hello.enabled;
  const internationalLocale = page.site === 'intl' ? page.locale : hello.internationalLocale;
  let t;
  try { t = await SG.loadLocale(page.locale); } catch { return; }
  const records = new Map();
  const queries = new Map();
  let scanTimer;
  function node(tag, className, content) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (content !== undefined) element.textContent = content;
    return element;
  }
  function link(label, url, focusKey) {
    const element = node('a', '', label);
    element.href = url; element.target = '_blank'; element.rel = 'noopener noreferrer';
    if (focusKey) element.dataset.focusKey = focusKey;
    return element;
  }
  function snapshotCell(snapshot, condition, offer) {
    if (offer) return SG.money(offer.price);
    if (!snapshot) return t('loading');
    if (snapshot.status === 'out_of_stock' && snapshot.knownConditions?.length && !snapshot.knownConditions.includes(condition)) return t('no_offer');
    if (snapshot.status !== 'ok') return t(snapshot.status in {out_of_stock:1, not_found:1, blocked:1, paused:1} ? snapshot.status : 'error');
    if (snapshot.offers.some(o => o.condition === condition && o.grade === 'standard' && !o.available)) return t('out_of_stock');
    return t(snapshot.offers.some(o => o.condition === condition && o.grade !== 'standard') ? 'special' : 'no_offer');
  }
  function draw(record, snapshots, loading = false) {
    const {root, compact, productId} = record;
    const focusedKey = root.activeElement?.dataset.focusKey;
    root.querySelector('section')?.remove();
    const section = node('section', compact ? 'compare compact' : 'compare');
    section.setAttribute('aria-label', t('title'));
    section.dataset.jpTransport = snapshots.jp?.transport || 'pending';
    section.dataset.intlTransport = snapshots.intl?.transport || 'pending';
    section.dataset.jpStatus = snapshots.jp?.status || 'pending';
    section.dataset.intlStatus = snapshots.intl?.status || 'pending';
    section.lang = page.locale;
    const header = node('header');
    header.append(node(compact ? 'h3' : 'h2', '', t('title')));
    const refresh = node('button', 'refresh', t('refresh'));
    refresh.type = 'button'; refresh.disabled = !enabled;
    refresh.dataset.focusKey = 'refresh';
    refresh.setAttribute('aria-disabled', String(loading || !enabled));
    refresh.addEventListener('click', () => load(record, true));
    header.append(refresh); section.append(header);
    const body = node('div', 'body');
    body.setAttribute('aria-busy', String(loading));
    const table = node('table');
    const thead = node('thead'), heading = node('tr');
    for (const label of ['condition', 'jp', 'intl']) {
      const th = node('th', '', t(label)); th.scope = 'col'; heading.append(th);
    }
    thead.append(heading); table.append(thead);
    const tbody = node('tbody');
    const pairs = [];
    for (const condition of ['new', 'used']) {
      const pair = SG.compare(snapshots.jp, snapshots.intl, condition);
      pairs.push({condition, pair});
      const row = node('tr');
      const label = node('th', '', t(condition)); label.scope = 'row'; row.append(label);
      for (const site of ['jp', 'intl']) {
        const snapshot = enabled ? snapshots[site] : SG.result(site, productId, 'paused');
        const offer = enabled ? pair[site] : null;
        const cell = node('td', offer ? 'amount' : 'state', snapshotCell(snapshot, condition, offer));
        if (offer && pair.delta !== null && ((site === 'jp' && pair.delta > 0) || (site === 'intl' && pair.delta < 0))) cell.classList.add('best');
        row.append(cell);
      }
      tbody.append(row);
    }
    table.append(tbody); body.append(table);
    for (const {condition, pair} of pairs) {
      if (pair.delta === null || !enabled) continue;
      const message = pair.delta === 0 ? t('same') : t(pair.delta > 0 ? 'cheaperJP' : 'cheaperIntl', {amount: SG.money(Math.abs(pair.delta))});
      body.append(node('p', 'verdict', t(condition) + ' \u00b7 ' + message));
    }
    const market = snapshots.jp?.marketplace;
    if (market && enabled) {
      const line = node('p', 'market');
      line.append(node('span', '', t('other') + ' '), link(t('from', {amount: SG.money(market.price)}), market.url, 'market'), node('span', 'muted', ' \u00b7 ' + t('marketHint')));
      body.append(line);
    }
    section.append(body);
    const footer = node('footer');
    footer.append(link(t('viewJP'), SG.url('jp', productId), 'jp'), link(t('viewIntl'), SG.url('intl', productId, internationalLocale), 'intl'));
    section.append(footer);
    if (!compact) {
      section.append(node('p', 'note', t('priceHint')));
      const times = Object.values(snapshots).filter(Boolean).map(s => s.checkedAt);
      if (times.length) section.append(node('p', 'time', t('updated', {time: new Date(Math.min(...times)).toLocaleTimeString(page.locale, {hour:'2-digit', minute:'2-digit'})}) + (Object.values(snapshots).some(s => s?.cached) ? ' \u00b7 ' + t('cached') : '')));
    }
    root.append(section);
    if (focusedKey) [...root.querySelectorAll('[data-focus-key]')].find(el => el.dataset.focusKey === focusedKey)?.focus({preventScroll:true});
    record.announcer.textContent = !enabled ? t('paused') : loading ? t('loading') : pairs.map(({condition,pair}) => t(condition) + ': ' + t('jp') + ' ' + snapshotCell(snapshots.jp,condition,pair.jp) + '; ' + t('intl') + ' ' + snapshotCell(snapshots.intl,condition,pair.intl)).join('. ');
  }
  async function query(site, id, force) {
    const key = site + ':' + id;
    if (queries.has(key)) return queries.get(key);
    const promise = send({type:'SG_QUERY', site, productId:id, force}).then(value => value?.site === site ? value : SG.result(site,id)).catch(() => SG.result(site,id)).finally(() => queries.delete(key));
    queries.set(key, promise);
    return promise;
  }
  async function load(record, force = false) {
    if (record.loading || !record.host.isConnected) return;
    record.loading = true;
    const snapshots = {};
    draw(record, snapshots, enabled);
    if (!enabled) { record.loading = false; return; }
    const local = !record.compact && !force && !page.seller ? SG.parse(document, {site:page.site,productId:record.productId}, location.href) : null;
    await Promise.all(['jp', 'intl'].map(async site => {
      const result = local?.site === site && local.status !== 'error' ? {...local,transport:'current_page'} : await query(site, record.productId, force);
      snapshots[site] = !result.marketplace && local?.site === site && local.marketplace ? {...result,marketplace:local.marketplace} : result;
      if (record.host.isConnected) draw(record, snapshots, Object.keys(snapshots).length !== 2);
    }));
    record.loading = false;
    record.snapshots = snapshots;
  }
  function attach(target, productId, compact, after = false) {
    const previous = records.get(target);
    if (previous?.productId === productId && previous.host.isConnected) return;
    if (previous) { observer.unobserve(target); previous.host.remove(); }
    const host = node('surugaya-compare');
    host.style.display = 'block'; host.style.margin = compact ? '10px 0 0' : '16px 0';
    const root = host.attachShadow({mode:'open'});
    const stylesheet = document.createElement('link'); stylesheet.rel='stylesheet'; stylesheet.href=chrome.runtime.getURL('compare.css'); root.append(stylesheet);
    const announcer = node('span', 'visually-hidden'); announcer.setAttribute('role','status'); announcer.setAttribute('aria-live','polite'); root.append(announcer);
    const record = {host, root, announcer, productId, compact, loading:false};
    if (after) target.after(host); else target.append(host);
    records.set(target, record);
    draw(record, {}, enabled);
    if (compact) observer.observe(target); else void load(record);
  }
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) if (entry.isIntersecting) {
      observer.unobserve(entry.target);
      const record = records.get(entry.target);
      if (record) void load(record);
    }
  }, {threshold:0.01});
  function cardFor(anchor, id) {
    let candidate = null;
    for (let element = anchor.parentElement, depth = 0; element && depth < 7 && element !== document.body; element = element.parentElement, depth++) {
      const ids = new Set([...element.querySelectorAll('a[href*="/product/"]')].map(a=>SG.page(a.href)?.productId).filter(Boolean));
      if (ids.size > 1) break;
      if (ids.has(id) && element.querySelector('img') && element.textContent.trim().length > 5) {
        candidate = element;
        if (element.matches('article, li, .product, .product-item, .item_surugaya, .item-box, .item')) break;
      }
    }
    return candidate;
  }
  function scan() {
    for (const [target, record] of records) if (!target.isConnected || !record.host.isConnected) { observer.unobserve(target); records.delete(target); }
    if (page.productId) {
      const anchor = document.querySelector('.price_group:not(.selected_price)') || document.querySelector('#item_title, h1');
      if (anchor) attach(anchor, page.productId, false, true);
      return;
    }
    for (const anchor of document.querySelectorAll('a[href*="/product/"]')) {
      const item = SG.page(anchor.href);
      if (!item?.productId || item.site !== page.site) continue;
      const card = cardFor(anchor, item.productId);
      if (card) attach(card, item.productId, true);
    }
  }
  const mutations = new MutationObserver(() => {
    clearTimeout(scanTimer); scanTimer = setTimeout(scan, 200);
  });
  mutations.observe(document.body, {childList:true,subtree:true,attributes:true,attributeFilter:['href']});
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !changes.enabled) return;
    enabled = changes.enabled.newValue !== false;
    for (const [target, record] of records) {
      if (enabled) {
        if (record.compact) observer.observe(target); else void load(record);
      } else draw(record, record.snapshots || {});
    }
  });
  scan();
})().catch(() => { /* Extension updates invalidate old content-script contexts. */ });
