// ── materials.js ─────────────────────────────────────────
let _fournisseursList = [];
let _matsDT  = null;   // DataTable instance — materials
let _mvtsDT  = null;   // DataTable instance — mouvements

// ── DataTable column definitions ─────────────────────────

function _matsColumns() {
  return [
    {
      key: 'code', label: 'Code', sortable: true, width: '90px',
      render: m => `<span class="of-num">${escapeHtml(m.code)}</span>`
    },
    {
      key: 'nom', label: 'Matériau', sortable: true,
      render: m => `<strong>${escapeHtml(m.nom)}</strong>`
    },
    {
      key: 'stock_actuel', label: 'Stock', sortable: true, type: 'number', width: '80px',
      render: m => `<span style="font-family:'IBM Plex Mono',monospace">${m.stock_actuel}</span>`
    },
    {
      key: 'stock_minimum', label: 'Min.', sortable: true, type: 'number',
      editable: true, inputType: 'number', width: '70px',
      render: m => `<span style="font-family:'IBM Plex Mono',monospace;color:var(--muted)">${m.stock_minimum}</span>`
    },
    {
      key: 'unite', label: 'Unité', sortable: true, width: '70px',
      render: m => `<span style="color:var(--muted)">${escapeHtml(m.unite)}</span>`
    },
    {
      key: 'prix_unitaire', label: 'Prix/u (DT)', sortable: true, type: 'number',
      editable: true, inputType: 'number', width: '100px',
      render: m => {
        const p = parseFloat(m.prix_unitaire || 0);
        return p > 0
          ? `<span style="font-family:'IBM Plex Mono',monospace;font-size:11px;color:var(--accent)">${p.toFixed(3)} DT</span>`
          : `<span style="color:var(--muted)">—</span>`;
      }
    },
    {
      key: 'fournisseur', label: 'Fournisseur', sortable: true,
      render: m => `<span style="font-size:12px;color:var(--muted)">${escapeHtml(m.fournisseur || '—')}</span>`
    },
    {
      key: 'pct_stock', label: 'Niveau', sortable: true, type: 'number', width: '100px',
      render: m => {
        const pct = Math.min(100, Math.round(m.pct_stock || 0));
        const cls = pct < 50 ? 'd' : pct < 90 ? 'w' : 'ok';
        return `<div class="bar-w" style="min-width:70px"><div class="bar-f ${cls}" style="width:${pct}%"></div></div>`;
      }
    },
    {
      key: '_actions', label: t('col.actions'), width: '72px',
      render: m => {
        const nomEsc   =escapeHtml(m.nom || '');
        const nomSafe  = escapeJs(m.nom);
        const fourEsc  = escapeHtml(m.fournisseur || '');
        const prix     = parseFloat(m.prix_unitaire || 0);
        const needsReorder = parseFloat(m.stock_actuel || 0) <= parseFloat(m.reorder_point || m.stock_minimum || 0)
                          && parseFloat(m.reorder_point || m.stock_minimum || 0) > 0;
        return `<div style="display:flex;gap:3px">
          ${needsReorder ? `<button class="fbtn" style="color:#f59e0b;font-size:9px;padding:2px 5px;font-family:'IBM Plex Mono',monospace"
            onclick="reorderMateriau(${m.id},'${nomSafe}',${m.reorder_qty || m.stock_minimum || 1})"
            title="Creer une DA de reapprovisionnement">DA+</button>` : ''}
          <button class="fbtn"
            data-id="${m.id}" data-nom="${nomEsc}" data-unite="${escapeHtml(m.unite)}"
            data-min="${m.stock_minimum}" data-prix="${prix}" data-four="${fourEsc}"
            data-lot="${m.lot_enabled ? 1 : 0}" data-serial="${m.serial_enabled ? 1 : 0}"
            data-valuation="${escapeHtml(m.valuation_method || 'WAC')}"
            data-reorder-point="${m.reorder_point || 0}" data-reorder-qty="${m.reorder_qty || 0}"
            onclick="openEditMateriauBtn(this)" title="Modifier">&#9998;</button>
          <button class="fbtn" style="color:var(--red)"
            onclick="deleteMateriau(${m.id},'${nomSafe}')" title="Supprimer">&#128465;</button>
        </div>`;
      }
    },
  ];
}

function _mvtColumns() {
  return [
    {
      key: 'created_at', label: 'Date', sortable: true, width: '130px',
      render: m => `<span style="font-family:'IBM Plex Mono',monospace;font-size:9px;color:var(--muted)">${(m.created_at || '').slice(0, 16)}</span>`
    },
    { key: 'materiau_nom', label: 'Matériau', sortable: true },
    {
      key: 'type', label: 'Type', sortable: true, width: '80px',
      render: m => {
        const col = m.type === 'ENTREE' ? 'var(--green)' : m.type === 'SORTIE' ? 'var(--red)' : 'var(--accent)';
        return `<span style="color:${col};font-family:'IBM Plex Mono',monospace;font-size:9px;font-weight:700">${m.type}</span>`;
      }
    },
    {
      key: 'quantite', label: 'Qté', sortable: true, type: 'number', width: '70px',
      render: m => `<span style="font-family:'IBM Plex Mono',monospace">${m.quantite}</span>`
    },
    {
      key: 'stock_avant', label: 'Avant', type: 'number', width: '70px',
      render: m => `<span style="font-family:'IBM Plex Mono',monospace;color:var(--muted)">${m.stock_avant ?? '—'}</span>`
    },
    {
      key: 'stock_apres', label: 'Après', type: 'number', width: '70px',
      render: m => `<span style="font-family:'IBM Plex Mono',monospace">${m.stock_apres ?? '—'}</span>`
    },
    {
      key: 'of_numero', label: 'OF', width: '90px',
      render: m => m.of_numero ? `<span class="of-num">${escapeHtml(m.of_numero)}</span>` : '<span style="color:var(--muted)">—</span>'
    },
    {
      key: 'motif', label: 'Motif',
      render: m => `<span style="font-size:11px;color:var(--muted)">${escapeHtml(m.motif || '—')}</span>`
    },
  ];
}

// ── Lazy init DataTable instances ─────────────────────────

function _initMatsTables() {
  if (_matsDT) return;

  _matsDT = new DataTable('mats-dt', {
    columns:        _matsColumns(),
    idKey:          'id',
    selectable:     true,
    exportable:     true,
    searchable:     true,
    exportFilename: 'materiaux',
    storageKey:     'materials',
    bulkActions:    [{ key: 'delete', label: '🗑 Supprimer', cls: 'dt-bulk-btn-danger' }],
    onBulkAction:   (action, rows) => {
      if (action === 'delete') _bulkDeleteMats(rows);
    },
    onEdit: async (id, field, value) => {
      const body = {};
      body[field] = field === 'stock_minimum' || field === 'prix_unitaire'
        ? parseFloat(value) || 0
        : value;
      await api(`/api/materiaux/${id}`, 'PUT', body);
    },
    columnFilters:  true,
    emptyMsg: 'Aucun matériau',
  });

  _mvtsDT = new DataTable('mvt-dt', {
    columns:        _mvtColumns(),
    idKey:          'id',
    selectable:     false,
    exportable:     true,
    searchable:     true,
    columnFilters:  true,
    exportFilename: 'mouvements_stock',
    storageKey:     'mouvements',
    emptyMsg:       'Aucun mouvement',
  });
}

async function _bulkDeleteMats(rows) {
  if (!rows.length) return;
  const names = rows.map(r => r.nom).join(', ');
  if (!confirm(`Supprimer ${rows.length} matériau(x) ?\n${names}`)) return;
  const reason = prompt('Raison (facultatif)') || '';
  try {
    await Promise.all(rows.map(r => api(`/api/materiaux/${r.id}`, 'DELETE', { reason })));
    toast(`${rows.length} matériau(x) supprimé(s) ✓`);
    loadMaterials();
  } catch(e) { toast(e.message, 'err'); }
}

function _renderMaterialsKPIs(mats) {
  const el = $('mats-kpis');
  if (!el) return;
  const total = mats.length;
  const critique = mats.filter(m => parseFloat(m.stock_actuel) <= parseFloat(m.stock_minimum) && parseFloat(m.stock_minimum) > 0).length;
  const atRisk   = mats.filter(m => parseFloat(m.stock_actuel) < parseFloat(m.stock_minimum) * 1.5 && parseFloat(m.stock_actuel) > parseFloat(m.stock_minimum)).length;
  const valeur   = mats.reduce((s, m) => s + parseFloat(m.stock_actuel||0) * parseFloat(m.wac||m.prix_unitaire||0), 0);
  const fmtTND   = v => parseFloat(v).toLocaleString('fr-TN',{minimumFractionDigits:3,maximumFractionDigits:3});
  const kpis = [
    { label:'Valeur stock total', value: fmtTND(valeur)+' TND', icon:'💰', color:'var(--accent)' },
    { label:'Matériaux actifs', value: total, icon:'📦', color:'var(--text)' },
    { label:'Stock critique', value: critique, icon:'🔴', color: critique > 0 ? 'var(--red)' : 'var(--green)' },
    { label:'Stock à risque', value: atRisk, icon:'⚠', color: atRisk > 0 ? 'var(--yellow,#f59e0b)' : 'var(--green)' },
  ];
  el.innerHTML = kpis.map(k => `<div class="kpi-card" style="min-width:130px">
    <div class="kpi-icon">${k.icon}</div>
    <div class="kpi-value" style="color:${k.color}">${k.value}</div>
    <div class="kpi-label">${escapeHtml(k.label)}</div>
  </div>`).join('');
}

// ── Load ──────────────────────────────────────────────────

async function loadMaterials(filterParams = '') {
  try {
    const matsUrl = filterParams ? `/api/materiaux?${filterParams}` : '/api/materiaux';
    const [mats, mvts, fourns] = await Promise.all([
      api(matsUrl),
      api('/api/materiaux/mouvements?limit=50'),
      api('/api/fournisseurs')
    ]);

    if (!Array.isArray(mats)) {
      toast('Erreur: Réponse API invalide', 'err');
      return;
    }

    _fournisseursList = fourns || [];

    _initMatsTables();
    _matsDT.render(mats);
    _mvtsDT.render(mvts || []);
    _renderMaterialsKPIs(mats);
    // Deep-link from notification panel: highlight specific material row
    const dl = window._deepLink;
    if (dl && dl.type === 'stock' && dl.docId) {
      window._deepLink = null;
      setTimeout(() => {
        const tr = document.querySelector(`#mats-dt tr[data-id="${dl.docId}"]`);
        _flashElement(tr);
      }, 250);
    }

    // Populate form selects
    const fourOpts = '<option value="">— Aucun —</option>' +
      _fournisseursList.map(f => `<option value="${escapeHtml(f.nom)}">${escapeHtml(f.nom)}</option>`).join('');
    if ($('mv-mat'))             $('mv-mat').innerHTML = (mats).map(m => `<option value="${m.id}">${escapeHtml(m.nom)} (${m.stock_actuel} ${escapeHtml(m.unite)})</option>`).join('');
    if ($('mat-fourn-sel'))      $('mat-fourn-sel').innerHTML = fourOpts;
    if ($('mat-edit-four-sel'))  $('mat-edit-four-sel').innerHTML = fourOpts;

    // Auto-generate next MAT code preview
    const codes = mats.filter(m => m.code.startsWith('MAT-')).sort((a, b) => b.code.localeCompare(a.code));
    const nextN  = codes.length ? parseInt(codes[0].code.split('-')[1] || 0) + 1 : 1;
    if ($('mat-code-preview')) $('mat-code-preview').textContent = `MAT-${String(nextN).padStart(3, '0')}`;

  } catch(e) { toast('Erreur matériaux: ' + e.message, 'err'); }
}

// ── CREATE ────────────────────────────────────────────────
async function saveMateriau() {
  if (!$('mat-nom').value) { toast('Nom obligatoire', 'err'); return; }
  try {
    const res = await api('/api/materiaux', 'POST', {
      code:          '',   // auto-generated by backend
      nom:           $('mat-nom').value,
      unite:         $('mat-unite').value  || 'pcs',
      stock_actuel:  parseFloat($('mat-stock').value)  || 0,
      stock_minimum: parseFloat($('mat-min').value)    || 0,
      prix_unitaire: parseFloat($('mat-prix')?.value)  || 0,
      fournisseur:   $('mat-fourn-sel')?.value         || null,
      lot_enabled:   !!$('mat-lot-enabled')?.checked,
      serial_enabled: !!$('mat-serial-enabled')?.checked,
      valuation_method: $('mat-valuation')?.value || 'WAC',
      reorder_point: parseFloat($('mat-reorder-point')?.value) || 0,
      reorder_qty: parseFloat($('mat-reorder-qty')?.value) || 0
    });
    toast(`${res.code||'Matériau'} créé ✓`); closeModal('m-mat'); loadMaterials();
  } catch(e) { toast(e.message, 'err'); }
}

// ── EDIT ──────────────────────────────────────────────────
function openEditMateriauBtn(btn) {
  $('mat-edit-id').value    = btn.dataset.id;
  $('mat-edit-nom').value   = btn.dataset.nom;
  $('mat-edit-unite').value = btn.dataset.unite;
  $('mat-edit-min').value   = btn.dataset.min  || 0;
  $('mat-edit-prix').value  = btn.dataset.prix || 0;
  // Set fournisseur dropdown
  const sel = $('mat-edit-four-sel');
  if (sel) sel.value = btn.dataset.four || '';
  // Set new fields
  try {
    $('mat-edit-lot-enabled').checked = btn.dataset.lot === '1';
    $('mat-edit-serial-enabled').checked = btn.dataset.serial === '1';
    if ($('mat-edit-valuation')) $('mat-edit-valuation').value = btn.dataset.valuation || 'WAC';
    if ($('mat-edit-reorder-point')) $('mat-edit-reorder-point').value = btn.dataset.reorderPoint || btn.dataset.reorder_point || btn.dataset.reorderPoint || 0;
    if ($('mat-edit-reorder-qty')) $('mat-edit-reorder-qty').value = btn.dataset.reorderQty || btn.dataset.reorder_qty || btn.dataset.reorderQty || 0;
  } catch(e) { console.debug('No extra mat fields to set', e); }
  openModal('m-mat-edit');
}

async function saveEditMateriau() {
  const id = $('mat-edit-id').value;
  if (!id) return;
  try {
    await api(`/api/materiaux/${id}`, 'PUT', {
      nom:           $('mat-edit-nom').value   || null,
      unite:         $('mat-edit-unite').value || null,
      stock_minimum: parseFloat($('mat-edit-min').value)  || 0,
      prix_unitaire: parseFloat($('mat-edit-prix').value) || 0,
      fournisseur:   $('mat-edit-four-sel')?.value        || null,
      lot_enabled:   !!$('mat-edit-lot-enabled')?.checked,
      serial_enabled: !!$('mat-edit-serial-enabled')?.checked,
      valuation_method: $('mat-edit-valuation')?.value || null,
      reorder_point: parseFloat($('mat-edit-reorder-point')?.value) || 0,
      reorder_qty: parseFloat($('mat-edit-reorder-qty')?.value) || 0
    });
    toast('Matériau mis à jour ✓'); closeModal('m-mat-edit'); loadMaterials();
  } catch(e) { toast(e.message, 'err'); }
}

// ── DELETE ────────────────────────────────────────────────
async function reorderMateriau(matId, nom, qty) {
  if (!confirm(`Creer une DA de reapprovisionnement pour "${nom}" (qte: ${qty}) ?`)) return;
  try {
    const res = await api('/api/achats/da', 'POST', {
      materiau_id: matId,
      description: `Reapprovisionnement — ${nom}`,
      quantite:    parseFloat(qty) || 1,
      unite:       'pcs',
      urgence:     'NORMAL',
    });
    toast(`DA ${res.da_numero || ''} creee pour ${nom}`);
    apiInvalidate('/api/achats/da');
  } catch(e) { toast(e.message, 'err'); }
}

async function deleteMateriau(id, nom) {
  if (!confirm(`Supprimer "${nom}" ?`)) return;
  try {
    const reason = prompt(`Raison pour supprimer "${nom}" ? (facultatif)`);
    if (reason === null) return; // user cancelled the prompt
    await api(`/api/materiaux/${id}`, 'DELETE', { reason: reason || '' });
    toast('Matériau supprimé ✓'); loadMaterials();
  } catch(e) { toast(e.message, 'err'); }
}

// ── MOUVEMENT ─────────────────────────────────────────────
async function saveMouvement() {
  try {
    await api('/api/materiaux/mouvement', 'POST', {
      materiau_id: parseInt($('mv-mat').value),
      type:        $('mv-type').value,
      quantite:    parseFloat($('mv-qte').value),
      motif:       $('mv-motif').value || null
    });
    toast('Stock mis à jour ✓'); closeModal('m-mv'); loadMaterials();
  } catch(e) { toast(e.message, 'err'); }
}