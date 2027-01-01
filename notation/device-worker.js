// The small model of “On this device”. It runs here, away from the page, on the graphics
// chip. The library and its engine come from vendor/; only the model's weights come from
// huggingface.co, and the browser keeps them.
import { env, pipeline, TextStreamer } from './vendor/transformers/transformers-4.4.0.min.js';

const engine = new URL('vendor/transformers/ort-wasm-simd-threaded.asyncify', import.meta.url).href;
env.allowLocalModels = false;
env.useWasmCache = false;
env.backends.onnx.wasm.wasmPaths = { mjs: `${engine}.mjs`, wasm: `${engine}.wasm` }; // never the library's default CDN
env.backends.onnx.wasm.numThreads = 1;

let ready = null; // { name, make }
async function load(model, dtype) {
  const name = `${model}:${dtype}`;
  if (ready?.name === name) return ready.make;
  await ready?.make.dispose();
  ready = null;
  const files = new Map();
  const make = await pipeline('text-generation', model, { device: 'webgpu', dtype, progress_callback(p) {
    if (p.status !== 'progress' || !p.total) return;
    files.set(p.file, p);
    const all = [...files.values()];
    // The weights are nearly all of it; until they start, the rest would jump to the end.
    if (all.some((f) => f.file.includes('.onnx'))) postMessage({ type: 'load', part: all.reduce((n, f) => n + f.loaded, 0) / all.reduce((n, f) => n + f.total, 0) });
  } });
  ready = { name, make };
  return make;
}

onmessage = async ({ data }) => {
  if (data.type !== 'ask') return;
  try {
    postMessage({ type: 'load', part: 0 });
    const make = await load(data.model, data.dtype);
    postMessage({ type: 'load', part: null });
    let text = '', tokens = 0;
    const streamer = new TextStreamer(make.tokenizer, { skip_prompt: true, skip_special_tokens: true,
      callback_function(piece) { text += piece; postMessage({ type: 'text', text }); }, token_callback_function(t) { tokens += t.length; } });
    await make(data.messages, { max_new_tokens: data.longest, do_sample: false, repetition_penalty: 1.1, streamer });
    postMessage({ type: 'done', text, long: tokens >= data.longest });
  } catch (e) {
    postMessage({ type: 'error', message: e?.message || String(e) });
  }
};
