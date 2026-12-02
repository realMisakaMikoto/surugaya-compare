const {chromium} = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.resolve(__dirname,'..');
async function launch(name) {
  let executablePath = chromium.executablePath();
  if (!fs.existsSync(executablePath)) {
    const cache = path.join(process.env.LOCALAPPDATA || path.join(process.env.HOME,'.cache'),'ms-playwright');
    const versions = fs.readdirSync(cache).filter(n=>/^chromium-\d+$/.test(n)).sort((a,b)=>Number(b.split('-')[1])-Number(a.split('-')[1]));
    executablePath = versions.map(n=>path.join(cache,n,'chrome-win64','chrome.exe')).find(p=>fs.existsSync(p));
  }
  if (!executablePath) throw new Error('Install Chromium with npx playwright install chromium');
  const currentChrome=path.join(ROOT,'output/runtime/chrome-win64/chrome.exe');
  if (name==='live'&&fs.existsSync(currentChrome))executablePath=currentChrome;
  const extension = path.join(ROOT,'extension');
  const profile = path.join(ROOT,'output','profiles',name+'-'+Date.now());
  let browserHeaders = {};
  if (name === 'live') {
    const profile = require('./chrome-profile.json');
    browserHeaders = {userAgent:profile.userAgent,locale:profile.locale};
  }
  const context = await chromium.launchPersistentContext(profile,{
    executablePath,channel:'chromium',headless:name!=='live',viewport:{width:1280,height:800},
    ...browserHeaders,
    args:['--disable-extensions-except='+extension,'--load-extension='+extension,...(browserHeaders.userAgent?['--user-agent='+browserHeaders.userAgent]:[])],
    ignoreDefaultArgs:['--disable-extensions']
  });
  let worker;
  try {
    worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker',{timeout:20000});
  }
  catch (error) { await context.close(); throw error; }
  const id = worker.url().split('/')[2];
  return {context,worker,id,ROOT};
}
module.exports={launch,ROOT};
