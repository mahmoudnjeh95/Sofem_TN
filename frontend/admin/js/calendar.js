// ── calendar.js — SOFEM MES v6 — Enterprise Calendar ──────────────
let _calDate       = new Date();
let _calOFs        = [];
let _calDAs        = [];
let _calBCs        = [];
let _calBRs        = [];
let _calQCs        = [];
let _calMaint      = [];
let _calSlots      = [];   // planning_production slots (with real datetimes)
let _calView       = 'month'; // 'month' | 'week' | 'day' | 'list'
let _calFilters    = { of: true, da: true, bc: true, br: true, qc: false, maint: false, slot: true };
let _calSelectedDay  = null;
let _calOverdueMode  = false;  // show overdue OFs panel in list view

const MONTH_FR = ['Janvier','Février','Mars','Avril','Mai','Juin',
                  'Juillet','Août','Septembre','Octobre','Novembre','Décembre'];
const DAY_FR   = ['Lun','Mar','Mer','Jeu','Ven','Sam','Dim'];
const DAY_FULL = ['Lundi','Mardi','Mercredi','Jeudi','Vendredi','Samedi','Dimanche'];

const DOC_TYPES = {
  of:   { label: 'OF',      color: '#D42B2B', short: 'OF'  },
  da:   { label: 'DA',      color: '#F5A623', short: 'DA'  },
  bc:   { label: 'BC',      color: '#3B82F6', short: 'BC'  },
  br:   { label: 'BR',      color: '#22C55E', short: 'BR'  },
  qc:   { label: 'Qualité', color: '#8B5CF6', short: 'QC'  },
  maint:{ label: 'Maint.',  color: '#EC4899', short: 'MT'  },
  slot: { label: 'Planif.', color: '#06B6D4', short: 'PL'  },
};

const OF_STATUS_COL = {
  DRAFT:'#6B7280', APPROVED:'#3B82F6', IN_PROGRESS:'#F59E0B',
  COMPLETED:'#22C55E', CANCELLED:'#EF4444',
};

// ── Load ──────────────────────────────────────────────────────────

async function loadCalendar() {
  const el = $('cal-container');
  if (el) el.innerHTML = '<div class="loading"><div class="spin"></div></div>';
  try {
    const [ofs, das, bcs, brs, slots] = await Promise.all([
      api('/api/of?limit=300'),
      api('/api/da?limit=300'),
      api('/api/bc?limit=300'),
      api('/api/br?limit=300'),
      apiSilent('/api/planning'),
    ]);
    _calOFs   = ofs   || [];
    _calDAs   = das   || [];
    _calBCs   = bcs   || [];
    _calBRs   = brs   || [];
    _calSlots = Array.isArray(slots) ? slots : (slots ? [slots] : []);
    try { _calQCs   = await api('/api/qualite/controles') || []; } catch { _calQCs   = []; }
    try { _calMaint = await api('/api/maintenance')        || []; } catch { _calMaint = []; }
    renderCalendar();
  } catch(e) { toast('Erreur calendrier: ' + e.message, 'err'); }
}

// ── Helpers ───────────────────────────────────────────────────────

function _ds(d) { return (d instanceof Date ? d.toISOString() : String(d || '')).slice(0, 10); }

function _ofColor(of) {
  const today = new Date(); today.setHours(0, 0, 0, 0);
  if (of.statut === 'COMPLETED') return '#22C55E';
  if (of.date_echeance && new Date(of.date_echeance) < today) return '#EF4444';
  if (of.priorite === 'URGENT') return '#D42B2B';
  if (of.priorite === 'HAUTE')  return '#F59E0B';
  return OF_STATUS_COL[of.statut] || '#6B7280';
}

function _docsForDate(dateStr) {
  const docs = [];

  if (_calFilters.of)
    _calOFs.filter(o => _ds(o.date_echeance) === dateStr).forEach(o => docs.push({
      type: 'of', id: o.id, num: o.numero || '—',
      title: o.produit_nom || '—', color: _ofColor(o), short: 'OF',
      status: o.statut, extra: o.client_nom ? `Client: ${o.client_nom}` : null,
      priorite: o.priorite, quantite: o.quantite,
    }));

  if (_calFilters.da)
    _calDAs.filter(d => _ds(d.date_besoin) === dateStr).forEach(d => docs.push({
      type: 'da', id: d.id, num: d.numero || '—',
      title: d.description || "Demande d'achat",
      color: DOC_TYPES.da.color, short: 'DA', status: d.statut,
    }));

  if (_calFilters.bc)
    _calBCs.filter(b => _ds(b.date_livraison_prevue) === dateStr).forEach(b => docs.push({
      type: 'bc', id: b.id, num: b.numero || '—',
      title: b.fournisseur_nom || b.fournisseur || 'Bon de commande',
      color: DOC_TYPES.bc.color, short: 'BC', status: b.statut,
    }));

  if (_calFilters.br)
    _calBRs.filter(b => _ds(b.date_reception) === dateStr).forEach(b => docs.push({
      type: 'br', id: b.id, num: b.numero || '—',
      title: 'Réception', color: DOC_TYPES.br.color, short: 'BR', status: b.statut,
    }));

  if (_calFilters.qc)
    _calQCs.filter(q => _ds(q.date) === dateStr).forEach(q => docs.push({
      type: 'qc', id: q.id, num: q.numero || q.id,
      title: 'Contrôle qualité', color: DOC_TYPES.qc.color, short: 'QC', status: q.statut,
    }));

  if (_calFilters.maint)
    _calMaint.filter(m => _ds(m.date_prevue) === dateStr).forEach(m => docs.push({
      type: 'maint', id: m.id, num: m.numero || m.id,
      title: m.description || 'Maintenance', color: DOC_TYPES.maint.color, short: 'MT', status: m.statut,
    }));

  if (_calFilters.slot)
    _calSlots.filter(s => _ds(s.date_debut) === dateStr).forEach(s => {
      const start = (s.date_debut || '').slice(11, 16);
      const end   = (s.date_fin   || '').slice(11, 16);
      docs.push({
        type: 'slot', id: s.id, num: s.of_numero || '—',
        title: `${s.machine_nom || 'Machine'} ${start ? start + (end ? '→' + end : '') : ''}`.trim(),
        color: DOC_TYPES.slot.color, short: 'PL', status: s.statut,
        startH: s.date_debut ? new Date(s.date_debut).getHours() + new Date(s.date_debut).getMinutes() / 60 : null,
        endH:   s.date_fin   ? new Date(s.date_fin).getHours()   + new Date(s.date_fin).getMinutes()   / 60 : null,
        raw: s,
      });
    });

  return docs;
}

function _kpis() {
  const today    = new Date(); today.setHours(0, 0, 0, 0);
  const nextWeek = new Date(today); nextWeek.setDate(today.getDate() + 7);
  const overdue  = _calOFs.filter(o =>
    o.date_echeance && new Date(o.date_echeance) < today &&
    !['COMPLETED','CANCELLED'].includes(o.statut)).length;
  const thisWeek = _calOFs.filter(o => {
    const d = new Date(o.date_echeance || 0);
    return d >= today && d < nextWeek && !['COMPLETED','CANCELLED'].includes(o.statut);
  }).length;
  const todayAll = _docsForDate(_ds(today)).length;
  const pendingBC = _calBCs.filter(b =>
    ['COMMANDEE','EN_ATTENTE','APPROUVEE'].includes(b.statut)).length;
  return { overdue, thisWeek, todayAll, pendingBC };
}

function _calTitle() {
  const y = _calDate.getFullYear(), m = _calDate.getMonth();
  if (_calView === 'month') return `${MONTH_FR[m]} <span style="color:var(--red)">${y}</span>`;
  if (_calView === 'week') {
    const diff = (_calDate.getDay() + 6) % 7;
    const mon = new Date(_calDate); mon.setDate(_calDate.getDate() - diff);
    const sun = new Date(mon); sun.setDate(mon.getDate() + 6);
    return `${mon.getDate()} ${MONTH_FR[mon.getMonth()].slice(0,3)} <span style="color:var(--muted)">—</span> ${sun.getDate()} ${MONTH_FR[sun.getMonth()].slice(0,3)} <span style="color:var(--red)">${y}</span>`;
  }
  if (_calView === 'day') {
    const idx = (_calDate.getDay() + 6) % 7;
    return `${DAY_FULL[idx]} <span style="color:var(--muted)">${_calDate.getDate()}</span> <span style="color:var(--red)">${MONTH_FR[m]}</span> <span style="color:var(--muted)">${y}</span>`;
  }
  return `Agenda — <span style="color:var(--red)">${MONTH_FR[m]} ${y}</span>`;
}

// ── Main render ───────────────────────────────────────────────────

function renderCalendar() {
  const el = $('cal-container');
  if (!el) return;
  const kpis = _kpis();

  el.innerHTML = `
    <div style="display:flex;gap:.5rem;margin-bottom:.75rem;flex-wrap:wrap">
      ${_kpiChip(kpis.overdue,   'En retard',     '#EF4444', kpis.overdue > 0,  "calKPIClick('overdue')")}
      ${_kpiChip(kpis.thisWeek,  'Cette semaine', '#F59E0B', false,             "calKPIClick('week')")}
      ${_kpiChip(kpis.todayAll,  "Aujourd'hui",   '#3B82F6', kpis.todayAll > 0, "calKPIClick('today')")}
      ${_kpiChip(kpis.pendingBC, 'BC en attente', '#8B5CF6', false,             "navigate('achats')")}
    </div>

    <div style="background:var(--bg2);border:1px solid var(--border);border-radius:8px;padding:1rem 1.25rem;margin-bottom:.75rem">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:1rem;flex-wrap:wrap">
        <div style="display:flex;align-items:center;gap:.75rem">
          ${_calView !== 'list' ? `<button class="btn btn-ghost btn-sm" onclick="calNav(-1)" style="font-size:18px;padding:1px 10px;line-height:1">‹</button>` : ''}
          <div style="font-family:'Bebas Neue',sans-serif;font-size:24px;letter-spacing:1.5px;min-width:180px;text-align:center">
            ${_calTitle()}
          </div>
          ${_calView !== 'list' ? `<button class="btn btn-ghost btn-sm" onclick="calNav(1)" style="font-size:18px;padding:1px 10px;line-height:1">›</button>` : ''}
          <button class="fbtn" onclick="calToday()" style="font-size:9px;letter-spacing:1px">AUJOURD'HUI</button>
          <button class="fbtn" onclick="loadCalendar()" style="font-size:9px;letter-spacing:1px">↺</button>
        </div>
        <div style="display:flex;gap:3px">
          ${[['month','Mois'],['week','Semaine'],['day','Jour'],['list','Agenda']].map(([v,l]) =>
            `<button class="fbtn${_calView===v?' active':''}" onclick="calSetView('${v}')"
              style="font-size:9px;letter-spacing:.5px">${l}</button>`
          ).join('')}
        </div>
      </div>

      <div style="display:flex;gap:.35rem;flex-wrap:wrap;margin-top:.75rem;padding-top:.75rem;border-top:1px solid var(--border)">
        ${Object.entries(DOC_TYPES).map(([type, cfg]) => `
          <button onclick="calToggleFilter('${type}')"
            style="display:flex;align-items:center;gap:4px;padding:2px 10px;border-radius:20px;
                   font-size:9px;font-family:'IBM Plex Mono',monospace;letter-spacing:.5px;cursor:pointer;
                   background:${_calFilters[type] ? cfg.color+'20' : 'var(--bg3)'};
                   color:${_calFilters[type] ? cfg.color : 'var(--muted)'};
                   border:1px solid ${_calFilters[type] ? cfg.color+'55' : 'var(--border)'}">
            <span style="width:6px;height:6px;border-radius:50%;background:${_calFilters[type] ? cfg.color : 'var(--muted)'}"></span>
            ${cfg.label}
          </button>`).join('')}
      </div>
    </div>

    <div style="display:flex;gap:.75rem;align-items:flex-start">
      <div id="cal-grid" style="flex:1;min-width:0"></div>
      <div id="cal-sidebar" style="width:272px;flex-shrink:0;${_calSelectedDay ? '' : 'display:none'}"></div>
    </div>
  `;

  switch (_calView) {
    case 'month': _renderMonth(); break;
    case 'week':  _renderWeek();  break;
    case 'day':   _renderDay();   break;
    case 'list':  _renderList();  break;
  }
  if (_calSelectedDay) _renderSidebar(_calSelectedDay);
}

function _kpiChip(count, label, color, urgent = false, onclick = '') {
  return `<div onclick="${onclick}" style="display:flex;align-items:center;gap:.5rem;
    background:${urgent ? color+'20' : 'var(--bg2)'};
    border:1px solid ${urgent ? color+'55' : 'var(--border)'};
    border-radius:8px;padding:.45rem .85rem;
    cursor:${onclick ? 'pointer' : 'default'};
    transition:filter .15s"
    ${onclick ? `onmouseover="this.style.filter='brightness(1.2)'" onmouseout="this.style.filter=''"` : ''}>
    <span style="font-family:'Bebas Neue',sans-serif;font-size:22px;
      color:${urgent ? color : 'var(--text)'};line-height:1">${count}</span>
    <span style="font-size:9px;color:${urgent ? color : 'var(--muted)'};
      font-family:'IBM Plex Mono',monospace;letter-spacing:.5px">${label}</span>
  </div>`;
}

// ── Month view ────────────────────────────────────────────────────

function _renderMonth() {
  const grid     = $('cal-grid'); if (!grid) return;
  const y        = _calDate.getFullYear(), m = _calDate.getMonth();
  const offset   = (new Date(y, m, 1).getDay() + 6) % 7;
  const daysInM  = new Date(y, m + 1, 0).getDate();
  const today    = new Date(); today.setHours(0, 0, 0, 0);

  // Pre-compute event counts for heatmap
  const counts = {};
  for (let d = 1; d <= daysInM; d++) {
    const ds = `${y}-${String(m+1).padStart(2,'0')}-${String(d).padStart(2,'0')}`;
    counts[ds] = _docsForDate(ds).length;
  }
  const maxCount = Math.max(...Object.values(counts), 1);

  let html = `<div style="display:grid;grid-template-columns:repeat(7,1fr);gap:3px">`;

  DAY_FR.forEach(d => {
    html += `<div style="text-align:center;font-family:'IBM Plex Mono',monospace;font-size:9px;
      color:var(--muted);padding:.5rem 0;letter-spacing:2px;font-weight:700">${d}</div>`;
  });

  for (let i = 0; i < offset; i++)
    html += `<div style="min-height:88px;background:var(--bg3);border-radius:4px;opacity:.15"></div>`;

  for (let d = 1; d <= daysInM; d++) {
    const date    = new Date(y, m, d);
    const ds      = _ds(date);
    const isToday = date.getTime() === today.getTime();
    const isWkend = date.getDay() === 0 || date.getDay() === 6;
    const isSel   = ds === _calSelectedDay;
    const docs    = _docsForDate(ds);
    const heat    = (counts[ds] || 0) / maxCount;

    const border = isToday ? '2px solid var(--red)'
                 : isSel   ? '1.5px solid rgba(212,43,43,.55)'
                 :           '1px solid var(--border)';
    const bg     = isToday ? 'rgba(212,43,43,.09)'
                 : isSel   ? 'rgba(212,43,43,.06)'
                 : isWkend  ? 'var(--bg3)' : 'var(--bg2)';

    html += `<div onclick="calDayClick('${ds}')"
      style="min-height:88px;background:${bg};border:${border};border-radius:6px;
             padding:5px;overflow:hidden;cursor:pointer;display:flex;flex-direction:column;
             position:relative;transition:border-color .12s"
      onmouseover="this.style.borderColor='var(--accent)'"
      onmouseout="this.style.borderColor='${isToday?'var(--red)':isSel?'rgba(212,43,43,.55)':'var(--border)'}'">
      ${heat > 0 ? `<div style="position:absolute;inset:0;background:rgba(59,130,246,${(heat*0.12).toFixed(2)});border-radius:5px;pointer-events:none"></div>` : ''}
      <div style="position:relative;font-family:'IBM Plex Mono',monospace;font-size:11px;
        color:${isToday?'var(--red)':isWkend?'var(--muted)':'var(--text)'};
        font-weight:${isToday?700:600};margin-bottom:3px;
        display:flex;justify-content:space-between;align-items:center">
        <span>${d}</span>
        ${docs.length > 0 ? `<span style="background:var(--accent)22;color:var(--accent);border-radius:8px;font-size:7px;padding:0 4px">${docs.length}</span>` : ''}
      </div>
      <div style="flex:1;overflow:hidden;position:relative">
        ${docs.slice(0, 3).map(doc => `
          <div style="font-size:7px;padding:1px 4px;border-radius:3px;margin-bottom:2px;
            background:${doc.color}18;color:${doc.color};border-left:2px solid ${doc.color};
            white-space:nowrap;overflow:hidden;text-overflow:ellipsis;
            font-family:'IBM Plex Mono',monospace;font-weight:500"
            title="${doc.type.toUpperCase()} ${doc.num} — ${doc.title}">
            ${doc.short} ${doc.num}
          </div>`).join('')}
        ${docs.length > 3 ? `<div style="font-size:7px;color:var(--muted);font-family:'IBM Plex Mono',monospace;padding-left:2px">+${docs.length - 3} autres</div>` : ''}
      </div>
    </div>`;
  }

  grid.innerHTML = html + '</div>';
}

// ── Week view (time-based) ────────────────────────────────────────

function _renderWeek() {
  const grid  = $('cal-grid'); if (!grid) return;
  const diff  = (_calDate.getDay() + 6) % 7;
  const mon   = new Date(_calDate); mon.setDate(_calDate.getDate() - diff);
  const days  = Array.from({length: 7}, (_, i) => { const d = new Date(mon); d.setDate(mon.getDate() + i); return d; });
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const HOURS = Array.from({length: 15}, (_, i) => i + 6); // 06–20

  // All-day events (documents with only date, no time) per day
  const allDay = days.map(d => _docsForDate(_ds(d)).filter(doc => doc.type !== 'slot'));

  // Planning slots per day
  const slotsPerDay = days.map(d => {
    const ds = _ds(d);
    return _calFilters.slot ? _calSlots.filter(s => _ds(s.date_debut) === ds) : [];
  });

  let html = `<div style="overflow-x:auto"><div style="display:grid;grid-template-columns:44px repeat(7,1fr);gap:2px;min-width:580px">`;

  // Day header row
  html += `<div></div>`;
  days.forEach((d, i) => {
    const isToday = d.getTime() === today.getTime();
    const isSel   = _ds(d) === _calSelectedDay;
    const isWkend = i >= 5;
    html += `<div onclick="calDayClick('${_ds(d)}')" style="text-align:center;padding:.4rem .25rem;cursor:pointer;
      background:${isToday?'rgba(212,43,43,.1)':isSel?'rgba(212,43,43,.06)':'var(--bg2)'};
      border-radius:5px 5px 0 0;border:1px solid ${isToday?'var(--red)':isSel?'rgba(212,43,43,.4)':'var(--border)'};border-bottom:none">
      <div style="font-family:'IBM Plex Mono',monospace;font-size:8px;color:var(--muted);letter-spacing:1px">${DAY_FR[i]}</div>
      <div style="font-family:'Bebas Neue',sans-serif;font-size:20px;
        color:${isToday?'var(--red)':isWkend?'var(--muted)':'var(--text)'};line-height:1.1">${d.getDate()}</div>
      ${allDay[i].length > 0
        ? `<div style="font-size:7px;color:var(--accent);font-family:'IBM Plex Mono',monospace">${allDay[i].length} evt</div>`
        : '<div style="height:12px"></div>'}
    </div>`;
  });

  // All-day strip
  html += `<div style="font-family:'IBM Plex Mono',monospace;font-size:7px;color:var(--muted);
    display:flex;align-items:center;justify-content:flex-end;padding-right:4px;border-right:1px solid var(--border)">ALL</div>`;
  days.forEach((d, i) => {
    const docs = allDay[i];
    html += `<div style="background:var(--bg3);border:1px solid var(--border);border-top:none;
      min-height:36px;padding:2px;overflow:hidden">
      ${docs.slice(0, 3).map(doc => `
        <div onclick="event.stopPropagation();openCalDoc('${doc.type}',${doc.id})"
          style="font-size:7px;padding:1px 3px;margin-bottom:1px;border-radius:2px;
            background:${doc.color}18;color:${doc.color};border-left:2px solid ${doc.color};
            white-space:nowrap;overflow:hidden;text-overflow:ellipsis;cursor:pointer;
            font-family:'IBM Plex Mono',monospace"
          title="${escapeHtml(doc.num)} — ${escapeHtml(doc.title)}">${escapeHtml(doc.short)} ${escapeHtml(doc.num)}</div>`).join('')}
      ${docs.length > 3 ? `<div style="font-size:7px;color:var(--muted)">+${docs.length - 3}</div>` : ''}
    </div>`;
  });

  // Hour rows
  const nowH = new Date().getHours(), nowM = new Date().getMinutes();
  HOURS.forEach(h => {
    html += `<div style="font-family:'IBM Plex Mono',monospace;font-size:8px;color:var(--muted);
      text-align:right;padding:3px 5px 0 0;border-top:1px solid var(--border);
      border-right:1px solid var(--border);white-space:nowrap">
      ${String(h).padStart(2,'0')}:00</div>`;

    days.forEach((d, di) => {
      const isToday  = d.getTime() === today.getTime();
      const daySlots = slotsPerDay[di].filter(s => {
        if (!s.date_debut) return false;
        const sh = new Date(s.date_debut).getHours();
        const eh = s.date_fin ? new Date(s.date_fin).getHours() : sh + 1;
        return sh === h || (sh < h && eh > h);
      });

      html += `<div onclick="calQuickCreate(event,'${_ds(d)}',${h})"
        style="border-top:1px solid var(--border);border-left:1px solid var(--border);
        min-height:36px;position:relative;background:${isToday?'rgba(212,43,43,.03)':'transparent'};padding:1px;cursor:crosshair">
        ${daySlots.map(s => {
          const sh = new Date(s.date_debut).getHours() + new Date(s.date_debut).getMinutes() / 60;
          const eh = s.date_fin ? new Date(s.date_fin).getHours() + new Date(s.date_fin).getMinutes() / 60 : sh + 1;
          const top    = Math.max(0, (sh - h) * 36);
          const height = Math.max(14, Math.min(36, (eh - sh) * 36));
          return `<div style="position:absolute;top:${top}px;left:1px;right:1px;height:${height}px;
            background:${DOC_TYPES.slot.color}28;border:1px solid ${DOC_TYPES.slot.color};border-radius:2px;
            overflow:hidden;padding:1px 3px;cursor:pointer;z-index:2"
            title="${s.of_numero}${s.machine_nom ? ' · ' + s.machine_nom : ''}">
            <div style="font-size:7px;color:${escapeHtml(DOC_TYPES.slot.color)};font-family:'IBM Plex Mono',monospace;
              white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-weight:600">
              ${s.of_numero || 'PL'}${s.machine_nom ? ' · ' + s.machine_nom : ''}
            </div>
          </div>`;
        }).join('')}
        ${isToday && h === nowH
          ? `<div style="position:absolute;left:0;right:0;top:${nowM / 60 * 36}px;height:1.5px;background:var(--red);z-index:5;pointer-events:none">
               <div style="position:absolute;left:-3px;top:-2.5px;width:6px;height:6px;border-radius:50%;background:var(--red)"></div>
             </div>` : ''}
      </div>`;
    });
  });

  grid.innerHTML = html + '</div></div>';
}

// ── Day view ──────────────────────────────────────────────────────

function _renderDay() {
  const grid   = $('cal-grid'); if (!grid) return;
  const today  = new Date(); today.setHours(0, 0, 0, 0);
  const d      = new Date(_calDate); d.setHours(0, 0, 0, 0);
  const ds     = _ds(d);
  const isToday = d.getTime() === today.getTime();
  const HOURS  = Array.from({length: 15}, (_, i) => i + 6);
  const docs   = _docsForDate(ds);
  const allDay = docs.filter(doc => doc.type !== 'slot');
  const slots  = docs.filter(doc => doc.type === 'slot');
  const dayIdx = (d.getDay() + 6) % 7;
  const nowH   = new Date().getHours(), nowM = new Date().getMinutes();

  let html = `<div style="background:var(--bg2);border:1px solid var(--border);border-radius:8px;overflow:hidden">
    <div style="padding:.85rem 1.25rem;background:${isToday?'rgba(212,43,43,.09)':'var(--bg2)'};
      border-bottom:1px solid var(--border);display:flex;align-items:baseline;gap:.75rem">
      <span style="font-family:'Bebas Neue',sans-serif;font-size:40px;
        color:${isToday?'var(--red)':'var(--text)'};line-height:1">${d.getDate()}</span>
      <div>
        <div style="font-family:'IBM Plex Mono',monospace;font-size:11px;color:var(--muted)">
          ${DAY_FULL[dayIdx]}, ${MONTH_FR[d.getMonth()]} ${d.getFullYear()}</div>
        ${isToday ? '<div style="font-family:\'IBM Plex Mono\',monospace;font-size:8px;background:var(--red);color:#fff;display:inline-block;padding:1px 8px;border-radius:8px;margin-top:2px">AUJOURD\'HUI</div>' : ''}
      </div>
      ${allDay.length > 0 ? `<span style="margin-left:auto;font-size:10px;color:var(--accent);font-family:'IBM Plex Mono',monospace">${allDay.length} événement(s)</span>` : ''}
    </div>`;

  // All-day events
  if (allDay.length) {
    html += `<div style="padding:.6rem 1rem;border-bottom:1px solid var(--border);
      background:var(--bg3);display:flex;flex-wrap:wrap;gap:.35rem">
      ${allDay.map(doc => `
        <div onclick="openCalDoc('${doc.type}',${doc.id})"
          style="display:flex;align-items:center;gap:5px;padding:3px 10px;border-radius:20px;
            background:${doc.color}18;border:1px solid ${doc.color}44;cursor:pointer">
          <span style="width:6px;height:6px;border-radius:50%;background:${doc.color}"></span>
          <span style="font-family:'IBM Plex Mono',monospace;font-size:9px;color:${doc.color};font-weight:700">${escapeHtml(doc.short)}</span>
          <span style="font-size:10px;color:var(--text)">${escapeHtml(doc.num)}</span>
          <span style="font-size:10px;color:var(--muted)">— ${escapeHtml(doc.title)}</span>
          ${doc.status ? `<span style="font-size:8px;color:var(--muted);font-family:'IBM Plex Mono',monospace">${doc.status}</span>` : ''}
        </div>`).join('')}
    </div>`;
  }

  // Time grid
  html += `<div style="display:grid;grid-template-columns:50px 1fr">`;
  HOURS.forEach(h => {
    const hSlots = slots.filter(s =>
      s.startH != null && (Math.floor(s.startH) === h || (s.startH < h && (s.endH || s.startH + 1) > h)));
    html += `
      <div style="font-family:'IBM Plex Mono',monospace;font-size:9px;color:var(--muted);
        text-align:right;padding:.35rem .5rem 0;border-top:1px solid var(--border)">${String(h).padStart(2,'0')}:00</div>
      <div onclick="calQuickCreate(event,'${ds}',${h})"
        style="border-top:1px solid var(--border);min-height:48px;padding:3px 8px;position:relative;cursor:crosshair">
        ${hSlots.map(s => `
          <div style="background:${escapeHtml(DOC_TYPES.slot.color)}20;border-left:3px solid ${escapeHtml(DOC_TYPES.slot.color)};
            border-radius:3px;padding:3px 8px;margin-bottom:3px">
            <div style="font-family:'IBM Plex Mono',monospace;font-size:9px;color:${escapeHtml(DOC_TYPES.slot.color)};font-weight:700">
              PL — ${s.raw.of_numero || ''}
            </div>
            <div style="font-size:10px;color:var(--text)">${escapeHtml(s.raw.machine_nom || '')} ${escapeHtml(s.raw.operateur_prenom || '')} ${escapeHtml(s.raw.operateur_nom || '')}</div>
            <div style="font-size:9px;color:var(--muted)">${escapeHtml((s.raw.date_debut || '').slice(11,16))} → ${escapeHtml((s.raw.date_fin || '').slice(11,16))}</div>
          </div>`).join('')}
        ${isToday && h === nowH
          ? `<div style="position:absolute;left:0;right:0;top:${nowM / 60 * 48}px;height:1.5px;background:var(--red);z-index:5">
               <div style="position:absolute;left:-4px;top:-2.5px;width:7px;height:7px;border-radius:50%;background:var(--red)"></div>
             </div>` : ''}
      </div>`;
  });
  html += '</div></div>';
  grid.innerHTML = html;
}

// ── Agenda / List view ────────────────────────────────────────────

function _renderList() {
  const grid  = $('cal-grid'); if (!grid) return;
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const start = new Date(today); start.setDate(today.getDate() - 7);
  const end   = new Date(today); end.setDate(today.getDate() + 60);

  // ── Overdue panel (KPI chip click) ──────────────────────
  let overdueHtml = '';
  if (_calOverdueMode) {
    const overdueOFs = _calOFs
      .filter(o => o.date_echeance && new Date(o.date_echeance) < today && !['COMPLETED','CANCELLED'].includes(o.statut))
      .sort((a, b) => new Date(a.date_echeance) - new Date(b.date_echeance));

    overdueHtml = `
      <div style="margin-bottom:1rem;border:1px solid rgba(239,68,68,.3);border-radius:8px;overflow:hidden">
        <div style="display:flex;align-items:center;padding:.55rem 1rem;
          background:rgba(239,68,68,.12);border-bottom:1px solid rgba(239,68,68,.2)">
          <span style="font-family:'IBM Plex Mono',monospace;font-size:9px;color:#EF4444;letter-spacing:1.5px;font-weight:700">
            RETARDS — ${overdueOFs.length} ORDRE(S) EN RETARD
          </span>
          <button onclick="_calOverdueMode=false;renderCalendar()"
            style="margin-left:auto;background:none;border:none;cursor:pointer;color:var(--muted);font-size:13px;padding:0 4px;line-height:1">✕</button>
        </div>
        <div style="padding:.5rem .75rem;background:rgba(239,68,68,.04)">
          ${overdueOFs.length === 0
            ? '<div style="font-size:11px;color:var(--green);font-family:\'IBM Plex Mono\',monospace;padding:.5rem 0">Aucun OF en retard.</div>'
            : overdueOFs.map(o => {
                const color = _ofColor(o);
                const days  = Math.floor((today - new Date(o.date_echeance)) / 86400000);
                return `
                  <div onclick="openCalDoc('of',${o.id})"
                    style="display:flex;align-items:center;gap:.6rem;padding:.4rem .6rem;
                      background:var(--bg2);border:1px solid var(--border);border-left:3px solid ${color};
                      border-radius:4px;margin-bottom:3px;cursor:pointer;transition:background .1s"
                    onmouseover="this.style.background='var(--bg3)'"
                    onmouseout="this.style.background='var(--bg2)'">
                    <span style="font-family:'IBM Plex Mono',monospace;font-size:9px;color:${color};font-weight:700;min-width:20px">OF</span>
                    <span style="font-family:'IBM Plex Mono',monospace;font-size:10px;color:${color};min-width:90px">${escapeHtml(o.numero)}</span>
                    <span style="font-size:11px;color:var(--text);flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(o.produit_nom || '—')}</span>
                    <span style="font-size:9px;color:var(--muted);margin-right:.25rem">${String(o.date_echeance || '').slice(0, 10)}</span>
                    <span style="font-family:'IBM Plex Mono',monospace;font-size:8px;color:#EF4444;background:rgba(239,68,68,.12);padding:1px 6px;border-radius:8px;white-space:nowrap">+${days}j</span>
                  </div>`;
              }).join('')}
        </div>
      </div>`;
  }

  let html = '', hasAny = false;
  const cur = new Date(start);

  while (cur <= end) {
    const ds   = _ds(cur);
    const docs = _docsForDate(ds);
    if (docs.length) {
      hasAny = true;
      const isToday = cur.getTime() === today.getTime();
      const isPast  = cur < today;
      const dayIdx  = (cur.getDay() + 6) % 7;

      html += `<div style="margin-bottom:.5rem">
        <div style="display:flex;align-items:center;gap:.75rem;padding:.35rem .85rem;
          background:${isToday?'rgba(212,43,43,.11)':'var(--bg3)'};
          border-left:3px solid ${isToday?'var(--red)':isPast?'var(--muted)':'var(--border)'};
          border-radius:0 4px 4px 0;margin-bottom:.3rem">
          <span style="font-family:'Bebas Neue',sans-serif;font-size:22px;
            color:${isToday?'var(--red)':isPast?'var(--muted)':'var(--text)'};line-height:1;min-width:26px">${cur.getDate()}</span>
          <span style="font-family:'IBM Plex Mono',monospace;font-size:9px;
            color:${isToday?'var(--red)':'var(--muted)'};letter-spacing:1px">
            ${DAY_FULL[dayIdx].toUpperCase()}, ${MONTH_FR[cur.getMonth()]} ${cur.getFullYear()}
          </span>
          ${isToday ? '<span style="font-family:\'IBM Plex Mono\',monospace;font-size:8px;background:var(--red);color:#fff;padding:1px 7px;border-radius:8px">AUJOURD\'HUI</span>' : ''}
          <span style="margin-left:auto;font-family:\'IBM Plex Mono\',monospace;font-size:9px;color:var(--muted)">${docs.length} evt</span>
        </div>
        <div style="padding-left:1rem">
          ${docs.map(doc => `
            <div onclick="openCalDoc('${doc.type}',${doc.id})"
              style="display:flex;align-items:center;gap:.6rem;padding:.35rem .75rem;
                background:var(--bg2);border:1px solid var(--border);border-left:3px solid ${doc.color};
                border-radius:4px;margin-bottom:3px;cursor:pointer;transition:background .1s"
              onmouseover="this.style.background='var(--bg3)'"
              onmouseout="this.style.background='var(--bg2)'">
              <span style="font-family:'IBM Plex Mono',monospace;font-size:9px;color:${doc.color};min-width:20px;font-weight:700">${escapeHtml(doc.short)}</span>
              <span style="font-family:'IBM Plex Mono',monospace;font-size:10px;color:${doc.color};min-width:90px">${escapeHtml(doc.num)}</span>
              <span style="font-size:11px;color:var(--text);flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(doc.title)}</span>
              ${doc.status ? `<span style="font-family:'IBM Plex Mono',monospace;font-size:8px;color:var(--muted);background:var(--bg3);padding:1px 6px;border-radius:8px;white-space:nowrap">${doc.status}</span>` : ''}
            </div>`).join('')}
        </div>
      </div>`;
    }
    cur.setDate(cur.getDate() + 1);
  }

  grid.innerHTML = `<div style="max-height:72vh;overflow-y:auto;padding-right:4px">
    ${overdueHtml}
    ${hasAny ? html : (!_calOverdueMode ? '<div style="text-align:center;padding:3rem;color:var(--muted);font-family:\'IBM Plex Mono\',monospace;font-size:11px">Aucun événement dans les 60 prochains jours.</div>' : '')}
  </div>`;
}

// ── Day sidebar ───────────────────────────────────────────────────

function _renderSidebar(dateStr) {
  const sidebar = $('cal-sidebar');
  if (!sidebar) return;
  const docs = _docsForDate(dateStr);

  if (!docs.length) {
    sidebar.style.display = 'none';
    _calSelectedDay = null;
    if (_calView === 'month') _renderMonth();
    if (_calView === 'week')  _renderWeek();
    return;
  }

  const d      = new Date(dateStr + 'T12:00:00');
  const today  = new Date(); today.setHours(0, 0, 0, 0);
  const isToday = d.getTime() === today.getTime();
  const isPast  = d < today;
  const dayIdx  = (d.getDay() + 6) % 7;

  // Group by type
  const grouped = {};
  docs.forEach(doc => { (grouped[doc.type] = grouped[doc.type] || []).push(doc); });

  sidebar.style.display = 'block';
  sidebar.innerHTML = `
    <div style="background:var(--bg2);border:1px solid var(--border);border-radius:8px;
      overflow:hidden;position:sticky;top:1rem">

      <div style="padding:.75rem 1rem;background:${isToday?'rgba(212,43,43,.1)':'var(--bg3)'};
        border-bottom:1px solid var(--border);display:flex;align-items:flex-start">
        <div style="display:flex;align-items:baseline;gap:.4rem;flex:1">
          <span style="font-family:'Bebas Neue',sans-serif;font-size:30px;
            color:${isToday?'var(--red)':isPast?'var(--muted)':'var(--text)'};line-height:1">${d.getDate()}</span>
          <div>
            <div style="font-family:'IBM Plex Mono',monospace;font-size:8px;color:var(--muted);letter-spacing:1px">${DAY_FULL[dayIdx].toUpperCase()}</div>
            <div style="font-family:'IBM Plex Mono',monospace;font-size:9px;color:var(--muted)">${MONTH_FR[d.getMonth()]} ${d.getFullYear()}</div>
          </div>
        </div>
        <button onclick="_closeSidebar()" style="background:none;border:none;cursor:pointer;
          color:var(--muted);font-size:14px;padding:2px 4px;line-height:1">✕</button>
      </div>

      <div style="max-height:65vh;overflow-y:auto">
        ${Object.entries(grouped).map(([type, typeDocs]) => `
          <div style="padding:.55rem .85rem;border-bottom:1px solid var(--border)">
            <div style="font-family:'IBM Plex Mono',monospace;font-size:8px;letter-spacing:1.5px;
              color:${DOC_TYPES[type]?.color||'var(--muted)'};text-transform:uppercase;
              margin-bottom:.35rem;font-weight:700">
              ${escapeHtml(DOC_TYPES[type]?.label || type)} (${typeDocs.length})</div>
            ${typeDocs.map(doc => `
              <div onclick="openCalDoc('${doc.type}',${doc.id})"
                style="padding:.4rem .5rem;border-radius:5px;border-left:2px solid ${doc.color};
                  background:${doc.color}0e;cursor:pointer;margin-bottom:.3rem;transition:background .1s"
                onmouseover="this.style.background='${doc.color}22'"
                onmouseout="this.style.background='${doc.color}0e'">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:.25rem">
                  <span style="font-family:'IBM Plex Mono',monospace;font-size:10px;color:${doc.color};font-weight:700">${escapeHtml(doc.num)}</span>
                  ${doc.status ? `<span style="font-size:7px;color:var(--muted);background:var(--bg3);padding:1px 4px;border-radius:4px;font-family:'IBM Plex Mono',monospace">${doc.status}</span>` : ''}
                </div>
                <div style="font-size:10px;color:var(--text);margin-top:1px;
                  white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(doc.title)}</div>
                ${doc.extra ? `<div style="font-size:9px;color:var(--muted);margin-top:1px">${escapeHtml(doc.extra)}</div>` : ''}
                ${doc.quantite != null ? `<div style="font-size:9px;color:var(--muted)">Qté: ${doc.quantite}${doc.priorite ? ' · ' + doc.priorite : ''}</div>` : ''}
              </div>`).join('')}
          </div>`).join('')}
      </div>

      <div style="padding:.5rem .85rem;border-top:1px solid var(--border)">
        <button onclick="calSetView('day');_calDate=new Date('${dateStr}T12:00:00');renderCalendar();"
          style="width:100%;background:var(--bg3);border:1px solid var(--border);border-radius:5px;
            padding:.3rem;cursor:pointer;font-family:'IBM Plex Mono',monospace;font-size:9px;color:var(--muted)">
          Voir jour complet →
        </button>
      </div>
    </div>`;
}

function _closeSidebar() {
  _calSelectedDay = null;
  const sidebar = $('cal-sidebar');
  if (sidebar) sidebar.style.display = 'none';
  if (_calView === 'month') _renderMonth();
  if (_calView === 'week')  _renderWeek();
}

// ── Document navigation ───────────────────────────────────────────

function openCalDoc(type, id) {
  const nav = { of:'orders', da:'achats', bc:'achats', br:'achats', qc:'qualite', maint:'maintenance', slot:'planning' };
  if (type === 'of' && typeof openOFDetail === 'function') { openOFDetail(id); return; }
  if (nav[type]) navigate(nav[type]);
}

// ── Controls ──────────────────────────────────────────────────────

function calDayClick(dateStr) {
  if (_calSelectedDay === dateStr) { _closeSidebar(); return; }
  _calSelectedDay = dateStr;
  const sidebar = $('cal-sidebar');
  if (sidebar) sidebar.style.display = 'block';
  if (_calView === 'month') _renderMonth();
  else if (_calView === 'week') _renderWeek();
  _renderSidebar(dateStr);
}

function calToggleFilter(type) {
  _calFilters[type] = !_calFilters[type];
  renderCalendar();
}

function calNav(dir) {
  _calSelectedDay = null;
  if      (_calView === 'month') _calDate = new Date(_calDate.getFullYear(), _calDate.getMonth() + dir, 1);
  else if (_calView === 'week')  { _calDate = new Date(_calDate); _calDate.setDate(_calDate.getDate() + dir * 7); }
  else if (_calView === 'day')   { _calDate = new Date(_calDate); _calDate.setDate(_calDate.getDate() + dir); }
  renderCalendar();
}

function calToday()      { _calDate = new Date(); _calSelectedDay = null; _calOverdueMode = false; renderCalendar(); }
function calSetView(v)   { _calView = v; _calSelectedDay = null; _calOverdueMode = false; renderCalendar(); }

function calKPIClick(type) {
  _calSelectedDay = null;
  switch (type) {
    case 'overdue':
      _calView = 'list';
      _calOverdueMode = true;
      break;
    case 'week':
      _calDate = new Date();
      _calView = 'week';
      _calOverdueMode = false;
      break;
    case 'today':
      _calDate = new Date();
      _calView = 'day';
      _calOverdueMode = false;
      break;
  }
  renderCalendar();
}

// ── Quick Planner popup (time-slot click) ─────────────────

function calQuickCreate(evt, dateStr, hour) {
  evt.stopPropagation();
  document.getElementById('cal-qc-popup')?.remove();

  const d      = new Date(dateStr + 'T12:00:00');
  const dayIdx = (d.getDay() + 6) % 7;
  const hStr   = String(hour).padStart(2, '0') + ':00';
  const hEnd   = String(hour + 1).padStart(2, '0') + ':00';

  const popup  = document.createElement('div');
  popup.id     = 'cal-qc-popup';
  popup.style.cssText = [
    'position:fixed',
    `left:${Math.min(evt.clientX + 4, window.innerWidth - 232)}px`,
    `top:${Math.min(evt.clientY + 4, window.innerHeight - 220)}px`,
    'width:224px',
    'background:var(--bg2)',
    'border:1px solid var(--border)',
    'border-radius:10px',
    'box-shadow:0 8px 32px rgba(0,0,0,.45)',
    'z-index:9999',
    'overflow:hidden',
    'animation:fadeIn .12s ease',
  ].join(';');

  popup.innerHTML = `
    <div style="padding:.55rem .9rem;background:var(--bg3);border-bottom:1px solid var(--border)">
      <div style="font-family:'IBM Plex Mono',monospace;font-size:8px;color:var(--muted);letter-spacing:1px;margin-bottom:2px">
        PLANIFIER — ${DAY_FR[dayIdx]} ${d.getDate()} ${MONTH_FR[d.getMonth()].slice(0,3).toUpperCase()}
      </div>
      <div style="font-family:'Bebas Neue',sans-serif;font-size:22px;color:var(--accent);line-height:1">
        ${hStr} <span style="font-size:14px;color:var(--muted)">→ ${hEnd}</span>
      </div>
    </div>
    ${[
      { type:'slot', label:'Créneau Production', color:'#06B6D4' },
      { type:'da',   label:"Demande d'Achat",    color:'#F5A623' },
      { type:'bc',   label:'Bon de Commande',    color:'#3B82F6' },
      { type:'bl',   label:'Livraison / BL',     color:'#22C55E' },
    ].map(opt => `
      <div onclick="calQuickAction('${opt.type}','${dateStr}',${hour})"
        style="display:flex;align-items:center;gap:.65rem;padding:.45rem .9rem;
          cursor:pointer;border-bottom:1px solid var(--border);transition:background .1s"
        onmouseover="this.style.background='var(--bg3)'"
        onmouseout="this.style.background='transparent'">
        <span style="width:8px;height:8px;border-radius:50%;background:${opt.color};flex-shrink:0"></span>
        <span style="font-size:11px;color:var(--text)">${escapeHtml(opt.label)}</span>
        <span style="margin-left:auto;font-size:11px;color:var(--muted)">+</span>
      </div>`).join('')}
  `;

  document.body.appendChild(popup);

  // Close on outside click (deferred so current click doesn't immediately close it)
  setTimeout(() => {
    function _closeQC(e) {
      if (!document.getElementById('cal-qc-popup')?.contains(e.target)) {
        document.getElementById('cal-qc-popup')?.remove();
        document.removeEventListener('click', _closeQC);
      }
    }
    document.addEventListener('click', _closeQC);
  }, 10);
}

async function calQuickAction(type, dateStr, hour) {
  document.getElementById('cal-qc-popup')?.remove();
  const startDT = `${dateStr}T${String(hour).padStart(2,'0')}:00`;
  const endDT   = `${dateStr}T${String(hour + 1).padStart(2,'0')}:00`;

  switch (type) {
    case 'slot':
      // Load machines/operators first if planning modal selects are empty
      if (typeof openPlanningModal === 'function') {
        if (!$('pl-machine')?.options.length || $('pl-machine').options.length <= 1) {
          try {
            const [machines, ops] = await Promise.all([api('/api/machines'), api('/api/operateurs')]);
            if (machines && $('pl-machine'))
              $('pl-machine').innerHTML = '<option value="">— Aucune —</option>' +
                machines.filter(m => m.statut === 'OPERATIONNELLE')
                  .map(m => `<option value="${m.id}">${escapeHtml(m.nom)} · ${escapeHtml(m.atelier)}</option>`).join('');
            if (ops && $('pl-op'))
              $('pl-op').innerHTML = '<option value="">— Aucun —</option>' +
                ops.map(o => `<option value="${o.id}">${escapeHtml(o.prenom)} ${escapeHtml(o.nom)}${o.specialite ? ' (' + escapeHtml(o.specialite) + ')' : ''}</option>`).join('');
          } catch {}
        }
        openPlanningModal();
        setTimeout(() => {
          if ($('pl-debut')) $('pl-debut').value = startDT.slice(0, 16);
          if ($('pl-fin'))   $('pl-fin').value   = endDT.slice(0, 16);
          if (typeof updatePlDuration === 'function') updatePlDuration();
        }, 80);
      }
      break;

    case 'da':
      if (typeof openModal === 'function') {
        openModal('m-da');
        setTimeout(() => { if ($('da-besoin')) $('da-besoin').value = dateStr; }, 80);
      }
      break;

    case 'bc':
      if (typeof openModal === 'function') {
        openModal('m-bc');
        setTimeout(() => { if ($('bc-date-liv')) $('bc-date-liv').value = dateStr; }, 80);
      }
      break;

    case 'bl':
      navigate('bl');
      break;
  }
}

window.pageLoaders = window.pageLoaders || {};
window.pageLoaders['calendar'] = loadCalendar;
