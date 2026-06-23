// ── MRP / PLANIFICATION DES BESOINS (worktable) ──────────────────────
// net = stock + entrant − réservé ; si net < point de commande → suggérer un
// achat (arrondi au lot de réappro). Suggestions seulement (conversion en DA
// dans une étape ultérieure).

let _mrpIncludeOk = false;

function _mrpNum(v, redIfNeg) {
  const n = Number(v) || 0;
  const s = n.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return redIfNeg && n < 0 ? `<span style="color:var(--red);font-weight:600">${s}</span>` : s;
}

async function loadMrp() {
  const host = $('mrp-body');
  if (!host) return;
  host.innerHTML = '<div class="loading"><div class="spin"></div></div>';
  try {
    const d = await api(`/api/mrp/run${_mrpIncludeOk ? '?include_ok=true' : ''}`);
    const rows = d.rows || [];
    const body = rows.map(r => `<tr style="border-top:1px solid var(--border)">
      <td style="padding:6px 8px;font-family:'IBM Plex Mono',monospace">${r.code || ''}</td>
      <td style="padding:6px 8px">${r.nom || ''}</td>
      <td style="padding:6px 8px;text-align:right">${_mrpNum(r.on_hand)}</td>
      <td style="padding:6px 8px;text-align:right;color:var(--muted)">${_mrpNum(r.reserved)}</td>
      <td style="padding:6px 8px;text-align:right;color:var(--accent)">${_mrpNum(r.incoming)}</td>
      <td style="padding:6px 8px;text-align:right">${_mrpNum(r.reorder_point)}</td>
      <td style="padding:6px 8px;text-align:right;font-weight:600">${_mrpNum(r.net, true)}</td>
      <td style="padding:6px 8px;text-align:right">${r.action
        ? `<b style="color:var(--green)">${_mrpNum(r.suggested_qty)}</b> ${r.unite || ''}`
        : '<span style="color:var(--muted)">—</span>'}</td>
      <td style="padding:6px 8px">${r.action
        ? '<span style="font-size:9px;background:var(--green);color:#fff;border-radius:8px;padding:1px 7px">ACHAT</span>'
        : '<span style="font-size:9px;color:var(--muted)">OK</span>'}</td>
    </tr>`).join('') || '<tr><td colspan="9" style="padding:20px;text-align:center;color:var(--muted)">Aucun besoin. 🎉</td></tr>';
    host.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;flex-wrap:wrap;gap:8px">
        <div style="font-size:12px;color:var(--muted)">${d.nb_suggestions} suggestion(s) d'achat sur ${d.total_materials} matériau(x) · net = stock + entrant − réservé</div>
        <label style="font-size:12px;display:flex;gap:6px;align-items:center;cursor:pointer">
          <input type="checkbox" ${_mrpIncludeOk ? 'checked' : ''} onchange="_mrpIncludeOk=this.checked;loadMrp()"> Afficher tout (y compris OK)
        </label>
      </div>
      <div class="sec" style="padding:0;overflow:hidden">
        <table style="width:100%;border-collapse:collapse;font-size:12px">
          <thead style="color:var(--muted);background:var(--bg3)"><tr>
            <th style="text-align:left;padding:8px">CODE</th><th style="text-align:left;padding:8px">MATÉRIAU</th>
            <th style="text-align:right;padding:8px">STOCK</th><th style="text-align:right;padding:8px">RÉSERVÉ</th>
            <th style="text-align:right;padding:8px">ENTRANT</th><th style="text-align:right;padding:8px">PT CMD</th>
            <th style="text-align:right;padding:8px">NET</th><th style="text-align:right;padding:8px">À COMMANDER</th>
            <th style="text-align:left;padding:8px">ACTION</th>
          </tr></thead><tbody>${body}</tbody>
        </table>
      </div>
      <div style="font-size:11px;color:var(--muted);margin-top:8px">💡 Suggestions seulement. La conversion en demande d'achat (DA) arrive dans une prochaine étape.</div>`;
  } catch (e) {
    host.innerHTML = `<div style="padding:16px;color:var(--red)">Erreur: ${e.message}</div>`;
  }
}

window.pageLoaders = window.pageLoaders || {};
window.pageLoaders['mrp'] = loadMrp;
