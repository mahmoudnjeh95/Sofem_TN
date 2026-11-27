/**
 * SOFEM Activity Log Viewer
 * Displays audit trail with filters
 */

let _activityLogs = [];
let _currentActivityFilter = {};
let _draggedElement = null;
let _offsetX = 0;
let _offsetY = 0;

// Register page loader
window.pageLoaders = window.pageLoaders || {};
window.pageLoaders['activity-logs'] = () => {
    console.log("[ActivityLog] Page loaded");
    loadActivityStats();
    loadActivityLogs();
    initDraggableModal();
};

// ════════════════════════════════════════════════════════
// ACTIVITY LOG FILTERS & SEARCH
// ════════════════════════════════════════════════════════

function loadActivityLogs() {
    console.log("[ActivityLog] Loading logs with filters:", _currentActivityFilter);
    
    // Build query string from filters
    const params = new URLSearchParams();
    if (_currentActivityFilter.entity_type) params.append("entity_type", _currentActivityFilter.entity_type);
    if (_currentActivityFilter.action) params.append("action", _currentActivityFilter.action);
    if (_currentActivityFilter.user_id) params.append("user_id", _currentActivityFilter.user_id);
    if (_currentActivityFilter.hours) params.append("hours", _currentActivityFilter.hours || 24);
    params.append("limit", _currentActivityFilter.limit || 100);
    params.append("offset", _currentActivityFilter.offset || 0);
    
    api(`/api/auth/activity-logs?${params.toString()}`)
        .then(data => {
            _activityLogs = data.rows || [];
            renderActivityLogs(data);
            console.log(`[ActivityLog] Loaded ${_activityLogs.length} logs`);
        })
        .catch(err => {
            console.error("[ActivityLog] Error loading logs:", err);
            if ($('activity-logs-table')) {
                $('activity-logs-table').innerHTML = '<tr><td colspan="9" style="text-align:center;color:red">⚠️ Erreur lors du chargement des logs</td></tr>';
            }
        });
}

function renderActivityLogs(data) {
    const rows = data.rows || [];
    const table = $('activity-logs-table');
    if (!table) return;
    
    if (rows.length === 0) {
        table.innerHTML = '<tr><td colspan="9" style="text-align:center;color:var(--muted);padding:2rem">Aucune activité trouvée</td></tr>';
        return;
    }
    
    const actionColors = {
        'CREATE': '#28a745',
        'UPDATE': '#007bff',
        'DELETE': '#dc3545',
        'CANCEL': '#fd7e14',
        'LOGIN': '#6f42c1'
    };
    
    table.innerHTML = rows.map(log => `<tr>
        <td style="font-size:11px;color:var(--muted)">${new Date(log.created_at).toLocaleString('fr-FR')}</td>
        <td>
            <span class="badge" style="background-color:${escapeHtml(actionColors[log.action] || '#6c757d')};color:white;padding:4px 8px;border-radius:3px">
                ${log.action}
            </span>
        </td>
        <td style="font-size:11px">${log.entity_type || '—'}</td>
        <td style="font-family:monospace;font-size:10px">${escapeHtml(log.document_numero || 'ID:' + log.entity_id)}</td>
        <td style="font-size:11px">${escapeHtml(log.user_nom || 'Système')}</td>
        <td style="font-size:11px;max-width:200px;overflow:hidden;text-overflow:ellipsis">${escapeHtml(log.changes_summary || '—')}</td>
        <td>
            <button class="btn-sm" onclick="showActivityDetail(${log.id})" style="padding:4px 8px;font-size:11px">
                📋 Détails
            </button>
        </td>
    </tr>`).join('');
    
    // Update pagination info
    const infoEl = $('activity-logs-info');
    if (infoEl) {
        infoEl.innerHTML = `${t('msg.total')} : <strong>${data.total}</strong> | ${t('msg.display')} : ${rows.length}/${data.total}`;
    }
}

function setActivityFilter(filterName, filterValue) {
    _currentActivityFilter[filterName] = filterValue;
    if (filterName !== 'offset') _currentActivityFilter.offset = 0;
    loadActivityLogs();
}

function clearActivityFilters() {
    _currentActivityFilter = {};
    loadActivityLogs();
}

function showActivityDetail(logId) {
    const log = _activityLogs.find(l => l.id === logId);
    if (!log) return;
    
    const oldVal = log.old_value ? JSON.stringify(log.old_value, null, 2) : 'N/A';
    const newVal = log.new_value ? JSON.stringify(log.new_value, null, 2) : 'N/A';
    
    const content = `
        <table style="width:100%;font-size:12px;border-collapse:collapse">
            <tr style="background:#f5f5f5">
                <td style="padding:8px;border:1px solid #ddd;font-weight:bold">Date</td>
                <td style="padding:8px;border:1px solid #ddd">${new Date(log.created_at).toLocaleString('fr-FR')}</td>
            </tr>
            <tr>
                <td style="padding:8px;border:1px solid #ddd;font-weight:bold">Action</td>
                <td style="padding:8px;border:1px solid #ddd">${escapeHtml(log.action)}</td>
            </tr>
            <tr style="background:#f5f5f5">
                <td style="padding:8px;border:1px solid #ddd;font-weight:bold">Entité</td>
                <td style="padding:8px;border:1px solid #ddd">${log.entity_type}</td>
            </tr>
            <tr>
                <td style="padding:8px;border:1px solid #ddd;font-weight:bold">Document</td>
                <td style="padding:8px;border:1px solid #ddd;font-family:monospace">${escapeHtml(log.document_numero || 'ID:' + log.entity_id)}</td>
            </tr>
            <tr style="background:#f5f5f5">
                <td style="padding:8px;border:1px solid #ddd;font-weight:bold">Utilisateur</td>
                <td style="padding:8px;border:1px solid #ddd">${escapeHtml(log.user_nom || 'Système')}</td>
            </tr>
            <tr>
                <td style="padding:8px;border:1px solid #ddd;vertical-align:top;font-weight:bold">Anciennes valeurs</td>
                <td style="padding:8px;border:1px solid #ddd"><pre style="margin:0;font-size:10px;overflow-x:auto">${oldVal}</pre></td>
            </tr>
            <tr style="background:#f5f5f5">
                <td style="padding:8px;border:1px solid #ddd;vertical-align:top;font-weight:bold">Nouvelles valeurs</td>
                <td style="padding:8px;border:1px solid #ddd"><pre style="margin:0;font-size:10px;overflow-x:auto">${newVal}</pre></td>
            </tr>
            <tr>
                <td colspan="2" style="padding:8px;border:1px solid #ddd;font-style:italic;color:var(--muted)">${escapeHtml(log.changes_summary)}</td>
            </tr>
        </table>
    `;
    
    showDraggableModal(log.action || 'Détail', content);
}

function initDraggableModal() {
    // Create modal if it doesn't exist
    let modal = document.getElementById('activity-detail-modal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'activity-detail-modal';
        modal.style.cssText = `
            position: fixed;
            top: 100px;
            left: 300px;
            width: 500px;
            max-height: 600px;
            background: var(--bg-secondary) !important;
            border: 2px solid var(--border) !important;
            border-radius: 8px;
            box-shadow: 0 10px 40px rgba(0,0,0,0.3);
            z-index: 10000;
            display: none;
            flex-direction: column;
            font-family: 'IBM Plex Sans', sans-serif;
        `;
        
        modal.innerHTML = `
            <div id="modal-header" style="
                background: var(--bg-primary);
                padding: 12px 16px;
                border-bottom: 1px solid var(--border);
                cursor: move;
                display: flex;
                justify-content: space-between;
                align-items: center;
                user-select: none;
                border-radius: 6px 6px 0 0;
            ">
                <span id="modal-title" style="font-weight: 600; color: var(--text-primary); flex: 1;">Détail</span>
                <button onclick="closeActivityModal()" style="
                    background: transparent;
                    border: none;
                    color: var(--text-secondary);
                    font-size: 20px;
                    cursor: pointer;
                    padding: 0;
                    width: 30px;
                    height: 30px;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    border-radius: 4px;
                    transition: all 0.2s;
                " onmouseover="this.style.background='var(--bg-hover)'" onmouseout="this.style.background='transparent'">✕</button>
            </div>
            <div id="modal-content" style="
                padding: 16px;
                overflow-y: auto;
                flex: 1;
                color: var(--text-primary);
            "></div>
        `;
        
        document.body.appendChild(modal);
        
        // Add drag functionality
        const header = modal.querySelector('#modal-header');
        header.addEventListener('mousedown', startDrag);
        document.addEventListener('mousemove', doDrag);
        document.addEventListener('mouseup', stopDrag);
    }
}

function showDraggableModal(title, content) {
    const modal = document.getElementById('activity-detail-modal');
    if (!modal) {
        initDraggableModal();
        return showDraggableModal(title, content);
    }
    
    document.getElementById('modal-title').textContent = title || 'Détail';
    document.getElementById('modal-content').innerHTML = content;
    modal.style.display = 'flex';
}

function closeActivityModal() {
    const modal = document.getElementById('activity-detail-modal');
    if (modal) {
        modal.style.display = 'none';
    }
}

function startDrag(e) {
    if (e.target.closest('button')) return; // Don't drag from close button
    
    _draggedElement = document.getElementById('activity-detail-modal');
    if (_draggedElement) {
        const rect = _draggedElement.getBoundingClientRect();
        _offsetX = e.clientX - rect.left;
        _offsetY = e.clientY - rect.top;
        _draggedElement.style.cursor = 'grabbing';
    }
}

function doDrag(e) {
    if (!_draggedElement) return;
    
    const newX = e.clientX - _offsetX;
    const newY = e.clientY - _offsetY;
    
    // Keep modal within viewport bounds
    const maxX = window.innerWidth - _draggedElement.offsetWidth;
    const maxY = window.innerHeight - _draggedElement.offsetHeight;
    
    _draggedElement.style.left = Math.max(0, Math.min(newX, maxX)) + 'px';
    _draggedElement.style.top = Math.max(0, Math.min(newY, maxY)) + 'px';
}

function stopDrag() {
    if (_draggedElement) {
        _draggedElement.style.cursor = 'move';
        _draggedElement = null;
    }
}

function loadActivityStats() {
    console.log("[ActivityLog] Loading statistics...");
    
    api(`/api/auth/activity-logs/stats?hours=${_currentActivityFilter.hours || 24}`)
        .then(data => {
            renderActivityStats(data);
            console.log("[ActivityLog] Stats loaded");
        })
        .catch(err => console.error("[ActivityLog] Error loading stats:", err));
}

function renderActivityStats(stats) {
    const statsEl = $('activity-stats');
    if (!statsEl) return;
    
    const actionCounts = {};
    const entityCounts = {};
    
    stats.by_action_type.forEach(row => {
        actionCounts[row.action] = (actionCounts[row.action] || 0) + row.count;
        entityCounts[row.entity_type] = (entityCounts[row.entity_type] || 0) + row.count;
    });
    
    let html = '<div style="display:grid;grid-template-columns:1fr 1fr;gap:1rem;margin-bottom:2rem">';
    
    // Actions summary
    html += '<div><h4>Résumé par action</h4>';
    Object.entries(actionCounts).forEach(([action, count]) => {
        html += `<div style="margin:0.5rem 0"><strong>${action}</strong>: ${count}</div>`;
    });
    html += '</div>';
    
    // Entities summary
    html += '<div><h4>Résumé par entité</h4>';
    Object.entries(entityCounts).forEach(([entity, count]) => {
        html += `<div style="margin:0.5rem 0"><strong>${entity}</strong>: ${count}</div>`;
    });
    html += '</div></div>';
    
    // Top users
    if (stats.top_active_users && stats.top_active_users.length > 0) {
        html += '<h4>Utilisateurs les plus actifs</h4><div>';
        stats.top_active_users.forEach(user => {
            html += `<div style="margin:0.5rem 0"><strong>${escapeHtml(user.user_nom)}</strong>: ${user.activity_count} action(s)</div>`;
        });
        html += '</div>';
    }
    
    statsEl.innerHTML = html;
}
