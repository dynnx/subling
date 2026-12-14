/* Subling for iPhone — the channels the Shorts feed starts with, per language.
 * Each was checked to have YouTube Shorts with captions in its language (2026-12-13).
 * [channel id, name, kind, topic]: kind 'learn' = made for learners, 'native' = made for speakers.
 * People add their own in the feed's settings; those live in storage.local `feed:<lang>`.
 */
(function (g) {
  const SL = (g.SL = g.SL || {});
  const L = 'learn';
  const N = 'native';
  SL.FEED_CHANNELS = {
    es: [
      ['UCouyFdE9-Lrjo3M_2idKq1A', 'Dreaming Spanish', L, 'language'],
      ['UCfG2VhlQgy5bHGmkpeKcjVA', 'Spanish After Hours', L, 'language'],
      ['UCuvOWBdv3vqahioA4C3fLyQ', 'Spanish with Vicente', L, 'language'],
      ['UC67BDv__7er_ZaYKqhOSOFQ', 'Hola Spanish', L, 'language'],
      ['UCoT2EhKDzP6kjTdIMD1vInw', 'Linguriosa', N, 'language'],
      ['UCECJDeK0MNapZbpaOzxrUPA', 'Luisito Comunica', N, 'travel'],
      ['UCbdSYaPD-lr1kW27UJuk8Pw', 'QuantumFracture', N, 'science'],
      ['UC52hytXteCKmuOzMViTK8_w', 'CdeCiencia', N, 'science'],
      ['UCaVPhFg-Ax873wvhbNitsrQ', 'El Robot de Platón', N, 'science'],
      ['UCa3DVlGH2_QhvwuWlPa6MDQ', 'Jaime Altozano', N, 'music'],
      ['UCogKeD1w141YV-USjih2OwA', 'ChefBosquet', N, 'food'],
      ['UCpNbMDNc_GXApuxL4aHjSsA', 'Paulina Cocina', N, 'food'],
      ['UCQX_MZRCaluNKxkywkLEgfA', 'Date un Vlog', N, 'science'],
    ],
    fr: [
      ['UCoUWq2QawqdC3-nRXKk-JUw', 'Easy French', L, 'language'],
      ['UCVgW9ZQaGBk6fsiPgE2mYDg', 'Français avec Pierre', L, 'language'],
      ['UCWnfDPdZw6A23UtuBpYBbAg', 'Dr Nozman', N, 'science'],
      ['UCyWqModMQlbIo8274Wh_ZsQ', 'Cyprien', N, 'comedy'],
      ['UCgCEqjKOabA2_IvZ-agkQCQ', 'Hervé Cuisine', N, 'food'],
      ['UCYpRDnhk5H8h16jpS84uqsA', 'Le Monde', N, 'news'],
      ['UCofQxJWd4qkqc7ZgaLkZfcw', 'Linguisticae', N, 'language'],
    ],
    de: [
      ['UCbxb2fqe9oNgglAoYqsYOtQ', 'Easy German', L, 'language'],
      ['UCCAI6jmeW5hWz2-jaLPqLUQ', 'Deutsch mit Marija', L, 'language'],
      ['UCzxztVPUVqd6iI1wGZcyalg', 'YourGermanTeacher', L, 'language'],
      ['UCaeT58uDMlPpBlwAYaxN0LA', 'Learn German', L, 'language'],
      ['UC5NOEUbkLheQcaaRldYW5GA', 'tagesschau', N, 'news'],
      ['UCKGMHVipEvuZudhHD05FOYA', 'Simplicissimus', N, 'science'],
      ['UCOgPGtSnFR6GM-AkzCnxqMQ', 'funk', N, 'culture'],
    ],
    it: [
      ['UChpDG_WQkf_2tgLUr9xTR0g', 'Easy Italian', L, 'language'],
      ['UCegEedDeryCYSVT7eBCm-RQ', 'Podcast Italiano', L, 'language'],
      ['UChJtl-bJFgQit_BmjL5axtg', 'Italiano Automatico', L, 'language'],
      ['UCx7EWheHmjCW3vX8K2d09vg', 'Geopop', N, 'science'],
      ['UCZM5aON36Iw0o0ngTaQSWVA', 'Will Media', N, 'news'],
      ['UCRCWJCFoZUvkkWzIqzfBy6g', 'Nova Lectio', N, 'culture'],
      ['UCH-y44M0pvwaZx2rTq0rJoQ', 'Barbascura X', N, 'comedy'],
    ],
    pt: [
      ['UCGs6EbIt75S4IMKPRUU0JNQ', 'Speaking Brazilian', L, 'language'],
      ['UCDqH89_8ThHUWatP2sLC1Qw', 'Portuguese With Leo', L, 'language'],
      ['UCDx_oRfWBSuLxlHTOtIQO1g', 'Plain Portuguese', L, 'language'],
      ['UCKHhA5hN2UohhFDfNXB_cvQ', 'Manual do Mundo', N, 'science'],
      ['UCEWHPFNilsT0IfQfutVzsag', 'Porta dos Fundos', N, 'comedy'],
      ['UClu474HMt895mVxZdlIHXEA', 'Nerdologia', N, 'science'],
      ['UCn9Erjy00mpnWeLnRqhsA1g', 'Ciência Todo Dia', N, 'science'],
    ],
    ja: [
      ['UCQ_MqAw18jFTlBB-f8BP7dw', 'QuizKnock', N, 'culture'],
      ['UCZf__ehlCEBPop-_sldpBUQ', 'HikakinTV', N, 'comedy'],
    ],
    ko: [
      ['UCcA88_Z7wQWMoQ9bKwjuanA', 'Korean Unnie', L, 'language'],
      ['UCCaFYslhot_g4QxMjAcC0gg', "Didi's Korean Culture", L, 'language'],
      ['UCgheNMc3gGHLsT-RISdCzDQ', 'Sebasi Talk', N, 'culture'],
      ['UCwx6n_4OcLgzAGdty0RWCoA', 'Workman', N, 'comedy'],
      ['UCRmm8763aqO0CoeLCA2jNSA', 'ootb STUDIO', N, 'comedy'],
    ],
    ru: [
      ['UCklUqFEcJqFnWKEBozw5p4g', 'Russian With Max', L, 'language'],
      ['UCyJznKYS9kkP7RWWq3YAbFw', 'Real Russian Club', L, 'language'],
      ['UCF0ZeqSkybD1aFtFxjA8z9w', 'Russian Progress', L, 'language'],
      ['UC101o-vQ2iOj9vr00JUlyKw', 'varlamov', N, 'travel'],
      ['UC1eFXmJNkjITxPFWTy6RsWg', 'Редакция', N, 'news'],
    ],
    en: [
      ['UCz4tgANd4yy8Oe0iXCdSWfA', 'English with Lucy', L, 'language'],
      ['UCvn_XCl_mgQmt3sD753zdJA', "Rachel's English", L, 'language'],
      ['UCsooa4yRKGN_zEE8iknghZA', 'TED-Ed', N, 'science'],
      ['UCAuUUnT6oDeKwE6v1NGQxug', 'TED', N, 'culture'],
      ['UCHnyfMqiRRG1u-2MsSQLbXA', 'Veritasium', N, 'science'],
      ['UCsXVk37bltHxD1rDPwtNM8Q', 'Kurzgesagt', N, 'science'],
      ['UCLXo7UDZvByw2ixzpQCufnA', 'Vox', N, 'news'],
      ['UCpVm7bg6pXKo1Pr6k5kxG9A', 'National Geographic', N, 'science'],
    ],
    nl: [
      ['UC1x1Tso1WzjvU7GhcJBVQhg', 'Easy Dutch', L, 'language'],
      ['UC5xziMuoFAOpX9mwUVhe2Jw', 'NOS', N, 'news'],
      ['UCExcZNwh_3Mwm4fF4VSiu2w', 'Nieuwsuur', N, 'news'],
    ],
    tr: [
      ['UC1U-NW0ci6d1aHLc2gOHv8Q', 'Easy Turkish', L, 'language'],
      ['UCv6jcPwFujuTIwFQ11jt1Yw', 'Barış Özcan', N, 'science'],
    ],
    pl: [['UCPG9JpJITL7xETpVylMyrqA', 'Easy Polish', L, 'language']],
    ar: [['UCnVGseMUtv2yFNC-dQ2JdSw', 'AJ+ عربي', N, 'news']],
  };
})(typeof globalThis !== 'undefined' ? globalThis : self);
