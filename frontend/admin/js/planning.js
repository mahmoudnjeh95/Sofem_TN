// ── planning.js — SOFEM MES v6.0 — Enterprise Planning Module ─────────────

// ── State ─────────────────────────────────────────────────────────────────
let _planData      = [];
let _planOFs       = [];
let _planMachines  = [];
let _planOps       = [];
let _planMaint     = [];
let _planBLs       = [];
let _planBCs       = [];
let _planView      = 'gantt';       // 'gantt' | 'table'
let _planWeekStart = null;
let _planFilters   = { type: '', machine: '', status: '', operator: '' };
let _planEditId    = null;
// legacy alias used by calendar.js quick-planner
let _planningOFs   = [];

// ── Config ────────────────────────────────────────────────────────────────
const PLAN_TYPE = {
  PRODUCTION:  { label: 'Production',  color: '#D42B2B', short: 'PROD'  },
  MAINTENANCE: { label: 'Maintenance', color: '#EC4899', short: 'MAINT' },
  LIVRAISON:   { label: 'Livraison',   color: '#22C55E', short: 'LIV'   },
  ACHAT:       { label: 'Achat',       color: '#3B82F6', short: 'ACHAT' },
  QUALITE:     { label: 'Qualité',     color: '#8B5CF6', short: 'QC'    },
  AUTRE:       { label: 'Autre',       color: '#6B7280', short: 'AUTRE' },
};
const PLAN_STATUS = {
  PLANIFIE: { label: 'Planifié',  color: '#6B7280', next: 'EN_COURS' },
  EN_COURS: { label: 'En cours',  color: '#F59E0B', next: 'TERMINE'  },
  TERMINE:  { label: 'Terminé',   color: '#22C55E', next: null       },
  ANNULE:   { label: 'Annulé',    color: '#EF4444', next: null       },
};
const PLAN_PRIO = {
  BASSE:   { label: 'Basse',   color: '#6B7280' },
  NORMALE: { label: 'Normale', color: '#3B82F6' },
  HAUTE:   { label: 'Haute',   color: '#F59E0B' },
  URGENTE: { label: 'URGENT',  color: '#EF4444' },
};
// kept for OF card render (backward compat)
const STATUS_COLOR = { DRAFT:'#6B7280', APPROVED:'#3B82F6', IN_PROGRESS:'#F59E0B', COMPLETED:'#22C55E', CANCELLED:'#EF4444' };
const STATUS_LABEL = { DRAFT:'Brouillon', APPROVED:'Approuvé', IN_PROGRESS:'En cours', COMPLETED:'Terminé', CANCELLED:'Annulé' };
const PRIO_LABEL   = { LOW: t('prio.low'), NORMAL: t('prio.normal'), HIGH: t('prio.high'), URGENT: t('prio.urgent') };

// ── Week helpers ──────────────────────────────────────────────────────────
function _initWeek() {
  if (_planWeekStart) return;
  const t = new Date(); t.setHours(0,0,0,0);
  const diff = (t.getDay() + 6) % 7;
  _planWeekStart = new Date(t); _planWeekStart.setDate(t.getDate() - diff);
}
function planNavWeek(dir) {
  _planWeekStart.setDate(_planWeekStart.getDate() + dir * 7);
  _renderPlanningPage();
}
function planWeekToday() {
  _planWeekStart = null; _initWeek(); _renderPlanningPage();
}
function setPlanView(v) {
  _planView = v; _renderPlanningPage();
}

// ── Load ──────────────────────────────────────────────────────────────────
async function loadPlanning() {
  _initWeek();
  try {
    const [rows, ofs, machines, ops] = await Promise.all([
      api('/api/planning'),
      api('/api/of'),
      api('/api/machines'),
      api('/api/operateurs'),
    ]);
    _planData     = rows     || [];
    _planOFs      = (ofs     || []).filter(o => !['COMPLETED','CANCELLED'].includes(o.statut));
    _planMachines = machines || [];
    _planOps      = ops      || [];
    _planningOFs  = _planOFs;   // legacy alias

    // Fetch non-critical data silently
    const [maints, bls, bcs] = await Promise.all([
      apiSilent('/api/maintenance').catch(() => []),
      apiSilent('/api/bl').catch(() => []),
      apiSilent('/api/achats/bc').catch(() => []),
    ]);
    _planMaint = maints || [];
    _planBLs   = bls   || [];
    _planBCs   = bcs   || [];

    _populatePlanSelects();
    _renderPlanningPage();
  } catch(e) { toast('Erreur planning: ' + e.message, 'err'); }
}

function _populatePlanSelects() {
  const sel = (id, html) => { const el = $(id); if (el) el.innerHTML = html; };

  sel('pl-machine',
    '<option value="">— Aucune —</option>' +
    _planMachines.filter(m => m.statut === 'OPERATIONNELLE')
      .map(m => `<option value="${m.id}">${escapeHtml(m.nom)}${escapeHtml(m.atelier?' · '+m.atelier:'')}</option>`).join(''));

  sel('pl-op',
    '<option value="">— Aucun —</option>' +
    _planOps.map(o => `<option value="${o.id}">${escapeHtml(o.prenom)} ${escapeHtml(o.nom)}${o.specialite ? ' (' + escapeHtml(o.specialite) + ')' : ''}</option>`).join(''));

  sel('pl-maint',
    '<option value="">— Sélectionner —</option>' +
    _planMaint.filter(m => !['FERMEE','ANNULEE'].includes(m.statut))
      .map(m => `<option value="${m.id}">${escapeHtml(m.titre||m.description||('Maint. #'+m.id))}</option>`).join(''));

  sel('pl-bl',
    '<option value="">— Sélectionner —</option>' +
    _planBLs.slice(0, 100).map(b => {
      const num  = b.numero || b.bl_numero || ('BL #' + b.id);
      const dest = b.destinataire || b.client_nom || '';
      return `<option value="${b.id}">${escapeHtml(num)}${dest ? ' — ' + escapeHtml(dest) : ''}</option>`;
    }).join(''));

  sel('pl-bc',
    '<option value="">— Sélectionner —</option>' +
    _planBCs.filter(b => !['RECU','ANNULE'].includes(b.statut))
      .map(b => `<option value="${b.id}">${escapeHtml(b.bc_numero||b.numero||('BC #'+b.id))}${b.fournisseur ? ' — ' + escapeHtml(b.fournisseur) : ''}</option>`).join(''));
}

// ── Master render ─────────────────────────────────────────────────────────
function _renderPlanningPage() {
  _renderPlanKPIs();
  _renderPlanControls();
  if (_planView === 'gantt') _renderPlanGantt();
  else _renderPlanTable();
}

// ── KPI strip ─────────────────────────────────────────────────────────────
function _renderPlanKPIs() {
  const el = $('planning-kpis');
  if (!el) return;

  const today = new Date(); today.setHours(0,0,0,0);
  const tom   = new Date(today); tom.setDate(today.getDate() + 1);
  _initWeek();
  const wEnd  = new Date(_planWeekStart); wEnd.setDate(_planWeekStart.getDate() + 7);

  const todaySlots = _planData.filter(s =>
    new Date(s.date_debut) >= today && new Date(s.date_debut) < tom &&
    !['ANNULE','TERMINE'].includes(s.statut));
  const running  = _planData.filter(s => s.statut === 'EN_COURS');
  const overdue  = _planData.filter(s =>
    new Date(s.date_fin) < today && !['TERMINE','ANNULE'].includes(s.statut));
  const weekSlots = _planData.filter(s =>
    new Date(s.date_debut) < wEnd && new Date(s.date_fin) > _planWeekStart &&
    !['ANNULE'].includes(s.statut));

  const weekMs  = weekSlots.reduce((sum, s) =>
    sum + Math.max(0, new Date(s.date_fin) - new Date(s.date_debut)), 0);
  const opMach  = _planMachines.filter(m => m.statut === 'OPERATIONNELLE').length;
  const availMs = opMach * 5 * 8 * 3600000;
  const capPct  = availMs > 0 ? Math.min(100, Math.round(weekMs / availMs * 100)) : 0;
  const capCol  = capPct > 90 ? 'var(--red)' : capPct > 70 ? '#F59E0B' : 'var(--green)';

  el.innerHTML = `
    <div class="kpi-card" style="cursor:pointer" onclick="setPlanView('table');_planFilters.status='';_renderPlanningPage()">
      <div class="kpi-val" style="color:var(--accent)">${todaySlots.length}</div>
      <div class="kpi-label">Aujourd'hui</div>
    </div>
    <div class="kpi-card" style="cursor:pointer" onclick="_planFilters.status='EN_COURS';setPlanView('table')">
      <div class="kpi-val" style="color:#F59E0B">${running.length}</div>
      <div class="kpi-label">En cours</div>
    </div>
    <div class="kpi-card" style="cursor:pointer;${overdue.length?'border-color:rgba(239,68,68,.4)':''}"
         onclick="_planFilters.status='PLANIFIE';setPlanView('table')">
      <div class="kpi-val" style="color:${overdue.length?'var(--red)':'var(--text)'}">${overdue.length}</div>
      <div class="kpi-label">En retard</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-val" style="color:${capCol}">${capPct}%</div>
      <div class="kpi-label">Charge sem.</div>
    </div>
  `;
}

// ── Controls bar ──────────────────────────────────────────────────────────
function _renderPlanControls() {
  const el = $('planning-controls');
  if (!el) return;
  _initWeek();
  const wEnd = new Date(_planWeekStart); wEnd.setDate(_planWeekStart.getDate() + 6);
  const fmt  = d => `${d.getDate()}/${d.getMonth()+1}`;
  const wLbl = `${fmt(_planWeekStart)} — ${fmt(wEnd)}/${wEnd.getFullYear()}`;

  el.innerHTML = `
    <div style="display:flex;align-items:center;gap:.5rem;flex-wrap:wrap;
      background:var(--bg2);border:1px solid var(--border);border-radius:8px;padding:.6rem .85rem;margin-bottom:.75rem">

      <button class="btn btn-ghost btn-sm" onclick="planNavWeek(-1)" title="Semaine précédente">&#8249;</button>
      <span style="font-family:'IBM Plex Mono',monospace;font-size:10px;min-width:130px;text-align:center;color:var(--text)">${wLbl}</span>
      <button class="btn btn-ghost btn-sm" onclick="planNavWeek(1)"  title="Semaine suivante">&#8250;</button>
      <button class="fbtn" onclick="planWeekToday()" style="font-size:9px;padding:2px 8px">Auj.</button>

      <div style="width:1px;height:20px;background:var(--border);margin:0 .15rem"></div>

      <select onchange="_planFilters.type=this.value;_renderPlanningPage()"
        style="background:var(--bg3);border:1px solid var(--border);border-radius:4px;
          font-family:'IBM Plex Mono',monospace;font-size:9px;color:var(--text);padding:3px 8px">
        <option value="">Tous types</option>
        ${Object.entries(PLAN_TYPE).map(([k,v])=>`<option value="${k}" ${_planFilters.type===k?'selected':''}>${escapeHtml(v.label)}</option>`).join('')}
      </select>

      <select onchange="_planFilters.machine=this.value;_renderPlanningPage()"
        style="background:var(--bg3);border:1px solid var(--border);border-radius:4px;
          font-family:'IBM Plex Mono',monospace;font-size:9px;color:var(--text);padding:3px 8px;max-width:160px">
        <option value="">Toutes machines</option>
        ${_planMachines.map(m=>`<option value="${m.id}" ${String(_planFilters.machine)===String(m.id)?'selected':''}>${escapeHtml(m.nom)}</option>`).join('')}
      </select>

      <select onchange="_planFilters.status=this.value;_renderPlanningPage()"
        style="background:var(--bg3);border:1px solid var(--border);border-radius:4px;
          font-family:'IBM Plex Mono',monospace;font-size:9px;color:var(--text);padding:3px 8px">
        <option value="">Tous statuts</option>
        ${Object.entries(PLAN_STATUS).map(([k,v])=>`<option value="${k}" ${_planFilters.status===k?'selected':''}>${escapeHtml(v.label)}</option>`).join('')}
      </select>

      <div style="margin-left:auto;display:flex;gap:3px">
        <button class="fbtn${_planView==='gantt'?' active':''}" onclick="setPlanView('gantt')" style="font-size:9px;padding:3px 10px">Gantt</button>
        <button class="fbtn${_planView==='table'?' active':''}" onclick="setPlanView('table')" style="font-size:9px;padding:3px 10px">Table</button>
      </div>
    </div>
  `;
}

// ── Helpers ───────────────────────────────────────────────────────────────
function _filterSlots(slots) {
  return slots.filter(s => {
    if (_planFilters.type    && s.type    !== _planFilters.type)                   return false;
    if (_planFilters.status  && s.statut  !== _planFilters.status)                 return false;
    if (_planFilters.machine && String(s.machine_id) !== String(_planFilters.machine)) return false;
    if (_planFilters.operator && String(s.operateur_id) !== String(_planFilters.operator)) return false;
    return true;
  });
}

function _assignLanes(slots) {
  const sorted = [...slots].sort((a,b) => new Date(a.date_debut) - new Date(b.date_debut));
  const ends   = [];
  sorted.forEach(s => {
    const start = new Date(s.date_debut);
    let li = ends.findIndex(e => e <= start);
    if (li === -1) { ends.push(new Date(0)); li = ends.length - 1; }
    ends[li] = new Date(s.date_fin);
    s._lane = li;
  });
  return sorted;
}

function _capBar(slots) {
  const active = slots.filter(s => s.statut !== 'ANNULE');
  if (!active.length) return '';
  const ms   = active.reduce((sum,s) => sum + Math.max(0, new Date(s.date_fin) - new Date(s.date_debut)), 0);
  const pct  = Math.min(100, Math.round(ms / (5 * 8 * 3600000) * 100));
  const col  = pct > 90 ? '#EF4444' : pct > 70 ? '#F59E0B' : '#22C55E';
  return `<div style="margin-top:3px;background:var(--border);border-radius:2px;height:3px">
    <div style="width:${pct}%;height:100%;background:${col};border-radius:2px"></div></div>
    <div style="font-size:7px;color:var(--muted);font-family:'IBM Plex Mono',monospace">${pct}% cap.</div>`;
}

// ── Gantt view ────────────────────────────────────────────────────────────
function _renderPlanGantt() {
  const el = $('planning-gantt');
  if (!el) return;
  _initWeek();

  const wEnd   = new Date(_planWeekStart); wEnd.setDate(_planWeekStart.getDate() + 7);
  const span   = wEnd - _planWeekStart;
  const today  = new Date(); today.setHours(0,0,0,0);
  const DAY_FR = ['Lun','Mar','Mer','Jeu','Ven','Sam','Dim'];

  const visible = _filterSlots(_planData).filter(s => {
    const d = new Date(s.date_debut), f = new Date(s.date_fin);
    return f > _planWeekStart && d < wEnd;
  });

  // Group by machine
  const byMachine = {};
  const noMachine = [];
  visible.forEach(s => {
    if (s.machine_id) {
      if (!byMachine[s.machine_id]) byMachine[s.machine_id] = { name: s.machine_nom || ('Machine #'+s.machine_id), slots: [] };
      byMachine[s.machine_id].slots.push(s);
    } else {
      noMachine.push(s);
    }
  });

  const days = Array.from({length:7}, (_,i) => {
    const d = new Date(_planWeekStart); d.setDate(_planWeekStart.getDate()+i); return d;
  });
  const todayPct = today >= _planWeekStart && today < wEnd
    ? ((today - _planWeekStart) / span * 100).toFixed(1) : null;

  const _barRow = (slots) => {
    const lanes  = _assignLanes(slots);
    const nLanes = Math.max(...lanes.map(s => s._lane + 1), 1);
    const h      = nLanes * 28 + 8;
    return { lanes, nLanes, h };
  };

  const _barHTML = (s) => {
    const st  = new Date(s.date_debut), en = new Date(s.date_fin);
    const l   = Math.max(0, (st - _planWeekStart) / span * 100);
    const w   = Math.min(100 - l, (en - st) / span * 100);
    const tc  = PLAN_TYPE[s.type]   || PLAN_TYPE.PRODUCTION;
    const sc  = PLAN_STATUS[s.statut] || PLAN_STATUS.PLANIFIE;
    const top = s._lane * 28 + 4;
    const lbl = s.titre || s.of_numero || tc.short;
    return `<div style="position:absolute;left:${l.toFixed(1)}%;width:${Math.max(w,0.8).toFixed(1)}%;
        top:${top}px;height:24px;background:${tc.color}28;border:1px solid ${tc.color};
        border-radius:4px;overflow:hidden;cursor:pointer;display:flex;align-items:center;
        padding:0 6px;z-index:1;transition:filter .12s"
        onmouseover="this.style.filter='brightness(1.25)'"
        onmouseout="this.style.filter=''"
        onclick="planEditSlot(${s.id})"
        title="${lbl} · ${sc.label} · ${String(s.date_debut).slice(0,16).replace('T',' ')} ➜ ${String(s.date_fin).slice(0,16).replace('T',' ')}">
      <div style="width:6px;height:6px;border-radius:50%;background:${sc.color};flex-shrink:0;margin-right:4px"></div>
      <span style="font-size:8px;color:${tc.color};font-family:'IBM Plex Mono',monospace;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-weight:600">${lbl}</span>
    </div>`;
  };

  const _dayLines = () => days.map((_,i) =>
    `<div style="position:absolute;left:${(i/7*100).toFixed(1)}%;top:0;bottom:0;width:1px;background:var(--border);opacity:.25"></div>`
  ).join('');

  let rows = '';

  Object.entries(byMachine).forEach(([machId, machine]) => {
    const { lanes, h } = _barRow(machine.slots);
    rows += `<div style="display:flex;border-bottom:1px solid var(--border);min-height:${h}px">
      <div style="width:130px;flex-shrink:0;padding:.3rem .6rem;border-right:1px solid var(--border);display:flex;flex-direction:column;justify-content:center">
        <div style="font-family:'IBM Plex Mono',monospace;font-size:9px;font-weight:600;color:var(--text);overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escapeHtml(machine.name)}</div>
        ${_capBar(machine.slots)}
      </div>
      <div style="flex:1;position:relative">
        ${_dayLines()}
        ${todayPct ? `<div style="position:absolute;left:${todayPct}%;top:0;bottom:0;width:2px;background:rgba(212,43,43,.35);z-index:2"></div>` : ''}
        ${lanes.map(_barHTML).join('')}
      </div>
    </div>`;
  });

  if (noMachine.length) {
    const { lanes, h } = _barRow(noMachine);
    rows += `<div style="display:flex;border-bottom:1px solid var(--border);min-height:${h}px;opacity:.8">
      <div style="width:130px;flex-shrink:0;padding:.3rem .6rem;border-right:1px solid var(--border);display:flex;align-items:center">
        <div style="font-family:'IBM Plex Mono',monospace;font-size:9px;color:var(--muted)">Sans machine</div>
      </div>
      <div style="flex:1;position:relative">
        ${_dayLines()}
        ${todayPct ? `<div style="position:absolute;left:${todayPct}%;top:0;bottom:0;width:2px;background:rgba(212,43,43,.35);z-index:2"></div>` : ''}
        ${lanes.map(_barHTML).join('')}
      </div>
    </div>`;
  }

  if (!rows) {
    rows = `<div style="padding:2.5rem;text-align:center;color:var(--muted);font-family:'IBM Plex Mono',monospace;font-size:11px;letter-spacing:1px">
      AUCUN CRÉNEAU PLANIFIÉ POUR CETTE SEMAINE</div>`;
  }

  el.innerHTML = `<div style="padding:0">
    <div style="overflow-x:auto">
      <div style="min-width:620px">
        <div style="display:flex;border-bottom:1px solid var(--border);background:var(--bg3)">
          <div style="width:130px;flex-shrink:0;padding:.3rem .6rem;font-family:'IBM Plex Mono',monospace;font-size:8px;color:var(--muted);letter-spacing:1px;border-right:1px solid var(--border)">RESSOURCE</div>
          <div style="flex:1;display:grid;grid-template-columns:repeat(7,1fr)">
            ${days.map((d,i) => {
              const iso   = today.toISOString().slice(0,10);
              const isToday = d.toISOString().slice(0,10) === iso;
              return `<div style="text-align:center;padding:.3rem 0;font-family:'IBM Plex Mono',monospace;font-size:9px;
                color:${isToday?'var(--red)':'var(--muted)'};font-weight:${isToday?700:400};
                border-left:1px solid var(--border)">
                ${DAY_FR[i]}<br><span style="font-size:10px;color:${isToday?'var(--red)':'var(--text)'}">${d.getDate()}</span>
              </div>`;
            }).join('')}
          </div>
        </div>
        ${rows}
      </div>
    </div>
    <!-- Type legend -->
    <div style="display:flex;gap:1rem;padding:.6rem .75rem;border-top:1px solid var(--border);flex-wrap:wrap">
      ${Object.entries(PLAN_TYPE).map(([k,v])=>
        `<div style="display:flex;align-items:center;gap:4px;font-family:'IBM Plex Mono',monospace;font-size:8px;color:var(--muted)">
          <div style="width:8px;height:8px;border-radius:2px;background:${v.color};opacity:.8"></div>${escapeHtml(v.label)}
        </div>`).join('')}
      <div style="margin-left:auto;display:flex;gap:.5rem;align-items:center">
        ${Object.entries(PLAN_STATUS).map(([k,v])=>
          `<div style="display:flex;align-items:center;gap:3px;font-family:'IBM Plex Mono',monospace;font-size:8px;color:var(--muted)">
            <div style="width:6px;height:6px;border-radius:50%;background:${v.color}"></div>${escapeHtml(v.label)}
          </div>`).join('')}
      </div>
    </div>
  </div>`;
}

// ── Table view ────────────────────────────────────────────────────────────
function _renderPlanTable() {
  const el = $('planning-gantt');
  if (!el) return;

  const today    = new Date(); today.setHours(0,0,0,0);
  const filtered = _filterSlots(_planData)
    .sort((a,b) => new Date(a.date_debut) - new Date(b.date_debut));

  const _dur = (s) => {
    const ms = new Date(s.date_fin) - new Date(s.date_debut);
    if (ms <= 0) return '—';
    const h = Math.floor(ms / 3600000), m = Math.floor((ms % 3600000) / 60000);
    return h > 0 ? `${h}h${m>0?m+'m':''}` : `${m}m`;
  };

  const _ref = (s) => {
    if (s.titre) return s.titre;
    if (s.of_numero) return s.of_numero;
    if (s.bl_numero) return s.bl_numero;
    if (s.bc_numero) return s.bc_numero;
    if (s.maintenance_titre) return s.maintenance_titre;
    return PLAN_TYPE[s.type]?.label || s.type;
  };

  el.innerHTML = `<div style="overflow-x:auto">
    <table style="width:100%;border-collapse:collapse">
      <thead>
        <tr style="background:var(--bg3)">
          ${['TYPE','TITRE / RÉFERENCE','MACHINE','OPÉRATEUR','DÉBUT','FIN','DUR.','STATUT','PRIO',''].map(h =>
            `<th style="padding:.4rem .6rem;font-family:'IBM Plex Mono',monospace;font-size:8px;letter-spacing:1px;color:var(--muted);font-weight:600;text-align:left;white-space:nowrap">${h}</th>`
          ).join('')}
        </tr>
      </thead>
      <tbody>
        ${!filtered.length
          ? `<tr><td colspan="10" style="text-align:center;padding:2.5rem;color:var(--muted);font-family:'IBM Plex Mono',monospace;font-size:11px;letter-spacing:1px">AUCUN CRÉNEAU</td></tr>`
          : filtered.map(s => {
              const tc  = PLAN_TYPE[s.type]   || PLAN_TYPE.PRODUCTION;
              const sc  = PLAN_STATUS[s.statut] || PLAN_STATUS.PLANIFIE;
              const pc  = PLAN_PRIO[s.priorite] || PLAN_PRIO.NORMALE;
              const ovd = new Date(s.date_fin) < today && !['TERMINE','ANNULE'].includes(s.statut);
              const ref = _ref(s);
              return `<tr style="border-bottom:1px solid var(--border);${ovd?'background:rgba(239,68,68,.04)':''}transition:background .1s"
                onmouseover="this.style.background='var(--bg3)'" onmouseout="this.style.background='${ovd?'rgba(239,68,68,.04)':'transparent'}'">
                <td style="padding:.35rem .6rem">
                  <span style="font-family:'IBM Plex Mono',monospace;font-size:8px;color:${tc.color};
                    background:${tc.color}18;border:1px solid ${tc.color}44;padding:1px 7px;border-radius:10px">${escapeHtml(tc.label)}</span>
                </td>
                <td style="padding:.35rem .6rem;max-width:180px">
                  <div style="font-size:11px;color:var(--text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${ref}</div>
                  ${s.produit_nom?`<div style="font-size:9px;color:var(--muted);font-family:'IBM Plex Mono',monospace">${escapeHtml(s.produit_nom)}</div>`:''}
                  ${ovd?`<div style="font-size:8px;color:var(--red);font-family:'IBM Plex Mono',monospace">EN RETARD</div>`:''}
                </td>
                <td style="padding:.35rem .6rem;font-size:11px;color:var(--muted)">${escapeHtml(s.machine_nom||'—')}</td>
                <td style="padding:.35rem .6rem;font-size:11px;color:var(--muted)">${escapeHtml(s.operateur_prenom?s.operateur_prenom+' '+s.operateur_nom:'—')}</td>
                <td style="padding:.35rem .6rem;font-family:'IBM Plex Mono',monospace;font-size:9px;color:${ovd?'var(--red)':'var(--muted)'};white-space:nowrap">
                  ${String(s.date_debut||'').slice(0,16).replace('T',' ')}
                </td>
                <td style="padding:.35rem .6rem;font-family:'IBM Plex Mono',monospace;font-size:9px;color:${ovd?'var(--red)':'var(--muted)'};white-space:nowrap">
                  ${String(s.date_fin||'').slice(0,16).replace('T',' ')}
                </td>
                <td style="padding:.35rem .6rem;font-family:'IBM Plex Mono',monospace;font-size:9px;color:var(--muted)">${_dur(s)}</td>
                <td style="padding:.35rem .6rem">
                  <span style="font-family:'IBM Plex Mono',monospace;font-size:8px;color:${sc.color};
                    background:${sc.color}18;border:1px solid ${sc.color}44;padding:1px 7px;border-radius:10px">${escapeHtml(sc.label)}</span>
                </td>
                <td style="padding:.35rem .6rem">
                  <span style="font-family:'IBM Plex Mono',monospace;font-size:9px;color:${pc.color};font-weight:600">${escapeHtml(pc.label)}</span>
                </td>
                <td style="padding:.35rem .6rem">
                  <div style="display:flex;gap:3px;justify-content:flex-end">
                    ${sc.next ? `<button class="fbtn" style="font-size:8px;padding:1px 6px;color:${escapeHtml(PLAN_STATUS[sc.next].color)}"
                        onclick="planAdvanceStatus(${s.id},'${sc.next}')"
                        title="${escapeHtml(PLAN_STATUS[sc.next].label)}">&#9654;</button>` : ''}
                    <button class="fbtn" style="font-size:8px;padding:1px 6px" onclick="planEditSlot(${s.id})" title="Modifier">&#9998;</button>
                    <button class="fbtn" style="font-size:8px;padding:1px 6px;color:var(--red)" onclick="planDeleteSlot(${s.id})" title="Supprimer">&#10005;</button>
                  </div>
                </td>
              </tr>`;
          }).join('')}
      </tbody>
    </table>
  </div>`;
}

// ── Modal helpers ─────────────────────────────────────────────────────────
function plSetType(type, btn) {
  const t = $(  'pl-type'); if (t) t.value = type;

  document.querySelectorAll('[data-pl-type]').forEach(b =>
    b.classList.toggle('active', b.dataset.plType === type));

  const show = (id, vis) => { const el = $(id); if (el) el.style.display = vis ? '' : 'none'; };
  const ofNeeded   = ['PRODUCTION','LIVRAISON'].includes(type);
  const maintNeeded = type === 'MAINTENANCE';
  const bcNeeded   = type === 'ACHAT';
  const blNeeded   = type === 'LIVRAISON';
  const machineOK  = ['PRODUCTION','MAINTENANCE','QUALITE'].includes(type);

  show('pl-of-section',    ofNeeded);
  show('pl-maint-section', maintNeeded);
  show('pl-bc-section',    bcNeeded);
  show('pl-bl-section',    blNeeded);
  show('pl-machine-row',   machineOK);
}

function openPlanningModal(prefillDate, prefillHour) {
  _planEditId = null;

  // Reset type to PRODUCTION
  plSetType('PRODUCTION', null);

  // Reset OF picker
  const ofLabel = $('pl-of-label');
  if ($('pl-of'))  $('pl-of').value  = '';
  if (ofLabel)    { ofLabel.textContent = '— Cliquer pour sélectionner un OF —'; ofLabel.style.color = 'var(--muted)'; ofLabel.style.fontWeight = 'normal'; }
  if ($('pl-of-info')) $('pl-of-info').style.display = 'none';

  // Reset selects
  ['pl-machine','pl-op','pl-maint','pl-bl','pl-bc'].forEach(id => { const el=$(id); if(el) el.value=''; });

  // Reset other fields
  ['pl-debut','pl-fin','pl-notes','pl-titre'].forEach(id => { const el=$(id); if(el) el.value=''; });
  if ($('pl-priorite')) $('pl-priorite').value = 'NORMALE';
  if ($('pl-duration')) $('pl-duration').style.display = 'none';

  // Pre-fill dates if coming from calendar quick-planner
  if (prefillDate && prefillHour !== undefined) {
    const d = new Date(prefillDate + 'T' + String(prefillHour).padStart(2,'0') + ':00');
    const e = new Date(d); e.setHours(d.getHours() + 2);
    if ($('pl-debut')) $('pl-debut').value = d.toISOString().slice(0,16);
    if ($('pl-fin'))   $('pl-fin').value   = e.toISOString().slice(0,16);
    updatePlDuration();
  }

  // Update modal title
  const title = $('pl-modal-title'); if (title) title.textContent = 'NOUVEAU CRÉNEAU';
  openModal('modal-planning');
}

async function planEditSlot(id) {
  const s = _planData.find(x => x.id === id);
  if (!s) return;

  _planEditId = id;
  const type = s.type || 'PRODUCTION';

  plSetType(type, null);
  if ($('pl-type')) $('pl-type').value = type;

  const ofLabel = $('pl-of-label');
  if ($('pl-of')) $('pl-of').value = s.of_id || '';
  if (ofLabel) {
    ofLabel.textContent  = s.of_numero ? `${s.of_numero}${s.produit_nom?' — '+s.produit_nom:''}` : '— Aucun OF —';
    ofLabel.style.color  = s.of_numero ? 'var(--text)' : 'var(--muted)';
    ofLabel.style.fontWeight = s.of_numero ? '500' : 'normal';
  }
  if ($('pl-of-info')) {
    if (s.of_id) {
      $('pl-of-info').style.display    = 'block';
      if ($('pl-info-produit'))  $('pl-info-produit').textContent  = s.produit_nom  || '—';
      if ($('pl-info-client'))   $('pl-info-client').textContent   = '—';
      if ($('pl-info-qte'))      $('pl-info-qte').textContent      = '—';
      if ($('pl-info-deadline')) $('pl-info-deadline').textContent = '—';
      if ($('pl-info-prio'))     $('pl-info-prio').textContent     = s.priorite || '—';
    } else {
      $('pl-of-info').style.display = 'none';
    }
  }

  if ($('pl-titre'))    $('pl-titre').value    = s.titre    || '';
  if ($('pl-priorite')) $('pl-priorite').value = s.priorite || 'NORMALE';
  if ($('pl-machine'))  $('pl-machine').value  = s.machine_id  || '';
  if ($('pl-op'))       $('pl-op').value       = s.operateur_id || '';
  if ($('pl-maint'))    $('pl-maint').value    = s.maintenance_id || '';
  if ($('pl-bl'))       $('pl-bl').value       = s.bl_id     || '';
  if ($('pl-bc'))       $('pl-bc').value       = s.bc_id     || '';

  if ($('pl-debut')) $('pl-debut').value = s.date_debut ? String(s.date_debut).slice(0,16).replace(' ','T') : '';
  if ($('pl-fin'))   $('pl-fin').value   = s.date_fin   ? String(s.date_fin).slice(0,16).replace(' ','T')   : '';
  if ($('pl-notes')) $('pl-notes').value = s.notes || '';
  updatePlDuration();

  const title = $('pl-modal-title');
  if (title) title.textContent = `MODIFIER — ${s.titre || s.of_numero || PLAN_TYPE[type]?.label || type}`;
  openModal('modal-planning');
}

// ── Duration indicator ────────────────────────────────────────────────────
function updatePlDuration() {
  const d1 = $('pl-debut')?.value, d2 = $('pl-fin')?.value;
  const el = $('pl-duration'), txt = $('pl-duration-txt');
  if (!d1 || !d2 || !el) { if (el) el.style.display='none'; return; }
  const ms = new Date(d2) - new Date(d1);
  if (ms <= 0) { el.style.display='none'; return; }
  const totalH = Math.floor(ms / 3600000);
  const days   = Math.floor(totalH / 24);
  const hrs    = totalH % 24;
  const mins   = Math.floor((ms % 3600000) / 60000);
  let t = '';
  if (days)  t += `${days}j `;
  if (hrs)   t += `${hrs}h `;
  if (mins && !days) t += `${mins}min`;
  if (txt) txt.textContent = t.trim() + ' de durée';
  el.style.display = 'block';
}

// ── Save (create or update) ───────────────────────────────────────────────
async function savePlanning() {
  const type  = $('pl-type')?.value || 'PRODUCTION';
  const debut = $('pl-debut')?.value;
  const fin   = $('pl-fin')?.value;
  if (!debut) { alert('Date de début obligatoire.'); return; }
  if (!fin)   { alert('Date de fin obligatoire.'); return; }
  if (new Date(fin) <= new Date(debut)) { alert('La date de fin doit être après le début.'); return; }

  const data = {
    type,
    titre:          $('pl-titre')?.value  || null,
    priorite:       $('pl-priorite')?.value || 'NORMALE',
    of_id:          parseInt($('pl-of')?.value)    || null,
    machine_id:     parseInt($('pl-machine')?.value) || null,
    operateur_id:   parseInt($('pl-op')?.value)    || null,
    maintenance_id: parseInt($('pl-maint')?.value)  || null,
    bl_id:          parseInt($('pl-bl')?.value)    || null,
    bc_id:          parseInt($('pl-bc')?.value)    || null,
    date_debut:     debut.replace('T',' '),
    date_fin:       fin.replace('T',' '),
    notes:          $('pl-notes')?.value || null,
  };

  try {
    if (_planEditId) {
      await api(`/api/planning/${_planEditId}`, 'PUT', data);
      toast('Créneau mis à jour ✓');
    } else {
      await api('/api/planning', 'POST', data);
      toast('Créneau planifié ✓');
    }
    closeModal('modal-planning');
    apiInvalidate('/api/planning');
    loadPlanning();
    if (typeof loadCalendar === 'function') loadCalendar();
  } catch(e) { toast(e.message, 'err'); }
}

// ── Quick status advance ──────────────────────────────────────────────────
async function planAdvanceStatus(id, newStatus) {
  try {
    await api(`/api/planning/${id}`, 'PUT', { statut: newStatus });
    toast(`${PLAN_STATUS[newStatus]?.label || newStatus} ✓`);
    apiInvalidate('/api/planning');
    loadPlanning();
    if (typeof loadCalendar === 'function') loadCalendar();
  } catch(e) { toast(e.message, 'err'); }
}

// ── Delete ────────────────────────────────────────────────────────────────
async function planDeleteSlot(id) {
  if (!confirm('Supprimer ce créneau de planification ?')) return;
  try {
    await api(`/api/planning/${id}`, 'DELETE');
    toast('Créneau supprimé');
    apiInvalidate('/api/planning');
    loadPlanning();
    if (typeof loadCalendar === 'function') loadCalendar();
  } catch(e) { toast(e.message, 'err'); }
}

// ── Legacy alias ──────────────────────────────────────────────────────────
const deletePlanning = planDeleteSlot;

// ── OF Card Picker (unchanged) ────────────────────────────────────────────
function openOFPicker() {
  $('of-picker-search').value = '';
  renderOFCards(_planOFs);
  $('modal-of-picker').classList.add('open');
  setTimeout(() => $('of-picker-search').focus(), 100);
}
function closeOFPicker() { $('modal-of-picker').classList.remove('open'); }

function filterOFPicker(q) {
  const s = q.toLowerCase();
  renderOFCards(_planOFs.filter(o =>
    (o.numero||'').toLowerCase().includes(s) ||
    (o.produit_nom||'').toLowerCase().includes(s) ||
    (o.client_nom||'').toLowerCase().includes(s) ||
    (o.statut||'').toLowerCase().includes(s) ||
    (o.atelier||'').toLowerCase().includes(s)
  ));
}

function renderOFCards(ofs) {
  if (!ofs.length) {
    $('of-picker-list').innerHTML = `<div style="grid-column:1/-1;text-align:center;padding:2rem;color:var(--muted);font-size:12px">Aucun OF correspondant.</div>`;
    return;
  }
  $('of-picker-list').innerHTML = ofs.map(o => {
    const color    = STATUS_COLOR[o.statut] || '#6B7280';
    const label    = STATUS_LABEL[o.statut] || o.statut;
    const deadline = o.date_echeance ? String(o.date_echeance).slice(0,10) : '—';
    const progress = o.progression != null ? Math.round(o.progression) : null;
    const cSafe    = escapeJs(o.client_nom||'');
    const pSafe    = escapeJs(o.produit_nom||'');
    const prio     = PRIO_LABEL[o.priorite] || o.priorite || '—';
    const qte      = o.quantite || '—';
    return `<div onclick="selectOF(${o.id},'${escapeJs(o.numero)}','${pSafe}','${cSafe}','${escapeJs(label)}','${escapeJs(qte)}','${escapeJs(deadline)}','${escapeJs(prio)}')"
      style="background:var(--bg3);border:1px solid var(--border);border-radius:8px;padding:.85rem 1rem;cursor:pointer;transition:border-color .15s,transform .1s;position:relative;overflow:hidden"
      onmouseenter="this.style.borderColor='${color}';this.style.transform='translateY(-1px)'"
      onmouseleave="this.style.borderColor='var(--border)';this.style.transform=''">
      <div style="position:absolute;top:0;left:0;width:3px;height:100%;background:${color};border-radius:8px 0 0 8px"></div>
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:.5rem;padding-left:.25rem">
        <span style="font-family:'IBM Plex Mono',monospace;font-size:11px;font-weight:600;color:${color}">${escapeHtml(o.numero)}</span>
        <span style="font-size:9px;font-family:'IBM Plex Mono',monospace;background:${color}22;color:${color};border:1px solid ${color}44;border-radius:4px;padding:1px 6px">${escapeHtml(label)}</span>
      </div>
      <div style="font-size:12px;font-weight:600;color:var(--text);margin-bottom:.25rem;padding-left:.25rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(o.produit_nom||'—')}</div>
      <div style="display:flex;gap:.75rem;flex-wrap:wrap;padding-left:.25rem;margin-top:.4rem">
        ${o.client_nom?`<span style="font-size:10px;color:var(--muted)">👤 ${escapeHtml(o.client_nom)}</span>`:''}
        <span style="font-size:10px;color:var(--muted)">📦 Qté: <b>${escapeHtml(qte)}</b></span>
        <span style="font-size:10px;color:var(--muted)">📅 ${escapeHtml(deadline)}</span>
        ${o.atelier?`<span style="font-size:10px;color:var(--muted)">🏭 ${escapeHtml(o.atelier)}</span>`:''}
        <span style="font-size:10px;color:var(--muted)">⚡ ${escapeHtml(prio)}</span>
      </div>
      ${progress !== null ? `<div style="margin-top:.6rem;padding-left:.25rem">
        <div style="background:var(--border);border-radius:4px;height:4px;overflow:hidden">
          <div style="width:${progress}%;height:100%;background:${color};border-radius:4px"></div>
        </div>
        <div style="font-size:9px;color:var(--muted);margin-top:2px;font-family:'IBM Plex Mono',monospace">${progress}% complété</div>
      </div>` : ''}
    </div>`;
  }).join('');
}

function selectOF(id, numero, produit, client, statut, qte, deadline, prio) {
  if ($('pl-of')) $('pl-of').value = id;
  const ofLabel = $('pl-of-label');
  if (ofLabel) {
    ofLabel.textContent  = `${numero} — ${produit}${client?' · '+client:''}`;
    ofLabel.style.color  = 'var(--text)';
    ofLabel.style.fontWeight = '500';
  }
  if ($('pl-of-info')) {
    $('pl-of-info').style.display = 'block';
    if ($('pl-info-produit'))  $('pl-info-produit').textContent  = produit  || '—';
    if ($('pl-info-client'))   $('pl-info-client').textContent   = client   || '—';
    if ($('pl-info-qte'))      $('pl-info-qte').textContent      = qte      || '—';
    if ($('pl-info-deadline')) $('pl-info-deadline').textContent = deadline || '—';
    if ($('pl-info-prio'))     $('pl-info-prio').textContent     = prio     || '—';
  }
  if (!$('pl-debut')?.value) {
    const now = new Date(); now.setMinutes(0,0,0);
    if ($('pl-debut')) $('pl-debut').value = now.toISOString().slice(0,16);
  }
  closeOFPicker();
}
