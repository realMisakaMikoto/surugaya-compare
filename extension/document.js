(async function () {
  const locale = SG.locale(new URLSearchParams(location.search).get('lang') || chrome.i18n.getUILanguage());
  const t = await SG.loadLocale(locale);
  document.documentElement.lang = locale;
  document.querySelectorAll('[data-i18n]').forEach(el => { el.textContent = t(el.dataset.i18n); });
  document.querySelectorAll('nav a').forEach(a => { a.href += '?lang=' + locale; });
})().catch(() => {});
