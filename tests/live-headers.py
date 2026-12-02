"""Compare actual public GET responses with progressively richer Chrome headers."""
import html
import json
import time
import urllib.request
import urllib.error
from pathlib import Path
from bs4 import BeautifulSoup

ROOT = Path(__file__).resolve().parents[1]
ua = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/155.0.0.0 Safari/537.36'
accept = 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'
variants = [
    ('default', {}),
    ('chrome_ua', {'User-Agent':ua}),
    ('chrome_html', {'User-Agent':ua,'Accept':accept}),
    ('chrome_language', {'User-Agent':ua,'Accept':accept,'Accept-Language':'ja-JP,ja;q=0.9,en-US;q=0.8,en;q=0.7'}),
    ('chrome_navigation', {'User-Agent':ua,'Accept':accept,'Accept-Language':'ja-JP,ja;q=0.9,en-US;q=0.8,en;q=0.7','Sec-Fetch-Dest':'document','Sec-Fetch-Mode':'navigate','Sec-Fetch-Site':'none','Upgrade-Insecure-Requests':'1'})
]
results = []
for site, url in [('jp','https://www.suruga-ya.jp/product/detail/120050401'),('intl','https://www.suruga-ya.com/ja/product/120050401')]:
    saved = False
    for mode, headers in variants:
        item = {'site':site,'mode':mode,'url':url}
        try:
            with urllib.request.urlopen(urllib.request.Request(url,headers=headers),timeout=12) as response:
                body = response.read().decode('utf-8',errors='replace')
                soup = BeautifulSoup(body,'html.parser')
                heading = soup.select_one('#item_title') if site == 'jp' else soup.select_one('h1')
                item.update(status=response.status,title=soup.title.get_text() if soup.title else '',product=bool(heading and (soup.select_one('.price_group') or soup.select_one('form.cart'))))
                if item['product'] and not saved:
                    parts = ['<!doctype html><html><head><meta charset="utf-8"><title>'+html.escape(item['title'])+'</title></head><body>',str(heading)]
                    parts.extend(str(node) for node in soup.select('.price_group'))
                    parts.extend(str(node) for node in soup.select('a[href*="/product/other/120050401"]'))
                    for cart in soup.select('form.cart'):
                        for attribute in list(cart.attrs):
                            if attribute != 'class':
                                del cart[attribute]
                        for hidden in cart.select('input[type="hidden"],script,iframe'):
                            hidden.decompose()
                        parts.append(str(cart))
                    parts.append('</body></html>')
                    target = ROOT / 'tests/fixtures' / ('live-'+site+'-120050401.html')
                    target.write_text('\n'.join(parts),encoding='utf-8',newline='\n')
                    item['sanitized_fixture'] = target.relative_to(ROOT).as_posix()
                    saved = True
        except urllib.error.HTTPError as error:
            item['status'] = error.code
        except Exception as error:
            item['error'] = type(error).__name__
        results.append(item)
        print(json.dumps(item,ensure_ascii=True),flush=True)
        time.sleep(1)
output = ROOT / 'output/playwright/headers-live-results.json'
output.write_text(json.dumps(results,ensure_ascii=False,indent=2)+'\n',encoding='utf-8',newline='\n')
assert all(any(item['site']==site and item.get('product') for item in results) for site in ['jp','intl']), 'No real product HTML for a supported site'
