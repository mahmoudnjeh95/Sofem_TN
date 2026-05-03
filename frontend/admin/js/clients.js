async function loadClients(queryString = '') {
  try {
    const params = new URLSearchParams(queryString);
    const search = params.get('search') || '';
    const status = params.get('status') || 'true';
    
    let clients = await api('/api/clients?show_inactive=true') || [];
    
    // Apply filters
    if (search) {
      clients = clients.filter(c => 
        (c.nom && c.nom.toLowerCase().includes(search.toLowerCase())) ||
        (c.code && c.code.toLowerCase().includes(search.toLowerCase()))
      );
    }
    if (status === 'true') {
      clients = clients.filter(c => c.actif);
    } else if (status === 'false') {
      clients = clients.filter(c => !c.actif);
    }
    
    $('clients-tb').innerHTML = clients.length === 0 ? empty(7) : clients.map(c => `<tr>
      <td><span class="of-num">${c.code}</span></td>
      <td><strong>${c.nom}</strong></td>
      <td style="font-family:'IBM Plex Mono',monospace;font-size:10px">${c.matricule_fiscal||'—'}</td>
      <td style="font-size:11px">${c.telephone||'—'}</td>
      <td style="font-size:11px">${c.email||'—'}</td>
      <td style="font-size:11px">${[c.ville,c.adresse].filter(Boolean).join(' — ')||'—'}</td>
      <td><button class="fbtn" onclick="editClient(${c.id},'${c.nom.replace(/'/g,"\\'")}','${c.matricule_fiscal||''}','${c.telephone||''}','${c.email||''}','${c.ville||''}')">✎</button>
          <button class="fbtn" style="color:var(--red)" onclick="deleteClient(${c.id})">✕</button></td>
    </tr>`).join('');
  } catch(e) { toast('Erreur clients: ' + e.message, 'err'); }
}

async function saveClient() {
  const id   = $('client-edit-id').value;
  const data = {
    nom:              $('client-nom').value.trim(),
    matricule_fiscal: $('client-mf').value.trim()  || null,
    telephone:        $('client-tel').value.trim()  || null,
    email:            $('client-email').value.trim()|| null,
    ville:            $('client-ville').value.trim()|| null,
    adresse:          $('client-adresse').value.trim()|| null,
    notes:            $('client-notes').value.trim()|| null,
  };
  if (!data.nom) { toast('Nom obligatoire', 'err'); return; }
  try {
    if (id) {
      await api(`/api/clients/${id}`, 'PUT', data);
      toast('Client mis à jour ✓');
    } else {
      const res = await api('/api/clients', 'POST', data);
      toast(`${res.code} créé ✓`);
    }
    closeModal('m-client'); loadClients();
  } catch(e) { toast(e.message,'err'); }
}

function editClient(id, nom, mf, tel, email, ville) {
  $('client-edit-id').value = id;
  $('client-nom').value   = nom;
  $('client-mf').value    = mf;
  $('client-tel').value   = tel;
  $('client-email').value = email;
  $('client-ville').value = ville;
  openModal('m-client');
}

function newClient() {
  $('client-edit-id').value = '';
  ['client-nom','client-mf','client-tel','client-email','client-ville','client-adresse','client-notes']
    .forEach(id => $(id).value = '');
  openModal('m-client');
}

async function deleteClient(id) {
  if (!confirm('Supprimer ce client ?')) return;
  try { await api(`/api/clients/${id}`, 'DELETE'); toast('Client supprimé'); loadClients(); }
  catch(e) { toast(e.message,'err'); }
}

// ── Filter Bar Initialization ──────────────────────────────
function initClientsFilterBar() {
  const filters = [
    { name: 'search', type: 'text', placeholder: '🔍 Nom, code...' },
    { name: 'status', type: 'select', label: 'Statut', options: [
      { value: 'true', label: 'Actifs' },
      { value: 'false', label: 'Inactifs' }
    ]}
  ];
  
  setupFilteredList('filter-bar-clients', filters, async (params) => {
    await loadClients(params);
  });
}

// ── Page Loader ────────────────────────────────────────────
window.pageLoaders = window.pageLoaders || {};
window.pageLoaders['clients'] = () => {
  console.log('[pageLoader-clients] ========== CALLED ==========');
  
  const container = document.getElementById('filter-bar-clients');
  console.log('[pageLoader-clients] Container found?', !!container);
  
  // SIMPLE: Directly inject basic filter bar HTML
  if (container) {
    console.log('[pageLoader-clients] Injecting SIMPLE HTML directly');
    container.innerHTML = `
      <div class="filter-bar" style="background:#fff; padding:15px; border: 1px solid #ddd; border-radius: 4px; margin-bottom: 15px;">
        <div class="filter-controls" style="display: flex; gap: 10px; flex-wrap: wrap;">
          <input type="text" id="filter-search" placeholder="🔍 Nom, code..." style="padding: 8px; border: 1px solid #ccc; border-radius: 4px; flex: 1; min-width: 200px;">
          <select id="filter-status" style="padding: 8px; border: 1px solid #ccc; border-radius: 4px;">
            <option value="">— Tous —</option>
            <option value="true">Actifs</option>
            <option value="false">Inactifs</option>
          </select>
          <button style="padding: 8px 12px; background: #f44336; color: white; border: none; border-radius: 4px; cursor: pointer;">✕ Réinitialiser</button>
        </div>
      </div>
    `;
    console.log('[pageLoader-clients] ✓ Simple HTML injected successfully');
  }
  
  console.log('[pageLoader-clients] Calling loadClients()');
  loadClients();
};
