// ── qualite.js v6 ────────────────────────────────────────
let _cqView = 'cards';

function setCQView(view) {
  _cqView = view;
  const btnCards   = $('cq-view-btn-cards');
  const btnCompact = $('cq-view-btn-compact');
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
  applyQualiteFilters();
}

function cqCompactRow(c) {
  const sMap = { CONFORME:'b-completed', NON_CONFORME:'b-urgent', EN_ATTENTE:'b-draft', EN_COURS:'b-inprogress' };
  const taux = c.quantite_controlée > 0 ? Math.round(c.quantite_conforme / c.quantite_controlée * 100) : 0;
  const tauxClr = taux >= 90 ? 'var(--green)' : taux >= 70 ? '#f59e0b' : 'var(--red)';
  return `<div style="display:flex;align-items:center;gap:.6rem;padding:.45rem .75rem;
    background:var(--bg2);border:1px solid var(--border);border-radius:6px;
    font-family:'IBM Plex Mono',monospace;font-size:11px;flex-wrap:wrap">
    <span class="cq-num" style="min-width:100px;font-size:11px;cursor:pointer"
      onclick="viewCQHistory(${c.id},'${escapeJs(c.cq_numero)}')">${escapeHtml(c.cq_numero)}</span>
    <span style="min-width:90px;color:var(--muted)">OF: ${escapeHtml(c.of_numero||'—')}</span>
    <span style="flex:1;min-width:120px;font-weight:600;color:var(--text)">${escapeHtml(c.produit_nom||'—')}</span>
    <span style="min-width:60px;color:var(--muted);font-size:10px">${escapeHtml((c.date_controle||'').slice(0,10)||'—')}</span>
    <span style="min-width:55px;text-align:center">
      <span style="font-size:10px;color:var(--muted)">Ctrl </span><strong>${c.quantite_controlée||0}</strong>
    </span>
    <span style="min-width:55px;text-align:center;color:var(--green)">
      <span style="font-size:10px">OK </span><strong>${c.quantite_conforme||0}</strong>
    </span>
    <span style="min-width:55px;text-align:center;color:var(--red)">
      <span style="font-size:10px">Rebut </span><strong>${c.quantite_rebut||0}</strong>
    </span>
    <span style="min-width:40px;text-align:center;color:${tauxClr};font-weight:700">${taux}%</span>
    <span class="badge ${sMap[c.statut]||'b-draft'}" style="font-size:8px">${(c.statut||'').replace('_',' ')}</span>
    <div style="margin-left:auto;display:flex;gap:3px;align-items:center">
      <select class="fbtn" style="padding:2px 5px;font-size:9px"
        onchange="updateCQStatus(${c.id},this.value);this.value=''">
        <option value="">▾</option>
        <option value="CONFORME">✓ Conforme</option>
        <option value="NON_CONFORME">✗ Non Conforme</option>
        <option value="EN_ATTENTE">⏳ En Attente</option>
      </select>
      ${c.statut === 'NON_CONFORME'
        ? `<button class="fbtn" style="padding:2px 6px;font-size:9px;color:var(--red)"
             onclick="createNCFromCQ(${c.id},'${escapeJs(c.of_numero||'')}','${escapeJs(c.cq_numero)}')">+NC</button>` : ''}
    </div>
  </div>`;
}

function applyQualiteFilters() {
  const search = ($('cq-f-search')?.value || '').trim();
  const statut = $('cq-f-statut')?.value || '';
  const type   = $('cq-f-type')?.value   || '';
  const params = new URLSearchParams();
  if (search) params.set('search', search);
  if (statut) params.set('statut', statut);
  if (type)   params.set('type_produit', type);
  loadQualite(params.toString());
}

function clearQualiteFilters() {
  if ($('cq-f-search')) $('cq-f-search').value = '';
  if ($('cq-f-statut')) $('cq-f-statut').value = '';
  if ($('cq-f-type'))   $('cq-f-type').value   = '';
  loadQualite();
}

async function loadQualite(queryString = '') {
  try {
    const [cqs, ofs, ops] = await Promise.all([
      api('/api/qualite/controles'),
      api('/api/of?limit=200'),
      api('/api/operateurs')
    ]);

    // Apply filters from queryString
    let filtered = Array.isArray(cqs) ? [...cqs] : [];
    if (queryString) {
      const params = new URLSearchParams(queryString);
      const search = params.get('search') || '';
      const statut = params.get('statut') || '';
      const typeProdu = params.get('type_produit') || '';

      if (search) {
        const q = search.toLowerCase();
        filtered = filtered.filter(c =>
          (c.cq_numero && c.cq_numero.toLowerCase().includes(q)) ||
          (c.of_numero && c.of_numero.toLowerCase().includes(q)) ||
          (c.produit_nom && c.produit_nom.toLowerCase().includes(q))
        );
      }

      if (statut) {
        const sMap = {
          'EN_ATTENTE': ['EN_ATTENTE'],
          'ACCEPTE': ['CONFORME'],
          'REJETE': ['NON_CONFORME'],
          'CONDITIONNEL': ['EN_COURS']
        };
        const wanted = sMap[statut] || [statut];
        filtered = filtered.filter(c => wanted.includes(c.statut));
      }

      if (typeProdu) {
        filtered = filtered.filter(c => 
          (c.produit_nom || '').toLowerCase().includes(typeProdu.toLowerCase())
        );
      }
    }

    // KPIs
    const total   = filtered.length;
    const conf    = filtered.filter(c => c.statut === 'CONFORME').length;
    const nonConf = filtered.filter(c => c.statut === 'NON_CONFORME').length;
    const taux    = total > 0 ? Math.round(conf / total * 100) : 0;

    $('qualite-kpis').innerHTML = `
      <div class="kpi"><div class="kpi-lbl">Total Contrôles</div><div class="kpi-val">${total}</div></div>
      <div class="kpi"><div class="kpi-lbl">Taux Conformité</div><div class="kpi-val g">${taux}%</div></div>
      <div class="kpi"><div class="kpi-lbl">Non Conformes</div><div class="kpi-val r">${nonConf}</div></div>
      <div class="kpi"><div class="kpi-lbl">En Attente</div><div class="kpi-val o">${total - conf - nonConf}</div></div>`;

    // Populate OF select — only IN_PROGRESS and COMPLETED
    const cqOf = $('cq-of');
    if (cqOf && ofs) {
      const active = (ofs||[]).filter(o => ['IN_PROGRESS','COMPLETED'].includes(o.statut));
      cqOf.innerHTML = '<option value="">— Aucun —</option>' +
        active.map(o => `<option value="${o.id}">${escapeHtml(o.numero)} · ${escapeHtml(o.produit_nom)}</option>`).join('');
    }
    // Populate operators
    const cqOp = $('cq-op');
    if (cqOp && ops) {
      cqOp.innerHTML = '<option value="">— Aucun —</option>' +
        (ops||[]).map(o => `<option value="${o.id}">${escapeHtml(o.prenom)} ${escapeHtml(o.nom)} (${escapeHtml(o.specialite||'')})</option>`).join('');
    }
    // Default date = today
    if ($('cq-date') && !$('cq-date').value) {
      $('cq-date').value = new Date().toISOString().split('T')[0];
    }

    // Render based on current view mode
    const sMap = { CONFORME:'b-completed', NON_CONFORME:'b-urgent', EN_ATTENTE:'b-draft', EN_COURS:'b-inprogress' };
    const cards = filtered;
    if (!cards || cards.length === 0) {
      $('qualite-table').innerHTML = empty(6);
    } else if (_cqView === 'compact') {
      $('qualite-table').innerHTML = `<div style="display:flex;flex-direction:column;gap:.4rem;padding:.5rem 0">
        ${cards.map(c => cqCompactRow(c)).join('')}
      </div>`;
    } else {
      $('qualite-table').innerHTML = `
        <div class="cq-cards">
          ${cards.map(c => {
            const taux = c.quantite_controlée > 0 ? Math.round(c.quantite_conforme / c.quantite_controlée * 100) : 0;
            return (`
              <div class="cq-card">
                <div class="cq-head">
                  <div>
                    <div class="cq-num" onclick="viewCQHistory(${c.id},'${escapeJs(c.cq_numero)}')">${escapeHtml(c.cq_numero)}</div>
                    <div class="cq-meta">OF: <span class="of-link" onclick="navigateToOF('${escapeJs(c.of_numero||'')}')">${escapeHtml(c.of_numero||'—')}</span> · ${escapeHtml(c.produit_nom||'—')}</div>
                  </div>
                  <div style="text-align:right">
                    <div class="badge ${sMap[c.statut]||'b-draft'}">${(c.statut||'').replace('_',' ')}</div>
                    <div style="margin-top:6px" class="badge-small" title="SLA">${escapeHtml(c.sla_age_days||0)}/${escapeHtml(c.sla_target_days||0)}j${escapeHtml(c.sla_overdue? ' ⚠':'')}</div>
                  </div>
                </div>
                <div class="cq-body">
                  <div class="cq-info">
                    <div style="font-size:12px;color:var(--muted)">Date: ${escapeHtml((c.date_controle||'').slice(0,10))} · Contrôleur: ${escapeHtml(c.operateur_nom||'—')}</div>
                    <div style="margin-top:8px">${c.type_controle || ''}</div>
                  </div>
                  <div class="cq-stats">
                    <div style="text-align:right">
                      <div style="font-size:11px">Contrôlé<br><strong>${c.quantite_controlée||0}</strong></div>
                    </div>
                    <div style="text-align:right">
                      <div style="font-size:11px;color:var(--green)">✓ Conforme<br><strong>${c.quantite_conforme||0}</strong></div>
                    </div>
                    <div style="text-align:right">
                      <div style="font-size:11px;color:var(--red)">✗ Rebut<br><strong>${c.quantite_rebut||0}</strong></div>
                    </div>
                  </div>
                </div>
                <div class="cq-actions">
                  <select class="fbtn" onchange="updateCQStatus(${c.id},this.value);this.value=''">
                    <option value="">▾</option>
                    <option value="CONFORME">✓ Conforme</option>
                    <option value="NON_CONFORME">✗ Non Conforme</option>
                    <option value="EN_ATTENTE">⏳ En Attente</option>
                  </select>
                  ${c.statut === 'NON_CONFORME' ? `<button class="fbtn" onclick="createNCFromCQ(${c.id},'${escapeJs(c.of_numero||'')}','${escapeJs(c.cq_numero)}')">+NC</button>` : ''}
                  <button class="fbtn" onclick="viewCQHistory(${c.id},'${escapeJs(c.cq_numero)}')">Voir historique</button>
                </div>
              </div>
            `);
          }).join('')}
        </div>`;
    }

  } catch(e) { toast('Erreur qualité: ' + e.message, 'err'); }
}

// ── LIVE RÉSULTAT ─────────────────────────────────────────
function updateCQResultat() {
  const total  = parseFloat($('cq-total')?.value) || 0;
  const ok     = parseFloat($('cq-ok')?.value)    || 0;
  const rebut  = parseFloat($('cq-rebut')?.value)  || 0;
  const badge  = $('cq-resultat-badge');
  if (!badge) return;

  if (total === 0) {
    badge.textContent = '— Saisir les quantités —';
    badge.style.color = 'var(--muted)';
    return;
  }
  const taux = Math.round(ok / total * 100);
  if (rebut > 0 || ok < total) {
    badge.innerHTML = `<span style="color:var(--red)">✗ NON CONFORME</span> &nbsp;·&nbsp; ${taux}% conforme &nbsp;·&nbsp; ${rebut} rebut(s)`;
  } else {
    badge.innerHTML = `<span style="color:var(--green)">✓ CONFORME</span> &nbsp;·&nbsp; 100% — Zéro rebut`;
  }
}

function onCQOFChange() {
  // Auto-fill quantite from OF if linked
}

// ── SAVE ──────────────────────────────────────────────────
async function saveControle() {
  if (!$('cq-date')?.value) { toast('Date obligatoire', 'err'); return; }
  const total = parseFloat($('cq-total')?.value) || 0;
  const ok    = parseFloat($('cq-ok')?.value)    || 0;
  const rebut = parseFloat($('cq-rebut')?.value)  || 0;
  const statut = rebut > 0 || ok < total ? 'NON_CONFORME'
               : total > 0              ? 'CONFORME'
               :                          'EN_ATTENTE';
  try {
    await api('/api/qualite/controles', 'POST', {
      of_id:              $('cq-of')?.value   ? parseInt($('cq-of').value) : null,
      type_controle:      $('cq-type')?.value || 'FINAL',
      operateur_id:       $('cq-op')?.value   ? parseInt($('cq-op').value) : null,
      date_controle:      $('cq-date').value,
      statut,
      quantite_controlee: total,
      quantite_conforme:  ok,
      quantite_rebut:     rebut,
      notes:              $('cq-notes')?.value || null
    });
    toast('Contrôle enregistré ✓');
    closeModal('modal-qualite');
    // Reset form
    ['cq-total','cq-ok','cq-rebut'].forEach(id => { if ($(id)) $(id).value = 0; });
    if ($('cq-notes')) $('cq-notes').value = '';
    if ($('cq-resultat-badge')) { $('cq-resultat-badge').textContent = '— Saisir les quantités —'; }
    loadQualite();
  } catch(e) { toast(e.message, 'err'); }
}

async function updateCQStatus(id, statut) {
  if (!statut) return;
  try {
    await api(`/api/qualite/controles/${id}`, 'PUT', { statut });
    toast(`Statut → ${(statut||'').replace('_',' ')} ✓`);
    loadQualite();
  } catch(e) { toast(e.message, 'err'); }
}

// Quick NC creation from non-conforme CQ
async function createNCFromCQ(cqId, ofNum, cqNum) {
  try {
    // Ensure NC form data is ready first (responsables, resets, etc.)
    await populateNCForm();
    window.__ncFromCQ = { cqId, cqNum };

    let linkedOF = null;
    if (ofNum) {
      const ofs = await api('/api/of?limit=500') || [];
      linkedOF = ofs.find(o => (o.numero || '').toLowerCase() === String(ofNum).toLowerCase()) || null;
    }

    if ($('nc-of')) $('nc-of').value = linkedOF ? String(linkedOF.id) : '';
    if ($('nc-of-search')) $('nc-of-search').value = linkedOF
      ? `${linkedOF.numero} · ${linkedOF.produit_nom || ''}`
      : (ofNum || '');
    if ($('nc-desc')) $('nc-desc').value = `Non-conformité détectée lors du contrôle ${cqNum}`;

    closeModal('modal-qualite');
    openModal('modal-nc');
    toast(linkedOF ? 'OF liée auto-sélectionnée ✓' : 'Formulaire NC pré-rempli ✓');
  } catch (err) {
    console.error('Failed to prefill NC from CQ:', err);
    closeModal('modal-qualite');
    openModal('modal-nc');
    toast('Formulaire NC ouvert (préremplissage partiel)', 'err');
  }
}

// ── CQ HISTORY VIEWER ─────────────────────────────────────
async function viewCQHistory(cqId, cqNum) {
  console.log('[viewCQHistory] called for cqId:', cqId, 'cqNum:', cqNum);
  try {
    const data = await api(`/api/qualite/cq/${cqId}`);
    console.log('[viewCQHistory] api response:', data);

    if (!data) {
      // Show modal with informative message when API returns nothing (401 or network)
      const container = document.getElementById('m-history-content');
      if (container) {
        container.innerHTML = `<div style="padding:20px;color:var(--muted)">Aucune donnée reçue du serveur. Vérifiez la connexion ou reconnectez-vous.</div>`;
        const sub = document.getElementById('m-history-sub'); if (sub) sub.textContent = '';
        openModal('m-history');
      } else {
        toast('Aucune donnée reçue du serveur', 'err');
      }
      return;
    }
    const parseLegacyRow = (value) => {
      if (typeof value !== 'string' || !value.startsWith('RealDictRow([')) return value;
      const inner = value.replace(/^RealDictRow\(\[/, '').replace(/\]\)$/, '');
      const result = {};
      const parts = inner.split(/\),\s*\(/);
      for (const part of parts) {
        const cleaned = part.replace(/^\(/, '').replace(/\)$/, '');
        const commaIndex = cleaned.indexOf(',');
        if (commaIndex === -1) continue;
        const key = cleaned.slice(0, commaIndex).trim().replace(/^'/, '').replace(/'$/, '');
        const raw = cleaned.slice(commaIndex + 1).trim();
        if (!key) continue;
        if (raw === 'None') { result[key] = null; continue; }
        const dec = raw.match(/^Decimal\('([^']+)'\)$/);
        if (dec) { result[key] = Number(dec[1]); continue; }
        const dt = raw.match(/^datetime\.datetime\((\d{4}),\s*(\d{1,2}),\s*(\d{1,2})(?:,\s*(\d{1,2}),\s*(\d{1,2})(?:,\s*(\d{1,2}))?)?\)$/);
        if (dt) {
          const [_, y, m, d, hh = '0', mm = '0', ss = '0'] = dt;
          const pad = n => String(n).padStart(2, '0');
          result[key] = `${y}-${pad(m)}-${pad(d)} ${pad(hh)}:${pad(mm)}:${pad(ss)}`;
          continue;
        }
        if ((raw.startsWith("'") && raw.endsWith("'")) || (raw.startsWith('"') && raw.endsWith('"'))) {
          result[key] = raw.slice(1, -1);
          continue;
        }
        const num = Number(raw);
        result[key] = Number.isNaN(num) ? raw : num;
      }
      return result;
    };

    const cq = parseLegacyRow((data.cq && typeof data.cq === 'object' && !Array.isArray(data.cq)) ? data.cq : data.cq) || {};
    const ncs = Array.isArray(data.ncs) ? data.ncs : [];
    const activities = Array.isArray(data.all_activities)
      ? data.all_activities
      : (Array.isArray(data.cq_activity) ? data.cq_activity : []);
    
    const sMap = { CONFORME:'b-completed', NON_CONFORME:'b-urgent', EN_ATTENTE:'b-draft', EN_COURS:'b-inprogress' };
    const ncMap = { OUVERTE:'o', EN_COURS:'y', CLOTUREE:'g' };
    
    // Build NC summary
    const ncSummary = ncs.length === 0 ? '<p style="color:var(--muted)">Aucune NC liée</p>' : `
      <div style="margin:12px 0">
        <strong style="font-size:11px;color:var(--muted)">NCs Liées (${ncs.length}):</strong>
        <table style="font-size:9px;margin-top:6px;width:100%">
          <thead><tr><th style="text-align:left">N° NC</th><th style="text-align:left">Défaut</th><th style="text-align:left">Sévérité</th><th style="text-align:left">Statut</th><th style="text-align:left">Âge SLA</th></tr></thead>
          <tbody>
            ${ncs.map(nc => `<tr style="border-bottom:1px solid var(--border)">
              <td style="padding:4px 0;cursor:pointer;color:var(--link)" onclick="viewNCTimeline(${nc.id},'${escapeJs(nc.nc_numero)}')"><strong>${escapeHtml(nc.nc_numero)}</strong></td>
              <td style="padding:4px 0">${escapeHtml(nc.type_defaut)}</td>
              <td style="padding:4px 0"><span class="badge b-${nc.gravite==='CRITIQUE'?'urgent':nc.gravite==='MAJEURE'?'inprogress':'draft'}">${nc.gravite}</span></td>
              <td style="padding:4px 0"><span class="badge b-${ncMap[nc.statut]||'draft'}">${nc.statut}</span></td>
              <td style="padding:4px 0;color:${nc.sla_overdue?'var(--red)':'var(--text)'}"><strong>${escapeHtml(nc.sla_age_days)}/${escapeHtml(nc.sla_target_days)}j</strong></td>
            </tr>`).join('')}
          </tbody>
        </table>
      </div>`;
    
    // Build activity timeline
    const timeline = activities.length === 0 ? '<p style="color:var(--muted)">Aucune activité</p>' : `
      <div style="margin:12px 0;max-height:300px;overflow-y:auto">
        <strong style="font-size:11px;color:var(--muted)">Historique Complet:</strong>
        ${activities.slice(0, 50).map((item, idx) => {
          const a = item[0];
          const type = item[1];
          const ts = (a.timestamp_utc || '').slice(0, 16);
          const icon = a.action_type === 'STATUS_CHANGED' ? '→' : a.action_type === 'CREATE' ? '✚' : '✎';
          return `<div style="font-size:9px;padding:6px;border-left:2px solid var(--border);margin:6px 0 6px 12px">
            <div style="color:var(--muted)">${icon} ${ts}</div>
            <div style="color:var(--text);font-weight:500">${escapeHtml(a.changes_summary || a.action_type)}</div>
            ${a.user_nom ? `<div style="color:var(--muted)">Par: ${escapeHtml(a.user_nom)}</div>` : ''}
            ${a.reason ? `<div style="color:var(--muted)">Motif: ${escapeHtml(a.reason)}</div>` : ''}
          </div>`;
        }).join('')}
      </div>`;
    
    const content = `
      <div style="padding:12px;background:var(--bg2);border-radius:8px">
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px;margin-bottom:16px">
          <div>
            <strong style="display:block;color:var(--muted);font-size:10px;text-transform:uppercase;margin-bottom:4px">Contrôle Qualité</strong>
            <div style="font-size:14px;font-weight:bold;margin-bottom:8px">${escapeHtml(cq.cq_numero || cqNum)}</div>
            <div style="font-size:11px;color:var(--muted)">
              <div>OF: ${escapeHtml(cq.of_numero || '—')}</div>
              <div>Produit: ${escapeHtml(cq.produit_nom || '—')}</div>
              <div>Date: ${escapeHtml((cq.date_controle || '').slice(0, 10))}</div>
              <div>Contrôleur: ${escapeHtml(cq.operateur_nom || '—')}</div>
              <div style="margin-top:6px"><span class="badge ${sMap[cq.statut]||'b-draft'}">${(cq.statut||'').replace('_',' ')}</span></div>
            </div>
          </div>
          <div>
            <strong style="display:block;color:var(--muted);font-size:10px;text-transform:uppercase;margin-bottom:4px">Résultats</strong>
            <div style="font-size:11px;color:var(--text)">
              <div>Contrôlé: ${cq.quantite_controlée || 0}</div>
              <div style="color:var(--green)">✓ Conforme: ${cq.quantite_conforme || 0}</div>
              <div style="color:var(--red)">✗ Rebut: ${cq.quantite_rebut || 0}</div>
              ${cq.quantite_controlée > 0 ? `<div style="margin-top:6px">Taux: ${Math.round((cq.quantite_conforme || 0) / (cq.quantite_controlée || 1) * 100)}%</div>` : ''}
            </div>
          </div>
        </div>
        
        ${ncSummary}
        ${timeline}
      </div>`;
    
    // store last history for export/copy
    window._lastCQHistory = { cq, ncs, activities };
    // update modal subtitle
    const sub = document.getElementById('m-history-sub');
    if (sub) sub.textContent = `${cq.of_numero || ''}`;

    // Render into in-app modal instead of blocking browser alert
    const container = document.getElementById('m-history-content');
    if (container) {
      container.innerHTML = content;
      openModal('m-history');
    } else {
      // Fallback to alert if modal container missing
      alert(content);
    }
  } catch (e) {
    toast('Erreur chargement CQ: ' + e.message, 'err');
  }
}

// ===== Export / Copy helpers for history modal =====
function exportHistoryText() {
  const d = window._lastCQHistory;
  if (!d) { toast('Aucune historique chargé', 'err'); return; }
  const { cq, ncs, activities } = d;
  let out = '';
  out += `CQ: ${cq.cq_numero || ''}\n`;
  out += `OF: ${cq.of_numero || ''} · Produit: ${cq.produit_nom || ''}\n`;
  out += `Date: ${(cq.date_controle||'').slice(0,10)} · Contrôleur: ${cq.operateur_nom||''}\n`;
  out += `Contrôlé: ${cq.quantite_controlée||0}  Conforme: ${cq.quantite_conforme||0}  Rebut: ${cq.quantite_rebut||0}\n\n`;

  out += `NCs Liées (${(ncs||[]).length}):\n`;
  (ncs||[]).forEach(nc => {
    out += `- ${nc.nc_numero} | ${nc.type_defaut||''} | ${nc.gravite||''} | ${nc.statut||''} | SLA: ${nc.sla_age_days||''}/${nc.sla_target_days||''}j\n`;
  });

  out += `\nHistorique (${(activities||[]).length}):\n`;
  (activities||[]).forEach(item => {
    const a = item[0];
    const ts = (a.timestamp_utc||'').slice(0,19).replace('T',' ');
    out += `${ts} · ${a.action_type || ''} · ${a.changes_summary || ''}`;
    if (a.user_nom) out += ` · Par: ${a.user_nom}`;
    if (a.reason) out += ` · Motif: ${a.reason}`;
    out += '\n';
  });

  // try clipboard
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(out).then(() => toast('Historique copié dans le presse-papiers ✓'))
      .catch(() => fallbackCopyText(out));
  } else {
    fallbackCopyText(out);
  }
}

function fallbackCopyText(text) {
  const ta = document.createElement('textarea');
  ta.value = text;
  document.body.appendChild(ta);
  ta.select();
  try { document.execCommand('copy'); toast('Historique copié dans le presse-papiers ✓'); } catch(e) { toast('Échec copie', 'err'); }
  ta.remove();
}

function exportHistoryCSV() {
  const d = window._lastCQHistory;
  if (!d) { toast('Aucune historique chargé', 'err'); return; }
  const { cq, ncs, activities } = d;
  const rows = [];
  // header
  rows.push(['Type','ID','Timestamp','User','Action','Details']);
  // CQ summary row
  rows.push(['CQ', cq.id || '', '', '', 'SUMMARY', `OF:${cq.of_numero||''} | Produit:${cq.produit_nom||''} | Date:${(cq.date_controle||'').slice(0,10)} | Ctrl:${cq.operateur_nom||''}`]);
  // NC rows
  (ncs||[]).forEach(nc => rows.push(['NC', nc.id || '', '', '', nc.statut || '', `${nc.nc_numero} | ${nc.type_defaut||''} | ${nc.gravite||''} | SLA:${nc.sla_age_days||''}/${nc.sla_target_days||''}j` ]));
  // Activities
  (activities||[]).forEach(it => {
    const a = it[0];
    const ts = (a.timestamp_utc||'').slice(0,19).replace('T',' ');
    rows.push(['ACTIVITY', a.id || '', ts, a.user_nom || '', a.action_type || '', (a.changes_summary||'') + (a.reason? ' | Motif: ' + a.reason : '')]);
  });

  // build CSV
  const esc = v => `"${String(v||'').replace(/"/g,'""')}"`;
  const csv = rows.map(r => r.map(esc).join(',')).join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  const name = `history-${(cq.cq_numero||cq.id||'export').toString().replace(/\s+/g,'_')}.csv`;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  toast('Export CSV généré ✓');
}