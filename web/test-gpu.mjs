// SPDX-License-Identifier: GPL-3.0-or-later — Copyright (C) 2026 Zachary Blauser
// test-gpu.mjs — the page's GPU training (web/gpu.js, web/gpu_web.c) held to the trainer's
// CPU pass inside spel.wasm itself (its gpucheck command), then a job's tokens a second on
// each. Needs WebGPU and JSPI: deno run --unstable-webgpu --allow-read web/test-gpu.mjs.
// Skips, passing, where there is no GPU.
import { Fs, run } from './wasi.js';
import { openGpu, setStage } from './gpu.js';

const module = await WebAssembly.compile(await Deno.readFile(new URL('./spel.wasm', import.meta.url)));
const gpu = await openGpu();
if (!gpu) { console.log('test-gpu: no WebGPU (or no JSPI) here, skipped'); Deno.exit(0); }
/* Chrome refuses a dispatch with one buffer on two of its bindings ("writable storage buffer
   binding aliasing"); deno does not check, so the test counts them */
let twice = 0;
const bind = gpu.dev.createBindGroup.bind(gpu.dev);
gpu.dev.createBindGroup = (d) => {
	const bs = d.entries.map((e) => e.resource.buffer);
	if (new Set(bs).size < bs.length) twice++;
	return bind(d);
};
/* things go up and come back a piece at a time through one staging buffer, so a job's end holds no
   second copy of the weights (an iPhone tab was killed there); pieces of 4 KB here, so the check's
   small model is cut up as the first chain's is at 4 MB, and the check holds the pieces to the CPU */
const piece = 4096, staged = [];
setStage(piece);
const mk = gpu.dev.createBuffer.bind(gpu.dev);
gpu.dev.createBuffer = (d) => { if (d.usage & GPUBufferUsage.MAP_READ) staged.push(d.size); return mk(d); };
const r = await run(module, new Fs(), ['gpucheck'], { HAKM_THREADS: '1' }, gpu);
console.log(r.out.trimEnd());
if (r.err) console.log(r.err.trimEnd());
console.log(twice ? `  FAIL ${twice} dispatches bind one buffer twice (Chrome refuses them)` : '  ok   no dispatch binds one buffer twice');
const big = staged.filter((n) => n > piece).length, stagedOk = staged.length === 1 && !big;
console.log(stagedOk ? `  ok   one staging buffer of ${piece} bytes for the run` : `  FAIL ${staged.length} staging buffers, ${big} bigger than ${piece} bytes`);
const none = await run(module, new Fs(), ['gpu']);
const ok = r.code === 0 && none.out.trim() === 'cpu' && !twice && stagedOk;
console.log(ok ? 'test-gpu: the page trains on the GPU as the CPU does' : `test-gpu: FAILED (exit ${r.code}, without a device: ${none.out.trim()})`);
Deno.exit(ok ? 0 : 1);
