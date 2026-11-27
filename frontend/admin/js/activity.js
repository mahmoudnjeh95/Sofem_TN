// ── activity.js — SOFEM MES v6.0 — Historique d'activité (Enhanced) ─

// Format detail message based on action and entity type
function formatActivityDetail(log) {
  const { action, entity_type, detail, reason, entity_numero } = log;
  
  // Build a meaningful message
  let msg = '';
  
  if (entity_numero) {
    msg += `${entity_numero} · `;
  }
  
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
    default:
      msg += detail || action;
  }
  
  if (reason) {
    msg += ` - ${reason}`;
  }
  
  return msg;
}

// Show detailed modal for activity
function showActivityDetails(log) {
  const modal = `
    <div class="modal-backdrop" onclick="if(event.target === this) closeModal('m-activity-detail')">
      <div class="modal" style="max-width:600px">
        <div class="modal-header">
          <h3>${escapeHtml(log.action)} — ${log.entity_type} #${log.entity_id}</h3>
          <button onclick="closeModal('m-activity-detail')" style="background:transparent;border:none;font-size:20px;cursor:pointer">×</button>
        </div>
        <div class="modal-body" style="max-height:400px;overflow-y:auto">
          <table style="width:100%;font-size:11px">
            <tr style="border-bottom:1px solid var(--border)">
              <td style="padding:6px;font-weight:600;color:var(--muted);width:120px">Date/Heure</td>
              <td style="padding:6px">${String(log.created_at||'').replace('T',' ').slice(0,19)}</td>
            </tr>
            <tr style="border-bottom:1px solid var(--border)">
              <td style="padding:6px;font-weight:600;color:var(--muted)">Utilisateur</td>
              <td style="padding:6px">${escapeHtml(log.user_nom || '—')}</td>
            </tr>
            <tr style="border-bottom:1px solid var(--border)">
              <td style="padding:6px;font-weight:600;color:var(--muted)">Email</td>
              <td style="padding:6px;font-family:'IBM Plex Mono',monospace;font-size:9px">${escapeHtml(log.user_email || '—')}</td>
            </tr>
            <tr style="border-bottom:1px solid var(--border)">
              <td style="padding:6px;font-weight:600;color:var(--muted)">Rôle</td>
              <td style="padding:6px">${log.user_role || '—'}</td>
            </tr>
            <tr style="border-bottom:1px solid var(--border)">
              <td style="padding:6px;font-weight:600;color:var(--muted)">Action</td>
              <td style="padding:6px">${escapeHtml(log.action)}</td>
            </tr>
            <tr style="border-bottom:1px solid var(--border)">
              <td style="padding:6px;font-weight:600;color:var(--muted)">Entity Type</td>
              <td style="padding:6px">${log.entity_type}</td>
            </tr>
            <tr style="border-bottom:1px solid var(--border)">
              <td style="padding:6px;font-weight:600;color:var(--muted)">Entity ID</td>
              <td style="padding:6px;font-family:'IBM Plex Mono',monospace">${log.entity_id || '—'}</td>
            </tr>
            <tr style="border-bottom:1px solid var(--border)">
              <td style="padding:6px;font-weight:600;color:var(--muted)">Numéro</td>
              <td style="padding:6px;font-family:'IBM Plex Mono',monospace">${escapeHtml(log.entity_numero || '—')}</td>
            </tr>
            <tr style="border-bottom:1px solid var(--border)">
              <td style="padding:6px;font-weight:600;color:var(--muted)">Module</td>
              <td style="padding:6px">${escapeHtml(log.application_module || '—')}</td>
            </tr>
            <tr style="border-bottom:1px solid var(--border)">
              <td style="padding:6px;font-weight:600;color:var(--muted)">IP Address</td>
              <td style="padding:6px;font-family:'IBM Plex Mono',monospace;font-size:9px">${escapeHtml(log.ip_address || '—')}</td>
            </tr>
            ${log.detail ? `<tr style="border-bottom:1px solid var(--border)">
              <td style="padding:6px;font-weight:600;color:var(--muted)">Détail</td>
              <td style="padding:6px">${escapeHtml(log.detail)}</td>
            </tr>` : ''}
            ${log.reason ? `<tr style="border-bottom:1px solid var(--border)">
              <td style="padding:6px;font-weight:600;color:var(--muted)">Raison</td>
              <td style="padding:6px">${escapeHtml(log.reason)}</td>
            </tr>` : ''}
            ${log.old_value ? `<tr style="border-bottom:1px solid var(--border)">
              <td style="padding:6px;font-weight:600;color:var(--muted);vertical-align:top">Ancienne Valeur</td>
              <td style="padding:6px"><pre style="margin:0;font-size:8px;overflow-x:auto;background:var(--bg-dark);padding:4px;border-radius:4px">${typeof log.old_value === 'string' ? log.old_value : JSON.stringify(log.old_value, null, 2)}</pre></td>
            </tr>` : ''}
            ${log.new_value ? `<tr style="border-bottom:1px solid var(--border)">
              <td style="padding:6px;font-weight:600;color:var(--muted);vertical-align:top">Nouvelle Valeur</td>
              <td style="padding:6px"><pre style="margin:0;font-size:8px;overflow-x:auto;background:var(--bg-dark);padding:4px;border-radius:4px">${typeof log.new_value === 'string' ? log.new_value : JSON.stringify(log.new_value, null, 2)}</pre></td>
            </tr>` : ''}
          </table>
        </div>
        <div class="modal-footer">
          <button class="btn btn-ghost" onclick="closeModal('m-activity-detail')">Fermer</button>
        </div>
      </div>
    </div>
  `;
  
  // Insert modal into DOM if not exists
  if (!$('m-activity-detail')) {
    const div = document.createElement('div');
    div.id = 'm-activity-detail';
    div.innerHTML = modal;
    document.body.appendChild(div);
  } else {
    $('m-activity-detail').innerHTML = modal;
  }
}

async function loadActivity() {
  try {
    const logs = await api('/api/notifications/activity?limit=100') || [];
    const el = $('activity-tb');
    if (!el) return;

    if (!logs.length) {
      el.innerHTML = `<tr><td colspan="7" class="empty">Aucune activité enregistrée<br>
        <span style="font-size:9px;color:var(--muted)">Les actions se loguent automatiquement</span>
      </td></tr>`;
      return;
    }

    const iconMap = {
      CREATE:'✚', UPDATE:'✎', DELETE:'✕', LOGIN:'🔑', LOGOUT:'🚪',
      APPROVE:'✓', REJECT:'✗', PRINT:'🖨', EXPORT:'📤', CONFIRM:'✅',
      APPROVED:'✓', REJECTED:'✗', STATUS_CHANGED:'↔', STOCK_MOVEMENT:'📦'
    };
    const colorMap = {
      CREATE:'var(--green)', UPDATE:'var(--accent)', DELETE:'var(--red)',
      LOGIN:'var(--blue)', LOGOUT:'var(--muted)', APPROVE:'var(--green)',
      REJECT:'var(--red)', PRINT:'var(--muted)', EXPORT:'var(--blue)', CONFIRM:'var(--green)',
      APPROVED:'var(--green)', REJECTED:'var(--red)', STATUS_CHANGED:'var(--accent)', STOCK_MOVEMENT:'var(--blue)'
    };

    el.innerHTML = logs.map((l, idx) => {
      const icon  = iconMap[l.action]  || '·';
      const color = colorMap[l.action] || 'var(--muted)';
      const user  = l.user_nom ? l.user_nom.trim() : (l.prenom ? `${l.prenom} ${l.nom}` : '—');
      const ts    = String(l.created_at||'').replace('T',' ').slice(0,16);
      const detailMsg = formatActivityDetail(l);
      
      return `<tr style="cursor:pointer;transition:background .2s" onclick="showActivityDetails(${escapeHtml(JSON.stringify(l))})" onmouseover="this.style.background='var(--bg-alt)'" onmouseout="this.style.background=''">
        <td style="font-family:'IBM Plex Mono',monospace;font-size:10px;color:var(--muted);padding:6px">${ts}</td>
        <td style="padding:6px"><span style="font-size:14px;color:${color}">${icon}</span>
          <span class="badge" style="font-size:7px;background:${color}20;color:${color};margin-left:4px;padding:2px 4px">${escapeHtml(l.action)}</span></td>
        <td style="font-size:10px;font-weight:500;padding:6px">${user}</td>
        <td style="padding:6px"><span class="badge b-draft" style="font-size:8px;padding:2px 4px">${l.entity_type||'—'}</span></td>
        <td style="font-family:'IBM Plex Mono',monospace;font-size:9px;color:var(--muted);padding:6px">${escapeHtml(l.entity_numero||'—')}</td>
        <td style="font-size:10px;color:var(--text);padding:6px;cursor:help" title="Cliquez pour voir les détails">${detailMsg}</td>
        <td style="font-size:10px;color:var(--blue);padding:6px">📋</td>
      </tr>`;
    }).join('');
  } catch(e) { toast('Erreur activité: '+e.message,'err'); }
}

// Log an action (called from other modules)
function logActivity(action, entity_type, entity_id, detail, entity_numero) {
  api('/api/notifications/activity', 'POST', { action, entity_type, entity_id, detail, entity_numero })
    .catch(() => {}); // silent fail
}

window.pageLoaders = window.pageLoaders || {};
window.pageLoaders['activity'] = loadActivity;