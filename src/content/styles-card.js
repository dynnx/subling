/* Subling — styles for the lookup card (appended to the overlay's shadow CSS). */
(function (g) {
  const SL = (g.SL = g.SL || {});
  SL.CSS = (SL.CSS || '') + `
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

`;
})(typeof globalThis !== 'undefined' ? globalThis : self);
