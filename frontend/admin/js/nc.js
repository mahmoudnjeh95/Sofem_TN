// ── nc.js v6 ─────────────────────────────────────────────
let _ncOFs = [];  // Store OFs for autocomplete
let _ncOps = [];  // Store operators for dropdown

function _slaBadge(n) {
  if (!n) return '';
  const age = Number(n.sla_age_days || 0);
  const target = Number(n.sla_target_days || 0);
  if (!target) return '';
  const overdue = Boolean(n.sla_overdue);
  const color = overdue ? 'var(--red)' : 'var(--accent)';
  const bg = overdue ? 'rgba(212,43,43,0.12)' : 'rgba(18,68,132,0.12)';
  const text = overdue ? `SLA dépassé (${age}j / ${target}j)` : `SLA ${age}j / ${target}j`;
  return `<div style="margin-top:2px;font-size:9px;padding:2px 6px;border-radius:10px;background:${bg};color:${color};display:inline-block">${text}</div>`;
}

async function viewNCTimeline(nid, ncNumero) {
  try {
    const rows = await api(`/api/qualite/nc/${nid}/timeline`) || [];
    if (!rows.length) {
      toast(`Aucun événement timeline pour ${ncNumero}`);
      return;
    }
    const lines = rows.slice(0, 15).map(r => {
      const when = (r.timestamp_utc || '').replace('T', ' ').slice(0, 19);
      const who = r.user_nom || 'Système';
      const what = r.changes_summary || r.action_type || 'Mise à jour';
      const why = r.reason ? ` | Raison: ${r.reason}` : '';
      return `${when} | ${who} | ${what}${why}`;
    }).join('\n');
    alert(`Timeline ${ncNumero}\n\n${lines}`);
  } catch (e) {
    toast('Erreur timeline NC: ' + e.message, 'err');
  }
}

async function loadNC() {
  try {
    const [ncsRaw, ofsRaw, opsRaw] = await Promise.all([
      api('/api/qualite/nc'),
      api('/api/of?limit=500'),
      api('/api/operateurs')
    ]);

    const ncs = Array.isArray(ncsRaw) ? ncsRaw : [];
    const ofs = Array.isArray(ofsRaw) ? ofsRaw : [];
    const ops = Array.isArray(opsRaw) ? opsRaw : [];

    // Store for form population
    _ncOFs = ofs;
    _ncOps = ops;

    // KPIs
    const open = ncs.filter(n => n.statut === 'OUVERTE').length;
    const inpr = (ncs||[]).filter(n => n.statut === 'EN_COURS').length;
    const crit = (ncs||[]).filter(n => n.gravite === 'CRITIQUE').length;
    const clos = (ncs||[]).filter(n => n.statut === 'CLOTUREE').length;

    if ($('nc-kpis')) $('nc-kpis').innerHTML = `
      <div class="kpi"><div class="kpi-lbl">Ouvertes</div><div class="kpi-val r">${open}</div></div>
      <div class="kpi"><div class="kpi-lbl">En Cours</div><div class="kpi-val o">${inpr}</div></div>
      <div class="kpi"><div class="kpi-lbl">Critiques</div><div class="kpi-val r">${crit}</div></div>
      <div class="kpi"><div class="kpi-lbl">Clôturées</div><div class="kpi-val g">${clos}</div></div>`;

    // Table
    const gMap = { MINEURE:'b-normal', MAJEURE:'b-inprogress', CRITIQUE:'b-urgent' };
    const gIcon = { MINEURE:'🟡', MAJEURE:'🟠', CRITIQUE:'🔴' };
    const sMap = { OUVERTE:'b-urgent', EN_COURS:'b-inprogress', CLOTUREE:'b-completed' };

    if ($('nc-table')) $('nc-table').innerHTML = (ncs||[]).length === 0 ? empty(8, 'Aucune non-conformité') :
      `<table><thead><tr>
        <th>N° NC</th><th>OF</th><th>Type Défaut</th><th>Gravité</th>
        <th>Action Corrective</th><th>Responsable</th><th>Statut</th><th>Actions</th>
      </tr></thead><tbody>
      ${ncs.map(n => `<tr>
        <td><span class="of-num" style="font-size:9px">${n.nc_numero}</span></td>
        <td><span class="of-num" style="font-size:9px;color:var(--muted)">${n.of_numero||'—'}</span></td>
        <td><strong style="font-size:11px">${n.type_defaut}</strong>
          ${n.description?`<div style="font-size:10px;color:var(--muted);margin-top:1px">${n.description.slice(0,60)}${n.description.length>60?'...':''}</div>`:''}
        </td>
        <td><span class="badge ${gMap[n.gravite]||'b-normal'}">${gIcon[n.gravite]||''} ${n.gravite}</span></td>
        <td style="font-size:11px;max-width:150px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${n.action_corrective||'—'}</td>
        <td style="font-size:11px">${n.responsable_prenom?n.responsable_prenom+' '+n.responsable_nom:'—'}</td>
        <td><span class="badge ${sMap[n.statut]||'b-draft'}">${n.statut.replace('_',' ')}</span>${_slaBadge(n)}</td>
        <td style="display:flex;gap:3px">
          <select class="fbtn" onchange="updateNCStatus(${n.id},this.value);this.value=''"
            style="font-size:9px;padding:2px 4px;background:var(--bg3);border:1px solid var(--border);border-radius:4px;color:var(--text)">
            <option value="">▾</option>
            <option value="OUVERTE">Ouverte</option>
            <option value="EN_COURS">En Cours</option>
            <option value="CLOTUREE">✓ Clôturée</option>
          </select>
          <button class="fbtn" style="font-size:9px" onclick="viewNCTimeline(${n.id},'${n.nc_numero}')">Timeline</button>
        </td>
      </tr>`).join('')}
      </tbody></table>`;

  } catch(e) {
    if ($('nc-table')) $('nc-table').innerHTML = empty(8, 'Erreur chargement NC');
    toast('Erreur NC: ' + e.message, 'err');
  }
}

// Handle OF autocomplete
function filterOFSuggestions(val) {
  const container = $('nc-of-suggestions');
  if (!container) return;
  
  val = val.toLowerCase().trim();
  if (!val) {
    container.style.display = 'none';
    return;
  }
  
  const filtered = (_ncOFs || [])
    .filter(o => 
      o.numero.toLowerCase().includes(val) || 
      (o.produit_nom && o.produit_nom.toLowerCase().includes(val)) ||
      (o.client_nom && o.client_nom.toLowerCase().includes(val))
    )
    .slice(0, 8);  // Show max 8 suggestions
  
  if (!filtered.length) {
    container.style.display = 'none';
    return;
  }
  
  container.innerHTML = filtered.map(o => 
    `<div class="nc-suggestion" onclick="selectOF(${o.id},'${o.numero}','${(o.produit_nom||'').replace(/'/g,"\\'")}')" style="padding:8px;border-bottom:1px solid var(--border);cursor:pointer;hover:background:var(--bg3)">
      <div style="font-weight:600;font-size:12px">${o.numero} · ${o.produit_nom}</div>
      <div style="font-size:10px;color:var(--muted)">${o.client_nom || '—'}</div>
    </div>`
  ).join('');
  
  container.style.display = 'block';
}

function selectOF(id, numero, produit) {
  $('nc-of').value = id;
  $('nc-of-search').value = `${numero} · ${produit}`;
  $('nc-of-suggestions').style.display = 'none';
}

function openNCModal() {
  populateNCForm();
  openModal('modal-nc');
}

// Populate NC form dropdowns when modal opens
async function populateNCForm() {
  // If data not yet loaded, fetch it
  if (!_ncOFs.length || !_ncOps.length) {
    try {
      const [ofs, ops] = await Promise.all([
        api('/api/of?limit=500'),
        api('/api/operateurs')
      ]);
      _ncOFs = ofs || [];
      _ncOps = ops || [];
    } catch(e) {
      console.error('Error populating NC form:', e);
      return;
    }
  }
  
  // Clear form fields
  if ($('nc-defaut')) $('nc-defaut').value = '';
  if ($('nc-gravite')) $('nc-gravite').value = 'MINEURE';
  if ($('nc-of-search')) $('nc-of-search').value = '';
  if ($('nc-of')) $('nc-of').value = '';
  if ($('nc-desc')) $('nc-desc').value = '';
  if ($('nc-action')) $('nc-action').value = '';

  // Populate hidden OF select so selecting from autocomplete stores a valid value.
  if ($('nc-of')) {
    $('nc-of').innerHTML = '<option value="">— Aucun —</option>' +
      (_ncOFs || []).map(o => `<option value="${o.id}">${o.numero} · ${o.produit_nom || ''}</option>`).join('');
    $('nc-of').value = '';
  }
  
  // Populate Responsable dropdown
  if ($('nc-resp')) {
    if ((_ncOps||[]).length > 0) {
      $('nc-resp').innerHTML = '<option value="">— Aucun —</option>' +
        (_ncOps||[]).map(o => `<option value="${o.id}">${o.prenom} ${o.nom}${o.specialite?' ('+o.specialite+')':''}</option>`).join('');
    } else {
      // Fallback: if no operators returned, try to prefill with current user
      const me = getUserInfo();
      if (me && me.id) {
        $('nc-resp').innerHTML = `<option value="">— Aucun —</option><option value="${me.id}">${me.prenom||''} ${me.nom||me.username||''} (Vous)</option>`;
      } else {
        // Show a disabled helpful message when no responsable available
        $('nc-resp').innerHTML = '<option value="">— Aucun —</option><option value="" disabled>Aucun responsable disponible</option>';
      }
    }
  }
  
  // Setup OF field autocomplete
  const ofInput = $('nc-of-search');
  if (ofInput) {
    ofInput.focus();
  }
  
  // Hide suggestions on modal open
  const suggestions = $('nc-of-suggestions');
  if (suggestions) {
    suggestions.style.display = 'none';
  }
}

// Handle OF autocomplete
function filterOFSuggestions(val) {
  const container = $('nc-of-suggestions');
  if (!container) return;
  
  val = val.toLowerCase().trim();
  if (!val) {
    container.style.display = 'none';
    return;
  }
  
  const filtered = (_ncOFs || [])
    .filter(o => 
      o.numero.toLowerCase().includes(val) || 
      (o.produit_nom && o.produit_nom.toLowerCase().includes(val)) ||
      (o.client_nom && o.client_nom.toLowerCase().includes(val))
    )
    .slice(0, 8);  // Show max 8 suggestions
  
  if (!filtered.length) {
    container.style.display = 'none';
    return;
  }
  
  container.innerHTML = filtered.map(o => 
    `<div class="nc-suggestion" onclick="selectOF(${o.id},'${o.numero}','${(o.produit_nom||'').replace(/'/g,"\\'")}')" style="padding:8px;border-bottom:1px solid var(--border);cursor:pointer;hover:background:var(--bg3)">
      <div style="font-weight:600;font-size:12px">${o.numero} · ${o.produit_nom}</div>
      <div style="font-size:10px;color:var(--muted)">${o.client_nom || '—'}</div>
    </div>`
  ).join('');
  
  container.style.display = 'block';
}

function selectOF(id, numero, produit) {
  const select = $('nc-of');
  const input = $('nc-of-search');
  const suggestions = $('nc-of-suggestions');

  if (select) {
    select.value = String(id || '');
  }
  if (input) {
    input.value = `${numero} · ${produit || ''}`;
  }
  if (suggestions) {
    suggestions.style.display = 'none';
  }
}

function openNCModal() {
  populateNCForm();
  openModal('modal-nc');
}

async function saveNC() {
  if (!$('nc-defaut')?.value?.trim()) { toast('Type de défaut obligatoire', 'err'); return; }
  const fromCQ = window.__ncFromCQ || null;

  const payload = {
    cq_id:             fromCQ?.cqId || null,
    of_id:             $('nc-of')?.value      ? parseInt($('nc-of').value)   : null,
    type_defaut:       $('nc-defaut').value.trim(),
    description:       $('nc-desc')?.value    || null,
    gravite:           $('nc-gravite')?.value || 'MINEURE',
    action_corrective: $('nc-action')?.value  || null,
    responsable_id:    $('nc-resp')?.value     ? parseInt($('nc-resp').value) : null,
    confirm_duplicate: false,
  };

  try {
    await api('/api/qualite/nc', 'POST', payload);
    toast('NC créée ✓');
    closeModal('modal-nc');
    window.__ncFromCQ = null;
    loadNC();
  } catch(e) {
    const msg = String(e.message || '');
    if (msg.includes('409') || msg.toLowerCase().includes('déjà ouverte')) {
      const confirmed = confirm('Une NC existe déjà pour ce CQ. Voulez-vous créer une NC supplémentaire ?');
      if (confirmed) {
        payload.confirm_duplicate = true;
        await api('/api/qualite/nc', 'POST', payload);
        toast('NC dupliquée créée ✓');
        closeModal('modal-nc');
        window.__ncFromCQ = null;
        loadNC();
        return;
      }
      toast('Création NC annulée');
      return;
    }
    toast(e.message, 'err');
  }
}

async function updateNCStatus(id, statut) {
  if (!statut) return;
  const data = { statut };
  if (statut === 'CLOTUREE') {
    const rootCause = confirm('Clôture NC: cause racine identifiée ?');
    if (!rootCause) { toast('Checklist incomplète', 'err'); return; }
    const correctiveDone = confirm('Action corrective implémentée ?');
    if (!correctiveDone) { toast('Checklist incomplète', 'err'); return; }
    const effective = confirm('Efficacité vérifiée ?');
    if (!effective) { toast('Checklist incomplète', 'err'); return; }
    const closureReason = prompt('Motif de clôture (obligatoire) :', 'Action corrective appliquée et vérifiée');
    if (!closureReason || closureReason.trim().length < 5) {
      toast('Motif de clôture obligatoire (min 5 caractères)', 'err');
      return;
    }
    data.date_cloture = new Date().toISOString().split('T')[0];
    data.closure_reason = closureReason.trim();
    data.closure_checklist = {
      root_cause_identified: true,
      corrective_action_implemented: true,
      effectiveness_verified: true,
    };
  }
  try {
    await api(`/api/qualite/nc/${id}`, 'PUT', data);
    toast(`NC → ${statut.replace('_',' ')} ✓`); loadNC();
  } catch(e) { toast(e.message, 'err'); }
}