// ── operators.js ─────────────────────────────────────────
let _opsDT = null;

const _ROLE_LABEL = { CHEF_ATELIER:'Chef Atelier', RESPONSABLE:'Responsable', TECHNICIEN:'Technicien', OPERATEUR:'Opérateur' };
const _ROLE_CLS   = { CHEF_ATELIER:'b-approved', RESPONSABLE:'b-inprogress', TECHNICIEN:'b-normal', OPERATEUR:'b-draft' };

function _initOpsDT() {
  if (_opsDT) return;
  _opsDT = new DataTable('ops-dt', {
    columns: [
      {
        key: '_avatar', label: '', width: '46px',
        render: o => {
          const init = (o.prenom[0]||'') + (o.nom[0]||'');
          return `<div style="width:34px;height:34px;border-radius:50%;background:var(--red);display:flex;align-items:center;justify-content:center;font-family:'Bebas Neue',sans-serif;font-size:14px;color:#fff;flex-shrink:0">${init}</div>`;
        }
      },
      { key: 'prenom', label: 'Prénom', sortable: true },
      { key: 'nom',    label: 'Nom',    sortable: true, render: o => `<strong>${o.nom}</strong>` },
      {
        key: 'specialite', label: 'Spécialité', sortable: true,
        render: o => `<span class="badge b-draft">${o.specialite || '—'}</span>`
      },
      {
        key: 'role', label: 'Rôle', sortable: true,
        render: o => {
          const lbl = _ROLE_LABEL[o.role || 'OPERATEUR'] || 'Opérateur';
          const cls = _ROLE_CLS[o.role  || 'OPERATEUR'] || 'b-draft';
          return `<span class="badge ${cls}" style="font-size:9px">${lbl}</span>`;
        }
      },
      {
        key: 'telephone', label: 'Téléphone', width: '120px',
        render: o => `<span style="font-family:'IBM Plex Mono',monospace;font-size:11px">${o.telephone || '—'}</span>`
      },
      {
        key: 'taux_horaire', label: 'Taux', sortable: true, type: 'number',
        render: o => {
          const t = o.type_taux === 'PIECE' ? `${o.taux_piece} TND/pcs`
                  : o.type_taux === 'BOTH'  ? `${o.taux_horaire} TND/h + ${o.taux_piece} TND/pcs`
                  :                           `${o.taux_horaire} TND/h`;
          return `<span style="font-family:'IBM Plex Mono',monospace;font-size:11px;color:var(--accent)">${t}</span>`;
        }
      },
      {
        key: 'statut', label: 'Statut', sortable: true,
        render: o => {
          let lbl = 'ACTIF', cls = 'b-completed';
          if (o.statut) {
            lbl = o.statut;
            cls = o.statut === 'ACTIF' ? 'b-completed' : (o.statut === 'CONGE' ? 'b-normal' : 'b-draft');
          } else {
            const active = o.actif !== undefined ? !!o.actif : true;
            lbl = active ? 'ACTIF' : 'INACTIF';
            cls = active ? 'b-completed' : 'b-draft';
          }
          return `<span class="badge ${cls}">${lbl}</span>`;
        }
      },
      {
        key: '_actions', label: 'Actions', width: '70px',
        render: o => {
          const oJson = JSON.stringify(o).replace(/"/g,'&quot;');
          return `<div style="display:flex;gap:3px">
            <button class="fbtn" onclick="openEditOperateur(${oJson})" title="Modifier">✎</button>
            <button class="fbtn" style="color:var(--red)" onclick="deleteOperateur(${o.id})" title="Désactiver">✕</button>
          </div>`;
        }
      },
    ],
    idKey:          'id',
    selectable:     false,
    exportable:     true,
    searchable:     true,
    exportFilename: 'operateurs',
    storageKey:     'operators',
    emptyMsg:       'Aucun opérateur',
  });
}

async function loadOperators(queryString = '') {
  try {
    // Parse query parameters for filtering
    const params = new URLSearchParams(queryString);
    const search = params.get('search') || '';
    // support multiple role params as role=xxx&role=yyy
    const roles = params.getAll('role').length ? params.getAll('role') : (params.get('role') ? [params.get('role')] : []);
    
    const ops = await api('/api/operateurs') || [];
    let filtered = ops;

    const normalize = txt => (txt||'').toString().normalize('NFD').replace(/\p{Diacritic}/gu,'').toUpperCase();

    // Apply search filter
    if (search) {
      const q = search.toLowerCase();
      filtered = filtered.filter(o =>
        (o.prenom && o.prenom.toLowerCase().includes(q)) ||
        (o.nom && o.nom.toLowerCase().includes(q))
      );
    }

    // Apply role filter (map display values to database enums), support display labels or enum values
    if (roles && roles.length) {
      const roleMap = {
        'CHEF ATELIER': 'CHEF_ATELIER',
        'CHEF_ATELIER': 'CHEF_ATELIER',
        'RESPONSABLE': 'RESPONSABLE',
        'TECHNICIEN': 'TECHNICIEN',
        'OPERATEUR': 'OPERATEUR',
        'OPERADOR': 'OPERATEUR',
        'OPERATEUR': 'OPERATEUR'
      };
      const wanted = roles.map(r => roleMap[ normalize(r) ] || normalize(r));
      filtered = filtered.filter(o => wanted.includes( normalize(o.role) ));
    }

    // Apply status filter
    const statusRaw = params.get('status') || '';
    if (statusRaw) {
      const statusMap = {
        'ACTIF': 'ACTIF',
        'ACTIVE': 'ACTIF',
        'INACTIF': 'INACTIF',
        'INACTIVE': 'INACTIF',
        'CONGE': 'CONGE',
        'RETRAITE': 'RETRAITE',
        'TRUE': 'ACTIF',
        'FALSE': 'INACTIF'
      };
      const mappedStatus = statusMap[statusRaw.toUpperCase()] || statusRaw.toUpperCase();
      filtered = filtered.filter(o => {
        // Try statut field first, then fall back to actif boolean
        if (o.statut) {
          return o.statut === mappedStatus;
        } else if (o.actif !== undefined) {
          // Convert boolean to status enum
          const boolStatus = !!o.actif ? 'ACTIF' : 'INACTIF';
          return boolStatus === mappedStatus;
        }
        return mappedStatus === 'ACTIF';
      });
    }
    
    _initOpsDT();
    _opsDT.render(filtered);
  } catch(e) { toast('Erreur opérateurs: ' + e.message, 'err'); }
}

function openNewOperateur() {
  $('op-edit-id').value = '';
  ['op-prenom','op-nom','op-tel','op-email'].forEach(id => $(id).value='');
  $('op-spec').value = 'Ponçage';
  if ($('op-role')) $('op-role').value = 'OPERATEUR';
  if ($('op-status')) $('op-status').value = 'ACTIF';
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
  // Use statut field if available, otherwise convert from actif boolean
  let status = 'ACTIF';
  if (o.statut) {
    status = o.statut;
  } else if (o.actif !== undefined) {
    status = !!o.actif ? 'ACTIF' : 'INACTIF';
  }
  if ($('op-status')) $('op-status').value = status;
  $('op-taux-type').value = o.type_taux||'HORAIRE';
  $('op-taux-h').value   = o.taux_horaire||0;
  $('op-taux-p').value   = o.taux_piece||0;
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
  const statusValue = $('op-status')?.value || 'ACTIF';
  const data = {
    prenom: $('op-prenom').value, nom: $('op-nom').value,
    specialite: $('op-spec').value,
    role: $('op-role')?.value || 'OPERATEUR',
    statut: statusValue,
    actif: statusValue === 'ACTIF' ? true : false,
    telephone: $('op-tel').value||null, email: $('op-email').value||null,
    type_taux: $('op-taux-type').value,
    taux_horaire: parseFloat($('op-taux-h').value)||0,
    taux_piece:   parseFloat($('op-taux-p').value)||0,
  };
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
    ]},
    { name: 'status', type: 'select', label: 'Statut', options: [
      { value: 'true', label: 'Actif' },
      { value: 'false', label: 'Inactif' }
    ]}
  ];

  // If FilterBar class is available, use it (more robust)
  if (typeof FilterBar === 'function') {
    const fb = new FilterBar({ id: 'filter-operators', onChange: async (state) => {
      const params = new URLSearchParams();
      Object.entries(state||{}).forEach(([k,v]) => {
        if (Array.isArray(v)) v.forEach(x => params.append(k, x)); else params.append(k, v);
      });
      await loadOperators(params.toString());
    }});
    fb.init('filter-bar-operators', filters);
    return;
  }

  // Fallback: try existing setupFilteredList if available
  if (typeof setupFilteredList === 'function') {
    setupFilteredList('filter-bar-operators', filters, async (params) => {
      await loadOperators(params);
    });
  }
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
        { value: 'CHEF_ATELIER', label: 'Chef Atelier' },
        { value: 'RESPONSABLE', label: 'Responsable' },
        { value: 'TECHNICIEN', label: 'Technicien' },
        { value: 'OPERATEUR', label: 'Opérateur' }
      ]},
      { name: 'status', type: 'select', label: 'Statut', options: [
        { value: 'true', label: 'Actif' },
        { value: 'false', label: 'Inactif' }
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