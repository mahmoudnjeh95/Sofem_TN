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
          <td style="padding:5px 8px;font-family:'IBM Plex Mono',monospace">${escapeHtml(b.code)}</td>
          <td style="padding:5px 8px;color:var(--muted)">${escapeHtml(b.zone || '—')}</td>
          <td style="padding:5px 8px">${escapeHtml(b.description || '')}</td>
          <td style="padding:5px 8px;text-align:right">${_whMoney(b.qte)}</td>
        </tr>`).join('') || '<tr><td colspan="4" style="padding:8px;color:var(--muted);font-size:11px">Aucun emplacement</td></tr>';
      return `<div class="sec" style="padding:14px;margin-bottom:12px">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:.5rem">
          <div>
            <b style="font-size:14px">${escapeHtml(w.nom)}</b>
            <span style="font-family:'IBM Plex Mono',monospace;font-size:11px;color:var(--muted);margin-left:8px">${escapeHtml(w.code)}</span>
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
      <div style="display:flex;justify-content:space-between;gap:8px;margin-bottom:10px;flex-wrap:wrap">
        <div style="display:flex;gap:6px;align-items:center">
          <input id="wh-trace-lot" placeholder="N° de lot…" style="padding:7px;border:1px solid var(--border);border-radius:6px;background:var(--bg);color:var(--text);font-size:12px"
            onkeydown="if(event.key==='Enter')traceLot()">
          <button class="btn btn-ghost" onclick="traceLot()">🔎 Tracer un lot</button>
        </div>
        <div style="display:flex;gap:8px">
          <button class="btn btn-ghost" onclick="loadStockOverview()">📦 Stock par emplacement</button>
          <button class="btn" onclick="createWarehouse()">+ Nouvel entrepôt</button>
        </div>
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
      <td style="padding:6px 8px;font-family:'IBM Plex Mono',monospace">${escapeHtml(r.materiau_code || '')}</td>
      <td style="padding:6px 8px">${escapeHtml(r.materiau_nom || '')}</td>
      <td style="padding:6px 8px">${escapeHtml(r.warehouse_code)}</td>
      <td style="padding:6px 8px">${escapeHtml(r.bin_code || '—')}${r.bin_zone ? ` <span style="color:var(--muted)">(${escapeHtml(r.bin_zone)})</span>` : ''}</td>
      <td style="padding:6px 8px">${escapeHtml(r.lot_number || '—')}</td>
      <td style="padding:6px 8px;text-align:right">${_whMoney(r.quantity)} ${escapeHtml(r.unite || '')}</td>
      <td style="padding:6px 8px;text-align:right"><button class="oc-act" onclick="openQuantTransfer(${r.id},'${escapeJs((r.materiau_nom||''))}',${escapeHtml(+r.quantity||0)},'${escapeJs(r.lot_number||'')}')" title="Transférer / affecter un lot">↔</button></td>
    </tr>`).join('');
    el.innerHTML = `<div class="sec" style="padding:14px;margin-top:6px">
      <div style="font-weight:600;margin-bottom:.5rem">📦 Stock par emplacement</div>
      <table style="width:100%;border-collapse:collapse;font-size:12px">
        <thead style="color:var(--muted)"><tr>
          <th style="text-align:left;padding:6px 8px">CODE</th><th style="text-align:left;padding:6px 8px">MATÉRIAU</th>
          <th style="text-align:left;padding:6px 8px">ENTREPÔT</th><th style="text-align:left;padding:6px 8px">EMPL.</th>
          <th style="text-align:left;padding:6px 8px">LOT</th><th style="text-align:right;padding:6px 8px">QTÉ</th><th></th>
        </tr></thead><tbody>${body}</tbody></table>
    </div>`;
  } catch (e) { el.innerHTML = `<div style="padding:16px;color:var(--red)">Erreur: ${e.message}</div>`; }
}

// ── Transfer / lot assignment ──────────────────────────────
async function openQuantTransfer(quantId, mat, avail, lot) {
  $('qt-quant-id').value = quantId;
  $('qt-mat').textContent = mat;
  $('qt-avail').textContent = _whMoney(avail);
  $('qt-qty').value = '';
  $('qt-lot').value = '';
  $('qt-ref').value = '';
  const whSel = $('qt-wh');
  whSel.innerHTML = '<option>…</option>';
  openModal('m-qtransfer');
  try {
    const whs = await api('/api/warehouses');
    whSel.innerHTML = (whs || []).map(w => `<option value="${w.id}">${escapeHtml(w.code)} — ${escapeHtml(w.nom)}</option>`).join('');
    qtLoadBins();
  } catch (e) { toast('Erreur: ' + e.message, 'err'); }
}

async function qtLoadBins() {
  const wid = $('qt-wh').value;
  const binSel = $('qt-bin');
  binSel.innerHTML = '<option value="">— Aucun emplacement —</option>';
  if (!wid) return;
  try {
    const bins = await api(`/api/warehouses/${wid}/bins`);
    binSel.innerHTML += (bins || []).map(b => `<option value="${b.id}">${escapeHtml(b.code)}${escapeHtml(b.zone ? ' (' + b.zone + ')' : '')}</option>`).join('');
  } catch {}
}

async function confirmQuantTransfer() {
  const qty = parseFloat($('qt-qty').value) || 0;
  if (qty <= 0) return toast('Quantité invalide', 'err');
  try {
    await api('/api/warehouses/quants/transfer', 'POST', {
      quant_id: +$('qt-quant-id').value,
      to_warehouse_id: +$('qt-wh').value,
      to_bin_id: $('qt-bin').value ? +$('qt-bin').value : null,
      to_lot: $('qt-lot').value.trim() || null,
      quantity: qty,
      reference: $('qt-ref').value.trim() || null,
    });
    toast('Transfert effectué ✓', 'ok');
    closeModal('m-qtransfer');
    loadWarehouses();
  } catch (e) { toast('Erreur: ' + e.message, 'err'); }
}

async function traceLot() {
  const lot = ($('wh-trace-lot')?.value || '').trim();
  const el = $('wh-overview');
  if (!lot) return toast('Saisissez un n° de lot', 'err');
  if (!el) return;
  el.innerHTML = '<div class="loading"><div class="spin"></div></div>';
  try {
    const d = await api(`/api/warehouses/lots/trace?lot=${encodeURIComponent(lot)}`);
    const quants = (d.quants || []).map(qr => `<tr style="border-top:1px solid var(--border)">
        <td style="padding:6px 8px">${escapeHtml(qr.materiau_code)} — ${escapeHtml(qr.materiau_nom)}</td>
        <td style="padding:6px 8px">${escapeHtml(qr.warehouse_code)}</td>
        <td style="padding:6px 8px">${escapeHtml(qr.bin_code || '—')}</td>
        <td style="padding:6px 8px;text-align:right">${_whMoney(qr.quantity)}</td>
        <td style="padding:6px 8px">${(qr.expires_at || '').toString().slice(0, 10) || '—'}</td>
      </tr>`).join('') || '<tr><td colspan="5" style="padding:8px;color:var(--muted)">Aucun stock pour ce lot.</td></tr>';
    const moves = (d.moves || []).map(mv => `<tr style="border-top:1px solid var(--border)">
        <td style="padding:6px 8px">${(mv.created_at || '').toString().slice(0, 16).replace('T', ' ')}</td>
        <td style="padding:6px 8px">${mv.type}</td>
        <td style="padding:6px 8px">${escapeHtml(mv.materiau_code)}</td>
        <td style="padding:6px 8px">${escapeHtml(mv.from_wh || '—')}/${escapeHtml(mv.from_bin || '—')}${mv.from_lot ? ' ['+escapeHtml(mv.from_lot)+']' : ''}</td>
        <td style="padding:6px 8px">→ ${escapeHtml(mv.to_wh || '—')}/${escapeHtml(mv.to_bin || '—')}${mv.to_lot ? ' ['+escapeHtml(mv.to_lot)+']' : ''}</td>
        <td style="padding:6px 8px;text-align:right">${_whMoney(mv.quantity)}</td>
        <td style="padding:6px 8px;color:var(--muted)">${escapeHtml(mv.user_nom || '')}</td>
      </tr>`).join('') || '<tr><td colspan="7" style="padding:8px;color:var(--muted)">Aucun mouvement.</td></tr>';
    el.innerHTML = `<div class="sec" style="padding:14px;margin-top:6px">
      <div style="font-weight:600;margin-bottom:.5rem">🔎 Lot <span style="font-family:'IBM Plex Mono',monospace">${lot}</span> — total en stock : ${_whMoney(d.total_on_hand)}</div>
      <div style="font-size:11px;color:var(--muted);margin:.4rem 0">Localisation actuelle</div>
      <table style="width:100%;border-collapse:collapse;font-size:12px"><thead style="color:var(--muted)"><tr>
        <th style="text-align:left;padding:6px 8px">MATÉRIAU</th><th style="text-align:left;padding:6px 8px">ENTREPÔT</th>
        <th style="text-align:left;padding:6px 8px">EMPL.</th><th style="text-align:right;padding:6px 8px">QTÉ</th>
        <th style="text-align:left;padding:6px 8px">PÉREMPTION</th></tr></thead><tbody>${quants}</tbody></table>
      <div style="font-size:11px;color:var(--muted);margin:.8rem 0 .4rem">Historique des mouvements</div>
      <table style="width:100%;border-collapse:collapse;font-size:12px"><thead style="color:var(--muted)"><tr>
        <th style="text-align:left;padding:6px 8px">DATE</th><th style="text-align:left;padding:6px 8px">TYPE</th>
        <th style="text-align:left;padding:6px 8px">MATÉRIAU</th><th style="text-align:left;padding:6px 8px">DE</th>
        <th style="text-align:left;padding:6px 8px">VERS</th><th style="text-align:right;padding:6px 8px">QTÉ</th>
        <th style="text-align:left;padding:6px 8px">PAR</th></tr></thead><tbody>${moves}</tbody></table>
    </div>`;
  } catch (e) { el.innerHTML = `<div style="padding:16px;color:var(--red)">Erreur: ${e.message}</div>`; }
}

window.pageLoaders = window.pageLoaders || {};
window.pageLoaders['warehouses'] = loadWarehouses;
