const {launch}=require('./browser-tools.cjs');
(async()=>{
  const {context,worker}=await launch('live');
  try{
    const browserSession=await context.browser().newBrowserCDPSession();
    const targets=await browserSession.send('Target.getTargets');
    const target=targets.targetInfos.find(item=>item.url===worker.url());
    const attached=await browserSession.send('Target.attachToTarget',{targetId:target.targetId,flatten:false});
    const events=[];
    browserSession.on('Target.receivedMessageFromTarget',event=>{
      if(event.sessionId===attached.sessionId){const message=JSON.parse(event.message);if(message.method?.startsWith('Network.'))events.push(message);}
    });
    await browserSession.send('Target.sendMessageToTarget',{sessionId:attached.sessionId,message:JSON.stringify({id:1,method:'Network.enable'})});
    console.log(JSON.stringify(await worker.evaluate(async()=>{
      await ready;
      const url=SG.url('intl','120050401','ja');
      const rules=await chrome.declarativeNetRequest.getSessionRules();
      let match;
      try{match=await chrome.declarativeNetRequest.testMatchOutcome({url,initiator:chrome.runtime.getURL('background.js'),type:'xmlhttprequest',method:'get'});}catch(error){match={error:error.message};}
      const response=await fetch(url,SG.requestOptions());
      const html=await response.text();
      await new Promise(resolve=>setTimeout(resolve,1000));
      const options=SG.requestOptions();options.headers['Accept-Language']='ja-JP,ja;q=0.9,en-US;q=0.8,en;q=0.7,zh-TW;q=0.6,zh;q=0.5';
      const languageResponse=await fetch(url,options);const languageHtml=await languageResponse.text();
      return {rules,match,status:response.status,server:response.headers.get('server'),via:response.headers.get('via'),contentType:response.headers.get('content-type'),bodyPrefix:html.slice(0,180),product:html.includes('price_group')&&html.includes('120050401'),languageStatus:languageResponse.status,languageProduct:languageHtml.includes('price_group')&&languageHtml.includes('120050401'),userAgent:navigator.userAgent};
    })));
    await new Promise(resolve=>setTimeout(resolve,200));
    const request=events.find(item=>item.method==='Network.requestWillBeSent'&&item.params.request.url.includes('/product/120050401'));
    const extra=events.find(item=>item.method==='Network.requestWillBeSentExtraInfo'&&item.params.requestId===request?.params.requestId);
    const headers=extra?.params.headers||request?.params.request.headers||{};
    console.log(JSON.stringify({wireHeaders:Object.fromEntries(Object.entries(headers).filter(([name])=>/^(user-agent|accept|accept-language|origin|sec-fetch-.*|sec-ch-ua.*|upgrade-insecure-requests)$/i.test(name)))}));
  }finally{await context.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
