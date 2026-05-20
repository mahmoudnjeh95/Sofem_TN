// ── operators.js ─────────────────────────────────────────
async function loadOperators(queryString = '') {
  try {
    // Parse query parameters for filtering
    const params = new URLSearchParams(queryString);
    const search = params.get('search') || '';
    const role = params.get('role') || '';
    
    const ops = await api('/api/operateurs') || [];
    let filtered = ops;
    
    // Apply search filter
    if (search) {
      filtered = filtered.filter(o =>
        (o.prenom && o.prenom.toLowerCase().includes(search.toLowerCase())) ||
        (o.nom && o.nom.toLowerCase().includes(search.toLowerCase()))
      );
    }
    
    // Apply role filter (map display values to database enums)
    if (role) {
      const roleMap = {
        'Chef Atelier': 'CHEF_ATELIER',
        'Responsable': 'RESPONSABLE',
        'Technicien': 'TECHNICIEN',
        'Opérateur': 'OPERATEUR'
      };
      const dbRole = roleMap[role] || role;
      filtered = filtered.filter(o => o.role === dbRole);
    }
    
    const showPricing = typeof canSeePricing === 'function' ? canSeePricing() : true;
    const init = o => (o.prenom[0]||'')+(o.nom[0]||'');
    $('ops-tb').innerHTML = filtered.length === 0 ? empty(11) : filtered.map(o => {
      const tauxStr = !showPricing ? '—' : (o.type_taux==='PIECE' ? `${o.taux_piece} TND/pcs`
                    : o.type_taux==='BOTH'  ? `${o.taux_horaire} TND/h + ${o.taux_piece} TND/pcs`
                    :                         `${o.taux_horaire} TND/h`);
      const statusLabel = o.actif === false ? 'INACTIF' : 'ACTIF';
      const statusCls = o.actif === false ? 'b-draft' : 'b-completed';
      const roleLabel = {CHEF_ATELIER:'Chef Atelier',RESPONSABLE:'Responsable',TECHNICIEN:'Technicien',OPERATEUR:'Opérateur'}[o.role||'OPERATEUR']||'Opérateur';
      const roleCls   = {CHEF_ATELIER:'b-approved',RESPONSABLE:'b-inprogress',TECHNICIEN:'b-normal',OPERATEUR:'b-draft'}[o.role||'OPERATEUR']||'b-draft';
      return `<tr>
        <td>
          <div style="width:34px;height:34px;border-radius:50%;background:var(--red);display:flex;
            align-items:center;justify-content:center;font-family:'Bebas Neue',sans-serif;
            font-size:14px;color:#fff;flex-shrink:0">${init(o)}</div>
        </td>
        <td>${o.prenom}</td>
        <td><strong>${o.nom}</strong></td>
        <td><span class="badge b-draft">${o.specialite||'—'}</span></td>
        <td><span class="badge ${roleCls}" style="font-size:9px">${roleLabel}</span></td>
        <td style="font-family:'IBM Plex Mono',monospace;font-size:11px">${o.telephone||'—'}</td>
        <td class="role-price-only" style="font-family:'IBM Plex Mono',monospace;font-size:11px;color:var(--accent)">${tauxStr}</td>
        <td><span class="badge ${statusCls}">${statusLabel}</span></td>
        <td>
          <button class="fbtn" onclick="openEditOperateur(${JSON.stringify(o).replace(/"/g,'&quot;')})" title="Modifier">✎</button>
          <button class="fbtn" style="color:var(--red)" onclick="deleteOperateur(${o.id})" title="Désactiver">✕</button>
        </td>
      </tr>`;
    }).join('');
  } catch(e) { toast('Erreur opérateurs: ' + e.message, 'err'); }
}

function openNewOperateur() {
  $('op-edit-id').value = '';
  ['op-prenom','op-nom','op-tel','op-email'].forEach(id => $(id).value='');
  $('op-spec').value = 'Ponçage';
  if ($('op-role')) $('op-role').value = 'OPERATEUR';
  $('op-taux-type').value = 'HORAIRE';
  $('op-taux-h').value = '0'; $('op-taux-p').value = '0';
  onTauxTypeChange();
  openModal('m-op');
}

function openEditOperateur(o) {
  $('op-edit-id').value  = o.id;
  $('op-prenom').value   = o.prenom;
  $('op-nom').value      = o.nom;
  $('op-spec').value     = o.specialite;
  $('op-tel').value      = o.telephone||'';
  $('op-email').value    = o.email||'';
  if ($('op-role')) $('op-role').value = o.role || 'OPERATEUR';
  $('op-taux-type').value = o.type_taux||'HORAIRE';
  if (typeof canSeePricing !== 'function' || canSeePricing()) {
    $('op-taux-h').value = o.taux_horaire||0;
    $('op-taux-p').value = o.taux_piece||0;
  }
  onTauxTypeChange();
  openModal('m-op');
}

function onTauxTypeChange() {
  const t = $('op-taux-type').value;
  $('taux-h-row').style.display = t==='PIECE' ? 'none' : '';
  $('taux-p-row').style.display = t==='HORAIRE' ? 'none' : '';
}

async function saveOperateur() {
  const id = $('op-edit-id').value;
  if (!$('op-prenom').value||!$('op-nom').value) { toast('Prénom et Nom requis','err'); return; }
  const data = {
    prenom: $('op-prenom').value, nom: $('op-nom').value,
    specialite: $('op-spec').value,
    role: $('op-role')?.value || 'OPERATEUR',
    telephone: $('op-tel').value||null, email: $('op-email').value||null,
    type_taux: $('op-taux-type').value,
  };
  if (typeof canSeePricing !== 'function' || canSeePricing()) {
    data.taux_horaire = parseFloat($('op-taux-h').value)||0;
    data.taux_piece   = parseFloat($('op-taux-p').value)||0;
  }
  try {
    if (id) { await api(`/api/operateurs/${id}`,'PUT',data); toast('Opérateur mis à jour ✓'); }
    else    { await api('/api/operateurs','POST',data); toast('Opérateur créé ✓'); }
    closeModal('m-op'); loadOperators();
  } catch(e) { toast(e.message,'err'); }
}

async function deleteOperateur(id) {
  if (!confirm('Désactiver cet opérateur ?')) return;
  try { await api(`/api/operateurs/${id}`,'DELETE'); toast('Opérateur désactivé'); loadOperators(); }
  catch(e) { toast(e.message,'err'); }
}

// ── Filter Bar Initialization ──────────────────────────────
function initOperatorsFilterBar() {
  const filters = [
    { name: 'search', type: 'text', placeholder: '🔍 Prénom, nom...' },
    { name: 'role', type: 'select', label: 'Rôle', options: [
      { value: 'CHEF_ATELIER', label: 'Chef Atelier' },
      { value: 'RESPONSABLE', label: 'Responsable' },
      { value: 'TECHNICIEN', label: 'Technicien' },
      { value: 'OPERATEUR', label: 'Opérateur' }
    ]}
  ];
  
  setupFilteredList('filter-bar-operators', filters, async (params) => {
    const q = new URLSearchParams(params).get('search') || '';
    const role = new URLSearchParams(params).get('role') || '';
    const ops = await api('/api/operateurs') || [];
    let filtered = ops;
    
    if (q) {
      filtered = filtered.filter(o =>
        (o.prenom && o.prenom.toLowerCase().includes(q.toLowerCase())) ||
        (o.nom && o.nom.toLowerCase().includes(q.toLowerCase()))
      );
    }
    if (role) {
      filtered = filtered.filter(o => o.role === role);
    }
    
    const init = o => (o.prenom[0]||'')+(o.nom[0]||'');
    $('ops-tb').innerHTML = filtered.length === 0 ? empty(10) : filtered.map(o => {
      const tauxStr = o.type_taux==='PIECE' ? `${o.taux_piece} TND/pcs`
                    : o.type_taux==='BOTH'  ? `${o.taux_horaire} TND/h + ${o.taux_piece} TND/pcs`
                    :                         `${o.taux_horaire} TND/h`;
      const roleLabel = {CHEF_ATELIER:'Chef Atelier',RESPONSABLE:'Responsable',TECHNICIEN:'Technicien',OPERATEUR:'Opérateur'}[o.role||'OPERATEUR']||'Opérateur';
      const roleCls   = {CHEF_ATELIER:'b-approved',RESPONSABLE:'b-inprogress',TECHNICIEN:'b-normal',OPERATEUR:'b-draft'}[o.role||'OPERATEUR']||'b-draft';
      return `<tr>
        <td>
          <div style="width:34px;height:34px;border-radius:50%;background:var(--red);display:flex;
            align-items:center;justify-content:center;font-family:'Bebas Neue',sans-serif;
            font-size:14px;color:#fff;flex-shrink:0">${init(o)}</div>
        </td>
        <td>${o.prenom}</td>
        <td><strong>${o.nom}</strong></td>
        <td><span class="badge b-draft">${o.specialite||'—'}</span></td>
        <td><span class="badge ${roleCls}" style="font-size:9px">${roleLabel}</span></td>
        <td style="font-family:'IBM Plex Mono',monospace;font-size:11px">${o.telephone||'—'}</td>
        <td style="font-family:'IBM Plex Mono',monospace;font-size:11px;color:var(--accent)">${tauxStr}</td>
        <td><span class="badge b-completed">ACTIF</span></td>
        <td>
          <button class="fbtn" onclick="openEditOperateur(${JSON.stringify(o).replace(/"/g,'&quot;')})" title="Modifier">✎</button>
          <button class="fbtn" style="color:var(--red)" onclick="deleteOperateur(${o.id})" title="Désactiver">✕</button>
        </td>
      </tr>`;
    }).join('');
  });
}

// ── Page Loader ────────────────────────────────────────────
window.pageLoaders = window.pageLoaders || {};
window.pageLoaders['operators'] = () => {
  console.log('[pageLoader-operators] ========== CALLED ==========');
  
  const container = document.getElementById('filter-bar-operators');
  console.log('[pageLoader-operators] Container found?', !!container);
  console.log('[pageLoader-operators] setupFilteredList available?', typeof setupFilteredList);
  
  if (container && typeof setupFilteredList === 'function') {
    console.log('[pageLoader-operators] ✓ Both checks passed, calling setupFilteredList');
    
    const filters = [
      { name: 'search', type: 'text', placeholder: '🔍 Prénom, nom...' },
      { name: 'role', type: 'select', label: 'Rôle', options: [
        { value: 'Chef Atelier', label: 'Chef Atelier' },
        { value: 'Responsable', label: 'Responsable' },
        { value: 'Technicien', label: 'Technicien' },
        { value: 'Opérateur', label: 'Opérateur' }
      ]}
    ];
    
    console.log('[pageLoader-operators] Calling setupFilteredList');
    setupFilteredList('filter-bar-operators', filters, async (params) => {
      console.log('[pageLoader-operators] Filter callback triggered with params:', params);
      await loadOperators(params);
    });
  } else {
    console.log('[pageLoader-operators] ❌ Conditions not met');
  }
  
  console.log('[pageLoader-operators] Calling loadOperators()');
  loadOperators();
};