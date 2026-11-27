#!/bin/sh
# after.sh DIR HEIGHT: spel serve runs this once a block is sealed (--after), one at a time.
# Lays the chain out for the mirror (spel mirror), uploads what is new to the Hugging Face
# dataset, then says how far the mirror has got (DIR/mirrored), so trainers take the big
# files from there. Uploaded blocks are left as empty files here (spel mirror only asks
# whether one exists), and the chain's own old blocks are pruned: Hugging Face keeps them whole.
set -eu
dir=$1 height=$2
repo=${SPEL_MIRROR_REPO:-mithraeum/spelaeum}
out=${SPEL_MIRROR_OUT:-/var/lib/spelaeum/mirror}   # these three are only moved by tests/test_after.sh
hf=${SPEL_HF:-/var/lib/spelaeum/venv/bin/hf}
spel=${SPEL_BIN:-/usr/local/bin/spel}
list=$(mktemp) sent=$(mktemp)
trap 'rm -f "$list" "$sent"' EXIT
# spel mirror takes whatever is in $out as mirrored already, so a path that did not get up
# must not stay there: on a failed upload every path of this run not sent yet is taken
# back, the mirror's height is left where it was, and the next block's run sends them again
up() {
	if "$hf" upload "$repo" "$out/$1" "$1" --repo-type dataset --commit-message "$2" --format quiet </dev/null >/dev/null; then
		echo "$1" >> "$sent"
		return 0
	fi
	while read -r p; do
		if [ -n "$p" ] && ! grep -qxF "$p" "$sent"; then rm -f "$out/$p"; fi
	done < "$list"
	echo "after: $1 did not reach $repo; the next block's run sends it again" >&2
	exit 1
}
"$spel" mirror "$dir" "$out" --every 8 > "$list"
while read -r path; do
	[ -n "$path" ] || continue
	case "$path" in tip|tip.mlf2) continue ;; esac   # the snapshot goes last, model before the tip that names it
	up "$path" "block $height: $path"
	case "$path" in blocks/*) : > "$out/$path" ;; esac
done < "$list"
if grep -qx tip "$list"; then
	up tip.mlf2 "block $height: snapshot"
	up tip "block $height: snapshot tip"
fi
echo "$height" > "$dir/mirrored.part" && mv "$dir/mirrored.part" "$dir/mirrored"
"$spel" prune "$dir" --keep 64 >/dev/null

# the progress page, in the dataset's progress/: the loss block by block (progress.csv, with the
# date each block went up; chart.svg and chart-night.svg drawn from it) and what the model writes
# now (samples.md: the same words continued the same way after every block, newest first, the
# starting model last), sent as one commit. Not the mirror's business: a run where it fails says
# so and goes on, and the next block's run sends it all again
prog=${SPEL_PROGRESS_OUT:-/var/lib/spelaeum/progress}
hakm=${SPEL_HAKM:-/usr/local/lib/spelaeum/hakm}
prompt=${SPEL_PROMPT:-The old man walked to the}
say() {   # MODEL LABEL: one sample, one line, no markup of its own
	t=$("$hakm" "$1" --raw -n 48 -t 0.7 -s 1 --ctx 256 "$prompt" 2>/dev/null | tr '\n\r\t' '   ' | sed 's/&/\&amp;/g; s/</\&lt;/g; s/>/\&gt;/g; s/  */ /g') || return 1
	[ -n "$t" ] || return 1
	printf '## %s\n\n> %s\n\n' "$2" "$t"
}
progress() {
	mkdir -p "$prog/out" || return 1
	now=$(date -u +%Y-%m-%dT%H:%MZ)
	"$spel" progress "$dir" > "$prog/rows" || return 1
	awk -F, -v h="$height" -v now="$now" -v old="$prog/out/progress.csv" '
		BEGIN { while ((getline l < old) > 0) { split(l, a, ","); if (a[1] != "height") d[a[1]] = a[2] } }
		FNR == 1 { print "height,date," substr($0, 8); next }
		{ x = ($1 in d) ? d[$1] : ($1 == h ? now : ""); print $1 "," x "," substr($0, length($1) + 2) }' "$prog/rows" > "$prog/csv.part" || return 1
	mv "$prog/csv.part" "$prog/out/progress.csv"
	"$spel" progress "$dir" --svg > "$prog/out/chart.svg" && "$spel" progress "$dir" --svg-night > "$prog/out/chart-night.svg" || return 1
	if [ -x "$hakm" ] && ! grep -q "^## block $height " "$prog/entries" 2>/dev/null; then
		[ -s "$prog/entries" ] || say "$dir/genesis.mlf2" "block 0 · the starting model" > "$prog/entries" || : > "$prog/entries"
		if say "$dir/tip.mlf2" "block $height · $now" > "$prog/entry"; then
			cat "$prog/entry" "$prog/entries" > "$prog/entries.part" && mv "$prog/entries.part" "$prog/entries"
		fi
		{ printf '# What the model writes\n\nAfter every block the model continues the same words the same way (48 tokens, temperature 0.7, seed 1), so what changes is the training. Newest first.\n\nThe words: "%s"\n\n' "$prompt"; cat "$prog/entries"; } > "$prog/out/samples.md"
	fi
	"$hf" upload "$repo" "$prog/out" progress --repo-type dataset --commit-message "block $height: progress" --format quiet </dev/null >/dev/null
}
progress || echo "after: the progress page did not update at block $height; the next block's run sends it" >&2
