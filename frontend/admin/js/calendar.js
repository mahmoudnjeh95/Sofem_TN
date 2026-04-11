// ── calendar.js — SOFEM MES v6.0 — Vue Calendrier Complète ────────
let _calDate  = new Date();
let _calOFs   = [];
let _calDAs   = [];
let _calBCs   = [];
let _calBRs   = [];
let _calQCs   = [];
let _calMaint = [];
let _calView  = 'month'; // 'month' | 'week'
let _calFilters = { of: true, da: true, bc: true, br: true, qc: true, maint: true };

const MONTH_FR = ['Janvier','Février','Mars','Avril','Mai','Juin',
                  'Juillet','Août','Septembre','Octobre','Novembre','Décembre'];
const DAY_FR   = ['Lun','Mar','Mer','Jeu','Ven','Sam','Dim'];

// Document type colors and icons
const DOC_TYPES = {
  of:   { label: 'OF',       color: '#D42B2B', icon: '🏭', short: 'OF' },
  da:   { label: 'DA',       color: '#F5A623', icon: '📦', short: 'DA' },
  bc:   { label: 'BC',       color: '#3B82F6', icon: '🛒', short: 'BC' },
  br:   { label: 'BR',       color: '#22C55E', icon: '📥', short: 'BR' },
  qc:   { label: 'Qualité',  color: '#8B5CF6', icon: '✓✓', short: 'QC' },
  maint:{ label: 'Maint.',   color: '#EC4899', icon: '🔧', short: 'MT' }
};

async function loadCalendar() {
  try {
    // Fetch all document types in parallel
    const [ofs, das, bcs, brs] = await Promise.all([
      api('/api/of?limit=300'),
      api('/api/da?limit=300'),
      api('/api/bc?limit=300'),
      api('/api/br?limit=300')
    ]);
    
    _calOFs   = ofs || [];
    _calDAs   = das || [];
    _calBCs   = bcs || [];
    _calBRs   = brs || [];
    
    // Try to load QC and maintenance (in case they exist)
    try {
      _calQCs = await api('/api/qc?limit=300') || [];
    } catch(e) { _calQCs = []; }
    
    try {
      _calMaint = await api('/api/maintenance?limit=300') || [];
    } catch(e) { _calMaint = []; }
    
    renderCalendar();
  } catch(e) { toast('Erreur calendrier: '+e.message,'err'); }
}

function renderCalendar() {
  const el = $('cal-container');
  if (!el) return;

  const y = _calDate.getFullYear();
  const m = _calDate.getMonth();

  // Header with enhanced styling
  el.innerHTML = `
    <div style="padding:1.5rem;background:var(--bg2);border-radius:8px;border:1px solid var(--border);margin-bottom:1.25rem">
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:1rem;gap:1rem">
        <div style="display:flex;align-items:center;gap:1rem">
          <button class="btn btn-ghost btn-sm" onclick="calNav(-1)" title="Mois précédent">‹</button>
          <div style="font-family:'Bebas Neue',sans-serif;font-size:28px;letter-spacing:2px;min-width:200px">
            ${MONTH_FR[m]} <span style="color:var(--red)">${y}</span>
          </div>
          <button class="btn btn-ghost btn-sm" onclick="calNav(1)" title="Mois suivant">›</button>
          <button class="btn btn-ghost btn-sm" onclick="calToday()" title="Aujourd'hui">📅 Aujourd'hui</button>
        </div>
        <div style="display:flex;gap:.4rem">
          <button class="fbtn ${_calView==='month'?'active':''}" onclick="calSetView('month')">Mois</button>
          <button class="fbtn ${_calView==='week'?'active':''}" onclick="calSetView('week')">Semaine</button>
        </div>
      </div>
      
      <!-- Filter buttons -->
      <div style="display:flex;gap:.5rem;flex-wrap:wrap;padding:.75rem 0;border-top:1px solid var(--border);padding-top:.75rem">
        ${Object.entries(DOC_TYPES).map(([type, config]) => `
          <button class="fbtn ${_calFilters[type]?'active':''}" 
            onclick="calToggleFilter('${type}')" 
            style="display:flex;align-items:center;gap:3px;opacity:${_calFilters[type]?1:0.5}">
            <span>${config.icon}</span>
            <span>${config.label}</span>
          </button>
        `).join('')}
      </div>
    </div>
    
    <div id="cal-grid"></div>
  `;

  _calView === 'month' ? renderMonthView(y, m) : renderWeekView();
}

function renderMonthView(y, m) {
  const grid = $('cal-grid');
  if (!grid) return;

  const firstDay = new Date(y, m, 1).getDay();
  const offset   = (firstDay + 6) % 7; // Mon=0
  const daysInM  = new Date(y, m+1, 0).getDate();
  const today    = new Date();

  let html = `<div style="display:grid;grid-template-columns:repeat(7,1fr);gap:3px">`;

  // Day headers
  DAY_FR.forEach(d => {
    html += `<div style="text-align:center;font-family:'IBM Plex Mono',monospace;
      font-size:10px;color:var(--muted);padding:.6rem 0;letter-spacing:1px;font-weight:600">${d}</div>`;
  });

  // Empty cells before month start
  for (let i = 0; i < offset; i++) {
    html += `<div style="min-height:100px;background:var(--bg3);border-radius:4px;opacity:.2"></div>`;
  }

  // Day cells
  for (let d = 1; d <= daysInM; d++) {
    const date     = new Date(y, m, d);
    const dateStr  = date.toISOString().slice(0,10);
    const isToday  = date.toDateString() === today.toDateString();
    const allDocs  = getAllDocsForDate(dateStr);
    const isWkend  = date.getDay() === 0 || date.getDay() === 6;
    const hasEvents = allDocs.length > 0;

    html += `<div style="min-height:100px;background:${isToday?'rgba(212,43,43,.08)':isWkend?'var(--bg3)':'var(--bg2)'};
      border:${isToday?'2px solid var(--red)':'1px solid var(--border)'};border-radius:6px;
      padding:6px;overflow:hidden;cursor:${hasEvents?'pointer':'default'};
      display:flex;flex-direction:column;transition:all .15s"
      onmouseover="this.style.boxShadow='0 4px 12px rgba(212,43,43,.1)'"
      onmouseout="this.style.boxShadow='none'"
      onclick="calDayClick('${dateStr}')">
      <div style="font-family:'IBM Plex Mono',monospace;font-size:11px;
        color:${isToday?'var(--red)':'var(--muted)'};font-weight:${isToday?700:600};
        margin-bottom:4px">${d}</div>
      <div style="flex:1;overflow-y:auto;font-size:8px">
        ${allDocs.map(doc => `
          <div style="font-size:7px;padding:2px 3px;border-radius:2px;margin-bottom:2px;
            background:${doc.color}15;color:${doc.color};
            font-family:'IBM Plex Mono',monospace;white-space:nowrap;overflow:hidden;
            text-overflow:ellipsis;border-left:2px solid ${doc.color};font-weight:500" 
            title="${doc.title}">
            <span style="display:inline-block;width:12px">${doc.short}</span> ${doc.num}
          </div>`).join('')}
      </div>
      ${allDocs.length > 0 ? `<div style="font-size:7px;color:var(--muted);text-align:right;margin-top:2px;padding-top:2px;border-top:1px solid var(--border);opacity:.7">${allDocs.length} doc(s)</div>` : ''}
    </div>`;
  }

  html += '</div>';
  grid.innerHTML = html;
}

function renderWeekView() {
  const grid = $('cal-grid');
  if (!grid) return;

  // Get Monday of current week
  const day   = _calDate.getDay();
  const diff  = (day + 6) % 7;
  const mon   = new Date(_calDate); mon.setDate(_calDate.getDate() - diff);
  const days  = Array.from({length:7}, (_,i) => {
    const d = new Date(mon); d.setDate(mon.getDate()+i); return d;
  });
  const today = new Date();

  let html = `<div style="display:grid;grid-template-columns:repeat(7,1fr);gap:4px">`;

  days.forEach((d, i) => {
    const dateStr  = d.toISOString().slice(0,10);
    const isToday  = d.toDateString() === today.toDateString();
    const allDocs  = getAllDocsForDate(dateStr);
    const isWkend  = i >= 5;

    html += `<div style="background:${isToday?'rgba(212,43,43,.12)':isWkend?'var(--bg3)':'var(--bg2)'};
      border:${isToday?'2px solid var(--red)':'1px solid var(--border)'};border-radius:6px;
      padding:.75rem;min-height:280px;display:flex;flex-direction:column">
      <div style="text-align:center;margin-bottom:.75rem;border-bottom:1px solid var(--border);padding-bottom:.5rem">
        <div style="font-family:'IBM Plex Mono',monospace;font-size:9px;
          color:var(--muted);letter-spacing:1px;font-weight:600">${DAY_FR[i]}</div>
        <div style="font-family:'Bebas Neue',sans-serif;font-size:26px;
          color:${isToday?'var(--red)':'var(--text)'};line-height:1">${d.getDate()}</div>
      </div>
      <div style="flex:1;overflow-y:auto">
        ${allDocs.map(doc => `
          <div style="font-size:9px;padding:4px 6px;border-radius:3px;margin-bottom:4px;
            background:${doc.color}12;border-left:3px solid ${doc.color};
            cursor:pointer;transition:all .1s"
            onmouseover="this.style.background='${doc.color}25'"
            onmouseout="this.style.background='${doc.color}12'"
            onclick="event.stopPropagation();openDocument('${doc.type}',${doc.id})">
            <div style="font-family:'IBM Plex Mono',monospace;font-size:8px;
              color:${doc.color};font-weight:600">${doc.icon} ${doc.num}</div>
            <div style="color:var(--text);margin-top:1px;font-size:8px">${doc.title}</div>
            ${doc.status ? `<div style="color:var(--muted);font-size:7px;margin-top:1px">${doc.status}</div>` : ''}
          </div>`).join('')}
        ${!allDocs.length ? `<div style="font-size:8px;color:var(--muted);
          text-align:center;margin-top:1rem;opacity:.4">—</div>` : ''}
      </div>
    </div>`;
  });

  html += '</div>';
  grid.innerHTML = html;
}

function getAllDocsForDate(dateStr) {
  const docs = [];
  
  if (_calFilters.of) {
    const ofs = _calOFs.filter(of => of.date_echeance && String(of.date_echeance).slice(0,10) === dateStr);
    ofs.forEach(of => docs.push({
      type: 'of', id: of.id, num: of.numero, title: of.produit_nom, 
      color: calOFColor(of), icon: DOC_TYPES.of.icon, short: 'OF',
      status: of.statut
    }));
  }
  
  if (_calFilters.da) {
    const das = _calDAs.filter(da => da.date_besoin && String(da.date_besoin).slice(0,10) === dateStr);
    das.forEach(da => docs.push({
      type: 'da', id: da.id, num: da.numero, title: da.description || 'Demande d\'achat',
      color: DOC_TYPES.da.color, icon: DOC_TYPES.da.icon, short: 'DA',
      status: da.statut
    }));
  }
  
  if (_calFilters.bc) {
    const bcs = _calBCs.filter(bc => bc.date_livraison_prevue && String(bc.date_livraison_prevue).slice(0,10) === dateStr);
    bcs.forEach(bc => docs.push({
      type: 'bc', id: bc.id, num: bc.numero, title: bc.fournisseur || 'Bon de commande',
      color: DOC_TYPES.bc.color, icon: DOC_TYPES.bc.icon, short: 'BC',
      status: bc.statut
    }));
  }
  
  if (_calFilters.br) {
    const brs = _calBRs.filter(br => br.date_reception && String(br.date_reception).slice(0,10) === dateStr);
    brs.forEach(br => docs.push({
      type: 'br', id: br.id, num: br.numero, title: 'Bon de réception',
      color: DOC_TYPES.br.color, icon: DOC_TYPES.br.icon, short: 'BR',
      status: br.statut
    }));
  }
  
  if (_calFilters.qc && _calQCs.length) {
    const qcs = _calQCs.filter(qc => qc.date && String(qc.date).slice(0,10) === dateStr);
    qcs.forEach(qc => docs.push({
      type: 'qc', id: qc.id, num: qc.numero || qc.id, title: 'Contrôle qualité',
      color: DOC_TYPES.qc.color, icon: DOC_TYPES.qc.icon, short: 'QC',
      status: qc.statut
    }));
  }
  
  if (_calFilters.maint && _calMaint.length) {
    const maints = _calMaint.filter(m => m.date_prevue && String(m.date_prevue).slice(0,10) === dateStr);
    maints.forEach(m => docs.push({
      type: 'maint', id: m.id, num: m.numero || m.id, title: m.description || 'Maintenance',
      color: DOC_TYPES.maint.color, icon: DOC_TYPES.maint.icon, short: 'MT',
      status: m.statut
    }));
  }
  
  return docs;
}

function openDocument(type, id) {
  switch(type) {
    case 'of': return openOFDetail(id);
    case 'da': return toast('DA #' + id + ' — voir détails');
    case 'bc': return toast('BC #' + id + ' — voir détails');
    case 'br': return toast('BR #' + id + ' — voir détails');
    case 'qc': return toast('QC #' + id + ' — voir détails');
    case 'maint': return toast('Maintenance #' + id + ' — voir détails');
  }
}

function calOFColor(of) {
  if (of.statut === 'COMPLETED') return 'var(--green)';
  if (of.priorite === 'URGENT')  return 'var(--red)';
  if (of.priorite === 'HAUTE')   return 'var(--accent)';
  if (of.priorite === 'NORMALE') return 'var(--blue)';
  return 'var(--muted)';
}

function calToggleFilter(type) {
  _calFilters[type] = !_calFilters[type];
  renderCalendar();
}

function calNav(dir) {
  if (_calView === 'month') {
    _calDate.setMonth(_calDate.getMonth() + dir);
  } else {
    _calDate.setDate(_calDate.getDate() + dir * 7);
  }
  _calDate = new Date(_calDate);
  renderCalendar();
}

function calToday() {
  _calDate = new Date();
  renderCalendar();
}

function calSetView(view) {
  _calView = view;
  renderCalendar();
}

function calDayClick(dateStr) {
  const allDocs = getAllDocsForDate(dateStr);
  if (!allDocs.length) return;
  if (allDocs.length === 1 && allDocs[0].type === 'of') { 
    return openOFDetail(allDocs[0].id); 
  }
  toast(`${allDocs.length} document(s) le ${dateStr}`);
}

window.pageLoaders = window.pageLoaders || {};
window.pageLoaders['calendar'] = loadCalendar;