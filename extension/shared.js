(function (root) {
  'use strict';
  const S = root.SG = root.SG || {};
  S.locales = ['en', 'ja', 'zh-hans', 'zh-hant', 'es', 'pt-pt'];
  S.locale = function (value) {
    const lang = String(value || '').toLowerCase().replace('_', '-');
    if (/^zh-(tw|hk|hant)/.test(lang)) return 'zh-hant';
    if (/^zh/.test(lang)) return 'zh-hans';
    if (/^pt/.test(lang)) return 'pt-pt';
    return S.locales.includes(lang.split('-')[0]) ? lang.split('-')[0] : 'en';
  };
  S.validId = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(value);
  S.page = function (value) {
    try {
      const url = new URL(value);
      if (url.protocol !== 'https:') return null;
      const site = url.hostname === 'www.suruga-ya.jp' ? 'jp' : url.hostname === 'www.suruga-ya.com' ? 'intl' : null;
      if (!site) return null;
      const match = url.pathname.match(site === 'jp' ? /^\/product\/(?:detail|other)\/([^/]+)\/?$/ : /^\/([^/]+)\/product\/([^/]+)\/?$/);
      const id = match && decodeURIComponent(match[site === 'jp' ? 1 : 2]);
      const locale = site === 'jp' ? 'ja' : S.locale(url.pathname.split('/')[1]);
      if (site === 'intl' && !S.locales.includes(url.pathname.split('/')[1]) && url.pathname.split('/')[1] !== 'pt') return null;
      return {site, locale, productId: S.validId(id) ? id : null,
        seller: site === 'jp' && (url.searchParams.has('tenpo_cd') || url.pathname.includes('/other/')),
        list: site === 'jp' ? url.pathname === '/search' : /^\/[^/]+\/(products|category)(\/|$)/.test(url.pathname)};
    } catch { return null; }
  };
  S.url = function (site, id, locale = 'en') {
    if (!S.validId(id) || !['jp', 'intl'].includes(site)) throw new Error('Invalid product');
    const language = S.locale(locale) === 'pt-pt' ? 'pt' : S.locale(locale);
    return site === 'jp' ? 'https://www.suruga-ya.jp/product/detail/' + id : 'https://www.suruga-ya.com/' + language + '/product/' + id;
  };
  S.result = (site, productId, status = 'error') => ({site, productId, status, currency: 'JPY', offers: [], marketplace: null, checkedAt: Date.now()});
  S.requestOptions = signal => ({credentials:'include', signal, cache:'no-store', redirect:'follow', headers:{Accept:'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'}});
  S.yen = function (value) {
    if (typeof value === 'number') return Number.isSafeInteger(value) && value > 0 ? value : null;
    const text = String(value || '').normalize('NFKC');
    if (!/^\s*\d[\d,]*\s*$/.test(text)) return null;
    const number = Number(text.replace(/,/g, '').trim());
    return Number.isSafeInteger(number) && number > 0 ? number : null;
  };
  S.money = value => '\u00a5' + Number(value).toLocaleString('en-US');
  S.condition = function (text) {
    const value = String(text || '').normalize('NFKC').toLowerCase();
    if (/\u4e88\u7d04|pre.?order|pr[e\u00e9].?commande|reserva/.test(value)) return 'preorder';
    if (/\u4e2d\u53e4|\u4e8c\u624b|used|usad[oa]|segunda mano/.test(value)) return 'used';
    if (/\u65b0\u54c1|\u5168\u65b0|\bnew\b|nuev[oa]|nov[oa]/.test(value)) return 'new';
    return 'unknown';
  };
  S.special = text => /\u30e9\u30f3\u30af\s*[b-d]|rank\s*[b-d]|\u4e0d\u5099|\u6b20\u54c1|\u96e3\u3042\u308a|\u50b7|\u6c5a\u308c|\u30b8\u30e3\u30f3\u30af|damaged|missing|defect|junk|incomplet|danificad|da\u00f1ad|\u7f3a\u4ef6|\u7455\u75b5|\u7834\u640d/i.test(String(text || '').normalize('NFKC'));
  S.compare = function (jp, intl, condition) {
    const find = item => item?.status === 'ok' ? item.offers.filter(o => o.condition === condition && o.grade === 'standard' && o.available && S.yen(o.price)).sort((a, b) => a.price - b.price)[0] : null;
    const domestic = find(jp), international = find(intl);
    return {jp: domestic, intl: international,
      delta: domestic && international ? international.price - domestic.price : null};
  };
  S.loadLocale = async function (locale) {
    const response = await fetch(chrome.runtime.getURL('locales/' + S.locale(locale) + '.json'));
    if (!response.ok) throw new Error('Locale unavailable');
    const messages = await response.json();
    return (key, values = {}) => String(messages[key] || key).replace(/\{(\w+)\}/g, (_, name) => String(values[name] ?? ''));
  };
})(globalThis);
