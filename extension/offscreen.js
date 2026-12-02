'use strict';
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (message?.target !== 'sg-offscreen' || sender.id !== chrome.runtime.id || sender.url !== chrome.runtime.getURL('background.js')) return false;
  try {
    if (typeof message.html !== 'string' || message.html.length > 3000000 || !SG.validId(message.request?.productId)) throw new Error('Invalid input');
    const doc = new DOMParser().parseFromString(message.html, 'text/html');
    respond(SG.parse(doc, message.request, message.url));
  } catch { respond(SG.result(message.request?.site, message.request?.productId)); }
  return false;
});
