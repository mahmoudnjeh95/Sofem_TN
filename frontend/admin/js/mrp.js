// ── MRP / PLANIFICATION DES BESOINS (worktable) ──────────────────────
// net = stock + entrant − réservé ; si net < point de commande → suggérer un
// achat (arrondi au lot de réappro). Suggestions seulement (conversion en DA
// dans une étape ultérieure).

let _mrpIncludeOk = false;
let _mrpRows = [];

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
    _mrpRows = rows;
    const body = rows.map(r => `<tr style="border-top:1px solid var(--border)">
      <td style="padding:6px 8px;font-family:'IBM Plex Mono',monospace">${escapeHtml(r.code || '')}</td>
      <td style="padding:6px 8px">${escapeHtml(r.nom || '')}</td>
      <td style="padding:6px 8px;text-align:right">${_mrpNum(r.on_hand)}</td>
      <td style="padding:6px 8px;text-align:right;color:var(--muted)">${_mrpNum(r.reserved)}</td>
      <td style="padding:6px 8px;text-align:right;color:var(--accent)">${_mrpNum(r.incoming)}</td>
      <td style="padding:6px 8px;text-align:right">${_mrpNum(r.reorder_point)}</td>
      <td style="padding:6px 8px;text-align:right;font-weight:600">${_mrpNum(r.net, true)}</td>
      <td style="padding:6px 8px;text-align:right">${r.action
        ? `<b style="color:var(--green)">${_mrpNum(r.suggested_qty)}</b> ${escapeHtml(r.unite || '')}`
        : '<span style="color:var(--muted)">—</span>'}</td>
      <td style="padding:6px 8px;white-space:nowrap">${r.action
        ? `<button class="oc-act green" onclick="openMrpDa(${r.id},'${escapeJs((r.nom || ''))}',${r.suggested_qty})" title="Créer une demande d'achat">🛒 DA</button>`
        : '<span style="font-size:9px;color:var(--muted)">OK</span>'}</td>
    </tr>`).join('') || '<tr><td colspan="9" style="padding:20px;text-align:center;color:var(--muted)">Aucun besoin. 🎉</td></tr>';
    host.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;flex-wrap:wrap;gap:8px">
        <div style="font-size:12px;color:var(--muted)">${d.nb_suggestions} suggestion(s) d'achat sur ${d.total_materials} matériau(x) · net = stock + entrant − réservé</div>
        <div style="display:flex;gap:10px;align-items:center">
          ${d.nb_suggestions > 0 ? `<button class="btn" onclick="createAllDa()">🛒 Créer toutes les DA</button>` : ''}
          <label style="font-size:12px;display:flex;gap:6px;align-items:center;cursor:pointer">
            <input type="checkbox" ${_mrpIncludeOk ? 'checked' : ''} onchange="_mrpIncludeOk=this.checked;loadMrp()"> Afficher tout (y compris OK)
          </label>
        </div>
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

// ── Convert suggestion → demande d'achat ───────────────────
function openMrpDa(id, nom, qty) {
  $('mda-mat-id').value = id;
  $('mda-mat').textContent = nom;
  $('mda-qty').value = (+qty || 0).toFixed(3);
  $('mda-notes').value = '';
  pickerReset('mda-four');
  openModal('m-mrp-da');
}

async function confirmMrpDa() {
  const qty = parseFloat($('mda-qty').value) || 0;
  if (qty <= 0) return toast('Quantité invalide', 'err');
  try {
    const r = await api('/api/mrp/create-da', 'POST', {
      materiau_id: +$('mda-mat-id').value,
      quantite: qty,
      fournisseur_id: pickerValue('mda-four'),
      notes: $('mda-notes').value.trim() || null,
    });
    toast(`Demande d'achat ${r.numero} créée ✓`, 'ok');
    closeModal('m-mrp-da');
    loadMrp();
  } catch (e) { toast('Erreur: ' + e.message, 'err'); }
}

async function createAllDa() {
  const rows = (_mrpRows || []).filter(r => r.action === 'PURCHASE');
  if (!rows.length) return toast('Aucune suggestion', 'err');
  if (!confirm(`Créer ${rows.length} demande(s) d'achat pour les besoins MRP ?`)) return;
  try {
    const r = await api('/api/mrp/create-da-bulk', 'POST', {
      lines: rows.map(x => ({ materiau_id: x.id, quantite: x.suggested_qty })),
    });
    toast(`${r.created} demande(s) d'achat créée(s) ✓`, 'ok');
    loadMrp();
  } catch (e) { toast('Erreur: ' + e.message, 'err'); }
}

window.pageLoaders = window.pageLoaders || {};
window.pageLoaders['mrp'] = loadMrp;
