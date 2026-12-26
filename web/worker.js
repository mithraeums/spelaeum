// SPDX-License-Identifier: GPL-3.0-or-later — Copyright (C) 2026 Zachary Blauser
// worker.js — the page's trainer off the main thread: a job on the CPU is one wasm call
// that runs for minutes, and on the page it would freeze everything until it ended.
// In: { go: { url, name, seed, gpu, round, tab } }, once, and { round } whenever another tab's record of
// the round changes (Trainer.know). Out: { event, data }, the Trainer's events (trainer.js) as they come
// (device: the GPU's name or null, and the CPU's threads; round: this tab's record, for the page to keep),
// key (this key, public) and credit (this key's, after each round it sent). The page stops it by terminating it.
import { Trainer } from './trainer.js';

let t = null;
const post = (event, data) => postMessage({ event, data });
async function credit() { try { post('credit', await t.credit(await t.publicKey())); } catch {} }

onmessage = async (e) => {
	if (e.data && 'round' in e.data) { if (t) t.know(e.data.round); return; }
	const go = e.data && e.data.go;
	if (!go || t) return;
	try {
		const module = await WebAssembly.compileStreaming(fetch('spel.wasm'));
		// the build with threads, where the page is cross-origin isolated (the box's headers): a job on every core
		let threaded = null;
		if (globalThis.crossOriginIsolated) try { threaded = await WebAssembly.compileStreaming(fetch('spel-mt.wasm')); } catch {}
		t = new Trainer({ url: go.url, name: go.name, seed: go.seed, gpu: go.gpu, module, threaded, round: go.round, tab: go.tab,
			on: (event, data) => { post(event, data); if (event === 'wait') credit(); } });
		await t.device();   // says which, as a device event
		post('key', await t.publicKey());
		await t.loop();
	} catch (err) { post('error', String(err && err.message || err)); }
};
