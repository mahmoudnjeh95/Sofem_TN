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
  const rt = 'text-align:right';
  const head = `
    <tr>
      <th>CLIENT</th>
      <th style="text-align:center">NB</th>
      <th style="${rt}">FACTURÉ</th>
      <th style="${rt}">PAYÉ</th>
      <th style="${rt}">DÛ</th>
      <th style="${rt}">NON ÉCHU</th>
      <th style="${rt}">1-30 J</th>
      <th style="${rt}">31-60 J</th>
      <th style="${rt}">61-90 J</th>
      <th style="${rt};color:var(--red)">90+ J</th>
      <th style="${rt}">ACTIONS</th>
    </tr>`;
  const cell = (v, color) => `<td style="text-align:right;${color ? 'color:' + color : ''}">${_crMoney(v)}</td>`;
  const body = clients.map(c => `
    <tr>
      <td style="font-weight:600">${escapeHtml(c.client_nom || '—')}${(c.niveau_relance > 0) ? `<div style="margin-top:4px">${_relanceBadge(c.niveau_relance)}${c.derniere_relance_date ? `<span style="font-size:10px;color:var(--muted);margin-left:6px">dernière: ${c.derniere_relance_date} (N${c.derniere_relance_niveau})</span>` : ''}</div>` : ''}</td>
      <td style="text-align:center;color:var(--muted)">${c.nb_factures || 0}</td>
      ${cell(c.total_facture)}
      ${cell(c.total_paye, 'var(--green)')}
      ${cell(c.total_du, 'var(--red)')}
      ${cell(c.non_echu)}
      ${cell(c.j_1_30)}
      ${cell(c.j_31_60)}
      ${cell(c.j_61_90)}
      ${cell(c.j_90_plus, 'var(--red)')}
      <td>
        <div class="oc-actions">
          <button class="oc-act green" onclick="openEncaisser(${c.client_id},'${escapeJs((c.client_nom||''))}')" title="Encaisser un paiement">💶 Encaisser</button>
          <button class="oc-act" onclick="openEcheancier(${c.client_id},'${escapeJs((c.client_nom||''))}')" title="Plan de paiement (échéancier)">🗓 Échéancier</button>
          ${(c.niveau_relance > 0) ? `<button class="oc-act amber" onclick="openRelance(${c.client_id},'${escapeJs((c.client_nom||''))}',${escapeHtml(c.niveau_relance)})" title="Relancer le client">📨 Relancer</button>` : ''}
          <button class="oc-act" onclick="showCreanceDetail(${c.client_id})">👁 Détail</button>
        </div>
      </td>
    </tr>`).join('');
  const foot = `
    <tr style="font-weight:700;background:var(--bg2)">
      <td>TOTAL</td>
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
  el.innerHTML = `<div style="overflow-x:auto"><table class="oc-table">
    <thead>${head}</thead><tbody>${body}${foot}</tbody></table></div>`;
}

let _crCurrentClient = null;

async function deletePaiement(source, id, numero) {
  const motif = prompt(`Motif de la suppression du paiement ${numero} (obligatoire pour la traçabilité) :`);
  if (motif === null) return;                       // user cancelled
  if (!motif.trim()) { toast('Un motif est requis pour supprimer', 'err'); return; }
  const base = {
    ENCAISSEMENT: `/api/encaissements/${id}`,
    CHEQUE:       `/api/tresorerie/cheques/${id}`,
    LETTRE:       `/api/tresorerie/lettres-change/${id}`,
    ESPECES:      `/api/tresorerie/especes/${id}`,
  }[source];
  if (!base) { toast('Type de paiement inconnu', 'err'); return; }
  try {
    await api(`${base}?reason=${encodeURIComponent(motif.trim())}`, 'DELETE');
    toast('Paiement supprimé ✓');
    loadCreances();
    if (_crCurrentClient) showCreanceDetail(_crCurrentClient);
  } catch (e) { toast('Erreur: ' + e.message, 'err'); }
}

async function showCreanceDetail(clientId) {
  _crCurrentClient = clientId;
  const panel = $('cr-detail');
  if (!panel) return;
  panel.innerHTML = '<div style="padding:16px;color:var(--muted)">Chargement…</div>';
  try {
    const d = await api(`/api/creances/client/${clientId}`);
    let avances = [];
    try { avances = await api(`/api/encaissements?client_id=${clientId}&avances_only=true`); } catch (e) { avances = []; }
    avances = Array.isArray(avances) ? avances : [];
    const clientNomEsc = escapeJs(d.client?.nom || '');
    const avancesHtml = avances.length ? `
      <div style="font-size:10px;color:var(--accent);margin:14px 0 4px">💰 AVANCES DISPONIBLES (sur compte)</div>
      <table style="width:100%;border-collapse:collapse;font-size:11px">
        <thead><tr style="color:var(--muted);font-size:9px;text-align:left">
          <th style="padding:6px">N°</th><th style="padding:6px">DATE</th><th style="padding:6px">MÉTHODE</th>
          <th style="padding:6px;text-align:right">DISPONIBLE</th><th style="padding:6px"></th>
        </tr></thead>
        <tbody>${avances.map(a => `<tr style="border-bottom:1px solid var(--border)">
          <td style="padding:6px;font-family:'IBM Plex Mono',monospace">${escapeHtml(a.numero)}</td>
          <td style="padding:6px">${escapeHtml((a.date_paiement||'').slice(0,10))}</td>
          <td style="padding:6px">${_payLabel(a.methode)}</td>
          <td style="padding:6px;text-align:right;color:var(--accent);font-weight:600">${_crMoney(a.montant_avance)} TND</td>
          <td style="padding:6px;text-align:right"><button class="btn btn-ghost" style="font-size:10px;padding:3px 8px;color:var(--green)" onclick="openAffecterAvance(${a.id},${clientId},'${clientNomEsc}',${(+a.montant_avance||0).toFixed(3)})">Affecter</button>
            ${typeof cfRembourser === 'function' ? `<button class="btn btn-ghost" style="font-size:10px;padding:3px 8px" onclick="cfRembourser(${clientId},'avance',${a.id},${(+a.montant_avance||0).toFixed(3)},'${escapeJs(a.numero)}')">Rembourser</button>` : ''}</td>
        </tr>`).join('')}</tbody>
      </table>` : '';
    const today = new Date().toISOString().slice(0, 10);
    const factures = (d.factures || []).map(f => {
      const retard = Number(f.jours_retard) || 0;
      return `<tr style="border-bottom:1px solid var(--border)">
        <td style="padding:6px;font-family:'IBM Plex Mono',monospace">${escapeHtml(f.numero)}</td>
        <td style="padding:6px;font-family:'IBM Plex Mono',monospace;font-size:10px;color:var(--blue)">${escapeHtml(f.commande_numero || f.of_numero || '—')}</td>
        <td style="padding:6px">${escapeHtml((f.date_facture || '').slice(0, 10))}</td>
        <td style="padding:6px;color:${retard > 0 ? 'var(--red)' : 'inherit'}">${escapeHtml((f.date_echeance || '—').slice(0, 10))}${retard > 0 ? ` (${retard}j)` : ''}</td>
        <td style="padding:6px;text-align:right">${_crMoney(f.montant_ttc)}</td>
        <td style="padding:6px;text-align:right;color:var(--green)">${_crMoney(f.montant_paye)}</td>
        <td style="padding:6px;text-align:right;color:var(--red);font-weight:600">${_crMoney(f.reste)}</td>
      </tr>`;
    }).join('');
    const paiements = (d.paiements || []).map(p => `
      <tr style="border-bottom:1px solid var(--border)">
        <td style="padding:6px">${_payLabel(p.type)}</td>
        <td style="padding:6px;font-family:'IBM Plex Mono',monospace">${escapeHtml(p.numero)}</td>
        <td style="padding:6px">${escapeHtml((p.date_paiement || '').slice(0, 10))}</td>
        <td style="padding:6px;text-align:right">${_crMoney(p.montant)}</td>
        <td style="padding:6px">${_encStatutBadge(p.statut)}</td>
        <td style="padding:6px;text-align:right"><button class="oc-act red" onclick="deletePaiement('${p.source}',${p.id},'${escapeJs((p.numero||''))}')" title="Supprimer ce paiement (saisi par erreur)">🗑 Supprimer</button></td>
      </tr>`).join('');
    const relances = (d.relances || []).map(r => `
      <tr style="border-bottom:1px solid var(--border)">
        <td style="padding:6px">${escapeHtml((r.date_relance || '').slice(0, 10))}</td>
        <td style="padding:6px">${_relanceBadge(r.niveau)}</td>
        <td style="padding:6px">${escapeHtml(r.canal || '—')}</td>
        <td style="padding:6px;color:var(--muted)">${escapeHtml(r.facture_numero || '—')}</td>
        <td style="padding:6px;color:var(--muted)">${escapeHtml(r.notes || '')}</td>
      </tr>`).join('');
    panel.innerHTML = `
      <div class="sec mt">
        <div class="sec-h" style="display:flex;justify-content:space-between;align-items:center">
          <div class="sec-title">DÉTAIL — <span class="ac">${escapeHtml(d.client?.nom || 'Client')}</span></div>
          <div>
            <button class="btn btn-ghost" style="font-size:10px;padding:4px 9px;color:var(--green)" onclick="openEncaisser(${clientId},'${(d.client?.nom||'').replace(/'/g,"\\'")}')">💶 Encaisser</button>
            <button class="btn btn-ghost" style="font-size:10px;padding:4px 9px" onclick="openEcheancier(${clientId},'${(d.client?.nom||'').replace(/'/g,"\\'")}')">🗓 Échéancier</button>
            <button class="btn btn-ghost" style="font-size:10px;padding:4px 9px;color:var(--accent)" onclick="openRelance(${clientId},'${(d.client?.nom||'').replace(/'/g,"\\'")}')">📨 Relancer</button>
            <button class="btn btn-ghost" style="font-size:10px;padding:4px 9px" onclick="openChangeLog('CLIENT',${clientId},'${(d.client?.nom||'').replace(/'/g,"\\'")}')">📜 Historique</button>
          </div>
        </div>
        ${typeof cfSituationHtml === 'function' ? await cfSituationHtml(clientId) : ''}
        ${(d.avoirs || []).some(a => a.disponible > 0.001) ? `<div style="font-size:10px;color:var(--accent);margin:6px 0">↩ Avoirs avec crédit disponible : ${(d.avoirs || []).filter(a => a.disponible > 0.001).map(a =>
          `${escapeHtml(a.numero)} (${_crMoney(a.disponible)}) <button class="btn btn-ghost" style="font-size:9px;padding:2px 6px" onclick="cfAffecterAvoir(${a.id},${clientId},${escapeHtml(a.disponible)})">Affecter</button> <button class="btn btn-ghost" style="font-size:9px;padding:2px 6px" onclick="cfRembourser(${clientId},'avoir',${a.id},${escapeHtml(a.disponible)},'${escapeJs(a.numero)}')">Rembourser</button>`).join(' · ')}</div>` : ''}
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
            <th style="padding:6px;text-align:right">MONTANT</th><th style="padding:6px">STATUT</th><th style="padding:6px;text-align:right">ACTIONS</th>
          </tr></thead>
          <tbody>${paiements || '<tr><td colspan="6" style="padding:10px;color:var(--muted)">Aucun paiement</td></tr>'}</tbody>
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

// ── ENCAISSEMENT UNIFIÉ + LETTRAGE (multi-lignes) ──────────
let _encInvoices = [];
let _encMode = 'new';      // 'new' = composite payment, 'avance' = allocate an existing avance
let _encAvanceId = null;   // encaissement id when in 'avance' mode
let _encLigneSeq = 0;

const _ENC_METHODES = [['VIREMENT', 'Virement'], ['CHEQUE', 'Chèque'], ['ESPECES', 'Espèces'], ['TRAITE', 'Traite / LCR']];

async function openEncaisser(clientId, clientNom, presetFactureId) {
  _encMode = 'new'; _encAvanceId = null;
  $('enc-client-id').value = clientId;
  $('enc-client-nom').textContent = clientNom || '—';
  $('enc-date').value = new Date().toISOString().slice(0, 10);
  $('enc-notes').value = '';
  $('enc-lignes-section').style.display = '';
  $('enc-lignes').innerHTML = '';
  _encLigneSeq = 0;
  encAddLigne();   // start with one line
  $('enc-invoices').innerHTML = '<div style="padding:14px;text-align:center;color:var(--muted);font-size:11px">Chargement…</div>';
  openModal('m-encaisser');
  try {
    const rows = await api(`/api/encaissements/open-invoices?client_id=${clientId}`);
    _encInvoices = Array.isArray(rows) ? rows : [];
  } catch (e) { _encInvoices = []; }
  renderEncInvoices(presetFactureId);
  if (presetFactureId) {
    const f = _encInvoices.find(x => x.id === presetFactureId);
    if (f) { const inp = document.querySelector('.enc-l-montant'); if (inp) inp.value = (+f.reste || 0).toFixed(3); }
  }
  encLigneChanged();
}

function encAddLigne() {
  const i = _encLigneSeq++;
  const row = document.createElement('div');
  row.className = 'enc-ligne-row';
  row.dataset.idx = i;
  row.style.cssText = 'display:grid;grid-template-columns:1.1fr 1fr 1.1fr 1fr auto;gap:6px;align-items:center;margin-bottom:6px';
  const inp = 'padding:7px;border:1px solid var(--border);border-radius:6px;background:var(--bg);color:var(--text);font-size:12px';
  row.innerHTML = `
    <select class="enc-l-methode" onchange="encLigneMethodeChanged(this)" style="${inp}">
      ${_ENC_METHODES.map(m => `<option value="${m[0]}">${m[1]}</option>`).join('')}
    </select>
    <input class="enc-l-montant" type="number" min="0" step="0.001" placeholder="Montant" oninput="encLigneChanged()" style="${inp};text-align:right">
    <input class="enc-l-ref" placeholder="N° chèque / réf." style="${inp}">
    <input class="enc-l-ech" type="date" title="Échéance (post-daté)" style="${inp};display:none">
    <button type="button" class="oc-act red" onclick="this.closest('.enc-ligne-row').remove();encLigneChanged()" title="Retirer">×</button>`;
  $('enc-lignes').appendChild(row);
  encLigneChanged();
}

function encLigneMethodeChanged(sel) {
  const row = sel.closest('.enc-ligne-row');
  const ech = row.querySelector('.enc-l-ech');
  const ref = row.querySelector('.enc-l-ref');
  const isInstrument = (sel.value === 'CHEQUE' || sel.value === 'TRAITE');
  ech.style.display = isInstrument ? '' : 'none';
  ref.placeholder = sel.value === 'CHEQUE' ? 'N° chèque' : sel.value === 'TRAITE' ? 'N° traite' : sel.value === 'VIREMENT' ? 'Réf. virement' : 'Réf.';
  encLigneChanged();
}

function encReadLignes() {
  return [...document.querySelectorAll('.enc-ligne-row')].map(r => ({
    methode: r.querySelector('.enc-l-methode').value,
    montant: parseFloat(r.querySelector('.enc-l-montant').value) || 0,
    reference: r.querySelector('.enc-l-ref').value || null,
    echeance: r.querySelector('.enc-l-ech').value || null,
  })).filter(l => l.montant > 0);
}

function encTotal() {
  if (_encMode === 'avance') return parseFloat($('enc-montant').value) || 0;
  return encReadLignes().reduce((s, l) => s + l.montant, 0);
}

function encLigneChanged() {
  const total = encTotal();
  $('enc-montant').value = total.toFixed(3);
  if ($('enc-total')) $('enc-total').textContent = total.toFixed(3);
  encRefreshAvance();
}

function renderEncInvoices(presetFactureId) {
  const el = $('enc-invoices');
  if (!el) return;
  if (!_encInvoices.length) {
    el.innerHTML = '<div style="padding:14px;text-align:center;color:var(--muted);font-size:12px">Aucune facture ouverte pour ce client.</div>';
    return;
  }
  el.innerHTML = _encInvoices.map(f => {
    const reste = +f.reste || 0;
    const preset = presetFactureId && f.id === presetFactureId ? reste.toFixed(3) : '';
    return `<div style="display:flex;align-items:center;gap:8px;padding:9px 12px;border-bottom:1px solid var(--border)">
      <div style="flex:1;min-width:0">
        <div style="font-family:'IBM Plex Mono',monospace;font-size:12px;font-weight:600">${escapeHtml(f.numero)}</div>
        <div style="font-size:10px;color:var(--muted)">Éch: ${escapeHtml((f.date_echeance||'—').slice(0,10))} · Reste ${_crMoney(reste)} TND</div>
      </div>
      <input type="number" class="enc-alloc" data-fid="${f.id}" data-reste="${reste}" min="0" step="0.001" value="${preset}"
        oninput="encRefreshAvance()" placeholder="0.000"
        style="width:130px;padding:7px;border:1px solid var(--border);border-radius:6px;background:var(--bg);color:var(--text);font-size:12px;text-align:right">
    </div>`;
  }).join('');
}

function encAutoAffecter() {
  let remaining = encTotal();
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
  const montant = encTotal();
  let allocated = 0;
  document.querySelectorAll('.enc-alloc').forEach(inp => { allocated += parseFloat(inp.value) || 0; });
  $('enc-affecte').textContent = allocated.toFixed(3);
  const avance = Math.max(0, montant - allocated);
  const avEl = $('enc-avance');
  avEl.textContent = avance.toFixed(3);
  avEl.style.color = (allocated > montant + 0.001) ? 'var(--red)' : 'var(--accent)';
  const note = $('enc-avance-note');
  if (note) note.style.display = (avance > 0.001) ? '' : 'none';
  // Always show the outstanding balance: total due vs what remains after this payment
  const totalDu = (_encInvoices || []).reduce((s, f) => s + (+f.reste || 0), 0);
  const resteDu = Math.max(0, totalDu - allocated);
  if ($('enc-total-du')) $('enc-total-du').textContent = totalDu.toFixed(3);
  const rdEl = $('enc-reste-du');
  if (rdEl) { rdEl.textContent = resteDu.toFixed(3); rdEl.style.color = resteDu > 0.001 ? 'var(--red)' : 'var(--green)'; }
}

// Allocate an existing avance (customer credit) to open invoices
async function openAffecterAvance(encId, clientId, clientNom, remaining) {
  _encMode = 'avance'; _encAvanceId = encId;
  $('enc-client-id').value = clientId;
  $('enc-client-nom').textContent = (clientNom || '—') + ' — affectation d\'une avance';
  $('enc-date').value = new Date().toISOString().slice(0, 10);
  $('enc-notes').value = '';
  $('enc-lignes-section').style.display = 'none';   // no new instruments — allocating existing money
  $('enc-montant').value = (+remaining || 0).toFixed(3);
  if ($('enc-total')) $('enc-total').textContent = (+remaining || 0).toFixed(3);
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
  if (!$('enc-date').value) { toast('Date requise', 'err'); return; }
  const affectations = [];
  let allocated = 0;
  document.querySelectorAll('.enc-alloc').forEach(inp => {
    const m = parseFloat(inp.value) || 0;
    if (m > 0) { affectations.push({ facture_id: +inp.dataset.fid, montant_affecte: m }); allocated += m; }
  });
  try {
    if (_encMode === 'avance') {
      if (!affectations.length) { toast('Sélectionnez au moins une facture', 'err'); return; }
      await api(`/api/encaissements/${_encAvanceId}/affecter`, 'POST', { affectations });
      toast('Avance affectée ✓');
    } else {
      const lignes = encReadLignes();
      if (!lignes.length) { toast('Ajoutez au moins une ligne de règlement', 'err'); return; }
      const total = lignes.reduce((s, l) => s + l.montant, 0);
      if (allocated > total + 0.001) { toast('Le total affecté dépasse le total reçu', 'err'); return; }
      const res = await api('/api/encaissements/batch', 'POST', {
        client_id: clientId ? +clientId : null,
        date_paiement: $('enc-date').value,
        notes: $('enc-notes').value || null,
        lignes,
        affectations,
      });
      const av = +res.montant_avance || 0;
      toast(`Règlement enregistré (${(res.numeros||[]).length} ligne(s)) ✓${av > 0.001 ? ` · avance ${av.toFixed(3)} TND` : ''}`);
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
const _ENC_STATUT = {
  EN_ATTENTE:  { l: 'En attente',  c: '#F59E0B' },
  A_SOUMETTRE: { l: 'À soumettre', c: '#F59E0B' },
  SOUMIS:      { l: 'Soumis',      c: '#3B82F6' },
  RECU:        { l: 'Reçu',        c: 'var(--green)' },
  ENCAISSE:    { l: 'Encaissé',    c: 'var(--green)' },
  REFUSE:      { l: 'Refusé',      c: 'var(--red)' },
  ANNULE:      { l: 'Annulé',      c: 'var(--muted)' },
};
function _encStatutBadge(s) {
  const cfg = _ENC_STATUT[s] || { l: s || '—', c: 'var(--muted)' };
  return `<span class="oc-badge" style="background:${cfg.c}22;color:${cfg.c}">${escapeHtml(cfg.l)}</span>`;
}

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
    const pending = e.statut === 'EN_ATTENTE';
    return `<tr>
      <td style="font-family:'IBM Plex Mono',monospace;font-weight:600">${escapeHtml(e.numero)}</td>
      <td style="white-space:nowrap">${escapeHtml((e.date_paiement || '').slice(0, 10))}</td>
      <td style="white-space:nowrap">${escapeHtml(_ENC_METHODE[e.methode] || e.methode)}</td>
      <td style="font-weight:600">${escapeHtml(e.client_nom || '—')}</td>
      <td style="color:var(--muted)">${escapeHtml(e.reference || e.banque || '—')}</td>
      <td style="text-align:right;font-weight:700;white-space:nowrap">${_crMoney(e.montant)} <span style="font-size:10px;color:var(--muted);font-weight:400">TND</span></td>
      <td>${_encStatutBadge(e.statut)}</td>
      <td style="text-align:right;color:${av > 0.001 ? 'var(--accent)' : 'var(--muted)'};white-space:nowrap">${_crMoney(av)}</td>
      <td style="text-align:center">
        <div class="oc-actions" style="justify-content:center">
          ${pending ? `<button class="oc-act green" onclick="confirmEncaissementRecu(${e.id})" title="Confirmer la réception — le montant sera marqué payé">✓ Confirmer reçu</button>` : ''}
          <button class="oc-act ${escapeHtml(e.rapproche ? 'green' : '')}"
            onclick="toggleRapproche(${e.id}, ${escapeHtml(e.rapproche ? 'true' : 'false')})"
            title="${e.rapproche ? 'Rapproché — cliquer pour annuler' : 'Marquer rapproché (confirme aussi le paiement)'}">
            ${escapeHtml(e.rapproche ? '✓ Rapproché' : '○ À rapprocher')}</button>
        </div>
      </td>
    </tr>`;
  }).join('');
  panel.innerHTML = `<div class="sec mt">
    <div class="sec-h" style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px">
      <div class="sec-title">ENCAISSEMENTS & <span class="ac">RAPPROCHEMENT</span></div>
      <label style="font-size:12px;color:var(--muted);display:flex;align-items:center;gap:7px;cursor:pointer">
        <input type="checkbox" ${_rapOnlyUnreconciled ? 'checked' : ''} onchange="_rapOnlyUnreconciled=this.checked;loadEncaissements()"> Afficher seulement les non rapprochés
      </label>
    </div>
    <div style="font-size:12px;color:var(--muted);margin:6px 0 10px">Un chèque ou une traite ne réduit la créance qu'une fois <b>confirmé reçu</b> ou <b>rapproché</b>. Virements et espèces sont comptés immédiatement.</div>
    <div style="overflow-x:auto"><table class="oc-table">
      <thead><tr>
        <th>N°</th><th>DATE</th><th>MÉTHODE</th>
        <th>CLIENT</th><th>RÉFÉRENCE</th>
        <th style="text-align:right">MONTANT</th><th>PAIEMENT</th><th style="text-align:right">AVANCE</th>
        <th style="text-align:center">ACTIONS</th>
      </tr></thead>
      <tbody>${body || '<tr><td colspan="9" style="padding:20px;text-align:center;color:var(--muted)">Aucun encaissement</td></tr>'}</tbody>
    </table></div>
  </div>`;
}

async function confirmEncaissementRecu(id) {
  try {
    await api(`/api/encaissements/${id}/statut`, 'PUT', { statut: 'RECU' });
    toast('Paiement confirmé reçu ✓');
    loadEncaissements();
    loadCreances();
  } catch (e) { toast('Erreur: ' + e.message, 'err'); }
}

async function toggleRapproche(id, current) {
  try {
    await api(`/api/encaissements/${id}/rapprocher`, 'PUT', { rapproche: !current });
    loadEncaissements();
    loadCreances();
  } catch (e) { toast('Erreur: ' + e.message, 'err'); }
}

window.pageLoaders = window.pageLoaders || {};
window.pageLoaders['creances'] = loadCreances;
