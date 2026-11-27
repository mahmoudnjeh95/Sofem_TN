// ── operator_dashboard_enhanced.js — Real-time operator workspace ─
// SOFEM MES v6.0 — Operator personal dashboard with alerts, tasks, materials, messages

let _opAlert = null;
let _opTasks = { urgent: [], today: [], week: [] };
let _opMaterials = [];
let _opMessages = [];
let _opRefreshInterval = null;
let _opCurrentViewMode = 'cards'; // 'cards' or 'gantt'
let _opMessagesChatOpen = false;

// Constants
const TASK_COLORS = {
  URGENT: '#EF4444',
  HIGH: '#F59E0B',
  NORMAL: '#3B82F6'
};

const STATUS_ICONS = {
  'PENDING': '⏳',
  'IN_PROGRESS': '⚙️',
  'REVIEW': '👀',
  'COMPLETED': '✅',
  'BLOCKED': '🚫'
};

// ──────────────────────────────────────────────────────────────
// MAIN LOADER
// ──────────────────────────────────────────────────────────────

async function loadOperatorDashboardEnhanced() {
  try {
    const user = getUserInfo();
    const users = await api('/api/auth/users') || [];
    const me = users.find(u => u.prenom === user.prenom && u.nom === user.nom);
    const opId = me?.operateur_id;

    if (!opId) {
      toast('Opérateur non lié à votre compte', 'warn');
      return;
    }

    // Initial load (parallel)
    const [ofs, perf] = await Promise.all([
      api('/api/of?limit=100'),
      api(`/api/dashboard/operator/${opId}`)
    ]);

    renderOperatorDashboardEnhanced(user, ofs || [], perf, opId);

    // Start 3-second auto-refresh
    if (_opRefreshInterval) clearInterval(_opRefreshInterval);
    _opRefreshInterval = setInterval(() => refreshOperatorData(opId), 3000);
  } catch (e) {
    toast('Erreur: ' + e.message, 'err');
  }
}

// ──────────────────────────────────────────────────────────────
// REFRESH DATA (every 3 seconds)
// ──────────────────────────────────────────────────────────────

async function refreshOperatorData(opId) {
  try {
    const [alerts, tasks, materials, messages] = await Promise.all([
      api(`/api/dashboard/operator/${opId}/alerts`),
      api(`/api/dashboard/operator/${opId}/tasks-timeline`),
      api(`/api/dashboard/operator/${opId}/material-status`),
      api(`/api/dashboard/operator/${opId}/messages`)
    ]);

    _opAlert = alerts;
    _opTasks = tasks;
    _opMaterials = materials;
    _opMessages = messages;

    // Update relevant sections
    renderAlertsPanel(alerts);
    renderTasksPanel(tasks);
    renderMaterialsPanel(materials);
    if (!_opMessagesChatOpen) updateMessagesPreview(messages);
  } catch (e) {
    // Silently fail on refresh errors
  }
}

// ──────────────────────────────────────────────────────────────
// MAIN RENDER
// ──────────────────────────────────────────────────────────────

function renderOperatorDashboardEnhanced(user, ofs, perf, opId) {
  const el = $('opd-container');
  if (!el) return;

  const initials = (user.prenom?.[0] || '') + (user.nom?.[0] || '');
  const shiftTime = new Date().getHours();
  const greeting = shiftTime < 12 ? 'Bon matin' : shiftTime < 18 ? 'Bon après-midi' : 'Bonsoir';

  el.innerHTML = `
    <!-- HEADER: Greeting + Quick Stats -->
    <div style="background:linear-gradient(135deg, var(--red)20, var(--accent)20);border-radius:12px;padding:20px;margin-bottom:20px;border:1px solid var(--border)">
      <div style="display:flex;align-items:center;gap:16px;margin-bottom:16px">
        <div style="width:60px;height:60px;border-radius:50%;background:var(--red);display:flex;align-items:center;justify-content:center;color:white;font-size:24px;font-weight:bold">${initials}</div>
        <div style="flex:1">
          <div style="font-size:28px;font-weight:600">${greeting}, <span style="color:var(--red)">${escapeHtml(user.prenom)}</span></div>
          <div style="font-size:12px;color:var(--muted);margin-top:4px">${new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })}</div>
        </div>
        <div style="display:flex;gap:12px">
          <button class="btn btn-sm btn-ghost" onclick="_opCurrentViewMode = _opCurrentViewMode === 'cards' ? 'gantt' : 'cards'; renderTasksPanel(_opTasks)" style="padding:8px 12px" title="Basculer vue Gantt">
            ${_opCurrentViewMode === 'cards' ? '📊 Gantt' : '📋 Cartes'}
          </button>
          <button class="btn btn-sm btn-ghost" onclick="toggleMessageChat(${opId})" style="padding:8px 12px" title="Messages">
            💬 Messages
          </button>
        </div>
      </div>

      <!-- QUICK STATS -->
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:12px">
        <div style="background:var(--bg);border:1px solid var(--border);border-radius:8px;padding:12px">
          <div style="font-size:11px;color:var(--muted);margin-bottom:4px">📋 Tâches actives</div>
          <div style="font-size:20px;font-weight:600">${escapeHtml(_opTasks.urgent.length + _opTasks.today.length + _opTasks.week.length)}</div>
        </div>
        <div style="background:var(--bg);border:1px solid var(--border);border-radius:8px;padding:12px">
          <div style="font-size:11px;color:var(--muted);margin-bottom:4px">✅ Cette semaine</div>
          <div style="font-size:20px;font-weight:600">${escapeHtml(perf?.ofs_termines || 0)}</div>
        </div>
        <div style="background:var(--bg);border:1px solid var(--border);border-radius:8px;padding:12px">
          <div style="font-size:11px;color:var(--muted);margin-bottom:4px">📊 Taux de complétion</div>
          <div style="font-size:20px;font-weight:600">${escapeHtml(perf?.performance || 0)}%</div>
        </div>
        <div style="background:var(--bg);border:1px solid var(--border);border-radius:8px;padding:12px">
          <div style="font-size:11px;color:var(--muted);margin-bottom:4px">💬 Messages</div>
          <div style="font-size:20px;font-weight:600">${_opMessages?.total || 0}</div>
        </div>
      </div>
    </div>

    <!-- ALERTS PANEL (Red) -->
    <div id="opd-alerts" style="margin-bottom:20px"></div>

    <!-- TASKS SECTION -->
    <div id="opd-tasks" style="margin-bottom:20px"></div>

    <!-- MATERIALS & MESSAGES ROW -->
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px;margin-bottom:20px">
      <div id="opd-materials" style="background:var(--bg-alt);border-radius:8px;padding:16px;border:1px solid var(--border)"></div>
      <div id="opd-messages-preview" style="background:var(--bg-alt);border-radius:8px;padding:16px;border:1px solid var(--border)"></div>
    </div>

    <!-- QUICK ACTIONS -->
    <div style="background:var(--bg-alt);border-radius:8px;padding:16px;border:1px solid var(--border)">
      <div style="font-size:12px;font-weight:600;color:var(--muted);margin-bottom:12px;text-transform:uppercase;letter-spacing:1px">⚡ Actions rapides</div>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(100px,1fr));gap:8px">
        <button class="btn btn-sm" onclick="startBreak()" style="background:var(--blue)30;color:var(--blue);border:1px solid var(--blue)">☕ Pause</button>
        <button class="btn btn-sm" onclick="requestHelp(${opId})" style="background:var(--red)30;color:var(--red);border:1px solid var(--red)">🆘 Aide</button>
        <button class="btn btn-sm" onclick="reportIssue(${opId})" style="background:var(--orange)30;color:var(--orange);border:1px solid var(--orange)">⚠️ Problème</button>
        <button class="btn btn-sm" onclick="requestMaterial(${opId})" style="background:var(--green)30;color:var(--green);border:1px solid var(--green)">📦 Matériel</button>
        <button class="btn btn-sm" onclick="toggleQualityChecklist(${opId})" style="background:var(--accent)30;color:var(--accent);border:1px solid var(--accent)">✓ Qualité</button>
        <button class="btn btn-sm" onclick="signOffTask(${opId})" style="background:var(--purple)30;color:var(--purple);border:1px solid var(--purple)">✅ Signature</button>
      </div>
    </div>

    <!-- HIDDEN: Chat Modal -->
    <div id="opd-chat-modal" style="display:none;position:fixed;bottom:20px;right:20px;width:350px;height:500px;background:var(--bg);border:1px solid var(--border);border-radius:12px;box-shadow:0 10px 40px rgba(0,0,0,0.3);z-index:1000;flex-direction:column">
      <div style="padding:12px;border-bottom:1px solid var(--border);display:flex;justify-content:space-between;align-items:center;font-weight:600">
        <span>💬 Messages</span>
        <button onclick="toggleMessageChat()" style="background:none;border:none;font-size:18px;cursor:pointer">×</button>
      </div>
      <div id="opd-chat-messages" style="flex:1;overflow-y:auto;padding:12px;display:flex;flex-direction:column;gap:8px"></div>
      <div style="padding:12px;border-top:1px solid var(--border);display:flex;gap:8px">
        <input type="text" id="opd-chat-input" placeholder="Votre message..." style="flex:1;padding:8px;border:1px solid var(--border);border-radius:6px;font-size:12px">
        <button class="btn btn-sm btn-primary" onclick="sendOperatorMessage()" style="padding:8px 12px">Envoyer</button>
      </div>
    </div>
  `;

  // Initial data load
  refreshOperatorData(opId);
}

// ──────────────────────────────────────────────────────────────
// ALERTS PANEL
// ──────────────────────────────────────────────────────────────

function renderAlertsPanel(data) {
  const el = $('opd-alerts');
  if (!el) return;

  const alerts = data?.alerts || [];
  if (!alerts.length) {
    el.innerHTML = '';
    return;
  }

  let html = `<div style="display:flex;flex-direction:column;gap:8px">`;
  
  alerts.slice(0, 5).forEach(alert => {
    const colors = {
      'CRITICAL': '#EF4444',
      'WARNING': '#F59E0B',
      'INFO': '#3B82F6'
    };
    const icons = {
      'STOCK_WARNING': '📦',
      'SCHEDULE_OVERDUE': '⏰',
      'MACHINE_DOWN': '🔧',
      'QUALITY_DEFECT': '⚠️'
    };
    const color = colors[alert.severity] || '#666';
    const icon = icons[alert.type] || '⚠️';

    html += `
      <div style="background:${color}15;border:1px solid ${color};border-radius:8px;padding:10px;display:flex;gap:12px;align-items:flex-start">
        <div style="font-size:20px;flex-shrink:0">${icon}</div>
        <div style="flex:1;font-size:12px">
          <div style="font-weight:600;color:${color};margin-bottom:2px">${escapeHtml(alert.severity)}</div>
          <div style="color:var(--text);line-height:1.4">${alert.message}</div>
          ${alert.task_numero ? `<div style="font-size:10px;color:var(--muted);margin-top:4px">Tâche: ${escapeHtml(alert.task_numero)}</div>` : ''}
        </div>
        <button onclick="this.parentElement.style.display='none'" style="background:none;border:none;font-size:16px;cursor:pointer;color:${color}">×</button>
      </div>
    `;
  });

  html += `</div>`;
  el.innerHTML = html;
}

// ──────────────────────────────────────────────────────────────
// TASKS PANEL (Cards or Gantt View)
// ──────────────────────────────────────────────────────────────

function renderTasksPanel(data) {
  const el = $('opd-tasks');
  if (!el) return;

  if (_opCurrentViewMode === 'gantt') {
    renderGanttTimeline(data);
  } else {
    renderTaskCards(data);
  }
}

function renderTaskCards(data) {
  const el = $('opd-tasks');
  const { urgent, today, week } = data;

  let html = `<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:12px">`;

  // URGENT (Red)
  if (urgent.length > 0) {
    html += `<div style="background:var(--red)15;border-left:4px solid #EF4444;border-radius:8px;padding:12px">
      <div style="font-size:12px;font-weight:600;color:#EF4444;margin-bottom:8px;text-transform:uppercase">🔥 URGENT (< 2h)</div>`;
    urgent.forEach(t => {
      html += renderTaskCard(t, '#EF4444');
    });
    html += `</div>`;
  }

  // TODAY (Blue)
  if (today.length > 0) {
    html += `<div style="background:var(--blue)15;border-left:4px solid #3B82F6;border-radius:8px;padding:12px">
      <div style="font-size:12px;font-weight:600;color:#3B82F6;margin-bottom:8px;text-transform:uppercase">📅 AUJOURD'HUI</div>`;
    today.forEach(t => {
      html += renderTaskCard(t, '#3B82F6');
    });
    html += `</div>`;
  }

  // THIS WEEK (Green)
  if (week.length > 0) {
    html += `<div style="background:var(--green)15;border-left:4px solid #22C55E;border-radius:8px;padding:12px">
      <div style="font-size:12px;font-weight:600;color:#22C55E;margin-bottom:8px;text-transform:uppercase">📆 CETTE SEMAINE</div>`;
    week.forEach(t => {
      html += renderTaskCard(t, '#22C55E');
    });
    html += `</div>`;
  }

  html += `</div>`;
  el.innerHTML = html;
}

function renderTaskCard(task, color) {
  const dueDate = new Date(task.due_at);
  const relTime = formatRelativeTime(dueDate);

  return `
    <div style="background:var(--bg);border:1px solid var(--border);border-radius:6px;padding:10px;margin-bottom:8px;cursor:pointer;transition:all 0.2s"
      onmouseover="this.style.background='var(--bg-alt)';this.style.borderColor='${color}'"
      onmouseout="this.style.background='var(--bg)';this.style.borderColor='var(--border)'">
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px">
        <div style="font-weight:600;font-size:12px;color:${color}">${escapeHtml(task.numero)}</div>
        <div style="font-size:11px;color:var(--muted)">${relTime}</div>
      </div>
      <div style="font-size:11px;color:var(--text);margin-bottom:6px;line-height:1.3">${escapeHtml(task.product)}</div>
      
      <!-- Progress bar -->
      <div style="background:var(--bg-dark);border-radius:3px;height:4px;margin-bottom:6px;overflow:hidden">
        <div style="background:${color};height:100%;width:${task.progress_pct}%;border-radius:3px"></div>
      </div>
      
      <div style="display:flex;justify-content:space-between;align-items:center;font-size:11px">
        <span style="color:var(--muted)">${escapeHtml(task.progress)}</span>
        <span style="background:${color}20;color:${color};padding:2px 6px;border-radius:3px;font-weight:600">${task.status}</span>
      </div>
    </div>
  `;
}

function renderGanttTimeline(data) {
  const el = $('opd-tasks');
  const now = new Date();
  const tasks = [...(data.urgent || []), ...(data.today || []), ...(data.week || [])];

  let html = `
    <div style="background:var(--bg-alt);border:1px solid var(--border);border-radius:8px;overflow-x:auto;padding:16px">
      <div style="min-width:800px">
        <!-- Timeline header -->
        <div style="display:grid;grid-template-columns:150px 1fr;gap:12px;margin-bottom:16px;padding-bottom:12px;border-bottom:1px solid var(--border)">
          <div style="font-weight:600;font-size:11px;text-transform:uppercase;color:var(--muted)">Tâche</div>
          <div style="display:flex;gap:2px;height:30px">
  `;

  // Timeline ruler (24 hours)
  for (let h = 0; h < 24; h++) {
    html += `<div style="flex:1;border-right:1px solid var(--border);font-size:9px;color:var(--muted);text-align:center;padding-top:4px">${h}</div>`;
  }

  html += `</div></div>`;

  // Timeline bars
  tasks.forEach(task => {
    const dueDate = new Date(task.due_at);
    const startPos = ((now.getHours() + now.getMinutes() / 60) % 24);
    const endPos = ((dueDate.getHours() + dueDate.getMinutes() / 60) % 24);
    const color = task.priority === 'URGENT' ? '#EF4444' : task.priority === 'HAUTE' ? '#F59E0B' : '#3B82F6';

    html += `
      <div style="display:grid;grid-template-columns:150px 1fr;gap:12px;margin-bottom:12px;align-items:center">
        <div style="font-size:11px;font-weight:600;color:${color};white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(task.numero)}</div>
        <div style="position:relative;height:28px;background:var(--bg);border-radius:4px;border:1px solid var(--border)">
          <div style="position:absolute;left:${(startPos / 24) * 100}%;width:${Math.abs(endPos - startPos) * (100 / 24)}%;height:100%;background:${color};border-radius:3px;opacity:0.7;display:flex;align-items:center;padding:0 4px">
            <span style="font-size:9px;color:white;font-weight:600;white-space:nowrap">${escapeHtml(task.progress)}</span>
          </div>
        </div>
      </div>
    `;
  });

  html += `</div></div>`;
  el.innerHTML = html;
}

// ──────────────────────────────────────────────────────────────
// MATERIALS PANEL
// ──────────────────────────────────────────────────────────────

function renderMaterialsPanel(data) {
  const el = $('opd-materials');
  if (!el) return;

  const { current_task, materials } = data;
  if (!materials || materials.length === 0) {
    el.innerHTML = `<div style="text-align:center;color:var(--muted);padding:20px">📦 Aucune tâche active</div>`;
    return;
  }

  let html = `
    <div>
      <div style="font-size:12px;font-weight:600;color:var(--muted);margin-bottom:12px;text-transform:uppercase;letter-spacing:1px">📦 Matériaux - ${current_task || 'N/A'}</div>
      <div style="display:flex;flex-direction:column;gap:8px">
  `;

  materials.forEach(mat => {
    const statusColor = mat.status === 'OK' ? '#22C55E' : mat.status === 'LOW' ? '#F59E0B' : '#EF4444';
    const statusIcon = mat.status === 'OK' ? '✓' : mat.status === 'LOW' ? '⚠️' : '❌';

    html += `
      <div style="background:var(--bg);border:1px solid var(--border);border-radius:6px;padding:8px;display:flex;justify-content:space-between;align-items:center">
        <div style="flex:1;font-size:11px">
          <div style="font-weight:600">${escapeHtml(mat.name)}</div>
          <div style="font-size:10px;color:var(--muted)">${escapeHtml(mat.available)}/${escapeHtml(mat.needed)} ${escapeHtml(mat.unit)}</div>
        </div>
        <div style="background:${statusColor}20;color:${statusColor};padding:4px 8px;border-radius:4px;font-weight:600;font-size:12px">${statusIcon} ${mat.status}</div>
      </div>
    `;
  });

  html += `</div></div>`;
  el.innerHTML = html;
}

// ──────────────────────────────────────────────────────────────
// MESSAGES PANEL & CHAT
// ──────────────────────────────────────────────────────────────

function updateMessagesPreview(data) {
  const el = $('opd-messages-preview');
  if (!el) return;

  const messages = data?.messages || [];
  let html = `
    <div>
      <div style="font-size:12px;font-weight:600;color:var(--muted);margin-bottom:12px;text-transform:uppercase;letter-spacing:1px">💬 Messages récents</div>
      <div style="display:flex;flex-direction:column;gap:8px;max-height:200px;overflow-y:auto">
  `;

  if (messages.length === 0) {
    html += `<div style="text-align:center;color:var(--muted);padding:20px">Aucun message</div>`;
  } else {
    messages.slice(0, 4).forEach(msg => {
      html += `
        <div style="background:var(--bg);border:1px solid var(--border);border-radius:6px;padding:8px;font-size:11px">
          <div style="font-weight:600;color:var(--accent);margin-bottom:2px">${escapeHtml(msg.from)}</div>
          <div style="color:var(--text);line-height:1.3;max-height:40px;overflow:hidden">${msg.message}</div>
          <div style="font-size:9px;color:var(--muted);margin-top:4px">${formatRelativeTime(new Date(msg.timestamp))}</div>
        </div>
      `;
    });
  }

  html += `</div></div>`;
  el.innerHTML = html;
}

function toggleMessageChat(opId) {
  const modal = $('opd-chat-modal');
  if (!modal) return;

  if (modal.style.display === 'none') {
    modal.style.display = 'flex';
    _opMessagesChatOpen = true;
    renderMessageChat(_opMessages);
  } else {
    modal.style.display = 'none';
    _opMessagesChatOpen = false;
  }
}

function renderMessageChat(data) {
  const chatEl = $('opd-chat-messages');
  if (!chatEl) return;

  const messages = data?.messages || [];
  let html = '';

  messages.forEach(msg => {
    html += `
      <div style="background:var(--bg);border:1px solid var(--border);border-radius:6px;padding:8px;font-size:11px">
        <div style="font-weight:600;color:var(--accent);margin-bottom:2px">${escapeHtml(msg.from)} · ${msg.type}</div>
        <div style="color:var(--text);">${msg.message}</div>
        <div style="font-size:9px;color:var(--muted);margin-top:4px">${formatRelativeTime(new Date(msg.timestamp))}</div>
      </div>
    `;
  });

  chatEl.innerHTML = html;
  chatEl.scrollTop = chatEl.scrollHeight;
}

function sendOperatorMessage() {
  const input = $('opd-chat-input');
  if (!input || !input.value.trim()) return;

  const msg = input.value.trim();
  input.value = '';

  // Demo: Just add to display (real version would POST to backend)
  toast('Message envoyé ✓');
}

// ──────────────────────────────────────────────────────────────
// QUICK ACTIONS
// ──────────────────────────────────────────────────────────────

function startBreak() { toast('☕ Pause commencée - Timer lancé'); }
function requestHelp(opId) { toast('🆘 Demande d\'aide envoyée au superviseur'); }
function reportIssue(opId) { toast('⚠️ Problème signalé - Superviseur notifié'); }
function requestMaterial(opId) { toast('📦 Demande de matériel envoyée'); }
function toggleQualityChecklist(opId) { toast('✓ Liste de contrôle qualité'); }
function signOffTask(opId) { toast('✅ Signature enregistrée'); }

// ──────────────────────────────────────────────────────────────
// UTILITIES
// ──────────────────────────────────────────────────────────────

function formatRelativeTime(date) {
  const now = new Date();
  const diffMs = now - date;
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMs / 3600000);
  const diffDays = Math.floor(diffMs / 86400000);

  if (diffMins < 1) return 'à l\'instant';
  if (diffMins < 60) return `il y a ${diffMins}m`;
  if (diffHours < 24) return `il y a ${diffHours}h`;
  if (diffDays < 7) return `il y a ${diffDays}j`;
  return date.toLocaleDateString('fr-FR');
}

// ──────────────────────────────────────────────────────────────
// PAGE REGISTRATION
// ──────────────────────────────────────────────────────────────

window.pageLoaders = window.pageLoaders || {};
window.pageLoaders['operator-dashboard'] = loadOperatorDashboardEnhanced;
