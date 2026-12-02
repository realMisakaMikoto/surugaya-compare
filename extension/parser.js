(function (S) {
  'use strict';
  const text = node => (node?.textContent || '').replace(/\s+/g, ' ').trim();
  function price(node) {
    if (!node) return null;
    const copy = node.cloneNode(true);
    copy.querySelectorAll('del,s,strike,.price-old,.old-price,.price-exchange,.price_change,.purchase-price,script,style').forEach(n => n.remove());
    const matches = [...text(copy).normalize('NFKC').matchAll(/(?:[\u00a5\uffe5]\s*([\d,]+)|([\d,]+)\s*(?:\u5186|JPY))/gi)];
    return matches.length ? S.yen(matches.at(-1)[1] || matches.at(-1)[2]) : null;
  }
  S.parse = function (doc, request, finalUrl) {
    const {site, productId} = request;
    const result = S.result(site, productId);
    const heading = doc.querySelector(site === 'jp' ? '#item_title, h1' : 'h1');
    const title = text(heading);
    const documentTitle = text(doc.querySelector('title'));
    if (/just a moment|access denied|attention required|security verification|verify.*human|captcha|\u30a2\u30af\u30bb\u30b9\u304c\u96c6\u4e2d/i.test(documentTitle) || doc.querySelector('#challenge-running, #challenge-form, iframe[src*="captcha"], #cf-chl-widget')) {
      result.status = 'blocked'; return result;
    }
    const canonical = doc.querySelector('link[rel="canonical"]')?.getAttribute('href');
    const actual = S.page(canonical || finalUrl || S.url(site, productId));
    if (actual?.productId && actual.productId !== productId) return result;
    const missing = /^(?:404(?:\s|$)|page not found$|product not found$|\u5546\u54c1\u304c\u898b\u3064\u304b\u308a\u307e\u305b\u3093)|(?:\u8a72\u5f53\u3059\u308b\u5546\u54c1|\u304a\u63a2\u3057\u306e\u5546\u54c1).*(?:\u898b\u3064\u304b\u308a\u307e\u305b\u3093|\u5b58\u5728\u3057\u307e\u305b\u3093)/i;
    if (missing.test(documentTitle) || missing.test(title) || (!title && missing.test(text(doc.querySelector('main, #main, .error-page'))))) {
      result.status = 'not_found'; return result;
    }
    if (!title) return result;
    const specialTitle = S.special(title);
    const add = (condition, amount, available, label, special = false) => {
      if (amount === null || condition === 'unknown') return;
      result.offers.push({condition, price: amount, available, grade: special || specialTitle ? 'special' : 'standard', label, source: 'self'});
    };
    if (site === 'jp') {
      const group = doc.querySelector('.price_group:not(.selected_price)');
      const radios = group?.querySelectorAll('input[data-zaiko]') || [];
      for (const input of radios) {
        try {
          const data = JSON.parse(input.getAttribute('data-zaiko'));
          const label = input.closest('.form-check')?.querySelector('label') || input.parentElement;
          const labelText = text(label);
          const condition = S.condition(label?.getAttribute('data-label') || labelText);
          const current = price(label?.querySelector('.price-buy') || label);
          add(condition, current ?? S.yen(data.baika), Number(data.zaiko) > 0, labelText,
            S.special(labelText) || Boolean(data.branch_number && data.branch_number !== '0001'));
        } catch { /* Unrecognized rows are not comparable offers. */ }
      }
      if (!radios.length && group) {
        for (const row of group.querySelectorAll('.item-price')) {
          const label = text(row);
          add(S.condition(label), price(row.querySelector('.price-buy')), !row.querySelector('.out-stock, .text-out-stock'), label, S.special(label));
        }
      }
      const marketLink = [...doc.querySelectorAll('a[href*="/product/other/"]')].find(a => S.page(new URL(a.getAttribute('href'), S.url('jp', productId)).href)?.productId === productId && price(a));
      if (marketLink) result.marketplace = {price: price(marketLink), condition: 'unknown', source: 'marketplace', url: 'https://www.suruga-ya.jp/product/other/' + productId};
      const out = group && /\u54c1\u5207\u308c|\u5728\u5eab\u306a\u3057/.test(text(group));
      const cart = doc.querySelector('form.cart, #cart');
      const waiting = cart?.querySelector('.waitbtn[data-instock="0"], .back-order-list-container .wait[data-instock="0"]');
      if (!result.offers.length && (out || waiting || group?.querySelector('.out-stock, .text-out-stock'))) {
        result.status = 'out_of_stock';
        const declared = documentTitle.match(/-\s*<([^>]+)>/);
        if (declared) result.knownConditions = ['new','used'].filter(condition => declared[1].includes(condition === 'new' ? '\u65b0\u54c1' : '\u4e2d\u53e4'));
      }
    } else {
      const group = doc.querySelector('.price_group');
      const variations = group?.querySelectorAll('input[name="variation"][data-price]') || [];
      for (const input of variations) {
        const label = input.getAttribute('data-name') || text(input.parentElement);
        const labelNode = input.parentElement.querySelector('label');
        const current = price(labelNode?.querySelector('.price-item') || labelNode);
        add(S.condition(label), current ?? S.yen(input.getAttribute('data-price')), Number(input.getAttribute('data-stock')) > 0, label, S.special(label));
      }
      if (!variations.length && group && !group.querySelector('.out-stock, .text-out-stock')) {
        const current = group.querySelector('.price-new-title, .price-big, .price-item-detail');
        const row = current?.closest('.d-flex') || current?.parentElement;
        const label = text(row?.querySelector('label'));
        add(S.condition(label), price(current), Boolean(doc.querySelector('#add-cart-btn')), label, S.special(label));
      }
      if (!result.offers.length && group?.querySelector('.out-stock, .text-out-stock')) result.status = 'out_of_stock';
    }
    if (result.offers.length) result.status = result.offers.some(o => o.available) ? 'ok' : 'out_of_stock';
    return result;
  };
})(globalThis.SG);
