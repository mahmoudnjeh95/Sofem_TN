// ── reports.js ─────────────────────────────────────────
let _repChart = null;

async function loadReports() {
  try {
    const [mois, ops, stock] = await Promise.all([
      api('/api/rapports/production-mensuelle'),
      api('/api/rapports/operateurs'),
      api('/api/rapports/stock-alertes')
    ]);

    // Monthly production chart
    const slice = mois.slice(-8);
    if ($('rep-chart')) {
      if (typeof Chart !== 'undefined' && slice.length) {
        $('rep-chart').innerHTML = '';
        const canvas = document.createElement('canvas');
        $('rep-chart').appendChild(canvas);
        if (_repChart) { _repChart.destroy(); _repChart = null; }
        const muted = getComputedStyle(document.documentElement).getPropertyValue('--muted').trim() || '#6b7280';
        const bdr   = getComputedStyle(document.documentElement).getPropertyValue('--border').trim() || '#1f2937';
        const red   = getComputedStyle(document.documentElement).getPropertyValue('--red').trim() || '#d42b2b';
        _repChart = new Chart(canvas, {
          type: 'bar',
          data: {
            labels: slice.map(m => (m.mois || '').slice(5)),
            datasets: [{
              label: 'OF créés',
              data: slice.map(m => m.total),
              backgroundColor: slice.map((_, i) => i === slice.length - 1 ? red : red + '60'),
              borderRadius: 4,
              borderSkipped: false
            }]
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
              subtitle: chartNote('Chaque barre = nombre d’OF créés ce mois-là (la plus récente est en couleur pleine).', muted),
              legend: { display: true, labels: { color: muted, font: { family: "'IBM Plex Mono',monospace", size: 9 }, boxWidth: 10 } },
              tooltip: { callbacks: { label: ctx => ` ${ctx.raw} OFs` } }
            },
            scales: {
              x: { grid: { color: bdr + '40' }, ticks: { color: muted, font: { family: "'IBM Plex Mono',monospace", size: 8 } }, title: chartAxis('Mois', muted) },
              y: { grid: { color: bdr + '40' }, ticks: { color: muted, font: { family: "'IBM Plex Mono',monospace", size: 8 }, stepSize: 1 }, beginAtZero: true, title: chartAxis('Nombre d’OF', muted) }
            }
          }
        });
      } else {
        const mx = Math.max(...slice.map(m => m.total), 1);
        $('rep-chart').innerHTML = slice.map((m, i, arr) =>
          `<div class="bc"><div style="position:relative;width:100%;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;flex:1">
            <span style="font-family:'IBM Plex Mono',monospace;font-size:7px;color:var(--text);margin-bottom:2px">${m.total}</span>
            <div class="bf${i === arr.length - 1 ? ' cur' : ''}" style="width:100%;height:${Math.round(m.total / mx * 80)}%"></div>
          </div><div class="bl">${escapeHtml((m.mois || '').slice(5))}</div></div>`
        ).join('');
      }
    }

    // Stock alerts
    $('rep-stock').innerHTML = stock.length === 0
      ? '<div class="empty">✓ Tous les stocks OK</div>'
      : stock.map(m => {
          const pct = Math.min(100, Math.round(m.pct || 0));
          return `<div class="mat-item">
            <div style="flex:1">
              <div class="mat-name">${escapeHtml(m.nom)}</div>
              <div class="mat-ref">${m.stock_actuel}/${m.stock_minimum} ${escapeHtml(m.unite)}</div>
            </div>
            <div class="bar-w"><div class="bar-f d" style="width:${pct}%"></div></div>
            <div class="bar-pct d">${pct}%</div>
          </div>`;
        }).join('');

    // Operators
    $('rep-ops').innerHTML = ops.map(op => {
      const init = op.operateur.split(' ').map(n => n[0] || '').join('');
      return `<div class="op-item">
        <div class="op-av">${init}</div>
        <div style="flex:1">
          <div style="font-size:12px;font-weight:500">${escapeHtml(op.operateur)}</div>
          <div style="font-size:9px;font-family:'IBM Plex Mono',monospace;color:var(--muted)">${escapeHtml(op.specialite)} · ${op.total_ofs || 0} OFs · ${op.etapes_completes || 0} étapes · moy. ${op.duree_moy_min || '—'} min</div>
        </div>
      </div>`;
    }).join('');

  } catch(e) { toast('Erreur: ' + e.message, 'err'); }
}
