// SPDX-License-Identifier: GPL-3.0-or-later — Copyright (C) 2026 Zachary Blauser
// thread.js — one thread of spel-mt.wasm, the trainer built for wasm32-wasip1-threads. wasi.js
// starts these before a run, while the run's own thread can still wait for them: each takes
// the module and the run's shared memory, makes its instance and says ready. thread-spawn
// then hands one a thread id and the C's start argument, and it runs wasi_thread_start for as
// long as the C keeps that thread (the engine's matmul threads stay until the run ends, when
// wasi.js ends this worker). Its WASI is the little such a thread calls: clocks (each read
// counted where wasi.js says), random bytes, a yield; nothing here touches a file. Runs as a
// browser worker or a node one.

const node = typeof globalThis.Worker === 'undefined' && typeof process !== 'undefined';
const port = node ? (await import('node:worker_threads')).parentPort : globalThis;
const OK = 0, NOSYS = 52;
let inst = null;

class Exit { constructor(code) { this.code = code; } }
function imports(module, memory, clocks) {
	const view = () => new DataView(memory.buffer);
	const wasi = {
		clock_time_get(id, prec, t) { Atomics.add(clocks, 0, 1); view().setBigUint64(t, BigInt(Math.round((id === 0 ? Date.now() : performance.now()) * 1e6)), true); return OK; },
		clock_res_get(id, r) { view().setBigUint64(r, 1000n, true); return OK; },
		random_get(p, n) { const b = new Uint8Array(n); crypto.getRandomValues(b); new Uint8Array(memory.buffer).set(b, p); return OK; },
		sched_yield() { return OK; },
		proc_exit(code) { throw new Exit(code); },
		fd_write(fd, iovs, n, nw) {   // a thread's output is not kept: the count, so the C goes on
			const v = view();
			let total = 0;
			for (let i = 0; i < n; i++) total += v.getUint32(iovs + 8 * i + 4, true);
			v.setUint32(nw, total, true);
			return OK;
		},
	};
	const out = {};
	for (const i of WebAssembly.Module.imports(module)) {
		const m = out[i.module] || (out[i.module] = {});
		if (i.kind === 'memory') m[i.name] = memory;
		else if (i.kind === 'function')
			m[i.name] = i.module === 'wasi_snapshot_preview1' ? wasi[i.name] || (() => NOSYS) :
			            i.module === 'wasi' ? () => -1 :   // thread-spawn: threads are started by the run's own thread only
			            () => 0;                            // the GPU's imports: a thread never reaches them
	}
	return out;
}

async function on(m) {
	if (m.module) {
		try { inst = await WebAssembly.instantiate(m.module, imports(m.module, m.memory, m.clocks)); port.postMessage({ ready: true }); }
		catch (e) { port.postMessage({ error: String(e && e.message || e) }); }
	} else if (m.tid) {
		try { inst.exports.wasi_thread_start(m.tid, m.arg); }
		catch (e) { port.postMessage({ error: e instanceof Exit ? `a thread exited (${e.code})` : String(e && e.message || e) }); }
	}
}
if (node) port.on('message', on); else globalThis.onmessage = (e) => on(e.data);
