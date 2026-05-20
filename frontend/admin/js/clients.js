let _clientsLoadingInProgress = false;

async function loadClients(queryString = '') {
  // Prevent duplicate simultaneous loads
  if (_clientsLoadingInProgress) return;
  _clientsLoadingInProgress = true;
  
  try {
    const params = new URLSearchParams(queryString);
    const search = params.get('search') || '';
    // Accept status or statut param and various formats (true/false, Actifs/Inactifs)
    const statusRaw = params.get('status') || params.get('statut') || '';
    
    let clients = await api('/api/clients?show_inactive=true') || [];

    const normalize = txt => (txt||'').toString().normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase();
    // Apply filters
    if (search) {
      const q = search.toLowerCase();
      clients = clients.filter(c => 
        (c.nom && c.nom.toLowerCase().includes(q)) ||
        (c.code && c.code.toLowerCase().includes(q))
      );
    }
    if (statusRaw) {
      const s = normalize(statusRaw);
      if (s === 'true' || s === 'actifs' || s === 'actif' || s === 'active') {
        clients = clients.filter(c => c.actif);
      } else if (s === 'false' || s === 'inactifs' || s === 'inactif' || s === 'inactive') {
        clients = clients.filter(c => !c.actif);
      }
    } else {
      // default: show only active
      clients = clients.filter(c => c.actif);
    }

    // Remove accidental duplicates from the rendered list
    const seenClientKeys = new Set();
    clients = clients.filter(c => {
      const key = (c.code || '').trim() || `id:${c.id}`;
      if (seenClientKeys.has(key)) return false;
      seenClientKeys.add(key);
      return true;
    });
    
    // Sort by code (CLT-001, CLT-002, etc.)
    clients.sort((a, b) => {
      const codeA = (a.code || '').toLowerCase();
      const codeB = (b.code || '').toLowerCase();
      // Extract number from CLT-XXX format
      const numA = parseInt(codeA.replace(/\D/g, '')) || 0;
      const numB = parseInt(codeB.replace(/\D/g, '')) || 0;
      return numA - numB;
    });
    
    $('clients-tb').innerHTML = clients.length === 0 ? empty(7) : clients.map(c => `<tr>
      <td><span class="of-num">${c.code}</span></td>
      <td><strong>${c.nom}</strong></td>
      <td style="font-family:'IBM Plex Mono',monospace;font-size:10px">${c.matricule_fiscal||'—'}</td>
      <td style="font-size:11px">${c.telephone||'—'}</td>
      <td style="font-size:11px">${c.email||'—'}</td>
      <td style="font-size:11px">${[c.ville,c.adresse].filter(Boolean).join(' — ')||'—'}</td>
      <td><button class="fbtn" onclick="editClient(${c.id},'${c.nom.replace(/'/g,"\\'")}','${c.matricule_fiscal||''}','${c.telephone||''}','${c.email||''}','${c.ville||''}',${c.actif})">✎</button>
          <button class="fbtn" style="color:var(--red)" onclick="deleteClient(${c.id})">✕</button></td>
    </tr>`).join('');
  } catch(e) { 
    toast('Erreur clients: ' + e.message, 'err'); 
  } finally {
    _clientsLoadingInProgress = false;
  }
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
    actif:            $('client-status')?.value === 'true' ? true : false,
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

function editClient(id, nom, mf, tel, email, ville, actif) {
  $('client-edit-id').value = id;
  $('client-nom').value   = nom;
  $('client-mf').value    = mf;
  $('client-tel').value   = tel;
  $('client-email').value = email;
  $('client-ville').value = ville;
  const isActive = actif !== undefined ? !!actif : true;
  if ($('client-status')) $('client-status').value = isActive ? 'true' : 'false';
  openModal('m-client');
}

function newClient() {
  $('client-edit-id').value = '';
  ['client-nom','client-mf','client-tel','client-email','client-ville','client-adresse','client-notes']
    .forEach(id => $(id).value = '');
  if ($('client-status')) $('client-status').value = 'true';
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
  console.log('[pageLoader-clients] setupFilteredList available?', typeof setupFilteredList);
  
  if (container && typeof setupFilteredList === 'function') {
    console.log('[pageLoader-clients] ✓ Both checks passed, calling setupFilteredList');
    
    const filters = [
      { name: 'search', type: 'text', placeholder: '🔍 Nom, code...' },
      { name: 'status', type: 'select', label: 'Statut', options: [
        { value: 'true', label: 'Actifs' },
        { value: 'false', label: 'Inactifs' }
      ]}
    ];
    
    console.log('[pageLoader-clients] Calling setupFilteredList');
    setupFilteredList('filter-bar-clients', filters, async (params) => {
      console.log('[pageLoader-clients] Filter callback triggered with params:', params);
      await loadClients(params);
    });
  } else {
    console.log('[pageLoader-clients] ❌ Conditions not met');
  }
  
  console.log('[pageLoader-clients] Calling loadClients()');
  loadClients();
};
