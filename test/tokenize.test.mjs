import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';
const SL = load('shared/langs.js', 'shared/settings.js', 'content/tokenize.js');

const words = (t, l) => SL.tokenize(t, l).filter((x) => x.w).map((x) => x.t);

test('Spanish: punctuation dropped, words kept, keys lower-cased', () => {
  const toks = SL.tokenize('¡Hola, Señor García! ¿Qué tal?', 'es');
  assert.deepEqual(toks.filter((t) => t.w).map((t) => t.k), ['hola', 'señor', 'garcía', 'qué', 'tal']);
  // offsets point into the original string
  for (const t of toks) assert.equal('¡Hola, Señor García! ¿Qué tal?'.slice(t.i, t.i + t.t.length), t.t);
});

test('English contractions and hyphens stay whole', () => {
  assert.deepEqual(words("Don't re-enter the well-known room", 'en'), ["Don't", 're-enter', 'the', 'well-known', 'room']);
});

test('French elision splits like a dictionary would', () => {
  const w = words("L'homme qu'il a vu", 'fr');
  assert.ok(w.includes('homme'));
});

test('Japanese is segmented without spaces', () => {
  const w = words('私は毎日日本語を勉強しています。', 'ja');
  assert.ok(w.length >= 5, w.join('|'));
  assert.ok(w.includes('日本語') || w.includes('日本'), w.join('|'));
});

test('Chinese is segmented', () => {
  const w = words('我们今天去图书馆学习中文。', 'zh-CN');
  assert.ok(w.length >= 4, w.join('|'));
});

test('Thai is segmented', () => {
  const w = words('ฉันชอบกินข้าวผัด', 'th');
  assert.ok(w.length >= 3, w.join('|'));
});

test('numbers are not words', () => {
  assert.deepEqual(words('Tengo 25 años', 'es'), ['Tengo', 'años']);
});

test('wordAt and sentenceAt', () => {
  const text = 'Primera frase. La segunda frase tiene palabras.';
  const hit = SL.wordAt(text, text.indexOf('segunda') + 2, 'es');
  assert.equal(hit.token.t, 'segunda');
  assert.equal(SL.sentenceAt(text, text.indexOf('palabras'), 'es').text, 'La segunda frase tiene palabras.');
  assert.equal(SL.wordAt(text, text.indexOf('.'), 'es'), null);
});

test('language helpers', () => {
  assert.equal(SL.normLang('pt-BR'), 'pt');
  assert.equal(SL.normLang('zh-Hant'), 'zh-TW');
  assert.equal(SL.normLang('zh-Hans-CN'), 'zh-CN');
  assert.equal(SL.normLang('iw'), 'he');
  assert.equal(SL.normLang('jpn'), 'ja');
  assert.ok(SL.sameLang('es-419', 'es'));
  assert.ok(!SL.sameLang('es', 'en'));
  assert.equal(SL.wiktionaryKey('zh-TW'), 'zh');
  assert.equal(SL.langInfo('ar').rtl, true);
  assert.ok(SL.LANGS.length > 100);
});

test('normWord', () => {
  assert.equal(SL.normWord('¡Hola!', 'es'), 'hola');
  assert.equal(SL.normWord('İstanbul', 'tr'), 'istanbul');
  assert.equal(SL.normWord('«Слово»', 'ru'), 'слово');
});

const keys = (t, l) => SL.tokenize(t, l).filter((x) => x.w).map((x) => x.k);
const offsetsOk = (t, l) => SL.tokenize(t, l).every((x) => t.slice(x.i, x.i + x.t.length) === x.t);

test('hyphenated pronouns split, hyphenated words stay', () => {
  assert.deepEqual(words('Aujourd’hui, dis-le-moi : est-ce vrai ?', 'fr'), ['Aujourd’hui', 'dis', 'le', 'moi', 'est', 'ce', 'vrai']);
  assert.deepEqual(words('Va-t-il venir ? Peut-être un rendez-vous.', 'fr'), ['Va', 'il', 'venir', 'Peut-être', 'un', 'rendez-vous']);
  assert.deepEqual(words('Dá-me o guarda-chuva; disse-lhe.', 'pt'), ['Dá', 'me', 'o', 'guarda-chuva', 'disse', 'lhe']);
  assert.deepEqual(words('Mi-a spus. S-a dus într-o casă la nord-est.', 'ro'), ['Mi', 'a', 'spus', 'S', 'a', 'dus', 'într', 'o', 'casă', 'la', 'nord-est']);
  assert.deepEqual(words("No m'agrada; dóna-m'ho!", 'ca'), ['No', "m'", 'agrada', 'dóna', "m'", 'ho']);
  for (const [t, l] of [['dis-le-moi', 'fr'], ['Dá-me', 'pt'], ['Dă-mi-l', 'ro'], ["dóna-m'ho", 'ca']]) assert.ok(offsetsOk(t, l), t);
  // other languages keep hyphenated words whole
  assert.deepEqual(words('най-близката спирка', 'bg'), ['най-близката', 'спирка']);
});

test('Turkish suffix after an apostrophe is not part of the word', () => {
  const toks = SL.tokenize("İstanbul'a yarın gidiyorum", 'tr');
  assert.deepEqual(toks.filter((t) => t.w).map((t) => t.t), ['İstanbul', 'yarın', 'gidiyorum']);
  assert.equal(toks.find((t) => t.t === "'a").w, false);
  assert.deepEqual(keys('IŞIK İYİ', 'tr'), ['ışık', 'iyi']);
});

test('Korean particles come off nouns, verb endings stay', () => {
  assert.deepEqual(words('저는 학교에 가요.', 'ko'), ['저', '는', '학교', '에', '가요']);
  assert.deepEqual(words('한국어를 공부하는 것이 재미있어요!', 'ko'), ['한국어', '를', '공부하는', '것', '이', '재미있어요']);
  assert.deepEqual(words('고양이가 서울에서 버스로 갔어요. 사람이 많은 곳', 'ko'), ['고양이', '가', '서울', '에서', '버스', '로', '갔어요', '사람', '이', '많은', '곳']);
  assert.ok(offsetsOk('한국어를 공부하는 것이', 'ko'));
});

test('Korean particles get their role, not the word they look like', () => {
  const toks = SL.tokenize('눈치가 없네. 어디 가? 친구와 학교에 갔어.', 'ko').filter((t) => t.w);
  const g = toks.map((t) => t.t + (t.part ? ':' + SL.particleGloss('ko', t.k, 'en') : ''));
  assert.deepEqual(g, ['눈치', '가:subject', '없네', '어디', '가', '친구', '와:and / with', '학교', '에:null', '갔어']);
  assert.equal(SL.particleGloss('ko', '를', 'fr'), 'objet');
  assert.equal(SL.particleGloss('ko', '가', 'nl'), '', 'no name in that language: nothing rather than “go”');
  assert.equal(SL.particleGloss('ja', 'が', 'en'), null);
  const zt = SL.tokenize('你吃饭了吗？', 'zh').filter((t) => t.part).map((t) => t.t + ':' + SL.particleGloss('zh', t.k, 'en'));
  assert.deepEqual(zt, ['了:done / now', '吗:question'], 'Chinese sentence particles');
});

test('Japanese conjugations are whole words, particles separate', () => {
  assert.deepEqual(words('昨日、寿司を食べました。行かない？', 'ja'), ['昨日', '寿司', 'を', '食べました', '行かない']);
  assert.deepEqual(words('私は毎日日本語を勉強しています。', 'ja'), ['私', 'は', '毎日', '日本語', 'を', '勉強', 'しています']);
  assert.deepEqual(words('彼は走っていた。', 'ja'), ['彼', 'は', '走っていた']);
  assert.deepEqual(words('日本へ行きたいです', 'ja'), ['日本', 'へ', '行きたい', 'です']);
  assert.deepEqual(words('彼女が来るかどうか分からない', 'ja'), ['彼女', 'が', '来る', 'か', 'どうか', '分からない']);
  assert.deepEqual(words('とてもかわいい猫がいる', 'ja'), ['とても', 'かわいい', '猫', 'が', 'いる']);
  assert.ok(offsetsOk('昨日、寿司を食べました。行かない？', 'ja'));
});

test('wordKey folds optional marks and compatibility forms', () => {
  const k = SL.wordKey;
  assert.equal(k('моло́ко', 'ru'), 'молоко');
  assert.equal(k('ѝ', 'bg'), 'ѝ'); // a word of its own in Bulgarian
  assert.equal(k('всё', 'ru'), 'всё');
  assert.equal(k('ذَهَبْتُ', 'ar'), 'ذهبت');
  assert.equal(k('المـــدرسة', 'ar'), 'المدرسة');
  assert.equal(k('يك', 'ar'), 'يك'); // Arabic yeh/kaf stay Arabic
  assert.equal(k('كتاب', 'fa'), 'کتاب');
  assert.equal(k('يك', 'fa'), 'یک');
  assert.equal(k('אֲנִי', 'he'), 'אני');
  assert.equal(k('ｶﾀｶﾅ', 'ja'), 'カタカナ');
  assert.equal(k('ＡＢＣ', 'ja'), 'abc');
  assert.equal(k('Որտե՞ղ', 'hy'), 'որտեղ');
  assert.equal(k('ΛΟΓΟΣ', 'el'), 'λογος');
  assert.equal(k('πότε', 'el'), 'πότε');
  assert.equal(k('STRAßE', 'de'), 'straße');
  assert.equal(k('don’t', 'en'), "don't");
  assert.equal(k('Tiếng', 'vi'), 'tiếng');
  assert.equal(k('​hola­', 'es'), 'hola');
  assert.equal(k('«Слово»', 'ru'), 'слово');
  assert.equal(k('İstanbul', 'tr'), 'istanbul');
});

test('Wiktionary section keys and names', () => {
  assert.equal(SL.wiktionaryKey('sr'), 'sh');
  assert.equal(SL.wiktionaryKey('hr'), 'sh');
  assert.equal(SL.wiktionaryKey('yue'), 'zh');
  assert.ok(SL.wiktionaryNames('no').includes('Norwegian Bokmål'));
  assert.deepEqual(SL.wiktionaryNames('my'), ['Burmese']);
  assert.deepEqual(SL.wiktionaryNames('es'), ['Spanish']);
});

test('Korean adverbs in -이 and common verb modifiers stay whole', () => {
  assert.deepEqual(words('우리 같이 가요. 많이 먹었어요. 돈 없이', 'ko'), ['우리', '같이', '가요', '많이', '먹었어요', '돈', '없이']);
  assert.deepEqual(words('가는 길에 보는 사람이', 'ko'), ['가는', '길', '에', '보는', '사람', '이']);
  assert.deepEqual(words('작가는', 'ko'), ['작가', '는']);
});

test('Japanese past negative and Portuguese contracted clitics', () => {
  assert.deepEqual(words('行かなかった。', 'ja'), ['行かなかった']);
  assert.deepEqual(words('Dá-lho já.', 'pt'), ['Dá', 'lho', 'já']);
});

test('set expressions: found as whole runs of words, longest first, never across punctuation', () => {
  const found = (s, l) => [...SL.phrases(SL.tokenize(s, l), l).values()].map((p) => p.key);
  assert.deepEqual(found("D'accord, il y a un problème. Il n'y a rien.", 'fr'), ["d'accord", 'il y a', "il n'y a"]);
  assert.deepEqual(found("Qu'est-ce que tu fais ? Tout à fait.", 'fr'), ["qu'est-ce que", 'tout à fait']);
  assert.deepEqual(found('En, fait. Il y, a.', 'fr'), [], 'a comma or full stop between: not the expression');
  assert.deepEqual(found('Es tut mir leid, auf jeden Fall.', 'de'), ['es tut mir leid', 'auf jeden fall'], 'the longer one wins');
  assert.deepEqual(found('Sin embargo, tengo que irme.', 'es-ES'), ['sin embargo', 'tengo que irme'], 'regional codes use the language list');
  assert.deepEqual(found('il y a', 'ja'), [], 'languages without a list');
  assert.deepEqual(found('Qu’est-ce que… Il y\na.', 'fr'), ['qu’est-ce que', 'il y a'], 'one key across line breaks; apostrophes as typed');
  // a verb pattern takes the infinitive after it, only an infinitive
  assert.deepEqual(found('Nunca te vuelven a invitar. Vuelve a casa. Voy a hacerlo. Voy a Madrid. Vuelve a su lugar.', 'es'), ['vuelven a invitar', 'voy a hacerlo']);
  assert.deepEqual(found('Je vais manger. Il vient de partir. Il vient de Paris. Ça va être dur. Ça va ?', 'fr'), ['vais manger', 'vient de partir', 'ça va être', 'ça va']);
  const ce = [...SL.phrases(SL.tokenize("C'est bon, s'il vient.", 'fr'), 'fr').values()];
  assert.deepEqual(ce.map((x) => x.key + (x.inf ? '~' : '')), ["c'est~", "s'il~"], 'common pairs, translated only while a word is new');
  assert.deepEqual(found('Je vais vous montrer. On y va ? Je m’en fiche.', 'fr'), ['vais vous montrer', 'on y va', 'je m’en fiche'], 'pronouns before the infinitive; idioms');
  assert.deepEqual(found("Elle m'a posé un lapin. Tu me manques. J'ai hâte de te voir. Il a beau essayer.", 'fr'), ["m'a posé un lapin", 'tu me manques', "j'ai hâte de", 'a beau essayer']);
  assert.deepEqual(found("Je m'appelle Paul. Ne t'en fais pas. Tais-toi !", 'fr'), ["je m'appelle", "ne t'en fais pas", 'tais-toi'], 'reflexive verbs');
  assert.deepEqual(found('Tu as raison. Tu te rends compte ? Arrête de faire ça. Elle a l’air fatiguée.', 'fr'), ['as raison', 'te rends compte', 'arrête de faire', 'a l’air']);
  assert.deepEqual(found('No me da la gana. Echo de menos a mi familia. Hay que tener cuidado. Tiene que ver con él. Tiene que irse.', 'es'), ['no me da la gana', 'echo de menos', 'hay que tener cuidado', 'tiene que ver con', 'tiene que irse'], 'Spanish idioms beat the verb patterns');
  assert.deepEqual(found('Mi rendo conto. In bocca al lupo! Faccio finta di niente.', 'it'), ['mi rendo conto', 'in bocca al lupo', 'faccio finta di niente']);
  assert.deepEqual(found('Estou com saudades. Tenho de ir embora. Não é verdade.', 'pt'), ['estou com saudades', 'tenho de ir embora'], '“não é” alone is not an expression');
  const ja = [...SL.phrases(SL.tokenize('しょうがないね。頑張ってください。', 'ja'), 'ja').values()].map((p) => p.key);
  assert.deepEqual(ja, ['しょうがないね', '頑張ってください'], 'Japanese set phrases across the segmenter’s word edges');
  const jg = [...SL.phrases(SL.tokenize('雨が降りそうだ。日本に行ったことがあります。見てもいいですか？それは本です。', 'ja'), 'ja').values()].map((p) => p.key);
  assert.deepEqual(jg, ['降りそうだ', '行ったことがあります', '見てもいいですか'], 'Japanese grammar patterns: the verb and its grammar, nothing before');
  const ko = [...SL.phrases(SL.tokenize('어쩔 수 없어. 마음에 들어요. 그럴 리가 없어.', 'ko'), 'ko').values()].map((p) => p.key);
  assert.deepEqual(ko, ['어쩔 수 없어', '마음에 들어요', '그럴 리가 없어'], 'Korean set phrases, with the particles split off as in the line');
  const zh = [...SL.phrases(SL.tokenize('我想你了。开什么玩笑？', 'zh'), 'zh').values()].map((p) => p.key);
  assert.deepEqual(zh, ['我想你了', '开什么玩笑'], 'Chinese set phrases');
  const ru = [...SL.phrases(SL.tokenize('Мне всё равно. У меня есть машина. Не может быть! Я не знаю.', 'ru'), 'ru').values()].map((p) => p.key);
  assert.deepEqual(ru, ['мне всё равно', 'у меня есть', 'не может быть'], 'Russian, with ё as written; plain “я не знаю” stays words');
  // English phrasal verbs: any form of the verb, a pronoun before the particle, three parts
  assert.deepEqual(found("I'm gonna figure it out. He ran out of money. I'll pick you up. She broke up with him. You'd better hurry up.", 'en'), ['figure it out', 'ran out of', 'pick you up', 'broke up with', "you'd better", 'hurry up']);
  assert.deepEqual(found('Look at the house. He runs a company. I gave the book to him.', 'en'), [], 'plain verbs stay words');
  const pt2 = (s, l) => [...SL.phrases(SL.tokenize(s, l), l).values()].map((p) => p.key);
  assert.deepEqual(pt2('Nie ma sprawy. Mam dość.', 'pl'), ['nie ma sprawy', 'mam dość'], 'Polish');
  assert.deepEqual(pt2('Geçmiş olsun. Kafayı yedim.', 'tr'), ['geçmiş olsun', 'kafayı yedim'], 'Turkish');
  assert.deepEqual(pt2('Hati-hati di jalan. Tidak apa-apa.', 'id'), ['hati-hati di jalan', 'tidak apa-apa'], 'Indonesian, hyphenated words');
  assert.deepEqual(pt2('मुझे नहीं पता। फ़िक्र मत करो।', 'hi'), ['मुझे नहीं पता', 'फ़िक्र मत करो'], 'Hindi');
  assert.deepEqual(pt2('إن شاء الله. مع السلامة.', 'ar'), ['إن شاء الله', 'مع السلامة'], 'Arabic');
  assert.deepEqual(pt2('¿Qué onda? ¡No manches! Siempre estás en las nubes. Deja de dar la lata.', 'es'), ['qué onda', 'no manches', 'estás en las nubes', 'deja de dar la lata'], 'Spanish spoken (Spain and Mexico)');
  assert.deepEqual(pt2('Ich hab null Bock. Das ist mir Wurst. Er geht mir auf den Keks.', 'de'), ['null bock', 'das ist mir wurst', 'geht mir auf den keks'], 'German spoken');
  assert.deepEqual(pt2('Mach’s gut! You’d better.', 'de').concat(pt2('You’d better go.', 'en')), ['mach’s gut', 'you’d better'], 'a curly apostrophe matches the list');
  assert.deepEqual(pt2('Che palle! Sono al verde. Fatti i fatti tuoi.', 'it'), ['che palle', 'sono al verde', 'fatti i fatti tuoi'], 'Italian spoken');
  assert.deepEqual(pt2('Nem pensar. Tô de boa. Custa os olhos da cara.', 'pt'), ['nem pensar', 'tô de boa', 'custa os olhos da cara'], 'Portuguese spoken');
  assert.deepEqual(pt2("On se casse. Il pleut des cordes. J'en ai ras le bol. Il y en a encore.", 'fr'), ['on se casse', 'il pleut des cordes', "j'en ai ras le bol", 'il y en a'], 'French spoken');
  assert.deepEqual(pt2('Det spelar ingen roll. Hör av dig!', 'sv'), ['det spelar ingen roll', 'hör av dig'], 'Swedish');
  const vp = [...SL.phrases(SL.tokenize('Te vuelven a invitar.', 'es'), 'es').values()][0];
  assert.ok(vp.inf && vp.start === 2, JSON.stringify(vp));
  // indices: the expression covers its first to last token
  const toks = SL.tokenize('Bon, en fait non.', 'fr');
  const [[i, p]] = [...SL.phrases(toks, 'fr')];
  assert.equal(toks[i].t + toks[i + 1].t + toks[p.end].t, 'en fait');
});

test('German separable verbs: the verb and its particle at the clause end read as one', () => {
  const pairs = (s) => {
    const t = SL.tokenize(s, 'de');
    return [...SL.negations(t, 'de')].filter(([, x]) => x.lead).map(([i, x]) => t[i].t + ':' + x.key + ':' + t[x.partner].t);
  };
  assert.deepEqual(pairs('Hör auf damit! Ruf mich morgen an.'), ['Hör:hör auf:auf', 'Ruf:ruf an:an']);
  assert.deepEqual(pairs('Das kommt darauf an.'), ['kommt:kommt darauf an:an'], 'darauf belongs to it');
  assert.deepEqual(pairs('Die Kinder kommen morgen an. Mein Bruder ruft dich an.'), ['kommen:kommen an:an', 'ruft:ruft an:an'], 'after the subject with its noun');
  assert.deepEqual(pairs('Wann fängt der Film an? Kommst du mit? Mach die Tür zu!'), ['fängt:fängt an:an', 'Kommst:kommst mit:mit', 'Mach:mach zu:zu']);
  assert.deepEqual(pairs('Ich warte auf dich. Weil er morgen ankommt, ruf mich an. Das Auto auf'), ['ruf:ruf an:an'], 'a preposition with its word, a joined verb, a noun: none');
  const found = (s) => [...SL.phrases(SL.tokenize(s, 'de'), 'de').values()].map((p) => p.key);
  assert.deepEqual(found('Das stimmt nicht. Du hast Glück gehabt. Mach dir keine Sorgen.'), ['das stimmt nicht', 'hast glück gehabt', 'mach dir keine sorgen']);
});

test('Dutch separable verbs, and two-word openers', () => {
  const pairs = (s, l) => {
    const t = SL.tokenize(s, l);
    return [...SL.negations(t, l)].filter(([, x]) => x.lead).map(([i, x]) => t[i].t + ':' + x.key);
  };
  assert.deepEqual(pairs('Ik bel je morgen op. Ruim je kamer op! Ik wacht op je.', 'nl'), ['bel:bel op', 'Ruim:ruim op']);
  assert.deepEqual(pairs('Hoe laat sta je op? De kleine kinderen komen morgen aan.', 'nl'), ['sta:sta op', 'komen:komen aan']);
  assert.deepEqual(pairs('Wie oft rufst du sie an?', 'de'), ['rufst:rufst an']);
  assert.deepEqual(pairs('Het kind komt morgen aan. Het kleine kind komt aan. Het komt morgen aan.', 'nl'), ['komt:komt aan', 'komt:komt aan', 'komt:komt aan'], 'het as an article or a pronoun');
});

test('French negation: ne … pas/plus/jamais/rien/personne paired, a lone pas is “not” unless it is a noun', () => {
  const neg = (s) => { const t = SL.tokenize(s, 'fr'); return [...SL.negations(t, 'fr')].map(([i, v]) => `${t[i].k}:${v.key}${v.lead ? '*' : ''}`); };
  assert.deepEqual(neg('Je ne sais plus.'), ['ne:ne plus*', 'plus:ne plus']);
  assert.deepEqual(neg("Il n'y a pas de problème."), ['n:ne pas*', 'pas:ne pas']);
  assert.deepEqual(neg('Je sais pas.'), ['pas:ne pas*']);
  assert.deepEqual(neg('Un petit pas.'), []);
  assert.deepEqual(neg('Personne ne sait.'), ['personne:ne personne*', 'ne:ne personne']);
  assert.deepEqual(neg('Il ne dit rien, et plus tard.'), ['ne:ne rien*', 'rien:ne rien']);
  assert.deepEqual(neg('Plus de café ?'), []);
  assert.deepEqual(neg('No sé.').length, 0);
});

test('expressions that are also everyday words match only where they are the expression', () => {
  const found = (s, l) => [...SL.phrases(SL.tokenize(s, l), l).values()].map((p) => p.key);
  // at the start or end of their clause only
  assert.deepEqual(found("De rien. Je n'ai besoin de rien. À toute ! Il roule à toute vitesse.", 'fr'), ['de rien', 'ai besoin de', 'à toute']);
  assert.deepEqual(found('¡Qué va! ¿Qué va a pasar? De nada. No sirve de nada.', 'es'), ['qué va', 'va a pasar', 'de nada']);
  assert.deepEqual(found('Ma va bene così. Ma va! Lui non fa niente. Non fa niente.', 'it'), ['va bene', 'ma va', 'non fa niente']);
  assert.deepEqual(found('Fica de boa. É de boa qualidade. Isto é bom. Que nada! Espero que nada aconteça.', 'pt'), ['de boa', 'que nada']);
  assert.deepEqual(found('Probeer het eens. Ik ben het eens. Gaat het? Morgen gaat het regenen. Een zin in het boek.', 'nl'), ['ben het eens', 'gaat het']);
  assert.deepEqual(found('Jak to? Jak to zrobić? To nic. To nic nie znaczy.', 'pl'), ['jak to', 'to nic']);
  assert.deepEqual(found('Ge dig! Jag ska ge dig en present.', 'sv'), ['ge dig']);
  assert.deepEqual(found("You know, it's hard. Do you know him? See you! I can see you. Good for you. It's good for you. So what? So what do you want? I can't help you.", 'en'), ['you know', 'see you', 'good for you', 'so what']);
  assert.deepEqual(found('- See you.\n- Bye.', 'en'), ['see you'], 'a dialogue dash starts a clause');
  // a longer expression where the short one means something else
  assert.deepEqual(found('Il y a pas mal de monde. Pas mal !', 'fr'), ['il y a', 'pas mal de', 'pas mal']);
  assert.deepEqual(found('Mi va bene. As well as this.', 'it').concat(found('As well as this.', 'en')), ['mi va bene', 'as well as']);
  // written as the tokenizer splits them: hyphenated pronouns, one-word entries never match
  assert.deepEqual(found('Vou-me embora. Dar-se bem. Dei-me conta.', 'pt'), ['vou-me embora', 'dar-se bem', 'dei-me conta']);
  // Arabic without its hamza
  assert.deepEqual(found('اهلا وسهلا. أهلا وسهلا. الى اللقاء', 'ar'), ['اهلا وسهلا', 'أهلا وسهلا', 'الى اللقاء']);
});

test('Japanese: past and te forms, ください, なさい, i-adjective pasts, passives are whole words', () => {
  assert.deepEqual(words('本を読んだ。泳いで、遊んだら', 'ja'), ['本', 'を', '読んだ', '泳いで', '遊んだら']);
  assert.deepEqual(words('気にしないでください。行かないでください', 'ja'), ['気', 'に', 'しないでください', '行かないでください']);
  assert.deepEqual(words('早く寝なさい。読みました。', 'ja'), ['早く', '寝なさい', '読みました']);
  assert.deepEqual(words('美味しかった。楽しかった', 'ja'), ['美味しかった', '楽しかった']);
  assert.deepEqual(words('待たされた。言わないでね', 'ja'), ['待たされた', '言わないで', 'ね']);
  // particles and the copula after nouns and adjectives stay apart
  assert.deepEqual(words('嫌いだ。本で読んだ。何なんだ', 'ja'), ['嫌い', 'だ', '本', 'で', '読んだ', '何なん', 'だ']);
  assert.ok(offsetsOk('気にしないでください。美味しかった', 'ja'));
  const found = (s) => [...SL.phrases(SL.tokenize(s, 'ja'), 'ja').values()].map((p) => p.key);
  assert.deepEqual(found('気にしないでください。本を読んだことがある。'), ['気にしないでください', '読んだことがある']);
});

test('Korean: going and coming verbs in 가/와 are not noun + particle', () => {
  assert.deepEqual(words('나가! 들어와. 다녀와. 돌아가자', 'ko'), ['나가', '들어와', '다녀와', '돌아가자']);
  assert.deepEqual(words('친구와 나와 영어와', 'ko'), ['친구', '와', '나', '와', '영어', '와']);
  assert.deepEqual(words('고양이가', 'ko'), ['고양이', '가']);
});

test('Vietnamese words of several syllables read as one, the tone written on either vowel', () => {
  const found = (s) => [...SL.phrases(SL.tokenize(s, 'vi'), 'vi').values()].map((p) => p.key);
  assert.deepEqual(found('Xin chào! Cảm ơn. Bây giờ tôi không biết.'), ['xin chào', 'cảm ơn', 'bây giờ', 'tôi không biết']);
  assert.deepEqual(found('Bạn có khoẻ không? Bạn có khỏe không?'), ['bạn có khoẻ không', 'bạn có khỏe không']);
  assert.deepEqual(found('Cảm ơn'.normalize('NFD')), ['cảm ơn'], 'decomposed text');
  assert.deepEqual(found('Tôi yêu Việt Nam.'), ['việt nam']);
});
