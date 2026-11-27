// ── products.js ──────────────────────────────────────────
let _allMats = [];
let _bomEditorProdId = null;
let _bomLines = [];
let _prodsDT = null;

function _initProdsDT() {
  if (_prodsDT) return;
  _prodsDT = new DataTable('prods-dt', {
    columns: [
      {
        key: 'code', label: 'Code', sortable: true, width: '100px',
        render: p => `<span class="of-num">${escapeHtml(p.code)}</span>`
      },
      { key: 'nom', label: 'Libellé', sortable: true, render: p => `<strong>${escapeHtml(p.nom)}</strong>` },
      {
        key: 'famille', label: 'Famille', sortable: true, width: '110px',
        render: p => escapeHtml(p.famille)
          ? `<span style="font-size:10px;background:var(--bg3);border:1px solid var(--border);border-radius:3px;padding:1px 5px">${escapeHtml(p.famille)}</span>`
          : `<span style="color:var(--muted)">—</span>`
      },
      {
        key: 'description', label: 'Description',
        render: p => `<span style="color:var(--muted);font-size:10px">${escapeHtml(p.description || '—')}</span>`
      },
      {
        key: 'unite', label: 'Unité', sortable: true, width: '70px',
        render: p => `<span style="color:var(--muted)">${escapeHtml(p.unite)}</span>`
      },
      {
        key: 'prix_vente_ht', label: 'Prix Vente HT', sortable: true, type: 'number', width: '110px',
        render: p => {
          const prix = parseFloat(p.prix_vente_ht || 0);
          return prix > 0
            ? `<span style="font-family:'IBM Plex Mono',monospace;font-size:10px;color:var(--accent)">${prix.toFixed(3)} DT</span>`
            : `<span style="color:var(--muted)">—</span>`;
        }
      },
      {
        key: 'materiau_id', label: 'Stock / TVA', width: '120px',
        render: p => p.materiau_id
          ? `<span style="font-size:10px;color:var(--green)">📦 en stock</span><div style="font-size:9px;color:var(--muted)">TVA ${p.taux_tva == null ? 'défaut' : (+p.taux_tva === 0 ? 'exo.' : (+p.taux_tva) + ' %')}${escapeHtml(p.soumis_fodec === false ? ' · sans FODEC' : '')}</div>`
          : `<span style="font-size:10px;color:var(--muted)">OF</span>`
      },
      {
        key: '_bom', label: 'BOM (Matériaux)',
        render: p => {
          const pills = (p.bom || []).map(b =>
            `<span style="font-size:9px;font-family:'IBM Plex Mono',monospace;background:var(--bg3,#374151);border:1px solid var(--border);border-radius:3px;padding:1px 5px;margin-right:3px">${escapeHtml(b.materiau_nom)} × ${b.quantite_par_unite}</span>`
          ).join('');
          return `${pills || '<span style="font-size:10px;color:var(--muted)">— Aucun —</span>'}
            <button class="fbtn" style="color:var(--accent);margin-left:4px"
              onclick="openBOMEditor(${p.id},'${escapeJs(p.nom)}')">✎ BOM</button>`;
        }
      },
      {
        key: '_actions', label: '', width: '60px',
        render: p => {
          const nomEsc  =escapeHtml(p.nom || '');
          const codeSafe = escapeJs(p.code);
          const nomSafe  = escapeJs(p.nom);
          const famSafe  = escapeHtml(p.famille || '');
          return `<div style="display:flex;gap:3px">
            <button class="fbtn"
              data-id="${p.id}" data-nom="${nomEsc}" data-unite="${escapeHtml(p.unite)}"
              data-prix="${parseFloat(p.prix_vente_ht||0)}" data-desc="${escapeHtml(p.description || '')}"
              data-famille="${famSafe}"
              data-materiau="${p.materiau_id || ''}" data-tva="${p.taux_tva ?? ''}" data-fodec="${p.soumis_fodec === false ? '0' : '1'}"
              onclick="openEditProduitBtn(this)">✎</button>
            <button class="fbtn" style="color:var(--red)"
              onclick="deleteProduit(${p.id},'${codeSafe}','${nomSafe}')" title="Supprimer">🗑</button>
          </div>`;
        }
      },
    ],
    idKey:          'id',
    selectable:     false,
    exportable:     true,
    searchable:     true,
    columnFilters:  true,
    exportFilename: 'produits',
    storageKey:     'products',
    emptyMsg:       'Aucun produit',
  });
}

let _prodCodeMode = 'AUTO';

async function _loadCodeMode() {
  try {
    const s = await api('/api/settings/flat');
    _prodCodeMode = (s && s.produit_code_mode) ? String(s.produit_code_mode).toUpperCase() : 'AUTO';
  } catch { _prodCodeMode = 'AUTO'; }
  _applyCodeModeUI();
}

function _applyCodeModeUI() {
  const autoRow    = document.getElementById('prod-code-auto-row');
  const manualRow  = document.getElementById('prod-code-manual-row');
  if (!autoRow || !manualRow) return;
  if (_prodCodeMode === 'MANUAL') {
    autoRow.style.display   = 'none';
    manualRow.style.display = 'block';
  } else {
    autoRow.style.display   = 'block';
    manualRow.style.display = 'none';
  }
}

async function loadProducts(queryString = '') {
  try {
    const params = new URLSearchParams(queryString);
    const search = params.get('search') || '';

    const [prods, mats] = await Promise.all([
      api('/api/produits'),
      api('/api/materiaux'),
    ]);
    _allMats = mats || [];
    let list = prods || [];

    if (search) {
      list = list.filter(p =>
        (p.code && p.code.toLowerCase().includes(search.toLowerCase())) ||
        (p.nom  && p.nom.toLowerCase().includes(search.toLowerCase()))  ||
        (p.description && p.description.toLowerCase().includes(search.toLowerCase())) ||
        (p.famille && p.famille.toLowerCase().includes(search.toLowerCase()))
      );
    }

    const priceMin = params.get('prix_range_min');
    const priceMax = params.get('prix_range_max');
    if (priceMin || priceMax) {
      const mn = priceMin ? parseFloat(priceMin) : 0;
      const mx = priceMax ? parseFloat(priceMax) : Infinity;
      list = list.filter(p => { const x = parseFloat(p.prix_vente_ht||0); return x >= mn && x <= mx; });
    }

    // Auto code preview
    const sofem = list.filter(p => p.code && p.code.startsWith('SOFEM-'))
                      .sort((a,b) => b.code.localeCompare(a.code));
    const nextNum = sofem.length ? parseInt(sofem[0].code.split('-')[1]||0)+1 : 1;
    if ($('prod-code-preview')) $('prod-code-preview').textContent = `SOFEM-${String(nextNum).padStart(3,'0')}`;

    // Apply code mode UI
    await _loadCodeMode();

    _initProdsDT();
    _prodsDT.render(list);
  } catch(e) { toast('Erreur produits: ' + e.message,'err'); }
}

// ── CREATE ────────────────────────────────────────────────
async function saveProduit() {
  if (!$('prod-nom').value) { toast('Libellé requis','err'); return; }
  if (_prodCodeMode === 'MANUAL' && !$('prod-code-manuel')?.value.trim()) {
    toast('Code produit requis en mode Manuel','err'); return;
  }
  try {
    const body = {
      nom:           $('prod-nom').value,
      description:   $('prod-desc').value   || null,
      unite:         $('prod-unite').value  || 'pcs',
      famille:       $('prod-famille').value.trim() || null,
      prix_vente_ht: parseFloat($('prod-prix')?.value) || 0,
      ...vsProduitSaleFields('prod'),
    };
    if (_prodCodeMode === 'MANUAL') body.code_manuel = $('prod-code-manuel').value.trim();
    const res = await api('/api/produits','POST', body);
    toast(`${res.code} créé ✓`); closeModal('m-prod'); loadProducts();
  } catch(e) { toast(e.message,'err'); }
}

async function deleteProduit(id, code, nom) {
  const reason = prompt(`Supprimer le produit ${code} - ${nom} ?\n\nMotif (optionnel, conseillé):`);
  if (reason !== null && reason.trim().length > 0 && reason.trim().length < 5) {
    toast('Le motif doit contenir au moins 5 caractères', 'err');
    return;
  }

  if (!confirm(`Confirmer la suppression du produit ${code} - ${nom} ?`)) return;

  const body = reason && reason.trim() ? JSON.stringify({ reason: reason.trim() }) : null;
  const token = localStorage.getItem('token');
  const headers = { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) };

  const res = await fetch(`${API}/api/produits/${id}`, {
    method: 'DELETE', headers, ...(body ? { body } : {})
  });

  if (res.status === 409) {
    const err = await res.json().catch(() => ({}));
    const detail = err.detail || 'Ce produit est lié à des OFs.';
    const proceed = confirm(
      `⚠️ ATTENTION — Suppression avec OFs liés\n\n${detail}\n\n` +
      `• OFs terminés avec snapshot : factures PDF toujours générables.\n` +
      `• OFs sans snapshot ou en cours : informations produit affichées comme [Produit supprimé].\n\n` +
      `Voulez-vous quand même supprimer ce produit ?`
    );
    if (!proceed) return;

    const res2 = await fetch(`${API}/api/produits/${id}?force=true`, {
      method: 'DELETE', headers, ...(body ? { body } : {})
    });
    if (!res2.ok) {
      const e2 = await res2.json().catch(() => ({ detail: res2.statusText }));
      toast(e2.detail || 'Erreur suppression', 'err'); return;
    }
    toast(`Produit ${code} supprimé ✓`);
    loadProducts();
    return;
  }

  if (!res.ok) {
    const e = await res.json().catch(() => ({ detail: res.statusText }));
    toast(e.detail || 'Erreur suppression', 'err'); return;
  }

  toast(`Produit ${code} supprimé ✓`);
  loadProducts();
}
// ── EDIT ──────────────────────────────────────────────────
function openEditProduit(id, nom, unite, prix, desc) {
  $('prod-edit-id').value   = id;
  $('prod-edit-nom').value  = nom;
  $('prod-edit-unite').value = unite;
  $('prod-edit-prix').value  = prix || 0;
  $('prod-edit-desc').value  = desc || '';
  openModal('m-prod-edit');
}

function openEditProduitBtn(btn) {
  $('prod-edit-id').value      = btn.dataset.id;
  $('prod-edit-nom').value     = btn.dataset.nom;
  $('prod-edit-unite').value   = btn.dataset.unite;
  $('prod-edit-prix').value    = btn.dataset.prix || 0;
  $('prod-edit-desc').value    = btn.dataset.desc || '';
  if ($('prod-edit-famille')) $('prod-edit-famille').value = btn.dataset.famille || '';
  vsFillMatSelects().then(() => { if ($('prod-edit-materiau')) $('prod-edit-materiau').value = btn.dataset.materiau || ''; });
  if ($('prod-edit-tva')) $('prod-edit-tva').value = btn.dataset.tva || '';
  if ($('prod-edit-fodec')) $('prod-edit-fodec').checked = btn.dataset.fodec !== '0';
  openModal('m-prod-edit');
}

async function saveEditProduit() {
  const id = $('prod-edit-id').value;
  if (!id) return;
  try {
    await api(`/api/produits/${id}`, 'PUT', {
      nom:           $('prod-edit-nom').value,
      unite:         $('prod-edit-unite').value   || 'pcs',
      prix_vente_ht: parseFloat($('prod-edit-prix').value) || 0,
      description:   $('prod-edit-desc').value    || null,
      famille:       $('prod-edit-famille')?.value.trim() || null,
      ...vsProduitSaleFields('prod-edit'),
    });
    toast('Produit mis à jour ✓'); closeModal('m-prod-edit'); loadProducts();
  } catch(e) { toast(e.message,'err'); }
}

// ── BOM EDITOR ────────────────────────────────────────────
async function openBOMEditor(prodId, prodNom) {
  _bomEditorProdId = prodId;
  try {
    const bom = await api(`/api/produits/${prodId}/bom`) || [];
    let lines = [];
    if (Array.isArray(bom)) {
      lines = bom;
    } else if (bom && Array.isArray(bom.bom)) {
      // some responses might wrap the array in an object { bom: [...] }
      lines = bom.bom;
    } else if (bom && typeof bom === 'object') {
      // fallback: convert object values to array
      lines = Object.values(bom);
    }
    _bomLines = lines.map(b => ({ ...b }));
  } catch (err) {
    toast('Impossible de charger le BOM: ' + (err.message || err), 'err');
    _bomLines = [];
  }
  $('bom-prod-title').textContent = prodNom;
  renderBOMEditor();
  openModal('m-bom');
}

function renderBOMEditor() {
  $('bom-lines-body').innerHTML = _bomLines.length === 0
    ? `<tr><td colspan="4" style="color:var(--muted);font-size:11px;text-align:center;padding:1rem">— Cliquez + Ajouter —</td></tr>`
    : _bomLines.map((l, i) => `<tr>
        <td>${escapeHtml(l.materiau_nom)}</td>
        <td><input type="number" value="${l.quantite_par_unite}" min="0.001" step="0.001"
          style="width:75px;background:var(--bg3);border:1px solid var(--border);border-radius:4px;padding:3px 6px;color:var(--text);font-family:'IBM Plex Mono',monospace;font-size:11px"
          onchange="_bomLines[${i}].quantite_par_unite=parseFloat(this.value)||0"></td>
        <td style="font-size:10px;color:var(--muted)">${escapeHtml(l.unite)}</td>
        <td><button class="fbtn" style="color:var(--red)" onclick="_bomLines.splice(${i},1);renderBOMEditor()">✕</button></td>
      </tr>`).join('');
  $('bom-add-mat').innerHTML = '<option value="">— Ajouter matériau —</option>' +
    _allMats.filter(m => !_bomLines.find(l => l.materiau_id===m.id))
            .map(m => `<option value="${m.id}" data-nom="${escapeHtml(m.nom)}" data-unite="${escapeHtml(m.unite)}">${escapeHtml(m.nom)} (${escapeHtml(m.unite)})</option>`).join('');
}

function bomAddLine() {
  const sel = $('bom-add-mat');
  const id  = parseInt(sel.value); if (!id) return;
  const opt = sel.options[sel.selectedIndex];
  _bomLines.push({ materiau_id:id, materiau_nom:opt.dataset.nom, unite:opt.dataset.unite, quantite_par_unite:1 });
  renderBOMEditor();
}

async function saveBOM() {
  if (!_bomEditorProdId) return;
  try {
    await api(`/api/produits/${_bomEditorProdId}/bom`,'PUT',
      _bomLines.map(l=>({ materiau_id:l.materiau_id, quantite_par_unite:l.quantite_par_unite })));
    toast('BOM sauvegardé ✓'); closeModal('m-bom'); loadProducts();
  } catch(e) { toast(e.message,'err'); }
}

// ── (filter bar removed — DataTable columnFilters handles search) ──────────
function initProductsFilterBar() { /* no-op */ }

// ── Page Loader ────────────────────────────────────────────
window.pageLoaders = window.pageLoaders || {};
window.pageLoaders['products'] = () => {
  loadProducts();
};