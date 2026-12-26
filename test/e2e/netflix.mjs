// Netflix test without a Netflix account: the browser sends www.netflix.com (and a Netflix video
// host) to a local HTTPS server that serves a page built like Netflix's player: you arrive on
// /browse and the player is built in place on /watch/<id>; the subtitle tracks come in the player
// manifest (JSON.parse), the files from a Netflix host; a controls layer covers the picture and
// swallows mouse events; Netflix draws its own subtitles in .player-timedtext; and setting
// video.currentTime directly is an error there (M7375), so seeking has to go through Netflix's API.
// Titles in NEW are played as Netflix's player does since mid-2026: the manifest never passes through
// JSON, the files' addresses (IMSC 1.1) are only in the player's own state, first the chosen track's.
//   npm run build && node test/e2e/netflix.mjs
import { chromium } from 'playwright';
import https from 'node:https';
import http from 'node:http';
import { readFileSync, cpSync, mkdtempSync, rmSync, readdirSync, existsSync, mkdirSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');
const built = process.env.EXT || join(root, 'dist', 'chrome');
const out = join(here, 'out');
mkdirSync(out, { recursive: true });
const longPath = join(here, 'site', 'media', 'clip70.webm');
if (!existsSync(longPath)) {
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=0x26333d:size=640x360:rate=10', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000', '-t', '70', '-c:v', 'libvpx', '-b:v', '100k', '-c:a', 'libopus', longPath]);
}
const clip = readFileSync(longPath);
const esVtt = readFileSync(join(here, 'site', 'subs', 'es.vtt'), 'utf8');
const enVtt = `WEBVTT

00:00:00.200 --> 00:00:02.800
The dog eats bread in the kitchen.

00:00:03.000 --> 00:00:05.500
Where is the library?

00:00:05.800 --> 00:00:08.500
Cats sleep all day.
`;

const TT = 'https://ipv4-c001-test.1.oca.nflxvideo.net';
const MOVIE = '81234567';
const NEW = ['91234567', '91234568']; // two episodes, in the new player
const NEW_LINES = { [NEW[0]]: ['El primer episodio.', 'Sigue el primero.', 'Fin del primero.'], [NEW[1]]: ['El segundo episodio.', 'Sigue el segundo.', 'Fin del segundo.'] };
const imsc = (lines) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<tt:tt xmlns:tt="http://www.w3.org/ns/ttml" xmlns:ttp="http://www.w3.org/ns/ttml#parameter" ttp:tickRate="10000000" ttp:timeBase="media" xml:lang="es"><tt:body><tt:div xml:space="preserve">${lines.map((x, i) => `<tt:p begin="${i * 30000000 + 2000000}t" end="${i * 30000000 + 28000000}t" region="region0" xml:id="subtitle${i}"><tt:span style="style0">${x}</tt:span></tt:p>`).join('')}</tt:div></tt:body></tt:tt>`;

// The player, as Netflix builds it on /watch/<id> (structure and class names as on netflix.com).
const PLAYER = `
<div class="watch-video" data-uia="watch-video" style="position:fixed;inset:0;background:#000">
  <div class="watch-video--player-view" data-uia="watch-video-player-view-minimized" style="position:absolute;inset:0">
    <div data-uia="player" style="position:absolute;inset:0">
      <div data-videoid="${MOVIE}" class="VideoContainer" style="position:absolute;inset:0">
        <div style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center">
          <video src="/media/clip.webm" muted crossorigin="anonymous" style="width:100%;height:100%"></video>
        </div>
      </div>
      <div class="player-timedtext" style="position:absolute;left:0;right:0;bottom:12%;text-align:center;pointer-events:none">
        <div class="player-timedtext-text-container" style="display:inline-block"><span style="font:600 28px sans-serif;color:#fff;text-shadow:0 0 4px #000"></span></div>
      </div>
    </div>
    <div class="nf-controls" style="position:absolute;inset:0;z-index:2">
      <div class="watch-video--back-container" style="position:absolute;left:20px;top:20px"><button data-uia="control-nav-back" aria-label="Back to Browse" style="width:48px;height:48px;color:#fff;background:none;border:0;font:28px sans-serif">&larr;</button></div>
      <div class="watch-video--flag-container" style="position:absolute;right:20px;top:20px"><button data-uia="control-flag" aria-label="Report a problem" style="width:48px;height:48px;color:#fff;background:none;border:0;font:24px sans-serif">&#9873;</button></div>
      <div class="watch-video--bottom-controls-container" style="position:absolute;left:0;right:0;bottom:0;height:96px;opacity:0;background:linear-gradient(transparent,rgba(0,0,0,.7))"><div data-uia="video-title" style="position:absolute;left:120px;bottom:40px;font:600 22px sans-serif">La casa E1 Episodio 1</div></div>
    </div>
  </div>
</div>`;

const PAGE = `<!doctype html><html><head><title>Netflix</title><style>html,body{margin:0;background:#141414;color:#fff;font-family:sans-serif}</style></head><body>
<div id="appMountPoint"><div class="browse" style="padding:40px"><a id="title" href="/watch/${MOVIE}" style="color:#fff">Play La casa</a></div></div>
<script>
const MOVIE = '${MOVIE}', TT = '${TT}', NEW = ${JSON.stringify(NEW)};
const cues = ${JSON.stringify(esVtt)}.split(/\\n\\n/).slice(1).map((b) => { const [t, ...x] = b.trim().split('\\n'); const [a, z] = t.split(' --> ').map((s) => { const [h, m, sec] = s.split(':'); return +h * 3600 + +m * 60 + parseFloat(sec); }); return { a, z, text: x.join(' ') }; });
window.__directSeeks = 0;
window.__apiSeeks = 0;
function buildPlayer() {
  document.getElementById('appMountPoint').innerHTML = ${JSON.stringify(PLAYER)};
  const v = document.querySelector('video');
  // Netflix: setting currentTime yourself is an error (M7375); its own API seeks.
  const desc = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'currentTime');
  let allow = false;
  Object.defineProperty(v, 'currentTime', { get() { return desc.get.call(this); }, set(t) { if (!allow) window.__directSeeks++; else desc.set.call(this, t); }, configurable: true });
  // Netflix's seek lands a moment after it is asked.
  const player = { seek(ms) { window.__apiSeeks++; setTimeout(() => { allow = true; v.currentTime = ms / 1000; allow = false; }, 120); }, getCurrentTime: () => v.currentTime * 1000, play: () => v.play(), pause: () => v.pause() };
  window.netflix = { appContext: { state: { playerApp: { getAPI: () => ({ videoPlayer: { getAllPlayerSessionIds: () => ['watch-' + MOVIE], getVideoPlayerBySessionId: () => player } }) } } } };
  // Netflix's own subtitles.
  const span = document.querySelector('.player-timedtext span');
  v.addEventListener('timeupdate', () => { const t = v.currentTime; const c = cues.find((c) => t >= c.a && t <= c.z); span.textContent = c ? c.text : ''; });
  // The controls layer keeps mouse events to itself.
  for (const t of ['mousemove', 'pointermove']) document.querySelector('.nf-controls').addEventListener(t, (e) => e.stopPropagation());
  const movie = location.pathname.split('/')[2];
  if (NEW.includes(movie)) return newPlayer(movie, player);
  // The manifest arrives through JSON.parse, with every subtitle track.
  JSON.parse(JSON.stringify({ result: { movieId: +MOVIE, timedtexttracks: [
    { language: 'es', languageDescription: 'Español', rawTrackType: 'subtitles', new_track_id: 'T:es', ttDownloadables: { 'webvtt-lssdh-ios8': { urls: [{ url: TT + '/tt/es.vtt' }] } } },
    { language: 'en', languageDescription: 'English', rawTrackType: 'subtitles', new_track_id: 'T:en', ttDownloadables: { 'webvtt-lssdh-ios8': { urls: [{ url: TT + '/tt/en.vtt' }] } } },
    { language: 'es', isForcedNarrative: true, new_track_id: 'T:esf', ttDownloadables: { 'webvtt-lssdh-ios8': { urls: [{ url: TT + '/tt/forced.vtt' }] } } },
    { isNoneTrack: true },
  ] } }));
}
const sessions = {}; // the last episode's stays for a while, as on Netflix
function newPlayer(movie, player) {
  const T = (id, bcp47, displayName, more) => Object.assign({ trackId: movie + ';' + id, bcp47, displayName, rawTrackType: 'SUBTITLES', isNoneTrack: false, isForcedNarrative: false, isImageBased: false }, more);
  const list = [T('off', null, 'Off', { isNoneTrack: true }), T('es', 'es', 'Spanish'), T('en', 'en', 'English', { rawTrackType: 'CLOSEDCAPTIONS' }), T('forced', 'es', 'Spanish', { isForcedNarrative: true }), T('image', 'es', 'Spanish', { isImageBased: true })];
  let chosen = list[1];
  const files = [{ type: 'audio', trackId: movie + ';es', urls: [{ url: TT + '/new/audio/' + movie }] }];
  const address = (t) => files.push({ type: 'timedtext', trackId: t.trackId, urls: [{ url: TT + '/new/' + t.trackId.split(';')[1] + '/' + movie }] });
  setTimeout(() => [list[3], list[4], chosen].forEach(address), 1200);
  let root = { files, bytes: new Uint8Array(8), get broken() { throw new Error('not yet'); } };
  for (let i = 0; i < 11; i++) root = { ['_' + i]: root, list: [i, { i }] };
  root.self = root;
  Object.assign(player, { getMovieId: () => +movie, getTimedTextTrackList: () => list, getTimedTextTrack: () => chosen });
  window.__choose = (n) => { chosen = list[n]; setTimeout(address, 300, chosen); };
  sessions['watch-' + movie] = { player, root };
  const app = window.netflix.appContext.state.playerApp;
  app.getAPI = () => ({ videoPlayer: { getAllPlayerSessionIds: () => Object.keys(sessions), getVideoPlayerBySessionId: (id) => sessions[id].player } });
  app.getState = () => ({ videoPlayer: { cadmiumPlayerRepository: { playersById: Object.fromEntries(Object.entries(sessions).map(([id, x]) => [id, x.root])) } } });
}
document.getElementById('title').addEventListener('click', (e) => { e.preventDefault(); history.pushState({}, '', '/watch/' + MOVIE + '?trackId=1'); setTimeout(buildPlayer, 300); });
if (location.pathname.startsWith('/watch/')) buildPlayer();
</script></body></html>`;

const plain = `<!doctype html><html><body style="margin:0;background:#000"><video src="/media/clip.webm" muted style="width:960px;height:540px;display:block"></video><script>setTimeout(() => fetch('/tt/es.vtt').then((r) => r.text()), 500)</script></body></html>`;

const asked = []; // files of the new player's titles that were fetched
function serve(req, res) {
  const url = req.url;
  if (url.startsWith('/media/')) {
    const m = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
    if (!m) return res.writeHead(200, { 'Content-Type': 'video/webm', 'Accept-Ranges': 'bytes', 'Content-Length': clip.length, 'Access-Control-Allow-Origin': '*' }).end(clip);
    const start = m[1] ? +m[1] : 0;
    const end = m[2] ? Math.min(+m[2], clip.length - 1) : clip.length - 1;
    return res.writeHead(206, { 'Content-Type': 'video/webm', 'Accept-Ranges': 'bytes', 'Content-Range': `bytes ${start}-${end}/${clip.length}`, 'Content-Length': end - start + 1, 'Access-Control-Allow-Origin': '*' }).end(clip.subarray(start, end + 1));
  }
  if (url.startsWith('/new/')) {
    asked.push(url);
    return res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Access-Control-Allow-Origin': '*' }).end(imsc(url.startsWith('/new/es/') ? NEW_LINES[url.split('/')[3]] : ['The wrong file.', 'The wrong file.', 'The wrong file.']));
  }
  if (url.startsWith('/tt/')) {
    const body = url.startsWith('/tt/en') ? enVtt : url.startsWith('/tt/forced') ? 'WEBVTT\n' : esVtt;
    return res.writeHead(200, { 'Content-Type': 'text/vtt', 'Access-Control-Allow-Origin': '*' }).end(body);
  }
  if (req.headers.host && /^127\.0\.0\.1/.test(req.headers.host)) return res.writeHead(200, { 'Content-Type': 'text/html' }).end(plain);
  res.writeHead(200, { 'Content-Type': 'text/html' }).end(PAGE);
}

// A throwaway certificate for the two Netflix names (the browser also ignores certificate errors).
const certDir = mkdtempSync(join(tmpdir(), 'sl-nf-cert-'));
execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=www.netflix.com', '-addext', 'subjectAltName=DNS:www.netflix.com,DNS:ipv4-c001-test.1.oca.nflxvideo.net', '-keyout', join(certDir, 'k.pem'), '-out', join(certDir, 'c.pem')], { stdio: 'ignore' });
const srv = https.createServer({ key: readFileSync(join(certDir, 'k.pem')), cert: readFileSync(join(certDir, 'c.pem')) }, serve);
await new Promise((r) => srv.listen(0, '127.0.0.1', r));
const plainSrv = http.createServer(serve);
await new Promise((r) => plainSrv.listen(0, '127.0.0.1', r));
const sport = srv.address().port;

let failures = 0;
const check = (name, ok, info = '') => {
  console.log(`${ok ? '✔' : '✖'} ${name}${info ? ' — ' + info : ''}`);
  if (!ok) failures++;
};

function chromiumPath() {
  if (process.env.CHROME) return process.env.CHROME;
  const base = join(homedir(), 'Library', 'Caches', 'ms-playwright');
  if (!existsSync(base)) return undefined;
  for (const d of readdirSync(base).filter((n) => /^chromium-\d+$/.test(n)).sort().reverse()) {
    for (const m of readdirSync(join(base, d)).filter((n) => n.startsWith('chrome-mac'))) {
      for (const app of readdirSync(join(base, d, m)).filter((n) => n.endsWith('.app'))) {
        const dir = join(base, d, m, app, 'Contents', 'MacOS');
        const exe = existsSync(dir) && readdirSync(dir)[0];
        if (exe) return join(dir, exe);
      }
    }
  }
  return undefined;
}

const ext = mkdtempSync(join(tmpdir(), 'sl-nf-ext-'));
const profile = mkdtempSync(join(tmpdir(), 'sl-nf-prof-'));
cpSync(built, ext, { recursive: true });
const port = 9800 + Math.floor(Math.random() * 150);
const ctx = await chromium.launchPersistentContext(profile, {
  executablePath: chromiumPath(),
  headless: true,
  viewport: { width: 1100, height: 700 },
  ignoreHTTPSErrors: true,
  ignoreDefaultArgs: ['--disable-extensions'],
  args: [
    '--mute-audio',
    '--enable-unsafe-extension-debugging',
    `--remote-debugging-port=${port}`,
    '--autoplay-policy=no-user-gesture-required',
    '--ignore-certificate-errors',
    `--host-resolver-rules=MAP www.netflix.com:443 127.0.0.1:${sport}, MAP ipv4-c001-test.1.oca.nflxvideo.net:443 127.0.0.1:${sport}`,
  ],
});
// Silent: the computer voice (speechSynthesis) speaks through the system, past --mute-audio.
await ctx.addInitScript(() => {
  if (globalThis.SpeechSynthesis) SpeechSynthesis.prototype.speak = function (u) { setTimeout(() => { try { u.dispatchEvent(new Event('end')); } catch {} }, 30); };
});
try {
  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
  const cdp = await browser.newBrowserCDPSession();
  try {
    await cdp.send('Extensions.loadUnpacked', { path: ext });
  } catch (e) {
    console.log('– skipped: this browser cannot load extensions over CDP (' + String(e.message).slice(0, 80) + ')');
    throw Object.assign(new Error('skip'), { skip: true });
  }
  const sw = ctx.serviceWorkers().find((w) => w.url().includes('/bg/')) || (await ctx.waitForEvent('serviceworker'));
  await sw.evaluate(async () => {
    await self.SL.setSettings({ targetLang: 'es', nativeLang: 'en', onboarded: true });
    await chrome.storage.local.set({ devOpenShadow: true }); // these checks look into the overlay
  });

  // The bar on a plain video page, to compare with.
  const ref = await ctx.newPage();
  await ref.goto(`http://127.0.0.1:${plainSrv.address().port}/`);
  await ref.waitForFunction(() => !!document.querySelector('subling-ui')?.shadowRoot?.querySelector('.sl-top .tb'), null, { timeout: 10000 }).catch(() => {});
  const barActs = (pg) => pg.evaluate(() => [...document.querySelector('subling-ui').shadowRoot.querySelectorAll('.sl-top .tb [data-act]')].map((b) => b.dataset.act));
  const refActs = await barActs(ref).catch(() => []);
  await ref.close();

  // Arrive like a viewer: the browse page, then a title, the player built in place.
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', (e) => errors.push(String(e.message)));
  await p.goto('https://www.netflix.com/browse');
  await p.waitForTimeout(1200);
  await p.click('#title');
  await p.waitForFunction(() => !!document.querySelector('subling-ui')?.shadowRoot?.querySelector('.sl-top .tb'), null, { timeout: 10000 }).catch(() => {});
  const hosts = await p.evaluate(() => document.querySelectorAll('subling-ui').length);
  const acts = await barActs(p).catch(() => []);
  check('the player opened from Browse gets one overlay with the bar', hosts === 1 && acts.length > 5, `${hosts} overlay(s), ${acts.length} buttons`);
  check('the bar has the same buttons as on any other video page', refActs.length > 5 && JSON.stringify(acts) === JSON.stringify(refActs), acts.join(','));

  // Subtitles from the manifest: Spanish to learn, English as the translation, not the forced track.
  await p.evaluate(() => document.querySelector('video').play());
  await p.waitForFunction(() => /perro/.test(document.querySelector('subling-ui')?.shadowRoot?.querySelector('.sl-primary')?.textContent || ''), null, { timeout: 10000 }).catch(() => {});
  const lines = await p.evaluate(() => { const r = document.querySelector('subling-ui').shadowRoot; return { pri: r.querySelector('.sl-primary')?.textContent.trim(), sec: r.querySelector('.sl-secondary')?.textContent.trim() }; });
  check('Spanish subtitles from the Netflix manifest show as the line to learn', /El perro come pan/.test(lines.pri || ''), lines.pri);
  check('English from the manifest shows as the translation', /dog eats bread/.test(lines.sec || ''), lines.sec);
  const nfShown = await p.evaluate(() => { const el = document.querySelector('.player-timedtext'); const cs = getComputedStyle(el); return cs.display !== 'none' && cs.visibility !== 'hidden' && +cs.opacity > 0; });
  check('Netflix’s own subtitles are hidden under ours', !nfShown);

  // The bar wakes when the pointer moves over the picture, although Netflix's controls keep the events.
  await p.mouse.move(5, 5);
  await p.waitForFunction(() => !document.querySelector('subling-ui').shadowRoot.querySelector('.sl-stage.bar-on'), null, { timeout: 8000 }).catch(() => {});
  const asleep = await p.evaluate(() => !document.querySelector('subling-ui').shadowRoot.querySelector('.sl-stage.bar-on'));
  await p.mouse.move(500, 300);
  await p.mouse.move(540, 320);
  await p.waitForTimeout(300);
  const awake = await p.evaluate(() => !!document.querySelector('subling-ui').shadowRoot.querySelector('.sl-stage.bar-on'));
  check('the bar shows while the pointer moves over the picture and hides when it rests', asleep && awake, `asleep ${asleep}, awake ${awake}`);
  const barBox = await p.evaluate(() => { const b = document.querySelector('subling-ui').shadowRoot.querySelector('.sl-top .tb').getBoundingClientRect(); return { top: Math.round(b.top), w: Math.round(b.width) }; });
  check('the bar sits at the top of the picture', barBox.top >= 0 && barBox.top < 80 && barBox.w > 300, JSON.stringify(barBox));
  const corners = await p.evaluate(() => ['[data-uia="control-nav-back"]', '[data-uia="control-flag"]'].map((sel) => { const b = document.querySelector(sel).getBoundingClientRect(); const hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); return hit && hit.closest(sel) ? 'netflix' : hit ? hit.tagName.toLowerCase() : 'none'; }));
  check('Netflix’s back arrow and report flag stay clickable beside the bar', corners.every((c) => c === 'netflix'), corners.join(', '));
  await p.screenshot({ path: join(out, 'netflix-bar.png') }).catch(() => {});
  // Netflix's own controls along the bottom (timeline, buttons, episode title), as tall as when
  // paused in a big window: the line moves up above them while they show, and back when they fade.
  const subsBottom = () => p.evaluate(() => Math.round(document.querySelector('subling-ui').shadowRoot.querySelector('.sl-subs').getBoundingClientRect().bottom));
  const low = await subsBottom();
  const ctlTop = await p.evaluate(() => { const c = document.querySelector('.watch-video--bottom-controls-container'); c.style.height = '200px'; c.style.opacity = '1'; return Math.round(c.getBoundingClientRect().top); });
  await p.mouse.move(520, 300);
  await p.waitForTimeout(700);
  const lifted = await subsBottom();
  await p.screenshot({ path: join(out, 'netflix-controls.png') }).catch(() => {});
  check('the line moves up above Netflix’s controls while they show', lifted <= ctlTop && lifted < low, JSON.stringify({ low, lifted, ctlTop }));
  await p.evaluate(() => (document.querySelector('.watch-video--bottom-controls-container').style.opacity = '0'));
  await p.waitForTimeout(700);
  const back = await subsBottom();
  check('…and back down when they fade', back === low, JSON.stringify({ low, back }));

  // The flag opens the language menu.
  await p.evaluate(() => document.querySelector('subling-ui').shadowRoot.querySelector('.sl-top [data-act=lang]').click());
  await p.waitForTimeout(300);
  const langMenu = await p.evaluate(() => { const t = document.querySelector('subling-ui').shadowRoot.querySelector('.sl-top .tpop'); return !!t && !t.hidden && t.querySelectorAll('[data-code]').length; });
  check('the flag opens the language menu', langMenu > 3, `${langMenu} languages`);
  await p.keyboard.press('Escape');

  // Line keys seek through Netflix's own player (setting currentTime there is an error).
  await p.mouse.move(5, 650);
  await p.evaluate(() => { window.__apiSeeks = 0; window.__directSeeks = 0; });
  await p.waitForFunction(() => document.querySelector('video').currentTime > 3.2, null, { timeout: 8000 }).catch(() => {});
  await p.keyboard.press('a');
  await p.waitForTimeout(600);
  await p.keyboard.press('s');
  await p.waitForTimeout(600);
  await p.keyboard.press('d');
  await p.waitForTimeout(600);
  const seeks = await p.evaluate(() => ({ api: window.__apiSeeks, direct: window.__directSeeks }));
  check('previous / replay / next line seek through Netflix’s player, never currentTime', seeks.api >= 3 && seeks.direct === 0, JSON.stringify(seeks));
  // Stop after lines: the next line (D) plays; the seek across the end of the line before is no stop.
  await sw.evaluate(() => self.SL.setSettings({ playMode: 'hybrid' }));
  await p.waitForTimeout(300);
  await p.evaluate(() => { window.netflix.appContext.state.playerApp.getAPI().videoPlayer.getVideoPlayerBySessionId().seek(2000); document.querySelector('video').play(); });
  await p.waitForTimeout(400);
  await p.keyboard.press('d');
  await p.waitForTimeout(900);
  const nextPlays = await p.evaluate(() => { const v = document.querySelector('video'); return { t: +v.currentTime.toFixed(2), paused: v.paused, line: document.querySelector('subling-ui').shadowRoot.querySelector('.sl-primary').textContent }; });
  check('Stop after lines: the next line key plays the next line on Netflix', !nextPlays.paused && nextPlays.t > 3 && /biblioteca/.test(nextPlays.line), JSON.stringify(nextPlays));
  await p.evaluate(() => document.querySelector('video').pause());
  await sw.evaluate(() => self.SL.setSettings({ playMode: 'default' }));

  // Full screen: Netflix puts its .watch-video element in full screen; the bar goes with it.
  await p.evaluate(() => document.querySelector('.watch-video').requestFullscreen()).catch(() => {});
  await p.waitForTimeout(800);
  const fs = await p.evaluate(() => ({ fs: !!document.fullscreenElement, inside: !!document.fullscreenElement && !!document.fullscreenElement.querySelector('subling-ui') }));
  await p.mouse.move(500, 300);
  await p.mouse.move(520, 310);
  await p.waitForTimeout(300);
  const fsBar = await p.evaluate(() => !!document.querySelector('subling-ui').shadowRoot.querySelector('.sl-stage.bar-on .sl-top .tb'));
  check('in full screen the overlay and its bar stay on top of the picture', fs.fs && fs.inside && fsBar, JSON.stringify({ ...fs, bar: fsBar }));
  await p.evaluate(() => document.exitFullscreen()).catch(() => {});

  // Next episode: Netflix replaces the player in place on a new /watch/<id>.
  await p.evaluate(() => { history.pushState({}, '', '/watch/81234568'); document.getElementById('appMountPoint').innerHTML = ''; });
  await p.waitForTimeout(500);
  await p.evaluate(() => buildPlayer());
  await p.waitForTimeout(2500);
  await p.mouse.move(500, 300);
  await p.mouse.move(530, 320);
  await p.waitForTimeout(300);
  const next = await p.evaluate(() => ({ n: document.querySelectorAll('subling-ui').length, bar: !!document.querySelector('subling-ui').shadowRoot.querySelector('.sl-stage.bar-on .sl-top .tb') }));
  check('the next episode’s player gets the bar again', next.n === 1 && next.bar, JSON.stringify(next));
  // The site's own subtitles are hidden, and so are common players' caption layers (ARTE has its own entry but uses video.js).
  const hideCss = await p.evaluate(() => (document.getElementById('subling-hide-native') || {}).textContent || '');
  check('Netflix’s own subtitles are hidden, with the common players’ caption layers', /player-timedtext/.test(hideCss) && /\.vjs-text-track-display/.test(hideCss) && /video::cue/.test(hideCss), hideCss.slice(0, 160));
  await p.close();

  // The player since mid-2026: the chosen track is read from the player's state.
  const q = await ctx.newPage();
  q.on('pageerror', (e) => errors.push(String(e.message)));
  const until = async (fn, ms = 10000) => { for (const t0 = Date.now(); Date.now() - t0 < ms; await q.waitForTimeout(100)) if (await fn()) return true; return false; };
  const line = () => q.evaluate(() => document.querySelector('subling-ui')?.shadowRoot?.querySelector('.sl-primary')?.textContent.trim() || '');
  await q.goto(`https://www.netflix.com/watch/${NEW[0]}`);
  await q.evaluate(() => { const v = document.querySelector('video'); v.loop = true; v.play(); });
  await until(async () => /primer/.test(await line()));
  check('new player: the chosen track’s file is read whole', /primer/.test(await line()), `${await line()} — ${asked.join(' ')}`);
  check('new player: forced, picture and sound files are left alone', asked.length === 1 && asked[0] === `/new/es/${NEW[0]}`, asked.join(' '));
  await q.evaluate(() => window.__choose(2));
  check('new player: a track chosen later in Netflix’s menu is added', await until(() => asked.includes(`/new/en/${NEW[0]}`)), asked.join(' '));
  const n = asked.length;
  await q.evaluate((id) => { history.pushState({}, '', '/watch/' + id); document.getElementById('appMountPoint').innerHTML = ''; }, NEW[1]);
  await q.waitForTimeout(1000);
  await q.evaluate(() => { buildPlayer(); const v = document.querySelector('video'); v.loop = true; v.play(); });
  await until(async () => /segundo/.test(await line()));
  check('new player: the next episode gets its own lines, never the last one’s', /segundo/.test(await line()) && asked.slice(n).every((u) => u.endsWith(NEW[1])), `${await line()} — ${asked.slice(n).join(' ')}`);
  check('no page errors', !errors.length, errors.slice(0, 3).join(' | '));
} catch (e) {
  if (!e.skip) {
    console.error(e);
    failures++;
  }
} finally {
  await ctx.close().catch(() => {});
  srv.close();
  plainSrv.close();
  for (const d of [ext, profile, certDir]) rmSync(d, { recursive: true, force: true });
}
if (failures) {
  console.log(`\n${failures} Netflix check(s) failed`);
  process.exit(1);
}
console.log('\nAll Netflix checks passed');
