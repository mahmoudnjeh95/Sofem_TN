// ── maintenance.js ─────────────────────────────────────────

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
          return `<option value="${m.id}">${m.nom || '?'} · ${m.atelier || '?'} (${icon} ${statut.replace(/_/g, ' ')})</option>`;
        }).join('');
    }
    
    // Populate technician dropdown with null checks
    const omTech = $('om-tech');
    if (omTech && ops && Array.isArray(ops)) {
      omTech.innerHTML = '<option value="">— Aucun —</option>' +
        ops.map(o => {
          const spec = o.specialite ? ` · ${o.specialite}` : '';
          return `<option value="${o.id}">${o.prenom || ''} ${o.nom || ''}${spec}</option>`;
        }).join('');
    }
  } catch(e) {
    console.error('Erreur during dropdown population:', e);
  }
}

async function loadMaintenance(){
  try {
    console.log('[Maintenance] Loading maintenance data...');
    const [omsResp, stats, machines, ops] = await Promise.all([
      api('/api/maintenance').catch(e => { console.error('[Maintenance API] Error:', e); return null; }),
      api('/api/maintenance/stats/overview').catch(e => { console.error('[Maintenance Stats API] Error:', e); return null; }),
      api('/api/machines').catch(e => { console.error('[Machines API] Error:', e); return []; }),
      api('/api/operateurs').catch(e => { console.error('[Operateurs API] Error:', e); return []; })
    ]);
    
    // Handle error responses from API
    const oms = omsResp && omsResp.error ? null : omsResp;
    const statsValid = stats && !stats.error ? stats : null;
    
    if(!oms||!statsValid) {
      console.warn('[Maintenance] Missing required data:', { oms: !!oms, stats: !!statsValid });
      if ($('maintenance-kpis')) $('maintenance-kpis').innerHTML = '<div style="color:var(--muted);padding:1rem">⚠️ Migration en cours... Les données seront disponibles une fois la base de données mise à jour.</div>';
      if ($('maintenance-table')) $('maintenance-table').innerHTML = '<tr><td colspan="7" style="text-align:center;color:var(--muted)">Données indisponibles. Migration en cours...</td></tr>';
      return;
    }
    
    console.log('[Maintenance] Data loaded successfully', { omsCount: oms?.length || 0, statsCount: statsValid ? 1 : 0 });

    $('maintenance-kpis').innerHTML=`
      <div class="kpi-card"><div class="kpi-lbl">Total OMs</div><div class="kpi-val">${statsValid.total}</div></div>
      <div class="kpi-card"><div class="kpi-lbl">En Cours</div><div class="kpi-val" style="color:var(--accent)">${statsValid.en_cours}</div></div>
      <div class="kpi-card"><div class="kpi-lbl">Planifiés</div><div class="kpi-val">${statsValid.planifies}</div></div>
      <div class="kpi-card"><div class="kpi-lbl">Urgences</div><div class="kpi-val" style="color:var(--red)">${statsValid.urgences}</div></div>
      <div class="kpi-card"><div class="kpi-lbl">Coût Total (TND)</div><div class="kpi-val">${Number(statsValid.cout_total || 0).toFixed(3)}</div></div>
    `;

    // Populate form dropdowns
    await populateMaintenanceForm();

    const pMap={BASSE:'b-low',NORMAL:'b-normal',HAUTE:'b-high',URGENT:'b-urgent'};
    const sMap={PLANIFIE:'b-draft',EN_COURS:'b-inprogress',TERMINE:'b-completed',ANNULE:'b-cancelled'};
    const tMap={PREVENTIVE:'🛡️',CORRECTIVE:'🔨',URGENCE:'🚨'};
    
    if (!oms || !Array.isArray(oms)) {
      $('maintenance-table').innerHTML = '<tr><td colspan="9" style="text-align:center;color:var(--muted);padding:2rem">Données indisponibles - Migration en cours...</td></tr>';
      return;
    }
    
    $('maintenance-table').innerHTML=`
      <table><thead><tr><th>N°</th><th>Type</th><th>Titre</th><th>Machine</th><th>Technicien</th><th>Date</th><th>Priorité</th><th>Statut</th><th>Actions</th></tr></thead>
      <tbody>${oms.map(o=>`<tr>
        <td style="font-family:'IBM Plex Mono',monospace;font-size:10px">${o.om_numero || '?'}</td>
        <td>${tMap[o.type_maintenance]||''} <span style="font-size:10px">${o.type_maintenance || '—'}</span></td>
        <td>${o.titre || '—'}</td>
        <td style="font-size:11px">${o.machine_nom||'—'}</td>
        <td style="font-size:11px">${o.technicien_prenom?o.technicien_prenom+' '+(o.technicien_nom||''):'—'}</td>
        <td style="font-family:'IBM Plex Mono',monospace;font-size:10px">${o.date_planifiee||'—'}</td>
        <td><span class="badge ${pMap[o.priorite]||'b-normal'}">${o.priorite || 'N/A'}</span></td>
        <td><span class="badge ${sMap[o.statut]||'b-draft'}">${(o.statut || 'INCONNU').replace(/_/g,' ')}</span></td>
        <td style="display:flex;gap:4px;align-items:center">
      <select class="fbtn" onchange="updateOMStatus(${o.id},this.value)">
        <option value="">Changer statut</option>
        <option value="PLANIFIE">Planifié</option>
        <option value="EN_COURS">En Cours</option>
        <option value="TERMINE">Terminé</option>
      </select>
      ${o.statut !== 'TERMINE' && o.statut !== 'ANNULE'
        ? `<button class="fbtn" style="color:var(--accent)"
             onclick="cancelMaintenance(${o.id},'${o.om_numero}','${(o.titre||'').replace(/'/g,"\\'")}','${o.statut}')"
             title="Annuler">✕</button>`
        : ''}
    </td>
      </tr>`).join('')}</tbody></table>
    `;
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
  const r=await api('/api/maintenance','POST',data);
  if(r){closeModal('modal-maintenance');loadMaintenance();}
}

async function updateOMStatus(id,statut){
  if(!statut)return;
  await api(`/api/maintenance/${id}`,'PUT',{statut});
  loadMaintenance();
}

async function openMaintenanceModal() {
  // Populate dropdowns before opening modal
  await populateMaintenanceForm();
  // Clear form fields
  $('om-titre').value = '';
  $('om-machine').value = '';
  $('om-type').value = 'CORRECTIVE';
  $('om-priorite').value = 'NORMAL';
  $('om-tech').value = '';
  $('om-date').value = '';
  $('om-duree').value = '60';
  $('om-desc').value = '';
  // Open modal
  openModal('modal-maintenance');
}