// ── maintenance.js ─────────────────────────────────────────

let _maintenanceOMs = [];
let _editingOMId = null;
let _maintenanceDT = null;

const _OM_PMAP = { BASSE:'b-low', NORMAL:'b-normal', HAUTE:'b-high', URGENT:'b-urgent' };
const _OM_SMAP = { PLANIFIE:'b-draft', EN_COURS:'b-inprogress', TERMINE:'b-completed', ANNULE:'b-cancelled' };
const _OM_TMAP = { PREVENTIVE:'🛡️', CORRECTIVE:'🔨', URGENCE:'🚨' };

function _initMaintenanceDT() {
  if (_maintenanceDT) return;
  _maintenanceDT = new DataTable('maintenance-table', {
    columns: [
      {
        key: 'om_numero', label: 'N°', sortable: true, width: '100px',
        render: o => `<span style="font-family:'IBM Plex Mono',monospace;font-size:10px">${escapeHtml(o.om_numero || '?')}</span>`
      },
      {
        key: 'type_maintenance', label: 'Type', sortable: true, width: '110px',
        render: o => `${_OM_TMAP[o.type_maintenance] || ''} <span style="font-size:10px">${o.type_maintenance || '—'}</span>`
      },
      { key: 'titre', label: 'Titre', sortable: true },
      {
        key: 'machine_nom', label: 'Machine', sortable: true,
        render: o => `<span style="font-size:11px">${escapeHtml(o.machine_nom || '—')}</span>`
      },
      {
        key: '_tech', label: 'Technicien',
        render: o => `<span style="font-size:11px">${escapeHtml(o.technicien_prenom ? o.technicien_prenom + ' ' + (o.technicien_nom || '') : '—')}</span>`
      },
      {
        key: 'date_planifiee', label: 'Date', sortable: true, width: '110px',
        render: o => `<span style="font-family:'IBM Plex Mono',monospace;font-size:10px">${escapeHtml(o.date_planifiee || '—')}</span>`
      },
      {
        key: 'priorite', label: 'Priorité', sortable: true, width: '90px',
        render: o => `<span class="badge ${_OM_PMAP[o.priorite] || 'b-normal'}">${o.priorite || 'N/A'}</span>`
      },
      {
        key: 'statut', label: 'Statut', sortable: true, width: '110px',
        render: o => `<span class="badge ${_OM_SMAP[o.statut] || 'b-draft'}">${(o.statut || 'INCONNU').replace(/_/g, ' ')}</span>`
      },
      {
        key: '_actions', label: t('col.actions'), width: '150px',
        render: o => {
          const titre = escapeJs(o.titre || '');
          const cancelBtn = o.statut !== 'TERMINE' && o.statut !== 'ANNULE'
            ? `<button class="fbtn" style="color:var(--accent)"
                onclick="cancelMaintenance(${o.id},'${escapeJs(o.om_numero)}','${titre}','${o.statut}')"
                title="Annuler">✕</button>`
            : '';
          return `<div style="display:flex;gap:4px;align-items:center">
            <button class="fbtn" style="color:var(--accent)" onclick="editMaintenance(${o.id})" title="Modifier">✎</button>
            <select class="fbtn" onchange="updateOMStatus(${o.id},this.value);this.value=''"
              style="font-size:9px;padding:2px 4px;background:var(--bg3,#1f2937);border:1px solid var(--border);border-radius:4px;color:var(--text)">
              <option value="">Statut ▾</option>
              <option value="PLANIFIE">Planifié</option>
              <option value="EN_COURS">En Cours</option>
              <option value="TERMINE">Terminé</option>
            </select>
            ${cancelBtn}
          </div>`;
        }
      },
    ],
    idKey:          'id',
    selectable:     false,
    exportable:     true,
    searchable:     true,
    columnFilters:  true,
    exportFilename: 'maintenance',
    storageKey:     'maintenance',
    emptyMsg:       'Aucun ordre de maintenance',
    rowClass:       o => o.priorite === 'URGENT' ? 'dt-row-urgent' : '',
  });
}

// Register page loader
window.pageLoaders = window.pageLoaders || {};
window.pageLoaders.maintenance = () => {
  console.log('[Maintenance] Page loaded');
  loadMaintenance();
};

// Populate maintenance form dropdowns with machines and operators
async function populateMaintenanceForm() {
  try {
    const [machines, ops] = await Promise.all([
      api('/api/machines'),
      api('/api/operateurs')
    ]);
    
    // Populate machine dropdown with null checks
    const omMach = $('om-machine');
    if (omMach && machines && Array.isArray(machines)) {
      omMach.innerHTML = '<option value="">— Sélectionner machine —</option>' +
        machines.map(m => {
          const statut = m.statut || 'INCONNUE';
          const icon = statut === 'OPERATIONNELLE' ? '✓' : '⚠';
          return `<option value="${m.id}">${escapeHtml(m.nom || '?')} · ${escapeHtml(m.atelier || '?')} (${icon} ${statut.replace(/_/g, ' ')})</option>`;
        }).join('');
    }
    
    // Populate technician dropdown with null checks
    const omTech = $('om-tech');
    if (omTech && ops && Array.isArray(ops)) {
      omTech.innerHTML = '<option value="">— Aucun —</option>' +
        ops.map(o => {
          const spec = o.specialite ? ` · ${escapeHtml(o.specialite)}` : '';
          return `<option value="${o.id}">${escapeHtml(o.prenom || '')} ${escapeHtml(o.nom || '')}${spec}</option>`;
        }).join('');
    }
  } catch(e) {
    console.error('Erreur during dropdown population:', e);
  }
}

async function loadMaintenance(queryString = ''){
  try {
    console.log('[Maintenance] Loading maintenance data...');
    const [omsResp, stats, machines, ops] = await Promise.all([
      api('/api/maintenance').catch(e => { console.error('[Maintenance API] Error:', e); return null; }),
      api('/api/maintenance/stats/overview').catch(e => { console.error('[Maintenance Stats API] Error:', e); return null; }),
      api('/api/machines').catch(e => { console.error('[Machines API] Error:', e); return []; }),
      api('/api/operateurs').catch(e => { console.error('[Operateurs API] Error:', e); return []; })
    ]);
    
    // Handle error responses from API
    let oms = omsResp && omsResp.error ? null : omsResp;
    const statsValid = stats && !stats.error ? stats : null;
    
    // Log what we got
    console.log('[Maintenance] API responses:', { 
      omsType: typeof oms, 
      omsIsArray: Array.isArray(oms), 
      omsCount: oms?.length, 
      statsValid: !!statsValid 
    });
    
    // If we have stats, display KPIs
    if (statsValid) {
      $('maintenance-kpis').innerHTML=`
        <div class="kpi-card"><div class="kpi-lbl">Total OMs</div><div class="kpi-val">${statsValid.total}</div></div>
        <div class="kpi-card"><div class="kpi-lbl">En Cours</div><div class="kpi-val" style="color:var(--accent)">${escapeHtml(statsValid.en_cours)}</div></div>
        <div class="kpi-card"><div class="kpi-lbl">Planifiés</div><div class="kpi-val">${escapeHtml(statsValid.planifies)}</div></div>
        <div class="kpi-card"><div class="kpi-lbl">Urgences</div><div class="kpi-val" style="color:var(--red)">${escapeHtml(statsValid.urgences)}</div></div>
        <div class="kpi-card"><div class="kpi-lbl">Coût Total (TND)</div><div class="kpi-val">${Number(statsValid.cout_total || 0).toFixed(3)}</div></div>
      `;
    } else {
      // Show warning but don't prevent table display
      console.warn('[Maintenance] Stats unavailable:', stats);
    }
    
    // Always populate form dropdowns
    await populateMaintenanceForm();

    // Display table if we have OMs data
    if (!oms || !Array.isArray(oms) || oms.length === 0) {
      console.warn('[Maintenance] No OMs data available:', { oms, isArray: Array.isArray(oms) });
      if ($('maintenance-table')) {
        if (oms && Array.isArray(oms) && oms.length === 0) {
          $('maintenance-table').innerHTML = '<div style="text-align:center;color:var(--muted);padding:2rem">Aucun ordre de maintenance</div>';
        } else {
          $('maintenance-table').innerHTML = '<div style="text-align:center;color:var(--muted);padding:2rem">Données indisponibles - Migration en cours...</div>';
        }
      }
      return;
    }
    
    console.log('[Maintenance] Rendering table with', oms.length, 'OMs');
    _maintenanceOMs = oms;
    _initMaintenanceDT();
    _maintenanceDT.render(oms);
  } catch(e) {
    console.error('[Maintenance] Error loading maintenance:', e);
    toast('Erreur chargement maintenance: ' + e.message, 'err');
  }
}

async function saveMaintenance(){
  const data={
    machine_id:parseInt($('om-machine').value),
    type_maintenance:$('om-type').value,
    titre:$('om-titre').value.trim(),
    description:$('om-desc').value||null,
    priorite:$('om-priorite').value,
    technicien_id:$('om-tech').value?parseInt($('om-tech').value):null,
    date_planifiee:$('om-date').value||null,
    duree_estimee:parseInt($('om-duree').value)||0
  };
  if(!data.titre){alert('Titre obligatoire');return;}
  
  // If editing, use PUT; otherwise POST for create
  const isEditing = !!_editingOMId;
  const method = isEditing ? 'PUT' : 'POST';
  const path = isEditing ? `/api/maintenance/${_editingOMId}` : '/api/maintenance';
  const r = await api(path, method, data);
  
  if(r){
    closeModal('modal-maintenance');
    _editingOMId = null;
    loadMaintenance();
    toast(isEditing ? '✓ Ordre mis à jour' : '✓ Ordre créé', 'ok');
  }
}

async function updateOMStatus(id,statut){
  if(!statut)return;
  await api(`/api/maintenance/${id}`,'PUT',{statut});
  loadMaintenance();
}

async function editMaintenance(omId) {
  // Find the OM in cached list
  const om = _maintenanceOMs.find(o => o.id === omId);
  if (!om) {
    console.error('[Maintenance] OM not found in cache:', omId);
    toast('Erreur: OM non trouvé', 'err');
    return;
  }
  
  // Open modal in edit mode
  await openMaintenanceModal(om);
}

async function openMaintenanceModal(om = null) {
  // Populate dropdowns before opening modal
  await populateMaintenanceForm();
  
  if (om) {
    // EDIT MODE: Load existing OM data
    _editingOMId = om.id;
    $('modal-maintenance').querySelector('.modal-title').textContent = `MODIFIER ORDRE DE MAINTENANCE #${om.om_numero}`;
    $('om-titre').value = om.titre || '';
    $('om-machine').value = om.machine_id || '';
    $('om-type').value = om.type_maintenance || 'CORRECTIVE';
    $('om-priorite').value = om.priorite || 'NORMAL';
    $('om-tech').value = om.technicien_id || '';
    $('om-date').value = om.date_planifiee ? om.date_planifiee.split('T')[0] : '';
    $('om-duree').value = om.duree_estimee || '60';
    $('om-desc').value = om.description || '';
  } else {
    // CREATE MODE: Clear form fields
    _editingOMId = null;
    $('modal-maintenance').querySelector('.modal-title').textContent = 'NOUVEL ORDRE DE MAINTENANCE';
    $('om-titre').value = '';
    $('om-machine').value = '';
    $('om-type').value = 'CORRECTIVE';
    $('om-priorite').value = 'NORMAL';
    $('om-tech').value = '';
    $('om-date').value = '';
    $('om-duree').value = '60';
    $('om-desc').value = '';
  }
  
  // Open modal
  openModal('modal-maintenance');
}

// Toggle between table and calendar view
let _maintenanceView = 'table'; // 'table' or 'calendar'
function toggleMaintenanceView() {
  _maintenanceView = _maintenanceView === 'table' ? 'calendar' : 'table';
  
  if (_maintenanceView === 'table') {
    $('maintenance-table-view').style.display = 'block';
    $('maintenance-calendar-view').style.display = 'none';
  } else {
    $('maintenance-table-view').style.display = 'none';
    $('maintenance-calendar-view').style.display = 'block';
    renderMaintenanceCalendar();
  }
}

// Render maintenance calendar
async function renderMaintenanceCalendar() {
  try {
    // Use cached OMs or fetch
    let oms = _maintenanceOMs;
    if (!oms || oms.length === 0) {
      oms = await api('/api/maintenance').catch(e => { console.error('[Maintenance Cal] Error:', e); return []; });
    }
    
    if (!oms || !Array.isArray(oms)) {
      $('maintenance-calendar').innerHTML = '<div style="color:var(--muted);padding:1rem;text-align:center">Pas de données OMs</div>';
      return;
    }
    
    const cal = $('maintenance-calendar');
    const now = new Date();
    const year = now.getFullYear();
    const month = now.getMonth();
    const firstDay = new Date(year, month, 1);
    const lastDay = new Date(year, month + 1, 0);
    const daysInMonth = lastDay.getDate();
    const startingDayOfWeek = firstDay.getDay();
    
    const monthNames = ['Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin', 'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre'];
    const dayNames = ['Dim', 'Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam'];
    
    // Create calendar grid
    let html = `<div style="max-width:100%;margin:0 auto">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:1rem">
        <h2 style="margin:0">${monthNames[month]} ${year}</h2>
        <button class="fbtn" onclick="prevMonth()" style="padding:4px 8px">◀</button>
        <button class="fbtn" onclick="nextMonth()" style="padding:4px 8px">▶</button>
      </div>
      <table style="width:100%;border-collapse:collapse">
        <thead><tr>`;
    
    // Day headers
    for (let day of dayNames) {
      html += `<th style="padding:8px;background:var(--bg3);border:1px solid var(--border);font-weight:600;font-size:12px">${day}</th>`;
    }
    html += `</tr></thead><tbody><tr>`;
    
    // Empty cells before first day
    for (let i = 0; i < startingDayOfWeek; i++) {
      html += `<td style="height:80px;border:1px solid var(--border);background:var(--bg3)"></td>`;
    }
    
    // Days of month
    let currentCell = startingDayOfWeek;
    for (let day = 1; day <= daysInMonth; day++) {
      const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      const dayOMs = oms.filter(om => om.date_planifiee === dateStr);
      
      const tMap = { PREVENTIVE: '🛡️', CORRECTIVE: '🔨', URGENCE: '🚨' };
      const pMap = { URGENT: 'red', HAUTE: 'orange', NORMAL: 'blue', BASSE: 'gray' };
      
      html += `<td style="height:80px;border:1px solid var(--border);padding:4px;vertical-align:top;background:var(--bg2);cursor:pointer;overflow:hidden" 
        onclick="showDayMaintenance('${dateStr}', '${dayOMs.length}')">
        <div style="font-weight:600;font-size:12px;margin-bottom:2px">${day}</div>
        ${dayOMs.length > 0 ? `
          <div style="font-size:10px;max-height:60px;overflow-y:auto">
            ${dayOMs.slice(0, 3).map(om => `
              <div style="background:var(--${pMap[om.priorite] || 'blue'});color:white;padding:2px 4px;margin:1px 0;border-radius:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">
                ${tMap[om.type_maintenance] || ''} ${om.om_numero || '?'}
              </div>
            `).join('')}
            ${dayOMs.length > 3 ? `<div style="font-size:9px;color:var(--muted);margin-top:2px">+${dayOMs.length - 3} plus</div>` : ''}
          </div>
        ` : ''}
      </td>`;
      
      currentCell++;
      if (currentCell % 7 === 0 && day < daysInMonth) {
        html += `</tr><tr>`;
      }
    }
    
    // Fill remaining cells
    while (currentCell % 7 !== 0) {
      html += `<td style="height:80px;border:1px solid var(--border);background:var(--bg3)"></td>`;
      currentCell++;
    }
    
    html += `</tr></tbody></table></div>`;
    cal.innerHTML = html;
  } catch(e) {
    console.error('[Maintenance Calendar] Error:', e);
    $('maintenance-calendar').innerHTML = '<div style="color:red;padding:1rem">Erreur lors du rendu du calendrier</div>';
  }
}

function showDayMaintenance(dateStr, count) {
  if (count === '0') return;
  alert(`OMs pour le ${dateStr}: ${count} ordre(s)`);
}

function prevMonth() {
  // TODO: Navigate to previous month
  alert('Navigation mois non implémentée - Sera disponible bientôt');
}

function nextMonth() {
  // TODO: Navigate to next month
  alert('Navigation mois non implémentée - Sera disponible bientôt');
}