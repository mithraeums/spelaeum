#!/bin/sh
# engine.sh: the hako engine release spel is deployed on, taken by name and checked by sum,
# never the checkout next door as it happens to be (an unpushed engine edit shipped that way).
# engine.pin names a tag and the sum of its engine files: each .c and .h under src/, include/
# and cli/, and the Makefile, as "sha256  path" lines in byte order, and the sha256 of that list.
#   sh tools/engine.sh sum DIR      the sum of the engine files in DIR
#   sh tools/engine.sh fetch DIR    engine.pin's release into DIR, checked by sum: from the checkout
#                                   next door when it has the tag, else from GitHub
#   sh tools/engine.sh pin TAG      point engine.pin at TAG, which the checkout next door must have
# HAKO=path names the checkout (default ../hako). ENGINE_URL=url (the tarball) and ENGINE_PIN=file
# (for engine.pin) are for tests.
set -eu
cd "$(dirname "$0")/.."
HAKO=${HAKO:-../hako}
PIN=${ENGINE_PIN:-engine.pin}
sha() { if command -v sha256sum >/dev/null 2>&1; then sha256sum; else shasum -a 256; fi | cut -c1-64; }
files() { (cd "$1" && { find src include cli -type f \( -name '*.c' -o -name '*.h' \) 2>/dev/null; [ -f Makefile ] && echo Makefile; } | LC_ALL=C sort); }
sum() {
	[ -f "$1/src/train.c" ] || { echo "engine.sh: no engine at $1" >&2; return 1; }
	files "$1" | while read -r f; do printf '%s  %s\n' "$(sha < "$1/$f")" "$f"; done | sha
}
# the tag's engine files into an empty dir: git archive when the checkout has the tag, else the tarball
take() {
	if git -C "$HAKO" rev-parse -q --verify "refs/tags/$1" >/dev/null 2>&1; then
		git -C "$HAKO" archive "$1" src include cli Makefile | tar -x -C "$2"
	else
		url=${ENGINE_URL:-https://github.com/mithraeums/hako/archive/refs/tags/$1.tar.gz}
		curl -fsSL "$url" | tar -xz -C "$2" --strip-components=1
	fi
}
line() { grep '^v' "$PIN" 2>/dev/null | head -1; }

case "${1:-}" in
sum) [ $# = 2 ] || { echo "usage: engine.sh sum DIR" >&2; exit 2; }; sum "$2" ;;
fetch)
	[ $# = 2 ] || { echo "usage: engine.sh fetch DIR" >&2; exit 2; }
	pin=$(line); tag=${pin%% *}; want=${pin#* }
	echo "$pin" | grep -qE '^v[0-9]+\.[0-9]+\.[0-9]+ [0-9a-f]{64}$' || { echo "$PIN names no release and sum: '$pin'" >&2; exit 1; }
	# taken before, and built in since: kept, objects and all (the sum was checked when it came)
	[ "$(cat "$2/.pin" 2>/dev/null)" = "$pin" ] && { echo "$2"; exit 0; }
	rm -rf "$2"; mkdir -p "$2"
	take "$tag" "$2" || { rm -rf "$2"; echo "engine.sh: could not take hako $tag" >&2; exit 1; }
	got=$(sum "$2") || got=none
	[ "$got" = "$want" ] || { rm -rf "$2"; echo "engine.sh: hako $tag is not the pinned engine (sum $got)" >&2; exit 1; }
	echo "$pin" > "$2/.pin"
	echo "$2" ;;
pin)
	[ $# = 2 ] || { echo "usage: engine.sh pin vX.Y.Z" >&2; exit 2; }
	git -C "$HAKO" rev-parse -q --verify "refs/tags/$2" >/dev/null 2>&1 || { echo "no $2 in $HAKO: tag the engine first" >&2; exit 1; }
	tmp=$(mktemp -d "${TMPDIR:-/tmp}/engine-pin.XXXXXX"); trap 'rm -rf "$tmp"' EXIT
	take "$2" "$tmp"
	s=$(sum "$tmp")
	{ grep '^#' "$PIN" 2>/dev/null; echo "$2 $s"; } > "$PIN.new" && mv "$PIN.new" "$PIN"
	echo "engine.pin: $2 $s" ;;
*) echo "usage: engine.sh sum DIR | fetch DIR | pin vX.Y.Z" >&2; exit 2 ;;
esac
