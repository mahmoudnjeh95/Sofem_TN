// ── DEVIS (quotations) → COMMANDES CLIENT (sales orders) ─────────
// Order-to-cash front end: quote a customer, accept it, convert to a sales order.

let _devClients = [];
let _devProduits = [];
let _devRates = { tva: 19, fodec: 1, timbre: 1 };

// In-memory TTL cache — avoids re-fetching on every page navigate
let _devRefLoadedAt = 0;
const _DEV_CACHE_TTL = 5 * 60 * 1000; // 5 minutes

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
// Derived dimensions computed from the linked OF/BL/factures (read-only)
const _CMD_PROD = {
  NON_PRODUIT:         { l: 'Non produit',  c: 'var(--muted)' },
  EN_PRODUCTION:       { l: 'En production', c: '#F59E0B' },
  PARTIELLEMENT_LIVRE: { l: 'Part. livrée',  c: '#3B82F6' },
  LIVRE:               { l: 'Livrée',        c: 'var(--green)' },
  ANNULEE:             { l: 'Annulée',       c: 'var(--red)' },
};
const _CMD_FACT = {
  NON_FACTURE:           { l: 'Non facturée',  c: 'var(--muted)' },
  PARTIELLEMENT_FACTURE: { l: 'Part. facturée', c: '#3B82F6' },
  FACTURE:               { l: 'Facturée',       c: 'var(--green)' },
};
const _CMD_PAIE = {
  NON_PAYE:           { l: 'Non payée',   c: 'var(--muted)' },
  PARTIELLEMENT_PAYE: { l: 'Part. payée', c: '#3B82F6' },
  PAYE:               { l: 'Payée',       c: 'var(--green)' },
};

function _badge(map, s) {
  const cfg = map[s] || { l: s || '—', c: 'var(--muted)' };
  return `<span class="badge" style="font-size:8px;background:${cfg.c}20;color:${cfg.c};padding:3px 7px;border-radius:4px;font-weight:600">${escapeHtml(cfg.l)}</span>`;
}

// Larger, readable status badge for the order-to-cash views
function _badgeBig(map, s) {
  const cfg = map[s] || { l: s || '—', c: 'var(--muted)' };
  return `<span class="oc-badge" style="background:${cfg.c}22;color:${cfg.c}">${escapeHtml(cfg.l)}</span>`;
}

function _devNormalizeList(resp) {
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
    _devClients.map(c => `<option value="${c.id}" ${String(selected) === String(c.id) ? 'selected' : ''}>${escapeHtml(c.nom || ('Client #' + c.id))}</option>`).join('');
}

function _devProduitOptions() {
  if (!_devProduits.length) return '<option value="">— Produit (optionnel) —</option>';
  return '<option value="">— Produit (optionnel) —</option>' +
    _devProduits.map(p => `<option value="${p.id}" data-pu="${p.prix_vente_ht || 0}" data-config="${p.is_configurable ? 1 : 0}" data-nom="${escapeHtml(p.nom || '')}">${escapeHtml(p.nom)}${p.prix_vente_ht ? ' · ' + _devMoney(p.prix_vente_ht) : ''}</option>`).join('');
}

function populateDevClientSelect() {
  const cs = $('dev-client');
  if (cs) cs.innerHTML = _devClientOptions(cs.value);
}

// Retry helper with backoff — heals if Render cold-start serves a 503 on first try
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

// Fetch only if cache is stale (>5 min) or arrays are empty.
// Subsequent page navigates reuse in-memory data instantly.
async function loadDevisRefData(force = false) {
  const now = Date.now();
  const stale = force || (now - _devRefLoadedAt > _DEV_CACHE_TTL) || !_devClients.length || !_devProduits.length;

  if (!stale) {
    // Repopulate dropdowns from cache — no network call
    populateDevClientSelect();
    document.querySelectorAll('#dev-lignes .dev-l-prod').forEach(sel => {
      if (sel.options.length <= 1) sel.innerHTML = _devProduitOptions();
    });
    return;
  }

  const [cl, pr] = await Promise.all([
    _devFetchList('/api/clients').catch(() => null),
    _devFetchList('/api/produits').catch(() => null),
  ]);
  if (cl === null) toast('Clients non chargés — cliquez ↺ Actualiser', 'err');
  else { _devClients = cl; }
  if (pr === null) toast('Produits non chargés — cliquez ↺ Actualiser', 'err');
  else { _devProduits = pr; }

  if (cl !== null && pr !== null) _devRefLoadedAt = now;

  populateDevClientSelect();
  document.querySelectorAll('#dev-lignes .dev-l-prod').forEach(sel => {
    if (sel.options.length <= 1) sel.innerHTML = _devProduitOptions();
  });
}

// ── quick-create client ──────────────────────────────────────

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
    await loadDevisRefData(true);
    const sel = $('dev-client');
    if (sel && res.id) sel.value = String(res.id);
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
    await loadDevisRefData(true);
    document.querySelectorAll('#dev-lignes .dev-l-prod').forEach(sel => {
      const cur = sel.value;
      sel.innerHTML = _devProduitOptions();
      sel.value = cur;
    });
    // Auto-add a devis line pre-filled with this product + qty
    devAddLigne();
    const lastRow = $('dev-lignes').lastElementChild;
    if (lastRow && res.id) {
      const prodSel = lastRow.querySelector('.dev-l-prod');
      if (prodSel) { prodSel.value = String(res.id); devOnProduitChange(prodSel); }
      const desigEl = lastRow.querySelector('.dev-l-desig');
      if (desigEl && !desigEl.value) desigEl.value = nom;
      const qteEl = lastRow.querySelector('.dev-l-qte');
      if (qteEl) qteEl.value = qte;
      const puEl = lastRow.querySelector('.dev-l-pu');
      if (puEl) puEl.value = prix;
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
      <td style="padding:9px 8px;font-family:'IBM Plex Mono',monospace;font-weight:600">${escapeHtml(d.numero)}</td>
      <td style="padding:9px 8px">${escapeHtml((d.date_devis || '').slice(0, 10))}</td>
      <td style="padding:9px 8px">${escapeHtml((d.date_validite || '—').slice(0, 10))}</td>
      <td style="padding:9px 8px">${escapeHtml(d.client_name || '—')}</td>
      <td style="padding:9px 8px;text-align:right;font-weight:600">${_devMoney(d.montant_ttc)} <span style="color:var(--muted);font-size:9px">TND</span></td>
      <td style="padding:9px 8px">${_badge(_DEV_STATUT, d.statut)}</td>
      <td style="padding:9px 8px;text-align:right;white-space:nowrap">
        <button class="btn btn-ghost" style="padding:4px 8px;font-size:10px" onclick="printDevis(${d.id})" title="Imprimer PDF">🖨️</button>
        ${d.statut !== 'CONVERTI'
          ? `<select onchange="setDevisStatut(${d.id}, this.value, ${d.id})" title="Changer le statut" style="font-size:10px;padding:3px 5px;border:1px solid var(--border);border-radius:4px;background:var(--bg2);color:var(--text)">
              ${['BROUILLON', 'ENVOYE', 'ACCEPTE', 'REFUSE', 'EXPIRE'].map(s => `<option value="${s}" ${d.statut === s ? 'selected' : ''}>${_DEV_STATUT[s].l}</option>`).join('')}
            </select>
            <button class="btn" style="padding:4px 9px;font-size:10px" onclick="convertDevis(${d.id},'${escapeJs(d.numero)}')" title="Convertir en commande">➡ Commande</button>`
          : '<span style="font-size:9px;color:var(--muted)">→ commande créée</span>'}
        <button class="btn btn-ghost" style="padding:4px 8px;font-size:10px" onclick="openChangeLog('DEVIS',${d.id},'${escapeJs(d.numero)}')" title="Historique des modifications">📜</button>
        <button class="btn btn-ghost" style="padding:4px 8px;font-size:10px;color:var(--red)" onclick="deleteDevis(${d.id},'${escapeJs(d.numero)}')" title="Supprimer">🗑</button>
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
  // Reset any prior variant state + sub-row on product change
  row.dataset.variantKey = '';
  row.dataset.variantSel = '';
  row.dataset.variantDelta = '0';
  row.dataset.basePu = '';
  const prevSub = row.nextElementSibling;
  if (prevSub && prevSub.classList.contains('dev-var-row')) prevSub.remove();
  if (opt.value) {
    const desig = row.querySelector('.dev-l-desig');
    const pu = row.querySelector('.dev-l-pu');
    if (desig && !desig.value) desig.value = opt.dataset.nom || '';
    if (pu) pu.value = opt.dataset.pu || 0;
    row.dataset.basePu = String(opt.dataset.pu || 0);
    if (opt.dataset.config === '1') devRenderLineVariant(row, parseInt(opt.value));
  }
  devRecalcTotal();
}

// Per-line configure-to-order: render a variant sub-row under a devis line when
// the chosen product is configurable. The PU becomes base + variant delta.
async function devRenderLineVariant(row, pid) {
  let chars = [];
  try { chars = (await api(`/api/variants/product/${pid}/config`))?.characteristics || []; }
  catch { chars = []; }
  if (!chars.length) return;
  const inp = 'padding:5px;border:1px solid var(--border);border-radius:5px;font-size:10px;background:var(--bg2);color:var(--text);width:100%';
  const sub = document.createElement('div');
  sub.className = 'dev-var-row';
  sub.style.cssText = 'background:var(--bg3);border:1px solid var(--border);border-radius:6px;padding:.5rem;margin:-3px 0 7px';
  sub.innerHTML = `<div style="font-family:'IBM Plex Mono',monospace;font-size:9px;color:var(--muted);text-transform:uppercase;letter-spacing:1px;margin-bottom:.35rem">🧩 Configuration variante</div>
    <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px">
      ${chars.map(c => {
        const vals = c.values || [];
        const opts = vals.length
          ? (c.required ? '' : '<option value="">—</option>') +
            vals.map(v => `<option value="${v.value}" data-delta="${escapeHtml(v.price_delta || 0)}">${escapeHtml(v.label || v.value)}${v.price_delta ? ` (${escapeHtml(v.price_delta > 0 ? '+' : '')}${(+v.price_delta).toFixed(3)})` : ''}</option>`).join('')
          : '<option value="">— aucune valeur (ajoutez-en) —</option>';
        return `<div><label style="font-size:9px;color:var(--muted)">${escapeHtml(c.label || c.code)}${escapeHtml(c.required ? ' *' : '')}</label>
          <select class="dev-var-sel" data-code="${escapeHtml(c.code)}" onchange="devOnLineVariantChange(this)" style="${inp}">${opts}</select></div>`;
      }).join('')}
    </div>
    <div class="dev-var-summary" style="font-size:9px;color:var(--muted);margin-top:.35rem"></div>`;
  row.after(sub);
  devOnLineVariantChange(sub.querySelector('.dev-var-sel'));
}

function devOnLineVariantChange(el) {
  const sub = el?.closest?.('.dev-var-row');
  if (!sub) return;
  const row = sub.previousElementSibling;
  if (!row) return;
  let delta = 0; const parts = []; const sel = {};
  sub.querySelectorAll('.dev-var-sel').forEach(s => {
    if (!s.value) return;
    parts.push(`${s.dataset.code}=${s.value}`);
    sel[s.dataset.code] = s.value;
    delta += Number(s.options[s.selectedIndex]?.dataset.delta) || 0;
  });
  const basePu = parseFloat(row.dataset.basePu || '0') || 0;
  row.dataset.variantKey = parts.join(';');
  row.dataset.variantSel = JSON.stringify(sel);
  row.dataset.variantDelta = String(delta);
  const pu = row.querySelector('.dev-l-pu');
  if (pu) pu.value = (basePu + delta).toFixed(3);
  const sumEl = sub.querySelector('.dev-var-summary');
  if (sumEl) sumEl.innerHTML = parts.length
    ? `Δ prix ${delta >= 0 ? '+' : ''}${delta.toFixed(3)} · PU = base ${basePu.toFixed(3)} + Δ`
    : '';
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
    if (designation && quantite > 0) {
      const ligne = { designation, quantite, prix_unitaire_ht, produit_id };
      if (row.dataset.variantKey) {
        ligne.variant_key = row.dataset.variantKey;
        ligne.variant_price_delta = parseFloat(row.dataset.variantDelta || '0') || 0;
        try { ligne.selections = JSON.parse(row.dataset.variantSel || '{}'); } catch { ligne.selections = null; }
      }
      lignes.push(ligne);
    }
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
  try {
    await api(`/api/devis/${id}/statut`, 'PUT', { statut });
    toast('Statut mis à jour ✓');
    loadDevis();
    // When accepted, prompt to create OFs
    if (statut === 'ACCEPTE') showOFModal(id);
  } catch (e) {
    toast('Erreur: ' + e.message, 'err');
    loadDevis();
  }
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

// ── DEVIS → OF MODAL ──────────────────────────────────────────

async function showOFModal(devisId) {
  const modal = $('dev-of-modal');
  const body  = $('dev-of-body');
  if (!modal || !body) return;

  body.innerHTML = '<div style="padding:24px;text-align:center;color:var(--muted)">Chargement des lignes…</div>';
  modal.style.display = 'flex';

  let devis;
  try {
    devis = await api(`/api/devis/${devisId}`);
  } catch (e) {
    body.innerHTML = `<div style="padding:16px;color:var(--red)">Erreur: ${e.message}</div>`;
    return;
  }

  const lignes = devis.lignes || [];
  const today = new Date().toISOString().slice(0, 10);
  const inp = 'padding:8px;border:1px solid var(--border);border-radius:6px;font-size:12px;background:var(--bg);color:var(--text);width:100%';

  body.innerHTML = `
    <div style="font-size:13px;font-weight:700;margin-bottom:4px">Devis ${escapeHtml(devis.numero)}</div>
    <div style="font-size:11px;color:var(--muted);margin-bottom:14px">Client: ${escapeHtml(devis.client_name || devis.client_nom || '—')}</div>

    <div style="font-size:10px;color:var(--muted);font-weight:600;letter-spacing:.5px;margin-bottom:8px">SÉLECTIONNEZ LES LIGNES À LANCER EN PRODUCTION</div>
    <div id="of-lignes-list">
    ${lignes.length ? lignes.map((l, i) => {
      const hasProd = !!l.produit_id;
      const vSel = l.variant_selections ? encodeURIComponent(JSON.stringify(l.variant_selections)) : '';
      return `<label style="display:flex;align-items:center;gap:10px;padding:9px 10px;border-radius:6px;border:1px solid var(--border);margin-bottom:6px;background:var(--bg2);cursor:${hasProd ? 'pointer' : 'default'};opacity:${hasProd ? '1' : '0.45'}">
        <input type="checkbox" class="of-ligne-cb" data-idx="${i}" data-produit-id="${l.produit_id || ''}" data-qte="${l.quantite || 1}" data-nom="${escapeHtml(l.designation || '')}" data-variant="${vSel}" ${hasProd ? '' : 'disabled'} style="width:15px;height:15px;cursor:${hasProd ? 'pointer' : 'not-allowed'}">
        <div style="flex:1">
          <div style="font-size:12px;font-weight:600">${escapeHtml(l.designation || '—')}${l.variant_key ? ` <span style="font-family:'IBM Plex Mono',monospace;font-size:9px;color:var(--green)">🧩 ${escapeHtml(l.variant_key)}</span>` : ''}</div>
          <div style="font-size:10px;color:var(--muted)">Qté: ${l.quantite} · PU HT: ${_devMoney(l.prix_unitaire_ht)} TND${hasProd ? '' : ' · <span style="color:#F59E0B">Ligne manuelle — pas de produit lié</span>'}</div>
        </div>
      </label>`;
    }).join('') : '<div style="color:var(--muted);font-size:12px;padding:8px">Aucune ligne sur ce devis.</div>'}
    </div>

    <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px;margin-top:14px">
      <div>
        <label style="font-size:10px;color:var(--muted);display:block;margin-bottom:4px">DATE D'ÉCHÉANCE *</label>
        <input id="of-modal-date" type="date" value="${today}" style="${inp};color-scheme:dark">
      </div>
      <div>
        <label style="font-size:10px;color:var(--muted);display:block;margin-bottom:4px">ATELIER</label>
        <select id="of-modal-atelier" style="${inp}">
          <option value="Atelier A">Atelier A</option>
          <option value="Atelier B">Atelier B</option>
          <option value="Atelier C">Atelier C</option>
        </select>
      </div>
      <div>
        <label style="font-size:10px;color:var(--muted);display:block;margin-bottom:4px">PRIORITÉ</label>
        <select id="of-modal-priorite" style="${inp}">
          <option value="NORMAL">Normal</option>
          <option value="URGENT">Urgent</option>
          <option value="FAIBLE">Faible</option>
        </select>
      </div>
    </div>

    <div id="of-modal-result" style="margin-top:10px"></div>

    <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:16px">
      <button class="btn btn-ghost" style="font-size:12px" onclick="closeOFModal()">Fermer</button>
      <button class="btn" style="font-size:12px;background:var(--green)" onclick="createOFsFromDevis(${devisId})">⚙ Créer les OFs sélectionnés</button>
    </div>`;
}

function closeOFModal() {
  const modal = $('dev-of-modal');
  if (modal) modal.style.display = 'none';
}

async function createOFsFromDevis(devisId) {
  const checked = [...document.querySelectorAll('.of-ligne-cb:checked')];
  if (!checked.length) { toast('Sélectionnez au moins une ligne', 'err'); return; }

  const date_echeance = $('of-modal-date')?.value;
  if (!date_echeance) { toast('La date d\'échéance est requise', 'err'); return; }
  const atelier  = $('of-modal-atelier')?.value  || 'Atelier A';
  const priorite = $('of-modal-priorite')?.value || 'NORMAL';

  const resultEl = $('of-modal-result');

  // Convert the devis into a single sales order first (idempotent), so every
  // OF launched from it links to ONE commande instead of spawning its own.
  let commande;
  try {
    commande = await api(`/api/devis/${devisId}/convert`, 'POST', {});
  } catch (e) {
    if (resultEl) resultEl.innerHTML = `<div style="color:var(--red);font-size:12px">Erreur conversion en commande: ${e.message}</div>`;
    toast('Erreur conversion en commande: ' + e.message, 'err');
    return;
  }
  const commandeId = commande?.id || null;
  const clientId   = commande?.client_id || null;

  const created = [];
  const errors  = [];

  for (const cb of checked) {
    const produitId = parseInt(cb.dataset.produitId);
    const qte       = Math.ceil(parseFloat(cb.dataset.qte) || 1);
    const nom       = cb.dataset.nom || '—';
    let selections = null;
    if (cb.dataset.variant) { try { selections = JSON.parse(decodeURIComponent(cb.dataset.variant)); } catch {} }
    try {
      const ofPayload = {
        produit_id:    produitId,
        quantite:      qte,
        priorite,
        atelier,
        date_echeance,
        client_id:     clientId,
        commande_id:   commandeId,
        notes:         `Issu du devis — commande ${commande?.numero || ''} — ${nom}`,
      };
      if (selections && Object.keys(selections).length) ofPayload.selections = selections;
      const of = await api('/api/of', 'POST', ofPayload);
      created.push(of.numero || `OF#${of.id}`);
    } catch (e) {
      errors.push(`${nom}: ${e.message}`);
    }
  }

  if (resultEl) {
    resultEl.innerHTML = [
      commande?.numero ? `<div style="color:var(--blue);font-size:12px;font-weight:600">Commande ${escapeHtml(commande.numero)}</div>` : '',
      created.length ? `<div style="color:var(--green);font-size:12px;font-weight:600;margin-top:2px">✓ OFs créés: ${created.join(', ')}</div>` : '',
      errors.length  ? `<div style="color:var(--red);font-size:11px;margin-top:4px">${errors.join('<br>')}</div>` : '',
    ].join('');
  }

  if (created.length) {
    toast(`Commande ${commande?.numero || ''} · ${created.length} OF(s) créé(s) ✓`);
  }
}

// ── print helpers ─────────────────────────────────────────────

function printDevis(id) {
  const token = localStorage.getItem('token');
  window.open(`/api/devis/${id}/pdf?token=${encodeURIComponent(token)}`, '_blank');
}

function printCommande(id) {
  const token = localStorage.getItem('token');
  window.open(`/api/commandes-client/${id}/pdf?token=${encodeURIComponent(token)}`, '_blank');
}

// ── COMMANDES CLIENT page ──────────────────────────────────────

const _OF_STATUT = {
  DRAFT:       { l: 'Brouillon',    c: 'var(--muted)' },
  APPROVED:    { l: 'Approuvé',     c: 'var(--blue)' },
  IN_PROGRESS: { l: 'En cours',     c: '#F59E0B' },
  COMPLETED:   { l: 'Terminé',      c: 'var(--green)' },
  CANCELLED:   { l: 'Annulé',       c: 'var(--red)' },
};
let _cmdFilter = '';

async function loadCommandes() {
  try {
    const url = _cmdFilter ? `/api/commandes-client?statut=${encodeURIComponent(_cmdFilter)}` : '/api/commandes-client';
    const rows = _devNormalizeList(await api(url));
    renderCommandeFilters();
    renderCommandesTable(rows);
  } catch (e) {
    toast('Erreur commandes: ' + e.message, 'err');
  }
}

function _cmdSetFilter(v) { _cmdFilter = (_cmdFilter === v) ? '' : v; loadCommandes(); }

function renderCommandeFilters() {
  const el = $('cmd-filters');
  if (!el) return;
  const chip = (v, label, col) => {
    const on = _cmdFilter === v;
    const style = on ? `border-color:${col};background:${col}22;color:${col}` : '';
    return `<button class="oc-chip" style="${style}" onclick="_cmdSetFilter('${v}')">${label}</button>`;
  };
  const group = (label, chips) => `
    <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
      <span class="oc-chip-label">${label}</span>${chips}
    </div>`;
  el.innerHTML = `
    <div style="display:flex;flex-direction:column;gap:10px;padding:14px 16px;background:var(--bg2);border:1px solid var(--border);border-radius:10px">
      ${group('Production', chip('EN_PRODUCTION', 'En production', '#F59E0B') + chip('PARTIELLEMENT_LIVRE', 'Part. livrée', '#3B82F6') + chip('LIVRE', 'Livrée', 'var(--green)'))}
      ${group('Facturation', chip('NON_FACTURE', 'Non facturée', 'var(--muted)') + chip('PARTIELLEMENT_FACTURE', 'Part. facturée', '#3B82F6') + chip('FACTURE', 'Facturée', 'var(--green)'))}
      ${group('Paiement', chip('NON_PAYE', 'Non payée', 'var(--muted)') + chip('PARTIELLEMENT_PAYE', 'Part. payée', '#3B82F6') + chip('PAYE', 'Payée', 'var(--green)'))}
      ${_cmdFilter ? `<div><button class="oc-chip" style="border-color:var(--accent);color:var(--accent)" onclick="_cmdSetFilter('${_cmdFilter}')">✕ Réinitialiser le filtre</button></div>` : ''}
    </div>`;
}

function renderCommandesTable(rows) {
  const el = $('cmd-table');
  if (!el) return;
  if (!rows.length) {
    el.innerHTML = `<div style="padding:40px 24px;text-align:center;color:var(--muted);font-size:14px">${_cmdFilter ? 'Aucune commande pour ce filtre.' : 'Aucune commande pour le moment. Convertissez un devis accepté ou lancez un OF.'}</div>`;
    return;
  }
  el.innerHTML = `<div style="overflow-x:auto"><table class="oc-table">
    <thead><tr>
      <th>N° COMMANDE</th><th>DATE</th><th>CLIENT</th><th style="text-align:center">OF</th>
      <th style="text-align:right">TOTAL TTC</th>
      <th>PRODUCTION</th><th>FACTURATION</th><th>PAIEMENT</th>
      <th style="text-align:right">ACTIONS</th>
    </tr></thead>
    <tbody>${rows.map(c => {
      const canLaunch = (c.of_count || 0) === 0 && (c.statut || '').toUpperCase() !== 'ANNULEE';
      const needsPrice = c.auto_from_of && (+c.montant_ttc || 0) < 0.001;
      return `<tr>
      <td>
        <span class="oc-num" onclick="showCommandeDetail(${c.id})">${escapeHtml(c.numero)}</span>
        ${c.devis_numero ? `<div style="font-size:10px;color:var(--muted);margin-top:2px">Devis ${escapeHtml(c.devis_numero)}</div>` : ''}
      </td>
      <td style="white-space:nowrap">${escapeHtml((c.date_commande || '').slice(0, 10))}</td>
      <td style="font-weight:600">${escapeHtml(c.client_name || '—')}</td>
      <td style="text-align:center"><span style="display:inline-block;min-width:24px;font-weight:700">${c.of_count || 0}</span></td>
      <td style="text-align:right;font-weight:700;white-space:nowrap">${needsPrice
          ? '<span class="oc-badge" style="background:#F59E0B22;color:#F59E0B">À chiffrer</span>'
          : `${_devMoney(c.montant_ttc)} <span style="color:var(--muted);font-size:11px;font-weight:400">TND</span>`}</td>
      <td>${_badgeBig(_CMD_PROD, c.statut_production)}</td>
      <td>${_badgeBig(_CMD_FACT, c.statut_facturation)}</td>
      <td>${_badgeBig(_CMD_PAIE, c.statut_paiement)}</td>
      <td>
        <div class="oc-actions">
          <button class="oc-act" onclick="showCommandeDetail(${c.id})" title="Détail et traçabilité">👁 Détail</button>
          ${canLaunch ? `<button class="oc-act green" onclick="createOFsFromCommande(${c.id},'${escapeJs(c.numero)}')" title="Créer les ordres de fabrication">🏭 Lancer prod.</button>` : ''}
          ${(c.of_count || 0) === 0 && (c.statut || '').toUpperCase() !== 'ANNULEE' && c.statut_production !== 'LIVRE' ? `<button class="oc-act" onclick="vsCreateBLFromCommande(${c.id},'${escapeJs(c.numero)}')" title="Livrer depuis le stock (BL avec lots)">🚚 Livrer du stock</button>` : ''}
          ${needsPrice ? `<button class="oc-act amber" onclick="resyncCommandeAmount(${c.id},'${escapeJs(c.numero)}')" title="Recalculer le montant depuis le prix de l'OF">€ Chiffrer</button>` : ''}
          <button class="oc-act" onclick="printCommande(${c.id})" title="Imprimer le PDF">🖨 PDF</button>
          <select class="oc-sel" onchange="setCommandeStatut(${c.id}, this.value)" title="Statut de la commande">
            ${['CONFIRMEE', 'ANNULEE'].map(s => `<option value="${s}" ${c.statut === s ? 'selected' : ''}>${_CMD_STATUT[s].l}</option>`).join('')}
          </select>
          <button class="oc-act red" onclick="deleteCommande(${c.id},'${escapeJs(c.numero)}')" title="Supprimer">🗑</button>
        </div>
      </td>
    </tr>`;
    }).join('')}</tbody></table></div>`;
}

async function resyncCommandeAmount(id, numero) {
  try {
    const res = await api(`/api/commandes-client/${id}/resync-amount`, 'POST', {});
    toast(`Montant recalculé: ${_devMoney(res.montant_ttc)} TND ✓`);
    loadCommandes();
  } catch (e) { toast('Erreur: ' + e.message + ' — chiffrez d\'abord l\'OF (⚠ Définir prix)', 'err'); }
}

async function createOFsFromCommande(id, numero) {
  if (!confirm(`Lancer la production de la commande ${numero} ?\nUn ordre de fabrication sera créé pour chaque ligne produit.`)) return;
  try {
    const res = await api(`/api/commandes-client/${id}/create-ofs`, 'POST', {});
    const created = (res.created || []).length;
    const skipped = (res.skipped || []).length;
    toast(`${created} OF créé(s)${skipped ? ` · ${skipped} ligne(s) ignorée(s)` : ''} ✓`);
    loadCommandes();
  } catch (e) { toast('Erreur: ' + e.message, 'err'); }
}

async function showCommandeDetail(id) {
  const modal = $('cmd-detail-modal'), body = $('cmd-detail-body');
  if (!modal || !body) return;
  body.innerHTML = '<div style="padding:24px;text-align:center;color:var(--muted)">Chargement…</div>';
  modal.style.display = 'flex';
  let c;
  try { c = await api(`/api/commandes-client/${id}`); }
  catch (e) { body.innerHTML = `<div style="padding:16px;color:var(--red)">Erreur: ${e.message}</div>`; return; }

  const lignes = c.lignes || [];
  const ofs = c.ordres_fabrication || [];
  const milestone = (label, val, col) => val
    ? `<div style="font-size:11px"><span style="color:var(--muted)">${label}</span> <span style="font-weight:600;color:${col}">${String(val).slice(0,10)}</span></div>` : '';

  body.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:14px;flex-wrap:wrap;gap:8px">
      <div>
        <div style="font-size:15px;font-weight:700;font-family:'IBM Plex Mono',monospace">${escapeHtml(c.numero)}</div>
        <div style="font-size:11px;color:var(--muted)">Client: ${escapeHtml(c.client_name || c.client_nom || '—')}${escapeHtml(c.devis_numero ? ' · Devis ' + c.devis_numero : '')}</div>
      </div>
      <div style="display:flex;gap:6px;flex-direction:column;align-items:flex-end">
        <div style="display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end">${_badgeBig(_CMD_PROD, c.statut_production)}${_badgeBig(_CMD_FACT, c.statut_facturation)}${_badgeBig(_CMD_PAIE, c.statut_paiement)}</div>
        ${milestone('Livré le', c.date_livraison_reelle, 'var(--green)')}
        ${milestone('Facturé le', c.date_facturation, 'var(--green)')}
      </div>
    </div>

    ${_flowTracker(c)}

    ${(+c.montant_facture || 0) > 0 ? `<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin-bottom:16px">
      <div style="background:var(--bg2);border:1px solid var(--border);border-radius:10px;padding:12px 14px">
        <div style="font-size:10px;color:var(--muted);font-weight:600;letter-spacing:.5px;text-transform:uppercase">Facturé</div>
        <div style="font-size:17px;font-weight:700;margin-top:4px">${_devMoney(c.montant_facture)} <span style="font-size:11px;color:var(--muted);font-weight:400">TND</span></div>
      </div>
      <div style="background:var(--bg2);border:1px solid var(--border);border-radius:10px;padding:12px 14px">
        <div style="font-size:10px;color:var(--muted);font-weight:600;letter-spacing:.5px;text-transform:uppercase">Encaissé</div>
        <div style="font-size:17px;font-weight:700;margin-top:4px;color:var(--green)">${_devMoney(c.montant_paye_total)} <span style="font-size:11px;color:var(--muted);font-weight:400">TND</span></div>
      </div>
      <div style="background:var(--bg2);border:1px solid var(--border);border-radius:10px;padding:12px 14px">
        <div style="font-size:10px;color:var(--muted);font-weight:600;letter-spacing:.5px;text-transform:uppercase">Reste à payer</div>
        <div style="font-size:17px;font-weight:700;margin-top:4px;color:${(+c.reste_a_payer||0) > 0.001 ? 'var(--red)' : 'var(--green)'}">${_devMoney(c.reste_a_payer)} <span style="font-size:11px;color:var(--muted);font-weight:400">TND</span></div>
      </div>
    </div>` : ''}

    <div style="font-size:10px;color:var(--muted);font-weight:600;letter-spacing:.5px;margin-bottom:6px">LIGNES</div>
    <table style="width:100%;border-collapse:collapse;font-size:11px;margin-bottom:16px">
      <thead><tr style="border-bottom:1px solid var(--border);color:var(--muted);font-size:9px;text-align:left">
        <th style="padding:6px">DÉSIGNATION</th><th style="padding:6px;text-align:right">QTÉ</th>
        <th style="padding:6px;text-align:right">PU HT</th><th style="padding:6px;text-align:right">MONTANT HT</th>
      </tr></thead>
      <tbody>${lignes.map(l => `<tr style="border-bottom:1px solid var(--border)">
        <td style="padding:6px">${escapeHtml(l.designation || '—')}${l.variant_key ? `<br><span style="font-family:'IBM Plex Mono',monospace;font-size:9px;color:var(--green)">🧩 ${escapeHtml(l.variant_key)}</span>` : ''}</td>
        <td style="padding:6px;text-align:right">${l.quantite}</td>
        <td style="padding:6px;text-align:right">${_devMoney(l.prix_unitaire_ht)}</td>
        <td style="padding:6px;text-align:right;font-weight:600">${_devMoney(l.montant_ht)}</td>
      </tr>`).join('')}</tbody>
    </table>

    <div style="font-size:10px;color:var(--muted);font-weight:600;letter-spacing:.5px;margin-bottom:6px">ORDRES DE FABRICATION (${ofs.length})</div>
    ${ofs.length ? `<table style="width:100%;border-collapse:collapse;font-size:11px">
      <thead><tr style="border-bottom:1px solid var(--border);color:var(--muted);font-size:9px;text-align:left">
        <th style="padding:6px">N° OF</th><th style="padding:6px;text-align:right">QTÉ</th>
        <th style="padding:6px">PRODUCTION</th><th style="padding:6px">LIVRAISON</th><th style="padding:6px">FACTURE</th>
      </tr></thead>
      <tbody>${ofs.map(o => `<tr style="border-bottom:1px solid var(--border)">
        <td style="padding:6px;font-family:'IBM Plex Mono',monospace;font-weight:600">${escapeHtml(o.numero || '—')}</td>
        <td style="padding:6px;text-align:right">${o.quantite}</td>
        <td style="padding:6px">${_badgeBig(_OF_STATUT, o.statut)}</td>
        <td style="padding:6px">${o.bl_statut === 'LIVRE'
            ? '<span style="color:var(--green);font-weight:600">Livré</span>'
            : o.bl_statut === 'LIVRE_PARTIEL'
              ? `<span style="color:#F59E0B;font-weight:600">Partiel ${o.quantite_livree != null ? `${+o.quantite_livree}/${o.quantite}` : ''}</span>`
              : '<span style="color:var(--muted)">—</span>'}</td>
        <td style="padding:6px">${o.facture_numero
            ? `<span style="font-family:'IBM Plex Mono',monospace;font-size:10px;color:var(--green)">${escapeHtml(o.facture_numero)}</span>`
            : '<span style="color:var(--muted)">—</span>'}</td>
      </tr>`).join('')}</tbody></table>`
      : `<div style="font-size:11px;color:var(--muted);padding:8px 0">Aucun OF. ${(c.statut||'').toUpperCase() !== 'ANNULEE' ? `<button class="btn" style="font-size:11px;background:var(--green);margin-left:6px" onclick="closeCommandeDetail();createOFsFromCommande(${c.id},'${escapeJs(c.numero)}')">⚙ Lancer en production</button>` : ''}</div>`}

    ${(c.bons_livraison && c.bons_livraison.length) || (c.restes || []).some(r => r.livre > 0 || r.prevu > 0) ? `
    <div style="font-size:10px;color:var(--muted);font-weight:600;letter-spacing:.5px;margin:16px 0 6px">LIVRAISONS DEPUIS LE STOCK</div>
    <table style="width:100%;border-collapse:collapse;font-size:11px">
      <thead><tr style="border-bottom:1px solid var(--border);color:var(--muted);font-size:9px;text-align:left">
        <th style="padding:6px">LIGNE</th><th style="padding:6px;text-align:right">COMMANDÉ</th><th style="padding:6px;text-align:right">LIVRÉ</th>
        <th style="padding:6px;text-align:right">SUR BL BROUILLON</th><th style="padding:6px;text-align:right">RESTE</th>
      </tr></thead>
      <tbody>${(c.restes || []).map(r => `<tr style="border-bottom:1px solid var(--border)">
        <td style="padding:6px">${escapeHtml(r.designation)}</td><td style="padding:6px;text-align:right">${r.quantite}</td>
        <td style="padding:6px;text-align:right;color:var(--green)">${escapeHtml(r.livre)}</td><td style="padding:6px;text-align:right">${escapeHtml(r.prevu)}</td>
        <td style="padding:6px;text-align:right;font-weight:600;color:${r.reste > 0 ? '#F59E0B' : 'var(--muted)'}">${escapeHtml(r.reste)}</td></tr>`).join('')}</tbody>
    </table>
    <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px">${(c.bons_livraison || []).map(b =>
      `<button class="btn btn-ghost" style="font-size:10px;padding:3px 8px" onclick="vsOpenBLDetail(${b.id})">${escapeHtml(b.numero)} · ${b.statut}${escapeHtml(b.facture_numero ? ' · ' + b.facture_numero : '')}</button>`).join('')}
      ${(c.restes || []).some(r => r.reste > 0) && (c.statut||'').toUpperCase() !== 'ANNULEE' ? `<button class="btn" style="font-size:10px;padding:3px 8px" onclick="closeCommandeDetail();vsCreateBLFromCommande(${c.id},'${escapeJs(c.numero)}')">🚚 BL pour le reste</button>` : ''}
    </div>` : ''}

    ${(c.encaissements && c.encaissements.length) ? `
    <div style="font-size:10px;color:var(--muted);font-weight:600;letter-spacing:.5px;margin:16px 0 6px">ENCAISSEMENTS AFFECTÉS</div>
    <table style="width:100%;border-collapse:collapse;font-size:11px">
      <thead><tr style="border-bottom:1px solid var(--border);color:var(--muted);font-size:9px;text-align:left">
        <th style="padding:6px">N°</th><th style="padding:6px">DATE</th><th style="padding:6px">MÉTHODE</th>
        <th style="padding:6px;text-align:right">AFFECTÉ</th>
      </tr></thead>
      <tbody>${c.encaissements.map(e => `<tr style="border-bottom:1px solid var(--border)">
        <td style="padding:6px;font-family:'IBM Plex Mono',monospace">${escapeHtml(e.numero)}</td>
        <td style="padding:6px">${escapeHtml((e.date_paiement||'').slice(0,10))}</td>
        <td style="padding:6px">${escapeHtml(e.methode)}</td>
        <td style="padding:6px;text-align:right;color:var(--green);font-weight:600">${_devMoney(e.montant_affecte)} TND</td>
      </tr>`).join('')}</tbody>
    </table>` : ''}

    <div style="display:flex;justify-content:flex-end;margin-top:16px">
      <button class="btn btn-ghost" style="font-size:12px" onclick="closeCommandeDetail()">Fermer</button>
    </div>`;
}

// Document-flow tracker — SAP-style order-to-cash timeline derived from statuses
function _flowTracker(c) {
  const prod = c.statut_production, fact = c.statut_facturation, paie = c.statut_paiement;
  const st = (state) => state === 'done' ? { c: 'var(--green)', i: '✓' }
                      : state === 'active' ? { c: '#F59E0B', i: '◐' }
                      : { c: 'var(--muted)', i: '○' };
  const prodState = (prod === 'LIVRE' || prod === 'PARTIELLEMENT_LIVRE') ? 'done'
                  : (prod === 'EN_PRODUCTION') ? 'active' : 'pending';
  const livrState = (prod === 'LIVRE') ? 'done' : (prod === 'PARTIELLEMENT_LIVRE') ? 'active' : 'pending';
  const factState = (fact === 'FACTURE') ? 'done' : (fact === 'PARTIELLEMENT_FACTURE') ? 'active' : 'pending';
  const paieState = (paie === 'PAYE') ? 'done' : (paie === 'PARTIELLEMENT_PAYE') ? 'active' : 'pending';
  const stages = [
    ['Devis', c.devis_numero ? 'done' : 'pending'],
    ['Commande', 'done'],
    ['Production', prodState],
    ['Livraison', livrState],
    ['Facturation', factState],
    ['Paiement', paieState],
  ];
  return `<div style="display:flex;align-items:flex-start;gap:0;margin-bottom:18px;flex-wrap:wrap;padding:16px;background:var(--bg2);border:1px solid var(--border);border-radius:10px">
    ${stages.map(([label, state], i) => {
      const s = st(state);
      return `<div style="display:flex;align-items:center;flex:1;min-width:84px">
        <div style="display:flex;flex-direction:column;align-items:center;width:100%">
          <div style="width:34px;height:34px;border-radius:50%;background:${s.c}22;color:${s.c};border:2px solid ${s.c};display:flex;align-items:center;justify-content:center;font-size:16px;font-weight:700">${s.i}</div>
          <div style="font-size:11px;color:${s.c};margin-top:6px;font-weight:600;text-align:center">${label}</div>
        </div>
        ${i < stages.length - 1 ? `<div style="flex:0 0 16px;height:2px;background:var(--border);margin-top:17px"></div>` : ''}
      </div>`;
    }).join('')}
  </div>`;
}

function closeCommandeDetail() {
  const modal = $('cmd-detail-modal');
  if (modal) modal.style.display = 'none';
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
