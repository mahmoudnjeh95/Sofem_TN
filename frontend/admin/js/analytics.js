// ── analytics.js — SOFEM MES v6.0 ────────────────────────
let _anpChart = null, _anqChart = null;
function _anCssVar(n) { return getComputedStyle(document.documentElement).getPropertyValue(n).trim(); }
const fmtTND = v => parseFloat(v || 0).toLocaleString('fr-TN', { minimumFractionDigits: 3, maximumFractionDigits: 3 });

// ══════════════════════════════════════════════════════════
// HELPERS — use existing design system classes
// ══════════════════════════════════════════════════════════

function anKpiCard(lbl, val, sub, accent='') {
  const cls = accent ? ` ${accent}` : '';
  return `<div class="kpi${cls}">
    <div class="kpi-lbl">${lbl}</div>
    <div class="kpi-val">${val}</div>
    <div class="kpi-det">${sub}</div>
  </div>`;
}

function anBarRow(label, value, maxVal, color, unit='') {
  const pct = maxVal > 0 ? Math.min(Math.round(value / maxVal * 100), 100) : 0;
  return `<div style="display:flex;align-items:center;gap:.75rem;padding:.55rem 1.25rem;border-bottom:1px solid var(--border)">
    <span style="font-size:11px;width:130px;flex-shrink:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--text)">${label}</span>
    <div style="flex:1;height:5px;background:var(--bg3);border-radius:3px;overflow:hidden">
      <div style="width:${pct}%;height:100%;background:${color};border-radius:3px;transition:width .6s ease"></div>
    </div>
    <span style="font-family:'IBM Plex Mono',monospace;font-size:10px;color:var(--muted);width:70px;text-align:right;flex-shrink:0">${value}${unit}</span>
  </div>`;
}

function anChartBar(label, value, maxVal, isCurrent, color, tooltip) {
  const h = maxVal > 0 ? Math.max(Math.round(value / maxVal * 100), 4) : 4;
  const opacity = isCurrent ? '1' : '.45';
  return `<div class="bc" title="${tooltip}">
    <div style="position:relative;width:100%;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;flex:1">
      <span style="font-family:'IBM Plex Mono',monospace;font-size:8px;color:${isCurrent?'var(--text)':'var(--muted)'};margin-bottom:2px;font-weight:${isCurrent?600:400}">${value}</span>
      <div style="width:100%;height:${h}%;background:${color};opacity:${opacity};border-radius:2px 2px 0 0;transition:height .6s ease"></div>
    </div>
    <div class="bl" style="color:${isCurrent?color:'var(--muted)'};font-weight:${isCurrent?600:400}">${label}</div>
  </div>`;
}

function gravBadge(g) {
  if (g === 'CRITIQUE') return '<span class="badge b-urgent">CRITIQUE</span>';
  if (g === 'MAJEURE')  return '<span class="badge b-high">MAJEURE</span>';
  return '<span class="badge b-draft">MINEURE</span>';
}

function typeBadge(type) {
  if (type === 'ENTREE') return '<span class="badge b-completed">↑ ENTRÉE</span>';
  return '<span class="badge b-urgent">↓ SORTIE</span>';
}

let _inventoryPeriod = 'month';
let _inventoryMonth = '';
let _inventoryYear = '';

function ensureInventoryDefaults() {
  const now = new Date();
  if ($('inventory-month') && !_inventoryMonth) {
    _inventoryMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    $('inventory-month').value = _inventoryMonth;
  }
  if ($('inventory-year') && !_inventoryYear) {
    _inventoryYear = String(now.getFullYear());
    $('inventory-year').value = _inventoryYear;
  }
}

function setInventoryMonth(value) {
  _inventoryMonth = value || '';
  loadAnalyticsAchats();
}

function setInventoryYear(value) {
  _inventoryYear = value || '';
  loadAnalyticsAchats();
}

function setInventoryPeriod(period) {
  _inventoryPeriod = period || 'month';
  loadAnalyticsAchats();
}

function buildInventoryQuery() {
  const params = new URLSearchParams({ period: _inventoryPeriod });
  if (_inventoryMonth) {
    const [year, month] = _inventoryMonth.split('-');
    if (year) params.set('year', year);
    if (month) params.set('month', month);
  } else if (_inventoryYear) {
    params.set('year', _inventoryYear);
  }
  return params.toString();
}

function formatInventoryScopeLabel(scopeLabel) {
  if (scopeLabel) return scopeLabel;
  if (_inventoryPeriod === 'week' && _inventoryMonth) return `Semaines de ${_inventoryMonth}`;
  if (_inventoryPeriod === 'month' && _inventoryYear) return `Année ${_inventoryYear}`;
  if (_inventoryPeriod === 'year' && _inventoryYear) return `Période ${_inventoryYear}`;
  return _inventoryPeriod === 'week' ? 'Vue hebdomadaire' : _inventoryPeriod === 'year' ? 'Vue annuelle' : 'Vue mensuelle';
}

function printInventoryReport() {
  const report = $('inventory-report');
  if (!report) return;

  const scopeLabel = $('inventory-period-label')?.textContent || formatInventoryScopeLabel();
  const scopeNote = $('inventory-range-note')?.textContent || '';
  const printWindow = window.open('', '_blank');
  if (!printWindow) return;

  printWindow.document.write('<html><head><title>Rapport inventaire</title>');
  printWindow.document.write('<style>');
  printWindow.document.write('body{font-family:Arial,sans-serif;margin:1.2cm;color:#111827}');
  printWindow.document.write('.header{display:flex;justify-content:space-between;align-items:flex-start;gap:1rem;border-bottom:2px solid #111827;padding-bottom:.75rem;margin-bottom:1rem}');
  printWindow.document.write('.title{font-size:20px;font-weight:700;letter-spacing:.02em}');
  printWindow.document.write('.meta{font-size:11px;color:#6b7280;margin-top:.25rem}');
  printWindow.document.write('.section{margin-top:1rem}');
  printWindow.document.write('.kpi-grid{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:.6rem}');
  printWindow.document.write('.kpi{border:1px solid #d1d5db;border-radius:10px;padding:.7rem .8rem;background:#fff}');
  printWindow.document.write('.kpi-lbl{font-size:10px;text-transform:uppercase;letter-spacing:.08em;color:#6b7280}');
  printWindow.document.write('.kpi-val{font-size:20px;font-weight:700;margin-top:.15rem}');
  printWindow.document.write('.kpi-det{font-size:11px;color:#6b7280;margin-top:.15rem}');
  printWindow.document.write('.report-card{border:1px solid #d1d5db;border-radius:12px;padding:.9rem 1rem;margin-bottom:.7rem;background:#fff}');
  printWindow.document.write('.report-row{display:grid;grid-template-columns:70px 1fr 70px;gap:.5rem;align-items:center;margin-top:.4rem}');
  printWindow.document.write('.bar-w{height:6px;background:#e5e7eb;border-radius:999px;overflow:hidden}');
  printWindow.document.write('.bar-f{height:100%;border-radius:999px}');
  printWindow.document.write('.ok{background:#16a34a}.d{background:#dc2626}.w{background:#d97706}');
  printWindow.document.write('table{width:100%;border-collapse:collapse;margin-top:.8rem;font-size:11px}');
  printWindow.document.write('th,td{border:1px solid #d1d5db;padding:.35rem .45rem;text-align:left;vertical-align:top}');
  printWindow.document.write('th{background:#f3f4f6}');
  printWindow.document.write('.muted{color:#6b7280}');
  printWindow.document.write('@media print{body{margin:.6cm}}');
  printWindow.document.write('</style></head><body>');
  printWindow.document.write(`<div class="header"><div><div class="title">Rapport inventaire</div><div class="meta">${scopeLabel}${scopeNote ? ` · ${scopeNote}` : ''}</div></div><div class="meta">Généré le ${new Date().toLocaleString('fr-FR')}</div></div>`);
  printWindow.document.write(`<div class="section"><div class="kpi-grid">${$('inventory-kpis')?.innerHTML || ''}</div></div>`);
  printWindow.document.write(`<div class="section"><h3 style="margin:.25rem 0 .6rem 0;font-size:14px">Tendance</h3>${$('inventory-chart')?.innerHTML || ''}</div>`);
  printWindow.document.write('<div class="section"><h3 style="margin:.25rem 0 .6rem 0;font-size:14px">Mouvements récents</h3>');
  printWindow.document.write('<table><thead><tr><th>Type</th><th>Matériau</th><th>Quantité</th><th>Stock avant</th><th>Stock après</th><th>Motif</th><th>Date</th></tr></thead><tbody>');
  printWindow.document.write(($('ana-mouvements')?.innerHTML || '').replace(/<tr><td colspan="7"[^>]*>.*?<\/td><\/tr>/, '<tr><td colspan="7" class="muted">Aucun mouvement</td></tr>'));
  printWindow.document.write('</tbody></table></div>');
  printWindow.document.write('</body></html>');
  printWindow.document.close();
  printWindow.focus();
  printWindow.print();
}

// ══════════════════════════════════════════════════════════
// A — ANALYTIQUE PRODUCTION
// ══════════════════════════════════════════════════════════
async function loadAnalyticsProduction() {

  try {
    const d = await api('/api/analytics/production');
    if (!d) return;

    const total     = d.par_mois?.reduce((s,m)=>s+parseInt(m.total||0),0)||0;
    const completes = d.par_mois?.reduce((s,m)=>s+parseInt(m.completes||0),0)||0;
    const taux      = total>0?Math.round(completes/total*100):0;
    const retards   = d.retards?.length||0;
    const enCours   = (d.statuts||[]).find(s=>s.statut==='IN_PROGRESS')?.n||0;

    // KPIs
    $('anp-kpis').innerHTML =
      anKpiCard('OFs (12 mois)',   total,    'Total créés') +
      anKpiCard('Terminés',        completes,`${taux}% du total`, 'g') +
      anKpiCard('En cours',        enCours,  'Actifs maintenant', 'b') +
      anKpiCard('En retard',       retards,  'Délai dépassé', retards>0?'':'g') +
      anKpiCard('Taux complétion', taux+'%', 'Cumulé 12 mois', taux>=75?'g':taux>=50?'a':'');

    // Chart par mois — Chart.js grouped bar (total vs terminés)
    if ($('anp-chart')) {
      const data = d.par_mois||[];
      if (!data.length) {
        $('anp-chart').innerHTML = '<div class="empty">Aucune donnée</div>';
      } else if (typeof Chart !== 'undefined') {
        $('anp-chart').innerHTML = '';
        const canvas = document.createElement('canvas');
        $('anp-chart').appendChild(canvas);
        if (_anpChart) { _anpChart.destroy(); _anpChart = null; }
        const text = _anCssVar('--text')||'#e5e7eb', muted = _anCssVar('--muted')||'#6b7280';
        const bdr = _anCssVar('--border')||'#1f2937', red = _anCssVar('--red')||'#d42b2b', grn = _anCssVar('--green')||'#22c55e';
        _anpChart = new Chart(canvas, {
          type: 'bar',
          data: {
            labels: data.map(m=>(m.mois_label||'').slice(0,7)),
            datasets: [
              { label:'Total', data: data.map(m=>parseInt(m.total||0)), backgroundColor: red+'70', borderRadius:3, borderSkipped:false },
              { label:'Terminés', data: data.map(m=>parseInt(m.completes||0)), backgroundColor: grn, borderRadius:3, borderSkipped:false }
            ]
          },
          options: {
            responsive:true, maintainAspectRatio:false,
            plugins: {
              subtitle: chartNote('Barres claires = OF créés, barres vertes = OF terminés, pour chaque mois.', muted),
              legend: { labels:{ color:text, font:{family:"'IBM Plex Mono',monospace",size:9}, boxWidth:10 } },
              tooltip: { callbacks:{ label: ctx=>` ${ctx.dataset.label}: ${ctx.raw} OFs` } }
            },
            scales: {
              x: { grid:{color:bdr+'40'}, ticks:{color:muted,font:{family:"'IBM Plex Mono',monospace",size:8}}, title: chartAxis('Mois', muted) },
              y: { grid:{color:bdr+'40'}, ticks:{color:muted,font:{family:"'IBM Plex Mono',monospace",size:8},stepSize:1}, beginAtZero:true, title: chartAxis('Nombre d’OF', muted) }
            }
          }
        });
      } else {
        const maxV = Math.max(...data.map(m=>parseInt(m.total||0)),1);
        $('anp-chart').innerHTML = data.map((m,i,arr)=>{
          const isCur = i===arr.length-1;
          return anChartBar((m.mois_label||'').slice(0,4), parseInt(m.total||0), maxV, isCur, 'var(--red)', `${m.mois_label}: ${m.total} OFs, ${m.completes} terminés`);
        }).join('');
      }
    }

    // Statuts
    if ($('anp-statuts')) {
      const statuts = d.statuts||[];
      const total_s = statuts.reduce((s,x)=>s+parseInt(x.n||0),0)||1;
      const lbls  = {DRAFT:'Brouillon',APPROVED:'Approuvé',IN_PROGRESS:'En cours',COMPLETED:'Terminé',CANCELLED:'Annulé'};
      const colors= {DRAFT:'var(--muted)',APPROVED:'var(--blue)',IN_PROGRESS:'var(--red)',COMPLETED:'var(--green)',CANCELLED:'#4b5563'};
      if (!statuts.length) {
        $('anp-statuts').innerHTML = '<div class="empty">Aucun OF</div>';
      } else {
        $('anp-statuts').innerHTML = statuts.map(s=>
          anBarRow(lbls[s.statut]||s.statut, parseInt(s.n||0), total_s, colors[s.statut]||'var(--muted)', ' OFs')
        ).join('');
      }
    }

    // OFs en retard
    if ($('anp-retards')) {
      $('anp-retards').innerHTML = !d.retards?.length
        ? `<tr><td colspan="5" class="empty" style="color:var(--green)">✓ Aucun OF en retard</td></tr>`
        : d.retards.map(r=>`<tr>
            <td><span class="of-num">${escapeHtml(r.numero)}</span></td>
            <td>${escapeHtml(r.produit_nom)}</td>
            <td style="color:var(--muted)">${escapeHtml(r.client_nom||'—')}</td>
            <td><span class="badge b-inprogress">${r.statut}</span></td>
            <td><span style="font-family:'Bebas Neue',sans-serif;font-size:18px;color:var(--red)">+${escapeHtml(r.jours_retard)}j</span></td>
          </tr>`).join('');
    }

    // Ateliers
    if ($('anp-ateliers')) {
      const ateliers = d.ateliers||[];
      if (!ateliers.length) {
        $('anp-ateliers').innerHTML = '<div class="empty">Aucune donnée</div>';
      } else {
        const maxA = Math.max(...ateliers.map(a=>parseInt(a.n||0)),1);
        $('anp-ateliers').innerHTML = ateliers.map(a=>
          anBarRow(a.atelier, parseInt(a.n||0), maxA, 'var(--blue)', ' OFs')
        ).join('');
      }
    }

    // Price history table
    if ($('anp-prix')) {
      const ph = d.price_history || [];
      if (!ph.length) {
        $('anp-prix').innerHTML = `<tr><td colspan="8" class="empty">Aucune donnée de prix disponible</td></tr>`;
      } else {
        const fmt3 = v => parseFloat(v || 0).toLocaleString('fr-TN', { minimumFractionDigits: 3, maximumFractionDigits: 3 });
        $('anp-prix').innerHTML = ph.map(p => {
          const moy  = parseFloat(p.prix_moyen || 0);
          const last = parseFloat(p.dernier_prix || 0);
          const trend = last > moy * 1.02
            ? `<span style="color:var(--red);font-size:16px;font-weight:700">↑</span>`
            : last < moy * 0.98
            ? `<span style="color:var(--green);font-size:16px;font-weight:700">↓</span>`
            : `<span style="color:var(--muted);font-size:16px">→</span>`;
          const nomSafe = encodeURIComponent(p.nom || '');
          return `<tr>
            <td style="font-weight:500">${escapeHtml(p.nom || '—')}</td>
            <td style="font-family:'IBM Plex Mono',monospace;font-size:10px;color:var(--muted)">${escapeHtml(p.code || '—')}</td>
            <td style="text-align:center;font-family:'IBM Plex Mono',monospace">${p.nb_ofs}</td>
            <td style="text-align:right;font-family:'IBM Plex Mono',monospace;color:var(--green)">${fmt3(p.prix_min)}</td>
            <td style="text-align:right;font-family:'IBM Plex Mono',monospace">${fmt3(moy)}</td>
            <td style="text-align:right;font-family:'IBM Plex Mono',monospace;color:var(--red)">${fmt3(p.prix_max)}</td>
            <td style="text-align:right;font-family:'IBM Plex Mono',monospace;font-weight:600">${fmt3(last)}</td>
            <td style="text-align:center">${trend}</td>
            <td style="text-align:center">
              <button onclick="loadPriceChart('${nomSafe}', this)" data-chart-btn title="Voir l'évolution du prix"
                style="background:none;border:1px solid var(--border);border-radius:4px;
                  cursor:pointer;font-size:14px;padding:2px 6px;color:var(--accent);
                  transition:border-color .15s"
                onmouseover="this.style.borderColor='var(--accent)'"
                onmouseout="this.style.borderColor='var(--border)'">📊</button>
            </td>
          </tr>`;
        }).join('');

      }
    }

    // Variant breakdown table
    if ($('anp-variants')) {
      const vs = d.variants || [];
      const fmt3 = v => parseFloat(v || 0).toLocaleString('fr-TN', { minimumFractionDigits: 3, maximumFractionDigits: 3 });
      $('anp-variants').innerHTML = vs.length
        ? vs.map(v => `<tr>
            <td style="font-weight:500">${escapeHtml(v.produit_nom || '—')} <span style="font-family:'IBM Plex Mono',monospace;font-size:10px;color:var(--muted)">${escapeHtml(v.produit_code || '')}</span></td>
            <td style="font-family:'IBM Plex Mono',monospace;font-size:10px;color:var(--green)">🧩 ${escapeHtml(v.variant_key || '—')}</td>
            <td style="text-align:center;font-family:'IBM Plex Mono',monospace">${v.nb_ofs}</td>
            <td style="text-align:right;font-family:'IBM Plex Mono',monospace">${fmt3(v.qte_totale)}</td>
            <td style="text-align:right;font-family:'IBM Plex Mono',monospace;color:${parseFloat(v.delta_moyen) >= 0 ? 'var(--muted)' : 'var(--red)'}">${parseFloat(v.delta_moyen) >= 0 ? '+' : ''}${fmt3(v.delta_moyen)}</td>
            <td style="text-align:right;font-family:'IBM Plex Mono',monospace;font-weight:600">${fmt3(v.ca_estime)}</td>
          </tr>`).join('')
        : `<tr><td colspan="6" class="empty">Aucune variante configurée sur les OFs</td></tr>`;
    }

  } catch(e) { toast('Erreur analytics production: '+e.message,'err'); }
}

let _prixChart = null;

async function loadPriceChart(nomEncoded, btn) {
  const nom = decodeURIComponent(nomEncoded);
  const tr  = btn.closest('tr');

  // Toggle off if already open for this product
  const existing = tr.nextElementSibling;
  if (existing && existing.dataset.priceChart === nomEncoded) {
    existing.remove();
    if (_prixChart) { _prixChart.destroy(); _prixChart = null; }
    btn.innerHTML = '📊';
    return;
  }

  // Close any other open chart first
  document.querySelectorAll('tr[data-price-chart]').forEach(r => r.remove());
  if (_prixChart) { _prixChart.destroy(); _prixChart = null; }
  document.querySelectorAll('#anp-prix button[data-chart-btn]').forEach(b => b.innerHTML = '📊');

  // Insert expand row directly after this row
  const canvasId = 'prix-canvas-' + Date.now();
  const expandTr = document.createElement('tr');
  expandTr.dataset.priceChart = nomEncoded;
  expandTr.innerHTML = `<td colspan="9" style="padding:0;background:var(--bg2);border-bottom:2px solid var(--accent)">
    <div style="padding:.75rem 1.25rem 1.25rem">
      <div style="font-family:'IBM Plex Mono',monospace;font-size:9px;color:var(--muted);
        text-transform:uppercase;letter-spacing:1px;margin-bottom:.5rem">
        Évolution du prix · ${nom}
      </div>
      <div style="height:190px;position:relative" id="${canvasId}-wrap">
        <canvas id="${canvasId}"></canvas>
      </div>
    </div>
  </td>`;
  tr.after(expandTr);
  btn.innerHTML = '✕';
  expandTr.scrollIntoView({ behavior: 'smooth', block: 'nearest' });

  try {
    const points = await api('/api/analytics/price-history?produit_nom=' + encodeURIComponent(nom));
    const canvas = document.getElementById(canvasId);
    if (!points || !points.length || !canvas) {
      document.getElementById(canvasId + '-wrap').innerHTML =
        `<div style="padding:2rem;text-align:center;font-size:11px;color:var(--muted)">Aucun point de prix disponible</div>`;
      return;
    }

    const red    = _anCssVar('--red')    || '#d42b2b';
    const green  = _anCssVar('--green')  || '#22c55e';
    const text   = _anCssVar('--text')   || '#e5e7eb';
    const muted  = _anCssVar('--muted')  || '#6b7280';
    const border = _anCssVar('--border') || '#1f2937';
    const accent = _anCssVar('--accent') || '#3b82f6';

    const labels = points.map(p => p.date_label + ' · ' + p.numero);
    const prices = points.map(p => parseFloat(p.prix || 0));
    const avg    = prices.reduce((a, b) => a + b, 0) / prices.length;

    _prixChart = new Chart(canvas, {
      type: 'line',
      data: {
        labels,
        datasets: [
          {
            label: 'Prix unitaire (TND)',
            data: prices,
            borderColor: accent,
            backgroundColor: accent + '14',
            borderWidth: 2,
            pointRadius: 4,
            pointHoverRadius: 6,
            pointBackgroundColor: prices.map(p => p > avg * 1.02 ? red : p < avg * 0.98 ? green : accent),
            pointBorderColor: 'transparent',
            fill: true,
            tension: 0.3,
          },
          {
            label: 'Prix moyen',
            data: new Array(prices.length).fill(Math.round(avg * 1000) / 1000),
            borderColor: muted,
            borderWidth: 1,
            borderDash: [4, 4],
            pointRadius: 0,
            fill: false,
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          subtitle: chartNote('Chaque point = un relevé de prix (vert : sous la moyenne, rouge : au-dessus) ; ligne pointillée = prix moyen.', muted),
          legend: { labels: { color: text, font: { family: "'IBM Plex Mono',monospace", size: 9 }, boxWidth: 10 } },
          tooltip: {
            callbacks: {
              label: ctx => {
                if (ctx.datasetIndex === 0) {
                  const p = points[ctx.dataIndex];
                  return ` ${parseFloat(ctx.raw).toLocaleString('fr-TN', { minimumFractionDigits: 3 })} TND  (qté ${p.quantite})`;
                }
                return ` Moy: ${parseFloat(ctx.raw).toLocaleString('fr-TN', { minimumFractionDigits: 3 })} TND`;
              }
            }
          }
        },
        scales: {
          x: {
            grid: { color: border + '40' },
            ticks: { color: muted, font: { family: "'IBM Plex Mono',monospace", size: 8 }, maxRotation: 35 },
            title: chartAxis('Date du relevé', muted)
          },
          y: {
            grid: { color: border + '40' },
            ticks: {
              color: muted, font: { family: "'IBM Plex Mono',monospace", size: 8 },
              callback: v => v.toLocaleString('fr-TN', { minimumFractionDigits: 3 })
            },
            beginAtZero: false,
            title: chartAxis('Prix unitaire (TND)', muted)
          }
        }
      }
    });
  } catch(e) { toast('Erreur graphe prix: ' + e.message, 'err'); }
}


// ══════════════════════════════════════════════════════════
// B — ANALYTIQUE ACHATS & STOCK
// ══════════════════════════════════════════════════════════
async function loadAnalyticsAchats() {

  try {
    ensureInventoryDefaults();

    const [dResult, invResult] = await Promise.allSettled([
      api('/api/analytics/achats'),
      api(`/api/analytics/inventory?${buildInventoryQuery()}`)
    ]);
    const d = dResult.status === 'fulfilled' ? dResult.value : null;
    const inv = invResult.status === 'fulfilled' ? invResult.value : null;
    if (!d) return;

    const stockH   = d.stock_health || {};
    const pip      = d.pipeline || {};
    const overdue  = d.overdue_bc || 0;
    const delai    = d.delai_livraison || {};
    const valeur   = parseFloat(stockH.valeur_totale || 0);
    const depMois  = (d.depenses_mensuelles||[]).slice(-1)[0]?.montant || 0;

    $('ana-kpis').innerHTML =
      anKpiCard('Stock critique',    stockH.critique||0,            'Sous le minimum',           (stockH.critique||0)>0?'':'g') +
      anKpiCard('Stock bas',         stockH.bas||0,                 '< 150% du minimum',         (stockH.bas||0)>0?'a':'g') +
      anKpiCard('Valeur stock',      fmtTND(valeur)+' TND',         'Inventaire WAC total',      'b') +
      anKpiCard('BC en retard',      overdue,                       'Livraison dépassée',         overdue>0?'':'g') +
      anKpiCard('Délai livraison',   delai.avg_days ? parseFloat(delai.avg_days).toFixed(1)+'j' : '—', 'Moy. 90 jours', '') +
      anKpiCard('Dép. ce mois',      depMois>0 ? fmtTND(depMois)+' TND' : '—', 'Achats réceptionnés', 'b');

    if ($('ana-valeur')) $('ana-valeur').textContent = `Valeur totale: ${fmtTND(valeur)} TND`;

    // Inventory timeline by selected period
    if ($('inventory-period-label')) {
      $('inventory-period-label').textContent = formatInventoryScopeLabel(inv?.scope_label);
    }
    if ($('inventory-range-note')) {
      const parts = [];
      if (_inventoryMonth) parts.push(`Mois ${_inventoryMonth}`);
      else if (_inventoryYear) parts.push(`Année ${_inventoryYear}`);
      parts.push(_inventoryPeriod === 'week' ? 'Vue hebdomadaire' : _inventoryPeriod === 'year' ? 'Vue annuelle' : 'Vue mensuelle');
      $('inventory-range-note').textContent = parts.join(' · ');
    }
    if ($('inventory-kpis')) {
      const summary = inv?.summary || {};
      const mouvementCount = parseInt(summary.mouvements || 0);
      const materiaux = parseInt(summary.materiaux || 0);
      const entree = parseFloat(summary.entree_qty || 0);
      const sortie = parseFloat(summary.sortie_qty || 0);
      const net = parseFloat(summary.net_qty || 0);
      $('inventory-kpis').innerHTML =
        anKpiCard('Mouvements', mouvementCount, 'Sur la période', mouvementCount > 0 ? 'b' : 'g') +
        anKpiCard('Matériaux touchés', materiaux, 'Articles actifs', materiaux > 0 ? 'a' : 'g') +
        anKpiCard('Entrées', entree, 'Qté totale reçue', entree > 0 ? 'g' : '') +
        anKpiCard('Sorties', sortie, 'Qté totale consommée', sortie > 0 ? 'a' : '') +
        anKpiCard('Net', net, 'Entrées - sorties', net >= 0 ? 'g' : 'a');
    }
    if ($('inventory-chart')) {
      const timeline = inv?.timeline || [];
      if (!timeline.length) {
        $('inventory-chart').innerHTML = '<div class="empty" style="padding:1rem">Aucun mouvement sur cette période</div>';
      } else {
        const maxAbs = Math.max(...timeline.map(x => Math.max(Math.abs(parseFloat(x.entree_qty || 0)), Math.abs(parseFloat(x.sortie_qty || 0)), Math.abs(parseFloat(x.net_qty || 0)))), 1);
        $('inventory-chart').innerHTML = timeline.map(row => {
          const entree = parseFloat(row.entree_qty || 0);
          const sortie = parseFloat(row.sortie_qty || 0);
          const net = parseFloat(row.net_qty || 0);
          const entPct = Math.max(Math.round(entree / maxAbs * 100), 3);
          const sorPct = Math.max(Math.round(sortie / maxAbs * 100), 3);
          const netPct = Math.max(Math.round(Math.abs(net) / maxAbs * 100), 3);
          const netColor = net >= 0 ? 'var(--green)' : 'var(--red)';
          return `<div class="report-card">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:.6rem;gap:.75rem;flex-wrap:wrap">
              <div style="font-family:'IBM Plex Mono',monospace;font-size:11px;color:var(--text);font-weight:600">${escapeHtml(row.period_label)}</div>
              <div style="font-family:'IBM Plex Mono',monospace;font-size:10px;color:var(--muted)">${escapeHtml(row.mouvements)} mouv. · ${escapeHtml(row.materiaux)} mat.</div>
            </div>
            <div style="display:grid;gap:.5rem">
              <div style="display:grid;grid-template-columns:70px 1fr 70px;gap:.5rem;align-items:center">
                <span style="font-size:10px;color:var(--muted)">Entrées</span>
                <div class="bar-w"><div class="bar-f ok" style="width:${entPct}%"></div></div>
                <span style="font-family:'IBM Plex Mono',monospace;font-size:10px;color:var(--text);text-align:right">${entree}</span>
              </div>
              <div style="display:grid;grid-template-columns:70px 1fr 70px;gap:.5rem;align-items:center">
                <span style="font-size:10px;color:var(--muted)">Sorties</span>
                <div class="bar-w"><div class="bar-f d" style="width:${sorPct}%"></div></div>
                <span style="font-family:'IBM Plex Mono',monospace;font-size:10px;color:var(--text);text-align:right">${sortie}</span>
              </div>
              <div style="display:grid;grid-template-columns:70px 1fr 70px;gap:.5rem;align-items:center">
                <span style="font-size:10px;color:var(--muted)">Net</span>
                <div class="bar-w"><div class="bar-f" style="width:${netPct}%;background:${netColor}"></div></div>
                <span style="font-family:'IBM Plex Mono',monospace;font-size:10px;color:${netColor};text-align:right">${net}</span>
              </div>
            </div>
          </div>`;
        }).join('');
      }
    }

    // Stock
    if ($('ana-stock')) {
      const items = (d.stock||[]).slice(0,14);
      if (!items.length) {
        $('ana-stock').innerHTML = '<div class="empty">Aucun matériau</div>';
      } else {
        $('ana-stock').innerHTML = items.map(m=>{
          const pct = parseFloat(m.pct||0);
          const color = pct<=100?'var(--red)':pct<150?'var(--accent)':'var(--green)';
          const badge = pct<=100
            ? '<span class="badge b-urgent">ALERTE</span>'
            : pct<150 ? '<span class="badge b-high">BAS</span>' : '';
          return `<div class="mat-item">
            <div style="flex:1;min-width:0">
              <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:4px">
                <span class="mat-name">${escapeHtml(m.nom)}</span>
                <div style="display:flex;align-items:center;gap:6px">${badge}
                  <span style="font-family:'IBM Plex Mono',monospace;font-size:9px;color:${color};font-weight:600">${pct}%</span>
                </div>
              </div>
              <div style="display:flex;align-items:center;gap:.5rem">
                <div class="bar-w"><div class="bar-f ${pct<=100?'d':pct<150?'w':'ok'}" style="width:${Math.min(pct/2,100)}%"></div></div>
                <span class="mat-ref">${m.stock_actuel} / ${m.stock_minimum} ${escapeHtml(m.unite)}</span>
              </div>
            </div>
          </div>`;
        }).join('');
      }
    }

    // Pipeline achats
    if ($('ana-da-statuts')) {
      const rows = [
        { label:'DA en attente',  value: pip.da_pending||0,  color:'var(--accent)' },
        { label:'DA commandées',  value: pip.da_ordered||0,  color:'var(--blue)' },
        { label:'BC envoyés',     value: pip.bc_envoye||0,   color:'var(--yellow,#f59e0b)' },
        { label:'BC en retard',   value: overdue,            color: overdue>0 ? 'var(--red)' : 'var(--muted)' },
        { label:'BR en attente',  value: pip.br_attente||0,  color:'var(--accent)' },
        { label:'Stock critique', value: stockH.critique||0, color: (stockH.critique||0)>0 ? 'var(--red)' : 'var(--green)' },
        { label:'Stock bas',      value: stockH.bas||0,      color: (stockH.bas||0)>0 ? 'var(--yellow,#f59e0b)' : 'var(--muted)' },
      ];
      const maxV = Math.max(...rows.map(r=>r.value), 1);
      $('ana-da-statuts').innerHTML = rows.map(r => anBarRow(r.label, r.value, maxV, r.color, '')).join('');
    }

    // Fournisseurs (corrected: uses BR reception prices)
    if ($('ana-fournisseurs')) {
      const fourns = d.top_fournisseurs||[];
      if (!fourns.length) {
        $('ana-fournisseurs').innerHTML = '<div class="empty">Aucune donnée fournisseur</div>';
      } else {
        const maxF = Math.max(...fourns.map(f=>parseFloat(f.montant_total||0)),1);
        $('ana-fournisseurs').innerHTML = fourns.map(f=>
          anBarRow(f.fournisseur||'—', parseFloat(f.montant_total||0).toFixed(3), maxF, 'var(--blue)', ' TND')
        ).join('');
      }
    }

    // Monthly spend trend
    if ($('ana-depenses')) {
      const deps = d.depenses_mensuelles||[];
      if (!deps.length) {
        $('ana-depenses').innerHTML = '<div class="empty">Aucune dépense enregistrée</div>';
      } else {
        const maxD = Math.max(...deps.map(r=>parseFloat(r.montant||0)), 1);
        $('ana-depenses').innerHTML = deps.slice(-6).map(r => {
          const val = parseFloat(r.montant||0);
          const pct = Math.max(Math.round(val/maxD*100), 2);
          return `<div style="display:grid;grid-template-columns:60px 1fr 100px;gap:.5rem;align-items:center;margin-bottom:.35rem">
            <span style="font-size:10px;color:var(--muted)">${escapeHtml(r.mois)}</span>
            <div class="bar-w"><div class="bar-f ok" style="width:${pct}%"></div></div>
            <span style="font-family:'IBM Plex Mono',monospace;font-size:10px;color:var(--accent);text-align:right">${fmtTND(val)} TND</span>
          </div>`;
        }).join('');
      }
    }

    // Mouvements
    if ($('ana-mouvements')) {
      $('ana-mouvements').innerHTML = !d.mouvements?.length
        ? `<tr><td colspan="7" class="empty">Aucun mouvement</td></tr>`
        : d.mouvements.map(mv=>`<tr>
            <td>${typeBadge(mv.type)}</td>
            <td>${escapeHtml(mv.materiau_nom)}</td>
            <td style="font-family:'IBM Plex Mono',monospace">${mv.quantite} ${escapeHtml(mv.unite)}</td>
            <td style="font-family:'IBM Plex Mono',monospace;color:var(--muted)">${mv.stock_avant}</td>
            <td style="font-family:'IBM Plex Mono',monospace">${mv.stock_apres}</td>
            <td style="color:var(--muted);max-width:160px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escapeHtml(mv.motif||'—')}</td>
            <td style="font-family:'IBM Plex Mono',monospace;color:var(--muted)">${String(mv.created_at||'').slice(0,10)}</td>
          </tr>`).join('');
    }

  } catch(e) { toast('Erreur analytics achats: '+e.message,'err'); }
}

// ══════════════════════════════════════════════════════════
// C — ANALYTIQUE OPÉRATEURS
// ══════════════════════════════════════════════════════════
async function loadAnalyticsOperateurs() {

  try {
    const d = await api('/api/analytics/operateurs');
    if (!d) return;

    const total_ops  = d.performance?.reduce((s,o)=>s+parseInt(o.ops_terminees||0),0)||0;
    const chefs      = d.performance?.filter(o=>o.role==='CHEF_ATELIER').length||0;
    const duree_tot  = d.performance?.reduce((s,o)=>s+parseInt(o.duree_totale_min||0),0)||0;
    const heures     = Math.round(duree_tot/60);

    $('ano-kpis').innerHTML =
      anKpiCard('Opérateurs actifs',    d.performance?.length||0, 'En équipe',              'b') +
      anKpiCard('Chefs atelier',        chefs,                    'Avec rôle défini',        'a') +
      anKpiCard('Opérations terminées', total_ops,                'Total cumulé',            'g') +
      anKpiCard('Heures enregistrées',  heures+'h',               'Temps réel saisi (⏱)',    '') +
      anKpiCard('Spécialités',          d.specialites?.length||0, 'Métiers dans l\'équipe',  '');

    // Performance table
    if ($('ano-perf')) {
      const roleLabels = {CHEF_ATELIER:'Chef Atelier',RESPONSABLE:'Responsable',TECHNICIEN:'Technicien',OPERATEUR:'Opérateur'};
      const roleCls    = {CHEF_ATELIER:'b-approved',RESPONSABLE:'b-high',TECHNICIEN:'b-normal',OPERATEUR:'b-draft'};
      $('ano-perf').innerHTML = !d.performance?.length
        ? `<tr><td colspan="7" class="empty">Aucun opérateur</td></tr>`
        : d.performance.map(o=>{
          const dur = parseInt(o.duree_totale_min||0);
          const durStr = dur>0?(dur>=60?Math.floor(dur/60)+'h'+String(dur%60).padStart(2,'0'):dur+'min'):'—';
          const taux = o.type_taux==='PIECE'?`${o.taux_piece} DT/pcs`
                     : o.type_taux==='BOTH' ?`${o.taux_horaire}+${o.taux_piece}`
                     : `${o.taux_horaire} DT/h`;
          const init = (o.prenom[0]||'')+(o.nom[0]||'');
          return `<tr>
            <td><div class="op-item" style="padding:0;border:none">
              <div class="op-av">${init}</div>
              <div><div style="font-size:12px;font-weight:500">${escapeHtml(o.prenom)} ${escapeHtml(o.nom)}</div></div>
            </div></td>
            <td><span class="badge ${roleCls[o.role]||'b-draft'}">${roleLabels[o.role]||'Opérateur'}</span></td>
            <td><span class="badge b-draft">${escapeHtml(o.specialite||'—')}</span></td>
            <td><span style="font-family:'Bebas Neue',sans-serif;font-size:22px;color:var(--green)">${escapeHtml(o.ops_terminees)}</span></td>
            <td style="font-family:'IBM Plex Mono',monospace;color:var(--muted)">${durStr}</td>
            <td style="font-family:'IBM Plex Mono',monospace">${escapeHtml(o.ofs_impliques)}</td>
            <td style="font-family:'IBM Plex Mono',monospace;color:var(--accent)">${taux}</td>
          </tr>`;
        }).join('');
    }

    // Spécialités
    if ($('ano-specialites')) {
      const specs = d.specialites||[];
      if (!specs.length) {
        $('ano-specialites').innerHTML = '<div class="empty">Aucune donnée</div>';
      } else {
        const maxS = Math.max(...specs.map(s=>parseInt(s.n||0)),1);
        $('ano-specialites').innerHTML = specs.map(s=>
          anBarRow(s.specialite||'—', parseInt(s.n||0), maxS, 'var(--blue)', ' op.')
        ).join('');
      }
    }

    // Coût MO par opération
    if ($('ano-cout-ops')) {
      const ops = d.cout_par_operation||[];
      if (!ops.length) {
        $('ano-cout-ops').innerHTML = `<div class="empty" style="padding:1.5rem">
          Aucune donnée — saisir les durées d'opérations avec le bouton <span style="color:var(--accent)">⏱</span> dans les OFs
        </div>`;
      } else {
        const maxC = Math.max(...ops.map(o=>parseFloat(o.cout_total||0)),1);
        $('ano-cout-ops').innerHTML = ops.map(o=>
          anBarRow(o.operation_nom, Math.round(parseFloat(o.cout_total||0)), maxC, 'var(--red)', ' DT')
        ).join('');
      }
    }

  } catch(e) { toast('Erreur analytics opérateurs: '+e.message,'err'); }
}

// ══════════════════════════════════════════════════════════
// D — ANALYTIQUE QUALITÉ
// ══════════════════════════════════════════════════════════
let _anqChartConf = null, _anqChartSev = null;

async function loadAnalyticsQualite() {
  try {
    const d = await api('/api/analytics/qualite');
    if (!d) return;

    const kpis    = d.kpis    || {};
    const nc_kpis = d.nc_kpis || {};
    const taux    = parseFloat(kpis.taux_global || 0);
    const rebut   = parseInt(kpis.total_rebut   || 0);
    const ouv     = parseInt(nc_kpis.ouvertes   || 0);
    const crit    = parseInt(nc_kpis.critiques  || 0);
    const delai   = parseFloat(nc_kpis.delai_moy_jours || 0);

    // ── KPI strip ────────────────────────────────────────────
    $('anq-kpis').innerHTML =
      anKpiCard('Taux conformité',   taux + '%',              'Cumulé global',       taux >= 95 ? 'g' : taux >= 80 ? 'a' : '') +
      anKpiCard('Total contrôles',   kpis.total_cq || 0,      'CQs enregistrés',     'b') +
      anKpiCard('NCs ouvertes',      ouv,                     'À traiter',           ouv > 0 ? '' : 'g') +
      anKpiCard('NCs critiques',     crit,                    'Priorité urgente',    crit > 0 ? '' : 'g') +
      anKpiCard('Délai moy. résol.', delai > 0 ? delai + 'j' : '—', 'Résolution NCs', delai > 7 ? '' : delai > 0 ? 'g' : '') +
      anKpiCard('Pièces rebutées',   rebut,                   'Total cumulé',        rebut > 0 ? 'a' : 'g');

    // ── Chart 1: Conformité % par mois ───────────────────────
    const chartEl = $('anq-chart');
    if (chartEl) {
      const data = d.par_mois || [];
      if (!data.length) {
        chartEl.innerHTML = '<div class="empty" style="display:flex;align-items:center;justify-content:center;height:100%;color:var(--muted);font-family:\'IBM Plex Mono\',monospace;font-size:10px">Aucun contrôle enregistré</div>';
      } else {
        chartEl.innerHTML = '';
        const canvas = document.createElement('canvas');
        canvas.style.width = '100%'; canvas.style.height = '100%';
        chartEl.appendChild(canvas);
        if (_anqChartConf) { _anqChartConf.destroy(); _anqChartConf = null; }
        const muted = _anCssVar('--muted') || '#6b7280';
        const bdr   = _anCssVar('--border') || '#1f2937';
        const grn   = '#22c55e', acc = '#f59e0b', red = '#EF4444';
        const labels    = data.map(m => (m.mois_label || '').slice(0, 7));
        const tauxVals  = data.map(m => parseFloat(m.taux || 0));
        const rebutVals = data.map(m => parseInt(m.total_rebut || 0));
        const totVals   = data.map(m => parseInt(m.total || 0));
        const ptColors  = tauxVals.map(v => v >= 95 ? grn : v >= 80 ? acc : red);
        _anqChartConf = new Chart(canvas, {
          data: {
            labels,
            datasets: [
              {
                type: 'bar', label: 'Contrôles', data: totVals,
                backgroundColor: 'rgba(59,130,246,.2)', borderColor: 'rgba(59,130,246,.5)',
                borderWidth: 1, yAxisID: 'yCQ',
              },
              {
                type: 'bar', label: 'Rebuts', data: rebutVals,
                backgroundColor: 'rgba(239,68,68,.3)', borderColor: red,
                borderWidth: 1, yAxisID: 'yCQ',
              },
              {
                type: 'line', label: 'Conformité %', data: tauxVals,
                borderColor: grn, backgroundColor: grn + '18', borderWidth: 2,
                pointBackgroundColor: ptColors, pointBorderColor: ptColors,
                pointRadius: 4, fill: true, tension: 0.3, yAxisID: 'yTaux',
              },
            ]
          },
          options: {
            responsive: true, maintainAspectRatio: false,
            interaction: { mode: 'index', intersect: false },
            plugins: {
              subtitle: chartNote('Barres = contrôles et rebuts (axe de droite) ; courbe avec points = taux de conformité du mois (axe de gauche).', muted),
              legend: { labels: { color: muted, font: { family: "'IBM Plex Mono',monospace", size: 9 } } },
              tooltip: { backgroundColor: 'rgba(0,0,0,.85)' }
            },
            scales: {
              x:     { grid: { color: bdr }, ticks: { color: muted, font: { family: "'IBM Plex Mono'", size: 8 } }, title: chartAxis('Mois', muted) },
              yCQ:   { type: 'linear', position: 'right', grid: { drawOnChartArea: false },
                       ticks: { color: muted, font: { size: 8 } }, title: chartAxis('Nombre de pièces', muted) },
              yTaux: { type: 'linear', position: 'left', min: 0, max: 100, title: chartAxis('Conformité (%)', muted),
                       ticks: { color: muted, font: { size: 8 }, callback: v => v + '%' },
                       grid: { color: bdr } }
            }
          }
        });
      }
    }

    // ── Chart 2: NC par sévérité (donut) ────────────────────
    const sevEl = $('anq-chart-sev');
    if (sevEl) {
      const sevData = d.nc_par_severite || [];
      if (!sevData.length) {
        sevEl.innerHTML = '<div class="empty" style="color:var(--green);font-size:10px;font-family:\'IBM Plex Mono\',monospace;text-align:center;padding:1.5rem">✓ Aucune non-conformité</div>';
      } else {
        sevEl.innerHTML = '';
        const canvas = document.createElement('canvas');
        sevEl.appendChild(canvas);
        if (_anqChartSev) { _anqChartSev.destroy(); _anqChartSev = null; }
        const sevColors = { CRITIQUE: '#EF4444', MAJEURE: '#F59E0B', MINEURE: '#6B7280' };
        _anqChartSev = new Chart(canvas, {
          type: 'doughnut',
          data: {
            labels: sevData.map(s => s.severite || 'N/A'),
            datasets: [{
              data: sevData.map(s => parseInt(s.n || 0)),
              backgroundColor: sevData.map(s => (sevColors[s.severite] || '#6B7280') + 'CC'),
              borderColor: sevData.map(s => sevColors[s.severite] || '#6B7280'),
              borderWidth: 2,
            }]
          },
          options: {
            responsive: true, maintainAspectRatio: false, cutout: '65%',
            plugins: {
              subtitle: chartNote('Chaque part = nombre de non-conformités de cette sévérité.', _anCssVar('--text')),
              legend: { position: 'bottom', labels: { color: _anCssVar('--text'), font: { size: 9, family: "'IBM Plex Mono'" }, padding: 8 } },
              tooltip: { callbacks: { label: ctx => ` ${ctx.label}: ${ctx.raw} NC` } }
            }
          }
        });
      }
    }

    // ── Types de défauts ─────────────────────────────────────
    const defEl = $('anq-defauts');
    if (defEl) {
      const defauts = d.defauts || [];
      if (!defauts.length) {
        defEl.innerHTML = '<div class="empty" style="color:var(--muted);font-size:10px;padding:1rem">Aucune non-conformité enregistrée</div>';
      } else {
        const maxD = Math.max(...defauts.map(x => parseInt(x.n || 0)), 1);
        defEl.innerHTML = defauts.map(x =>
          anBarRow(x.type_defaut || '—', parseInt(x.n || 0), maxD, 'var(--red)', ' cas')
        ).join('');
      }
    }

    // ── Rebuts par produit ────────────────────────────────────
    const rEl = $('anq-rebuts');
    if (rEl) {
      const rebuts = d.rebuts_produit || [];
      if (!rebuts.length) {
        rEl.innerHTML = '<div class="empty" style="color:var(--muted);font-size:10px;padding:1rem">Aucun rebut enregistré</div>';
      } else {
        const maxR = Math.max(...rebuts.map(x => parseInt(x.total_rebut || 0)), 1);
        rEl.innerHTML = rebuts.map(x =>
          anBarRow(x.produit_nom || '—', parseInt(x.total_rebut || 0), maxR, '#F59E0B', ' pcs')
        ).join('');
      }
    }

    // ── Table NCs ouvertes ───────────────────────────────────
    const ncEl = $('anq-nc');
    if (ncEl) {
      if (!d.nc_ouvertes?.length) {
        ncEl.innerHTML = `<tr><td colspan="8" style="padding:1.5rem;text-align:center;color:var(--green);font-family:'IBM Plex Mono',monospace;font-size:10px">✓ Aucune non-conformité ouverte</td></tr>`;
      } else {
        ncEl.innerHTML = d.nc_ouvertes.map(nc => {
          const age     = parseInt(nc.age_jours || 0);
          const sla     = parseInt(nc.sla_target || 14);
          const overdue = nc.sla_overdue;
          const ageColor = overdue ? 'var(--red)' : age > sla * 0.7 ? '#F59E0B' : 'var(--muted)';
          const slaIcon  = overdue ? '🔴' : age > sla * 0.7 ? '🟡' : '🟢';
          return `<tr>
            <td><span class="of-num">${escapeHtml(nc.nc_numero || '—')}</span></td>
            <td style="color:var(--muted)">${escapeHtml(nc.of_numero || '—')}</td>
            <td style="max-width:120px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escapeHtml(nc.produit_nom || '—')}</td>
            <td style="font-size:10px">${escapeHtml(nc.type_defaut || '—')}</td>
            <td>${gravBadge(nc.gravite)}</td>
            <td style="color:var(--muted);font-size:10px">${escapeHtml(nc.resp_prenom ? nc.resp_prenom + ' ' + nc.resp_nom : '—')}</td>
            <td>
              ${slaIcon}
              <span style="font-family:'IBM Plex Mono',monospace;font-size:10px;color:${ageColor};font-weight:600">${age}j</span>
              <span style="font-size:8px;color:var(--muted)">/ ${sla}j</span>
            </td>
            <td style="color:var(--muted);font-size:10px;max-width:140px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escapeHtml(nc.action_corrective || '—')}</td>
          </tr>`;
        }).join('');
      }
    }

  } catch(e) { toast('Erreur analytics qualité: ' + e.message, 'err'); }
}

// ══════════════════════════════════════════════════════════
// MATÉRIAUX — Prix WAC & Historique
// ══════════════════════════════════════════════════════════
let _anMatChart = null, _anMatId = null, _anMats = [];

async function loadAnalyticsMateriaux() {
  _anMats = await api('/api/analytics/materiaux') || [];
  const sel = $('amat-select');
  if (sel) {
    const cur = sel.value;
    sel.innerHTML = '<option value="">— Sélectionner un matériau —</option>' +
      _anMats.map(m => `<option value="${m.id}">${m.code ? m.code + ' — ' : ''}${escapeHtml(m.nom)} (${escapeHtml(m.unite)})</option>`).join('');
    if (cur) sel.value = cur;
  }
  const kpisEl = $('amat-kpis');
  if (kpisEl && !_anMatId) {
    kpisEl.innerHTML =
      anKpiCard('Matériaux actifs', _anMats.length, 'En catalogue', 'b') +
      anKpiCard('Valeur stock totale',
        fmtTND(_anMats.reduce((s,m) => s + parseFloat(m.stock_value || 0), 0)) + ' TND',
        'Valorisé au WAC', '') +
      anKpiCard('Avec WAC calculé',
        _anMats.filter(m => parseFloat(m.prix_wac) > 0).length,
        'Matériaux réceptionnés', 'g') +
      anKpiCard('Stock critique',
        _anMats.filter(m => parseFloat(m.stock_actuel) <= parseFloat(m.stock_minimum || 0) && parseFloat(m.stock_minimum || 0) > 0).length,
        'Sous le minimum', '');
  }
  if (_anMatId) await _loadMatData(_anMatId);
}

async function selectMateriau(id) {
  _anMatId = parseInt(id) || null;
  if (_anMatId) {
    await _loadMatData(_anMatId);
  } else {
    if ($('amat-kpis')) $('amat-kpis').innerHTML = '';
    if ($('amat-table')) $('amat-table').innerHTML = '';
    if (_anMatChart) { _anMatChart.destroy(); _anMatChart = null; }
    await loadAnalyticsMateriaux();
  }
}

async function _loadMatData(id) {
  const kpisEl  = $('amat-kpis');
  const tableEl = $('amat-table');
  if (kpisEl)  kpisEl.innerHTML  = '<div style="color:var(--muted);font-size:11px;padding:.5rem">Chargement...</div>';
  if (tableEl) tableEl.innerHTML = '<div class="loading"><div class="spin"></div></div>';

  const data = await api(`/api/analytics/materiaux/${id}`);
  if (!data || data.error) {
    if (kpisEl) kpisEl.innerHTML = `<div style="color:var(--red);padding:.5rem">${data?.error || 'Erreur'}</div>`;
    return;
  }
  const { materiau, mouvements, stats } = data;

  // KPIs
  if (kpisEl) {
    const range = stats.prix_min > 0 ? `${stats.prix_min.toFixed(3)} – ${stats.prix_max.toFixed(3)} DT` : '—';
    const pctVar = stats.prix_min > 0
      ? ((stats.prix_max - stats.prix_min) / stats.prix_min * 100).toFixed(0) + '% variation'
      : 'Aucune variation';
    kpisEl.innerHTML =
      anKpiCard('Prix WAC actuel', stats.wac_actuel > 0 ? stats.wac_actuel.toFixed(4) + ' DT' : '—', 'Coût moyen pondéré', 'b') +
      anKpiCard('Dernier prix achat', stats.prix_last > 0 ? stats.prix_last.toFixed(3) + ' DT' : '—', 'Dernière réception') +
      anKpiCard('Fourchette prix', range, pctVar) +
      anKpiCard('Valeur stock', fmtTND(stats.stock_value) + ' DT',
        `Stock: ${materiau.stock_actuel} ${materiau.unite}`, '') +
      anKpiCard('Réceptions', stats.nb_entrees, `${stats.nb_sorties} sorties`, stats.nb_entrees > 0 ? 'g' : '');
  }

  // Chart
  _renderMatChart(mouvements);

  // Table
  if (tableEl) {
    if (!mouvements.length) {
      tableEl.innerHTML = '<div style="padding:1.5rem;text-align:center;color:var(--muted);font-size:11px">Aucun mouvement enregistré</div>';
      return;
    }
    const rows = [...mouvements].reverse().slice(0, 100);
    tableEl.innerHTML = `<table style="width:100%;border-collapse:collapse">
      <thead><tr style="background:var(--bg3)">
        ${['DATE','TYPE','QTÉ','PRIX UNIT.','WAC','STOCK','VAL. STOCK','DOCUMENT'].map(h =>
          `<th style="padding:.4rem .6rem;font-family:'IBM Plex Mono',monospace;font-size:8px;letter-spacing:1px;color:var(--muted);text-align:left;border-bottom:1px solid var(--border)">${h}</th>`
        ).join('')}
      </tr></thead>
      <tbody>
        ${rows.map(mv => {
          const isE = mv.type === 'ENTREE';
          const col = isE ? 'var(--green)' : mv.type === 'SORTIE' ? 'var(--red)' : 'var(--muted)';
          return `<tr style="border-bottom:1px solid var(--border)">
            <td style="padding:.3rem .6rem;font-family:'IBM Plex Mono',monospace;font-size:9px;color:var(--muted)">${mv.date}</td>
            <td style="padding:.3rem .6rem">
              <span style="font-family:'IBM Plex Mono',monospace;font-size:8px;color:${col};background:${col}18;border:1px solid ${col}44;padding:1px 6px;border-radius:10px">${mv.type}</span>
            </td>
            <td style="padding:.3rem .6rem;font-family:'IBM Plex Mono',monospace;font-size:10px;color:${col};font-weight:600">${isE ? '+' : ''}${mv.quantite}</td>
            <td style="padding:.3rem .6rem;font-family:'IBM Plex Mono',monospace;font-size:10px;color:var(--text)">${mv.prix_unitaire > 0 ? mv.prix_unitaire.toFixed(3) + ' DT' : '—'}</td>
            <td style="padding:.3rem .6rem;font-family:'IBM Plex Mono',monospace;font-size:10px;color:var(--accent)">${mv.wac > 0 ? mv.wac.toFixed(4) + ' DT' : '—'}</td>
            <td style="padding:.3rem .6rem;font-family:'IBM Plex Mono',monospace;font-size:10px;color:var(--text)">${mv.stock}</td>
            <td style="padding:.3rem .6rem;font-family:'IBM Plex Mono',monospace;font-size:10px;color:var(--muted)">${mv.stock_value.toFixed(2)} DT</td>
            <td style="padding:.3rem .6rem;font-size:10px;color:var(--muted)">${escapeHtml(mv.reference || mv.motif || '—')}</td>
          </tr>`;
        }).join('')}
      </tbody>
    </table>`;
  }
}

function _renderMatChart(mouvements) {
  const canvas = $('amat-chart');
  if (!canvas) return;
  if (_anMatChart) { _anMatChart.destroy(); _anMatChart = null; }
  if (!mouvements.length) return;

  const labels    = mouvements.map(m => m.date);
  const stockData = mouvements.map(m => m.stock);
  const wacData   = mouvements.map(m => m.wac > 0 ? m.wac : null);
  const priceData = mouvements.map(m => m.prix_unitaire > 0 ? m.prix_unitaire : null);

  const text  = _anCssVar('--text')   || '#e5e7eb';
  const muted = _anCssVar('--muted')  || '#6b7280';
  const bdr   = _anCssVar('--border') || '#1f2937';

  _anMatChart = new Chart(canvas, {
    data: {
      labels,
      datasets: [
        {
          type: 'bar', label: 'Stock',
          data: stockData,
          backgroundColor: 'rgba(59,130,246,.2)',
          borderColor: 'rgba(59,130,246,.5)',
          borderWidth: 1,
          yAxisID: 'yStock',
        },
        {
          type: 'line', label: 'Prix réception',
          data: priceData,
          borderColor: '#22C55E', backgroundColor: 'rgba(34,197,94,.1)',
          pointRadius: 5, pointBackgroundColor: '#22C55E',
          borderWidth: 2, spanGaps: false, yAxisID: 'yPrix',
        },
        {
          type: 'line', label: 'WAC (PMP)',
          data: wacData,
          borderColor: '#D42B2B', backgroundColor: 'transparent',
          borderWidth: 2, borderDash: [5, 3],
          pointRadius: 2, tension: 0.35, yAxisID: 'yPrix',
        },
      ]
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        subtitle: chartNote('Barres = stock (axe de droite) ; points verts = prix payé à chaque réception ; ligne pointillée rouge = prix moyen pondéré (PMP).', muted),
        legend: { labels: { color: text, font: { family: "'IBM Plex Mono',monospace", size: 10 } } },
        tooltip: {
          backgroundColor: 'rgba(0,0,0,.85)',
          callbacks: {
            label: ctx => {
              if (ctx.raw === null) return null;
              if (ctx.datasetIndex === 0) return ` Stock: ${ctx.raw}`;
              return ` ${ctx.dataset.label}: ${Number(ctx.raw).toFixed(4)} DT`;
            }
          }
        }
      },
      scales: {
        x: {
          ticks: { color: muted, font: { family: "'IBM Plex Mono'", size: 9 }, maxRotation: 45 },
          grid: { color: bdr },
          title: chartAxis('Date', muted)
        },
        yPrix: {
          type: 'linear', position: 'left',
          ticks: { color: muted, font: { family: "'IBM Plex Mono'", size: 9 }, callback: v => v.toFixed(3) + ' DT' },
          grid: { color: bdr },
          title: { display: true, text: 'Prix (DT)', color: muted, font: { size: 9 } }
        },
        yStock: {
          type: 'linear', position: 'right',
          ticks: { color: muted, font: { family: "'IBM Plex Mono'", size: 9 } },
          grid: { drawOnChartArea: false },
          title: { display: true, text: 'Stock', color: muted, font: { size: 9 } }
        }
      }
    }
  });
}

// ══════════════════════════════════════════════════════════
// FOURNISSEURS SCORECARD
// ══════════════════════════════════════════════════════════
async function loadAnalyticsFournisseurs() {
  const kpisEl  = $('afour-kpis');
  const tableEl = $('afour-table');
  if (!kpisEl) return;
  kpisEl.innerHTML  = '<div class="loading"><div class="spin"></div></div>';
  if (tableEl) tableEl.innerHTML = '<div class="loading"><div class="spin"></div></div>';
  const periode = $('afour-periode')?.value || '365';
  try {
    const data = await api(`/api/analytics/fournisseurs?periode=${periode}`) || [];
    const rows = Array.isArray(data) ? data : (data.fournisseurs || []);

    const totalFourns = rows.length;
    const avgDel  = rows.length ? (rows.reduce((s,r) => s + parseFloat(r.taux_livraison_pct||0), 0) / rows.length).toFixed(1) : 0;
    const avgLead = rows.length ? (rows.reduce((s,r) => s + parseFloat(r.delai_moyen_jours||0), 0) / rows.length).toFixed(1) : 0;
    kpisEl.innerHTML =
      anKpiCard('Fournisseurs actifs', totalFourns, 'avec commandes', '') +
      anKpiCard('Taux livraison moy.', avgDel + '%', 'dans les délais', 'g') +
      anKpiCard('Délai moyen', avgLead + 'j', 'lead time', 'b');

    if (!rows.length) { tableEl.innerHTML = '<div class="empty">Aucune donnée fournisseur</div>'; return; }

    const SCORE_COLOR = s => s >= 80 ? 'var(--green)' : s >= 60 ? '#F59E0B' : 'var(--red)';
    tableEl.innerHTML = `<table class="tw"><thead><tr>
      <th>Fournisseur</th><th>Score</th><th>Livraison</th><th>Délai moy.</th><th>Var. prix</th><th>Taux NC</th><th>Cmdes</th>
    </tr></thead><tbody>${rows.map(r => {
      const score = parseFloat(r.score || r.taux_livraison_pct || 0).toFixed(0);
      const color = SCORE_COLOR(parseFloat(score));
      const varPrix = parseFloat(r.variance_prix_pct || 0);
      const fname = escapeJs(r.fournisseur || '');
      return `<tr style="cursor:pointer" onclick="openFourPanel('${fname}')" title="Voir les BCs de ce fournisseur">
        <td><strong style="color:var(--accent)">${escapeHtml(r.fournisseur || '—')}</strong> <span style="font-size:9px;color:var(--muted)">↗</span></td>
        <td><span style="font-family:'IBM Plex Mono',monospace;font-weight:700;color:${color}">${score}%</span></td>
        <td><span style="color:${SCORE_COLOR(parseFloat(r.taux_livraison_pct||0))}">${parseFloat(r.taux_livraison_pct||0).toFixed(1)}%</span></td>
        <td style="font-family:'IBM Plex Mono',monospace">${parseFloat(r.delai_moyen_jours||0).toFixed(1)} j</td>
        <td style="font-family:'IBM Plex Mono',monospace;color:${varPrix > 5 ? 'var(--red)' : varPrix > 2 ? '#F59E0B' : 'var(--muted)'}">
          ${varPrix > 0 ? '+' : ''}${varPrix.toFixed(1)}%
        </td>
        <td style="font-family:'IBM Plex Mono',monospace;color:${parseFloat(r.taux_nc_pct||0) > 5 ? 'var(--red)' : 'var(--muted)'}">
          ${parseFloat(r.taux_nc_pct||0).toFixed(1)}%
        </td>
        <td style="font-family:'IBM Plex Mono',monospace">${r.nb_commandes || 0}</td>
      </tr>`;
    }).join('')}</tbody></table>`;
  } catch(e) {
    kpisEl.innerHTML  = `<div class="empty">Erreur: ${e.message}</div>`;
    tableEl.innerHTML = '';
  }
}

// ══════════════════════════════════════════════════════════
// FOURNISSEUR DRILL-DOWN PANEL
// ══════════════════════════════════════════════════════════

async function openFourPanel(fournisseur) {
  const panel   = $('four-panel');
  const overlay = $('four-panel-overlay');
  const title   = $('four-panel-title');
  const kpisEl  = $('four-panel-kpis');
  const body    = $('four-panel-body');
  if (!panel) return;

  title.textContent = fournisseur;
  kpisEl.innerHTML  = '<div style="font-size:10px;color:var(--muted)">Chargement…</div>';
  body.innerHTML    = '<div class="loading"><div class="spin"></div></div>';
  panel.style.display   = 'flex';
  overlay.style.display = 'block';

  try {
    const bcs = await api(`/api/analytics/fournisseurs/${encodeURIComponent(fournisseur)}/bcs`) || [];

    // KPI strip
    const total     = bcs.length;
    const complets  = bcs.filter(b => b.bc_statut === 'RECU' || b.bc_statut === 'RECU_PARTIEL').length;
    const enCours   = bcs.filter(b => !['RECU','RECU_PARTIEL','ANNULE','CANCELLED'].includes(b.bc_statut)).length;
    const montant   = bcs.reduce((s, b) => s + parseFloat(b.montant_recu || 0), 0);

    kpisEl.innerHTML = [
      ['BCs total',      total,                        ''],
      ['Reçus',          complets,                     'var(--green)'],
      ['En cours',       enCours,                      enCours ? 'var(--accent)' : ''],
      ['Montant reçu',   fmtTND(montant) + ' DT',      'var(--accent)'],
    ].map(([lbl, val, color]) => `
      <div style="background:var(--bg2);border:1px solid var(--border);border-radius:6px;padding:.4rem .75rem;min-width:90px">
        <div style="font-size:9px;color:var(--muted);font-family:'IBM Plex Mono',monospace">${lbl}</div>
        <div style="font-size:13px;font-weight:700;color:${color || 'var(--text)'};font-family:'IBM Plex Mono',monospace">${val}</div>
      </div>`).join('');

    if (!bcs.length) {
      body.innerHTML = '<div class="empty">Aucun BC trouvé pour ce fournisseur</div>';
      return;
    }

    const STATUT_BADGE = {
      DRAFT:        'b-draft', CREATION: 'b-draft',
      ENVOYE:       'b-inprogress',
      RECU_PARTIEL: 'b-inprogress',
      RECU:         'b-completed',
      ANNULE:       'b-cancelled', CANCELLED: 'b-cancelled',
    };

    body.innerHTML = bcs.map(bc => {
      const lignesHtml = (bc.lignes || []).map(l =>
        `<div style="font-size:10px;padding:2px 0;color:var(--muted)">
           • ${l.materiau_nom || l.description || '—'} — ${l.quantite} ${l.unite || ''}
         </div>`
      ).join('') || '<div style="font-size:10px;color:var(--muted)">Aucune ligne</div>';

      const receptions = (() => {
        try { return JSON.parse(bc.receptions || 'null') || []; } catch { return []; }
      })();
      const recsHtml = receptions.map(r =>
        `<div style="font-size:10px;color:var(--muted);display:flex;gap:.5rem">
           <span class="badge ${STATUT_BADGE[r.statut] || 'b-draft'}" style="font-size:8px">${r.statut}</span>
           <span>${escapeHtml(r.numero)}</span>
           <span>${r.date_reception ? new Date(r.date_reception).toLocaleDateString('fr-FR') : '—'}</span>
         </div>`
      ).join('');

      return `<div style="background:var(--bg2);border:1px solid var(--border);border-radius:8px;padding:.75rem;margin-bottom:.75rem">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:.5rem">
          <div>
            <span style="font-family:'IBM Plex Mono',monospace;font-weight:700;font-size:12px">${escapeHtml(bc.bc_numero)}</span>
            <span class="badge ${STATUT_BADGE[bc.bc_statut] || 'b-draft'}" style="margin-left:.5rem;font-size:9px">${bc.bc_statut}</span>
          </div>
          <span style="font-size:10px;color:var(--muted)">${bc.created_at ? new Date(bc.created_at).toLocaleDateString('fr-FR') : '—'}</span>
        </div>
        <div style="margin-bottom:.4rem">${lignesHtml}</div>
        ${receptions.length ? `<div style="margin-top:.5rem;padding-top:.5rem;border-top:1px solid var(--border)">${recsHtml}</div>` : ''}
        ${parseFloat(bc.montant_recu) > 0
          ? `<div style="margin-top:.4rem;font-family:'IBM Plex Mono',monospace;font-size:10px;color:var(--green)">
               Reçu: ${fmtTND(bc.montant_recu)} DT
             </div>` : ''}
      </div>`;
    }).join('');

  } catch(e) {
    body.innerHTML = `<div class="empty">Erreur: ${e.message}</div>`;
  }
}

function closeFourPanel() {
  const panel   = $('four-panel');
  const overlay = $('four-panel-overlay');
  if (panel)   panel.style.display   = 'none';
  if (overlay) overlay.style.display = 'none';
}

// ══════════════════════════════════════════════════════════
// CASH FLOW
// ══════════════════════════════════════════════════════════
let _acfChart = null;
async function loadAnalyticsCashflow() {
  const kpisEl  = $('acf-kpis');
  const tableEl = $('acf-table');
  const chartEl = document.getElementById('acf-chart');
  if (!kpisEl) return;
  kpisEl.innerHTML  = '<div class="loading"><div class="spin"></div></div>';
  if (tableEl) tableEl.innerHTML = '<div class="loading"><div class="spin"></div></div>';
  const periode = $('acf-periode')?.value || '90';
  try {
    const data = await api(`/api/analytics/cashflow?periode=${periode}`) || {};
    const summary = data.summary || {};
    const flux    = data.flux    || [];

    kpisEl.innerHTML =
      anKpiCard('Total sorties', parseFloat(summary.total_sorties||0).toFixed(3) + ' DT', 'paiements fournisseurs', 'r') +
      anKpiCard('Total entrées', parseFloat(summary.total_entrees||0).toFixed(3) + ' DT', 'encaissements clients', 'g') +
      anKpiCard('Solde net', parseFloat(summary.solde_net||0).toFixed(3) + ' DT', 'entrées − sorties', 'b') +
      anKpiCard('En attente', parseFloat(summary.en_attente||0).toFixed(3) + ' DT', 'FAs/BCs à régler', 'o');

    // Chart.js cashflow bar chart
    if (chartEl && typeof Chart !== 'undefined') {
      if (_acfChart) { _acfChart.destroy(); _acfChart = null; }
      const text = _anCssVar('--text'), muted = _anCssVar('--muted'), bdr = _anCssVar('--border');
      const weeks   = [...new Set(flux.map(f => f.semaine || f.date || f.mois))].slice(-12);
      const sorties = weeks.map(w => { const r = flux.find(f => (f.semaine||f.date||f.mois) === w && f.type === 'SORTIE'); return parseFloat(r?.montant || 0); });
      const entrees = weeks.map(w => { const r = flux.find(f => (f.semaine||f.date||f.mois) === w && f.type === 'ENTREE'); return parseFloat(r?.montant || 0); });
      _acfChart = new Chart(chartEl.getContext('2d'), {
        type: 'bar',
        data: {
          labels: weeks,
          datasets: [
            { label: 'Sorties', data: sorties, backgroundColor: 'rgba(212,43,43,.7)', borderRadius: 3 },
            { label: 'Entrées', data: entrees, backgroundColor: 'rgba(22,163,74,.7)',  borderRadius: 3 },
          ]
        },
        options: {
          responsive: true, maintainAspectRatio: false,
          interaction: { mode: 'index', intersect: false },
          plugins: {
            subtitle: chartNote('Barres rouges = sorties d’argent, barres vertes = entrées d’argent, par semaine.', muted),
            legend: { labels: { color: text, font: { family: "'IBM Plex Mono',monospace", size: 10 } } },
            tooltip: { backgroundColor: 'rgba(0,0,0,.85)', callbacks: { label: ctx => ` ${ctx.dataset.label}: ${ctx.raw.toFixed(3)} DT` } }
          },
          scales: {
            x: { ticks: { color: muted, font: { size: 9 }, maxRotation: 45 }, grid: { color: bdr }, title: chartAxis('Semaine', muted) },
            y: { ticks: { color: muted, font: { size: 9 }, callback: v => v.toFixed(0) + ' DT' }, grid: { color: bdr }, title: chartAxis('Montant (DT)', muted) }
          }
        }
      });
    }

    if (!flux.length) { tableEl.innerHTML = '<div class="empty">Aucun flux sur 90 jours</div>'; return; }
    tableEl.innerHTML = `<table class="tw"><thead><tr>
      <th>Date</th><th>Type</th><th>Document</th><th>Fournisseur/Client</th><th>Montant DT</th><th>Statut</th>
    </tr></thead><tbody>${flux.map(f => `<tr>
      <td style="font-size:10px">${f.date ? new Date(f.date).toLocaleDateString('fr-FR') : '—'}</td>
      <td>${f.type === 'SORTIE' ? '<span class="badge b-urgent">↓ SORTIE</span>' : '<span class="badge b-completed">↑ ENTRÉE</span>'}</td>
      <td style="font-family:'IBM Plex Mono',monospace;font-size:10px">${escapeHtml(f.numero || '—')}</td>
      <td style="font-size:11px">${escapeHtml(f.tiers || '—')}</td>
      <td style="font-family:'IBM Plex Mono',monospace;font-weight:600;color:${f.type==='SORTIE'?'var(--red)':'var(--green)'}">
        ${f.type==='SORTIE'?'−':'+'}${parseFloat(f.montant||0).toFixed(3)}
      </td>
      <td><span class="badge b-draft" style="font-size:9px">${f.statut||'—'}</span></td>
    </tr>`).join('')}</tbody></table>`;
  } catch(e) {
    kpisEl.innerHTML  = `<div class="empty">Erreur: ${e.message}</div>`;
    tableEl.innerHTML = '';
  }
}

// ══════════════════════════════════════════════════════════
// OEE — Overall Equipment Effectiveness
// ══════════════════════════════════════════════════════════
async function loadAnalyticsOEE() {
  const kpisEl  = $('aoee-kpis');
  const tableEl = $('aoee-table');
  if (!kpisEl) return;
  kpisEl.innerHTML  = '<div class="loading"><div class="spin"></div></div>';
  if (tableEl) tableEl.innerHTML = '<div class="loading"><div class="spin"></div></div>';
  const periode = $('aoee-periode')?.value || '30';
  try {
    const data = await api(`/api/analytics/oee?periode=${periode}`) || {};
    const rows    = Array.isArray(data) ? data : (data.machines || []);
    const summary = data.summary || {};

    const avgOEE  = rows.length ? (rows.reduce((s,r) => s + parseFloat(r.oee_pct||0), 0) / rows.length).toFixed(1) : 0;
    const avgDispo = rows.length ? (rows.reduce((s,r) => s + parseFloat(r.disponibilite_pct||0), 0) / rows.length).toFixed(1) : 0;
    const pannes  = rows.reduce((s,r) => s + parseInt(r.pannes||0), 0);
    kpisEl.innerHTML =
      anKpiCard('OEE moyen', avgOEE + '%', 'parc machines', avgOEE >= 85 ? 'g' : avgOEE >= 65 ? 'b' : 'r') +
      anKpiCard('Disponibilité', avgDispo + '%', 'moyenne', avgDispo >= 90 ? 'g' : 'o') +
      anKpiCard('Pannes (12m)', pannes, 'total enregistrées', pannes > 20 ? 'r' : '') +
      anKpiCard('Machines', rows.length, 'avec données OEE', '');

    if (!rows.length) { tableEl.innerHTML = '<div class="empty">Aucune donnée OEE disponible</div>'; return; }
    const OEE_COLOR = v => v >= 85 ? 'var(--green)' : v >= 65 ? '#F59E0B' : 'var(--red)';
    tableEl.innerHTML = `<table class="tw"><thead><tr>
      <th>Machine</th><th>OEE</th><th>Disponibilité</th><th>Pannes</th><th>Maintenances</th><th>Ops complètes</th>
    </tr></thead><tbody>${rows.map(r => {
      const oee   = parseFloat(r.oee_pct || r.disponibilite_pct || 0);
      const dispo = parseFloat(r.disponibilite_pct || 0);
      return `<tr>
        <td><strong>${escapeHtml(r.machine_nom || r.nom || '—')}</strong></td>
        <td>
          <div style="display:flex;align-items:center;gap:.5rem">
            <div style="flex:1;height:5px;background:var(--bg3);border-radius:3px;overflow:hidden;min-width:60px">
              <div style="width:${Math.min(oee,100)}%;height:100%;background:${OEE_COLOR(oee)};border-radius:3px"></div>
            </div>
            <span style="font-family:'IBM Plex Mono',monospace;font-size:10px;font-weight:700;color:${OEE_COLOR(oee)}">${oee.toFixed(1)}%</span>
          </div>
        </td>
        <td style="font-family:'IBM Plex Mono',monospace;color:${OEE_COLOR(dispo)}">${dispo.toFixed(1)}%</td>
        <td style="font-family:'IBM Plex Mono',monospace;color:${parseInt(r.pannes||0)>5?'var(--red)':'var(--muted)'}">${escapeHtml(r.pannes || 0)}</td>
        <td style="font-family:'IBM Plex Mono',monospace">${r.nb_maintenances || 0}</td>
        <td style="font-family:'IBM Plex Mono',monospace">${escapeHtml(r.ops_completes || 0)}</td>
      </tr>`;
    }).join('')}</tbody></table>`;
  } catch(e) {
    kpisEl.innerHTML  = `<div class="empty">Erreur: ${e.message}</div>`;
    tableEl.innerHTML = '';
  }
}

// ══════════════════════════════════════════════════════════
// ══════════════════════════════════════════════════════════
// HELPERS — MoM delta tag + KPI card with delta
// ══════════════════════════════════════════════════════════

function deltaTag(val, invert = false, unit = '%') {
  if (val === null || val === undefined) return '';
  const isPos = val >= 0;
  const isGood = invert ? !isPos : isPos;
  const color = isGood ? 'var(--green)' : 'var(--red)';
  const arrow = isPos ? '▲' : '▼';
  const abs = Math.abs(val);
  const display = unit === 'pts' ? `${abs} pts` : `${abs}%`;
  return `<span style="font-size:9px;color:${color};font-family:'IBM Plex Mono',monospace;display:block;margin-top:2px;font-weight:600">${arrow} ${display} vs M-1</span>`;
}

function renderMoMStrip(elId, items) {
  const el = $(elId);
  if (!el) return;
  el.innerHTML = `<div style="display:flex;flex-wrap:wrap;gap:.5rem;padding:.6rem 1rem;background:var(--bg3);border-radius:6px;margin-bottom:.75rem;align-items:center">
    <span style="font-size:9px;color:var(--muted);font-family:'IBM Plex Mono',monospace;letter-spacing:.8px;margin-right:.25rem">M vs M-1</span>
    ${items.map(it => {
      if (it.delta === null || it.delta === undefined) return '';
      const isPos = it.delta >= 0;
      const isGood = it.invert ? !isPos : isPos;
      const color = isGood ? 'var(--green)' : 'var(--red)';
      const arrow = isPos ? '▲' : '▼';
      const abs = Math.abs(it.delta);
      const display = it.unit === 'pts' ? `${abs} pts` : `${abs}%`;
      return `<span style="font-size:10px;color:var(--text);background:var(--bg);border:1px solid var(--border);border-radius:4px;padding:2px 8px;font-family:'IBM Plex Mono',monospace">
        <span style="color:var(--muted);font-size:9px">${escapeHtml(it.label)}: </span>
        <span style="color:${color};font-weight:700">${arrow} ${display}</span>
      </span>`;
    }).filter(Boolean).join('')}
  </div>`;
}

// ══════════════════════════════════════════════════════════
// E — BUSINESS INTELLIGENCE DASHBOARD
// ══════════════════════════════════════════════════════════
let _abizChart = null;

async function loadAnalyticsBusiness() {
  try {
    const [d, mom] = await Promise.all([
      api('/api/analytics/business'),
      api('/api/analytics/mom'),
    ]);
    if (!d) return;

    const fmtM = v => parseFloat(v || 0).toLocaleString('fr-TN', { minimumFractionDigits: 3, maximumFractionDigits: 3 });
    const prodMom = mom?.production || {};

    // ── KPIs ──────────────────────────────────────────────
    $('abiz-kpis').innerHTML =
      `<div class="kpi b"><div class="kpi-lbl">CA YTD</div><div class="kpi-val">${fmtM(d.revenue_ytd)} <span style="font-size:11px">TND</span></div><div class="kpi-det">${d.nb_ofs_ytd} OFs terminés${deltaTag(prodMom.completes_delta)}</div></div>` +
      `<div class="kpi ${d.marge_pct_ytd >= 20 ? 'g' : d.marge_pct_ytd >= 10 ? 'a' : ''}"><div class="kpi-lbl">Marge brute</div><div class="kpi-val">${fmtM(d.marge_ytd)} <span style="font-size:11px">TND</span></div><div class="kpi-det">${parseFloat(d.marge_pct_ytd || 0).toFixed(1)}% du CA</div></div>` +
      `<div class="kpi"><div class="kpi-lbl">Coûts YTD</div><div class="kpi-val">${fmtM(d.cout_ytd)} <span style="font-size:11px">TND</span></div><div class="kpi-det">Matières + MO estimés</div></div>` +
      `<div class="kpi a"><div class="kpi-lbl">Pipeline</div><div class="kpi-val">${fmtM(d.pipeline_value)} <span style="font-size:11px">TND</span></div><div class="kpi-det">${d.pipeline_count} OFs en cours</div></div>` +
      `<div class="kpi b"><div class="kpi-lbl">CA ce mois</div><div class="kpi-val">${fmtM(d.revenue_mois)} <span style="font-size:11px">TND</span></div><div class="kpi-det">${d.nb_ofs_mois} OFs livrés</div></div>`;

    // ── Projections ────────────────────────────────────────
    $('abiz-projections').innerHTML =
      anKpiCard('Proj. hebdo',   fmtM(d.projection_hebdo)   + ' TND', 'Basée sur avg 3 mois', 'b') +
      anKpiCard('Proj. mensuelle', fmtM(d.projection_mensuelle) + ' TND', 'Tendance actuelle', 'b') +
      anKpiCard('Proj. annuelle',  fmtM(d.projection_annuelle)  + ' TND', 'Extrapolation linéaire', 'a');

    // ── Revenue vs Costs Chart ─────────────────────────────
    const chartEl = $('abiz-chart');
    if (chartEl && typeof Chart !== 'undefined') {
      if (_abizChart) { _abizChart.destroy(); _abizChart = null; }
      const text = _anCssVar('--text'), muted = _anCssVar('--muted'), bdr = _anCssVar('--border');
      const rev  = d.revenue_mensuel  || [];
      const dep  = d.depenses_mensuel || [];
      const allMonths = [...new Set([...rev.map(r => r.mois), ...dep.map(r => r.mois)])].sort();
      const revMap = Object.fromEntries(rev.map(r => [r.mois, parseFloat(r.montant || 0)]));
      const depMap = Object.fromEntries(dep.map(r => [r.mois, parseFloat(r.montant || 0)]));
      const labels = allMonths.map(m => m.slice(0, 7));
      const revData = allMonths.map(m => revMap[m] || 0);
      const depData = allMonths.map(m => depMap[m] || 0);
      const margeData = allMonths.map(m => (revMap[m] || 0) - (depMap[m] || 0));
      _abizChart = new Chart(chartEl.getContext('2d'), {
        data: {
          labels,
          datasets: [
            { type: 'bar',  label: 'CA',     data: revData,   backgroundColor: 'rgba(59,130,246,.5)', borderRadius: 3 },
            { type: 'bar',  label: 'Coûts',  data: depData,   backgroundColor: 'rgba(212,43,43,.5)',  borderRadius: 3 },
            { type: 'line', label: 'Marge',  data: margeData, borderColor: '#22C55E', backgroundColor: 'rgba(34,197,94,.1)',
              borderWidth: 2, pointRadius: 3, fill: true, tension: 0.3 },
          ]
        },
        options: {
          responsive: true, maintainAspectRatio: false,
          interaction: { mode: 'index', intersect: false },
          plugins: {
            subtitle: chartNote('Barres bleues = chiffre d’affaires, barres rouges = coûts ; courbe verte avec points = marge, pour chaque mois.', muted),
            legend: { labels: { color: text, font: { family: "'IBM Plex Mono',monospace", size: 9 }, boxWidth: 10 } },
            tooltip: { backgroundColor: 'rgba(0,0,0,.85)', callbacks: { label: ctx => ` ${ctx.dataset.label}: ${parseFloat(ctx.raw||0).toFixed(3)} TND` } }
          },
          scales: {
            x: { ticks: { color: muted, font: { size: 8 }, maxRotation: 45 }, grid: { color: bdr }, title: chartAxis('Mois', muted) },
            y: { ticks: { color: muted, font: { size: 8 }, callback: v => v.toFixed(0) }, grid: { color: bdr }, beginAtZero: true, title: chartAxis('Montant (TND)', muted) }
          }
        }
      });
    } else if (chartEl) {
      chartEl.innerHTML = '<div class="empty">Chart.js requis</div>';
    }

    // ── Top products ───────────────────────────────────────
    const prodEl = $('abiz-products');
    if (prodEl) {
      const prods = d.top_produits || [];
      if (!prods.length) {
        prodEl.innerHTML = '<div class="empty">Aucun OF terminé avec snapshot</div>';
      } else {
        const maxCA = Math.max(...prods.map(p => parseFloat(p.ca_total || 0)), 1);
        prodEl.innerHTML = prods.map(p => {
          const ca = parseFloat(p.ca_total || 0);
          const mg = parseFloat(p.marge_moy_pct || 0);
          const pct = Math.max(Math.round(ca / maxCA * 100), 3);
          const mgColor = mg >= 20 ? 'var(--green)' : mg >= 10 ? '#F59E0B' : 'var(--red)';
          return `<div style="padding:.55rem 1rem;border-bottom:1px solid var(--border)">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:3px">
              <span style="font-size:11px;font-weight:500;color:var(--text)">${escapeHtml(p.nom)}</span>
              <span style="font-family:'IBM Plex Mono',monospace;font-size:9px;color:${mgColor};font-weight:700">${mg.toFixed(1)}% marge</span>
            </div>
            <div style="display:flex;align-items:center;gap:.5rem">
              <div style="flex:1;height:4px;background:var(--bg3);border-radius:2px">
                <div style="width:${pct}%;height:100%;background:var(--accent);border-radius:2px"></div>
              </div>
              <span style="font-family:'IBM Plex Mono',monospace;font-size:9px;color:var(--muted)">${fmtM(ca)} TND</span>
            </div>
          </div>`;
        }).join('');
      }
    }

  } catch(e) { toast('Erreur Business: ' + e.message, 'err'); }
}

// ══════════════════════════════════════════════════════════
// F — SMART ALERTS CENTER
// ══════════════════════════════════════════════════════════
async function loadAnalyticsAlerts() {
  const listEl  = $('aal-list');
  const stockEl = $('aal-stock');
  const kpisEl  = $('aal-kpis');
  if (!listEl) return;
  listEl.innerHTML  = '<div class="loading"><div class="spin"></div></div>';
  if (stockEl) stockEl.innerHTML = '<div class="loading"><div class="spin"></div></div>';

  try {
    const d = await api('/api/analytics/alerts');
    if (!d) return;

    const LEVEL_COLOR = { CRITIQUE: 'var(--red)', ATTENTION: '#F59E0B', INFO: 'var(--blue)' };
    const LEVEL_BG    = { CRITIQUE: 'rgba(212,43,43,.08)', ATTENTION: 'rgba(245,158,11,.08)', INFO: 'rgba(59,130,246,.08)' };
    const CAT_ICON    = { STOCK: '📦', PRODUCTION: '🏭', QUALITE: '🎯', ACHATS: '🛒', FOURNISSEUR: '🏪' };

    // KPI strip
    if (kpisEl) {
      kpisEl.innerHTML =
        `<div class="kpi ${escapeHtml(d.critique > 0 ? '' : 'g')}"><div class="kpi-lbl">Critiques</div><div class="kpi-val" style="color:var(--red)">${escapeHtml(d.critique)}</div><div class="kpi-det">Action immédiate</div></div>` +
        `<div class="kpi ${escapeHtml(d.attention > 0 ? 'a' : 'g')}"><div class="kpi-lbl">Attention</div><div class="kpi-val" style="color:#F59E0B">${escapeHtml(d.attention)}</div><div class="kpi-det">À surveiller</div></div>` +
        `<div class="kpi b"><div class="kpi-lbl">Info</div><div class="kpi-val">${escapeHtml(d.info || 0)}</div><div class="kpi-det">Informatif</div></div>` +
        `<div class="kpi ${d.total === 0 ? 'g' : ''}"><div class="kpi-lbl">Total alertes</div><div class="kpi-val">${d.total}</div><div class="kpi-det">Tous modules</div></div>`;
    }

    // Alert list
    const alerts = d.alerts || [];
    if (!alerts.length) {
      listEl.innerHTML = `<div style="padding:2rem;text-align:center;color:var(--green);font-family:'IBM Plex Mono',monospace;font-size:12px">✓ Aucune alerte active — tout est nominal</div>`;
    } else {
      listEl.innerHTML = alerts.map(a => {
        const color = LEVEL_COLOR[a.level] || 'var(--muted)';
        const bg    = LEVEL_BG[a.level] || 'transparent';
        const icon  = CAT_ICON[a.category] || '📋';
        return `<div style="border-left:3px solid ${color};background:${bg};border-radius:0 6px 6px 0;padding:.7rem 1rem;margin-bottom:.5rem">
          <div style="display:flex;align-items:center;gap:.5rem;margin-bottom:3px;flex-wrap:wrap">
            <span>${icon}</span>
            <span style="font-size:9px;font-family:'IBM Plex Mono',monospace;color:${color};font-weight:700;background:${color}22;padding:1px 6px;border-radius:3px">${a.level}</span>
            <span style="font-size:9px;color:var(--muted);font-family:'IBM Plex Mono',monospace">${escapeHtml(a.category)}</span>
            <button class="btn btn-ghost" style="margin-left:auto;font-size:9px;padding:2px 8px;color:var(--accent)"
              onclick="navigate('${a.action_link}')">${escapeHtml(a.action)} →</button>
          </div>
          <div style="font-size:12px;font-weight:600;color:var(--text);margin-bottom:2px">${escapeHtml(a.title)}</div>
          <div style="font-size:10px;color:var(--muted)">${a.message}</div>
        </div>`;
      }).join('');
    }

    // Predictive stock table
    if (stockEl) {
      const preds = d.stock_predictions || [];
      if (!preds.length) {
        stockEl.innerHTML = '<div class="empty">Aucune donnée de consommation (30 derniers jours)</div>';
      } else {
        stockEl.innerHTML = `<table style="width:100%;border-collapse:collapse;font-size:10px">
          <thead><tr style="background:var(--bg3)">
            ${['Matériau','Stock','Minimum','Conso/j','Jours restants'].map(h =>
              `<th style="padding:.4rem .6rem;font-family:'IBM Plex Mono',monospace;font-size:8px;letter-spacing:.8px;color:var(--muted);text-align:left;border-bottom:1px solid var(--border)">${h}</th>`
            ).join('')}
          </tr></thead>
          <tbody>${preds.map(p => {
            const days = p.days_remaining !== null && p.days_remaining !== undefined ? parseFloat(p.days_remaining) : null;
            const color = days === null ? 'var(--muted)' : days <= 3 ? 'var(--red)' : days <= 7 ? '#F59E0B' : days <= 14 ? 'var(--accent)' : 'var(--green)';
            const daysLabel = days === null ? '∞' : `${Math.round(days)}j`;
            const conso = parseFloat(p.avg_daily_consumption || 0);
            const stockAct = parseFloat(p.stock_actuel || 0);
            const stockMin = parseFloat(p.stock_minimum || 0);
            const stockPct = stockMin > 0 ? Math.min(Math.round(stockAct / stockMin * 100), 200) : 100;
            const barColor = stockPct <= 100 ? 'var(--red)' : stockPct < 150 ? '#F59E0B' : 'var(--green)';
            return `<tr style="border-bottom:1px solid var(--border)">
              <td style="padding:.4rem .6rem;color:var(--text);font-weight:500">${escapeHtml(p.nom)}</td>
              <td style="padding:.4rem .6rem">
                <div style="display:flex;align-items:center;gap:.4rem">
                  <div style="width:40px;height:4px;background:var(--bg3);border-radius:2px">
                    <div style="width:${Math.min(stockPct/2,100)}%;height:100%;background:${barColor};border-radius:2px"></div>
                  </div>
                  <span style="font-family:'IBM Plex Mono',monospace;font-size:9px">${stockAct} ${escapeHtml(p.unite)}</span>
                </div>
              </td>
              <td style="padding:.4rem .6rem;font-family:'IBM Plex Mono',monospace;color:var(--muted)">${stockMin} ${escapeHtml(p.unite)}</td>
              <td style="padding:.4rem .6rem;font-family:'IBM Plex Mono',monospace;color:var(--muted)">${conso > 0 ? conso.toFixed(2) : '—'}</td>
              <td style="padding:.4rem .6rem">
                <span style="font-family:'IBM Plex Mono',monospace;font-weight:700;color:${color};font-size:12px">${daysLabel}</span>
              </td>
            </tr>`;
          }).join('')}</tbody>
        </table>`;
      }
    }

  } catch(e) { toast('Erreur alertes: ' + e.message, 'err'); }
}

// ══════════════════════════════════════════════════════════
// MoM OVERLAY — appended to existing section loaders
// ══════════════════════════════════════════════════════════
async function _appendMoMProduction() {
  try {
    const mom = await api('/api/analytics/mom');
    const p = mom?.production || {};
    renderMoMStrip('anp-mom', [
      { label: 'OFs créés',  delta: p.total_delta },
      { label: 'Terminés',   delta: p.completes_delta },
      { label: 'Retards',    delta: p.retards_delta, invert: true },
    ]);
  } catch(e) {}
}

async function _appendMoMAchats() {
  try {
    const mom = await api('/api/analytics/mom');
    const a = mom?.achats || {};
    renderMoMStrip('ana-mom', [
      { label: 'Dépenses', delta: a.depenses_delta, invert: true },
    ]);
  } catch(e) {}
}

async function _appendMoMQualite() {
  try {
    const mom = await api('/api/analytics/mom');
    const q2 = mom?.qualite || {};
    renderMoMStrip('anq-mom', [
      { label: 'Conformité', delta: q2.taux_delta, unit: 'pts' },
      { label: 'Rebuts',     delta: q2.rebuts_delta, invert: true },
    ]);
  } catch(e) {}
}

async function _appendMoMOperateurs() {
  try {
    const mom = await api('/api/analytics/mom');
    const o = mom?.operateurs || {};
    renderMoMStrip('ano-mom', [
      { label: 'Opérations', delta: o.ops_delta },
    ]);
  } catch(e) {}
}

// Wrap existing loaders to append MoM strips after they complete
const _origLoadProd = loadAnalyticsProduction;
loadAnalyticsProduction = async function() { await _origLoadProd(); _appendMoMProduction(); };

const _origLoadAchats = loadAnalyticsAchats;
loadAnalyticsAchats = async function() { await _origLoadAchats(); _appendMoMAchats(); };

const _origLoadQualite = loadAnalyticsQualite;
loadAnalyticsQualite = async function() { await _origLoadQualite(); _appendMoMQualite(); };

const _origLoadOps = loadAnalyticsOperateurs;
loadAnalyticsOperateurs = async function() { await _origLoadOps(); _appendMoMOperateurs(); };

// ══════════════════════════════════════════════════════════
// PAGE LOADERS
// ══════════════════════════════════════════════════════════
window.pageLoaders = window.pageLoaders || {};
window.pageLoaders['analytics-production']    = loadAnalyticsProduction;
window.pageLoaders['analytics-achats']        = loadAnalyticsAchats;
window.pageLoaders['analytics-operateurs']    = loadAnalyticsOperateurs;
window.pageLoaders['analytics-qualite']       = loadAnalyticsQualite;
window.pageLoaders['analytics-materiaux']     = loadAnalyticsMateriaux;
window.pageLoaders['analytics-fournisseurs']  = loadAnalyticsFournisseurs;
window.pageLoaders['analytics-cashflow']      = loadAnalyticsCashflow;
window.pageLoaders['analytics-oee']          = loadAnalyticsOEE;
window.pageLoaders['analytics-alerts']        = loadAnalyticsAlerts;
window.pageLoaders['analytics-business']      = loadAnalyticsBusiness;

// Auto-sync: reload the active analytics page when the browser tab regains focus
(function _analyticsAutoSync() {
  const ANALYTICS_PAGES = new Set([
    'analytics-production','analytics-achats','analytics-operateurs','analytics-qualite',
    'analytics-materiaux','analytics-fournisseurs','analytics-cashflow','analytics-oee',
    'analytics-alerts','analytics-business',
  ]);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    const activePage = document.querySelector('.page.active')?.id?.replace('page-', '');
    if (activePage && ANALYTICS_PAGES.has(activePage) && window.pageLoaders[activePage]) {
      window.pageLoaders[activePage]();
    }
  });
})();

// ══════════════════════════════════════════════════════════
// DOCUMENT TRACEABILITY PANEL
// ══════════════════════════════════════════════════════════
function closeTracePanel() {
  const p = document.getElementById('trace-panel');
  if (p) { p.style.display = 'none'; }
}

async function openTracePanel(entityType, entityId, entityNumero) {
  const panel    = document.getElementById('trace-panel');
  const titleEl  = document.getElementById('trace-panel-title');
  const bodyEl   = document.getElementById('trace-panel-body');
  if (!panel) return;

  panel.style.display = 'flex';
  titleEl.textContent = `${entityType} — ${entityNumero || entityId}`;
  bodyEl.innerHTML    = '<div class="loading"><div class="spin"></div></div>';

  try {
    const data = await api(`/api/analytics/traceabilite/${entityType.toLowerCase()}/${entityId}`);
    const links = data.links || data || [];
    if (!links.length) {
      bodyEl.innerHTML = '<div class="empty" style="margin:2rem auto">Aucun document lié trouvé</div>';
      return;
    }

    const TYPE_ICON = { OF:'🏭', DA:'📝', BC:'📄', BR:'📦', FA:'💰', BL:'🚚', NC:'⚠️', QC:'🎯', LC:'🏦' };
    const TYPE_COLOR = { OF:'var(--accent)', DA:'var(--blue)', BC:'var(--green)', BR:'#F59E0B', FA:'var(--red)', BL:'var(--muted)', NC:'#F59E0B', QC:'var(--green)', LC:'var(--blue)' };

    bodyEl.innerHTML = `
      <div style="font-size:9px;font-family:'IBM Plex Mono',monospace;color:var(--muted);letter-spacing:.8px;margin-bottom:1rem;text-transform:uppercase">
        ${links.length} document${links.length>1?'s':''} lié${links.length>1?'s':''}
      </div>
      ${links.map(l => {
        const icon  = TYPE_ICON[l.type?.toUpperCase()] || '📄';
        const color = TYPE_COLOR[l.type?.toUpperCase()] || 'var(--text)';
        return `<div style="border:1px solid var(--border);border-radius:6px;padding:.75rem 1rem;margin-bottom:.6rem;
            background:var(--bg2);cursor:pointer;transition:border-color .15s"
            onmouseenter="this.style.borderColor=color" onmouseleave="this.style.borderColor='var(--border)'">
          <div style="display:flex;align-items:center;gap:.6rem;margin-bottom:.3rem">
            <span style="font-size:16px">${icon}</span>
            <span style="font-family:'IBM Plex Mono',monospace;font-size:11px;font-weight:700;color:${color}">${escapeHtml(l.numero || l.id)}</span>
            <span style="font-size:8px;font-family:'IBM Plex Mono',monospace;color:var(--muted);margin-left:auto;
              background:var(--bg3);border:1px solid var(--border);padding:1px 6px;border-radius:3px">${(l.type||'').toUpperCase()}</span>
          </div>
          <div style="display:flex;gap:1rem;font-size:10px;color:var(--muted);flex-wrap:wrap">
            ${l.statut ? `<span>Statut: <strong style="color:var(--text)">${l.statut}</strong></span>` : ''}
            ${l.date   ? `<span>${new Date(l.date).toLocaleDateString('fr-FR')}</span>` : ''}
            ${l.montant ? `<span style="font-family:'IBM Plex Mono',monospace;color:var(--accent)">${parseFloat(l.montant).toFixed(3)} DT</span>` : ''}
            ${l.tiers  ? `<span>${escapeHtml(l.tiers)}</span>` : ''}
          </div>
          ${l.description ? `<div style="font-size:10px;color:var(--muted);margin-top:.3rem;font-style:italic">${escapeHtml(l.description)}</div>` : ''}
        </div>`;
      }).join('')}
    `;
  } catch(e) {
    bodyEl.innerHTML = `<div class="empty" style="color:var(--red)">Erreur: ${e.message}</div>`;
  }
}