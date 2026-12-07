/* Subling — Sync section of the settings page (word lists, settings and phone cards through a secret GitHub Gist). */
(function () {
  const SL = globalThis.SL;
  const api = SL.api;
  const root = document.getElementById('sync');
  if (!root) return;

  const TOKEN_URL = 'https://github.com/settings/personal-access-tokens/new';

  const style = document.createElement('style');
  style.textContent = `
#sync .sy-steps{margin:6px 0 0;padding-left:18px;color:var(--text2)}
#sync .sy-steps li{margin:3px 0}
#sync .sy-token{flex:1;min-width:220px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px}
#sync .sy-err{color:var(--bad)}
#sync .sy-facts{display:grid;grid-template-columns:auto 1fr;gap:4px 16px;margin:10px 0 2px;font-size:13px}
#sync .sy-facts dt{color:var(--text2)}
#sync .sy-facts dd{margin:0;overflow-wrap:anywhere}`;
  document.head.appendChild(style);

  root.innerHTML = `
  <h2>Sync</h2>
  <p class="lead muted">Keep your word list, settings, bookmarks and cards made on your phone in step between browsers and the Subling iPhone app. There is no Subling server: everything goes to a secret gist in your own GitHub account.</p>

  <div class="card" id="syOff">
    <h3 class="ch">Connect GitHub</h3>
    <ol class="sy-steps small">
      <li><a href="${TOKEN_URL}" target="_blank" rel="noopener">Create a fine-grained token</a> on GitHub. Under <b>Account permissions</b>, set <b>Gists</b> to <b>Read and write</b>. Nothing else is needed. (A classic token with the <kbd>gist</kbd> scope also works.)</li>
      <li>Paste it here and choose Connect. Use the same token on your other browsers and in the iPhone app. A browser that joins later takes the settings already shared; word lists are combined.</li>
    </ol>
    <div class="row wrap gap">
      <input type="password" id="syToken" class="sy-token" placeholder="github_pat_…" autocomplete="off" spellcheck="false" aria-label="GitHub token">
      <button class="btn primary" id="syConnect">Connect</button>
    </div>
    <p class="small muted" style="margin:10px 0 0">The token stays in this browser only and is sent to nobody but GitHub.</p>
  </div>

  <div class="card" id="syOn" hidden>
    <div class="row"><span class="dot" id="syDot"></span><strong class="grow" id="syState">Connected</strong><button class="btn primary" id="syNow">Sync now</button><button class="btn danger" id="syOffBtn">Disconnect</button></div>
    <dl class="sy-facts">
      <dt>Account</dt><dd id="syLogin">—</dd>
      <dt>Last sync</dt><dd id="syLast" class="num">Never</dd>
      <dt>Words synced</dt><dd id="syWords" class="num">0</dd>
      <dt>Gist</dt><dd id="syGist">—</dd>
    </dl>
    <p class="small muted" style="margin:8px 0 0">Syncs when the browser starts, half a minute after you change a word, and every 15 minutes. If two devices change the same word, the later change wins.</p>
  </div>

  <p class="small" id="syMsg" role="status" aria-live="polite"></p>`;

  const $ = (id) => document.getElementById(id);

  function ago(ts) {
    if (!ts) return 'Never';
    const s = Math.round((Date.now() - ts) / 1000);
    if (s < 45) return 'Just now';
    if (s < 3600) return Math.round(s / 60) + ' min ago';
    if (s < 86400) return Math.round(s / 3600) + ' h ago';
    return new Date(ts).toLocaleString();
  }

  function msg(text, bad) {
    const m = $('syMsg');
    m.textContent = text || '';
    m.className = 'small' + (bad ? ' sy-err' : ' muted');
  }

  let last = null;
  async function render() {
    let st;
    try {
      st = await SL.send('sync.status');
    } catch (e) {
      msg(e.message, true);
      return;
    }
    last = st;
    $('syOff').hidden = st.connected;
    $('syOn').hidden = !st.connected;
    if (!st.connected) return;
    $('syLogin').textContent = st.login ? '@' + st.login : st.fromApp ? 'From the Subling app' : '—';
    $('syLast').textContent = st.busy ? 'Syncing…' : ago(st.lastSync);
    $('syWords').textContent = Number(st.words || 0).toLocaleString();
    const g = $('syGist');
    if (st.gistUrl && /^https:\/\/gist\.github\.com\//.test(st.gistUrl)) g.innerHTML = `<a href="${SL.esc(st.gistUrl)}" target="_blank" rel="noopener">Subling sync</a> <span class="muted small">(secret)</span>`;
    else g.textContent = 'Not created yet';
    const err = st.lastError;
    $('syDot').className = 'dot ' + (err ? 'bad' : st.lastSync ? 'ok' : '');
    $('syState').textContent = err ? 'Sync problem' : 'Connected';
    if (err) msg(err, true);
    else if ($('syMsg').classList.contains('sy-err')) msg('');
  }

  async function busy(btn, label, fn) {
    const was = btn.textContent;
    btn.disabled = true;
    btn.textContent = label;
    try {
      await fn();
    } finally {
      btn.disabled = false;
      btn.textContent = was;
    }
  }

  function summary(r) {
    if (!r || r.skipped) return 'Up to date.';
    const parts = [];
    if (r.pulled) parts.push(`${r.pulled} word${r.pulled === 1 ? '' : 's'} updated here`);
    if (r.pushed) parts.push(`${r.pushed} sent`);
    if (r.cards) parts.push(`${r.cards} card${r.cards === 1 ? '' : 's'} from your phone`);
    return parts.length ? 'Synced: ' + parts.join(', ') + '.' : 'Synced. Everything was already up to date.';
  }

  $('syConnect').onclick = () =>
    busy($('syConnect'), 'Connecting…', async () => {
      const token = $('syToken').value.trim();
      if (!token) {
        msg('Paste a GitHub token first.', true);
        $('syToken').focus();
        return;
      }
      msg('Checking the token with GitHub…');
      try {
        const r = await SL.send('sync.config.set', { token });
        $('syToken').value = '';
        msg(summary(r));
      } catch (e) {
        msg(e.message, true);
      }
      await render();
    });
  $('syToken').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') $('syConnect').click();
  });

  $('syNow').onclick = () =>
    busy($('syNow'), 'Syncing…', async () => {
      try {
        const r = await SL.send('sync.now');
        await render();
        msg(summary(r));
      } catch (e) {
        await render();
        msg(e.message, true);
      }
    });

  $('syOffBtn').onclick = async () => {
    if (!confirm('Stop syncing this browser? Your words stay here and in the gist; the token is removed from this browser.')) return;
    await SL.send('sync.disconnect').catch(() => {});
    msg('Disconnected. The gist is still in your GitHub account.');
    render();
  };

  // Keep the status fresh while the page is open (auto syncs, changes from other devices).
  api.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && (changes.syncState || changes.syncConfig)) render();
  });
  setInterval(() => {
    if (last && last.connected && root.classList.contains('on')) $('syLast').textContent = last.busy ? 'Syncing…' : ago(last.lastSync);
  }, 30000);

  render();
})();
