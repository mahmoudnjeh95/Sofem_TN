// ── FACTURES DE VENTE (Sales Invoices Register) ──────────────────
// Persisted customer invoices: create from a completed OF, track status
// and payments, print the PDF. Foundation for Créances (AR) and TVA.

const _FAC_STATUT = {
  BROUILLON:    { label: 'Brouillon',    color: 'var(--muted)' },
  ENVOYEE:      { label: 'Envoyée',      color: 'var(--blue)' },
  EN_REGLEMENT: { label: 'En règlement', color: '#0EA5E9' },
  PARTIELLE:    { label: 'Partielle',    color: '#F59E0B' },
  PAYEE:        { label: 'Payée',        color: 'var(--green)' },
  ANNULEE:      { label: 'Annulée',      color: 'var(--red)' },
};

function _facMoney(v) {
  return (Number(v) || 0).toLocaleString('fr-FR', { minimumFractionDigits: 3, maximumFractionDigits: 3 });
}

function _facStatutBadge(s) {
  const cfg = _FAC_STATUT[s] || { label: s || '—', color: 'var(--muted)' };
  return `<span class="badge" style="font-size:8px;background:${cfg.color}20;color:${cfg.color};padding:2px 6px;border-radius:4px">${escapeHtml(cfg.label)}</span>`;
}

async function loadFactures() {
  try {
    const [rows, stats] = await Promise.all([
      api('/api/factures'),
      api('/api/factures/stats').catch(() => ({})),
    ]);
    renderFacturesStats(stats || {});
    renderFacturesTable(Array.isArray(rows) ? rows : []);
  } catch (e) {
    toast('Erreur factures: ' + e.message, 'err');
  }
  loadFactureEligibleOFs();
  if (typeof vsLoadBLAFacturer === 'function') vsLoadBLAFacturer();
  if (typeof cfLoadPanel === 'function') cfLoadPanel();
}

function renderFacturesStats(s) {
  const el = $('fac-stats');
  if (!el) return;
  const card = (label, val, color) => `
    <div class="sec" style="padding:12px">
      <div style="font-size:9px;font-family:'IBM Plex Mono',monospace;color:var(--muted);letter-spacing:.5px">${label}</div>
      <div style="font-size:20px;font-weight:700;color:${color || 'var(--text)'};margin-top:4px">${val}</div>
    </div>`;
  el.innerHTML =
    card('TOTAL FACTURÉ TTC', _facMoney(s.total_ttc) + ' TND') +
    card('TOTAL ENCAISSÉ', _facMoney(s.total_paye) + ' TND' +
      ((+s.total_avoir || +s.total_retenue || +s.total_abandon)
        ? `<div style="font-size:10px;font-weight:400;color:var(--muted)">+ avoirs ${_facMoney(s.total_avoir)} · RS ${_facMoney(s.total_retenue)} · abandons ${_facMoney(s.total_abandon)}</div>` : ''),
      'var(--green)') +
    card('RESTE À ENCAISSER', _facMoney(s.total_du) + ' TND', 'var(--red)') +
    card('FACTURES', `${s.total || 0}`, 'var(--blue)');
}

let _facRows = [];

function renderFacturesTable(rows) {
  _facRows = rows || [];
  const el = $('fac-table');
  if (!el) return;
  if (!rows.length) {
    el.innerHTML = '<div style="padding:24px;text-align:center;color:var(--muted);font-size:12px">Aucune facture. Créez-en une depuis des BL livrés ou un OF terminé ci-dessus.</div>';
    return;
  }
  el.innerHTML = `
    <table style="width:100%;border-collapse:collapse;font-size:11px">
      <thead>
        <tr style="border-bottom:1px solid var(--border);text-align:left;color:var(--muted);font-size:9px">
          <th style="padding:8px">N° FACTURE</th>
          <th style="padding:8px">DATE</th>
          <th style="padding:8px">ÉCHÉANCE</th>
          <th style="padding:8px">CLIENT</th>
          <th style="padding:8px">OF / BL / COMMANDE</th>
          <th style="padding:8px;text-align:right">HT</th>
          <th style="padding:8px;text-align:right">TTC</th>
          <th style="padding:8px;text-align:right">PAYÉ</th>
          <th style="padding:8px;text-align:right">RESTE</th>
          <th style="padding:8px">STATUT</th>
          <th style="padding:8px;text-align:right">ACTIONS</th>
        </tr>
      </thead>
      <tbody>
        ${rows.map(facRow).join('')}
      </tbody>
    </table>`;
}

function facRow(f) {
  const reste = Number(f.reste_a_payer != null ? f.reste_a_payer : (f.montant_ttc - f.montant_paye)) || 0;
  const echDate = (f.date_echeance || '').slice(0, 10);
  const overdue = reste > 0.001 && f.statut !== 'PAYEE' && f.statut !== 'ANNULEE'
    && echDate && echDate < new Date().toISOString().slice(0, 10);
  return `<tr style="border-bottom:1px solid var(--border)">
    <td style="padding:8px;font-family:'IBM Plex Mono',monospace;font-weight:600">${escapeHtml(f.numero)}</td>
    <td style="padding:8px">${escapeHtml((f.date_facture || '').slice(0, 10))}</td>
    <td style="padding:8px;color:${overdue ? 'var(--red)' : 'inherit'}">${echDate || '—'}${overdue ? ' ⚠' : ''}</td>
    <td style="padding:8px">${escapeHtml(f.client_name || '—')}</td>
    <td style="padding:8px;font-family:'IBM Plex Mono',monospace;font-size:10px;color:var(--muted)">${f.source === 'OUVERTURE' ? "Solde d'ouverture" : (f.source === 'BL' ? escapeHtml(f.bl_numeros || '—') : escapeHtml(f.of_numero || '—'))}${f.commande_numero ? `<br><span style="color:var(--blue)">${escapeHtml(f.commande_numero)}</span>` : ''}</td>
    <td style="padding:8px;text-align:right">${_facMoney(f.montant_ht)}</td>
    <td style="padding:8px;text-align:right;font-weight:600">${_facMoney(f.montant_ttc)}</td>
    <td style="padding:8px;text-align:right;color:var(--green)">${_facMoney(f.montant_paye)}${(+f.montant_avoir || +f.montant_retenue || +f.montant_abandon)
      ? `<div style="font-size:9px;color:var(--muted);white-space:nowrap">${+f.montant_avoir ? 'avoir ' + _facMoney(f.montant_avoir) : ''}${+f.montant_retenue ? ' RS ' + _facMoney(f.montant_retenue) : ''}${+f.montant_abandon ? ' abandon ' + _facMoney(f.montant_abandon) : ''}</div>` : ''}</td>
    <td style="padding:8px;text-align:right;color:${reste > 0.001 ? 'var(--red)' : 'var(--muted)'}">${_facMoney(reste)}</td>
    <td style="padding:8px">${_facStatutBadge(f.statut)}</td>
    <td style="padding:8px;text-align:right;white-space:nowrap">
      ${f.source === 'BL' ? `<button class="btn btn-ghost" style="padding:3px 7px;font-size:10px" onclick="vsOpenFactureLignesPdf(${f.id})" title="Imprimer PDF">🖨</button>`
        : (f.of_id ? `<button class="btn btn-ghost" style="padding:3px 7px;font-size:10px" onclick="openFacturePdf(${f.of_id})" title="Imprimer PDF">🖨</button>` : '')}
      ${(f.statut !== 'ANNULEE' && reste > 0.001)
        ? (f.client_id && typeof openEncaisser === 'function'
            ? `<button class="btn btn-ghost" style="padding:3px 7px;font-size:10px;color:var(--green)" onclick="openEncaisser(${f.client_id},'${escapeJs((f.client_name||''))}',${f.id})" title="Encaisser (virement / chèque / espèces / traite)">💶</button>`
            : `<button class="btn btn-ghost" style="padding:3px 7px;font-size:10px;color:var(--green)" onclick="openEspecesModal(${f.id},'${escapeJs(f.numero)}',${f.client_id || 'null'},${(+reste).toFixed(3)})" title="Encaisser en espèces">💵</button>`)
        : ''}
      ${(f.statut !== 'BROUILLON' && f.statut !== 'ANNULEE' && typeof cfOpenAvoir === 'function')
        ? `<button class="btn btn-ghost" style="padding:3px 7px;font-size:10px" onclick="cfOpenAvoir(${f.id})" title="Avoir (retour, remise, correction)">↩</button>` : ''}
      ${(f.statut !== 'BROUILLON' && f.statut !== 'ANNULEE' && reste > 0.001 && typeof cfIsChief === 'function' && cfIsChief())
        ? `<button class="btn btn-ghost" style="padding:3px 7px;font-size:10px;color:var(--muted)" onclick="cfAbandon(${f.id},'${escapeJs(f.numero)}',${reste.toFixed(3)})" title="Abandon de créance (écart, client disparu)">✂</button>` : ''}
      ${facStatutSelect(f)}
      <button class="btn btn-ghost" style="padding:3px 7px;font-size:10px" onclick="openChangeLog('FACTURE',${f.id},'${escapeJs(f.numero)}')" title="Historique des modifications">📜</button>
      <button class="btn btn-ghost" style="padding:3px 7px;font-size:10px;color:var(--red)" onclick="deleteFacture(${f.id},'${escapeJs(f.numero)}','${f.statut}')" title="Supprimer / Annuler">🗑</button>
    </td>
  </tr>`;
}

function facStatutSelect(f) {
  if (f.statut === 'ANNULEE') return '';
  const base = ['BROUILLON', 'ENVOYEE', 'PAYEE'];
  if (!base.includes(f.statut) && _FAC_STATUT[f.statut]) base.splice(2, 0, f.statut);  // e.g. PARTIELLE
  const opts = base.map(s =>
    `<option value="${s}" ${f.statut === s ? 'selected' : ''}>${escapeHtml(_FAC_STATUT[s].label)}</option>`).join('');
  return `<select onchange="setFactureStatut(${f.id}, this.value)" style="font-size:10px;padding:2px 4px;border:1px solid var(--border);border-radius:4px;background:var(--bg2);color:var(--text)">${opts}</select>`;
}

async function loadFactureEligibleOFs() {
  try {
    const ofs = await api('/api/factures/eligible-ofs');
    const sel = $('fac-of-select');
    if (!sel) return;
    const list = Array.isArray(ofs) ? ofs : [];
    sel.innerHTML = '<option value="">— OF terminé à facturer —</option>' +
      list.map(o => `<option value="${o.id}">${escapeHtml(o.numero)} · ${escapeHtml(o.client_nom || 'Sans client')} · ${escapeHtml(o.produit_nom || '')} (${o.quantite || 0})</option>`).join('');
    sel.disabled = list.length === 0;
  } catch (e) { /* silent */ }
}

async function createFactureFromOF() {
  const sel = $('fac-of-select');
  const ofId = sel && sel.value;
  if (!ofId) { toast('Sélectionnez un OF terminé', 'err'); return; }
  try {
    const f = await api(`/api/factures/from-of/${ofId}`, 'POST', {});
    toast(`Facture ${f.numero} créée ✓`);
    loadFactures();
  } catch (e) {
    toast('Erreur: ' + e.message, 'err');
  }
}

async function setFactureStatut(id, statut) {
  // "Payée" / "Partielle" are derived from recorded payments, not set by hand —
  // route to the Encaisser flow so the method/date/reference are captured; the
  // status then updates automatically once the payment is saved.
  if (statut === 'PAYEE' || statut === 'PARTIELLE') {
    const f = (_facRows || []).find(x => x.id === id) || {};
    const reste = Number(f.reste_a_payer != null ? f.reste_a_payer : (f.montant_ttc - f.montant_paye)) || 0;
    toast('Enregistrez le règlement (méthode, date) — le statut se mettra à jour', 'ok', 5000);
    if (f.client_id && typeof openEncaisser === 'function') {
      openEncaisser(f.client_id, f.client_name || '', id);
    } else if (typeof openEspecesModal === 'function') {
      openEspecesModal(id, f.numero, f.client_id || null, +reste.toFixed(3));
    }
    loadFactures();   // revert the dropdown to the real status (modal stays open)
    return;
  }
  try {
    await api(`/api/factures/${id}/statut`, 'PUT', { statut });
    toast('Statut mis à jour ✓');
    loadFactures();
  } catch (e) {
    // 409 = parked for approval (over the role's value-level ceiling)
    if (/approbation/i.test(e.message)) {
      toast('🔒 ' + e.message, 'ok', 6000);
    } else {
      toast('Erreur: ' + e.message, 'err');
    }
    loadFactures();
  }
}

async function deleteFacture(id, numero, statut) {
  const msg = statut === 'BROUILLON'
    ? `Supprimer la facture brouillon ${numero} ?`
    : `Annuler la facture ${numero} ? (conservée pour l'audit)`;
  if (!confirm(msg)) return;
  try {
    await api(`/api/factures/${id}`, 'DELETE');
    toast('Fait ✓');
    loadFactures();
  } catch (e) {
    toast('Erreur: ' + e.message, 'err');
  }
}

function openFacturePdf(ofId) {
  const token = localStorage.getItem('token');
  window.open(`/api/facture/${ofId}?type=client&token=${encodeURIComponent(token)}`, '_blank');
}

// ── ESPÈCES (cash payment against an invoice) ──────────────
function openEspecesModal(factureId, numero, clientId, reste) {
  $('esp-facture-id').value = factureId;
  $('esp-client-id').value = (clientId === null || clientId === undefined) ? '' : clientId;
  $('esp-facture-num').textContent = numero;
  $('esp-reste').textContent = `${_facMoney(reste)} TND`;
  $('esp-montant').value = (+reste || 0).toFixed(3);
  $('esp-date').value = new Date().toISOString().slice(0, 10);
  $('esp-notes').value = '';
  openModal('m-facture-especes');
}

async function confirmEspeces() {
  const factureId = $('esp-facture-id').value;
  const montant = parseFloat($('esp-montant').value);
  if (!(montant > 0)) { toast('Montant invalide', 'err'); return; }
  if (!$('esp-date').value) { toast('Date requise', 'err'); return; }
  const clientId = $('esp-client-id').value;
  try {
    await api('/api/tresorerie/especes', 'POST', {
      facture_id: parseInt(factureId),
      client_id: clientId ? parseInt(clientId) : null,
      montant,
      date_recu: $('esp-date').value,
      notes: $('esp-notes').value || null,
    });
    toast('Encaissement espèces enregistré ✓');
    closeModal('m-facture-especes');
    loadFactures();
  } catch (e) { toast('Erreur: ' + e.message, 'err'); }
}

window.pageLoaders = window.pageLoaders || {};
window.pageLoaders['factures'] = loadFactures;
