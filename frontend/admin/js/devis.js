// ── DEVIS (quotations) → COMMANDES CLIENT (sales orders) ─────────
// Order-to-cash front end: quote a customer, accept it, convert to a sales order.

let _devClients = [];
let _devProduits = [];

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
  return `<span class="badge" style="font-size:8px;background:${cfg.c}20;color:${cfg.c};padding:2px 6px;border-radius:4px">${cfg.l}</span>`;
}

async function ensureDevisFormData() {
  if (!_devClients.length) {
    try { _devClients = await api('/api/clients') || []; } catch (e) { _devClients = []; }
  }
  if (!_devProduits.length) {
    try { _devProduits = await api('/api/produits') || []; } catch (e) { _devProduits = []; }
  }
  const cs = $('dev-client');
  if (cs && !cs.dataset.init) {
    cs.innerHTML = '<option value="">— Client —</option>' +
      _devClients.map(c => `<option value="${c.id}">${c.nom}</option>`).join('');
    cs.dataset.init = '1';
  }
}

// ── DEVIS ──────────────────────────────────────────────────────

async function loadDevis() {
  await ensureDevisFormData();
  if ($('dev-lignes') && !$('dev-lignes').children.length) devAddLigne();
  try {
    const rows = await api('/api/devis');
    renderDevisTable(Array.isArray(rows) ? rows : []);
  } catch (e) {
    toast('Erreur devis: ' + e.message, 'err');
  }
}

function renderDevisTable(rows) {
  const el = $('dev-table');
  if (!el) return;
  if (!rows.length) {
    el.innerHTML = '<div style="padding:20px;text-align:center;color:var(--muted);font-size:12px">Aucun devis.</div>';
    return;
  }
  el.innerHTML = `<table style="width:100%;border-collapse:collapse;font-size:11px">
    <thead><tr style="border-bottom:1px solid var(--border);color:var(--muted);font-size:9px;text-align:left">
      <th style="padding:8px">N°</th><th style="padding:8px">DATE</th><th style="padding:8px">VALIDITÉ</th>
      <th style="padding:8px">CLIENT</th><th style="padding:8px;text-align:right">TTC</th>
      <th style="padding:8px">STATUT</th><th style="padding:8px;text-align:right">ACTIONS</th>
    </tr></thead>
    <tbody>${rows.map(d => `<tr style="border-bottom:1px solid var(--border)">
      <td style="padding:8px;font-family:'IBM Plex Mono',monospace;font-weight:600">${d.numero}</td>
      <td style="padding:8px">${(d.date_devis || '').slice(0, 10)}</td>
      <td style="padding:8px">${(d.date_validite || '—').slice(0, 10)}</td>
      <td style="padding:8px">${d.client_name || '—'}</td>
      <td style="padding:8px;text-align:right;font-weight:600">${_devMoney(d.montant_ttc)}</td>
      <td style="padding:8px">${_badge(_DEV_STATUT, d.statut)}</td>
      <td style="padding:8px;text-align:right;white-space:nowrap">
        ${d.statut !== 'CONVERTI'
          ? `<select onchange="setDevisStatut(${d.id}, this.value)" style="font-size:10px;padding:2px 4px;border:1px solid var(--border);border-radius:4px;background:var(--bg2);color:var(--text)">
              ${['BROUILLON', 'ENVOYE', 'ACCEPTE', 'REFUSE', 'EXPIRE'].map(s => `<option value="${s}" ${d.statut === s ? 'selected' : ''}>${_DEV_STATUT[s].l}</option>`).join('')}
            </select>
            <button class="btn" style="padding:3px 7px;font-size:10px" onclick="convertDevis(${d.id},'${d.numero}')" title="Convertir en commande">➡ Commande</button>`
          : ''}
        <button class="btn btn-ghost" style="padding:3px 7px;font-size:10px;color:var(--red)" onclick="deleteDevis(${d.id},'${d.numero}')">🗑</button>
      </td>
    </tr>`).join('')}</tbody></table>`;
}

function devAddLigne() {
  const wrap = $('dev-lignes');
  if (!wrap) return;
  const row = document.createElement('div');
  row.className = 'dev-ligne';
  row.style.cssText = 'display:grid;grid-template-columns:2fr 2fr 0.8fr 1fr 1fr auto;gap:6px;align-items:center;margin-bottom:6px';
  const prodOpts = '<option value="">— Produit (optionnel) —</option>' +
    _devProduits.map(p => `<option value="${p.id}" data-pu="${p.prix_vente_ht || 0}" data-nom="${(p.nom || '').replace(/"/g, '&quot;')}">${p.nom}</option>`).join('');
  row.innerHTML = `
    <select class="dev-l-prod" onchange="devOnProduitChange(this)" style="padding:6px;border:1px solid var(--border);border-radius:4px;font-size:11px;background:var(--bg2);color:var(--text)">${prodOpts}</select>
    <input class="dev-l-desig" placeholder="Désignation" style="padding:6px;border:1px solid var(--border);border-radius:4px;font-size:11px;background:var(--bg2);color:var(--text)">
    <input class="dev-l-qte" type="number" min="0" step="0.001" value="1" oninput="devRecalcTotal()" style="padding:6px;border:1px solid var(--border);border-radius:4px;font-size:11px;background:var(--bg2);color:var(--text)">
    <input class="dev-l-pu" type="number" min="0" step="0.001" value="0" oninput="devRecalcTotal()" placeholder="PU HT" style="padding:6px;border:1px solid var(--border);border-radius:4px;font-size:11px;background:var(--bg2);color:var(--text)">
    <div class="dev-l-tot" style="text-align:right;font-size:11px;color:var(--muted)">0.000</div>
    <button class="btn btn-ghost" style="padding:3px 7px;color:var(--red)" onclick="this.parentElement.remove();devRecalcTotal()">✕</button>`;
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
  const el = $('dev-total-ht');
  if (el) el.textContent = _devMoney(ht) + ' TND';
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
    // reset form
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

// ── COMMANDES CLIENT ───────────────────────────────────────────

async function loadCommandes() {
  try {
    const rows = await api('/api/commandes-client');
    renderCommandesTable(Array.isArray(rows) ? rows : []);
  } catch (e) {
    toast('Erreur commandes: ' + e.message, 'err');
  }
}

function renderCommandesTable(rows) {
  const el = $('cmd-table');
  if (!el) return;
  if (!rows.length) {
    el.innerHTML = '<div style="padding:20px;text-align:center;color:var(--muted);font-size:12px">Aucune commande. Convertissez un devis accepté.</div>';
    return;
  }
  el.innerHTML = `<table style="width:100%;border-collapse:collapse;font-size:11px">
    <thead><tr style="border-bottom:1px solid var(--border);color:var(--muted);font-size:9px;text-align:left">
      <th style="padding:8px">N°</th><th style="padding:8px">DATE</th><th style="padding:8px">DEVIS</th>
      <th style="padding:8px">CLIENT</th><th style="padding:8px">LIVRAISON</th>
      <th style="padding:8px;text-align:right">TTC</th><th style="padding:8px">STATUT</th><th style="padding:8px;text-align:right">ACTIONS</th>
    </tr></thead>
    <tbody>${rows.map(c => `<tr style="border-bottom:1px solid var(--border)">
      <td style="padding:8px;font-family:'IBM Plex Mono',monospace;font-weight:600">${c.numero}</td>
      <td style="padding:8px">${(c.date_commande || '').slice(0, 10)}</td>
      <td style="padding:8px;font-family:'IBM Plex Mono',monospace;font-size:10px;color:var(--muted)">${c.devis_numero || '—'}</td>
      <td style="padding:8px">${c.client_name || '—'}</td>
      <td style="padding:8px">${(c.date_livraison_prevue || '—').slice(0, 10)}</td>
      <td style="padding:8px;text-align:right;font-weight:600">${_devMoney(c.montant_ttc)}</td>
      <td style="padding:8px">${_badge(_CMD_STATUT, c.statut)}</td>
      <td style="padding:8px;text-align:right;white-space:nowrap">
        <select onchange="setCommandeStatut(${c.id}, this.value)" style="font-size:10px;padding:2px 4px;border:1px solid var(--border);border-radius:4px;background:var(--bg2);color:var(--text)">
          ${['CONFIRMEE', 'EN_PRODUCTION', 'LIVREE', 'FACTUREE', 'ANNULEE'].map(s => `<option value="${s}" ${c.statut === s ? 'selected' : ''}>${_CMD_STATUT[s].l}</option>`).join('')}
        </select>
        <button class="btn btn-ghost" style="padding:3px 7px;font-size:10px;color:var(--red)" onclick="deleteCommande(${c.id},'${c.numero}')">🗑</button>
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

window.pageLoaders = window.pageLoaders || {};
window.pageLoaders['devis'] = loadDevis;
window.pageLoaders['commandes-client'] = loadCommandes;
