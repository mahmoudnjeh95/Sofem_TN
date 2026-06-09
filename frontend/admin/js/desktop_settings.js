/**
 * SOFEM MES Desktop — local PostgreSQL settings panel
 * Only loaded when window.sofemDesktop is present (Electron shell).
 */

(async function initDesktopSettings() {
  if (!window.sofemDesktop) return;

  const cfg = await window.sofemDesktop.getConfig();

  // Inject a "Connexion locale" item in the settings sidebar if present
  const nav = document.querySelector('#settings-nav') || document.querySelector('.settings-sidebar');
  if (nav) {
    const li = document.createElement('li');
    li.className = 'nav-item';
    li.innerHTML = `<a class="nav-link" href="#" onclick="showDesktopPanel();return false;">
      <i class="bi bi-hdd-network me-2"></i>Base de données locale
    </a>`;
    nav.appendChild(li);
  }

  // Inject the panel HTML into the page
  const container = document.getElementById('settings-content') || document.body;
  const panel = document.createElement('div');
  panel.id = 'desktop-db-panel';
  panel.style.cssText = 'display:none;padding:24px;max-width:520px';
  panel.innerHTML = `
    <h5 style="margin-bottom:20px;font-weight:700">
      <i class="bi bi-hdd-network me-2" style="color:#38bdf8"></i>
      Connexion PostgreSQL locale
    </h5>
    <div style="display:grid;gap:14px">
      <div>
        <label class="form-label">Hôte</label>
        <input id="dsk-host" class="form-control" value="${cfg.pg_host}">
      </div>
      <div>
        <label class="form-label">Port</label>
        <input id="dsk-port" class="form-control" type="number" value="${cfg.pg_port}">
      </div>
      <div>
        <label class="form-label">Utilisateur</label>
        <input id="dsk-user" class="form-control" value="${cfg.pg_user}">
      </div>
      <div>
        <label class="form-label">Mot de passe</label>
        <input id="dsk-pass" class="form-control" type="password" value="${cfg.pg_password}">
      </div>
      <div>
        <label class="form-label">Base de données</label>
        <input id="dsk-db" class="form-control" value="${cfg.pg_database}">
      </div>
    </div>
    <div style="margin-top:20px;display:flex;gap:10px">
      <button class="btn btn-primary" onclick="saveDesktopConfig()">
        <i class="bi bi-save me-1"></i>Enregistrer et redémarrer
      </button>
      <button class="btn btn-outline-secondary" onclick="testDesktopConnection()">
        <i class="bi bi-plug me-1"></i>Tester la connexion
      </button>
    </div>
    <div id="dsk-msg" style="margin-top:12px;font-size:13px"></div>
  `;
  container.appendChild(panel);

  window.showDesktopPanel = function() {
    document.querySelectorAll('.settings-pane').forEach(p => p.style.display = 'none');
    panel.style.display = '';
  };

  window.saveDesktopConfig = async function() {
    const data = {
      pg_host:     document.getElementById('dsk-host').value.trim(),
      pg_port:     parseInt(document.getElementById('dsk-port').value),
      pg_user:     document.getElementById('dsk-user').value.trim(),
      pg_password: document.getElementById('dsk-pass').value,
      pg_database: document.getElementById('dsk-db').value.trim(),
    };
    await window.sofemDesktop.setConfig(data);
    document.getElementById('dsk-msg').innerHTML =
      '<span style="color:#22c55e">✅ Enregistré — redémarrage du serveur…</span>';
    const ok = await window.sofemDesktop.restartServer();
    document.getElementById('dsk-msg').innerHTML = ok
      ? '<span style="color:#22c55e">✅ Serveur reconnecté.</span>'
      : '<span style="color:#ef4444">❌ Impossible de se connecter. Vérifiez les paramètres.</span>';
  };

  window.testDesktopConnection = async function() {
    document.getElementById('dsk-msg').textContent = 'Test en cours…';
    try {
      const r = await fetch('/api/health');
      const d = await r.json();
      document.getElementById('dsk-msg').innerHTML =
        `<span style="color:#22c55e">✅ Serveur OK — v${d.version}</span>`;
    } catch (e) {
      document.getElementById('dsk-msg').innerHTML =
        `<span style="color:#ef4444">❌ Serveur inaccessible: ${e.message}</span>`;
    }
  };
})();
