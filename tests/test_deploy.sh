#!/bin/sh
# test_deploy.sh: what deploy.sh sends builds the way the box builds it and still holds every
# page file the box installs. 12-10: the box ran `make spel` in a stage with no build stamp,
# make took that for an engine switch and removed web/spel.wasm, and the deploy stopped
# halfway with the new spel installed and the old one still running.
set -eu
here=$(cd "$(dirname "$0")/.." && pwd)
d=$(mktemp -d)
srv= xa=
trap '[ -z "$srv" ] || kill $srv 2>/dev/null; [ -z "$xa" ] || xattr -d com.example.spelaeum "$here/web/manifest.json" 2>/dev/null; rm -rf "$d"' EXIT
# a page file with an extended attribute, as macOS gives files (com.apple.provenance), for the stage only
if command -v xattr >/dev/null; then xattr -w com.example.spelaeum test "$here/web/manifest.json" && xa=1; fi
sh "$here/deploy/deploy.sh" stage "$d/s" >/dev/null
[ -z "$xa" ] || { xattr -d com.example.spelaeum "$here/web/manifest.json"; xa=; }
[ -s "$d/s.tgz" ] || { echo "test_deploy: the stage wrote no s.tgz, what a deploy sends"; exit 1; }
gzip -dc "$d/s.tgz" | tar -tf - | grep -q 'page/manifest\.json$' || { echo "test_deploy: s.tgz lacks page/manifest.json"; exit 1; }
(cd "$d/s" && make spel HAKO=hako >/dev/null)    # the box's build, as deploy.sh runs it
[ -x "$d/s/spel" ] || { echo "test_deploy: the stage built no spel"; exit 1; }
for f in index.html worker.js trainer.js wasi.js thread.js gpu.js spel.wasm spel-mt.wasm manifest.json; do
	[ -s "$d/s/page/$f" ] || { echo "test_deploy: page/$f is gone after the box's build"; exit 1; }
done
command -v python3 >/dev/null || { echo "test_deploy: the stage builds and keeps the page (no python3: what it sends and the wait are not tested)"; exit 0; }
# 12-27: the box's tar warned about the extended attributes of each file a deploy sent
# (LIBARCHIVE.xattr headers), and the chain sent 11-20 left ._ files in the box's copy
python3 - "$d/s.tgz" <<'EOF' || { echo "test_deploy: what a deploy sends carries macOS's metadata"; exit 1; }
import sys, tarfile
bad = [m.name for m in tarfile.open(sys.argv[1]) if m.name.rsplit('/', 1)[-1].startswith('._')
	or any(k.startswith(('LIBARCHIVE.xattr.', 'SCHILY.xattr.')) for k in m.pax_headers)]
if bad: print('  ' + ' '.join(bad[:5])); sys.exit(1)
EOF
# 12-27: the coordinator's first start wrote the data's index and answered 4 s after the restart;
# the deploy's one look, at 2 s, read 502 and called it failed. A stand-in that comes up 4 s late
# is waited for, and one that never comes is given up on
port=$((20000 + $$ % 20000))
mkdir -p "$d/w" && echo 171 > "$d/w/tip"
(sleep 4; exec python3 -m http.server "$port" --bind 127.0.0.1 --directory "$d/w" >/dev/null 2>&1) & srv=$!
WAIT=30 sh "$here/deploy/deploy.sh" wait "http://127.0.0.1:$port" >/dev/null || { echo "test_deploy: the deploy's end gave up on a coordinator 4 s late"; exit 1; }
kill $srv 2>/dev/null; wait $srv 2>/dev/null || true; srv=
if WAIT=2 sh "$here/deploy/deploy.sh" wait "http://127.0.0.1:$port" >/dev/null; then echo "test_deploy: the deploy's end called a coordinator that is not there live"; exit 1; fi
echo "test_deploy: the stage builds and keeps the page, sends no macOS metadata, and the end waits for the coordinator"
