// ── VENTES DEPUIS LE STOCK ───────────────────────────────────────
// BL "STOCK": lines sold from stock, delivered lot by lot (FEFO), then
// invoiced alone or with other BLs of the same customer.
//   • vsOpenBLEditor()          new direct sale / edit a draft BL
//   • vsCreateBLFromCommande()  draft BL with what is left on a commande
//   • vsOpenBLDetail(id)        detail, delivered quantities, Valider, Annuler
//   • Factures page: "Facturer des BL" (vsLoadBLAFacturer / vsCreateFactureFromBLs)

const _vs = { mats: null, prods: null, clients: null, bl: null, editId: null };

function _vsEsc(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function _vsN(v, d = 3) {
  return (Number(v) || 0).toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d });
}
function _vsQ(v) { return (Number(v) || 0).toLocaleString('fr-FR', { maximumFractionDigits: 3 }); }
function _vsInvalidate() {
  if (typeof apiInvalidate === 'function') {
    ['/api/bl', '/api/factures', '/api/commandes-client', '/api/materiaux'].forEach(apiInvalidate);
  }
}
function _vsList(r) { return Array.isArray(r) ? r : (r && Array.isArray(r.items) ? r.items : []); }

// ── Reference data ───────────────────────────────────────────────
async function vsFillMatSelects() {
  if (!_vs.mats) {
    try { _vs.mats = _vsList(await api('/api/materiaux')); } catch (e) { _vs.mats = []; }
  }
  const opts = '<option value="">— Aucun (produit fabriqué via OF) —</option>' +
    _vs.mats.map(m => `<option value="${m.id}">${_vsEsc(m.code)} · ${_vsEsc(m.nom)} (${_vsQ(m.stock_actuel)} ${_vsEsc(m.unite || '')})</option>`).join('');
  document.querySelectorAll('.vs-mat-select').forEach(sel => {
    const keep = sel.value;
    sel.innerHTML = opts;
    sel.value = keep;
  });
}

function vsProduitSaleFields(pfx) {
  const mat = $(`${pfx}-materiau`)?.value;
  const tva = $(`${pfx}-tva`)?.value;
  return {
    materiau_id: mat ? parseInt(mat, 10) : null,
    taux_tva: tva === '' || tva == null ? null : parseFloat(tva),
    soumis_fodec: !!$(`${pfx}-fodec`)?.checked,
  };
}

async function _vsLoadRefs(force = false) {
  if (force || !_vs.prods) {
    const prods = _vsList(await api('/api/produits'));
    _vs.prods = prods.filter(p => p.materiau_id);
  }
  if (force || !_vs.clients) {
    _vs.clients = _vsList(await api('/api/clients')).filter(c => c.actif !== false);
  }
}

// ── Modals (built once, same look as the other SOFEM modals) ──────
function _vsEnsureModals() {
  if ($('m-vs-bl')) return;
  const wrap = document.createElement('div');
  wrap.innerHTML = `
<div class="overlay" id="m-vs-bl">
  <div class="modal" style="width:920px">
    <div class="modal-h"><div class="modal-title" id="vs-bl-title">🚚 VENTE DEPUIS LE STOCK</div><button class="x" onclick="closeModal('m-vs-bl')">✕</button></div>
    <div class="modal-b">
      <div class="row2">
        <div class="fg"><label>Client *</label><select id="vs-bl-client" onchange="vsOnClientChange()"></select></div>
        <div class="fg"><label>Date de livraison</label><input type="date" id="vs-bl-date"></div>
      </div>
      <div class="row2">
        <div class="fg"><label>Destinataire</label><input type="text" id="vs-bl-dest" placeholder="Nom du client par défaut"></div>
        <div class="fg"><label>Adresse de livraison</label><input type="text" id="vs-bl-addr" placeholder="Adresse du client par défaut"></div>
      </div>
      <div id="vs-bl-situation"></div>
      <div style="overflow-x:auto;margin-top:.5rem">
        <table style="width:100%;border-collapse:collapse;font-size:11px">
          <thead><tr style="color:var(--muted);font-size:9px;text-align:left;border-bottom:1px solid var(--border)">
            <th style="padding:6px">PRODUIT</th><th style="padding:6px;width:110px">DISPONIBLE</th>
            <th style="padding:6px;width:80px">QTÉ</th><th style="padding:6px;width:90px">P.U. HT</th>
            <th style="padding:6px;width:64px">REM. %</th><th style="padding:6px;width:64px">TVA %</th>
            <th style="padding:6px;width:90px;text-align:right">TOTAL HT</th><th style="width:28px"></th>
          </tr></thead>
          <tbody id="vs-bl-lines"></tbody>
        </table>
      </div>
      <button class="btn btn-ghost btn-sm" style="margin-top:6px" onclick="vsAddLine()">+ Ligne</button>
      <div id="vs-bl-total" style="text-align:right;font-weight:700;margin-top:6px"></div>
      <div class="fg"><label>Notes</label><textarea id="vs-bl-notes" rows="2"></textarea></div>
      <div style="font-size:10px;color:var(--muted)">Seuls les produits liés à un article de stock sont proposés (Produits › Article de stock).
        Le prix proposé est le prix client (Tarification) ou le prix de vente du produit.</div>
    </div>
    <div class="modal-f">
      <button class="btn btn-ghost" onclick="closeModal('m-vs-bl')">Annuler</button>
      <button class="btn" onclick="vsSaveBL()">💾 Enregistrer le brouillon</button>
    </div>
  </div>
</div>

<div class="overlay" id="m-vs-detail">
  <div class="modal" style="width:960px">
    <div class="modal-h"><div class="modal-title" id="vs-d-title">BL</div><button class="x" onclick="closeModal('m-vs-detail')">✕</button></div>
    <div class="modal-b" id="vs-d-body"></div>
    <div class="modal-f" id="vs-d-foot"></div>
  </div>
</div>`;
  document.body.appendChild(wrap);
}

// ── BL editor (draft) ────────────────────────────────────────────
async function vsOpenBLEditor(blId = null) {
  _vsEnsureModals();
  try { await _vsLoadRefs(true); } catch (e) { toast('Erreur chargement: ' + e.message, 'err'); return; }
  _vs.editId = blId;
  $('vs-bl-client').innerHTML = '<option value="">— Choisir un client —</option>' +
    _vs.clients.map(c => `<option value="${c.id}">${_vsEsc(c.code ? c.code + ' · ' : '')}${_vsEsc(c.nom)}</option>`).join('');
  $('vs-bl-lines').innerHTML = '';
  $('vs-bl-notes').value = '';
  $('vs-bl-dest').value = '';
  $('vs-bl-addr').value = '';
  $('vs-bl-date').value = new Date().toISOString().slice(0, 10);
  $('vs-bl-client').disabled = false;
  if ($('vs-bl-situation')) $('vs-bl-situation').innerHTML = '';
  if (blId) {
    const bl = await api(`/api/bl/${blId}/detail`);
    $('vs-bl-title').textContent = `✎ BL ${bl.numero} (brouillon)`;
    $('vs-bl-client').value = bl.client_id || '';
    $('vs-bl-client').disabled = true;
    $('vs-bl-date').value = (bl.date_livraison || '').slice(0, 10);
    $('vs-bl-dest').value = bl.destinataire || '';
    $('vs-bl-addr').value = bl.adresse || '';
    $('vs-bl-notes').value = bl.notes || '';
    for (const l of bl.lignes) await vsAddLine(l);
  } else {
    $('vs-bl-title').textContent = '🚚 VENTE DEPUIS LE STOCK — NOUVEAU BL';
    if (!_vs.prods.length) {
      toast('Aucun produit lié au stock. Liez un produit à un article de stock (Produits › ✎).', 'err', 6000);
    }
    await vsAddLine();
  }
  vsRecalc();
  openModal('m-vs-bl');
}

async function vsOnClientChange() {
  const c = (_vs.clients || []).find(x => String(x.id) === $('vs-bl-client').value);
  const box = $('vs-bl-situation');
  if (box) box.innerHTML = c && typeof cfSituationHtml === 'function' ? await cfSituationHtml(c.id) : '';
  if (c && !$('vs-bl-dest').value) $('vs-bl-dest').value = c.nom || '';
  if (c && !$('vs-bl-addr').value) $('vs-bl-addr').value = [c.adresse, c.ville].filter(Boolean).join(', ');
}

async function vsAddLine(l = null) {
  const tr = document.createElement('tr');
  tr.style.borderBottom = '1px solid var(--border)';
  if (l && l.commande_ligne_id) tr.dataset.cmdLigne = l.commande_ligne_id;
  const opts = '<option value="">— Produit —</option>' + (_vs.prods || []).map(p =>
    `<option value="${p.id}" ${l && +l.produit_id === +p.id ? 'selected' : ''}>${_vsEsc(p.code)} · ${_vsEsc(p.nom)}</option>`).join('');
  const inp = 'style="width:100%;padding:4px;border:1px solid var(--border);border-radius:4px;background:var(--bg);color:var(--text);font-size:11px"';
  tr.innerHTML = `
    <td style="padding:4px"><select class="vs-l-prod" ${inp} onchange="vsOnProdChange(this)">${opts}</select></td>
    <td style="padding:4px;font-size:10px" class="vs-l-dispo">—</td>
    <td style="padding:4px"><input type="number" class="vs-l-qte" min="0" step="0.001" value="${l ? +l.quantite : ''}" ${inp} oninput="vsRecalc()"></td>
    <td style="padding:4px"><input type="number" class="vs-l-pu" min="0" step="0.001" value="${l ? +l.prix_unitaire_ht : ''}" ${inp} oninput="vsRecalc()"></td>
    <td style="padding:4px"><input type="number" class="vs-l-rem" min="0" max="100" step="0.01" value="${l ? +l.remise_pct : 0}" ${inp} oninput="vsRecalc()"></td>
    <td style="padding:4px"><input type="number" class="vs-l-tva" min="0" max="100" step="0.001" value="${l ? +l.taux_tva : ''}" ${inp} placeholder="défaut"></td>
    <td style="padding:4px;text-align:right;font-family:'IBM Plex Mono',monospace" class="vs-l-tot">—</td>
    <td style="padding:4px"><button class="fbtn" style="color:var(--red)" onclick="this.closest('tr').remove();vsRecalc()">✕</button></td>`;
  $('vs-bl-lines').appendChild(tr);
  if (l && l.produit_id) await _vsShowDispo(tr, l.produit_id);
}

async function vsOnProdChange(sel) {
  const tr = sel.closest('tr');
  const p = (_vs.prods || []).find(x => String(x.id) === sel.value);
  if (p) {
    if (!tr.querySelector('.vs-l-pu').value) tr.querySelector('.vs-l-pu').value = (+p.prix_vente_ht || 0).toFixed(3);
    tr.querySelector('.vs-l-tva').value = p.taux_tva == null ? '' : +p.taux_tva;
    await _vsShowDispo(tr, p.id);
  } else {
    tr.querySelector('.vs-l-dispo').textContent = '—';
  }
  vsRecalc();
}

async function _vsShowDispo(tr, produitId) {
  const cell = tr.querySelector('.vs-l-dispo');
  try {
    const s = await api(`/api/bl/stock/disponible?produit_id=${produitId}`);
    const exp = s.expire_qte > 0 ? `<div style="color:var(--red);font-size:9px">${_vsQ(s.expire_qte)} expiré</div>` : '';
    const first = (s.lots || []).find(x => !x.expire);
    cell.innerHTML = `<b style="color:${s.disponible > 0 ? 'var(--green)' : 'var(--red)'}">${_vsQ(s.disponible)}</b>${exp}` +
      (first ? `<div style="font-size:9px;color:var(--muted)">1er lot ${_vsEsc(first.lot_numero)}${escapeHtml(first.date_expiration ? ' · DLC ' + first.date_expiration.slice(0, 10) : '')}</div>` : '');
  } catch (e) { cell.textContent = '?'; }
}

function vsRecalc() {
  let total = 0;
  document.querySelectorAll('#vs-bl-lines tr').forEach(tr => {
    const q = parseFloat(tr.querySelector('.vs-l-qte').value) || 0;
    const pu = parseFloat(tr.querySelector('.vs-l-pu').value) || 0;
    const rem = parseFloat(tr.querySelector('.vs-l-rem').value) || 0;
    const ht = Math.round(q * pu * (1 - rem / 100) * 1000) / 1000;
    tr.querySelector('.vs-l-tot').textContent = ht ? _vsN(ht) : '—';
    total += ht;
  });
  $('vs-bl-total').textContent = `Total HT : ${_vsN(total)} TND`;
}

async function vsSaveBL() {
  const client_id = parseInt($('vs-bl-client').value, 10);
  if (!client_id) { toast('Choisissez le client', 'err'); return; }
  const lignes = [];
  for (const tr of document.querySelectorAll('#vs-bl-lines tr')) {
    const pid = tr.querySelector('.vs-l-prod').value;
    const q = parseFloat(tr.querySelector('.vs-l-qte').value);
    if (!pid && !q) continue;
    if (!pid) { toast('Une ligne n\'a pas de produit', 'err'); return; }
    if (!(q > 0)) { toast('Une ligne n\'a pas de quantité', 'err'); return; }
    const pu = tr.querySelector('.vs-l-pu').value;
    const tva = tr.querySelector('.vs-l-tva').value;
    lignes.push({
      produit_id: parseInt(pid, 10), quantite: q,
      prix_unitaire_ht: pu === '' ? null : parseFloat(pu),
      remise_pct: parseFloat(tr.querySelector('.vs-l-rem').value) || 0,
      taux_tva: tva === '' ? null : parseFloat(tva),
      commande_ligne_id: tr.dataset.cmdLigne ? parseInt(tr.dataset.cmdLigne, 10) : null,
    });
  }
  if (!lignes.length) { toast('Ajoutez au moins une ligne', 'err'); return; }
  const body = {
    date_livraison: $('vs-bl-date').value || null,
    destinataire: $('vs-bl-dest').value || null,
    adresse: $('vs-bl-addr').value || null,
    notes: $('vs-bl-notes').value || null,
    lignes,
  };
  try {
    let id = _vs.editId;
    if (id) {
      await api(`/api/bl/${id}/lignes`, 'PUT', body);
      toast('BL mis à jour ✓');
    } else {
      const r = await api('/api/bl/stock', 'POST', { client_id, ...body });
      id = r.id;
      toast(`BL ${r.numero} créé (brouillon) ✓`);
    }
    _vsInvalidate();
    closeModal('m-vs-bl');
    if (typeof loadBL === 'function') loadBL();
    vsOpenBLDetail(id);
  } catch (e) { toast('Erreur: ' + e.message, 'err', 6000); }
}

// ── From a commande ──────────────────────────────────────────────
async function vsCreateBLFromCommande(cmdId, numero) {
  if (!confirm(`Créer un BL (vente depuis le stock) avec ce qui reste à livrer sur ${numero} ?`)) return;
  try {
    const r = await api(`/api/bl/from-commande/${cmdId}`, 'POST', {});
    _vsInvalidate();
    toast(`${r.message} ✓`);
    if (typeof loadCommandes === 'function') loadCommandes();
    vsOpenBLDetail(r.id);
  } catch (e) { toast('Erreur: ' + e.message, 'err', 6000); }
}

// ── Detail / validate / cancel ───────────────────────────────────
const _VS_STATUT = { DRAFT: ['Brouillon', 'var(--muted)'], LIVRE: ['Livré', 'var(--green)'],
  LIVRE_PARTIEL: ['Livré en partie', '#F59E0B'], ANNULE: ['Annulé', 'var(--red)'] };

async function vsOpenBLDetail(id) {
  _vsEnsureModals();
  let bl;
  try {
    if (typeof apiInvalidate === 'function') apiInvalidate(`/api/bl/${id}`);
    bl = await api(`/api/bl/${id}/detail`);
  } catch (e) { toast('Erreur: ' + e.message, 'err'); return; }
  _vs.bl = bl;
  const draft = bl.statut === 'DRAFT';
  const delivered = bl.statut === 'LIVRE' || bl.statut === 'LIVRE_PARTIEL';
  const st = _VS_STATUT[bl.statut] || [bl.statut, 'var(--muted)'];
  $('vs-d-title').innerHTML = `🚚 BL ${_vsEsc(bl.numero)} <span class="badge" style="font-size:9px;background:${st[1]}20;color:${st[1]}">${st[0]}</span>`;

  const head = `
    <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:8px;font-size:11px;margin-bottom:10px">
      <div><div style="color:var(--muted);font-size:9px">CLIENT</div><b>${_vsEsc(bl.client_nom || bl.destinataire || '—')}</b></div>
      <div><div style="color:var(--muted);font-size:9px">DATE</div>${escapeHtml((bl.date_livraison || '').slice(0, 10))}</div>
      <div><div style="color:var(--muted);font-size:9px">COMMANDE</div>${_vsEsc(bl.commande_numero || 'Vente directe')}</div>
      <div><div style="color:var(--muted);font-size:9px">FACTURE</div>${bl.facture_numero && bl.facture_statut !== 'ANNULEE' ? _vsEsc(bl.facture_numero) : '—'}</div>
    </div>`;

  const rows = bl.lignes.map(l => {
    const lots = (l.lots || []).map(x =>
      `<span style="font-size:9px;font-family:'IBM Plex Mono',monospace;background:var(--bg3);border:1px solid var(--border);border-radius:3px;padding:1px 5px;margin:1px;display:inline-block">${_vsEsc(x.lot_numero || 'sans lot')} · ${_vsQ(x.quantite)}${escapeHtml(x.date_expiration ? ' · DLC ' + x.date_expiration.slice(0, 10) : '')}</span>`).join('');
    const livreCell = draft
      ? `<input type="number" class="vs-d-liv" data-id="${l.id}" min="0" step="0.001" value="${+l.quantite}" style="width:80px;padding:4px;border:1px solid var(--border);border-radius:4px;background:var(--bg);color:var(--text)">`
      : (l.quantite_livree != null ? _vsQ(l.quantite_livree) : '—');
    return `<tr style="border-bottom:1px solid var(--border)">
      <td style="padding:6px">${_vsEsc(l.designation)}<div style="font-size:9px;color:var(--muted)">${_vsEsc(l.materiau_code || '')}</div>
        ${lots ? `<div style="margin-top:3px">${lots}</div>` : (draft ? `<div class="vs-d-dispo" data-prod="${l.produit_id || ''}" data-mat="${l.materiau_id || ''}" style="font-size:9px;color:var(--muted);margin-top:2px"></div>` : '')}</td>
      <td style="padding:6px">${_vsQ(l.quantite)} ${_vsEsc(l.unite || '')}</td>
      <td style="padding:6px">${livreCell}</td>
      <td style="padding:6px;text-align:right">${_vsN(l.prix_unitaire_ht)}${+l.remise_pct ? `<div style="font-size:9px;color:var(--muted)">−${+l.remise_pct} %</div>` : ''}</td>
      <td style="padding:6px;text-align:right">${+l.taux_tva === 0 ? 'Exo.' : (+l.taux_tva) + ' %'}</td>
      <td style="padding:6px;text-align:right;font-family:'IBM Plex Mono',monospace">${_vsN(l.montant_ht)}</td>
      ${delivered ? `<td style="padding:6px;text-align:right;font-family:'IBM Plex Mono',monospace;color:var(--muted)">${l.cout_total != null ? _vsN(l.cout_total) : '—'}</td>
        <td style="padding:6px;text-align:right;font-family:'IBM Plex Mono',monospace;color:${(l.marge || 0) >= 0 ? 'var(--green)' : 'var(--red)'}">${l.marge != null ? _vsN(l.marge) : '—'}</td>` : ''}
    </tr>`;
  }).join('');

  const totals = `
    <div style="display:flex;justify-content:flex-end;gap:18px;margin-top:8px;font-size:11px">
      <div>HT <b>${_vsN(bl.montant_ht)}</b></div><div>TVA <b>${_vsN(bl.montant_tva)}</b></div>
      <div>TTC (hors timbre) <b>${_vsN(bl.montant_ttc)}</b></div>
      ${delivered && bl.marge != null ? `<div>Coût <b>${_vsN(bl.cout_total)}</b></div><div>Marge <b style="color:${bl.marge >= 0 ? 'var(--green)' : 'var(--red)'}">${_vsN(bl.marge)}</b></div>` : ''}
    </div>`;

  $('vs-d-body').innerHTML = head + `
    <div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;font-size:11px">
      <thead><tr style="color:var(--muted);font-size:9px;text-align:left;border-bottom:1px solid var(--border)">
        <th style="padding:6px">DÉSIGNATION / LOTS</th><th style="padding:6px">COMMANDÉ</th><th style="padding:6px">${draft ? 'LIVRÉ (à saisir)' : 'LIVRÉ'}</th>
        <th style="padding:6px;text-align:right">P.U. HT</th><th style="padding:6px;text-align:right">TVA</th><th style="padding:6px;text-align:right">TOTAL HT</th>
        ${delivered ? '<th style="padding:6px;text-align:right">COÛT</th><th style="padding:6px;text-align:right">MARGE</th>' : ''}
      </tr></thead><tbody>${rows}</tbody></table></div>` + totals +
    (draft ? `<div class="row2" style="margin-top:10px"><div class="fg"><label>Date de livraison</label><input type="date" id="vs-d-date" value="${new Date().toISOString().slice(0, 10)}"></div>
      <div style="font-size:10px;color:var(--muted);align-self:center">La validation sort le stock lot par lot (le premier qui expire part en premier, les lots expirés ne sont jamais vendus).
      Une quantité livrée plus petite laisse le reste à livrer sur la commande.</div></div>` : '') +
    (bl.notes ? `<div style="margin-top:8px;font-size:10px;color:var(--muted);white-space:pre-line">${_vsEsc(bl.notes)}</div>` : '');

  const tok = encodeURIComponent(localStorage.getItem('token') || '');
  const canCancel = bl.statut !== 'ANNULE' && !(bl.facture_numero && bl.facture_statut !== 'ANNULEE');
  $('vs-d-foot').innerHTML = `
    <button class="btn btn-ghost" onclick="window.open('/api/bl/${bl.id}/pdf?token=${tok}','_blank')">🖨 PDF</button>
    <button class="btn btn-ghost" onclick="window.open('/api/bl/${bl.id}/pdf?avec_prix=1&token=${tok}','_blank')">🖨 PDF avec prix</button>
    ${canCancel ? `<button class="btn btn-ghost" style="color:var(--red)" onclick="vsCancelBL(${bl.id},'${_vsEsc(bl.numero)}',${delivered})">◌ Annuler le BL</button>` : ''}
    ${draft ? `<button class="btn btn-ghost" onclick="closeModal('m-vs-detail');vsOpenBLEditor(${bl.id})">✎ Modifier</button>
               <button class="btn" style="background:var(--green)" onclick="vsValiderBL()">✓ Valider la livraison</button>` : ''}
    ${delivered && !(bl.facture_numero && bl.facture_statut !== 'ANNULEE') ? `<button class="btn" onclick="closeModal('m-vs-detail');vsGoFacturer(${bl.client_id},${bl.id})">🧾 Facturer</button>` : ''}`;
  openModal('m-vs-detail');
  if (draft) _vsFillDetailDispo();
}

async function _vsFillDetailDispo() {
  for (const el of document.querySelectorAll('#vs-d-body .vs-d-dispo')) {
    const qs = el.dataset.prod ? `produit_id=${el.dataset.prod}` : `materiau_id=${el.dataset.mat}`;
    try {
      const s = await api(`/api/bl/stock/disponible?${qs}`);
      const lots = (s.lots || []).filter(x => !x.expire).slice(0, 3)
        .map(x => `${_vsEsc(x.lot_numero)} ${_vsQ(x.quantite)}${x.date_expiration ? ' (DLC ' + x.date_expiration.slice(0, 10) + ')' : ''}`).join(' → ');
      el.innerHTML = `Disponible <b style="color:${s.disponible > 0 ? 'var(--green)' : 'var(--red)'}">${_vsQ(s.disponible)}</b>` +
        (lots ? ` · ordre de sortie: ${lots}` : '') + (s.sans_lot > 0 ? ` · sans lot ${_vsQ(s.sans_lot)}` : '') +
        (s.expire_qte > 0 ? ` · <span style="color:var(--red)">${_vsQ(s.expire_qte)} expiré (bloqué)</span>` : '');
    } catch (e) { /* silent */ }
  }
}

async function vsValiderBL(forcer = false) {
  const bl = _vs.bl;
  if (!bl) return;
  const lignes = [...document.querySelectorAll('#vs-d-body .vs-d-liv')].map(i => ({
    id: parseInt(i.dataset.id, 10), quantite_livree: parseFloat(i.value) || 0,
  }));
  const total = lignes.reduce((s, l) => s + l.quantite_livree, 0);
  if (!(total > 0)) { toast('Rien n\'est livré. Pour un BL non livré, annulez-le.', 'err'); return; }
  if (!forcer && !confirm(`Valider la livraison du BL ${bl.numero} ?\nLe stock sera sorti lot par lot. Un BL validé n'est plus modifiable.`)) return;
  try {
    const r = await api(`/api/bl/${bl.id}/valider`, 'POST', { date_livraison: $('vs-d-date')?.value || null, lignes, forcer });
    _vsInvalidate();
    toast(r.message + ' ✓', 'ok', 5000);
    if (typeof loadBL === 'function') loadBL();
    vsOpenBLDetail(bl.id);
  } catch (e) {
    if (!forcer && /Plafond de crédit/.test(e.message) && typeof cfIsChief === 'function' && cfIsChief()) {
      if (confirm(e.message + '\n\nVous êtes responsable : forcer la livraison quand même ? (sera tracé)')) return vsValiderBL(true);
      return;
    }
    toast('Erreur: ' + e.message, 'err', 8000);
  }
}

async function vsCancelBL(id, numero, delivered) {
  const reason = prompt(`Annuler le BL ${numero} ?${delivered ? '\nLe stock sera remis sur les mêmes lots.' : ''}\n\nMotif (obligatoire) :`);
  if (reason === null) return;
  if (reason.trim().length < 3) { toast('Motif obligatoire', 'err'); return; }
  try {
    await api(`/api/bl/${id}/annuler-stock`, 'POST', { reason: reason.trim() });
    _vsInvalidate();
    toast(`BL ${numero} annulé ✓`);
    closeModal('m-vs-detail');
    if (typeof loadBL === 'function') loadBL();
  } catch (e) { toast('Erreur: ' + e.message, 'err', 6000); }
}

function vsGoFacturer(clientId, blId) {
  _vs.preselect = { clientId, blId };
  if (typeof navigate === 'function') navigate('factures');
  else vsLoadBLAFacturer();
}

// ── Factures: invoice one or several BLs of a customer ───────────
let _vsAF = { bls: [], clients: [] };

async function vsLoadBLAFacturer() {
  const box = $('fac-bl-box');
  if (!box) return;
  try {
    if (typeof apiInvalidate === 'function') apiInvalidate('/api/factures/bl-a-facturer');
    _vsAF = await api('/api/factures/bl-a-facturer') || { bls: [], clients: [] };
  } catch (e) { box.innerHTML = `<div style="color:var(--red);font-size:11px">${_vsEsc(e.message)}</div>`; return; }
  const sel = $('fac-bl-client');
  const pre = _vs.preselect;
  sel.innerHTML = `<option value="">— Client avec des BL à facturer (${escapeHtml(_vsAF.clients.length)}) —</option>` +
    _vsAF.clients.map(c => `<option value="${c.client_id}">${_vsEsc(c.client_nom)} — ${c.nb_bl} BL · ${_vsN(c.montant_ttc)} TND</option>`).join('');
  if (pre && pre.clientId) sel.value = String(pre.clientId);
  vsRenderBLAFacturer();
}

function vsRenderBLAFacturer() {
  const cid = $('fac-bl-client').value;
  const box = $('fac-bl-list');
  const pre = _vs.preselect;
  _vs.preselect = null;
  if (!cid) { box.innerHTML = ''; $('fac-bl-estimate').innerHTML = ''; return; }
  const bls = _vsAF.bls.filter(b => String(b.client_id) === cid);
  box.innerHTML = `<table style="width:100%;border-collapse:collapse;font-size:11px">
    <thead><tr style="color:var(--muted);font-size:9px;text-align:left;border-bottom:1px solid var(--border)">
      <th style="padding:6px;width:28px"><input type="checkbox" checked onchange="document.querySelectorAll('.vs-af-cb').forEach(c=>c.checked=this.checked);vsEstimate()"></th>
      <th style="padding:6px">BL</th><th style="padding:6px">DATE</th><th style="padding:6px">COMMANDE</th><th style="padding:6px">STATUT</th>
      <th style="padding:6px;text-align:right">HT</th><th style="padding:6px;text-align:right">TTC (hors timbre)</th></tr></thead>
    <tbody>${bls.map(b => `<tr style="border-bottom:1px solid var(--border)">
      <td style="padding:6px"><input type="checkbox" class="vs-af-cb" value="${b.id}" ${!pre || !pre.blId || +pre.blId === +b.id ? 'checked' : ''} onchange="vsEstimate()"></td>
      <td style="padding:6px;font-family:'IBM Plex Mono',monospace"><a href="#" style="color:var(--red);text-decoration:none;font-weight:600" onclick="vsOpenBLDetail(${b.id});return false">${_vsEsc(b.numero)}</a></td>
      <td style="padding:6px">${escapeHtml((b.date_livraison || '').slice(0, 10))}</td>
      <td style="padding:6px">${_vsEsc(b.commande_numero || 'Vente directe')}</td>
      <td style="padding:6px">${b.statut === 'LIVRE_PARTIEL' ? 'Livré en partie' : 'Livré'}</td>
      <td style="padding:6px;text-align:right">${_vsN(b.montant_ht)}</td>
      <td style="padding:6px;text-align:right">${_vsN(b.montant_ttc)}</td></tr>`).join('')}</tbody></table>`;
  vsEstimate();
}

function _vsChosenBLs() { return [...document.querySelectorAll('.vs-af-cb')].filter(c => c.checked).map(c => parseInt(c.value, 10)); }

async function vsEstimate() {
  const out = $('fac-bl-estimate');
  const ids = _vsChosenBLs();
  if (!ids.length) { out.innerHTML = ''; return; }
  try {
    const e = await api('/api/factures/estimate-bls', 'POST', { bl_ids: ids });
    const t = e.totaux;
    out.innerHTML = `<div style="display:flex;gap:18px;flex-wrap:wrap;justify-content:flex-end;font-size:11px;margin-top:6px">
      ${(e.tva_recap || []).map(r => `<span style="color:var(--muted)">${+r.taux_tva === 0 ? 'Exonéré' : 'TVA ' + (+r.taux_tva) + ' %'} : base ${_vsN(r.base)} · TVA ${_vsN(r.montant_tva)}</span>`).join('')}
      <span>HT <b>${_vsN(t.montant_ht)}</b></span>${+t.montant_fodec ? `<span>FODEC <b>${_vsN(t.montant_fodec)}</b></span>` : ''}
      <span>TVA <b>${_vsN(t.montant_tva)}</b></span><span>Timbre <b>${_vsN(t.timbre)}</b></span>
      <span style="font-size:13px">TTC <b>${_vsN(t.montant_ttc)} TND</b></span></div>`;
  } catch (err) { out.innerHTML = `<div style="color:var(--red);font-size:11px;text-align:right">${_vsEsc(err.message)}</div>`; }
}

async function vsCreateFactureFromBLs() {
  const ids = _vsChosenBLs();
  if (!ids.length) { toast('Cochez au moins un BL', 'err'); return; }
  try {
    const f = await api('/api/factures/from-bls', 'POST', {
      bl_ids: ids, date_facture: $('fac-bl-date')?.value || null, date_echeance: $('fac-bl-echeance')?.value || null,
    });
    _vsInvalidate();
    toast(`Facture ${f.numero} créée (brouillon) — ${_vsN(f.montant_ttc)} TND TTC ✓`, 'ok', 5000);
    if (typeof loadFactures === 'function') loadFactures(); else vsLoadBLAFacturer();
  } catch (e) { toast('Erreur: ' + e.message, 'err', 6000); }
}

function vsOpenFactureLignesPdf(id) {
  window.open(`/api/factures/${id}/pdf?token=${encodeURIComponent(localStorage.getItem('token') || '')}`, '_blank');
}
