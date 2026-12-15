// Live check of language support (needs network). Loads the background scripts
// (net, translate, dict) and the tokenizer into this Node process the way test/load.mjs does,
// then, for each language, checks tokenization, word keys, word lookup (Google, or the
// MyMemory/Wiktionary fallback when Google refuses us), English Wiktionary, Tatoeba examples,
// readings/romanization, Google TTS, batch translation, word glosses and grammatical gender
// (and frequency ranks with FREQ=1). With Google refusing (BLOCK_GOOGLE=1) Microsoft's free
// translator answers translations, lookups, batches and glosses.
//
//   node test/e2e/languages.mjs              all languages
//   node test/e2e/languages.mjs ja ko fr     only these
//   BLOCK_GOOGLE=1 node test/e2e/languages.mjs   pretend Google answers with its captcha page
//                                                (exercises the fallbacks; spends MyMemory quota)
//   CODES=1 node test/e2e/languages.mjs      also verify every Tatoeba code in SL.LANGS
//   NOCACHE=1 node test/e2e/languages.mjs    ignore the on-disk response cache
//   FREQ=1 node test/e2e/languages.mjs       also download each language's frequency list (~0.5 MB each)
//
// Requests run one at a time with a short pause; successful responses are cached in
// test/e2e/out/.languages-cache.json so reruns don't hit the services again.
// Results: test/e2e/out/languages.md (languages-fallback.md with BLOCK_GOOGLE=1)
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInThisContext } from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const src = join(here, '..', '..', 'src');
const outDir = join(here, 'out');
mkdirSync(outDir, { recursive: true });
const cacheFile = join(outDir, '.languages-cache.json');
const BLOCK = !!process.env.BLOCK_GOOGLE;
const GOOGLE_TR = /^https:\/\/(translate\.googleapis\.com|translate\.google\.com\/translate_a|clients5\.google\.com)\//;

// ---------- polite, cached fetch ----------
const diskCache = !process.env.NOCACHE && existsSync(cacheFile) ? JSON.parse(readFileSync(cacheFile, 'utf8')) : {};
const realFetch = globalThis.fetch;
let lastAt = 0;
let netCount = 0;
let googleRefused = false;
const hosts = {};
const UA = 'Subling-language-check/1.0 (+https://github.com/dynnx/subling)';
// Bing's translator page only answers browsers; in the extension the browser sends its own.
const BROWSER_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const NO_DISK = /^https:\/\/(raw\.githubusercontent\.com|www\.bing\.com\/translator)/; // big lists, per-session tokens
globalThis.fetch = async (url, opts = {}) => {
  url = String(url);
  const host = new URL(url).host;
  if (BLOCK && GOOGLE_TR.test(url)) {
    hosts[host + ' (simulated block)'] = (hosts[host + ' (simulated block)'] || 0) + 1;
    return new Response('<HTML>302 Moved</HTML>', { status: 302, headers: { location: 'https://www.google.com/sorry/index', 'content-type': 'text/html' } });
  }
  const method = (opts.method || 'GET').toUpperCase();
  const key = method + ' ' + url + (opts.body ? ' ' + opts.body : '');
  const hit = NO_DISK.test(url) ? null : diskCache[key];
  if (hit) return new Response(Buffer.from(hit.b64, 'base64'), { status: hit.status, headers: { 'content-type': hit.type } });
  // Once Google has shown us its captcha page, don't ask it again in this run.
  if (GOOGLE_TR.test(url) && googleRefused) return new Response('<HTML>302 Moved</HTML>', { status: 302, headers: { location: 'https://www.google.com/sorry/index', 'content-type': 'text/html' } });
  const wait = 350 - (Date.now() - lastAt);
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastAt = Date.now();
  netCount++;
  hosts[host] = (hosts[host] || 0) + 1;
  const headers = Object.assign({ 'User-Agent': /^https:\/\/www\.bing\.com\//.test(url) ? BROWSER_UA : UA }, opts.headers || {});
  const res = await realFetch(url, Object.assign({}, opts, { headers }));
  if (GOOGLE_TR.test(url) && (res.status === 429 || (res.status >= 300 && res.status < 400))) googleRefused = true;
  const buf = Buffer.from(await res.arrayBuffer());
  const type = res.headers.get('content-type') || '';
  // Only cache real data (not captcha pages or quota warnings).
  if (res.ok && !NO_DISK.test(url) && !/bing\.com\/t(translate|lookup)v3/.test(url) && !/html/i.test(type) && !/MYMEMORY WARNING|ALL AVAILABLE FREE/i.test(buf.toString('utf8', 0, 600)))
    diskCache[key] = { status: res.status, type, b64: buf.toString('base64') };
  const h = { 'content-type': type };
  if (res.headers.get('location')) h.location = res.headers.get('location');
  return new Response(res.status === 204 || res.status === 304 ? null : buf, { status: res.status, headers: h });
};
globalThis.btoa = globalThis.btoa || ((s) => Buffer.from(s, 'binary').toString('base64'));

// ---------- load the extension scripts ----------
globalThis.chrome = {
  storage: {
    sync: { get: async () => ({ settings: { translator: 'google' } }), set: async () => {} },
    local: { get: async () => ({}), set: async () => {} },
    onChanged: { addListener() {} },
  },
  runtime: { sendMessage() {}, onMessage: { addListener() {} } },
};
globalThis.indexedDB = undefined; // frequency lists stay in memory here
for (const f of ['shared/langs.js', 'shared/settings.js', 'bg/net.js', 'bg/pinyin-data.js', 'bg/pinyin.js', 'bg/slang-data.js', 'bg/slang.js', 'bg/translate.js', 'bg/dict.js', 'content/tokenize.js', 'content/kana.js'])
  runInThisContext(readFileSync(join(src, f), 'utf8'), { filename: f });
const SL = globalThis.SL;

// ---------- samples ----------
// s: two sentences, each with words that must come out as tokens (must) and keys (keys: [text, key]).
// w: a word for Google/Wiktionary/Tatoeba. r: words whose reading/romanization is checked.
const L = {
  es: { s: [['¿Dónde está el baño? ¡Dámelo ya!', ['Dónde', 'está', 'baño', 'Dámelo']], ['Tengo 25 años, Señor.', ['Tengo', 'años', 'Señor']]], w: 'casas', keys: [['Señor', 'señor'], ['don’t', "don't"]] },
  fr: { s: [["L'homme qu'il a vu n'était pas là.", ['homme', 'il', 'était', 'là']], ["Aujourd'hui, dis-le-moi : est-ce vrai ?", ["Aujourd'hui", 'dis', 'le', 'moi', 'est', 'ce', 'vrai']]], w: 'maison' },
  de: { s: [['Die Donaudampfschifffahrtsgesellschaft fährt um 8 Uhr.', ['Donaudampfschifffahrtsgesellschaft', 'fährt', 'Uhr']], ['Ich weiß nicht, ob er schon gemacht hat.', ['weiß', 'nicht', 'gemacht']]], w: 'Häuser', keys: [['STRAßE', 'straße'], ['Häuser', 'häuser']] },
  it: { s: [["L'amico dell'uomo è arrivato all'una.", ['amico', 'uomo', 'arrivato', 'una']], ["Dov'è il telefono? C'è qualcuno?", ['è', 'telefono', 'qualcuno']]], w: 'casa' },
  pt: { s: [['Dá-me o livro, por favor!', ['Dá', 'me', 'livro', 'favor']], ['Ele disse-lhe que não viria amanhã. Guarda-chuva!', ['disse', 'lhe', 'não', 'amanhã', 'Guarda-chuva']]], w: 'casa' },
  ca: { s: [["L'home d'aquí s'ha anat a casa.", ['home', 'aquí', 'ha', 'anat', 'casa']], ['No m\'agrada gens; dóna-m\'ho!', ['agrada', 'gens', 'dóna', 'ho']]], w: 'casa' },
  nl: { s: [['Ik heb gisteren koffie gedronken.', ['heb', 'gisteren', 'koffie', 'gedronken']], ['Het ziekenhuis is vlakbij het station.', ['ziekenhuis', 'vlakbij', 'station']]], w: 'huis' },
  sv: { s: [['Jag har inte sett honom på länge.', ['Jag', 'sett', 'länge']], ['Sjukhuset ligger nära järnvägsstationen.', ['Sjukhuset', 'järnvägsstationen']]], w: 'hus' },
  no: { s: [['Jeg har ikke sett ham på lenge.', ['Jeg', 'sett', 'lenge']], ['Sykehuset ligger nær jernbanestasjonen.', ['Sykehuset', 'jernbanestasjonen']]], w: 'hus' },
  da: { s: [['Jeg har ikke set ham i lang tid.', ['Jeg', 'set', 'tid']], ['Hospitalet ligger tæt på banegården.', ['Hospitalet', 'tæt', 'banegården']]], w: 'hus' },
  fi: { s: [['Talossani on kolme huonetta.', ['Talossani', 'kolme', 'huonetta']], ['Menemmekö huomenna kauppaan?', ['Menemmekö', 'huomenna', 'kauppaan']]], w: 'talo' },
  pl: { s: [['Gdzie jest najbliższy przystanek?', ['Gdzie', 'najbliższy', 'przystanek']], ['Wczoraj poszedłem do sklepu.', ['Wczoraj', 'poszedłem', 'sklepu']]], w: 'dom' },
  cs: { s: [['Kde je nejbližší zastávka?', ['Kde', 'nejbližší', 'zastávka']], ['Včera jsem šel do obchodu.', ['Včera', 'šel', 'obchodu']]], w: 'dům' },
  ro: { s: [['Unde e stația de autobuz?', ['Unde', 'stația', 'autobuz']], ['Mi-a spus că nu vine mâine.', ['Mi', 'a', 'spus', 'că', 'mâine']]], w: 'casă' },
  hu: { s: [['Hol van a legközelebbi megálló?', ['Hol', 'legközelebbi', 'megálló']], ['Tegnap elmentem a boltba.', ['Tegnap', 'elmentem', 'boltba']]], w: 'ház' },
  tr: { s: [["İstanbul'a yarın gidiyorum.", ['İstanbul', 'yarın', 'gidiyorum']], ['Işık ılık ama iyi değil.', ['Işık', 'ılık', 'iyi', 'değil']]], w: 'ev', keys: [['IŞIK', 'ışık'], ['İYİ', 'iyi']] },
  el: { s: [['Πού είναι ο σταθμός;', ['Πού', 'είναι', 'σταθμός']], ['Ο λόγος είναι απλός.', ['λόγος', 'απλός']]], w: 'σπίτι', keys: [['ΛΟΓΟΣ', 'λογος']], r: ['σπίτι'] },
  ru: { s: [['Всё будет хорошо, не волнуйся!', ['Всё', 'будет', 'хорошо', 'волнуйся']], ['Где находится ближайшая станция метро?', ['Где', 'находится', 'станция', 'метро']]], w: 'дом', keys: [['моло́ко', 'молоко']], r: ['дом'] },
  uk: { s: [["Я не знаю, де м'ясо.", ['знаю', "м'ясо"]], ['Де знаходиться найближча станція?', ['знаходиться', 'станція']]], w: 'будинок', r: ['будинок'] },
  bg: { s: [['Къде е най-близката спирка?', ['Къде', 'най-близката', 'спирка']], ['Вчера отидох до магазина.', ['Вчера', 'отидох', 'магазина']]], w: 'къща', keys: [['ѝ', 'ѝ']], r: ['къща'] },
  sr: { s: [['Где је најближа станица?', ['Где', 'најближа', 'станица']], ['Juče sam išao u prodavnicu.', ['Juče', 'išao', 'prodavnicu']]], w: 'кућа', r: ['кућа'] },
  hr: { s: [['Gdje je najbliža stanica?', ['Gdje', 'najbliža', 'stanica']], ['Jučer sam išao u trgovinu.', ['Jučer', 'išao', 'trgovinu']]], w: 'kuća' },
  ar: { s: [['أين أقرب محطة؟', ['أين', 'أقرب', 'محطة']], ['ذَهَبْتُ إلى المـــدرسة بالأمس.', ['ذَهَبْتُ', 'إلى', 'بالأمس']]], w: 'بيت', keys: [['ذَهَبْتُ', 'ذهبت'], ['المـــدرسة', 'المدرسة']], r: ['بيت'] },
  he: { s: [['אֲנִי לֹא יוֹדֵעַ.', ['אֲנִי', 'לֹא', 'יוֹדֵעַ']], ['איפה התחנה הקרובה?', ['איפה', 'התחנה', 'הקרובה']]], w: 'בית', keys: [['אֲנִי', 'אני'], ['יוֹדֵעַ', 'יודע']] },
  fa: { s: [['نزدیک‌ترین ایستگاه کجاست؟', ['نزدیک‌ترین', 'ایستگاه', 'کجاست']], ['من می‌خواهم به خانه بروم.', ['می‌خواهم', 'خانه', 'بروم']]], w: 'خانه', keys: [['كتاب', 'کتاب'], ['يك', 'یک']], r: ['خانه'] },
  ur: { s: [['قریب ترین اسٹیشن کہاں ہے؟', ['قریب', 'اسٹیشن', 'کہاں']], ['میں گھر جانا چاہتا ہوں۔', ['گھر', 'جانا', 'چاہتا']]], w: 'گھر', r: ['گھر'] },
  hi: { s: [['सबसे नज़दीकी स्टेशन कहाँ है?', ['सबसे', 'नज़दीकी', 'स्टेशन', 'कहाँ']], ['मैं घर जाना चाहता हूँ।', ['मैं', 'घर', 'जाना', 'चाहता', 'हूँ']]], w: 'घर', r: ['घर'] },
  bn: { s: [['সবচেয়ে কাছের স্টেশন কোথায়?', ['সবচেয়ে', 'কাছের', 'স্টেশন', 'কোথায়']], ['আমি বাড়ি যেতে চাই।', ['আমি', 'বাড়ি', 'যেতে', 'চাই']]], w: 'বাড়ি' },
  ta: { s: [['அருகிலுள்ள நிலையம் எங்கே?', ['நிலையம்', 'எங்கே']], ['நான் வீட்டிற்கு போக விரும்புகிறேன்.', ['நான்', 'வீட்டிற்கு', 'போக']]], w: 'வீடு' },
  th: { s: [['สถานีที่ใกล้ที่สุดอยู่ที่ไหน', ['สถานี', 'ใกล้']], ['ฉันอยากกลับบ้าน', ['ฉัน', 'อยาก', 'กลับ', 'บ้าน']]], w: 'บ้าน', r: ['บ้าน'] },
  vi: { s: [['Nhà ga gần nhất ở đâu?', ['Nhà', 'ga', 'gần', 'nhất', 'đâu']], ['Tôi muốn về nhà.', ['Tôi', 'muốn', 'về', 'nhà']]], w: 'nhà' },
  id: { s: [['Di mana stasiun terdekat?', ['mana', 'stasiun', 'terdekat']], ['Saya ingin pulang ke rumah.', ['Saya', 'ingin', 'pulang', 'rumah']]], w: 'rumah' },
  ms: { s: [['Di manakah stesen yang terdekat?', ['manakah', 'stesen', 'terdekat']], ['Saya mahu pulang ke rumah.', ['Saya', 'mahu', 'pulang', 'rumah']]], w: 'rumah' },
  tl: { s: [['Nasaan ang pinakamalapit na istasyon?', ['Nasaan', 'pinakamalapit', 'istasyon']], ['Gusto kong umuwi sa bahay.', ['Gusto', 'kong', 'umuwi', 'bahay']]], w: 'bahay' },
  ja: { s: [['私は毎日日本語を勉強しています。', ['私', 'は', '毎日', '日本語', 'を', '勉強', 'しています']], ['昨日、寿司を食べました。行かない？', ['昨日', '寿司', '食べました', '行かない']]], w: '家', keys: [['ｶﾀｶﾅ', 'カタカナ'], ['ＡＢＣ', 'abc']], r: ['勉強', '大きい', '食べる', '東京', '学校', '食べました'] },
  zh: { s: [['我们今天去学校学习中文。', ['我们', '今天', '学校', '学习', '中文']], ['你吃饭了吗？', ['你', '吃饭', '吗']]], w: '学习', keys: [['ＡＢＣ中文', 'abc中文']], r: ['学习', '中文'] },
  yue: { s: [['我哋今日去學校。', ['今日', '學校']], ['你食咗飯未呀？', ['你']]], w: '學校', r: ['學校'] },
  'zh-TW': { s: [['我們今天去圖書館學習中文。', ['我們', '今天', '圖書館', '學習', '中文']], ['你吃飯了嗎？', ['你', '吃飯', '嗎']]], w: '學習', keys: [['學習', '學習']], r: ['學習'] },
  ko: { s: [['저는 학교에 가요.', ['저', '는', '학교', '에', '가요']], ['한국어를 공부하는 것이 재미있어요!', ['한국어', '를', '공부하는', '것', '이', '재미있어요']]], w: '집', r: ['학교', '집'] },
  sw: { s: [['Kituo cha karibu kiko wapi?', ['Kituo', 'karibu', 'wapi']], ['Ninataka kwenda nyumbani.', ['Ninataka', 'kwenda', 'nyumbani']]], w: 'nyumba' },
  mn: { s: [['Хамгийн ойрын буудал хаана байна?', ['Хамгийн', 'ойрын', 'буудал', 'хаана']], ['Би гэртээ харимаар байна.', ['гэртээ', 'харимаар']]], w: 'гэр', r: ['гэр'] },
  ka: { s: [['სად არის სადგური?', ['სად', 'არის', 'სადგური']], ['მე მინდა სახლში წასვლა.', ['მინდა', 'სახლში', 'წასვლა']]], w: 'სახლი', r: ['სახლი'] },
  hy: { s: [['Որտե՞ղ է կայարանը։', ['կայարանը']], ['Ես ուզում եմ տուն գնալ։', ['ուզում', 'տուն', 'գնալ']]], w: 'տուն', keys: [['Որտե՞ղ', 'որտեղ']], r: ['տուն'] },
  km: { s: [['ខ្ញុំចង់ទៅផ្ទះ', ['ខ្ញុំ', 'ផ្ទះ']], ['សួស្តី! អ្នកសុខសប្បាយទេ?', ['សួស្តី']]], w: 'ផ្ទះ' },
  lo: { s: [['ຂ້ອຍຢາກກັບບ້ານ', ['ຂ້ອຍ', 'ຢາກ']], ['ສະບາຍດີ!', ['ສະບາຍດີ']]], w: 'ເຮືອນ' },
  my: { s: [['ကျွန်တော်အိမ်ပြန်ချင်တယ်', ['ကျွန်တော်', 'အိမ်']], ['မင်္ဂလာပါ။', ['မင်္ဂလာ']]], w: 'အိမ်' },
};
const WANT = process.argv.slice(2);
const langs = Object.keys(L).filter((l) => !WANT.length || WANT.includes(l));

// Expected romanization shapes (letters only, Latin script) and Japanese readings.
const JA_READ = { 勉強: 'べんきょう', 大きい: 'おおきい', 食べる: 'たべる', 東京: 'とうきょう', 学校: 'がっこう', 食べました: 'たべました' };

const results = [];
const short = (s, n = 60) => String(s == null ? '' : s).replace(/\s+/g, ' ').replace(/\|/g, '/').slice(0, n);
function rec(lang, check, ok, sample) {
  results.push({ lang, check, ok, sample: short(sample, 90) });
  console.log(`${ok === null ? '·' : ok ? '✔' : '✖'} ${lang.padEnd(6)} ${check.padEnd(11)} ${short(sample, 110)}`);
}
async function attempt(lang, check, fn) {
  try {
    const [ok, sample] = await fn();
    rec(lang, check, ok, sample);
  } catch (e) {
    // Google has no voice for some languages: the page then uses the browser's own speech.
    if (check === 'tts' && /No Google voice/.test(e && e.message)) rec(lang, check, null, (e.message || '') + ' (browser speech used instead)');
    else rec(lang, check, false, 'error: ' + (e && e.message));
  }
}

const NOT_WORD = /^[\p{N}\p{P}\p{S}\s]+$/u;
for (const lang of langs) {
  const cfg = L[lang];
  // Cached Google answers are replayed for every language; the back-off state only matters
  // for live requests (googleRefused above).
  for (const h of ['google', 'google.web', 'google.dict', 'wiktionary']) await SL.net.unblock(h);
  const code = SL.normLang(lang);

  // 1. tokenization
  for (const [i, [sentence, must]] of cfg.s.entries()) {
    await attempt(lang, 'tokens ' + (i + 1), async () => {
      const toks = SL.tokenize(sentence, code);
      const words = toks.filter((t) => t.w);
      const texts = words.map((t) => t.t);
      const missing = must.filter((m) => !texts.includes(m));
      const junk = words.filter((t) => NOT_WORD.test(t.t));
      const offsetsOk = toks.every((t) => sentence.slice(t.i, t.i + t.t.length) === t.t);
      const keysOk = words.every((t) => t.k && t.k === SL.normWord(t.t, code));
      const ok = !missing.length && !junk.length && offsetsOk && keysOk;
      return [ok, texts.join(' / ') + (missing.length ? `  [missing: ${missing.join(', ')}]` : '') + (junk.length ? '  [junk]' : '') + (offsetsOk ? '' : '  [offsets]') + (keysOk ? '' : '  [keys]')];
    });
  }
  if (cfg.keys) {
    await attempt(lang, 'keys', async () => {
      const fold = SL.wordKey || SL.normWord;
      const bad = cfg.keys.filter(([w, k]) => fold(w, code) !== k);
      return [!bad.length, cfg.keys.map(([w]) => `${w}→${fold(w, code)}`).join(', ') + (bad.length ? `  [want ${bad.map((b) => b[1]).join(', ')}]` : '')];
    });
  }

  // 2. word lookup (Google, or MyMemory + Wiktionary when Google refuses us)
  await attempt(lang, 'lookup', async () => {
    const g = await SL.dict.googleWord(cfg.w, code, 'en');
    const ok = !!g.translation && g.translation.toLowerCase() !== cfg.w.toLowerCase();
    const pos = g.dict.map((d) => (d.pos ? d.pos + ':' : '') + d.terms.slice(0, 2).join(',')).join('; ');
    return [ok, `[${g.via}] ${cfg.w} = ${g.translation}${g.translit ? ' [' + g.translit + ']' : ''}${pos ? ' · ' + pos : ''}${g.base ? ' · base ' + g.base : ''}${g.note ? ' · “' + g.note + '”' : ''}`];
  });

  // 3. Wiktionary
  await attempt(lang, 'wiktionary', async () => {
    const w = await SL.dict.wiktionary(cfg.w, code);
    const first = w.entries[0];
    return [w.entries.length > 0, w.entries.length ? `${w.word !== cfg.w ? w.word + ' · ' : ''}${first.pos}: ${first.defs[0].text}` : `no ${SL.wiktionaryKey(code)} section`];
  });

  // 3b. Jisho (Japanese)
  if (code === 'ja') {
    await attempt(lang, 'jisho', async () => {
      const j = await SL.dict.jisho('食べました');
      const top = j[0] || {};
      return [top.word === '食べる', `食べました → ${top.word} (${top.reading}) ${top.jlpt ? top.jlpt.join(',') : ''} · ${(top.senses || [])[0] ? top.senses[0].defs.slice(0, 2).join('; ') : ''}`];
    });
  }

  // 4. Tatoeba
  await attempt(lang, 'tatoeba', async () => {
    const t3 = SL.langInfo(code).t3;
    const rows = await SL.dict.tatoeba(cfg.w, code, 'en');
    const withTr = rows.filter((r) => r.translation);
    return [rows.length > 0, `${t3}: ${rows.length} (${withTr.length} with English)` + (rows[0] ? ` · ${rows[0].text} = ${rows[0].translation}` : '')];
  });

  // 5. readings / romanization — the same call the background "readings" message makes
  if (cfg.r) {
    await attempt(lang, 'reading', async () => {
      const got = [];
      let ok = true;
      for (const w of cfg.r) {
        const res = await SL.translate(w, code, 'en', { translit: true, provider: 'google' });
        const tr = res.translit || '';
        if (code === 'ja') {
          const h = SL.kana.toHiragana(tr, w);
          if (h !== JA_READ[w]) ok = false;
          got.push(`${w}=${tr}→${h}`);
        } else {
          if (!tr || !/[a-z]/i.test(tr)) ok = false;
          got.push(`${w}=${tr || '∅'}`);
        }
        got[got.length - 1] += res.via && res.via !== 'google' ? ` (${res.via === 'local' ? 'no Google' : res.via})` : '';
      }
      return [ok, got.join(', ')];
    });
  }

  // 6. TTS
  await attempt(lang, 'tts', async () => {
    const b64 = await SL.dict.ttsAudio(cfg.w, code);
    const head = Buffer.from(b64.slice(0, 8), 'base64');
    const mp3 = head[0] === 0x49 || (head[0] === 0xff && (head[1] & 0xe0) === 0xe0);
    return [b64.length > 1000 && mp3, `${Math.round((b64.length * 3) / 4 / 1024)} KB ${mp3 ? 'mp3' : 'not mp3'}`];
  });

  // 7. batch translation keeps line count (one request when the joined text splits back cleanly)
  await attempt(lang, 'batch', async () => {
    const lines = BLOCK ? [cfg.s[1][0], cfg.w] : [cfg.s[0][0], cfg.s[1][0], cfg.w];
    const before = netCount;
    const out = await SL.translateBatch(lines, code, 'en');
    const ok = out.length === lines.length && out.every((x) => x && x.trim());
    const reqs = netCount - before;
    return [ok, `${out.filter(Boolean).length}/${lines.length} lines${reqs > 1 ? ` (${reqs} requests)` : ''} · ${out.join(' ¦ ')}`];
  });

  // 8. glosses above subtitle words: one request for the sentence's words
  await attempt(lang, 'glosses', async () => {
    const words = SL.tokenize(cfg.s[0][0], code).filter((t) => t.w).map((t) => t.t);
    const before = netCount;
    const g = await SL.glosses(words, code, 'en');
    const keys = words.map((w) => SL.normWord(w, code));
    const got = keys.filter((k) => g[k]);
    const reqs = netCount - before;
    // a few words (particles, names) rightly have no gloss
    return [got.length >= Math.ceil(keys.length / 2) && reqs <= 6, `${got.length}/${keys.length}${reqs ? ` (${reqs} requests)` : ''} · ${keys.map((k) => `${k}=${g[k] || '∅'}`).join(', ')}`];
  });

  // 9. grammatical gender (languages with noun gender)
  const GENDER = { es: 'f', fr: 'f', it: 'f', pt: 'f', ca: 'f', de: 'n', nl: 'n', sv: 'n', no: 'n', da: 'n', ro: 'f' };
  if (GENDER[code]) {
    await attempt(lang, 'gender', async () => {
      const g = await SL.dict.gender(code, [cfg.w]);
      const v = g[cfg.w];
      return [v === GENDER[code], `${cfg.w}: ${v === undefined ? 'not asked' : v || 'none'}`];
    });
  }

  // 10. frequency ranks (FREQ=1: downloads the language's list once)
  if (process.env.FREQ && SL.dict.freqUrl(code)) {
    await attempt(lang, 'freq', async () => {
      const words = SL.tokenize(cfg.s[0][0], code).filter((t) => t.w).map((t) => t.t);
      const r = await SL.dict.freq(code, words);
      const ranked = words.filter((w) => r.ranks[w]);
      return [!r.unavailable && ranked.length >= Math.ceil(words.length / 2), words.map((w) => `${w}=${r.ranks[w] || '–'}`).join(', ')];
    });
  }

  writeFileSync(cacheFile, JSON.stringify(diskCache));
}

// ---------- Tatoeba codes (CODES=1) ----------
let codesMd = '';
if (process.env.CODES) {
  const rows = [];
  for (const l of SL.LANGS) {
    if (!l.t3) continue;
    let ok = false;
    let note = '';
    try {
      const r = await fetch(`https://api.tatoeba.org/unstable/sentences?lang=${l.t3}&sort=created&limit=1`);
      const j = await r.json();
      ok = r.ok;
      note = r.ok ? `${j.paging && j.paging.total} sentences` : j.message;
    } catch (e) {
      note = e.message;
    }
    rows.push(`| ${l.code} | ${l.name} | ${l.t3} | ${ok ? 'ok' : '**invalid**'} | ${note} |`);
    console.log(`${ok ? '✔' : '✖'} tatoeba ${l.code} ${l.t3} ${note}`);
  }
  codesMd = `\n## Tatoeba codes\n\n| code | language | t3 | | |\n|---|---|---|---|---|\n${rows.join('\n')}\n`;
}

// ---------- report ----------
const checks = [...new Set(results.map((r) => r.check))];
const cell = (r) => (!r ? '' : r.ok === null ? '·' : r.ok ? 'ok' : '**FAIL**');
let md = `# Subling language check${BLOCK ? ' — Google blocked (simulated)' : ''}\n\n${new Date().toISOString()} · ${langs.length} languages · ${netCount} network requests (rest from cache)${googleRefused ? ' · Google refused live requests (captcha redirect), fallbacks used' : ''}\n\n`;
md += `Live requests by host: ${Object.entries(hosts).map(([h, n]) => `${h} ${n}`).join(', ') || 'none'}\n\n`;
md += `| lang | ${checks.join(' | ')} |\n|${'---|'.repeat(checks.length + 1)}\n`;
for (const l of langs) md += `| ${l} | ${checks.map((c) => cell(results.find((r) => r.lang === l && r.check === c))).join(' | ')} |\n`;
const fails = results.filter((r) => r.ok === false);
md += `\n${results.filter((r) => r.ok).length} ok, ${fails.length} failed.\n\n## Failures\n\n`;
md += fails.length ? fails.map((r) => `- **${r.lang} ${r.check}**: ${r.sample}`).join('\n') : 'None.';
md += `\n\n## Samples\n\n| lang | check | result | sample |\n|---|---|---|---|\n`;
md += results.map((r) => `| ${r.lang} | ${r.check} | ${r.ok ? 'ok' : 'FAIL'} | ${r.sample} |`).join('\n') + '\n';
const outName = BLOCK ? 'languages-fallback.md' : 'languages.md';
writeFileSync(join(outDir, outName), md + codesMd);
writeFileSync(cacheFile, JSON.stringify(diskCache));
console.log(`\n${results.filter((r) => r.ok).length} ok, ${fails.length} failed → test/e2e/out/${outName}`);
process.exitCode = fails.length ? 1 : 0;
