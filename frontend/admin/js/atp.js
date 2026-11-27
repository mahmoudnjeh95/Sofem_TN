// ── ATP / DISPONIBILITÉ (available-to-promise) ───────────────────────
// on_hand − reserved (active OF demand) [+ incoming open POs] = available / projected.

let _atpConstrained = false;

function _atpNum(v, color) {
  const n = Number(v) || 0;
  const s = n.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return color && n < 0 ? `<span style="color:var(--red);font-weight:600">${s}</span>` : s;
}

async function loadAtp() {
  const host = $('atp-body');
  if (!host) return;
  host.innerHTML = '<div class="loading"><div class="spin"></div></div>';
  try {
    const rows = await api(`/api/atp/overview${_atpConstrained ? '?only_constrained=true' : ''}`);
    const body = (rows || []).map(r => {
      const belowMin = (r.stock_minimum || 0) > 0 && r.on_hand < r.stock_minimum;
      return `<tr style="border-top:1px solid var(--border)">
        <td style="padding:6px 8px;font-family:'IBM Plex Mono',monospace">${escapeHtml(r.code || '')}</td>
        <td style="padding:6px 8px">${escapeHtml(r.nom || '')}${belowMin ? ' <span title="Sous le minimum" style="color:#F59E0B">⚠</span>' : ''}</td>
        <td style="padding:6px 8px;text-align:right">${_atpNum(r.on_hand)}</td>
        <td style="padding:6px 8px;text-align:right;color:var(--muted)">${_atpNum(r.reserved)}</td>
        <td style="padding:6px 8px;text-align:right;color:var(--accent)">${_atpNum(r.incoming)}</td>
        <td style="padding:6px 8px;text-align:right;font-weight:600">${_atpNum(r.available, true)}</td>
        <td style="padding:6px 8px;text-align:right">${_atpNum(r.projected, true)} ${escapeHtml(r.unite || '')}</td>
      </tr>`;
    }).join('') || '<tr><td colspan="7" style="padding:18px;text-align:center;color:var(--muted)">Aucun matériau.</td></tr>';
    host.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px">
        <label style="font-size:12px;display:flex;gap:6px;align-items:center;cursor:pointer">
          <input type="checkbox" ${_atpConstrained ? 'checked' : ''} onchange="_atpConstrained=this.checked;loadAtp()"> Afficher seulement les ruptures
        </label>
        <div style="font-size:11px;color:var(--muted)">Disponible = stock − réservé · Projeté = + commandes fournisseur en cours</div>
      </div>
      <div class="sec" style="padding:0;overflow:hidden">
        <table style="width:100%;border-collapse:collapse;font-size:12px">
          <thead style="color:var(--muted);background:var(--bg3)"><tr>
            <th style="text-align:left;padding:8px">CODE</th><th style="text-align:left;padding:8px">MATÉRIAU</th>
            <th style="text-align:right;padding:8px">STOCK</th><th style="text-align:right;padding:8px">RÉSERVÉ</th>
            <th style="text-align:right;padding:8px">ENTRANT</th><th style="text-align:right;padding:8px">DISPONIBLE</th>
            <th style="text-align:right;padding:8px">PROJETÉ</th>
          </tr></thead><tbody>${body}</tbody>
        </table>
      </div>`;
  } catch (e) {
    host.innerHTML = `<div style="padding:16px;color:var(--red)">Erreur: ${e.message}</div>`;
  }
}

window.pageLoaders = window.pageLoaders || {};
window.pageLoaders['atp'] = loadAtp;
