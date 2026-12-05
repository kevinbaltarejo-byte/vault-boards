import sys
import zipfile
from pathlib import Path

staging, zip_path, plugin_id = sys.argv[1:]
root = Path(staging)
destination = Path(zip_path)
with zipfile.ZipFile(destination, 'w', compression=zipfile.ZIP_DEFLATED) as archive:
    for file in sorted(root.iterdir()):
        if not file.is_file():
            raise SystemExit(f'unexpected entry in plugin folder: {file.name}')
        archive.write(file, f'{plugin_id}/{file.name}')

with zipfile.ZipFile(destination) as archive:
    names = set(archive.namelist())
required = {f'{plugin_id}/main.js', f'{plugin_id}/manifest.json', f'{plugin_id}/styles.css'}
missing = required.difference(names)
extra = names.difference(required)
if missing or extra:
    raise SystemExit(f'zip entries {sorted(names)} do not match {sorted(required)}')
print('\n'.join(sorted(names)))
