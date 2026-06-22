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
      <td style="padding:8px;font-weight:600">${c.client_nom || '—'}${(c.niveau_relance > 0) ? `<div style="margin-top:3px">${_relanceBadge(c.niveau_relance)}${c.derniere_relance_date ? `<span style="font-size:8px;color:var(--muted);margin-left:5px">dernière: ${c.derniere_relance_date} (N${c.derniere_relance_niveau})</span>` : ''}</div>` : ''}</td>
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
        <button class="btn btn-ghost" style="padding:3px 7px;font-size:10px;color:var(--green)" onclick="openEncaisser(${c.client_id},'${(c.client_nom||'').replace(/'/g,"\\'")}')" title="Encaisser un paiement">💶</button>
        ${(c.niveau_relance > 0) ? `<button class="btn btn-ghost" style="padding:3px 7px;font-size:10px;color:var(--accent)" onclick="openRelance(${c.client_id},'${(c.client_nom||'').replace(/'/g,"\\'")}',${c.niveau_relance})" title="Relancer">📨</button>` : ''}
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
    let avances = [];
    try { avances = await api(`/api/encaissements?client_id=${clientId}&avances_only=true`); } catch (e) { avances = []; }
    avances = Array.isArray(avances) ? avances : [];
    const clientNomEsc = (d.client?.nom || '').replace(/'/g, "\\'");
    const avancesHtml = avances.length ? `
      <div style="font-size:10px;color:var(--accent);margin:14px 0 4px">💰 AVANCES DISPONIBLES (sur compte)</div>
      <table style="width:100%;border-collapse:collapse;font-size:11px">
        <thead><tr style="color:var(--muted);font-size:9px;text-align:left">
          <th style="padding:6px">N°</th><th style="padding:6px">DATE</th><th style="padding:6px">MÉTHODE</th>
          <th style="padding:6px;text-align:right">DISPONIBLE</th><th style="padding:6px"></th>
        </tr></thead>
        <tbody>${avances.map(a => `<tr style="border-bottom:1px solid var(--border)">
          <td style="padding:6px;font-family:'IBM Plex Mono',monospace">${a.numero}</td>
          <td style="padding:6px">${(a.date_paiement||'').slice(0,10)}</td>
          <td style="padding:6px">${_payLabel(a.methode)}</td>
          <td style="padding:6px;text-align:right;color:var(--accent);font-weight:600">${_crMoney(a.montant_avance)} TND</td>
          <td style="padding:6px;text-align:right"><button class="btn btn-ghost" style="font-size:10px;padding:3px 8px;color:var(--green)" onclick="openAffecterAvance(${a.id},${clientId},'${clientNomEsc}',${(+a.montant_avance||0).toFixed(3)})">Affecter</button></td>
        </tr>`).join('')}</tbody>
      </table>` : '';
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
        <td style="padding:6px">${_payLabel(p.type)}</td>
        <td style="padding:6px;font-family:'IBM Plex Mono',monospace">${p.numero}</td>
        <td style="padding:6px">${(p.date_paiement || '').slice(0, 10)}</td>
        <td style="padding:6px;text-align:right">${_crMoney(p.montant)}</td>
        <td style="padding:6px">${p.statut || '—'}</td>
      </tr>`).join('');
    const relances = (d.relances || []).map(r => `
      <tr style="border-bottom:1px solid var(--border)">
        <td style="padding:6px">${(r.date_relance || '').slice(0, 10)}</td>
        <td style="padding:6px">${_relanceBadge(r.niveau)}</td>
        <td style="padding:6px">${r.canal || '—'}</td>
        <td style="padding:6px;color:var(--muted)">${r.facture_numero || '—'}</td>
        <td style="padding:6px;color:var(--muted)">${r.notes || ''}</td>
      </tr>`).join('');
    panel.innerHTML = `
      <div class="sec mt">
        <div class="sec-h" style="display:flex;justify-content:space-between;align-items:center">
          <div class="sec-title">DÉTAIL — <span class="ac">${d.client?.nom || 'Client'}</span></div>
          <div>
            <button class="btn btn-ghost" style="font-size:10px;padding:4px 9px;color:var(--green)" onclick="openEncaisser(${clientId},'${(d.client?.nom||'').replace(/'/g,"\\'")}')">💶 Encaisser</button>
            <button class="btn btn-ghost" style="font-size:10px;padding:4px 9px;color:var(--accent)" onclick="openRelance(${clientId},'${(d.client?.nom||'').replace(/'/g,"\\'")}')">📨 Relancer</button>
          </div>
        </div>
        <div style="font-size:10px;color:var(--muted);margin:8px 0 4px">FACTURES OUVERTES</div>
        <table style="width:100%;border-collapse:collapse;font-size:11px">
          <thead><tr style="color:var(--muted);font-size:9px;text-align:right">
            <th style="padding:6px;text-align:left">N°</th><th style="padding:6px;text-align:left">COMMANDE</th><th style="padding:6px;text-align:left">DATE</th>
            <th style="padding:6px;text-align:left">ÉCHÉANCE</th><th style="padding:6px">TTC</th>
            <th style="padding:6px">PAYÉ</th><th style="padding:6px">RESTE</th>
          </tr></thead>
          <tbody>${factures || '<tr><td colspan="7" style="padding:10px;color:var(--muted)">Aucune facture ouverte</td></tr>'}</tbody>
        </table>
        <div style="font-size:10px;color:var(--muted);margin:14px 0 4px">PAIEMENTS REÇUS</div>
        <table style="width:100%;border-collapse:collapse;font-size:11px">
          <thead><tr style="color:var(--muted);font-size:9px;text-align:left">
            <th style="padding:6px">TYPE</th><th style="padding:6px">N°</th><th style="padding:6px">DATE</th>
            <th style="padding:6px;text-align:right">MONTANT</th><th style="padding:6px">STATUT</th>
          </tr></thead>
          <tbody>${paiements || '<tr><td colspan="5" style="padding:10px;color:var(--muted)">Aucun paiement</td></tr>'}</tbody>
        </table>
        ${avancesHtml}
        ${(d.relances && d.relances.length) ? `<div style="font-size:10px;color:var(--muted);margin:14px 0 4px">HISTORIQUE DES RELANCES</div>
        <table style="width:100%;border-collapse:collapse;font-size:11px">
          <thead><tr style="color:var(--muted);font-size:9px;text-align:left">
            <th style="padding:6px">DATE</th><th style="padding:6px">NIVEAU</th><th style="padding:6px">CANAL</th>
            <th style="padding:6px">FACTURE</th><th style="padding:6px">NOTES</th>
          </tr></thead>
          <tbody>${relances}</tbody>
        </table>` : ''}
      </div>`;
  } catch (e) {
    panel.innerHTML = `<div style="padding:16px;color:var(--red)">Erreur: ${e.message}</div>`;
  }
}

// ── ENCAISSEMENT UNIFIÉ + LETTRAGE ─────────────────────────
let _encInvoices = [];
let _encMode = 'new';      // 'new' = create payment, 'avance' = allocate an existing avance
let _encAvanceId = null;   // encaissement id when in 'avance' mode

async function openEncaisser(clientId, clientNom, presetFactureId) {
  _encMode = 'new'; _encAvanceId = null;
  $('enc-client-id').value = clientId;
  $('enc-client-nom').textContent = clientNom || '—';
  $('enc-methode').value = 'VIREMENT';
  $('enc-methode').disabled = false;
  $('enc-montant').value = '';
  $('enc-montant').readOnly = false;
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

function encToutEnAvance() {
  document.querySelectorAll('.enc-alloc').forEach(inp => { inp.value = ''; });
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
  const note = $('enc-avance-note');
  if (note) note.style.display = (avance > 0.001) ? '' : 'none';
}

// Allocate an existing avance (customer credit) to open invoices
async function openAffecterAvance(encId, clientId, clientNom, remaining) {
  _encMode = 'avance'; _encAvanceId = encId;
  $('enc-client-id').value = clientId;
  $('enc-client-nom').textContent = (clientNom || '—') + ' — affectation d\'une avance';
  $('enc-methode').value = 'VIREMENT';
  $('enc-methode').disabled = true;
  $('enc-montant').value = (+remaining || 0).toFixed(3);
  $('enc-montant').readOnly = true;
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
  renderEncInvoices();
  encRefreshAvance();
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
  if (allocated > montant + 0.001) { toast('Le total affecté dépasse le montant', 'err'); return; }
  try {
    if (_encMode === 'avance') {
      if (!affectations.length) { toast('Sélectionnez au moins une facture', 'err'); return; }
      await api(`/api/encaissements/${_encAvanceId}/affecter`, 'POST', { affectations });
      toast('Avance affectée ✓');
    } else {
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
    }
    closeModal('m-encaisser');
    if (window.pageLoaders?.['creances']) loadCreances();
    if (typeof loadFactures === 'function' && document.getElementById('page-factures')?.classList.contains('active')) loadFactures();
  } catch (e) { toast('Erreur: ' + e.message, 'err'); }
}

// ── DUNNING / RELANCES ─────────────────────────────────────
const _RELANCE = {
  0: { l: 'À jour',          c: 'var(--muted)' },
  1: { l: 'Rappel',          c: '#3B82F6' },
  2: { l: 'Relance',         c: '#F59E0B' },
  3: { l: 'Mise en demeure', c: '#EF4444' },
  4: { l: 'Contentieux',     c: 'var(--red)' },
};
function _relanceBadge(n) {
  const r = _RELANCE[n] || _RELANCE[0];
  return `<span style="font-size:9px;background:${r.c}22;color:${r.c};padding:2px 7px;border-radius:10px;font-weight:600;white-space:nowrap">N${n || 0} · ${r.l}</span>`;
}
function _payLabel(t) {
  const m = { CHEQUE: '🏦 Chèque', VIREMENT: '🏦 Virement', ESPECES: '💵 Espèces', TRAITE: '📜 Traite', LETTRE: '📜 Lettre' };
  return m[t] || t || '—';
}

function openRelance(clientId, clientNom, niveau) {
  $('rel-client-id').value = clientId;
  $('rel-client-nom').textContent = clientNom || '—';
  $('rel-niveau').value = String(niveau && niveau > 0 ? niveau : 1);
  $('rel-canal').value = 'EMAIL';
  $('rel-notes').value = '';
  openModal('m-relance');
}
async function confirmRelance() {
  const clientId = $('rel-client-id').value;
  try {
    await api('/api/creances/relance', 'POST', {
      client_id: +clientId,
      niveau: +$('rel-niveau').value,
      canal: $('rel-canal').value,
      notes: $('rel-notes').value || null,
    });
    toast('Relance enregistrée ✓');
    closeModal('m-relance');
    loadCreances();
  } catch (e) { toast('Erreur: ' + e.message, 'err'); }
}

// ── RAPPROCHEMENT BANCAIRE ─────────────────────────────────
let _rapOnlyUnreconciled = false;

function toggleRapprochement() {
  const panel = $('cr-encaissements');
  if (!panel) return;
  if (panel.style.display === 'none') { panel.style.display = ''; loadEncaissements(); }
  else { panel.style.display = 'none'; }
}

const _ENC_METHODE = { VIREMENT: '🏦 Virement', CHEQUE: '🏦 Chèque', ESPECES: '💵 Espèces', TRAITE: '📜 Traite' };

async function loadEncaissements() {
  const panel = $('cr-encaissements');
  if (!panel) return;
  panel.innerHTML = '<div class="sec mt"><div style="padding:16px;color:var(--muted);font-size:11px">Chargement…</div></div>';
  let rows = [];
  try {
    const url = _rapOnlyUnreconciled ? '/api/encaissements?rapproche=false' : '/api/encaissements';
    rows = await api(url);
    rows = Array.isArray(rows) ? rows : [];
  } catch (e) { panel.innerHTML = `<div class="sec mt"><div style="padding:16px;color:var(--red)">Erreur: ${e.message}</div></div>`; return; }
  const body = rows.map(e => {
    const av = +e.montant_avance || 0;
    return `<tr style="border-bottom:1px solid var(--border)">
      <td style="padding:7px 8px;font-family:'IBM Plex Mono',monospace;font-weight:600">${e.numero}</td>
      <td style="padding:7px 8px">${(e.date_paiement || '').slice(0, 10)}</td>
      <td style="padding:7px 8px">${_ENC_METHODE[e.methode] || e.methode}</td>
      <td style="padding:7px 8px">${e.client_nom || '—'}</td>
      <td style="padding:7px 8px;color:var(--muted)">${e.reference || e.banque || '—'}</td>
      <td style="padding:7px 8px;text-align:right;font-weight:600">${_crMoney(e.montant)}</td>
      <td style="padding:7px 8px;text-align:right;color:${av > 0.001 ? 'var(--accent)' : 'var(--muted)'}">${_crMoney(av)}</td>
      <td style="padding:7px 8px;text-align:center">
        <button class="btn btn-ghost" style="padding:3px 8px;font-size:10px;color:${e.rapproche ? 'var(--green)' : 'var(--muted)'}"
          onclick="toggleRapproche(${e.id}, ${e.rapproche ? 'true' : 'false'})" title="${e.rapproche ? 'Rapproché' : 'Marquer rapproché'}">
          ${e.rapproche ? '✓ Rapproché' : '○ À rapprocher'}</button>
      </td>
    </tr>`;
  }).join('');
  panel.innerHTML = `<div class="sec mt">
    <div class="sec-h" style="display:flex;justify-content:space-between;align-items:center">
      <div class="sec-title">RAPPROCHEMENT <span class="ac">BANCAIRE</span></div>
      <label style="font-size:10px;color:var(--muted);display:flex;align-items:center;gap:6px;cursor:pointer">
        <input type="checkbox" ${_rapOnlyUnreconciled ? 'checked' : ''} onchange="_rapOnlyUnreconciled=this.checked;loadEncaissements()"> Non rapprochés seulement
      </label>
    </div>
    <table style="width:100%;border-collapse:collapse;font-size:11px;margin-top:8px">
      <thead><tr style="color:var(--muted);font-size:9px;text-align:left;border-bottom:1px solid var(--border)">
        <th style="padding:7px 8px">N°</th><th style="padding:7px 8px">DATE</th><th style="padding:7px 8px">MÉTHODE</th>
        <th style="padding:7px 8px">CLIENT</th><th style="padding:7px 8px">RÉFÉRENCE</th>
        <th style="padding:7px 8px;text-align:right">MONTANT</th><th style="padding:7px 8px;text-align:right">AVANCE</th>
        <th style="padding:7px 8px;text-align:center">RAPPROCHÉ</th>
      </tr></thead>
      <tbody>${body || '<tr><td colspan="8" style="padding:14px;text-align:center;color:var(--muted)">Aucun encaissement</td></tr>'}</tbody>
    </table>
  </div>`;
}

async function toggleRapproche(id, current) {
  try {
    await api(`/api/encaissements/${id}/rapprocher`, 'PUT', { rapproche: !current });
    loadEncaissements();
  } catch (e) { toast('Erreur: ' + e.message, 'err'); }
}

window.pageLoaders = window.pageLoaders || {};
window.pageLoaders['creances'] = loadCreances;
