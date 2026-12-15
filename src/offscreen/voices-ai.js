/* Subling — what a voice sounds like (voices.js asks): a small speaker model (ReDimNet2-B0, distilled
 * by Rogerio Freitas, CC BY 4.0, after PalabraAI's, MIT) run by ONNX Runtime on one processor core, in
 * a worker of the offscreen document. About 35 ms for 1.5 s of sound. Nothing is downloaded: the
 * model (6 MB) is packaged with Subling (scripts/vendor.mjs).
 */
import * as ort from '../vendor/ort/ort.js';

let session = null;

onmessage = async (e) => {
  const m = e.data;
  if (m.type === 'init') {
    ort.env.wasm.wasmPaths = { mjs: m.mjs, wasm: m.wasm };
    ort.env.wasm.numThreads = 1;
    session = ort.InferenceSession.create(m.model, { executionProviders: ['wasm'] });
    session.catch(() => {}); // told to whoever asks
    return;
  }
  try {
    const s = await session;
    const out = await s.run({ wav: new ort.Tensor('float32', m.pcm, [1, m.pcm.length]) });
    postMessage({ id: m.id, voice: Float32Array.from(out.embs.data) });
  } catch (err) {
    postMessage({ id: m.id, error: String((err && err.message) || err) });
  }
};
