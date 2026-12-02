(async function () {
  'use strict';
  let locale = SG.locale(chrome.i18n.getUILanguage());
  try {
    const [tab] = await chrome.tabs.query({active:true,currentWindow:true});
    locale = SG.page(tab?.url)?.locale || locale;
  } catch { /* The browser locale is used outside the supported sites. */ }
  const t = await SG.loadLocale(locale);
  document.documentElement.lang = locale;
  document.querySelectorAll('[data-i18n]').forEach(el => { el.textContent = t(el.dataset.i18n); });
  let settings = await chrome.runtime.sendMessage({type:'SG_SETTINGS'});
  const toggle = document.querySelector('#toggle');
  const feedback = document.querySelector('#feedback');
  function paint() {
    document.querySelector('#state').textContent = t(settings.enabled ? 'on' : 'off');
    document.querySelector('#count').textContent = t('cacheCount',{count:settings.count || 0});
    toggle.textContent = t(settings.enabled ? 'pause' : 'resume');
  }
  paint();
  toggle.addEventListener('click', async () => {
    toggle.disabled = true;
    try {
      const value = await chrome.runtime.sendMessage({type:'SG_ENABLE',enabled:!settings.enabled});
      settings.enabled = value.enabled; paint();
    } catch { feedback.textContent = t('error'); }
    toggle.disabled = false;
  });
  document.querySelector('#clear').addEventListener('click', async event => {
    event.target.disabled = true;
    try {
      await chrome.runtime.sendMessage({type:'SG_CLEAR'});
      settings.count = 0; paint(); feedback.textContent = t('cleared');
    } catch { feedback.textContent = t('error'); }
    event.target.disabled = false;
  });
  document.querySelectorAll('nav a').forEach(a => { a.href += '?lang=' + locale; });
})().catch(() => {});
