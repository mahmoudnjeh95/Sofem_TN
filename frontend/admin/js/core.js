// ── SOFEM MES v6.0 — core.js ─────────────────────────────
// Shared utilities: api(), $(), toast(), openModal(), helpers

const API = window.location.origin;


// ── Secure window.open for authenticated documents ───────────────────────
// Many call sites open "/api/...?token=<JWT>" (PDF, CSV). Putting the session
// JWT in a URL leaks it into server/proxy logs, history and Referer headers.
// This shim intercepts those calls, strips the token from the URL, fetches the
// document with an Authorization header and opens the resulting blob instead.
(function () {
  const _open = window.open.bind(window);
  window.open = function (url, target, features) {
    try {
      if (typeof url === 'string' && /[?&]token=/.test(url)) {
        const u = new URL(url, window.location.origin);
        if (u.origin === window.location.origin && u.pathname.startsWith('/api/')) {
          const tok = u.searchParams.get('token') || localStorage.getItem('token');
          u.searchParams.delete('token');
          const win = _open('', target || '_blank');   // open synchronously (popup blockers)
          if (win) win.document.write('<p style="font-family:sans-serif">Chargement…</p>');
          fetch(u.pathname + u.search, { headers: { Authorization: `Bearer ${tok}` } })
            .then(async r => {
              if (!r.ok) {
                const e = await r.json().catch(() => ({}));
                throw new Error(e.detail || e.error || `Erreur ${r.status}`);
              }
              return r.blob();
            })
            .then(blob => {
              const href = URL.createObjectURL(blob);
              if (win) win.location.href = href; else _open(href, '_blank');
              setTimeout(() => URL.revokeObjectURL(href), 120000);
            })
            .catch(err => {
              if (win) win.close();
              if (typeof toast === 'function') toast(err.message || 'Erreur document', 'err');
            });
          return win;
        }
      }
    } catch (e) { /* fall through to native open */ }
    return _open(url, target, features);
  };
})();

// HTML-escape any value before putting it into an innerHTML template.
/** Chart.js helpers: every chart names its axes and says how to read it (house rule, see frontend-v2 chartAxes.test). */
function chartAxis(text, color) { return { display: true, text: text, color: color, font: { size: 10, weight: '600' } }; }
function chartNote(text, color) { return { display: true, text: text, position: 'bottom', color: color, font: { size: 10, weight: 'normal' }, padding: { top: 6 } }; }

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
const escHtml = escapeHtml;

// Escape a value for use INSIDE a single-quoted JS string that sits inside an HTML
// attribute, e.g.  onclick="open('${escapeJs(x.nom)}')".  JS-escape first, then
// HTML-escape (the browser HTML-decodes the attribute before the JS runs).
function escapeJs(value) {
  return escapeHtml(String(value ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "\\'")
    .replace(/\r?\n/g, '\\n'));
}

// DOM helper
const $ = id => document.getElementById(id);

// API response cache — avoids redundant GETs within the cache window
const _apiCache = {};
const _API_CACHE_TTL = 15_000; // 15-second default TTL for GET requests

// Invalidate cache entries matching a URL prefix (call after mutations)
function apiInvalidate(prefix) {
  const keys = Object.keys(_apiCache);
  const toRemove = prefix ? keys.filter(k => k.startsWith(prefix)) : keys;
  toRemove.forEach(k => delete _apiCache[k]);
}

// API helper
async function api(path, method = 'GET', body = null) {
  // Cache GET responses to avoid redundant calls when navigating between pages
  if (method === 'GET') {
    const hit = _apiCache[path];
    if (hit && Date.now() - hit.ts < _API_CACHE_TTL) return hit.data;
  } else {
    // Any mutation invalidates related cache entries
    apiInvalidate(path.split('?')[0].replace(/\/\d+$/, ''));
  }

  const token = localStorage.getItem('token');
  const opts = {
    method,
    headers: { 'Content-Type': 'application/json',
                ...(token ? { 'Authorization': `Bearer ${token}` } : {}) }
  };
  if (body) opts.body = JSON.stringify(body);
  const res = await fetch(API + path, opts);
  if (res.status === 401) {
    // Token expired or invalid — clear and go to login
    // Use a small debounce so multiple simultaneous 401s don't stack
    if (!window._loggingOut) {
      window._loggingOut = true;
      localStorage.clear();
      window.location.replace('/');
    }
    return null;
  }
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: res.statusText }));
    throw new Error(err.detail || 'Erreur serveur');
  }
  if (res.status === 204) return {};
  const data = await res.json();
  if (method === 'GET') _apiCache[path] = { data, ts: Date.now() };
  return data;
}

// Silent API — for background polling; never redirects on 401, never throws
async function apiSilent(path) {
  try {
    const token = localStorage.getItem('token');
    const res = await fetch(API + path, {
      headers: { 'Content-Type': 'application/json',
                 ...(token ? { 'Authorization': `Bearer ${token}` } : {}) }
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

// Toast — stacking container-based
function _getToastContainer() {
  let c = document.getElementById('toast-container');
  if (!c) {
    c = document.createElement('div');
    c.id = 'toast-container';
    c.className = 'toast-container';
    document.body.appendChild(c);
  }
  return c;
}

function toast(msg, type = 'ok', duration = 3500) {
  const t = document.createElement('div');
  t.className = `toast toast-${type}`;
  // msg is rendered as TEXT: callers pass server error messages that can echo user input.
  const m = document.createElement('span');
  m.className = 'toast-msg';
  m.textContent = String(msg ?? '');
  const x = document.createElement('span');
  x.className = 'toast-x';
  x.textContent = '✕';
  x.addEventListener('click', () => t.remove());
  t.append(m, x);
  _getToastContainer().appendChild(t);
  setTimeout(() => t.classList.add('show'), 10);
  setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 300); }, duration);
}

// Modal
function openModal(id) { 
  $(id)?.classList.add('open');
  
  // Call modal-specific initialization functions
  if (id === 'm-bc') {
    initBCModal?.();
  } else if (id === 'm-da') {
    initDAModal?.();
  } else if (id === 'm-br') {
    initBRModal?.();
  }
}
function closeModal(id) { $(id)?.classList.remove('open'); }

document.addEventListener('click', e => {
  if (e.target.classList.contains('overlay')) e.target.classList.remove('open');
});

// ── Notification deep-link ────────────────────────────────
window._deepLink = null;

function openNotif(type, docId) {
  if (typeof closeNotifPanel === 'function') closeNotifPanel();
  const pageMap = {
    retard: 'orders', urgent: 'orders', soon: 'orders',
    stock: 'materials',
    da: 'achats', bc: 'achats', br: 'achats',
    nc: 'qualite', maint: 'maintenance', maintenance: 'maintenance',
  };
  if (docId) window._deepLink = { type, docId };
  navigate(pageMap[type] || 'dashboard');
}

function _flashElement(el) {
  if (!el) return;
  el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  el.style.transition = 'outline .25s, outline-offset .25s';
  el.style.outline = '2px solid var(--red)';
  el.style.outlineOffset = '2px';
  setTimeout(() => { el.style.outline = ''; el.style.outlineOffset = ''; }, 2500);
}

// ── Partager (mailto) ──────────────────────────────────────
function partagerDocument(docType, docId, defaultEmail, numero) {
  const token = localStorage.getItem('token');
  const pdfMap = {
    bl: `/api/bl/${docId}/pdf`,
    bc: `/api/achats/bc/${docId}/pdf`,
    da: `/api/achats/da/${docId}/pdf`,
  };
  const labelMap = { bl: 'Bon de Livraison', bc: 'Bon de Commande', da: "Demande d'Achat", facture: 'Facture' };

  // Open PDF in new tab so user can save/print it
  const pdfPath = pdfMap[docType];
  if (pdfPath) {
    window.open(`${API}${pdfPath}?token=${encodeURIComponent(token)}`, '_blank');
  }

  // Open email client via mailto
  const label   = labelMap[docType] || docType.toUpperCase();
  const subject = encodeURIComponent(`${label} N° ${numero} — SOFEM`);
  const body    = encodeURIComponent(
    `Bonjour,\n\nVeuillez trouver ci-joint le ${label} N° ${numero}.\n\nCordialement,\nSOFEM`
  );
  const a = document.createElement('a');
  a.href = `mailto:${defaultEmail || ''}?subject=${subject}&body=${body}`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

// Empty / loading table placeholders
function empty(cols, msg = 'Aucune donnée', icon = '◌') {
  return `<tr><td colspan="${cols}"><div style="display:flex;flex-direction:column;align-items:center;gap:.5rem;padding:2.5rem 1rem">
    <div style="font-size:32px;opacity:.2">${icon}</div>
    <div style="font-size:11px;color:var(--muted);font-family:'IBM Plex Mono',monospace;letter-spacing:.5px">${msg}</div>
  </div></td></tr>`;
}
function loading(cols) {
  return Array(4).fill(0).map(() =>
    `<tr>${Array(cols).fill(0).map(() =>
      `<td><div style="height:12px;background:var(--bg3);border-radius:3px;animation:dtSkel 1.2s ease infinite;opacity:.6;min-width:40px"></div></td>`
    ).join('')}</tr>`
  ).join('');
}

// Badge helpers
function pBadge(p) {
  const m = { URGENT:'b-urgent', HIGH:'b-high', NORMAL:'b-normal', LOW:'b-low' };
  const l = { URGENT:'URGENT', HIGH:'HAUTE', NORMAL:'NORMAL', LOW:'BASSE' };
  return `<span class="badge ${m[p]||'b-normal'}">${l[p]||p}</span>`;
}
function sBadge(s) {
  const m = { IN_PROGRESS:'b-inprogress', COMPLETED:'b-completed', DRAFT:'b-draft',
              APPROVED:'b-approved', CANCELLED:'b-cancelled' };
  const l = { IN_PROGRESS:'En Cours', COMPLETED:'Terminé', DRAFT:'Brouillon',
              APPROVED:'Approuvé', CANCELLED:'Annulé' };
  return `<span class="badge ${m[s]||'b-draft'}">${l[s]||s}</span>`;
}
function dateTd(d) {
  if (!d) return '—';
  const diff = (new Date(d) - new Date()) / 86400000;
  const c = diff < 0 ? 'color:var(--red);font-weight:600' : diff < 3 ? 'color:var(--accent)' : 'color:var(--muted)';
  return `<span style="font-family:'IBM Plex Mono',monospace;font-size:10px;${c}">${d}</span>`;
}

// Operations dots (dynamic)
function dots(ops) {
  if (!ops?.length) return '—';
  const cls = { COMPLETED: 'done', IN_PROGRESS: 'in_progress', PENDING: 'pending' };
  return `<div class="sdots">${ops.map(o => {
    const c = cls[o.statut] || 'pending';
    return `<div class="sd ${c}" title="${o.operation_nom} — ${o.statut}"></div>`;
  }).join('')}</div>`;
}

// Clock
function tick() {
  const el = $('clock');
  if (el) el.textContent = new Date().toLocaleString('fr-FR', {
    weekday:'short', day:'2-digit', month:'short',
    hour:'2-digit', minute:'2-digit', second:'2-digit'
  }).toUpperCase();
}
tick(); setInterval(tick, 1000);

// Logout
function logout() {
  localStorage.clear();
  window.location.replace('/');  // replace() prevents back-button loop
}

// User info from token
function getUserInfo() {
  try {
    const token = localStorage.getItem('token');
    if (!token) return {};
    const payload = JSON.parse(atob(token.split('.')[1]));
    return payload;
  } catch { return {}; }
}

// ── RBAC (Role-Based Access Control) Configuration V1 ───
const RBAC_CONFIG = {
  ADMIN: {
    label: 'Administrator',
    pages: ['all']  // All pages visible
  },
  MANAGER: {
    label: 'Responsable',
    pages: ['all_except_user_settings']  // All except user management
  },
  // NOTE: page keys below MUST match the `data-p` attributes in index.html.
  // 'analytics-*' is a wildcard handled by isPageVisibleForRole().
  CHEF_ATELIER: {
    label: 'Chef Atelier',
    pages: ['dashboard', 'calendar', 'monitor', 'orders', 'planning', 'machines', 'maintenance', 'bl', 'inventory', 'warehouses', 'atp', 'mrp', 'materials', 'charges']
  },
  WAREHOUSE_MANAGER: {
    label: 'Chef Magasin',
    pages: ['dashboard', 'inventory', 'warehouses', 'atp', 'mrp', 'materials', 'products', 'variants', 'da', 'bc', 'br', 'fa', 'fournisseurs', 'bl', 'demandes-prix', 'charges']
  },
  QUALITY_MANAGER: {
    label: 'Chef Qualité',
    pages: ['dashboard', 'qualite', 'nc', 'bl', 'reports', 'analytics-*']
  },
  FINANCE: {
    label: 'Finance',
    pages: ['dashboard', 'devis', 'commandes-client', 'factures', 'creances', 'tva', 'tresorerie', 'comptes-tresorerie', 'charges', 'paie', 'cloture', 'fa', 'reglements-fournisseurs', 'clients', 'reports', 'analytics-*', 'approvals', 'pricing', 'settings']
  },
  OPERATOR: {
    label: 'Opérateur',
    pages: ['dashboard', 'operator-dashboard']
  }
  ,
  SUPERVISOR: {
    label: 'Superviseur',
    pages: ['dashboard', 'calendar', 'monitor', 'orders', 'bl', 'inventory', 'materials', 'qualite', 'nc', 'approvals', 'charges']
  }
};

/**
 * Check if a page is visible for the user's role
 * @param {string} page - Page name (e.g., 'factures', 'settings')
 * @param {string} userRole - User role from token (e.g., 'CHEF_ATELIER')
 * @returns {boolean} true if page is visible
 */
function isPageVisibleForRole(page, userRole) {
  if (!userRole || !RBAC_CONFIG[userRole]) return false;
  const roleConfig = RBAC_CONFIG[userRole];
  if (roleConfig.pages.includes('all')) return true;
  if (roleConfig.pages.includes('all_except_user_settings') && page !== 'users') return true;
  // Exact match, or wildcard like 'analytics-*' matching 'analytics-business'
  return roleConfig.pages.some(p =>
    p === page || (p.endsWith('*') && page.startsWith(p.slice(0, -1)))
  );
}

/**
 * Initialize role-based nav visibility on page load
 * Shows/hides/grays nav items based on user role
 */
function initRoleBasedNav() {
  const userInfo = getUserInfo();
  const userRole = userInfo.role || 'OPERATOR';
  
  // Find all nav items with data-page attribute
  document.querySelectorAll('.nav-item[data-p]').forEach(item => {
    const page = item.getAttribute('data-p');
    const isVisible = isPageVisibleForRole(page, userRole);
    
    if (!isVisible) {
      // Gray out and disable the item
      item.setAttribute('data-hidden', 'true');
      item.style.opacity = '0.48';
      item.style.pointerEvents = 'none';
      item.style.cursor = 'not-allowed';
      item.title = `Accès refusé pour ${RBAC_CONFIG[userRole].label}`;
      // Prevent click navigation
      item.removeEventListener('click', null);
    }
  });
  
  console.log(`[RBAC] Initialized nav for role: ${userRole} (${RBAC_CONFIG[userRole]?.label || 'Unknown'})`);
}

// Nav router
let currentPage = 'dashboard';

// Retries up to 4× with 1.5 s gap — self-heals when a cold-start 503 cached
// a bad script copy and the registration at the bottom of the file never ran.
function _invokeLoader(page, attempt) {
  if (window.pageLoaders?.[page]) {
    console.log(`[navigate] Calling pageLoaders[${page}]${attempt ? ' (retry ' + attempt + ')' : ''}`);
    try {
      window.pageLoaders[page]();
      console.log(`[navigate] ✓ pageLoaders[${page}] executed successfully`);
    } catch (e) {
      console.error(`[navigate] ❌ ERROR in pageLoaders[${page}]:`, e.message, e.stack);
    }
  } else if (attempt < 4) {
    console.log(`[navigate] pageLoader for '${page}' not ready, retry ${attempt + 1}/4 in 1.5s…`);
    setTimeout(() => { if (currentPage === page) _invokeLoader(page, attempt + 1); }, 1500);
  } else {
    console.warn(`[navigate] ❌ No pageLoader for '${page}' after 4 retries — script may have loaded as 503 HTML during cold-start. Hard-reload (Ctrl+Shift+R) to force-evict the cached copy.`);
  }
}

function navigate(page) {
  // ── RBAC CHECK: Verify user has permission to navigate to this page ──
  const userInfo = getUserInfo();
  const userRole = userInfo.role || 'OPERATOR';
  
  if (!isPageVisibleForRole(page, userRole)) {
    console.warn(`[navigate] ❌ Access denied to page '${page}' for role '${userRole}'`);
    toast(`⛔ Accès refusé à cette page pour ${RBAC_CONFIG[userRole]?.label || userRole}`, 'err');
    // Stay on current page (don't navigate)
    return;
  }
  
  console.log(`[navigate] Going to page: ${page}`);
  currentPage = page;
  document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));
  document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
  document.querySelector(`.nav-item[data-p="${page}"]`)?.classList.add('active');
  $(`page-${page}`)?.classList.add('active');
  _invokeLoader(page, 0);
  // Persist active page across refreshes
  try { localStorage.setItem('sofem_last_page', page); } catch(e) {}
  location.hash = page;
}

document.querySelectorAll('.nav-item').forEach(item => {
  item.addEventListener('click', (e) => {
    // Prevent navigation if item is hidden/disabled (data-hidden="true")
    if (item.getAttribute('data-hidden') === 'true') {
      e.preventDefault();
      const userInfo = getUserInfo();
      const userRole = userInfo.role || 'OPERATOR';
      toast(`⛔ Accès refusé pour ${RBAC_CONFIG[userRole]?.label || userRole}`, 'err');
      return;
    }
    navigate(item.dataset.p);
  });
});

// On load: restore last active page from hash or localStorage
window.addEventListener('DOMContentLoaded', () => {
  // Initialize role-based nav visibility first
  initRoleBasedNav();
  
  const hash = location.hash?.replace('#', '');
  const saved = localStorage.getItem('sofem_last_page');
  const restore = hash || saved || 'dashboard';
  // Only restore if the page element exists (valid page)
  if ($(`page-${restore}`)) {
    navigate(restore);
  } else {
    navigate('dashboard');
  }

  // Live pending-approvals badge (refreshed on load + every 60s)
  if (typeof refreshApprovalBadge === 'function') {
    refreshApprovalBadge();
    setInterval(refreshApprovalBadge, 60000);
  }
});

// PDF URL helper — appends token for authenticated PDF endpoints
function pdfUrl(path) {
  const token = localStorage.getItem('token') || '';
  if (!token) {
    alert(t('auth.token_missing'));
    return '#';
  }
  const sep = path.includes('?') ? '&' : '?';
  return `${API}${path}${sep}token=${encodeURIComponent(token)}`;
}

// ── Theme toggle ──────────────────────────────────────────
function quickThemeToggle() {
  try {
    const saved = JSON.parse(localStorage.getItem('sofem_display') || '{}');
    const current = saved.theme || document.documentElement.getAttribute('data-theme') || 'light';
    const next = current === 'dark' ? 'light' : 'dark';
    saved.theme = next;
    localStorage.setItem('sofem_display', JSON.stringify(saved));
    document.documentElement.setAttribute('data-theme', next);
    const btn = $('theme-toggle-btn');
    if (btn) btn.textContent = next === 'dark' ? '🌙' : '☀️';
    toast(next === 'dark' ? '🌙 Mode Sombre' : '☀️ Mode Clair');
  } catch(e) {}
}

// ── Sidebar toggle ────────────────────────────────────────
function toggleSidebar() {
  const sidebar = document.querySelector('.sidebar');
  if (!sidebar) return;
  
  const isCollapsed = sidebar.classList.contains('collapsed');
  if (isCollapsed) {
    sidebar.classList.remove('collapsed');
    localStorage.setItem('sofem_sidebar_collapsed', 'false');
  } else {
    sidebar.classList.add('collapsed');
    localStorage.setItem('sofem_sidebar_collapsed', 'true');
  }
}

// Restore sidebar state on page load
window.addEventListener('DOMContentLoaded', () => {
  const wasCollapsed = localStorage.getItem('sofem_sidebar_collapsed') === 'true';
  if (wasCollapsed) {
    const sidebar = document.querySelector('.sidebar');
    if (sidebar) sidebar.classList.add('collapsed');
  }
});

// Apply theme on initial load
(function() {
  try {
    const saved = JSON.parse(localStorage.getItem('sofem_display') || '{}');
    const theme = saved.theme || 'light';
    document.documentElement.setAttribute('data-theme', theme);
    // Update button icon after DOM loads
    window.addEventListener('DOMContentLoaded', () => {
      const btn = document.getElementById('theme-toggle-btn');
      if (btn) btn.textContent = theme === 'dark' ? '🌙' : '☀️';
    });
  } catch(e) {}
})();

// ── Density (compact / comfortable) ───────────────────────
function setDensity(d) {
  if (!d) d = 'comfortable';
  try {
    document.documentElement.setAttribute('data-density', d);
    const saved = JSON.parse(localStorage.getItem('sofem_display') || '{}');
    saved.density = d;
    localStorage.setItem('sofem_display', JSON.stringify(saved));
    const btn = document.getElementById('density-toggle-btn');
    if (btn) btn.textContent = d === 'compact' ? '🔽' : '🗜️';
  } catch(e) { console.error('setDensity', e); }
}

function toggleDensity() {
  try {
    const cur = document.documentElement.getAttribute('data-density') || (JSON.parse(localStorage.getItem('sofem_display')||'{}').density) || 'comfortable';
    const next = cur === 'compact' ? 'comfortable' : 'compact';
    setDensity(next);
    toast(next === 'compact' ? 'Mode Compact' : 'Mode Confortable');
  } catch(e) { console.error('toggleDensity', e); }
}

// Initialize density on load
window.addEventListener('DOMContentLoaded', () => {
  try {
    const saved = JSON.parse(localStorage.getItem('sofem_display') || '{}');
    const density = saved.density || 'comfortable';
    setDensity(density);
  } catch(e) { setDensity('comfortable'); }
});
// ── Keyboard shortcuts help (press ?) ─────────────────
(function() {
  const SHORTCUTS = [
    { keys: 'Ctrl+K',  desc: 'Recherche globale' },
    { keys: 'Ctrl+N',  desc: 'Nouvel OF' },
    { keys: '?',       desc: 'Aide raccourcis' },
    { keys: 'ESC',     desc: 'Fermer modal / overlay' },
    { keys: 'Alt+D',   desc: 'Tableau de bord' },
  ];

  window.addEventListener('DOMContentLoaded', () => {
    const div = document.createElement('div');
    div.innerHTML = `
      <div id="shortcuts-overlay" class="gs-overlay" style="display:none" onclick="if(event.target===this)this.style.display='none'">
        <div class="gs-box" style="max-width:400px">
          <div class="gs-input-row" style="justify-content:space-between">
            <span style="font-family:'IBM Plex Mono',monospace;font-size:11px;letter-spacing:1px">RACCOURCIS CLAVIER</span>
            <span class="gs-kbd" style="cursor:pointer" onclick="document.getElementById('shortcuts-overlay').style.display='none'">ESC</span>
          </div>
          <div style="padding:.5rem 0">
            ${SHORTCUTS.map(s => `
              <div style="display:flex;align-items:center;justify-content:space-between;padding:.55rem 1.1rem;border-bottom:1px solid var(--border)">
                <span style="font-size:11px;color:var(--text)">${s.desc}</span>
                <kbd style="font-family:'IBM Plex Mono',monospace;font-size:9px;color:var(--muted);background:var(--bg3);border:1px solid var(--border);border-radius:4px;padding:3px 7px">${s.keys}</kbd>
              </div>`).join('')}
          </div>
          <div class="gs-footer">Appuyez sur <strong>?</strong> pour ouvrir/fermer</div>
        </div>
      </div>`;
    document.body.appendChild(div.firstElementChild);
  });

  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      const sc = document.getElementById('shortcuts-overlay');
      if (sc && sc.style.display !== 'none') { sc.style.display = 'none'; return; }
      const open = [...document.querySelectorAll('.overlay.open')];
      if (open.length) { open[open.length - 1].classList.remove('open'); return; }
      return;
    }
    // Shift+/ = ? on most keyboards
    if (e.key === '?' && !e.ctrlKey && !e.metaKey) {
      const active = document.activeElement;
      if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.isContentEditable)) return;
      const ov = document.getElementById('shortcuts-overlay');
      if (!ov) return;
      ov.style.display = ov.style.display === 'none' ? 'flex' : 'none';
      return;
    }
    // Alt+D = dashboard
    if (e.altKey && e.key === 'd') {
      e.preventDefault();
      if (typeof navigate === 'function') navigate('dashboard');
    }
    // Ctrl+N = new OF
    if ((e.ctrlKey || e.metaKey) && e.key === 'n') {
      const active = document.activeElement;
      if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA')) return;
      e.preventDefault();
      if (typeof openOFModal === 'function') openOFModal();
    }
  });
})();
