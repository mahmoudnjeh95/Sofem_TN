// ── ACHATS : côté fournisseur ─────────────────────────────────────────
//   • BR confirmation per line (several materials, each its own quantity/price/coulée)
//   • Factures achat: invoice one or several receptions, Régler (payment window)
//   • Page "Règlements fournisseurs": échéancier, règlements, effets émis, avoirs,
//     retenues à la source, balance fournisseurs
//   • Page "Demandes de prix": RFQ to several suppliers, offers, comparison, BCs
//   • Supplier form: terms, default VAT, withholding; situation & relevé

const _af = { fourns: null, tab: 'echeancier', dp: null, brLines: null };

function _afEsc(s) { return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
function _afN(v) { return (Number(v) || 0).toLocaleString('fr-FR', { minimumFractionDigits: 3, maximumFractionDigits: 3 }); }
function _afQ(v) { return (Number(v) || 0).toLocaleString('fr-FR', { maximumFractionDigits: 3 }); }
function _afD(v) { return v ? escapeHtml(String(v).slice(0, 10)) : '—'; }
function _afPdf(url) { window.open(`${url}${url.includes('?') ? '&' : '?'}token=${encodeURIComponent(localStorage.getItem('token') || '')}`, '_blank'); }
function _afInvalidate() {
  if (typeof apiInvalidate === 'function') {
    ['/api/achats', '/api/fournisseurs', '/api/materiaux', '/api/analytics'].forEach(apiInvalidate);
  }
}
function _afChief() { return typeof cfIsChief === 'function' ? cfIsChief() : true; }
const _afInpS = (x = '') => `style="width:100%;padding:5px;border:1px solid var(--border);border-radius:4px;background:var(--bg);color:var(--text);font-size:11px;${x}"`;
const _afInp = _afInpS();
const _afTH = (x = '') => `style="padding:6px;text-align:left;color:var(--muted);font-size:9px;${x}"`;
const _afTD = (x = '') => `style="padding:6px;${x}"`;

async function _afFourns(force = false) {
  if (force || !_af.fourns) {
    try { _af.fourns = await api('/api/fournisseurs') || []; } catch (e) { _af.fourns = []; }
  }
  return _af.fourns;
}
function _afFournOpts(sel) {
  return '<option value="">— Fournisseur —</option>' + (_af.fourns || []).filter(f => f.actif !== false)
    .map(f => `<option value="${f.id}" ${+sel === +f.id ? 'selected' : ''}>${_afEsc(f.code ? f.code + ' · ' : '')}${_afEsc(f.nom)}</option>`).join('');
}

function _afEnsureModals() {
  if ($('m-af-pay')) return;
  const w = document.createElement('div');
  w.innerHTML = `
<div class="overlay" id="m-af-pay">
  <div class="modal" style="width:920px">
    <div class="modal-h"><div class="modal-title">💶 RÈGLEMENT FOURNISSEUR</div><button class="x" onclick="closeModal('m-af-pay')">✕</button></div>
    <div class="modal-b">
      <div class="row2">
        <div class="fg"><label>Fournisseur *</label><select id="af-pay-f" onchange="afPayLoadFactures()"></select></div>
        <div class="fg"><label>Date</label><input type="date" id="af-pay-date"></div>
      </div>
      <div id="af-pay-sit"></div>
      <div style="font-size:10px;color:var(--muted);margin:8px 0 4px">MOYENS DE PAIEMENT (plusieurs possibles)</div>
      <div id="af-pay-lines"></div>
      <button class="btn btn-ghost btn-sm" onclick="afPayAddLine()">+ Moyen</button>
      <div style="font-size:10px;color:var(--muted);margin:12px 0 4px">FACTURES À RÉGLER <span style="font-weight:400">— vide = les plus anciennes échéances d'abord</span></div>
      <div id="af-pay-fas"></div>
      <div id="af-pay-total" style="text-align:right;font-size:12px;margin-top:8px"></div>
      <div class="fg"><label>Notes</label><input type="text" id="af-pay-notes"></div>
    </div>
    <div class="modal-f">
      <button class="btn btn-ghost" onclick="closeModal('m-af-pay')">Annuler</button>
      <button class="btn" style="background:var(--green)" onclick="afPaySave()">✓ Enregistrer le règlement</button>
    </div>
  </div>
</div>
<div class="overlay" id="m-af-avoir">
  <div class="modal" style="width:860px">
    <div class="modal-h"><div class="modal-title">↩ AVOIR / RETOUR FOURNISSEUR</div><button class="x" onclick="closeModal('m-af-avoir')">✕</button></div>
    <div class="modal-b">
      <div class="row2">
        <div class="fg"><label>Fournisseur *</label><select id="af-av-f" onchange="afAvoirFactures()"></select></div>
        <div class="fg"><label>Facture concernée</label><select id="af-av-fa"><option value="">— Aucune (crédit fournisseur) —</option></select></div>
      </div>
      <div class="row2">
        <div class="fg"><label>N° avoir du fournisseur</label><input type="text" id="af-av-ref"></div>
        <div class="fg"><label>Date</label><input type="date" id="af-av-date"></div>
      </div>
      <div class="fg"><label>Motif *</label><input type="text" id="af-av-motif" placeholder="Tôles hors tolérance, remise sur prix, barres tordues…"></div>
      <table style="width:100%;border-collapse:collapse;font-size:11px"><thead><tr style="border-bottom:1px solid var(--border)">
        <th ${_afTH()}>MATÉRIAU / DÉSIGNATION</th><th ${_afTH('width:80px')}>QTÉ</th><th ${_afTH('width:90px')}>P.U. HT</th><th ${_afTH('width:70px')}>TVA %</th>
        <th ${_afTH('width:150px')}>MARCHANDISE</th><th ${_afTH('width:110px')}>LOT / COULÉE</th><th></th></tr></thead><tbody id="af-av-lines"></tbody></table>
      <button class="btn btn-ghost btn-sm" onclick="afAvoirAddLine()">+ Ligne</button>
      <div style="font-size:10px;color:var(--muted);margin-top:6px">« Renvoyée au fournisseur » sort la quantité du stock (du lot indiqué). « Aucun retour » = remise ou correction de prix.</div>
    </div>
    <div class="modal-f">
      <button class="btn btn-ghost" onclick="closeModal('m-af-avoir')">Annuler</button>
      <button class="btn" onclick="afAvoirSave()">✓ Enregistrer l'avoir</button>
    </div>
  </div>
</div>
<div class="overlay" id="m-af-dp">
  <div class="modal" style="width:980px">
    <div class="modal-h"><div class="modal-title" id="af-dp-title">DEMANDE DE PRIX</div><button class="x" onclick="closeModal('m-af-dp')">✕</button></div>
    <div class="modal-b" id="af-dp-body"></div>
    <div class="modal-f" id="af-dp-foot"></div>
  </div>
</div>
<div class="overlay" id="m-af-releve">
  <div class="modal" style="width:900px">
    <div class="modal-h"><div class="modal-title" id="af-rel-title">RELEVÉ FOURNISSEUR</div><button class="x" onclick="closeModal('m-af-releve')">✕</button></div>
    <div class="modal-b" id="af-rel-body"></div>
  </div>
</div>`;
  document.body.appendChild(w);
}

// ══════════════════════════════════════════════════════════════════
//  BR confirmation per line
// ══════════════════════════════════════════════════════════════════
(function wrapBRConfirm() {
  if (typeof confirmerReception !== 'function' || typeof submitConfirmerReception !== 'function') return;
  const origOpen = confirmerReception;
  const origSubmit = submitConfirmerReception;
  window.confirmerReception = async function (brId, brNumero) {
    await origOpen(brId, brNumero);
    _af.brLines = null;
    const box = $('af-br-lines');
    if (box) box.remove();
    const single = ['br-confirm-qte-cmd', 'br-confirm-qte-recue', 'br-confirm-prix', 'br-confirm-total', 'br-confirm-lot']
      .map(id => $(id)?.closest('.fg')).filter(Boolean);
    single.forEach(el => { el.style.display = ''; });
    let br;
    try { if (typeof apiInvalidate === 'function') apiInvalidate('/api/achats/br'); br = (await api('/api/achats/br') || []).find(b => b.id === brId); } catch (e) { return; }
    const lignes = ((br && br.lignes) || []).slice().sort((a, b) => a.id - b.id);
    if (lignes.length < 2) return;
    _af.brLines = lignes;
    single.forEach(el => { el.style.display = 'none'; });
    if ($('br-confirm-status')) $('br-confirm-status').style.display = 'none';
    const info = $('br-confirm-info')?.querySelector('span');
    if (info) info.innerHTML = `📦 <strong style="color:var(--text)">${lignes.length} matériaux</strong>`;
    const div = document.createElement('div');
    div.id = 'af-br-lines';
    div.innerHTML = `<div style="font-size:10px;color:var(--muted);margin-bottom:4px">${lignes.length} matériaux — quantité et prix par ligne</div>
      <table style="width:100%;border-collapse:collapse;font-size:11px;margin-bottom:8px"><thead><tr style="border-bottom:1px solid var(--border)">
      <th ${_afTH()}>MATÉRIAU</th><th ${_afTH()}>CMD</th><th ${_afTH('width:90px')}>REÇU</th><th ${_afTH('width:90px')}>P.U. HT</th><th ${_afTH('width:110px')}>LOT / COULÉE</th></tr></thead>
      <tbody>${lignes.map(l => `<tr data-id="${l.id}" style="border-bottom:1px solid var(--border)">
        <td ${_afTD()}>${_afEsc(l.description)} <span style="color:var(--muted)">${_afEsc(l.unite || '')}</span></td>
        <td ${_afTD()}>${_afQ(l.quantite_commandee)}</td>
        <td ${_afTD()}><input type="number" class="af-brl-q" min="0" step="0.001" value="${+l.quantite_commandee || 0}" ${_afInp}></td>
        <td ${_afTD()}><input type="number" class="af-brl-p" min="0" step="0.001" value="${(+l.prix_unitaire || +l.prix_unitaire_snapshot || 0).toFixed(3)}" ${_afInp}></td>
        <td ${_afTD()}><input type="text" class="af-brl-lot" ${_afInp}></td></tr>`).join('')}</tbody></table>`;
    const anchor = $('br-confirm-notes')?.closest('.fg') || $('br-confirm-info');
    anchor.parentNode.insertBefore(div, anchor);
  };
  window.submitConfirmerReception = async function () {
    if (!_af.brLines || !$('af-br-lines')) return origSubmit();
    const brId = parseInt($('br-confirm-id').value, 10);
    const lignes = [...document.querySelectorAll('#af-br-lines tr[data-id]')].map(tr => ({
      br_ligne_id: parseInt(tr.dataset.id, 10),
      quantite_recue: parseFloat(tr.querySelector('.af-brl-q').value) || 0,
      prix_unitaire: parseFloat(tr.querySelector('.af-brl-p').value) || 0,
      lot_numero: tr.querySelector('.af-brl-lot').value.trim() || null,
    }));
    if (lignes.some(l => l.quantite_recue > 0 && l.prix_unitaire <= 0)) { toast('Prix unitaire requis sur chaque ligne reçue', 'err'); return; }
    if (!lignes.some(l => l.quantite_recue > 0)) { toast('Aucune quantité reçue', 'err'); return; }
    try {
      const res = await api(`/api/achats/br/${brId}/confirmer`, 'PUT', { lignes, notes: $('br-confirm-notes').value || null });
      toast(res.message + ' ✓');
      closeModal('m-br-confirm');
      _afInvalidate();
      if (typeof loadBR === 'function') loadBR();
      if (typeof loadBC === 'function') loadBC();
    } catch (e) { toast(e.message, 'err'); }
  };
})();

async function afLitige(brId, numero, enLitige) {
  try {
    if (enLitige) {
      if (!confirm(`Lever le litige sur ${numero} ? Il pourra être facturé.`)) return;
      await api(`/api/achats/br/${brId}/litige`, 'DELETE');
      toast('Litige levé ✓');
    } else {
      const motif = prompt(`Contester ${numero} auprès du fournisseur\n(nuance d'acier, épaisseur, barres tordues, poids manquant…)\n\nMotif :`);
      if (!motif || motif.trim().length < 3) return;
      await api(`/api/achats/br/${brId}/litige`, 'POST', { motif: motif.trim() });
      toast('BR contesté — il ne sera pas facturé tant que le litige est ouvert');
    }
    _afInvalidate();
    if (typeof loadBR === 'function') loadBR();
  } catch (e) { toast('Erreur: ' + e.message, 'err'); }
}

// ══════════════════════════════════════════════════════════════════
//  Factures achat: invoice receptions + list extras
// ══════════════════════════════════════════════════════════════════
let _afBRs = { brs: [], litiges: [] };

async function afLoadBRAFacturer() {
  const box = $('af-fa-br');
  if (!box) return;
  await _afFourns();
  try {
    if (typeof apiInvalidate === 'function') apiInvalidate('/api/achats/br-a-facturer');
    _afBRs = await api('/api/achats/br-a-facturer') || { brs: [], litiges: [] };
  } catch (e) { box.innerHTML = `<div style="color:var(--red);font-size:11px">${_afEsc(e.message)}</div>`; return; }
  const per = {};
  _afBRs.brs.forEach(b => { per[b.fournisseur_id] = per[b.fournisseur_id] || { nom: b.fournisseur_nom, n: 0, ht: 0 }; per[b.fournisseur_id].n++; per[b.fournisseur_id].ht += +b.montant_ht || 0; });
  $('af-fa-f').innerHTML = `<option value="">— Fournisseur avec des réceptions à facturer (${Object.keys(per).length}) —</option>` +
    Object.entries(per).map(([id, p]) => `<option value="${id}">${_afEsc(p.nom)} — ${p.n} BR · ${_afN(p.ht)} HT</option>`).join('');
  afRenderBRAFacturer();
}

function afRenderBRAFacturer() {
  const fid = $('af-fa-f').value;
  const list = $('af-fa-list');
  if (!fid) { list.innerHTML = _afBRs.litiges.length ? `<div style="font-size:10px;color:#F59E0B">⚠ ${escapeHtml(_afBRs.litiges.length)} réception(s) en litige, non facturables : ${_afBRs.litiges.map(l => _afEsc(l.numero)).join(', ')}</div>` : ''; return; }
  const brs = _afBRs.brs.filter(b => String(b.fournisseur_id) === fid);
  const lit = _afBRs.litiges.filter(b => String(b.fournisseur_id) === fid);
  list.innerHTML = `<table style="width:100%;border-collapse:collapse;font-size:11px"><thead><tr style="border-bottom:1px solid var(--border)">
    <th ${_afTH('width:28px')}><input type="checkbox" checked onchange="document.querySelectorAll('.af-fa-cb').forEach(c=>c.checked=this.checked);afFaTotal()"></th>
    <th ${_afTH()}>BR</th><th ${_afTH()}>BC</th><th ${_afTH()}>DATE</th><th ${_afTH()}>STATUT</th><th ${_afTH('text-align:right')}>HT</th></tr></thead>
    <tbody>${brs.map(b => `<tr style="border-bottom:1px solid var(--border)">
      <td ${_afTD()}><input type="checkbox" class="af-fa-cb" value="${b.id}" data-ht="${b.montant_ht}" checked onchange="afFaTotal()"></td>
      <td ${_afTD("font-family:'IBM Plex Mono',monospace")}>${_afEsc(b.numero)}</td><td ${_afTD()}>${_afEsc(b.bc_numero)}</td>
      <td ${_afTD()}>${_afD(b.date_reception)}</td><td ${_afTD()}>${b.statut}</td><td ${_afTD('text-align:right')}>${_afN(b.montant_ht)}</td></tr>`).join('')}</tbody></table>
    ${lit.length ? `<div style="font-size:10px;color:#F59E0B;margin-top:4px">⚠ En litige (non facturable) : ${lit.map(l => `${_afEsc(l.numero)} — ${_afEsc(l.litige_motif)}`).join(' · ')}</div>` : ''}
    <div id="af-fa-tot" style="text-align:right;font-size:11px;margin-top:6px"></div>`;
  afFaTotal();
}

function afFaTotal() {
  const ht = [...document.querySelectorAll('.af-fa-cb')].filter(c => c.checked).reduce((s, c) => s + (+c.dataset.ht || 0), 0);
  if ($('af-fa-tot')) $('af-fa-tot').innerHTML = `HT sélectionné <b>${_afN(ht)}</b> TND — la TVA et le timbre sont ajoutés à la création`;
}

async function afCreateFAFromBRs() {
  const ids = [...document.querySelectorAll('.af-fa-cb')].filter(c => c.checked).map(c => parseInt(c.value, 10));
  if (!ids.length) { toast('Cochez au moins une réception', 'err'); return; }
  const num = $('af-fa-num').value.trim();
  if (!num && !confirm('Pas de n° de facture fournisseur saisi. Continuer ?')) return;
  const papier = $('af-fa-papier').value;
  try {
    const r = await api('/api/achats/fa/from-brs', 'POST', {
      br_ids: ids, numero_fournisseur: num || null, date_facture: $('af-fa-date').value || null,
      montant_papier: papier === '' ? null : parseFloat(papier),
      taux_tva: $('af-fa-tva').value === '' ? null : parseFloat($('af-fa-tva').value),
    });
    _afInvalidate();
    toast(r.message, r.ecart_papier ? 'err' : 'ok', 8000);
    $('af-fa-num').value = ''; $('af-fa-papier').value = '';
    if (typeof loadFA === 'function') loadFA();
    afLoadBRAFacturer();
  } catch (e) { toast('Erreur: ' + e.message, 'err', 7000); }
}

// ══════════════════════════════════════════════════════════════════
//  Payment window
// ══════════════════════════════════════════════════════════════════
const _AF_METH = [['VIREMENT', 'Virement'], ['ESPECES', 'Espèces'], ['CHEQUE', 'Chèque'], ['TRAITE', 'Traite'], ['RETENUE', 'Retenue à la source']];
let _afPayFas = [];

async function afOpenPaiement(fournisseurId = null, faId = null) {
  _afEnsureModals();
  await _afFourns(true);
  try { _af.comptes = (await api('/api/tresorerie/comptes') || {}).comptes || []; } catch (e) { _af.comptes = []; }
  $('af-pay-f').innerHTML = _afFournOpts(fournisseurId);
  $('af-pay-date').value = new Date().toISOString().slice(0, 10);
  $('af-pay-notes').value = '';
  $('af-pay-lines').innerHTML = '';
  afPayAddLine();
  _af.payFa = faId;
  await afPayLoadFactures();
  openModal('m-af-pay');
}

function afPayAddLine(m = 'VIREMENT', montant = '') {
  const d = document.createElement('div');
  d.className = 'af-pl';
  d.style.cssText = 'display:grid;grid-template-columns:140px 105px 1fr 1fr 125px 150px 28px;gap:6px;margin-bottom:4px';
  d.innerHTML = `<select class="af-pl-m" ${_afInp} onchange="afPayLineMode(this)">${_AF_METH.map(([k, l]) => `<option value="${k}" ${k === m ? 'selected' : ''}>${l}</option>`).join('')}</select>
    <input type="number" class="af-pl-a" min="0" step="0.001" placeholder="Montant" value="${montant}" ${_afInp} oninput="this.dataset.touched=1;afPayTotal()">
    <input type="text" class="af-pl-r" placeholder="N° chèque / traite / virement" ${_afInp}>
    <input type="text" class="af-pl-b" placeholder="Banque" ${_afInp}>
    <input type="date" class="af-pl-e" title="Échéance (chèque, traite)" ${_afInp}>
    <select class="af-pl-c" title="Compte de trésorerie débité" ${_afInp}><option value="">— compte par défaut —</option>${(_af.comptes || []).filter(c => c.actif)
      .map(c => `<option value="${c.id}" data-t="${c.type}">${c.type === 'CAISSE' ? '💵' : '🏦'} ${_afEsc(c.nom)}</option>`).join('')}</select>
    <button class="fbtn" style="color:var(--red)" onclick="this.parentNode.remove();afPayTotal()">✕</button>`;
  $('af-pay-lines').appendChild(d);
  afPayLineMode(d.querySelector('.af-pl-m'));
}

function afPayLineMode(sel) {
  const row = sel.closest('.af-pl');
  const ret = sel.value === 'RETENUE';
  const r = row.querySelector('.af-pl-r');
  if (ret) {
    r.outerHTML = `<select class="af-pl-r" ${_afInp} onchange="afPayTotal()">${_afPayFas.map(f => `<option value="${f.id}" ${+_af.payFa === +f.id ? 'selected' : ''}>${_afEsc(f.fa_numero || f.numero)} — TTC ${_afN(f.montant_ttc)}</option>`).join('')}</select>`;
    row.querySelector('.af-pl-a').placeholder = 'Auto (taux × TTC)';
    afPayTotal();
  } else if (r.tagName === 'SELECT') {
    r.outerHTML = `<input type="text" class="af-pl-r" placeholder="N° chèque / traite / virement" ${_afInp}>`;
  }
  row.querySelector('.af-pl-b').style.visibility = ret ? 'hidden' : '';
  const cs = row.querySelector('.af-pl-c');
  if (cs) {
    cs.style.visibility = ret ? 'hidden' : '';
    [...cs.options].forEach(o => { if (o.dataset.t) o.hidden = (sel.value === 'ESPECES') !== (o.dataset.t === 'CAISSE'); });
    if (cs.selectedOptions[0] && cs.selectedOptions[0].hidden) cs.value = '';
  }
  row.querySelector('.af-pl-e').style.visibility = ['CHEQUE', 'TRAITE'].includes(sel.value) ? '' : 'hidden';
}

async function afPayLoadFactures() {
  const fid = $('af-pay-f').value;
  _afPayFas = [];
  $('af-pay-sit').innerHTML = '';
  if (!fid) { $('af-pay-fas').innerHTML = ''; return; }
  try {
    const [fas, sit] = await Promise.all([api('/api/achats/fa'), api(`/api/fournisseurs/${fid}/situation`)]);
    _af.paySit = sit;
    _afPayFas = (fas || []).filter(f => String(f.fournisseur_id) === fid && !['PAYEE', 'ANNULEE', 'ANNULE'].includes(f.statut)
      && (+f.montant_ttc - (+f.montant_paye || 0)) > 0.0005)
      .sort((a, b) => String(a.date_echeance || a.date_facture).localeCompare(String(b.date_echeance || b.date_facture)));
    $('af-pay-sit').innerHTML = `<div style="display:flex;gap:16px;flex-wrap:wrap;font-size:11px;padding:6px 8px;background:var(--bg3);border:1px solid var(--border);border-radius:6px">
      <span>Dû <b>${_afN(sit.du)}</b></span><span style="color:${sit.echu > 0 ? 'var(--red)' : 'inherit'}">Échu <b>${_afN(sit.echu)}</b></span>
      <span>Effets en circulation <b>${_afN(sit.effets_en_circulation)}</b></span>
      ${sit.avances + sit.avoirs_disponibles > 0.001 ? `<span style="color:var(--accent)">Crédit chez le fournisseur <b>${_afN(sit.avances + sit.avoirs_disponibles)}</b></span>` : ''}
      ${sit.fournisseur.soumis_retenue ? `<span style="color:#F59E0B">Retenue à la source ${escapeHtml(+sit.fournisseur.taux_retenue_effectif)} % — le virement proposé est le net</span>` : ''}</div>`;
    if (sit.fournisseur.soumis_retenue && _af.payFa && !document.querySelector('.af-pl-m option:checked[value="RETENUE"]')) {
      afPayAddLine('RETENUE');
    }
  } catch (e) { /* */ }
  $('af-pay-fas').innerHTML = _afPayFas.length ? `<table style="width:100%;border-collapse:collapse;font-size:11px"><thead><tr style="border-bottom:1px solid var(--border)">
    <th ${_afTH()}>FACTURE</th><th ${_afTH()}>N° FOURNISSEUR</th><th ${_afTH()}>ÉCHÉANCE</th><th ${_afTH('text-align:right')}>TTC</th><th ${_afTH('text-align:right')}>RESTE</th><th ${_afTH('width:120px')}>À RÉGLER</th></tr></thead>
    <tbody>${_afPayFas.map(f => {
      const reste = +f.montant_ttc - (+f.montant_paye || 0);
      const late = f.date_echeance && String(f.date_echeance) < new Date().toISOString().slice(0, 10);
      return `<tr style="border-bottom:1px solid var(--border)"><td ${_afTD("font-family:'IBM Plex Mono',monospace")}>${_afEsc(f.fa_numero || f.numero)}</td>
        <td ${_afTD()}>${_afEsc(f.numero_fournisseur || '—')}</td><td ${_afTD(late ? 'color:var(--red)' : '')}>${_afD(f.date_echeance)}</td>
        <td ${_afTD('text-align:right')}>${_afN(f.montant_ttc)}</td><td ${_afTD('text-align:right;font-weight:600')}>${_afN(reste)}</td>
        <td ${_afTD()}><input type="number" class="af-pf-a" data-fa="${f.id}" data-max="${reste.toFixed(3)}" min="0" step="0.001" value="${+_af.payFa === +f.id ? reste.toFixed(3) : ''}" title="Montant réglé sur cette facture, retenue comprise" ${_afInp} oninput="afPayTotal()"></td></tr>`;
    }).join('')}</tbody></table>` : '<div style="font-size:11px;color:var(--muted)">Aucune facture ouverte : le règlement restera en avance chez le fournisseur.</div>';
  afPayTotal();
}

// Withholding of a RETENUE line: typed amount, else rate × invoice TTC (same rule as the server)
function _afRS(row) {
  const typed = parseFloat(row.querySelector('.af-pl-a').value);
  if (typed > 0) return typed;
  const f = _afPayFas.find(x => String(x.id) === row.querySelector('.af-pl-r').value);
  const taux = +((_af.paySit || {}).fournisseur || {}).taux_retenue_effectif || 0;
  return f ? Math.round(+f.montant_ttc * taux * 10) / 1000 : 0;
}

function afPayTotal() {
  const rows = [...document.querySelectorAll('#af-pay-lines .af-pl')];
  const rs = rows.filter(r => r.querySelector('.af-pl-m').value === 'RETENUE').reduce((s, r) => s + _afRS(r), 0);
  rows.filter(r => r.querySelector('.af-pl-m').value === 'RETENUE').forEach(r => {
    const a = r.querySelector('.af-pl-a'); if (!a.value) a.placeholder = `Auto ${_afN(_afRS(r))}`;
  });
  const aff = [...document.querySelectorAll('.af-pf-a')].reduce((s, i) => s + (parseFloat(i.value) || 0), 0);
  // The first money line follows "what is settled − withholding" until the user types in it
  const money = rows.find(r => r.querySelector('.af-pl-m').value !== 'RETENUE');
  if (money && aff > 0 && !money.querySelector('.af-pl-a').dataset.touched) {
    money.querySelector('.af-pl-a').value = Math.max(0, aff - rs).toFixed(3);
  }
  const cash = rows.filter(r => r.querySelector('.af-pl-m').value !== 'RETENUE').reduce((s, r) => s + (parseFloat(r.querySelector('.af-pl-a').value) || 0), 0);
  const tot = cash + rs;
  $('af-pay-total').innerHTML = `Payé au fournisseur <b>${_afN(cash)}</b>${rs ? ` + retenue <b>${_afN(rs)}</b>` : ''} = réglé <b>${_afN(tot)}</b> · affecté <b>${_afN(aff)}</b>`
    + (aff > 0 && tot - aff > 0.0005 ? ` · avance <b style="color:var(--accent)">${_afN(tot - aff)}</b>` : '')
    + (aff - tot > 0.0005 ? ` · <b style="color:var(--red)">il manque ${_afN(aff - tot)}</b>` : '');
}

async function afPaySave(confirmerEspeces = false) {
  const fid = parseInt($('af-pay-f').value, 10);
  if (!fid) { toast('Choisissez le fournisseur', 'err'); return; }
  const lignes = [...document.querySelectorAll('#af-pay-lines .af-pl')].map(r => {
    const m = r.querySelector('.af-pl-m').value;
    const a = r.querySelector('.af-pl-a').value;
    const ref = r.querySelector('.af-pl-r');
    return m === 'RETENUE'
      ? { methode: m, fa_id: parseInt(ref.value, 10), montant: a === '' ? null : parseFloat(a) }
      : { methode: m, montant: parseFloat(a) || 0, reference: ref.value.trim() || null,
          banque: r.querySelector('.af-pl-b').value.trim() || null, date_echeance: r.querySelector('.af-pl-e').value || null,
          compte_id: r.querySelector('.af-pl-c') && r.querySelector('.af-pl-c').value ? parseInt(r.querySelector('.af-pl-c').value, 10) : null };
  }).filter(l => l.methode === 'RETENUE' ? l.fa_id : l.montant > 0);
  if (!lignes.length) { toast('Saisissez au moins un moyen de paiement', 'err'); return; }
  const aff = [...document.querySelectorAll('.af-pf-a')].filter(i => parseFloat(i.value) > 0)
    .map(i => ({ fa_id: parseInt(i.dataset.fa, 10), montant: parseFloat(i.value) }));
  // The withholding settles its own invoice: don't count it twice in the typed amounts
  const body = { fournisseur_id: fid, date_paiement: $('af-pay-date').value || null, lignes,
    affectations: aff.length ? aff : null, auto: !aff.length, confirmer_especes: confirmerEspeces,
    notes: $('af-pay-notes').value || null };
  try {
    const p = await api('/api/achats/paiements', 'POST', body);
    _afInvalidate();
    closeModal('m-af-pay');
    toast(`Règlement ${p.numero} : ${_afN(p.montant_total)} TND${p.disponible > 0.001 ? ` · avance ${_afN(p.disponible)}` : ''} ✓`, 'ok', 6000);
    const ret = (p.lignes || []).find(l => l.methode === 'RETENUE');
    if (ret && confirm(`Retenue à la source ${ret.numero_certificat} : ${_afN(ret.montant)} TND.\nImprimer le certificat pour le fournisseur ?`)) _afPdf(`/api/achats/retenues/${ret.id}/certificat`);
    if (typeof loadFA === 'function') loadFA();
    afLoadPage();
  } catch (e) {
    if (!confirmerEspeces && /espèces/i.test(e.message)) {
      if (confirm(e.message + '\n\nConfirmer ce paiement en espèces ?')) return afPaySave(true);
      return;
    }
    toast('Erreur: ' + e.message, 'err', 8000);
  }
}

// ══════════════════════════════════════════════════════════════════
//  Supplier credit note window
// ══════════════════════════════════════════════════════════════════
async function afOpenAvoir(fournisseurId = null, faId = null) {
  _afEnsureModals();
  await _afFourns(true);
  if (!_af.mats) { try { _af.mats = await api('/api/materiaux') || []; } catch (e) { _af.mats = []; } }
  $('af-av-f').innerHTML = _afFournOpts(fournisseurId);
  $('af-av-ref').value = ''; $('af-av-motif').value = '';
  $('af-av-date').value = new Date().toISOString().slice(0, 10);
  $('af-av-lines').innerHTML = '';
  afAvoirAddLine();
  _af.avFa = faId;
  await afAvoirFactures();
  openModal('m-af-avoir');
}

async function afAvoirFactures() {
  const fid = $('af-av-f').value;
  let fas = [];
  if (fid) { try { fas = (await api('/api/achats/fa') || []).filter(f => String(f.fournisseur_id) === fid && !['ANNULEE', 'ANNULE'].includes(f.statut)); } catch (e) { /* */ } }
  $('af-av-fa').innerHTML = '<option value="">— Aucune (crédit fournisseur) —</option>' +
    fas.map(f => `<option value="${f.id}" ${+_af.avFa === +f.id ? 'selected' : ''}>${_afEsc(f.fa_numero || f.numero)} ${f.numero_fournisseur ? '(' + _afEsc(f.numero_fournisseur) + ')' : ''} — TTC ${_afN(f.montant_ttc)}</option>`).join('');
}

function afAvoirAddLine() {
  const tr = document.createElement('tr');
  tr.style.borderBottom = '1px solid var(--border)';
  tr.innerHTML = `<td ${_afTD()}><select class="af-avl-m" ${_afInp}><option value="">— Désignation libre —</option>${(_af.mats || []).map(m => `<option value="${m.id}">${_afEsc(m.code)} · ${_afEsc(m.nom)}</option>`).join('')}</select>
      <input type="text" class="af-avl-d" placeholder="Désignation (si libre)" ${_afInpS('margin-top:3px')}></td>
    <td ${_afTD()}><input type="number" class="af-avl-q" min="0" step="0.001" ${_afInp}></td>
    <td ${_afTD()}><input type="number" class="af-avl-p" min="0" step="0.001" ${_afInp}></td>
    <td ${_afTD()}><input type="number" class="af-avl-t" min="0" step="0.001" placeholder="défaut" ${_afInp}></td>
    <td ${_afTD()}><select class="af-avl-a" ${_afInp}><option value="AUCUN">Aucun retour (prix)</option><option value="RETOURNER">Renvoyée au fournisseur</option></select></td>
    <td ${_afTD()}><input type="text" class="af-avl-l" placeholder="optionnel" ${_afInp}></td>
    <td ${_afTD()}><button class="fbtn" style="color:var(--red)" onclick="this.closest('tr').remove()">✕</button></td>`;
  $('af-av-lines').appendChild(tr);
}

async function afAvoirSave() {
  const fid = parseInt($('af-av-f').value, 10);
  const motif = $('af-av-motif').value.trim();
  if (!fid || motif.length < 3) { toast('Fournisseur et motif obligatoires', 'err'); return; }
  const lignes = [...document.querySelectorAll('#af-av-lines tr')].map(tr => ({
    materiau_id: tr.querySelector('.af-avl-m').value ? parseInt(tr.querySelector('.af-avl-m').value, 10) : null,
    description: tr.querySelector('.af-avl-d').value.trim() || null,
    quantite: parseFloat(tr.querySelector('.af-avl-q').value) || 0,
    prix_unitaire_ht: parseFloat(tr.querySelector('.af-avl-p').value) || 0,
    taux_tva: tr.querySelector('.af-avl-t').value === '' ? null : parseFloat(tr.querySelector('.af-avl-t').value),
    action_stock: tr.querySelector('.af-avl-a').value,
    lot_numero: tr.querySelector('.af-avl-l').value.trim() || null,
  })).filter(l => l.quantite > 0);
  if (!lignes.length) { toast('Ajoutez une ligne avec quantité et prix', 'err'); return; }
  try {
    const a = await api('/api/achats/avoirs', 'POST', { fournisseur_id: fid, fa_id: $('af-av-fa').value ? parseInt($('af-av-fa').value, 10) : null,
      reference_fournisseur: $('af-av-ref').value.trim() || null, date_avoir: $('af-av-date').value || null, motif, lignes });
    _afInvalidate();
    closeModal('m-af-avoir');
    toast(`Avoir ${a.numero} : ${_afN(a.montant_ttc)} TTC${a.disponible > 0.001 ? ` · crédit ${_afN(a.disponible)}` : ''} ✓`, 'ok', 6000);
    if (typeof loadFA === 'function') loadFA();
    afLoadPage();
  } catch (e) { toast('Erreur: ' + e.message, 'err', 7000); }
}

// ══════════════════════════════════════════════════════════════════
//  Page "Règlements fournisseurs"
// ══════════════════════════════════════════════════════════════════
function afSetTab(t) { _af.tab = t; afLoadPage(); }

async function afLoadPage() {
  const box = $('af-page-body');
  if (!box) return;
  _afEnsureModals();
  const tabs = [['echeancier', 'Échéancier'], ['reglements', 'Règlements'], ['effets', 'Effets émis'], ['avoirs', 'Avoirs fournisseurs'],
    ['retenues', 'Retenues à la source'], ['balance', 'Balance fournisseurs']];
  $('af-tabs').innerHTML = tabs.map(([k, l]) => `<button class="btn ${_af.tab === k ? '' : 'btn-ghost'}" style="font-size:10px;padding:4px 10px" onclick="afSetTab('${k}')">${l}</button>`).join('');
  if (typeof apiInvalidate === 'function') apiInvalidate('/api/achats');
  box.innerHTML = '<div style="padding:16px;color:var(--muted)">Chargement…</div>';
  try {
    let h = '';
    const tbl = (head, rows, empty) => rows.length
      ? `<div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;font-size:11px"><thead><tr style="border-bottom:1px solid var(--border)">${head}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`
      : `<div style="padding:12px;color:var(--muted);font-size:11px">${empty}</div>`;
    const tr = (cells, dim) => `<tr style="border-bottom:1px solid var(--border);${dim ? 'opacity:.5' : ''}">${cells}</tr>`;
    if (_af.tab === 'echeancier') {
      const e = await api('/api/achats/echeancier?jours=90');
      h = `<div style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:10px">${e.semaines.map(s => `<div class="sec" style="padding:8px 12px;min-width:150px">
          <div style="font-size:9px;color:${s.semaine === 'En retard' ? 'var(--red)' : 'var(--muted)'}">${escapeHtml(s.semaine === 'En retard' ? 'EN RETARD' : 'SEMAINE DU ' + s.semaine)}</div>
          <div style="font-weight:700">${_afN(s.factures + s.effets)}</div><div style="font-size:9px;color:var(--muted)">factures ${_afN(s.factures)} · effets ${_afN(s.effets)}</div></div>`).join('')}</div>
        <div style="font-size:10px;color:var(--muted);margin:6px 0">FACTURES À PAYER (90 jours) — total ${_afN(e.total_factures)}</div>` +
        tbl(`<th ${_afTH()}>ÉCHÉANCE</th><th ${_afTH()}>FOURNISSEUR</th><th ${_afTH()}>FACTURE</th><th ${_afTH()}>N° FOURN.</th><th ${_afTH('text-align:right')}>RESTE</th><th ${_afTH()}></th>`,
          e.factures.map(f => tr(`<td ${_afTD(String(f.echeance) < new Date().toISOString().slice(0, 10) ? 'color:var(--red);font-weight:600' : '')}>${_afD(f.echeance)}</td>
            <td ${_afTD()}>${_afEsc(f.fournisseur_nom)}</td><td ${_afTD("font-family:'IBM Plex Mono',monospace")}>${_afEsc(f.numero)}</td><td ${_afTD()}>${_afEsc(f.numero_fournisseur || '—')}</td>
            <td ${_afTD('text-align:right;font-weight:600')}>${_afN(f.reste)}</td>
            <td ${_afTD('text-align:right')}><button class="btn btn-ghost" style="font-size:10px;padding:3px 8px;color:var(--green)" onclick="afOpenPaiement(${f.fournisseur_id},${f.id})">💶 Régler</button></td>`)),
          'Rien à payer dans les 90 prochains jours.') +
        `<div style="font-size:10px;color:var(--muted);margin:12px 0 6px">CHÈQUES ET TRAITES ÉMIS À DÉBITER — total ${_afN(e.total_effets)}</div>` +
        tbl(`<th ${_afTH()}>ÉCHÉANCE</th><th ${_afTH()}>FOURNISSEUR</th><th ${_afTH()}>MOYEN</th><th ${_afTH()}>N°</th><th ${_afTH()}>BANQUE</th><th ${_afTH('text-align:right')}>MONTANT</th>`,
          e.effets.map(x => tr(`<td ${_afTD()}>${_afD(x.echeance)}</td><td ${_afTD()}>${_afEsc(x.fournisseur_nom)}</td><td ${_afTD()}>${escapeHtml(x.methode)}</td><td ${_afTD()}>${_afEsc(x.reference)}</td><td ${_afTD()}>${_afEsc(x.banque || '')}</td><td ${_afTD('text-align:right')}>${_afN(x.montant)}</td>`)),
          'Aucun effet à débiter.');
    } else if (_af.tab === 'reglements') {
      const rows = await api('/api/achats/paiements') || [];
      h = tbl(`<th ${_afTH()}>N°</th><th ${_afTH()}>DATE</th><th ${_afTH()}>FOURNISSEUR</th><th ${_afTH()}>MOYENS</th><th ${_afTH()}>FACTURES</th><th ${_afTH('text-align:right')}>TOTAL</th><th ${_afTH('text-align:right')}>AVANCE</th><th ${_afTH()}></th>`,
        rows.map(p => tr(`<td ${_afTD("font-family:'IBM Plex Mono',monospace;font-weight:600")}>${escapeHtml(p.numero)}</td><td ${_afTD()}>${_afD(p.date_paiement)}</td>
          <td ${_afTD()}>${_afEsc(p.fournisseur_nom)}</td><td ${_afTD('font-size:10px')}>${_afEsc(p.moyens || '')}</td><td ${_afTD('font-size:10px')}>${_afEsc(p.factures || '—')}</td>
          <td ${_afTD('text-align:right;font-weight:600')}>${_afN(p.montant_total)}</td>
          <td ${_afTD(`text-align:right;color:${+p.disponible > 0.001 ? 'var(--accent)' : 'var(--muted)'}`)}>${p.statut === 'VALIDE' ? _afN(p.disponible) : 'Annulé'}</td>
          <td ${_afTD('white-space:nowrap;text-align:right')}>${p.statut === 'VALIDE' && +p.disponible > 0.001 ? `<button class="btn btn-ghost" style="font-size:10px;padding:3px 7px" onclick="afAffecterAvance(${p.id},${p.fournisseur_id},${escapeHtml(p.disponible)},'paiement')">Affecter</button>` : ''}
            ${p.statut === 'VALIDE' && _afChief() ? `<button class="btn btn-ghost" style="font-size:10px;padding:3px 7px;color:var(--red)" onclick="afAnnuler('/api/achats/paiements/${p.id}/annuler','le règlement ${escapeJs(p.numero)}')">◌</button>` : ''}</td>`, p.statut !== 'VALIDE')),
        'Aucun règlement fournisseur.');
    } else if (_af.tab === 'effets') {
      const rows = await api('/api/achats/effets?statut=') || [];
      const lbl = { EMIS: ['À débiter', '#F59E0B'], DEBITE: ['Débité', 'var(--green)'], REJETE: ['Rejeté', 'var(--red)'] };
      h = tbl(`<th ${_afTH()}>ÉCHÉANCE</th><th ${_afTH()}>FOURNISSEUR</th><th ${_afTH()}>MOYEN</th><th ${_afTH()}>N°</th><th ${_afTH()}>BANQUE</th><th ${_afTH('text-align:right')}>MONTANT</th><th ${_afTH()}>ÉTAT</th><th ${_afTH()}></th>`,
        rows.map(x => tr(`<td ${_afTD()}>${_afD(x.date_echeance)}</td><td ${_afTD()}>${_afEsc(x.fournisseur_nom)}</td><td ${_afTD()}>${escapeHtml(x.methode)}</td><td ${_afTD()}>${_afEsc(x.reference)}</td>
          <td ${_afTD()}>${_afEsc(x.banque || '')}</td><td ${_afTD('text-align:right;font-weight:600')}>${_afN(x.montant)}</td>
          <td ${_afTD(`color:${(lbl[x.statut] || [])[1]}`)}>${(lbl[x.statut] || [x.statut])[0]}${x.motif_rejet ? ` — ${_afEsc(x.motif_rejet)}` : ''}</td>
          <td ${_afTD('white-space:nowrap;text-align:right')}>${x.statut === 'EMIS' ? `<button class="btn btn-ghost" style="font-size:10px;padding:3px 7px;color:var(--green)" onclick="afEffet(${x.id},'DEBITE')">Débité</button>
            <button class="btn btn-ghost" style="font-size:10px;padding:3px 7px;color:var(--red)" onclick="afEffet(${x.id},'REJETE')">Rejeté</button>` : ''}</td>`)),
        'Aucun chèque ni traite émis.');
    } else if (_af.tab === 'avoirs') {
      const rows = await api('/api/achats/avoirs') || [];
      h = tbl(`<th ${_afTH()}>N°</th><th ${_afTH()}>DATE</th><th ${_afTH()}>FOURNISSEUR</th><th ${_afTH()}>RÉF. FOURN.</th><th ${_afTH()}>FACTURE</th><th ${_afTH()}>MOTIF</th><th ${_afTH('text-align:right')}>TTC</th><th ${_afTH('text-align:right')}>CRÉDIT DISPO</th><th ${_afTH()}></th>`,
        rows.map(a => tr(`<td ${_afTD("font-family:'IBM Plex Mono',monospace;font-weight:600")}>${escapeHtml(a.numero)}</td><td ${_afTD()}>${_afD(a.date_avoir)}</td><td ${_afTD()}>${_afEsc(a.fournisseur_nom)}</td>
          <td ${_afTD()}>${_afEsc(a.reference_fournisseur || '—')}</td><td ${_afTD()}>${_afEsc(a.fa_numero || '—')}</td>
          <td ${_afTD()}>${_afEsc(a.motif)}<div style="font-size:9px;color:var(--muted)">${escapeHtml((a.actions || '').replace('RETOURNER', 'renvoyé au fournisseur').replace('AUCUN', 'prix'))}</div></td>
          <td ${_afTD('text-align:right;font-weight:600')}>${_afN(a.montant_ttc)}</td><td ${_afTD(`text-align:right;color:${+a.disponible > 0.001 ? 'var(--accent)' : 'var(--muted)'}`)}>${a.statut === 'VALIDE' ? _afN(a.disponible) : 'Annulé'}</td>
          <td ${_afTD('white-space:nowrap;text-align:right')}>${a.statut === 'VALIDE' && +a.disponible > 0.001 ? `<button class="btn btn-ghost" style="font-size:10px;padding:3px 7px" onclick="afAffecterAvance(${a.id},${a.fournisseur_id},${escapeHtml(a.disponible)},'avoir')">Affecter</button>` : ''}
            ${a.statut === 'VALIDE' && _afChief() ? `<button class="btn btn-ghost" style="font-size:10px;padding:3px 7px;color:var(--red)" onclick="afAnnuler('/api/achats/avoirs/${a.id}/annuler','l\\'avoir ${escapeJs(a.numero)}')">◌</button>` : ''}</td>`, a.statut !== 'VALIDE')),
        'Aucun avoir fournisseur.');
    } else if (_af.tab === 'retenues') {
      const d = new Date();
      const r = await api(`/api/achats/retenues?year=${_af.rsY || d.getFullYear()}&month=${_af.rsM || d.getMonth() + 1}`);
      h = `<div style="display:flex;gap:8px;align-items:center;margin-bottom:8px;font-size:11px">Mois
          <input type="month" value="${_af.rsY || d.getFullYear()}-${String(_af.rsM || d.getMonth() + 1).padStart(2, '0')}" onchange="const [y,m]=this.value.split('-');_af.rsY=+y;_af.rsM=+m;afLoadPage()" ${_afInpS('width:160px')}>
          <b>Total à déclarer : ${_afN(r.total)} TND</b></div>` +
        tbl(`<th ${_afTH()}>CERTIFICAT</th><th ${_afTH()}>DATE</th><th ${_afTH()}>FOURNISSEUR</th><th ${_afTH()}>MF</th><th ${_afTH()}>FACTURE</th><th ${_afTH('text-align:right')}>BASE</th><th ${_afTH()}>TAUX</th><th ${_afTH('text-align:right')}>RETENUE</th><th ${_afTH()}></th>`,
          r.retenues.map(x => tr(`<td ${_afTD("font-family:'IBM Plex Mono',monospace")}>${escapeHtml(x.numero_certificat)}</td><td ${_afTD()}>${_afD(x.date_paiement)}</td><td ${_afTD()}>${_afEsc(x.fournisseur_nom)}</td>
            <td ${_afTD()}>${_afEsc(x.matricule_fiscal || '—')}</td><td ${_afTD()}>${_afEsc(x.numero_fournisseur || x.fa_numero)}</td><td ${_afTD('text-align:right')}>${_afN(x.base)}</td>
            <td ${_afTD()}>${+x.taux} %</td><td ${_afTD('text-align:right;font-weight:600')}>${_afN(x.montant)}</td>
            <td ${_afTD()}><button class="btn btn-ghost" style="font-size:10px;padding:3px 7px" onclick="_afPdf('/api/achats/retenues/${x.id}/certificat')">🖨 Certificat</button></td>`)),
          'Aucune retenue ce mois-ci.');
    } else {
      const b = await api('/api/achats/balance-fournisseurs');
      h = tbl(`<th ${_afTH()}>FOURNISSEUR</th><th ${_afTH()}>NB</th><th ${_afTH('text-align:right')}>DÛ</th><th ${_afTH('text-align:right')}>NON ÉCHU</th><th ${_afTH('text-align:right')}>1-30 J</th><th ${_afTH('text-align:right')}>31-60 J</th><th ${_afTH('text-align:right;color:var(--red)')}>60+ J</th><th ${_afTH()}></th>`,
        b.fournisseurs.map(f => tr(`<td ${_afTD('font-weight:600')}>${_afEsc(f.fournisseur_nom)}</td><td ${_afTD()}>${f.nb_factures}</td><td ${_afTD('text-align:right;font-weight:600')}>${_afN(f.du)}</td>
          <td ${_afTD('text-align:right')}>${_afN(f.non_echu)}</td><td ${_afTD('text-align:right')}>${_afN(f.j_1_30)}</td><td ${_afTD('text-align:right')}>${_afN(f.j_31_60)}</td><td ${_afTD('text-align:right;color:var(--red)')}>${_afN(f.j_60_plus)}</td>
          <td ${_afTD('white-space:nowrap;text-align:right')}><button class="btn btn-ghost" style="font-size:10px;padding:3px 7px;color:var(--green)" onclick="afOpenPaiement(${f.fournisseur_id})">💶 Régler</button>
            <button class="btn btn-ghost" style="font-size:10px;padding:3px 7px" onclick="afReleve(${f.fournisseur_id},'${_afEsc(f.fournisseur_nom).replace(/'/g, "\\'")}')">Relevé</button></td>`))
          .concat([tr(`<td ${_afTD('font-weight:700')}>TOTAL</td><td></td><td ${_afTD('text-align:right;font-weight:700')}>${_afN(b.totals.du)}</td><td ${_afTD('text-align:right')}>${_afN(b.totals.non_echu)}</td><td ${_afTD('text-align:right')}>${_afN(b.totals.j_1_30)}</td><td ${_afTD('text-align:right')}>${_afN(b.totals.j_31_60)}</td><td ${_afTD('text-align:right;color:var(--red)')}>${_afN(b.totals.j_60_plus)}</td><td></td>`)]),
        'Aucune dette fournisseur.');
    }
    box.innerHTML = h;
  } catch (e) { box.innerHTML = `<div style="color:var(--red);font-size:11px">${_afEsc(e.message)}</div>`; }
}

async function afEffet(lid, statut) {
  let motif = null;
  if (statut === 'REJETE') {
    motif = prompt('Motif du rejet par la banque (le fournisseur redevient créancier de ce montant) :');
    if (!motif || motif.trim().length < 3) return;
  } else if (!confirm('Marquer comme débité par la banque ?')) return;
  try {
    await api(`/api/achats/paiements/lignes/${lid}/effet`, 'PUT', { statut, motif });
    _afInvalidate(); toast('Effet mis à jour ✓'); afLoadPage();
  } catch (e) { toast('Erreur: ' + e.message, 'err', 6000); }
}

async function afAffecterAvance(id, fid, dispo, kind) {
  let fas = [];
  try { fas = (await api('/api/achats/fa') || []).filter(f => +f.fournisseur_id === +fid && !['PAYEE', 'ANNULEE', 'ANNULE'].includes(f.statut) && (+f.montant_ttc - (+f.montant_paye || 0)) > 0.0005); } catch (e) { /* */ }
  if (!fas.length) { toast('Aucune facture ouverte chez ce fournisseur', 'err'); return; }
  const pick = prompt(`Disponible : ${_afN(dispo)} TND\nAffecter à :\n\n${fas.map((f, i) => `${i + 1}. ${f.fa_numero || f.numero} — reste ${_afN(+f.montant_ttc - (+f.montant_paye || 0))}`).join('\n')}\n\nNuméro de ligne :`, '1');
  const f = fas[parseInt(pick, 10) - 1];
  if (!f) return;
  const m = Math.min(+dispo, +f.montant_ttc - (+f.montant_paye || 0));
  try {
    await api(kind === 'avoir' ? `/api/achats/avoirs/${id}/affecter` : `/api/achats/paiements/${id}/affecter`, 'POST', { fa_id: f.id, montant: +m.toFixed(3) });
    _afInvalidate(); toast(`${_afN(m)} TND affectés ✓`); afLoadPage();
  } catch (e) { toast('Erreur: ' + e.message, 'err', 6000); }
}

async function afAnnuler(url, label) {
  const motif = prompt(`Annuler ${label} ?\n\nMotif (obligatoire) :`);
  if (!motif || motif.trim().length < 3) return;
  try { await api(url, 'POST', { motif: motif.trim() }); _afInvalidate(); toast('Annulé ✓'); afLoadPage(); if (typeof loadFA === 'function') loadFA(); }
  catch (e) { toast('Erreur: ' + e.message, 'err', 7000); }
}

async function afReleve(fid, nom) {
  _afEnsureModals();
  $('af-rel-title').textContent = `RELEVÉ — ${nom}`;
  $('af-rel-body').innerHTML = 'Chargement…';
  openModal('m-af-releve');
  try {
    const [r, s] = await Promise.all([api(`/api/fournisseurs/${fid}/releve`), api(`/api/fournisseurs/${fid}/situation`)]);
    const lab = t => ({ FACTURE: 'Facture', AVOIR: 'Avoir' }[t] || t.replace('REGLEMENT_', 'Règlement ').replace('REJET_', 'Rejet '));
    $('af-rel-body').innerHTML = `<div style="display:flex;gap:16px;flex-wrap:wrap;font-size:11px;margin-bottom:8px">
        <span>Facturé <b>${_afN(s.facture)}</b></span><span>Payé <b>${_afN(s.paye)}</b></span><span>Avoirs <b>${_afN(s.avoirs)}</b></span>
        <span>Retenues <b>${_afN(s.retenues)}</b></span><span>Dû <b>${_afN(s.du)}</b></span><span style="color:var(--red)">Échu <b>${_afN(s.echu)}</b></span>
        <span>Effets en circulation <b>${_afN(s.effets_en_circulation)}</b></span><span style="color:var(--accent)">Avances <b>${_afN(s.avances)}</b></span></div>
      <table style="width:100%;border-collapse:collapse;font-size:11px"><thead><tr style="border-bottom:1px solid var(--border)">
        <th ${_afTH()}>DATE</th><th ${_afTH()}>MOUVEMENT</th><th ${_afTH()}>N°</th><th ${_afTH()}>RÉF.</th><th ${_afTH('text-align:right')}>FACTURÉ</th><th ${_afTH('text-align:right')}>RÉGLÉ</th><th ${_afTH('text-align:right')}>SOLDE</th></tr></thead>
      <tbody>${r.mouvements.map(m => `<tr style="border-bottom:1px solid var(--border)"><td ${_afTD()}>${_afD(m.d)}</td><td ${_afTD()}>${lab(m.type)}</td>
        <td ${_afTD("font-family:'IBM Plex Mono',monospace")}>${_afEsc(m.ref)}</td><td ${_afTD()}>${_afEsc(m.ref2 || '')}</td>
        <td ${_afTD('text-align:right')}>${+m.debit ? _afN(m.debit) : ''}</td><td ${_afTD('text-align:right')}>${+m.credit ? _afN(m.credit) : ''}</td>
        <td ${_afTD('text-align:right;font-weight:600')}>${_afN(m.solde)}</td></tr>`).join('')}</tbody></table>
      <div style="text-align:right;margin-top:8px;font-size:12px">Solde : <b>${_afN(r.solde)} TND</b> ${r.solde < 0 ? '(avance chez le fournisseur)' : '(à payer)'}</div>`;
  } catch (e) { $('af-rel-body').innerHTML = `<div style="color:var(--red)">${_afEsc(e.message)}</div>`; }
}

// ══════════════════════════════════════════════════════════════════
//  Page "Demandes de prix"
// ══════════════════════════════════════════════════════════════════
async function afLoadDP() {
  const box = $('af-dp-list');
  if (!box) return;
  try {
    if (typeof apiInvalidate === 'function') apiInvalidate('/api/achats/demandes-prix');
    const rows = await api('/api/achats/demandes-prix') || [];
    const st = { OUVERTE: ['Ouverte', '#F59E0B'], COMMANDEE: ['Commandée', 'var(--green)'], ANNULEE: ['Annulée', 'var(--muted)'] };
    box.innerHTML = rows.length ? `<table style="width:100%;border-collapse:collapse;font-size:11px"><thead><tr style="border-bottom:1px solid var(--border)">
      <th ${_afTH()}>N°</th><th ${_afTH()}>DATE</th><th ${_afTH()}>OBJET</th><th ${_afTH()}>FOURNISSEURS</th><th ${_afTH()}>LIGNES</th><th ${_afTH()}>RÉPONSES</th><th ${_afTH()}>LIMITE</th><th ${_afTH()}>STATUT</th><th></th></tr></thead>
      <tbody>${rows.map(d => `<tr style="border-bottom:1px solid var(--border)">
        <td ${_afTD("font-family:'IBM Plex Mono',monospace;font-weight:600")}>${escapeHtml(d.numero)}</td><td ${_afTD()}>${_afD(d.date_demande)}</td><td ${_afTD()}>${_afEsc(d.objet || '—')}</td>
        <td ${_afTD('font-size:10px')}>${_afEsc(d.fournisseurs || '')}</td><td ${_afTD()}>${d.nb_lignes}</td><td ${_afTD()}>${d.nb_reponses} / ${d.nb_fournisseurs}</td>
        <td ${_afTD()}>${_afD(d.date_limite)}</td><td ${_afTD(`color:${(st[d.statut] || [])[1]}`)}>${(st[d.statut] || [d.statut])[0]}</td>
        <td ${_afTD('text-align:right')}><button class="btn btn-ghost" style="font-size:10px;padding:3px 8px" onclick="afOpenDP(${d.id})">👁 Ouvrir / comparer</button></td></tr>`).join('')}</tbody></table>`
      : '<div style="padding:16px;color:var(--muted);font-size:11px">Aucune demande de prix. Demandez les prix de vos tôles, profilés et consommables à plusieurs fournisseurs, puis commandez le meilleur.</div>';
  } catch (e) { box.innerHTML = `<div style="color:var(--red)">${_afEsc(e.message)}</div>`; }
}

async function afNewDP() {
  _afEnsureModals();
  await _afFourns(true);
  if (!_af.mats) { try { _af.mats = await api('/api/materiaux') || []; } catch (e) { _af.mats = []; } }
  _af.dp = null;
  $('af-dp-title').textContent = 'NOUVELLE DEMANDE DE PRIX';
  $('af-dp-body').innerHTML = `<div class="row2">
      <div class="fg"><label>Objet</label><input type="text" id="af-dp-objet" placeholder="Charpente hangar client X, tôles pour cuves…"></div>
      <div class="fg"><label>Réponse attendue avant</label><input type="date" id="af-dp-limite"></div></div>
    <div class="fg"><label>Fournisseurs consultés *</label><div style="display:flex;gap:10px;flex-wrap:wrap;max-height:120px;overflow:auto;padding:6px;border:1px solid var(--border);border-radius:4px">
      ${(_af.fourns || []).filter(f => f.actif !== false).map(f => `<label style="font-size:11px;display:flex;gap:4px;align-items:center"><input type="checkbox" class="af-dp-f" value="${f.id}" style="width:auto"> ${_afEsc(f.nom)}</label>`).join('')}</div></div>
    <table style="width:100%;border-collapse:collapse;font-size:11px"><thead><tr style="border-bottom:1px solid var(--border)">
      <th ${_afTH()}>MATÉRIAU</th><th ${_afTH()}>DÉSIGNATION (si libre)</th><th ${_afTH('width:100px')}>QTÉ</th><th ${_afTH('width:80px')}>UNITÉ</th><th></th></tr></thead><tbody id="af-dp-lines"></tbody></table>
    <button class="btn btn-ghost btn-sm" onclick="afDPAddLine()">+ Ligne</button>
    <div class="fg"><label>Notes pour les fournisseurs</label><textarea id="af-dp-notes" rows="2" placeholder="Nuance, norme, certificat matière 3.1 exigé…"></textarea></div>`;
  $('af-dp-foot').innerHTML = `<button class="btn btn-ghost" onclick="closeModal('m-af-dp')">Annuler</button><button class="btn" onclick="afSaveDP()">✓ Créer la demande</button>`;
  afDPAddLine();
  openModal('m-af-dp');
}

function afDPAddLine() {
  const tr = document.createElement('tr');
  tr.innerHTML = `<td ${_afTD()}><select class="af-dpl-m" ${_afInp}><option value="">— Libre —</option>${(_af.mats || []).map(m => `<option value="${m.id}">${_afEsc(m.code)} · ${_afEsc(m.nom)}</option>`).join('')}</select></td>
    <td ${_afTD()}><input type="text" class="af-dpl-d" ${_afInp}></td><td ${_afTD()}><input type="number" class="af-dpl-q" min="0" step="0.001" ${_afInp}></td>
    <td ${_afTD()}><input type="text" class="af-dpl-u" placeholder="kg, m, pcs" ${_afInp}></td><td ${_afTD()}><button class="fbtn" style="color:var(--red)" onclick="this.closest('tr').remove()">✕</button></td>`;
  $('af-dp-lines').appendChild(tr);
}

async function afSaveDP() {
  const fournisseur_ids = [...document.querySelectorAll('.af-dp-f')].filter(c => c.checked).map(c => parseInt(c.value, 10));
  const lignes = [...document.querySelectorAll('#af-dp-lines tr')].map(tr => ({
    materiau_id: tr.querySelector('.af-dpl-m').value ? parseInt(tr.querySelector('.af-dpl-m').value, 10) : null,
    description: tr.querySelector('.af-dpl-d').value.trim() || null, quantite: parseFloat(tr.querySelector('.af-dpl-q').value) || 0,
    unite: tr.querySelector('.af-dpl-u').value.trim() || null })).filter(l => l.quantite > 0 && (l.materiau_id || l.description));
  if (!fournisseur_ids.length || !lignes.length) { toast('Au moins un fournisseur et une ligne', 'err'); return; }
  try {
    const d = await api('/api/achats/demandes-prix', 'POST', { objet: $('af-dp-objet').value || null, date_limite: $('af-dp-limite').value || null,
      notes: $('af-dp-notes').value || null, fournisseur_ids, lignes });
    toast(`Demande ${d.numero} créée ✓ — imprimez-la pour chaque fournisseur`);
    afLoadDP();
    afOpenDP(d.id);
  } catch (e) { toast('Erreur: ' + e.message, 'err'); }
}

async function afOpenDP(id) {
  _afEnsureModals();
  let d;
  try { if (typeof apiInvalidate === 'function') apiInvalidate('/api/achats/demandes-prix'); d = await api(`/api/achats/demandes-prix/${id}`); }
  catch (e) { toast('Erreur: ' + e.message, 'err'); return; }
  _af.dp = d;
  const open = d.statut === 'OUVERTE';
  $('af-dp-title').textContent = `DEMANDE DE PRIX ${d.numero}${d.objet ? ' — ' + d.objet : ''}`;
  const fs = d.fournisseurs;
  $('af-dp-body').innerHTML = `<div style="font-size:10px;color:var(--muted);margin-bottom:6px">Saisissez les prix unitaires HT reçus de chaque fournisseur. Le moins cher par ligne est surligné et proposé à la commande${open ? ' (vous pouvez choisir un autre fournisseur par ligne)' : ''}.</div>
    <div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;font-size:11px"><thead><tr style="border-bottom:1px solid var(--border)">
      <th ${_afTH()}>ARTICLE</th><th ${_afTH()}>QTÉ</th>${fs.map(f => `<th ${_afTH('text-align:center')}>${_afEsc(f.nom)}<div style="font-weight:400">${f.date_reponse ? 'répondu ' + _afD(f.date_reponse) : 'en attente'}</div>
        <button class="btn btn-ghost" style="font-size:9px;padding:2px 6px;margin-top:2px" onclick="_afPdf('/api/achats/demandes-prix/${d.id}/pdf?fournisseur_id=${f.fournisseur_id}')">🖨 Demande</button></th>`).join('')}
      <th ${_afTH()}>DERNIER PRIX PAYÉ</th>${open ? `<th ${_afTH()}>COMMANDER CHEZ</th>` : ''}</tr></thead>
    <tbody>${d.lignes.map(l => `<tr style="border-bottom:1px solid var(--border)"><td ${_afTD()}>${_afEsc(l.description)}</td><td ${_afTD()}>${_afQ(l.quantite)} ${_afEsc(l.unite || '')}</td>
      ${fs.map(f => { const o = l.offres[String(f.fournisseur_id)]; const best = +l.meilleur_fournisseur_id === +f.fournisseur_id;
        return `<td ${_afTD(`text-align:center;${best ? 'background:rgba(34,197,94,.12)' : ''}`)}>${open
          ? `<input type="number" class="af-of" data-l="${l.id}" data-f="${f.fournisseur_id}" min="0" step="0.001" value="${o ? +o.prix_unitaire : ''}" placeholder="P.U." ${_afInpS('width:90px')}>
             <input type="number" class="af-of-d" data-l="${l.id}" data-f="${f.fournisseur_id}" min="0" step="1" value="${escapeHtml(o && o.delai_jours != null ? o.delai_jours : '')}" placeholder="délai j" ${_afInpS('width:70px;margin-top:2px')}>`
          : (o ? `${_afN(o.prix_unitaire)}${o.delai_jours != null ? `<div style="font-size:9px;color:var(--muted)">${escapeHtml(o.delai_jours)} j</div>` : ''}` : '—')}</td>`; }).join('')}
      <td ${_afTD('color:var(--muted)')}>${l.dernier_prix_min != null ? _afN(l.dernier_prix_min) : '—'}</td>
      ${open ? `<td ${_afTD()}><select class="af-ch" data-l="${l.id}" ${_afInp}><option value="">— meilleur —</option>${fs.map(f => `<option value="${f.fournisseur_id}">${_afEsc(f.nom)}</option>`).join('')}</select></td>` : ''}</tr>`).join('')}
      <tr><td ${_afTD('font-weight:700')}>TOTAL</td><td></td>${fs.map(f => `<td ${_afTD('text-align:center;font-weight:600')}>${f.nb_lignes_offertes ? _afN(f.total_offre) + (f.complet ? '' : '<div style="font-size:9px;color:var(--muted)">partiel</div>') : '—'}</td>`).join('')}
      <td ${_afTD()}>Meilleur : <b>${_afN(d.total_meilleur)}</b></td>${open ? '<td></td>' : ''}</tr></tbody></table></div>
    ${d.bcs.length ? `<div style="margin-top:10px;font-size:11px">Bons de commande : ${d.bcs.map(b => `<b>${_afEsc(b.numero)}</b> ${_afEsc(b.fournisseur)} (${_afN(b.montant_total)} HT, ${b.statut})`).join(' · ')}</div>` : ''}`;
  $('af-dp-foot').innerHTML = `<button class="btn btn-ghost" onclick="closeModal('m-af-dp')">Fermer</button>` + (open ? `
    <button class="btn btn-ghost" style="color:var(--red)" onclick="afAnnulerDP(${d.id})">◌ Annuler la demande</button>
    <button class="btn btn-ghost" onclick="afSaveOffres()">💾 Enregistrer les offres</button>
    <button class="btn" style="background:var(--green)" onclick="afCommanderDP()">🛒 Passer les commandes</button>` : '');
  openModal('m-af-dp');
}

async function afSaveOffres(silent = false) {
  const d = _af.dp;
  for (const f of d.fournisseurs) {
    const offres = [...document.querySelectorAll(`.af-of[data-f="${f.fournisseur_id}"]`)].map(i => {
      const dl = document.querySelector(`.af-of-d[data-f="${f.fournisseur_id}"][data-l="${i.dataset.l}"]`);
      return { ligne_id: parseInt(i.dataset.l, 10), prix_unitaire: i.value === '' ? null : parseFloat(i.value),
               delai_jours: dl && dl.value !== '' ? parseInt(dl.value, 10) : null };
    });
    const had = d.lignes.some(l => l.offres[String(f.fournisseur_id)]);
    if (!offres.some(o => o.prix_unitaire != null) && !had) continue;
    await api(`/api/achats/demandes-prix/${d.id}/offres`, 'PUT', { fournisseur_id: f.fournisseur_id, offres });
  }
  if (!silent) { toast('Offres enregistrées ✓'); afOpenDP(d.id); }
}

async function afCommanderDP() {
  const d = _af.dp;
  try {
    await afSaveOffres(true);
    const choix = [...document.querySelectorAll('.af-ch')].filter(s => s.value).map(s => ({ ligne_id: parseInt(s.dataset.l, 10), fournisseur_id: parseInt(s.value, 10) }));
    if (!confirm('Créer un bon de commande (brouillon) par fournisseur retenu, avec les prix offerts ?')) return;
    const r = await api(`/api/achats/demandes-prix/${d.id}/commander`, 'POST', { choix: choix.length ? choix : null });
    toast(`BC créés : ${r.bcs.map(b => b.numero + ' (' + b.fournisseur + ')').join(', ')}${r.non_commandees.length ? ` — sans offre : ${r.non_commandees.join(', ')}` : ''} ✓`, 'ok', 8000);
    _afInvalidate();
    afLoadDP(); afOpenDP(d.id);
  } catch (e) { toast('Erreur: ' + e.message, 'err', 7000); }
}

async function afAnnulerDP(id) {
  if (!confirm('Annuler cette demande de prix ?')) return;
  try { await api(`/api/achats/demandes-prix/${id}/annuler`, 'POST', {}); closeModal('m-af-dp'); afLoadDP(); } catch (e) { toast(e.message, 'err'); }
}

// ══════════════════════════════════════════════════════════════════
//  Supplier form: terms, VAT, withholding
// ══════════════════════════════════════════════════════════════════
(function wrapFournisseurForm() {
  if (typeof _collectFournisseurPayload !== 'function') return;
  const origCollect = _collectFournisseurPayload;
  window._collectFournisseurPayload = function () {
    const p = origCollect();
    const v = id => $(id)?.value;
    p.delai_paiement_jours = v('f-delai') === '' || v('f-delai') == null ? null : parseInt(v('f-delai'), 10);
    p.tva_defaut = v('f-tva') === '' || v('f-tva') == null ? null : parseFloat(v('f-tva'));
    p.soumis_retenue = !!$('f-retenue')?.checked;
    p.taux_retenue = v('f-taux-ret') === '' || v('f-taux-ret') == null ? null : parseFloat(v('f-taux-ret'));
    return p;
  };
  if (typeof openEditFournisseur === 'function') {
    const origEdit = openEditFournisseur;
    window.openEditFournisseur = async function (id) {
      await origEdit(id);
      try {
        const f = await api(`/api/fournisseurs/${id}`);
        if ($('f-delai')) $('f-delai').value = f.delai_paiement_jours ?? '';
        if ($('f-tva')) $('f-tva').value = f.tva_defaut ?? '';
        if ($('f-retenue')) $('f-retenue').checked = !!f.soumis_retenue;
        if ($('f-taux-ret')) $('f-taux-ret').value = f.taux_retenue ?? '';
      } catch (e) { /* */ }
    };
  }
  if (typeof _resetFournisseurModal === 'function') {
    const origReset = _resetFournisseurModal;
    window._resetFournisseurModal = function () {
      origReset();
      ['f-delai', 'f-tva', 'f-taux-ret'].forEach(id => { if ($(id)) $(id).value = ''; });
      if ($('f-retenue')) $('f-retenue').checked = false;
    };
  }
})();

window.pageLoaders = window.pageLoaders || {};
window.pageLoaders['reglements-fournisseurs'] = () => { afLoadPage(); };
window.pageLoaders['demandes-prix'] = () => { afLoadDP(); };
