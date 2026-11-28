// ── CHARGES · PAIE · CLÔTURE MENSUELLE ────────────────────────────────
//   page-charges : dépenses (approbation, paiement, justificatif), par catégorie, récurrentes
//   page-paie    : salaires du mois, employés, avances
//   page-cloture : résultat du mois, contrôles, clôturer / rouvrir

const _cp = { chTab: 'liste', mois: new Date().toISOString().slice(0, 7), statut: '', cats: null, comptes: [], ofs: null, machines: null,
  paieTab: 'salaires', paieMois: new Date().toISOString().slice(0, 7), clMois: null };

function _cpEsc(s) { return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
function _cpN(v) { return (Number(v) || 0).toLocaleString('fr-FR', { minimumFractionDigits: 3, maximumFractionDigits: 3 }); }
function _cpD(v) { return v ? escapeHtml(String(v).slice(0, 10)) : '—'; }
const _cpW = (w = '100%', x = '') => `style="padding:6px;border:1px solid var(--border);border-radius:4px;background:var(--bg);color:var(--text);font-size:11px;width:${w};${x}"`;
const _cpInp = _cpW();
const _cpTH = (x = '') => `style="padding:6px;text-align:left;color:var(--muted);font-size:9px;${x}"`;
const _cpTD = (x = '') => `style="padding:6px;${x}"`;
function _cpRole() { return typeof _cfRole === 'function' ? _cfRole() : ''; }
function _cpChief() { return ['ADMIN', 'MANAGER'].includes(_cpRole()); }
function _cpPayer() { return ['ADMIN', 'MANAGER', 'FINANCE'].includes(_cpRole()); }
function _cpInv() { if (typeof apiInvalidate === 'function') ['/api/charges', '/api/paie', '/api/cloture', '/api/tresorerie'].forEach(apiInvalidate); }
function _cpTabs(id, tabs, cur, fn) {
  $(id).innerHTML = tabs.map(([k, l]) => `<button class="btn ${cur === k ? '' : 'btn-ghost'}" style="font-size:10px;padding:4px 10px" onclick="${fn}('${k}')">${l}</button>`).join('');
}
async function _cpComptes() {
  try { _cp.comptes = ((await api('/api/tresorerie/comptes')) || {}).comptes || []; } catch (e) { _cp.comptes = []; }
}
function _cpCompteOpts(mode) {
  return '<option value="">— compte par défaut —</option>' + _cp.comptes.filter(c => c.actif && (c.type === 'CAISSE') === (mode === 'ESPECES'))
    .map(c => `<option value="${c.id}">${c.type === 'CAISSE' ? '💵' : '🏦'} ${_cpEsc(c.nom)}</option>`).join('');
}
function _cpModal(title, body, foot, width = 640) {
  if (!$('m-cp')) {
    const w = document.createElement('div');
    w.innerHTML = `<div class="overlay" id="m-cp"><div class="modal" id="m-cp-box"><div class="modal-h"><div class="modal-title" id="cp-m-t"></div>
      <button class="x" onclick="closeModal('m-cp')">✕</button></div><div class="modal-b" id="cp-m-b"></div><div class="modal-f" id="cp-m-f"></div></div></div>`;
    document.body.appendChild(w);
  }
  $('m-cp-box').style.width = width + 'px';
  $('cp-m-t').textContent = title; $('cp-m-b').innerHTML = body;
  $('cp-m-f').innerHTML = `<button class="btn btn-ghost" onclick="closeModal('m-cp')">Annuler</button>${foot}`;
  openModal('m-cp');
}

// ══════════════════════════════════════════════════════════════════
//  CHARGES
// ══════════════════════════════════════════════════════════════════
const _CP_ST = { BROUILLON: ['Brouillon', 'var(--muted)'], A_APPROUVER: ['À approuver', '#F59E0B'], APPROUVEE: ['Approuvée · à payer', 'var(--blue)'],
  PAYEE: ['Payée', 'var(--green)'], REJETEE: ['Refusée', 'var(--red)'], ANNULEE: ['Annulée', 'var(--muted)'] };

function cpChTab(t) { _cp.chTab = t; cpLoadCharges(); }

async function cpLoadCharges() {
  const body = $('cp-ch-body');
  if (!body) return;
  _cpTabs('cp-ch-tabs', [['liste', 'Charges'], ['categories', 'Par catégorie'], ['recurrentes', 'Charges récurrentes']], _cp.chTab, 'cpChTab');
  if (!_cp.cats) { try { _cp.cats = await api('/api/charges/categories') || []; } catch (e) { _cp.cats = []; } }
  _cpInv();
  try {
    if (_cp.chTab === 'liste') {
      const r = await api(`/api/charges?mois=${_cp.mois}${_cp.statut ? '&statut=' + _cp.statut : ''}`);
      const tok = encodeURIComponent(localStorage.getItem('token') || '');
      body.innerHTML = `<div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:10px;font-size:11px">
          Mois <input type="month" value="${escapeHtml(_cp.mois)}" onchange="_cp.mois=this.value;cpLoadCharges()" ${_cpW('150px', '')}>
          <select onchange="_cp.statut=this.value;cpLoadCharges()" ${_cpW('200px', '')}><option value="">Tous les statuts</option>
            ${Object.entries(_CP_ST).map(([k, v]) => `<option value="${k}" ${_cp.statut === k ? 'selected' : ''}>${v[0]}</option>`).join('')}</select>
          <span>Engagé <b>${_cpN(r.total_engage)}</b> · payé <b style="color:var(--green)">${_cpN(r.total_paye)}</b>
            ${r.a_approuver ? ` · <b style="color:#F59E0B">${escapeHtml(r.a_approuver)} à approuver</b>` : ''} · approbation au-dessus de ${_cpN(r.seuil_approbation)} TTC</span></div>
        <div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;font-size:11px"><thead><tr style="border-bottom:1px solid var(--border)">
          <th ${_cpTH()}>N°</th><th ${_cpTH()}>DATE</th><th ${_cpTH()}>CATÉGORIE</th><th ${_cpTH()}>LIBELLÉ / FOURNISSEUR</th><th ${_cpTH()}>IMPUTATION</th>
          <th ${_cpTH('text-align:right')}>HT</th><th ${_cpTH('text-align:right')}>TTC</th><th ${_cpTH()}>STATUT</th><th></th></tr></thead>
        <tbody>${r.charges.map(c => { const st = _CP_ST[c.statut] || [c.statut, 'var(--muted)'];
          return `<tr style="border-bottom:1px solid var(--border);${['ANNULEE', 'REJETEE'].includes(c.statut) ? 'opacity:.55' : ''}">
          <td ${_cpTD("font-family:'IBM Plex Mono',monospace;font-weight:600")}>${escapeHtml(c.numero)}</td><td ${_cpTD()}>${_cpD(c.date_charge)}</td>
          <td ${_cpTD()}>${_cpEsc(c.categorie_nom)}</td>
          <td ${_cpTD()}>${_cpEsc(c.libelle)}<div style="font-size:9px;color:var(--muted)">${_cpEsc(c.fournisseur_nom || '')}${c.numero_piece ? ' · ' + _cpEsc(c.numero_piece) : ''}</div></td>
          <td ${_cpTD('font-size:10px')}>${c.of_numero ? 'OF ' + _cpEsc(c.of_numero) : ''}${c.machine_nom ? '⚙ ' + _cpEsc(c.machine_nom) : ''}</td>
          <td ${_cpTD('text-align:right')}>${_cpN(c.montant_ht)}</td><td ${_cpTD('text-align:right;font-weight:600')}>${_cpN(c.montant_ttc)}</td>
          <td ${_cpTD(`color:${st[1]}`)}>${st[0]}${c.statut === 'PAYEE' ? `<div style="font-size:9px;color:var(--muted)">${_cpD(c.date_paiement)} · ${escapeHtml((c.mode_paiement || '').toLowerCase())}</div>` : ''}
            ${c.statut === 'APPROUVEE' && c.date_echeance ? `<div style="font-size:9px;color:var(--muted)">échéance ${_cpD(c.date_echeance)}</div>` : ''}${c.motif_rejet ? `<div style="font-size:9px">${_cpEsc(c.motif_rejet)}</div>` : ''}</td>
          <td ${_cpTD('white-space:nowrap;text-align:right')}>
            ${c.a_justificatif ? `<button class="fbtn" title="Justificatif" onclick="window.open('/api/charges/${c.id}/justificatif?token=${tok}','_blank')">📎</button>` : ''}
            ${c.statut === 'BROUILLON' ? `<button class="btn btn-ghost" style="font-size:10px;padding:3px 7px" onclick="cpChAction(${c.id},'soumettre')">Soumettre</button>` : ''}
            ${c.statut === 'A_APPROUVER' && _cpChief() ? `<button class="btn btn-ghost" style="font-size:10px;padding:3px 7px;color:var(--green)" onclick="cpChDecision(${c.id},true)">✓ Approuver</button>
              <button class="btn btn-ghost" style="font-size:10px;padding:3px 7px;color:var(--red)" onclick="cpChDecision(${c.id},false)">✕ Refuser</button>` : ''}
            ${c.statut === 'APPROUVEE' && _cpPayer() ? `<button class="btn btn-sm" style="background:var(--green);font-size:9px;padding:3px 8px" onclick="cpChPayer(${c.id},'${escapeJs(c.numero)}',${c.montant_ttc})">💶 Payer</button>` : ''}
            ${!['ANNULEE'].includes(c.statut) && _cpChief() ? `<button class="fbtn" style="color:var(--red)" title="Annuler" onclick="cpChAnnuler(${c.id})">◌</button>` : ''}</td></tr>`; }).join('')
          || '<tr><td colspan="9" style="padding:14px;color:var(--muted)">Aucune charge ce mois.</td></tr>'}</tbody></table></div>`;
    } else if (_cp.chTab === 'categories') {
      const [y, m] = _cp.mois.split('-');
      const last = new Date(+y, +m, 0).getDate();
      const r = await api(`/api/charges/par-categorie?du=${_cp.mois}-01&au=${_cp.mois}-${last}`);
      const max = Math.max(1, ...r.categories.map(c => +c.ht));
      body.innerHTML = `<div style="font-size:11px;margin-bottom:8px">Mois <input type="month" value="${escapeHtml(_cp.mois)}" onchange="_cp.mois=this.value;cpLoadCharges()" ${_cpW('150px', 'display:inline-block')}>
          Total HT <b>${_cpN(r.total_ht)}</b></div>
        <table style="width:100%;border-collapse:collapse;font-size:11px">${r.categories.map(c => `<tr style="border-bottom:1px solid var(--border)">
          <td ${_cpTD('width:240px')}>${_cpEsc(c.nom)} <span style="color:var(--muted);font-size:9px">${_cpEsc(c.compte_comptable || '')}</span></td>
          <td ${_cpTD()}><div style="height:10px;width:${Math.round(+c.ht / max * 300)}px;background:var(--accent);border-radius:2px"></div></td>
          <td ${_cpTD('text-align:right;font-weight:600')}>${_cpN(c.ht)}</td><td ${_cpTD('color:var(--muted)')}>${c.nb} charge(s)</td></tr>`).join('')
          || '<tr><td style="padding:12px;color:var(--muted)">Aucune charge approuvée ce mois.</td></tr>'}</table>`;
    } else {
      const rows = await api('/api/charges/recurrentes/liste') || [];
      body.innerHTML = `<div style="display:flex;gap:8px;margin-bottom:8px">${_cpChief() ? '<button class="btn btn-sm" onclick="cpRecEdit()">+ Charge récurrente</button>' : ''}
          <button class="btn btn-ghost btn-sm" onclick="cpRecGenerer()">⟳ Générer les charges de ${escapeHtml(_cp.mois)}</button></div>
        <table style="width:100%;border-collapse:collapse;font-size:11px"><thead><tr style="border-bottom:1px solid var(--border)">
          <th ${_cpTH()}>LIBELLÉ</th><th ${_cpTH()}>CATÉGORIE</th><th ${_cpTH()}>FOURNISSEUR</th><th ${_cpTH('text-align:right')}>HT</th><th ${_cpTH()}>TVA</th><th ${_cpTH()}>ÉCHÉANCE</th><th ${_cpTH()}>ACTIF</th><th></th></tr></thead>
        <tbody>${rows.map(r => `<tr style="border-bottom:1px solid var(--border)"><td ${_cpTD()}>${_cpEsc(r.libelle)}</td><td ${_cpTD()}>${_cpEsc(r.categorie_nom)}</td>
          <td ${_cpTD()}>${_cpEsc(r.fournisseur_nom || '')}</td><td ${_cpTD('text-align:right')}>${_cpN(r.montant_ht)}</td><td ${_cpTD()}>${+r.taux_tva} %</td>
          <td ${_cpTD()}>le ${escapeHtml(r.jour_echeance)}</td><td ${_cpTD()}>${r.actif ? 'oui' : 'non'}</td>
          <td ${_cpTD()}>${_cpChief() ? `<button class="fbtn" onclick='cpRecEdit(${escapeHtml(JSON.stringify(r))})'>✎</button>` : ''}</td></tr>`).join('')
          || '<tr><td colspan="8" style="padding:12px;color:var(--muted)">Loyer, internet, leasing, abonnements… saisis une fois, générés chaque mois.</td></tr>'}</tbody></table>`;
    }
  } catch (e) { body.innerHTML = `<div style="color:var(--red);font-size:11px">${_cpEsc(e.message)}</div>`; }
}

async function cpNewCharge() {
  if (!_cp.cats) { try { _cp.cats = await api('/api/charges/categories') || []; } catch (e) { _cp.cats = []; } }
  await _cpComptes();
  if (!_cp.ofs) { try { _cp.ofs = (await api('/api/of') || []).filter(o => !['CANCELLED'].includes(o.statut)).slice(0, 300); } catch (e) { _cp.ofs = []; } }
  if (!_cp.machines) { try { _cp.machines = await api('/api/machines') || []; } catch (e) { _cp.machines = []; } }
  _cpModal('NOUVELLE CHARGE', `
    <div class="row2"><div class="fg"><label>Catégorie *</label><select id="cp-c-cat" ${_cpInp}>${_cp.cats.filter(c => c.actif).map(c => `<option value="${c.id}">${_cpEsc(c.nom)}</option>`).join('')}</select></div>
      <div class="fg"><label>Date</label><input type="date" id="cp-c-d" value="${new Date().toISOString().slice(0, 10)}" ${_cpInp}></div></div>
    <div class="fg"><label>Libellé *</label><input id="cp-c-l" placeholder="Facture STEG octobre, gasoil camion, réparation poinçonneuse…" ${_cpInp}></div>
    <div class="row2"><div class="fg"><label>Fournisseur / bénéficiaire</label><input id="cp-c-f" ${_cpInp}></div>
      <div class="fg"><label>N° de la pièce (facture, ticket)</label><input id="cp-c-p" ${_cpInp}></div></div>
    <div style="display:grid;grid-template-columns:1fr 100px 100px 1fr;gap:8px">
      <div class="fg"><label>Montant HT *</label><input id="cp-c-ht" type="number" min="0" step="0.001" oninput="cpChTotal()" ${_cpInp}></div>
      <div class="fg"><label>TVA %</label><select id="cp-c-tva" onchange="cpChTotal()" ${_cpInp}>${[0, 7, 13, 19].map(t => `<option value="${t}" ${t === 19 ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
      <div class="fg"><label>Timbre</label><input id="cp-c-tb" type="number" min="0" step="0.001" value="0" oninput="cpChTotal()" ${_cpInp}></div>
      <div class="fg"><label>Total TTC</label><div id="cp-c-ttc" style="padding:7px;font-weight:700">0,000</div></div></div>
    <div class="row2"><div class="fg"><label>Imputer à un OF (sous-traitance, transport du chantier…)</label><select id="cp-c-of" ${_cpInp}><option value="">—</option>${_cp.ofs.map(o => `<option value="${o.id}">${_cpEsc(o.numero)} ${_cpEsc(o.produit_nom || '')}</option>`).join('')}</select></div>
      <div class="fg"><label>…ou à une machine (entretien)</label><select id="cp-c-m" ${_cpInp}><option value="">—</option>${_cp.machines.map(m => `<option value="${m.id}">${_cpEsc(m.code || '')} ${_cpEsc(m.nom)}</option>`).join('')}</select></div></div>
    <div class="row2"><div class="fg"><label>Échéance (si payée plus tard)</label><input type="date" id="cp-c-e" ${_cpInp}></div>
      <div class="fg"><label>Justificatif (photo, PDF ≤ 5 Mo)</label><input type="file" id="cp-c-j" accept="image/*,application/pdf" style="font-size:11px"></div></div>
    ${_cpPayer() ? `<div class="row2"><div class="fg"><label>Payée maintenant ?</label><select id="cp-c-pm" ${_cpInp} onchange="document.getElementById('cp-c-pc').innerHTML=_cpCompteOpts(this.value)">
        <option value="">Non — à payer</option><option value="ESPECES">Oui, en espèces</option><option value="VIREMENT">Oui, par virement</option><option value="CHEQUE">Oui, par chèque</option></select></div>
      <div class="fg"><label>Compte</label><select id="cp-c-pc" ${_cpInp}></select></div></div>` : ''}
    <div style="font-size:10px;color:var(--muted)">Au-dessus du seuil d'approbation, la charge attend la validation d'un responsable avant d'être payée.</div>`,
    `<button class="btn btn-ghost" onclick="cpSaveCharge(false)">Brouillon</button><button class="btn" onclick="cpSaveCharge(true)">✓ Enregistrer</button>`, 720);
}

function cpChTotal() {
  const ht = parseFloat($('cp-c-ht').value) || 0;
  $('cp-c-ttc').textContent = _cpN(ht * (1 + (+$('cp-c-tva').value) / 100) + (parseFloat($('cp-c-tb').value) || 0));
}

async function cpSaveCharge(soumettre) {
  const body = { categorie_id: parseInt($('cp-c-cat').value, 10), date_charge: $('cp-c-d').value || null, libelle: $('cp-c-l').value.trim(),
    fournisseur_nom: $('cp-c-f').value.trim() || null, numero_piece: $('cp-c-p').value.trim() || null,
    montant_ht: parseFloat($('cp-c-ht').value) || 0, taux_tva: +$('cp-c-tva').value, timbre: parseFloat($('cp-c-tb').value) || 0,
    of_id: $('cp-c-of').value ? parseInt($('cp-c-of').value, 10) : null, machine_id: $('cp-c-m').value ? parseInt($('cp-c-m').value, 10) : null,
    date_echeance: $('cp-c-e').value || null, soumettre };
  if (soumettre && $('cp-c-pm') && $('cp-c-pm').value) {
    body.payer_mode = $('cp-c-pm').value;
    body.compte_id = $('cp-c-pc').value ? parseInt($('cp-c-pc').value, 10) : null;
  }
  const f = $('cp-c-j').files && $('cp-c-j').files[0];
  if (f) {
    if (f.size > 5 * 1024 * 1024) { toast('Justificatif > 5 Mo', 'err'); return; }
    body.justificatif_base64 = await new Promise(res => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.readAsDataURL(f); });
    body.justificatif_nom = f.name; body.justificatif_type = f.type;
  }
  if (body.libelle.length < 3 || !(body.montant_ht > 0)) { toast('Libellé et montant obligatoires', 'err'); return; }
  try {
    const c = await api('/api/charges', 'POST', body);
    closeModal('m-cp'); _cpInv();
    toast(`${c.numero} : ${(_CP_ST[c.statut] || [c.statut])[0]} ✓`, c.statut === 'A_APPROUVER' ? 'err' : 'ok', 5000);
    cpLoadCharges();
  } catch (e) { toast('Erreur: ' + e.message, 'err', 7000); }
}

async function cpChAction(id, action) {
  try { await api(`/api/charges/${id}/${action}`, 'POST', {}); _cpInv(); cpLoadCharges(); } catch (e) { toast('Erreur: ' + e.message, 'err'); }
}
async function cpChDecision(id, ok) {
  let motif = null;
  if (!ok) { motif = prompt('Motif du refus :'); if (!motif || motif.trim().length < 3) return; }
  try { await api(`/api/charges/${id}/decision`, 'POST', { approuver: ok, motif }); _cpInv(); toast(ok ? 'Approuvée ✓' : 'Refusée'); cpLoadCharges(); }
  catch (e) { toast('Erreur: ' + e.message, 'err'); }
}
async function cpChPayer(id, numero, ttc) {
  await _cpComptes();
  _cpModal(`PAYER ${numero} — ${_cpN(ttc)} TND`, `
    <div class="row2"><div class="fg"><label>Mode</label><select id="cp-p-m" ${_cpInp} onchange="document.getElementById('cp-p-c').innerHTML=_cpCompteOpts(this.value)">
      <option value="VIREMENT">Virement</option><option value="ESPECES">Espèces</option><option value="CHEQUE">Chèque</option></select></div>
      <div class="fg"><label>Compte</label><select id="cp-p-c" ${_cpInp}>${_cpCompteOpts('VIREMENT')}</select></div></div>
    <div class="row2"><div class="fg"><label>Date</label><input type="date" id="cp-p-d" value="${new Date().toISOString().slice(0, 10)}" ${_cpInp}></div>
      <div class="fg"><label>Référence</label><input id="cp-p-r" ${_cpInp}></div></div>`,
    `<button class="btn" style="background:var(--green)" onclick="cpChPayerOk(${id})">✓ Payer</button>`, 520);
}
async function cpChPayerOk(id) {
  try {
    await api(`/api/charges/${id}/payer`, 'POST', { mode: $('cp-p-m').value, compte_id: $('cp-p-c').value ? parseInt($('cp-p-c').value, 10) : null,
      date_paiement: $('cp-p-d').value || null, reference: $('cp-p-r').value || null });
    closeModal('m-cp'); _cpInv(); toast('Payée ✓ — visible dans Comptes & Caisse'); cpLoadCharges();
  } catch (e) { toast('Erreur: ' + e.message, 'err', 6000); }
}
async function cpChAnnuler(id) {
  const motif = prompt('Annuler cette charge ? (une charge payée sera contrepassée en trésorerie)\n\nMotif :');
  if (!motif || motif.trim().length < 3) return;
  try { await api(`/api/charges/${id}/annuler`, 'POST', { motif: motif.trim() }); _cpInv(); cpLoadCharges(); } catch (e) { toast('Erreur: ' + e.message, 'err'); }
}
function cpRecEdit(r = null) {
  r = r || { libelle: '', categorie_id: (_cp.cats[0] || {}).id, montant_ht: '', taux_tva: 19, jour_echeance: 5, actif: true };
  _cpModal(r.id ? 'CHARGE RÉCURRENTE' : 'NOUVELLE CHARGE RÉCURRENTE', `
    <div class="fg"><label>Libellé *</label><input id="cp-r-l" value="${_cpEsc(r.libelle)}" ${_cpInp}></div>
    <div class="row2"><div class="fg"><label>Catégorie</label><select id="cp-r-c" ${_cpInp}>${_cp.cats.map(c => `<option value="${c.id}" ${+c.id === +r.categorie_id ? 'selected' : ''}>${_cpEsc(c.nom)}</option>`).join('')}</select></div>
      <div class="fg"><label>Fournisseur</label><input id="cp-r-f" value="${_cpEsc(r.fournisseur_nom || '')}" ${_cpInp}></div></div>
    <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px"><div class="fg"><label>Montant HT</label><input id="cp-r-ht" type="number" step="0.001" value="${r.montant_ht}" ${_cpInp}></div>
      <div class="fg"><label>TVA %</label><input id="cp-r-t" type="number" step="0.001" value="${r.taux_tva}" ${_cpInp}></div>
      <div class="fg"><label>Jour d'échéance</label><input id="cp-r-j" type="number" min="1" max="28" value="${escapeHtml(r.jour_echeance)}" ${_cpInp}></div></div>
    <label style="font-size:11px;display:flex;gap:6px"><input type="checkbox" id="cp-r-a" ${r.actif ? 'checked' : ''} style="width:auto"> Active</label>`,
    `<button class="btn" onclick="cpRecSave(${r.id || 'null'})">💾 Enregistrer</button>`, 560);
}
async function cpRecSave(id) {
  try {
    await api(`/api/charges/recurrentes${id ? '?rid=' + id : ''}`, 'POST', { libelle: $('cp-r-l').value.trim(), categorie_id: parseInt($('cp-r-c').value, 10),
      fournisseur_nom: $('cp-r-f').value.trim() || null, montant_ht: parseFloat($('cp-r-ht').value) || 0, taux_tva: parseFloat($('cp-r-t').value) || 0,
      jour_echeance: parseInt($('cp-r-j').value, 10) || 5, actif: $('cp-r-a').checked });
    closeModal('m-cp'); cpLoadCharges();
  } catch (e) { toast('Erreur: ' + e.message, 'err'); }
}
async function cpRecGenerer() {
  try { const r = await api('/api/charges/recurrentes/generer', 'POST', { mois: _cp.mois }); _cpInv();
    toast(r.creees.length ? `${r.creees.length} charge(s) créée(s) pour ${_cp.mois} ✓` : `Déjà générées pour ${_cp.mois}`); _cp.chTab = 'liste'; cpLoadCharges(); }
  catch (e) { toast('Erreur: ' + e.message, 'err'); }
}

// ══════════════════════════════════════════════════════════════════
//  PAIE
// ══════════════════════════════════════════════════════════════════
function cpPaieTab(t) { _cp.paieTab = t; cpLoadPaie(); }

async function cpLoadPaie() {
  const body = $('cp-paie-body');
  if (!body) return;
  _cpTabs('cp-paie-tabs', [['salaires', 'Salaires du mois'], ['employes', 'Employés'], ['avances', 'Avances']], _cp.paieTab, 'cpPaieTab');
  _cpInv();
  try {
    if (_cp.paieTab === 'salaires') {
      const r = await api(`/api/paie/salaires?periode=${_cp.paieMois}`);
      const tok = encodeURIComponent(localStorage.getItem('token') || '');
      const ed = (s, k) => s.statut === 'BROUILLON'
        ? `<input type="number" min="0" step="0.001" value="${+s[k]}" data-s="${s.id}" data-k="${k}" class="cp-sal" ${_cpW('85px', '')}>` : _cpN(s[k]);
      const st = { BROUILLON: ['Brouillon', 'var(--muted)'], VALIDE: ['Validée · à payer', 'var(--blue)'], PAYE: ['Payée', 'var(--green)'], ANNULE: ['Annulée', 'var(--muted)'] };
      body.innerHTML = `<div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:10px;font-size:11px">
          Mois <input type="month" value="${_cp.paieMois}" onchange="_cp.paieMois=this.value;cpLoadPaie()" ${_cpW('150px', '')}>
          <button class="btn btn-sm" onclick="cpPaiePreparer()">⟳ Préparer le mois</button>
          ${_cpChief() ? '<button class="btn btn-ghost btn-sm" onclick="cpPaieValider()">✓ Valider la sélection</button>' : ''}
          <button class="btn btn-ghost btn-sm" style="color:var(--green)" onclick="cpPaiePayer()">💶 Payer la sélection</button>
          <span style="color:var(--muted)">CNSS salarié ${r.taux.cnss_salarie} % · patronale ${r.taux.cnss_patronal} % (Paramètres › Paie) — IRPP saisi par fiche</span></div>
        ${r.employes_sans_fiche.length ? `<div style="font-size:10px;color:#F59E0B;margin-bottom:6px">${escapeHtml(r.employes_sans_fiche.length)} employé(s) sans fiche ce mois : ${r.employes_sans_fiche.map(e => _cpEsc(e.nom)).join(', ')} — « Préparer le mois »</div>` : ''}
        <div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;font-size:11px"><thead><tr style="border-bottom:1px solid var(--border)">
          <th ${_cpTH()}><input type="checkbox" style="width:auto" onchange="document.querySelectorAll('.cp-sel').forEach(c=>c.checked=this.checked)"></th>
          <th ${_cpTH()}>EMPLOYÉ</th><th ${_cpTH()}>BASE</th><th ${_cpTH()}>H. SUP</th><th ${_cpTH()}>PRIMES</th><th ${_cpTH()}>INDEMN.</th><th ${_cpTH()}>ABSENCES</th>
          <th ${_cpTH('text-align:right')}>BRUT</th><th ${_cpTH('text-align:right')}>CNSS</th><th ${_cpTH()}>IRPP</th><th ${_cpTH()}>AUTRES</th><th ${_cpTH()}>AVANCE</th>
          <th ${_cpTH('text-align:right')}>NET</th><th ${_cpTH()}>STATUT</th><th></th></tr></thead>
        <tbody>${r.salaires.map(s => `<tr style="border-bottom:1px solid var(--border);${s.statut === 'ANNULE' ? 'opacity:.5' : ''}">
          <td ${_cpTD()}>${['BROUILLON', 'VALIDE'].includes(s.statut) ? `<input type="checkbox" class="cp-sel" value="${s.id}" style="width:auto">` : ''}</td>
          <td ${_cpTD()}><b>${_cpEsc(s.employe_nom)}</b><div style="font-size:9px;color:var(--muted)">${_cpEsc(s.matricule)} · ${_cpEsc(s.poste || '')}</div></td>
          <td ${_cpTD()}>${ed(s, 'salaire_base')}</td><td ${_cpTD()}>${ed(s, 'heures_sup')}</td><td ${_cpTD()}>${ed(s, 'primes')}</td>
          <td ${_cpTD()}>${ed(s, 'indemnites')}</td><td ${_cpTD()}>${ed(s, 'absences')}</td>
          <td ${_cpTD('text-align:right;font-weight:600')}>${_cpN(s.brut)}</td><td ${_cpTD('text-align:right')}>${_cpN(s.cnss_salarie)}</td>
          <td ${_cpTD()}>${ed(s, 'irpp')}</td><td ${_cpTD()}>${ed(s, 'autres_retenues')}</td>
          <td ${_cpTD()}>${ed(s, 'avances')}${s.statut === 'BROUILLON' && +s.avances_disponibles ? `<div style="font-size:9px;color:var(--muted)">en cours ${_cpN(s.avances_disponibles)}</div>` : ''}</td>
          <td ${_cpTD('text-align:right;font-weight:700')}>${_cpN(s.net_a_payer)}</td>
          <td ${_cpTD(`color:${(st[s.statut] || [])[1]}`)}>${(st[s.statut] || [s.statut])[0]}${s.statut === 'PAYE' ? `<div style="font-size:9px;color:var(--muted)">${_cpD(s.date_paiement)}</div>` : ''}</td>
          <td ${_cpTD('white-space:nowrap')}><button class="fbtn" title="Fiche de paie" onclick="window.open('/api/paie/salaires/${s.id}/fiche?token=${tok}','_blank')">🖨</button>
            ${s.statut !== 'ANNULE' && _cpChief() ? `<button class="fbtn" style="color:var(--red)" title="Annuler" onclick="cpSalAnnuler(${s.id})">◌</button>` : ''}</td></tr>`).join('')
          || '<tr><td colspan="15" style="padding:14px;color:var(--muted)">Aucune fiche. « Préparer le mois » crée une fiche par employé actif (avances en cours déduites).</td></tr>'}</tbody>
        <tfoot><tr style="font-weight:700"><td></td><td ${_cpTD()}>TOTAL</td><td colspan="5"></td><td ${_cpTD('text-align:right')}>${_cpN(r.totaux.brut)}</td>
          <td ${_cpTD('text-align:right')}>${_cpN(r.totaux.cnss_salarie)}</td><td ${_cpTD()}>${_cpN(r.totaux.irpp)}</td><td></td><td ${_cpTD()}>${_cpN(r.totaux.avances)}</td>
          <td ${_cpTD('text-align:right')}>${_cpN(r.totaux.net_a_payer)}</td><td colspan="2" ${_cpTD('font-weight:400;font-size:10px;color:var(--muted)')}>coût employeur ${_cpN(r.totaux.cout_total)}</td></tr></tfoot></table></div>`;
      document.querySelectorAll('.cp-sal').forEach(i => i.addEventListener('change', () => cpSalEdit(+i.dataset.s)));
    } else if (_cp.paieTab === 'employes') {
      const rows = await api('/api/paie/employes') || [];
      _cp.employes = rows;
      body.innerHTML = `<div style="display:flex;gap:8px;margin-bottom:8px">${_cpChief() ? `<button class="btn btn-sm" onclick="cpEmpEdit()">+ Employé</button>
          <button class="btn btn-ghost btn-sm" onclick="cpEmpImport()">⇩ Créer depuis les opérateurs</button>` : ''}</div>
        <table style="width:100%;border-collapse:collapse;font-size:11px"><thead><tr style="border-bottom:1px solid var(--border)">
          <th ${_cpTH()}>MATRICULE</th><th ${_cpTH()}>NOM</th><th ${_cpTH()}>POSTE</th><th ${_cpTH()}>OPÉRATEUR</th><th ${_cpTH()}>CNSS</th><th ${_cpTH()}>EMBAUCHE</th>
          <th ${_cpTH('text-align:right')}>SALAIRE DE BASE</th><th ${_cpTH()}>PAIEMENT</th><th ${_cpTH('text-align:right')}>AVANCES EN COURS</th><th></th></tr></thead>
        <tbody>${rows.map(e => `<tr style="border-bottom:1px solid var(--border);${e.actif ? '' : 'opacity:.5'}"><td ${_cpTD("font-family:'IBM Plex Mono',monospace")}>${_cpEsc(e.matricule)}</td>
          <td ${_cpTD('font-weight:600')}>${_cpEsc(e.nom)} ${_cpEsc(e.prenom || '')}</td><td ${_cpTD()}>${_cpEsc(e.poste || '')}</td><td ${_cpTD()}>${_cpEsc(e.operateur_nom || '')}</td>
          <td ${_cpTD()}>${_cpEsc(e.cnss || '')}</td><td ${_cpTD()}>${_cpD(e.date_embauche)}</td>
          <td ${_cpTD(`text-align:right;${+e.salaire_base ? '' : 'color:var(--red)'}`)}>${_cpN(e.salaire_base)}</td><td ${_cpTD()}>${escapeHtml((e.mode_paiement || '').toLowerCase())}</td>
          <td ${_cpTD('text-align:right')}>${+e.avances_en_cours ? _cpN(e.avances_en_cours) : ''}</td>
          <td ${_cpTD()}>${_cpChief() ? `<button class="fbtn" onclick="cpEmpEdit(${e.id})">✎</button>` : ''}</td></tr>`).join('')
          || '<tr><td colspan="10" style="padding:14px;color:var(--muted)">Aucun employé.</td></tr>'}</tbody></table>`;
    } else {
      const rows = await api('/api/paie/avances') || [];
      const emps = (await api('/api/paie/employes') || []).filter(e => e.actif);
      await _cpComptes();
      body.innerHTML = `<div class="sec" style="padding:10px;margin-bottom:10px"><div style="display:grid;grid-template-columns:1.5fr 1fr 1fr 1.3fr 1fr auto;gap:8px;align-items:end">
          <div class="fg" style="margin:0"><label>Employé</label><select id="cp-a-e" ${_cpInp}>${emps.map(e => `<option value="${e.id}">${_cpEsc(e.nom)} ${_cpEsc(e.prenom || '')}</option>`).join('')}</select></div>
          <div class="fg" style="margin:0"><label>Montant</label><input id="cp-a-m" type="number" min="0" step="0.001" ${_cpInp}></div>
          <div class="fg" style="margin:0"><label>Mode</label><select id="cp-a-mo" ${_cpInp} onchange="document.getElementById('cp-a-c').innerHTML=_cpCompteOpts(this.value)"><option value="ESPECES">Espèces</option><option value="VIREMENT">Virement</option><option value="CHEQUE">Chèque</option></select></div>
          <div class="fg" style="margin:0"><label>Compte</label><select id="cp-a-c" ${_cpInp}>${_cpCompteOpts('ESPECES')}</select></div>
          <div class="fg" style="margin:0"><label>Date</label><input id="cp-a-d" type="date" value="${new Date().toISOString().slice(0, 10)}" ${_cpInp}></div>
          <button class="btn" onclick="cpAvance()">+ Avance</button></div></div>
        <table style="width:100%;border-collapse:collapse;font-size:11px"><thead><tr style="border-bottom:1px solid var(--border)">
          <th ${_cpTH()}>N°</th><th ${_cpTH()}>DATE</th><th ${_cpTH()}>EMPLOYÉ</th><th ${_cpTH()}>MODE</th><th ${_cpTH('text-align:right')}>MONTANT</th><th ${_cpTH('text-align:right')}>RESTE À DÉDUIRE</th><th ${_cpTH()}>DÉDUITE SUR</th><th></th></tr></thead>
        <tbody>${rows.map(a => `<tr style="border-bottom:1px solid var(--border);${a.statut !== 'VALIDE' ? 'opacity:.5' : ''}"><td ${_cpTD("font-family:'IBM Plex Mono',monospace")}>${escapeHtml(a.numero)}</td>
          <td ${_cpTD()}>${_cpD(a.date_avance)}</td><td ${_cpTD()}>${_cpEsc(a.employe_nom)}</td><td ${_cpTD()}>${escapeHtml((a.mode_paiement || '').toLowerCase())}</td>
          <td ${_cpTD('text-align:right;font-weight:600')}>${_cpN(a.montant)}</td><td ${_cpTD('text-align:right')}>${a.statut === 'VALIDE' ? _cpN(a.reste) : 'Annulée'}</td>
          <td ${_cpTD()}>${_cpEsc(a.deduite_sur || '')}</td>
          <td ${_cpTD()}>${a.statut === 'VALIDE' && !+a.montant_deduit && _cpChief() ? `<button class="fbtn" style="color:var(--red)" onclick="cpAvAnnuler(${a.id})">◌</button>` : ''}</td></tr>`).join('')
          || '<tr><td colspan="8" style="padding:14px;color:var(--muted)">Aucune avance.</td></tr>'}</tbody></table>`;
    }
  } catch (e) { body.innerHTML = `<div style="color:var(--red);font-size:11px">${_cpEsc(e.message)}</div>`; }
}

async function cpPaiePreparer() {
  try { const r = await api('/api/paie/salaires/preparer', 'POST', { periode: _cp.paieMois }); _cpInv(); toast(`${r.preparees} fiche(s) préparée(s) ✓`); cpLoadPaie(); }
  catch (e) { toast('Erreur: ' + e.message, 'err', 6000); }
}
async function cpSalEdit(sid) {
  const body = {};
  document.querySelectorAll(`.cp-sal[data-s="${sid}"]`).forEach(i => { body[i.dataset.k] = parseFloat(i.value) || 0; });
  try { await api(`/api/paie/salaires/${sid}`, 'PUT', body); _cpInv(); cpLoadPaie(); } catch (e) { toast('Erreur: ' + e.message, 'err', 6000); cpLoadPaie(); }
}
function _cpSel() { return [...document.querySelectorAll('.cp-sel')].filter(c => c.checked).map(c => parseInt(c.value, 10)); }
async function cpPaieValider() {
  const ids = _cpSel(); if (!ids.length) { toast('Cochez des fiches', 'err'); return; }
  if (!confirm(`Valider ${ids.length} fiche(s) ? Elles ne seront plus modifiables.`)) return;
  try { const r = await api('/api/paie/salaires/valider', 'POST', { ids }); _cpInv(); toast(`${r.validees} validée(s) ✓`); cpLoadPaie(); } catch (e) { toast('Erreur: ' + e.message, 'err'); }
}
async function cpPaiePayer() {
  const ids = _cpSel(); if (!ids.length) { toast('Cochez des fiches validées', 'err'); return; }
  await _cpComptes();
  _cpModal(`PAYER ${ids.length} SALAIRE(S)`, `
    <div class="row2"><div class="fg"><label>Mode</label><select id="cp-s-m" ${_cpInp} onchange="document.getElementById('cp-s-c').innerHTML=_cpCompteOpts(this.value||'VIREMENT')">
      <option value="">Mode de chaque employé</option><option value="VIREMENT">Virement</option><option value="ESPECES">Espèces</option><option value="CHEQUE">Chèque</option></select></div>
      <div class="fg"><label>Compte</label><select id="cp-s-c" ${_cpInp}>${_cpCompteOpts('VIREMENT')}</select></div></div>
    <div class="row2"><div class="fg"><label>Date</label><input type="date" id="cp-s-d" value="${new Date().toISOString().slice(0, 10)}" ${_cpInp}></div>
      <div class="fg"><label>Référence (ordre de virement…)</label><input id="cp-s-r" ${_cpInp}></div></div>
    <div style="font-size:10px;color:var(--muted)">Seules les fiches validées sont payées.</div>`,
    `<button class="btn" style="background:var(--green)" onclick="cpPaiePayerOk([${ids}])">✓ Payer</button>`, 520);
}
async function cpPaiePayerOk(ids) {
  try {
    const r = await api('/api/paie/salaires/payer', 'POST', { ids, mode: $('cp-s-m').value || null, compte_id: $('cp-s-c').value ? parseInt($('cp-s-c').value, 10) : null,
      date_paiement: $('cp-s-d').value || null, reference: $('cp-s-r').value || null });
    closeModal('m-cp'); _cpInv(); toast(`${r.payes} salaire(s) payé(s), ${_cpN(r.total)} TND ✓`); cpLoadPaie();
  } catch (e) { toast('Erreur: ' + e.message, 'err', 6000); }
}
async function cpSalAnnuler(id) {
  const motif = prompt('Annuler cette fiche ? (un salaire payé est contrepassé ; les avances redeviennent à déduire)\n\nMotif :');
  if (!motif || motif.trim().length < 3) return;
  try { await api(`/api/paie/salaires/${id}/annuler`, 'POST', { motif: motif.trim() }); _cpInv(); cpLoadPaie(); } catch (e) { toast('Erreur: ' + e.message, 'err'); }
}
function cpEmpEdit(id = null) {
  const e = id ? (_cp.employes || []).find(x => x.id === id) : { mode_paiement: 'VIREMENT', actif: true, salaire_base: 0 };
  _cpModal(id ? `EMPLOYÉ ${e.matricule}` : 'NOUVEL EMPLOYÉ', `
    <div class="row2"><div class="fg"><label>Nom *</label><input id="cp-e-n" value="${_cpEsc(e.nom || '')}" ${_cpInp}></div>
      <div class="fg"><label>Prénom</label><input id="cp-e-p" value="${_cpEsc(e.prenom || '')}" ${_cpInp}></div></div>
    <div class="row2"><div class="fg"><label>Matricule (vide = auto)</label><input id="cp-e-m" value="${_cpEsc(e.matricule || '')}" ${_cpInp}></div>
      <div class="fg"><label>Poste</label><input id="cp-e-po" value="${_cpEsc(e.poste || '')}" placeholder="Soudeur, chaudronnier, magasinier…" ${_cpInp}></div></div>
    <div class="row2"><div class="fg"><label>CIN</label><input id="cp-e-cin" value="${_cpEsc(e.cin || '')}" ${_cpInp}></div>
      <div class="fg"><label>N° CNSS</label><input id="cp-e-cnss" value="${_cpEsc(e.cnss || '')}" ${_cpInp}></div></div>
    <div class="row2"><div class="fg"><label>Date d'embauche</label><input type="date" id="cp-e-d" value="${_cpD(e.date_embauche) === '—' ? '' : _cpD(e.date_embauche)}" ${_cpInp}></div>
      <div class="fg"><label>Salaire de base mensuel (TND)</label><input id="cp-e-s" type="number" min="0" step="0.001" value="${escapeHtml(+e.salaire_base || 0)}" ${_cpInp}></div></div>
    <div class="row2"><div class="fg"><label>Paiement</label><select id="cp-e-mo" ${_cpInp}>${['VIREMENT', 'ESPECES', 'CHEQUE'].map(m => `<option value="${m}" ${escapeHtml(e.mode_paiement === m ? 'selected' : '')}>${m.toLowerCase()}</option>`).join('')}</select></div>
      <div class="fg"><label>RIB</label><input id="cp-e-rib" value="${_cpEsc(e.rib || '')}" ${_cpInp}></div></div>
    <label style="font-size:11px;display:flex;gap:6px"><input type="checkbox" id="cp-e-a" ${e.actif ? 'checked' : ''} style="width:auto"> Actif</label>`,
    `<button class="btn" onclick="cpEmpSave(${id || 'null'})">💾 Enregistrer</button>`, 600);
}
async function cpEmpSave(id) {
  const e = id ? (_cp.employes || []).find(x => x.id === id) : {};
  const body = { matricule: $('cp-e-m').value.trim() || null, nom: $('cp-e-n').value.trim(), prenom: $('cp-e-p').value.trim() || null,
    poste: $('cp-e-po').value.trim() || null, operateur_id: e.operateur_id || null, cin: $('cp-e-cin').value.trim() || null, cnss: $('cp-e-cnss').value.trim() || null,
    date_embauche: $('cp-e-d').value || null, salaire_base: parseFloat($('cp-e-s').value) || 0, mode_paiement: $('cp-e-mo').value,
    rib: $('cp-e-rib').value.trim() || null, actif: $('cp-e-a').checked };
  if (!body.nom) { toast('Nom obligatoire', 'err'); return; }
  try { await api(id ? `/api/paie/employes/${id}` : '/api/paie/employes', id ? 'PUT' : 'POST', body); closeModal('m-cp'); cpLoadPaie(); }
  catch (er) { toast('Erreur: ' + er.message, 'err'); }
}
async function cpEmpImport() {
  try { const r = await api('/api/paie/employes/depuis-operateurs', 'POST', {}); toast(`${r.crees} employé(s) créé(s) — renseignez leur salaire de base`); cpLoadPaie(); }
  catch (e) { toast('Erreur: ' + e.message, 'err'); }
}
async function cpAvance() {
  try {
    const r = await api('/api/paie/avances', 'POST', { employe_id: parseInt($('cp-a-e').value, 10), montant: parseFloat($('cp-a-m').value) || 0,
      mode_paiement: $('cp-a-mo').value, compte_id: $('cp-a-c').value ? parseInt($('cp-a-c').value, 10) : null, date_avance: $('cp-a-d').value || null });
    _cpInv(); toast(`Avance ${r.numero} ✓ — déduite sur la prochaine paie`); cpLoadPaie();
  } catch (e) { toast('Erreur: ' + e.message, 'err', 6000); }
}
async function cpAvAnnuler(id) {
  const motif = prompt('Annuler cette avance ?\n\nMotif :'); if (!motif || motif.trim().length < 3) return;
  try { await api(`/api/paie/avances/${id}/annuler`, 'POST', { motif: motif.trim() }); _cpInv(); cpLoadPaie(); } catch (e) { toast('Erreur: ' + e.message, 'err'); }
}

// ══════════════════════════════════════════════════════════════════
//  CLÔTURE MENSUELLE
// ══════════════════════════════════════════════════════════════════
async function cpLoadCloture() {
  const body = $('cp-cl-body');
  if (!body) return;
  _cpInv();
  const d = new Date();
  const mois = [];
  for (let i = 0; i < 13; i++) { const x = new Date(d.getFullYear(), d.getMonth() - i, 1); mois.push(`${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}`); }
  if (!_cp.clMois) _cp.clMois = mois[1];
  try {
    const [l, a] = await Promise.all([api('/api/cloture'), api(`/api/cloture/${_cp.clMois}`)]);
    const etat = {}; (l.clotures || []).forEach(c => { etat[c.periode] = c; });
    const r = a.resultat;
    const row = (lbl, v, strong, neg) => `<tr style="border-bottom:1px solid var(--border)"><td ${_cpTD(strong ? 'font-weight:700' : '')}>${lbl}</td>
      <td ${_cpTD(`text-align:right;${strong ? 'font-weight:700;' : ''}${neg ? 'color:var(--red)' : ''}`)}>${neg ? '− ' : ''}${_cpN(v)}</td></tr>`;
    const closed = a.cloture && a.cloture.statut === 'CLOTUREE';
    const tok = encodeURIComponent(localStorage.getItem('token') || '');
    const isAdmin = _cpRole() === 'ADMIN';
    body.innerHTML = `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:12px">${mois.map(m => { const c = etat[m];
        return `<button class="btn ${m === _cp.clMois ? '' : 'btn-ghost'}" style="font-size:10px;padding:4px 9px" onclick="_cp.clMois='${m}';cpLoadCloture()">${m}${c && c.statut === 'CLOTUREE' ? ' 🔒' : ''}</button>`; }).join('')}</div>
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:10px">
        <div style="font-size:14px;font-weight:700">${_cp.clMois} — ${closed ? `🔒 clôturé le ${_cpD(a.cloture.cloture_le)}` : (a.cloture && a.cloture.statut === 'ROUVERTE' ? '🔓 rouvert' : 'ouvert')}
          <span style="font-size:11px;font-weight:400;color:var(--muted)">${escapeHtml(l.periode_cloturee_au ? ' · comptes verrouillés jusqu\'au ' + l.periode_cloturee_au : '')}</span></div>
        <div style="display:flex;gap:6px">
          <button class="btn btn-ghost btn-sm" onclick="window.open('/api/cloture/${_cp.clMois}/export.csv?token=${tok}','_blank')">⬇ CSV</button>
          ${!closed && _cpChief() ? `<button class="btn btn-sm" onclick="cpCloturer(${escapeHtml(a.bloquants.length > 0 && isAdmin)})">🔒 Clôturer ${_cp.clMois}</button>` : ''}
          ${closed && isAdmin ? `<button class="btn btn-ghost btn-sm" style="color:var(--red)" onclick="cpRouvrir()">Rouvrir</button>` : ''}</div></div>
      ${a.bloquants.length ? `<div style="background:rgba(212,43,43,.08);border:1px solid rgba(212,43,43,.3);border-radius:6px;padding:8px 10px;margin-bottom:8px;font-size:11px">
        <b style="color:var(--red)">À régler avant la clôture</b><ul style="margin:4px 0 0 16px">${a.bloquants.map(b => `<li>${_cpEsc(b)}</li>`).join('')}</ul></div>` : (!closed ? '<div style="font-size:11px;color:var(--green);margin-bottom:8px">✓ Aucun point bloquant</div>' : '')}
      ${a.alertes.length ? `<div style="background:rgba(245,158,11,.08);border:1px solid rgba(245,158,11,.3);border-radius:6px;padding:8px 10px;margin-bottom:10px;font-size:11px">
        <b style="color:#F59E0B">À vérifier</b><ul style="margin:4px 0 0 16px">${a.alertes.map(b => `<li>${_cpEsc(b)}</li>`).join('')}</ul></div>` : ''}
      <div style="display:grid;grid-template-columns:1.2fr 1fr;gap:14px">
        <div class="sec" style="padding:10px"><div style="font-size:10px;color:var(--muted);margin-bottom:4px">RÉSULTAT DE GESTION ESTIMÉ (HT)${closed ? ' — chiffres actuels ; figés à la clôture dans l\'export' : ''}</div>
          <table style="width:100%;border-collapse:collapse;font-size:11px">
            ${row('Ventes (factures)', r.ventes_ht)}${r.avoirs_ht ? row('Avoirs clients', r.avoirs_ht, false, true) : ''}
            ${row("Chiffre d'affaires", r.chiffre_affaires_ht, true)}
            ${row('Achats (factures fournisseurs + réceptions non facturées − avoirs)', r.achats_ht, false, true)}
            ${r.charges_par_categorie.map(c => row('Charge — ' + _cpEsc(c.categorie), c.ht, false, true)).join('')}
            ${row('Salaires bruts', r.salaires_bruts, false, true)}${row('CNSS patronale', r.cnss_patronale, false, true)}
            <tr><td ${_cpTD('font-weight:700;font-size:13px')}>Résultat de gestion</td><td ${_cpTD(`text-align:right;font-weight:700;font-size:13px;color:${r.resultat_gestion < 0 ? 'var(--red)' : 'var(--green)'}`)}>${_cpN(r.resultat_gestion)}</td></tr></table>
          <div style="font-size:9px;color:var(--muted);margin-top:4px">Hors variation de stock et amortissements : à rapprocher du résultat comptable.
            Ventes depuis le stock : ${_cpN(r.ventes_stock_ht)} HT pour un coût de ${_cpN(r.cout_ventes_stock)} → marge ${_cpN(r.marge_ventes_stock)}.</div></div>
        <div>
          ${a.tva ? `<div class="sec" style="padding:10px;margin-bottom:10px"><div style="font-size:10px;color:var(--muted);margin-bottom:4px">TVA DU MOIS</div>
            <table style="width:100%;font-size:11px">${row('Collectée', a.tva.collectee)}${row('Déductible', a.tva.deductible)}${row(a.tva.a_payer >= 0 ? 'À payer' : 'Crédit', Math.abs(a.tva.a_payer), true)}</table></div>` : ''}
          <div class="sec" style="padding:10px;margin-bottom:10px"><div style="font-size:10px;color:var(--muted);margin-bottom:4px">TRÉSORERIE AU ${a.au}</div>
            <table style="width:100%;font-size:11px">${a.tresorerie.comptes.map(t => row((t.type === 'CAISSE' ? '💵 ' : '🏦 ') + _cpEsc(t.compte), t.solde)).join('')}${row('Total', a.tresorerie.total, true)}</table></div>
          <div class="sec" style="padding:10px"><div style="font-size:10px;color:var(--muted);margin-bottom:4px">ENCOURS (au moment de la consultation)</div>
            <table style="width:100%;font-size:11px">${row('Créances clients', a.encours.creances_clients)}${row('Dettes fournisseurs', a.encours.dettes_fournisseurs)}</table></div></div></div>
      <div style="font-size:10px;color:var(--muted);margin-top:10px">Clôturer fige ces chiffres et verrouille le mois : plus aucune facture, livraison, charge, paie, règlement ou mouvement daté du mois.
        Seul un administrateur peut rouvrir le dernier mois clôturé.</div>`;
  } catch (e) { body.innerHTML = `<div style="color:var(--red);font-size:11px">${_cpEsc(e.message)}</div>`; }
}

async function cpCloturer(forcer) {
  if (!confirm(`Clôturer ${_cp.clMois} ? Le mois sera verrouillé.${forcer ? '\n\nDes points bloquants restent : la clôture sera FORCÉE (tracée).' : ''}`)) return;
  try { await api(`/api/cloture/${_cp.clMois}`, 'POST', { forcer: !!forcer }); _cpInv(); toast(`${_cp.clMois} clôturé 🔒`); cpLoadCloture(); }
  catch (e) { toast('Erreur: ' + e.message, 'err', 8000); }
}
async function cpRouvrir() {
  const motif = prompt(`Rouvrir ${_cp.clMois} ?\n\nMotif (obligatoire) :`); if (!motif || motif.trim().length < 3) return;
  try { await api(`/api/cloture/${_cp.clMois}/rouvrir`, 'POST', { motif: motif.trim() }); _cpInv(); toast('Mois rouvert'); cpLoadCloture(); }
  catch (e) { toast('Erreur: ' + e.message, 'err', 6000); }
}

window.pageLoaders = window.pageLoaders || {};
window.pageLoaders['charges'] = () => { cpLoadCharges(); };
window.pageLoaders['paie'] = () => { cpLoadPaie(); };
window.pageLoaders['cloture'] = () => { cpLoadCloture(); };
