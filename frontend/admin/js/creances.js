// ── CRÉANCES CLIENTS (Accounts Receivable) ───────────────────────
// Per-client outstanding balance with an aging breakdown by due date,
// computed from the factures register (payments already reduce the balance).

function _crMoney(v) {
  return (Number(v) || 0).toLocaleString('fr-FR', { minimumFractionDigits: 3, maximumFractionDigits: 3 });
}

async function loadCreances() {
  try {
    const data = await api('/api/creances/summary');
    renderCreancesStats(data.totals || {});
    renderCreancesTable(data.clients || [], data.totals || {});
  } catch (e) {
    toast('Erreur créances: ' + e.message, 'err');
  }
  const detail = $('cr-detail');
  if (detail) detail.innerHTML = '';
}

function renderCreancesStats(t) {
  const el = $('cr-stats');
  if (!el) return;
  const retard = (Number(t.j_1_30) || 0) + (Number(t.j_31_60) || 0) + (Number(t.j_61_90) || 0) + (Number(t.j_90_plus) || 0);
  const card = (label, val, color) => `
    <div class="sec" style="padding:12px">
      <div style="font-size:9px;font-family:'IBM Plex Mono',monospace;color:var(--muted);letter-spacing:.5px">${label}</div>
      <div style="font-size:20px;font-weight:700;color:${color || 'var(--text)'};margin-top:4px">${val}</div>
    </div>`;
  el.innerHTML =
    card('TOTAL CRÉANCES', _crMoney(t.total_du) + ' TND', 'var(--red)') +
    card('NON ÉCHU', _crMoney(t.non_echu) + ' TND', 'var(--green)') +
    card('EN RETARD', _crMoney(retard) + ' TND', '#F59E0B') +
    card('CLIENTS DÉBITEURS', `${t.nb_clients || 0}`, 'var(--blue)');
}

function renderCreancesTable(clients, totals) {
  const el = $('cr-table');
  if (!el) return;
  if (!clients.length) {
    el.innerHTML = '<div style="padding:24px;text-align:center;color:var(--muted);font-size:12px">Aucune créance en cours. 🎉</div>';
    return;
  }
  const head = `
    <tr style="border-bottom:1px solid var(--border);text-align:right;color:var(--muted);font-size:9px">
      <th style="padding:8px;text-align:left">CLIENT</th>
      <th style="padding:8px;text-align:center">NB</th>
      <th style="padding:8px">FACTURÉ</th>
      <th style="padding:8px">PAYÉ</th>
      <th style="padding:8px">DÛ</th>
      <th style="padding:8px">NON ÉCHU</th>
      <th style="padding:8px">1-30 J</th>
      <th style="padding:8px">31-60 J</th>
      <th style="padding:8px">61-90 J</th>
      <th style="padding:8px;color:var(--red)">90+ J</th>
      <th style="padding:8px"></th>
    </tr>`;
  const cell = (v, color) => `<td style="padding:8px;text-align:right;${color ? 'color:' + color : ''}">${_crMoney(v)}</td>`;
  const body = clients.map(c => `
    <tr style="border-bottom:1px solid var(--border)">
      <td style="padding:8px;font-weight:600">${c.client_nom || '—'}</td>
      <td style="padding:8px;text-align:center;color:var(--muted)">${c.nb_factures || 0}</td>
      ${cell(c.total_facture)}
      ${cell(c.total_paye, 'var(--green)')}
      ${cell(c.total_du, 'var(--red)')}
      ${cell(c.non_echu)}
      ${cell(c.j_1_30)}
      ${cell(c.j_31_60)}
      ${cell(c.j_61_90)}
      ${cell(c.j_90_plus, 'var(--red)')}
      <td style="padding:8px;text-align:right;white-space:nowrap">
        <button class="btn btn-ghost" style="padding:3px 7px;font-size:10px;color:var(--green)" onclick="openEncaisser(${c.client_id},'${(c.client_nom||'').replace(/'/g,"\\'")}')" title="Encaisser un paiement">💶 Encaisser</button>
        <button class="btn btn-ghost" style="padding:3px 7px;font-size:10px" onclick="showCreanceDetail(${c.client_id})">Détail</button>
      </td>
    </tr>`).join('');
  const foot = `
    <tr style="border-top:2px solid var(--border);font-weight:700">
      <td style="padding:8px">TOTAL</td>
      <td></td>
      ${cell(totals.total_facture)}
      ${cell(totals.total_paye, 'var(--green)')}
      ${cell(totals.total_du, 'var(--red)')}
      ${cell(totals.non_echu)}
      ${cell(totals.j_1_30)}
      ${cell(totals.j_31_60)}
      ${cell(totals.j_61_90)}
      ${cell(totals.j_90_plus, 'var(--red)')}
      <td></td>
    </tr>`;
  el.innerHTML = `<table style="width:100%;border-collapse:collapse;font-size:11px">
    <thead>${head}</thead><tbody>${body}${foot}</tbody></table>`;
}

async function showCreanceDetail(clientId) {
  const panel = $('cr-detail');
  if (!panel) return;
  panel.innerHTML = '<div style="padding:16px;color:var(--muted)">Chargement…</div>';
  try {
    const d = await api(`/api/creances/client/${clientId}`);
    const today = new Date().toISOString().slice(0, 10);
    const factures = (d.factures || []).map(f => {
      const retard = Number(f.jours_retard) || 0;
      return `<tr style="border-bottom:1px solid var(--border)">
        <td style="padding:6px;font-family:'IBM Plex Mono',monospace">${f.numero}</td>
        <td style="padding:6px;font-family:'IBM Plex Mono',monospace;font-size:10px;color:var(--blue)">${f.commande_numero || f.of_numero || '—'}</td>
        <td style="padding:6px">${(f.date_facture || '').slice(0, 10)}</td>
        <td style="padding:6px;color:${retard > 0 ? 'var(--red)' : 'inherit'}">${(f.date_echeance || '—').slice(0, 10)}${retard > 0 ? ` (${retard}j)` : ''}</td>
        <td style="padding:6px;text-align:right">${_crMoney(f.montant_ttc)}</td>
        <td style="padding:6px;text-align:right;color:var(--green)">${_crMoney(f.montant_paye)}</td>
        <td style="padding:6px;text-align:right;color:var(--red);font-weight:600">${_crMoney(f.reste)}</td>
      </tr>`;
    }).join('');
    const paiements = (d.paiements || []).map(p => `
      <tr style="border-bottom:1px solid var(--border)">
        <td style="padding:6px">${p.type === 'CHEQUE' ? '🏦 Chèque' : p.type === 'ESPECES' ? '💵 Espèces' : '📜 Lettre'}</td>
        <td style="padding:6px;font-family:'IBM Plex Mono',monospace">${p.numero}</td>
        <td style="padding:6px">${(p.date_recu || '').slice(0, 10)}</td>
        <td style="padding:6px;text-align:right">${_crMoney(p.montant)}</td>
        <td style="padding:6px">${p.statut || '—'}</td>
        <td style="padding:6px;text-align:center">${p.facture_id ? '🔗' : '—'}</td>
      </tr>`).join('');
    panel.innerHTML = `
      <div class="sec mt">
        <div class="sec-h"><div class="sec-title">DÉTAIL — <span class="ac">${d.client?.nom || 'Client'}</span></div></div>
        <div style="font-size:10px;color:var(--muted);margin:8px 0 4px">FACTURES OUVERTES</div>
        <table style="width:100%;border-collapse:collapse;font-size:11px">
          <thead><tr style="color:var(--muted);font-size:9px;text-align:right">
            <th style="padding:6px;text-align:left">N°</th><th style="padding:6px;text-align:left">COMMANDE</th><th style="padding:6px;text-align:left">DATE</th>
            <th style="padding:6px;text-align:left">ÉCHÉANCE</th><th style="padding:6px">TTC</th>
            <th style="padding:6px">PAYÉ</th><th style="padding:6px">RESTE</th>
          </tr></thead>
          <tbody>${factures || '<tr><td colspan="7" style="padding:10px;color:var(--muted)">Aucune facture ouverte</td></tr>'}</tbody>
        </table>
        <div style="font-size:10px;color:var(--muted);margin:14px 0 4px">PAIEMENTS REÇUS (chèques / lettres)</div>
        <table style="width:100%;border-collapse:collapse;font-size:11px">
          <thead><tr style="color:var(--muted);font-size:9px;text-align:left">
            <th style="padding:6px">TYPE</th><th style="padding:6px">N°</th><th style="padding:6px">DATE</th>
            <th style="padding:6px;text-align:right">MONTANT</th><th style="padding:6px">STATUT</th><th style="padding:6px;text-align:center">LIÉ</th>
          </tr></thead>
          <tbody>${paiements || '<tr><td colspan="6" style="padding:10px;color:var(--muted)">Aucun paiement</td></tr>'}</tbody>
        </table>
      </div>`;
  } catch (e) {
    panel.innerHTML = `<div style="padding:16px;color:var(--red)">Erreur: ${e.message}</div>`;
  }
}

// ── ENCAISSEMENT UNIFIÉ + LETTRAGE ─────────────────────────
let _encInvoices = [];

async function openEncaisser(clientId, clientNom, presetFactureId) {
  $('enc-client-id').value = clientId;
  $('enc-client-nom').textContent = clientNom || '—';
  $('enc-methode').value = 'VIREMENT';
  $('enc-montant').value = '';
  $('enc-date').value = new Date().toISOString().slice(0, 10);
  $('enc-banque').value = '';
  $('enc-reference').value = '';
  $('enc-notes').value = '';
  onEncMethodeChange();
  $('enc-invoices').innerHTML = '<div style="padding:14px;text-align:center;color:var(--muted);font-size:11px">Chargement…</div>';
  openModal('m-encaisser');
  try {
    const rows = await api(`/api/encaissements/open-invoices?client_id=${clientId}`);
    _encInvoices = Array.isArray(rows) ? rows : [];
  } catch (e) { _encInvoices = []; }
  renderEncInvoices(presetFactureId);
  // Preselect a single invoice (e.g. opened from Factures): default montant to its remaining
  if (presetFactureId) {
    const f = _encInvoices.find(x => x.id === presetFactureId);
    if (f) $('enc-montant').value = (+f.reste || 0).toFixed(3);
  }
  encRefreshAvance();
}

function renderEncInvoices(presetFactureId) {
  const el = $('enc-invoices');
  if (!el) return;
  if (!_encInvoices.length) {
    el.innerHTML = '<div style="padding:14px;text-align:center;color:var(--muted);font-size:11px">Aucune facture ouverte pour ce client.</div>';
    return;
  }
  el.innerHTML = _encInvoices.map(f => {
    const reste = +f.reste || 0;
    const preset = presetFactureId && f.id === presetFactureId ? reste.toFixed(3) : '';
    return `<div style="display:flex;align-items:center;gap:8px;padding:7px 10px;border-bottom:1px solid var(--border)">
      <div style="flex:1;min-width:0">
        <div style="font-family:'IBM Plex Mono',monospace;font-size:11px;font-weight:600">${f.numero}</div>
        <div style="font-size:9px;color:var(--muted)">Éch: ${(f.date_echeance||'—').slice(0,10)} · Reste ${_crMoney(reste)} TND</div>
      </div>
      <input type="number" class="enc-alloc" data-fid="${f.id}" data-reste="${reste}" min="0" step="0.001" value="${preset}"
        oninput="encRefreshAvance()" placeholder="0.000"
        style="width:120px;padding:5px;border:1px solid var(--border);border-radius:5px;background:var(--bg);color:var(--text);font-size:11px;text-align:right">
    </div>`;
  }).join('');
}

function onEncMethodeChange() {
  const m = $('enc-methode').value;
  const bw = $('enc-banque-wrap');
  if (bw) bw.style.display = (m === 'ESPECES') ? 'none' : '';
}

function encAutoAffecter() {
  let remaining = parseFloat($('enc-montant').value) || 0;
  document.querySelectorAll('.enc-alloc').forEach(inp => {
    const reste = +inp.dataset.reste || 0;
    const give = Math.min(remaining, reste);
    inp.value = give > 0 ? give.toFixed(3) : '';
    remaining = Math.max(0, remaining - give);
  });
  encRefreshAvance();
}

function encRefreshAvance() {
  const montant = parseFloat($('enc-montant').value) || 0;
  let allocated = 0;
  document.querySelectorAll('.enc-alloc').forEach(inp => { allocated += parseFloat(inp.value) || 0; });
  $('enc-affecte').textContent = allocated.toFixed(3);
  const avance = Math.max(0, montant - allocated);
  const avEl = $('enc-avance');
  avEl.textContent = avance.toFixed(3);
  avEl.style.color = (allocated > montant + 0.001) ? 'var(--red)' : 'var(--accent)';
}

async function confirmEncaisser() {
  const clientId = $('enc-client-id').value;
  const montant = parseFloat($('enc-montant').value);
  if (!(montant > 0)) { toast('Montant invalide', 'err'); return; }
  if (!$('enc-date').value) { toast('Date requise', 'err'); return; }
  const affectations = [];
  let allocated = 0;
  document.querySelectorAll('.enc-alloc').forEach(inp => {
    const m = parseFloat(inp.value) || 0;
    if (m > 0) { affectations.push({ facture_id: +inp.dataset.fid, montant_affecte: m }); allocated += m; }
  });
  if (allocated > montant + 0.001) { toast('Le total affecté dépasse le montant reçu', 'err'); return; }
  try {
    const res = await api('/api/encaissements', 'POST', {
      client_id: clientId ? +clientId : null,
      methode: $('enc-methode').value,
      montant,
      date_paiement: $('enc-date').value,
      banque: $('enc-banque').value || null,
      reference: $('enc-reference').value || null,
      notes: $('enc-notes').value || null,
      affectations,
    });
    const av = +res.montant_avance || 0;
    toast(`Encaissement ${res.numero} enregistré ✓${av > 0.001 ? ` · avance ${av.toFixed(3)} TND` : ''}`);
    closeModal('m-encaisser');
    if (window.pageLoaders?.['creances']) loadCreances();
    if (typeof loadFactures === 'function' && document.getElementById('page-factures')?.classList.contains('active')) loadFactures();
  } catch (e) { toast('Erreur: ' + e.message, 'err'); }
}

window.pageLoaders = window.pageLoaders || {};
window.pageLoaders['creances'] = loadCreances;
