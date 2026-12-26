// SPDX-License-Identifier: GPL-3.0-or-later — Copyright (C) 2026 Zachary Blauser
// test.mjs — the page's trainer under node against a real coordinator: node web/test.mjs URL DIR
// URL is a running spel serve; DIR is that coordinator's chain directory, sealed here by
// the test itself with spel seal so it need not wait for the clock. Checks: a first sync
// from nothing, a trained delta the coordinator takes and the seal merges or rates, a
// second round from the copy's own tip, the same job trained twice is the same delta (on four
// threads too, with spel-mt.wasm, and one thread's but for a rounding),
// a delta signed by another key is refused, a late tab's credit from heads alone is the
// coordinator's, a page's key file is the terminal's key, and a tab joins from a mirror
// (spel mirror's layout on a plain static server) with only what it lacks from the coordinator,
// and a tab checks a closed round's delta, its verdict the native seal's loss to the bit, a tab that
// comes back mid-round goes on with the next job, and a delta the coordinator gave no answer to goes again.
import { readFile } from 'node:fs/promises';
import { execFileSync, spawnSync } from 'node:child_process';
import { Trainer, newSeed, keyText, seedOf, JOBS } from './trainer.js';
import { writeFileSync, readFileSync, unlinkSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, join } from 'node:path';
import { run } from './wasi.js';

const [url, dir, spel = './spel'] = process.argv.slice(2);
let fails = 0;
const ck = (c, w) => { console.log(`  ${c ? 'ok  ' : 'FAIL'} ${w}`); if (!c) fails++; };
const module = await WebAssembly.compile(await readFile(new URL('./spel.wasm', import.meta.url)));
const threaded = await WebAssembly.compile(await readFile(new URL('./spel-mt.wasm', import.meta.url)));
const seal = () => execFileSync(spel, ['seal', dir], { stdio: ['ignore', 'ignore', 'pipe'] }).toString();
const events = [];
const seed = newSeed();
const m = new Trainer({ url, module, name: 'tab', seed, on: (e, d) => events.push([e, d]) });

console.log('test_web');
const pk = (await run(module, m.fs, ['key', seed])).out.trim();
ck(/^[0-9a-f]{64}$/.test(pk), 'a seed makes a public key');
const t0 = await m.trainOnce();
ck(events.some(([e]) => e === 'sent'), `a first round from nothing: synced to ${t0.height}, trained, sent`);
const sent = events.find(([e]) => e === 'sent')?.[1];
let out = '';
try { out = seal(); } catch (e) { out = String(e.stderr || ''); }
const status = JSON.parse(execFileSync('curl', ['-s', `${url}/status.json`]).toString());
const mine = status.blocks[0]?.trainers.find((x) => x.key === pk);
ck(status.height === t0.height + 1 && mine && mine.name === 'tab', `the seal rates it under its key (${mine?.state}, block ${status.height})`);
// a round with time left (this one is an hour): more jobs on the same block, each on its own shard
const jobsSent = events.filter(([e, d]) => e === 'sent' && d.height === t0.height).map(([, d]) => d);
const jobsIn = status.blocks[0]?.trainers.filter((x) => x.key === pk).length;
ck(jobsSent.length > 1 && jobsSent.length <= JOBS && new Set(jobsSent.map((d) => d.hex)).size === jobsSent.length && jobsIn === jobsSent.length,
   `a round with time left trains more of it: ${jobsSent.length} jobs sent, ${jobsIn} in the block`);
const before = m.fs.bytes();
const t1 = await m.trainOnce();
ck(t1.height === t0.height + 1 && !events.some(([e, d]) => e === 'log' && /instead/.test(d)), 'a second round advances from the copy\'s own tip');
const second = events.filter(([e]) => e === 'sent').pop()?.[1];
ck(second && second.hex !== sent.hex, 'a new block, a new delta');
// the same job again: same key, same tip, same optimizer state -> the same delta, refused as a second one
m.fs.remove('trainers/tab.opt');
let took = Date.now();
const again = await m.spel('train', '/c', 'tab', seed);
took = Date.now() - took;
const clocks1 = m.clocks;
const one = m.fs.read(`pending/${again}.dlt`).slice();
// the same job on four threads (spel-mt.wasm: a shared memory, three workers started before it), twice
m.threaded = threaded; m.threads = 4;
const fours = [];
let took4 = 0;
for (let i = 0; i < 2; i++) {
	m.fs.remove('trainers/tab.opt');
	took4 = Date.now();
	fours.push(await m.spel('train', '/c', 'tab', seed));
	took4 = Date.now() - took4;
}
const clocks4 = m.clocks;
m.threaded = null;
const four = m.fs.read(`pending/${fours[0]}.dlt`);
let differ = 0;
for (let i = 0; i < Math.min(one.length, four.length); i++) differ += one[i] !== four[i];
ck(fours[0] === fours[1], `a job on four threads makes the same delta every time (${(took4 / 1000).toFixed(1)} s, one thread ${(took / 1000).toFixed(1)} s)`);
// the engine adds a norm weight's gradient up a thread's rows at a time (rms_back), so four threads round
// it apart from one now and then; the int8 packing hides most of that, and the signature changes with it
ck(four.length === one.length && differ <= 64 + one.length / 1000, `and one thread's, but for that rounding (${differ} of ${one.length} bytes differ)`);
// a thread waiting for work asked the clock every 64 turns of its spin, each read a call out to the
// page that WebKit keeps the garbage of until the job ends (a tab went from 0.6 GB to 3.3): 160,000
// to 220,000 reads on this job. it asks every 32768th turn now, 255 to 3,092 here in five runs, four a wait at most
ck(clocks4 < clocks1 + 20000, `its threads seldom ask the clock while they wait: ${clocks4} reads, one thread ${clocks1}`);
for (const h of new Set(fours)) if (h !== again) m.fs.remove(`pending/${h}.dlt`);
const r = await fetch(`${url}/submit`, { method: 'POST', body: m.fs.read(`pending/${again}.dlt`) });
ck(!r.ok && /already/.test(await r.text()), 'a second delta from one key in a round is refused');
m.fs.remove(`pending/${again}.dlt`);
const other = new Trainer({ url, module, name: 'tab', seed: newSeed(), on: () => {} });
other.fs = m.fs;
const forged = await other.spel('train', '/c', 'tab2', newSeed());
const fb = m.fs.read(`pending/${forged}.dlt`).slice();
fb[fb.length - 3] ^= 1;
const r2 = await fetch(`${url}/submit`, { method: 'POST', body: fb });
ck(!r2.ok && /signature/.test(await r2.text()), 'a delta whose signature is not its key\'s is refused');
ck(m.fs.bytes() < before * 3, `the copy stays small: ${(m.fs.bytes() / 1e6).toFixed(1)} MB in memory`);
// a tab that comes back mid-round (a reload, a phone that took the page's memory back), or a second tab
// on the same key, goes on with the next job: with no record it trains job 0 again, finds it in and goes
// on; with the page's record it passes over the jobs that are in and one another tab has under way. Before,
// the refusal of job 0 ended its round, though three more jobs would fit
try { seal(); } catch {}
m.jobs = 1;
const tR = await m.trainOnce();
m.jobs = JOBS;
const ev3 = [], back = new Trainer({ url, module, name: 'tab', seed, jobs: 2, on: (e, d) => ev3.push([e, d]) });
await back.trainOnce();
const jobs3 = ev3.filter(([e]) => e === 'job').map(([, d]) => d.job + 1);
ck(ev3.find(([e]) => e === 'had')?.[1].job === 0 && jobs3.join() === '1,2' && !ev3.some(([e]) => e === 'refused'),
   `a tab that comes back with no record trains job 1 again, finds it in, and goes on (jobs ${jobs3})`);
const rec = ev3.filter(([e]) => e === 'round').pop()?.[1];
ck(rec && rec.hash === tR.hash && rec.done.join() === '0,1' && !Object.keys(rec.doing).length, `and keeps a record of what is in (jobs ${rec?.done.map((j) => j + 1)})`);
const ev4 = [], again2 = new Trainer({ url, module, name: 'tab', seed, tab: 'mine', round: { ...rec, doing: { 2: ['other', Date.now()] } }, on: (e, d) => ev4.push([e, d]) });
await again2.trainOnce();
const jobs4 = ev4.filter(([e]) => e === 'job').map(([, d]) => d.job + 1);
ck(jobs4.join() === '4' && !ev4.some(([e]) => e === 'had' || e === 'refused'),
   `with the record a tab passes over the jobs in and one another tab has under way (trains job ${jobs4})`);
// a delta the coordinator gives no answer to (a 502 from the box's proxy while a deploy restarts it, then
// none at all) goes again until it is taken; before, that was a refusal and the job was thrown away. The
// coordinator's own word on a round that cannot take it is final
{
	const real = globalThis.fetch;
	let tries = 0, full = 0;
	globalThis.fetch = async (u, o = {}) => {
		if (/\/submit$/.test(String(u)) && ++tries <= 2) { if (tries === 1) return new Response('', { status: 502 }); throw new TypeError('fetch failed'); }
		return real(u, o);
	};
	const ev5 = [], flaky = new Trainer({ url, module, name: 'flaky', seed: newSeed(), jobs: 1, resend: 0.05, on: (e, d) => ev5.push([e, d]) });
	try { await flaky.trainOnce(); } finally { globalThis.fetch = real; }
	const said5 = ev5.filter(([e, d]) => e === 'log' && /goes again/.test(d)).length;
	ck(tries === 3 && said5 === 2 && ev5.some(([e, d]) => e === 'sent' && d.job === 0) && !ev5.some(([e]) => e === 'refused'),
	   `a delta with no answer (a 502, then none) goes again until it is taken (${tries} sends)`);
	globalThis.fetch = async (u, o = {}) => /\/submit$/.test(String(u)) ? (full++, new Response('this round is full\n', { status: 503 })) : real(u, o);
	const ev6 = [], full6 = new Trainer({ url, module, name: 'full', seed: newSeed(), jobs: 1, resend: 0.05, on: (e, d) => ev6.push([e, d]) });
	try { await full6.trainOnce(); } finally { globalThis.fetch = real; }
	ck(full === 1 && ev6.some(([e, d]) => e === 'refused' && /full/.test(d.said)), 'a round that cannot take it is the coordinator\'s word: sent once');
}
// ten more blocks, then a tab that opens late: heads and the model, no old delta
try { seal(); } catch {}
for (let i = 0; i < 10; i++) { await m.trainOnce(); try { seal(); } catch {} }
const late = [], tab2 = new Trainer({ url, module, name: 'late', seed: newSeed(), on: (e, d) => late.push([e, d]) });
// what a first visit downloads, every byte, from the first fetch to the first job sent
const got = [], fetchAll = globalThis.fetch;
globalThis.fetch = async (u, o = {}) => {
	const r = await fetchAll(u, o);
	const h = o.headers || {};
	got.push({ path: new URL(String(u)).pathname, ranged: !!(h.Range || h.range), status: r.status, bytes: (await r.clone().arrayBuffer()).byteLength });
	return r;
};
const lt = await tab2.sync();
const tipNow = JSON.parse(execFileSync('curl', ['-s', `${url}/status.json`]).toString());
ck(lt.height === tipNow.height && lt.height > 9 && tab2.localTip().hash === tipNow.tip, `a tab opened at block ${lt.height} syncs to the coordinator's tip`);
ck(late.some(([e, d]) => e === 'fetch' && d.name === 'tip.mlf2' && d.from === 'coordinator'), 'from the heads and the model fetched whole');
const sizes = [...tab2.fs.files].filter(([k]) => k.startsWith('blocks/')).map(([, f]) => f.size);
ck(sizes.length === lt.height && sizes.every((n) => n < 4096), `holding ${sizes.length} heads and no delta`);
ck((await tab2.trainOnce()).height === lt.height, 'and it trains');
globalThis.fetch = fetchAll;
{
	const size = (f) => execFileSync('wc', ['-c', join(dir, f)]).toString().trim().split(/\s+/)[0] * 1;
	const all = got.reduce((n, g) => n + g.bytes, 0), data = got.filter((g) => /\/ids\.(bin|idx)$/.test(g.path)).reduce((n, g) => n + g.bytes, 0);
	const whole = got.filter((g) => /\/(ids\.bin|genesis\.mlf2)$/.test(g.path) && !g.ranged && g.status === 200);
	ck(!whole.length && data < size('ids.bin') / 2,
	   `a first visit takes the data's index and the stripes its job reads, not the data and the genesis whole (${(data / 1e3).toFixed(0)} of ${(size('ids.bin') / 1e3).toFixed(0)} KB of data, ${(all / 1e3).toFixed(0)} KB in all${whole.length ? ', whole: ' + whole.map((g) => g.path).join(' ') : ''})`);
}
const cr = await tab2.credit(pk);
const cli = execFileSync(spel, ['credit', dir, pk]).toString();
const passed = Number(/passed +(\d+) jobs/.exec(cli)?.[1]);
ck(cr.passed > 0 && cr.passed === passed && cr.ops > 0 && cr.grade === null && cr.next === 1e15,
   `a late tab counts the first tab's credit from heads alone, as the coordinator does (${cr.passed} jobs)`);
const kf = join(dirname(dir), 'tab.key');   // beside the chain, in the test's own build directory
writeFileSync(kf, keyText(seed), { mode: 0o600 });
ck(execFileSync(spel, ['key', '--key', kf]).toString().trim() === pk && seedOf(keyText(seed)) === seed,
   'a page\'s key file is the terminal\'s key: spel key reads it to the same public key');
let bad = false;
try { seedOf('spelaeum key\nnot hex\n'); } catch { bad = true; }
ck(bad, 'a file that is not a key is refused');
// a mirror: the chain laid out by spel mirror, on a static server that knows nothing of spelaeum
// but byte ranges, as Hugging Face answers them
const mdir = join(dirname(dir), 'mirror');
execFileSync(spel, ['mirror', dir, mdir, '--every', '100'], { stdio: ['ignore', 'ignore', 'pipe'] });
let ranged = true;
const files = createServer(async (q, res) => {
	const path = decodeURIComponent(new URL(q.url, 'http://x').pathname);
	try {
		if (path.includes('..')) throw new Error('no');
		const b = await readFile(join(mdir, path)), m = ranged && /^bytes=(\d+)-(\d+)$/.exec(q.headers.range || '');
		if (m) {
			const lo = Number(m[1]), hi = Math.min(Number(m[2]), b.length - 1);
			res.writeHead(206, { 'Access-Control-Allow-Origin': '*', 'Content-Range': `bytes ${lo}-${hi}/${b.length}` }); res.end(b.subarray(lo, hi + 1));
			return;
		}
		res.writeHead(200, { 'Access-Control-Allow-Origin': '*' }); res.end(b);
	} catch { res.writeHead(404); res.end(); }
});
await new Promise((ok) => files.listen(0, '127.0.0.1', ok));
await m.trainOnce(); try { seal(); } catch {}   // one block more than the mirror has
const seen = [], tab3 = new Trainer({ url, files: `http://127.0.0.1:${files.address().port}/`, module, name: 'third', seed: newSeed(), on: (e, d) => seen.push([e, d]) });
const t3 = await tab3.sync(), tipEnd = JSON.parse(execFileSync('curl', ['-s', `${url}/status.json`]).toString());
const from = (n) => seen.find(([e, d]) => e === 'fetch' && d.name === n)?.[1].from;
ck(t3.height === tipEnd.height && tab3.localTip().hash === tipEnd.tip, `a tab with a mirror one block behind syncs to the tip (${t3.height})`);
ck(from('ids.idx') === 'mirror' && from('tip.mlf2') === 'mirror' && !from('genesis.mlf2') && !from('ids.bin'),
   'the data\'s index and the snapshot from the mirror, and neither genesis nor the data whole');
ck(from(tab3.block(t3.height)) === 'coordinator' && tab3.fromUrl === 1, 'and only the block the mirror lacks from the coordinator');
// checks: the third tab's delta in a closed round, checked by the first tab (a key with passed jobs)
await tab3.trainOnce();
ck(seen.some(([e, d]) => e === 'fetch' && d.name === 'stripes' && d.from === 'mirror') && seen.some(([e]) => e === 'sent'),
   'its job\'s stripes come from the mirror by range, and it trains');
execFileSync(spel, ['close', dir], { stdio: ['ignore', 'ignore', 'pipe'] });
ck((await m.tip()).phase === 'checking', 'a closed round: /tip says it is being checked');
await m.sync();
m.threaded = threaded; m.threads = 4;   // its checks on four threads, held to the native seal below
const checkedBy = await m.checkRound(), tab3Sent = seen.filter(([e, d]) => e === 'sent' && d.height === t3.height).length;
ck(tab3Sent > 0 && checkedBy === tab3Sent, `the first tab checks the third's ${tab3Sent} deltas in wasm, on four threads, and its signed verdicts are taken`);
m.threaded = null;
// spot 1: the seal works the delta out natively anyway, and a verdict a bit off bars its key
const sealed = spawnSync(spel, ['seal', dir, '--checks', '1', '--spot', '1']).stderr.toString();
ck(/0 deltas taken from trainers' checks/.test(sealed) && !/barred/.test(sealed) && /passes|short of the difficulty/.test(sealed),
	'the seal works that delta out natively too, and the loss the tab worked out in wasm matches it to the bit');
ranged = false;   // a host that sends the whole file for a range: the stripes come from the coordinator instead
const plain = [], tab4 = new Trainer({ url, files: `http://127.0.0.1:${files.address().port}/`, module, name: 'fourth', seed: newSeed(), on: (e, d) => plain.push([e, d]) });
await tab4.trainOnce();
ck(plain.some(([e, d]) => e === 'fetch' && d.name === 'stripes' && d.from === 'coordinator') && plain.some(([e]) => e === 'sent'),
   'a mirror that ignores ranges: the stripes from the coordinator, and it trains');
files.close();
// a coordinator from before the index, with none to serve: the data whole, as before
{
	const ix = readFileSync(join(dir, 'ids.idx'));
	unlinkSync(join(dir, 'ids.idx'));
	const old = [], tab5 = new Trainer({ url, module, name: 'older', seed: newSeed(), on: (e, d) => old.push([e, d]) });
	let synced = false;
	try { synced = (await tab5.sync()).height > 0; } catch {}
	writeFileSync(join(dir, 'ids.idx'), ix);
	ck(synced && old.some(([e, d]) => e === 'fetch' && d.name === 'ids.bin') && old.some(([e, d]) => e === 'fetch' && d.name === 'genesis.mlf2'),
	   'no index anywhere: the data and genesis whole, as before');
}
// threads that cannot start (here a browser with no room for the shared memory) leave the tab
// on one thread for the session, and the job trains all the same
{
	const Mem = WebAssembly.Memory, said = [];
	WebAssembly.Memory = function (d) { if (d && d.shared) throw new RangeError('no room for a shared memory'); return new Mem(d); };
	const tab6 = new Trainer({ url, module, threaded, threads: 4, name: 'nothreads', seed: newSeed(), on: (e, d) => said.push([e, d]) });
	try { await tab6.trainOnce(); } catch {} finally { WebAssembly.Memory = Mem; }
	ck(tab6.threaded === null && said.some(([e, d]) => e === 'log' && /one thread from now on: no room/.test(d)) && said.some(([e]) => e === 'sent'),
	   'threads that cannot start: the tab says why, keeps to one thread, and the job is sent');
}
// token positions are 64 bits in wasm32 too, where C's long is 32: a corpus of 15T tokens
// lands each window where the terminal does (ch_window, done here again in BigInt)
{
	const M = (1n << 64n) - 1n;
	const mix = (z) => { z = (z + 0x9E3779B97F4A7C15n) & M; z = ((z ^ (z >> 30n)) * 0xBF58476D1CE4E5B9n) & M;
		z = ((z ^ (z >> 27n)) * 0x94D049BB133111EBn) & M; return z ^ (z >> 31n); };
	const win = (ntok, sh, st, s, r, T) => (r % (ntok / (st * sh)) * sh + s) * st + mix(r ^ 0x5851F42D4C957F2Dn) % (st - T - 1n);
	let same = 0, n = 0;
	for (const [ntok, r] of [[15000000000000n, 12345678901234567n], [3000000000n, 0xFEDCBA9876543210n], [2000000000n, 7n]]) {
		const got = (await run(module, m.fs, ['window', `${ntok}`, '64', '4096', '5', `${r}`, '512'])).out.trim();
		same += got === `${win(ntok, 64n, 4096n, 5n, r, 512n)}`; n++;
	}
	ck(same === n, `a window past 2^31 tokens lands where the terminal's does (${same}/${n})`);
}
// a GPU that fails a job (seen on a Windows laptop: "While finishing [CommandEncoder]"): the same
// job trains on the CPU at once, the GPU stays off for the session, the round is not lost
{
	const t = new Trainer({ url: 'http://127.0.0.1:1', module: null, name: 'g', seed: newSeed() });
	const evs = [], tries = [];
	t.on = (e, d) => evs.push([e, d]);
	t.gpu = { name: 'test gpu', failed: null };
	t.sync = async () => ({ height: 7 });
	t.spel = async (...a) => {
		if (a[0] !== 'train') return '';
		t.onGpu = !t.gpu.failed; tries.push(t.onGpu);
		if (t.onGpu) throw new Error('spel train failed (1): - While finishing [CommandEncoder (unlabeled)].');
		t.fs.write(`pending/${'ab'.repeat(32)}.dlt`, new Uint8Array(4));
		return 'ab'.repeat(32);
	};
	const real = globalThis.fetch;
	globalThis.fetch = async () => new Response('ok\n', { status: 200 });
	try { await t.trainOnce(); } catch (e) { evs.push(['threw', String(e.message)]); }
	globalThis.fetch = real;
	ck(tries.length === 2 && tries[0] && !tries[1] && evs.some(([e]) => e === 'sent') && !evs.some(([e]) => e === 'threw'),
	   'a job the GPU fails trains again on the CPU in the same round, and is sent');
	ck(t.gpu.failed && evs.some(([e, d]) => e === 'device' && d.name === null) && evs.some(([e, d]) => e === 'log' && /GPU failed this job/.test(d)),
	   'the GPU stays off for the session, and the page is told why');
}
// what earlier visits left, cleared when the store opens; the data, genesis and this name's optimizer stay
{
	const files = new Map();   /* OPFS as sync access handles see it */
	const store = {
		name: 'spelaeum-test',
		async removeEntry(name) { if (!files.delete(name)) throw new Error(name); },
		async *entries() { for (const name of [...files.keys()]) yield [name, { kind: 'file', getFile: async () => ({ size: files.get(name).length }) }]; },
	};
	const torn = new Trainer({ url: 'http://127.0.0.1:1', module: null, name: 'kept', seed: newSeed(), on: () => {} });
	torn.store = store;
	for (const n of ['trainers_kept.opt', 'trainers_kept.opt.ok', 'trainers_kept.opt.b', 'trainers_kept.opt.b.ok'])
		files.set(n, new Uint8Array(10));
	// what earlier visits left: their blocks went whole into storage and stayed there, visit after visit
	for (const n of ['blocks_000003.blk', 'blocks_000003.blk.ok', 'blocks_000004.blk', 'ids.bin', 'ids.bin.ok', 'genesis.mlf2', 'genesis.mlf2.ok', 'genesis.opt', 'genesis.opt.ok', 'trainers_old.opt', 'trainers_old.opt.ok'])
		files.set(n, new Uint8Array(1000));
	const logs = [];
	torn.on = (e, d) => logs.push([e, d]);
	await torn.sweep();
	const left = [...files.keys()].sort().join(' ');
	ck(left === 'genesis.mlf2 genesis.mlf2.ok genesis.opt genesis.opt.ok ids.bin ids.bin.ok trainers_kept.opt trainers_kept.opt.b trainers_kept.opt.b.ok trainers_kept.opt.ok',
	   `an earlier visit's blocks and an old name's optimizer are cleared, the data, genesis and its optimizer stay (${left})`);
	ck(logs.some(([e, d]) => e === 'log' && /5 leftover files cleared .* \(under 1 MB\)/.test(d)), 'and the page is told');
}
// a private window's storage is a few hundred MB, under the data's size: writes past it came up
// short without a word, ids.bin was cut off, and start failed its hash ("damaged") before a retry
{
	const files = new Map(), cap = 3000;
	const store = {
		name: 'spelaeum-small',
		async getFileHandle(name, o = {}) {
			if (!files.has(name)) { if (!o.create) throw new Error(name); files.set(name, new Uint8Array(0)); }
			return {
				createSyncAccessHandle: async () => ({
					getSize: () => files.get(name).length,
					write: (b, { at }) => {
						const used = [...files.values()].reduce((n, f) => n + f.length, 0), room = Math.max(0, cap - used), k = Math.min(b.length, room);
						const f = files.get(name), g = new Uint8Array(Math.max(f.length, at + k)); g.set(f); g.set(b.subarray(0, k), at); files.set(name, g); return k;
					},
					read: (b, { at }) => { const f = files.get(name) || new Uint8Array(0); b.set(f.subarray(at, at + b.length)); return Math.min(b.length, Math.max(0, f.length - at)); },
					truncate: (n) => files.set(name, files.get(name).slice(0, n)), flush() {}, close() {},
				}),
			};
		},
		async removeEntry(name) { if (!files.delete(name)) throw new Error(name); },
	};
	const data = Uint8Array.from({ length: 5000 }, (_, i) => i & 255);
	const logs = [];
	const t = new Trainer({ url: 'http://127.0.0.1:1', module: null, name: 'small', seed: newSeed(), on: (e, d) => logs.push([e, d]) });
	t.store = store;
	t.fetchBig = async () => new Response(data);
	t.getBig = async () => data;
	let threw = null;
	try { await t.putBig('ids.bin', 'ids.bin'); } catch (e) { threw = e; }
	const got = t.fs.read('ids.bin');
	ck(!threw && got && got.length === data.length && got.every((x, i) => x === data[i]), 'a store too small for the data: the whole file goes to memory, not a cut-off one to disk');
	ck(t.store === null && !files.has('ids.bin') && !files.has('ids.bin.ok') && logs.some(([e, d]) => e === 'log' && /could not keep ids.bin on disk \(QuotaExceededError\): in memory instead/.test(d)),
	   'the part written is removed, the store is left for the rest, and the page is told');
}
// a tab's optimizer goes straight to disk: in memory it was 118 MB on the first chain, written at
// the end of a job with copies on the way, and the phone tab was reloaded there every job. Two files
// take turns, the newer (higher step) is read in place, the one written gets its .ok last
{
	const files = new Map();
	const handle = (name) => ({
		getSize: () => (files.get(name) || new Uint8Array(0)).length,
		read: (b, { at }) => { const f = files.get(name) || new Uint8Array(0); const k = Math.max(0, Math.min(b.length, f.length - at)); b.set(f.subarray(at, at + k)); return k; },
		write: (b, { at }) => { const f = files.get(name) || new Uint8Array(0), g = new Uint8Array(Math.max(f.length, at + b.length)); g.set(f); g.set(b, at); files.set(name, g); return b.length; },
		truncate: (n) => files.set(name, (files.get(name) || new Uint8Array(0)).slice(0, n)),
		flush() {}, close() {},
	});
	const store = {
		name: 'spelaeum-disk',
		async getFileHandle(name, o = {}) {
			if (!files.has(name)) { if (!o.create) throw Object.assign(new Error(name), { name: 'NotFoundError' }); files.set(name, new Uint8Array(0)); }
			return { createSyncAccessHandle: async () => handle(name), getFile: async () => ({ text: async () => new TextDecoder().decode(files.get(name)) }) };
		},
		async removeEntry(name) { if (!files.delete(name)) throw new Error(name); },
		async *entries() {},
	};
	const visit = () => { const v = new Trainer({ url, module, name: 'disk', seed, on: () => {}, jobs: 1 }); v.store = store; return v; };   // a job a round: two files taking turns
	const step = (n) => files.has(n) && files.get(n).length >= 32 ? Number(new DataView(files.get(n).buffer, files.get(n).byteOffset).getBigInt64(24, true)) : -1;
	const ok = (n) => files.has(n + '.ok') && new TextDecoder().decode(files.get(n + '.ok')) === String(files.get(n).length);
	const A = 'trainers_disk.opt', B = A + '.b', P = 'trainers/disk.opt';
	const t = visit();
	await t.trainOnce();
	const f = t.fs.files.get(P);
	ck(f && f.disk && !f.data && ok(A) && step(A) > 0, `a job's optimizer is written to disk, not held in memory (step ${step(A)}, ${files.get(A)?.length} bytes)`);
	const s1 = step(A);
	t.round = null;   // its job again, in the same round, as a tab with no record of it would: the second file is what this checks
	await t.trainOnce();
	ck(ok(B) && step(B) > s1 && ok(A) && step(A) === s1 && t.fs.files.get(P).disk && !t.fs.files.get(P).data,
	   `the next job reads it in place and writes the other file; the older stays whole (steps ${s1}, ${step(B)})`);
	const gone = files.get(B + '.ok'); files.delete(B + '.ok');
	const v2 = visit(); await v2.readyOpt();
	ck(v2.fs.files.get(P)?.opfs === A, 'one cut off mid-write (no .ok) is passed over for the older');
	v2.fs.close();
	files.set(B + '.ok', gone);
	const v3 = visit(); await v3.readyOpt();
	ck(v3.fs.files.get(P)?.opfs === B && !files.has(A + '.ok'), 'a later visit trains from the newer, and writes over the older');
	v3.fs.close();
}
console.log(fails ? `test_web: ${fails} FAILED` : 'test_web: all passed');
process.exit(fails ? 1 : 0);
