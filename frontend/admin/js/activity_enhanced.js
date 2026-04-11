// ── activity_enhanced.js — SOFEM MES v6.0 — Activity Log with Advanced Filtering ─

let _activityCache = [];
let _activityPage = 1;
let _activityPerPage = 50;
let _activityFilters = {
  dateFrom: null,
  dateTo: null,
  entityType: null,
  action: null,
  userId: null,
  searchTerm: '',
  groupBy: 'date' // date, entity_type, action, user
};
let _activityUsers = [];
let _activityAutoRefresh = false;

// Action color and icon mapping
const ACTION_STYLES = {
  CREATE:       { icon: '✚', color: '#22C55E', label: 'Créer' },
  UPDATE:       { icon: '✎', color: '#3B82F6', label: 'Modifier' },
  DELETE:       { icon: '✕', color: '#EF4444', label: 'Supprimer' },
  LOGIN:        { icon: '🔑', color: '#8B5CF6', label: 'Connexion' },
  LOGOUT:       { icon: '🚪', color: '#6B7280', label: 'Déconnexion' },
  APPROVE:      { icon: '✓', color: '#10B981', label: 'Approuver' },
  APPROVED:     { icon: '✓', color: '#10B981', label: 'Approuvé' },
  REJECT:       { icon: '✗', color: '#EF4444', label: 'Rejeter' },
  REJECTED:     { icon: '✗', color: '#EF4444', label: 'Rejeté' },
  PRINT:        { icon: '🖨', color: '#6B7280', label: 'Imprimer' },
  EXPORT:       { icon: '📤', color: '#3B82F6', label: 'Exporter' },
  CONFIRM:      { icon: '✅', color: '#10B981', label: 'Confirmer' },
  STATUS_CHANGED: { icon: '↔', color: '#F59E0B', label: 'Changement statut' },
  STOCK_MOVEMENT: { icon: '📦', color: '#3B82F6', label: 'Mouvement stock' },
  CANCEL:       { icon: '🚫', color: '#F97316', label: 'Annuler' },
  CANCELLED:    { icon: '🚫', color: '#F97316', label: 'Annulé' }
};

const ENTITY_STYLES = {
  OF:    { color: '#D42B2B', icon: '🏭' },
  DA:    { color: '#F5A623', icon: '📦' },
  BC:    { color: '#3B82F6', icon: '🛒' },
  BR:    { color: '#22C55E', icon: '📥' },
  BL:    { color: '#8B5CF6', icon: '📄' },
  USER:  { color: '#EC4899', icon: '👤' },
  NC:    { color: '#F97316', icon: '⚠' },
  QC:    { color: '#8B5CF6', icon: '✓✓' }
};

// Format detail message
function formatActivityDetail(log) {
  const { action, entity_type, detail, reason, entity_numero } = log;
  let msg = '';
  if (entity_numero) msg += `${entity_numero} · `;
  
  switch(action) {
    case 'CREATE':
      msg += `${entity_type} créé${entity_numero ? '' : ' (ID: ' + log.entity_id + ')'}`;
      break;
    case 'UPDATE':
      msg += `${entity_type} modifié`;
      break;
    case 'DELETE':
      msg += `${entity_type} supprimé`;
      break;
    case 'APPROVED':
      msg += `${entity_type} approuvé`;
      break;
    case 'REJECTED':
      msg += `${entity_type} rejeté`;
      break;
    case 'STATUS_CHANGED':
      msg += `Statut changé`;
      break;
    case 'STOCK_MOVEMENT':
      msg += `Mouvement de stock`;
      break;
    case 'CANCEL':
      msg += `${entity_type} annulé`;
      break;
    default:
      msg += detail || action;
  }
  
  if (reason) {
    msg += ` - ${reason}`;
  }
  
  return msg;
}

// Get label for action
function getActionLabel(action) {
  return (ACTION_STYLES[action] || {}).label || action;
}

// Show detailed popover next to clicked row
function showActivityDetails(log, event) {
  const style = ACTION_STYLES[log.action] || {};
  const entityStyle = ENTITY_STYLES[log.entity_type] || {};
  const timestamp = new Date(log.created_at).toLocaleString('fr-FR');

  const popover = `
    <div style="position:fixed;z-index:10000;background:var(--bg);border:1px solid var(--border);border-radius:8px;box-shadow:0 10px 40px rgba(0,0,0,.3);max-width:600px;width:90%;max-height:600px;overflow-y:auto">
      <div style="padding:12px;border-bottom:1px solid var(--border);display:flex;justify-content:space-between;align-items:center;background:linear-gradient(135deg, ${style.color || '#666'}20, transparent)">
        <div style="display:flex;align-items:center;gap:8px">
          <span style="font-size:18px">${style.icon || '·'}</span>
          <div>
            <div style="font-weight:600;font-size:12px">${getActionLabel(log.action)}</div>
            <span class="badge" style="margin-top:2px;background:${entityStyle.color || '#ccc'}30;color:${entityStyle.color || '#666'};font-size:9px">${log.entity_type}</span>
          </div>
        </div>
        <button onclick="this.closest('[data-popover]').remove()" 
          style="background:transparent;border:1px solid var(--border);font-size:20px;cursor:pointer;width:32px;height:32px;display:flex;align-items:center;justify-content:center;border-radius:4px;transition:all .2s;color:var(--text)"
          onmouseover="this.style.background='var(--bg-alt)';this.style.borderColor='var(--accent)'"
          onmouseout="this.style.background='transparent';this.style.borderColor='var(--border)'"
          title="Fermer">✕</button>
      </div>
      <div style="padding:12px">
        <table style="width:100%;font-size:10px;border-collapse:collapse">
          <tr style="border-bottom:1px solid var(--border);background:var(--bg-alt)">
            <td style="padding:6px;font-weight:600;color:var(--muted);width:120px">📅 Date/Heure</td>
            <td style="padding:6px">${timestamp}</td>
          </tr>
          <tr style="border-bottom:1px solid var(--border)">
            <td style="padding:6px;font-weight:600;color:var(--muted)">👤 Utilisateur</td>
            <td style="padding:6px">${log.user_nom || '—'}</td>
          </tr>
          <tr style="border-bottom:1px solid var(--border);background:var(--bg-alt)">
            <td style="padding:6px;font-weight:600;color:var(--muted)">🎯 Action</td>
            <td style="padding:6px"><span style="display:inline-block;padding:2px 6px;background:${style.color}30;color:${style.color};border-radius:3px;font-weight:600;font-size:9px">${getActionLabel(log.action)}</span></td>
          </tr>
          <tr style="border-bottom:1px solid var(--border)">
            <td style="padding:6px;font-weight:600;color:var(--muted)">📋 Entité</td>
            <td style="padding:6px"><span style="display:inline-block;padding:2px 6px;background:${entityStyle.color}30;color:${entityStyle.color};border-radius:3px;font-size:9px">🏷 ${log.entity_type}</span></td>
          </tr>
          ${log.entity_numero ? `<tr style="border-bottom:1px solid var(--border);background:var(--bg-alt)">
            <td style="padding:6px;font-weight:600;color:var(--muted)">🔢 Numéro</td>
            <td style="padding:6px;font-family:monospace;font-weight:600;font-size:9px">${log.entity_numero}</td>
          </tr>` : ''}
          <tr style="border-bottom:1px solid var(--border)">
            <td style="padding:6px;font-weight:600;color:var(--muted)">🆔 ID</td>
            <td style="padding:6px;font-family:monospace;color:var(--muted);font-size:9px">${log.entity_id || '—'}</td>
          </tr>
          <tr style="border-bottom:1px solid var(--border);background:var(--bg-alt)">
            <td style="padding:6px;font-weight:600;color:var(--muted)">🏢 Module</td>
            <td style="padding:6px;font-size:9px">${log.application_module || '—'}</td>
          </tr>
          <tr style="border-bottom:1px solid var(--border)">
            <td style="padding:6px;font-weight:600;color:var(--muted)">🔒 Rôle</td>
            <td style="padding:6px;font-size:9px">${log.user_role || '—'}</td>
          </tr>
          ${log.detail ? `<tr style="border-bottom:1px solid var(--border);background:var(--bg-alt)">
            <td style="padding:6px;font-weight:600;color:var(--muted);vertical-align:top">📝 Détail</td>
            <td style="padding:6px;font-size:9px">${log.detail}</td>
          </tr>` : ''}
          ${log.reason ? `<tr style="border-bottom:1px solid var(--border)">
            <td style="padding:6px;font-weight:600;color:var(--muted);vertical-align:top">💬 Raison</td>
            <td style="padding:6px;font-size:9px">${log.reason}</td>
          </tr>` : ''}
          ${log.old_value ? `<tr style="border-bottom:1px solid var(--border);background:var(--bg-alt)">
            <td style="padding:6px;font-weight:600;color:var(--muted);vertical-align:top">❌ Avant</td>
            <td style="padding:6px"><pre style="margin:0;font-size:8px;overflow-x:auto;background:rgba(239,68,68,.1);padding:4px;border-radius:3px;border-left:2px solid #EF4444">${typeof log.old_value === 'string' ? log.old_value : JSON.stringify(log.old_value, null, 2)}</pre></td>
          </tr>` : ''}
          ${log.new_value ? `<tr style="border-bottom:1px solid var(--border)">
            <td style="padding:6px;font-weight:600;color:var(--muted);vertical-align:top">✅ Après</td>
            <td style="padding:6px"><pre style="margin:0;font-size:8px;overflow-x:auto;background:rgba(34,197,94,.1);padding:4px;border-radius:3px;border-left:2px solid #22C55E">${typeof log.new_value === 'string' ? log.new_value : JSON.stringify(log.new_value, null, 2)}</pre></td>
          </tr>` : ''}
          ${log.ip_address ? `<tr style="border-bottom:1px solid var(--border);background:var(--bg-alt)">
            <td style="padding:6px;font-weight:600;color:var(--muted)">🌐 IP</td>
            <td style="padding:6px;font-family:monospace;font-size:8px">${log.ip_address}</td>
          </tr>` : ''}
        </table>
      </div>
    </div>
  `;

  // Remove existing popovers
  document.querySelectorAll('[data-popover="activity"]').forEach(el => el.remove());

  // Create new popover
  const container = document.createElement('div');
  container.setAttribute('data-popover', 'activity');
  container.innerHTML = popover;
  document.body.appendChild(container);

  // Position popover next to mouse cursor or row
  const rect = event ? event.target.closest('tr').getBoundingClientRect() : null;
  const popoverEl = container.firstElementChild;
  
  if (rect) {
    let left = rect.right + 10;
    let top = rect.top;
    
    // Adjust if goes off-screen
    if (left + popoverEl.offsetWidth > window.innerWidth) {
      left = rect.left - popoverEl.offsetWidth - 10;
    }
    if (top + popoverEl.offsetHeight > window.innerHeight) {
      top = window.innerHeight - popoverEl.offsetHeight - 10;
    }
    
    popoverEl.style.left = Math.max(10, left) + 'px';
    popoverEl.style.top = Math.max(10, top) + 'px';
  } else {
    popoverEl.style.left = '50%';
    popoverEl.style.top = '50%';
    popoverEl.style.transform = 'translate(-50%, -50%)';
  }

  // Close on click outside
  const closeHandler = (e) => {
    if (!container.contains(e.target)) {
      container.remove();
      document.removeEventListener('click', closeHandler);
      document.removeEventListener('keydown', keypressHandler);
    }
  };

  // Close on ESC key
  const keypressHandler = (e) => {
    if (e.key === 'Escape') {
      container.remove();
      document.removeEventListener('click', closeHandler);
      document.removeEventListener('keydown', keypressHandler);
    }
  };

  setTimeout(() => {
    document.addEventListener('click', closeHandler);
    document.addEventListener('keydown', keypressHandler);
  }, 0);
}

// Apply filters and search
function getFilteredActivity() {
  let filtered = [..._activityCache];

  // Date range filter
  if (_activityFilters.dateFrom) {
    const from = new Date(_activityFilters.dateFrom).getTime();
    filtered = filtered.filter(l => new Date(l.created_at).getTime() >= from);
  }
  if (_activityFilters.dateTo) {
    const to = new Date(_activityFilters.dateTo);
    to.setHours(23, 59, 59, 999);
    filtered = filtered.filter(l => new Date(l.created_at).getTime() <= to.getTime());
  }

  // Entity type filter
  if (_activityFilters.entityType) {
    filtered = filtered.filter(l => l.entity_type === _activityFilters.entityType);
  }

  // Action filter
  if (_activityFilters.action) {
    filtered = filtered.filter(l => l.action === _activityFilters.action);
  }

  // User filter
  if (_activityFilters.userId) {
    filtered = filtered.filter(l => l.user_id === _activityFilters.userId);
  }

  // Search term (search in numero, user name, detail)
  if (_activityFilters.searchTerm) {
    const term = _activityFilters.searchTerm.toLowerCase();
    filtered = filtered.filter(l => {
      const num = (l.entity_numero || '').toLowerCase();
      const user = (l.user_nom || '').toLowerCase();
      const detail = (l.detail || '').toLowerCase();
      return num.includes(term) || user.includes(term) || detail.includes(term);
    });
  }

  return filtered;
}

// Group activity logs
function groupActivity(logs) {
  const groupBy = _activityFilters.groupBy;
  const groups = {};

  logs.forEach(log => {
    let key;
    switch(groupBy) {
      case 'date':
        key = new Date(log.created_at).toLocaleDateString('fr-FR');
        break;
      case 'entity_type':
        key = log.entity_type || 'UNKNOWN';
        break;
      case 'action':
        key = getActionLabel(log.action);
        break;
      case 'user':
        key = log.user_nom || 'Unknown';
        break;
      default:
        key = 'All';
    }

    if (!groups[key]) groups[key] = [];
    groups[key].push(log);
  });

  return groups;
}

// Render activity with grouping
function renderActivityLogs(logs) {
  const el = $('activity-tb');
  if (!el) return;

  if (!logs.length) {
    el.innerHTML = `<tr><td colspan="6" class="empty">Aucune activité trouvée</td></tr>`;
    return;
  }

  const grouped = groupActivity(logs);
  let html = '';

  Object.entries(grouped).forEach(([groupKey, groupLogs]) => {
    // Group header
    html += `
      <tr style="background:var(--bg-alt);font-weight:600;text-transform:uppercase;font-size:10px;color:var(--muted);border-top:2px solid var(--border)">
        <td colspan="6" style="padding:8px">
          📊 ${groupKey} <span style="color:var(--muted);font-size:9px;margin-left:8px">(${groupLogs.length} enregistrement${groupLogs.length > 1 ? 's' : ''})</span>
        </td>
      </tr>
    `;

    // Logs in group
    groupLogs.forEach(log => {
      const actionStyle = ACTION_STYLES[log.action] || {};
      const entityStyle = ENTITY_STYLES[log.entity_type] || {};
      const ts = new Date(log.created_at).toLocaleString('fr-FR', { 
        year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', second: '2-digit'
      });

      html += `
        <tr style="cursor:pointer;transition:background .2s;border-bottom:1px solid var(--border)" 
            onclick="showActivityDetails(${JSON.stringify(log).replace(/"/g, '&quot;')}, event)" 
            onmouseover="this.style.background='var(--bg-alt)'" 
            onmouseout="this.style.background=''">
          <td style="padding:8px;font-size:11px;color:var(--muted);font-family:monospace">${ts}</td>
          <td style="padding:8px;min-width:80px">
            <span style="display:inline-flex;align-items:center;gap:4px;padding:4px 8px;background:${actionStyle.color}20;color:${actionStyle.color};border-radius:4px;font-size:11px;font-weight:600">
              <span style="font-size:14px">${actionStyle.icon || '·'}</span>
              <span>${log.action}</span>
            </span>
          </td>
          <td style="padding:8px;font-size:11px;font-weight:500">${log.user_nom || '—'}</td>
          <td style="padding:8px;min-width:70px">
            <span style="display:inline-flex;align-items:center;gap:3px;padding:2px 6px;background:${entityStyle.color}30;color:${entityStyle.color};border-radius:3px;font-size:10px;font-weight:600">
              <span>${entityStyle.icon || '·'}</span>
              <span>${log.entity_type || '—'}</span>
            </span>
          </td>
          <td style="padding:8px;font-family:monospace;font-size:10px;color:var(--muted);font-weight:500">${log.entity_numero || '—'}</td>
          <td style="padding:8px;font-size:10px;color:var(--text);flex:1">${formatActivityDetail(log)}</td>
        </tr>
      `;
    });
  });

  el.innerHTML = html;
}

// Load activity with filters
async function loadActivity() {
  try {
    // Build query parameters
    let url = '/api/notifications/activity?limit=500';
    if (_activityFilters.entityType) url += `&entity_type=${_activityFilters.entityType}`;
    if (_activityFilters.action) url += `&action=${_activityFilters.action}`;
    if (_activityFilters.userId) url += `&user_id=${_activityFilters.userId}`;

    const logs = await api(url) || [];
    _activityCache = logs;

    const filtered = getFilteredActivity();
    const paginated = filtered.slice(0, _activityPage * _activityPerPage);

    renderActivityLogs(paginated);
    updateActivityStats(logs, filtered);
    updatePagination(filtered.length);

  } catch(e) {
    toast('Erreur activité: ' + e.message, 'err');
  }
}

// Update stats display
function updateActivityStats(total, filtered) {
  const statsEl = $('activity-stats');
  if (!statsEl) return;

  const uniqueUsers = new Set(_activityCache.map(l => l.user_id)).size;
  const uniqueEntities = new Set(_activityCache.map(l => l.entity_type)).size;
  
  statsEl.innerHTML = `
    <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin-bottom:12px">
      <div style="background:var(--bg-alt);padding:12px;border-radius:6px;border-left:3px solid #3B82F6">
        <div style="font-size:12px;color:var(--muted);margin-bottom:4px">📊 Total</div>
        <div style="font-size:18px;font-weight:600">${total.length}</div>
      </div>
      <div style="background:var(--bg-alt);padding:12px;border-radius:6px;border-left:3px solid #22C55E">
        <div style="font-size:12px;color:var(--muted);margin-bottom:4px">🔍 Filtrés</div>
        <div style="font-size:18px;font-weight:600">${filtered.length}</div>
      </div>
      <div style="background:var(--bg-alt);padding:12px;border-radius:6px;border-left:3px solid #8B5CF6">
        <div style="font-size:12px;color:var(--muted);margin-bottom:4px">👥 Utilisateurs</div>
        <div style="font-size:18px;font-weight:600">${uniqueUsers}</div>
      </div>
      <div style="background:var(--bg-alt);padding:12px;border-radius:6px;border-left:3px solid #F59E0B">
        <div style="font-size:12px;color:var(--muted);margin-bottom:4px">📋 Types</div>
        <div style="font-size:18px;font-weight:600">${uniqueEntities}</div>
      </div>
    </div>
  `;
}

// Update pagination
function updatePagination(totalFiltered) {
  const paginationEl = $('activity-pagination');
  if (!paginationEl) return;

  const totalPages = Math.ceil(totalFiltered / _activityPerPage);
  const hasMore = _activityPage < totalPages;

  paginationEl.innerHTML = `
    <div style="display:flex;gap:8px;justify-content:space-between;align-items:center;padding:8px;background:var(--bg-alt);border-radius:6px">
      <span style="font-size:11px;color:var(--muted)">
        Page ${_activityPage} / ${totalPages} · ${Math.min(_activityPage * _activityPerPage, totalFiltered)} / ${totalFiltered} enregistrements
      </span>
      <div style="display:flex;gap:4px">
        <button class="btn btn-sm" style="${_activityPage <= 1 ? 'opacity:0.5;cursor:not-allowed' : ''}" 
          onclick="if(_activityPage > 1) { _activityPage--; loadActivity(); }" 
          ${_activityPage <= 1 ? 'disabled' : ''}>← Précédent</button>
        <button class="btn btn-sm" style="${!hasMore ? 'opacity:0.5;cursor:not-allowed' : ''}" 
          onclick="if(_activityPage < ${totalPages}) { _activityPage++; loadActivity(); }" 
          ${!hasMore ? 'disabled' : ''}>Suivant →</button>
        ${hasMore ? `<button class="btn btn-sm btn-primary" onclick="_activityPage = 999; loadActivity()">Charger tout</button>` : ''}
      </div>
    </div>
  `;
}

// Export to CSV
function exportActivityToCSV() {
  const filtered = getFilteredActivity();
  if (filtered.length === 0) {
    toast('Aucun enregistrement à exporter', 'err');
    return;
  }

  const headers = ['Date/Heure', 'Action', 'Utilisateur', 'Rôle', 'Type Entité', 'Numéro', 'Détail', 'Raison', 'Module', 'IP'];
  const csv = [headers.map(h => `"${h}"`).join(',')];

  filtered.forEach(log => {
    const row = [
      new Date(log.created_at).toLocaleString('fr-FR'),
      log.action,
      log.user_nom || '',
      log.user_role || '',
      log.entity_type || '',
      log.entity_numero || '',
      formatActivityDetail(log),
      log.reason || '',
      log.application_module || '',
      log.ip_address || ''
    ];
    csv.push(row.map(v => `"${String(v).replace(/"/g, '""')}"`).join(','));
  });

  const blob = new Blob([csv.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const link = document.createElement('a');
  const url = URL.createObjectURL(blob);
  link.setAttribute('href', url);
  link.setAttribute('download', `activity_${new Date().toISOString().split('T')[0]}.csv`);
  link.style.visibility = 'hidden';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  toast(`✓ ${filtered.length} enregistrements exportés`);
}

// Build filter sidebar
function buildActivityFilters() {
  const filterEl = $('activity-filters');
  if (!filterEl) return;

  const entityTypes = [...new Set(_activityCache.map(l => l.entity_type).filter(Boolean))].sort();
  const actions = [...new Set(_activityCache.map(l => l.action).filter(Boolean))].sort();
  _activityUsers = [...new Map(_activityCache.map(l => [l.user_id, { id: l.user_id, name: l.user_nom }])).values()];

  filterEl.innerHTML = `
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px;padding:12px;background:var(--bg-alt);border-radius:6px">
      
      <!-- Date Range -->
      <div>
        <label style="font-size:11px;font-weight:600;color:var(--muted);display:block;margin-bottom:4px">📅 De</label>
        <input type="date" id="activityDateFrom" style="width:100%;padding:6px;border:1px solid var(--border);border-radius:4px;font-size:11px"
          onchange="{ _activityFilters.dateFrom = this.value; _activityPage = 1; loadActivity(); }">
      </div>

      <div>
        <label style="font-size:11px;font-weight:600;color:var(--muted);display:block;margin-bottom:4px">📅 À</label>
        <input type="date" id="activityDateTo" style="width:100%;padding:6px;border:1px solid var(--border);border-radius:4px;font-size:11px"
          onchange="{ _activityFilters.dateTo = this.value; _activityPage = 1; loadActivity(); }">
      </div>

      <!-- Entity Type Filter -->
      <div>
        <label style="font-size:11px;font-weight:600;color:var(--muted);display:block;margin-bottom:4px">📋 Type d'entité</label>
        <select id="activityEntityType" style="width:100%;padding:6px;border:1px solid var(--border);border-radius:4px;font-size:11px"
          onchange="{ _activityFilters.entityType = this.value || null; _activityPage = 1; loadActivity(); }">
          <option value="">— Tous —</option>
          ${entityTypes.map(t => `<option value="${t}">${t}</option>`).join('')}
        </select>
      </div>

      <!-- Action Filter -->
      <div>
        <label style="font-size:11px;font-weight:600;color:var(--muted);display:block;margin-bottom:4px">🎯 Action</label>
        <select id="activityAction" style="width:100%;padding:6px;border:1px solid var(--border);border-radius:4px;font-size:11px"
          onchange="{ _activityFilters.action = this.value || null; _activityPage = 1; loadActivity(); }">
          <option value="">— Tous —</option>
          ${actions.map(a => `<option value="${a}">${getActionLabel(a)}</option>`).join('')}
        </select>
      </div>

      <!-- User Filter -->
      <div>
        <label style="font-size:11px;font-weight:600;color:var(--muted);display:block;margin-bottom:4px">👤 Utilisateur</label>
        <select id="activityUser" style="width:100%;padding:6px;border:1px solid var(--border);border-radius:4px;font-size:11px"
          onchange="{ _activityFilters.userId = this.value ? parseInt(this.value) : null; _activityPage = 1; loadActivity(); }">
          <option value="">— Tous —</option>
          ${_activityUsers.map(u => `<option value="${u.id}">${u.name}</option>`).join('')}
        </select>
      </div>

      <!-- Grouping Option -->
      <div>
        <label style="font-size:11px;font-weight:600;color:var(--muted);display:block;margin-bottom:4px">🗂️ Grouper par</label>
        <select id="activityGroupBy" style="width:100%;padding:6px;border:1px solid var(--border);border-radius:4px;font-size:11px"
          onchange="{ _activityFilters.groupBy = this.value; loadActivity(); }">
          <option value="date">Date</option>
          <option value="entity_type">Type d'entité</option>
          <option value="action">Action</option>
          <option value="user">Utilisateur</option>
        </select>
      </div>

      <!-- Search -->
      <div>
        <label style="font-size:11px;font-weight:600;color:var(--muted);display:block;margin-bottom:4px">🔍 Recherche</label>
        <input type="text" id="activitySearch" placeholder="Numéro, utilisateur, détail..." 
          style="width:100%;padding:6px;border:1px solid var(--border);border-radius:4px;font-size:11px"
          onkeyup="{ _activityFilters.searchTerm = this.value; _activityPage = 1; loadActivity(); }">
      </div>

      <!-- Action Buttons -->
      <div style="display:flex;gap:4px;align-items:flex-end">
        <button class="btn btn-ghost" style="flex:1" onclick="{ 
          _activityFilters = { dateFrom: null, dateTo: null, entityType: null, action: null, userId: null, searchTerm: '', groupBy: 'date' };
          _activityPage = 1;
          document.querySelectorAll('#activityDateFrom, #activityDateTo, #activityEntityType, #activityAction, #activityUser, #activitySearch').forEach(el => el.value = '');
          loadActivity();
        }">🔄 Réinitialiser</button>
      </div>

      <!-- Auto-refresh toggle -->
      <div style="display:flex;align-items:flex-end;padding-top:0">
        <label style="display:flex;align-items:center;gap:8px;cursor:pointer;font-size:11px;white-space:nowrap">
          <input type="checkbox" id="activityAutoRefresh" onchange="{ _activityAutoRefresh = this.checked; if(this.checked) setInterval(loadActivity, 30000); }" style="cursor:pointer">
          <span>🔄 Auto 30s</span>
        </label>
      </div>

      <!-- Export -->
      <div style="display:flex;align-items:flex-end">
        <button class="btn btn-primary" style="width:100%" onclick="exportActivityToCSV()">💾 Export CSV</button>
      </div>
    </div>
  `;
}

// Initialize activity page
async function initActivity() {
  try {
    // Load initial data
    await loadActivity();
    // Build filters
    buildActivityFilters();
  } catch(e) {
    toast('Erreur: ' + e.message, 'err');
  }
}

window.pageLoaders = window.pageLoaders || {};
window.pageLoaders['activity'] = initActivity;
