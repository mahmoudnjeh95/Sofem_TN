// ── users.js ─────────────────────────────────────────────
async function loadUsers() {
  try {
    const [users, ops, optypes] = await Promise.all([
      api('/api/auth/users'), 
      api('/api/operateurs'),
      api('/api/operation-types')
    ]);
    
    $('users-tb').innerHTML = (users||[]).length===0 ? empty(6) : users.map(u => {
      const op = (ops||[]).find(o=>o.id===u.operateur_id);
      const rb = {ADMIN:'b-admin',MANAGER:'b-manager',OPERATOR:'b-operator'}[u.role]||'b-draft';
      return `<tr>
        <td style="font-weight:500">${u.nom}</td><td>${u.prenom}</td>
        <td><span class="badge ${rb}">${u.role}</span></td>
        <td style="font-size:10px;color:var(--muted)">${op?`${op.prenom} ${op.nom}`:'—'}</td>
        <td>${u.actif?'<span class="badge b-completed">ACTIF</span>':'<span class="badge b-cancelled">INACTIF</span>'}</td>
        <td>
          <button class="btn btn-ghost btn-sm" style="color:var(--accent)" onclick="editUserModal(${u.id})">✎ Modifier</button>
          <button class="btn btn-ghost btn-sm" style="color:var(--red);margin-left:4px" onclick="deactivateUser(${u.id})">Désactiver</button>
        </td>
      </tr>`;
    }).join('');
    
    // Store operation types for later use
    window._optypes = optypes || [];
  } catch(e) { toast('Erreur users: '+e.message,'err'); }
}

async function editUserModal(userId) {
  try {
    // Fetch user details
    const users = await api('/api/auth/users');
    const user = users.find(u => u.id === userId);
    if (!user) { toast('Utilisateur non trouvé', 'err'); return; }
    
    const optypes = await api('/api/operation-types');
    const ops = await api('/api/operateurs');
    
    // Parse operations_ids if exists
    const user_ops = user.operations_ids ? user.operations_ids.split(',').map(o => parseInt(o)) : [];
    
    // Build the edit modal
    let opOptions = '<option value="">— Aucun —</option>' +
      (ops||[]).map(o=>`<option value="${o.id}" ${user.operateur_id === o.id ? 'selected' : ''}>${o.prenom} ${o.nom} (${o.specialite})</option>`).join('');
    
    let optypeCheckboxes = (optypes||[]).map(op => `
      <label style="display:flex;align-items:center;gap:8px;padding:4px;cursor:pointer;font-size:12px">
        <input type="checkbox" value="${op.id}" ${user_ops.includes(op.id) ? 'checked' : ''} class="edit-optype-cb">
        ${op.nom}
        ${op.description ? `<span style="color:var(--muted)">(${op.description})</span>` : ''}
      </label>
    `).join('');
    
    const html = `
      <div style="background:var(--bg);border:1px solid var(--border);border-radius:8px;padding:20px;max-width:400px">
        <h3 style="margin-bottom:16px">✎ Modifier Utilisateur</h3>
        
        <div style="margin-bottom:12px">
          <label style="display:block;font-size:11px;color:var(--muted);margin-bottom:4px">NOM</label>
          <input type="text" id="edit-usr-nom" value="${user.nom}" style="width:100%;padding:8px;border:1px solid var(--border);border-radius:4px;font-size:12px">
        </div>
        
        <div style="margin-bottom:12px">
          <label style="display:block;font-size:11px;color:var(--muted);margin-bottom:4px">PRÉNOM</label>
          <input type="text" id="edit-usr-prenom" value="${user.prenom}" style="width:100%;padding:8px;border:1px solid var(--border);border-radius:4px;font-size:12px">
        </div>
        
        <div style="margin-bottom:12px">
          <label style="display:block;font-size:11px;color:var(--muted);margin-bottom:4px">RÔLE</label>
          <select id="edit-usr-role" onchange="toggleOperatorFields()" style="width:100%;padding:8px;border:1px solid var(--border);border-radius:4px;font-size:12px;background:var(--bg-alt)">
            <option value="ADMIN" ${user.role === 'ADMIN' ? 'selected' : ''}>ADMIN - Administrateur</option>
            <option value="MANAGER" ${user.role === 'MANAGER' ? 'selected' : ''}>MANAGER - Responsable</option>
            <option value="OPERATOR" ${user.role === 'OPERATOR' ? 'selected' : ''}>OPERATOR - Opérateur</option>
          </select>
        </div>
        
        <!-- Operator Fields -->
        <div id="edit-operator-fields" style="display:${user.role === 'OPERATOR' ? 'block' : 'none'};margin-bottom:12px;padding:12px;background:var(--blue)10;border-radius:6px;border-left:3px solid var(--blue)">
          <div style="margin-bottom:12px">
            <label style="display:block;font-size:11px;color:var(--muted);margin-bottom:4px">OPÉRATEUR ASSOCIÉ</label>
            <select id="edit-usr-op" style="width:100%;padding:8px;border:1px solid var(--border);border-radius:4px;font-size:12px;background:var(--bg-alt)">
              ${opOptions}
            </select>
          </div>
          
          <div style="margin-bottom:0">
            <label style="display:block;font-size:11px;color:var(--muted);margin-bottom:8px">OPÉRATIONS ASSIGNÉES</label>
            <div style="border:1px solid var(--border);border-radius:4px;padding:8px;max-height:150px;overflow-y:auto;background:var(--bg)">
              ${optypeCheckboxes}
            </div>
            <div style="font-size:10px;color:var(--muted);margin-top:6px">✓ Cochez les opérations que cet opérateur peut effectuer</div>
          </div>
        </div>
        
        <div style="display:flex;gap:8px;margin-top:20px">
          <button class="btn btn-primary" onclick="saveUserEdit(${user.id})" style="flex:1">Enregistrer</button>
          <button class="btn btn-ghost" onclick="this.closest('.modal-bg') && this.closest('.modal-bg').remove()" style="flex:1">Annuler</button>
        </div>
      </div>
    `;
    
    // Show modal
    showFormModal('Modifier Utilisateur', html);
  } catch(e) { 
    toast('Erreur: '+e.message, 'err'); 
  }
}

function toggleOperatorFields() {
  const role = $('edit-usr-role').value;
  const fields = $('edit-operator-fields');
  if (fields) fields.style.display = role === 'OPERATOR' ? 'block' : 'none';
}

async function saveUserEdit(userId) {
  try {
    const nom = $('edit-usr-nom')?.value;
    const prenom = $('edit-usr-prenom')?.value;
    const role = $('edit-usr-role')?.value;
    const operateur_id = role === 'OPERATOR' ? ($('edit-usr-op')?.value ? parseInt($('edit-usr-op').value) : null) : null;
    
    // Get selected operations
    const selectedOps = Array.from(document.querySelectorAll('.edit-optype-cb:checked')).map(cb => parseInt(cb.value));
    const operations_ids = role === 'OPERATOR' ? selectedOps : null;
    
    await api(`/api/auth/users/${userId}`, 'PUT', {
      nom, prenom, role, operateur_id,
      operations_ids: operations_ids
    });
    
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
    await api('/api/auth/users','POST',{
      prenom: $('usr-prenom').value, nom: $('usr-nom').value,
      role: $('usr-role').value, pin: $('usr-pin').value,
      operateur_id: $('usr-op').value ? parseInt($('usr-op').value) : null
    });
    toast('Utilisateur créé ✓'); closeModal('m-user'); loadUsers();
  } catch(e) { toast(e.message,'err'); }
}

async function deactivateUser(id) {
  if (!confirm('Désactiver cet utilisateur ?')) return;
  try { await api(`/api/auth/users/${id}`,'PUT',{actif:false}); toast('Désactivé'); loadUsers(); }
  catch(e) { toast(e.message,'err'); }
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
