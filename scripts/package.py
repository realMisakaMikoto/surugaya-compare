"""Validate and build deterministic extension and source ZIP archives."""
import hashlib
import json
import subprocess
import zipfile
import xml.etree.ElementTree as ET
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
EXT = ROOT / 'extension'
DIST = ROOT / 'dist'
DIST.mkdir(exist_ok=True)
manifest = json.loads((EXT / 'manifest.json').read_text(encoding='utf-8'))
assert manifest['manifest_version'] == 3
assert sorted(manifest['permissions']) == ['declarativeNetRequestWithHostAccess', 'offscreen', 'storage']
assert set(manifest['host_permissions']) == {'https://www.suruga-ya.jp/*','https://www.suruga-ya.com/*'}
for source in EXT.glob('*.js'):
    assert source.read_bytes().isascii(), 'Executable source must be ASCII: ' + source.name
    subprocess.run(['node','--check',str(source)],check=True,capture_output=True)
for size in [16,32,48,128]:
    with Image.open(EXT / 'icons' / ('icon' + str(size) + '.png')) as image:
        assert image.size == (size,size)
messages = json.loads((ROOT / 'resources/messages.json').read_text(encoding='utf-8'))
for locale, content in messages.items():
    assert content.keys() == messages['en'].keys()
    assert len(content['extensionName']) <= 45
    assert len(content['extensionDescription']) <= 132
    assert (EXT / 'locales' / (locale + '.json')).is_file()
    screenshot = ROOT / 'store' / locale / 'screenshot-1280x800.png'
    with Image.open(screenshot) as image:
        assert image.size == (1280,800), str(screenshot)

def archive(destination, files, base):
    with zipfile.ZipFile(destination,'w',zipfile.ZIP_DEFLATED,compresslevel=9) as output:
        for source in sorted(files):
            info = zipfile.ZipInfo(source.relative_to(base).as_posix(), (2026,12,1,0,0,0))
            info.compress_type = zipfile.ZIP_DEFLATED
            info.external_attr = 0o644 << 16
            output.writestr(info,source.read_bytes())
    return {'file':destination.name,'bytes':destination.stat().st_size,'sha256':hashlib.sha256(destination.read_bytes()).hexdigest()}

version = manifest['version']
extension_files = [p for p in EXT.rglob('*') if p.is_file()]
extension_zip = DIST / ('surugaya-compare-' + version + '.zip')
artifacts = [archive(extension_zip,extension_files,EXT)]
with zipfile.ZipFile(extension_zip) as built:
    assert 'manifest.json' in built.namelist()
    assert not any('node_modules' in name or 'profiles/' in name for name in built.namelist())
files = []
for directory in ['extension','resources','scripts','tests','store','.impeccable']:
    files.extend(p for p in (ROOT / directory).rglob('*') if p.is_file() and '__pycache__' not in p.parts)
for name in ['package.json','package-lock.json','.gitignore','README.md','PRODUCT.md','DESIGN.md','ACCEPTANCE.md']:
    files.append(ROOT / name)
for pattern in ['*-results.json','fixture-*.png','regression-*.png','request-headers.json','unit-results.xml','manual-acceptance.json']:
    files.extend((ROOT / 'output/playwright').glob(pattern))
artifacts.append(archive(DIST / ('surugaya-compare-source-' + version + '.zip'),files,ROOT))
report = {'version':version,'manifest':3,'extensionFileCount':len(extension_files),'permissions':manifest['permissions'],'locales':list(messages),'checks':{'javascriptSyntax':True,'executableAscii':True,'icons':True,'locales':True,'storeScreenshotSizes':True,'zipManifestAtRoot':True,'noDevelopmentDependenciesInExtension':True},'artifacts':artifacts}
browser_results=json.loads((ROOT/'output/playwright/browser-results.json').read_text(encoding='utf-8'))
live_results=json.loads((ROOT/'output/playwright/live-results.json').read_text(encoding='utf-8'))
unit_root=ET.parse(ROOT/'output/playwright/unit-results.xml').getroot()
report['verification']={'unitTests':{'tests':len(unit_root.findall('.//testcase')),'failures':len(unit_root.findall('.//failure'))+len(unit_root.findall('.//error'))},'browserTests':{'tests':len(browser_results['checks']),'passed':all(item['pass'] for item in browser_results['checks'])},'strictLive':{'passed':live_results.get('passed',False),'checksCompleted':len(live_results.get('checks',[]))}}
manual_path=ROOT/'output/playwright/manual-acceptance.json'
if manual_path.is_file():
    report['verification']['manualAcceptance']=json.loads(manual_path.read_text(encoding='utf-8'))
(DIST / 'VERIFY.json').write_text(json.dumps(report,indent=2) + '\n',encoding='utf-8')
(DIST / 'SHA256SUMS.txt').write_text(''.join(item['sha256']+'  '+item['file']+'\n' for item in artifacts),encoding='ascii')
print(json.dumps(report,indent=2))
