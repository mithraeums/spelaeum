#!/bin/sh
# test_page.sh — the page as the box serves it: every file the page, its worker and its
# manifest ask for is in web/, sent by deploy.sh, installed on the box and let through by
# Caddy (a path Caddy does not list goes to the coordinator and comes back 404), and the
# manifest holds what a phone or a desktop browser needs to put it on a home screen: a
# name, a start, standalone, and PNG icons of 192 and 512 whose files are those sizes.
# Run by make test; needs python3.
set -e
cd "$(dirname "$0")/.."
command -v python3 >/dev/null || { echo "test_page: no python3, skipped"; exit 0; }
# deploy.sh runs its box half as one single-quoted script: a stray quote in it ends the script
for f in deploy/deploy.sh deploy/after.sh; do
	if sh -n "$f" 2>/dev/null; then echo "  ok   $f parses"; else echo "  FAIL $f parses"; sh -n "$f"; exit 1; fi
done
python3 - <<'EOF'
import json, os, re, struct, sys
fails = 0
def ck(what, ok):
	global fails
	print(("  ok   " if ok else "  FAIL ") + what)
	if not ok: fails += 1
web = 'web'
page = open(f'{web}/index.html').read()
deploy = open('deploy/deploy.sh').read()
caddy = open('deploy/spelaeum.caddy').read()

# what is asked for: the page's own links, its worker, the worker's imports, the wasm, the manifest's icons
asked = set()
for m in re.finditer(r'''(?:href|src)="([^"#:?]+)"''', page): asked.add(m.group(1))
asked |= set(re.findall(r'''new Worker\('([^']+)\'''', page))
for js in ('worker.js', 'trainer.js', 'wasi.js'):
	src = open(f'{web}/{js}').read()
	asked |= {m.lstrip('./') for m in re.findall(r'''from\s+'(\./[^']+)\'''', src)}
	asked |= {m.lstrip('./') for m in re.findall(r'''new URL\('(\./[^']+)'\s*,\s*import\.meta\.url\)''', src)}
	asked |= set(re.findall(r'''['"]([\w-]+\.wasm)['"]''', src))
man = None
try: man = json.load(open(f'{web}/manifest.json'))
except Exception as e: ck(f'manifest.json reads as JSON ({e})', False)
if man: asked |= {i['src'] for i in man.get('icons', [])}
asked.discard('index.html')

sent = set(re.findall(r'"\$here/web/([^"]+)"', deploy)) - {'index.html'}
# the box installs the stage's page/ whole, and page/ holds what deploy.sh sends (v0.0.4)
inst = sent if re.search(r'sudo install -m 644 page/\* /var/www/spelaeum/', deploy) else set()
let = {p.lstrip('/') for p in re.search(r'@page path (.*)', caddy).group(1).split()} - {'', 'index.html'}
# spel.wasm is built (make wasm, which deploy.sh runs), and a build against another engine
# throws it away: the Makefile building it counts as having it
built = set(re.findall(r'^web/([\w.-]+):', open('Makefile').read(), re.M))
for f in sorted(asked):
	ck(f'{f}: in web/, sent, installed, let through', (os.path.isfile(f'{web}/{f}') or f in built) and f in sent and f in inst and f in let)
ck('deploy.sh sends what it installs, and Caddy lets through the same', sent == inst == let)
page_block = re.search(r'handle @page \{(.*?)\n\t\}', caddy, re.S)
ck('the page is sent cross-origin isolated, which a shared memory (spel-mt.wasm) needs',
   bool(page_block) and 'Cross-Origin-Opener-Policy "same-origin"' in page_block.group(1) and 'Cross-Origin-Embedder-Policy "require-corp"' in page_block.group(1))

ck('the page links its manifest', 'rel="manifest" href="manifest.json"' in page)
if man:
	ck('the manifest names it, starts at /, and opens standalone',
	   man.get('name') and man.get('short_name') and man.get('start_url') == '/' and man.get('display') == 'standalone')
	pngs = {i['sizes']: i['src'] for i in man.get('icons', []) if i.get('type') == 'image/png'}
	for n in (192, 512):
		f = pngs.get(f'{n}x{n}')
		dims = None
		if f and os.path.isfile(f'{web}/{f}'):
			b = open(f'{web}/{f}', 'rb').read(24)
			if b[:8] == b'\x89PNG\r\n\x1a\n': dims = struct.unpack('>II', b[16:24])
		ck(f'a {n} icon whose file is {n}x{n}', dims == (n, n))
# the grade from the start, not only after the tab's next round: the credit is kept with its key and read on load
ck('the page keeps its last credit and reads it back on load',
   re.search(r"store\('spel-credit',\[seed\(\)", page) is not None and re.search(r"store\('spel-credit'\)\|\|''\)\.split", page) is not None)
# the board counts the whole chain: the box's own tally over every block, not only the 64 it lists
ck('the board reads the box\'s count over the whole chain', re.search(r"if\(st\.board\)st\.board\.forEach", page) is not None)
print(f'test_page: {"all ok" if not fails else f"{fails} failed"}')
sys.exit(1 if fails else 0)
EOF
