// ── APPROBATIONS (approval workflow — park → approve) ────────────────
// Managers approve/reject requests parked when an action exceeds a role's
// value-level ceiling. Requesters see status; once approved, they retry the
// original action and it proceeds.

let _apprTab = 'PENDING';

function _apprMoney(v) {
  return (Number(v) || 0).toLocaleString('fr-FR', { minimumFractionDigits: 3, maximumFractionDigits: 3 });
}

const _APPR_STATUT = {
  PENDING:  { l: 'En attente', c: 'var(--accent)' },
  APPROVED: { l: 'Approuvée',  c: 'var(--green)' },
  REJECTED: { l: 'Refusée',    c: 'var(--red)' },
  CONSUMED: { l: 'Appliquée',  c: 'var(--muted)' },
};

async function loadApprovals() {
  const host = $('appr-body');
  if (!host) return;
  host.innerHTML = `
    <div style="display:flex;gap:0;border-bottom:2px solid var(--border);margin-bottom:1rem">
      ${['PENDING', 'APPROVED', 'REJECTED', 'ALL'].map(t => `
        <button class="stab ${_apprTab === t ? 'stab-active' : ''}" onclick="setApprTab('${t}')">${
          t === 'PENDING' ? '⏳ En attente' : t === 'APPROVED' ? '✅ Approuvées' : t === 'REJECTED' ? '⛔ Refusées' : '📋 Toutes'
        }</button>`).join('')}
    </div>
    <div id="appr-list"><div class="loading"><div class="spin"></div></div></div>`;
  renderApprList();
}

function setApprTab(t) { _apprTab = t; loadApprovals(); }

async function renderApprList() {
  const el = $('appr-list');
  if (!el) return;
  try {
    const rows = await api(`/api/approvals?statut=${_apprTab}`);
    if (!rows || !rows.length) {
      el.innerHTML = '<div style="padding:24px;text-align:center;color:var(--muted);font-size:12px">Aucune demande. 🎉</div>';
      return;
    }
    const head = `<tr>
      <th style="text-align:left">DOCUMENT</th><th style="text-align:left">ACTION</th>
      <th style="text-align:right">MONTANT</th><th style="text-align:left">DEMANDÉ PAR</th>
      <th style="text-align:left">DATE</th><th style="text-align:left">STATUT</th><th></th></tr>`;
    const body = rows.map(r => {
      const st = _APPR_STATUT[r.statut] || { l: r.statut, c: 'var(--text)' };
      const when = (r.created_at || '').toString().slice(0, 16).replace('T', ' ');
      const actions = r.statut === 'PENDING'
        ? `<button class="oc-act green" onclick="approveRequest(${r.id})">✓ Approuver</button>
           <button class="oc-act red" onclick="rejectRequest(${r.id})">✕ Refuser</button>`
        : (r.motif ? `<span style="font-size:10px;color:var(--muted)">${escapeHtml(r.motif)}</span>` : '');
      return `<tr style="border-top:1px solid var(--border)">
        <td style="padding:8px"><b style="font-family:'IBM Plex Mono',monospace">${escapeHtml(r.document_numero || (r.document_type + '#' + r.document_id))}</b>
          <div style="font-size:10px;color:var(--muted)">${escapeHtml(r.document_type)}</div></td>
        <td style="padding:8px">${escapeHtml(r.action || '—')}</td>
        <td style="padding:8px;text-align:right">${_apprMoney(r.amount)} TND</td>
        <td style="padding:8px">${escapeHtml(r.requested_by_nom || '—')}<div style="font-size:10px;color:var(--muted)">${escapeHtml(r.requested_role || '')}</div></td>
        <td style="padding:8px;font-size:11px;color:var(--muted)">${when}</td>
        <td style="padding:8px;color:${st.c};font-weight:600">${escapeHtml(st.l)}${r.decided_by_nom ? `<div style="font-size:10px;color:var(--muted)">par ${escapeHtml(r.decided_by_nom)}</div>` : ''}</td>
        <td style="padding:8px;text-align:right;white-space:nowrap">${actions}</td>
      </tr>`;
    }).join('');
    el.innerHTML = `<table style="width:100%;border-collapse:collapse;font-size:12px"><thead style="color:var(--muted)">${head}</thead><tbody>${body}</tbody></table>`;
  } catch (e) {
    el.innerHTML = `<div style="padding:16px;color:var(--red)">Erreur: ${e.message}</div>`;
  }
}

async function approveRequest(id) {
  if (!confirm('Approuver cette demande ? L\'action pourra ensuite être appliquée.')) return;
  try {
    await api(`/api/approvals/${id}/approve`, 'POST', {});
    toast('Demande approuvée ✓', 'ok');
    renderApprList();
    refreshApprovalBadge?.();
  } catch (e) { toast('Erreur: ' + e.message, 'err'); }
}

async function rejectRequest(id) {
  const motif = prompt('Motif du refus (optionnel) :', '');
  if (motif === null) return;
  try {
    await api(`/api/approvals/${id}/reject`, 'POST', { motif });
    toast('Demande refusée', 'ok');
    renderApprList();
    refreshApprovalBadge?.();
  } catch (e) { toast('Erreur: ' + e.message, 'err'); }
}

// Optional badge refresher (no-op if the element isn't present)
async function refreshApprovalBadge() {
  try {
    const d = await apiSilent('/api/approvals/pending-count');
    const el = document.getElementById('appr-nav-badge');
    if (el && d) { el.textContent = d.count > 0 ? d.count : ''; el.style.display = d.count > 0 ? '' : 'none'; }
  } catch {}
}

window.pageLoaders = window.pageLoaders || {};
window.pageLoaders['approvals'] = loadApprovals;
