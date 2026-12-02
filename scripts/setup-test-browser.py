"""Download a pinned official Chrome for Testing matching the reported Chrome 155."""
from pathlib import Path
import urllib.request
import zipfile

root = Path(__file__).resolve().parents[1] / 'output/runtime'
root.mkdir(parents=True,exist_ok=True)
target = root / 'chrome-win64/chrome.exe'
if target.exists():
    print('Chrome for Testing is already available.',flush=True)
else:
    url = 'https://storage.googleapis.com/chrome-for-testing-public/155.0.8059.84/win64/chrome-win64.zip'
    archive = root / 'chrome-155.zip'
    print('Downloading official Chrome for Testing 155.0.8059.84.',flush=True)
    urllib.request.urlretrieve(url,archive)
    with zipfile.ZipFile(archive) as bundle:
        for name in bundle.namelist():
            resolved = (root / name).resolve()
            assert resolved.is_relative_to(root.resolve()), 'Unsafe archive path'
        bundle.extractall(root)
    assert target.is_file()
    print('Chrome for Testing ready: '+str(target),flush=True)
