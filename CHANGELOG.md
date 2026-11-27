# Changelog

All notable changes to Spelaeum (`spel`).

## [Unreleased]

### changed
- deltas and blocks are packed: int8 floats, a power-of-two scale for each 64 a unit, about a quarter of the size (59 MB to 15 MB a delta on the first chain); unpacking is exact on every machine and checks run on what unpacks, so a block is still its trainers' deltas to the bit, and its loss in packing moved a job's loss by 0.0001; blocks and deltas of plain floats still read
- the first chain trains at lr 3e-4 from block 71 (was 1e-3): by block 59 a warm trainer's job cut the loss 0.010 at 1e-3 and 0.040 at 3e-4. Nothing checks the lr, so this is the trainer's default and moves no rule
- difficulty rule 2: up 5% when most of a round's jobs pass, down 30% when most fail, so it settles near nine in ten passing; the first chain switches at block 64, a new chain uses it from block 1
- the page names a block nothing passed in ("held") and folds a run of them; the strip's perplexity is the last 8 blocks' mean

### added
- a banner, the page training a job, and screenshots of the page in the README
- a preview card for links to the page (`og.png`), a home-screen icon, and the phone bar following the theme
- `spel serve --per-address N` (16): deltas one address may send a round, the address kept only as a hash
- a request has 10 seconds to send its headers and a round to finish; the trainer's curl gives up on a stalled download
- a job the GPU fails trains on the CPU in the same round, and the console shows the GPU's whole error

### fixed
- a tab left every block it fetched in the browser's storage, up to 8 whole ones a visit, and a later visit never read them again: a visit now clears what earlier ones left (blocks, another name's optimizer, other chains' folders), keeping the data, genesis and its own optimizer
- in a private window the data did not fit the browser's storage, its file was cut off without an error and the first start failed ("damaged") before a retry 30 s later: a short write now sends the file to memory at once
- the join panel's commands were cut off in their narrow boxes: they wrap
- a new trainer's first jobs made the loss worse and were refused (every newcomer on the first chain, three or four rounds each): with no optimizer it now fills one first, a job's worth of steps at lr 0, and a tab keeps its optimizer in the browser's storage, so a second visit is not cold again
- a link to any page but the root (`/train`, `/cave/`, a cut-off address) gave a browser a bare "not here": a browser now lands on the page, at the panel the address names
- GPU training in Chrome: a kernel given one buffer twice bound it to two writable bindings, which Chrome refuses; it is bound once now
- the page on a phone: the nav no longer drags the page, a tap no longer zooms, a #panel link opens the right panel
- links back to mithraeum.studio

## [v0.0.1] - 2026-11-20

The first cut: one open model, trained by many machines in rounds, the chain is the model. Builds against the hako engine v0.0.7.

### added
- **the chain**: block 0 a starting model, every block after it a weight delta, its parent's hash and the loss it cut, so replaying the chain rebuilds the model bit for bit. `spel init`, `train`, `seal`, `verify`, `status`, `prune`; difficulty set per kind of job; heads that link without their deltas, so a copy joins light
- **every loss checked in integers**: the engine's `iloss`, so a job scores the same to the bit on every machine and in a browser tab, and every check is an exact comparison
- **over a network**: `spel serve` hands out the chain as files, takes deltas and seals on a clock; `spel train --url --loop` trains round after round; `spel sync`; `spel relay` for a farm's own coordinator; `spel mirror` lays the chain out for any static host, Hugging Face among them, so trainers take the big files from there
- **trainer keys** (Ed25519, `spel key`): every delta and verdict signed; `spel credit` and grades, Corax to Pater
- **checks by trainers**: `spel serve --checks K --spot N` closes a round for checks, trainers check each other's deltas while they wait, the seal takes a loss from K verdicts that agree, and works out one in N anyway; a key whose verdict lies is barred
- **a trainer for the browser**: the same C in `web/spel.wasm`, a page that trains in a tab on its CPU or, where there is WebGPU, its GPU, its big files kept in the browser's cache
- the coordinator keeps `SPEL_KEEP_FREE` megabytes of its disk free (2048 unless set)
- `deploy/`: how spelaeum.mithraeum.studio runs
