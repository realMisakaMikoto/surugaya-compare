"""Generate bundled translations, store copy, and original raster icons."""
import html
import json
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
EXT = ROOT / 'extension'
data = json.loads((ROOT / 'resources/messages.json').read_text(encoding='utf-8'))
chrome_locales = {'en':'en','ja':'ja','zh-hans':'zh_CN','zh-hant':'zh_TW','es':'es','pt-pt':'pt_PT'}
for locale, messages in data.items():
    directory = EXT / 'locales'
    directory.mkdir(parents=True, exist_ok=True)
    (directory / (locale + '.json')).write_text(json.dumps(messages, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    target = EXT / '_locales' / chrome_locales[locale]
    target.mkdir(parents=True, exist_ok=True)
    metadata = {key:{'message':messages[key]} for key in ['extensionName','extensionDescription']}
    (target / 'messages.json').write_text(json.dumps(metadata, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    store = ROOT / 'store' / locale
    store.mkdir(parents=True, exist_ok=True)
    parts = [messages['extensionName'], '', messages['extensionDescription'], '', messages['description'], '', messages['helpDetail'], messages['helpList'], messages['helpReader'], '', messages['helpGrade'], messages['priceHint'], '', messages['unofficial']]
    (store / 'listing.txt').write_text('\n'.join(parts) + '\n', encoding='utf-8')

icon_dir = EXT / 'icons'
icon_dir.mkdir(parents=True, exist_ok=True)
image = Image.new('RGBA', (512,512))
draw = ImageDraw.Draw(image)
draw.rounded_rectangle((0,0,511,511),radius=112,fill='#214a93')
draw.polygon([(84,126),(218,126),(262,190),(218,254),(84,254)],fill='white')
draw.polygon([(428,258),(294,258),(250,322),(294,386),(428,386)],fill='#a8e6c9')
draw.ellipse((200,178,224,202),fill='#214a93')
draw.ellipse((288,310,312,334),fill='#214a93')
draw.line([(108,304),(108,354),(208,354)],fill='white',width=18)
draw.polygon([(196,329),(226,354),(196,379)],fill='white')
draw.line([(404,208),(404,158),(304,158)],fill='#a8e6c9',width=18)
draw.polygon([(316,133),(286,158),(316,183)],fill='#a8e6c9')
for size in [16,32,48,128]:
    image.resize((size,size),Image.Resampling.LANCZOS).save(icon_dir / ('icon' + str(size) + '.png'))

sections = []
for locale in ['en','zh-hans']:
    messages = data[locale]
    content = '<h1>' + html.escape(messages['privacy']) + '</h1><p>Surugaya Price Compare / 2026-12-01 / v0.1.1</p>'
    for name in ['privacyData','privacySharing','privacyDelete']:
        content += '<h2>' + html.escape(messages[name+'Title']) + '</h2><p>' + html.escape(messages[name]) + '</p>'
    content += '<p>' + html.escape(messages['unofficial']) + '</p>'
    sections.append('<section lang="'+locale+'">'+content+'</section>')
privacy = '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Surugaya Price Compare - Privacy</title><style>body{font:16px/1.7 system-ui,sans-serif;color:#172c4c;max-width:740px;margin:auto;padding:28px}h1{font-size:26px}h2{font-size:19px;margin-top:30px}section+section{border-top:1px solid #d3def0;margin-top:50px;padding-top:30px}</style>' + ''.join(sections) + '</html>'
(ROOT / 'store/privacy.html').write_text(privacy,encoding='utf-8')
print('Generated six locales, store listings, privacy page, and original icons.')
