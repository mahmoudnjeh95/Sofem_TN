// ── ENTREPÔTS / EMPLACEMENTS (stock foundation — quant model) ────────
// Manage warehouses + bins and view on-hand stock by location/lot. Additive:
// materiaux.stock_actuel stays the running total; quants give the breakdown.

function _whMoney(v) {
  return (Number(v) || 0).toLocaleString('fr-FR', { minimumFractionDigits: 3, maximumFractionDigits: 3 });
}

async function loadWarehouses() {
  const host = $('wh-body');
  if (!host) return;
  host.innerHTML = '<div class="loading"><div class="spin"></div></div>';
  try {
    const whs = await api('/api/warehouses');
    const cards = await Promise.all((whs || []).map(async w => {
      let bins = [];
      try { bins = await api(`/api/warehouses/${w.id}/bins`); } catch {}
      const binRows = (bins || []).map(b => `
        <tr style="border-top:1px solid var(--border)">
          <td style="padding:5px 8px;font-family:'IBM Plex Mono',monospace">${b.code}</td>
          <td style="padding:5px 8px;color:var(--muted)">${b.zone || '—'}</td>
          <td style="padding:5px 8px">${b.description || ''}</td>
          <td style="padding:5px 8px;text-align:right">${_whMoney(b.qte)}</td>
        </tr>`).join('') || '<tr><td colspan="4" style="padding:8px;color:var(--muted);font-size:11px">Aucun emplacement</td></tr>';
      return `<div class="sec" style="padding:14px;margin-bottom:12px">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:.5rem">
          <div>
            <b style="font-size:14px">${w.nom}</b>
            <span style="font-family:'IBM Plex Mono',monospace;font-size:11px;color:var(--muted);margin-left:8px">${w.code}</span>
            ${w.is_default ? '<span style="font-size:9px;background:var(--green);color:#fff;border-radius:8px;padding:1px 7px;margin-left:6px">défaut</span>' : ''}
          </div>
          <div style="display:flex;gap:8px;align-items:center">
            <span style="font-size:11px;color:var(--muted)">${w.nb_bins} empl. · ${_whMoney(w.qte_totale)} u.</span>
            <button class="oc-act green" onclick="createBin(${w.id})">+ Emplacement</button>
          </div>
        </div>
        <table style="width:100%;border-collapse:collapse;font-size:12px">
          <thead style="color:var(--muted)"><tr>
            <th style="text-align:left;padding:5px 8px">EMPLACEMENT</th>
            <th style="text-align:left;padding:5px 8px">ZONE</th>
            <th style="text-align:left;padding:5px 8px">DESCRIPTION</th>
            <th style="text-align:right;padding:5px 8px">QTÉ</th>
          </tr></thead>
          <tbody>${binRows}</tbody>
        </table>
      </div>`;
    }));
    host.innerHTML = `
      <div style="display:flex;justify-content:flex-end;gap:8px;margin-bottom:10px">
        <button class="btn btn-ghost" onclick="loadStockOverview()">📦 Stock par emplacement</button>
        <button class="btn" onclick="createWarehouse()">+ Nouvel entrepôt</button>
      </div>
      ${cards.join('') || '<div style="padding:20px;color:var(--muted)">Aucun entrepôt.</div>'}
      <div id="wh-overview"></div>`;
  } catch (e) {
    host.innerHTML = `<div style="padding:16px;color:var(--red)">Erreur: ${e.message}</div>`;
  }
}

async function createWarehouse() {
  const code = prompt('Code entrepôt (ex: SFAX-01) :', '');
  if (!code) return;
  const nom = prompt('Nom de l\'entrepôt :', '');
  if (!nom) return;
  try {
    await api('/api/warehouses', 'POST', { code, nom, adresse: prompt('Adresse (optionnel) :', '') || null });
    toast('Entrepôt créé ✓', 'ok');
    loadWarehouses();
  } catch (e) { toast('Erreur: ' + e.message, 'err'); }
}

async function createBin(wid) {
  const code = prompt('Code emplacement (ex: A-01-03) :', '');
  if (!code) return;
  try {
    await api(`/api/warehouses/${wid}/bins`, 'POST', {
      code, zone: prompt('Zone (optionnel) :', '') || null,
      description: prompt('Description (optionnel) :', '') || null,
    });
    toast('Emplacement créé ✓', 'ok');
    loadWarehouses();
  } catch (e) { toast('Erreur: ' + e.message, 'err'); }
}

async function loadStockOverview() {
  const el = $('wh-overview');
  if (!el) return;
  el.innerHTML = '<div class="loading"><div class="spin"></div></div>';
  try {
    const rows = await api('/api/warehouses/stock/overview');
    if (!rows || !rows.length) {
      el.innerHTML = '<div class="sec" style="padding:16px;color:var(--muted)">Aucun stock positionné.</div>';
      return;
    }
    const body = rows.map(r => `<tr style="border-top:1px solid var(--border)">
      <td style="padding:6px 8px;font-family:'IBM Plex Mono',monospace">${r.materiau_code || ''}</td>
      <td style="padding:6px 8px">${r.materiau_nom || ''}</td>
      <td style="padding:6px 8px">${r.warehouse_code}</td>
      <td style="padding:6px 8px">${r.bin_code || '—'}${r.bin_zone ? ` <span style="color:var(--muted)">(${r.bin_zone})</span>` : ''}</td>
      <td style="padding:6px 8px">${r.lot_number || '—'}</td>
      <td style="padding:6px 8px;text-align:right">${_whMoney(r.quantity)} ${r.unite || ''}</td>
    </tr>`).join('');
    el.innerHTML = `<div class="sec" style="padding:14px;margin-top:6px">
      <div style="font-weight:600;margin-bottom:.5rem">📦 Stock par emplacement</div>
      <table style="width:100%;border-collapse:collapse;font-size:12px">
        <thead style="color:var(--muted)"><tr>
          <th style="text-align:left;padding:6px 8px">CODE</th><th style="text-align:left;padding:6px 8px">MATÉRIAU</th>
          <th style="text-align:left;padding:6px 8px">ENTREPÔT</th><th style="text-align:left;padding:6px 8px">EMPL.</th>
          <th style="text-align:left;padding:6px 8px">LOT</th><th style="text-align:right;padding:6px 8px">QTÉ</th>
        </tr></thead><tbody>${body}</tbody></table>
    </div>`;
  } catch (e) { el.innerHTML = `<div style="padding:16px;color:var(--red)">Erreur: ${e.message}</div>`; }
}

window.pageLoaders = window.pageLoaders || {};
window.pageLoaders['warehouses'] = loadWarehouses;
