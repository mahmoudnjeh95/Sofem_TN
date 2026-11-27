// ── operator_dashboard.js — SOFEM MES v6.0 ───────────────
// Routes to financial BI dashboard (ADMIN/MANAGER) or operator task view

async function loadOperatorDashboard() {
  try {
    const user = getUserInfo();
    const isAdmin = ['ADMIN','MANAGER','FINANCE'].includes(user.role);

    if (isAdmin) {
      await loadAdminBIDashboard(user);
    } else {
      const users = await api('/api/auth/users') || [];
      const me    = users.find(u => u.prenom === user.prenom && u.nom === user.nom);
      const opId  = me?.operateur_id;
      const [ofs, myPerf] = await Promise.all([
        api('/api/of?limit=100'),
        opId ? api(`/api/dashboard/operator/${opId}`) : Promise.resolve(null)
      ]);
      renderOperatorDashboard(user, ofs || [], myPerf, opId);
    }
  } catch(e) { toast('Erreur: '+e.message,'err'); }
}

// ────────────────────────────────────────────────────────────
// ADMIN / MANAGER — Business Intelligence Dashboard
// ────────────────────────────────────────────────────────────

async function loadAdminBIDashboard(user) {
  const el = $('opd-container');
  if (!el) return;

  el.innerHTML = `<div style="display:flex;align-items:center;gap:.75rem;padding:1.5rem;color:var(--muted)">
    <div class="spin"></div><span style="font-family:'IBM Plex Mono',monospace;font-size:11px">Chargement des données business...</span>
  </div>`;

  try {
    const [biz, ofs] = await Promise.all([
      api('/api/analytics/business'),
      api('/api/of?limit=200'),
    ]);
    renderAdminBIDashboard(user, biz || {}, ofs || []);
  } catch(e) {
    el.innerHTML = `<div style="padding:2rem;text-align:center;color:var(--red)">Erreur: ${e.message}</div>`;
  }
}

function renderAdminBIDashboard(user, biz, ofs) {
  const el = $('opd-container');
  if (!el) return;

  const fmt = v => parseFloat(v||0).toLocaleString('fr-TN',{minimumFractionDigits:3,maximumFractionDigits:3});
  const fmtK = v => {
    const n = parseFloat(v||0);
    if (n >= 1000000) return (n/1000000).toFixed(2) + ' M';
    if (n >= 1000) return (n/1000).toFixed(1) + ' K';
    return fmt(n);
  };

  const initials = (user.prenom?.[0]||'') + (user.nom?.[0]||'');
  const now = new Date();
  const dateStr = now.toLocaleDateString('fr-FR',{weekday:'long',day:'numeric',month:'long',year:'numeric'});

  // Financial KPIs
  const revYTD   = parseFloat(biz.revenue_ytd   || 0);
  const depYTD   = parseFloat(biz.depenses_ytd  || 0);
  const margeYTD = parseFloat(biz.marge_ytd     || 0);
  const margePct = parseFloat(biz.marge_pct_ytd || 0);
  const revMois  = parseFloat(biz.revenue_mois  || 0);
  const pipVal   = parseFloat(biz.pipeline_value|| 0);
  const projHebdo= parseFloat(biz.projection_hebdo || 0);
  const projMois = parseFloat(biz.projection_mensuelle || 0);
  const projAn   = parseFloat(biz.projection_annuelle  || 0);

  // OF stats
  const ofInProg = ofs.filter(o => o.statut === 'IN_PROGRESS').length;
  const ofDone   = ofs.filter(o => o.statut === 'COMPLETED').length;
  const ofUrgent = ofs.filter(o => o.priorite === 'URGENT' && o.statut === 'IN_PROGRESS').length;

  // Build revenue vs depenses monthly chart data (last 6 months)
  const revByMonth = {};
  (biz.revenue_mensuel || []).forEach(r => { revByMonth[r.mois] = { montant: parseFloat(r.montant||0), label: r.mois_label }; });
  const depByMonth = {};
  (biz.depenses_mensuel || []).forEach(r => { depByMonth[r.mois] = parseFloat(r.montant||0); });

  // Last 6 months keys
  const months6 = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    months6.push(d.toISOString().slice(0,7));
  }

  const maxChartVal = Math.max(
    ...months6.map(m => Math.max(revByMonth[m]?.montant || 0, depByMonth[m] || 0)), 1
  );

  const chartHTML = months6.map(m => {
    const rev = revByMonth[m]?.montant || 0;
    const dep = depByMonth[m] || 0;
    const marge = rev - dep;
    const revPct = Math.max(Math.round(rev / maxChartVal * 100), rev > 0 ? 2 : 0);
    const depPct = Math.max(Math.round(dep / maxChartVal * 100), dep > 0 ? 2 : 0);
    const lblRaw = revByMonth[m]?.label || m.slice(0,7);
    const lbl = m.slice(5); // MM
    const monthNames = ['','Jan','Fév','Mar','Avr','Mai','Jun','Jul','Aoû','Sep','Oct','Nov','Déc'];
    const mnLbl = monthNames[parseInt(lbl)] || lbl;
    return `<div style="display:flex;flex-direction:column;align-items:center;gap:4px;flex:1;min-width:0">
      <div style="width:100%;display:flex;flex-direction:column;gap:2px">
        <div style="width:${revPct}%;background:var(--green);border-radius:3px 3px 0 0;height:6px;transition:width .4s" title="CA: ${fmt(rev)} TND"></div>
        <div style="width:${depPct}%;background:var(--red);border-radius:0 0 3px 3px;height:6px;transition:width .4s" title="Dép: ${fmt(dep)} TND"></div>
      </div>
      <div style="font-size:9px;color:var(--muted);font-family:'IBM Plex Mono',monospace">${mnLbl}</div>
      ${marge > 0 ? `<div style="font-size:8px;color:var(--green);font-family:'IBM Plex Mono',monospace">+${fmtK(marge)}</div>` :
        marge < 0 ? `<div style="font-size:8px;color:var(--red);font-family:'IBM Plex Mono',monospace">${fmtK(marge)}</div>` :
        '<div style="font-size:8px;color:var(--muted)">—</div>'}
    </div>`;
  }).join('');

  // Top produits bars
  const topProd = (biz.top_produits || []).slice(0, 6);
  const maxCA = Math.max(...topProd.map(p => parseFloat(p.ca_total||0)), 1);
  const topProdHTML = topProd.length
    ? topProd.map(p => {
        const ca = parseFloat(p.ca_total||0);
        const pct = Math.round(ca / maxCA * 100);
        const mg = parseFloat(p.marge_moy_pct||0);
        return `<div style="margin-bottom:.6rem">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:3px">
            <span style="font-size:10px;font-weight:600;flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${escapeHtml(p.nom)}">${escapeHtml(p.nom)}</span>
            <div style="display:flex;gap:.4rem;align-items:center;flex-shrink:0;margin-left:.5rem">
              <span style="font-family:'IBM Plex Mono',monospace;font-size:10px;color:var(--accent)">${fmtK(ca)} TND</span>
              <span class="badge ${mg > 20 ? 'b-approved' : mg > 0 ? 'b-normal' : 'b-draft'}" style="font-size:8px">${mg.toFixed(1)}%</span>
            </div>
          </div>
          <div style="height:5px;background:var(--bg3);border-radius:3px;overflow:hidden">
            <div style="width:${pct}%;height:100%;background:linear-gradient(90deg,var(--accent),var(--blue));border-radius:3px"></div>
          </div>
          <div style="font-size:9px;color:var(--muted);margin-top:2px">${p.nb_ofs} OF · ${parseFloat(p.qte_totale||0).toFixed(0)} pcs</div>
        </div>`;
      }).join('')
    : '<div style="font-size:11px;color:var(--muted);text-align:center;padding:1rem">Aucune donnée disponible</div>';

  el.innerHTML = `
    <!-- HEADER -->
    <div style="display:flex;align-items:center;gap:1rem;margin-bottom:1.5rem;background:linear-gradient(135deg,rgba(var(--red-rgb,220,38,38),.08),rgba(46,124,184,.08));border:1px solid var(--border);border-radius:10px;padding:1.25rem">
      <div style="width:52px;height:52px;border-radius:50%;background:var(--red);display:flex;align-items:center;justify-content:center;font-family:'Bebas Neue',sans-serif;font-size:22px;color:#fff;flex-shrink:0">${initials}</div>
      <div style="flex:1">
        <div style="font-family:'Bebas Neue',sans-serif;font-size:24px;letter-spacing:2px">Tableau de Bord — <span style="color:var(--red)">${escapeHtml(user.prenom)} ${escapeHtml(user.nom)}</span></div>
        <div style="font-size:10px;color:var(--muted);font-family:'IBM Plex Mono',monospace">${dateStr} · <span style="color:var(--accent)">${user.role}</span></div>
      </div>
      <div style="display:flex;gap:.5rem;flex-wrap:wrap">
        <button class="btn btn-ghost btn-sm" onclick="loadAdminBIDashboard(getUserInfo())" style="font-size:10px">↺ Actualiser</button>
        <button class="btn btn-sm" onclick="navigate('analytics-achats')" style="font-size:10px">📊 Analytique</button>
      </div>
    </div>

    <!-- KPI STRIP — FINANCIER -->
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:.75rem;margin-bottom:1.5rem">
      ${_biKpi('CA ce mois', revMois > 0 ? fmtK(revMois)+' TND' : '—', 'Réalisé', revMois > 0 ? '#22c55e' : 'var(--muted)', '💰')}
      ${_biKpi('CA Année', revYTD > 0 ? fmtK(revYTD)+' TND' : '—', 'Exercice courant', 'var(--accent)', '📈')}
      ${_biKpi('Achats YTD', depYTD > 0 ? fmtK(depYTD)+' TND' : '—', 'Matières + fournitures', 'var(--red)', '💸')}
      ${_biKpi('Marge brute', margeYTD > 0 ? fmtK(margeYTD)+' TND' : '—', `Taux: ${margePct.toFixed(1)}%`, margeYTD > 0 ? '#22c55e' : 'var(--muted)', '📊')}
      ${_biKpi('Pipeline', pipVal > 0 ? fmtK(pipVal)+' TND' : '—', `${biz.pipeline_count||0} OFs en cours`, 'var(--blue)', '🔄')}
      ${_biKpi('OFs actifs', ofInProg, `${ofUrgent > 0 ? '🔴 '+ofUrgent+' urgents' : ofDone+' terminés'}`, ofUrgent > 0 ? 'var(--red)' : 'var(--text)', '🏭')}
    </div>

    <!-- ROW: CHART + PROJECTIONS -->
    <div style="display:grid;grid-template-columns:2fr 1fr;gap:1rem;margin-bottom:1.25rem">
      <div class="sec">
        <div class="sec-h">
          <div class="sec-title">CHIFFRE D'AFFAIRES <span class="ac">vs DÉPENSES</span></div>
          <div style="display:flex;gap:.75rem;font-size:9px;font-family:'IBM Plex Mono',monospace">
            <span style="color:var(--green)">■ CA</span>
            <span style="color:var(--red)">■ Achats</span>
          </div>
        </div>
        <div style="padding:.75rem 1.25rem">
          <div style="display:flex;gap:.5rem;align-items:flex-end;height:80px">
            ${chartHTML}
          </div>
          <div style="display:flex;justify-content:space-between;font-size:9px;color:var(--muted);margin-top:.5rem;font-family:'IBM Plex Mono',monospace">
            <span>6 derniers mois</span>
            <span>Max: ${fmtK(maxChartVal)} TND</span>
          </div>
        </div>
      </div>

      <div class="sec">
        <div class="sec-h"><div class="sec-title">PROJECTIONS <span class="ac">ESTIMÉES</span></div></div>
        <div style="padding:.75rem 1.25rem;display:flex;flex-direction:column;gap:.6rem">
          ${_projRow('Cette semaine', projHebdo, fmtK(projHebdo)+' TND', '#22c55e')}
          ${_projRow('Ce mois', projMois, fmtK(projMois)+' TND', 'var(--accent)')}
          ${_projRow('Cette année', projAn, fmtK(projAn)+' TND', 'var(--blue)')}
          <div style="font-size:9px;color:var(--muted);border-top:1px solid var(--border);padding-top:.4rem;font-family:'IBM Plex Mono',monospace">
            Basé sur la moyenne des 3 derniers mois
          </div>
        </div>
      </div>
    </div>

    <!-- ROW: TOP PRODUITS + PRODUCTION STATUS -->
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:1rem;margin-bottom:1.25rem">
      <div class="sec">
        <div class="sec-h"><div class="sec-title">TOP <span class="ac">PRODUITS</span></div><span style="font-size:9px;color:var(--muted)">12 derniers mois</span></div>
        <div style="padding:.75rem 1.25rem">${topProdHTML}</div>
      </div>

      <div class="sec">
        <div class="sec-h"><div class="sec-title">ÉTAT <span class="ac">PRODUCTION</span></div></div>
        <div style="padding:.75rem 1.25rem">
          ${_prodStatusSection(ofs)}
        </div>
      </div>
    </div>

    <!-- QUICK ACCESS -->
    <div class="sec">
      <div class="sec-h"><div class="sec-title">ACCÈS <span class="ac">RAPIDES</span></div></div>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(100px,1fr));gap:.5rem;padding:.75rem 1.25rem">
        ${[
          ['📋','Ordres de Fab.','orders'],
          ['📦','Achats','da'],
          ['📊','Analytique','analytics-achats'],
          ['🏭','Inventaire','materiaux'],
          ['✅','Qualité','qualite'],
          ['👥','Opérateurs','operateurs'],
          ['📅','Calendrier','calendar'],
          ['📡','Monitoring','monitor'],
        ].map(([icon,lbl,page]) => `
          <button onclick="navigate('${page}')"
            style="background:var(--bg3);border:1px solid var(--border);border-radius:8px;padding:.65rem .4rem;cursor:pointer;text-align:center;transition:all .15s"
            onmouseover="this.style.borderColor='var(--red)';this.style.background='var(--bg2)'"
            onmouseout="this.style.borderColor='var(--border)';this.style.background='var(--bg3)'">
            <div style="font-size:18px;margin-bottom:3px">${icon}</div>
            <div style="font-size:9px;font-family:'IBM Plex Mono',monospace;color:var(--muted);text-transform:uppercase;letter-spacing:.5px;line-height:1.2">${lbl}</div>
          </button>`).join('')}
      </div>
    </div>
  `;
}

function _biKpi(label, value, sub, color, icon) {
  return `<div style="background:var(--bg2);border:1px solid var(--border);border-radius:8px;padding:1rem;position:relative;overflow:hidden">
    <div style="position:absolute;top:.5rem;right:.75rem;font-size:22px;opacity:.15">${icon}</div>
    <div style="font-size:9px;font-weight:700;color:var(--muted);text-transform:uppercase;letter-spacing:.8px;margin-bottom:.4rem">${label}</div>
    <div style="font-family:'IBM Plex Mono',monospace;font-size:16px;font-weight:700;color:${color};line-height:1">${value}</div>
    <div style="font-size:9px;color:var(--muted);margin-top:.3rem">${sub}</div>
  </div>`;
}

function _projRow(label, value, display, color) {
  return `<div style="display:flex;justify-content:space-between;align-items:center;padding:.4rem .5rem;background:var(--bg3);border-radius:6px">
    <span style="font-size:11px;color:var(--muted)">${label}</span>
    <span style="font-family:'IBM Plex Mono',monospace;font-size:12px;font-weight:700;color:${value > 0 ? color : 'var(--muted)'}">${value > 0 ? display : '—'}</span>
  </div>`;
}

function _prodStatusSection(ofs) {
  const statuts = {
    IN_PROGRESS: { label:'En cours', color:'var(--blue)' },
    APPROVED:    { label:'Approuvés', color:'var(--green)' },
    DRAFT:       { label:'Brouillons', color:'var(--muted)' },
    COMPLETED:   { label:'Terminés', color:'var(--green)' },
  };
  const counts = {};
  ofs.forEach(o => { counts[o.statut] = (counts[o.statut]||0)+1; });
  const total = Math.max(Object.values(counts).reduce((a,b)=>a+b,0), 1);

  const urgentOFs = ofs.filter(o => o.priorite==='URGENT' && o.statut==='IN_PROGRESS').slice(0,4);

  return `
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:.4rem;margin-bottom:.75rem">
      ${Object.entries(statuts).map(([s, cfg]) => {
        const n = counts[s] || 0;
        return `<div style="background:var(--bg3);border-radius:6px;padding:.5rem .75rem;display:flex;justify-content:space-between;align-items:center">
          <span style="font-size:10px;color:var(--muted)">${escapeHtml(cfg.label)}</span>
          <span style="font-family:'IBM Plex Mono',monospace;font-size:14px;font-weight:700;color:${n>0?cfg.color:'var(--muted)'}">${n}</span>
        </div>`;
      }).join('')}
    </div>
    ${urgentOFs.length ? `
      <div style="font-size:9px;font-weight:700;color:var(--red);text-transform:uppercase;letter-spacing:.8px;margin-bottom:.4rem">🔴 Urgents</div>
      ${urgentOFs.map(o => `<div style="display:flex;justify-content:space-between;align-items:center;padding:.3rem .4rem;background:rgba(220,38,38,.07);border-radius:4px;margin-bottom:.25rem;border-left:2px solid var(--red)">
        <span class="of-num" style="font-size:9px">${escapeHtml(o.numero)}</span>
        <span style="font-size:10px;color:var(--muted);flex:1;margin-left:.5rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escapeHtml(o.produit_nom||'')}</span>
        <span style="font-size:9px;color:var(--muted)">${escapeHtml(o.client_nom||'')}</span>
      </div>`).join('')}
    ` : '<div style="text-align:center;font-size:11px;color:var(--green);padding:.75rem">✓ Aucun OF urgent</div>'}
  `;
}

// ────────────────────────────────────────────────────────────
// OPERATOR VIEW — Task-based (unchanged)
// ────────────────────────────────────────────────────────────

function renderOperatorDashboard(user, ofs, perf, opId) {
  const el = $('opd-container');
  if (!el) return;

  const myOFs = opId
    ? ofs.filter(of => of.operations?.some(op =>
        op.operateurs_ids?.includes(opId) && op.statut !== 'COMPLETED'
      ))
    : ofs.filter(of => of.statut === 'IN_PROGRESS');

  const urgent = myOFs.filter(o => o.priorite === 'URGENT').length;
  const initials = (user.prenom?.[0]||'') + (user.nom?.[0]||'');

  el.innerHTML = `
    <div style="display:flex;align-items:center;gap:1rem;margin-bottom:1.5rem;
      background:var(--bg2);border:1px solid var(--border);border-radius:10px;padding:1.25rem">
      <div style="width:52px;height:52px;border-radius:50%;background:var(--red);
        display:flex;align-items:center;justify-content:center;
        font-family:'Bebas Neue',sans-serif;font-size:22px;color:#fff;flex-shrink:0">${initials}</div>
      <div>
        <div style="font-family:'Bebas Neue',sans-serif;font-size:22px;letter-spacing:2px">
          Bonjour, <span style="color:var(--red)">${escapeHtml(user.prenom)} ${escapeHtml(user.nom)}</span>
        </div>
        <div style="font-size:10px;color:var(--muted);font-family:'IBM Plex Mono',monospace">
          ${new Date().toLocaleDateString('fr-FR',{weekday:'long',day:'numeric',month:'long'})}
        </div>
      </div>
      ${urgent > 0 ? `<div style="margin-left:auto;background:var(--red-g);border:1px solid var(--red);
        border-radius:6px;padding:.5rem .75rem;text-align:center">
        <div style="font-family:'Bebas Neue',sans-serif;font-size:28px;color:var(--red);line-height:1">${urgent}</div>
        <div style="font-size:8px;color:var(--red);font-family:'IBM Plex Mono',monospace">URGENT</div>
      </div>` : ''}
    </div>

    <div class="kpi-grid" style="grid-template-columns:repeat(3,1fr);margin-bottom:1.25rem">
      <div class="kpi"><div class="kpi-lbl">Mes tâches actives</div>
        <div class="kpi-val r">${myOFs.length}</div><div class="kpi-det">À traiter</div></div>
      <div class="kpi g"><div class="kpi-lbl">OFs terminés</div>
        <div class="kpi-val g">${escapeHtml(perf?.ofs_termines||0)}</div><div class="kpi-det">Total cumulé</div></div>
      <div class="kpi b"><div class="kpi-lbl">Performance</div>
        <div class="kpi-val b">${escapeHtml(perf?.performance||0)}%</div><div class="kpi-det">Taux complétion</div></div>
    </div>

    <div class="sec">
      <div class="sec-h">
        <div class="sec-title">MES <span class="ac">ORDRES EN COURS</span></div>
        <span style="font-size:9px;color:var(--muted);font-family:'IBM Plex Mono',monospace">${myOFs.length} tâche${myOFs.length>1?'s':''}</span>
      </div>
      ${!myOFs.length
        ? `<div class="empty" style="padding:2rem"><div style="font-size:28px;margin-bottom:.5rem">✅</div>Aucune tâche active pour le moment</div>`
        : myOFs.map(of => {
            const ops  = (of.operations||[]).filter(op => op.statut !== 'COMPLETED');
            const done = (of.operations||[]).filter(op => op.statut === 'COMPLETED').length;
            const tot  = (of.operations||[]).length;
            const pct  = tot > 0 ? Math.round(done/tot*100) : 0;
            const col  = of.priorite==='URGENT'?'var(--red)':of.priorite==='HAUTE'?'var(--accent)':'var(--blue)';
            return `<div style="padding:1rem 1.25rem;border-bottom:1px solid var(--border);cursor:pointer"
              onclick="openOFDetail(${of.id})">
              <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:.5rem">
                <div><span class="of-num">${escapeHtml(of.numero)}</span><span style="font-size:11px;margin-left:.5rem">${escapeHtml(of.produit_nom)}</span></div>
                <div style="display:flex;gap:.4rem;align-items:center">${pBadge(of.priorite)}${sBadge(of.statut)}</div>
              </div>
              <div style="display:flex;align-items:center;gap:.5rem;margin-bottom:.4rem">
                <div style="flex:1;height:6px;background:var(--bg3);border-radius:3px;overflow:hidden">
                  <div style="width:${pct}%;height:100%;background:${col};border-radius:3px"></div>
                </div>
                <span style="font-family:'IBM Plex Mono',monospace;font-size:10px;color:var(--muted)">${done}/${tot}</span>
              </div>
              ${ops.slice(0,2).map(op => `<div style="display:flex;align-items:center;gap:.4rem;padding:3px 0">
                <div class="sd ${op.statut==='IN_PROGRESS'?'in_progress':'pending'}"></div>
                <span style="font-size:10px;color:var(--muted)">${escapeHtml(op.operation_nom)}</span>
                ${op.operateurs_noms?`<span style="font-size:9px;color:var(--muted);margin-left:auto">${escapeHtml(op.operateurs_noms)}</span>`:''}
              </div>`).join('')}
            </div>`;
          }).join('')}
    </div>

    <div class="sec" style="margin-top:1.25rem">
      <div class="sec-h"><div class="sec-title">ACCÈS <span class="ac">RAPIDES</span></div></div>
      <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:.5rem;padding:1rem">
        ${[['📋','Mes OFs','orders'],['✅','Qualité','qualite'],['📊','Analytique','analytics-production'],
           ['📅','Calendrier','calendar'],['📡','Monitoring','monitor'],['⚙️','Paramètres','settings']
          ].map(([icon,lbl,page]) => `
          <button onclick="navigate('${page}')"
            style="background:var(--bg3);border:1px solid var(--border);border-radius:8px;padding:.75rem .5rem;cursor:pointer;text-align:center;transition:all .15s"
            onmouseover="this.style.borderColor='var(--red)'" onmouseout="this.style.borderColor='var(--border)'">
            <div style="font-size:20px;margin-bottom:4px">${icon}</div>
            <div style="font-size:9px;font-family:'IBM Plex Mono',monospace;color:var(--muted);text-transform:uppercase;letter-spacing:1px">${lbl}</div>
          </button>`).join('')}
      </div>
    </div>
  `;
}

window.pageLoaders = window.pageLoaders || {};
window.pageLoaders['operator-dashboard'] = loadOperatorDashboard;
