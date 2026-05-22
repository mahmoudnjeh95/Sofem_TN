// ═══════════════════════════════════════════════════════════════════════════
// SHARED ACHATS MODULE - Used by both Admin and Operator (CHEF_ATELIER)
// ═══════════════════════════════════════════════════════════════════════════

// ── DA (DEMANDES D'ACHAT) ─────────────────────────────────────────────────
async function loadDA(queryString = '') {
  try {
    const params = new URLSearchParams(queryString);
    const search = params.get('search') || '';
    const statut = params.get('statut') || '';
    
    const das = await api('/api/achats/da') || [];
    let filtered = das;
    
    if (search) {
      filtered = filtered.filter(d =>
        (d.numero && d.numero.toLowerCase().includes(search.toLowerCase())) ||
        (d.da_numero && d.da_numero.toLowerCase().includes(search.toLowerCase())) ||
        (d.description && d.description.toLowerCase().includes(search.toLowerCase())) ||
        (d.materiau_nom && d.materiau_nom.toLowerCase().includes(search.toLowerCase()))
      );
    }
    if (statut) {
      filtered = filtered.filter(d => d.statut === statut);
    }
    
    renderDATable(filtered);
  } catch(e) { toast('Erreur DA: ' + e.message, 'err'); }
}

function renderDATable(das) {
  const tbId = document.getElementById('da-tb') ? 'da-tb' : 'da-manage-list';
  const el = $(tbId);
  if (!el) return;
  
  el.innerHTML = das.length === 0 
    ? '<div style="padding:2rem;text-align:center;color:var(--muted)">Aucune demande d\'achat</div>'
    : das.map(d => {
        const badge = {PENDING:'b-draft',APPROVED:'b-approved',REJECTED:'b-cancelled',ORDERED:'b-inprogress',RECEIVED:'b-completed'}[d.statut]||'b-draft';
        const statutLabel = {PENDING:'En attente',APPROVED:'Approuvée',REJECTED:'Rejetée',ORDERED:'Commandée',RECEIVED:'Reçue'}[d.statut]||d.statut;
        const bcBrCell = d.bc ? `<div style="display:flex;flex-direction:column;gap:2px"><div style="display:flex;align-items:center;gap:3px"><span style="font-family:'IBM Plex Mono',monospace;font-size:9px;color:var(--accent)">${escHtml(d.bc.bc_numero)}</span><button class="btn btn-ghost btn-sm" style="font-size:8px;padding:1px 5px" onclick="const token = localStorage.getItem('token'); window.open('/api/achats/bc/${d.bc.id}/pdf?token=' + encodeURIComponent(token), '_blank')" title="Imprimer BC">🖨️</button></div></div>` : '—';
        
        // Table row for admin OR card row for operator
        if (document.getElementById('da-tb')) {
          // Admin table format
          return `<tr>
            <td><span class="of-num">${escHtml(d.da_numero||d.numero||'—')}</span></td>
            <td style="font-size:11px;max-width:160px">${escHtml(d.description)}</td>
            <td style="font-size:11px">${escHtml(d.materiau_nom||'—')}</td>
            <td style="font-family:'IBM Plex Mono',monospace;font-size:10px">${d.quantite} ${d.unite}</td>
            <td><span class="badge ${d.urgence==='URGENT'?'b-urgent':'b-normal'}">${d.urgence}</span></td>
            <td><span class="badge ${badge}">${statutLabel}</span></td>
            <td style="font-size:10px;color:var(--muted)">${escHtml(d.of_numero||'—')}</td>
            <td>${bcBrCell}</td>
            <td style="display:flex;gap:3px;flex-wrap:wrap">
              ${d.statut==='PENDING' ? `<button class="fbtn" style="color:var(--green)" onclick="updateDA(${d.id},'APPROVED')" title="Approuver">✓</button><button class="fbtn" style="color:var(--red)" onclick="updateDA(${d.id},'REJECTED')" title="Rejeter">✕</button>` : ''}
              ${!['CANCELLED','RECEIVED','ORDERED'].includes(d.statut) ? `<button class="fbtn" style="color:var(--accent)" onclick="cancelDA(${d.id},'${(d.da_numero||d.numero||'').replace(/'/g,"\\\'")}','${(d.description||'').replace(/'/g,"\\\'")}','${d.statut}')">✕ Annuler</button>` : ''}
              <button class="fbtn" onclick="editDA(${d.id})" title="Éditer">✎</button>
            </td>
          </tr>`;
        } else {
          // Operator card format
          return `<div style="padding:.8rem 1.25rem;border-bottom:1px solid var(--border);display:flex;justify-content:space-between;align-items:flex-start;gap:.75rem;flex-wrap:wrap">
            <div style="flex:1;min-width:300px">
              <div style="font-size:11px;font-weight:500">${escHtml(d.da_numero||d.numero||'DA-?')} · ${escHtml(d.description)}</div>
              <div style="font-size:9px;font-family:'IBM Plex Mono',monospace;color:var(--muted);margin-top:4px">${d.quantite} ${d.unite} · ${d.urgence} · Demandeur: ${escHtml(d.demandeur_name||'—')} · ${escHtml(d.materiau_nom||'—')}</div>
            </div>
            <div style="display:flex;align-items:center;gap:.5rem;flex-wrap:wrap">
              <span class="badge ${badge}">${statutLabel}</span>
              ${d.statut==='PENDING' ? `<button class="fbtn" style="color:var(--green);white-space:nowrap" onclick="updateDA(${d.id},'APPROVED')">✓ Approuver</button><button class="fbtn" style="color:var(--red);white-space:nowrap" onclick="updateDA(${d.id},'REJECTED')">✕ Rejeter</button>` : ''}
              ${!['CANCELLED','RECEIVED','ORDERED'].includes(d.statut) ? `<button class="fbtn" style="color:var(--accent);white-space:nowrap" onclick="cancelDA(${d.id},'${(d.da_numero||d.numero||'').replace(/'/g,"\\\'")}','${(d.description||'').replace(/'/g,"\\\'")}','${d.statut}')">✕ Annuler</button>` : ''}
            </div>
          </div>`;
        }
      }).join('');
}

async function updateDA(id, statut) {
  try {
    const res = await api(`/api/achats/da/${id}`, 'PUT', { statut });
    if (statut === 'APPROVED' && res.bc_numero) {
      toast(`DA approuvée ✓ — ${res.bc_numero} + ${res.br_numero} créés`);
    } else {
      toast(`DA → ${statut} ✓`);
    }
    loadDA(); loadBC(); loadBR();
  } catch (e) { toast(e.message, 'err'); }
}

async function cancelDA(id, numero, description, statut) {
  const reason = prompt(`Annuler DA ${numero}?\n\nMotif d'annulation (obligatoire):`);
  if (!reason || reason.trim().length < 5) {
    toast('Motif requis (min. 5 caractères)', 'err');
    return;
  }
  try {
    const res = await api(`/api/achats/da/${id}/cancel`, 'PUT', { reason });
    toast(`${numero} annulée ✓`);
    loadDA(); loadBC(); loadBR();
  } catch (e) { toast(e.message, 'err'); }
}

async function editDA(id) {
  try {
    const das = await api('/api/achats/da') || [];
    const da = (das || []).find(d => parseInt(d.id) === parseInt(id));
    if (!da) { toast('DA introuvable', 'err'); return; }
    const numero = da.numero || da.da_numero || '';
    openEditDA(da.id, numero, da.description || '', da.quantite || 0, da.unite || 'pcs');
  } catch (e) { toast('Erreur ouverture édition DA: ' + e.message, 'err'); }
}

function openEditDA(id, numero, description, quantite, unite) {
  const idEl = $('da-edit-id');
  if (!idEl) {
    toast('Modal édition DA introuvable', 'err');
    return;
  }
  idEl.value = id;
  $('da-edit-num').textContent = numero || '';
  $('da-edit-desc').textContent = description || '';
  $('da-edit-qte').value = quantite || 0;
  $('da-edit-unite').value = unite || 'pcs';
  $('da-edit-notes').value = '';
  openModal('m-da-edit');
}

async function saveEditDA() {
  const id = parseInt($('da-edit-id')?.value || 0);
  if (!id) return toast('DA introuvable', 'err');
  const qte = parseFloat($('da-edit-qte')?.value) || 0;
  const notes = $('da-edit-notes')?.value || null;
  if (qte <= 0) { toast('Quantité invalide', 'err'); return; }
  try {
    await api(`/api/achats/da/${id}`, 'PUT', { quantite: qte, notes });
    toast('Quantité DA mise à jour ✓');
    closeModal('m-da-edit');
    loadDA(); loadBC(); loadBR();
  } catch(e) { toast(e.message, 'err'); }
}

// ── BC (BONS DE COMMANDE) ─────────────────────────────────────────────────
async function loadBC(queryString = '') {
  try {
    const params = new URLSearchParams(queryString);
    const search = params.get('search') || '';
    const statut = params.get('statut') || '';
    
    const bcs = await api('/api/achats/bc') || [];
    let filtered = bcs;
    
    if (search) {
      const searchLower = search.toLowerCase();
      filtered = filtered.filter(b =>
        (b.numero && b.numero.toLowerCase().includes(searchLower)) ||
        (b.bc_numero && b.bc_numero.toLowerCase().includes(searchLower)) ||
        (b.fournisseur && b.fournisseur.toLowerCase().includes(searchLower))
      );
    }
    
    if (statut) {
      filtered = filtered.filter(b => b.statut === statut);
    }
    
    renderBCTable(filtered);
  } catch(e) { toast('Erreur BC: ' + e.message, 'err'); }
}

function renderBCTable(bcs) {
  const tbId = document.getElementById('bc-tb') ? 'bc-tb' : 'bc-list';
  const el = $(tbId);
  if (!el) return;
  
  el.innerHTML = bcs.length === 0
    ? '<div style="padding:2rem;text-align:center;color:var(--muted)">Aucun bon de commande</div>'
    : bcs.map(b => {
        const badge = {DRAFT:'b-draft', ENVOYE:'b-approved', ANNULE:'b-cancelled'}[b.statut]||'b-draft';
        
        if (document.getElementById('bc-tb')) {
          // Admin table
          return `<tr>
            <td><span class="of-num">${escHtml(b.bc_numero||b.numero||'—')}</span></td>
            <td>${escHtml(b.fournisseur)}</td>
            <td style="font-size:10px;color:var(--muted)">${escHtml(b.da_numero||b.da_numero||'—')}</td>
            <td style="font-family:'IBM Plex Mono',monospace;font-size:10px;text-align:right;color:var(--accent)">${(b.montant_ht||0).toFixed(3)}</td>
            <td style="font-family:'IBM Plex Mono',monospace;font-size:10px;text-align:right">${(b.tva||0).toFixed(3)}</td>
            <td style="font-family:'IBM Plex Mono',monospace;font-size:10px;text-align:right;color:var(--accent)">${(b.total_ttc||0).toFixed(3)}</td>
            <td><span class="badge ${badge}">${b.statut}</span></td>
            <td style="display:flex;gap:3px">
              <button class="btn btn-ghost btn-sm" onclick="const token = localStorage.getItem('token'); window.open('/api/achats/bc/${b.id}/pdf?token=' + encodeURIComponent(token), '_blank')">🖨️</button>
              ${b.statut==='DRAFT' ? `<button class="fbtn" style="color:var(--green)" onclick="updateBC(${b.id},'ENVOYE')">✓ Envoyer</button>` : ''}
              ${!['ANNULE','RECU'].includes(b.statut) ? `<button class="fbtn" style="color:var(--accent)" onclick="cancelBC(${b.id},'${(b.bc_numero||b.numero||'').replace(/'/g,"\\\'")}','${(b.fournisseur||'').replace(/'/g,"\\\'")}','${b.statut}')">◌ Annuler</button>` : ''}
            </td>
          </tr>`;
        } else {
          // Operator card
          return `<div style="padding:.8rem 1.25rem;border-bottom:1px solid var(--border);display:flex;justify-content:space-between;align-items:flex-start;gap:.75rem;flex-wrap:wrap">
            <div style="flex:1;min-width:300px">
              <div style="font-size:11px;font-weight:500">${escHtml(b.bc_numero||b.numero||'BC-?')} · ${escHtml(b.fournisseur)}</div>
              <div style="font-size:9px;font-family:'IBM Plex Mono',monospace;color:var(--muted);margin-top:4px">${b.montant_ht||0} TND HT · ${b.montant_ttc||0} TND TTC ${b.da_numero ? '· DA: ' + b.da_numero : ''}</div>
            </div>
            <div style="display:flex;align-items:center;gap:.5rem;flex-wrap:wrap">
              <span class="badge ${badge}">${b.statut}</span>
              ${b.statut==='DRAFT' ? `<button class="fbtn" style="color:var(--green);white-space:nowrap" onclick="updateBC(${b.id},'ENVOYE')">✓ Envoyer</button>` : ''}
              ${!['ANNULE','RECU'].includes(b.statut) ? `<button class="fbtn" style="color:var(--accent);white-space:nowrap" onclick="cancelBC(${b.id},'${(b.bc_numero||b.numero||'').replace(/'/g,"\\\'")}','${(b.fournisseur||'').replace(/'/g,"\\\'")}','${b.statut}')">✕ Annuler</button>` : ''}
              <button class="btn btn-sm" onclick="const token = localStorage.getItem('token'); window.open('/api/achats/bc/${b.id}/pdf?token=' + encodeURIComponent(token), '_blank')">📋 PDF</button>
            </div>
          </div>`;
        }
      }).join('');
}

async function updateBC(id, statut) {
  if (!statut) return;
  try {
    await api(`/api/achats/bc/${id}`, 'PUT', { statut });
    toast(`BC → ${statut} ✓`);
    loadBC(); loadDA(); loadBR();
  } catch (e) { toast(e.message, 'err'); }
}

async function cancelBC(id, numero, fournisseur, statut) {
  const reason = prompt(`Annuler BC ${numero}?\n\nMotif d'annulation (obligatoire):`);
  if (!reason || reason.trim().length < 5) {
    toast('Motif requis (min. 5 caractères)', 'err');
    return;
  }
  try {
    const res = await api(`/api/achats/bc/${id}/cancel`, 'PUT', { reason });
    toast(`${numero} annulé ✓`);
    loadBC(); loadDA(); loadBR();
  } catch (e) { toast(e.message, 'err'); }
}

// ── BR (BONS DE RÉCEPTION) ────────────────────────────────────────────────
async function loadBR(queryString = '') {
  try {
    const params = new URLSearchParams(queryString);
    const search = params.get('search') || '';
    const statut = params.get('statut') || '';
    
    const brs = await api('/api/achats/br') || [];
    let filtered = brs;
    
    if (search) {
      filtered = filtered.filter(r =>
        (r.numero && r.numero.toLowerCase().includes(search.toLowerCase())) ||
        (r.br_numero && r.br_numero.toLowerCase().includes(search.toLowerCase())) ||
        (r.bc_numero && r.bc_numero.toLowerCase().includes(search.toLowerCase()))
      );
    }
    if (statut) {
      filtered = filtered.filter(r => r.statut === statut);
    }
    
    renderBRTable(filtered);
  } catch(e) { toast('Erreur BR: ' + e.message, 'err'); }
}

function renderBRTable(brs) {
  const tbId = document.getElementById('br-tb') ? 'br-tb' : 'br-list';
  const el = $(tbId);
  if (!el) return;
  
  el.innerHTML = brs.length === 0
    ? '<div style="padding:2rem;text-align:center;color:var(--muted)">Aucun bon de réception</div>'
    : brs.map(r => {
        const badge = {EN_ATTENTE:'b-draft',PARTIEL:'b-inprogress',COMPLET:'b-completed',ANNULE:'b-cancelled'}[r.statut]||'b-draft';
        const qteCmd = r.lignes?.reduce((sum, l) => sum + parseFloat(l.quantite_commandee || 0), 0) || 0;
        const qteRecue = r.lignes?.reduce((sum, l) => sum + parseFloat(l.quantite_recue || 0), 0) || 0;
        
        if (document.getElementById('br-tb')) {
          // Admin table
          return `<tr>
            <td><span class="of-num">${escHtml(r.br_numero||r.numero||'—')}</span></td>
            <td>${escHtml(r.bc_numero||'—')}</td>
            <td>${escHtml(r.fournisseur||'—')}</td>
            <td style="font-family:'IBM Plex Mono',monospace;font-size:10px">${qteRecue} / ${qteCmd} ${r.unite || ''}</td>
            <td><span class="badge ${badge}">${r.statut}</span></td>
            <td style="font-size:10px">${r.date_reception ? new Date(r.date_reception).toLocaleDateString('fr-FR') : '—'}</td>
            <td style="display:flex;gap:3px;flex-wrap:wrap">
              ${r.statut==='EN_ATTENTE' ? `<button class="fbtn" style="color:var(--green)" onclick="confirmerReception(${r.id},'${(r.br_numero||r.numero||'').replace(/'/g,"\\\'")}')">✓ Réceptionner</button>` : ''}
              ${r.statut==='PARTIEL' ? `<button class="fbtn" style="color:var(--muted);cursor:not-allowed" disabled title="Cascading BR: complétez le précédent">⏸ Partiel</button>` : ''}
              ${!['CANCELLED','COMPLET'].includes(r.statut) && r.statut!=='PARTIEL' ? `<button class="fbtn" style="color:var(--accent)" onclick="cancelBR(${r.id},'${(r.br_numero||r.numero||'').replace(/'/g,"\\\'")}','${r.statut}')">◌ Annuler</button>` : ''}
            </td>
          </tr>`;
        } else {
          // Operator card
          return `<div style="padding:.8rem 1.25rem;border-bottom:1px solid var(--border);display:flex;justify-content:space-between;align-items:flex-start;gap:.75rem;flex-wrap:wrap">
            <div style="flex:1;min-width:300px">
              <div style="font-size:11px;font-weight:500">${escHtml(r.br_numero||r.numero||'BR-?')} · ${escHtml(r.fournisseur||'—')}</div>
              <div style="font-size:9px;font-family:'IBM Plex Mono',monospace;color:var(--muted);margin-top:4px">${qteRecue}/${qteCmd} ${r.unite||''} · ${escHtml(r.bc_numero||'—')}</div>
            </div>
            <div style="display:flex;align-items:center;gap:.5rem;flex-wrap:wrap">
              <span class="badge ${badge}">${r.statut}</span>
              ${r.statut==='EN_ATTENTE' ? `<button class="fbtn" style="color:var(--green);white-space:nowrap" onclick="confirmerReception(${r.id},'${(r.br_numero||r.numero||'').replace(/'/g,"\\\'")}')">✓ Réceptionner</button>` : ''}
              ${!['ANNULE','COMPLET'].includes(r.statut) && r.statut!=='PARTIEL' ? `<button class="fbtn" style="color:var(--accent);white-space:nowrap" onclick="cancelBR(${r.id},'${(r.br_numero||r.numero||'').replace(/'/g,"\\\'")}','${r.statut}')">✕ Annuler</button>` : ''}
              <button class="btn btn-sm" onclick="printBR(${r.id})">📋 PDF</button>
            </div>
          </div>`;
        }
      }).join('');
}

async function confirmerReception(brId, brNumero) {
  try {
    const brs = await api('/api/achats/br');
    const br = (brs || []).find(b => b.id === brId);
    if (!br) { toast('BR introuvable', 'err'); return; }
    if (br.statut === 'PARTIEL') {
      toast('⚠ Ce BR est marqué PARTIEL — complétez le précédent d\'abord', 'err');
      return;
    }
    const bcs = await api('/api/achats/bc');
    const bc = (bcs || []).find(b => b.id === br.bc_id);
    const brLigne = br.lignes?.[0];
    const bcLigne = bc?.lignes?.[0];
    $('br-confirm-id').value = brId;
    $('br-confirm-num').textContent = brNumero;
    $('br-confirm-info').innerHTML = `<div style="display:flex;gap:1.5rem;flex-wrap:wrap"><span>📦 <strong style="color:var(--text)">${escHtml(brLigne?.description || bcLigne?.description || '—')}</strong></span><span>🏭 Fournisseur: <strong style="color:var(--text)">${escHtml(br.fournisseur || '—')}</strong></span><span>📋 BC: <strong style="color:var(--accent)">${escHtml(br.bc_numero || '—')}</strong></span><span>Unité: <strong style="color:var(--text)">${escHtml(brLigne?.unite || bcLigne?.unite || '')}</strong></span></div>`;
    const qteCmd = parseFloat(brLigne?.quantite_commandee || 0);
    const qteDejaRecue = parseFloat(brLigne?.quantite_recue || 0);
    $('br-confirm-qte-cmd').value = qteCmd;
    $('br-confirm-qte-recue').value = qteDejaRecue > 0 ? qteDejaRecue : 0;
    $('br-confirm-prix').value = parseFloat(brLigne?.prix_unitaire || bcLigne?.prix_unitaire || 0);
    $('br-confirm-notes').value = '';
    $('br-confirm-status').style.display = 'none';
    updateBRTotal();
    openModal('m-br-confirm');
  } catch (e) { toast(e.message, 'err'); }
}

function updateBRTotal() {
  const qte = parseFloat($('br-confirm-qte-recue')?.value || 0);
  const prix = parseFloat($('br-confirm-prix')?.value || 0);
  const total = Math.round(qte * prix * 1000) / 1000;
  const totalEl = $('br-confirm-total');
  if (totalEl) totalEl.value = total;
  const qteCmd = parseFloat($('br-confirm-qte-cmd')?.value || 0);
  const statusEl = $('br-confirm-status');
  if (statusEl && qteCmd > 0) {
    if (qte <= 0) {
      statusEl.style.display = 'block';
      statusEl.style.background = 'rgba(212,43,43,0.1)';
      statusEl.style.border = '1px solid var(--red)';
      statusEl.style.color = 'var(--red)';
      statusEl.textContent = '⚠ Quantité reçue doit être > 0';
    } else if (qte < qteCmd) {
      statusEl.style.display = 'block';
      statusEl.style.background = 'rgba(245,158,11,0.1)';
      statusEl.style.border = '1px solid #f59e0b';
      statusEl.style.color = '#f59e0b';
      statusEl.textContent = `⚠ Réception partielle — ${qte} / ${qteCmd} reçus`;
    } else {
      statusEl.style.display = 'block';
      statusEl.style.background = 'rgba(22,163,74,0.1)';
      statusEl.style.border = '1px solid var(--green)';
      statusEl.style.color = 'var(--green)';
      statusEl.textContent = `✓ Réception complète — ${qte} sur ${qteCmd} commandés`;
    }
  }
}

async function submitConfirmerReception() {
  const brId = parseInt($('br-confirm-id').value);
  const qteRecue = parseFloat($('br-confirm-qte-recue').value);
  const prix = parseFloat($('br-confirm-prix').value || 0);
  const notes = $('br-confirm-notes').value || null;
  if (!qteRecue || qteRecue <= 0) { toast('Quantité reçue requise', 'err'); return; }
  if (prix <= 0) { toast('Prix unitaire requis', 'err'); return; }
  try {
    const confirmData = { quantite_recue: qteRecue, prix_unitaire: prix, notes: notes };
    const res = await api(`/api/achats/br/${brId}/confirmer`, 'PUT', confirmData);
    toast((res && res.message) ? res.message + ' ✓' : 'Réception confirmée ✓');
    closeModal('m-br-confirm');
    loadDA(); loadBR(); loadBC();
  } catch (e) { toast(e.message, 'err'); }
}

async function cancelBR(id, numero, statut) {
  const reason = prompt(`Annuler BR ${numero}?\n\nMotif d'annulation (obligatoire):`);
  if (!reason || reason.trim().length < 5) {
    toast('Motif requis (min. 5 caractères)', 'err');
    return;
  }
  try {
    const res = await api(`/api/achats/br/${id}/cancel`, 'PUT', { reason });
    toast(`${numero} annulé ✓`);
    loadBR(); loadBC(); loadDA();
  } catch (e) { toast(e.message, 'err'); }
}

function printBR(brId) {
  const token = localStorage.getItem('token');
  window.open(`/api/achats/br/${brId}/pdf?token=${encodeURIComponent(token)}`, '_blank');
}

// ── HELPERS ───────────────────────────────────────────────────────────────
function openModal(id) { const el = document.getElementById(id); if (!el) return; el.style.display = 'block'; }
function closeModal(id) { const el = document.getElementById(id); if (!el) return; el.style.display = 'none'; }
function escHtml(txt) { const div = document.createElement('div'); div.textContent = txt; return div.innerHTML; }
function $(id) { return document.getElementById(id); }
async function api(url, method = 'GET', body = null) {
  const opts = { method, headers: { 'Authorization': 'Bearer ' + localStorage.getItem('token') } };
  if (body) opts.body = typeof body === 'string' ? body : JSON.stringify(body);
  const res = await fetch(url, opts);
  if (!res.ok) throw new Error(`API Error: ${res.status} ${res.statusText}`);
  return res.json();
}
function toast(msg, typ) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.className = 'toast ' + (typ || 'info');
  el.style.display = 'block';
  setTimeout(() => { el.style.display = 'none'; }, 3000);
}

console.log('[achats-shared.js] Loaded: loadDA, loadBC, loadBR with shared rendering');
