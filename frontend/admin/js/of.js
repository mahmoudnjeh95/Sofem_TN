// ── of.js ────────────────────────────────────────────────
let allOFs = [];
let ofFilter = { statut: '', priorite: '', client: '' };
let _ofBomData = [];
let _ofOpsData = []; // [{operation_nom, machine_id, operateur_ids:[]}]
let _ofVariantChars = []; // characteristics+values for the selected configurable product
let _ofSort    = '';
let _ofView    = 'cards'; // 'cards' | 'compact' | 'kanban'

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// Returns the price that would be used when generating the client invoice,
// mirroring get_of_data() in facture.py: invoice snapshot first, then current product price.
function ofEffectivePrix(of) {
  const snap = parseFloat(of.invoice_snapshot_prix || 0);
  return snap > 0 ? snap : parseFloat(of.produit_prix_actuel || 0);
}

let _ofHighlightTerm = '';

function fmtNum(n) {
  const v = parseFloat(n);
  return isNaN(v) ? String(n || '—') : v.toLocaleString('fr-FR');
}

function relDate(dateStr) {
  if (!dateStr) return '—';
  const d     = new Date(dateStr);
  const today = new Date(); today.setHours(0,0,0,0);
  const dMid  = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const days  = Math.round((dMid - today) / 86400000);
  if (days === 0)              return 'aujourd\'hui';
  if (days === 1)              return 'demain';
  if (days === -1)             return 'hier';
  if (days > 1  && days <= 7)  return `dans ${days}j`;
  if (days < -1 && days >= -7) return `il y a ${-days}j`;
  return d.toLocaleDateString('fr-FR', { day:'2-digit', month:'short' });
}

function hlEsc(text) {
  const s = escapeHtml(text);
  if (!_ofHighlightTerm) return s;
  try {
    const q = escapeHtml(_ofHighlightTerm).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return s.replace(new RegExp(q, 'gi'), m =>
      `<mark style="background:#fef08a;color:#1a1a1a;border-radius:2px;padding:0 1px">${m}</mark>`);
  } catch { return s; }
}

function isOverdue(of) {
  if (!of.date_echeance) return false;
  if (['COMPLETED','CANCELLED'].includes(of.statut)) return false;
  return new Date(of.date_echeance) < new Date();
}

function deadlineBadge(of) {
  if (!of.date_echeance || ['COMPLETED','CANCELLED'].includes(of.statut)) return '';
  const days = Math.ceil((new Date(of.date_echeance) - new Date()) / 86400000);
  if (days < 0)  return `<span style="font-size:8px;font-weight:700;color:#fff;background:var(--red);border-radius:4px;padding:1px 5px;font-family:'IBM Plex Mono',monospace">🔴 RETARD</span>`;
  if (days <= 3) return `<span style="font-size:8px;font-weight:700;color:#92400e;background:#fde68a;border-radius:4px;padding:1px 5px;font-family:'IBM Plex Mono',monospace">⚠ J-${days}</span>`;
  return '';
}

function orderMetric(label, value, accent = '') {
  return `<div style="background:var(--bg2);border:1px solid var(--border);border-radius:10px;padding:.65rem .75rem;min-width:0">
    <div style="font-size:10px;font-family:'IBM Plex Mono',monospace;color:var(--muted);text-transform:uppercase;letter-spacing:.9px">${label}</div>
    <div style="font-size:16px;font-weight:800;line-height:1.1;color:${accent || 'var(--text)'};margin-top:4px">${value}</div>
  </div>`;
}

function orderCardButtons(of, ofNumeroSafe, ofStatutSafe, prodNomSafe) {
  return `
    ${of.statut==='COMPLETED' ? `
      <button class="btn btn-ghost btn-sm" style="color:var(--green);font-size:8px"
        onclick="const token = localStorage.getItem('token'); window.open('/api/of/${of.id}/fiche?token=' + encodeURIComponent(token), '_blank')"
        title="Fiche Résumé Production">📋 Fiche</button>
      ${ofEffectivePrix(of) <= 0
        ? `<button class="btn btn-ghost btn-sm" style="font-size:8px;color:#ca8a04;border-color:#ca8a04"
            onclick="openSetOFPrix(${of.id},'${escapeJs(of.produit_nom||'')}',${parseFloat(of.produit_prix_actuel||0)})"
            title="Définir le prix pour débloquer la facture">⚠ Prix</button>`
        : `<button class="btn btn-ghost btn-sm" style="font-size:8px"
            onclick="printFacture(${of.id},'client',${ofEffectivePrix(of)})"
            title="Facture client">📄 Facture</button>`}` : ''}

    ${of.statut!=='COMPLETED'&&of.statut!=='CANCELLED' ? `
      <button class="btn btn-ghost btn-sm"
        onclick="advanceOFSafe(${of.id},'${ofStatutSafe}')">▶</button>` : ''}

    ${of.statut!=='CANCELLED'&&of.statut!=='COMPLETED' ? `
      <button class="btn btn-ghost btn-sm" style="color:var(--accent)"
        onclick="openEditOF(${of.id})"
        title="Modifier">✎</button>` : ''}

    <button class="btn btn-ghost btn-sm" style="color:#f59e0b"
      onclick="openQuickTime(${of.id},'${ofNumeroSafe}')"
      title="Modifier temps opérations">⏱</button>

    <button class="btn btn-ghost btn-sm" style="color:var(--blue)"
      onclick="duplicateOF(${of.id})"
      title="Dupliquer">⎘</button>

    ${of.statut!=='COMPLETED'&&of.statut!=='CANCELLED' ? `
      <button class="btn btn-ghost btn-sm" style="color:var(--red)"
        onclick="cancelOF(${of.id},'${ofNumeroSafe}','${prodNomSafe}','${ofStatutSafe}')"
        title="Annuler cet OF">✕</button>` : ''}

    <button class="btn btn-ghost btn-sm" style="color:var(--muted);font-size:8px"
      onclick="openTracePanel('OF',${of.id},'${ofNumeroSafe}')"
      title="Traçabilité documents liés">🔗</button>

    <button class="btn btn-ghost btn-sm" style="color:var(--muted);font-size:8px"
      onclick="openChangeLog('OF',${of.id},'${ofNumeroSafe}')"
      title="Historique des modifications">📜</button>
  `;
}

const _OF_STATUS_LABELS = {
  DRAFT:'Brouillon', APPROVED:'Approuvé', IN_PROGRESS:'En cours',
  COMPLETED:'Terminé', CANCELLED:'Annulé'
};

function _ofStatusOptions(current) {
  const flow = { DRAFT:['APPROVED','CANCELLED'], APPROVED:['IN_PROGRESS','CANCELLED'], IN_PROGRESS:['COMPLETED','CANCELLED'] };
  return `<option value="${current}" selected>${_OF_STATUS_LABELS[current]||current}</option>` +
    (flow[current]||[]).map(s => `<option value="${s}">${_OF_STATUS_LABELS[s]||s}</option>`).join('');
}

async function updateOFStatusInline(id, newStatut, sel) {
  const prev = sel.dataset.prev;
  try {
    await api(`/api/of/${id}`, 'PUT', { statut: newStatut });
    toast(`Statut → ${_OF_STATUS_LABELS[newStatut]||newStatut} ✓`);
    loadOrders();
  } catch(e) { toast(e.message,'err'); sel.value = prev; }
}

function orderRow(of) {
  const statusMap = {
    DRAFT:'b-draft', APPROVED:'b-approved', IN_PROGRESS:'b-progress',
    COMPLETED:'b-completed', CANCELLED:'b-cancelled'
  };
  const prioClr  = { URGENTE:'var(--red)', HAUTE:'#f59e0b', NORMAL:'var(--muted)' };
  const echeance = relDate(of.date_echeance);
  const overdue  = isOverdue(of);
  const odBorder = overdue ? 'border-left:3px solid var(--red);' : '';
  const dlBadge  = deadlineBadge(of);
  const created = of.created_at
    ? new Date(of.created_at).toLocaleString('fr-FR',{day:'2-digit',month:'short',year:'2-digit',hour:'2-digit',minute:'2-digit'})
    : '—';
  const ofNumeroSafe = escapeJs(of.numero || '');
  const ofStatutSafe = escapeJs(of.statut || '');
  const prodNomSafe  = escapeJs(of.produit_nom || '');
  return `<div style="display:flex;align-items:center;gap:.6rem;padding:.5rem .75rem;
    background:var(--bg2);border:1px solid var(--border);border-radius:6px;
    font-family:'IBM Plex Mono',monospace;font-size:11px;flex-wrap:wrap;${odBorder}">
    <input type="checkbox" class="of-select-cb" data-id="${of.id}" style="flex-shrink:0">
    <span class="of-num" style="font-size:11px;min-width:90px" onclick="openOFDetail(${of.id})">${hlEsc(of.numero||'—')}</span>
    <span class="ilink" style="flex:1;min-width:120px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" onclick="navigate('products')" title="${escapeHtml(of.produit_nom||'')}">${hlEsc(of.produit_nom||'—')}</span>
    <span class="ilink" style="min-width:110px;color:var(--muted);font-size:10px" onclick="navigate('clients')" title="${escapeHtml(of.client_nom||'')}">${hlEsc(of.client_nom||'—')}</span>
    <span style="min-width:28px;text-align:right;color:var(--text)">${fmtNum(of.quantite)}</span>
    <span style="color:${prioClr[of.priorite]||'var(--muted)'};font-size:9px;min-width:50px">${of.priorite||'—'}</span>
    ${['COMPLETED','CANCELLED'].includes(of.statut)
      ? `<span class="badge ${statusMap[of.statut]||''}" style="font-size:8px">${escapeHtml(_OF_STATUS_LABELS[of.statut]||of.statut)}</span>`
      : `<select data-prev="${of.statut}" onchange="updateOFStatusInline(${of.id},this.value,this)"
           style="font-size:8px;border:1px solid var(--border);border-radius:4px;padding:2px 4px;
                  background:var(--bg3);color:var(--text);cursor:pointer;font-family:'IBM Plex Mono',monospace">
           ${_ofStatusOptions(of.statut)}
         </select>`}
    <span style="color:var(--muted);font-size:10px;min-width:80px">Créé: ${created}</span>
    ${dlBadge}
    <span style="color:${overdue ? 'var(--red)' : 'var(--text)'};font-size:10px;min-width:80px;font-weight:600">Éch: ${echeance}</span>
    <div style="margin-left:auto;display:flex;gap:3px">
      ${of.statut!=='COMPLETED'&&of.statut!=='CANCELLED'
        ? `<button class="fbtn" style="padding:2px 6px" onclick="advanceOFSafe(${of.id},'${ofStatutSafe}')" title="Avancer">▶</button>`:''}
      ${of.statut!=='CANCELLED'&&of.statut!=='COMPLETED'
        ? `<button class="fbtn" style="padding:2px 6px;color:var(--accent)" onclick="openEditOF(${of.id})" title="Modifier">✎</button>`:''}
      ${of.statut==='COMPLETED'
        ? (ofEffectivePrix(of) <= 0
            ? `<button class="fbtn" style="padding:2px 6px;font-size:9px;color:#ca8a04" onclick="openSetOFPrix(${of.id},'${escapeJs(of.produit_nom||'')}',${parseFloat(of.produit_prix_actuel||0)})" title="Définir prix">⚠</button>`
            : `<button class="fbtn" style="padding:2px 6px;font-size:9px" onclick="printFacture(${of.id},'client',${ofEffectivePrix(of)})" title="Facture">📄</button>`)
        : ''}
      <button class="fbtn" style="padding:2px 6px;color:var(--blue)" onclick="duplicateOF(${of.id})" title="Dupliquer">⎘</button>
    </div>
  </div>`;
}

function orderCard(of) {
  if (_ofView === 'compact') return orderRow(of);

  const blBadge = of.bl_numero
    ? `<span class="of-num" style="font-size:10px;cursor:pointer" onclick="navigate('bl')" title="Voir BL">${escapeHtml(of.bl_numero)}</span>`
    : '<span style="font-size:10px;color:var(--muted)">—</span>';
  const blStatut = of.bl_statut === 'LIVRE'
    ? '<span class="badge b-completed" style="font-size:8px">LIVRÉ</span>'
    : of.bl_statut === 'EMIS'
      ? '<span class="badge b-approved" style="font-size:8px">ÉMIS</span>'
      : '';

  const prodNomSafe = escapeJs(of.produit_nom || '');
  const ofNumeroSafe = escapeJs(of.numero || '');
  const ofStatutSafe = escapeJs(of.statut || '');
  const cancelled = of.statut === 'CANCELLED';
  const overdue   = isOverdue(of);
  const rowStyle  = cancelled
    ? 'opacity:.62;border-color:rgba(212,43,43,.4);background:linear-gradient(180deg, rgba(212,43,43,.06), rgba(212,43,43,.02))'
    : overdue
      ? 'border-left:4px solid var(--red);background:linear-gradient(180deg, rgba(212,43,43,.04), rgba(212,43,43,.01))'
      : '';
  const operationsCount = Array.isArray(of.operations)
    ? of.operations.length
    : Number(of.operations_count ?? of.operations ?? 0) || 0;
  const operationsDots = Array.isArray(of.operations) ? dots(of.operations) : '—';

  return `<article class="of-card" style="margin:0 0 1.15rem 0;background:var(--bg2);border:1px solid var(--border);border-radius:18px;padding:1.1rem 1.1rem 1.05rem 1.1rem;box-shadow:0 10px 28px rgba(0,0,0,.12);${rowStyle}">
    <div style="display:flex;justify-content:space-between;gap:1rem;align-items:flex-start;flex-wrap:wrap">
      <div style="min-width:0;flex:1">
        <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:.75rem;flex-wrap:wrap">
          <div style="display:flex;align-items:center;gap:.6rem;flex-wrap:wrap;min-width:0">
            <input type="checkbox" class="of-chk" value="${of.id}" ${of.statut!=='COMPLETED'?'disabled':''} style="transform:scale(1.2);accent-color:var(--red);margin-top:2px">
            <span class="of-num" style="cursor:pointer;font-size:22px;letter-spacing:.4px;font-weight:900;line-height:1" onclick="openOFDetail(${of.id})" title="Voir détail">${hlEsc(of.numero)}</span>
          </div>
          <div style="font-size:9px;font-family:'IBM Plex Mono',monospace;color:var(--muted);text-transform:uppercase;letter-spacing:1px">Ordre de fabrication</div>
          ${pBadge(of.priorite)}
          ${sBadge(of.statut)}
          ${blBadge}
          ${blStatut}
          ${deadlineBadge(of)}
        </div>

        <div style="margin-top:.85rem;font-size:20px;line-height:1.2;font-weight:900;color:var(--text)" title="${escapeHtml(of.produit_nom || '')}">${hlEsc(of.produit_nom || '—')}</div>
        ${of.variant_key ? `<div style="margin-top:.3rem"><span style="display:inline-block;font-family:'IBM Plex Mono',monospace;font-size:10px;background:rgba(74,222,128,.12);border:1px solid var(--green);color:var(--green);border-radius:4px;padding:1px 7px" title="Configuration variante">🧩 ${escapeHtml(of.variant_key)}${Number(of.variant_price_delta) ? ` · Δ ${Number(of.variant_price_delta) > 0 ? '+' : ''}${Number(of.variant_price_delta).toFixed(3)}` : ''}</span></div>` : ''}
        <div style="margin-top:.45rem;display:flex;gap:.75rem;flex-wrap:wrap;font-size:13px;color:var(--muted);font-family:'IBM Plex Mono',monospace;padding-bottom:.75rem;border-bottom:1px solid rgba(255,255,255,.06)">
          <span title="${escapeHtml(of.client_nom || '')}">Client: ${hlEsc(of.client_nom || '—')}</span>
          <span title="${escapeHtml(of.chef_projet_nom || '')}">Chef: ${hlEsc(of.chef_projet_nom || '—')}</span>
          ${of.commande_numero ? `<span class="ilink" style="color:var(--blue)" onclick="navigate('commandes-client')" title="Commande client liée">Commande: ${escapeHtml(of.commande_numero)}</span>` : ''}
          ${of.created_at ? `<span>Créé: ${new Date(of.created_at).toLocaleString('fr-FR',{day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'})}</span>` : ''}
          <span style="font-weight:800;color:${overdue ? 'var(--red)' : 'var(--text)'}">Échéance: ${relDate(of.date_echeance)}</span>
        </div>

        ${cancelled ? `<div style="margin-top:.55rem;font-size:10px;color:var(--red);font-family:'IBM Plex Mono',monospace" title="${escapeHtml(of.cancel_reason || '')}">✕ Annulé${of.cancel_reason ? ` · ${escapeHtml(of.cancel_reason)}` : ''}</div>` : ''}

        <div style="margin-top:.95rem;display:grid;grid-template-columns:repeat(auto-fit,minmax(145px,1fr));gap:.7rem">
          ${orderMetric('Qté', `<span style="font-size:18px">${fmtNum(of.quantite)}</span>`)}
          ${orderMetric('Opérations', `
            <div style="display:flex;align-items:baseline;gap:.35rem;flex-wrap:wrap">
              <span style="font-size:18px">${operationsCount}</span>
              <span style="font-size:11px;color:var(--muted)">étape${operationsCount > 1 ? 's' : ''}</span>
            </div>
            <div style="margin-top:.4rem;display:flex;align-items:center;gap:.45rem;flex-wrap:wrap">
              ${operationsDots}
            </div>
          `)}
          ${orderMetric('Statut BL', blStatut ? blStatut : '<span style="font-size:13px;color:var(--muted)">—</span>')}
          ${orderMetric('Client', escapeHtml(of.client_nom || '—'))}
        </div>
      </div>

      <div style="display:flex;gap:.45rem;flex-wrap:wrap;justify-content:flex-end;align-items:flex-start;max-width:100%">
        ${orderCardButtons(of, ofNumeroSafe, ofStatutSafe, prodNomSafe)}
      </div>
    </div>
  </article>`;
}

async function loadOrders() {
  $('orders-tb').innerHTML = '<div style="padding:1rem 0;color:var(--muted);font-family:\'IBM Plex Mono\',monospace;font-size:11px">Chargement des OF...</div>';
  try {
    let url = '/api/of?limit=500';
    if (ofFilter.statut)   url += `&statut=${ofFilter.statut}`;
    if (ofFilter.priorite) url += `&priorite=${ofFilter.priorite}`;
    if (ofFilter.client)   url += `&client=${ofFilter.client}`;
    allOFs = await api(url) || [];
    renderOrders(allOFs);
    updateFilterBadges();
    // Deep-link from notification panel
    const dl = window._deepLink;
    if (dl && ['retard','urgent','soon'].includes(dl.type) && dl.docId) {
      window._deepLink = null;
      setTimeout(() => openOFDetail(dl.docId), 250);
    }
  } catch(e) { toast('Erreur OFs: ' + e.message, 'err'); }
}

// Load clients and populate filter dropdown
async function initClientFilter() {
  try {
    const clients = await api('/api/clients') || [];
    const dropdown = $('filter-client');
    if (dropdown) {
      dropdown.innerHTML = '<option value="">— Client: Tous —</option>' +
        clients.map(c => `<option value="${c.id}">${escapeHtml(c.nom)}</option>`).join('');
    }
  } catch(e) { console.error('Error loading clients:', e); }
}

function filterOFByClient(clientId) {
  ofFilter.client = clientId;
  loadOrders();
}

// Update filter badge counts
function updateFilterBadges() {
  if (!allOFs?.length) {
    document.querySelectorAll('.fbtn-badge').forEach(b => b.textContent = '0');
    return;
  }
  const counts = {
    all: allOFs.length,
    IN_PROGRESS: allOFs.filter(o => o.statut === 'IN_PROGRESS').length,
    DRAFT: allOFs.filter(o => o.statut === 'DRAFT').length,
    APPROVED: allOFs.filter(o => o.statut === 'APPROVED').length,
    COMPLETED: allOFs.filter(o => o.statut === 'COMPLETED').length,
    URGENT: allOFs.filter(o => o.priorite === 'URGENT').length
  };
  document.querySelectorAll('.fbtn-badge').forEach(badge => {
    const status = badge.getAttribute('data-status');
    badge.textContent = counts[status] || '0';
  });
}

// Call this when page loads
window.addEventListener('DOMContentLoaded', initClientFilter);

function renderOrders(ofs) {
  _ofHighlightTerm = ($('search-of')?.value || '').toLowerCase().trim();
  $('search-count').textContent = `${ofs.length} ordre(s)`;
  $('orders-tb').innerHTML = ofs.length === 0
    ? `<div style="padding:1.2rem;border:1px dashed var(--border);border-radius:14px;color:var(--muted);font-family:'IBM Plex Mono',monospace;font-size:11px;text-align:center">Aucun OF trouvé</div>`
    : ofs.map(of => orderCard(of)).join('');
  updateFilterBadges();
}

function searchOF() {
  updateOFFilterChip();
  renderOrders(sortOFs(applyOFFilters()));
}

function filterOF(btn, val, field = '') {
  document.querySelectorAll('#page-orders .fbtn').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  const clientVal = ofFilter.client; // Preserve client filter
  ofFilter = { statut:'', priorite:'', client: clientVal };
  if (field==='p') ofFilter.priorite = val; else ofFilter.statut = val;
  const searchInput = $('search-of');
  const dateInput = $('search-date');
  if (searchInput) searchInput.value = '';
  if (dateInput) dateInput.value = '';
  loadOrders();
}

function clearSearch() {
  const searchInput = $('search-of');
  const dateInput = $('search-date');
  const clientInput = $('filter-client');
  if (searchInput) searchInput.value = '';
  if (dateInput) dateInput.value = '';
  if (clientInput) clientInput.value = '';
  ofFilter = { statut:'', priorite:'', client:'' };
  document.querySelectorAll('#page-orders .fbtn').forEach(b => b.classList.remove('active'));
  document.querySelector('#page-orders .fbtn')?.classList.add('active');
  loadOrders();
}

function resetAllOFFilters() {
  const searchInput = $('search-of');
  const dateInput   = $('search-date');
  const clientInput = $('filter-client');
  const sortInput   = $('of-sort');
  if (searchInput) searchInput.value = '';
  if (dateInput)   dateInput.value   = '';
  if (clientInput) clientInput.value = '';
  if (sortInput)   sortInput.value   = '';
  ofFilter = { statut:'', priorite:'', client:'' };
  _ofSort  = '';
  document.querySelectorAll('#page-orders .fbtn').forEach(b => b.classList.remove('active'));
  document.querySelector('#page-orders .fbtn')?.classList.add('active');
  document.querySelectorAll('[id^="prio-btn-"]').forEach(b => b.classList.remove('active'));
  updateOFFilterChip();
  loadOrders();
}

function filterOFPrio(btn, prio) {
  const isActive = ofFilter.priorite === prio;
  document.querySelectorAll('[id^="prio-btn-"]').forEach(b => b.classList.remove('active'));
  if (isActive) {
    ofFilter.priorite = '';
  } else {
    ofFilter.priorite = prio;
    btn.classList.add('active');
  }
  updateOFFilterChip();
  renderOrders(applyOFFilters());
}

function sortOFs(arr) {
  if (!_ofSort) return arr;
  const sorted = [...arr];
  const prioRank = { URGENTE: 0, HAUTE: 1, NORMAL: 2 };
  sorted.sort((a, b) => {
    switch (_ofSort) {
      case 'created_desc': return new Date(b.created_at||0) - new Date(a.created_at||0);
      case 'created_asc':  return new Date(a.created_at||0) - new Date(b.created_at||0);
      case 'echeance_asc': return (a.date_echeance||'9999') < (b.date_echeance||'9999') ? -1 : 1;
      case 'echeance_desc':return (a.date_echeance||'') > (b.date_echeance||'') ? -1 : 1;
      case 'client_asc':   return (a.client_nom||'').localeCompare(b.client_nom||'');
      case 'priorite':     return (prioRank[a.priorite]??2) - (prioRank[b.priorite]??2);
      default: return 0;
    }
  });
  return sorted;
}

function sortAndRender() {
  _ofSort = $('of-sort')?.value || '';
  updateOFFilterChip();
  renderOrders(sortOFs(applyOFFilters()));
}

function applyOFFilters() {
  const txt  = ($('search-of')?.value || '').toLowerCase();
  const date = $('search-date')?.value || '';
  return allOFs.filter(of => {
    const matchTxt = !txt ||
      (of.numero||'').toLowerCase().includes(txt) ||
      (of.produit_nom||'').toLowerCase().includes(txt) ||
      (of.client_nom||'').toLowerCase().includes(txt) ||
      (of.chef_projet_nom||'').toLowerCase().includes(txt);
    const matchDate     = !date || (of.date_echeance||'').startsWith(date);
    const matchStatut   = !ofFilter.statut   || of.statut    === ofFilter.statut;
    const matchPriorite = !ofFilter.priorite || of.priorite  === ofFilter.priorite;
    const matchClient   = !ofFilter.client   || (of.client_id && of.client_id.toString() === ofFilter.client.toString());
    return matchTxt && matchDate && matchStatut && matchPriorite && matchClient;
  });
}

function updateOFFilterChip() {
  const chip = $('of-filter-chip');
  if (!chip) return;
  const txt    = ($('search-of')?.value || '').trim();
  const date   = $('search-date')?.value || '';
  const client = ofFilter.client;
  const prio   = ofFilter.priorite;
  const sort   = _ofSort;
  const active = txt || date || client || prio || sort;
  chip.style.display = active ? 'inline-flex' : 'none';
}

function setOFView(view) {
  _ofView = view;
  const tb      = $('orders-tb');
  const kanban  = $('kanban-board');
  const btnCards   = $('of-view-btn-cards');
  const btnCompact = $('of-view-btn-compact');
  const btnKanban  = $('of-view-btn-kanban');
  if (!tb) return;

  const _btn = (el, active) => {
    if (!el) return;
    el.style.background  = active ? 'var(--red)' : 'var(--bg3)';
    el.style.color       = active ? '#fff'        : 'var(--muted)';
    el.style.borderColor = active ? 'var(--red)'  : 'var(--border)';
  };

  if (view === 'kanban') {
    tb.style.display     = 'none';
    if (kanban) kanban.style.display = '';
    _btn(btnCards, false); _btn(btnCompact, false); _btn(btnKanban, true);
    renderKanban(sortOFs(applyOFFilters()));
    return;
  }
  if (kanban) kanban.style.display = 'none';
  tb.style.display = '';
  if (view === 'compact') {
    tb.style.gap     = '.4rem';
    tb.style.padding = '.5rem 1.25rem';
    _btn(btnCards, false); _btn(btnCompact, true); _btn(btnKanban, false);
  } else {
    tb.style.gap     = '1.15rem';
    tb.style.padding = '1.15rem 1.25rem 1.35rem 1.25rem';
    _btn(btnCards, true); _btn(btnCompact, false); _btn(btnKanban, false);
  }
  renderOrders(sortOFs(applyOFFilters()));
}

// ── Kanban Board ──────────────────────────────────────────────────────────────

const _KB_COLS = [
  { key:'DRAFT',       label:'Brouillon',  color:'#6b7280', bg:'rgba(107,114,128,.1)' },
  { key:'APPROVED',    label:'Approuvé',   color:'#3b82f6', bg:'rgba(59,130,246,.1)'  },
  { key:'IN_PROGRESS', label:'En cours',   color:'#f59e0b', bg:'rgba(245,158,11,.1)'  },
  { key:'COMPLETED',   label:'Terminé',    color:'#22c55e', bg:'rgba(34,197,94,.1)'   },
  { key:'CANCELLED',   label:'Annulé',     color:'#ef4444', bg:'rgba(239,68,68,.08)'  },
];

const _KB_TRANSITIONS = {
  DRAFT:       ['APPROVED','CANCELLED'],
  APPROVED:    ['IN_PROGRESS','CANCELLED'],
  IN_PROGRESS: ['COMPLETED','CANCELLED'],
};

function renderKanban(ofs) {
  const cols = $('kanban-cols');
  if (!cols) return;
  const byStatus = {};
  _KB_COLS.forEach(c => { byStatus[c.key] = []; });
  (ofs||[]).forEach(o => { if (byStatus[o.statut]) byStatus[o.statut].push(o); });

  cols.innerHTML = _KB_COLS.map(col => {
    const items = byStatus[col.key] || [];
    const cards = items.map(of => {
      const prioClr = { URGENT:'var(--red)', HIGH:'#f59e0b', URGENTE:'var(--red)', HAUTE:'#f59e0b' };
      const nDone = (of.operations||[]).filter(o=>o.statut==='COMPLETED').length;
      const nTot  = (of.operations||[]).length;
      return `<div class="kb-card" draggable="true"
          data-id="${of.id}" data-statut="${of.statut}"
          ondragstart="kbDragStart(event)"
          onclick="openOFDetail(${of.id})"
          style="background:var(--bg2);border:1px solid var(--border);border-radius:6px;
            padding:.6rem .75rem;cursor:pointer;margin-bottom:.5rem;
            border-left:3px solid ${col.color};transition:transform .15s,box-shadow .15s"
          onmouseenter="this.style.transform='translateY(-1px)';this.style.boxShadow='0 4px 12px rgba(0,0,0,.3)'"
          onmouseleave="this.style.transform='';this.style.boxShadow=''">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:.35rem">
          <span style="font-family:'IBM Plex Mono',monospace;font-size:10px;font-weight:700;color:var(--accent)">${escapeHtml(of.numero)}</span>
          ${of.priorite && prioClr[of.priorite] ? `<span style="font-size:8px;color:${prioClr[of.priorite]};font-weight:700">${of.priorite}</span>` : ''}
        </div>
        <div style="font-size:11px;font-weight:600;color:var(--text);margin:.2rem 0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(of.produit_nom||'—')}</div>
        <div style="font-size:10px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(of.client_nom||'—')}</div>
        <div style="display:flex;justify-content:space-between;align-items:center;margin-top:.4rem">
          <span style="font-size:9px;color:var(--muted);font-family:'IBM Plex Mono',monospace">
            ${of.date_echeance ? String(of.date_echeance).slice(0,10) : '—'}
          </span>
          ${nTot > 0 ? `<span style="font-size:9px;color:${nDone===nTot?'var(--green)':'var(--muted)'};font-family:'IBM Plex Mono',monospace">${nDone}/${nTot} ops</span>` : ''}
        </div>
      </div>`;
    }).join('');

    const canDrop = _KB_COLS.some(c => _KB_TRANSITIONS[c.key]?.includes(col.key));
    return `<div style="flex:1;min-width:180px;max-width:240px">
      <div style="background:${col.bg};border:1px solid ${col.color}44;border-radius:8px;padding:.65rem .75rem;margin-bottom:.5rem;display:flex;justify-content:space-between;align-items:center">
        <span style="font-size:10px;font-weight:700;color:${col.color};font-family:'IBM Plex Mono',monospace;letter-spacing:1px">${escapeHtml(col.label)}</span>
        <span style="font-size:10px;font-weight:700;color:${col.color};background:${col.color}22;padding:1px 7px;border-radius:10px">${items.length}</span>
      </div>
      <div class="kb-col" data-statut="${col.key}"
        ondragover="event.preventDefault()"
        ondrop="kbDrop(event,'${col.key}')"
        style="min-height:80px;padding:.25rem;border:2px dashed transparent;border-radius:6px;transition:border-color .15s"
        ondragenter="this.style.borderColor='${col.color}66'"
        ondragleave="this.style.borderColor='transparent'">
        ${cards || `<div style="text-align:center;padding:1.5rem .5rem;font-size:10px;color:var(--muted);border:1px dashed var(--border);border-radius:6px">vide</div>`}
      </div>
    </div>`;
  }).join('');
}

function kbDragStart(e) {
  const card = e.currentTarget;
  e.dataTransfer.setData('text/plain', JSON.stringify({ id: card.dataset.id, statut: card.dataset.statut }));
  e.dataTransfer.effectAllowed = 'move';
}

async function kbDrop(e, targetStatut) {
  e.preventDefault();
  const col = e.currentTarget;
  col.style.borderColor = 'transparent';
  let payload;
  try { payload = JSON.parse(e.dataTransfer.getData('text/plain')); } catch { return; }
  const { id, statut: fromStatut } = payload;
  if (fromStatut === targetStatut) return;

  const allowed = _KB_TRANSITIONS[fromStatut] || [];
  if (!allowed.includes(targetStatut)) {
    toast(`Transition ${fromStatut} → ${targetStatut} non autorisée`, 'err'); return;
  }
  try {
    if (targetStatut === 'CANCELLED') {
      const reason = prompt('Raison de l\'annulation (optionnel):') ?? '';
      await api(`/api/of/${id}/cancel`, 'POST', { reason });
    } else {
      await api(`/api/of/${id}`, 'PUT', { statut: targetStatut });
    }
    toast(`Statut → ${_KB_COLS.find(c=>c.key===targetStatut)?.label} ✓`);
    allOFs = await api('/api/of?limit=500') || [];
    renderKanban(sortOFs(applyOFFilters()));
    updateFilterBadges();
  } catch(err) { toast(err.message, 'err'); }
}

function exportOFsCSV() {
  const rows = sortOFs(applyOFFilters());
  if (!rows.length) { toast('Aucun OF à exporter', 'err'); return; }
  const headers = ['N° OF','Produit','Client','Chef','Priorité','Statut','Qté','Créé','Échéance','N° BL'];
  const csvRows = rows.map(of => [
    of.numero        || '',
    of.produit_nom   || '',
    of.client_nom    || '',
    of.chef_projet_nom || '',
    of.priorite      || '',
    of.statut        || '',
    of.quantite      || '',
    of.created_at    ? new Date(of.created_at).toLocaleDateString('fr-FR')   : '',
    of.date_echeance ? new Date(of.date_echeance).toLocaleDateString('fr-FR') : '',
    of.bl_numero     || '',
  ].map(v => `"${String(v).replace(/"/g,'""')}"`).join(';'));
  const csv  = '﻿' + [headers.join(';'), ...csvRows].join('\r\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement('a');
  a.href = url;
  a.download = `sofem_ofs_${new Date().toISOString().slice(0,10)}.csv`;
  document.body.appendChild(a); a.click(); a.remove();
  URL.revokeObjectURL(url);
  toast(`⬇️ ${rows.length} OF exporté(s) ✓`);
}

async function advanceOF(id, current) {
  const next = {DRAFT:'APPROVED', APPROVED:'IN_PROGRESS', IN_PROGRESS:'COMPLETED'}[current];
  if (!next) return;
  try {
    await api(`/api/of/${id}`, 'PUT', {statut: next});
    toast(`OF → ${next} ✓`); loadOrders();
  } catch(e) {
    if (e.message && e.message.includes('Stock insuffisant')) {
      showStockWarning(e);
    } else {
      toast(e.message, 'err');
    }
  }
}

async function advanceOFSafe(id, current) {
  const next = {DRAFT:'APPROVED', APPROVED:'IN_PROGRESS', IN_PROGRESS:'COMPLETED'}[current];
  if (!next) return;
  const res = await fetch(`${API}/api/of/${id}`, {
    method:'PUT',
    headers:{'Content-Type':'application/json','Authorization':'Bearer '+localStorage.getItem('token')},
    body: JSON.stringify({statut: next})
  });
  if (res.ok) {
    const labels = {APPROVED:'Approuvé', IN_PROGRESS:'En Cours', COMPLETED:'Terminé'};
    toast(`OF → ${labels[next]||next} ✓`);
    loadOrders();
    return;
  }
  if (res.status === 409) {
    const err = await res.json();
    const detail = err.detail || err;
    if (detail.statut === 'APPROVED') {
      loadOrders();
    }
    if (detail.pending_das > 0) {
      showStockWarning([], [], detail.pending_das);
    } else {
      showStockWarning(detail.shortfalls || [], detail.das_crees || []);
    }
  } else {
    const err = await res.json().catch(()=>({detail:'Erreur'}));
    toast(err.detail || 'Erreur', 'err');
  }
}

function showStockWarning(shortfalls, das, pendingDas) {
  if (pendingDas > 0) {
    $('stock-warning-list').innerHTML = `
      <div style="padding:.75rem;background:rgba(245,166,35,0.1);border:1px solid var(--accent);border-radius:6px;font-size:12px">
        ⏳ <strong>${pendingDas} Demande(s) d'Achat</strong> sont en attente de réception.<br>
        <span style="color:var(--muted);font-size:11px">Le démarrage sera possible une fois les matériaux réceptionnés.</span>
      </div>`;
    $('stock-das-created').style.display = 'none';
  } else {
    $('stock-warning-list').innerHTML = (shortfalls||[]).map(s =>
      `<div style="display:flex;justify-content:space-between;padding:5px 0;border-bottom:1px solid var(--border);font-size:11px">
        <span><strong>${escapeHtml(s.materiau)}</strong></span>
        <span style="font-family:'IBM Plex Mono',monospace;color:var(--red)">
          Stock: ${s.stock} ${s.unite} | Requis: ${s.requis} | Manque: ${s.manque}
        </span>
      </div>`).join('');
    if (das && das.length > 0) {
      $('stock-das-created').style.display = 'block';
      $('stock-das-list').innerHTML = das.map(d =>
        `<div style="font-size:11px;font-family:'IBM Plex Mono',monospace;color:var(--green)">✓ ${escapeHtml(d.da_numero)} — ${escapeHtml(d.materiau)} (${d.quantite})</div>`
      ).join('');
    } else {
      $('stock-das-created').style.display = 'none';
    }
  }
  openModal('m-stock-warning');
}

// ── ISO 9001 — Cancel OF (replaces deleteOF) ─────────────
function cancelOF(ofId, ofNumero, produitNom, statut) {
  if (statut === 'COMPLETED') {
    toast('Un OF terminé ne peut pas être annulé', 'err');
    return;
  }
  openCancelModal({
    id:       ofId,
    numero:   ofNumero,
    endpoint: `/api/of/${ofId}/cancel`,
    callback: 'loadOrders',
    info: `
      <div style="display:flex;gap:1.5rem;flex-wrap:wrap">
        <span>📋 <strong style="color:var(--text)">${ofNumero}</strong></span>
        <span>📦 Produit: <strong style="color:var(--text)">${produitNom}</strong></span>
        <span>📊 Statut actuel: <strong style="color:var(--accent)">${statut}</strong></span>
      </div>
      <div style="margin-top:.5rem;font-size:10px;color:var(--red)">
        ⚠ Le BL associé sera également annulé.
      </div>`
  });
}

function printFacture(ofId, type='interne', prix=null) {
  if (type === 'client' && prix !== null && parseFloat(prix) <= 0) {
    toast(
      'Facture client impossible : ce produit n\'a pas de prix défini. Définissez le prix dans la fiche produit puis réessayez.',
      'err', 6000
    );
    return;
  }
  const token = localStorage.getItem('token');
  window.open(`/api/facture/${ofId}?type=${type}&token=${encodeURIComponent(token)}`, '_blank');
}

function selectAllCompleted() {
  document.querySelectorAll('.of-chk:not([disabled])').forEach(chk => chk.checked = true);
}

function toggleAllChk(master) {
  document.querySelectorAll('.of-chk:not([disabled])').forEach(chk => chk.checked = master.checked);
}

async function printGroupedInvoice() {
  const ids = [...document.querySelectorAll('.of-chk:checked')].map(c => parseInt(c.value));
  if (!ids.length) { toast('Sélectionner au moins un OF terminé', 'err'); return; }

  // Check all selected OFs have a price before hitting the API
  const noPriceOFs = (allOFs || [])
    .filter(o => ids.includes(o.id) && ofEffectivePrix(o) <= 0)
    .map(o => o.numero);
  if (noPriceOFs.length) {
    toast(
      `Facture groupée impossible : prix non défini pour ${noPriceOFs.join(', ')}. Définissez les prix dans les fiches produit.`,
      'err', 7000
    );
    return;
  }

  try {
    const token = localStorage.getItem('token');
    const url = `/api/facture/grouped`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type':'application/json', 'Authorization': `Bearer ${token}` },
      body: JSON.stringify({ of_ids: ids })
    });
    if (!res.ok) { const e = await res.json(); throw new Error(e.detail); }
    const blob = await res.blob();
    window.open(URL.createObjectURL(blob), '_blank');
  } catch(e) { toast(e.message, 'err'); }
}

// ── OF CREATION MODAL ────────────────────────────────────
async function openOFModal() {
  _ofOpsData = [];
  _ofBomData = [];
  const [prods, ops, chefs, clients, machines, opTypes] = await Promise.all([
    api('/api/produits'), api('/api/operateurs'),
    loadChefAtelierUsers(),
    api('/api/clients'),  api('/api/machines'),
    api('/api/operation-types')
  ]);
  window._opTypesCache = opTypes || [];

  $('of-prod').innerHTML = (prods||[]).map(p =>
    `<option value="${p.id}" data-bom='${escapeHtml(JSON.stringify(p.bom||[]))}' data-prix="${parseFloat(p.prix_vente_ht||0)}" data-config="${p.is_configurable?1:0}">${escapeHtml(p.code)} — ${escapeHtml(p.nom)}</option>`
  ).join('');
  window._clientsAlertCache = {};
  (clients||[]).forEach(c => {
    if (c.alerte_paiement) window._clientsAlertCache[c.id] = c.alerte_paiement_motif || '';
  });
  $('of-client').innerHTML = '<option value="">— Aucun client —</option>' +
    (clients||[]).map(c => {
      const alerte = c.alerte_paiement ? ` data-alerte="1" data-motif="${escapeHtml(c.alerte_paiement_motif || '')}"` : '';
      return `<option value="${c.id}"${alerte}>${escapeHtml(c.nom)} (${escapeHtml(c.code)})</option>`;
    }).join('');
  // Reset any previous alert banner
  const alertDiv = document.getElementById('of-client-alert');
  if (alertDiv) { alertDiv.style.display = 'none'; alertDiv.innerHTML = ''; }
  $('of-chef').innerHTML = '<option value="">— Non assigné —</option>' +
    (chefs?.length
      ? chefs.map(o => `<option value="${o.id}">${escapeHtml(o.prenom)} ${escapeHtml(o.nom)}</option>`).join('')
      : '<option value="" disabled>— Aucun chef atelier actif —</option>'
    );
  if (!chefs?.length) {
    const lbl = $('of-chef').closest?.('.fg')?.querySelector?.('label');
    if (lbl) lbl.innerHTML = 'Chef Atelier <span style="color:var(--accent);font-size:9px">⚠ Définir dans Gestion Utilisateurs</span>';
  }

  window._opsCache = ops || [];
  window._machinesCache = machines || [];

  renderOFOpsBuilder();
  onOFProductChange();
  openModal('m-of');
}

function checkClientPaymentAlert(clientId) {
  const alertDiv = document.getElementById('of-client-alert');
  if (!alertDiv) return;
  if (!clientId) { alertDiv.style.display = 'none'; alertDiv.innerHTML = ''; return; }
  const sel = document.getElementById('of-client');
  const opt = sel?.querySelector(`option[value="${clientId}"]`);
  if (!opt || !opt.dataset.alerte) { alertDiv.style.display = 'none'; alertDiv.innerHTML = ''; return; }
  const motif = opt.dataset.motif || '';
  alertDiv.style.display = 'block';
  alertDiv.innerHTML = `
    <div style="display:flex;align-items:flex-start;gap:.6rem;background:rgba(220,50,50,.10);border:1.5px solid var(--red);border-radius:6px;padding:.6rem .8rem">
      <span style="font-size:18px;line-height:1.2">&#9888;</span>
      <div>
        <div style="font-size:12px;font-weight:700;color:var(--red);font-family:'IBM Plex Mono',monospace;text-transform:uppercase;letter-spacing:.5px">Ce client doit payer en especes</div>
        ${motif ? `<div style="font-size:11px;color:var(--red);margin-top:3px;opacity:.85">${motif}</div>` : ''}
      </div>
    </div>`;
}

function onOFProductChange() {
  const sel = $('of-prod');
  if (!sel?.options[sel.selectedIndex]) return;
  const opt = sel.options[sel.selectedIndex];
  try { _ofBomData = JSON.parse(opt.dataset.bom || '[]'); }
  catch { _ofBomData = []; }

  // Variant configurator — only for configurable products
  if (opt.dataset.config === '1') loadOFVariantPicker(parseInt(opt.value));
  else { _ofVariantChars = []; const b = $('of-variant-box'); if (b) b.style.display = 'none'; }

  const alertDiv = document.getElementById('of-prod-price-alert');
  if (alertDiv) {
    const prix = parseFloat(sel.options[sel.selectedIndex].dataset.prix || 0);
    if (prix <= 0) {
      alertDiv.style.display = 'block';
      alertDiv.innerHTML = `
        <div style="display:flex;align-items:flex-start;gap:.6rem;background:rgba(234,179,8,.12);border:1.5px solid #ca8a04;border-radius:6px;padding:.6rem .8rem">
          <span style="font-size:18px;line-height:1.2">&#9888;</span>
          <div>
            <div style="font-size:12px;font-weight:700;color:#92400e;font-family:'IBM Plex Mono',monospace;text-transform:uppercase;letter-spacing:.5px">Prix produit non défini</div>
            <div style="font-size:11px;color:#92400e;margin-top:3px;opacity:.9">L'OF peut être créé mais la <strong>facture client</strong> ne pourra pas être générée tant que le prix n'est pas renseigné dans la fiche produit.</div>
          </div>
        </div>`;
    } else {
      alertDiv.style.display = 'none';
      alertDiv.innerHTML = '';
    }
  }

  onOFQtyChange();
}

// ── VARIANT (configure-to-order) PICKER ──────────────────
async function loadOFVariantPicker(pid) {
  const box = $('of-variant-box'), fields = $('of-variant-fields');
  if (!box || !fields) return;
  try { _ofVariantChars = (await api(`/api/variants/product/${pid}/config`))?.characteristics || []; }
  catch { _ofVariantChars = []; }
  if (!_ofVariantChars.length) { box.style.display = 'none'; fields.innerHTML = ''; return; }
  box.style.display = 'block';
  fields.innerHTML = _ofVariantChars.map(c => {
    const vals = c.values || [];
    const opts = vals.length
      ? (c.required ? '' : '<option value="">—</option>') +
        vals.map(v => `<option value="${v.value}">${escapeHtml(v.label || v.value)}${v.price_delta ? ` (${escapeHtml(v.price_delta > 0 ? '+' : '')}${(+v.price_delta).toFixed(3)})` : ''}</option>`).join('')
      : '<option value="">— aucune valeur (ajoutez-en) —</option>';
    return `<div class="fg" style="margin:0"><label style="font-size:10px">${escapeHtml(c.label || c.code)}${escapeHtml(c.required ? ' *' : '')}</label>
      <select class="of-var-sel" data-code="${escapeHtml(c.code)}" onchange="onOFVariantChange()"
        style="width:100%;background:var(--bg2);border:1px solid var(--border);border-radius:4px;padding:4px 6px;color:var(--text);font-size:11px">${opts}</select></div>`;
  }).join('');
  onOFVariantChange();
}

function onOFVariantChange() {
  let delta = 0; const parts = [];
  document.querySelectorAll('#of-variant-fields .of-var-sel').forEach(s => {
    if (!s.value) return;
    parts.push(`${s.dataset.code}=${s.value}`);
    const c = _ofVariantChars.find(x => x.code === s.dataset.code);
    const v = c?.values?.find(v => String(v.value) === String(s.value));
    if (v) delta += Number(v.price_delta) || 0;
  });
  const el = $('of-variant-summary');
  if (el) el.innerHTML = parts.length
    ? `Variante: <span style="font-family:'IBM Plex Mono',monospace;color:var(--text)">${parts.join(';')}</span> · Δ prix ${delta >= 0 ? '+' : ''}${delta.toFixed(3)}`
    : '';
}

function getOFSelections() {
  const sel = {};
  document.querySelectorAll('#of-variant-fields .of-var-sel').forEach(s => { if (s.value) sel[s.dataset.code] = s.value; });
  return sel;
}

function onOFQtyChange() {
  const qty = parseInt($('of-qte')?.value) || 1;
  if (!_ofBomData.length) {
    $('of-bom-preview').innerHTML = '<span style="color:var(--muted);font-size:11px">— Pas de BOM pour ce produit —</span>';
    $('bom-stock-warn').textContent = '';
    return;
  }
  let shortfalls = 0;
  $('of-bom-preview').innerHTML = _ofBomData.map((b, i) => {
    const needed = (b.quantite_par_unite || 0) * qty;
    const stock  = parseFloat(b.stock_actuel) || 0;
    const ok = stock >= needed;
    if (!ok) shortfalls++;
    return `<div style="display:flex;align-items:center;gap:.5rem;padding:3px 0;border-bottom:1px solid var(--border)">
      <span style="flex:1;font-size:11px">${escapeHtml(b.materiau_nom)}</span>
      <input type="number" value="${needed.toFixed(3)}" step="0.001" min="0.001"
        style="width:75px;background:var(--bg3);border:1px solid ${ok?'var(--border)':'var(--red)'};border-radius:4px;padding:2px 5px;color:var(--text);font-family:'IBM Plex Mono',monospace;font-size:10px"
        onchange="_ofBomData[${i}].quantite_override=parseFloat(this.value)">
      <span style="font-size:9px;color:var(--muted)">${escapeHtml(b.unite)}</span>
      <span style="font-size:9px;color:${ok?'var(--green)':'var(--red)'}">${ok?'✓':'⚠'} ${stock}</span>
    </div>`;
  }).join('');
  $('bom-stock-warn').textContent = shortfalls > 0 ? `⚠ ${shortfalls} DA(s) auto` : '✓ Stock OK';
}

// ── DYNAMIC OPERATIONS BUILDER ───────────────────────────
function renderOFOpsBuilder() {
  const ops    = window._opsCache || [];
  const mach   = window._machinesCache || [];
  const types  = window._opTypesCache || [];

  // Filter machines to only show operational ones
  const machOperationnelles = mach.filter(m => m.statut === 'OPERATIONNELLE');

  $('of-ops-list').innerHTML = _ofOpsData.length === 0
    ? '<div style="color:var(--muted);font-size:11px;padding:.5rem">— Cliquez + Ajouter pour créer une opération —</div>'
    : _ofOpsData.map((op, i) => `
      <div style="background:var(--bg3);border:1px solid var(--border);border-radius:6px;padding:.6rem;margin-bottom:.4rem">
        <div style="display:flex;align-items:center;gap:.5rem;margin-bottom:.5rem">
          <span style="font-family:'IBM Plex Mono',monospace;font-size:9px;color:var(--red);font-weight:600;min-width:16px">${i+1}</span>
          <select onchange="_ofOpsData[${i}].operation_nom=this.value"
            style="flex:1;background:var(--bg2);border:1px solid var(--border);border-radius:4px;padding:4px 8px;color:var(--text);font-size:11px">
            <option value="">— Sélectionner opération —</option>
            ${types.map(t => `<option value="${escapeHtml(t.nom)}" ${escapeHtml(op.operation_nom===t.nom?'selected':'')}>${escapeHtml(t.nom)}</option>`).join('')}
          </select>
          <select onchange="_ofOpsData[${i}].machine_id=this.value?parseInt(this.value):null"
            style="flex:1;background:var(--bg2);border:1px solid var(--border);border-radius:4px;padding:4px 8px;color:var(--text);font-size:11px">
            <option value="">— Machine —</option>
            ${machOperationnelles.map(m => `<option value="${m.id}" ${op.machine_id===m.id?'selected':''}>${escapeHtml(m.nom)}</option>`).join('')}
            ${machOperationnelles.length === 0 ? '<option disabled style="color:var(--muted)">⚠ Aucune machine opérationnelle</option>' : ''}
          </select>
          <button class="fbtn" style="color:var(--red)" onclick="_ofOpsData.splice(${i},1);renderOFOpsBuilder()">✕</button>
        </div>
        <div style="font-size:8px;color:var(--muted);font-family:'IBM Plex Mono',monospace;text-transform:uppercase;letter-spacing:1px;margin-bottom:4px">Opérateurs</div>
        <div style="display:flex;flex-wrap:wrap;gap:4px">
          ${ops.map(o => {
            const checked = (op.operateur_ids||[]).includes(o.id);
            return `<label style="display:flex;align-items:center;gap:3px;font-size:10px;cursor:pointer;padding:2px 7px;background:${checked?'rgba(212,43,43,0.12)':'var(--bg2)'};border:1px solid ${checked?'var(--red)':'var(--border)'};border-radius:4px;transition:all .1s">
              <input type="checkbox" ${checked?'checked':''} style="accent-color:var(--red)"
                onchange="toggleOpOnOp(${i},${o.id},this.checked)">
              ${o.prenom} ${o.nom}
              <span style="font-size:8px;color:var(--muted);margin-left:2px">(${escapeHtml(o.specialite||'')})</span>
            </label>`;
          }).join('')}
        </div>
      </div>`
    ).join('');
}

function addOFOperation() {
  _ofOpsData.push({ operation_nom: '', machine_id: null, operateur_ids: [] });
  renderOFOpsBuilder();
}

function toggleOpOnOp(opIdx, operateurId, checked) {
  if (!_ofOpsData[opIdx]) return;
  const ids = _ofOpsData[opIdx].operateur_ids;
  if (checked && !ids.includes(operateurId)) ids.push(operateurId);
  if (!checked) _ofOpsData[opIdx].operateur_ids = ids.filter(id => id !== operateurId);
}

async function loadChefAtelierUsers() {
  const users = await api('/api/auth/users');
  return (users || []).filter(u => u.actif !== false && u.role === 'CHEF_ATELIER');
}

async function createOF() {
  if (!$('of-prod').value || !$('of-date').value) {
    toast('Produit et date obligatoires', 'err'); return;
  }
  const qty = parseInt($('of-qte').value) || 1;
  const bom_overrides = _ofBomData.map(b => ({
    materiau_id: b.materiau_id,
    quantite_requise: b.quantite_override != null ? b.quantite_override : (b.quantite_par_unite * qty)
  }));
  const payload = {
    produit_id:      parseInt($('of-prod').value),
    quantite:        qty,
    priorite:        $('of-prio').value,
    client_id:       $('of-client').value ? parseInt($('of-client').value) : null,
    chef_projet_id:  $('of-chef').value   ? parseInt($('of-chef').value)   : null,
    plan_numero:     $('of-plan').value   || null,
    atelier:         $('of-atelier').value || 'Atelier A',
    date_echeance:   $('of-date').value,
    notes:           $('of-notes').value  || null,
    sous_traitant:   $('of-st-nom').value || null,
    sous_traitant_op: $('of-st-op').value || null,
    sous_traitant_cout: parseFloat($('of-st-cout').value) || 0,
    operations:      _ofOpsData.filter(o => o.operation_nom.trim()),
    bom_overrides:   bom_overrides.filter(b => b.quantite_requise > 0)
  };
  const _sel = getOFSelections();
  if (Object.keys(_sel).length) payload.selections = _sel;
  try {
    const res = await api('/api/of', 'POST', payload);
    let msg = `${res.numero} créé ✓`;
    if (res.bl_numero) msg += ` · BL: ${res.bl_numero}`;
    if (res.das_crees?.length) msg += ` · ${res.das_crees.length} DA(s) auto`;
    toast(msg);
    closeModal('m-of');
    loadOrders();
  } catch(e) { toast(e.message, 'err'); }
}

// ── OF EDIT ───────────────────────────────────────────────
async function openEditOF(ofId) {
  const of = await api(`/api/of/${ofId}`);
  if (!of) return;
  const [prods, ops, chefs, clients, machines, opTypes] = await Promise.all([
    api('/api/produits'), api('/api/operateurs'),
    loadChefAtelierUsers(),
    api('/api/clients'),  api('/api/machines'),
    api('/api/operation-types')
  ]);
  window._opTypesCache = opTypes || [];
  window._editingOfId = ofId;

  $('of-prod').innerHTML = (prods||[]).map(p =>
    `<option value="${p.id}" data-bom='${escapeHtml(JSON.stringify(p.bom||[]))}' data-prix="${parseFloat(p.prix_vente_ht||0)}" data-config="${p.is_configurable?1:0}"
     ${p.id===of.produit_id?'selected':''}>${escapeHtml(p.code)} — ${escapeHtml(p.nom)}</option>`).join('');
  $('of-client').innerHTML = '<option value="">— Aucun client —</option>' +
    (clients||[]).map(c => `<option value="${c.id}" ${c.id===of.client_id?'selected':''}>${escapeHtml(c.nom)}</option>`).join('');
  $('of-chef').innerHTML = '<option value="">— Non assigné —</option>' +
    (chefs?.length
      ? chefs.map(o => `<option value="${o.id}" ${o.id===of.chef_projet_id?'selected':''}>${escapeHtml(o.prenom)} ${escapeHtml(o.nom)}</option>`).join('')
      : '<option value="" disabled>— Aucun chef atelier actif —</option>'
    );
  $('of-prio').value        = of.priorite || 'NORMAL';
  $('of-atelier').value     = of.atelier || 'Atelier A';
  $('of-date').value        = of.date_echeance || '';
  $('of-plan').value        = of.plan_numero || '';
  $('of-notes').value       = of.notes || '';
  $('of-st-nom').value      = of.sous_traitant || '';
  $('of-st-op').value       = of.sous_traitant_op || '';
  $('of-st-cout').value     = of.sous_traitant_cout || 0;
  $('of-qte').value         = of.quantite || 1;

  window._opsCache     = ops || [];
  window._machinesCache = machines || [];
  _ofOpsData = (of.operations||[]).map(op => ({
    operation_nom:  op.operation_nom,
    machine_id:     op.machine_id || null,
    operateur_ids:  []
  }));
  renderOFOpsBuilder();
  _ofBomData = (of.bom||[]).map(b => ({...b, quantite_override: null}));
  onOFQtyChange();

  const btn = document.querySelector('#m-of .modal-f .btn:last-child');
  if (btn) { btn.textContent = '💾 Enregistrer modifications'; btn.onclick = saveEditOF; }
  const title = document.querySelector('#m-of .modal-title');
  if (title) title.textContent = `MODIFIER OF — ${of.numero}`;

  openModal('m-of');
}

async function saveEditOF() {
  const id = window._editingOfId;
  if (!id) return;
  const qty = parseInt($('of-qte').value) || 1;
  const bom_overrides = _ofBomData.map((b,i) => ({
    materiau_id: b.materiau_id,
    quantite_requise: b.quantite_override != null ? b.quantite_override : (b.quantite_par_unite * qty)
  }));
  const payload = {
    produit_id:     parseInt($('of-prod').value),
    quantite:       qty,
    priorite:       $('of-prio').value,
    client_id:      $('of-client').value ? parseInt($('of-client').value) : null,
    chef_projet_id: $('of-chef').value   ? parseInt($('of-chef').value)   : null,
    plan_numero:    $('of-plan').value   || null,
    atelier:        $('of-atelier').value || 'Atelier A',
    date_echeance:  $('of-date').value,
    notes:          $('of-notes').value  || null,
    sous_traitant:  $('of-st-nom').value || null,
    sous_traitant_op:   $('of-st-op').value   || null,
    sous_traitant_cout: parseFloat($('of-st-cout').value) || 0,
    operations:     _ofOpsData.filter(o => o.operation_nom.trim()),
    bom_overrides:  bom_overrides.filter(b => b.quantite_requise > 0)
  };
  try {
    await api(`/api/of/${id}/full`, 'PUT', payload);
    toast('OF modifié ✓');
    closeModal('m-of');
    window._editingOfId = null;
    const btn = document.querySelector('#m-of .modal-f .btn:last-child');
    if (btn) { btn.textContent = 'Créer OF + BL'; btn.onclick = createOF; }
    const title = document.querySelector('#m-of .modal-title');
    if (title) title.textContent = 'NOUVEL ORDRE DE FABRICATION';
    loadOrders();
  } catch(e) { toast(e.message, 'err'); }
}

// ── OF DUPLICATION ────────────────────────────────────────
async function duplicateOF(id) {
  try {
    const [of, clients, chefs] = await Promise.all([
      api(`/api/of/${id}`),
      api('/api/clients'),
      loadChefAtelierUsers()
    ]);
    if (!of) return;

    $('dup-src-id').value        = id;
    $('dup-src-num').textContent = of.numero;
    $('dup-qte').value   = of.quantite || 1;
    $('dup-prio').value  = of.priorite || 'NORMAL';
    $('dup-plan').value  = of.plan_numero || '';
    $('dup-notes').value = '';

    const d = new Date();
    d.setDate(d.getDate() + 30);
    $('dup-date').value = d.toISOString().split('T')[0];

    $('dup-client').innerHTML = '<option value="">— Aucun —</option>' +
      (clients||[]).map(c =>
        `<option value="${c.id}" ${c.id===of.client_id?'selected':''}>${escapeHtml(c.nom)}</option>`
      ).join('');

    $('dup-chef').innerHTML = '<option value="">— Non assigné —</option>' +
      (chefs||[]).map(o =>
        `<option value="${o.id}" ${o.id===of.chef_projet_id?'selected':''}>${escapeHtml(o.prenom)} ${escapeHtml(o.nom)}</option>`
      ).join('');

    const opCount  = (of.operations||[]).length;
    const bomCount = (of.bom||[]).length;
    $('dup-summary').innerHTML = `
      <div style="font-family:'IBM Plex Mono',monospace;font-size:9px;text-transform:uppercase;
        letter-spacing:1px;color:var(--muted);margin-bottom:.4rem">Sera copié :</div>
      <div style="display:flex;gap:1.5rem">
        <span>📋 Produit : <strong style="color:var(--text)">${escapeHtml(of.produit_nom)}</strong></span>
        <span>⚙️ ${opCount} opération${opCount>1?'s':''}</span>
        <span>📦 ${bomCount} matériau${bomCount>1?'x':''} BOM</span>
        ${of.sous_traitant?`<span>🔧 Sous-traitance : ${escapeHtml(of.sous_traitant)}</span>`:''}
      </div>`;

    openModal('m-of-dup');
  } catch(e) { toast(e.message, 'err'); }
}

async function confirmDuplicateOF() {
  const id   = $('dup-src-id').value;
  const qte  = parseInt($('dup-qte').value);
  const date = $('dup-date').value;

  if (!qte || qte < 1) { toast('Quantité invalide', 'err'); return; }
  if (!date) { toast('Date échéance obligatoire', 'err'); return; }

  try {
    const res = await api(`/api/of/${id}/duplicate`, 'POST', {
      quantite:      qte,
      priorite:      $('dup-prio').value,
      date_echeance: date,
      client_id:     $('dup-client').value ? parseInt($('dup-client').value) : null,
      chef_projet_id:$('dup-chef').value   ? parseInt($('dup-chef').value)   : null,
      plan_numero:   $('dup-plan').value   || null,
      notes:         $('dup-notes').value  || null,
    });
    toast(`✓ ${res.numero} créé`);
    closeModal('m-of-dup');
    loadOrders();
  } catch(e) { toast(e.message, 'err'); }
}

// ── OF DETAIL MODAL ──────────────────────────────────────

let _ofdOfId = null;
let _ofdOpsEdits = {};
let _ofdBomEdits = {};
let _ofdOf = null;

async function openOFDetail(ofId) {
  _ofdOfId = ofId;
  _ofdOpsEdits = {};
  _ofdBomEdits = {};

  try {
    const of = await api(`/api/of/${ofId}`);
    _ofdOf = of;
    if (!of) return;

    $('ofd-numero').textContent = of.numero;
    $('ofd-subtitle').textContent =
      `${of.produit_nom} · ${of.quantite} pcs · ${of.atelier||''}`;

    // 6-cell info band: 2 rows × 3 cols
    const prioClr = { URGENT:'var(--red)', HIGH:'#f59e0b', NORMAL:'var(--muted)', LOW:'var(--muted)' };
    const sBadgeHtml = s => {
      const mp = { DRAFT:'b-draft',APPROVED:'b-approved',IN_PROGRESS:'b-inprogress',COMPLETED:'b-completed',CANCELLED:'b-cancelled' };
      return `<span class="badge ${mp[s]||'b-draft'}" style="font-size:9px">${s}</span>`;
    };
    const blBadge = of.bl_statut
      ? `<span class="badge b-draft" style="font-size:9px">${of.bl_statut}</span>`
      : '<span style="color:var(--muted)">—</span>';
    const cells = [
      ['CLIENT',       escapeHtml(of.client_nom || '—')],
      ['CHEF ATELIER', escapeHtml(of.chef_projet_nom || '—')],
      ['STATUT',       sBadgeHtml(of.statut)],
      ['PRIORITÉ',     `<span style="color:${prioClr[of.priorite]||'var(--muted)'};font-weight:700">${of.priorite||'—'}</span>`],
      ['ÉCHÉANCE',     escapeHtml(of.date_echeance || '—')],
      ['BON LIVRAISON',blBadge],
    ];
    $('ofd-info').innerHTML = cells.map(([lbl, val]) => `
      <div class="ofd-info-cell">
        <div class="ofd-info-label">${lbl}</div>
        <div class="ofd-info-value">${val}</div>
      </div>`).join('');

    // Progress bar
    const ops = of.operations || [];
    const nDone = ops.filter(o => o.statut === 'COMPLETED').length;
    const nProg = ops.filter(o => o.statut === 'IN_PROGRESS').length;
    const nTot  = ops.length;
    if (nTot > 0) {
      const pctDone = Math.round(nDone / nTot * 100);
      const pctProg = Math.round(nProg / nTot * 100);
      $('ofd-progress').innerHTML = `
        <div style="display:flex;align-items:center;gap:.75rem">
          <div style="flex:1;height:8px;background:var(--bg3);border-radius:4px;overflow:hidden;display:flex">
            <div style="width:${pctDone}%;background:var(--green);transition:width .3s"></div>
            <div style="width:${pctProg}%;background:#f59e0b;transition:width .3s"></div>
          </div>
          <span style="font-family:'IBM Plex Mono',monospace;font-size:10px;color:var(--muted);white-space:nowrap">
            ${nDone}/${nTot} terminées · ${pctDone}%
          </span>
        </div>`;
    } else {
      $('ofd-progress').innerHTML = `<span style="font-size:10px;color:var(--muted);font-family:'IBM Plex Mono',monospace">Aucune opération définie</span>`;
    }

    // Notes + Sous-traitant band
    const extraParts = [];
    if (of.plan_numero) extraParts.push(`<span style="font-size:10px;color:var(--muted);font-family:'IBM Plex Mono',monospace">📐 Plan : <strong style="color:var(--text)">${escapeHtml(of.plan_numero)}</strong></span>`);
    if (of.sous_traitant) extraParts.push(`<span style="font-size:10px;color:var(--muted);font-family:'IBM Plex Mono',monospace">🏭 Sous-traitant : <strong style="color:var(--accent)">${escapeHtml(of.sous_traitant)}</strong>${of.sous_traitant_op?' · '+escapeHtml(of.sous_traitant_op):''}</span>`);
    if (of.notes) extraParts.push(`<span style="font-size:10px;color:var(--muted)">📝 ${escapeHtml(of.notes)}</span>`);
    const extraEl = $('ofd-extra');
    if (extraParts.length) {
      extraEl.style.display = '';
      extraEl.innerHTML = `<div style="padding:.5rem 1rem;display:flex;gap:1.5rem;flex-wrap:wrap;background:var(--bg2)">${extraParts.join('')}</div>`;
    } else {
      extraEl.style.display = 'none';
    }

    // Cancel reason
    if (of.statut === 'CANCELLED' && of.cancel_reason) {
      $('ofd-subtitle').textContent += ` · ✕ ${of.cancel_reason}`;
      $('ofd-subtitle').style.color = 'var(--red)';
    } else {
      $('ofd-subtitle').style.color = '';
    }

    // Prev/next nav state
    _ofdUpdateNav();

    ofdTab('ops');
    openModal('m-of-detail');
  } catch(e) { toast(e.message, 'err'); }
}

function _ofdUpdateNav() {
  const list = (typeof allOFs !== 'undefined' ? allOFs : []);
  const idx  = list.findIndex(o => o.id === _ofdOfId);
  const prev = $('ofd-prev');
  const next = $('ofd-next');
  if (prev) prev.style.opacity = idx > 0 ? '1' : '0.3';
  if (next) next.style.opacity = idx < list.length - 1 ? '1' : '0.3';
}

function ofdNavigate(dir) {
  const list = (typeof allOFs !== 'undefined' ? allOFs : []);
  const idx  = list.findIndex(o => o.id === _ofdOfId);
  const next = list[idx + dir];
  if (next) openOFDetail(next.id);
}

function closeOFDetail() {
  closeModal('m-of-detail');
  _ofdOfId = null; _ofdOf = null;
  _ofdOpsEdits = {}; _ofdBomEdits = {};
}

function ofdTab(tab) {
  ['ops','bom','cost','docs'].forEach(t => {
    $(`ofd-tab-${t}`)?.classList.toggle('active', t === tab);
    const pane = $(`ofd-pane-${t}`);
    if (pane) pane.style.display = t === tab ? '' : 'none';
  });
  const saveBtn = $('ofd-save-btn');
  if (saveBtn) {
    saveBtn.style.display = (tab === 'cost' || tab === 'docs') ? 'none' : '';
    saveBtn.textContent = tab === 'bom' ? '💾 Enregistrer matériaux' : '💾 Enregistrer opérations';
    saveBtn.onclick = tab === 'bom' ? saveBOMChanges : saveOFDetailOps;
  }
  if (tab === 'ops')  renderOFDetailOps();
  if (tab === 'bom')  renderOFDetailBOM();
  if (tab === 'cost') renderOFDetailCost();
  if (tab === 'docs') renderOFDetailDocs();
}

function renderOFDetailOps() {
  const ops = _ofdOf?.operations || [];
  const stCls = { COMPLETED:'b-completed', IN_PROGRESS:'b-inprogress', PENDING:'b-draft' };
  const stLbl = { COMPLETED:'Terminé', IN_PROGRESS:'En cours', PENDING:'En attente' };

  // Swimlane progress strip
  const swimEl = $('ofd-ops-swimlane');
  if (swimEl) {
    if (ops.length === 0) {
      swimEl.innerHTML = '';
    } else {
      const stColor = { COMPLETED:'var(--green)', IN_PROGRESS:'#f59e0b', PENDING:'var(--border)' };
      swimEl.innerHTML = `
        <div style="display:flex;gap:3px;align-items:center">
          ${ops.map((op, i) => {
            const clr = stColor[op.statut] || 'var(--border)';
            const lbl = stLbl[op.statut] || op.statut;
            return `<div title="${escapeHtml(op.operation_nom)} · ${lbl}" style="flex:1;height:6px;background:${clr};border-radius:2px;min-width:8px;cursor:default"></div>`;
          }).join('')}
          <span style="margin-left:.5rem;font-family:'IBM Plex Mono',monospace;font-size:9px;color:var(--muted);white-space:nowrap">
            ${ops.filter(o=>o.statut==='COMPLETED').length}/${ops.length}
          </span>
        </div>
        <div style="display:flex;gap:1rem;margin-top:.35rem">
          <span style="font-size:9px;color:var(--muted);display:flex;align-items:center;gap:3px"><span style="display:inline-block;width:8px;height:8px;border-radius:2px;background:var(--green)"></span>Terminé</span>
          <span style="font-size:9px;color:var(--muted);display:flex;align-items:center;gap:3px"><span style="display:inline-block;width:8px;height:8px;border-radius:2px;background:#f59e0b"></span>En cours</span>
          <span style="font-size:9px;color:var(--muted);display:flex;align-items:center;gap:3px"><span style="display:inline-block;width:8px;height:8px;border-radius:2px;background:var(--border)"></span>En attente</span>
        </div>`;
    }
  }

  const ofQty = parseFloat(_ofdOf?.quantite || 1);

  const ST_COLOR = { COMPLETED:'var(--green)', IN_PROGRESS:'#f59e0b', PENDING:'var(--muted)' };

  $('ofd-ops-tb').innerHTML = ops.length === 0
    ? `<tr><td colspan="5" style="text-align:center;color:var(--muted);padding:2rem;font-size:11px">— Aucune opération —</td></tr>`
    : ops.map((op, idx) => {
      const edit     = _ofdOpsEdits[op.id] || {};
      const statut   = edit.statut        ?? op.statut        ?? 'PENDING';
      const dur      = edit.duree_reelle  ?? (op.duree_reelle || '');
      const mode     = edit.mode_calcul_mo  ?? (op.mode_calcul_mo  || 'AUTO');
      const ratePcs  = edit.montant_mo_pcs   ?? (op.montant_mo_pcs  != null ? op.montant_mo_pcs  : '');
      const rateHr   = edit.montant_mo_heure ?? (op.montant_mo_heure != null ? op.montant_mo_heure : '');
      const rowBg    = idx % 2 === 0 ? 'background:var(--bg3)' : '';
      const chips    = (op.operateurs_noms||'').split(',').map(n => n.trim()).filter(Boolean)
        .map(n => `<span style="display:inline-block;background:var(--bg3);border:1px solid var(--border);border-radius:3px;padding:1px 5px;font-size:9px;white-space:nowrap">${escapeHtml(n)}</span>`)
        .join(' ') || '<span style="color:var(--muted)">—</span>';

      // Status dropdown
      const stColor  = ST_COLOR[statut] || 'var(--muted)';
      const statOpts = ['PENDING','IN_PROGRESS','COMPLETED'].map(s =>
        `<option value="${s}" ${statut===s?'selected':''}>${stLbl[s]||s}</option>`
      ).join('');

      // Cost preview
      const durH   = (parseFloat(dur) || 0) / 60;
      const estPcs = ratePcs !== '' ? (parseFloat(ratePcs) * ofQty).toFixed(3) : null;
      const estHr  = rateHr  !== '' ? (parseFloat(rateHr)  * durH ).toFixed(3) : null;
      let preview  = '';
      if (mode === 'MANUEL_PCS' && estPcs !== null)
        preview = `<div style="font-family:'IBM Plex Mono',monospace;font-size:9px;color:var(--green)">= ${estPcs} DT <span style="color:var(--muted)">(${ratePcs}×${ofQty} pcs)</span></div>`;
      else if (mode === 'MANUEL_HEURE' && estHr !== null)
        preview = `<div style="font-family:'IBM Plex Mono',monospace;font-size:9px;color:var(--green)">= ${estHr} DT <span style="color:var(--muted)">(${rateHr}×${durH.toFixed(2)}h)</span></div>`;
      else if (mode === 'AUTO')
        preview = `<div style="font-size:8px;color:var(--muted)">taux opérateur</div>`;

      const pcsChecked = mode === 'MANUEL_PCS'   ? 'checked' : '';
      const hrChecked  = mode === 'MANUEL_HEURE' ? 'checked' : '';

      // Duration field shown inline when Par heure is active
      const durField = `<div id="ofd-dur-wrap-${op.id}" style="display:${mode==='MANUEL_HEURE'?'flex':'none'};align-items:center;gap:4px;margin-top:2px">
        <span style="font-size:9px;color:var(--muted)">Durée</span>
        <input type="number" min="0" value="${dur}" id="ofd-dur-${op.id}" placeholder="min"
          style="width:58px;background:var(--bg2);border:1px solid var(--border);border-radius:4px;padding:2px 5px;color:var(--text);font-family:'IBM Plex Mono',monospace;font-size:10px;text-align:right"
          oninput="_ofdOpsEdits[${op.id}]=_ofdOpsEdits[${op.id}]||{}; _ofdOpsEdits[${op.id}].duree_reelle=parseInt(this.value)||0; _ofdOpRefreshPreview(${op.id})">
        <span style="font-size:9px;color:var(--muted)">min</span>
      </div>`;

      return `<tr style="${rowBg}">
        <td style="padding:7px 8px;font-weight:600;color:var(--text)">${escapeHtml(op.operation_nom)}</td>
        <td style="padding:5px 8px"><div style="display:flex;gap:3px;flex-wrap:wrap">${chips}</div></td>
        <td style="padding:7px 8px;font-size:10px;color:var(--muted)">${escapeHtml(op.machine_nom||'—')}</td>
        <td style="padding:4px 8px;text-align:center">
          <select
            style="background:var(--bg2);border:1px solid ${stColor};border-radius:6px;padding:3px 6px;
                   color:${stColor};font-family:'IBM Plex Mono',monospace;font-size:10px;font-weight:600;
                   cursor:pointer;outline:none"
            onchange="_ofdOpsEdits[${op.id}]=_ofdOpsEdits[${op.id}]||{}; _ofdOpsEdits[${op.id}].statut=this.value; this.style.color=({COMPLETED:'var(--green)',IN_PROGRESS:'#f59e0b',PENDING:'var(--muted)'})[this.value]||'var(--muted)'; this.style.borderColor=this.style.color; _ofdOpRefreshSwimlane()">
            ${statOpts}
          </select>
        </td>
        <td style="padding:4px 8px" id="ofd-mo-cell-${op.id}">
          <div style="display:flex;flex-direction:column;gap:3px;min-width:190px">
            <label style="display:flex;align-items:center;gap:5px;cursor:pointer;font-size:10px;color:var(--muted)">
              <input type="radio" name="mo-mode-${op.id}" value="MANUEL_PCS" ${pcsChecked}
                onchange="_ofdOpSetMode(${op.id},'MANUEL_PCS')">
              Par pcs
              <input type="number" min="0" step="0.001" value="${ratePcs}" id="ofd-mo-pcs-${op.id}"
                placeholder="DT/pcs"
                style="width:72px;background:var(--bg2);border:1px solid var(--border);border-radius:4px;padding:2px 5px;color:var(--text);font-family:'IBM Plex Mono',monospace;font-size:10px;text-align:right;${mode!=='MANUEL_PCS'?'opacity:.4;pointer-events:none':''}"
                oninput="_ofdOpsEdits[${op.id}]=_ofdOpsEdits[${op.id}]||{}; _ofdOpsEdits[${op.id}].montant_mo_pcs=parseFloat(this.value)||0; _ofdOpRefreshPreview(${op.id})">
            </label>
            <label style="display:flex;align-items:center;gap:5px;cursor:pointer;font-size:10px;color:var(--muted)">
              <input type="radio" name="mo-mode-${op.id}" value="MANUEL_HEURE" ${hrChecked}
                onchange="_ofdOpSetMode(${op.id},'MANUEL_HEURE')">
              Par heure
              <input type="number" min="0" step="0.001" value="${rateHr}" id="ofd-mo-hr-${op.id}"
                placeholder="DT/h"
                style="width:72px;background:var(--bg2);border:1px solid var(--border);border-radius:4px;padding:2px 5px;color:var(--text);font-family:'IBM Plex Mono',monospace;font-size:10px;text-align:right;${mode!=='MANUEL_HEURE'?'opacity:.4;pointer-events:none':''}"
                oninput="_ofdOpsEdits[${op.id}]=_ofdOpsEdits[${op.id}]||{}; _ofdOpsEdits[${op.id}].montant_mo_heure=parseFloat(this.value)||0; _ofdOpRefreshPreview(${op.id})">
            </label>
            ${durField}
            <div id="ofd-mo-preview-${op.id}">${preview}</div>
          </div>
        </td>
      </tr>`;
    }).join('');
}

function _ofdOpSetMode(opId, mode) {
  _ofdOpsEdits[opId] = _ofdOpsEdits[opId] || {};
  _ofdOpsEdits[opId].mode_calcul_mo = mode;
  const pcsInput = document.getElementById(`ofd-mo-pcs-${opId}`);
  const hrInput  = document.getElementById(`ofd-mo-hr-${opId}`);
  const durWrap  = document.getElementById(`ofd-dur-wrap-${opId}`);
  if (pcsInput) { const on = mode==='MANUEL_PCS';   pcsInput.style.opacity=on?'1':'.4'; pcsInput.style.pointerEvents=on?'':'none'; }
  if (hrInput)  { const on = mode==='MANUEL_HEURE'; hrInput.style.opacity=on?'1':'.4';  hrInput.style.pointerEvents=on?'':'none'; }
  if (durWrap)  durWrap.style.display = mode==='MANUEL_HEURE' ? 'flex' : 'none';
  _ofdOpRefreshPreview(opId);
}

function _ofdOpRefreshSwimlane() {
  const ops   = _ofdOf?.operations || [];
  const stLbl = { COMPLETED:'Terminé', IN_PROGRESS:'En cours', PENDING:'En attente' };
  const stCol = { COMPLETED:'var(--green)', IN_PROGRESS:'#f59e0b', PENDING:'var(--border)' };
  const swimEl = document.getElementById('ofd-ops-swimlane');
  if (!swimEl || !ops.length) return;
  // merge saved edits into display statuses
  const effective = ops.map(op => (_ofdOpsEdits[op.id]?.statut) ?? op.statut ?? 'PENDING');
  const done = effective.filter(s=>s==='COMPLETED').length;
  swimEl.querySelector('div').innerHTML =
    effective.map((s,i) =>
      `<div title="${escapeHtml(ops[i].operation_nom)} · ${stLbl[s]||s}"
        style="flex:1;height:6px;background:${stCol[s]||'var(--border)'};border-radius:2px;min-width:8px"></div>`
    ).join('') +
    `<span style="margin-left:.5rem;font-family:'IBM Plex Mono',monospace;font-size:9px;color:var(--muted);white-space:nowrap">${done}/${ops.length}</span>`;
}

function _ofdOpRefreshPreview(opId) {
  const el = document.getElementById(`ofd-mo-preview-${opId}`);
  if (!el) return;
  const edit  = _ofdOpsEdits[opId] || {};
  const op    = (_ofdOf?.operations || []).find(o => o.id === opId) || {};
  const mode  = edit.mode_calcul_mo  ?? (op.mode_calcul_mo  || 'AUTO');
  const ratePcs = edit.montant_mo_pcs   ?? op.montant_mo_pcs;
  const rateHr  = edit.montant_mo_heure ?? op.montant_mo_heure;
  const durMin  = edit.duree_reelle     ?? (op.duree_reelle || 0);
  const ofQty   = parseFloat(_ofdOf?.quantite || 1);
  let html = '';
  if (mode === 'MANUEL_PCS' && ratePcs != null && ratePcs !== '') {
    const cost = (parseFloat(ratePcs) * ofQty).toFixed(3);
    html = `<div style="font-family:'IBM Plex Mono',monospace;font-size:9px;color:var(--green)">= ${cost} DT <span style="color:var(--muted)">(${ratePcs} × ${ofQty} pcs)</span></div>`;
  } else if (mode === 'MANUEL_HEURE' && rateHr != null && rateHr !== '') {
    const durH = (parseFloat(durMin) || 0) / 60;
    const cost = (parseFloat(rateHr) * durH).toFixed(3);
    html = `<div style="font-family:'IBM Plex Mono',monospace;font-size:9px;color:var(--green)">= ${cost} DT <span style="color:var(--muted)">(${rateHr} × ${durH.toFixed(2)}h)</span></div>`;
  } else if (mode === 'AUTO') {
    html = `<div style="font-size:8px;color:var(--muted)">taux opérateur</div>`;
  }
  el.innerHTML = html;
}

function renderOFDetailBOM() {
  const bom = _ofdOf?.bom || [];
  $('ofd-bom-tb').innerHTML = bom.length === 0
    ? `<tr><td colspan="7" style="text-align:center;color:var(--muted);padding:2rem;font-size:11px">— Aucun matériau —</td></tr>`
    : bom.map((b, idx) => {
      const qte   = _ofdBomEdits[b.materiau_id] ?? b.quantite_requise;
      const prix  = parseFloat(b.prix_unitaire || 0);
      const total = (parseFloat(qte) * prix).toFixed(3);
      const rowBg = idx % 2 === 0 ? 'background:var(--bg3)' : '';
      return `<tr style="${rowBg}">
        <td style="padding:7px 8px;font-weight:600">${escapeHtml(b.materiau_nom)}</td>
        <td style="padding:7px 8px;font-family:'IBM Plex Mono',monospace;font-size:10px;color:var(--muted)">${escapeHtml(b.materiau_code||'—')}</td>
        <td style="padding:7px 8px;text-align:center;font-family:'IBM Plex Mono',monospace;font-weight:600;color:var(--accent)">${b.quantite_requise}</td>
        <td style="padding:7px 8px;text-align:center;color:var(--muted)">${escapeHtml(b.unite)}</td>
        <td style="padding:7px 8px;text-align:center;font-family:'IBM Plex Mono',monospace;font-size:10px">${prix.toFixed(3)} DT</td>
        <td style="padding:7px 8px;text-align:center;font-family:'IBM Plex Mono',monospace;font-size:10px;color:var(--green)">${total} DT</td>
        <td style="padding:4px 8px;text-align:center">
          <input type="number" min="0.001" step="0.001" value="${qte}"
            style="width:80px;background:var(--bg2);border:1px solid var(--border);border-radius:4px;padding:3px 6px;color:var(--text);font-family:'IBM Plex Mono',monospace;font-size:11px;text-align:center"
            oninput="_ofdBomEdits[${b.materiau_id}]=parseFloat(this.value)||${b.quantite_requise}; updateBOMRowTotal(this, ${prix})">
        </td>
      </tr>`;
    }).join('');
}

function updateBOMRowTotal(input, prix) {
  const row = input.closest('tr');
  if (!row) return;
  const cells = row.querySelectorAll('td');
  const total = (parseFloat(input.value||0) * prix).toFixed(3);
  cells[5].textContent = total + ' DT';
}

function renderOFDetailCost() {
  const of = _ofdOf;
  if (!of) return;
  const matCost = parseFloat(of.cout_matieres || 0);
  const moCost  = parseFloat(of.cout_main_oeuvre || 0);
  const stCost  = parseFloat(of.cout_sous_traitance || 0);
  const total   = parseFloat(of.cout_revient || 0);
  const pv      = parseFloat(of.produit_prix_snapshot || 0) * parseInt(of.quantite || 1);
  const marge   = pv > 0 ? (pv - total) : null;
  const margeOk = marge !== null && marge >= 0;

  const row = (lbl, val, highlight=false, valColor='') =>
    `<div style="display:flex;justify-content:space-between;align-items:center;
      padding:.55rem 1rem;border-bottom:1px solid var(--border);
      ${highlight?'background:var(--bg3);':''}">
      <span style="font-size:11px;${highlight?'font-weight:700;color:var(--text)':'color:var(--muted)'}">${lbl}</span>
      <span style="font-family:'IBM Plex Mono',monospace;font-weight:700;
        color:${valColor||( highlight?'var(--red)':'var(--text)')};font-size:${highlight?'13':'12'}px">${val}</span>
    </div>`;

  // Stacked bar
  let barHtml = '';
  if (total > 0) {
    const moP  = Math.round(moCost  / total * 100);
    const matP = Math.round(matCost / total * 100);
    const stP  = Math.round(stCost  / total * 100);
    barHtml = `
      <div style="margin-bottom:1.25rem">
        <div style="height:14px;border-radius:6px;overflow:hidden;display:flex;gap:1px;background:var(--bg3)">
          ${moP  > 0 ? `<div title="Main d'œuvre ${moP}%"  style="width:${moP}%;background:var(--accent);min-width:3px"></div>` : ''}
          ${matP > 0 ? `<div title="Matières ${matP}%"      style="width:${matP}%;background:var(--green);min-width:3px"></div>` : ''}
          ${stP  > 0 ? `<div title="Sous-traitance ${stP}%" style="width:${stP}%;background:#f59e0b;min-width:3px"></div>` : ''}
        </div>
        <div style="display:flex;gap:1.25rem;margin-top:.4rem;flex-wrap:wrap">
          <span style="font-size:9px;color:var(--muted);display:flex;align-items:center;gap:4px"><span style="display:inline-block;width:8px;height:8px;border-radius:2px;background:var(--accent)"></span>Main d'œuvre ${moP}%</span>
          <span style="font-size:9px;color:var(--muted);display:flex;align-items:center;gap:4px"><span style="display:inline-block;width:8px;height:8px;border-radius:2px;background:var(--green)"></span>Matières ${matP}%</span>
          ${stP > 0 ? `<span style="font-size:9px;color:var(--muted);display:flex;align-items:center;gap:4px"><span style="display:inline-block;width:8px;height:8px;border-radius:2px;background:#f59e0b"></span>Sous-traitance ${stP}%</span>` : ''}
        </div>
      </div>`;
  }

  // Sous-traitant detail block
  let stBlock = '';
  if (of.sous_traitant) {
    stBlock = `
      <div style="margin-top:.75rem;padding:.6rem .85rem;background:rgba(245,158,11,.08);border:1px solid rgba(245,158,11,.25);border-radius:6px;font-size:11px">
        <div style="font-size:9px;color:#f59e0b;font-family:'IBM Plex Mono',monospace;text-transform:uppercase;letter-spacing:1px;margin-bottom:.3rem">Sous-traitance</div>
        <div style="display:flex;gap:1.5rem;flex-wrap:wrap">
          <span style="color:var(--muted)">Fournisseur : <strong style="color:var(--text)">${escapeHtml(of.sous_traitant)}</strong></span>
          ${of.sous_traitant_op ? `<span style="color:var(--muted)">Opération : <strong style="color:var(--text)">${escapeHtml(of.sous_traitant_op)}</strong></span>` : ''}
          <span style="color:var(--muted)">Coût : <strong style="color:#f59e0b;font-family:'IBM Plex Mono',monospace">${stCost.toFixed(3)} DT</strong></span>
        </div>
      </div>`;
  }

  $('ofd-cost-content').innerHTML = `
    <div style="max-width:480px;margin:0 auto">
      ${barHtml}
      ${row('Main d\'œuvre',   moCost.toFixed(3) + ' DT')}
      ${row('Matières',        matCost.toFixed(3)+ ' DT')}
      ${stCost > 0 ? row('Sous-traitance', stCost.toFixed(3) + ' DT') : ''}
      ${row('COÛT DE REVIENT', total.toFixed(3)  + ' DT', true)}
      ${pv > 0 ? row('Prix Vente HT', pv.toFixed(3) + ' DT') : ''}
      ${marge !== null ? row('MARGE BRUTE', (margeOk?'+':'') + marge.toFixed(3) + ' DT', true, margeOk?'var(--green)':'var(--red)') : ''}
      ${stBlock}
    </div>`;
}

async function saveOFDetailOps() {
  if (!_ofdOfId || !Object.keys(_ofdOpsEdits).length) {
    toast('Aucune modification à enregistrer', 'err'); return;
  }
  try {
    const saves = Object.entries(_ofdOpsEdits).map(([opId, edits]) =>
      api(`/api/of/${_ofdOfId}/operations/${opId}`, 'PUT', edits)
    );
    await Promise.all(saves);
    toast(`${saves.length} opération(s) enregistrée(s) ✓`);
    _ofdOf = await api(`/api/of/${_ofdOfId}`);
    _ofdOpsEdits = {};
    renderOFDetailOps();
    loadOrders();
  } catch(e) { toast(e.message, 'err'); }
}

async function saveBOMChanges() {
  if (!_ofdOfId || !Object.keys(_ofdBomEdits).length) {
    toast('Aucune modification à enregistrer', 'err'); return;
  }
  try {
    const bom = (_ofdOf?.bom || []).map(b => ({
      materiau_id:      b.materiau_id,
      quantite_requise: _ofdBomEdits[b.materiau_id] ?? b.quantite_requise
    }));
    await api(`/api/of/${_ofdOfId}/bom`, 'PUT', bom);
    toast('BOM enregistré ✓');
    _ofdOf = await api(`/api/of/${_ofdOfId}`);
    _ofdBomEdits = {};
    renderOFDetailBOM();
  } catch(e) { toast(e.message, 'err'); }
}

// ── QUICK TIME EDIT ───────────────────────────────────────
let _qtOfId = null;

async function openQuickTime(ofId, ofNumero) {
  _qtOfId = ofId;
  try {
    const of = await api(`/api/of/${ofId}`);
    if (!of?.operations?.length) { toast('Aucune opération sur cet OF', 'err'); return; }

    $('qt-numero').textContent = ofNumero;

    $('qt-ops-list').innerHTML = of.operations.map((op, idx) => {
      const dur = op.duree_reelle || 0;
      const h   = Math.floor(dur / 60);
      const m   = dur % 60;
      const stCls = { COMPLETED:'b-completed', IN_PROGRESS:'b-inprogress', PENDING:'b-draft' }[op.statut] || 'b-draft';
      const stLbl = { COMPLETED:'✓', IN_PROGRESS:'⏳', PENDING:'—' }[op.statut] || '—';
      return `
        <div style="display:flex;align-items:center;gap:.75rem;padding:.5rem 0;
          border-bottom:1px solid var(--border)">
          <span style="font-size:9px;color:var(--muted);font-family:'IBM Plex Mono',monospace;min-width:16px">${idx+1}</span>
          <span style="flex:1;font-size:12px;font-weight:600">${escapeHtml(op.operation_nom)}</span>
          <span style="font-size:10px;color:var(--muted);min-width:80px">${escapeHtml(op.operateurs_noms||'—')}</span>
          <span class="badge ${stCls}" style="font-size:8px;min-width:20px;text-align:center">${stLbl}</span>
          <div style="display:flex;align-items:center;gap:4px">
            <div style="display:flex;flex-direction:column;align-items:center">
              <span style="font-size:8px;color:var(--muted);margin-bottom:1px">H</span>
              <input type="number" min="0" max="999" value="${h}" id="qt-h-${op.id}"
                style="width:52px;background:var(--bg2);border:1px solid var(--border);border-radius:4px;
                  padding:4px 6px;color:var(--text);font-family:'IBM Plex Mono',monospace;font-size:12px;text-align:center"
                oninput="updateQTTotal(${op.id})">
            </div>
            <span style="color:var(--muted);font-size:14px;margin-top:10px">:</span>
            <div style="display:flex;flex-direction:column;align-items:center">
              <span style="font-size:8px;color:var(--muted);margin-bottom:1px">MIN</span>
              <input type="number" min="0" max="59" value="${m}" id="qt-m-${op.id}"
                style="width:52px;background:var(--bg2);border:1px solid var(--border);border-radius:4px;
                  padding:4px 6px;color:var(--text);font-family:'IBM Plex Mono',monospace;font-size:12px;text-align:center"
                oninput="updateQTTotal(${op.id})">
            </div>
            <div style="display:flex;flex-direction:column;align-items:center">
              <span style="font-size:8px;color:var(--muted);margin-bottom:1px">TOTAL</span>
              <span id="qt-total-${op.id}"
                style="width:60px;font-family:'IBM Plex Mono',monospace;font-size:11px;
                  color:var(--accent);text-align:center;padding:4px 0">
                ${dur ? (h > 0 ? `${h}h${m.toString().padStart(2,'0')}` : `${m}min`) : '—'}
              </span>
            </div>
          </div>
        </div>`;
    }).join('');

    window._qtOps = of.operations.map(o => o.id);
    openModal('m-quick-time');
  } catch(e) { toast(e.message, 'err'); }
}

function updateQTTotal(opId) {
  const h = parseInt($(`qt-h-${opId}`)?.value || 0);
  const m = parseInt($(`qt-m-${opId}`)?.value || 0);
  const total = h * 60 + m;
  const el = $(`qt-total-${opId}`);
  if (el) el.textContent = total > 0
    ? (h > 0 ? `${h}h${m.toString().padStart(2,'0')}` : `${m}min`)
    : '—';
}

async function saveQuickTime() {
  if (!_qtOfId || !window._qtOps?.length) return;
  const saves = window._qtOps.map(opId => {
    const h = parseInt($(`qt-h-${opId}`)?.value || 0);
    const m = parseInt($(`qt-m-${opId}`)?.value || 0);
    const total = h * 60 + m;
    return api(`/api/of/${_qtOfId}/operations/${opId}`, 'PUT', { duree_reelle: total });
  });
  try {
    await Promise.all(saves);
    toast(`Temps enregistrés ✓`);
    closeModal('m-quick-time');
    loadOrders();
    if (_ofdOfId === _qtOfId) {
      _ofdOf = await api(`/api/of/${_qtOfId}`);
      renderOFDetailOps();
    }
  } catch(e) { toast(e.message, 'err'); }
}

// ── PER-OF PRICE DIALOG ───────────────────────────────────
function openSetOFPrix(ofId, produitNom, prixSuggere) {
  window._setOFPrixId = ofId;
  document.getElementById('sop-produit-nom').textContent = produitNom || '—';
  const input = document.getElementById('sop-prix');
  input.value = prixSuggere > 0 ? prixSuggere.toFixed(3) : '';
  input.placeholder = prixSuggere > 0 ? `Prix actuel produit: ${prixSuggere.toFixed(3)} TND` : 'Ex: 120.000';
  openModal('m-set-of-prix');
  setTimeout(() => input.focus(), 100);
}

async function confirmSetOFPrix() {
  const ofId = window._setOFPrixId;
  const prix = parseFloat(document.getElementById('sop-prix').value);
  if (!ofId || isNaN(prix) || prix <= 0) {
    toast('Prix invalide', 'err'); return;
  }
  try {
    const res = await api(`/api/of/${ofId}/prix-snapshot?prix=${prix}`, 'PUT');
    toast(res.message || 'Prix défini ✓');
    closeModal('m-set-of-prix');
    loadOrders();
  } catch(e) { toast(e.message, 'err'); }
}

// ── OF Documents tab ──────────────────────────────────────────────────────────

let _ofdDocFile = null;

async function renderOFDetailDocs() {
  const el = $('ofd-docs-list');
  if (!el || !_ofdOfId) return;
  el.innerHTML = '<div style="color:var(--muted);font-size:11px;padding:.5rem 0">Chargement…</div>';
  try {
    const docs = await api(`/api/of/${_ofdOfId}/documents`) || [];
    if (!docs.length) {
      el.innerHTML = '<div style="color:var(--muted);font-size:11px;padding:1rem 0;text-align:center">Aucun document attaché</div>';
      return;
    }
    const fmtSize = b => b < 1024 ? b + ' o' : b < 1048576 ? (b/1024).toFixed(1) + ' Ko' : (b/1048576).toFixed(1) + ' Mo';
    el.innerHTML = docs.map(d => `
      <div style="display:flex;align-items:center;gap:.6rem;padding:.5rem .65rem;background:var(--bg2);
        border:1px solid var(--border);border-radius:6px;margin-bottom:.4rem">
        <span style="font-size:18px;flex-shrink:0">${d.content_type==='application/pdf'?'📄':'🖼️'}</span>
        <div style="flex:1;min-width:0">
          <div style="font-size:11px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(d.filename)}</div>
          <div style="font-size:9px;color:var(--muted);font-family:'IBM Plex Mono',monospace">${fmtSize(d.file_size||0)} · ${escapeHtml(d.uploaded_by||'—')} · ${String(d.uploaded_at||'').slice(0,10)}</div>
        </div>
        <a href="/api/of/${_ofdOfId}/documents/${d.id}/download" target="_blank"
          style="font-size:10px;padding:3px 8px;background:var(--bg3);border:1px solid var(--border);border-radius:4px;color:var(--text);text-decoration:none;flex-shrink:0">⬇️</a>
        <button onclick="ofdDeleteDoc(${d.id})" title="Supprimer"
          style="background:transparent;border:1px solid var(--border);border-radius:4px;padding:3px 7px;cursor:pointer;color:var(--red);font-size:11px;flex-shrink:0">✕</button>
      </div>`).join('');
  } catch(e) { el.innerHTML = `<div style="color:var(--red);font-size:11px">Erreur: ${e.message}</div>`; }
}

function ofdDocFileSelected(input) {
  const file = input.files?.[0];
  const btn  = $('ofd-doc-upload-btn');
  const prev = $('ofd-doc-preview');
  if (!file) { _ofdDocFile = null; if (btn) { btn.disabled = true; btn.style.opacity = '.5'; } return; }
  _ofdDocFile = file;
  if (btn)  { btn.disabled = false; btn.style.opacity = '1'; }
  if (prev) prev.textContent = `${file.name} · ${(file.size/1024).toFixed(1)} Ko`;
}

async function ofdUploadDoc() {
  if (!_ofdDocFile || !_ofdOfId) return;
  const btn = $('ofd-doc-upload-btn');
  if (btn) { btn.disabled = true; btn.textContent = '…'; }
  try {
    const b64 = await new Promise((res, rej) => {
      const r = new FileReader();
      r.onload  = () => res(r.result.split(',')[1]);
      r.onerror = () => rej(new Error('Lecture fichier échouée'));
      r.readAsDataURL(_ofdDocFile);
    });
    await api(`/api/of/${_ofdOfId}/documents`, 'POST', {
      filename:     _ofdDocFile.name,
      content_type: _ofdDocFile.type || 'application/octet-stream',
      file_data:    b64,
    });
    toast('Document ajouté ✓');
    _ofdDocFile = null;
    const input = $('ofd-doc-input');
    if (input) input.value = '';
    const prev = $('ofd-doc-preview');
    if (prev) prev.textContent = '';
    renderOFDetailDocs();
  } catch(e) { toast(e.message, 'err'); }
  finally {
    if (btn) { btn.disabled = false; btn.textContent = '⬆️ Envoyer'; btn.style.opacity = '1'; }
  }
}

async function ofdDeleteDoc(docId) {
  if (!confirm('Supprimer ce document ?')) return;
  try {
    await api(`/api/of/${_ofdOfId}/documents/${docId}`, 'DELETE');
    toast('Document supprimé');
    renderOFDetailDocs();
  } catch(e) { toast(e.message, 'err'); }
}