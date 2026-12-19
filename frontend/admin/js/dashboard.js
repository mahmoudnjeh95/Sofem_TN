//  ── dashboard.js v7 ──────────────────────────────────────
let _dashOfs = [];
let _dashStatusChart = null, _dashMonthlyChart = null;

// ── helpers ───────────────────────────────────────────────
function _cssVar(name) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

function _setKpiTrend(id, cur, prev, higherIsBetter) {
  const el = $(id);
  if (!el) return;
  cur = parseFloat(cur) || 0;
  prev = parseFloat(prev) || 0;
  if (prev === 0) { el.innerHTML = ''; return; }
  const diff = cur - prev;
  if (diff === 0) { el.innerHTML = '<span style="color:var(--muted)">—</span>'; return; }
  const pct = Math.abs(Math.round(diff / prev * 100));
  const up = diff > 0;
  const good = higherIsBetter ? up : !up;
  const color = good ? 'var(--green)' : 'var(--red)';
  el.innerHTML = `<span style="color:${color}">${up ? '▲' : '▼'} ${pct}%</span>`;
}

// ── KPI card customization ────────────────────────────────
const _KPI_CARDS = [
  { id: 'kpi-card-actifs',  label: 'Ordres Actifs' },
  { id: 'kpi-card-urgents', label: 'Urgents' },
  { id: 'kpi-card-taux',    label: 'Taux Complétion' },
  { id: 'kpi-card-stock',   label: 'Alertes Stock' },
  { id: 'kpi-card-retard',  label: 'En Retard' },
];

function _applyKpiVisibility() {
  const hidden = JSON.parse(localStorage.getItem('dash_kpi_hidden') || '[]');
  _KPI_CARDS.forEach(c => {
    const el = document.getElementById(c.id);
    if (el) el.style.display = hidden.includes(c.id) ? 'none' : '';
  });
}

function openDashCustomize() {
  const hidden = JSON.parse(localStorage.getItem('dash_kpi_hidden') || '[]');
  showFormModal('Personnaliser le tableau de bord', `<div>
    <p style="font-size:11px;color:var(--muted);margin:0 0 1rem">Choisissez les indicateurs à afficher :</p>
    <div style="display:flex;flex-direction:column;gap:.5rem;margin-bottom:1.25rem">
      ${_KPI_CARDS.map(c => `
        <label style="display:flex;align-items:center;gap:.75rem;cursor:pointer;
          padding:.6rem .75rem;border:1px solid var(--border);border-radius:6px;
          background:var(--bg2)">
          <input type="checkbox" ${!hidden.includes(c.id)?'checked':''} style="cursor:pointer"
            onchange="toggleKpiCard('${c.id}',this.checked)">
          <span style="font-size:12px;font-weight:500">${escapeHtml(c.label)}</span>
        </label>`).join('')}
    </div>
    <button class="btn" style="width:100%" onclick="document.querySelector('.modal-bg')?.remove()">Fermer</button>
  </div>`);
}

function toggleKpiCard(id, visible) {
  const hidden = JSON.parse(localStorage.getItem('dash_kpi_hidden') || '[]');
  const idx = hidden.indexOf(id);
  if (visible && idx !== -1) hidden.splice(idx, 1);
  if (!visible && idx === -1) hidden.push(id);
  localStorage.setItem('dash_kpi_hidden', JSON.stringify(hidden));
  _applyKpiVisibility();
}

// ── main load ─────────────────────────────────────────────
async function loadDashboard() {
  try {
    console.log('[Dashboard] Loading dashboard data...');
    const [dash, ofs, mats] = await Promise.all([
      api('/api/dashboard').catch(e => { console.error('[Dashboard API] Error:', e); return null; }),
      api('/api/of?limit=100').catch(e => { console.error('[OF API] Error:', e); return []; }),
      api('/api/materiaux').catch(e => { console.error('[Materials API] Error:', e); return []; })
    ]);

    if (!dash) {
      console.warn('[Dashboard] Dashboard API returned null/empty');
      if ($('dash-ofs')) $('dash-ofs').innerHTML = empty(8);
      if ($('dash-mats')) $('dash-mats').innerHTML = '<div style="color:var(--muted);font-size:11px;padding:1rem">API error loading dashboard</div>';
      return;
    }

    console.log('[Dashboard] Data loaded successfully', { dash, ofsCount: ofs?.length || 0, matsCount: mats?.length || 0 });
    _dashOfs = ofs || [];

    // KPIs
    if ($('k-actifs'))  $('k-actifs').textContent  = dash.ordres_actifs  ?? 0;
    if ($('k-urgents')) $('k-urgents').textContent = dash.urgents        ?? 0;
    if ($('k-taux'))    $('k-taux').textContent    = (dash.taux_completion ?? 0) + '%';
    if ($('k-stock'))   $('k-stock').textContent   = dash.alertes_stock  ?? 0;
    if ($('k-retard'))  $('k-retard').textContent  = dash.en_retard      ?? 0;

    // KPI trends — compare vs 8-hour-old snapshot stored in localStorage
    _applyKpiTrends(dash);
    _applyKpiVisibility();

    // Populate OF selector
    const sel = $('pipeline-of-select');
    if (sel && ofs) {
      const sorted = [...ofs].sort((a,b) => {
        const order = {IN_PROGRESS:0, APPROVED:1, DRAFT:2, COMPLETED:3, CANCELLED:4};
        return (order[a.statut]??9) - (order[b.statut]??9);
      });
      sel.innerHTML = '<option value="">— Sélectionner un OF —</option>' +
        sorted.map(o =>
          `<option value="${o.id}">${escapeHtml(o.numero)} · ${escapeHtml(o.produit_nom)} · ${sBadgeText(o.statut)}</option>`
        ).join('');
      const first = sorted.find(o => o.statut === 'IN_PROGRESS');
      if (first) { sel.value = first.id; renderDashPipeline(); }
    }

    // Recent OFs table
    if (ofs && $('dash-ofs')) {
      $('dash-ofs').innerHTML = ofs.length === 0 ? empty(8) : ofs.slice(0,6).map(of => `
        <tr>
          <td><span class="of-num">${escapeHtml(of.numero)}</span></td>
          <td>${escapeHtml(of.produit_nom)}</td>
          <td style="font-size:11px;color:var(--muted)">${escapeHtml(of.client_nom||'—')}</td>
          <td style="font-family:'IBM Plex Mono',monospace;font-size:10px">${of.quantite}</td>
          <td>${pBadge(of.priorite)}</td>
          <td>${sBadge(of.statut)}</td>
          <td>${dots(of.operations)}</td>
          <td>${dateTd(of.date_echeance)}</td>
        </tr>`).join('');
    }

    // Stock material bars
    if (mats && $('dash-mats')) {
      const alerts = mats.filter(m => parseFloat(m.stock_actuel) <= parseFloat(m.stock_minimum));
      if ($('stock-ct')) {
        $('stock-ct').textContent = alerts.length || '✓';
        $('stock-ct').className = alerts.length ? 'badge b-urgent' : 'badge b-completed';
      }

      if (!mats.length) {
        $('dash-mats').innerHTML = '<div style="color:var(--muted);font-size:11px;padding:1rem">Aucun matériau</div>';
      } else {
        const sorted = [...mats].sort((a,b) => {
          const pa = a.stock_minimum > 0 ? a.stock_actuel/a.stock_minimum : 999;
          const pb = b.stock_minimum > 0 ? b.stock_actuel/b.stock_minimum : 999;
          return pa - pb;
        });
        $('dash-mats').innerHTML = sorted.slice(0, 12).map(m => {
          const pct    = m.stock_minimum > 0 ? Math.min(m.stock_actuel / m.stock_minimum, 2) : 1;
          const pctVal = m.stock_minimum > 0 ? Math.round(m.stock_actuel / m.stock_minimum * 100) : 100;
          const cls    = pct <= 1 ? 'd' : pct < 1.5 ? 'w' : 'ok';
          const badge  = pct <= 1
            ? '<span class="badge b-urgent" style="font-size:8px">ALERTE</span>'
            : pct < 1.5
              ? '<span class="badge b-inprogress" style="font-size:8px">BAS</span>'
              : '';
          return `<div class="mat-item">
            <div style="flex:1;min-width:0">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:3px">
                <span class="mat-name" style="font-size:11px">${escapeHtml(m.nom)}</span>
                ${badge}
              </div>
              <div style="display:flex;align-items:center;gap:.5rem">
                <div class="bar-w"><div class="bar-f ${cls}" style="width:${Math.min(pct*50,100)}%"></div></div>
                <span class="bar-pct ${cls}">${pctVal}%</span>
                <span style="font-family:'IBM Plex Mono',monospace;font-size:9px;color:var(--muted)">${m.stock_actuel} / ${m.stock_minimum} ${escapeHtml(m.unite)}</span>
              </div>
            </div>
          </div>`;
        }).join('');
      }
    }

    // Charts
    _renderDashCharts(ofs, dash);

  } catch(e) { toast('Erreur dashboard: ' + e.message, 'err'); }
}

// ── KPI trend logic ───────────────────────────────────────
function _applyKpiTrends(dash) {
  const SNAPSHOT_KEY = '_dash_kpi_v1';
  const SNAPSHOT_AGE = 8 * 3600_000; // refresh snapshot every 8 hours
  let prev = null;
  try { prev = JSON.parse(localStorage.getItem(SNAPSHOT_KEY)); } catch(_) {}

  const age = prev ? Date.now() - (prev.ts || 0) : Infinity;

  if (prev && age < SNAPSHOT_AGE) {
    _setKpiTrend('k-actifs-trend',  dash.ordres_actifs,   prev.actifs,   true);
    _setKpiTrend('k-urgents-trend', dash.urgents,         prev.urgents,  false);
    _setKpiTrend('k-taux-trend',    dash.taux_completion, prev.taux,     true);
    _setKpiTrend('k-stock-trend',   dash.alertes_stock,   prev.stock,    false);
    _setKpiTrend('k-retard-trend',  dash.en_retard,       prev.retard,   false);
  } else {
    ['k-actifs-trend','k-urgents-trend','k-taux-trend','k-stock-trend','k-retard-trend']
      .forEach(id => { const el = $(id); if (el) el.innerHTML = ''; });
  }

  // Update snapshot only when it's expired (so trends remain stable within the window)
  if (!prev || age > SNAPSHOT_AGE) {
    try {
      localStorage.setItem(SNAPSHOT_KEY, JSON.stringify({
        actifs: dash.ordres_actifs, urgents: dash.urgents,
        taux: dash.taux_completion, stock: dash.alertes_stock,
        retard: dash.en_retard, ts: Date.now()
      }));
    } catch(_) {}
  }
}

// ── Chart.js charts ───────────────────────────────────────
function _renderDashCharts(ofs, dash) {
  if (typeof Chart === 'undefined') return;

  const text    = _cssVar('--text')   || '#e5e7eb';
  const muted   = _cssVar('--muted')  || '#6b7280';
  const border  = _cssVar('--border') || '#1f2937';
  const bg2     = _cssVar('--bg2')    || '#111827';
  const red     = _cssVar('--red')    || '#d42b2b';
  const green   = _cssVar('--green')  || '#22c55e';
  const blue    = _cssVar('--blue')   || '#3b82f6';

  // ── Status doughnut ───────────────────────────────────────
  const counts = { DRAFT:0, APPROVED:0, IN_PROGRESS:0, COMPLETED:0, CANCELLED:0 };
  (ofs || []).forEach(o => {
    const s = o.statut || 'DRAFT';
    if (s in counts) counts[s]++;
  });

  const statusLabels = ['Brouillon', 'Approuvé', 'En cours', 'Terminé', 'Annulé'];
  const statusData   = [counts.DRAFT, counts.APPROVED, counts.IN_PROGRESS, counts.COMPLETED, counts.CANCELLED];
  const statusColors = ['#6b7280', blue, red, green, '#374151'];
  const totalOFs     = statusData.reduce((s,v) => s+v, 0);

  if ($('dash-status-total')) $('dash-status-total').textContent = `${totalOFs} OFs`;

  const statusCanvas = $('dash-status-chart');
  if (statusCanvas) {
    if (_dashStatusChart) { _dashStatusChart.destroy(); _dashStatusChart = null; }
    _dashStatusChart = new Chart(statusCanvas, {
      type: 'doughnut',
      data: {
        labels: statusLabels,
        datasets: [{
          data: statusData,
          backgroundColor: statusColors,
          borderColor: bg2,
          borderWidth: 2,
          hoverOffset: 6
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: true,
        cutout: '62%',
        plugins: {
          subtitle: chartNote('Chaque part du disque = nombre d’OF dans ce statut.', text),
          legend: {
            position: 'right',
            labels: {
              color: text,
              font: { family: "'IBM Plex Mono', monospace", size: 9 },
              boxWidth: 10,
              padding: 8,
              filter: item => statusData[item.index] > 0
            }
          },
          tooltip: {
            callbacks: {
              label: ctx => ` ${ctx.label}: ${ctx.raw} OF${ctx.raw !== 1 ? 's' : ''}`
            }
          }
        }
      }
    });
  }

  // ── Monthly bar chart ─────────────────────────────────────
  const gData = dash.graphique || [];
  const monthlyCanvas = $('dash-monthly-chart');
  if (monthlyCanvas && gData.length) {
    if (_dashMonthlyChart) { _dashMonthlyChart.destroy(); _dashMonthlyChart = null; }

    const labels = gData.map(d => (d.mois || '').slice(0, 7));
    const values = gData.map(d => parseInt(d.total || 0));
    const bgColors = values.map((_, i) =>
      i === values.length - 1 ? red : red + '70'
    );

    _dashMonthlyChart = new Chart(monthlyCanvas, {
      type: 'bar',
      data: {
        labels,
        datasets: [{
          label: 'OF créés',
          data: values,
          backgroundColor: bgColors,
          borderRadius: 4,
          borderSkipped: false
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          subtitle: chartNote('Chaque barre = nombre d’OF créés ce mois-là (la plus récente est en couleur pleine).', muted),
          legend: { display: true, labels: { color: muted, font: { family: "'IBM Plex Mono', monospace", size: 9 }, boxWidth: 10 } },
          tooltip: {
            callbacks: { label: ctx => ` ${ctx.raw} OFs` }
          }
        },
        scales: {
          x: {
            grid: { color: border + '40', drawBorder: false },
            ticks: { color: muted, font: { family: "'IBM Plex Mono', monospace", size: 8 } },
            title: chartAxis('Mois', muted)
          },
          y: {
            grid: { color: border + '40', drawBorder: false },
            ticks: { color: muted, font: { family: "'IBM Plex Mono', monospace", size: 8 }, stepSize: 1 },
            beginAtZero: true,
            title: chartAxis('Nombre d’OF', muted)
          }
        }
      }
    });

    if ($('chart-taux')) $('chart-taux').textContent = `Taux: ${dash.taux_completion ?? 0}%`;
  }
}

// ── Pipeline ──────────────────────────────────────────────
function renderDashPipeline() {
  const sel = $('pipeline-of-select');
  const pipeEl = $('dash-pipeline');
  if (!sel || !pipeEl) return;

  const ofId = parseInt(sel.value);
  if (!ofId) {
    pipeEl.innerHTML = '<div style="color:var(--muted);font-size:11px;font-family:\'IBM Plex Mono\',monospace">Sélectionnez un OF pour voir ses opérations</div>';
    return;
  }

  const of = _dashOfs.find(o => o.id === ofId);
  if (!of) return;

  const ops = of.operations || [];
  if (ops.length === 0) {
    pipeEl.innerHTML = '<div style="color:var(--muted);font-size:11px;font-family:\'IBM Plex Mono\',monospace">Aucune opération définie pour cet OF</div>';
    return;
  }

  pipeEl.innerHTML = ops.map((op, i) => {
    const st  = op.statut || 'PENDING';
    const cls = st === 'COMPLETED' ? 'done' : st === 'IN_PROGRESS' ? 'active' : 'pending';
    const val = st === 'COMPLETED' ? '✓' : st === 'IN_PROGRESS' ? '▶' : '○';
    const opNom = op.operateurs_noms
      ? `<div style="font-size:8px;color:var(--muted);margin-top:2px;text-align:center;max-width:70px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escapeHtml(op.operateurs_noms)}</div>`
      : '';
    return `<div class="stage" style="align-items:center">
      <div class="sb ${cls}" title="${st}">${val}</div>
      <div class="stage-name">${escapeHtml(op.operation_nom)}</div>
      ${opNom}
    </div>${i < ops.length-1 ? '<div style="color:var(--muted);margin:0 4px;font-size:14px">→</div>' : ''}`;
  }).join('');
}

function sBadgeText(s) {
  return {IN_PROGRESS:'En Cours', COMPLETED:'Terminé', DRAFT:'Brouillon', APPROVED:'Approuvé', CANCELLED:'Annulé'}[s] || s;
}

// ── KPI drilldown navigation ──────────────────────────────
function navTo(page, filter) {
  // navigate to page and optionally pre-set a filter
  const nav = document.querySelector(`[data-p="${page}"]`);
  if (nav) nav.click();
  if (filter === 'URGENT' && window._ofFilters !== undefined) {
    setTimeout(() => {
      // pre-filter OFs by URGENT priority
      window._ofFilters = window._ofFilters || {};
      window._ofFilters.priorite = 'URGENT';
      if (typeof loadOrders === 'function') loadOrders();
    }, 200);
  }
  if (filter === 'LATE' && window._ofFilters !== undefined) {
    setTimeout(() => {
      window._ofFilters = window._ofFilters || {};
      window._ofFilters.retard = true;
      if (typeof loadOrders === 'function') loadOrders();
    }, 200);
  }
}
