// ── products.js ──────────────────────────────────────────
let _allMats = [];
let _bomEditorProdId = null;
let _bomLines = [];

async function loadProducts(queryString = '') {
  try {
    // Parse query parameters for filtering
    const params = new URLSearchParams(queryString);
    const search = params.get('search') || '';
    
    const [prods, mats] = await Promise.all([api('/api/produits'), api('/api/materiaux')]);
    _allMats = mats || [];
    let list = prods || [];
    
    // Apply search filter
    if (search) {
      list = list.filter(p =>
        (p.code && p.code.toLowerCase().includes(search.toLowerCase())) ||
        (p.nom && p.nom.toLowerCase().includes(search.toLowerCase())) ||
        (p.description && p.description.toLowerCase().includes(search.toLowerCase()))
      );
    }

    // Apply price range filter
    const priceMin = params.get('prix_range_min');
    const priceMax = params.get('prix_range_max');
    if (priceMin || priceMax) {
      const min = priceMin ? parseFloat(priceMin) : 0;
      const max = priceMax ? parseFloat(priceMax) : Infinity;
      list = list.filter(p => {
        const prix = parseFloat(p.prix_vente_ht || 0);
        return prix >= min && prix <= max;
      });
    }

    // Next code preview
    const sofem = list
      .filter(p => typeof p.code === 'string' && p.code.startsWith('SOFEM-'))
      .map(p => ({
        code: p.code,
        num: parseInt((p.code.split('-')[1] || '0'), 10) || 0
      }))
      .sort((a, b) => b.num - a.num);
    const nextNum = sofem.length ? sofem[0].num + 1 : 1;
    if ($('prod-code-preview')) $('prod-code-preview').textContent = `SOFEM-${String(nextNum).padStart(3,'0')}`;

    const showPricing = typeof canSeePricing === 'function' ? canSeePricing() : true;
    $('prods-tb').innerHTML = list.length===0 ? empty(6) : list.map(p => {
      const bomPills = (p.bom||[]).map(b =>
        `<span style="font-size:9px;font-family:'IBM Plex Mono',monospace;background:var(--bg3);border:1px solid var(--border);border-radius:3px;padding:1px 5px;margin-right:3px">${b.materiau_nom} × ${b.quantite_par_unite}</span>`
      ).join('');
      const prix = parseFloat(p.prix_vente_ht||0);
      return `<tr>
        <td><span class="of-num">${p.code}</span></td>
        <td><strong>${p.nom}</strong></td>
        <td style="color:var(--muted);font-size:10px">${p.description||'—'}</td>
        <td style="color:var(--muted)">${p.unite}</td>
        <td class="role-price-only" style="font-family:'IBM Plex Mono',monospace;font-size:10px;color:var(--accent)">
          ${showPricing ? (prix > 0 ? prix.toFixed(3) + ' DT' : '—') : '—'}
        </td>
        <td>
          ${bomPills||'<span style="font-size:10px;color:var(--muted)">— Aucun —</span>'}
          <button class="fbtn" style="color:var(--accent);margin-left:4px"
            onclick="openBOMEditor(${p.id},'${p.nom.replace(/'/g,"\\'")}')">✎ BOM</button>
        </td>
        <td>
          <button class="fbtn"
            data-id="${p.id}"
            data-nom="${p.nom.replace(/"/g,'&quot;')}"
            data-unite="${p.unite}"
            data-prix="${showPricing ? prix : ''}"
            data-desc="${(p.description||''). replace(/"/g,'&quot;')}"
            onclick="openEditProduitBtn(this)">✎</button>
        </td>
      </tr>`;
    }).join('');
  } catch(e) { toast('Erreur produits: ' + e.message,'err'); }
}

// ── CREATE ────────────────────────────────────────────────
async function saveProduit() {
  if (!$('prod-nom').value) { toast('Nom requis','err'); return; }
  try {
    const payload = {
      nom:          $('prod-nom').value,
      description:  $('prod-desc').value  || null,
      unite:        $('prod-unite').value  || 'pcs',
    };
    if (typeof canSeePricing !== 'function' || canSeePricing()) {
      payload.prix_vente_ht = parseFloat($('prod-prix')?.value) || 0;
    }
    const res = await api('/api/produits','POST', payload);
    toast(`${res.code} créé ✓`); closeModal('m-prod'); loadProducts();
  } catch(e) { toast(e.message,'err'); }
}

// ── EDIT ──────────────────────────────────────────────────
function openEditProduit(id, nom, unite, prix, desc) {
  $('prod-edit-id').value   = id;
  $('prod-edit-nom').value  = nom;
  $('prod-edit-unite').value = unite;
  if (typeof canSeePricing !== 'function' || canSeePricing()) {
    $('prod-edit-prix').value = prix || 0;
  }
  $('prod-edit-desc').value  = desc || '';
  openModal('m-prod-edit');
}

function openEditProduitBtn(btn) {
  $('prod-edit-id').value   = btn.dataset.id;
  $('prod-edit-nom').value  = btn.dataset.nom;
  $('prod-edit-unite').value = btn.dataset.unite;
  if (typeof canSeePricing !== 'function' || canSeePricing()) {
    $('prod-edit-prix').value = btn.dataset.prix || 0;
  }
  $('prod-edit-desc').value  = btn.dataset.desc || '';
  openModal('m-prod-edit');
}

async function saveEditProduit() {
  const id = $('prod-edit-id').value;
  if (!id) return;
  try {
    const payload = {
      nom:           $('prod-edit-nom').value,
      unite:         $('prod-edit-unite').value   || 'pcs',
      description:   $('prod-edit-desc').value    || null
    };
    if (typeof canSeePricing !== 'function' || canSeePricing()) {
      payload.prix_vente_ht = parseFloat($('prod-edit-prix').value) || 0;
    }
    await api(`/api/produits/${id}`, 'PUT', payload);
    toast('Produit mis à jour ✓'); closeModal('m-prod-edit'); loadProducts();
  } catch(e) { toast(e.message,'err'); }
}

// ── BOM EDITOR ────────────────────────────────────────────
async function openBOMEditor(prodId, prodNom) {
  _bomEditorProdId = prodId;
  const bom = await api(`/api/produits/${prodId}/bom`) || [];
  _bomLines = bom.map(b=>({...b}));
  $('bom-prod-title').textContent = prodNom;
  renderBOMEditor();
  openModal('m-bom');
}

function renderBOMEditor() {
  $('bom-lines-body').innerHTML = _bomLines.length === 0
    ? `<tr><td colspan="4" style="color:var(--muted);font-size:11px;text-align:center;padding:1rem">— Cliquez + Ajouter —</td></tr>`
    : _bomLines.map((l, i) => `<tr>
        <td>${l.materiau_nom}</td>
        <td><input type="number" value="${l.quantite_par_unite}" min="0.001" step="0.001"
          style="width:75px;background:var(--bg3);border:1px solid var(--border);border-radius:4px;padding:3px 6px;color:var(--text);font-family:'IBM Plex Mono',monospace;font-size:11px"
          onchange="_bomLines[${i}].quantite_par_unite=parseFloat(this.value)||0"></td>
        <td style="font-size:10px;color:var(--muted)">${l.unite}</td>
        <td><button class="fbtn" style="color:var(--red)" onclick="_bomLines.splice(${i},1);renderBOMEditor()">✕</button></td>
      </tr>`).join('');
  $('bom-add-mat').innerHTML = '<option value="">— Ajouter matériau —</option>' +
    _allMats.filter(m => !_bomLines.find(l => l.materiau_id===m.id))
            .map(m => `<option value="${m.id}" data-nom="${m.nom}" data-unite="${m.unite}">${m.nom} (${m.unite})</option>`).join('');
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

// ── Filter Bar Initialization ──────────────────────────────
function initProductsFilterBar() {
  const filters = [
    { name: 'search', type: 'text', placeholder: '🔍 Code, nom...' }
  ];
  
  setupFilteredList('filter-bar-products', filters, async (params) => {
    const q = new URLSearchParams(params).get('search') || '';
    const prods = await api('/api/produits') || [];
    const filtered = q ? prods.filter(p => 
      (p.code && p.code.toLowerCase().includes(q.toLowerCase())) ||
      (p.nom && p.nom.toLowerCase().includes(q.toLowerCase()))
    ) : prods;
    
    const showPricing = typeof canSeePricing === 'function' ? canSeePricing() : true;
    $('prods-tb').innerHTML = filtered.length === 0 ? empty(6) : filtered.map(p => {
      const bomPills = (p.bom||[]).map(b =>
        `<span style="font-size:9px;font-family:'IBM Plex Mono',monospace;background:var(--bg3);border:1px solid var(--border);border-radius:3px;padding:1px 5px;margin-right:3px">${b.materiau_nom} × ${b.quantite_par_unite}</span>`
      ).join('');
      const prix = parseFloat(p.prix_vente_ht||0);
      return `<tr>
        <td><span class="of-num">${p.code}</span></td>
        <td><strong>${p.nom}</strong></td>
        <td style="color:var(--muted);font-size:10px">${p.description||'—'}</td>
        <td style="color:var(--muted)">${p.unite}</td>
        <td class="role-price-only" style="font-family:'IBM Plex Mono',monospace;font-size:10px;color:var(--accent)">
          ${showPricing ? (prix > 0 ? prix.toFixed(3) + ' DT' : '—') : '—'}
        </td>
        <td>
          ${bomPills||'<span style="font-size:10px;color:var(--muted)">— Aucun —</span>'}
          <button class="fbtn" style="color:var(--accent);margin-left:4px"
            onclick="openBOMEditor(${p.id},'${p.nom.replace(/'/g,"\\'")}')">✎ BOM</button>
        </td>
        <td>
          <button class="fbtn"
            data-id="${p.id}"
            data-nom="${p.nom.replace(/"/g,'&quot;')}"
            data-unite="${p.unite}"
            data-prix="${showPricing ? prix : ''}"
            data-desc="${(p.description||''). replace(/"/g,'&quot;')}"
            onclick="openEditProduitBtn(this)">✎</button>
        </td>
      </tr>`;
    }).join('');
  });
}

// ── Page Loader ────────────────────────────────────────────
window.pageLoaders = window.pageLoaders || {};
window.pageLoaders['products'] = () => {
  console.log('[pageLoader-products] ========== CALLED ==========');
  
  const container = document.getElementById('filter-bar-products');
  console.log('[pageLoader-products] Container found?', !!container);
  console.log('[pageLoader-products] setupFilteredList available?', typeof setupFilteredList);
  
  if (container && typeof setupFilteredList === 'function') {
    console.log('[pageLoader-products] ✓ Both checks passed, calling setupFilteredList');
    
    const filters = [
      { name: 'search', type: 'text', placeholder: '🔍 Code, nom...' }
    ];
    
    console.log('[pageLoader-products] Calling setupFilteredList');
    setupFilteredList('filter-bar-products', filters, async (params) => {
      console.log('[pageLoader-products] Filter callback triggered with params:', params);
      await loadProducts(params);
    });
  } else {
    console.log('[pageLoader-products] ❌ Conditions not met');
  }
  
  console.log('[pageLoader-products] Calling loadProducts()');
  loadProducts();
};