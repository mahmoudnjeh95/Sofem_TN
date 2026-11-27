// ── inventory.js — SOFEM MES v6.0 ────────────────────────

let _inventoryState = {
  period: 'month',
  year: '',
  month: '',
  search: '',
};

function ensureInventoryStateDefaults() {
  const now = new Date();
  if (!_inventoryState.year) _inventoryState.year = String(now.getFullYear());
  if (!_inventoryState.month) {
    _inventoryState.month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  }
  if ($('inventory-year')) $('inventory-year').value = _inventoryState.year;
  if ($('inventory-month') && (_inventoryState.period === 'week' || _inventoryState.period === 'month')) {
    $('inventory-month').value = _inventoryState.month;
  }
  if ($('inventory-period')) $('inventory-period').value = _inventoryState.period;
  if ($('inventory-search')) $('inventory-search').value = _inventoryState.search;
}

function setInventoryPeriod(period) {
  _inventoryState.period = period || 'month';
  loadInventory();
}

function setInventoryMonth(value) {
  _inventoryState.month = value || '';
  if (value) {
    _inventoryState.year = value.split('-')[0] || _inventoryState.year;
    if ($('inventory-year')) $('inventory-year').value = _inventoryState.year;
  }
  loadInventory();
}

function setInventoryYear(value) {
  _inventoryState.year = value || '';
  loadInventory();
}

function setInventorySearch(value) {
  _inventoryState.search = value || '';
  loadInventory();
}

if (!window.setInventoryPeriod) window.setInventoryPeriod = setInventoryPeriod;
if (!window.setInventoryMonth) window.setInventoryMonth = setInventoryMonth;
if (!window.setInventoryYear) window.setInventoryYear = setInventoryYear;
if (!window.setInventorySearch) window.setInventorySearch = setInventorySearch;
if (!window.printInventoryReport) window.printInventoryReport = printInventoryReport;
if (!window.openInventoryMovement) window.openInventoryMovement = openInventoryMovement;

function inventoryQueryParams() {
  const params = new URLSearchParams();
  params.set('period', _inventoryState.period || 'month');
  if (_inventoryState.year) params.set('year', _inventoryState.year);
  if (_inventoryState.month && (_inventoryState.period === 'week' || _inventoryState.period === 'month')) {
    const [year, month] = _inventoryState.month.split('-');
    if (year) params.set('year', year);
    if (month) params.set('month', month);
  }
  if (_inventoryState.search) params.set('search', _inventoryState.search);
  return params.toString();
}

function formatInventoryScope(scopeLabel) {
  if (scopeLabel) return scopeLabel;
  if (_inventoryState.period === 'week') return 'Vue hebdomadaire';
  if (_inventoryState.period === 'year') return 'Vue annuelle';
  return 'Vue mensuelle';
}

function inventoryKpi(lbl, val, sub, accent='') {
  return `<div class="kpi${accent ? ` ${accent}` : ''}"><div class="kpi-lbl">${lbl}</div><div class="kpi-val">${val}</div><div class="kpi-det">${sub}</div></div>`;
}

function inventoryBar(label, value, maxValue, color, unit='') {
  const pct = maxValue > 0 ? Math.min(Math.round(value / maxValue * 100), 100) : 0;
  return `<div style="display:flex;align-items:center;gap:.75rem;padding:.5rem .75rem;border-bottom:1px solid var(--border);background:var(--bg3)">
    <span style="font-size:11px;width:130px;flex-shrink:0;color:var(--text);overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${label}</span>
    <div style="flex:1;height:5px;background:var(--border);border-radius:999px;overflow:hidden"><div style="width:${pct}%;height:100%;background:${color};border-radius:999px"></div></div>
    <span style="font-family:'IBM Plex Mono',monospace;font-size:10px;color:var(--muted);width:80px;text-align:right;flex-shrink:0">${value}${unit}</span>
  </div>`;
}

function inventoryTypeBadge(type) {
  return type === 'ENTREE'
    ? '<span class="badge b-completed">↑ ENTRÉE</span>'
    : '<span class="badge b-urgent">↓ SORTIE</span>';
}

function openInventoryMovement(materialId) {
  if ($('mv-mat')) {
    $('mv-mat').value = String(materialId || '');
  }
  openModal('m-mv');
}

function printInventoryReport() {
  const source = $('inventory-print-source');
  if (!source) return;
  const scope = $('inventory-scope-label')?.textContent || formatInventoryScope();
  const printWindow = window.open('', '_blank');
  if (!printWindow) return;

  printWindow.document.write('<html><head><title>Rapport inventaire</title>');
  printWindow.document.write('<style>body{font-family:Arial,sans-serif;margin:1.2cm;color:#111827}');
  printWindow.document.write('.head{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #111827;padding-bottom:.75rem;margin-bottom:1rem}');
  printWindow.document.write('.title{font-size:20px;font-weight:700}.meta{font-size:11px;color:#6b7280}');
  printWindow.document.write('.kpi-grid{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:.6rem}');
  printWindow.document.write('.kpi{border:1px solid #d1d5db;border-radius:10px;padding:.7rem .8rem} .kpi-lbl{font-size:10px;color:#6b7280;text-transform:uppercase} .kpi-val{font-size:20px;font-weight:700}.kpi-det{font-size:11px;color:#6b7280}');
  printWindow.document.write('.card{border:1px solid #d1d5db;border-radius:12px;padding:.85rem 1rem;margin-top:1rem}');
  printWindow.document.write('table{width:100%;border-collapse:collapse;margin-top:.75rem;font-size:11px} th,td{border:1px solid #d1d5db;padding:.35rem .45rem;text-align:left;vertical-align:top} th{background:#f3f4f6}');
  printWindow.document.write('.bar-w{height:6px;background:#e5e7eb;border-radius:999px;overflow:hidden}.bar-f{height:100%;border-radius:999px}.d{background:#dc2626}.w{background:#d97706}.ok{background:#16a34a}');
  printWindow.document.write('</style></head><body>');
  printWindow.document.write(`<div class="head"><div><div class="title">Rapport inventaire</div><div class="meta">${scope}</div></div><div class="meta">Généré le ${new Date().toLocaleString('fr-FR')}</div></div>`);
  printWindow.document.write(`<div class="kpi-grid">${$('inventory-kpis')?.innerHTML || ''}</div>`);
  printWindow.document.write(`<div class="card"><h3 style="margin:0 0 .6rem 0;font-size:14px">Vue période</h3>${$('inventory-timeline')?.innerHTML || ''}</div>`);
  printWindow.document.write(`<div class="card"><h3 style="margin:0 0 .6rem 0;font-size:14px">Matériaux critiques</h3>${$('inventory-alerts')?.innerHTML || ''}</div>`);
  printWindow.document.write(`<div class="card"><h3 style="margin:0 0 .6rem 0;font-size:14px">Mouvements récents</h3><table><thead><tr><th>Type</th><th>Matériau</th><th>Qté</th><th>Avant</th><th>Après</th><th>OF</th><th>Date</th></tr></thead><tbody>${$('inventory-movements')?.innerHTML || ''}</tbody></table></div>`);
  printWindow.document.write('</body></html>');
  printWindow.document.close();
  printWindow.focus();
  printWindow.print();
}

async function loadInventory(queryString = '') {
  try {
    // If filter params provided, update state (for filter bar integration)
    if (queryString) {
      const params = new URLSearchParams(queryString);
      const search = params.get('search');
      const period = params.get('period');
      if (search !== null) _inventoryState.search = search;
      if (period !== null) _inventoryState.period = period;
    }
    
    ensureInventoryStateDefaults();
    const [dashboardResult, procurementResult, lotsResult, reorderResult] = await Promise.allSettled([
      api(`/api/inventory/dashboard?${inventoryQueryParams()}`),
      api('/api/inventory/procurement'),
      api('/api/inventory/lots'),
      api('/api/inventory/reorder-suggestions'),
    ]);
    const d = dashboardResult.status === 'fulfilled' ? dashboardResult.value : null;
    const procurement = procurementResult.status === 'fulfilled' ? procurementResult.value : {};
    const lots = lotsResult.status === 'fulfilled' ? lotsResult.value : [];
    const reorderSuggestions = reorderResult.status === 'fulfilled' ? reorderResult.value : [];
    if (!d) return;

    if ($('inventory-scope-label')) $('inventory-scope-label').textContent = d.scope_label || '';
    if ($('inventory-period-label')) $('inventory-period-label').textContent = formatInventoryScope(d.scope_label);

    const summary = d.summary || {};
    const materialsCount = parseInt(summary.materials || 0);
    const alertsCount = parseInt(summary.alerts || 0);
    const lowStockCount = parseInt(summary.low_stock || 0);
    const valueTotal = parseFloat(summary.value_total || 0);
    const mouvementCount = parseInt(summary.mouvements || 0);

    if ($('inventory-kpis')) {
      $('inventory-kpis').innerHTML =
        inventoryKpi('Matériaux', materialsCount, 'Références actives', materialsCount ? 'b' : 'g') +
        inventoryKpi('Alertes', alertsCount, 'Sous minimum', alertsCount ? 'a' : 'g') +
        inventoryKpi('Bas stock', lowStockCount, '< 150% du minimum', lowStockCount ? 'o' : 'g') +
        inventoryKpi('Valeur stock', `${Math.round(valueTotal)} DT`, 'Valorisation actuelle', 'g') +
        inventoryKpi('Mouvements', mouvementCount, 'Sur la période', mouvementCount ? 'b' : 'g');
    }

    if ($('inventory-summary')) {
      const labels = [
        ['Période', d.scope_label || '—'],
        ['Entrées', summary.entree_qty || 0],
        ['Sorties', summary.sortie_qty || 0],
        ['Net', summary.net_qty || 0],
        ['Matériaux touchés', summary.materiaux_mouvements || 0],
      ];
      $('inventory-summary').innerHTML = labels.map(([label, value]) => `<span class="badge b-draft" style="font-size:10px">${label}: <strong>${value}</strong></span>`).join('');
    }

    if ($('inventory-alerts')) {
      const alerts = d.alerts_list || [];
      if (!alerts.length) {
        $('inventory-alerts').innerHTML = '<div class="empty">✓ Aucun matériau critique</div>';
      } else {
        $('inventory-alerts').innerHTML = alerts.map(mat => {
          const pct = parseFloat(mat.pct_stock || 0);
          return `<div class="mat-item" style="margin-bottom:.5rem">
            <div style="flex:1;min-width:0">
              <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:4px">
                <span class="mat-name">${escapeHtml(mat.nom)}</span>
                <span class="badge b-urgent">ALERTE</span>
              </div>
              <div style="display:flex;align-items:center;gap:.5rem">
                <div class="bar-w"><div class="bar-f d" style="width:${Math.min(Math.max(pct / 2, 5), 100)}%"></div></div>
                <span class="mat-ref">${mat.stock_actuel} / ${mat.stock_minimum} ${escapeHtml(mat.unite)}</span>
              </div>
            </div>
          </div>`;
        }).join('');
      }
    }

    if ($('inventory-reorder-suggestions')) {
      const hints = reorderSuggestions || [];
      $('inventory-reorder-suggestions').innerHTML = hints.length
        ? hints.slice(0, 6).map(item => `<div class="mat-item" style="margin-bottom:.5rem"><div style="flex:1;min-width:0"><div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;gap:.5rem"><span class="mat-name">${escapeHtml(item.nom)}</span><span class="badge b-high">${item.suggested_qty} ${escapeHtml(item.unite)}</span></div><div style="font-size:9px;color:var(--muted);font-family:'IBM Plex Mono',monospace">Seuil: ${escapeHtml(item.reorder_point || item.stock_minimum || '—')} · Stock: ${item.stock_actuel}</div></div></div>`).join('')
        : '<div class="empty">Aucune suggestion</div>';
    }

    if ($('inventory-top-movers')) {
      const movers = d.top_movers || [];
      $('inventory-top-movers').innerHTML = movers.length
        ? movers.map(m => inventoryBar(m.nom, parseInt(m.mouvements || 0), Math.max(...movers.map(x => parseInt(x.mouvements || 0)), 1), 'var(--blue)', ' mvts')).join('')
        : '<div class="empty">Aucun mouvement sur la période</div>';
    }

    if ($('inventory-requisitions')) {
      const requisitions = procurement.requisitions || [];
      $('inventory-requisitions').innerHTML = requisitions.length
        ? requisitions.map(da => `<div class="mat-item" style="margin-bottom:.5rem"><div style="flex:1;min-width:0"><div style="display:flex;justify-content:space-between;gap:.5rem;align-items:center;margin-bottom:4px"><span class="of-num">${escapeHtml(da.da_numero)}</span><span class="badge b-draft">${da.statut}</span></div><div style="font-size:11px;color:var(--text);font-weight:500">${escapeHtml(da.materiau_nom || da.description || '—')}</div><div style="font-size:9px;color:var(--muted);font-family:'IBM Plex Mono',monospace">${da.quantite} ${escapeHtml(da.unite)} · ${escapeHtml(da.demandeur_nom || '—')}</div></div></div>`).join('')
        : '<div class="empty">Aucune DA récente</div>';
    }

    if ($('inventory-lots')) {
      const lotsList = lots || [];
      $('inventory-lots').innerHTML = lotsList.length
        ? lotsList.map(lot => `<div class="mat-item" style="margin-bottom:.5rem"><div style="flex:1;min-width:0"><div style="display:flex;justify-content:space-between;gap:.5rem;align-items:center;margin-bottom:4px"><span class="of-num">${escapeHtml(lot.lot_number)}</span><span class="badge b-completed">LOT</span></div><div style="font-size:11px;color:var(--text);font-weight:500">${escapeHtml(lot.materiau_nom || '—')}</div><div style="font-size:9px;color:var(--muted);font-family:'IBM Plex Mono',monospace">Qté ${escapeHtml(lot.quantity)} ${escapeHtml(lot.unite || '')} · ${lot.location || '—'}</div></div></div>`).join('')
        : '<div class="empty">Aucun lot enregistré</div>';
    }

    if ($('inventory-purchase-orders')) {
      const orders = procurement.purchase_orders || [];
      $('inventory-purchase-orders').innerHTML = orders.length
        ? orders.map(bc => `<div class="mat-item" style="margin-bottom:.5rem"><div style="flex:1;min-width:0"><div style="display:flex;justify-content:space-between;gap:.5rem;align-items:center;margin-bottom:4px"><span class="of-num">${escapeHtml(bc.bc_numero)}</span><span class="badge b-normal">${bc.statut}</span></div><div style="font-size:11px;color:var(--text);font-weight:500">${escapeHtml(bc.fournisseur || '—')}</div><div style="font-size:9px;color:var(--muted);font-family:'IBM Plex Mono',monospace">${bc.ligne_count || 0} lignes · ${bc.quantite_totale || 0} qté</div></div></div>`).join('')
        : '<div class="empty">Aucun BC récent</div>';
    }

    if ($('inventory-receipts')) {
      const receiptsList = procurement.receipts || [];
      $('inventory-receipts').innerHTML = receiptsList.length
        ? receiptsList.map(br => `<div class="mat-item" style="margin-bottom:.5rem"><div style="flex:1;min-width:0"><div style="display:flex;justify-content:space-between;gap:.5rem;align-items:center;margin-bottom:4px"><span class="of-num">${escapeHtml(br.br_numero)}</span><span class="badge ${br.posted_to_stock ? 'b-completed' : 'b-high'}">${br.posted_to_stock ? 'POSTÉ' : 'EN ATTENTE'}</span></div><div style="font-size:11px;color:var(--text);font-weight:500">${escapeHtml(br.fournisseur || '—')}</div><div style="font-size:9px;color:var(--muted);font-family:'IBM Plex Mono',monospace">${String(br.date_reception || br.created_at || '').slice(0,10)} · ${escapeHtml(br.warehouse_location || '—')}</div></div></div>`).join('')
        : '<div class="empty">Aucune réception récente</div>';
    }

    if ($('inventory-materials')) {
      const rows = d.materials || [];
      $('inventory-materials').innerHTML = rows.length
        ? rows.map(mat => {
            const pct = parseFloat(mat.pct_stock || 0);
            const color = pct <= 100 ? 'var(--red)' : pct < 150 ? 'var(--accent)' : 'var(--green)';
            const badge = pct <= 100 ? '<span class="badge b-urgent">ALERTE</span>' : pct < 150 ? '<span class="badge b-high">BAS</span>' : '<span class="badge b-completed">OK</span>';
            return `<tr>
              <td><span class="of-num">${escapeHtml(mat.code)}</span></td>
              <td><strong>${escapeHtml(mat.nom)}</strong></td>
              <td style="font-family:'IBM Plex Mono',monospace">${mat.stock_actuel}</td>
              <td style="font-family:'IBM Plex Mono',monospace;color:var(--muted)">${mat.stock_minimum}</td>
              <td style="color:var(--muted)">${escapeHtml(mat.unite)}</td>
              <td style="font-family:'IBM Plex Mono',monospace;color:${color}">${Math.round(parseFloat(mat.valeur_stock || 0))} DT</td>
              <td style="font-size:10px;color:var(--muted)">${escapeHtml(mat.fournisseur || '—')}</td>
              <td>${badge} <span style="font-family:'IBM Plex Mono',monospace;font-size:9px;color:${color};margin-left:.35rem">${pct}%</span></td>
              <td style="display:flex;gap:3px;flex-wrap:wrap">
                <button class="fbtn" onclick="openInventoryMovement(${mat.id})" title="Mouvement">↕</button>
              </td>
            </tr>`;
          }).join('')
        : '<tr><td colspan="9" class="empty">Aucun matériau</td></tr>';
    }

    if ($('inventory-timeline')) {
      const timeline = d.timeline || [];
      if (!timeline.length) {
        $('inventory-timeline').innerHTML = '<div class="empty" style="padding:1rem">Aucun mouvement sur la période</div>';
      } else {
        const maxAbs = Math.max(...timeline.map(x => Math.max(Math.abs(parseFloat(x.entree_qty || 0)), Math.abs(parseFloat(x.sortie_qty || 0)), Math.abs(parseFloat(x.net_qty || 0)))), 1);
        $('inventory-timeline').innerHTML = timeline.map(row => {
          const entree = parseFloat(row.entree_qty || 0);
          const sortie = parseFloat(row.sortie_qty || 0);
          const net = parseFloat(row.net_qty || 0);
          const entPct = Math.max(Math.round(entree / maxAbs * 100), 3);
          const sorPct = Math.max(Math.round(sortie / maxAbs * 100), 3);
          const netPct = Math.max(Math.round(Math.abs(net) / maxAbs * 100), 3);
          const netColor = net >= 0 ? 'var(--green)' : 'var(--red)';
          return `<div class="report-card" style="padding:.85rem 1rem;border:1px solid var(--border);border-radius:12px;background:var(--bg2)">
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

    if ($('inventory-movements')) {
      const moves = d.movements || [];
      $('inventory-movements').innerHTML = moves.length
        ? moves.map(mv => `<tr>
            <td>${inventoryTypeBadge(mv.type)}</td>
            <td>${escapeHtml(mv.materiau_nom)}</td>
            <td style="font-family:'IBM Plex Mono',monospace">${mv.quantite} ${escapeHtml(mv.unite)}</td>
            <td style="font-family:'IBM Plex Mono',monospace;color:var(--muted)">${mv.stock_avant}</td>
            <td style="font-family:'IBM Plex Mono',monospace">${mv.stock_apres}</td>
            <td><span class="of-num">${escapeHtml(mv.of_numero || '—')}</span></td>
            <td style="font-family:'IBM Plex Mono',monospace;color:var(--muted)">${String(mv.created_at || '').slice(0, 16)}</td>
          </tr>`).join('')
        : '<tr><td colspan="7" class="empty">Aucun mouvement</td></tr>';
    }
  } catch (e) {
    toast('Erreur inventaire: ' + e.message, 'err');
  }
}
