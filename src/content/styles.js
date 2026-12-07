/* Subling — styles for everything inside the overlay's shadow root. */
(function (g) {
  const SL = (g.SL = g.SL || {});
  SL.CSS = `
:host{all:initial}
*{box-sizing:border-box}
[hidden]{display:none !important}
.ico{display:block;flex:none}
button{font:inherit;color:inherit;background:none;border:0;margin:0;padding:0;cursor:pointer}
button:focus-visible,select:focus-visible,input:focus-visible,a:focus-visible{outline:2px solid #0a84ff;outline-offset:2px}

/* ---------- stage over the video ---------- */
.sl-stage{position:fixed;pointer-events:none;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Hiragino Sans","Hiragino Kaku Gothic ProN","Noto Sans CJK JP","Noto Sans","Apple SD Gothic Neo","Microsoft YaHei",sans-serif;--fs:24px;--bottom:9%}
.sl-stage.off .sl-subs{display:none}
.sl-subs{position:absolute;left:50%;bottom:var(--bottom);transform:translateX(-50%);width:max-content;max-width:88%;display:flex;flex-direction:column;align-items:center;gap:.28em;pointer-events:auto;text-align:center;font-size:var(--fs);line-height:1.38}
.sl-subs.empty{pointer-events:none}
.sl-line{max-width:100%;white-space:pre-wrap;overflow-wrap:anywhere}
.sl-line:empty{display:none}
.sl-primary{color:#fff;font-weight:600;letter-spacing:.005em;background:rgba(10,10,12,.74);padding:.12em .5em;border-radius:.3em;-webkit-box-decoration-break:clone;box-decoration-break:clone;text-shadow:0 1px 2px rgba(0,0,0,.6)}
.sl-primary ruby{ruby-position:over}
.sl-primary:has(rt){line-height:1.95;padding-top:.05em}
.sl-primary rt{font-size:.48em;font-weight:500;color:rgba(255,255,255,.86);letter-spacing:0;text-shadow:none;user-select:none}
.sl-roman{color:rgba(255,255,255,.82);font-size:.62em;background:rgba(10,10,12,.66);padding:.1em .55em;border-radius:.3em}
.sl-secondary{color:#e5e5ea;font-size:.72em;font-weight:500;background:rgba(10,10,12,.66);padding:.12em .55em;border-radius:.3em;-webkit-box-decoration-break:clone;box-decoration-break:clone;transition:filter .15s}
.tr-blur .sl-secondary{filter:blur(.32em)}
.tr-blur .sl-secondary:hover{filter:none}
.tr-hide .sl-secondary{display:none}
.p-blur .sl-primary{filter:blur(.3em);transition:filter .15s}
.p-blur .sl-subs:hover .sl-primary{filter:none}
.small .sl-subs{max-width:96%}

.w{cursor:pointer;border-radius:.18em;text-decoration-thickness:.09em;text-underline-offset:.2em;transition:background-color .1s}
.w:hover{background:rgba(255,255,255,.2)}
.hl-underline .w.st-new{text-decoration-line:underline;text-decoration-color:var(--sl-new,#4ea1ff)}
.hl-underline .w.st-learning{text-decoration-line:underline;text-decoration-color:var(--sl-learning,#ffb02e)}
.hl-text .w.st-new{color:var(--sl-new,#4ea1ff)}
.hl-text .w.st-learning{color:var(--sl-learning,#ffb02e)}
.hl-background .w.st-new{background:color-mix(in srgb,var(--sl-new,#4ea1ff) 38%,transparent)}
.hl-background .w.st-learning{background:color-mix(in srgb,var(--sl-learning,#ffb02e) 38%,transparent)}

/* ---------- toolbar ---------- */
.sl-bar{position:absolute;top:12px;left:12px;display:flex;align-items:center;gap:2px;padding:4px;border-radius:12px;background:rgba(28,28,30,.9);border:1px solid rgba(255,255,255,.1);color:#f2f2f7;font-size:13px;pointer-events:auto;opacity:0;transform:translateY(-4px);transition:opacity .18s,transform .18s;max-width:calc(100% - 24px);overflow-x:auto;scrollbar-width:none}
.sl-stage.active .sl-bar,.sl-bar:hover,.sl-bar:focus-within{opacity:1;transform:none}
.bb{height:30px;min-width:30px;display:inline-flex;align-items:center;justify-content:center;border-radius:8px;color:#f2f2f7;white-space:nowrap}
.bb:hover{background:rgba(255,255,255,.12)}
.bb.txt{padding:0 9px;font-weight:500}
.bb.on{background:#0a84ff;color:#fff}
.bb.warn{color:#ffd60a}
.bb[data-mode=blur] .ico{filter:blur(.6px)}
.bb[data-mode=hide]{opacity:.55}
.bb.comp{font-variant-numeric:tabular-nums;color:#d1d1d6}
.div{width:1px;height:18px;background:rgba(255,255,255,.16);margin:0 4px;flex:none}

.sl-menu{position:absolute;top:56px;left:12px;width:300px;max-width:calc(100% - 24px);padding:12px;border-radius:14px;background:#1c1c1e;border:1px solid rgba(255,255,255,.1);box-shadow:0 12px 32px rgba(0,0,0,.45);color:#f2f2f7;font:13px/1.4 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;pointer-events:auto;display:flex;flex-direction:column;gap:8px}
.mh{font-size:12px;font-weight:600;color:#aeaeb2}
.mrow{display:flex;align-items:center;gap:8px}
.ml{flex:1;color:#d1d1d6}
.mv{min-width:56px;text-align:center;font-variant-numeric:tabular-nums}
select{width:100%;height:32px;border-radius:8px;background:#2c2c2e;color:#f2f2f7;border:1px solid rgba(255,255,255,.12);padding:0 8px;font:inherit}

.sl-hint{position:absolute;left:50%;top:14%;transform:translateX(-50%);max-width:80%;padding:8px 14px;border-radius:10px;background:rgba(28,28,30,.92);color:#f2f2f7;font:13px/1.4 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;text-align:center}
.sl-drop{position:absolute;inset:12px;border:2px dashed rgba(255,255,255,.7);border-radius:16px;display:flex;align-items:center;justify-content:center;color:#fff;background:rgba(0,0,0,.55);font:600 18px -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}

/* ---------- shared controls ---------- */
.btn{display:inline-flex;align-items:center;gap:6px;height:34px;padding:0 12px;border-radius:9px;background:#2c2c2e;color:#f2f2f7;font-weight:500;font-size:13px;border:1px solid rgba(255,255,255,.08)}
.btn:hover{background:#3a3a3c}
.btn.primary{background:#0a84ff;color:#fff;border-color:transparent}
.btn.primary:hover{background:#2491ff}
.btn:disabled{opacity:.6;cursor:default}
.btn.sm{height:28px;padding:0 9px;font-size:12px}
.btn kbd{font:600 11px -apple-system,sans-serif;opacity:.75;border:1px solid rgba(255,255,255,.35);border-radius:4px;padding:0 4px;margin-left:2px}
.ib{width:30px;height:30px;display:inline-flex;align-items:center;justify-content:center;border-radius:8px;color:#d1d1d6;flex:none}
.ib:hover{background:rgba(255,255,255,.1);color:#fff}
.ib.sm{width:24px;height:24px;border-radius:6px}
.ib.xs{width:22px;height:22px;border-radius:6px;display:inline-flex;vertical-align:middle}

/* ---------- lookup card ---------- */
.sl-card{position:fixed;pointer-events:auto;display:flex;flex-direction:column;background:#1c1c1e;color:#f2f2f7;border:1px solid rgba(255,255,255,.1);border-radius:14px;box-shadow:0 16px 40px rgba(0,0,0,.5);font:14px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Hiragino Sans","Noto Sans",sans-serif;overflow:hidden;max-height:70vh;animation:sl-in .14s ease-out}
@keyframes sl-in{from{opacity:0;transform:translateY(4px)}to{opacity:1;transform:none}}
@media (prefers-reduced-motion:reduce){.sl-card,.sl-bar,.sl-toast{animation:none;transition:none}}
.sl-card .hd{padding:12px 12px 10px 14px;border-bottom:1px solid rgba(255,255,255,.08);display:flex;flex-direction:column;gap:10px}
.hw-row{display:flex;align-items:center;gap:6px;min-width:0}
.hw{display:flex;align-items:baseline;gap:8px;min-width:0;flex-wrap:wrap}
.word{font-size:24px;font-weight:700;letter-spacing:-.01em;overflow-wrap:anywhere}
.reading{font-size:15px;color:#aeaeb2;font-weight:400}
.sp{flex:1}
.seg{display:grid;grid-template-columns:repeat(4,1fr);background:#2c2c2e;border-radius:9px;padding:2px;gap:2px}
.seg button{height:28px;border-radius:7px;font-size:12px;font-weight:500;color:#d1d1d6}
.seg button:hover{background:rgba(255,255,255,.07)}
.seg button.on{background:#48484a;color:#fff}
.seg button.on.s0{background:var(--sl-new,#4ea1ff);color:#06213d}
.seg button.on.s1{background:var(--sl-learning,#ffb02e);color:#3a2500}
.seg button.on.s2{background:#30d158;color:#04290f}
.seg button.on.s3{background:#636366;color:#fff}
.sl-card .bd{overflow-y:auto;padding:4px 14px 12px;overscroll-behavior:contain;scrollbar-width:thin}
.sec{padding:10px 0;border-bottom:1px solid rgba(255,255,255,.06)}
.sec:last-child{border-bottom:0}
details.sec summary{list-style:none;cursor:pointer}
details.sec summary::-webkit-details-marker{display:none}
details.sec summary h4::after{content:" ›";color:#8e8e93}
details.sec[open] summary h4::after{content:" ⌄"}
.sec h4{margin:0 0 6px;font-size:12px;font-weight:600;color:#aeaeb2}
.muted{color:#8e8e93}
.gloss{font-size:16px;font-weight:600;margin-bottom:6px}
.pos-row{display:flex;flex-wrap:wrap;align-items:center;gap:5px;margin:4px 0}
.pos{font-size:11px;color:#8e8e93;font-style:italic;margin-right:2px}
.chip{background:#2c2c2e;border-radius:6px;padding:1px 7px;font-size:13px}
.base{padding:8px 0 0;font-size:13px;color:#aeaeb2}
.lnk{color:#64d2ff;font-weight:600;text-decoration:underline;text-underline-offset:2px}
ol{margin:2px 0 6px;padding-left:20px}
li{margin:2px 0}
.ex-mini{color:#aeaeb2;font-size:12.5px;margin-top:2px}
.ex-mini span{color:#8e8e93}
.ex{padding:5px 0;font-size:14px}
.ex .tr{color:#aeaeb2;font-size:13px}
.ex.row{display:flex;gap:8px;text-align:left;width:100%;border-radius:8px;padding:5px 6px;margin:0 -6px;width:calc(100% + 12px)}
.ex.row:hover{background:rgba(255,255,255,.06)}
.ex.row .t{color:#8e8e93;font-variant-numeric:tabular-nums;font-size:12px;padding-top:2px;flex:none}
mark{background:rgba(255,214,10,.28);color:inherit;border-radius:3px;padding:0 1px}
.jentry{margin-bottom:6px}
.jhw{font-weight:600}
.tag{display:inline-block;font-size:10.5px;font-weight:600;color:#d1d1d6;background:#3a3a3c;border-radius:4px;padding:0 5px;margin-left:5px;vertical-align:middle}
.sent .s{font-size:14.5px}
.sent .tr{color:#aeaeb2;font-size:13px;margin-top:3px}
.links{display:flex;flex-wrap:wrap;gap:4px 12px;padding:10px 0 2px;font-size:12px}
.links a{color:#64d2ff;text-decoration:none}
.links a:hover{text-decoration:underline}
.sl-card .ft{display:flex;gap:8px;padding:10px 12px;border-top:1px solid rgba(255,255,255,.08);background:#1c1c1e}
.sl-card .ft .primary{flex:1;justify-content:center}
.sk{height:12px;border-radius:6px;background:linear-gradient(90deg,#2c2c2e,#3a3a3c,#2c2c2e);background-size:200% 100%;animation:sl-sk 1.2s linear infinite;margin:6px 0;width:90%}
.sk.short{width:55%}
@keyframes sl-sk{to{background-position:-200% 0}}

/* ---------- transcript panel ---------- */
.sl-panel{position:fixed;top:0;right:0;bottom:0;width:min(380px,92vw);pointer-events:auto;display:flex;flex-direction:column;background:#1c1c1e;color:#f2f2f7;border-left:1px solid rgba(255,255,255,.1);font:14px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Hiragino Sans","Noto Sans",sans-serif;box-shadow:-12px 0 32px rgba(0,0,0,.35)}
.ph{display:flex;align-items:center;gap:8px;padding:12px 10px 8px 16px}
.ph strong{font-size:16px}
.ptools{padding:0 16px 10px;display:flex;flex-direction:column;gap:8px;border-bottom:1px solid rgba(255,255,255,.08)}
.ptools label{display:flex;flex-direction:column;gap:3px;font-size:12px;font-weight:600;color:#aeaeb2}
.prow{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.search{flex:1;display:flex;align-items:center;gap:6px;height:30px;padding:0 9px;border-radius:8px;background:#2c2c2e;color:#8e8e93;min-width:140px}
.search input{flex:1;min-width:0;background:none;border:0;color:#f2f2f7;font:inherit;font-size:13px;outline:none}
.delay{display:flex;align-items:center;gap:2px;font-size:12px;font-variant-numeric:tabular-nums;color:#d1d1d6}
.dv{min-width:52px;text-align:center}
.pstat{font-size:12px;color:#8e8e93;font-variant-numeric:tabular-nums}
.plist{flex:1;overflow-y:auto;padding:6px 6px 24px;overscroll-behavior:contain;scrollbar-width:thin}
.row{display:flex;gap:8px;padding:7px 8px;border-radius:10px;align-items:flex-start}
.row:hover{background:rgba(255,255,255,.05)}
.row.cur{background:rgba(10,132,255,.18)}
.row .t{color:#8e8e93;font-size:12px;font-variant-numeric:tabular-nums;padding-top:2px;min-width:38px;text-align:left}
.row .t:hover{color:#64d2ff}
.row .tx{flex:1;min-width:0}
.row .p{font-size:15px}
.row .s{font-size:12.5px;color:#aeaeb2;margin-top:1px}
.row .add{opacity:0}
.row:hover .add{opacity:1}
.i1{display:inline-block;margin-left:6px;font-size:10px;font-weight:700;color:#30d158;border:1px solid rgba(48,209,88,.5);border-radius:4px;padding:0 4px;vertical-align:middle}
.plist .w{border-radius:3px}
.plist .w.st-new{text-decoration:underline 2px var(--sl-new,#4ea1ff);text-underline-offset:3px}
.plist .w.st-learning{text-decoration:underline 2px var(--sl-learning,#ffb02e);text-underline-offset:3px}
.plist .w:hover{background:rgba(255,255,255,.12)}
.empty{padding:24px 12px;color:#8e8e93;text-align:center}

/* ---------- toast ---------- */
.sl-toast{position:fixed;left:50%;top:18px;transform:translate(-50%,-8px);opacity:0;pointer-events:none;max-width:min(520px,90vw);padding:9px 16px;border-radius:12px;background:#1c1c1e;color:#f2f2f7;border:1px solid rgba(255,255,255,.12);box-shadow:0 8px 24px rgba(0,0,0,.4);font:500 13.5px/1.4 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;transition:opacity .18s,transform .18s;text-align:center}
.sl-toast.show{opacity:1;transform:translate(-50%,0)}
.sl-toast[data-kind=ok]{border-color:rgba(48,209,88,.55)}
.sl-toast[data-kind=warn]{border-color:rgba(255,159,10,.6)}
.sl-toast[data-kind=error]{border-color:rgba(255,69,58,.7)}
`;
})(typeof globalThis !== 'undefined' ? globalThis : self);
