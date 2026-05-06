// ── operation_types.js ───────────────────────────────────
let _opTypes = [];

async function loadOpTypes(queryString = '') {
  try {
    // Parse query parameters for filtering
    const params = new URLSearchParams(queryString);
    const search = params.get('search') || '';
    const statut = params.get('statut') || '';
    
    const types = await api('/api/operation-types/all') || [];
    _opTypes = types.filter(t => t.actif);
    
    // Apply filters
    let filtered = types;
    if (search) {
      filtered = filtered.filter(t =>
        (t.nom && t.nom.toLowerCase().includes(search.toLowerCase())) ||
        (t.description && t.description.toLowerCase().includes(search.toLowerCase()))
      );
    }
    if (statut) {
      // Map display values to database values
      const statusMap = { 'actif': true, 'inactif': false };
      const isActive = statusMap[statut];
      if (isActive !== undefined) {
        filtered = filtered.filter(t => t.actif === isActive);
      }
    }

    $('op-types-tb').innerHTML = filtered.length === 0 ? empty(5) : filtered.map(t => `<tr>
      <td style="font-family:'IBM Plex Mono',monospace;font-size:10px">${t.ordre}</td>
      <td><strong>${t.nom}</strong></td>
      <td style="font-size:11px;color:var(--muted)">${t.description||'—'}</td>
      <td><span class="badge ${t.actif?'b-completed':'b-cancelled'}">${t.actif?'ACTIF':'INACTIF'}</span></td>
      <td style="display:flex;gap:4px">
        <button class="fbtn" onclick="editOpType(${t.id},'${t.nom.replace(/'/g,"\\'")}','${(t.description||'').replace(/'/g,"\\'")}',${t.ordre})">✎</button>
        <button class="fbtn" style="color:var(--red)" onclick="deleteOpType(${t.id})">✕</button>
      </td>
    </tr>`).join('');
  } catch(e) { toast('Erreur opérations: ' + e.message, 'err'); }
}

function openNewOpType() {
  $('opt-edit-id').value = '';
  $('opt-nom').value = '';
  $('opt-desc').value = '';
  $('opt-ordre').value = (_opTypes.length + 1);
  document.querySelector('#m-op-type .modal-title').textContent = 'NOUVELLE OPÉRATION';
  openModal('m-op-type');
}

function editOpType(id, nom, desc, ordre) {
  $('opt-edit-id').value = id;
  $('opt-nom').value = nom;
  $('opt-desc').value = desc;
  $('opt-ordre').value = ordre;
  document.querySelector('#m-op-type .modal-title').textContent = 'MODIFIER OPÉRATION';
  openModal('m-op-type');
}

async function saveOpType() {
  const id  = $('opt-edit-id').value;
  const nom = $('opt-nom').value.trim();
  if (!nom) { toast('Nom obligatoire', 'err'); return; }
  const data = {
    nom,
    description: $('opt-desc').value.trim() || null,
    ordre: parseInt($('opt-ordre').value) || 0
  };
  try {
    if (id) {
      await api(`/api/operation-types/${id}`, 'PUT', data);
      toast('Opération mise à jour ✓');
    } else {
      await api('/api/operation-types', 'POST', data);
      toast(`'${nom}' ajoutée ✓`);
    }
    closeModal('m-op-type');
    loadOpTypes();
  } catch(e) { toast(e.message, 'err'); }
}

async function deleteOpType(id) {
  if (!confirm('Supprimer cette opération ?')) return;
  try {
    const res = await api(`/api/operation-types/${id}`, 'DELETE');
    toast(res.message || 'Supprimée');
    loadOpTypes();
  } catch(e) { toast(e.message, 'err'); }
}

// ── Filter Bar Initialization ──────────────────────────────
function initOperationsFilterBar() {
  const filters = [
    { name: 'search', type: 'text', placeholder: '🔍 Nom, description...' },
    { name: 'statut', type: 'select', label: 'Statut', options: [
      { value: 'actif', label: 'Actives' },
      { value: 'inactif', label: 'Inactives' }
    ]}
  ];
  
  setupFilteredList('filter-bar-operations', filters, async (params) => {
    const q = new URLSearchParams(params).get('search') || '';
    const statut = new URLSearchParams(params).get('statut') || '';
    const types = await api('/api/operation-types/all') || [];
    let filtered = types;
    
    if (q) {
      filtered = filtered.filter(t =>
        (t.nom && t.nom.toLowerCase().includes(q.toLowerCase())) ||
        (t.description && t.description.toLowerCase().includes(q.toLowerCase()))
      );
    }
    if (statut === 'actif') {
      filtered = filtered.filter(t => t.actif);
    } else if (statut === 'inactif') {
      filtered = filtered.filter(t => !t.actif);
    }
    
    $('op-types-tb').innerHTML = filtered.length === 0 ? empty(5) : filtered.map(t => `<tr>
      <td style="font-family:'IBM Plex Mono',monospace;font-size:10px">${t.ordre}</td>
      <td><strong>${t.nom}</strong></td>
      <td style="font-size:11px;color:var(--muted)">${t.description||'—'}</td>
      <td><span class="badge ${t.actif?'b-completed':'b-cancelled'}">${t.actif?'ACTIF':'INACTIF'}</span></td>
      <td style="display:flex;gap:4px">
        <button class="fbtn" onclick="editOpType(${t.id},'${t.nom.replace(/'/g,"\\'")}','${(t.description||'').replace(/'/g,"\\'")}',${t.ordre})">✎</button>
        <button class="fbtn" style="color:var(--red)" onclick="deleteOpType(${t.id})">✕</button>
      </td>
    </tr>`).join('');
  });
}

// ── Page Loader ────────────────────────────────────────────
window.pageLoaders = window.pageLoaders || {};
window.pageLoaders['op-types'] = () => {
  console.log('[pageLoader-op-types] ========== CALLED ==========');
  
  const container = document.getElementById('filter-bar-operations');
  console.log('[pageLoader-op-types] Container found?', !!container);
  console.log('[pageLoader-op-types] setupFilteredList available?', typeof setupFilteredList);
  
  if (container && typeof setupFilteredList === 'function') {
    console.log('[pageLoader-op-types] ✓ Both checks passed, calling setupFilteredList');
    
    const filters = [
      { name: 'search', type: 'text', placeholder: '🔍 Nom, description...' },
      { name: 'statut', type: 'select', label: 'Statut', options: [
        { value: 'actif', label: 'Actives' },
        { value: 'inactif', label: 'Inactives' }
      ]}
    ];
    
    console.log('[pageLoader-op-types] Calling setupFilteredList');
    setupFilteredList('filter-bar-operations', filters, async (params) => {
      console.log('[pageLoader-op-types] Filter callback triggered with params:', params);
      await loadOpTypes(params);
    });
  } else {
    console.log('[pageLoader-op-types] ❌ Conditions not met');
  }
  
  console.log('[pageLoader-op-types] Calling loadOpTypes()');
  loadOpTypes();
};
