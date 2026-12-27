# Changelog

All notable changes to Spelaeum (`spel`).

## [v0.0.5] - 2026-12-27

### fixed
- **a tab that comes back mid-round goes on with the next job**: after a reload, a phone or an iPad taking the page's memory back, or with a second tab on the same key, a tab trained job 1 again, had it refused ("already has a delta on that shard") and sat out the round, though three more jobs would fit. the page now keeps what its key has in the round (`spel-round` in the browser's storage: the jobs in, the last one's time, and a job a tab has under way, renewed each step), hands it to the trainer as it starts and between tabs as it changes, and the trainer passes over those jobs. a refusal for a job that is in counts as in, and the round goes on. in WebKit on a local chain, a tab reloaded after its first job finished the one under way and went on to the next, and two tabs of one browser split a round's four jobs between them, none refused
- `make test-web`: a tab that comes back with no record finds its first job in and goes on, and with one passes over the jobs in and a job another tab has under way. it fails on the trainer before it
- **a delta the coordinator gives no answer to goes again until the round closes**: a 502 from the box's proxy while a deploy restarted `spel serve`, or no answer at all, was taken for a refusal: the page threw the job away and sat out the round, and `spel train --url` gave up the same way. both now send it again every 10 s (`SPEL_RESEND` sets it in the terminal, and the README says so) until an answer comes or the round closes. a refusal, and the coordinator's own 503 for a round that cannot take it (full, closed, its disk), stay final; busy is worth another try. in the terminal, through a proxy that failed the first send, the delta went again and was taken
- `spel train --url` counts a job that is in already as in and goes on with the next, as the page does: started again in the same round, it trained job 1 again and stopped there
- `test_net` sends to a stand-in coordinator: a 502, then busy, then taken; a full round, sent once; a job in already; nobody there, until the round closes. `make test-web` fails the page's first two sends, and the delta goes again and is taken; it fails on the trainer before it, and test_net needs `net_send`, which the code before it lacks
- `test_net` leaves nothing in `build/`: the chains of its per-address and rule 3 parts stayed, four folders a run, 230 of them (229 MB, in iCloud) by 12-25. it checks so at its end, and fails on the test before it
- **a deploy's end waits for the coordinator**: its one look, 2 s after the restart, read 502 on 12-27 and called the deploy failed, where the coordinator, writing the data's index on its first start, answered at 4 s. it asks once a second for up to a minute (`WAIT`), and `./deploy.sh wait [URL]` does the same by hand. `make test-deploy` waits for a stand-in 4 s late and gives up on one that never comes; it fails on the one look
- what a deploy sends carries none of macOS's metadata: its tar sent each file's extended attributes, which the box's tar warned about fifteen times a deploy, and `._` files for folders, and the chain sent 11-20 left three in the box's copy. `./deploy.sh stage DIR` also writes `DIR.tgz`, the bytes a deploy sends, and `make test-deploy` reads it for both; it fails on the tar before

### changed
- a tab's first visit fetches 64 MB, not 539: the model, the data's index (`ids.idx`, 0.8 MB on the first chain) and then only the stripes its job reads, about 280 of 16 KB, by byte range from the mirror or else the coordinator, each checked against the index as it is read. measured on the first chain's own model and data against a local `spel serve`. a tab that joins past block 0 fetches no genesis either, and one whose earlier visit kept `ids.bin` goes on using it
- a job and a check in a tab run on every core where the page is cross-origin isolated: `web/spel-mt.wasm` is the same C built with threads (wasm32-wasip1-threads), over a shared memory, its threads in workers (`web/thread.js`) started before the run. a cold job on the first chain's model took 164 s on four threads in node on this Mac, from 547 on one, in the same 654 MB. where threads cannot start (no workers in a worker, no room for the shared memory) the tab says why and keeps to one thread
- the box sends the page cross-origin isolated (`Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Embedder-Policy: require-corp`), which a shared memory needs. what the page fetches from the mirror comes by CORS, which that allows
- `engine.pin` names engine v0.0.18, whose threads in a wasm build ask the clock every 32768th turn of a wait, not every 64th. each ask is a call out to the page, and WebKit keeps what it leaves until the thread ends: on v0.0.13 a Safari tab on four threads went from 0.64 GB to 3.1 over a job on the first chain's model, and now holds 0.64 GB from start to end, as fast as before. the deltas are the same byte for byte

### added
- `ids.idx`: the data's head and a sha256 for each stripe, which hash to `chain.cfg`'s data. `spel init` writes it, and `spel serve`, `relay` and `mirror` make it for a chain from before it, kept only when it hashes to the chain's data. `spel mirror` lays it out and `deploy/after.sh` uploads it with the next block
- `spel serve` answers byte ranges on every file it serves (206, and 416 past the end)
- in a copy that holds stripes, `spel train` and `spel check` name the ones they lack on stdout (`need K ...`) and exit 3 before any work; the page fetches them and runs again. a replay from genesis still wants `ids.bin` whole and says so
- `make test-web` trains a job on four threads twice (the same delta each time, and one thread's but for a rounding: the engine adds up a norm weight's gradient a thread's rows at a time), checks a round on four threads (the native seal's loss to the bit), and starts a tab with no room for the shared memory. the page test checks the box's headers
- `make test-web` counts the clock reads of a job on four threads, and fails on engine v0.0.13: 215,773 reads, 255 to 3,092 in five runs now
- `make test-web` counts a late tab's bytes up to its first job, and checks a mirror that ignores ranges and a coordinator with no index. it fails on v0.0.4, which took the data and genesis whole (118 of 118 KB of the data, 730 KB in all; now 30 and 490)

## [v0.0.4] - 2026-12-20

### fixed
- a deploy stopped halfway on the box: v0.0.3's build stamp found none in the fresh stage, took that for a switch of engine and removed `web/spel.wasm` before the install, so the new `spel` was installed and the old one kept running. the stage now carries the page as `page/`, out of the Makefile's reach, and the box installs `page/*` (the page test holds that to what Caddy lets through)
- the box made the Hugging Face venv over again each deploy: it looked for `hf` without sudo in a folder only the service user reads

### added
- `./deploy.sh stage DIR` writes what a deploy sends into DIR, with no ssh, and `make test-deploy` builds it the way the box does and checks every page file is still there. it fails on v0.0.3's layout

## [v0.0.3] - 2026-12-10

### changed
- a deploy builds on the hako engine release `engine.pin` names, checked by sum, never on the engine checkout next door as it happens to be: an engine edit not yet pushed could ship in a deploy that way (the coordinator ran an untagged engine from 11-30). `tools/engine.sh` takes the tag from the checkout when it has it (git archive, so the checkout's own edits stay out) or from GitHub's tarball, and refuses any engine whose sum is not the pinned one, leaving nothing behind to build from. `deploy.sh` builds `spel.wasm` on it too; `HAKO=path ./deploy.sh` still deploys another engine, and says so. Local `make` still builds against the checkout, for work on both at once

### added
- `make pinned` takes the pinned engine into `build/`, `make test HAKO=build/hako-vX.Y.Z` runs the gates on it, and `make pin TAG=vX.Y.Z` moves `engine.pin` to a tagged engine release. a build against another `HAKO` than the last starts over: a release taken by git archive dates its files at the commit, older than what was built from the checkout, so make would have kept the old binary. the page test counts `spel.wasm` as there when the Makefile builds it, since such a switch throws it away
- `make apart-test`: the tag is taken and the checkout's unpushed edit is not, another sum is refused from the checkout or the tarball, `make pin` takes only a tag, a switch of engine rebuilds, and `deploy.sh` names no checkout. it fails on v0.0.2

## [v0.0.2] - 2026-12-06

### changed
- rule 3, the round judged as one (the first chain from block 136, every new chain from block 1 via `spel init --rule 3`, the default): the block is the mean of the round's deltas, a delta goes in when the mean without it is worse, and the block merges when its gain clears the difficulty and is at least twice its standard error across the check windows, from each window's integer loss. Under rule 2 one short job was too small to judge alone: by block 104 the first chain's loss had stopped falling though more jobs merged than ever, each of four 30-step jobs on block 132 made the loss worse on 512 windows while the 32-window check passed one, and their mean made it better by 0.0046 (t 2.9). A delta that trained nothing, or only noise, adds nothing and earns nothing (with the difficulty fallen to 0 such a delta passed). The seal measures the mean and the mean without each delta, one pass over the windows a delta as before, and keeps its memory where it was (the mean in place of the sum, each delta read and dropped in turn: 280 MB on the first chain); a rule 3 round is never closed for trainers' checks, and verify --full re-runs the gain test
- the first chain trains at lr 1e-4 from block 125 (was 3e-4): blocks 117 to 120 refused all 16 of one trainer's jobs, each a loss 0.003 to 0.022 worse; the same job passed at 1e-4, and four at 1e-4 merged in block 121. Nothing checks the lr, so this moves no rule
- deltas and blocks are packed: int8 floats, a power-of-two scale for each 64 a unit, about a quarter of the size (59 MB to 15 MB a delta on the first chain); unpacking is exact on every machine and checks run on what unpacks, so a block is still its trainers' deltas to the bit, and its loss in packing moved a job's loss by 0.0001; blocks and deltas of plain floats still read
- the first chain trains at lr 3e-4 from block 71 (was 1e-3): by block 59 a warm trainer's job cut the loss 0.010 at 1e-3 and 0.040 at 3e-4. Nothing checks the lr, so this is the trainer's default and moves no rule
- difficulty rule 2: up 5% when most of a round's jobs pass, down 30% when most fail, so it settles near nine in ten passing; the first chain switches at block 64, a new chain uses it from block 1
- the page names a block nothing passed in ("held") and folds a run of them; the strip's perplexity is the last 8 blocks' mean

### added
- the board counts every block since the first: the coordinator's status.json carries a tally of every key's passed, merged and refused jobs over the whole chain (read from the heads, the same count as spel credit), and the page's board shows it; it counted only the 64 blocks it lists, so the work of the first weeks had dropped off
- several jobs a round: a key may send up to four jobs on one block, job j on a shard from the parent, its key and j (job 0's is the shard a key always had, so every block before holds); a job whose shard repeats an earlier job's is skipped, a second delta on one shard is set aside, and each passed job counts toward its key's credit. The page and `spel train --url` train job after job while one more fits before the round closes (the last one's time and a quarter, and half a minute to send); `--jobs N` caps it, `--job N` trains one by hand. The iPad that trained 13 hours overnight trained about 2.5 minutes of every 18
- the grade shows from the moment the page opens: the tab keeps its key's last credit and the worker counts it again after each round (it read none yet until the first round after a reload)
- the chain panel shows what the model writes: the newest block's text beside the starting model's, from the progress page's samples.md
- a page that went down while training says where it was when it picks up again
- a progress page on Hugging Face, redrawn by the coordinator after every block (deploy/after.sh, in the dataset's progress/): progress.csv (every block's loss, perplexity, trainers, passed, merged, difficulty and the date it went up), chart.svg and chart-night.svg, and samples.md (the hako engine continues the same words the same way after each block, the starting model last); one commit a block, and a failed one leaves the mirror alone. The README and mithraeum.studio show the chart
- spel progress DIR [--svg | --svg-night]: that CSV, or the chart, from the blocks' heads
- the chain panel draws the loss block by block, every block from the progress page (the coordinator's last 64 until it has one)
- a tab that was training when its page went down picks up again on its own (the console too if it was open), at most 3 times in 10 minutes
- a banner, the page training a job, and screenshots of the page in the README
- the page installs to a home screen (a manifest, 192 and 512 icons): it opens on its own like an app and trains while it is open; on start it asks the browser to keep its 540 MB copy instead of clearing it when space runs low
- a preview card for links to the page (`og.png`), a home-screen icon, and the phone bar following the theme
- `spel serve --per-address N` (16): deltas one address may send a round, the address kept only as a hash
- a request has 10 seconds to send its headers and a round to finish; the trainer's curl gives up on a stalled download
- a job the GPU fails trains on the CPU in the same round, and the console shows the GPU's whole error

### fixed
- the grades table's right-aligned columns ran into each other ("a phone, in a tabone RTX 3060", "10¹⁷a year and a half"): each keeps a gap on its left, shorter headers, and a tighter table on a phone
- an iPhone tab was still reloaded at the end of every GPU job: the weights and optimizer went up to the GPU and came back whole, each of the four (59 MB on the first chain) taking a copy of its own on the way. They move 4 MB at a time through one staging buffer now, and writes to the browser's disk go 4 MB at a time too; in Chrome on the first chain the tab sits at about 640 MB while training (was 1080) and peaks at 833 MB at the end of a job (was 1367)
- an iPhone tab was reloaded at the end of every job ("a problem occurred"), so it never sent one: the optimizer (118 MB on the first chain) was written into the page's memory with copies on the way. It goes straight to the browser's disk now, two files taking turns, the newer read in place and the one written marked whole last; at the end of a job Chrome's tab peaked 334 MB lower (1346 to 1012 MB) and sits 73 MB lower while training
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
