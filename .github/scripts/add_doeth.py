"""Make sure every public page loads Doeth, Adjona's AI assistant.

Scheduled releases copy whole pages into the site, and those copies may not
include the script tag. This adds it before </body> on any page that lacks it.
Pages that aren't part of the public site are left alone. Safe to run any number of times.
"""
import fnmatch
import glob

TAG = '<script src="/doeth.js" defer></script>\n'

# Not part of the public site: email signatures, the personal contact card,
# a redirect, a sample report, archived legal text and page fragments.
SKIP = [
    'adjona-signature-*.html',
    'contact.html',
    'picker-test.html',
    'governance-snapshot-sample.html',
    'legal/archive/*',
    '*index-row.html',
]

added = []
for path in sorted(glob.glob('**/*.html', recursive=True)):
    path = path.replace('\\', '/')
    if path.startswith(('.github/', 'node_modules/')):
        continue
    if any(fnmatch.fnmatch(path, pattern) for pattern in SKIP):
        continue
    with open(path, encoding='utf-8') as f:
        html = f.read()
    if 'doeth.js' in html or html.count('</body>') != 1:
        continue
    with open(path, 'w', encoding='utf-8', newline='') as f:
        f.write(html.replace('</body>', TAG + '</body>'))
    added.append(path)

print(f'Doeth tag added to {len(added)} page(s)' + (': ' + ', '.join(added) if added else ''))
