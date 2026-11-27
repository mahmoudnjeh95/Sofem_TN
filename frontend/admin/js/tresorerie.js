// ── TRÉSORERIE MODULE ──────────────────────────────────────

let tresorerieState = {
  currentTab: 'dashboard',
  cheques: [],
  lettres: [],
  batches: [],
  config: {}
};

function initTresorerieFilterBar() { /* no-op — filter bar removed */ }

// ── TAB SWITCHING ──────────────────────────────────────────

function switchTresorerieTab(tab) {
  tresorerieState.currentTab = tab;
  
  // Update tab buttons - use tres-tab-btn class
  document.querySelectorAll('.tres-tab-btn').forEach(btn => {
    btn.classList.remove('active');
  });
  
  // Set active button safely
  const activeBtn = event?.target?.closest('.tres-tab-btn');
  if (activeBtn) {
    activeBtn.classList.add('active');
  }
  
  // Hide all tabs - use tres-dashboard/list/batch/settings IDs
  document.querySelectorAll('[id^="tres-"][id$="-dashboard"],[id^="tres-"][id$="-list"],[id^="tres-"][id$="-batch"],[id^="tres-"][id$="-settings"]').forEach(el => {
    el.style.display = 'none';
  });
  
  // Hide all tab-content divs as fallback
  document.querySelectorAll('.tab-content').forEach(el => {
    if (el.id?.startsWith('tres-')) el.style.display = 'none';
  });
  
  // Show selected tab
  const tabId = `tres-${tab}`;
  const tabEl = document.getElementById(tabId);
  if (tabEl) {
    tabEl.style.display = 'block';
    
    // Load data for this tab
    if (tab === 'dashboard') {
      loadTresorerieDashboard();
    } else if (tab === 'list') {
      initTresorerieFilterBar();
      loadTresorerieList();
      loadTresorerieClients();
      updateTresorerieFormType();
    } else if (tab === 'batch') {
      loadTresorerieBatches();
    } else if (tab === 'history') {
      loadTresorerieHistory();
    } else if (tab === 'settings') {
      loadTresorerieSettings();
    }
  } else {
    console.error(`[Tresorerie] Tab element not found: ${tabId}`);
  }
}

// Page loader for navigation system
async function loadTresoreriePage() {
  try {
    // Load configuration first so dashboard calculations use the real delays
    await loadTresorerieSettings();
    // Initialize dashboard on page load
    await loadTresorerieDashboard();
    // Load clients for capture form dropdowns
    await loadTresorerieClients();
    updateTresorerieFormType();
  } catch (e) {
    console.error('[Tresorerie] Page load error:', e);
  }
}

// ── DASHBOARD ──────────────────────────────────────────────

async function loadTresorerieDashboard() {
  try {
    if (!tresorerieState.config || Object.keys(tresorerieState.config).length === 0) {
      await loadTresorerieSettings();
    }

    // Auto-update items status first
    const allCheques = await api('/api/tresorerie/cheques');
    const allLettres = await api('/api/tresorerie/lettres-change');
    await autoUpdateItemsStatus(allCheques || [], 'cheque');
    await autoUpdateItemsStatus(allLettres || [], 'lettre');
    
    // Then get dashboard stats
    const data = await api('/api/tresorerie/dashboard');
    const cheques = data.cheques || {};
    const lettres = data.lettres || {};
    const jours = data.jours_avant_soumission || 3;
    
    // Total items to submit (À soumettre)
    const totalAsSoumettre = (cheques.a_soumettre || 0) + (lettres.a_soumettre || 0);
    const montantAsSoumettre = parseFloat(cheques.montant_a_soumettre || 0) + parseFloat(lettres.montant_a_soumettre || 0);
    
    const soumis = (cheques.soumis || 0) + (lettres.soumis || 0);
    const montantSoumis = parseFloat(cheques.montant_soumis || 0) + parseFloat(lettres.montant_soumis || 0);
    
    const encaisse = (cheques.encaisse || 0) + (lettres.encaisse || 0);
    const montantEncaisse = parseFloat(cheques.montant_encaisse || 0) + parseFloat(lettres.montant_encaisse || 0);
    
    // Update cards
    $('dashboard-a-soumettre').textContent = totalAsSoumettre;
    $('dashboard-montant-a-soumettre').textContent = montantAsSoumettre.toFixed(3) + ' TND';
    $('dashboard-jours').textContent = jours;
    
    $('dashboard-soumis').textContent = soumis;
    $('dashboard-montant-soumis').textContent = montantSoumis.toFixed(3) + ' TND';
    
    $('dashboard-encaisse').textContent = encaisse;
    $('dashboard-montant-encaisse').textContent = montantEncaisse.toFixed(3) + ' TND';
    
    // Get time-based breakdown
    const allItems = [...(allCheques || []), ...(allLettres || [])];
    const timeBreakdown = getTimeBasedBreakdown(allItems);
    
    // Update time-based section
    const timeEl = $('dashboard-time-breakdown');
    if (timeEl) {
      let html = '';
      html += `<div style="margin-bottom: 20px;">
        <div style="font-weight: 600; font-size: 14px; margin-bottom: 15px; display: flex; align-items: center; gap: 8px;">
          <span>📅</span><span>À Faire par Période</span>
        </div>
        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px;">
      `;
      
      const periodOrder = ['🔴 AUJOURD\'HUI', '🟠 CETTE SEMAINE', '🟡 CE MOIS', '🟢 PLUS TARD'];
      const periodBg = {
        '🔴 AUJOURD\'HUI': 'linear-gradient(135deg, rgba(240,82,82,.1), rgba(244,67,54,.05))',
        '🟠 CETTE SEMAINE': 'linear-gradient(135deg, rgba(255,152,0,.1), rgba(255,111,0,.05))',
        '🟡 CE MOIS': 'linear-gradient(135deg, rgba(255,193,7,.1), rgba(253,167,0,.05))',
        '🟢 PLUS TARD': 'linear-gradient(135deg, rgba(76,175,80,.1), rgba(56,142,60,.05))'
      };
      
      periodOrder.forEach(period => {
        const stats = timeBreakdown[period] || { a_soumettre: 0, soumis: 0, encaisse: 0, montant_a_soumettre: 0 };
        const { a_soumettre, soumis, encaisse, montant_a_soumettre } = stats;
        
        html += `
          <div style="background: ${periodBg[period]}; border: 1px solid var(--border); border-radius: 8px; padding: 15px; 
            transition: transform .2s, box-shadow .2s; cursor: pointer;"
            onmouseover="this.style.transform='translateY(-2px)';this.style.boxShadow='0 4px 12px rgba(0,0,0,.15)'"
            onmouseout="this.style.transform='none';this.style.boxShadow='none'">
            <div style="font-weight: 600; font-size: 13px; margin-bottom: 12px; color: var(--accent);">${period}</div>
            
            <div style="display: flex; flex-direction: column; gap: 8px; font-size: 11px;">
              <div style="display: flex; align-items: center; gap: 8px; padding: 8px; background: rgba(255,255,255,.03); border-radius: 4px;">
                <span style="font-size: 16px;">🔴</span>
                <div style="flex: 1;">
                  <div style="color: var(--muted); font-size: 10px;">À Soumettre</div>
                  <div style="font-weight: 600; color: #F87171;">${a_soumettre}</div>
                </div>
                <div style="text-align: right; font-weight: 500; color: #F87171;">${montant_a_soumettre.toFixed(0)} TND</div>
              </div>
              
              <div style="display: flex; align-items: center; gap: 8px; padding: 8px; background: rgba(255,255,255,.03); border-radius: 4px;">
                <span style="font-size: 16px;">🟡</span>
                <div style="flex: 1;">
                  <div style="color: var(--muted); font-size: 10px;">Soumis</div>
                  <div style="font-weight: 600; color: var(--accent);">${soumis}</div>
                </div>
              </div>
              
              <div style="display: flex; align-items: center; gap: 8px; padding: 8px; background: rgba(255,255,255,.03); border-radius: 4px;">
                <span style="font-size: 16px;">✅</span>
                <div style="flex: 1;">
                  <div style="color: var(--muted); font-size: 10px;">Encaissé</div>
                  <div style="font-weight: 600; color: #4CAF50;">${encaisse}</div>
                </div>
              </div>
            </div>
          </div>
        `;
      });
      
      html += `</div></div>`;
      timeEl.innerHTML = html;
    }
    
    // Recent activity
    const recentEl = $('dashboard-recent');
    const recent = [];
    recent.push(`<div style="padding: 8px; border-bottom: 1px solid var(--border);">✓ ${totalAsSoumettre} chèques/lettres à soumettre (${montantAsSoumettre.toFixed(3)} TND)</div>`);
    recent.push(`<div style="padding: 8px; border-bottom: 1px solid var(--border);">📤 ${soumis} en cours auprès de la banque</div>`);
    recent.push(`<div style="padding: 8px;">✅ ${encaisse} encaissés avec succès</div>`);
    recentEl.innerHTML = recent.join('');
  } catch (e) {
    toast('Erreur dashboard: ' + e.message, 'err');
  }
}

// Helper function to calculate time-based breakdown
function getTimeBasedBreakdown(items) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const joursAvantSoumission = tresorerieState.config?.jours_avant_soumission || 3;

  const parseItemDate = (value) => {
    if (!value) return null;

    let parsed = new Date(value);
    if (!isNaN(parsed.getTime())) {
      parsed.setHours(0, 0, 0, 0);
      return parsed;
    }

    const parts = String(value).split('/');
    if (parts.length === 3) {
      parsed = new Date(parts[2], parts[1] - 1, parts[0]);
      if (!isNaN(parsed.getTime())) {
        parsed.setHours(0, 0, 0, 0);
        return parsed;
      }
    }

    return null;
  };

  const getRelevantDate = (item) => {
    const status = (item.statut || 'RECU').toUpperCase();

    if (status === 'SOUMIS') {
      return parseItemDate(item.date_soumis || item.date_recu);
    }

    if (status === 'ENCAISSE') {
      return parseItemDate(item.date_encaisse || item.date_soumis || item.date_recu);
    }

    const recuDate = parseItemDate(item.date_recu);
    if (!recuDate) return null;

    const dueDate = new Date(recuDate);
    dueDate.setDate(dueDate.getDate() + joursAvantSoumission);
    dueDate.setHours(0, 0, 0, 0);
    return dueDate;
  };
  
  const periodRanges = {
    '🔴 AUJOURD\'HUI': { start: new Date(0), end: new Date(today.getTime() + 86400000) },
    '🟠 CETTE SEMAINE': { start: new Date(today.getTime() + 86400000), end: new Date(today.getTime() + 7 * 86400000) },
    '🟡 CE MOIS': { start: new Date(today.getTime() + 7 * 86400000), end: new Date(today.getTime() + 30 * 86400000) },
    '🟢 PLUS TARD': { start: new Date(today.getTime() + 30 * 86400000), end: null }
  };
  
  const breakdown = {};
  
  for (const [period, range] of Object.entries(periodRanges)) {
    breakdown[period] = {
      a_soumettre: 0,
      soumis: 0,
      encaisse: 0,
      montant_a_soumettre: 0
    };
  }
  
  items.forEach(item => {
    const itemDate = getRelevantDate(item);
    if (!itemDate) return;

    // Determine which period this item belongs to
    let period = null;
    for (const [p, range] of Object.entries(periodRanges)) {
      if (itemDate >= range.start && (!range.end || itemDate < range.end)) {
        period = p;
        break;
      }
    }

    if (!period) {
      period = itemDate < today ? '🔴 AUJOURD\'HUI' : '🟢 PLUS TARD';
    }
    
    // Count by status
    const status = (item.statut || 'RECU').toUpperCase();
    if (status === 'A_SOUMETTRE') {
      breakdown[period].a_soumettre++;
      breakdown[period].montant_a_soumettre += parseFloat(item.montant || 0);
    } else if (status === 'SOUMIS') {
      breakdown[period].soumis++;
    } else if (status === 'ENCAISSE') {
      breakdown[period].encaisse++;
    }
  });
  
  return breakdown;
}

// ── LIST & CAPTURE ────────────────────────────────────────

// ── APP NOTIFICATIONS ────────────────────────────────────────

// ISO 9001 Compliant Activity Logging
function logTresorerieActivity(action, itemType, itemId, itemNumber, details) {
  const message = `${action} • ${itemType} ${itemNumber} • ${details}`;
  logActivity(action, `TRESORERIE_${itemType}`, itemId, message, itemNumber);
}

const tresorerieNotifications = {
  items: [],
  add: function(message, type = 'info', icon = '📌') {
    const now = new Date();
    const time = now.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
    const item = {
      message,
      type, // 'info', 'success', 'warning', 'error'
      icon,
      time,
      id: Date.now()
    };
    this.items.unshift(item);
    // Keep only last 50 notifications
    if (this.items.length > 50) this.items.pop();
    this.render();
  },
  render: function() {
    const notifEl = $('tres-app-notifications');
    if (!notifEl) return;
    
    if (this.items.length === 0) {
      notifEl.innerHTML = `<div style="text-align: center; padding: 20px; color: var(--green);">
        <div style="font-size: 20px; margin-bottom: 8px;">✅</div>
        <div style="font-size: 12px; font-family: 'IBM Plex Mono', monospace;">Tout est OK — Aucune alerte</div>
      </div>`;
      return;
    }
    
    const levelColors = {
      'success': { bg: 'rgba(76,175,80,.12)', border: 'rgba(76,175,80,.3)', text: '#4CAF50' },
      'info': { bg: 'rgba(59,130,246,.1)', border: 'rgba(59,130,246,.25)', text: '#93C5FD' },
      'warning': { bg: 'rgba(245,166,35,.12)', border: 'rgba(245,166,35,.3)', text: 'var(--accent)' },
      'error': { bg: 'rgba(212,43,43,.12)', border: 'rgba(212,43,43,.3)', text: '#F87171' }
    };
    
    notifEl.innerHTML = this.items.map(item => {
      const colors = levelColors[item.type] || levelColors.info;
      return `<div style="display: flex; align-items: flex-start; gap: 8px; padding: 10px; 
        border: 1px solid ${colors.border}; border-radius: 4px; margin-bottom: 8px; 
        background: ${colors.bg}; border-left: 3px solid ${colors.border};">
        <span style="font-size: 14px; flex-shrink: 0; margin-top: 2px;">${item.icon}</span>
        <div style="flex: 1; min-width: 0;">
          <div style="font-size: 11px; color: ${escapeHtml(colors.text)}; font-weight: 600; margin-bottom: 2px;">${item.message}</div>
          <div style="font-size: 10px; color: var(--muted); font-family: 'IBM Plex Mono', monospace;">${escapeHtml(item.time)}</div>
        </div>
      </div>`;
    }).join('');
  }
};

// ── LIST & CAPTURE ────────────────────────────────────────

async function loadTresorerieList(queryString = '') {
  try {
    // Parse filter params from query string
    const params = new URLSearchParams(queryString);
    const type = params.get('type') || '';
    const statut = params.get('statut') || '';
    const search = params.get('search') || '';
    const client = params.get('client') || '';
    const dateStart = params.get('date_range_start') || '';
    const dateEnd = params.get('date_range_end') || '';
    const montantMin = params.get('montant_range_min') || '';
    const montantMax = params.get('montant_range_max') || '';

    // Build query string for API calls
    const buildQueryString = (baseParams = {}) => {
      const qs = new URLSearchParams();
      
      if (statut) qs.append('statut', statut);
      if (search) qs.append('search', search);
      if (client) qs.append('client', client);
      if (dateStart) qs.append('date_range_start', dateStart);
      if (dateEnd) qs.append('date_range_end', dateEnd);
      if (montantMin) qs.append('montant_range_min', montantMin);
      if (montantMax) qs.append('montant_range_max', montantMax);
      
      // Add any base params
      Object.entries(baseParams).forEach(([k, v]) => {
        if (v) qs.append(k, v);
      });
      
      return qs.toString() ? '?' + qs.toString() : '';
    };

    // Load data based on type filter
    let cheques = [];
    let lettres = [];

    if (!type || type === 'CHEQUE') {
      const query = buildQueryString();
      cheques = await api('/api/tresorerie/cheques' + query) || [];
    }

    if (!type || type === 'LETTRE') {
      const query = buildQueryString();
      lettres = await api('/api/tresorerie/lettres-change' + query) || [];
    }

    // Auto-update status based on current date and config
    if (cheques.length > 0) await autoUpdateItemsStatus(cheques, 'cheque');
    if (lettres.length > 0) await autoUpdateItemsStatus(lettres, 'lettre');

    // Reload after auto-update to get fresh data
    let chequesUpdated = [];
    let lettresUpdated = [];

    if (!type || type === 'CHEQUE') {
      const query = buildQueryString();
      chequesUpdated = await api('/api/tresorerie/cheques' + query) || [];
    }

    if (!type || type === 'LETTRE') {
      const query = buildQueryString();
      lettresUpdated = await api('/api/tresorerie/lettres-change' + query) || [];
    }

    tresorerieState.cheques = chequesUpdated;
    tresorerieState.lettres = lettresUpdated;
    
    const tableEl = $('tres-list-table');
    const rows = [];
    
    // Load jours_avant_soumission for calculations
    const config = await api('/api/tresorerie/config');
    const joursAvant = config?.jours_avant_soumission || 3;
    
    // Add cheques
    (tresorerieState.cheques || []).forEach(c => {
      const canSubmit = c.statut && ['RECU', 'A_SOUMETTRE'].includes(c.statut);
      const canRevert = c.statut && ['SOUMIS', 'ENCAISSE'].includes(c.statut);
      const dueDate = calculateDueDate(c.date_recu, joursAvant);
      rows.push(`
        <tr>
          <td style="padding: 8px;">🏦 Chèque</td>
          <td style="padding: 8px; font-family: monospace; font-size: 11px;">${escapeHtml(c.numero)}</td>
          <td style="padding: 8px; font-weight: bold;">${c.montant} ${escapeHtml(c.devise)}</td>
          <td style="padding: 8px; font-size: 10px;">${dueDate}</td>
          <td style="padding: 8px; font-size: 10px;">${escapeHtml(c.client_name || '—')}</td>
          <td style="padding: 8px; font-size: 10px;">${escapeHtml(c.banque || '—')}</td>
          <td style="padding: 8px;"><span class="badge ${getBadgeClass(c.statut)}">${c.statut}</span></td>
          <td style="padding: 8px; text-align: center; display: flex; gap: 4px; justify-content: center;">
            ${canSubmit ? `<button class="fbtn" onclick="submitTresorerieItem('cheque', ${c.id})" title="Soumettre" style="color: var(--green); font-size: 11px;">✈️</button>` : ''}
            ${canRevert ? `<button class="fbtn" onclick="revertTresorerieItemStatus('cheque', ${c.id})" title="Annuler soumission" style="color: var(--orange); font-size: 11px;">↩️</button>` : ''}
            <button class="fbtn" onclick="updateTresorerieItem('cheque', ${c.id})" title="Éditer" style="font-size: 11px;">✎</button>
            <button class="fbtn" onclick="deleteTresorerieItem('cheque', ${c.id})" title="Supprimer" style="color: var(--red); font-size: 11px;">🗑</button>
          </td>
        </tr>
      `);
    });
    
    // Add lettres
    (tresorerieState.lettres || []).forEach(l => {
      const canSubmit = l.statut && ['RECU', 'A_SOUMETTRE'].includes(l.statut);
      const canRevert = l.statut && ['SOUMIS', 'ENCAISSE'].includes(l.statut);
      const dueDate = calculateDueDate(l.date_recu, joursAvant);
      // Expéditeur/tireur: a SUPPLIER bill shows the supplier; a client bill (the
      // échéancier case) shows the client. The backend COALESCEs missing names to
      // 'Inconnu', so treat that as empty before falling back.
      const _clean = (v) => (v && v !== 'Inconnu') ? v : '';
      const _cli = _clean(l.client_name), _four = _clean(l.fournisseur_name);
      const expediteur = (l.destination_type === 'SUPPLIER')
        ? (l.destination_name || _four || _cli || '—')
        : (_cli || _four || l.destination_name || '—');
      rows.push(`
        <tr>
          <td style="padding: 8px;">📜 Lettre</td>
          <td style="padding: 8px; font-family: monospace; font-size: 11px;">${escapeHtml(l.numero)}</td>
          <td style="padding: 8px; font-weight: bold;">${l.montant} ${escapeHtml(l.devise)}</td>
          <td style="padding: 8px; font-size: 10px;">${dueDate}</td>
          <td style="padding: 8px; font-size: 10px;">${expediteur}</td>
          <td style="padding: 8px; font-size: 10px;">${escapeHtml(l.banque || '—')}</td>
          <td style="padding: 8px;"><span class="badge ${getBadgeClass(l.statut)}">${l.statut}</span></td>
          <td style="padding: 8px; text-align: center; display: flex; gap: 4px; justify-content: center;">
            ${canSubmit ? `<button class="fbtn" onclick="submitTresorerieItem('lettre', ${l.id})" title="Soumettre" style="color: var(--green); font-size: 11px;">✈️</button>` : ''}
            ${canRevert ? `<button class="fbtn" onclick="revertTresorerieItemStatus('lettre', ${l.id})" title="Annuler soumission" style="color: var(--orange); font-size: 11px;">↩️</button>` : ''}
            <button class="fbtn" onclick="updateTresorerieItem('lettre', ${l.id})" title="Éditer" style="font-size: 11px;">✎</button>
            <button class="fbtn" onclick="deleteTresorerieItem('lettre', ${l.id})" title="Supprimer" style="color: var(--red); font-size: 11px;">🗑</button>
          </td>
        </tr>
      `);
    });
    
    tableEl.innerHTML = rows.length === 0 
      ? '<tr><td colspan="8" style="padding: 20px; text-align: center; color: var(--muted);">Aucun élément</td></tr>'
      : rows.join('');
  } catch (e) {
    toast('Erreur chargement liste: ' + e.message, 'err');
  }
}

async function autoUpdateItemsStatus(items, type) {
  try {
    // Get config for jours_avant_soumission
    const config = tresorerieState.config || {};
    const joursAvantSoumission = config.jours_avant_soumission || 5;
    
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    
    // Check each item
    for (const item of items) {
      // Only auto-update if status is RECU
      if (item.statut !== 'RECU') continue;
      
      // Calculate submission due date
      const itemDate = new Date(item.date_recu);
      itemDate.setHours(0, 0, 0, 0);
      const submitDate = new Date(itemDate);
      submitDate.setDate(submitDate.getDate() - joursAvantSoumission);
      
      // If today >= submit date, update to A_SOUMETTRE
      if (today >= submitDate) {
        const endpoint = type === 'cheque' 
          ? `/api/tresorerie/cheques/${item.id}` 
          : `/api/tresorerie/lettres-change/${item.id}`;
        
        await api(endpoint, 'PUT', {
          statut: 'A_SOUMETTRE'
        });
        
        console.log(`[Auto-update] ${type} ${item.numero} → A_SOUMETTRE`);
      }
    }
  } catch (e) {
    console.error('Auto-update error:', e);
  }
}

function getBadgeClass(statut) {
  const badges = {
    'RECU': 'b-draft',
    'A_SOUMETTRE': 'b-inprogress',
    'SOUMIS': 'b-approved',
    'ENCAISSE': 'b-completed',
    'REFUSE': 'b-cancelled'
  };
  return badges[statut] || 'b-draft';
}

// Calculate due date (date_recu + jours_avant_soumission)
function calculateDueDate(dateRecu, joursAvant = 3) {
  let date = new Date(dateRecu);
  if (isNaN(date.getTime())) {
    const parts = dateRecu.split('/');
    if (parts.length === 3) {
      date = new Date(parts[2], parts[1] - 1, parts[0]);
    }
  }
  if (isNaN(date.getTime())) return dateRecu;
  date.setDate(date.getDate() + joursAvant);
  return date.toISOString().split('T')[0];
}

function updateTresorerieFormType() {
  const type = $('tres-type')?.value || 'CHEQUE';
  const letterBlock = $('tres-letter-destination-block');
  const destinationType = $('tres-letter-destination-type');
  const destinationName = $('tres-letter-destination-name');

  if (!letterBlock || !destinationType || !destinationName) return;

  const faWrap = $('tres-fa-wrap');
  if (type === 'LETTRE') {
    letterBlock.style.display = 'flex';
    destinationType.disabled = false;
    destinationName.disabled = destinationType.value === 'BANK';
    destinationName.required = destinationType.value === 'SUPPLIER';
    if (destinationType.value === 'BANK') {
      destinationName.value = '';
    }
    const isSupplier = destinationType.value === 'SUPPLIER';
    if (faWrap) faWrap.style.display = isSupplier ? '' : 'none';
    if (isSupplier) _tresLoadFAs();
    else if ($('tres-fa')) $('tres-fa').value = '';
  } else {
    letterBlock.style.display = 'none';
    destinationName.value = '';
    destinationName.required = false;
    destinationName.disabled = true;
    if (faWrap) faWrap.style.display = 'none';
    if ($('tres-fa')) $('tres-fa').value = '';
  }
}

// Populate the "linked FA" selector with supplier purchase invoices
let _tresFAsLoaded = false;
async function _tresLoadFAs(force) {
  const sel = $('tres-fa'); if (!sel) return;
  if (_tresFAsLoaded && !force) return;
  try {
    const fas = await api('/api/achats/fa') || [];
    sel.innerHTML = '<option value="">— Aucune —</option>' +
      fas.map(fa => {
        const ttc = (fa.montant_ttc != null ? fa.montant_ttc : (fa.montant_ht || 0));
        const paid = fa.statut === 'PAYEE' ? ' · payée' : '';
        return `<option value="${fa.id}" data-four="${escapeHtml(fa.fournisseur || '')}" data-ttc="${ttc}">${escapeHtml(fa.fa_numero)} — ${escapeHtml(fa.fournisseur || '?')} (${ttc} TND)${paid}</option>`;
      }).join('');
    _tresFAsLoaded = true;
  } catch (e) { /* leave the default option */ }
}

// When an FA is chosen, prefill supplier name + amount from it
function onTresFaChange() {
  const sel = $('tres-fa'); if (!sel || !sel.value) return;
  const opt = sel.options[sel.selectedIndex];
  const four = opt?.getAttribute('data-four');
  const ttc = opt?.getAttribute('data-ttc');
  if (four && $('tres-letter-destination-name')) $('tres-letter-destination-name').value = four;
  if (ttc && $('tres-montant') && !parseFloat($('tres-montant').value)) $('tres-montant').value = ttc;
}

function updateTresorerieLetterDestination() {
  const destinationType = $('tres-letter-destination-type');
  const destinationName = $('tres-letter-destination-name');
  if (!destinationType || !destinationName) return;

  if (destinationType.value === 'BANK') {
    destinationName.value = '';
    destinationName.disabled = true;
    destinationName.required = false;
  } else {
    destinationName.disabled = false;
    destinationName.required = true;
    destinationName.focus();
  }
}

async function saveTresorerieItem() {
  const type = $('tres-type').value;
  const numero = $('tres-numero').value;
  const montant = parseFloat($('tres-montant').value);
  const date = $('tres-date').value;
  const banque = $('tres-banque').value;
  const notes = $('tres-notes').value;
  const clientId = $('tres-client').value;
  const factureId = $('tres-facture') ? $('tres-facture').value : '';
  const destinationType = type === 'LETTRE' ? $('tres-letter-destination-type')?.value || 'BANK' : 'BANK';
  const destinationName = type === 'LETTRE' ? ($('tres-letter-destination-name')?.value || '').trim() : '';
  
  if (!numero || montant <= 0 || !date) {
    toast('Remplissez: Numéro, Montant, Date', 'err');
    return;
  }

  if (type === 'LETTRE' && destinationType === 'SUPPLIER' && !destinationName) {
    toast('Veuillez saisir le nom du fournisseur / expéditeur', 'err');
    return;
  }
  
  try {
    // Calculate auto status based on jours_avant_soumission configuration
    let statut = 'RECU';
    const config = tresorerieState.config || {};
    const joursAvantSoumission = config.jours_avant_soumission || 3;
    
    // Calculate days until the cheque/letter date
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const itemDate = new Date(date);
    itemDate.setHours(0, 0, 0, 0);
    const daysDiff = Math.ceil((itemDate - today) / (1000 * 60 * 60 * 24));
    
    // If within jours_avant_soumission days, set to A_SOUMETTRE
    if (daysDiff <= joursAvantSoumission && daysDiff >= 0) {
      statut = 'A_SOUMETTRE';
    }
    
    const endpoint = type === 'CHEQUE' ? '/api/tresorerie/cheques' : '/api/tresorerie/lettres-change';
    const payload = {
      numero,
      montant,
      date_recu: date,
      banque,
      notes,
      devise: 'TND',
      statut,
      client_id: clientId || null,
      facture_id: factureId || null
    };

    if (type === 'LETTRE') {
      payload.destination_type = destinationType;
      payload.destination_name = destinationType === 'SUPPLIER' ? destinationName : null;
      const faId = destinationType === 'SUPPLIER' && $('tres-fa') ? $('tres-fa').value : '';
      if (faId) payload.fa_id = parseInt(faId);
    }

    const res = await api(endpoint, 'POST', payload);
    
    toast(`${type === 'CHEQUE' ? 'Chèque' : 'Lettre'} créé(e) - Status: ${statut} ✓`);
    tresorerieNotifications.add(
      `${type === 'CHEQUE' ? '🏦 Chèque' : '📄 Lettre'} créé(e) · ${numero} (${montant} TND)`,
      'success',
      type === 'CHEQUE' ? '🏦' : '📄'
    );
    logTresorerieActivity(
      'TRESORERIE_CREATE',
      type === 'CHEQUE' ? 'CHEQUE' : 'LETTRE',
      res.id || null,
      numero,
      `Montant: ${montant} TND | Banque: ${banque} | Statut: ${statut}`
    );
    
    // Clear form
    $('tres-numero').value = '';
    $('tres-montant').value = '';
    $('tres-date').value = '';
    $('tres-banque').value = '';
    $('tres-notes').value = '';
    $('tres-client').value = '';
    onTresClientChange();
    if ($('tres-letter-destination-name')) $('tres-letter-destination-name').value = '';
    if ($('tres-letter-destination-type')) $('tres-letter-destination-type').value = 'BANK';
    if ($('tres-fa')) $('tres-fa').value = '';
    updateTresorerieFormType();
    
    loadTresorerieList();
  } catch (e) {
    toast('Erreur: ' + e.message, 'err');
  }
}

function dropTresorerieFile(event) {
  event.preventDefault();
  toast("Cette fonctionnalité est encore en cours d'implémentation, nous l'activerons quand tout sera terminé.", 'info');
}

function setScanPhase(step, total, text) {
  const progressWrap = $('tres-scan-progress');
  const phaseEl = $('tres-scan-phase');
  const lineEl = $('tres-scan-progress-line');
  if (!progressWrap || !phaseEl || !lineEl) return;

  progressWrap.style.display = 'block';
  const percent = Math.min(100, Math.max(0, Math.round((step / total) * 100)));
  phaseEl.textContent = `Étape ${step}/${total}: ${text}`;
  lineEl.style.width = `${percent}%`;
}

function hideScanProgress(delayMs = 0) {
  const doHide = () => {
    const progressWrap = $('tres-scan-progress');
    const phaseEl = $('tres-scan-phase');
    const lineEl = $('tres-scan-progress-line');
    if (!progressWrap || !phaseEl || !lineEl) return;
    progressWrap.style.display = 'none';
    phaseEl.textContent = '';
    lineEl.style.width = '0%';
  };

  if (delayMs > 0) {
    setTimeout(doHide, delayMs);
  } else {
    doHide();
  }
}

async function uploadTresorerieFile(fileInput) {
  toast("Cette fonctionnalité est encore en cours d'implémentation, nous l'activerons quand tout sera terminé.", 'info');
}

// Show modal with extracted data for review
function showOCRExtractionModal(extracted) {
  const modal = document.createElement('div');
  modal.id = 'ocr-modal';
  modal.style.cssText = `
    position: fixed; top: 0; left: 0; right: 0; bottom: 0;
    background: rgba(0,0,0,0.6); display: flex; align-items: center; justify-content: center;
    z-index: 1000; padding: 20px;
  `;
  
  const { montant, numero, date_recu, banque, document_type, confidence, extracted_fields } = extracted;
  
  modal.innerHTML = `
    <div style="background: white; border-radius: 12px; padding: 30px; max-width: 500px; width: 100%; max-height: 90vh; overflow-y: auto; box-shadow: 0 10px 40px rgba(0,0,0,0.3);">
      <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 20px;">
        <h3 style="margin: 0; font-size: 18px; font-weight: 600;">📊 Données Extraites</h3>
        <button onclick="$('ocr-modal').remove();" style="background: none; border: none; font-size: 20px; cursor: pointer; padding: 0;">✕</button>
      </div>
      
      <div style="background: rgba(100,200,100,0.1); padding: 12px; border-radius: 6px; margin-bottom: 20px; font-size: 12px;">
        <div style="display: flex; align-items: center; gap: 8px; margin-bottom: 8px;">
          <span style="font-weight: 600; color: rgb(100,200,100);">✓ Confiance: ${confidence}%</span>
        </div>
        <div style="font-size: 11px; color: var(--muted);">
          Champs détectés: ${extracted_fields.join(', ') || 'Aucun'}
        </div>
      </div>
      
      <div style="display: flex; flex-direction: column; gap: 12px; margin-bottom: 20px;">
        <div>
          <label style="display: block; font-size: 11px; font-weight: 600; color: var(--muted); margin-bottom: 4px;">Type</label>
          <input type="text" value="${document_type || 'NON DÉTECTÉ'}" readonly style="width: 100%; padding: 8px; border: 1px solid var(--border); border-radius: 4px; background: var(--bg-alt);">
        </div>
        <div>
          <label style="display: block; font-size: 11px; font-weight: 600; color: var(--muted); margin-bottom: 4px;">Numéro</label>
          <input type="text" id="ocr-numero" value="${numero || ''}" placeholder="Numéro" style="width: 100%; padding: 8px; border: 1px solid var(--border); border-radius: 4px;">
        </div>
        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 8px;">
          <div>
            <label style="display: block; font-size: 11px; font-weight: 600; color: var(--muted); margin-bottom: 4px;">Montant (TND)</label>
            <input type="number" id="ocr-montant" value="${montant || ''}" placeholder="Montant" step="0.001" style="width: 100%; padding: 8px; border: 1px solid var(--border); border-radius: 4px;">
          </div>
          <div>
            <label style="display: block; font-size: 11px; font-weight: 600; color: var(--muted); margin-bottom: 4px;">Date Reçu</label>
            <input type="date" id="ocr-date" value="${date_recu || ''}" style="width: 100%; padding: 8px; border: 1px solid var(--border); border-radius: 4px;">
          </div>
        </div>
        <div>
          <label style="display: block; font-size: 11px; font-weight: 600; color: var(--muted); margin-bottom: 4px;">Banque</label>
          <input type="text" id="ocr-banque" value="${banque || ''}" placeholder="Banque" style="width: 100%; padding: 8px; border: 1px solid var(--border); border-radius: 4px;">
        </div>
      </div>
      
      <div style="display: flex; gap: 8px;">
        <button onclick="applyOCRExtraction()" style="flex: 1; background: var(--accent); color: white; padding: 10px; border: none; border-radius: 6px; font-weight: 500; cursor: pointer; transition: all 0.2s;">
          ✓ Appliquer & Enregistrer
        </button>
        <button onclick="$('ocr-modal').remove();" style="flex: 1; background: var(--bg-alt); color: var(--text); padding: 10px; border: 1px solid var(--border); border-radius: 6px; font-weight: 500; cursor: pointer; transition: all 0.2s;">
          ✕ Annuler
        </button>
      </div>
    </div>
  `;
  
  document.body.appendChild(modal);
}

// Apply OCR extracted data to form and save
async function applyOCRExtraction() {
  const numero = $('ocr-numero').value;
  const montant = $('ocr-montant').value;
  const date_recu = $('ocr-date').value;
  const banque = $('ocr-banque').value;
  
  // Fill form fields
  $('tres-numero').value = numero;
  $('tres-montant').value = montant;
  $('tres-date').value = date_recu;
  $('tres-banque').value = banque;
  
  // Close modal
  const modal = $('ocr-modal');
  if (modal) modal.remove();
  
  // Scroll to form
  document.querySelector('#tres-numero')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  
  toast('✓ Données appliquées au formulaire. Vérifiez et enregistrez.', 'ok');
}

// ── SUBMIT INDIVIDUAL ITEM ────────────────────────────────

async function submitTresorerieItem(type, itemId) {
  try {
    const endpoint = type === 'cheque' ? `/api/tresorerie/cheques/${itemId}` : `/api/tresorerie/lettres-change/${itemId}`;
    const today = new Date().toISOString().split('T')[0];
    
    // Update status to SOUMIS and set date_soumis
    const data = {
      statut: 'SOUMIS',
      date_soumis: today
    };
    
    const res = await api(endpoint, 'PUT', data);
    
    toast(`${type === 'cheque' ? 'Chèque' : 'Lettre'} soumis ✓`, 'ok');
    tresorerieNotifications.add(
      `✈️ ${type === 'cheque' ? 'Chèque' : 'Lettre'} soumis à la banque`,
      'success',
      '✈️'
    );
    logTresorerieActivity(
      'TRESORERIE_SUBMIT',
      type === 'cheque' ? 'CHEQUE' : 'LETTRE',
      itemId,
      itemId,
      `Soumission à la banque | Date: ${today}`
    );
    
    // Reload the list
    await loadTresorerieList();
    
    // Reload Soumissions history
    await loadTresorerieBatches();
    
    // Also reload dashboard
    await loadTresorerieDashboard();
  } catch (e) {
    toast(`Erreur: ${e.message}`, 'err');
  }
}

async function revertTresorerieItemStatus(type, itemId) {
  if (!confirm('Confirmer l\'annulation de la soumission ?')) return;
  
  try {
    const endpoint = type === 'cheque' ? `/api/tresorerie/cheques/${itemId}` : `/api/tresorerie/lettres-change/${itemId}`;
    
    // Revert status back to RECU
    const data = {
      statut: 'RECU',
      date_soumis: null
    };
    
    const res = await api(endpoint, 'PUT', data);
    
    toast(`${type === 'cheque' ? 'Chèque' : 'Lettre'} annulé ✓`, 'ok');
    tresorerieNotifications.add(
      `↩️ Soumission annulée · ${type === 'cheque' ? 'Chèque' : 'Lettre'} revenu à REÇU`,
      'warning',
      '↩️'
    );
    logTresorerieActivity(
      'TRESORERIE_REVERT',
      type === 'cheque' ? 'CHEQUE' : 'LETTRE',
      itemId,
      itemId,
      `Soumission annulée - Retour à REÇU`
    );
    
    // Reload the list
    await loadTresorerieList();
    
    // Reload Soumissions history
    await loadTresorerieBatches();
    
    // Also reload dashboard
    await loadTresorerieDashboard();
  } catch (e) {
    toast(`Erreur: ${e.message}`, 'err');
  }
}

// ── BATCH SUBMISSIONS ──────────────────────────────────────

async function loadTresorerieBatches() {
  try {
    // Load SOUMIS items (both individual cheques and lettres)
    const cheques = await api('/api/tresorerie/cheques?statut=SOUMIS');
    const lettres = await api('/api/tresorerie/lettres-change?statut=SOUMIS');
    const tableEl = $('tres-batch-table');
    const rows = [];
    
    // Add cheques
    (cheques || []).forEach(c => {
      rows.push(`
        <tr>
          <td style="padding: 8px; font-family: monospace; font-size: 11px;">🏦 ${escapeHtml(c.numero)}</td>
          <td style="padding: 8px; font-size: 10px;">Chèque</td>
          <td style="padding: 8px; font-weight: bold;">${c.montant} ${escapeHtml(c.devise)}</td>
          <td style="padding: 8px; font-size: 10px;">${escapeHtml(c.date_soumis || '—')}</td>
          <td style="padding: 8px; font-family: monospace; font-size: 10px;">${escapeHtml(c.reference_banque || '—')}</td>
          <td style="padding: 8px;"><span class="badge ${getBadgeClass(c.statut)}">${c.statut}</span></td>
          <td style="padding: 8px; text-align: center;">
            <button class="fbtn" onclick="markItemAsReceived('cheque', ${c.id})" title="Confirmer la réception" style="background: var(--success); color: white;">✅</button>
          </td>
        </tr>
      `);
    });
    
    // Add lettres
    (lettres || []).forEach(l => {
      rows.push(`
        <tr>
          <td style="padding: 8px; font-family: monospace; font-size: 11px;">📜 ${escapeHtml(l.numero)}</td>
          <td style="padding: 8px; font-size: 10px;">Lettre</td>
          <td style="padding: 8px; font-weight: bold;">${l.montant} ${escapeHtml(l.devise)}</td>
          <td style="padding: 8px; font-size: 10px;">${escapeHtml(l.date_soumis || '—')}</td>
          <td style="padding: 8px; font-family: monospace; font-size: 10px;">${escapeHtml(l.reference_banque || '—')}</td>
          <td style="padding: 8px;"><span class="badge ${getBadgeClass(l.statut)}">${l.statut}</span></td>
          <td style="padding: 8px; text-align: center;">
            <button class="fbtn" onclick="markItemAsReceived('lettre', ${l.id})" title="Confirmer la réception" style="background: var(--success); color: white;">✅</button>
          </td>
        </tr>
      `);
    });
    
    tableEl.innerHTML = rows.length === 0 
      ? '<tr><td colspan="7" style="padding: 20px; text-align: center; color: var(--muted);">Aucun item soumis</td></tr>'
      : rows.join('');
  } catch (e) {
    toast('Erreur soumissions: ' + e.message, 'err');
  }
}

async function markItemAsReceived(type, itemId) {
  try {
    const today = new Date().toISOString().split('T')[0];
    const endpoint = type === 'cheque' 
      ? `/api/tresorerie/cheques/${itemId}` 
      : `/api/tresorerie/lettres-change/${itemId}`;
    
    await api(endpoint, 'PUT', {
      statut: 'ENCAISSE',
      date_encaisse: today
    });
    
    toast(`${type === 'cheque' ? 'Chèque' : 'Lettre'} marqué comme reçu ✓`, 'ok');
    tresorerieNotifications.add(
      `✅ ${type === 'cheque' ? 'Chèque' : 'Lettre'} encaissé avec succès`,
      'success',
      '✅'
    );
    logTresorerieActivity(
      'TRESORERIE_CONFIRM',
      type === 'cheque' ? 'CHEQUE' : 'LETTRE',
      itemId,
      itemId,
      `Encaissement confirmé | Date: ${today}`
    );
    await loadTresorerieBatches();
    await loadTresorerieDashboard();
  } catch (e) {
    toast('Erreur: ' + e.message, 'err');
  }
}

// ── SETTINGS ────────────────────────────────────────────────

async function loadTresorerieSettings() {
  try {
    const config = await api('/api/tresorerie/config');
    tresorerieState.config = config;

    $('config-app').checked              = config.app_notification ?? true;
    $('config-jours-soumission').value   = config.jours_avant_soumission ?? 3;
    $('config-jours-encaissement').value = config.jours_avant_encaissement ?? 7;
    $('config-devise').value             = config.devise_principale ?? 'TND';
    $('config-rappel-jour').value        = config.date_rappel_jour ?? 5;

    try { loadTresorerieClients(); } catch(_) {}
    tresorerieNotifications.render();

  } catch (e) {
    toast('Erreur config: ' + e.message, 'err');
  }
}

// ── HISTORIQUE (module-level, replaces broken nested function) ───

const _TRES_ACTION_ICON = {
  'TRESORERIE_CREATE': '✏️',
  'TRESORERIE_SUBMIT': '✈️',
  'TRESORERIE_CONFIRM': '✅',
  'TRESORERIE_REVERT': '↩️',
  'TRESORERIE_DELETE': '🗑',
  'TRESORERIE_UPDATE': '✎',
  'TRESORERIE_CONFIG': '⚙️',
};
const _TRES_ACTION_LABEL = {
  'TRESORERIE_CREATE': 'Créé',
  'TRESORERIE_SUBMIT': 'Soumis',
  'TRESORERIE_CONFIRM': 'Encaissé',
  'TRESORERIE_REVERT': 'Annulé',
  'TRESORERIE_DELETE': 'Supprimé',
  'TRESORERIE_UPDATE': 'Modifié',
  'TRESORERIE_CONFIG': 'Config',
};
const _TRES_ACTION_COLOR = {
  'TRESORERIE_CREATE': 'var(--green)',
  'TRESORERIE_SUBMIT': 'var(--accent)',
  'TRESORERIE_CONFIRM': 'var(--green)',
  'TRESORERIE_REVERT': '#F59E0B',
  'TRESORERIE_DELETE': 'var(--red)',
  'TRESORERIE_UPDATE': 'var(--blue)',
  'TRESORERIE_CONFIG': 'var(--muted)',
};

let _tresHistCache = [];

async function loadTresorerieHistory() {
  const tbody  = $('tres-hist-tbody');
  const kpisEl = $('tres-hist-kpis');
  if (!tbody) return;

  tbody.innerHTML = '<tr><td colspan="8" style="padding:20px;text-align:center"><div class="loading"><div class="spin"></div></div></td></tr>';

  try {
    const action = $('tres-hist-action')?.value || '';
    const url    = '/api/tresorerie/activity?limit=200' + (action ? `&action=${action}` : '');
    const data   = await api(url);
    _tresHistCache = data || [];

    // KPI strip
    if (kpisEl) {
      const total    = _tresHistCache.length;
      const creates  = _tresHistCache.filter(a => a.action === 'TRESORERIE_CREATE').length;
      const submits  = _tresHistCache.filter(a => a.action === 'TRESORERIE_SUBMIT').length;
      const encaisses = _tresHistCache.filter(a => a.action === 'TRESORERIE_CONFIRM').length;
      kpisEl.innerHTML =
        `<div class="kpi"><div class="kpi-lbl">Total actions</div><div class="kpi-val">${total}</div><div class="kpi-det">enregistrées</div></div>` +
        `<div class="kpi g"><div class="kpi-lbl">Créations</div><div class="kpi-val">${creates}</div><div class="kpi-det">chèques / lettres</div></div>` +
        `<div class="kpi b"><div class="kpi-lbl">Soumissions</div><div class="kpi-val">${submits}</div><div class="kpi-det">à la banque</div></div>` +
        `<div class="kpi a"><div class="kpi-lbl">Encaissements</div><div class="kpi-val">${encaisses}</div><div class="kpi-det">confirmés</div></div>`;
    }

    if (!_tresHistCache.length) {
      tbody.innerHTML = '<tr><td colspan="8" style="padding:20px;text-align:center;color:var(--muted)">Aucune activité Trésorerie enregistrée</td></tr>';
      return;
    }

    tbody.innerHTML = _tresHistCache.map(a => {
      const date    = a.created_at ? new Date(a.created_at).toLocaleString('fr-FR') : '—';
      const icon    = _TRES_ACTION_ICON[a.action]  || '📝';
      const label   = _TRES_ACTION_LABEL[a.action] || a.action;
      const color   = _TRES_ACTION_COLOR[a.action] || 'var(--text)';
      const user    = a.user_nom || a.user_email || 'Système';
      const role    = a.user_role || '—';
      const docType = (a.entity_type || '').replace('TRESORERIE_', '');
      const docNum  = a.entity_numero || a.entity_id || '—';
      const detail  = (a.detail || '—').substring(0, 80);
      const ip      = a.ip_address || '—';
      return `<tr>
        <td style="font-family:'IBM Plex Mono',monospace;font-size:9px;color:var(--muted);white-space:nowrap">${date}</td>
        <td><span style="font-size:12px">${icon}</span> <span style="font-weight:600;color:${color};font-size:10px">${label}</span></td>
        <td style="font-size:10px;color:var(--muted)">${docType}</td>
        <td style="font-family:'IBM Plex Mono',monospace;font-size:10px">${docNum}</td>
        <td style="font-size:11px">${user}</td>
        <td style="font-size:9px"><span class="badge b-draft">${role}</span></td>
        <td style="font-size:10px;color:var(--muted);max-width:220px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${escapeHtml(a.detail || '')}">${detail}</td>
        <td style="font-family:'IBM Plex Mono',monospace;font-size:9px;color:var(--muted)">${ip}</td>
      </tr>`;
    }).join('');
  } catch (e) {
    tbody.innerHTML = `<tr><td colspan="8" style="padding:20px;text-align:center;color:var(--red)">Erreur: ${e.message}</td></tr>`;
  }
}

function exportTresorerieHistory() {
  if (!_tresHistCache.length) { toast('Aucune donnée à exporter', 'err'); return; }
  const header = 'Date/Heure,Action,Type,N° Document,Utilisateur,Rôle,Détails,IP\n';
  const rows = _tresHistCache.map(a => [
    a.created_at ? new Date(a.created_at).toLocaleString('fr-FR') : '',
    _TRES_ACTION_LABEL[a.action] || a.action,
    (a.entity_type || '').replace('TRESORERIE_', ''),
    a.entity_numero || a.entity_id || '',
    a.user_nom || a.user_email || 'Système',
    a.user_role || '',
    (a.detail || '').replace(/,/g, ';'),
    a.ip_address || ''
  ].map(v => `"${v}"`).join(',')).join('\n');
  const blob = new Blob(['﻿' + header + rows], { type: 'text/csv;charset=utf-8' });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement('a');
  a.href = url; a.download = `tresorerie_historique_${new Date().toISOString().slice(0,10)}.csv`;
  a.click(); URL.revokeObjectURL(url);
}

// ── TEST EMAIL ────────────────────────────────────────────────

async function sendTresorerieTestEmail() {
  const btn = event?.target;
  const resultEl = $('tres-email-test-result');
  if (btn) { btn.disabled = true; btn.textContent = '...'; }
  if (resultEl) resultEl.textContent = '';
  try {
    const res = await api('/api/tresorerie/test-email', 'POST', {});
    if (res.ok) {
      toast(res.message || 'Email de test envoyé ✓');
      if (resultEl) {
        resultEl.style.color = 'var(--green)';
        resultEl.textContent = '✓ ' + (res.message || 'Email envoyé');
      }
    } else {
      const msg = res.message || 'Erreur';
      toast('Email: ' + msg, 'err');
      if (resultEl) {
        resultEl.style.color = 'var(--red)';
        resultEl.textContent = '✕ ' + (res.code === 'SMTP_NOT_CONFIGURED'
          ? 'SMTP non configuré — ajoutez SMTP_USER et SMTP_PASS dans Render'
          : msg);
      }
    }
  } catch (e) {
    const msg = e.message || 'Erreur inconnue';
    toast('Email: ' + msg, 'err');
    if (resultEl) {
      resultEl.style.color = 'var(--red)';
      resultEl.textContent = '✕ ' + msg;
    }
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = '✉️ Envoyer email de test'; }
  }
}

async function loadTresorerieClients() {
  try {
    const clients = await api('/api/clients');
    if (clients && clients.length > 0) {
      const select = $('tres-client');
      if (select) {
        select.innerHTML = '<option value="">-- Sélectionner un client --</option>';
        clients.forEach(c => {
          const opt = document.createElement('option');
          opt.value = c.id;
          opt.textContent = `${c.nom} (${c.contact || 'N/A'})`;
          select.appendChild(opt);
        });
      }
    }
  } catch (e) {
    console.log('Could not load clients:', e.message);
  }
}

// Load the selected client's open (unpaid) invoices into the facture dropdown,
// so a cheque/lettre can be attached to the specific invoice it settles.
async function onTresClientChange() {
  const facSel = $('tres-facture');
  if (!facSel) return;
  const clientId = $('tres-client') ? $('tres-client').value : '';
  if (!clientId) {
    facSel.innerHTML = '<option value="">— Sélectionnez d\'abord un client —</option>';
    facSel.disabled = true;
    return;
  }
  facSel.disabled = true;
  facSel.innerHTML = '<option value="">Chargement…</option>';
  try {
    const factures = await api(`/api/factures?client_id=${encodeURIComponent(clientId)}&open=true`);
    const list = Array.isArray(factures) ? factures : [];
    if (!list.length) {
      facSel.innerHTML = '<option value="">— Aucune facture impayée —</option>';
      facSel.disabled = true;
      return;
    }
    facSel.innerHTML = '<option value="">— Aucune (paiement non affecté) —</option>' +
      list.map(f => {
        const reste = Number(f.reste_a_payer != null ? f.reste_a_payer : (f.montant_ttc - f.montant_paye)) || 0;
        return `<option value="${f.id}">${escapeHtml(f.numero)} · reste ${reste.toFixed(3)} TND</option>`;
      }).join('');
    facSel.disabled = false;
  } catch (e) {
    facSel.innerHTML = '<option value="">— Factures indisponibles —</option>';
    facSel.disabled = true;
  }
}

async function saveTresorerieConfig() {
  try {
    const config = {
      email_notification: false,
      app_notification: $('config-app').checked,
      jours_avant_soumission: parseInt($('config-jours-soumission').value),
      jours_avant_encaissement: parseInt($('config-jours-encaissement').value),
      devise_principale: $('config-devise').value,
      rappel_jour: parseInt($('config-rappel-jour').value)
    };
    const res = await api('/api/tresorerie/config', 'PUT', config);
    toast('Configuration enregistrée ✓');
    tresorerieState.config = res;
    logTresorerieActivity('TRESORERIE_CONFIG', 'CONFIG', 1, 'Config', `Jours soumission: ${config.jours_avant_soumission}`);
  } catch (e) {
    toast('Erreur: ' + e.message, 'err');
  }
}

function updateTresorerieConfig() {
  // Auto-save on change
  saveTresorerieConfig();
}

// ── UTILITIES ──────────────────────────────────────────────

function updateTresorerieItem(type, id) {
  const item = type === 'cheque'
    ? tresorerieState.cheques.find(c => c.id === id)
    : tresorerieState.lettres.find(l => l.id === id);
  if (!item) { toast('Élément introuvable', 'err'); return; }

  const newRef = prompt(`Référence banque (actuelle: ${item.reference_banque || '—'})`, item.reference_banque || '');
  if (newRef === null) return;
  const newNotes = prompt(`Notes (actuelles: ${item.notes || '—'})`, item.notes || '');
  if (newNotes === null) return;

  const endpoint = type === 'cheque'
    ? `/api/tresorerie/cheques/${id}`
    : `/api/tresorerie/lettres-change/${id}`;

  api(endpoint, 'PUT', {
    statut: item.statut,
    reference_banque: newRef.trim() || null,
    notes: newNotes.trim() || null
  }).then(() => {
    logTresorerieActivity('TRESORERIE_UPDATE', type.toUpperCase(), id, item.numero, `Référence: ${newRef} | Notes: ${newNotes}`);
    toast('Mis à jour ✓');
    loadTresorerieList();
  }).catch(e => toast(e.message, 'err'));
}

async function deleteTresorerieItem(type, id) {
  const item = type === 'cheque'
    ? tresorerieState.cheques.find(c => c.id === id)
    : tresorerieState.lettres.find(l => l.id === id);
  const num = item?.numero || id;
  if (!confirm(`Supprimer ${type === 'cheque' ? 'chèque' : 'lettre'} ${num} ?`)) return;

  try {
    const endpoint = type === 'cheque'
      ? `/api/tresorerie/cheques/${id}`
      : `/api/tresorerie/lettres-change/${id}`;
    await api(endpoint, 'DELETE');
    logTresorerieActivity('TRESORERIE_DELETE', type.toUpperCase(), id, num, 'Supprimé');
    toast(`${type === 'cheque' ? 'Chèque' : 'Lettre'} supprimé(e) ✓`);
    loadTresorerieList();
    loadTresorerieDashboard();
  } catch (e) {
    toast('Erreur suppression: ' + e.message, 'err');
  }
}

// ── PAGE LOADER ────────────────────────────────────────────

window.pageLoaders = window.pageLoaders || {};
window.pageLoaders['tresorerie'] = async () => {
  console.log('[pageLoader-tresorerie] CALLED');
  
  try {
    // Initialize dashboard tab
    await loadTresorerieDashboard();    // Pre-load clients for the capture form dropdown
    await loadTresorerieClients();    
    // Activate first tab button
    const tabBtns = document.querySelectorAll('.tres-tab-btn');
    if (tabBtns.length > 0) {
      // Ensure dashboard tab is visible and active
      document.getElementById('tres-dashboard').style.display = 'block';
      tabBtns[0].classList.add('active');
      tresorerieState.currentTab = 'dashboard';
    }
  } catch (e) {
    console.error('[pageLoader-tresorerie] Error:', e.message);
  }
};
