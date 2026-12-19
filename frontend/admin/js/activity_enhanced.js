// ── activity_enhanced.js — SOFEM MES v6.0 ─────────────────

let _activityCache   = [];
let _activityPage    = 1;
const _activityPPG   = 50;
let _activityStats   = null;
let _activityChart   = null;
let _activityUsers   = [];
let _activityFilters = {
  dateFrom: null, dateTo: null,
  entityType: null, action: null,
  userId: null, searchTerm: ''
};

// ── Action / entity style maps ────────────────────────────
const ACTION_STYLES = {
  CREATE:         { icon: '+',  color: '#22C55E', label: 'Créer'          },
  UPDATE:         { icon: '✎',  color: '#3B82F6', label: 'Modifier'       },
  MODIFY:         { icon: '✎',  color: '#3B82F6', label: 'Modifier'       },
  DELETE:         { icon: '✕',  color: '#EF4444', label: 'Supprimer'      },
  LOGIN:          { icon: '→',  color: '#8B5CF6', label: 'Connexion'      },
  LOGOUT:         { icon: '←',  color: '#6B7280', label: 'Déconnexion'    },
  APPROVE:        { icon: '✓',  color: '#10B981', label: 'Approuver'      },
  APPROVED:       { icon: '✓',  color: '#10B981', label: 'Approuvé'       },
  REJECT:         { icon: '✗',  color: '#EF4444', label: 'Rejeter'        },
  REJECTED:       { icon: '✗',  color: '#EF4444', label: 'Rejeté'         },
  CANCEL:         { icon: '⊘',  color: '#F97316', label: 'Annuler'        },
  CANCELLED:      { icon: '⊘',  color: '#F97316', label: 'Annulé'         },
  CONFIRM:        { icon: '✅', color: '#10B981', label: 'Confirmer'      },
  STATUS_CHANGED: { icon: '↔',  color: '#F59E0B', label: 'Statut changé'  },
  STOCK_MOVEMENT: { icon: '⬡',  color: '#3B82F6', label: 'Stock'          },
  PRINT:          { icon: '🖨', color: '#6B7280', label: 'Imprimer'       },
  EXPORT:         { icon: '📤', color: '#3B82F6', label: 'Exporter'       },
};

const ENTITY_STYLES = {
  OF:             { icon: '🏭', color: '#D42B2B' },
  DA:             { icon: '📋', color: '#F5A623' },
  BC:             { icon: '🛒', color: '#3B82F6' },
  BR:             { icon: '📥', color: '#22C55E' },
  BL:             { icon: '📄', color: '#8B5CF6' },
  USER:           { icon: '👤', color: '#EC4899' },
  NC:             { icon: '⚠',  color: '#F97316' },
  NON_CONFORMITE: { icon: '⚠',  color: '#F97316' },
  QC:             { icon: '🔍', color: '#8B5CF6' },
  CONTROLE_QC:    { icon: '🔍', color: '#8B5CF6' },
  MATERIAU:       { icon: '🧱', color: '#78716C' },
  PLANNING:       { icon: '📅', color: '#06B6D4' },
  FA:             { icon: '🧾', color: '#F59E0B' },
};

// ── Helpers ───────────────────────────────────────────────
function _css(v) { return getComputedStyle(document.documentElement).getPropertyValue(v).trim(); }

function isAnomalous(log) {
  const h = new Date(log.created_at).getHours();
  if ((h < 6 || h >= 22) && !['LOGIN','LOGOUT'].includes(log.action)) return 'off-hours';
  if (log.action === 'DELETE') return 'delete';
  return null;
}

function _actionBadge(action) {
  const s = ACTION_STYLES[action] || { icon: '·', color: '#6B7280', label: action };
  return `<span style="display:inline-flex;align-items:center;gap:3px;padding:2px 8px;
    background:${s.color}20;color:${s.color};border:1px solid ${s.color}40;
    border-radius:12px;font-family:'IBM Plex Mono',monospace;font-size:8px;font-weight:700;white-space:nowrap">
    ${s.icon} ${escapeHtml(s.label || action)}</span>`;
}

function _entityBadge(type) {
  const s = ENTITY_STYLES[type] || { icon: '·', color: '#6B7280' };
  return `<span style="display:inline-flex;align-items:center;gap:2px;padding:1px 6px;
    background:${s.color}20;color:${s.color};border-radius:3px;font-size:8px;font-weight:600">
    ${s.icon} ${type || '—'}</span>`;
}

function _fmtTs(iso, short) {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('fr-FR', short
    ? { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }
    : { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }
  );
}

// ── Field-level diff renderer ─────────────────────────────
function _renderDiff(oldRaw, newRaw) {
  if (!oldRaw && !newRaw) return '';
  let o = {}, n = {};
  try { o = typeof oldRaw === 'string' ? JSON.parse(oldRaw) : (oldRaw || {}); } catch(e) {}
  try { n = typeof newRaw === 'string' ? JSON.parse(newRaw) : (newRaw || {}); } catch(e) {}

  const keys    = [...new Set([...Object.keys(o), ...Object.keys(n)])];
  const changed = keys.filter(k => JSON.stringify(o[k]) !== JSON.stringify(n[k]));
  if (!changed.length) return '';

  return `<table style="width:100%;border-collapse:collapse;font-size:9px;font-family:'IBM Plex Mono',monospace">
    <thead><tr style="background:var(--bg3)">
      <th style="padding:3px 8px;text-align:left;color:var(--muted);font-size:8px;letter-spacing:.5px">CHAMP</th>
      <th style="padding:3px 8px;text-align:left;color:#EF4444;font-size:8px">AVANT</th>
      <th style="padding:3px 8px;text-align:left;color:#22C55E;font-size:8px">APRÈS</th>
    </tr></thead>
    <tbody>${changed.map(k => {
      const ov = o[k] !== undefined ? String(o[k]) : '—';
      const nv = n[k] !== undefined ? String(n[k]) : '—';
      return `<tr style="border-bottom:1px solid var(--border)">
        <td style="padding:3px 8px;color:var(--muted)">${k}</td>
        <td style="padding:3px 8px;color:#EF4444;background:rgba(239,68,68,.06);max-width:140px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${ov}">${ov}</td>
        <td style="padding:3px 8px;color:#22C55E;background:rgba(34,197,94,.06);max-width:140px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${nv}">${nv}</td>
      </tr>`;
    }).join('')}</tbody>
  </table>`;
}

// ── Detail popover (click row) ────────────────────────────
function showActivityDetails(log, event) {
  document.querySelectorAll('[data-popover="activity"]').forEach(el => el.remove());

  const s    = ACTION_STYLES[log.action]      || { icon: '·', color: '#6B7280', label: log.action };
  const anom = isAnomalous(log);
  const diff = _renderDiff(log.old_value, log.new_value);

  const html = `
    <div style="background:var(--bg);border:1px solid var(--border);border-radius:8px;
      box-shadow:0 12px 48px rgba(0,0,0,.5);width:500px;max-height:82vh;overflow-y:auto">
      <div style="padding:10px 14px;border-bottom:1px solid var(--border);
        display:flex;justify-content:space-between;align-items:center;
        background:linear-gradient(135deg,${s.color}18,transparent)">
        <div style="display:flex;align-items:center;gap:10px">
          <span style="font-size:20px;line-height:1">${s.icon}</span>
          <div>
            <div style="font-weight:700;font-size:11px;color:var(--text)">${escapeHtml(s.label || log.action)}</div>
            <div style="font-size:9px;color:var(--muted);font-family:'IBM Plex Mono',monospace">${_fmtTs(log.created_at)}</div>
          </div>
          ${anom === 'off-hours' ? `<span style="font-size:8px;padding:2px 6px;background:rgba(245,158,11,.15);color:#F59E0B;border:1px solid rgba(245,158,11,.3);border-radius:10px;font-family:'IBM Plex Mono',monospace">⚠ HORS HORAIRES</span>` : ''}
          ${anom === 'delete'    ? `<span style="font-size:8px;padding:2px 6px;background:rgba(239,68,68,.15);color:#EF4444;border:1px solid rgba(239,68,68,.3);border-radius:10px;font-family:'IBM Plex Mono',monospace">⚠ SUPPRESSION</span>` : ''}
        </div>
        <button onclick="this.closest('[data-popover]').remove()"
          style="background:transparent;border:1px solid var(--border);color:var(--text);
            font-size:16px;cursor:pointer;width:28px;height:28px;display:flex;
            align-items:center;justify-content:center;border-radius:4px">✕</button>
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;padding:12px 14px">
        <div style="background:var(--bg3);border-radius:6px;padding:8px">
          <div style="font-size:8px;font-family:'IBM Plex Mono',monospace;color:var(--muted);letter-spacing:.5px;margin-bottom:4px">UTILISATEUR</div>
          <div style="font-size:11px;font-weight:700">${escapeHtml(log.user_nom || '—')}</div>
          <div style="font-size:9px;color:var(--muted)">${log.user_role || ''} ${escapeHtml(log.user_email ? '· ' + log.user_email : '')}</div>
        </div>
        <div style="background:var(--bg3);border-radius:6px;padding:8px">
          <div style="font-size:8px;font-family:'IBM Plex Mono',monospace;color:var(--muted);letter-spacing:.5px;margin-bottom:4px">DOCUMENT</div>
          <div style="font-size:11px;font-weight:700;font-family:'IBM Plex Mono',monospace;color:var(--accent)">${escapeHtml(log.entity_numero || ('ID: ' + (log.entity_id || '—')))}</div>
          <div style="font-size:9px;color:var(--muted)">${_entityBadge(log.entity_type)} · ${escapeHtml(log.application_module || '—')}</div>
        </div>
      </div>
      ${log.detail || log.reason || log.ip_address ? `<div style="padding:0 14px 10px;display:flex;flex-direction:column;gap:4px">
        ${log.detail     ? `<div style="font-size:10px;color:var(--text)">${escapeHtml(log.detail)}</div>` : ''}
        ${log.reason     ? `<div style="font-size:10px;color:#F59E0B;display:flex;gap:5px"><span>💬</span><em>${escapeHtml(log.reason)}</em></div>` : ''}
        ${log.ip_address ? `<div style="font-size:9px;color:var(--muted);font-family:'IBM Plex Mono',monospace">🌐 ${escapeHtml(log.ip_address)}</div>` : ''}
      </div>` : ''}
      ${diff ? `<div style="padding:0 14px 12px">
        <div style="font-size:8px;font-family:'IBM Plex Mono',monospace;color:var(--muted);letter-spacing:1px;margin-bottom:6px">CHANGEMENTS</div>
        <div style="border:1px solid var(--border);border-radius:6px;overflow:hidden">${diff}</div>
      </div>` : ''}
      <div style="padding:8px 14px;border-top:1px solid var(--border);display:flex;justify-content:flex-end">
        <button onclick="openEntityTrail('${escapeJs((log.entity_type||''))}',${log.entity_id||0},'${escapeJs((log.entity_numero||''))}');this.closest('[data-popover]').remove()"
          style="background:var(--accent);color:var(--bg);border:none;padding:5px 14px;border-radius:4px;
            font-size:9px;cursor:pointer;font-family:'IBM Plex Mono',monospace;font-weight:700;letter-spacing:.5px">
          TRAIL COMPLET →</button>
      </div>
    </div>`;

  const wrap  = document.createElement('div');
  wrap.setAttribute('data-popover', 'activity');
  wrap.style.cssText = 'position:fixed;inset:0;z-index:9000;pointer-events:none';
  const inner = document.createElement('div');
  inner.style.cssText = 'pointer-events:all;position:absolute';
  inner.innerHTML = html;
  wrap.appendChild(inner);
  document.body.appendChild(wrap);

  if (event) {
    const x = Math.min(event.clientX - 10, window.innerWidth  - 520);
    const y = Math.min(event.clientY + 12, window.innerHeight - 520);
    inner.style.left = Math.max(8, x) + 'px';
    inner.style.top  = Math.max(8, y) + 'px';
  } else {
    inner.style.left = '50%'; inner.style.top = '50%';
    inner.style.transform = 'translate(-50%,-50%)';
  }

  setTimeout(() => {
    const close = e => { if (!wrap.contains(e.target)) { wrap.remove(); document.removeEventListener('click', close); } };
    document.addEventListener('click', close);
  }, 50);
}

// ── Entity trail panel ────────────────────────────────────
async function openEntityTrail(entityType, entityId, entityNumero) {
  const panel = $('act-trail-panel');
  if (!panel || !entityType || !entityId) return;

  $('act-trail-title').textContent = entityNumero || `${entityType} #${entityId}`;
  $('act-trail-body').innerHTML = '<div class="loading" style="padding:2rem;justify-content:center"><div class="spin"></div></div>';
  panel.style.display = 'flex';

  try {
    const raw  = await api(`/api/notifications/activity/entity/${entityType}/${entityId}`);
    const logs = Array.isArray(raw) ? raw : (raw ? [raw] : []);

    if (!logs.length) {
      $('act-trail-body').innerHTML = `<div style="padding:1.5rem;text-align:center;color:var(--muted);font-size:10px;font-family:'IBM Plex Mono',monospace">Aucun historique disponible</div>`;
      return;
    }

    $('act-trail-body').innerHTML = logs.map((log, idx) => {
      const s    = ACTION_STYLES[log.action] || { icon: '·', color: '#6B7280', label: log.action };
      const diff = _renderDiff(log.old_value, log.new_value);
      const last = idx === logs.length - 1;
      return `
        <div style="display:flex;gap:10px;padding:0 12px ${last ? '14px' : '0'} 12px">
          <div style="display:flex;flex-direction:column;align-items:center;flex-shrink:0">
            <div style="width:26px;height:26px;border-radius:50%;background:${s.color}20;border:2px solid ${s.color};
              display:flex;align-items:center;justify-content:center;font-size:11px;color:${s.color};font-weight:700">${s.icon}</div>
            ${!last ? `<div style="width:2px;flex:1;min-height:12px;background:var(--border);margin:3px 0"></div>` : ''}
          </div>
          <div style="flex:1;padding-bottom:${last ? '0' : '12px'}">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:3px">
              <span style="font-size:10px;font-weight:700;color:${s.color}">${escapeHtml(s.label || log.action)}</span>
              <span style="font-size:8px;color:var(--muted);font-family:'IBM Plex Mono',monospace">${_fmtTs(log.created_at, true)}</span>
            </div>
            <div style="font-size:9px;color:var(--muted);margin-bottom:3px">👤 ${escapeHtml(log.user_nom || '—')} · ${log.user_role || '—'}</div>
            ${log.detail ? `<div style="font-size:9px;color:var(--text);margin-bottom:3px">${escapeHtml(log.detail)}</div>` : ''}
            ${log.reason ? `<div style="font-size:9px;color:#F59E0B;font-style:italic;margin-bottom:3px">💬 ${escapeHtml(log.reason)}</div>` : ''}
            ${diff ? `<div style="margin-top:5px;border:1px solid var(--border);border-radius:4px;overflow:hidden">${diff}</div>` : ''}
          </div>
        </div>`;
    }).join('');
  } catch(e) {
    $('act-trail-body').innerHTML = `<div style="padding:1.5rem;color:var(--red);font-size:10px">Erreur: ${e.message}</div>`;
  }
}

function closeEntityTrail() {
  const p = $('act-trail-panel');
  if (p) p.style.display = 'none';
}

// ── KPI strip ─────────────────────────────────────────────
function _renderActivityKPIs(stats) {
  const el = $('act-kpis');
  if (!el) return;
  const t    = stats.today || {};
  const anom = stats.anomaly_count || 0;
  el.innerHTML = `
    <div class="kpi b">
      <div class="kpi-lbl">Aujourd'hui</div>
      <div class="kpi-val">${t.total || 0}</div>
      <div class="kpi-det">Actions totales</div>
    </div>
    <div class="kpi g">
      <div class="kpi-lbl">Créations</div>
      <div class="kpi-val">${escapeHtml(t.creates || 0)}</div>
      <div class="kpi-det">Documents créés</div>
    </div>
    <div class="kpi">
      <div class="kpi-lbl">Modifications</div>
      <div class="kpi-val">${escapeHtml(t.updates || 0)}</div>
      <div class="kpi-det">Mises à jour</div>
    </div>
    <div class="kpi${escapeHtml((t.deletes || 0) > 3 ? '' : ' g')}">
      <div class="kpi-lbl">Suppressions</div>
      <div class="kpi-val" style="${(t.deletes || 0) > 3 ? 'color:var(--red)' : ''}">${escapeHtml(t.deletes || 0)}</div>
      <div class="kpi-det">Aujourd'hui</div>
    </div>
    <div class="kpi">
      <div class="kpi-lbl">Connexions</div>
      <div class="kpi-val">${escapeHtml(t.logins || 0)}</div>
      <div class="kpi-det">Sessions aujourd'hui</div>
    </div>
    <div class="kpi${anom > 0 ? '' : ' g'}">
      <div class="kpi-lbl">Anomalies</div>
      <div class="kpi-val" style="${anom > 0 ? 'color:var(--red)' : ''}">${anom}</div>
      <div class="kpi-det">7 derniers jours</div>
    </div>`;
}

// ── Activity chart (stacked bar, 7 days) ──────────────────
function _renderActivityChart(daily) {
  const canvas = $('act-chart');
  if (!canvas) return;
  if (_activityChart) { _activityChart.destroy(); _activityChart = null; }

  const parent = canvas.parentElement;
  if (!daily || !daily.length) {
    parent.innerHTML = `<div style="display:flex;align-items:center;justify-content:center;height:100%;color:var(--muted);font-size:10px;font-family:'IBM Plex Mono',monospace">Aucune donnée de chart disponible</div>`;
    return;
  }

  const days = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(); d.setDate(d.getDate() - i);
    days.push(d.toISOString().slice(0, 10));
  }

  const buckets = { CREATE: '#22C55E', UPDATE: '#3B82F6', DELETE: '#EF4444', LOGIN: '#8B5CF6', AUTRE: '#6B7280' };
  const dayMap  = {};
  (daily || []).forEach(r => {
    const d = String(r.date || '').slice(0, 10);
    let a = r.action_type;
    if (a === 'MODIFY')                                  a = 'UPDATE';
    else if (!Object.keys(buckets).includes(a))          a = 'AUTRE';
    if (!dayMap[d]) dayMap[d] = {};
    dayMap[d][a] = (dayMap[d][a] || 0) + parseInt(r.n || 0);
  });

  const muted  = _css('--muted')  || '#6b7280';
  const bdr    = _css('--border') || '#1f2937';
  const labels = days.map(d => new Date(d + 'T12:00:00').toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric' }));

  _activityChart = new Chart(canvas, {
    type: 'bar',
    data: {
      labels,
      datasets: Object.entries(buckets).map(([type, color]) => ({
        label: type,
        data:  days.map(d => dayMap[d]?.[type] || 0),
        backgroundColor: color + 'CC',
        borderColor:     color,
        borderWidth: 1,
        borderRadius: 2,
      }))
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: {
        subtitle: chartNote('Chaque couleur = un type d’événement ; les barres sont empilées par jour.', muted),
        legend: {
          position: 'bottom',
          labels: { color: muted, font: { size: 9, family: "'IBM Plex Mono',monospace" }, padding: 10, boxWidth: 10 }
        },
        tooltip: {
          backgroundColor: 'rgba(0,0,0,.9)',
          callbacks: { label: ctx => ` ${ctx.dataset.label}: ${ctx.raw}` }
        }
      },
      scales: {
        x: { stacked: true, grid: { color: bdr }, ticks: { color: muted, font: { size: 9 } }, title: chartAxis('Jour', muted) },
        y: { stacked: true, grid: { color: bdr }, ticks: { color: muted, font: { size: 9 } }, beginAtZero: true, title: chartAxis('Nombre d’événements', muted) }
      }
    }
  });
}

// ── Side summary (actions 24h + top users) ────────────────
function _renderActivitySide(stats) {
  const el = $('act-side-summary');
  if (!el) return;
  const byAction = stats.by_action || [];
  const topUsers = stats.top_users || [];
  const maxN     = Math.max(...byAction.map(r => parseInt(r.n || 0)), 1);

  el.innerHTML = `
    <div style="padding:6px 0 12px">
      <div style="font-size:8px;font-family:'IBM Plex Mono',monospace;color:var(--muted);letter-spacing:1px;margin-bottom:8px">ACTIONS · 24H</div>
      ${byAction.slice(0, 7).map(r => {
        const s = ACTION_STYLES[r.action_type] || { color: '#6B7280' };
        const n = parseInt(r.n || 0);
        return `<div style="display:flex;align-items:center;gap:6px;margin-bottom:5px">
          <span style="font-size:8px;font-family:'IBM Plex Mono',monospace;color:${s.color};width:90px;flex-shrink:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${r.action_type}</span>
          <div style="flex:1;height:4px;background:var(--bg3);border-radius:2px;overflow:hidden">
            <div style="width:${Math.round(n/maxN*100)}%;height:100%;background:${s.color};border-radius:2px"></div>
          </div>
          <span style="font-size:9px;font-family:'IBM Plex Mono',monospace;color:var(--muted);width:24px;text-align:right;flex-shrink:0">${n}</span>
        </div>`;
      }).join('')}
    </div>
    ${topUsers.length ? `
    <div style="border-top:1px solid var(--border);padding-top:12px">
      <div style="font-size:8px;font-family:'IBM Plex Mono',monospace;color:var(--muted);letter-spacing:1px;margin-bottom:8px">TOP UTILISATEURS · 24H</div>
      ${topUsers.map((u, i) => `
        <div style="display:flex;align-items:center;gap:8px;padding:3px 0;border-bottom:1px solid var(--border)">
          <span style="font-size:9px;color:var(--muted);font-family:'IBM Plex Mono',monospace;width:14px;flex-shrink:0">${i+1}.</span>
          <span style="font-size:10px;font-weight:600;flex:1">${escapeHtml(u.user_nom || '—')}</span>
          <span style="font-size:9px;font-family:'IBM Plex Mono',monospace;color:var(--accent);font-weight:700">${u.n}</span>
        </div>`).join('')}
    </div>` : ''}`;
}

// ── Table rendering ───────────────────────────────────────
function _renderActivityTable(logs) {
  const el = $('activity-tb');
  if (!el) return;

  if (!logs.length) {
    el.innerHTML = `<tr><td colspan="6" style="padding:2.5rem;text-align:center;color:var(--muted);font-family:'IBM Plex Mono',monospace;font-size:10px">Aucune activité trouvée pour ces filtres</td></tr>`;
    return;
  }

  el.innerHTML = logs.map(log => {
    const anom   = isAnomalous(log);
    const rowBg  = anom === 'off-hours' ? 'rgba(245,158,11,.04)' : anom === 'delete' ? 'rgba(239,68,68,.04)' : '';
    const detail = log.detail || _shortDetail(log);

    return `<tr style="cursor:pointer;border-bottom:1px solid var(--border);background:${rowBg};transition:background .12s"
      onclick="showActivityDetails(${escapeHtml(JSON.stringify(log))}, event)"
      onmouseover="this.style.background='var(--bg3)'"
      onmouseout="this.style.background='${rowBg}'">
      <td style="padding:6px 10px;font-family:'IBM Plex Mono',monospace;font-size:9px;color:var(--muted);white-space:nowrap">${_fmtTs(log.created_at, true)}</td>
      <td style="padding:6px 10px">${_actionBadge(log.action)}</td>
      <td style="padding:6px 10px;font-size:10px;font-weight:600">${log.user_nom ? escapeHtml(log.user_nom) : '<span style="color:var(--muted)">—</span>'}</td>
      <td style="padding:6px 10px">${_entityBadge(log.entity_type)}</td>
      <td style="padding:6px 10px">
        ${log.entity_numero
          ? `<button onclick="event.stopPropagation();openEntityTrail('${escapeJs((log.entity_type||''))}',${log.entity_id},'${escapeJs((log.entity_numero||''))}');"
              style="background:transparent;border:1px solid var(--border);color:var(--accent);padding:1px 6px;
                border-radius:3px;font-family:'IBM Plex Mono',monospace;font-size:9px;cursor:pointer;font-weight:700">${escapeHtml(log.entity_numero)}</button>`
          : '<span style="color:var(--muted);font-size:9px">—</span>'}
        ${anom ? `<span style="margin-left:4px;font-size:8px;padding:1px 4px;background:rgba(239,68,68,.15);color:#EF4444;border-radius:3px;font-family:'IBM Plex Mono',monospace" title="${anom === 'off-hours' ? 'Action hors horaires (22h-6h)' : 'Suppression'}">⚠</span>` : ''}
      </td>
      <td style="padding:6px 10px;font-size:9px;color:var(--text);max-width:240px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${detail}">${detail}</td>
    </tr>`;
  }).join('');
}

function _shortDetail(log) {
  const labels = { CREATE:'créé', UPDATE:'modifié', MODIFY:'modifié', DELETE:'supprimé', APPROVED:'approuvé', CANCELLED:'annulé', CONFIRM:'confirmé', STATUS_CHANGED:'statut changé' };
  let s = log.entity_numero ? log.entity_numero + ' — ' : '';
  s += (log.entity_type || '') + (labels[log.action] ? ' ' + labels[log.action] : ': ' + log.action);
  if (log.reason) s += ' · ' + log.reason;
  return s;
}

// ── Filter bar ────────────────────────────────────────────
function _renderActivityFilters() {
  const el = $('act-filters');
  if (!el) return;
  const f           = _activityFilters;
  const entityTypes = [...new Set(_activityCache.map(l => l.entity_type).filter(Boolean))].sort();
  const actions     = [...new Set(_activityCache.map(l => l.action).filter(Boolean))].sort();
  _activityUsers    = [...new Map(
    _activityCache.filter(l => l.user_id).map(l => [l.user_id, { id: l.user_id, name: l.user_nom }])
  ).values()];

  el.innerHTML = `
    <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">
      <input type="date" value="${f.dateFrom || ''}" title="Depuis"
        style="padding:5px 8px;background:var(--bg3);border:1px solid var(--border);border-radius:4px;color:var(--text);font-size:10px;font-family:'IBM Plex Mono',monospace"
        onchange="_activityFilters.dateFrom=this.value||null;_activityPage=1;_refreshActivity()">
      <span style="color:var(--muted);font-size:10px">→</span>
      <input type="date" value="${f.dateTo || ''}" title="Jusqu'au"
        style="padding:5px 8px;background:var(--bg3);border:1px solid var(--border);border-radius:4px;color:var(--text);font-size:10px;font-family:'IBM Plex Mono',monospace"
        onchange="_activityFilters.dateTo=this.value||null;_activityPage=1;_refreshActivity()">
      <select title="Type document"
        style="padding:5px 8px;background:var(--bg3);border:1px solid var(--border);border-radius:4px;color:var(--text);font-size:10px;font-family:'IBM Plex Mono',monospace"
        onchange="_activityFilters.entityType=this.value||null;_activityPage=1;_refreshActivity()">
        <option value="">Type</option>
        ${entityTypes.map(t => `<option value="${t}"${f.entityType===t?' selected':''}>${t}</option>`).join('')}
      </select>
      <select title="Action"
        style="padding:5px 8px;background:var(--bg3);border:1px solid var(--border);border-radius:4px;color:var(--text);font-size:10px;font-family:'IBM Plex Mono',monospace"
        onchange="_activityFilters.action=this.value||null;_activityPage=1;_refreshActivity()">
        <option value="">Action</option>
        ${actions.map(a => { const s = ACTION_STYLES[a]||{}; return `<option value="${a}"${escapeHtml(f.action===a?' selected':'')}>${escapeHtml(s.label||a)}</option>`; }).join('')}
      </select>
      <select title="Utilisateur"
        style="padding:5px 8px;background:var(--bg3);border:1px solid var(--border);border-radius:4px;color:var(--text);font-size:10px;font-family:'IBM Plex Mono',monospace"
        onchange="_activityFilters.userId=this.value?parseInt(this.value):null;_activityPage=1;_refreshActivity()">
        <option value="">Utilisateur</option>
        ${_activityUsers.map(u => `<option value="${u.id}"${f.userId===u.id?' selected':''}>${escapeHtml(u.name)}</option>`).join('')}
      </select>
      <input type="search" placeholder="🔍 Numéro, utilisateur, détail..." value="${f.searchTerm||''}"
        style="padding:5px 10px;background:var(--bg3);border:1px solid var(--border);border-radius:4px;color:var(--text);font-size:10px;font-family:'IBM Plex Mono',monospace;flex:1;min-width:160px"
        oninput="_activityFilters.searchTerm=this.value;_activityPage=1;_refreshActivity()">
      <button class="btn btn-ghost btn-sm" onclick="_clearActivityFilters()" title="Réinitialiser" style="font-size:10px">✕</button>
      <button class="btn btn-ghost btn-sm" onclick="exportActivityCSV()" style="font-size:10px">⬇ CSV</button>
      <button class="btn btn-ghost btn-sm" onclick="initActivity()" style="font-size:10px">↺</button>
    </div>`;
}

// ── Filter chips ──────────────────────────────────────────
function _renderChips() {
  const el = $('act-chips');
  if (!el) return;
  const f     = _activityFilters;
  const chips = [];
  if (f.dateFrom)   chips.push({ lbl: `Depuis ${f.dateFrom}`,    key: 'dateFrom',   val: null });
  if (f.dateTo)     chips.push({ lbl: `Jusqu'au ${f.dateTo}`,     key: 'dateTo',     val: null });
  if (f.entityType) chips.push({ lbl: `Type: ${f.entityType}`,    key: 'entityType', val: null });
  if (f.action)     chips.push({ lbl: `Action: ${f.action}`,      key: 'action',     val: null });
  if (f.userId) {
    const u = _activityUsers.find(u => u.id === f.userId);
    chips.push({ lbl: `User: ${u ? u.name : f.userId}`, key: 'userId', val: null });
  }
  if (f.searchTerm) chips.push({ lbl: `"${f.searchTerm}"`, key: 'searchTerm', val: '' });

  el.innerHTML = chips.map(c => `
    <span style="display:inline-flex;align-items:center;gap:4px;padding:2px 8px;
      background:var(--bg3);border:1px solid var(--accent)50;border-radius:12px;
      font-size:9px;color:var(--accent);font-family:'IBM Plex Mono',monospace">
      ${c.lbl}
      <button onclick="_activityFilters['${c.key}']=${JSON.stringify(c.val)};_activityPage=1;_refreshActivity()"
        style="background:transparent;border:none;color:var(--muted);cursor:pointer;font-size:12px;line-height:1;padding:0 0 0 2px">×</button>
    </span>`).join('') +
    (chips.length > 1 ? `<button onclick="_clearActivityFilters()"
      style="padding:2px 8px;background:transparent;border:1px solid var(--border);border-radius:12px;
        font-size:9px;color:var(--muted);cursor:pointer;font-family:'IBM Plex Mono',monospace">✕ tout effacer</button>` : '');
}

function _clearActivityFilters() {
  _activityFilters = { dateFrom: null, dateTo: null, entityType: null, action: null, userId: null, searchTerm: '' };
  _activityPage    = 1;
  _refreshActivity();
}

// ── Filter + paginate + render ────────────────────────────
function _getFiltered() {
  const f = _activityFilters;
  return _activityCache.filter(l => {
    if (f.dateFrom && new Date(l.created_at) < new Date(f.dateFrom))             return false;
    if (f.dateTo   && new Date(l.created_at) > new Date(f.dateTo + 'T23:59:59')) return false;
    if (f.entityType && l.entity_type !== f.entityType)                           return false;
    if (f.action     && l.action      !== f.action)                               return false;
    if (f.userId     && l.user_id     !== f.userId)                               return false;
    if (f.searchTerm) {
      const t = f.searchTerm.toLowerCase();
      if (!(l.entity_numero||'').toLowerCase().includes(t) &&
          !(l.user_nom||'').toLowerCase().includes(t) &&
          !(l.detail||'').toLowerCase().includes(t)) return false;
    }
    return true;
  });
}

function _refreshActivity() {
  const filtered  = _getFiltered();
  const paginated = filtered.slice(0, _activityPage * _activityPPG);
  _renderActivityTable(paginated);
  _renderPagination(filtered.length);
  _renderChips();
  _renderActivityFilters();
}

function _renderPagination(total) {
  const el       = $('act-pagination');
  if (!el) return;
  const totalPgs = Math.ceil(total / _activityPPG);
  const shown    = Math.min(_activityPage * _activityPPG, total);
  el.innerHTML = `
    <span style="font-size:10px;color:var(--muted);font-family:'IBM Plex Mono',monospace">${shown} / ${total} entrées</span>
    <div style="display:flex;gap:4px;align-items:center">
      <button class="btn btn-ghost btn-sm" ${_activityPage<=1?'disabled style="opacity:.4"':''} onclick="_activityPage--;_refreshActivity()">← Préc.</button>
      <span style="font-size:9px;font-family:'IBM Plex Mono',monospace;color:var(--muted);padding:0 4px">${_activityPage} / ${totalPgs||1}</span>
      <button class="btn btn-ghost btn-sm" ${_activityPage>=totalPgs?'disabled style="opacity:.4"':''} onclick="_activityPage++;_refreshActivity()">Suiv. →</button>
      ${_activityPage < totalPgs ? `<button class="btn btn-ghost btn-sm" onclick="_activityPage=9999;_refreshActivity()">Tout</button>` : ''}
    </div>`;
}

// ── CSV export ────────────────────────────────────────────
function exportActivityCSV() {
  const rows = _getFiltered();
  if (!rows.length) { toast('Aucun enregistrement à exporter', 'err'); return; }
  const hdrs = ['Date/Heure','Action','Utilisateur','Rôle','Type','Numéro','Détail','Raison','Module','IP'];
  const csv  = [hdrs.map(h => `"${h}"`).join(',')];
  rows.forEach(l => csv.push([
    _fmtTs(l.created_at), l.action, l.user_nom||'', l.user_role||'',
    l.entity_type||'', l.entity_numero||'', l.detail||'',
    l.reason||'', l.application_module||'', l.ip_address||''
  ].map(v => `"${String(v).replace(/"/g,'""')}"`).join(',')));
  const a = document.createElement('a');
  a.href     = URL.createObjectURL(new Blob(['﻿' + csv.join('\n')], { type: 'text/csv;charset=utf-8;' }));
  a.download = `activite_${new Date().toISOString().slice(0,10)}.csv`;
  a.click();
  toast(`✓ ${rows.length} lignes exportées`);
}

// ── Main init ─────────────────────────────────────────────
async function initActivity() {
  try {
    const [logs, stats] = await Promise.all([
      api('/api/notifications/activity?limit=1000'),
      api('/api/notifications/activity/stats?days=7'),
    ]);

    _activityCache = Array.isArray(logs) ? logs : (logs ? [logs] : []);
    _activityStats = stats || {};
    _activityPage  = 1;

    _renderActivityKPIs(_activityStats);
    _renderActivityChart(_activityStats.daily || []);
    _renderActivitySide(_activityStats);
    _renderActivityFilters();
    _refreshActivity();

  } catch(e) {
    toast('Erreur chargement activité: ' + e.message, 'err');
  }
}

window.pageLoaders = window.pageLoaders || {};
window.pageLoaders['activity'] = initActivity;
