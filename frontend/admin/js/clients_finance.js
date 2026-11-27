// ── CÔTÉ CLIENT : avoirs, retenue à la source, abandons, remboursements,
//    soldes d'ouverture, plafond de crédit ───────────────────────────────
// Screens (Factures vente page + Créances detail + client form):
//   • cfOpenAvoir(factureId)          credit note window (lines or amount)
//   • cfLoadPanel()                   Avoirs / Retenues / Remboursements tabs
//   • cfAbandon(factureId, …)         write-off of what is left (managers)
//   • cfOpenOuverture()               opening balance of a customer
//   • cfSituationHtml(clientId)       credit limit / encours / credit block

const _cf = { prep: null, tab: 'avoirs', role: null };

function _cfEsc(s) { return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
function _cfN(v) { return (Number(v) || 0).toLocaleString('fr-FR', { minimumFractionDigits: 3, maximumFractionDigits: 3 }); }
function _cfQ(v) { return (Number(v) || 0).toLocaleString('fr-FR', { maximumFractionDigits: 3 }); }
function _cfInvalidate() {
  if (typeof apiInvalidate === 'function') {
    ['/api/factures', '/api/avoirs', '/api/retenues', '/api/remboursements', '/api/creances', '/api/encaissements',
     '/api/clients', '/api/abandons', '/api/bl'].forEach(apiInvalidate);
  }
}
function _cfRole() {
  if (_cf.role) return _cf.role;
  try {
    const t = localStorage.getItem('token') || '';
    _cf.role = JSON.parse(atob(t.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).role;
  } catch (e) { _cf.role = ''; }
  return _cf.role;
}
function cfIsChief() { return ['ADMIN', 'MANAGER'].includes(_cfRole()); }
function _cfPdf(url) { window.open(`${url}?token=${encodeURIComponent(localStorage.getItem('token') || '')}`, '_blank'); }

function _cfEnsureModals() {
  if ($('m-cf-avoir')) return;
  const w = document.createElement('div');
  w.innerHTML = `
<div class="overlay" id="m-cf-avoir">
  <div class="modal" style="width:900px">
    <div class="modal-h"><div class="modal-title" id="cf-av-title">↩ AVOIR</div><button class="x" onclick="closeModal('m-cf-avoir')">✕</button></div>
    <div class="modal-b" id="cf-av-body"></div>
    <div class="modal-f">
      <button class="btn btn-ghost" onclick="closeModal('m-cf-avoir')">Annuler</button>
      <button class="btn" onclick="cfSaveAvoir()">✓ Émettre l'avoir</button>
    </div>
  </div>
</div>
<div class="overlay" id="m-cf-ouv">
  <div class="modal" style="width:480px">
    <div class="modal-h"><div class="modal-title">SOLDE D'OUVERTURE CLIENT</div><button class="x" onclick="closeModal('m-cf-ouv')">✕</button></div>
    <div class="modal-b">
      <div class="fg"><label>Client *</label><select id="cf-ouv-client"></select></div>
      <div class="row2">
        <div class="fg"><label>Montant dû (TND) *</label><input type="number" id="cf-ouv-montant" min="0" step="0.001"></div>
        <div class="fg"><label>Échéance</label><input type="date" id="cf-ouv-ech"></div>
      </div>
      <div class="fg"><label>Référence (ancien livre, facture d'origine…)</label><input type="text" id="cf-ouv-ref"></div>
      <div style="font-size:10px;color:var(--muted)">Ce que le client devait avant SOFEM. Les règlements peuvent le solder. Sans TVA, hors déclaration TVA.</div>
    </div>
    <div class="modal-f">
      <button class="btn btn-ghost" onclick="closeModal('m-cf-ouv')">Annuler</button>
      <button class="btn" onclick="cfSaveOuverture()">✓ Enregistrer</button>
    </div>
  </div>
</div>`;
  document.body.appendChild(w);
}

// ── Credit note window ───────────────────────────────────────────
async function cfOpenAvoir(factureId) {
  _cfEnsureModals();
  let p;
  try {
    if (typeof apiInvalidate === 'function') apiInvalidate('/api/avoirs/preparation');
    p = await api(`/api/avoirs/preparation/${factureId}`);
  } catch (e) { toast('Erreur: ' + e.message, 'err'); return; }
  _cf.prep = p;
  const f = p.facture;
  $('cf-av-title').textContent = `↩ AVOIR SUR ${f.numero} — ${f.client_name || ''}`;
  const inp = 'style="width:100%;padding:4px;border:1px solid var(--border);border-radius:4px;background:var(--bg);color:var(--text);font-size:11px"';
  let body;
  if (p.lignes.length) {
    body = `<div style="font-size:10px;color:var(--muted);margin-bottom:6px">Pour chaque ligne : quantité et prix à créditer, et ce que deviennent les marchandises.
      « Remettre en stock » les remet sur les lots d'origine ; « Perte » = revenues mais jetées ; « Aucun retour » = remise / correction de prix.</div>
      <table style="width:100%;border-collapse:collapse;font-size:11px">
      <thead><tr style="color:var(--muted);font-size:9px;text-align:left;border-bottom:1px solid var(--border)">
        <th style="padding:6px">DÉSIGNATION</th><th style="padding:6px">FACTURÉ</th><th style="padding:6px;width:90px">QTÉ À CRÉDITER</th>
        <th style="padding:6px;width:95px">P.U. HT</th><th style="padding:6px;width:150px">MARCHANDISE</th><th style="padding:6px;text-align:right">MAX HT</th>
      </tr></thead><tbody>${p.lignes.map(l => `<tr style="border-bottom:1px solid var(--border)" data-fl="${l.id}">
        <td style="padding:6px">${_cfEsc(l.designation)}<div style="font-size:9px;color:var(--muted)">${escapeHtml(l.bl_numero || '')} · TVA ${+l.taux_tva === 0 ? 'exo.' : (+l.taux_tva) + ' %'}${+l.qte_retour_deja ? ` · déjà retourné ${_cfQ(l.qte_retour_deja)}` : ''}</div></td>
        <td style="padding:6px">${_cfQ(l.quantite)} ${_cfEsc(l.unite || '')}</td>
        <td style="padding:6px"><input type="number" class="cf-q" min="0" step="0.001" value="0" ${inp} oninput="cfAvoirTotal()"></td>
        <td style="padding:6px"><input type="number" class="cf-pu" min="0" step="0.001" value="${(+l.prix_unitaire_ht).toFixed(3)}" ${inp} oninput="cfAvoirTotal()"></td>
        <td style="padding:6px"><select class="cf-act" ${inp}>
          <option value="AUCUN">Aucun retour (prix)</option>
          ${l.stockable ? '<option value="REMETTRE">Remettre en stock</option>' : ''}
          <option value="PERTE">Perte (jetée)</option></select></td>
        <td style="padding:6px;text-align:right;color:var(--muted)">${_cfN(l.ht_max)}</td></tr>`).join('')}</tbody></table>`;
  } else {
    body = `<div style="font-size:10px;color:var(--muted);margin-bottom:6px">Facture sans lignes (OF ou solde d'ouverture) : avoir sur un montant.</div>
      <div class="row2">
        <div class="fg"><label>Montant HT à créditer *</label><input type="number" id="cf-av-ht" min="0" step="0.001" oninput="cfAvoirTotal()"></div>
        <div class="fg"><label>TVA %</label><input type="number" id="cf-av-tva" min="0" step="0.001" value="${escapeHtml(f.source === 'OUVERTURE' ? 0 : (+f.taux_tva || 0))}" oninput="cfAvoirTotal()"></div>
      </div>`;
  }
  $('cf-av-body').innerHTML = body + `
    <div class="row2" style="margin-top:10px">
      <div class="fg"><label>Motif *</label><input type="text" id="cf-av-motif" placeholder="Retour, poisson abîmé, erreur de prix…"></div>
      <div class="fg"><label>Date</label><input type="date" id="cf-av-date" value="${new Date().toISOString().slice(0, 10)}"></div>
    </div>
    <div id="cf-av-total" style="text-align:right;font-size:12px"></div>
    <div style="font-size:10px;color:var(--muted);text-align:right">Encore créditable : ${_cfN(p.ttc_max)} TTC (le timbre n'est pas crédité). L'avoir règle d'abord cette facture ; le surplus devient un crédit client.</div>`;
  cfAvoirTotal();
  openModal('m-cf-avoir');
}

function cfAvoirTotal() {
  const p = _cf.prep;
  if (!p) return;
  let ht = 0, tva = 0;
  if (p.lignes.length) {
    document.querySelectorAll('#cf-av-body tr[data-fl]').forEach(tr => {
      const l = p.lignes.find(x => String(x.id) === tr.dataset.fl);
      const q = parseFloat(tr.querySelector('.cf-q').value) || 0;
      const pu = parseFloat(tr.querySelector('.cf-pu').value) || 0;
      const h = Math.round(q * pu * (1 - (+l.remise_pct || 0) / 100) * 1000) / 1000;
      ht += h; tva += h * (+l.taux_tva || 0) / 100;
    });
  } else {
    ht = parseFloat($('cf-av-ht')?.value) || 0;
    tva = ht * (parseFloat($('cf-av-tva')?.value) || 0) / 100;
  }
  $('cf-av-total').innerHTML = `HT <b>${_cfN(ht)}</b> · TVA ≈ <b>${_cfN(tva)}</b> · <span style="font-size:13px">Avoir TTC ≈ <b>${_cfN(ht + tva)} TND</b></span>`;
}

async function cfSaveAvoir() {
  const p = _cf.prep;
  const motif = ($('cf-av-motif').value || '').trim();
  if (motif.length < 3) { toast('Motif obligatoire', 'err'); return; }
  const body = { facture_id: p.facture.id, motif, date_avoir: $('cf-av-date').value || null };
  if (p.lignes.length) {
    body.lignes = [...document.querySelectorAll('#cf-av-body tr[data-fl]')].map(tr => ({
      facture_ligne_id: parseInt(tr.dataset.fl, 10),
      quantite: parseFloat(tr.querySelector('.cf-q').value) || 0,
      prix_unitaire_ht: parseFloat(tr.querySelector('.cf-pu').value),
      action_stock: tr.querySelector('.cf-act').value,
    })).filter(l => l.quantite > 0);
    if (!body.lignes.length) { toast('Saisissez une quantité à créditer', 'err'); return; }
  } else {
    body.montant_ht = parseFloat($('cf-av-ht').value) || 0;
    body.taux_tva = parseFloat($('cf-av-tva').value) || 0;
    if (!(body.montant_ht > 0)) { toast('Montant HT obligatoire', 'err'); return; }
  }
  try {
    const a = await api('/api/avoirs', 'POST', body);
    _cfInvalidate();
    closeModal('m-cf-avoir');
    toast(`Avoir ${a.numero} émis — ${_cfN(a.montant_ttc)} TTC${a.disponible > 0.001 ? ` · crédit client ${_cfN(a.disponible)}` : ''} ✓`, 'ok', 6000);
    if (typeof loadFactures === 'function') loadFactures();
  } catch (e) { toast('Erreur: ' + e.message, 'err', 7000); }
}

// ── Write-off ────────────────────────────────────────────────────
async function cfAbandon(factureId, numero, reste) {
  const m = prompt(`Abandon de créance sur ${numero}\nReste : ${_cfN(reste)} TND\n\nMontant à abandonner :`, (+reste).toFixed(3));
  if (m === null) return;
  const motif = prompt('Motif (obligatoire) — petit écart de règlement, client disparu…');
  if (!motif || motif.trim().length < 3) { toast('Motif obligatoire', 'err'); return; }
  try {
    const r = await api(`/api/factures/${factureId}/abandon`, 'POST', { montant: parseFloat(m), motif: motif.trim() });
    _cfInvalidate();
    toast(`${r.numero} : ${_cfN(r.montant)} TND abandonnés ✓`);
    if (typeof loadFactures === 'function') loadFactures();
  } catch (e) { toast('Erreur: ' + e.message, 'err', 6000); }
}

// ── Opening balance ──────────────────────────────────────────────
async function cfOpenOuverture() {
  _cfEnsureModals();
  let clients = [];
  try { clients = await api('/api/clients') || []; } catch (e) { /* */ }
  $('cf-ouv-client').innerHTML = '<option value="">— Client —</option>' +
    clients.map(c => `<option value="${c.id}">${_cfEsc(c.code ? c.code + ' · ' : '')}${_cfEsc(c.nom)}</option>`).join('');
  $('cf-ouv-montant').value = ''; $('cf-ouv-ref').value = ''; $('cf-ouv-ech').value = '';
  openModal('m-cf-ouv');
}

async function cfSaveOuverture() {
  const client_id = parseInt($('cf-ouv-client').value, 10);
  const montant = parseFloat($('cf-ouv-montant').value);
  if (!client_id || !(montant > 0)) { toast('Client et montant obligatoires', 'err'); return; }
  try {
    const r = await api('/api/factures/ouverture', 'POST', { client_id, montant,
      date_echeance: $('cf-ouv-ech').value || null, reference: $('cf-ouv-ref').value || null });
    _cfInvalidate();
    closeModal('m-cf-ouv');
    toast(`Solde d'ouverture ${r.numero} enregistré ✓`);
    if (typeof loadFactures === 'function') loadFactures();
  } catch (e) { toast('Erreur: ' + e.message, 'err'); }
}

// ── Panel on the Factures page: Avoirs / Retenues / Remboursements ─
function cfSetTab(t) { _cf.tab = t; cfLoadPanel(); }

async function cfLoadPanel() {
  const box = $('cf-panel');
  if (!box) return;
  const tabs = [['avoirs', 'Avoirs'], ['retenues', 'Retenues à la source'], ['remb', 'Remboursements'], ['abandons', 'Abandons']];
  const head = `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px">${tabs.map(([k, l]) =>
    `<button class="btn ${escapeHtml(_cf.tab === k ? '' : 'btn-ghost')}" style="font-size:10px;padding:4px 10px" onclick="cfSetTab('${k}')">${l}</button>`).join('')}</div>`;
  const TH = (x = '') => `style="padding:6px;text-align:left;color:var(--muted);font-size:9px;${x}"`;
  const TD = (x = '') => `style="padding:6px;${x}"`;
  try {
    if (typeof apiInvalidate === 'function') ['/api/avoirs', '/api/retenues', '/api/remboursements', '/api/abandons'].forEach(apiInvalidate);
    let html = '';
    if (_cf.tab === 'avoirs') {
      const rows = await api('/api/avoirs') || [];
      const act = { REMETTRE: 'stock', PERTE: 'perte', AUCUN: 'prix' };
      html = rows.length ? `<table style="width:100%;border-collapse:collapse;font-size:11px"><thead><tr style="border-bottom:1px solid var(--border)">
        <th ${TH()}>N°</th><th ${TH()}>DATE</th><th ${TH()}>CLIENT</th><th ${TH()}>FACTURE</th><th ${TH()}>MOTIF</th>
        <th ${TH(`text-align:right`)}>TTC</th><th ${TH(`text-align:right`)}>AFFECTÉ</th><th ${TH(`text-align:right`)}>REMBOURSÉ</th>
        <th ${TH(`text-align:right`)}>CRÉDIT DISPO</th><th ${TH()}>STATUT</th><th ${TH()}></th></tr></thead><tbody>${rows.map(a => `
        <tr style="border-bottom:1px solid var(--border);${a.statut === 'ANNULE' ? 'opacity:.5' : ''}">
          <td ${TD()}><b style="font-family:'IBM Plex Mono',monospace">${escapeHtml(a.numero)}</b></td><td ${TD()}>${escapeHtml((a.date_avoir || '').slice(0, 10))}</td>
          <td ${TD()}>${_cfEsc(a.client_nom)}</td><td ${TD(`font-family:'IBM Plex Mono',monospace;font-size:10px`)}>${escapeHtml(a.facture_numero)}</td>
          <td ${TD()}>${_cfEsc(a.motif)}<div style="font-size:9px;color:var(--muted)">${escapeHtml((a.actions || '').split(',').map(x => act[x] || x).join(' · '))}</div></td>
          <td ${TD(`text-align:right;font-weight:600`)}>${_cfN(a.montant_ttc)}</td><td ${TD(`text-align:right`)}>${_cfN(a.montant_affecte)}</td>
          <td ${TD(`text-align:right`)}>${_cfN(a.montant_rembourse)}</td>
          <td ${TD(`text-align:right;color:${a.disponible > 0.001 ? 'var(--accent)' : 'var(--muted)'};font-weight:600`)}>${_cfN(a.disponible)}</td>
          <td ${TD()}>${a.statut === 'VALIDE' ? 'Émis' : 'Annulé'}</td>
          <td ${TD(`white-space:nowrap;text-align:right`)}>
            <button class="btn btn-ghost" style="font-size:10px;padding:3px 7px" onclick="_cfPdf('/api/avoirs/${a.id}/pdf')" title="PDF">🖨</button>
            ${a.statut === 'VALIDE' && a.disponible > 0.001 ? `<button class="btn btn-ghost" style="font-size:10px;padding:3px 7px;color:var(--green)" onclick="cfAffecterAvoir(${a.id},${a.client_id},${escapeHtml(a.disponible)})" title="Utiliser sur une autre facture">Affecter</button>
              <button class="btn btn-ghost" style="font-size:10px;padding:3px 7px" onclick="cfRembourser(${a.client_id},'avoir',${a.id},${escapeHtml(a.disponible)},'${escapeJs(a.numero)}')" title="Rendre l'argent au client">Rembourser</button>` : ''}
            ${a.statut === 'VALIDE' && cfIsChief() ? `<button class="btn btn-ghost" style="font-size:10px;padding:3px 7px;color:var(--red)" onclick="cfAnnuler('/api/avoirs/${a.id}/annuler','l\\'avoir ${escapeJs(a.numero)}')">◌</button>` : ''}
          </td></tr>`).join('')}</tbody></table>`
        : '<div style="padding:12px;color:var(--muted);font-size:11px">Aucun avoir. Bouton ↩ sur une facture émise pour en créer un.</div>';
    } else if (_cf.tab === 'retenues') {
      const rows = await api('/api/retenues') || [];
      html = rows.length ? `<table style="width:100%;border-collapse:collapse;font-size:11px"><thead><tr style="border-bottom:1px solid var(--border)">
        <th ${TH()}>FACTURE</th><th ${TH()}>DATE</th><th ${TH()}>CLIENT</th><th ${TH(`text-align:right`)}>BASE</th><th ${TH()}>TAUX</th>
        <th ${TH(`text-align:right`)}>RETENUE</th><th ${TH()}>CERTIFICAT</th><th ${TH()}>STATUT</th><th ${TH()}></th></tr></thead><tbody>${rows.map(r => `
        <tr style="border-bottom:1px solid var(--border);${r.statut === 'ANNULE' ? 'opacity:.5' : ''}">
          <td ${TD(`font-family:'IBM Plex Mono',monospace`)}>${escapeHtml(r.facture_numero)}</td><td ${TD()}>${escapeHtml((r.date_facture || '').slice(0, 10))}</td>
          <td ${TD()}>${_cfEsc(r.client_nom)}</td><td ${TD(`text-align:right`)}>${_cfN(r.base)}</td><td ${TD()}>${+r.taux} %</td>
          <td ${TD(`text-align:right;font-weight:600`)}>${_cfN(r.montant)}</td>
          <td ${TD()}>${r.numero_certificat ? `${_cfEsc(r.numero_certificat)} <span style="color:var(--muted);font-size:9px">${escapeHtml((r.date_certificat || '').slice(0, 10))}</span>` : '—'}</td>
          <td ${TD(`color:${r.statut === 'ATTENDU' ? '#F59E0B' : (r.statut === 'RECU' ? 'var(--green)' : 'var(--muted)')}`)}>${{ ATTENDU: 'Certificat attendu', RECU: 'Certificat reçu', ANNULE: 'Annulée' }[r.statut] || r.statut}</td>
          <td ${TD(`white-space:nowrap;text-align:right`)}>${r.statut !== 'ANNULE' ? `
            <button class="btn btn-ghost" style="font-size:10px;padding:3px 7px;color:var(--green)" onclick="cfCertificat(${r.id},${r.montant})">${r.statut === 'ATTENDU' ? 'Certificat reçu' : 'Modifier'}</button>
            <button class="btn btn-ghost" style="font-size:10px;padding:3px 7px;color:var(--red)" onclick="cfAnnuler('/api/retenues/${r.id}/annuler','la retenue de ${escapeJs(r.facture_numero)}')">◌</button>` : ''}</td>
        </tr>`).join('')}</tbody></table>`
        : '<div style="padding:12px;color:var(--muted);font-size:11px">Aucune retenue. Cochez « Soumis à retenue à la source » sur la fiche client : les factures de 1 000 DT et plus la calculent.</div>';
    } else if (_cf.tab === 'remb') {
      const rows = await api('/api/remboursements') || [];
      html = rows.length ? `<table style="width:100%;border-collapse:collapse;font-size:11px"><thead><tr style="border-bottom:1px solid var(--border)">
        <th ${TH()}>N°</th><th ${TH()}>DATE</th><th ${TH()}>CLIENT</th><th ${TH()}>DEPUIS</th><th ${TH()}>MÉTHODE</th><th ${TH(`text-align:right`)}>MONTANT</th><th ${TH()}>STATUT</th><th ${TH()}></th></tr></thead><tbody>${rows.map(r => `
        <tr style="border-bottom:1px solid var(--border);${r.statut === 'ANNULE' ? 'opacity:.5' : ''}">
          <td ${TD(`font-family:'IBM Plex Mono',monospace`)}>${escapeHtml(r.numero)}</td><td ${TD()}>${escapeHtml((r.date_remboursement || '').slice(0, 10))}</td>
          <td ${TD()}>${_cfEsc(r.client_nom)}</td><td ${TD()}>${escapeHtml(r.avoir_numero ? 'Avoir ' + r.avoir_numero : 'Avance ' + (r.encaissement_numero || ''))}</td>
          <td ${TD()}>${escapeHtml(r.methode)}</td><td ${TD(`text-align:right;font-weight:600`)}>${_cfN(r.montant)}</td><td ${TD()}>${r.statut === 'VALIDE' ? 'Fait' : 'Annulé'}</td>
          <td ${TD(`text-align:right`)}>${r.statut === 'VALIDE' && cfIsChief() ? `<button class="btn btn-ghost" style="font-size:10px;padding:3px 7px;color:var(--red)" onclick="cfAnnuler('/api/remboursements/${r.id}/annuler','le remboursement ${escapeJs(r.numero)}')">◌</button>` : ''}</td>
        </tr>`).join('')}</tbody></table>`
        : '<div style="padding:12px;color:var(--muted);font-size:11px">Aucun remboursement.</div>';
    } else {
      const rows = await api('/api/abandons') || [];
      html = rows.length ? `<table style="width:100%;border-collapse:collapse;font-size:11px"><thead><tr style="border-bottom:1px solid var(--border)">
        <th ${TH()}>N°</th><th ${TH()}>FACTURE</th><th ${TH()}>CLIENT</th><th ${TH()}>MOTIF</th><th ${TH(`text-align:right`)}>MONTANT</th><th ${TH()}>STATUT</th><th ${TH()}></th></tr></thead><tbody>${rows.map(a => `
        <tr style="border-bottom:1px solid var(--border);${a.statut === 'ANNULE' ? 'opacity:.5' : ''}">
          <td ${TD(`font-family:'IBM Plex Mono',monospace`)}>${escapeHtml(a.numero)}</td><td ${TD(`font-family:'IBM Plex Mono',monospace`)}>${escapeHtml(a.facture_numero)}</td>
          <td ${TD()}>${_cfEsc(a.client_nom)}</td><td ${TD()}>${_cfEsc(a.motif)}</td><td ${TD(`text-align:right;font-weight:600`)}>${_cfN(a.montant)}</td>
          <td ${TD()}>${a.statut === 'VALIDE' ? 'Validé' : 'Annulé'}</td>
          <td ${TD(`text-align:right`)}>${a.statut === 'VALIDE' && cfIsChief() ? `<button class="btn btn-ghost" style="font-size:10px;padding:3px 7px;color:var(--red)" onclick="cfAnnuler('/api/abandons/${a.id}/annuler','l\\'abandon ${escapeJs(a.numero)}')">◌</button>` : ''}</td>
        </tr>`).join('')}</tbody></table>`
        : '<div style="padding:12px;color:var(--muted);font-size:11px">Aucun abandon de créance.</div>';
    }
    box.innerHTML = head + `<div style="overflow-x:auto">${html}</div>`;
  } catch (e) { box.innerHTML = head + `<div style="color:var(--red);font-size:11px">${_cfEsc(e.message)}</div>`; }
}

async function cfAffecterAvoir(avoirId, clientId, dispo) {
  let open = [];
  try { open = await api(`/api/encaissements/open-invoices?client_id=${clientId}`) || []; } catch (e) { /* */ }
  if (!open.length) { toast('Ce client n\'a pas d\'autre facture ouverte', 'err'); return; }
  const list = open.map((f, i) => `${i + 1}. ${f.numero} — reste ${_cfN(f.reste)}`).join('\n');
  const pick = prompt(`Crédit disponible : ${_cfN(dispo)} TND\nAffecter à quelle facture ?\n\n${list}\n\nNuméro de la ligne :`, '1');
  if (pick === null) return;
  const f = open[parseInt(pick, 10) - 1];
  if (!f) { toast('Choix invalide', 'err'); return; }
  try {
    const r = await api(`/api/avoirs/${avoirId}/affecter`, 'POST', { facture_id: f.id });
    _cfInvalidate();
    toast(`${_cfN(r.montant)} TND affectés à ${f.numero} ✓`);
    cfLoadPanel();
    if (typeof loadFactures === 'function') loadFactures();
  } catch (e) { toast('Erreur: ' + e.message, 'err', 6000); }
}

async function cfRembourser(clientId, kind, sourceId, dispo, label) {
  const m = prompt(`Rembourser au client depuis ${label}\nDisponible : ${_cfN(dispo)} TND\n\nMontant :`, (+dispo).toFixed(3));
  if (m === null) return;
  const methode = (prompt('Méthode : ESPECES, VIREMENT ou CHEQUE', 'VIREMENT') || '').trim().toUpperCase();
  if (!methode) return;
  const reference = prompt('Référence (n° de chèque / virement), facultatif :') || null;
  const body = { client_id: clientId, montant: parseFloat(m), methode, reference };
  body[kind === 'avoir' ? 'avoir_id' : 'encaissement_id'] = sourceId;
  try {
    const r = await api('/api/remboursements', 'POST', body);
    _cfInvalidate();
    toast(`Remboursement ${r.numero} : ${_cfN(r.montant)} TND ✓`);
    cfLoadPanel();
    if (typeof _crCurrentClient !== 'undefined' && _crCurrentClient && typeof showCreanceDetail === 'function') showCreanceDetail(_crCurrentClient);
  } catch (e) { toast('Erreur: ' + e.message, 'err', 6000); }
}

async function cfCertificat(rid, montant) {
  const num = prompt('N° du certificat de retenue reçu du client :');
  if (num === null || !num.trim()) return;
  const m = prompt('Montant retenu indiqué sur le certificat :', (+montant).toFixed(3));
  if (m === null) return;
  try {
    await api(`/api/retenues/${rid}`, 'PUT', { numero_certificat: num.trim(), montant: parseFloat(m) });
    _cfInvalidate();
    toast('Certificat enregistré ✓');
    cfLoadPanel();
    if (typeof loadFactures === 'function') loadFactures();
  } catch (e) { toast('Erreur: ' + e.message, 'err', 6000); }
}

async function cfAnnuler(url, label) {
  const motif = prompt(`Annuler ${label} ?\n\nMotif (obligatoire) :`);
  if (motif === null) return;
  if (motif.trim().length < 3) { toast('Motif obligatoire', 'err'); return; }
  try {
    await api(url, 'POST', { motif: motif.trim() });
    _cfInvalidate();
    toast('Annulé ✓');
    cfLoadPanel();
    if (typeof loadFactures === 'function') loadFactures();
  } catch (e) { toast('Erreur: ' + e.message, 'err', 7000); }
}

// ── Client situation (credit limit, encours, credit) ───────────────
async function cfSituationHtml(clientId) {
  try {
    if (typeof apiInvalidate === 'function') apiInvalidate(`/api/clients/${clientId}/situation`);
    const s = await api(`/api/clients/${clientId}/situation`);
    const pl = s.plafond_credit;
    const color = s.depasse ? 'var(--red)' : 'var(--green)';
    return `<div style="display:flex;gap:16px;flex-wrap:wrap;font-size:11px;padding:6px 8px;background:var(--bg3);border:1px solid var(--border);border-radius:6px;margin:6px 0">
      <span>Encours <b>${_cfN(s.encours.total)}</b><span style="color:var(--muted);font-size:9px"> (factures ${_cfN(s.encours.factures)}${s.encours.brouillons > 0.001 ? ` · brouillons ${_cfN(s.encours.brouillons)}` : ''} · BL non facturés ${_cfN(s.encours.bl_non_factures)})</span></span>
      <span>Plafond <b>${pl == null ? 'aucun' : _cfN(pl)}</b>${pl != null ? ` · <b style="color:${color}">${s.depasse ? 'dépassé de ' + _cfN(-s.disponible_plafond) : 'reste ' + _cfN(s.disponible_plafond)}</b>` : ''}</span>
      ${s.credit.total > 0.001 ? `<span style="color:var(--accent)">Crédit client <b>${_cfN(s.credit.total)}</b> <span style="font-size:9px">(avances ${_cfN(s.credit.avances)} · avoirs ${_cfN(s.credit.avoirs)})</span></span>` : ''}
      ${s.retenues_attendues.nb ? `<span style="color:#F59E0B">${escapeHtml(s.retenues_attendues.nb)} certificat(s) de retenue attendu(s) · ${_cfN(s.retenues_attendues.montant)}</span>` : ''}
    </div>`;
  } catch (e) { return ''; }
}
