// ── DEVIS (quotations) → COMMANDES CLIENT (sales orders) ─────────
// Order-to-cash front end: quote a customer, accept it, convert to a sales order.

let _devClients = [];
let _devProduits = [];
let _devRates = { tva: 19, fodec: 1, timbre: 1 };

function _devMoney(v) {
  return (Number(v) || 0).toLocaleString('fr-FR', { minimumFractionDigits: 3, maximumFractionDigits: 3 });
}

const _DEV_STATUT = {
  BROUILLON: { l: 'Brouillon', c: 'var(--muted)' },
  ENVOYE:    { l: 'Envoyé',    c: 'var(--blue)' },
  ACCEPTE:   { l: 'Accepté',   c: 'var(--green)' },
  REFUSE:    { l: 'Refusé',    c: 'var(--red)' },
  EXPIRE:    { l: 'Expiré',    c: '#F59E0B' },
  CONVERTI:  { l: 'Converti',  c: 'var(--green)' },
};
const _CMD_STATUT = {
  CONFIRMEE:     { l: 'Confirmée',      c: 'var(--blue)' },
  EN_PRODUCTION: { l: 'En production',  c: '#F59E0B' },
  LIVREE:        { l: 'Livrée',         c: 'var(--green)' },
  FACTUREE:      { l: 'Facturée',       c: 'var(--green)' },
  ANNULEE:       { l: 'Annulée',        c: 'var(--red)' },
};

function _badge(map, s) {
  const cfg = map[s] || { l: s || '—', c: 'var(--muted)' };
  return `<span class="badge" style="font-size:8px;background:${cfg.c}20;color:${cfg.c};padding:3px 7px;border-radius:4px;font-weight:600">${cfg.l}</span>`;
}

function _devNormalizeList(resp) {
  // Accept array, or {items|data|rows|clients|produits: [...]}
  if (Array.isArray(resp)) return resp;
  if (resp && typeof resp === 'object') {
    for (const k of ['items', 'data', 'rows', 'clients', 'produits', 'results']) {
      if (Array.isArray(resp[k])) return resp[k];
    }
  }
  return [];
}

// ── reference data (clients / produits / fiscal rates) ─────────

async function loadDevisRates() {
  try {
    const s = await api('/api/settings');
    const flat = {};
    const visit = (o) => {
      if (Array.isArray(o)) o.forEach(visit);
      else if (o && typeof o === 'object') {
        if ('cle' in o && 'valeur' in o) flat[o.cle] = o.valeur;
        else Object.values(o).forEach(visit);
      }
    };
    visit(s);
    _devRates.tva = parseFloat(flat.tva_rate ?? flat.tva_pourcentage ?? 19) || 19;
    _devRates.fodec = parseFloat(flat.fodec_rate ?? 1) || 0;
    _devRates.timbre = parseFloat(flat.timbre_montant ?? 1) || 0;
  } catch (e) { /* keep defaults */ }
}

function _devClientOptions(selected) {
  if (!_devClients.length) return '<option value="">⚠ Aucun client chargé</option>';
  return '<option value="">— Client —</option>' +
    _devClients.map(c => `<option value="${c.id}" ${String(selected) === String(c.id) ? 'selected' : ''}>${c.nom || ('Client #' + c.id)}</option>`).join('');
}

function _devProduitOptions() {
  if (!_devProduits.length) return '<option value="">— Produit (optionnel) —</option>';
  return '<option value="">— Produit (optionnel) —</option>' +
    _devProduits.map(p => `<option value="${p.id}" data-pu="${p.prix_vente_ht || 0}" data-nom="${(p.nom || '').replace(/"/g, '&quot;')}">${p.nom}${p.prix_vente_ht ? ' · ' + _devMoney(p.prix_vente_ht) : ''}</option>`).join('');
}

function populateDevClientSelect() {
  const cs = $('dev-client');
  if (cs) cs.innerHTML = _devClientOptions(cs.value);
}

// Fetch a list with retry/backoff so a cold-starting (sleeping) Render instance
// — where the first calls 503 for ~30-60s — self-heals instead of leaving the
// dropdowns blank. Retries only on error; a real empty array is accepted as-is.
async function _devFetchList(path, tries = 4) {
  for (let i = 0; i < tries; i++) {
    try {
      return _devNormalizeList(await api(path));
    } catch (e) {
      if (i === tries - 1) throw e;
      await new Promise(r => setTimeout(r, 2000 * (i + 1)));  // 2s, 4s, 6s
    }
  }
  return [];
}

// Always (re)fetch and (re)populate — no sticky flag, so a slow/failed first
// load self-heals on the next call (page open or Actualiser).
async function loadDevisRefData() {
  const [cl, pr] = await Promise.all([
    _devFetchList('/api/clients').catch(() => null),
    _devFetchList('/api/produits').catch(() => null),
  ]);
  if (cl === null) toast('Clients non chargés — cliquez ↺ Actualiser', 'err');
  else _devClients = cl;
  if (pr === null) toast('Produits non chargés — cliquez ↺ Actualiser', 'err');
  else _devProduits = pr;

  populateDevClientSelect();
  // refresh any line whose product dropdown is still empty
  document.querySelectorAll('#dev-lignes .dev-l-prod').forEach(sel => {
    if (sel.options.length <= 1) sel.innerHTML = _devProduitOptions();
  });
}

// ── quick-create client (for a first-time customer) ───────────

function toggleNewClient(show) {
  const box = $('dev-newclient');
  if (!box) return;
  box.style.display = show ? 'block' : 'none';
  if (show) { const n = $('nc-nom'); if (n) n.focus(); }
}

async function saveNewClient() {
  const nom = ($('nc-nom')?.value || '').trim();
  if (!nom) { toast('Le nom du client est requis', 'err'); return; }
  const val = (id) => { const e = $(id); return e && e.value.trim() ? e.value.trim() : null; };
  const payload = {
    nom,
    matricule_fiscal: val('nc-mf'),
    telephone: val('nc-tel'),
    ville: val('nc-ville'),
    adresse: val('nc-adresse'),
  };
  try {
    const res = await api('/api/clients', 'POST', payload);
    toast(`Client créé — ${res.code || nom} ✓`);
    await loadDevisRefData();                 // refresh list with the new client
    const sel = $('dev-client');
    if (sel && res.id) sel.value = String(res.id);   // auto-select it for this devis
    ['nc-nom', 'nc-mf', 'nc-tel', 'nc-ville', 'nc-adresse'].forEach(id => { const e = $(id); if (e) e.value = ''; });
    toggleNewClient(false);
  } catch (e) {
    const msg = /403|forbidden|permission|droit/i.test(e.message || '')
      ? "Création client refusée — rôle Manager/Admin requis."
      : 'Erreur: ' + (e.message || e);
    toast(msg, 'err');
  }
}

// ── quick-create product ──────────────────────────────────────

function toggleNewProduit(show) {
  const box = $('dev-newproduit');
  if (!box) return;
  box.style.display = show ? 'block' : 'none';
  if (show) { const n = $('np-nom'); if (n) n.focus(); }
}

async function saveNewProduit() {
  const nom = ($('np-nom')?.value || '').trim();
  if (!nom) { toast('Le nom du produit est requis', 'err'); return; }
  const prix = parseFloat($('np-prix')?.value) || 0;
  const qte  = parseFloat($('np-qte')?.value)  || 1;
  const payload = {
    nom,
    prix_vente_ht: prix,
    code_manuel: ($('np-code')?.value || '').trim() || null,
  };
  try {
    const res = await api('/api/produits', 'POST', payload);
    toast(`Produit créé — ${res.code || nom} ✓`);
    await loadDevisRefData();
    // rebuild every existing line's product <select>, keeping current picks
    document.querySelectorAll('#dev-lignes .dev-l-prod').forEach(sel => {
      const cur = sel.value;
      sel.innerHTML = _devProduitOptions();
      sel.value = cur;
    });
    // auto-add a new devis line pre-filled with this product + qty
    devAddLigne();
    const lastRow = $('dev-lignes').lastElementChild;
    if (lastRow && res.id) {
      const prodSel = lastRow.querySelector('.dev-l-prod');
      if (prodSel) { prodSel.value = String(res.id); devOnProduitChange(prodSel); }
      const desigEl = lastRow.querySelector('.dev-l-desig');
      if (desigEl && !desigEl.value) desigEl.value = nom;
      const qteEl = lastRow.querySelector('.dev-l-qte');
      if (qteEl) { qteEl.value = qte; }
      const puEl = lastRow.querySelector('.dev-l-pu');
      if (puEl) { puEl.value = prix; }
    }
    devRecalcTotal();
    ['np-nom', 'np-prix', 'np-qte', 'np-code'].forEach(id => { const el = $(id); if (el) el.value = id === 'np-qte' ? '1' : ''; });
    toggleNewProduit(false);
  } catch (e) {
    const msg = /403|forbidden|permission|droit/i.test(e.message || '')
      ? "Création produit refusée — rôle Manager/Admin requis."
      : 'Erreur: ' + (e.message || e);
    toast(msg, 'err');
  }
}

// ── DEVIS page ─────────────────────────────────────────────────

async function loadDevis() {
  await Promise.all([loadDevisRefData(), loadDevisRates()]);
  if ($('dev-lignes') && !$('dev-lignes').children.length) devAddLigne();
  devRecalcTotal();
  try {
    const rows = _devNormalizeList(await api('/api/devis'));
    renderDevisTable(rows);
  } catch (e) {
    toast('Erreur devis: ' + e.message, 'err');
  }
}

function renderDevisTable(rows) {
  const el = $('dev-table');
  if (!el) return;
  if (!rows.length) {
    el.innerHTML = '<div style="padding:24px;text-align:center;color:var(--muted);font-size:12px">Aucun devis pour le moment.</div>';
    return;
  }
  el.innerHTML = `<table style="width:100%;border-collapse:collapse;font-size:11px">
    <thead><tr style="border-bottom:1px solid var(--border);color:var(--muted);font-size:9px;text-align:left">
      <th style="padding:9px 8px">N°</th><th style="padding:9px 8px">DATE</th><th style="padding:9px 8px">VALIDITÉ</th>
      <th style="padding:9px 8px">CLIENT</th><th style="padding:9px 8px;text-align:right">TOTAL TTC</th>
      <th style="padding:9px 8px">STATUT</th><th style="padding:9px 8px;text-align:right">ACTIONS</th>
    </tr></thead>
    <tbody>${rows.map(d => `<tr style="border-bottom:1px solid var(--border)" onmouseover="this.style.background='var(--bg3)'" onmouseout="this.style.background=''">
      <td style="padding:9px 8px;font-family:'IBM Plex Mono',monospace;font-weight:600">${d.numero}</td>
      <td style="padding:9px 8px">${(d.date_devis || '').slice(0, 10)}</td>
      <td style="padding:9px 8px">${(d.date_validite || '—').slice(0, 10)}</td>
      <td style="padding:9px 8px">${d.client_name || '—'}</td>
      <td style="padding:9px 8px;text-align:right;font-weight:600">${_devMoney(d.montant_ttc)} <span style="color:var(--muted);font-size:9px">TND</span></td>
      <td style="padding:9px 8px">${_badge(_DEV_STATUT, d.statut)}</td>
      <td style="padding:9px 8px;text-align:right;white-space:nowrap">
        <button class="btn btn-ghost" style="padding:4px 8px;font-size:10px" onclick="printDevis(${d.id})" title="Imprimer PDF">🖨️</button>
        ${d.statut !== 'CONVERTI'
          ? `<select onchange="setDevisStatut(${d.id}, this.value)" title="Changer le statut" style="font-size:10px;padding:3px 5px;border:1px solid var(--border);border-radius:4px;background:var(--bg2);color:var(--text)">
              ${['BROUILLON', 'ENVOYE', 'ACCEPTE', 'REFUSE', 'EXPIRE'].map(s => `<option value="${s}" ${d.statut === s ? 'selected' : ''}>${_DEV_STATUT[s].l}</option>`).join('')}
            </select>
            <button class="btn" style="padding:4px 9px;font-size:10px" onclick="convertDevis(${d.id},'${d.numero}')" title="Convertir en commande">➡ Commande</button>`
          : '<span style="font-size:9px;color:var(--muted)">→ commande créée</span>'}
        <button class="btn btn-ghost" style="padding:4px 8px;font-size:10px;color:var(--red)" onclick="deleteDevis(${d.id},'${d.numero}')" title="Supprimer">🗑</button>
      </td>
    </tr>`).join('')}</tbody></table>`;
}

function devAddLigne() {
  const wrap = $('dev-lignes');
  if (!wrap) return;
  const row = document.createElement('div');
  row.className = 'dev-ligne';
  row.style.cssText = 'display:grid;grid-template-columns:2fr 2.2fr 0.8fr 1fr 1.1fr 32px;gap:8px;align-items:center;margin-bottom:7px';
  const inp = 'padding:8px;border:1px solid var(--border);border-radius:6px;font-size:11px;background:var(--bg2);color:var(--text)';
  row.innerHTML = `
    <select class="dev-l-prod" onchange="devOnProduitChange(this)" style="${inp}">${_devProduitOptions()}</select>
    <input class="dev-l-desig" placeholder="Désignation" style="${inp}">
    <input class="dev-l-qte" type="number" min="0" step="0.001" value="1" oninput="devRecalcTotal()" style="${inp};text-align:right">
    <input class="dev-l-pu" type="number" min="0" step="0.001" value="0" placeholder="PU HT" oninput="devRecalcTotal()" style="${inp};text-align:right">
    <div class="dev-l-tot" style="text-align:right;font-size:11px;font-weight:600">0.000</div>
    <button class="btn btn-ghost" style="padding:4px 6px;color:var(--red)" title="Retirer la ligne" onclick="this.closest('.dev-ligne').remove();devRecalcTotal()">✕</button>`;
  wrap.appendChild(row);
}

function devOnProduitChange(sel) {
  const opt = sel.options[sel.selectedIndex];
  const row = sel.closest('.dev-ligne');
  if (!opt || !row) return;
  if (opt.value) {
    const desig = row.querySelector('.dev-l-desig');
    const pu = row.querySelector('.dev-l-pu');
    if (desig && !desig.value) desig.value = opt.dataset.nom || '';
    if (pu) pu.value = opt.dataset.pu || 0;
  }
  devRecalcTotal();
}

function devRecalcTotal() {
  let ht = 0;
  document.querySelectorAll('#dev-lignes .dev-ligne').forEach(row => {
    const qte = parseFloat(row.querySelector('.dev-l-qte')?.value) || 0;
    const pu = parseFloat(row.querySelector('.dev-l-pu')?.value) || 0;
    const tot = qte * pu;
    const cell = row.querySelector('.dev-l-tot');
    if (cell) cell.textContent = _devMoney(tot);
    ht += tot;
  });
  const fodec = ht * (_devRates.fodec / 100);
  const tva = (ht + fodec) * (_devRates.tva / 100);
  const timbre = _devRates.timbre;
  const ttc = ht + fodec + tva + timbre;
  const set = (id, v) => { const e = $(id); if (e) e.textContent = _devMoney(v) + ' TND'; };
  set('dev-total-ht', ht);
  set('dev-total-fodec', fodec);
  set('dev-total-tva', tva);
  set('dev-total-timbre', timbre);
  set('dev-total-ttc', ttc);
  const fl = $('dev-fodec-label'); if (fl) fl.textContent = `Fodec (${_devRates.fodec}%)`;
  const tl = $('dev-tva-label'); if (tl) tl.textContent = `TVA (${_devRates.tva}%)`;
}

function _devCollectLignes() {
  const lignes = [];
  document.querySelectorAll('#dev-lignes .dev-ligne').forEach(row => {
    const designation = row.querySelector('.dev-l-desig')?.value.trim();
    const quantite = parseFloat(row.querySelector('.dev-l-qte')?.value) || 0;
    const prix_unitaire_ht = parseFloat(row.querySelector('.dev-l-pu')?.value) || 0;
    const produit_id = row.querySelector('.dev-l-prod')?.value || null;
    if (designation && quantite > 0) lignes.push({ designation, quantite, prix_unitaire_ht, produit_id });
  });
  return lignes;
}

async function saveDevis() {
  const lignes = _devCollectLignes();
  if (!lignes.length) { toast('Ajoutez au moins une ligne (désignation + quantité)', 'err'); return; }
  const payload = {
    client_id: $('dev-client')?.value || null,
    date_validite: $('dev-validite')?.value || null,
    notes: $('dev-notes')?.value || '',
    lignes,
  };
  try {
    const d = await api('/api/devis', 'POST', payload);
    toast(`Devis ${d.numero} créé ✓`);
    $('dev-lignes').innerHTML = '';
    devAddLigne();
    if ($('dev-client')) $('dev-client').value = '';
    if ($('dev-validite')) $('dev-validite').value = '';
    if ($('dev-notes')) $('dev-notes').value = '';
    devRecalcTotal();
    loadDevis();
  } catch (e) {
    toast('Erreur: ' + e.message, 'err');
  }
}

async function setDevisStatut(id, statut) {
  try { await api(`/api/devis/${id}/statut`, 'PUT', { statut }); toast('Statut mis à jour ✓'); loadDevis(); }
  catch (e) { toast('Erreur: ' + e.message, 'err'); loadDevis(); }
}

async function convertDevis(id, numero) {
  if (!confirm(`Convertir le devis ${numero} en commande client ?`)) return;
  try {
    const cmd = await api(`/api/devis/${id}/convert`, 'POST', {});
    toast(`Commande ${cmd.numero} créée ✓`);
    loadDevis();
  } catch (e) { toast('Erreur: ' + e.message, 'err'); }
}

async function deleteDevis(id, numero) {
  if (!confirm(`Supprimer le devis ${numero} ?`)) return;
  try { await api(`/api/devis/${id}`, 'DELETE'); toast('Supprimé ✓'); loadDevis(); }
  catch (e) { toast('Erreur: ' + e.message, 'err'); }
}

// ── COMMANDES CLIENT page ──────────────────────────────────────

async function loadCommandes() {
  try {
    const rows = _devNormalizeList(await api('/api/commandes-client'));
    renderCommandesTable(rows);
  } catch (e) {
    toast('Erreur commandes: ' + e.message, 'err');
  }
}

function renderCommandesTable(rows) {
  const el = $('cmd-table');
  if (!el) return;
  if (!rows.length) {
    el.innerHTML = '<div style="padding:24px;text-align:center;color:var(--muted);font-size:12px">Aucune commande. Convertissez un devis accepté.</div>';
    return;
  }
  el.innerHTML = `<table style="width:100%;border-collapse:collapse;font-size:11px">
    <thead><tr style="border-bottom:1px solid var(--border);color:var(--muted);font-size:9px;text-align:left">
      <th style="padding:9px 8px">N°</th><th style="padding:9px 8px">DATE</th><th style="padding:9px 8px">DEVIS</th>
      <th style="padding:9px 8px">CLIENT</th><th style="padding:9px 8px">LIVRAISON</th>
      <th style="padding:9px 8px;text-align:right">TOTAL TTC</th><th style="padding:9px 8px">STATUT</th><th style="padding:9px 8px;text-align:right">ACTIONS</th>
    </tr></thead>
    <tbody>${rows.map(c => `<tr style="border-bottom:1px solid var(--border)" onmouseover="this.style.background='var(--bg3)'" onmouseout="this.style.background=''">
      <td style="padding:9px 8px;font-family:'IBM Plex Mono',monospace;font-weight:600">${c.numero}</td>
      <td style="padding:9px 8px">${(c.date_commande || '').slice(0, 10)}</td>
      <td style="padding:9px 8px;font-family:'IBM Plex Mono',monospace;font-size:10px;color:var(--muted)">${c.devis_numero || '—'}</td>
      <td style="padding:9px 8px">${c.client_name || '—'}</td>
      <td style="padding:9px 8px">${(c.date_livraison_prevue || '—').slice(0, 10)}</td>
      <td style="padding:9px 8px;text-align:right;font-weight:600">${_devMoney(c.montant_ttc)} <span style="color:var(--muted);font-size:9px">TND</span></td>
      <td style="padding:9px 8px">${_badge(_CMD_STATUT, c.statut)}</td>
      <td style="padding:9px 8px;text-align:right;white-space:nowrap">
        <button class="btn btn-ghost" style="padding:4px 8px;font-size:10px" onclick="printCommande(${c.id})" title="Imprimer PDF">🖨️</button>
        <select onchange="setCommandeStatut(${c.id}, this.value)" title="Changer le statut" style="font-size:10px;padding:3px 5px;border:1px solid var(--border);border-radius:4px;background:var(--bg2);color:var(--text)">
          ${['CONFIRMEE', 'EN_PRODUCTION', 'LIVREE', 'FACTUREE', 'ANNULEE'].map(s => `<option value="${s}" ${c.statut === s ? 'selected' : ''}>${_CMD_STATUT[s].l}</option>`).join('')}
        </select>
        <button class="btn btn-ghost" style="padding:4px 8px;font-size:10px;color:var(--red)" onclick="deleteCommande(${c.id},'${c.numero}')" title="Supprimer">🗑</button>
      </td>
    </tr>`).join('')}</tbody></table>`;
}

async function setCommandeStatut(id, statut) {
  try { await api(`/api/commandes-client/${id}/statut`, 'PUT', { statut }); toast('Statut mis à jour ✓'); loadCommandes(); }
  catch (e) { toast('Erreur: ' + e.message, 'err'); loadCommandes(); }
}

async function deleteCommande(id, numero) {
  if (!confirm(`Supprimer la commande ${numero} ?`)) return;
  try { await api(`/api/commandes-client/${id}`, 'DELETE'); toast('Supprimé ✓'); loadCommandes(); }
  catch (e) { toast('Erreur: ' + e.message, 'err'); }
}

function printDevis(id) {
  const token = localStorage.getItem('token');
  window.open(`/api/devis/${id}/pdf?token=${encodeURIComponent(token)}`, '_blank');
}

function printCommande(id) {
  const token = localStorage.getItem('token');
  window.open(`/api/commandes-client/${id}/pdf?token=${encodeURIComponent(token)}`, '_blank');
}

window.pageLoaders = window.pageLoaders || {};
window.pageLoaders['devis'] = loadDevis;
window.pageLoaders['commandes-client'] = loadCommandes;
