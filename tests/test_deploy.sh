#!/bin/sh
# test_deploy.sh: what deploy.sh sends builds the way the box builds it and still holds every
# page file the box installs. 12-10: the box ran `make spel` in a stage with no build stamp,
# make took that for an engine switch and removed web/spel.wasm, and the deploy stopped
# halfway with the new spel installed and the old one still running.
set -eu
here=$(cd "$(dirname "$0")/.." && pwd)
d=$(mktemp -d)
trap 'rm -rf "$d"' EXIT
sh "$here/deploy/deploy.sh" stage "$d/s" >/dev/null
(cd "$d/s" && make spel HAKO=hako >/dev/null)    # the box's build, as deploy.sh runs it
[ -x "$d/s/spel" ] || { echo "test_deploy: the stage built no spel"; exit 1; }
for f in index.html worker.js trainer.js wasi.js thread.js gpu.js spel.wasm spel-mt.wasm manifest.json; do
	[ -s "$d/s/page/$f" ] || { echo "test_deploy: page/$f is gone after the box's build"; exit 1; }
done
echo "test_deploy: the stage builds and keeps the page"
