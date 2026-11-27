// ── users.js ─────────────────────────────────────────────
let _usersDT = null;

function _initUsersDT() {
  if (_usersDT) return;
  const ROLE_CLS = { ADMIN:'b-admin', MANAGER:'b-manager', OPERATOR:'b-operator', SUPERVISOR:'b-supervisor' };
  _usersDT = new DataTable('users-dt', {
    columns: [
      { key: 'nom',    label: 'Nom',    sortable: true, render: u => `<span style="font-weight:500">${escapeHtml(u.nom)}</span>` },
      { key: 'prenom', label: 'Prénom', sortable: true },
      {
        key: 'role', label: 'Rôle', sortable: true,
        render: u => `<span class="badge ${ROLE_CLS[u.role] || 'b-draft'}">${u.role}</span>`
      },
      {
        key: '_ops', label: 'Opérateur lié',
        render: u => {
          const ids = u.operations_ids ? u.operations_ids.split(',').map(o => parseInt(o)) : [];
          const names = (window._optypes || []).filter(op => ids.includes(op.id)).map(op => op.nom).join(', ');
          return `<span style="font-size:10px;color:var(--muted)">${names || '—'}</span>`;
        }
      },
      {
        key: 'mfa_enabled', label: t('col.mfa'), width: '80px',
        render: u => escapeHtml(u.mfa_enabled)
          ? '<span class="badge b-completed">MFA ON</span>'
          : '<span class="badge b-draft">MFA OFF</span>'
      },
      {
        key: 'actif', label: 'Statut', sortable: true, width: '90px',
        render: u => u.actif
          ? '<span class="badge b-completed">ACTIF</span>'
          : '<span class="badge b-cancelled">INACTIF</span>'
      },
      {
        key: '_actions', label: t('col.actions'), width: '160px',
        render: u => `<div style="display:flex;gap:6px">
          <button class="btn btn-sm btn-ghost" style="padding:4px 8px;font-size:11px;color:var(--accent)"
            onclick="editUserModal(${u.id})" title="Modifier">✎ Modifier</button>
          <button class="btn btn-sm btn-ghost" style="padding:4px 8px;font-size:11px;color:var(--orange)"
            onclick="deactivateUser(${u.id})" title="Désactiver">${u.actif ? '⏸ Désactiver' : '▶ Activer'}</button>
          <button class="btn btn-sm btn-ghost" style="padding:4px 8px;font-size:11px;color:var(--red)"
            onclick="deleteUser(${u.id}, '${escapeJs(u.nom)} ${escapeJs(u.prenom)}')" title="Supprimer définitivement">🗑</button>
        </div>`
      },
    ],
    idKey:          'id',
    selectable:     false,
    exportable:     false,
    searchable:     true,
    columnFilters:  true,
    storageKey:     'users',
    emptyMsg:       'Aucun utilisateur',
  });
}

async function loadUsers(showInactive = false) {
  try {
    const [users, optypes] = await Promise.all([
      api('/api/auth/users'),
      api('/api/operation-types')
    ]);
    window._optypes = optypes || [];
    window._lastUsers = users || [];
    _initUsersDT();
    const visible = showInactive ? users : (users || []).filter(u => u.actif !== false);
    _usersDT.render(visible);
  } catch(e) { toast('Erreur users: ' + e.message, 'err'); }
}

// Fetch available roles from backend and populate role selects
const ROLE_ICONS = {
  ADMIN: '🔐',
  MANAGER: '📋',
  OPERATOR: '👤',
  SUPERVISOR: '⭐',
  CHEF_ATELIER: '🛠️',
  WAREHOUSE_MANAGER: '📦',
  QUALITY_MANAGER: '✅',
  FINANCE: '💰'
};

async function loadRoles(selectedRole = null) {
  try {
    const roles = await api('/api/auth/roles');
    if (!roles) return;
    // Build options sorted by level desc
    const sorted = Object.entries(roles).sort((a,b) => (b[1].level||0)-(a[1].level||0));
    const opts = sorted.map(([k,v]) => {
      const icon = ROLE_ICONS[k] ? `${ROLE_ICONS[k]} ` : '';
      const label = v.label ? v.label : k;
      return `<option value="${escapeHtml(k)}" ${k===selectedRole? 'selected' : ''}>${escapeHtml(icon)}${escapeHtml(k)} - ${escapeHtml(label)}</option>`;
    }).join('');
    const editSel = $('edit-usr-role');
    const createSel = $('usr-role');
    if (editSel) editSel.innerHTML = opts;
    if (createSel) createSel.innerHTML = opts;
  } catch(e) { console.warn('loadRoles error', e); }
}

async function editUserModal(userId) {
  try {
    // Fetch user details
    const users = await api('/api/auth/users');
    const user = users.find(u => u.id === userId);
    if (!user) { toast('Utilisateur non trouvé', 'err'); return; }
    window._currentEditUser = user;
    
    const optypes = await api('/api/operation-types');
    
    // Parse operations_ids if exists
    const user_ops = user.operations_ids ? user.operations_ids.split(',').map(o => parseInt(o)) : [];
    
    let optypeCheckboxes = (optypes||[]).map(op => `
      <label style="display:flex;align-items:center;gap:8px;padding:6px;cursor:pointer;font-size:11px;background:var(--bg);border-radius:4px;margin-bottom:4px;border:1px solid var(--border)">
        <input type="checkbox" value="${op.id}" ${user_ops.includes(op.id) ? 'checked' : ''} class="edit-optype-cb" style="cursor:pointer">
        <strong>${escapeHtml(op.nom)}</strong>
        ${op.description ? `<span style="color:var(--muted);font-size:10px">(${escapeHtml(op.description)})</span>` : ''}
      </label>
    `).join('');
    
    const html = `
      <div>
        <h3 style="margin:0 0 16px 0;font-size:14px">✎ Modifier Utilisateur</h3>
        
        <div style="margin-bottom:12px">
          <label style="display:block;font-size:11px;font-weight:600;color:var(--text);margin-bottom:4px;text-transform:uppercase">Nom</label>
          <input type="text" id="edit-usr-nom" value="${escapeHtml(user.nom)}" style="width:100%;padding:8px;border:1px solid var(--border);border-radius:4px;font-size:12px;background:var(--bg-alt)">
        </div>
        
        <div style="margin-bottom:12px">
          <label style="display:block;font-size:11px;font-weight:600;color:var(--text);margin-bottom:4px;text-transform:uppercase">Prénom</label>
          <input type="text" id="edit-usr-prenom" value="${escapeHtml(user.prenom)}" style="width:100%;padding:8px;border:1px solid var(--border);border-radius:4px;font-size:12px;background:var(--bg-alt)">
        </div>
        
        <div style="margin-bottom:12px">
          <label style="display:block;font-size:11px;font-weight:600;color:var(--text);margin-bottom:4px;text-transform:uppercase">Rôle</label>
          <select id="edit-usr-role" style="width:100%;padding:8px;border:1px solid var(--border);border-radius:4px;font-size:12px;background:var(--bg-alt)"></select>
        </div>

          <div style="margin-bottom:12px">
            <label style="display:block;font-size:11px;font-weight:600;color:var(--text);margin-bottom:4px;text-transform:uppercase">MFA</label>
            <select id="edit-usr-mfa" style="width:100%;padding:8px;border:1px solid var(--border);border-radius:4px;font-size:12px;background:var(--bg-alt)">
              <option value="false" ${escapeHtml(!user.mfa_enabled ? 'selected' : '')}>${t('mfa.disabled')}</option>
              <option value="true" ${escapeHtml(user.mfa_enabled ? 'selected' : '')}>${t('mfa.enabled')}</option>
            </select>
          </div>
        
        <div style="margin-bottom:12px">
          <label style="display:block;font-size:11px;font-weight:600;color:var(--text);margin-bottom:8px;text-transform:uppercase">Opérations Assignées</label>
          <div style="border:1px solid var(--border);border-radius:6px;padding:10px;max-height:200px;overflow-y:auto;background:var(--bg-alt)">
            ${optypeCheckboxes || '<div style="color:var(--muted);font-size:11px;text-align:center;padding:10px">Aucune opération disponible</div>'}
          </div>
          <div style="font-size:10px;color:var(--muted);margin-top:6px">✓ Cochez les opérations que cet utilisateur peut effectuer</div>
        </div>
        
        <div style="display:flex;gap:8px;margin-top:16px">
          <button class="btn btn-primary" onclick="saveUserEdit(${user.id})" style="flex:1;padding:8px">✓ Enregistrer</button>
          <button class="btn btn-ghost" onclick="document.querySelector('.modal-bg')?.remove()" style="flex:1;padding:8px">✕ Annuler</button>
        </div>
      </div>
    `;
    
    // Show modal
    showFormModal('Modifier Utilisateur', html);
    // Populate the newly inserted select after the modal exists in the DOM
    await loadRoles(user.role);
  } catch(e) { 
    toast('Erreur: '+e.message, 'err'); 
  }
}

function toggleOperatorFields() {
  // No longer needed - keeping for backward compatibility
}

async function saveUserEdit(userId) {
  try {
    const nom = $('edit-usr-nom')?.value;
    const prenom = $('edit-usr-prenom')?.value;
    const role = $('edit-usr-role')?.value;
    const mfa_enabled = $('edit-usr-mfa')?.value === 'true';
    const wasMfaEnabled = !!window._currentEditUser?.mfa_enabled;
    
    // Get selected operations (directly assigned to user)
    const selectedOps = Array.from(document.querySelectorAll('.edit-optype-cb:checked')).map(cb => parseInt(cb.value));
    
    await api(`/api/auth/users/${userId}`, 'PUT', {
      nom, prenom, role,
      mfa_enabled,
      operations_ids: selectedOps  // Assign operations directly to user
    });

    if (mfa_enabled && !wasMfaEnabled) {
      const mfa = await api(`/api/auth/users/${userId}/mfa/setup`, 'POST');
      alert(`MFA activée pour ${nom} ${prenom}\n\nSecret: ${mfa.mfa_secret}\n\nCodes de secours:\n${(mfa.backup_codes || []).join('\n')}`);
    } else if (!mfa_enabled && wasMfaEnabled) {
      await api(`/api/auth/users/${userId}/mfa/disable`, 'POST');
    }
    
    toast('Utilisateur mis à jour ✓');
    document.querySelector('.modal-bg')?.remove();
    loadUsers();
  } catch(e) { 
    toast('Erreur: '+e.message, 'err'); 
  }
}

async function saveUser() {
  if (!$('usr-prenom').value||!$('usr-nom').value||!$('usr-pin').value) {
    toast('Champs obligatoires manquants','err'); return;
  }
  if ($('usr-pin').value.length !== 4) { toast('PIN doit être 4 chiffres','err'); return; }
  try {
    const res = await api('/api/auth/users','POST',{
      prenom: $('usr-prenom').value, nom: $('usr-nom').value,
      role: $('usr-role').value, pin: $('usr-pin').value,
      operateur_id: $('usr-op').value ? parseInt($('usr-op').value) : null,
      mfa_enabled: $('usr-mfa-enabled')?.value === 'true'
    });
    if ($('usr-mfa-enabled')?.value === 'true' && res?.id) {
      const mfa = await api(`/api/auth/users/${res.id}/mfa/setup`, 'POST');
      alert(`MFA activée pour ${$('usr-prenom').value} ${$('usr-nom').value}\n\nSecret: ${mfa.mfa_secret}\n\nCodes de secours:\n${(mfa.backup_codes || []).join('\n')}`);
    }
    toast('Utilisateur créé ✓'); closeModal('m-user'); loadUsers();
  } catch(e) { toast(e.message,'err'); }
}

async function deactivateUser(id) {
  const users = window._lastUsers || [];
  const u = users.find(x => x.id === id);
  const isActive = !u || u.actif;
  const msg = isActive ? 'Désactiver cet utilisateur ?' : 'Réactiver cet utilisateur ?';
  if (!confirm(msg)) return;
  try {
    await api(`/api/auth/users/${id}`, 'PUT', { actif: !isActive });
    toast(isActive ? 'Utilisateur désactivé' : 'Utilisateur réactivé');
    loadUsers();
  } catch(e) { toast(e.message, 'err'); }
}

async function deleteUser(id, name) {
  if (!confirm(`⚠️ Supprimer définitivement "${name}" ?\n\nCette action est irréversible.`)) return;
  if (!confirm(`Confirmer la suppression de "${name}" ?`)) return;
  try {
    await api(`/api/auth/users/${id}`, 'DELETE');
    toast(`Utilisateur "${name}" supprimé`);
    loadUsers();
  } catch(e) { toast(e.message, 'err'); }
}

// Helper function to show modal (if not already available)
function showFormModal(title, content) {
  const existing = document.querySelector('.modal-bg');
  if (existing) existing.remove();
  
  const modal = document.createElement('div');
  modal.className = 'modal-bg';
  modal.style.cssText = 'position:fixed;top:0;left:0;right:0;bottom:0;background:#00000070;display:flex;align-items:center;justify-content:center;z-index:9999;';
  modal.innerHTML = `<div style="background:var(--bg);border:1px solid var(--border);border-radius:8px;padding:20px;max-width:500px;width:90%;max-height:80vh;overflow-y:auto">${content}</div>`;
  modal.onclick = (e) => { if (e.target === modal) modal.remove(); };
  document.body.appendChild(modal);
}

// Initialize role selects on script load
(async function initUserRoleSelects(){
  try { await loadRoles(); } catch(e) { console.warn('initUserRoleSelects', e); }
})();
