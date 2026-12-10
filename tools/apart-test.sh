#!/bin/sh
# apart-test.sh: a deploy builds on the hako release engine.pin names, checked by sum, never
# on the engine checkout next door as it happens to be (12-09: an unpushed engine edit could
# ship in a deploy). Local make still builds against the checkout. Usage: sh tools/apart-test.sh
cd "$(dirname "$0")/.." || exit 1
fail=0
say() { echo "FAIL  $*"; fail=1; }
eng() { sh tools/engine.sh "$@"; }

line=$(grep '^v' engine.pin 2>/dev/null | head -1)
echo "$line" | grep -qE '^v[0-9]+\.[0-9]+\.[0-9]+ [0-9a-f]{64}$' || say "engine.pin names no release and sum: '$line'"
grep -n '\.\./hako' deploy/deploy.sh && say "deploy.sh still names the checkout next door (above)"
grep -q 'make wasm HAKO=' deploy/deploy.sh || say "deploy.sh builds spel.wasm against the checkout, not the engine it ships"

tmp=$(mktemp -d "${TMPDIR:-/tmp}/apart-test.XXXXXX") || exit 1
trap 'rm -rf "$tmp"' EXIT
# an engine with a v9.9.9 tag, then an edit that is not in it
r=$tmp/hako
mkdir -p "$r/src" "$r/include" "$r/cli"
echo 'int train;' > "$r/src/train.c"; echo '#pragma once' > "$r/include/mlf2.h"
echo 'int main(void){return 0;}' > "$r/cli/main.c"; printf 'all:\n' > "$r/Makefile"
git -C "$r" init -q && git -C "$r" add -A && git -C "$r" -c user.name=t -c user.email=t@example.invalid commit -qm t && git -C "$r" tag v9.9.9
want=$(eng sum "$r")
echo 'int train = 1;   /* unpushed */' > "$r/src/train.c"
echo 'int junk;' > "$r/src/train.o"
printf '# a comment that stays\nv9.9.9 %s\n' "$want" > "$tmp/pin"

# the tag is taken, not the working tree
if HAKO=$r ENGINE_PIN=$tmp/pin eng fetch "$tmp/a" >/dev/null 2>"$tmp/log"; then
	grep -q unpushed "$tmp/a/src/train.c" && say "the fetch took the checkout's unpushed edit"
	[ "$(eng sum "$tmp/a")" = "$want" ] || say "the fetched engine is not the tag's"
else say "the pinned tag was not fetched: $(cat "$tmp/log")"; fi
# objects built in it since do not change its sum
echo x > "$tmp/a/src/nn.o"; [ "$(eng sum "$tmp/a" 2>/dev/null)" = "$want" ] || say "a built object changed the sum"

# any other sum is refused, and nothing is left to build from
printf 'v9.9.9 %064d\n' 0 > "$tmp/bad"
HAKO=$r ENGINE_PIN=$tmp/bad eng fetch "$tmp/b" >/dev/null 2>&1 && say "an engine that is not the pinned one was fetched"
[ -e "$tmp/b" ] && say "a refused fetch left an engine behind"

# without the tag next door, from the release tarball, checked the same way
mkdir -p "$tmp/t/hako-9.9.9" && git -C "$r" archive v9.9.9 | tar -x -C "$tmp/t/hako-9.9.9"
(cd "$tmp/t" && tar -czf ../good.tgz hako-9.9.9)
echo 'int train = 2;' > "$tmp/t/hako-9.9.9/src/train.c"; (cd "$tmp/t" && tar -czf ../evil.tgz hako-9.9.9)
HAKO=$tmp/none ENGINE_URL=file://$tmp/good.tgz ENGINE_PIN=$tmp/pin eng fetch "$tmp/c" >/dev/null 2>"$tmp/log" || say "the release tarball was not fetched: $(cat "$tmp/log")"
HAKO=$tmp/none ENGINE_URL=file://$tmp/evil.tgz ENGINE_PIN=$tmp/pin eng fetch "$tmp/d" >/dev/null 2>&1 && say "a tarball that is not the pinned engine was fetched"

# make pin takes the tag, not the working tree, and keeps the comments
printf '# a comment that stays\nv0.0.0 %064d\n' 0 > "$tmp/moved"
HAKO=$r ENGINE_PIN=$tmp/moved eng pin v9.9.9 >/dev/null || say "make pin refused a tagged release"
cmp -s "$tmp/pin" "$tmp/moved" || say "make pin wrote $(cat "$tmp/moved")"
HAKO=$r ENGINE_PIN=$tmp/moved eng pin v9.9.8 >/dev/null 2>&1 && say "make pin took a tag the engine does not have"

# a build against another engine starts over, a build against the same one does not
mkdir -p "$tmp/m"; cp engine.pin "$tmp/m/"
touch "$tmp/m/spel"; make -s -C "$tmp/m" -f "$PWD/Makefile" -n pin HAKO=one >/dev/null 2>&1
touch "$tmp/m/spel"; make -s -C "$tmp/m" -f "$PWD/Makefile" -n pin HAKO=one >/dev/null 2>&1
[ -f "$tmp/m/spel" ] || say "a build against the same engine threw spel away"
make -s -C "$tmp/m" -f "$PWD/Makefile" -n pin HAKO=two >/dev/null 2>&1
[ -f "$tmp/m/spel" ] && say "a build against another engine kept spel from the last one"

# the sum is the tag's, when the checkout next door has the tag
tag=${line%% *}
if [ -n "$tag" ] && git -C ../hako rev-parse -q --verify "refs/tags/$tag" >/dev/null 2>&1; then
	cp engine.pin "$tmp/real"
	HAKO=../hako ENGINE_PIN=$tmp/real eng pin "$tag" >/dev/null && cmp -s engine.pin "$tmp/real" || say "engine.pin's sum is not hako $tag's ($(tail -1 "$tmp/real"))"
fi

[ $fail = 0 ] || exit 1
echo "apart: deploys build on hako $tag, checked by sum; the checkout next door is for local work"
