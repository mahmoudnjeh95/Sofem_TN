// ── operation_types.js ───────────────────────────────────
let _opTypes = [];

async function loadOpTypes() {
  try {
    const types = await api('/api/operation-types/all') || [];
    _opTypes = types.filter(t => t.actif);

    $('op-types-tb').innerHTML = types.length === 0 ? empty(5) : types.map(t => `<tr>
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
  
  // SIMPLE: Directly inject basic filter bar HTML
  if (container) {
    console.log('[pageLoader-op-types] Injecting SIMPLE HTML directly');
    container.innerHTML = `
      <div class="filter-bar" style="background:#fff; padding:15px; border: 1px solid #ddd; border-radius: 4px; margin-bottom: 15px;">
        <div class="filter-controls" style="display: flex; gap: 10px; flex-wrap: wrap;">
          <input type="text" id="filter-search" placeholder="🔍 Nom, description..." style="padding: 8px; border: 1px solid #ccc; border-radius: 4px; flex: 1; min-width: 200px;">
          <select id="filter-statut" style="padding: 8px; border: 1px solid #ccc; border-radius: 4px;">
            <option value="">— Tous —</option>
            <option value="actif">Actives</option>
            <option value="inactif">Inactives</option>
          </select>
          <button style="padding: 8px 12px; background: #f44336; color: white; border: none; border-radius: 4px; cursor: pointer;">✕ Réinitialiser</button>
        </div>
      </div>
    `;
    console.log('[pageLoader-op-types] ✓ Simple HTML injected successfully');
  }
  
  console.log('[pageLoader-op-types] Calling loadOpTypes()');
  loadOpTypes();
};
