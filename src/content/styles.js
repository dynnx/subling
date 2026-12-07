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
.sl-stage{position:fixed;pointer-events:none;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Hiragino Sans","Hiragino Kaku Gothic ProN","Noto Sans CJK JP","Noto Sans","Apple SD Gothic Neo","Microsoft YaHei",sans-serif;--fs:24px;--bottom:9%;--cb:56px;--lift:0px}
.sl-stage.off .sl-subs{display:none}
.sl-subs{position:absolute;left:50%;bottom:var(--bottom);transform:translate(-50%,calc(-1 * var(--lift)));transition:transform .15s ease-out;width:max-content;max-width:88%;display:flex;flex-direction:column;align-items:center;gap:.28em;pointer-events:auto;text-align:center;font-size:var(--fs);line-height:1.38}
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

/* bookmark button beside the line: shows on hover (and stays, dimmed, on a bookmarked line) */
.sl-bm{position:absolute;left:100%;top:calc(.81em - 14px);height:28px;padding-left:8px;display:flex;align-items:center;opacity:0;transition:opacity .15s ease-out;font-size:inherit;line-height:1}
.sl-bm .c{width:28px;height:28px;border-radius:50%;display:flex;align-items:center;justify-content:center;background:rgba(10,10,12,.62);color:rgba(255,255,255,.9)}
.sl-bm:hover .c{background:rgba(44,44,46,.92);color:#fff}
.sl-bm.on .c{color:#0a84ff}
.sl-subs:hover .sl-bm{opacity:1}
.sl-bm.on{opacity:.6}
.sl-bm:focus-visible{opacity:1;outline:none}
.sl-bm:focus-visible .c{outline:2px solid #0a84ff;outline-offset:1px}
.sl-subs.empty .sl-bm{display:none}
/* narrow players: above the line's right end instead of beside it (no room at the side) */
.small .sl-bm{left:auto;right:0;top:auto;bottom:100%;padding:0 0 4px}
.small .sl-bm .c{width:26px;height:26px}
@media (hover:none){.sl-bm{opacity:.8}}

.w{cursor:pointer;border-radius:.18em;text-decoration-thickness:.09em;text-underline-offset:.2em;transition:background-color .1s}
.w:hover{background:rgba(255,255,255,.2)}
.hl-underline .w.st-new{text-decoration-line:underline;text-decoration-color:var(--sl-new,#4ea1ff)}
.hl-underline .w.st-learning{text-decoration-line:underline;text-decoration-color:var(--sl-learning,#ffb02e)}
.hl-text .w.st-new{color:var(--sl-new,#4ea1ff)}
.hl-text .w.st-learning{color:var(--sl-learning,#ffb02e)}
.hl-background .w.st-new{background:color-mix(in srgb,var(--sl-new,#4ea1ff) 38%,transparent)}
.hl-background .w.st-learning{background:color-mix(in srgb,var(--sl-learning,#ffb02e) 38%,transparent)}

/* ---------- toolbar: bottom-left, just above the site's control bar ---------- */
/* Hidden while watching (settings.toolbar 'auto'); fades in near the bottom of the picture. */
.sl-bar{position:absolute;left:12px;bottom:0;display:flex;align-items:center;gap:1px;padding:3px;border-radius:10px;background:rgba(28,28,30,.86);border:1px solid rgba(255,255,255,.08);color:#f2f2f7;font:500 12px/1 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;pointer-events:none;visibility:hidden;opacity:0;transform:translateY(calc(6px - var(--cb)));transition:opacity .15s ease-out,transform .15s ease-out,visibility 0s linear .15s;max-width:calc(100% - 24px);overflow-x:auto;scrollbar-width:none}
.sl-bar::-webkit-scrollbar{display:none}
.sl-stage.bar-on .sl-bar{pointer-events:auto;visibility:visible;opacity:1;transform:translateY(calc(-1 * var(--cb)));transition-delay:0s}
.sl-stage.tb-hidden .sl-bar,.sl-stage.tb-hidden .sl-menu{display:none}
.bb{height:28px;min-width:28px;display:inline-flex;align-items:center;justify-content:center;border-radius:7px;color:#e5e5ea;white-space:nowrap;flex:none}
.bb:hover{background:rgba(255,255,255,.12);color:#fff}
.bb.txt{padding:0 7px;color:#aeaeb2}
.bb.txt:hover{color:#f2f2f7}
.bb.on{color:#0a84ff;background:rgba(10,132,255,.16)}
.bb.warn{color:#ffd60a}
.bb[data-mode=blur] .ico{filter:blur(.6px)}
.bb[data-mode=hide]{opacity:.5}
.bb.comp{font-variant-numeric:tabular-nums}
.small .bb.comp{display:none}
.div{width:1px;height:14px;background:rgba(255,255,255,.14);margin:0 3px;flex:none}

/* track menu: opens upward from the bar */
.sl-menu{position:absolute;left:12px;bottom:calc(var(--cb) + 40px);width:300px;max-width:calc(100% - 24px);max-height:calc(100% - var(--cb) - 56px);overflow-y:auto;overscroll-behavior:contain;padding:12px;border-radius:14px;background:#1c1c1e;border:1px solid rgba(255,255,255,.1);box-shadow:0 12px 32px rgba(0,0,0,.45);color:#f2f2f7;font:13px/1.4 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;pointer-events:auto;display:flex;flex-direction:column;gap:8px}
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
.ib.sm{width:28px;height:28px;border-radius:7px}
.ib.xs{width:28px;height:28px;border-radius:7px;display:inline-flex;vertical-align:middle}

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
.pstat{font-size:12px;color:#8e8e93;font-variant-numeric:tabular-nums;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}
.pfoot{justify-content:space-between;flex-wrap:nowrap}
.chips{display:flex;gap:4px;flex:none}
.chip{height:28px;padding:0 11px;border-radius:14px;display:inline-flex;align-items:center;gap:5px;font-size:12px;font-weight:500;color:#d1d1d6;background:#2c2c2e}
.chip:hover{background:#3a3a3c;color:#f2f2f7}
.chip.on{background:#0a84ff;color:#fff}
.chip .n{font-variant-numeric:tabular-nums;opacity:.8}
.chip .n:empty{display:none}
.plist{flex:1;overflow-y:auto;padding:6px 6px 24px;overscroll-behavior:contain;scrollbar-width:thin}
.row{display:flex;gap:8px;padding:7px 8px;border-radius:10px;align-items:flex-start}
.row:hover{background:rgba(255,255,255,.05)}
.row.cur{background:rgba(10,132,255,.18)}
.row .t{color:#8e8e93;font-size:12px;font-variant-numeric:tabular-nums;padding-top:2px;min-width:38px;text-align:left}
.row .t:hover{color:#64d2ff}
.row .tx{flex:1;min-width:0}
.row .p{font-size:15px}
.row .s{font-size:12.5px;color:#aeaeb2;margin-top:1px}
.row .acts{display:flex;gap:0;flex:none;margin:-4px -4px -4px 0}
.row .acts .ib{opacity:0;color:#aeaeb2}
.row .acts .ib:hover{color:#fff}
.row:hover .acts .ib,.row .acts .ib:focus-visible{opacity:1}
.row.bm .bmk{opacity:1;color:#0a84ff}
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

@media (prefers-reduced-motion:reduce){
.sl-subs,.sl-bar,.sl-bm,.sl-toast,.sl-secondary,.p-blur .sl-primary{transition:none !important}
}
`;
})(typeof globalThis !== 'undefined' ? globalThis : self);
