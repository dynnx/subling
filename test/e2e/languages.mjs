// Live check of language support (needs network). Loads the background scripts
// (net, translate, dict) and the tokenizer into this Node process the way test/load.mjs does,
// then, for each language, checks tokenization, Google word lookup, English Wiktionary,
// Tatoeba examples, readings/romanization, Google TTS and batch translation.
//
//   node test/e2e/languages.mjs            all languages
//   node test/e2e/languages.mjs ja ko fr   only these
//   NOCACHE=1 node test/e2e/languages.mjs  ignore the on-disk response cache
//
// Requests run one at a time with a short pause; responses are cached in
// test/e2e/out/.languages-cache.json so reruns don't hit the services again.
// Results: test/e2e/out/languages.md
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInThisContext } from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const src = join(here, '..', '..', 'src');
const outDir = join(here, 'out');
mkdirSync(outDir, { recursive: true });
const cacheFile = join(outDir, '.languages-cache.json');

// ---------- polite, cached fetch ----------
const diskCache = !process.env.NOCACHE && existsSync(cacheFile) ? JSON.parse(readFileSync(cacheFile, 'utf8')) : {};
const realFetch = globalThis.fetch;
let lastAt = 0;
let netCount = 0;
const UA = 'Subling-language-check/1.0 (+https://github.com/dynnx/subling)';
globalThis.fetch = async (url, opts = {}) => {
  const method = (opts.method || 'GET').toUpperCase();
  const key = method + ' ' + url + (opts.body ? ' ' + opts.body : '');
  const hit = diskCache[key];
  if (hit) return new Response(Buffer.from(hit.b64, 'base64'), { status: hit.status, headers: { 'content-type': hit.type } });
  const wait = 350 - (Date.now() - lastAt);
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastAt = Date.now();
  netCount++;
  const headers = Object.assign({ 'User-Agent': UA }, opts.headers || {});
  const res = await realFetch(url, Object.assign({}, opts, { headers }));
  const buf = Buffer.from(await res.arrayBuffer());
  if (res.ok) diskCache[key] = { status: res.status, type: res.headers.get('content-type') || '', b64: buf.toString('base64') };
  return new Response(buf, { status: res.status, headers: { 'content-type': res.headers.get('content-type') || '' } });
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
for (const f of ['shared/langs.js', 'shared/settings.js', 'bg/net.js', 'bg/translate.js', 'bg/dict.js', 'content/tokenize.js', 'content/kana.js'])
  runInThisContext(readFileSync(join(src, f), 'utf8'), { filename: f });
const SL = globalThis.SL;

// ---------- samples ----------
// s: two sentences, each with words that must come out as tokens (must) and keys (keys: [text, key]).
// w: a word for Google/Wiktionary/Tatoeba. r: words whose reading/romanization is checked.
const L = {
  es: { s: [['¿Dónde está el baño? ¡Dámelo ya!', ['Dónde', 'está', 'baño', 'Dámelo']], ['Tengo 25 años, Señor.', ['Tengo', 'años', 'Señor']]], w: 'casa' },
  fr: { s: [["L'homme qu'il a vu n'était pas là.", ['homme', 'il', 'était', 'là']], ["Aujourd'hui, dis-le-moi : est-ce vrai ?", ["Aujourd'hui", 'dis', 'le', 'moi', 'est', 'ce', 'vrai']]], w: 'maison' },
  de: { s: [['Die Donaudampfschifffahrtsgesellschaft fährt um 8 Uhr.', ['Donaudampfschifffahrtsgesellschaft', 'fährt', 'Uhr']], ['Ich weiß nicht, ob er schon gemacht hat.', ['weiß', 'nicht', 'gemacht']]], w: 'Haus', keys: [['STRAßE', 'straße']] },
  it: { s: [["L'amico dell'uomo è arrivato all'una.", ['amico', 'uomo', 'arrivato', 'una']], ["Dov'è il telefono? C'è qualcuno?", ['è', 'telefono', 'qualcuno']]], w: 'casa' },
  pt: { s: [['Dá-me o livro, por favor!', ['Dá', 'me', 'livro', 'favor']], ['Ele disse-lhe que não viria amanhã.', ['disse', 'lhe', 'não', 'amanhã']]], w: 'casa' },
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
  bg: { s: [['Къде е най-близката спирка?', ['Къде', 'най-близката', 'спирка']], ['Вчера отидох до магазина.', ['Вчера', 'отидох', 'магазина']]], w: 'къща' },
  sr: { s: [['Где је најближа станица?', ['Где', 'најближа', 'станица']], ['Juče sam išao u prodavnicu.', ['Juče', 'išao', 'prodavnicu']]], w: 'кућа' },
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
  ja: { s: [['私は毎日日本語を勉強しています。', ['私', 'は', '毎日', '日本語', 'を']], ['昨日、寿司を食べました。行かない？', ['昨日', '寿司', '食べました', '行かない']]], w: '家', keys: [['ｶﾀｶﾅ', 'カタカナ'], ['ＡＢＣ', 'abc']], r: ['勉強', '大きい', '食べる', '東京', '学校'] },
  zh: { s: [['我们今天去学校学习中文。', ['我们', '今天', '学校', '学习', '中文']], ['你吃饭了吗？', ['你', '吃饭', '吗']]], w: '学习', r: ['学习', '中文'] },
  'zh-TW': { s: [['我們今天去圖書館學習中文。', ['我們', '今天', '圖書館', '學習', '中文']], ['你吃飯了嗎？', ['你', '吃飯', '嗎']]], w: '學習', keys: [['學習', '學習']], r: ['學習'] },
  ko: { s: [['저는 학교에 가요.', ['가요', '학교']], ['한국어를 공부하는 것이 재미있어요!', ['한국어', '공부하는', '재미있어요']]], w: '집', r: ['학교', '집'] },
  sw: { s: [['Kituo cha karibu kiko wapi?', ['Kituo', 'karibu', 'wapi']], ['Ninataka kwenda nyumbani.', ['Ninataka', 'kwenda', 'nyumbani']]], w: 'nyumba' },
  ka: { s: [['სად არის სადგური?', ['სად', 'არის', 'სადგური']], ['მე მინდა სახლში წასვლა.', ['მინდა', 'სახლში', 'წასვლა']]], w: 'სახლი', r: ['სახლი'] },
  hy: { s: [['Որտե՞ղ է կայարանը։', ['կայարանը']], ['Ես ուզում եմ տուն գնալ։', ['ուզում', 'տուն', 'գնալ']]], w: 'տուն', keys: [['Որտե՞ղ', 'որտեղ']], r: ['տուն'] },
  km: { s: [['ខ្ញុំចង់ទៅផ្ទះ', ['ខ្ញុំ', 'ផ្ទះ']], ['សួស្តី! អ្នកសុខសប្បាយទេ?', ['សួស្តី']]], w: 'ផ្ទះ' },
  lo: { s: [['ຂ້ອຍຢາກກັບບ້ານ', ['ຂ້ອຍ', 'ຢາກ']], ['ສະບາຍດີ!', ['ສະບາຍດີ']]], w: 'ເຮືອນ' },
  my: { s: [['ကျွန်တော်အိမ်ပြန်ချင်တယ်', ['ကျွန်တော်', 'အိမ်']], ['မင်္ဂလာပါ။', ['မင်္ဂလာပါ']]], w: 'အိမ်' },
};
const WANT = process.argv.slice(2);
const langs = Object.keys(L).filter((l) => !WANT.length || WANT.includes(l));

// Expected romanization shapes (letters only, Latin script) and Japanese readings.
const JA_READ = { 勉強: 'べんきょう', 大きい: 'おおきい', 食べる: 'たべる', 東京: 'とうきょう', 学校: 'がっこう' };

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
    rec(lang, check, false, 'error: ' + (e && e.message));
  }
}

const NOT_WORD = /^[\p{N}\p{P}\p{S}\s]+$/u;
for (const lang of langs) {
  const cfg = L[lang];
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
      const bad = cfg.keys.filter(([w, k]) => SL.normWord(w, code) !== k);
      return [!bad.length, cfg.keys.map(([w]) => `${w}→${SL.normWord(w, code)}`).join(', ') + (bad.length ? `  [want ${bad.map((b) => b[1]).join(', ')}]` : '')];
    });
  }

  // 2. Google word lookup
  await attempt(lang, 'google', async () => {
    const g = await SL.dict.googleWord(cfg.w, code, 'en');
    const ok = !!g.translation && g.translation.toLowerCase() !== cfg.w.toLowerCase();
    const pos = g.dict.map((d) => d.pos + ':' + d.terms.slice(0, 2).join(',')).join('; ');
    return [ok, `${cfg.w} = ${g.translation}${g.translit ? ' [' + g.translit + ']' : ''}${pos ? ' · ' + pos : ''}${g.base ? ' · base ' + g.base : ''} · defs ${g.defs.length}`];
  });

  // 3. Wiktionary
  await attempt(lang, 'wiktionary', async () => {
    const w = await SL.dict.wiktionary(cfg.w, code);
    const first = w.entries[0];
    return [w.entries.length > 0, w.entries.length ? `${first.pos}: ${first.defs[0].text}` : `no ${SL.wiktionaryKey(code)} section`];
  });

  // 4. Tatoeba
  await attempt(lang, 'tatoeba', async () => {
    const t3 = SL.langInfo(code).t3;
    const rows = await SL.dict.tatoeba(cfg.w, code, 'en');
    const withTr = rows.filter((r) => r.translation);
    return [rows.length > 0, `${t3}: ${rows.length} (${withTr.length} with English)` + (rows[0] ? ` · ${rows[0].text} = ${rows[0].translation}` : '')];
  });

  // 5. readings / romanization (what the "readings" message and the romanization line use)
  if (cfg.r) {
    await attempt(lang, 'reading', async () => {
      const got = [];
      let ok = true;
      for (const w of cfg.r) {
        const tr = (await SL.translate(w, code, 'en', { translit: true, provider: 'google', settings: { translator: 'google' } })).translit || '';
        if (code === 'ja') {
          const h = SL.kana.reading ? SL.kana.reading(w, tr) : SL.kana.toHiragana(tr);
          if (h !== JA_READ[w]) ok = false;
          got.push(`${w}=${tr}→${h}`);
        } else {
          if (!tr || !/[a-z]/i.test(tr)) ok = false;
          got.push(`${w}=${tr || '∅'}`);
        }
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
    const lines = [cfg.s[0][0], cfg.s[1][0], cfg.w];
    const before = netCount;
    const out = await SL.translateBatch(lines, code, 'en');
    const ok = out.length === lines.length && out.every((x) => x && x.trim());
    const reqs = netCount - before;
    return [ok, `${out.filter(Boolean).length}/${lines.length} lines${reqs > 1 ? ` (${reqs} requests: line-by-line fallback)` : ''} · ${out.join(' ¦ ')}`];
  });

  writeFileSync(cacheFile, JSON.stringify(diskCache));
}

// ---------- report ----------
const checks = [...new Set(results.map((r) => r.check))];
const cell = (r) => (!r ? '' : r.ok === null ? '·' : r.ok ? 'ok' : '**FAIL**');
let md = `# Subling language check\n\n${new Date().toISOString()} · ${langs.length} languages · ${netCount} network requests (rest from cache)\n\n`;
md += `| lang | ${checks.join(' | ')} |\n|${'---|'.repeat(checks.length + 1)}\n`;
for (const l of langs) md += `| ${l} | ${checks.map((c) => cell(results.find((r) => r.lang === l && r.check === c))).join(' | ')} |\n`;
const fails = results.filter((r) => r.ok === false);
md += `\n${results.filter((r) => r.ok).length} ok, ${fails.length} failed.\n\n## Failures\n\n`;
md += fails.length ? fails.map((r) => `- **${r.lang} ${r.check}**: ${r.sample}`).join('\n') : 'None.';
md += `\n\n## Samples\n\n| lang | check | result | sample |\n|---|---|---|---|\n`;
md += results.map((r) => `| ${r.lang} | ${r.check} | ${r.ok ? 'ok' : 'FAIL'} | ${r.sample} |`).join('\n') + '\n';
writeFileSync(join(outDir, 'languages.md'), md);
console.log(`\n${results.filter((r) => r.ok).length} ok, ${fails.length} failed → test/e2e/out/languages.md`);
process.exitCode = fails.length ? 1 : 0;
