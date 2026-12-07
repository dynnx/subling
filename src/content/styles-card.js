/* Subling — styles for the lookup card (appended to the overlay's shadow CSS). */
(function (g) {
  const SL = (g.SL = g.SL || {});
  SL.CSS = (SL.CSS || '') + `
/* ---------- lookup card ---------- */
.sl-card{position:fixed;pointer-events:auto;display:flex;flex-direction:column;background:#1c1c1e;color:#f2f2f7;border:1px solid rgba(255,255,255,.1);border-radius:14px;box-shadow:0 12px 32px rgba(0,0,0,.45);font:14px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Hiragino Sans","Noto Sans",sans-serif;overflow:hidden;max-height:70vh;animation:sl-in .14s ease-out}
.sl-card .cin{display:contents}
@keyframes sl-in{from{opacity:0;transform:translateY(4px)}to{opacity:1;transform:none}}
@media (prefers-reduced-motion:reduce){.sl-card,.sl-bar,.sl-toast{animation:none;transition:none}.sk{animation:none}}

/* header: word, reading, listen · selection · close */
.sl-card .hd{flex:none;display:flex;align-items:center;gap:4px;padding:10px 8px 8px 14px;border-bottom:1px solid rgba(255,255,255,.08)}
.hw{display:flex;align-items:baseline;gap:8px;min-width:0;flex-wrap:wrap}
.word{font-size:22px;font-weight:700;letter-spacing:-.01em;line-height:1.2;overflow-wrap:anywhere}
.reading{font-size:14px;color:#aeaeb2;font-weight:400}
.ib.play{color:#0a84ff;margin-left:2px}
.ib.play:hover{color:#409cff}
.sp{flex:1}
.span-ctl{display:inline-flex;gap:1px;padding:1px;border-radius:7px;background:#2c2c2e;margin-right:2px}
.span-ctl .ib.sm{width:22px;height:22px}

/* body */
.sl-card .bd{flex:1 1 auto;min-height:0;overflow-y:auto;padding:2px 14px 10px;overscroll-behavior:contain;scrollbar-width:thin}
.sec{padding:9px 0;border-bottom:1px solid rgba(255,255,255,.06)}
.sec:last-child{border-bottom:0}
details.sec summary{list-style:none;cursor:pointer}
details.sec summary::-webkit-details-marker{display:none}
details.sec summary h4{margin:0}
details.sec summary h4::after{content:" ›";color:#8e8e93}
details.sec[open] summary h4{margin-bottom:6px}
details.sec[open] summary h4::after{content:" ⌄"}
.sec h4{margin:0 0 5px;font-size:12px;font-weight:600;color:#aeaeb2}
.muted{color:#8e8e93}
.tr-sec{min-height:44px}
.gloss{font-size:16px;font-weight:600;margin-bottom:4px}
.pos-row{display:flex;flex-wrap:wrap;align-items:center;gap:5px;margin:4px 0}
.pos{font-size:11px;color:#8e8e93;font-style:italic;margin-right:2px}
.chip{background:#2c2c2e;border-radius:6px;padding:1px 7px;font-size:13px}
.base{padding:5px 0 0;font-size:13px;color:#aeaeb2}
.lnk{color:#64d2ff;font-weight:600;text-decoration:underline;text-underline-offset:2px}
ol{margin:2px 0 6px;padding-left:20px}
li{margin:2px 0}
.ex-mini{color:#aeaeb2;font-size:12.5px;margin-top:2px}
.ex-mini span{color:#8e8e93}
.ex{padding:4px 0;font-size:14px}
.ex .tr{color:#aeaeb2;font-size:13px}
.ex.row{display:flex;gap:8px;text-align:left;border-radius:8px;padding:5px 6px;margin:0 -6px;width:calc(100% + 12px)}
.ex.row:hover{background:rgba(255,255,255,.06)}
.ex.row .t{color:#8e8e93;font-variant-numeric:tabular-nums;font-size:12px;padding-top:2px;flex:none}
mark{background:rgba(255,214,10,.28);color:inherit;border-radius:3px;padding:0 1px}
.jentry{margin-bottom:6px}
.jhw{font-weight:600}
.tag{display:inline-block;font-size:10.5px;font-weight:600;color:#d1d1d6;background:#3a3a3c;border-radius:4px;padding:0 5px;margin-left:5px;vertical-align:middle}
.sent .s{font-size:14.5px}
.sent .tr{color:#aeaeb2;font-size:13px;margin-top:3px}
.links{display:flex;flex-wrap:wrap;gap:4px 12px;padding:9px 0 2px;font-size:12px}
.links a{color:#64d2ff;text-decoration:none}
.links a:hover{text-decoration:underline}
.sk{display:block;height:12px;border-radius:6px;background:linear-gradient(90deg,#2c2c2e,#3a3a3c,#2c2c2e);background-size:200% 100%;animation:sl-sk 1.2s linear infinite;margin:6px 0;width:90%}
.sk.big{height:16px;width:60%}
.sk.short{width:55%}
@keyframes sl-sk{to{background-position:-200% 0}}

/* actions: Add to Anki · deck · copy */
.sl-card .ft{flex:none;display:flex;align-items:center;gap:6px;padding:8px 10px;border-top:1px solid rgba(255,255,255,.08);background:#1c1c1e}
.sl-card .ft .primary{flex:1 1 auto;min-width:0;justify-content:center}
.sl-card .ft .primary .lbl{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.sl-card .ft .deck{flex:0 1 auto;min-width:0;max-width:42%;gap:4px;padding:0 8px 0 10px;color:#d1d1d6}
.sl-card .ft .deck .dn{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.sl-card .ft .deck .ico{opacity:.7}
.sl-card .ft .deck.open{background:#3a3a3c}
.sl-card .ft .icon{flex:none;width:34px;padding:0;justify-content:center;color:#d1d1d6}

/* status: quiet row at the very bottom */
.stb{flex:none;display:flex;align-items:center;gap:8px;padding:5px 8px 6px 14px;border-top:1px solid rgba(255,255,255,.06);background:#1c1c1e;font-size:12px}
.stw{flex:1;min-width:0;color:#8e8e93;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.str{color:#636366}
.pill{flex:none;display:inline-flex;align-items:center;gap:5px;height:22px;padding:0 6px 0 8px;border-radius:11px;font-size:12px;font-weight:600;color:var(--c);background:color-mix(in srgb,var(--c) 14%,transparent)}
.pill:hover,.pill.open{background:color-mix(in srgb,var(--c) 24%,transparent)}
.pill .ico{opacity:.75}
.dot{display:inline-block;flex:none;width:7px;height:7px;border-radius:50%;background:var(--c)}

/* status + deck menus (fixed, so a short card never clips them) */
.cmenu{position:fixed;z-index:2;display:flex;flex-direction:column;min-width:180px;max-width:280px;padding:4px;border-radius:11px;background:#2c2c2e;border:1px solid rgba(255,255,255,.1);box-shadow:0 10px 28px rgba(0,0,0,.5);color:#f2f2f7;font-size:13px;overflow:hidden}
.cmenu.deck{width:260px}
.mi{display:flex;align-items:center;gap:8px;width:100%;min-height:30px;padding:0 8px;border-radius:7px;text-align:left}
.mi:hover,.mi:focus-visible,.mi.kb{background:rgba(255,255,255,.09);outline:none}
.mi .ml{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#f2f2f7}
.mi .ck{width:14px;flex:none;color:#0a84ff}
.mi kbd{font:600 11px -apple-system,sans-serif;color:#8e8e93;border:1px solid rgba(255,255,255,.18);border-radius:4px;padding:0 4px;min-width:16px;text-align:center}
.mi.new{color:#0a84ff}
.mi.new .ml{color:#0a84ff}
.cmenu .mh{padding:6px 8px 4px;font-size:12px;font-weight:600;color:#aeaeb2}
.mf{flex:none;display:flex;align-items:center;gap:6px;height:30px;margin:0 2px 4px;padding:0 8px;border-radius:8px;background:#1c1c1e;color:#8e8e93}
.mf input{flex:1;min-width:0;background:none;border:0;outline:none;color:#f2f2f7;font:inherit;font-size:13px}
.mf:focus-within{box-shadow:0 0 0 2px #0a84ff}
.ml-list{flex:1 1 auto;min-height:0;max-height:240px;overflow-y:auto;overscroll-behavior:contain;scrollbar-width:thin}
.mnote{padding:6px 8px;font-size:12px;line-height:1.4;color:#8e8e93}
.mnote .sk{width:70%;margin:2px 0}

`;
})(typeof globalThis !== 'undefined' ? globalThis : self);
