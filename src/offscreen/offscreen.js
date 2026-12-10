/* Subling — offscreen document (Chrome only): plays audio and records tab audio. */
(function () {
  const api = globalThis.chrome;
  let rec = null;

  function b64ToBlob(b64, mime) {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Blob([bytes], { type: mime });
  }

  async function blobToB64(blob) {
    const buf = new Uint8Array(await blob.arrayBuffer());
    let s = '';
    for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
    return btoa(s);
  }

  async function play(data, mime) {
    const url = URL.createObjectURL(b64ToBlob(data, mime || 'audio/mpeg'));
    const a = new Audio(url);
    a.onended = () => URL.revokeObjectURL(url);
    await a.play();
  }

  // A line is seconds long: a recording nobody stopped (the tab closed, a card failed half way)
  // ends on its own instead of capturing the tab for good.
  const MAX_REC_MS = 120000;

  async function start(streamId) {
    if (rec) {
      clearTimeout(rec.timer);
      stopTracks();
      rec = null;
    }
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { mandatory: { chromeMediaSource: 'tab', chromeMediaSourceId: streamId } },
      video: false,
    });
    // Capturing a tab mutes it; route the audio back so the user keeps hearing it.
    const ctx = new AudioContext();
    ctx.createMediaStreamSource(stream).connect(ctx.destination);
    const mime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : 'audio/webm';
    const recorder = new MediaRecorder(stream, { mimeType: mime });
    const chunks = [];
    recorder.ondataavailable = (e) => e.data && e.data.size && chunks.push(e.data);
    recorder.start(250);
    const r = { stream, ctx, recorder, chunks };
    r.timer = setTimeout(() => {
      if (rec !== r) return;
      try {
        r.recorder.stop();
      } catch {}
      stopTracks();
      rec = null;
    }, MAX_REC_MS);
    rec = r;
  }

  function stopTracks() {
    try {
      rec.stream.getTracks().forEach((t) => t.stop());
      rec.ctx.close();
    } catch {}
  }

  function stop() {
    return new Promise((resolve, reject) => {
      if (!rec) return reject(new Error('Not recording'));
      const r = rec;
      clearTimeout(r.timer);
      r.recorder.onstop = async () => {
        stopTracks();
        rec = null;
        const blob = new Blob(r.chunks, { type: 'audio/webm' });
        resolve(await blobToB64(blob));
      };
      r.recorder.stop();
    });
  }

  // Only the background talks to this page: content scripts (in web pages' processes) reach every
  // extension page with runtime.sendMessage too, and must not stop and read a tab's recording.
  const fromBackground = (s) => !!s && !s.tab && typeof s.url === 'string' && s.url.startsWith(api.runtime.getURL(''));

  api.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (!msg || msg.target !== 'offscreen') return false;
    if (!fromBackground(sender)) return false;
    const run = async () => {
      if (msg.type === 'play') return play(msg.data, msg.mime);
      if (msg.type === 'rec.start') return start(msg.streamId);
      if (msg.type === 'rec.stop') return stop();
    };
    run()
      .then((data) => sendResponse({ ok: true, data }))
      .catch((e) => sendResponse({ ok: false, error: String((e && e.message) || e) }));
    return true;
  });
})();
