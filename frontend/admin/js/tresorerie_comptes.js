// ── TRÉSORERIE : comptes, journal, virements, arrêtés de caisse,
//    rapprochement bancaire, échéancier, période clôturée ─────────────────
// Page "Comptes & Caisse". Payments recorded anywhere in SOFEM appear here
// automatically (the server derives the movements); this page adds what only
// treasury knows: transfers, cash counts, bank charges, bank statements.

const _tc = { tab: 'comptes', comptes: [], compte: null, du: null, au: null };

function _tcEsc(s) { return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
function _tcN(v) { return (Number(v) || 0).toLocaleString('fr-FR', { minimumFractionDigits: 3, maximumFractionDigits: 3 }); }
function _tcD(v) { return v ? escapeHtml(String(v).slice(0, 10)) : '—'; }
const _tcInpS = (x = '') => `style="padding:6px;border:1px solid var(--border);border-radius:4px;background:var(--bg);color:var(--text);font-size:11px;${x}"`;
const _tcInp = _tcInpS();
const _tcTH = (x = '') => `style="padding:6px;text-align:left;color:var(--muted);font-size:9px;${x}"`;
const _tcTD = (x = '') => `style="padding:6px;${x}"`;
function _tcChief() { return typeof cfIsChief === 'function' ? cfIsChief() : true; }
function _tcInv() { if (typeof apiInvalidate === 'function') apiInvalidate('/api/tresorerie'); }
const _TC_CAT = { REGLEMENT_CLIENT: 'Règlement client', REGLEMENT_FOURNISSEUR: 'Règlement fournisseur', REMBOURSEMENT_CLIENT: 'Remboursement client',
  VIREMENT: 'Virement interne', ECART_CAISSE: 'Écart de caisse', FRAIS_BANCAIRES: 'Frais bancaires', AGIOS: 'Agios', INTERETS: 'Intérêts',
  APPORT: 'Apport', PRELEVEMENT: 'Prélèvement', IMPOTS: 'Impôts et taxes', SALAIRES: 'Salaires', CHARGES: 'Charges', AUTRE: 'Autre' };

function _tcCompteOpts(sel, type = null, withEmpty = false) {
  return (withEmpty ? '<option value="">— Compte par défaut —</option>' : '') + _tc.comptes.filter(c => c.actif && (!type || c.type === type))
    .map(c => `<option value="${c.id}" ${+sel === +c.id ? 'selected' : ''}>${c.type === 'CAISSE' ? '💵' : '🏦'} ${_tcEsc(c.nom)}</option>`).join('');
}

async function tcLoadComptes() {
  _tcInv();
  const r = await api('/api/tresorerie/comptes');
  _tc.comptes = r.comptes || [];
  return r;
}

function tcSetTab(t) { _tc.tab = t; tcLoadPage(); }

async function tcLoadPage() {
  const body = $('tc-body');
  if (!body) return;
  const tabs = [['comptes', 'Comptes'], ['journal', 'Journal'], ['virements', 'Virements internes'], ['arretes', 'Arrêtés de caisse'],
    ['rappro', 'Rapprochement bancaire'], ['echeancier', 'Échéancier'], ['periode', 'Période clôturée']];
  $('tc-tabs').innerHTML = tabs.map(([k, l]) => `<button class="btn ${_tc.tab === k ? '' : 'btn-ghost'}" style="font-size:10px;padding:4px 10px" onclick="tcSetTab('${k}')">${l}</button>`).join('');
  body.innerHTML = '<div style="padding:16px;color:var(--muted)">Chargement…</div>';
  try {
    const r = await tcLoadComptes();
    if (!_tc.compte || !_tc.comptes.some(c => c.id === _tc.compte)) _tc.compte = (_tc.comptes.find(c => c.actif && c.type === 'BANQUE') || _tc.comptes[0] || {}).id;
    const h = await ({ comptes: () => _tcComptes(r), journal: _tcJournal, virements: _tcVirements, arretes: _tcArretes,
      rappro: _tcRappro, echeancier: _tcEcheancier, periode: _tcPeriode })[_tc.tab]();
    body.innerHTML = h;
  } catch (e) { body.innerHTML = `<div style="color:var(--red);font-size:11px">${_tcEsc(e.message)}</div>`; }
}

// ── Comptes ───────────────────────────────────────────────────────
function _tcComptes(r) {
  const card = c => `<div class="sec" style="padding:12px;min-width:230px;flex:1;${c.actif ? '' : 'opacity:.5'}">
      <div style="display:flex;justify-content:space-between;align-items:flex-start">
        <div><div style="font-size:9px;color:var(--muted);letter-spacing:.5px">${c.type === 'CAISSE' ? '💵 CAISSE' : '🏦 ' + _tcEsc(c.banque_nom || 'BANQUE')}${escapeHtml(c.par_defaut ? ' · par défaut' : '')}</div>
          <div style="font-weight:700;margin-top:2px">${_tcEsc(c.nom)}</div>${c.rib ? `<div style="font-size:9px;color:var(--muted);font-family:'IBM Plex Mono',monospace">RIB ${_tcEsc(c.rib)}</div>` : ''}</div>
        ${_tcChief() ? `<button class="fbtn" onclick="tcEditCompte(${c.id})" title="Modifier">✎</button>` : ''}</div>
      <div style="font-size:20px;font-weight:700;margin-top:8px;color:${+c.solde < 0 ? 'var(--red)' : 'var(--text)'}">${_tcN(c.solde)} <span style="font-size:11px;font-weight:400;color:var(--muted)">TND</span></div>
      <div style="font-size:9px;color:var(--muted)">ouvert le ${_tcD(c.date_ouverture)} à ${_tcN(c.solde_initial)}${c.type === 'BANQUE' ? ` · ${escapeHtml(c.non_rapproches)} non rapproché(s)` : (c.dernier_arrete ? ` · dernier arrêté ${_tcD(c.dernier_arrete)}` : ' · aucun arrêté')}</div>
      <div style="margin-top:8px;display:flex;gap:4px;flex-wrap:wrap">
        <button class="btn btn-ghost" style="font-size:10px;padding:3px 8px" onclick="_tc.compte=${c.id};tcSetTab('journal')">Journal</button>
        ${c.type === 'CAISSE' ? `<button class="btn btn-ghost" style="font-size:10px;padding:3px 8px" onclick="_tc.compte=${c.id};tcSetTab('arretes')">Arrêté</button>`
          : `<button class="btn btn-ghost" style="font-size:10px;padding:3px 8px" onclick="_tc.compte=${c.id};tcSetTab('rappro')">Rapprocher</button>`}
      </div></div>`;
  return `<div style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:10px">
      <div class="sec" style="padding:12px;min-width:200px"><div style="font-size:9px;color:var(--muted)">TOTAL DISPONIBLE</div>
        <div style="font-size:22px;font-weight:700;color:var(--green)">${_tcN(r.total)}</div>
        <div style="font-size:10px;color:var(--muted)">banques ${_tcN(r.total_banque)} · caisses ${_tcN(r.total_caisse)}</div>
        ${r.periode_cloturee_au ? `<div style="font-size:10px;color:#F59E0B;margin-top:4px">🔒 Clôturé jusqu'au ${escapeHtml(r.periode_cloturee_au)}</div>` : ''}</div>
      ${_tc.comptes.map(card).join('')}</div>
    <div style="display:flex;gap:6px;flex-wrap:wrap">
      ${_tcChief() ? `<button class="btn" onclick="tcEditCompte()">+ Compte (caisse ou banque)</button>
        <button class="btn btn-ghost" onclick="tcNewMouvement()">+ Mouvement (frais, agios, apport…)</button>` : ''}
      <button class="btn btn-ghost" onclick="tcSetTab('virements')">⇄ Virement / versement</button></div>
    <div style="font-size:10px;color:var(--muted);margin-top:10px">Les encaissements clients, règlements fournisseurs, remboursements et chèques/traites encaissés apparaissent ici automatiquement.
      Un chèque client compte quand il est encaissé ; un chèque émis quand la banque le débite ; un document annulé ou impayé est contrepassé.</div>`;
}

async function tcEditCompte(id = null) {
  const c = id ? _tc.comptes.find(x => x.id === id) : { type: 'BANQUE', solde_initial: 0, date_ouverture: new Date().toISOString().slice(0, 10), actif: true };
  let banques = [];
  try { banques = await api('/api/tresorerie/banques') || []; } catch (e) { /* */ }
  _tcModal(id ? `MODIFIER — ${c.nom}` : 'NOUVEAU COMPTE', `
    <div class="row2"><div class="fg"><label>Type</label><select id="tc-c-type" ${_tcInp} onchange="document.getElementById('tc-c-bq').style.display=this.value==='BANQUE'?'':'none'">
        <option value="BANQUE" ${c.type === 'BANQUE' ? 'selected' : ''}>Banque</option><option value="CAISSE" ${c.type === 'CAISSE' ? 'selected' : ''}>Caisse</option></select></div>
      <div class="fg"><label>Code *</label><input id="tc-c-code" value="${_tcEsc(c.code || '')}" ${_tcInp}></div></div>
    <div class="fg"><label>Nom *</label><input id="tc-c-nom" value="${_tcEsc(c.nom || '')}" placeholder="BIAT agence Sfax, Caisse atelier…" ${_tcInp}></div>
    <div class="row2" id="tc-c-bq" style="${c.type === 'BANQUE' ? '' : 'display:none'}"><div class="fg"><label>Banque</label><select id="tc-c-banque" ${_tcInp}><option value="">—</option>${banques.filter(b => b.actif).map(b => `<option value="${b.id}" ${+c.banque_id === +b.id ? 'selected' : ''}>${_tcEsc(b.nom)}</option>`).join('')}</select></div>
      <div class="fg"><label>RIB</label><input id="tc-c-rib" value="${_tcEsc(c.rib || '')}" ${_tcInp}></div></div>
    <div class="row2"><div class="fg"><label>Solde d'ouverture (TND)</label><input id="tc-c-solde" type="number" step="0.001" value="${+c.solde_initial || 0}" ${_tcInp}></div>
      <div class="fg"><label>Date d'ouverture</label><input id="tc-c-date" type="date" value="${_tcD(c.date_ouverture)}" ${_tcInp}></div></div>
    <label style="font-size:11px;display:flex;gap:6px;align-items:center"><input type="checkbox" id="tc-c-def" ${escapeHtml(c.par_defaut ? 'checked' : '')} style="width:auto"> Compte par défaut de son type (reçoit les règlements sans compte précisé)</label>
    <label style="font-size:11px;display:flex;gap:6px;align-items:center;margin-top:4px"><input type="checkbox" id="tc-c-actif" ${c.actif !== false ? 'checked' : ''} style="width:auto"> Actif</label>
    <div style="font-size:10px;color:var(--muted);margin-top:6px">Le solde d'ouverture est le solde réel à la date d'ouverture ; seuls les mouvements datés de ce jour ou après comptent.</div>`,
    `<button class="btn" onclick="tcSaveCompte(${id || 'null'})">💾 Enregistrer</button>`);
}

async function tcSaveCompte(id) {
  const body = { code: $('tc-c-code').value.trim(), nom: $('tc-c-nom').value.trim(), type: $('tc-c-type').value,
    banque_id: $('tc-c-banque').value ? parseInt($('tc-c-banque').value, 10) : null, rib: $('tc-c-rib').value.trim() || null,
    solde_initial: parseFloat($('tc-c-solde').value) || 0, date_ouverture: $('tc-c-date').value || null,
    par_defaut: $('tc-c-def').checked, actif: $('tc-c-actif').checked };
  if (!body.code || !body.nom) { toast('Code et nom obligatoires', 'err'); return; }
  try {
    await api(id ? `/api/tresorerie/comptes/${id}` : '/api/tresorerie/comptes', id ? 'PUT' : 'POST', body);
    closeModal('m-tc'); toast('Compte enregistré ✓'); tcLoadPage();
  } catch (e) { toast('Erreur: ' + e.message, 'err', 6000); }
}

function tcNewMouvement(compteId = null) {
  _tcModal('MOUVEMENT DE TRÉSORERIE', `
    <div class="row2"><div class="fg"><label>Compte *</label><select id="tc-m-c" ${_tcInp}>${_tcCompteOpts(compteId || _tc.compte)}</select></div>
      <div class="fg"><label>Date</label><input id="tc-m-d" type="date" value="${new Date().toISOString().slice(0, 10)}" ${_tcInp}></div></div>
    <div class="row2"><div class="fg"><label>Sens</label><select id="tc-m-s" ${_tcInp}><option value="SORTIE">Sortie</option><option value="ENTREE">Entrée</option></select></div>
      <div class="fg"><label>Catégorie</label><select id="tc-m-cat" ${_tcInp}>${['FRAIS_BANCAIRES', 'AGIOS', 'INTERETS', 'IMPOTS', 'SALAIRES', 'CHARGES', 'APPORT', 'PRELEVEMENT', 'AUTRE'].map(k => `<option value="${k}">${_TC_CAT[k]}</option>`).join('')}</select></div></div>
    <div class="row2"><div class="fg"><label>Montant (TND) *</label><input id="tc-m-a" type="number" min="0" step="0.001" ${_tcInp}></div>
      <div class="fg"><label>Référence</label><input id="tc-m-r" ${_tcInp}></div></div>
    <div class="fg"><label>Libellé *</label><input id="tc-m-l" ${_tcInp} placeholder="Frais de tenue de compte novembre…"></div>
    <div style="font-size:10px;color:var(--muted)">Pour un règlement client ou fournisseur, utilisez les écrans Encaissement / Règlement : il apparaîtra ici tout seul.</div>`,
    `<button class="btn" onclick="tcSaveMouvement()">✓ Enregistrer</button>`);
}

async function tcSaveMouvement() {
  try {
    await api('/api/tresorerie/mouvements', 'POST', { compte_id: parseInt($('tc-m-c').value, 10), date_mvt: $('tc-m-d').value || null,
      sens: $('tc-m-s').value, categorie: $('tc-m-cat').value, montant: parseFloat($('tc-m-a').value) || 0,
      reference: $('tc-m-r').value || null, libelle: $('tc-m-l').value.trim() });
    closeModal('m-tc'); toast('Mouvement enregistré ✓'); tcLoadPage();
  } catch (e) { toast('Erreur: ' + e.message, 'err', 6000); }
}

// ── Journal ───────────────────────────────────────────────────────
async function _tcJournal() {
  const cid = _tc.compte;
  if (!cid) return '<div style="color:var(--muted)">Aucun compte.</div>';
  const qs = `${_tc.du ? 'du=' + _tc.du + '&' : ''}${_tc.au ? 'au=' + _tc.au : ''}`;
  const r = await api(`/api/tresorerie/comptes/${cid}/releve?${qs}`);
  const tok = encodeURIComponent(localStorage.getItem('token') || '');
  const src = { ENC: 'Encaissement', ESP: 'Espèces', CHQ: 'Chèque', LC: 'Traite', RMB: 'Remboursement', PFL: 'Règlement fourn.', FAL: 'Facture payée', VIR: 'Virement', ARR: 'Arrêté', MAN: 'Manuel' };
  return `<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:8px;font-size:11px">
      <select ${_tcInp} onchange="_tc.compte=+this.value;tcLoadPage()">${_tcCompteOpts(cid)}</select>
      Du <input type="date" value="${r.du}" ${_tcInp} onchange="_tc.du=this.value;tcLoadPage()"> au <input type="date" value="${r.au}" ${_tcInp} onchange="_tc.au=this.value;tcLoadPage()">
      <button class="btn btn-ghost" style="font-size:10px;padding:4px 9px" onclick="window.open('/api/tresorerie/comptes/${cid}/releve.csv?${qs}&token=${tok}','_blank')">⬇ Excel (CSV)</button>
      ${_tcChief() ? `<button class="btn btn-ghost" style="font-size:10px;padding:4px 9px" onclick="tcNewMouvement(${cid})">+ Mouvement</button>` : ''}</div>
    <div style="display:flex;gap:16px;font-size:11px;margin-bottom:6px"><span>Solde au ${r.du} : <b>${_tcN(r.solde_ouverture)}</b></span>
      <span style="color:var(--green)">Entrées <b>${_tcN(r.total_entrees)}</b></span><span style="color:var(--red)">Sorties <b>${_tcN(r.total_sorties)}</b></span>
      <span>Solde au ${r.au} : <b>${_tcN(r.solde_cloture)}</b></span></div>
    <div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;font-size:11px"><thead><tr style="border-bottom:1px solid var(--border)">
      <th ${_tcTH()}>DATE</th><th ${_tcTH()}>LIBELLÉ</th><th ${_tcTH()}>TIERS</th><th ${_tcTH()}>RÉF.</th><th ${_tcTH()}>ORIGINE</th>
      <th ${_tcTH('text-align:right')}>ENTRÉE</th><th ${_tcTH('text-align:right')}>SORTIE</th><th ${_tcTH('text-align:right')}>SOLDE</th><th ${_tcTH()}>RAPPR.</th><th></th></tr></thead>
    <tbody>${r.mouvements.map(m => `<tr style="border-bottom:1px solid var(--border);${m.nature === 'ANNUL' || m.contrepasse_de ? 'color:var(--muted)' : ''}">
      <td ${_tcTD()}>${_tcD(m.date_mvt)}</td><td ${_tcTD()}>${_tcEsc(m.libelle)}<div style="font-size:9px;color:var(--muted)">${escapeHtml(_TC_CAT[m.categorie] || '')}</div></td>
      <td ${_tcTD()}>${_tcEsc(m.tiers || '')}</td><td ${_tcTD("font-family:'IBM Plex Mono',monospace;font-size:10px")}>${_tcEsc(m.reference || '')}</td>
      <td ${_tcTD('font-size:10px')}>${src[m.source_type] || ''}</td>
      <td ${_tcTD('text-align:right;color:var(--green)')}>${m.sens === 'ENTREE' ? _tcN(m.montant) : ''}</td>
      <td ${_tcTD('text-align:right;color:var(--red)')}>${m.sens === 'SORTIE' ? _tcN(m.montant) : ''}</td>
      <td ${_tcTD('text-align:right;font-weight:600')}>${_tcN(m.solde)}</td>
      <td ${_tcTD()}><input type="checkbox" ${escapeHtml(m.rapproche ? 'checked' : '')} style="width:auto" title="Rapproché avec le relevé" onchange="tcRappro(${m.id},this.checked)"></td>
      <td ${_tcTD('white-space:nowrap')}>${!m.rapproche && m.source_type && !['VIR', 'ARR', 'MAN'].includes(m.source_type) && m.nature === 'ORIG'
        ? `<button class="fbtn" title="Changer de compte" onclick="tcChangeCompte(${m.id})">⇄</button>` : ''}
        ${m.source_type === 'MAN' && m.nature === 'ORIG' && _tcChief() ? `<button class="fbtn" style="color:var(--red)" title="Contrepasser" onclick="tcAnnulerMvt(${m.id})">◌</button>` : ''}</td></tr>`).join('')
      || '<tr><td colspan="10" style="padding:12px;color:var(--muted)">Aucun mouvement sur la période.</td></tr>'}</tbody></table></div>`;
}

async function tcRappro(id, on) {
  try { await api(`/api/tresorerie/mouvements/${id}/rapprocher`, 'PUT', { rapproche: on }); _tcInv(); }
  catch (e) { toast('Erreur: ' + e.message, 'err'); tcLoadPage(); }
}

async function tcChangeCompte(id) {
  const opts = _tc.comptes.filter(c => c.actif);
  const pick = prompt('Déplacer ce mouvement vers :\n\n' + opts.map((c, i) => `${i + 1}. ${c.nom}`).join('\n') + '\n\nNuméro :');
  const c = opts[parseInt(pick, 10) - 1];
  if (!c) return;
  try { await api(`/api/tresorerie/mouvements/${id}/compte`, 'PUT', { compte_id: c.id }); _tcInv(); toast('Mouvement déplacé ✓'); tcLoadPage(); }
  catch (e) { toast('Erreur: ' + e.message, 'err', 6000); }
}

async function tcAnnulerMvt(id) {
  const motif = prompt('Contrepasser ce mouvement ?\n\nMotif (obligatoire) :');
  if (!motif || motif.trim().length < 3) return;
  try { await api(`/api/tresorerie/mouvements/${id}/annuler`, 'POST', { motif: motif.trim() }); _tcInv(); toast('Contrepassé ✓'); tcLoadPage(); }
  catch (e) { toast('Erreur: ' + e.message, 'err', 6000); }
}

// ── Virements internes ────────────────────────────────────────────
async function _tcVirements() {
  const rows = await api('/api/tresorerie/virements') || [];
  const caisse = _tc.comptes.find(c => c.actif && c.type === 'CAISSE'), banque = _tc.comptes.find(c => c.actif && c.type === 'BANQUE' && c.par_defaut) || _tc.comptes.find(c => c.actif && c.type === 'BANQUE');
  const tl = { VERSEMENT: 'Versement espèces → banque', RETRAIT: 'Retrait banque → caisse', VIREMENT: 'Virement entre comptes' };
  return `<div class="sec" style="padding:10px;margin-bottom:10px"><div style="display:grid;grid-template-columns:1fr 1fr 140px 150px 1fr auto;gap:8px;align-items:end">
      <div class="fg" style="margin:0"><label>De</label><select id="tc-v-s" ${_tcInp}>${_tcCompteOpts(caisse && caisse.id)}</select></div>
      <div class="fg" style="margin:0"><label>Vers</label><select id="tc-v-d" ${_tcInp}>${_tcCompteOpts(banque && banque.id)}</select></div>
      <div class="fg" style="margin:0"><label>Montant</label><input id="tc-v-a" type="number" min="0" step="0.001" ${_tcInp}></div>
      <div class="fg" style="margin:0"><label>Date</label><input id="tc-v-dt" type="date" value="${new Date().toISOString().slice(0, 10)}" ${_tcInp}></div>
      <div class="fg" style="margin:0"><label>Référence (bordereau…)</label><input id="tc-v-r" ${_tcInp}></div>
      <button class="btn" onclick="tcSaveVirement()">⇄ Enregistrer</button></div></div>
    <table style="width:100%;border-collapse:collapse;font-size:11px"><thead><tr style="border-bottom:1px solid var(--border)">
      <th ${_tcTH()}>N°</th><th ${_tcTH()}>DATE</th><th ${_tcTH()}>TYPE</th><th ${_tcTH()}>DE</th><th ${_tcTH()}>VERS</th><th ${_tcTH()}>RÉF.</th><th ${_tcTH('text-align:right')}>MONTANT</th><th></th></tr></thead>
    <tbody>${rows.map(v => `<tr style="border-bottom:1px solid var(--border);${v.statut !== 'VALIDE' ? 'opacity:.5' : ''}">
      <td ${_tcTD("font-family:'IBM Plex Mono',monospace")}>${escapeHtml(v.numero)}</td><td ${_tcTD()}>${_tcD(v.date_virement)}</td><td ${_tcTD()}>${escapeHtml(tl[v.type] || v.type)}</td>
      <td ${_tcTD()}>${_tcEsc(v.source_nom)}</td><td ${_tcTD()}>${_tcEsc(v.dest_nom)}</td><td ${_tcTD()}>${_tcEsc(v.reference || '')}</td>
      <td ${_tcTD('text-align:right;font-weight:600')}>${_tcN(v.montant)}</td>
      <td ${_tcTD()}>${v.statut === 'VALIDE' && _tcChief() ? `<button class="fbtn" style="color:var(--red)" onclick="tcAnnulerVir(${v.id})">◌</button>` : (v.statut !== 'VALIDE' ? 'Annulé' : '')}</td></tr>`).join('')
      || '<tr><td colspan="8" style="padding:12px;color:var(--muted)">Aucun virement interne.</td></tr>'}</tbody></table>`;
}

async function tcSaveVirement() {
  try {
    const r = await api('/api/tresorerie/virements', 'POST', { compte_source_id: parseInt($('tc-v-s').value, 10), compte_dest_id: parseInt($('tc-v-d').value, 10),
      montant: parseFloat($('tc-v-a').value) || 0, date_virement: $('tc-v-dt').value || null, reference: $('tc-v-r').value || null });
    _tcInv(); toast(`${r.numero} enregistré ✓`); tcLoadPage();
  } catch (e) { toast('Erreur: ' + e.message, 'err', 6000); }
}

async function tcAnnulerVir(id) {
  const motif = prompt('Annuler ce virement interne ?\n\nMotif :');
  if (!motif || motif.trim().length < 3) return;
  try { await api(`/api/tresorerie/virements/${id}/annuler`, 'POST', { motif: motif.trim() }); _tcInv(); tcLoadPage(); }
  catch (e) { toast('Erreur: ' + e.message, 'err'); }
}

// ── Arrêtés de caisse ─────────────────────────────────────────────
const _TC_BILLETS = ['50', '20', '10', '5', '2', '1', '0.5', '0.2', '0.1', '0.05'];
async function _tcArretes() {
  const caisses = _tc.comptes.filter(c => c.actif && c.type === 'CAISSE');
  const cid = caisses.some(c => c.id === _tc.compte) ? _tc.compte : (caisses[0] || {}).id;
  const c = caisses.find(x => x.id === cid) || {};
  const rows = await api(`/api/tresorerie/arretes${cid ? '?compte_id=' + cid : ''}`) || [];
  return `<div class="sec" style="padding:10px;margin-bottom:10px">
      <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;font-size:11px;margin-bottom:8px">
        <select id="tc-a-c" ${_tcInp} onchange="_tc.compte=+this.value;tcLoadPage()">${_tcCompteOpts(cid, 'CAISSE')}</select>
        <span>Solde théorique aujourd'hui : <b>${_tcN(c.solde)}</b> TND</span></div>
      <div style="font-size:10px;color:var(--muted);margin-bottom:4px">Billetage (nombre de billets / pièces) — ou saisissez directement le total compté</div>
      <div style="display:flex;gap:6px;flex-wrap:wrap">${_TC_BILLETS.map(b => `<label style="font-size:10px;display:flex;flex-direction:column;align-items:center">${b} DT
        <input type="number" min="0" step="1" class="tc-bill" data-v="${b}" oninput="tcBillet(${+c.solde || 0})" ${_tcInpS('width:64px')}></label>`).join('')}</div>
      <div style="display:grid;grid-template-columns:160px 1fr auto;gap:8px;align-items:end;margin-top:8px">
        <div class="fg" style="margin:0"><label>Total compté</label><input id="tc-a-m" type="number" step="0.001" oninput="tcBillet(${+c.solde || 0}, true)" ${_tcInp}></div>
        <div class="fg" style="margin:0"><label>Justification (obligatoire s'il y a un écart)</label><input id="tc-a-j" ${_tcInp}></div>
        <button class="btn" onclick="tcSaveArrete(${cid})">✓ Arrêter la caisse</button></div>
      <div id="tc-a-ecart" style="font-size:12px;margin-top:6px"></div></div>
    <table style="width:100%;border-collapse:collapse;font-size:11px"><thead><tr style="border-bottom:1px solid var(--border)">
      <th ${_tcTH()}>N°</th><th ${_tcTH()}>DATE</th><th ${_tcTH()}>CAISSE</th><th ${_tcTH('text-align:right')}>THÉORIQUE</th><th ${_tcTH('text-align:right')}>COMPTÉ</th><th ${_tcTH('text-align:right')}>ÉCART</th><th ${_tcTH()}>JUSTIFICATION</th></tr></thead>
    <tbody>${rows.map(a => `<tr style="border-bottom:1px solid var(--border)"><td ${_tcTD("font-family:'IBM Plex Mono',monospace")}>${escapeHtml(a.numero)}</td><td ${_tcTD()}>${_tcD(a.date_arrete)}</td>
      <td ${_tcTD()}>${_tcEsc(a.compte_nom)}</td><td ${_tcTD('text-align:right')}>${_tcN(a.solde_theorique)}</td><td ${_tcTD('text-align:right')}>${_tcN(a.montant_compte)}</td>
      <td ${_tcTD(`text-align:right;font-weight:600;color:${Math.abs(+a.ecart) > 0.0005 ? 'var(--red)' : 'var(--green)'}`)}>${_tcN(a.ecart)}</td><td ${_tcTD()}>${_tcEsc(a.justification || '')}</td></tr>`).join('')
      || '<tr><td colspan="7" style="padding:12px;color:var(--muted)">Aucun arrêté de caisse.</td></tr>'}</tbody></table>`;
}

function tcBillet(theo, manual = false) {
  let tot = parseFloat($('tc-a-m').value) || 0;
  if (!manual) {
    tot = [...document.querySelectorAll('.tc-bill')].reduce((s, i) => s + (parseFloat(i.dataset.v) * (parseInt(i.value, 10) || 0)), 0);
    $('tc-a-m').value = tot.toFixed(3);
  }
  const e = tot - theo;
  $('tc-a-ecart').innerHTML = `Compté <b>${_tcN(tot)}</b> · théorique <b>${_tcN(theo)}</b> · écart <b style="color:${Math.abs(e) > 0.0005 ? 'var(--red)' : 'var(--green)'}">${_tcN(e)}</b>`;
}

async function tcSaveArrete(cid) {
  const bill = {};
  document.querySelectorAll('.tc-bill').forEach(i => { if (parseInt(i.value, 10) > 0) bill[i.dataset.v] = parseInt(i.value, 10); });
  try {
    const a = await api('/api/tresorerie/arretes', 'POST', { compte_id: cid, montant_compte: $('tc-a-m').value === '' ? null : parseFloat($('tc-a-m').value),
      billetage: Object.keys(bill).length ? bill : null, justification: $('tc-a-j').value.trim() || null });
    _tcInv(); toast(`${a.numero} : écart ${_tcN(a.ecart)} ✓`, Math.abs(a.ecart) > 0.0005 ? 'err' : 'ok', 6000); tcLoadPage();
  } catch (e) { toast('Erreur: ' + e.message, 'err', 7000); }
}

// ── Rapprochement bancaire ────────────────────────────────────────
async function _tcRappro() {
  const banques = _tc.comptes.filter(c => c.actif && c.type === 'BANQUE');
  const cid = banques.some(c => c.id === _tc.compte) ? _tc.compte : (banques[0] || {}).id;
  if (!cid) return '<div style="color:var(--muted)">Aucun compte bancaire.</div>';
  const r = await api(`/api/tresorerie/comptes/${cid}/rapprochement`);
  return `<div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;font-size:11px;margin-bottom:8px">
      <select ${_tcInp} onchange="_tc.compte=+this.value;tcLoadPage()">${_tcCompteOpts(cid, 'BANQUE')}</select>
      <span>Dernier relevé importé : <b>${escapeHtml(r.dernier_releve || '—')}</b></span></div>
    <div class="sec" style="padding:10px;margin-bottom:10px">
      <div style="font-size:10px;color:var(--muted);margin-bottom:4px">Importer le relevé de la banque (export CSV/Excel) : colonnes <b>date;libellé;montant</b> (− débit, + crédit) ou <b>date;libellé;débit;crédit</b>.
        Les lignes sont rapprochées automatiquement avec les mouvements de même montant et même sens à ±7 jours ; un relevé déjà importé est ignoré.</div>
      <input type="file" accept=".csv,.txt" onchange="tcImportFile(this, ${cid})" style="font-size:11px">
      <textarea id="tc-r-csv" rows="3" placeholder="…ou collez les lignes ici" ${_tcInpS('width:100%;margin-top:6px')}></textarea>
      <button class="btn btn-sm" style="margin-top:4px" onclick="tcImport(${cid}, $('tc-r-csv').value)">⬆ Importer et rapprocher</button></div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
      <div><div style="font-size:10px;color:var(--muted);margin-bottom:4px">LIGNES DU RELEVÉ SANS MOUVEMENT (${escapeHtml(r.lignes_non_rapprochees.length)})</div>
        ${r.lignes_non_rapprochees.map(l => `<div style="display:flex;justify-content:space-between;gap:6px;border-bottom:1px solid var(--border);padding:5px 0;font-size:11px">
          <span>${_tcD(l.date_operation)} · ${_tcEsc(l.libelle || '')}</span><b style="color:${+l.montant < 0 ? 'var(--red)' : 'var(--green)'}">${_tcN(l.montant)}</b>
          <span style="white-space:nowrap"><button class="fbtn" title="Associer à un mouvement" onclick="tcMatch(${l.id}, ${l.montant}, ${cid})">🔗</button>
          ${_tcChief() ? `<button class="fbtn" title="Créer le mouvement (frais, agios…)" onclick="tcCreerDepuis(${l.id})">+</button>` : ''}</span></div>`).join('') || '<div style="font-size:11px;color:var(--green)">Tout est rapproché ✓</div>'}</div>
      <div><div style="font-size:10px;color:var(--muted);margin-bottom:4px">MOUVEMENTS PAS ENCORE VUS SUR LE RELEVÉ (${escapeHtml(r.mouvements_non_rapproches.length)})</div>
        ${r.mouvements_non_rapproches.map(m => `<div style="display:flex;justify-content:space-between;border-bottom:1px solid var(--border);padding:5px 0;font-size:11px">
          <span>${_tcD(m.date_mvt)} · ${_tcEsc(m.libelle || '')} ${m.tiers ? '· ' + _tcEsc(m.tiers) : ''}</span>
          <b style="color:${m.sens === 'SORTIE' ? 'var(--red)' : 'var(--green)'}">${escapeHtml(m.sens === 'SORTIE' ? '−' : '')}${_tcN(m.montant)}</b></div>`).join('') || '<div style="font-size:11px;color:var(--muted)">—</div>'}</div></div>`;
}

function tcImportFile(input, cid) {
  const f = input.files && input.files[0];
  if (!f) return;
  const rd = new FileReader();
  rd.onload = () => tcImport(cid, rd.result);
  rd.readAsText(f, 'utf-8');
}

async function tcImport(cid, text) {
  if (!text || !text.trim()) { toast('Relevé vide', 'err'); return; }
  try {
    const r = await api(`/api/tresorerie/comptes/${cid}/releve-import`, 'POST', { csv: text });
    _tcInv(); toast(`${r.importees} ligne(s) importée(s), ${r.rapprochees} rapprochée(s)${r.doublons ? `, ${r.doublons} déjà importée(s)` : ''} ✓`, 'ok', 6000); tcLoadPage();
  } catch (e) { toast('Erreur: ' + e.message, 'err', 7000); }
}

async function tcMatch(lid, montant, cid) {
  const r = await api(`/api/tresorerie/comptes/${cid}/rapprochement`);
  const cands = r.mouvements_non_rapproches.filter(m => (m.sens === 'ENTREE') === (+montant > 0) && Math.abs(+m.montant - Math.abs(+montant)) < 0.0005);
  if (!cands.length) { toast('Aucun mouvement de ce montant : créez le mouvement (+) ou corrigez le montant', 'err', 6000); return; }
  const pick = prompt('Associer à :\n\n' + cands.map((m, i) => `${i + 1}. ${_tcD(m.date_mvt)} ${m.libelle} ${m.tiers || ''}`).join('\n') + '\n\nNuméro :', '1');
  const m = cands[parseInt(pick, 10) - 1];
  if (!m) return;
  try { await api('/api/tresorerie/rapprochement/match', 'POST', { ligne_id: lid, mouvement_id: m.id }); _tcInv(); tcLoadPage(); }
  catch (e) { toast('Erreur: ' + e.message, 'err'); }
}

async function tcCreerDepuis(lid) {
  const cats = ['FRAIS_BANCAIRES', 'AGIOS', 'INTERETS', 'IMPOTS', 'CHARGES', 'AUTRE'];
  const pick = prompt('Catégorie du mouvement :\n\n' + cats.map((c, i) => `${i + 1}. ${_TC_CAT[c]}`).join('\n'), '1');
  const cat = cats[parseInt(pick, 10) - 1];
  if (!cat) return;
  try { await api(`/api/tresorerie/releve-lignes/${lid}/creer-mouvement`, 'POST', { categorie: cat }); _tcInv(); toast('Mouvement créé et rapproché ✓'); tcLoadPage(); }
  catch (e) { toast('Erreur: ' + e.message, 'err'); }
}

// ── Échéancier ────────────────────────────────────────────────────
async function _tcEcheancier() {
  const j = _tc.jours || 60;
  const e = await api(`/api/tresorerie/echeancier?jours=${j}`);
  const tl = { FACTURE_CLIENT: 'Facture client', CHEQUE_CLIENT: 'Chèque client', TRAITE_CLIENT: 'Traite client', ECHEANCE_CLIENT: 'Échéance client', FACTURE_FOURNISSEUR: 'Facture fournisseur', EFFET_EMIS: 'Effet émis', TRAITE_FOURNISSEUR: 'Traite fournisseur' };
  const max = Math.max(1, ...e.semaines.map(s => Math.max(s.entrees, s.sorties)));
  const list = (rows, color) => rows.map(r => `<tr style="border-bottom:1px solid var(--border)"><td ${_tcTD(r.echeance < new Date().toISOString().slice(0, 10) ? 'color:var(--red)' : '')}>${_tcD(r.echeance)}</td>
    <td ${_tcTD()}>${escapeHtml(tl[r.type] || r.type)}</td><td ${_tcTD()}>${_tcEsc(r.tiers || '')}</td><td ${_tcTD("font-family:'IBM Plex Mono',monospace;font-size:10px")}>${_tcEsc(r.ref || '')}</td>
    <td ${_tcTD(`text-align:right;color:${color};font-weight:600`)}>${_tcN(r.montant)}</td></tr>`).join('');
  return `<div style="display:flex;gap:10px;align-items:center;font-size:11px;margin-bottom:8px">Horizon
      <select ${_tcInp} onchange="_tc.jours=+this.value;tcLoadPage()">${[30, 60, 90, 180].map(d => `<option value="${d}" ${d === j ? 'selected' : ''}>${d} jours</option>`).join('')}</select>
      <span>Disponible aujourd'hui <b>${_tcN(e.solde_actuel)}</b> · à encaisser <b style="color:var(--green)">${_tcN(e.total_entrees)}</b> · à payer <b style="color:var(--red)">${_tcN(e.total_sorties)}</b></span></div>
    <table style="width:100%;border-collapse:collapse;font-size:11px;margin-bottom:12px"><thead><tr style="border-bottom:1px solid var(--border)">
      <th ${_tcTH()}>SEMAINE</th><th ${_tcTH()}>ENCAISSEMENTS ATTENDUS</th><th ${_tcTH()}>DÉCAISSEMENTS PRÉVUS</th><th ${_tcTH('text-align:right')}>SOLDE PROJETÉ</th></tr></thead>
    <tbody>${e.semaines.map(s => `<tr style="border-bottom:1px solid var(--border)"><td ${_tcTD(s.semaine === 'EN_RETARD' ? 'color:var(--red);font-weight:600' : '')}>${escapeHtml(s.semaine === 'EN_RETARD' ? 'En retard' : 'Semaine du ' + s.semaine)}</td>
      <td ${_tcTD()}><div style="display:flex;align-items:center;gap:6px"><div style="height:8px;width:${Math.round(s.entrees / max * 160)}px;background:var(--green);border-radius:2px"></div>${_tcN(s.entrees)}</div></td>
      <td ${_tcTD()}><div style="display:flex;align-items:center;gap:6px"><div style="height:8px;width:${Math.round(s.sorties / max * 160)}px;background:var(--red);border-radius:2px"></div>${_tcN(s.sorties)}</div></td>
      <td ${_tcTD(`text-align:right;font-weight:700;color:${s.solde_projete < 0 ? 'var(--red)' : 'var(--text)'}`)}>${_tcN(s.solde_projete)}${s.solde_projete < 0 ? ' ⚠' : ''}</td></tr>`).join('')
      || '<tr><td colspan="4" style="padding:12px;color:var(--muted)">Rien de prévu sur la période.</td></tr>'}</tbody></table>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
      <div><div style="font-size:10px;color:var(--muted);margin-bottom:4px">À ENCAISSER</div><table style="width:100%;border-collapse:collapse;font-size:11px">${list(e.entrees, 'var(--green)')}</table></div>
      <div><div style="font-size:10px;color:var(--muted);margin-bottom:4px">À PAYER</div><table style="width:100%;border-collapse:collapse;font-size:11px">${list(e.sorties, 'var(--red)')}</table></div></div>`;
}

// ── Période clôturée ──────────────────────────────────────────────
async function _tcPeriode() {
  const p = await api('/api/tresorerie/periode');
  const admin = (typeof _cfRole === 'function' ? _cfRole() : '') === 'ADMIN';
  return `<div class="sec" style="padding:12px;max-width:640px">
    <div style="font-size:13px;margin-bottom:6px">${p.cloturee_au ? `🔒 Comptes clôturés jusqu'au <b>${escapeHtml(p.cloturee_au)}</b>` : '🔓 Aucune période clôturée'}</div>
    <div style="font-size:11px;color:var(--muted);margin-bottom:10px">Une fois la période clôturée (déclaration TVA déposée, mois vérifié par le comptable), plus aucune facture, avoir,
      livraison, encaissement, règlement, virement ou mouvement daté de cette période ne peut être saisi. Les corrections se font à une date ouverte.</div>
    ${admin ? `<div style="display:flex;gap:8px;align-items:center"><input type="date" id="tc-p-d" value="${escapeHtml(p.cloturee_au || '')}" ${_tcInp}>
      <button class="btn" onclick="tcSetPeriode()">🔒 Clôturer jusqu'à cette date</button>
      ${p.cloturee_au ? '<button class="btn btn-ghost" onclick="tcSetPeriode(true)">Rouvrir</button>' : ''}</div>`
      : '<div style="font-size:11px;color:var(--muted)">Seul un administrateur peut clôturer ou rouvrir une période.</div>'}</div>`;
}

async function tcSetPeriode(reopen = false) {
  const d = reopen ? null : $('tc-p-d').value;
  if (!reopen && !d) { toast('Choisissez une date', 'err'); return; }
  if (!confirm(reopen ? 'Rouvrir toutes les périodes ?' : `Clôturer jusqu'au ${d} inclus ?`)) return;
  try { await api('/api/tresorerie/periode', 'PUT', { jusqu_au: d }); _tcInv(); toast('Fait ✓'); tcLoadPage(); }
  catch (e) { toast('Erreur: ' + e.message, 'err'); }
}

// ── Shared modal ──────────────────────────────────────────────────
function _tcModal(title, body, foot) {
  if (!$('m-tc')) {
    const w = document.createElement('div');
    w.innerHTML = `<div class="overlay" id="m-tc"><div class="modal" style="width:620px"><div class="modal-h"><div class="modal-title" id="tc-m-title"></div>
      <button class="x" onclick="closeModal('m-tc')">✕</button></div><div class="modal-b" id="tc-m-body"></div><div class="modal-f" id="tc-m-foot"></div></div></div>`;
    document.body.appendChild(w);
  }
  $('tc-m-title').textContent = title;
  $('tc-m-body').innerHTML = body;
  $('tc-m-foot').innerHTML = `<button class="btn btn-ghost" onclick="closeModal('m-tc')">Annuler</button>${foot}`;
  openModal('m-tc');
}

window.pageLoaders = window.pageLoaders || {};
window.pageLoaders['comptes-tresorerie'] = () => { tcLoadPage(); };
