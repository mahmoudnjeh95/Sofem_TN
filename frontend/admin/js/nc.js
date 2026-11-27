// ── nc.js v6 ─────────────────────────────────────────────
let _ncOFs  = [];  // Store OFs for autocomplete
let _ncOps  = [];  // Store operators for dropdown
let _ncView = 'cards';

function setNCView(view) {
  _ncView = view;
  const btnCards   = $('nc-view-btn-cards');
  const btnCompact = $('nc-view-btn-compact');
  if (btnCards) {
    btnCards.style.background   = view === 'cards'   ? 'var(--red)' : 'var(--bg3)';
    btnCards.style.color        = view === 'cards'   ? '#fff'       : 'var(--muted)';
    btnCards.style.borderColor  = view === 'cards'   ? 'var(--red)' : 'var(--border)';
  }
  if (btnCompact) {
    btnCompact.style.background  = view === 'compact' ? 'var(--red)' : 'var(--bg3)';
    btnCompact.style.color       = view === 'compact' ? '#fff'       : 'var(--muted)';
    btnCompact.style.borderColor = view === 'compact' ? 'var(--red)' : 'var(--border)';
  }
  applyNCFilters();
}

function ncCompactRow(n) {
  const sMap  = { OUVERTE:'b-urgent', EN_COURS:'b-inprogress', CLOTUREE:'b-completed' };
  const gIcon = { MINEURE:'🟡', MAJEURE:'🟠', CRITIQUE:'🔴' };
  const desc  = escapeHtml((n.description||'').slice(0, 100) + ((n.description||'').length > 100 ? '…' : ''));
  return `<div style="display:flex;align-items:center;gap:.6rem;padding:.45rem .75rem;
    background:var(--bg2);border:1px solid var(--border);border-radius:6px;
    font-family:'IBM Plex Mono',monospace;font-size:11px;flex-wrap:wrap">
    <span class="cq-num" style="min-width:100px;font-size:11px;cursor:pointer"
      onclick="viewNCTimeline(${n.id},'${escapeJs(n.nc_numero)}')">${escapeHtml(n.nc_numero)}</span>
    <span style="min-width:90px;color:var(--muted)">OF: ${escapeHtml(n.of_numero||'—')}</span>
    <span style="min-width:100px;color:var(--text)">${escapeHtml(n.type_defaut||'—')}</span>
    <span style="min-width:80px">${gIcon[n.gravite]||''} ${n.gravite||'—'}</span>
    <span style="flex:1;min-width:140px;color:var(--muted);font-size:10px" title="${escapeHtml(n.description||'')}">${desc||'—'}</span>
    <span style="min-width:100px;color:var(--muted);font-size:10px">${n.responsable_prenom ? escapeHtml(n.responsable_prenom)+' '+escapeHtml(n.responsable_nom) : '—'}</span>
    <span class="badge ${sMap[n.statut]||'b-draft'}" style="font-size:8px">${(n.statut||'').replace('_',' ')}</span>
    <div style="margin-left:auto;display:flex;gap:3px;align-items:center">
      <select class="fbtn" style="padding:2px 5px;font-size:9px"
        onchange="updateNCStatus(${n.id},this.value);this.value=''">
        <option value="">▾</option>
        <option value="OUVERTE">Ouverte</option>
        <option value="EN_COURS">En Cours</option>
        <option value="CLOTUREE">✓ Clôturée</option>
      </select>
    </div>
  </div>`;
}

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
    const activities = Array.isArray(rows) ? rows : [];

    // Build NC header and timeline similar to CQ history modal
    const nc = await api(`/api/qualite/nc/${nid}`) || {};

    let timeline = '<p style="color:var(--muted)">Aucune activité</p>';
    if (activities.length > 0) {
      const parts = activities.slice(0,50).map(a => {
        const ts = (a.timestamp_utc || '').slice(0,16);
        const icon = a.action_type === 'STATUS_CHANGED' ? '→' : a.action_type === 'CREATE' ? '✚' : '✎';
        return `<div style="font-size:9px;padding:6px;border-left:2px solid var(--border);margin:6px 0 6px 12px">
            <div style="color:var(--muted)">${icon} ${ts}</div>
            <div style="color:var(--text);font-weight:500">${escapeHtml(a.changes_summary || a.action_type)}</div>
            ${a.user_nom ? `<div style="color:var(--muted)">Par: ${escapeHtml(a.user_nom)}</div>` : ''}
            ${a.reason ? `<div style="color:var(--muted)">Motif: ${escapeHtml(a.reason)}</div>` : ''}
          </div>`;
      });
      timeline = `<div style="margin:12px 0;max-height:360px;overflow-y:auto">
        <strong style="font-size:11px;color:var(--muted)">Historique NC:</strong>
        ${parts.join('')}
      </div>`;
    }

    const content = `\n      <div style="padding:12px;background:var(--bg2);border-radius:8px">\n        <div style="display:grid;grid-template-columns:1fr;gap:12px;margin-bottom:12px">\n          <div>\n            <strong style="display:block;color:var(--muted);font-size:10px;text-transform:uppercase;margin-bottom:4px">Non-Conformité</strong>\n            <div style="font-size:14px;font-weight:bold;margin-bottom:8px">${escapeHtml(nc.nc_numero || ncNumero)}</div>\n            <div style="font-size:11px;color:var(--muted)">\n              <div>OF: ${escapeHtml(nc.of_numero || '—')}</div>\n              <div>Type défaut: ${escapeHtml(nc.type_defaut || '—')}</div>\n              <div>Gravité: ${nc.gravite || '—'}</div>\n              <div>Responsable: ${escapeHtml(nc.responsable_nom || nc.responsable_prenom || '—')}</div>\n              <div style="margin-top:6px"><span class="badge ${nc.statut? (nc.statut==='CLOTUREE'?'b-completed':'b-draft') : 'b-draft'}">${nc.statut || '—'}</span></div>\n            </div>\n          </div>\n        </div>\n        ${timeline}\n      </div>`;

    // store last history for export/copy compatibility
    window._lastCQHistory = { nc, activities };
    const sub = document.getElementById('m-history-sub'); if (sub) sub.textContent = `${nc.of_numero || ''}`;
    const container = document.getElementById('m-history-content');
    if (container) {
      container.innerHTML = content;
      openModal('m-history');
    } else {
      alert(content);
    }
  } catch (e) {
    toast('Erreur timeline NC: ' + e.message, 'err');
  }
}

function applyNCFilters() {
  const search  = ($('nc-f-search')?.value  || '').trim();
  const gravite = $('nc-f-gravite')?.value || '';
  const statut  = $('nc-f-statut')?.value  || '';
  const params  = new URLSearchParams();
  if (search)  params.set('search',  search);
  if (gravite) params.set('gravite', gravite);
  if (statut)  params.set('statut',  statut);
  loadNC(params.toString());
}

function clearNCFilters() {
  if ($('nc-f-search'))  $('nc-f-search').value  = '';
  if ($('nc-f-gravite')) $('nc-f-gravite').value = '';
  if ($('nc-f-statut'))  $('nc-f-statut').value  = '';
  loadNC();
}

async function loadNC(queryString = '') {
  try {
    const [ncsRaw, ofsRaw, opsRaw] = await Promise.all([
      api('/api/qualite/nc'),
      api('/api/of?limit=500'),
      api('/api/operateurs')
    ]);

    const allNCs = Array.isArray(ncsRaw) ? ncsRaw : [];
    const ofs = Array.isArray(ofsRaw) ? ofsRaw : [];
    const ops = Array.isArray(opsRaw) ? opsRaw : [];

    // Store for form population
    _ncOFs = ofs;
    _ncOps = ops;

    // Apply filters from queryString
    let ncs = [...allNCs];
    if (queryString) {
      const params = new URLSearchParams(queryString);
      const search = params.get('search') || '';
      const gravite = params.get('gravite') || '';
      const statut = params.get('statut') || '';

      if (search) {
        const q = search.toLowerCase();
        ncs = ncs.filter(n =>
          (n.nc_numero && n.nc_numero.toLowerCase().includes(q)) ||
          (n.description && n.description.toLowerCase().includes(q)) ||
          (n.of_numero && n.of_numero.toLowerCase().includes(q))
        );
      }

      if (gravite) {
        ncs = ncs.filter(n => n.gravite === gravite);
      }

      if (statut) {
        ncs = ncs.filter(n => n.statut === statut);
      }
    }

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

    if ($('nc-table')) {
      if (!(ncs||[]).length) {
        $('nc-table').innerHTML = empty(6, 'Aucune non-conformité');
      } else if (_ncView === 'compact') {
        $('nc-table').innerHTML = `<div style="display:flex;flex-direction:column;gap:.4rem;padding:.5rem 0">
          ${ncs.map(n => ncCompactRow(n)).join('')}
        </div>`;
      } else {
        $('nc-table').innerHTML = `
          <div class="cq-cards">
            ${ncs.map(n => `
              <div class="cq-card">
                <div class="cq-head">
                  <div>
                    <div class="cq-num" style="cursor:default">${escapeHtml(n.nc_numero)}</div>
                    <div class="cq-meta">OF: <span class="of-link" onclick="navigateToOF('${escapeJs(n.of_numero||'')}')">${escapeHtml(n.of_numero||'—')}</span> · ${escapeHtml(n.type_defaut||'—')}</div>
                  </div>
                  <div style="text-align:right">
                    <div class="badge ${sMap[n.statut]||'b-draft'}">${(n.statut||'').replace('_',' ')}</div>
                    <div style="margin-top:6px" class="badge-small">${n.gravite||''}</div>
                  </div>
                </div>
                <div class="cq-body">
                  <div class="cq-info">
                    <div style="font-size:12px;color:var(--muted)">Responsable: ${n.responsable_prenom? (escapeHtml(n.responsable_prenom)+' '+escapeHtml(n.responsable_nom)) : '—'}</div>
                    <div style="margin-top:8px;color:var(--muted);font-size:11px">${n.description? escapeHtml(n.description.slice(0,120)) : ''}${escapeHtml(n.description && n.description.length>120 ? '...' : '')}</div>
                  </div>
                  <div class="cq-stats">
                    <div style="text-align:right">
                      <div style="font-size:11px">Action<br><strong>${escapeHtml(n.action_corrective||'—')}</strong></div>
                    </div>
                    <div style="text-align:right">
                      ${_slaBadge(n)}
                    </div>
                  </div>
                </div>
                <div class="cq-actions">
                  <select class="fbtn" onchange="updateNCStatus(${n.id},this.value);this.value=''">
                    <option value="">▾</option>
                    <option value="OUVERTE">Ouverte</option>
                    <option value="EN_COURS">En Cours</option>
                    <option value="CLOTUREE">✓ Clôturée</option>
                  </select>
                  <button class="fbtn" onclick="viewNCTimeline(${n.id},'${escapeJs(n.nc_numero)}')">Voir historique</button>
                </div>
              </div>
            `).join('')}
          </div>`;
      }
    }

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
    `<div class="nc-suggestion" onclick="selectOF(${o.id},'${escapeJs(o.numero)}','${escapeJs((o.produit_nom||''))}')" style="padding:8px;border-bottom:1px solid var(--border);cursor:pointer;hover:background:var(--bg3)">
      <div style="font-weight:600;font-size:12px">${escapeHtml(o.numero)} · ${escapeHtml(o.produit_nom)}</div>
      <div style="font-size:10px;color:var(--muted)">${escapeHtml(o.client_nom || '—')}</div>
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
      (_ncOFs || []).map(o => `<option value="${o.id}">${escapeHtml(o.numero)} · ${escapeHtml(o.produit_nom || '')}</option>`).join('');
    $('nc-of').value = '';
  }
  
  // Populate Responsable dropdown
  if ($('nc-resp')) {
    if ((_ncOps||[]).length > 0) {
      $('nc-resp').innerHTML = '<option value="">— Aucun —</option>' +
        (_ncOps||[]).map(o => `<option value="${o.id}">${escapeHtml(o.prenom)} ${escapeHtml(o.nom)}${o.specialite ? ' (' + escapeHtml(o.specialite) + ')' : ''}</option>`).join('');
    } else {
      // Fallback: if no operators returned, try to prefill with current user
      const me = getUserInfo();
      if (me && me.id) {
        $('nc-resp').innerHTML = `<option value="">— Aucun —</option><option value="${me.id}">${escapeHtml(me.prenom||'')} ${escapeHtml(me.nom||me.username||'')} (Vous)</option>`;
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
    `<div class="nc-suggestion" onclick="selectOF(${o.id},'${escapeJs(o.numero)}','${escapeJs((o.produit_nom||''))}')" style="padding:8px;border-bottom:1px solid var(--border);cursor:pointer;hover:background:var(--bg3)">
      <div style="font-weight:600;font-size:12px">${escapeHtml(o.numero)} · ${escapeHtml(o.produit_nom)}</div>
      <div style="font-size:10px;color:var(--muted)">${escapeHtml(o.client_nom || '—')}</div>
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