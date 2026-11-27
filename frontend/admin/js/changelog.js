// ── CHANGE DOCUMENTS (per-entity field-level audit viewer) ───────────
// Reusable everywhere: openChangeLog('FACTURE', 42, 'FAC-2026-001').
// Reads /api/notifications/activity/entity/{type}/{id} (audit_log) and renders a timeline
// with field-level old → new diffs (who / when / why).

const _CL_ACTION_LABEL = {
  CREATE: '➕ Création', INSERT: '➕ Création', UPDATE: '✏️ Modification',
  MODIFY: '✏️ Modification', DELETE: '🗑 Suppression', REMOVE: '🗑 Suppression',
  STATUS_CHANGED: '🔄 Statut', FACTURE_STATUT: '🔄 Statut',
  APPROVED: '✅ Approbation', REJECTED: '⛔ Rejet',
};

function _clParse(v) {
  if (v == null) return null;
  if (typeof v === 'object') return v;
  try { return JSON.parse(v); } catch { return null; }
}

function _clFmtVal(v) {
  if (v === null || v === undefined || v === '') return '<span style="color:var(--muted)">∅</span>';
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}

function _clDiff(oldV, newV) {
  const o = _clParse(oldV) || {}, n = _clParse(newV) || {};
  const keys = [...new Set([...Object.keys(o), ...Object.keys(n)])];
  if (!keys.length) return '';
  const rows = keys
    .filter(k => JSON.stringify(o[k]) !== JSON.stringify(n[k]))
    .map(k => `<tr>
        <td style="padding:2px 8px 2px 0;color:var(--muted);white-space:nowrap">${k}</td>
        <td style="padding:2px 6px;color:var(--red);text-decoration:line-through">${_clFmtVal(o[k])}</td>
        <td style="padding:2px 6px;color:var(--muted)">→</td>
        <td style="padding:2px 6px;color:var(--green)">${_clFmtVal(n[k])}</td>
      </tr>`).join('');
  return rows ? `<table style="font-size:11px;margin-top:4px;border-collapse:collapse">${rows}</table>` : '';
}

async function openChangeLog(entityType, entityId, numero) {
  $('changelog-title').textContent = `📜 Historique — ${numero || (entityType + ' #' + entityId)}`;
  $('changelog-body').innerHTML = '<div style="padding:18px;text-align:center;color:var(--muted);font-size:12px">Chargement…</div>';
  openModal('m-changelog');
  try {
    const logs = await api(`/api/notifications/activity/entity/${encodeURIComponent(entityType)}/${entityId}`);
    if (!logs || !logs.length) {
      $('changelog-body').innerHTML = '<div style="padding:18px;text-align:center;color:var(--muted);font-size:12px">Aucune modification enregistrée.</div>';
      return;
    }
    // Most recent first
    const rows = [...logs].reverse().map(l => {
      const label = _CL_ACTION_LABEL[l.action] || ('• ' + (l.action || 'Action'));
      const when = (l.created_at || '').toString().slice(0, 19).replace('T', ' ');
      const who = l.user_nom || l.user_email || `User #${l.user_id || '?'}`;
      const role = l.user_role ? ` <span style="color:var(--muted)">(${l.user_role})</span>` : '';
      const diff = _clDiff(l.old_value, l.new_value);
      const summary = (!diff && l.detail) ? `<div style="font-size:11px;color:var(--text);margin-top:2px">${escapeHtml(l.detail)}</div>` : '';
      const why = l.reason ? `<div style="font-size:11px;color:var(--accent);margin-top:2px">Motif : ${escapeHtml(l.reason)}</div>` : '';
      return `<div style="border-left:2px solid var(--border);padding:6px 0 10px 12px;margin-left:6px;position:relative">
        <div style="display:flex;justify-content:space-between;gap:10px;font-size:12px">
          <b>${label}</b>
          <span style="color:var(--muted);font-family:'IBM Plex Mono',monospace;font-size:11px">${when}</span>
        </div>
        <div style="font-size:11px;color:var(--muted)">${who}${role}</div>
        ${diff}${summary}${why}
      </div>`;
    }).join('');
    $('changelog-body').innerHTML = rows;
  } catch (e) {
    $('changelog-body').innerHTML = `<div style="padding:18px;color:var(--red);font-size:12px">Erreur: ${e.message}</div>`;
  }
}
