/* Subling — reads the sound of a past Twitch broadcast (its own audio-only version) piece by piece,
 * so its subtitles can be written ahead of the video (ears.js). Nothing is kept. */
(function (g) {
  const SL = (g.SL = g.SL || {});
  const CLIENT = 'kimne78kx3ncx6brgo4mv6wki5h1ko'; // the public id twitch.tv itself uses
  const RATE = 16000;

  /** A media playlist → [{ url, t, d, map }] (pure). */
  function parse(text, url) {
    const out = [];
    let t = 0;
    let d = 0;
    let map = '';
    for (const raw of text.split('\n')) {
      const l = raw.trim();
      if (l.startsWith('#EXTINF:')) d = parseFloat(l.slice(8)) || 0;
      else if (l.startsWith('#EXT-X-MAP:')) map = new URL((l.match(/URI="([^"]+)"/) || [])[1] || '', url).href;
      else if (l && !l.startsWith('#')) {
        out.push({ url: new URL(l, url).href, t, d, map });
        t += d;
        d = 0;
      }
    }
    return out;
  }

  /** The AAC sound (ADTS) inside an MPEG transport stream (pure). */
  function adts(ts) {
    let pid = -1;
    let pmt = -1;
    const parts = [];
    let size = 0;
    for (let p = 0; p + 188 <= ts.length; p += 188) {
      if (ts[p] !== 0x47) return null;
      const start = ts[p + 1] & 0x40;
      const id = ((ts[p + 1] & 0x1f) << 8) | ts[p + 2];
      const ctl = (ts[p + 3] >> 4) & 3;
      if (!(ctl & 1)) continue;
      let o = p + 4 + (ctl & 2 ? ts[p + 4] + 1 : 0);
      const end = p + 188;
      if (id === 0 && start) {
        o += ts[o] + 1;
        pmt = ((ts[o + 10] & 0x1f) << 8) | ts[o + 11];
      } else if (id === pmt && start) {
        o += ts[o] + 1;
        const stop = o + 3 + (((ts[o + 1] & 0x0f) << 8) | ts[o + 2]) - 4;
        for (let q = o + 12 + (((ts[o + 10] & 0x0f) << 8) | ts[o + 11]); q < stop; q += 5 + (((ts[q + 3] & 0x0f) << 8) | ts[q + 4])) {
          if (ts[q] === 0x0f) pid = ((ts[q + 1] & 0x1f) << 8) | ts[q + 2];
        }
      } else if (id === pid && pid > 0) {
        if (start) o += 9 + ts[o + 8]; // the PES header
        if (o < end) {
          parts.push(ts.subarray(o, end));
          size += end - o;
        }
      }
    }
    if (!size) return null;
    const out = new Uint8Array(size);
    let at = 0;
    for (const x of parts) {
      out.set(x, at);
      at += x.length;
    }
    return out;
  }

  const bytes = async (url) => {
    for (let i = 0; ; i++) {
      try {
        const r = await fetch(url, { credentials: 'omit' });
        if (r.ok) return new Uint8Array(await r.arrayBuffer());
        if (r.status === 404 || r.status === 403) return null; // a piece Twitch took out
        throw new Error('HTTP ' + r.status);
      } catch (e) {
        if (i >= 3) throw e;
        await new Promise((r) => setTimeout(r, 1000 * (i + 1)));
      }
    }
  };

  /** One piece as 16 kHz mono 16-bit sound, exactly its length in the playlist. */
  async function pcm(s, maps) {
    const n = Math.round((s.t + s.d) * RATE) - Math.round(s.t * RATE);
    const out = new Int16Array(n);
    let b = await bytes(s.url);
    if (!b) return out;
    if (s.map) {
      if (!maps.has(s.map)) maps.set(s.map, await bytes(s.map));
      const head = maps.get(s.map) || new Uint8Array(0);
      const all = new Uint8Array(head.length + b.length);
      all.set(head);
      all.set(b, head.length);
      b = all;
    } else if (b[0] === 0x47) b = adts(b);
    if (!b) return out;
    let a;
    try {
      a = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
    } catch {
      return out;
    }
    const ch = [];
    for (let c = 0; c < a.numberOfChannels; c++) ch.push(a.getChannelData(c));
    for (let i = 0; i < Math.min(n, a.length); i++) {
      let v = 0;
      for (const x of ch) v += x[i];
      out[i] = Math.max(-1, Math.min(1, v / ch.length)) * 0x7fff;
    }
    return out;
  }

  async function open(id) {
    if (!/^\d{5,20}$/.test(id)) throw new Error('not a broadcast');
    const r = await fetch('https://gql.twitch.tv/gql', {
      method: 'POST',
      credentials: 'omit',
      headers: { 'Client-ID': CLIENT, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        query: 'query($v:ID!){videoPlaybackAccessToken(id:$v,params:{platform:"web",playerBackend:"mediaplayer",playerType:"site"}){value signature}}',
        variables: { v: id },
      }),
    });
    const t = (await r.json()).data.videoPlaybackAccessToken;
    const q = new URLSearchParams({ allow_source: 'true', allow_audio_only: 'true', player: 'twitchweb', sig: t.signature, token: t.value });
    const m = await fetch(`https://usher.ttvnw.net/vod/${id}.m3u8?${q}`, { credentials: 'omit' });
    if (!m.ok) throw new Error('HTTP ' + m.status);
    const lines = (await m.text()).split('\n');
    const i = lines.findIndex((l) => l.startsWith('#EXT-X-STREAM-INF') && /audio_only/.test(l));
    if (i < 0) throw new Error('no audio-only version');
    const url = lines[i + 1].trim();
    const p = await fetch(url, { credentials: 'omit' });
    if (!p.ok) throw new Error('HTTP ' + p.status);
    const segments = parse(await p.text(), url);
    if (!segments.length) throw new Error('empty');
    const maps = new Map();
    return { id, segments, pcm: (s) => pcm(s, maps) };
  }

  SL.TwitchVod = { open, parse, adts };
})(typeof globalThis !== 'undefined' ? globalThis : self);
