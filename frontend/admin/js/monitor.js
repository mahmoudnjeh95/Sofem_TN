// ── monitor.js v7 - Enhanced with Status Timeline ────────────────────────────────────────
let _monitorOfs   = [];
let _monitorTimer = null;
let _timelineView = 'day'; // day, week, month
let _monitorPreferenceLoaded = false;

function getMonitorViewPrefKey() {
  const me = (typeof getUserInfo === 'function' && getUserInfo()) || {};
  const uid = me.id || me.username || 'anonymous';
  return `monitor.timeline.default.${uid}`;
}

function loadMonitorViewPreference() {
  try {
    const saved = localStorage.getItem(getMonitorViewPrefKey());
    if (saved && ['day', 'week', 'month'].includes(saved)) {
      _timelineView = saved;
    }
  } catch (_) {}
}

function saveMonitorViewPreference(view) {
  try {
    localStorage.setItem(getMonitorViewPrefKey(), view);
  } catch (_) {}
}

function getOperationDurationMinutes(op) {
  if (!op) return null;
  if (typeof op.duree_reelle === 'number' && op.duree_reelle > 0) return op.duree_reelle;
  if (op.debut && op.fin) {
    const minutes = Math.round((new Date(op.fin) - new Date(op.debut)) / 60000);
    return minutes > 0 ? minutes : null;
  }
  return null;
}

function computeBottleneckAndRisk() {
  const completedOpsByName = {};
  const inProgressCounts = {};
  const risky = [];

  _monitorOfs.forEach(of => {
    const ops = of.operations || [];
    ops.forEach(op => {
      const name = op.operation_nom || 'Opération';
      if (op.statut === 'COMPLETED') {
        const mins = getOperationDurationMinutes(op);
        if (mins) {
          if (!completedOpsByName[name]) completedOpsByName[name] = [];
          completedOpsByName[name].push(mins);
        }
      }
      if (op.statut === 'IN_PROGRESS') {
        inProgressCounts[name] = (inProgressCounts[name] || 0) + 1;
      }
    });
  });

  let bottleneckName = null;
  let bottleneckCount = 0;
  Object.entries(inProgressCounts).forEach(([name, count]) => {
    if (count > bottleneckCount) {
      bottleneckName = name;
      bottleneckCount = count;
    }
  });

  _monitorOfs
    .filter(of => of.statut === 'IN_PROGRESS')
    .forEach(of => {
      const ops = of.operations || [];
      if (!ops.length) return;

      let expectedTotal = 0;
      let elapsedTotal = 0;

      ops.forEach(op => {
        const opName = op.operation_nom || 'Opération';
        const historical = completedOpsByName[opName] || [];
        const avg = historical.length
          ? Math.round(historical.reduce((a, b) => a + b, 0) / historical.length)
          : 60;
        expectedTotal += avg;

        const actual = getOperationDurationMinutes(op);
        if (actual) {
          elapsedTotal += actual;
        } else if (op.statut === 'IN_PROGRESS' && op.debut) {
          elapsedTotal += Math.max(0, Math.round((Date.now() - new Date(op.debut).getTime()) / 60000));
        }
      });

      if (expectedTotal <= 0) return;
      const ratio = elapsedTotal / expectedTotal;
      const due = of.date_echeance ? new Date(of.date_echeance) : null;
      const overdue = due ? (Date.now() > due.getTime()) : false;

      if (ratio >= 1.1 || overdue) {
        risky.push({
          ofId: of.id,
          numero: of.numero,
          produit: of.produit_nom,
          ratio,
          overdue,
          expectedTotal,
          elapsedTotal
        });
      }
    });

  risky.sort((a, b) => b.ratio - a.ratio);

  return {
    bottleneckName,
    bottleneckCount,
    risky: risky.slice(0, 5)
  };
}

function renderMonitorInsights() {
  const insights = computeBottleneckAndRisk();
  const bottleneck = insights.bottleneckName
    ? `<div style="padding:.8rem;border:1px solid rgba(212,43,43,0.25);border-radius:8px;background:rgba(212,43,43,0.08)">
         <div style="font-size:9px;color:var(--muted);text-transform:uppercase;letter-spacing:1px">Bottleneck</div>
         <div style="margin-top:.25rem;font-size:12px;color:var(--text)"><strong>${insights.bottleneckName}</strong> · ${insights.bottleneckCount} OF en cours</div>
       </div>`
    : `<div style="padding:.8rem;border:1px solid var(--border);border-radius:8px;background:var(--bg2)">
         <div style="font-size:9px;color:var(--muted);text-transform:uppercase;letter-spacing:1px">Bottleneck</div>
         <div style="margin-top:.25rem;font-size:12px;color:var(--muted)">Aucun goulot détecté</div>
       </div>`;

  const riskRows = insights.risky.length
    ? insights.risky.map(r => {
        const severityColor = r.overdue || r.ratio >= 1.4 ? 'var(--red)' : '#f59e0b';
        return `<div style="display:flex;justify-content:space-between;gap:.5rem;padding:.45rem 0;border-bottom:1px dashed var(--border)">
          <div style="font-size:11px;color:var(--text)"><strong>${escapeHtml(r.numero)}</strong> · ${escapeHtml(r.produit || '—')}</div>
          <div style="font-family:'IBM Plex Mono',monospace;font-size:10px;color:${severityColor}">${Math.round(r.ratio * 100)}%</div>
        </div>`;
      }).join('')
    : '<div style="font-size:11px;color:var(--muted)">Aucun risque de retard détecté.</div>';

  return `
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:1rem;margin-bottom:1rem">
      ${bottleneck}
      <div style="padding:.8rem;border:1px solid var(--border);border-radius:8px;background:var(--bg2)">
        <div style="font-size:9px;color:var(--muted);text-transform:uppercase;letter-spacing:1px">Risk Panel (retard prédit)</div>
        <div style="margin-top:.25rem">${riskRows}</div>
      </div>
    </div>
  `;
}

async function loadMonitor() {
  try {
    if (!_monitorPreferenceLoaded) {
      loadMonitorViewPreference();
      _monitorPreferenceLoaded = true;
    }

    const all = await api('/api/of?limit=500') || [];
    
    // Include both IN_PROGRESS and COMPLETED orders
    _monitorOfs = all.filter(o => o.statut === 'IN_PROGRESS' || o.statut === 'COMPLETED')
                      .sort((a, b) => {
                        // Sort by status: IN_PROGRESS first, then COMPLETED
                        if (a.statut === 'IN_PROGRESS' && b.statut !== 'IN_PROGRESS') return -1;
                        if (b.statut === 'IN_PROGRESS' && a.statut !== 'IN_PROGRESS') return 1;
                        return new Date(b.created_at) - new Date(a.created_at);
                      });

    const inProgress = _monitorOfs.filter(o => o.statut === 'IN_PROGRESS').length;
    const completed = _monitorOfs.filter(o => o.statut === 'COMPLETED').length;
    $('mon-stats').innerHTML = `${inProgress} <span style="color:var(--muted)">En cours</span> · ${completed} <span style="color:var(--green)">Terminées</span> (${_monitorOfs.length} total)`;
    
    renderStatusBar();
    renderMonitorTable();

    // Auto-refresh elapsed times every 30s
    if (_monitorTimer) clearInterval(_monitorTimer);
    _monitorTimer = setInterval(updateElapsedTimes, 30000);

  } catch(e) { toast('Erreur monitoring: ' + e.message, 'err'); }
}

function renderStatusBar() {
  const stats = {
    day: _monitorOfs.filter(o => isToday(o.created_at)).length,
    week: _monitorOfs.filter(o => isThisWeek(o.created_at)).length,
    month: _monitorOfs.filter(o => isThisMonth(o.created_at)).length,
    inCourse: _monitorOfs.filter(o => o.statut === 'IN_PROGRESS').length,
    completed: _monitorOfs.filter(o => o.statut === 'COMPLETED').length
  };

  const total = _monitorOfs.length;
  const completionRate = total > 0 ? Math.round((stats.completed / total) * 100) : 0;

  const statusBar = `
    <div style="display:grid;grid-template-columns:1fr 1fr 1fr 1fr;gap:1rem;margin-bottom:1.5rem">
      <!-- En Cours -->
      <div style="display:flex;flex-direction:column;gap:.5rem;padding:1rem;background:rgba(212,43,43,0.08);border:1px solid var(--red);border-radius:8px">
        <div style="font-size:9px;color:var(--muted);text-transform:uppercase;letter-spacing:1px">En Cours</div>
        <div style="display:flex;align-items:baseline;gap:.5rem">
          <span style="font-size:28px;font-weight:bold;color:var(--red)">${stats.inCourse}</span>
          <span style="font-size:12px;color:var(--muted)">${total > 0 ? Math.round(stats.inCourse/total*100) : 0}%</span>
        </div>
      </div>

      <!-- Day -->
      <div style="display:flex;flex-direction:column;gap:.5rem;padding:1rem;background:rgba(59,130,246,0.08);border:1px solid #3B82F6;border-radius:8px;cursor:pointer;opacity:${_timelineView==='day'?'1':'0.6'}" 
           onclick="switchTimelineView('day')">
        <div style="font-size:9px;color:var(--muted);text-transform:uppercase;letter-spacing:1px">Aujourd'hui</div>
        <div style="display:flex;align-items:baseline;gap:.5rem">
          <span style="font-size:28px;font-weight:bold;color:#3B82F6">${escapeHtml(stats.day)}</span>
          <span style="font-size:12px;color:var(--muted)">${total > 0 ? Math.round(stats.day/total*100) : 0}%</span>
        </div>
      </div>

      <!-- Week -->
      <div style="display:flex;flex-direction:column;gap:.5rem;padding:1rem;background:rgba(132,204,22,0.08);border:1px solid #84CC16;border-radius:8px;cursor:pointer;opacity:${_timelineView==='week'?'1':'0.6'}"
           onclick="switchTimelineView('week')">
        <div style="font-size:9px;color:var(--muted);text-transform:uppercase;letter-spacing:1px">Cette Semaine</div>
        <div style="display:flex;align-items:baseline;gap:.5rem">
          <span style="font-size:28px;font-weight:bold;color:#84CC16">${escapeHtml(stats.week)}</span>
          <span style="font-size:12px;color:var(--muted)">${total > 0 ? Math.round(stats.week/total*100) : 0}%</span>
        </div>
      </div>

      <!-- Month -->
      <div style="display:flex;flex-direction:column;gap:.5rem;padding:1rem;background:rgba(168,85,247,0.08);border:1px solid #A855F7;border-radius:8px;cursor:pointer;opacity:${_timelineView==='month'?'1':'0.6'}"
           onclick="switchTimelineView('month')">
        <div style="font-size:9px;color:var(--muted);text-transform:uppercase;letter-spacing:1px">Ce Mois</div>
        <div style="display:flex;align-items:baseline;gap:.5rem">
          <span style="font-size:28px;font-weight:bold;color:#A855F7">${escapeHtml(stats.month)}</span>
          <span style="font-size:12px;color:var(--muted)">${total > 0 ? Math.round(stats.month/total*100) : 0}%</span>
        </div>
      </div>
    </div>

    <!-- Global Progress Bar -->
    <div style="margin-bottom:1rem;padding:1rem;background:var(--bg2);border-radius:8px;border:1px solid var(--border)">
      <div style="display:flex;justify-content:space-between;margin-bottom:.5rem;font-size:11px">
        <span style="color:var(--muted)">Taux de Complétion Global</span>
        <span style="font-weight:bold;color:var(--accent)">${completionRate}%</span>
      </div>
      <div style="height:8px;background:var(--bg3);border-radius:4px;overflow:hidden">
        <div style="height:100%;width:${completionRate}%;background:linear-gradient(90deg,var(--red),var(--green));transition:width .3s"></div>
      </div>
    </div>

    ${renderMonitorInsights()}
  `;

  // Find or create status bar container
  let statusContainer = $('status-bar-monitor');
  if (!statusContainer) {
    const monitorPage = $('page-monitor');
    statusContainer = document.createElement('div');
    statusContainer.id = 'status-bar-monitor';
    // Insert after the mon-stats element
    const monStats = $('mon-stats');
    if (monStats && monStats.nextElementSibling) {
      monitorPage.insertBefore(statusContainer, monStats.nextElementSibling);
    } else {
      monitorPage.appendChild(statusContainer);
    }
  }
  statusContainer.innerHTML = statusBar;
}

function switchTimelineView(view) {
  _timelineView = view;
  saveMonitorViewPreference(view);
  renderStatusBar();
  renderMonitorTable();
}

// Time range helper functions
function isToday(dateStr) {
  const date = new Date(dateStr);
  const today = new Date();
  return date.getFullYear() === today.getFullYear() &&
         date.getMonth() === today.getMonth() &&
         date.getDate() === today.getDate();
}

function isThisWeek(dateStr) {
  const date = new Date(dateStr);
  const now = new Date();
  const start = new Date(now.setDate(now.getDate() - now.getDay()));
  start.setHours(0,0,0,0);
  return date >= start && date <= new Date();
}

function isThisMonth(dateStr) {
  const date = new Date(dateStr);
  const now = new Date();
  return date.getFullYear() === now.getFullYear() &&
         date.getMonth() === now.getMonth();
}

function renderMonitorTable() {
  // Filter based on selected timeline view
  let filteredOFs = _monitorOfs;
  
  if (_timelineView === 'day') {
    filteredOFs = _monitorOfs.filter(o => isToday(o.created_at));
  } else if (_timelineView === 'week') {
    filteredOFs = _monitorOfs.filter(o => isThisWeek(o.created_at));
  } else if (_timelineView === 'month') {
    filteredOFs = _monitorOfs.filter(o => isThisMonth(o.created_at));
  }
  
  if (filteredOFs.length === 0) {
    $('monitor-tb').innerHTML = empty(5, 'Aucun ordre');
    return;
  }

  $('monitor-tb').innerHTML = filteredOFs.map(of => {
    const ops     = of.operations || [];
    const done    = ops.filter(o => o.statut === 'COMPLETED').length;
    const total   = ops.length;
    const pct     = total > 0 ? Math.round(done / total * 100) : 0;
    const inprog  = ops.find(o => o.statut === 'IN_PROGRESS');
    const isCompleted = of.statut === 'COMPLETED';
    
    // Status badge
    const statusBadge = `
      <div style="display:inline-block;padding:4px 10px;border-radius:4px;font-size:9px;font-weight:bold;letter-spacing:0.5px;${
        isCompleted 
          ? 'background:rgba(34,197,94,0.2);color:var(--green);border:1px solid var(--green)' 
          : 'background:rgba(212,43,43,0.2);color:var(--red);border:1px solid var(--red)'
      };">
        ${isCompleted ? '✓ TERMINÉE' : '▶ EN COURS'}
      </div>
    `;

    // Progress bar
    const progressBar = `
      <div style="display:flex;align-items:center;gap:.5rem;margin-bottom:.4rem">
        <div style="flex:1;height:4px;background:var(--bg3);border-radius:2px;overflow:hidden">
          <div style="height:100%;width:${pct}%;background:${pct===100?'var(--green)':'var(--red)'};transition:width .3s"></div>
        </div>
        <span style="font-family:'IBM Plex Mono',monospace;font-size:9px;color:var(--muted);min-width:30px">${pct}%</span>
      </div>`;

    // Operations pipeline
    const pipeline = ops.length === 0
      ? '<span style="color:var(--muted);font-size:10px">— Aucune opération —</span>'
      : `<div style="display:flex;align-items:flex-start;gap:3px;flex-wrap:wrap">
          ${ops.map((op, i) => {
            const st   = op.statut || 'PENDING';
            const nxt  = isCompleted ? null : {PENDING:'IN_PROGRESS', IN_PROGRESS:'COMPLETED'}[st];
            const clr  = st==='COMPLETED'?'var(--green)':st==='IN_PROGRESS'?'var(--red)':'var(--border)';
            const bg   = st==='COMPLETED'?'rgba(34,197,94,0.1)':st==='IN_PROGRESS'?'rgba(212,43,43,0.12)':'var(--bg3)';
            const icon = st==='COMPLETED'?'✓':st==='IN_PROGRESS'?'▶':'○';
            const elapsed = st==='IN_PROGRESS' && op.debut ? getElapsed(op.debut) : '';
            const opLabel = op.operateurs_noms
              ? `<div style="font-size:7px;color:var(--muted);margin-top:1px;max-width:65px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escapeHtml(op.operateurs_noms)}</div>`
              : '';
            const timeLabel = elapsed
              ? `<div style="font-size:7px;color:var(--accent);font-family:'IBM Plex Mono',monospace" data-debut="${escapeHtml(op.debut)}" data-op-time="${op.id}">${elapsed}</div>`
              : '';

            return `<div style="display:flex;flex-direction:column;align-items:center;gap:1px">
              <div style="display:flex;align-items:center;gap:2px;padding:3px 7px;border-radius:5px;
                background:${bg};border:1px solid ${clr};font-size:10px;
                ${nxt && !isCompleted?'cursor:pointer':'opacity:' + (isCompleted ? '0.7' : '0.7')};white-space:nowrap;user-select:none"
                ${nxt && !isCompleted?`onclick="advOperation(${of.id},${op.id},'${escapeJs(st)}')" title="${st==='PENDING'?'▶ Démarrer':'✓ Terminer'}"`:''}>
                <span style="color:${clr}">${icon}</span>
                <span style="color:var(--text);margin-left:3px">${escapeHtml(op.operation_nom)}</span>
              </div>
              ${opLabel}${timeLabel}
            </div>
            ${i < ops.length-1 ? '<div style="color:var(--muted);font-size:10px;margin-top:6px">→</div>' : ''}`;
          }).join('')}
        </div>`;

    return `<tr style="opacity:${isCompleted ? '0.85' : '1'}">
      <td>
        <span class="of-num">${escapeHtml(of.numero)}</span>
        ${of.client_nom?`<div style="font-size:9px;color:var(--muted);margin-top:2px">${escapeHtml(of.client_nom)}</div>`:''}
        <div style="margin-top:6px">${statusBadge}</div>
      </td>
      <td>
        <div style="font-size:12px"><strong>${escapeHtml(of.produit_nom)}</strong></div>
        <div style="font-family:'IBM Plex Mono',monospace;font-size:9px;color:var(--muted)">${of.quantite} pcs</div>
      </td>
      <td>
        ${progressBar}
        ${pipeline}
      </td>
      <td>
        ${inprog && !isCompleted
          ? `<div style="font-size:10px;font-family:'IBM Plex Mono',monospace;color:var(--red)">▶ ${escapeHtml(inprog.operation_nom)}</div>
             ${inprog.debut?`<div style="font-size:9px;color:var(--muted);margin-top:2px" data-debut="${escapeHtml(inprog.debut)}" data-op-time="${inprog.id}">${getElapsed(inprog.debut)}</div>`:''}`
          : done === total && total > 0 && !isCompleted
            ? '<span style="color:var(--green);font-size:11px">✓ Toutes terminées</span>'
            : isCompleted
              ? `<span style="color:var(--green);font-size:11px">✓ Complétée</span><div style="font-size:8px;color:var(--muted);margin-top:4px">${of.fini_at ? new Date(of.fini_at).toLocaleString('fr-FR') : 'N/A'}</div>`
              : '<span style="color:var(--muted);font-size:10px">En attente</span>'
        }
      </td>
    </tr>`;
  }).join('');
}

// ── Elapsed time ──────────────────────────────────────────
function getElapsed(debut) {
  if (!debut) return '';
  try {
    const start = new Date(debut.replace(' ','T'));
    const mins  = Math.floor((Date.now() - start.getTime()) / 60000);
    if (mins < 0)  return '';
    if (mins < 60) return `${mins} min`;
    return `${Math.floor(mins/60)}h ${mins%60}min`;
  } catch { return ''; }
}

function updateElapsedTimes() {
  document.querySelectorAll('[data-debut][data-op-time]').forEach(el => {
    el.textContent = getElapsed(el.dataset.debut);
  });
}

// ── Advance operation ─────────────────────────────────────
async function advOperation(ofId, opId, cur) {
  const next = {PENDING:'IN_PROGRESS', IN_PROGRESS:'COMPLETED'}[cur];
  if (!next) return;
  try {
    await api(`/api/of/${ofId}/operations/${opId}`, 'PUT', { statut: next });
    const label = next === 'IN_PROGRESS' ? '▶ En Cours' : '✓ Terminée';
    toast(`${label} ✓`);
    loadMonitor();
  } catch(e) { toast(e.message, 'err'); }
}