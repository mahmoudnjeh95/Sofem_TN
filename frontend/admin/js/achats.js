// ── achats.js ────────────────────────────────────────────

// ── DA ────────────────────────────────────────────────────
// [OLD VERSION - REPLACED BY FILTERED VERSION BELOW]
async function _oldLoadDA_DEPRECATED() {
  try {
    const [das, mats, ofs, ops] = await Promise.all([
      api('/api/achats/da'), api('/api/materiaux'),
      api('/api/of?limit=500'), api('/api/operateurs')
    ]);

    // Populate modal selects
    if (mats) $('da-mat').innerHTML = '<option value="">— Aucun —</option>' +
      mats.map(m => `<option value="${m.id}">${escapeHtml(m.nom)} (stock: ${m.stock_actuel} ${escapeHtml(m.unite)})</option>`).join('');

    if (ofs) {
      const daOfEl = $('da-of');
      if (daOfEl) daOfEl.innerHTML = '<option value="">— Aucun —</option>' +
        ofs.map(o => `<option value="${o.id}">${escapeHtml(o.numero)} — ${escapeHtml(o.produit_nom)}</option>`).join('');
    }

    // Populate demandeur from operateurs
    const demEl = $('da-demandeur');
    if (demEl && ops) {
      demEl.innerHTML = '<option value="">— Aucun —</option>' +
        ops.map(o => `<option value="${o.id}">${escapeHtml(o.prenom)} ${escapeHtml(o.nom)}</option>`).join('');
    }

    $('da-tb').innerHTML = (das || []).length === 0 ? empty(10) : das.map(da => {
      const badge = {
        PENDING: 'b-draft',
        APPROVED: 'b-approved',
        REJECTED: 'b-cancelled',
        ORDERED: 'b-inprogress',
        RECEIVED: 'b-completed'
      }[da.statut] || 'b-draft';

      const statutLabel = {
        PENDING: 'En attente',
        APPROVED: 'Approuvée',
        REJECTED: 'Rejetée',
        ORDERED: 'Commandée',
        RECEIVED: 'Reçue'
      }[da.statut] || da.statut;

      // BC / BR links
      const bc = da.bc;
      let bcBrCell = '—';
      if (bc) {
        const brBadge = bc.br_statut === 'COMPLET'
          ? '<span class="badge b-completed" style="font-size:8px">BR REÇU</span>'
          : bc.br_statut === 'EN_ATTENTE'
            ? '<span class="badge b-draft" style="font-size:8px">BR EN ATTENTE</span>'
            : bc.br_statut === 'PARTIEL'
              ? '<span class="badge b-inprogress" style="font-size:8px">BR PARTIEL</span>'
              : '';
        bcBrCell = `<div style="display:flex;flex-direction:column;gap:2px">
          <div style="display:flex;align-items:center;gap:3px">
            <span style="font-family:'IBM Plex Mono',monospace;font-size:9px;color:var(--accent)">${escapeHtml(bc.bc_numero)}</span>
            <button class="btn btn-ghost btn-sm" style="font-size:8px;padding:1px 5px"
              onclick="const token = localStorage.getItem('token'); window.open('/api/achats/bc/${bc.id}/pdf?token=' + encodeURIComponent(token), '_blank')" title="PDF">[PDF]</button>
            <button class="btn btn-ghost btn-sm" style="font-size:8px;padding:1px 5px;color:var(--accent)"
              onclick="partagerDocument('bc',${bc.id},'','${escapeJs(bc.bc_numero)}')" title="Partager">[PARTAGER]</button>
          </div>
          <div style="display:flex;align-items:center;gap:3px">
            <span style="font-family:'IBM Plex Mono',monospace;font-size:9px;color:var(--muted)">${escapeHtml(bc.br_numero || '—')}</span>
            ${brBadge}
          </div>
        </div>`;
      }

      return `<tr>
        <td><span class="of-num">${escapeHtml(da.da_numero)}</span></td>
        <td style="font-size:11px;max-width:160px">${escapeHtml(da.description)}</td>
        <td style="font-size:11px">${escapeHtml(da.materiau_nom || '—')}</td>
        <td style="font-family:'IBM Plex Mono',monospace;font-size:10px">${da.quantite} ${escapeHtml(da.unite)}</td>
        <td><span class="badge ${da.urgence === 'URGENT' ? 'b-urgent' : 'b-normal'}">${da.urgence}</span></td>
        <td><span class="badge ${badge}">${statutLabel}</span></td>
        <td style="font-size:10px;color:var(--muted)">${escapeHtml(da.of_numero || '—')}</td>
        <td>${bcBrCell}</td>
        <td style="display:flex;gap:3px;flex-wrap:wrap">
          ${(() => {
            const disabled = ['RECEIVED','RECU','ORDERED','CANCELLED'].includes(da.statut);
            return `<button class="fbtn" style="color:var(--blue)" ${disabled? 'disabled title="DA reçue — modification désactivée"' : `onclick="openEditDA(${da.id},'${escapeJs((da.da_numero||''))}','${escapeJs((da.description||''))}',${da.quantite},'${escapeJs(da.unite||'pcs')}')" title="Modifier Qté"`} >✎ Qté</button>`
          })()}
          <button class="btn btn-ghost btn-sm" onclick="const token = localStorage.getItem('token'); window.open('/api/achats/da/${da.id}/ba?token=' + encodeURIComponent(token), '_blank')" title="BA PDF">📋 BA</button>
          ${da.statut === 'PENDING'
            ? `<button class="fbtn" style="color:var(--green)" onclick="updateDA(${da.id},'APPROVED')" title="Approuver">✓</button>
               <button class="fbtn" style="color:var(--red)" onclick="updateDA(${da.id},'REJECTED')" title="Rejeter">✕</button>`
            : ''}
          ${!['CANCELLED', 'RECEIVED', 'ORDERED'].includes(da.statut)
            ? `<button class="fbtn" style="color:var(--accent)" onclick="cancelDA(${da.id},'${escapeJs(da.da_numero)}','${escapeJs((da.description || ''))}','${da.statut}')" title="Annuler">✕ Annuler</button>`
            : ''}
        </td>
      </tr>`;
    }).join('');

  } catch (e) { toast('Erreur DA: ' + e.message, 'err'); }
}

async function saveDA() {
  if (!$('da-desc')?.value) { toast('Description requise', 'err'); return; }
  try {
    const res = await api('/api/achats/da', 'POST', {
      materiau_id:  $('da-mat')?.value       ? parseInt($('da-mat').value)       : null,
      of_id:        $('da-of')?.value         ? parseInt($('da-of').value)         : null,
      description:  $('da-desc').value,
      objet:        $('da-objet')?.value      || null,
      quantite:     parseFloat($('da-qte')?.value) || 1,
      unite:        $('da-unite')?.value      || 'pcs',
      urgence:      $('da-urgence')?.value    || 'NORMAL',
      notes:        $('da-notes')?.value      || null,
      demandeur_id: $('da-demandeur')?.value  ? parseInt($('da-demandeur').value) : null
    });
    toast(`${res.da_numero} créée ✓`); closeModal('m-da'); loadDA();
  } catch (e) { toast(e.message, 'err'); }
}

async function updateDA(id, statut) {
  if (statut === 'APPROVED') {
    const da = window._daCache?.[id];
    if (da && !da.fournisseur_id) {
      openDaFournisseurModal(id, da);
      return;
    }
  }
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

async function openDaFournisseurModal(daId, da) {
  $('da-fourn-da-id').value = daId;
  const label = [da.numero, da.description || da.materiau_nom].filter(Boolean).join(' — ');
  $('da-fourn-info').textContent = label;
  $('da-fourn-new-section').style.display = 'none';
  $('da-fourn-select').disabled = false;
  ['da-fourn-new-nom','da-fourn-new-ville','da-fourn-new-tel'].forEach(id => $(id) && ($(id).value = ''));
  $('da-fourn-select').innerHTML = '<option value="">Chargement…</option>';
  openModal('m-da-fourn');

  // Retry on transient failures (e.g. a stale pooled DB connection on first hit)
  // so the user no longer has to close and reopen the modal to recover.
  let fournisseurs = null, lastErr = null;
  for (let attempt = 0; attempt < 3 && fournisseurs === null; attempt++) {
    if (attempt) await new Promise(r => setTimeout(r, 350));
    try { fournisseurs = await api('/api/fournisseurs') || []; }
    catch (e) { lastErr = e; }
  }
  if (fournisseurs === null) {
    $('da-fourn-select').innerHTML = '<option value="">Erreur chargement — réessayer</option>';
    toast('Chargement fournisseurs échoué: ' + (lastErr?.message || 'réseau'), 'err');
    return;
  }
  $('da-fourn-select').innerHTML = '<option value="">— Choisir un fournisseur —</option>' +
    fournisseurs.filter(f => f.statut !== 'INACTIF').map(f =>
      `<option value="${f.id}">${escapeHtml(f.nom)}${f.ville ? ' · ' + escapeHtml(f.ville) : ''}</option>`
    ).join('');
}

function _toggleNewFourn() {
  const ns = $('da-fourn-new-section');
  const open = ns.style.display !== 'none';
  ns.style.display = open ? 'none' : '';
  $('da-fourn-select').disabled = !open;
  if (!open) $('da-fourn-new-nom')?.focus();
}

async function saveAndApproveDA() {
  const daId = $('da-fourn-da-id').value;
  const isNew = $('da-fourn-new-section').style.display !== 'none';
  let fournisseurId;

  if (isNew) {
    const nom = ($('da-fourn-new-nom')?.value || '').trim();
    if (!nom) { toast('Raison sociale requise', 'err'); return; }
    try {
      const res = await api('/api/fournisseurs', 'POST', {
        nom,
        ville: $('da-fourn-new-ville')?.value || null,
        telephone: $('da-fourn-new-tel')?.value || null,
      });
      fournisseurId = res.id;
      toast(`Fournisseur créé ✓`);
    } catch(e) { toast('Erreur création fournisseur: ' + e.message, 'err'); return; }
  } else {
    fournisseurId = parseInt($('da-fourn-select').value);
    if (!fournisseurId) { toast('Sélectionnez un fournisseur', 'err'); return; }
  }

  try {
    const res = await api(`/api/achats/da/${daId}`, 'PUT', { statut: 'APPROVED', fournisseur_id: fournisseurId });
    closeModal('m-da-fourn');
    toast(res.bc_numero ? `DA approuvée ✓ — ${res.bc_numero} + ${res.br_numero} créés` : 'DA approuvée ✓');
    loadDA(); loadBC(); loadBR();
  } catch(e) { toast(e.message, 'err'); }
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

async function confirmerReception(brId, brNumero) {
  try {
    const brs = await api('/api/achats/br');
    const br  = (brs || []).find(b => b.id === brId);
    if (!br) { toast('BR introuvable', 'err'); return; }

    // Prevent reception if BR is already PARTIEL (cascading workflow not complete)
    if (br.statut === 'PARTIEL') {
      toast('⚠ Ce BR est marqué PARTIEL — complétez le précédent d\'abord', 'err');
      return;
    }

    const bcs = await api('/api/achats/bc');
    const bc  = (bcs || []).find(b => b.id === br.bc_id);
    
    // Get BR ligne (contains correct remaining quantity), not BC ligne
    const brLigne = br.lignes?.[0];
    const bcLigne = bc?.lignes?.[0];

    $('br-confirm-id').value        = brId;
    $('br-confirm-num').textContent = brNumero;

    const mat   = brLigne?.description || bcLigne?.description || '—';
    const unite = brLigne?.unite || bcLigne?.unite || '';
    $('br-confirm-info').innerHTML = `
      <div style="display:flex;gap:1.5rem;flex-wrap:wrap">
        <span>📦 <strong style="color:var(--text)">${mat}</strong></span>
        <span>🏭 Fournisseur: <strong style="color:var(--text)">${escapeHtml(br.fournisseur)}</strong></span>
        <span>📋 BC: <strong style="color:var(--accent)">${escapeHtml(br.bc_numero)}</strong></span>
        <span>Unité: <strong style="color:var(--text)">${unite}</strong></span>
      </div>`;

    // Use BR ligne's quantite_commandee (remaining quantity if cascading), not BC ligne's original quantity
    const qteCmd = parseFloat(brLigne?.quantite_commandee || 0);
    const qteDejaRecue = parseFloat(brLigne?.quantite_recue || 0);  // Check if partially received already
    
    $('br-confirm-qte-cmd').value   = qteCmd;
    $('br-confirm-qte-recue').value = qteDejaRecue > 0 ? qteDejaRecue : 0;
    $('br-confirm-prix').value      = parseFloat(brLigne?.prix_unitaire || bcLigne?.prix_unitaire || 0);
    $('br-confirm-notes').value     = '';
    if ($('br-confirm-lot')) $('br-confirm-lot').value = '';
    if ($('br-confirm-exp'))  $('br-confirm-exp').value  = '';
    $('br-confirm-status').style.display = 'none';

    // Show WAC last price hint
    const hintEl = document.getElementById('br-prix-hint');
    if (hintEl) {
      const wac = parseFloat(brLigne?.prix_wac || 0);
      if (wac > 0) {
        hintEl.textContent = `PRIX WAC: ${wac.toFixed(3)} DT ✓`;
        hintEl.dataset.wac = wac;
        hintEl.style.display = 'inline-flex';
      } else {
        hintEl.style.display = 'none';
      }
    }

    updateBRTotal();

    openModal('m-br-confirm');
  } catch (e) { toast(e.message, 'err'); }
}

function useBRLastPrice() {
  const hintEl = document.getElementById('br-prix-hint');
  const wac = hintEl ? parseFloat(hintEl.dataset.wac || 0) : 0;
  if (wac > 0) {
    $('br-confirm-prix').value = wac;
    updateBRTotal();
  }
}

function updateBRTotal() {
  const qte   = parseFloat($('br-confirm-qte-recue')?.value || 0);
  const prix  = parseFloat($('br-confirm-prix')?.value || 0);
  const total = Math.round(qte * prix * 1000) / 1000;
  const totalEl = $('br-confirm-total');
  if (totalEl) totalEl.value = total;

  const warnEl  = document.getElementById('br-prix-warning');
  const hintEl  = document.getElementById('br-prix-hint');
  const wac     = hintEl ? parseFloat(hintEl.dataset.wac || 0) : 0;
  if (warnEl) {
    if (wac > 0 && prix > 0) {
      const pct = (prix - wac) / wac * 100;
      if (Math.abs(pct) >= 10) {
        const arrow = pct > 0 ? '▲' : '▼';
        warnEl.style.display = 'block';
        warnEl.style.color   = Math.abs(pct) >= 25 ? 'var(--red)' : '#F59E0B';
        warnEl.textContent   = `${arrow} ${pct > 0 ? '+' : ''}${pct.toFixed(1)}% vs WAC actuel (${wac.toFixed(3)} DT) — écart significatif`;
      } else {
        warnEl.style.display = 'none';
      }
    } else {
      warnEl.style.display = 'none';
    }
  }

  const qteCmd  = parseFloat($('br-confirm-qte-cmd')?.value || 0);
  const statusEl = $('br-confirm-status');
  if (statusEl && qteCmd > 0) {
    if (qte <= 0) {
      statusEl.style.display    = 'block';
      statusEl.style.background = 'rgba(212,43,43,0.1)';
      statusEl.style.border     = '1px solid var(--red)';
      statusEl.style.color      = 'var(--red)';
      statusEl.textContent      = '⚠ Quantité reçue doit être > 0';
    } else if (qte < qteCmd) {
      statusEl.style.display    = 'block';
      statusEl.style.background = 'rgba(245,158,11,0.1)';
      statusEl.style.border     = '1px solid #f59e0b';
      statusEl.style.color      = '#f59e0b';
      statusEl.textContent      = `⚠ Réception partielle — ${qte} / ${qteCmd} reçus`;
    } else {
      statusEl.style.display    = 'block';
      statusEl.style.background = 'rgba(22,163,74,0.1)';
      statusEl.style.border     = '1px solid var(--green)';
      statusEl.style.color      = 'var(--green)';
      statusEl.textContent      = `✓ Réception complète — ${qte} sur ${qteCmd} commandés`;
    }
  }
}

async function submitConfirmerReception() {
  const brId     = parseInt($('br-confirm-id').value);
  const qteRecue = parseFloat($('br-confirm-qte-recue').value);
  const prix     = parseFloat($('br-confirm-prix').value || 0);
  const notes    = $('br-confirm-notes').value || null;
  const lotNum   = $('br-confirm-lot')?.value?.trim() || null;
  const dateExp  = $('br-confirm-exp')?.value || null;

  console.log('[submitConfirmerReception] START');
  console.log('[submitConfirmerReception] brId:', brId);
  console.log('[submitConfirmerReception] qteRecue:', qteRecue);
  console.log('[submitConfirmerReception] prix:', prix);
  console.log('[submitConfirmerReception] notes:', notes);

  if (!qteRecue || qteRecue <= 0) { 
    console.error('[submitConfirmerReception] Invalid qteRecue:', qteRecue);
    toast('Quantité reçue requise', 'err'); 
    return; 
  }
  if (prix <= 0) { 
    console.error('[submitConfirmerReception] Invalid prix:', prix);
    toast('Prix unitaire requis', 'err'); 
    return; 
  }

  try {
    const confirmData = {
      quantite_recue: qteRecue,
      prix_unitaire: prix,
      notes: notes,
      lot_numero: lotNum,
      date_expiration: dateExp
    };
    
    console.log('[submitConfirmerReception] Sending confirmData:', confirmData);
    const res = await api(`/api/achats/br/${brId}/confirmer`, 'PUT', confirmData);
    console.log('[submitConfirmerReception] API response:', res);
    console.log('[submitConfirmerReception] is_partial:', res.is_partial);
    console.log('[submitConfirmerReception] remaining_quantity:', res.remaining_quantity);
    console.log('[submitConfirmerReception] new_br_numero:', res.new_br_numero);
    
    toast(res.message + ' ✓');
    closeModal('m-br-confirm');
    
    console.log('[submitConfirmerReception] Reloading data...');
    loadDA(); 
    loadBR(); 
    loadBC();
    console.log('[submitConfirmerReception] Data reloaded');
    
    if (window.pageLoaders?.dashboard) {
      console.log('[submitConfirmerReception] Reloading dashboard');
      window.pageLoaders.dashboard();
    }
    
    console.log('[submitConfirmerReception] COMPLETE');
  } catch (e) { 
    console.error('[submitConfirmerReception] ERROR:', e);
    toast(e.message, 'err'); 
  }
}

// ── BC ────────────────────────────────────────────────────
// [OLD VERSION - REPLACED BY FILTERED VERSION BELOW]
async function _oldLoadBC_DEPRECATED() {
  try {
    const [bcs, das, fourns] = await Promise.all([
      api('/api/achats/bc'), api('/api/achats/da'), api('/api/fournisseurs')
    ]);

    // Populate fournisseur dropdown
    if (fourns && $('bc-four')) {
      $('bc-four').innerHTML = '<option value="">— Sélectionner fournisseur —</option>' +
        fourns.map(f => `<option value="${escapeHtml(f.nom)}">${escapeHtml(f.nom)}${f.ville ? ' · ' + escapeHtml(f.ville) : ''}</option>`).join('');
    }

    // Populate DA — only APPROVED
    if (das && $('bc-da')) {
      $('bc-da').innerHTML = '<option value="">— DA liée (optionnel) —</option>' +
        das.filter(d => d.statut === 'APPROVED')
           .map(d => `<option value="${d.id}">${escapeHtml(d.da_numero)} — ${escapeHtml(d.description.slice(0, 30))} (${d.quantite} ${escapeHtml(d.unite)})</option>`)
           .join('');
    }

    $('bc-tb').innerHTML = (bcs || []).length === 0 ? empty(7) : bcs.map(bc => {
      const badge = {
        DRAFT: 'b-draft',
        ENVOYE: 'b-approved',
        ANNULE: 'b-cancelled',
      }[bc.statut] || 'b-draft';

      return `<tr>
        <td><span class="of-num">${escapeHtml(bc.bc_numero)}</span></td>
        <td>${escapeHtml(bc.fournisseur)}</td>
        <td style="font-size:10px;color:var(--muted)">${escapeHtml(bc.da_numero || '—')}</td>
        <td style="font-family:'IBM Plex Mono',monospace;font-size:10px">${bc.montant_ht || 0} TND HT</td>
        <td style="font-family:'IBM Plex Mono',monospace;font-size:10px">${bc.montant_ttc || 0} TND TTC</td>
        <td><span class="badge ${badge}">${bc.statut}</span></td>
        <td style="display:flex;gap:3px">
          <button class="btn btn-ghost btn-sm" onclick="const token = localStorage.getItem('token'); window.open('/api/achats/bc/${bc.id}/pdf?token=' + encodeURIComponent(token), '_blank')">🖨️</button>
          <select class="fbtn" onchange="updateBC(${bc.id},this.value)" style="font-size:9px">
            <option value="">Statut</option>
            <option value="ENVOYE">Envoyé</option>
            <option value="RECU_PARTIEL">Reçu partiel</option>
            <option value="RECU">Reçu</option>
            <option value="ANNULE">Annulé</option>
          </select>
        </td>
      </tr>`;
    }).join('');

  } catch (e) { toast('Erreur BC: ' + e.message, 'err'); }
}

// BC line management
function addBCLine() {
  const container = $('bc-lines');
  if (!container) return;
  const lineId = Date.now();
  const html = `
    <div class="bc-line-row" id="bcline-${lineId}" style="display:flex;gap:.5rem;margin-bottom:.5rem;align-items:flex-start;background:var(--bg3);border:1px solid var(--border);border-radius:4px;padding:.5rem">
      <div style="flex:1">
        <select class="bc-materiau-sel" data-lineid="${lineId}" style="width:100%;background:var(--bg2);border:1px solid var(--border);border-radius:4px;padding:4px 6px;font-size:11px;color:var(--text)">
          <option value="">— Sélectionner matériau —</option>
        </select>
      </div>
      <div style="width:80px">
        <input type="text" class="bc-desc" placeholder="Description" style="width:100%;background:var(--bg2);border:1px solid var(--border);border-radius:4px;padding:4px 6px;font-size:11px;color:var(--text)">
      </div>
      <div style="width:70px">
        <input type="number" class="bc-qty" placeholder="Qté" min="0.001" step="0.001" value="1" style="width:100%;background:var(--bg2);border:1px solid var(--border);border-radius:4px;padding:4px 6px;font-size:11px;color:var(--text)">
      </div>
      <div style="width:60px">
        <input type="text" class="bc-unite" placeholder="Unité" value="pcs" style="width:100%;background:var(--bg2);border:1px solid var(--border);border-radius:4px;padding:4px 6px;font-size:11px;color:var(--text)">
      </div>
      <button class="fbtn" style="color:var(--red);min-width:30px" onclick="removeBCLine('bcline-${lineId}')">✕</button>
    </div>`;
  container.insertAdjacentHTML('beforeend', html);
  
  // Load matériaux into the new select
  api('/api/materiaux').then(mats => {
    const sel = document.querySelector(`#bcline-${lineId} .bc-materiau-sel`);
    if (sel && mats) {
      sel.innerHTML = '<option value="">— Sélectionner matériau —</option>' +
        mats.map(m => `<option value="${m.id}|${escapeHtml(m.nom)}|${escapeHtml(m.unite)}">${escapeHtml(m.nom)} (${escapeHtml(m.unite)})</option>`).join('');
      sel.addEventListener('change', function() {
        if (this.value) {
          const [id, nom, unite] = this.value.split('|');
          const row = document.getElementById(`bcline-${lineId}`);
          if (!row.querySelector('.bc-desc').value) {
            row.querySelector('.bc-desc').value = nom;
          }
          row.querySelector('.bc-unite').value = unite;
        }
      });
    }
  });
}

function removeBCLine(lineId) {
  const el = document.getElementById(lineId);
  if (el) el.remove();
}

async function initBCModal() {
  // Load suppliers and DAs when BC modal is opened
  const [fourns, das] = await Promise.all([
    api('/api/fournisseurs'),
    api('/api/achats/da')
  ]);

  // Populate fournisseur dropdown
  if (fourns && $('bc-four')) {
    $('bc-four').innerHTML = '<option value="">— Sélectionner fournisseur —</option>' +
      fourns.map(f => `<option value="${escapeHtml(f.nom)}">${escapeHtml(f.nom)}${f.ville ? ' · ' + escapeHtml(f.ville) : ''}</option>`).join('');
  }

  // Populate DA dropdown - only APPROVED DAs
  if (das && $('bc-da')) {
    $('bc-da').innerHTML = '<option value="">— Aucun —</option>' +
      (das || [])
        .filter(d => d.statut === 'APPROVED')
        .map(d => `<option value="${d.id}">${escapeHtml(d.numero)} — ${escapeHtml(d.description.slice(0, 30))} (${d.quantite} ${escapeHtml(d.unite)})</option>`)
        .join('');
  }
}

async function initDAModal() {
  // Load materiaux, DAs, and OFs when DA modal is opened
  const [mats, ofs, ops] = await Promise.all([
    api('/api/materiaux'),
    api('/api/of?limit=500'),
    api('/api/operateurs')
  ]);

  // Populate materiau dropdown
  if (mats && $('da-mat')) {
    $('da-mat').innerHTML = '<option value="">— Aucun —</option>' +
      mats.map(m => `<option value="${m.id}">${escapeHtml(m.nom)} (stock: ${m.stock_actuel} ${escapeHtml(m.unite)})</option>`).join('');
  }

  // Populate OF dropdown
  if (ofs && $('da-of')) {
    $('da-of').innerHTML = '<option value="">— Aucun —</option>' +
      ofs.map(o => `<option value="${o.id}">${escapeHtml(o.numero)} — ${escapeHtml(o.produit_nom)}</option>`).join('');
  }

  // Populate demandeur dropdown
  if (ops && $('da-demandeur')) {
    $('da-demandeur').innerHTML = '<option value="">— Aucun —</option>' +
      ops.map(o => `<option value="${o.id}">${escapeHtml(o.prenom)} ${escapeHtml(o.nom)}</option>`).join('');
  }
}

async function initBRModal() {
  // Load BCs when BR modal is opened
  const bcs = await api('/api/achats/bc');

  // Populate BC dropdown
  if (bcs && $('br-bc')) {
    $('br-bc').innerHTML = '<option value="">— Sélectionner BC —</option>' +
      (bcs || []).map(b => `<option value="${b.id}">${escapeHtml(b.numero)} — ${escapeHtml(b.fournisseur)} (${b.statut})</option>`).join('');
    
    // Attach change handler to load BC lines
    $('br-bc').onchange = () => loadBCLines();
  }
}

async function saveBC() {
  const four = $('bc-four')?.value;
  if (!four) { toast('Fournisseur requis', 'err'); return; }

  // Collect lines
  const lines = [];
  document.querySelectorAll('#bc-lines .bc-line-row').forEach(row => {
    const matSel = row.querySelector('.bc-materiau-sel').value;
    const desc = row.querySelector('.bc-desc').value;
    const qty = parseFloat(row.querySelector('.bc-qty').value);
    const unite = row.querySelector('.bc-unite').value;
    
    if (!matSel && !desc) return; // Skip empty lines
    const [matId] = matSel ? matSel.split('|') : [null];
    
    lines.push({
      materiau_id: matId ? parseInt(matId) : null,
      description: desc || null,
      quantite: qty || 0,
      unite: unite || 'pcs'
    });
  });

  if (lines.length === 0) { toast('Ajouter au moins une ligne', 'err'); return; }

  try {
    const res = await api('/api/achats/bc', 'POST', {
      fournisseur: four,
      da_id:       $('bc-da')?.value   ? parseInt($('bc-da').value)   : null,
      notes:       $('bc-notes')?.value || null,
      date_livraison_prevue: $('bc-livraison')?.value || null,
      lignes:      lines
    });
    toast(`${res.bc_numero} créé ✓`); closeModal('m-bc'); loadBC();
  } catch (e) { toast(e.message, 'err'); }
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

// ── BR ────────────────────────────────────────────────────
// [OLD VERSION - REPLACED BY FILTERED VERSION BELOW]
async function _oldLoadBR_DEPRECATED() {
  try {
    const brs = await api('/api/achats/br');

    $('br-tb').innerHTML = (brs || []).length === 0 ? empty(7) : brs.map(br => {
      const badge = {
        EN_ATTENTE: 'b-draft',
        PARTIEL:    'b-inprogress',
        COMPLET:    'b-completed',
        ANNULE:     'b-cancelled'
      }[br.statut] || 'b-draft';

      const statutLabel = {
        EN_ATTENTE: 'En attente',
        PARTIEL:    'Partiel',
        COMPLET:    'Complet',
        ANNULE:     'Annulé'
      }[br.statut] || br.statut;

      return `<tr>
        <td><span class="of-num">${escapeHtml(br.br_numero)}</span></td>
        <td style="font-size:10px;color:var(--accent)">${escapeHtml(br.bc_numero || '—')}</td>
        <td>${escapeHtml(br.fournisseur || '—')}</td>
        <td style="font-family:'IBM Plex Mono',monospace;font-size:10px">${br.quantite_recue || 0} / ${br.quantite_commandee || 0} ${escapeHtml(br.unite || '')}</td>
        <td style="font-family:'IBM Plex Mono',monospace;font-size:10px">${br.montant_total || 0} TND</td>
        <td><span class="badge ${badge}">${statutLabel}</span></td>
        <td style="display:flex;gap:3px">
          ${br.statut !== 'COMPLET' && br.statut !== 'ANNULE'
            ? `<button class="btn btn-ghost btn-sm" onclick="confirmerReception(${br.id},'${escapeJs(br.br_numero)}')" title="Confirmer réception">✓ Réceptionner</button>`
            : ''}
          <button class="btn btn-ghost btn-sm" onclick="const token = localStorage.getItem('token'); window.open('/api/achats/br/${br.id}/pdf?token=' + encodeURIComponent(token), '_blank')" title="Imprimer BR">🖨️</button>
        </td>
      </tr>`;
    }).join('');

  } catch (e) { toast('Erreur BR: ' + e.message, 'err'); }
}

function loadBCLines() {
  const bcId = parseInt($('br-bc')?.value);
  if (!bcId) {
    $('br-lines').innerHTML = '';
    return;
  }

  api('/api/achats/bc').then(bcs => {
    const bc = (bcs || []).find(b => b.id === bcId);
    if (!bc || !bc.lignes) {
      $('br-lines').innerHTML = '<span style="color:var(--muted);font-size:11px">— Aucune ligne disponible —</span>';
      return;
    }

    const html = `<div style="font-family:'IBM Plex Mono',monospace;font-size:9px;color:var(--muted);margin-bottom:.5rem;text-transform:uppercase;letter-spacing:1px">Lignes du BC — ${escapeHtml(bc.bc_numero)}</div>
      <div style="background:var(--bg3);border:1px solid var(--border);border-radius:4px;padding:.5rem">
        ${bc.lignes.map((ligne, idx) => `
          <div class="br-line-item" data-ligne-idx="${idx}" style="display:flex;gap:.5rem;margin-bottom:.5rem;align-items:flex-start;background:var(--bg2);border:1px solid var(--border);border-radius:4px;padding:.5rem">
            <div style="flex:1">
              <div style="font-size:10px;color:var(--muted);margin-bottom:2px">Matériau / Description</div>
              <div style="font-size:11px;color:var(--text);font-weight:600">${escapeHtml(ligne.materiau_nom || ligne.description || '—')}</div>
            </div>
            <div style="width:80px">
              <div style="font-size:10px;color:var(--muted);margin-bottom:2px">Qté cmd</div>
              <input type="number" class="br-qte-cmd" value="${ligne.quantite}" disabled style="width:100%;background:var(--bg3);border:1px solid var(--border);border-radius:4px;padding:4px 6px;font-size:10px;color:var(--text);font-family:'IBM Plex Mono',monospace;opacity:.6">
            </div>
            <div style="width:90px">
              <div style="font-size:10px;color:var(--muted);margin-bottom:2px">Qté reçue</div>
              <input type="number" class="br-qte-recue" value="${ligne.quantite}" min="0" step="0.001" style="width:100%;background:var(--bg2);border:1px solid var(--green);border-radius:4px;padding:4px 6px;font-size:10px;color:var(--text);font-family:'IBM Plex Mono',monospace;font-weight:600">
            </div>
            <div style="width:100px">
              <div style="font-size:10px;color:var(--muted);margin-bottom:2px">Prix unit. HT</div>
              <input type="number" class="br-prix" min="0" step="0.001" value="${ligne.prix_unitaire || 0}" style="width:100%;background:var(--bg2);border:1px solid var(--border);border-radius:4px;padding:4px 6px;font-size:10px;color:var(--text);font-family:'IBM Plex Mono',monospace">
            </div>
            <div style="width:80px">
              <div style="font-size:10px;color:var(--muted);margin-bottom:2px">Total HT</div>
              <input type="number" disabled value="${(parseFloat(ligne.quantite || 0) * (parseFloat(ligne.prix_unitaire || 0))).toFixed(3)}" style="width:100%;background:var(--bg3);border:1px solid var(--border);border-radius:4px;padding:4px 6px;font-size:10px;color:var(--accent);font-family:'IBM Plex Mono',monospace;opacity:.7;font-weight:600">
            </div>
          </div>
        `).join('')}
      </div>`;
    $('br-lines').innerHTML = html;
  });
}

async function saveBR() {
  const bcId = parseInt($('br-bc')?.value);
  const date = $('br-date')?.value;
  const statut = $('br-statut')?.value || 'COMPLET';
  const notes = $('br-notes')?.value || null;

  if (!bcId || !date) { toast('BC et Date requis', 'err'); return; }

  // Collect line items with prices
  const lignes = [];
  document.querySelectorAll('#br-lines .br-line-item').forEach(item => {
    const qteRecue = parseFloat(item.querySelector('.br-qte-recue').value);
    const prix = parseFloat(item.querySelector('.br-prix').value || 0);
    lignes.push({
      quantite_recue: qteRecue || 0,
      prix_unitaire: prix || 0
    });
  });

  try {
    const res = await api('/api/achats/br', 'POST', {
      bc_id:  bcId,
      date_reception: date,
      statut: statut,
      notes:  notes,
      lignes: lignes
    });
    toast(`${res.br_numero} créé ✓`); closeModal('m-br'); loadBR();
  } catch (e) { toast(e.message, 'err'); }
}


// ── DataTable instances ───────────────────────────────────

let _daDT = null, _bcDT = null, _brDT = null;

const DA_BADGE = { PENDING:'b-draft', CREATION:'b-draft', SOUMIS:'b-draft', APPROVED:'b-approved', APPROUVE:'b-approved', REJECTED:'b-cancelled', REFUSE:'b-cancelled', ORDERED:'b-inprogress', RECEIVED:'b-completed', ANNULE:'b-urgent' };
const BC_BADGE = { CREATION:'b-draft', SOUMIS:'b-draft', PENDING:'b-draft', APPROUVE:'b-inprogress', ENVOYE:'b-inprogress', RECEP_PARTIELLE:'b-inprogress', RECEP_COMPLETE:'b-completed', CANCELLED:'b-urgent', ANNULE:'b-urgent' };
const BR_BADGE = { EN_ATTENTE:'b-draft', PARTIEL:'b-inprogress', COMPLET:'b-completed', CANCELLED:'b-urgent', REFUSE:'b-cancelled' };

const _DA_STATUT_LABEL = { PENDING:'En attente', CREATION:'En attente', SOUMIS:'Soumis', APPROVED:'Approuvée', APPROUVE:'Approuvée', REJECTED:'Rejetée', REFUSE:'Refusée', ORDERED:'Commandée', RECEIVED:'Reçue', ANNULE:'Annulée' };
const _BC_STATUT_LABEL = { DRAFT:'Brouillon', CREATION:'Brouillon', ENVOYE:'Envoyé', RECU:'Reçu', RECU_PARTIEL:'Partiel', ANNULE:'Annulé' };
const _BR_STATUT_LABEL = { EN_ATTENTE:'En attente', PARTIEL:'Partiel', COMPLET:'Complet', ANNULE:'Annulé' };

async function _daBulkAction(action, rows) {
  const ids = rows.map(r => r.id);
  const count = ids.length;
  const labels = { approve: 'Approuver', reject: 'Rejeter', cancel: 'Annuler' };

  if (!confirm(`${labels[action]} ${count} demande${count > 1 ? 's' : ''} sélectionnée${count > 1 ? 's' : ''} ?`)) return;

  if (action === 'approve') {
    const withSupplier    = ids.filter(id =>  window._daCache?.[id]?.fournisseur_id);
    const withoutSupplier = ids.filter(id => !window._daCache?.[id]?.fournisseur_id);
    if (withoutSupplier.length > 0 && withSupplier.length === 0) {
      toast(`Toutes les DA sélectionnées n'ont pas de fournisseur — ajoutez-en un avant d'approuver`, 'err');
      return;
    }
    if (withoutSupplier.length > 0) {
      const nums = withoutSupplier.map(id => window._daCache?.[id]?.numero || id).join(', ');
      if (!confirm(`${withoutSupplier.length} DA sans fournisseur seront ignorées (${nums}).\nApprouver les ${withSupplier.length} autres ?`)) return;
    }
    try {
      const res = await api('/api/achats/da/bulk-approve', 'POST', { ids: withSupplier });
      const ok  = (res.results || []).filter(r => r.ok).length;
      const ko  = withSupplier.length - ok;
      const skipped = withoutSupplier.length;
      toast(`${ok} DA approuvées${ko ? ` — ${ko} échecs` : ''}${skipped ? ` — ${skipped} ignorées (sans fournisseur)` : ''} ✓`);
    } catch(e) { toast(e.message, 'err'); }
  } else {
    const statut = action === 'reject' ? 'REJECTED' : 'CANCELLED';
    let ok = 0;
    for (const id of ids) {
      try { await api(`/api/achats/da/${id}`, 'PUT', { statut }); ok++; }
      catch(_) {}
    }
    toast(`${ok} DA ${action === 'reject' ? 'rejetées' : 'annulées'} ✓`);
  }
  _daDT = null;
  loadDA();
}

function _initDaDT() {
  if (_daDT) return;
  _daDT = new DataTable('da-dt', {
    columns: [
      { key: 'numero', label: 'N° DA', sortable: true, width: '100px', render: d => `<span class="of-num">${escapeHtml(d.numero)}</span>` },
      { key: 'description', label: 'Description', sortable: true },
      { key: 'materiau_nom', label: 'Matériau', sortable: true, render: d => escapeHtml(d.materiau_nom || '—') },
      { key: 'quantite', label: 'Qté', sortable: true, type: 'number', width: '60px', render: d => `<span style="text-align:right;display:block">${d.quantite}</span>` },
      { key: 'urgence', label: 'Urgence', sortable: true, width: '80px', render: d => d.urgence === 'URGENT' ? '<span class="badge b-urgent">URGENT</span>' : '<span class="badge b-draft">NORMAL</span>' },
      { key: 'statut', label: 'Statut', sortable: true, width: '100px', render: d => `<span class="badge ${DA_BADGE[d.statut] || 'b-draft'}">${escapeHtml(_DA_STATUT_LABEL[d.statut] || d.statut)}</span>` },
      { key: 'demandeur_name', label: 'Demandeur', sortable: true, render: d => escapeHtml(d.demandeur_name || '—') },
      { key: 'date_demande', label: 'Date', sortable: true, type: 'date', width: '90px', render: d => `<span style="font-size:10px">${d.date_demande ? new Date(d.date_demande).toLocaleDateString('fr-FR') : '—'}</span>` },
      {
        key: '_actions', label: '', width: '100px',
        render: d => `<div style="display:flex;gap:3px;flex-wrap:wrap">
          ${['DRAFT','PENDING','CREATION','SOUMIS'].includes(d.statut) ? `<button class="fbtn" style="color:var(--green)" onclick="updateDA(${d.id},'APPROVED')" title="Approuver">✓</button><button class="fbtn" style="color:var(--red)" onclick="updateDA(${d.id},'REJECTED')" title="Rejeter">✕</button>` : ''}
          ${!['CANCELLED','RECEIVED','ORDERED','APPROVED','APPROUVE','REJECTED','REFUSE','ANNULE'].includes(d.statut) ? `<button class="fbtn" style="color:var(--accent)" onclick="cancelDA(${d.id},'${escapeJs(d.numero)}','${escapeJs((d.description||''))}','${d.statut}')" title="Annuler">◌</button>` : ''}
          <button class="fbtn" onclick="editDA(${d.id})" title="Éditer">✎</button>
          <button class="fbtn" style="color:var(--red)" onclick="deleteDA(${d.id})" title="Supprimer">🗑</button>
        </div>`
      },
    ],
    idKey:'id', selectable:true, exportable:true, searchable:true, columnFilters:true,
    exportFilename:'demandes_achat', storageKey:'da', emptyMsg:'Aucune demande d\'achat',
    bulkActions: [
      { key: 'approve', label: '✓ Approuver', cls: 'dt-bulk-btn-default' },
      { key: 'reject',  label: '✕ Rejeter',   cls: 'dt-bulk-btn-danger'  },
      { key: 'cancel',  label: '◌ Annuler',   cls: 'dt-bulk-btn-danger'  },
    ],
    onBulkAction: _daBulkAction,
    expandRender: d => {
      const bc = d.bc || {};
      const hasBc = !!bc.bc_numero;
      return `<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:1.25rem">
        <div>
          <div style="font-size:9px;font-weight:700;color:var(--muted);text-transform:uppercase;letter-spacing:.8px;margin-bottom:.5rem">DÉTAILS</div>
          ${d.materiau_nom ? `<div style="font-size:11px;margin-bottom:4px">📦 ${escapeHtml(d.materiau_nom)} — <strong>${d.quantite} ${escapeHtml(d.unite||'pcs')}</strong></div>` : ''}
          ${d.of_numero    ? `<div style="font-size:11px;margin-bottom:4px">🏭 OF: <span style="font-family:'IBM Plex Mono',monospace">${escapeHtml(d.of_numero)}</span></div>` : ''}
          ${d.demandeur_name ? `<div style="font-size:11px;margin-bottom:4px">👤 ${escapeHtml(d.demandeur_name)}</div>` : ''}
          ${d.notes ? `<div style="font-size:10px;color:var(--muted);border-left:2px solid var(--border);padding-left:.5rem;margin-top:.4rem;font-style:italic">${escapeHtml(d.notes)}</div>` : ''}
        </div>
        <div>
          <div style="font-size:9px;font-weight:700;color:var(--muted);text-transform:uppercase;letter-spacing:.8px;margin-bottom:.5rem">CHAÎNE D'ACHAT</div>
          <div style="display:flex;align-items:center;gap:.5rem;flex-wrap:wrap">
            <div style="display:flex;flex-direction:column;align-items:center;gap:3px">
              <span style="font-size:9px;color:var(--muted)">DA</span>
              <span class="of-num" style="font-size:9px">${escapeHtml(d.numero)}</span>
              <span class="badge ${DA_BADGE[d.statut]||'b-draft'}" style="font-size:8px">${escapeHtml(_DA_STATUT_LABEL[d.statut]||d.statut)}</span>
            </div>
            <span style="color:var(--muted);font-size:14px">→</span>
            <div style="display:flex;flex-direction:column;align-items:center;gap:3px">
              <span style="font-size:9px;color:var(--muted)">BC</span>
              <span class="of-num" style="font-size:9px">${hasBc ? escapeHtml(bc.bc_numero) : '—'}</span>
              ${hasBc ? `<span class="badge ${BC_BADGE[bc.statut]||'b-draft'}" style="font-size:8px">${escapeHtml(_BC_STATUT_LABEL[bc.statut]||bc.statut)}</span>` : '<span style="font-size:9px;color:var(--muted)">Non créé</span>'}
            </div>
            <span style="color:var(--muted);font-size:14px">→</span>
            <div style="display:flex;flex-direction:column;align-items:center;gap:3px">
              <span style="font-size:9px;color:var(--muted)">BR</span>
              <span class="of-num" style="font-size:9px">${escapeHtml(bc.br_numero || '—')}</span>
              ${bc.br_statut ? `<span class="badge ${BR_BADGE[bc.br_statut]||'b-draft'}" style="font-size:8px">${_BR_STATUT_LABEL[bc.br_statut]||bc.br_statut}</span>` : '<span style="font-size:9px;color:var(--muted)">Non créé</span>'}
            </div>
          </div>
        </div>
        <div style="display:flex;align-items:flex-start;justify-content:flex-end">
          <button class="btn" onclick="editDA(${d.id})" style="font-size:11px;padding:.3rem .7rem">✎ Modifier</button>
        </div>
      </div>`;
    },
  });
}

function _initBcDT() {
  if (_bcDT) return;
  _bcDT = new DataTable('bc-dt', {
    columns: [
      { key: 'numero', label: 'N° BC', sortable: true, width: '100px', render: b => `<span class="of-num">${escapeHtml(b.numero)}</span>` },
      { key: 'fournisseur', label: 'Fournisseur', sortable: true },
      { key: 'montant_ht', label: 'Montant HT', sortable: true, type: 'number', width: '100px', render: b => `<span style="font-family:'IBM Plex Mono',monospace;font-size:10px;color:var(--accent)">${parseFloat(b.montant_ht||0).toFixed(3)}</span>` },
      { key: 'total_ttc', label: 'Total TTC', sortable: true, type: 'number', width: '100px', render: b => `<span style="font-family:'IBM Plex Mono',monospace;font-size:10px;font-weight:600">${parseFloat(b.total_ttc||0).toFixed(3)}</span>` },
      { key: 'statut', label: 'Statut', sortable: true, width: '100px', render: b => `<span class="badge ${BC_BADGE[b.statut] || 'b-draft'}">${escapeHtml(_BC_STATUT_LABEL[b.statut]||b.statut)}</span>` },
      {
        key: 'date_livraison_prevue', label: 'Livraison', sortable: true, type: 'date', width: '100px',
        render: b => {
          if (!b.date_livraison_prevue) return '<span style="color:var(--muted);font-size:10px">—</span>';
          const today = new Date(); today.setHours(0,0,0,0);
          const due = new Date(b.date_livraison_prevue);
          const isOverdue = due < today && !['RECU','ANNULE'].includes(b.statut);
          const diff = Math.round((due - today) / 86400000);
          const label = isOverdue ? `⚠ ${Math.abs(diff)}j dépassé` : (diff === 0 ? 'Aujourd\'hui' : `J-${diff}`);
          return `<span style="font-size:10px;color:${isOverdue ? 'var(--red)' : diff <= 3 && !['RECU','ANNULE'].includes(b.statut) ? 'var(--yellow,#f59e0b)' : 'var(--muted)'}">${due.toLocaleDateString('fr-FR')}<br><span style="font-size:9px">${label}</span></span>`;
        }
      },
      { key: 'da_numero', label: 'DA', width: '75px', render: b => b.da_numero ? `<span style="font-family:'IBM Plex Mono',monospace;font-size:9px">${escapeHtml(b.da_numero)}</span>` : '—' },
      { key: 'date_commande', label: 'Commandé', sortable: true, type: 'date', width: '85px', render: b => `<span style="font-size:10px">${b.date_commande ? new Date(b.date_commande).toLocaleDateString('fr-FR') : '—'}</span>` },
      {
        key: '_actions', label: '', width: '115px',
        render: b => `<div style="display:flex;gap:3px;flex-wrap:wrap">
          ${['DRAFT','PENDING','CREATION','SOUMIS'].includes(b.statut) ? `<button class="fbtn" style="color:var(--green)" onclick="updateBC(${b.id},'ENVOYE')" title="Envoyer">✓ Envoyer</button>` : ''}
          ${!['CANCELLED','RECEIVED','RECEP_COMPLETE','ANNULE'].includes(b.statut) ? `<button class="fbtn" style="color:var(--accent)" onclick="cancelBC(${b.id},'${escapeJs(b.numero)}','${escapeJs((b.fournisseur||''))}','${b.statut}')" title="Annuler">◌</button>` : ''}
          <button class="fbtn" onclick="printBC(${b.id},'${escapeJs(b.numero)}')" title="Imprimer">🖨</button>
          <button class="fbtn" onclick="editBC(${b.id})" title="Éditer">✎</button>
          <button class="fbtn" style="color:var(--muted)" onclick="openTracePanel('BC',${b.id},'${escapeJs(b.numero)}')" title="Traçabilité">🔗</button>
          <button class="fbtn" style="color:var(--red)" onclick="deleteBC(${b.id})" title="Supprimer">🗑</button>
        </div>`
      },
    ],
    idKey:'id', selectable:false, exportable:true, searchable:true, columnFilters:true,
    exportFilename:'bons_commande', storageKey:'bc', emptyMsg:'Aucun bon de commande',
    expandRender: b => {
      const today = new Date(); today.setHours(0,0,0,0);
      const due = b.date_livraison_prevue ? new Date(b.date_livraison_prevue) : null;
      const diff = due ? Math.round((due - today) / 86400000) : null;
      const isOverdue = due && due < today && !['RECU','ANNULE'].includes(b.statut);
      const lignes = b.lignes || [];
      return `<div style="display:grid;grid-template-columns:1fr 1fr;gap:1.25rem">
        <div>
          <div style="font-size:9px;font-weight:700;color:var(--muted);text-transform:uppercase;letter-spacing:.8px;margin-bottom:.5rem">LIGNES DE COMMANDE</div>
          ${lignes.length === 0 ? '<span style="font-size:10px;color:var(--muted)">Aucune ligne</span>' :
            `<table style="width:100%;font-size:10px;border-collapse:collapse">
              <thead><tr style="color:var(--muted);border-bottom:1px solid var(--border)">
                <th style="text-align:left;padding:2px 4px;font-weight:600">Désignation</th>
                <th style="text-align:right;padding:2px 4px;font-weight:600">Qté</th>
                <th style="text-align:left;padding:2px 4px;font-weight:600">Unité</th>
              </tr></thead>
              <tbody>${lignes.map(l => `<tr style="border-bottom:1px solid var(--border)">
                <td style="padding:3px 4px">${escapeHtml(l.description || l.materiau_nom || '—')}</td>
                <td style="padding:3px 4px;text-align:right;font-family:'IBM Plex Mono',monospace">${l.quantite}</td>
                <td style="padding:3px 4px;color:var(--muted)">${escapeHtml(l.unite||'pcs')}</td>
              </tr>`).join('')}</tbody>
            </table>`
          }
        </div>
        <div>
          <div style="font-size:9px;font-weight:700;color:var(--muted);text-transform:uppercase;letter-spacing:.8px;margin-bottom:.5rem">INFORMATIONS</div>
          <div style="font-size:11px;display:flex;flex-direction:column;gap:.3rem">
            <div>🏢 <strong>${escapeHtml(b.fournisseur)}</strong></div>
            ${b.da_numero ? `<div style="font-size:10px">📋 DA: <span style="font-family:'IBM Plex Mono',monospace">${escapeHtml(b.da_numero)}</span></div>` : ''}
            ${due ? `<div style="font-size:10px;color:${isOverdue ? 'var(--red)' : diff <= 3 ? 'var(--yellow,#f59e0b)' : 'inherit'}">
              ${isOverdue ? '⚠' : '📅'} Livraison prévue: <strong>${due.toLocaleDateString('fr-FR')}</strong>
              ${isOverdue ? ` — <span style="color:var(--red)">${Math.abs(diff)} jour(s) de retard</span>` : diff === 0 ? ' — <strong>Aujourd\'hui</strong>' : ` — dans ${diff} jour(s)`}
            </div>` : ''}
            <div style="margin-top:.3rem">
              <span class="badge ${BC_BADGE[b.statut]||'b-draft'}">${escapeHtml(_BC_STATUT_LABEL[b.statut]||b.statut)}</span>
              ${isOverdue ? '<span class="badge b-urgent" style="margin-left:4px">EN RETARD</span>' : ''}
            </div>
            ${b.notes ? `<div style="font-size:10px;color:var(--muted);border-left:2px solid var(--border);padding-left:.5rem;font-style:italic">${escapeHtml(b.notes)}</div>` : ''}
          </div>
          <div style="margin-top:.75rem;display:flex;gap:.4rem">
            <button class="btn" onclick="editBC(${b.id})" style="font-size:11px;padding:.3rem .7rem">✎ Modifier</button>
            <button class="btn btn-ghost" onclick="printBC(${b.id},'${escapeJs(b.numero)}')" style="font-size:11px;padding:.3rem .7rem">🖨 Imprimer</button>
          </div>
        </div>
      </div>`;
    },
  });
}

function _initBrDT() {
  if (_brDT) return;
  _brDT = new DataTable('br-dt', {
    columns: [
      { key: 'numero', label: 'N° BR', sortable: true, width: '100px', render: r => `<span class="of-num">${escapeHtml(r.numero)}</span>` },
      { key: 'bc_numero', label: 'BC lié', sortable: true, width: '90px', render: r => escapeHtml(r.bc_numero || '—') },
      { key: 'fournisseur', label: 'Fournisseur', sortable: true },
      {
        key: '_qte', label: 'Qté reçue / cmd', width: '120px',
        render: r => {
          const qteCmd   = (r.lignes || []).reduce((s, l) => s + parseFloat(l.quantite_commandee || 0), 0);
          const qteRecue = (r.lignes || []).reduce((s, l) => s + parseFloat(l.quantite_recue || 0), 0);
          const unite    = r.lignes?.[0]?.unite || '';
          return `<span style="font-family:'IBM Plex Mono',monospace;font-size:10px">${qteRecue} / ${qteCmd} ${unite}</span>`;
        }
      },
      { key: 'statut', label: 'Statut', sortable: true, width: '110px', render: r => `<span class="badge ${BR_BADGE[r.statut] || 'b-draft'}">${r.statut}</span>${r.litige ? `<div style="font-size:9px;color:#F59E0B" title="${escapeHtml(r.litige_motif || '')}">⚠ litige</div>` : ''}${r.fa_id ? '<div style="font-size:9px;color:var(--green)">facturé</div>' : ''}` },
      { key: 'date_reception', label: 'Date Réception', sortable: true, type: 'date', width: '110px', render: r => `<span style="font-size:10px">${r.date_reception ? new Date(r.date_reception).toLocaleDateString('fr-FR') : '—'}</span>` },
      {
        key: '_actions', label: t('col.actions'), width: '130px',
        render: r => `<div style="display:flex;gap:3px;flex-wrap:wrap">
          ${r.statut === 'EN_ATTENTE' ? `<button class="fbtn" style="color:var(--green)" onclick="confirmerReception(${r.id},'${escapeJs(r.numero)}')" title="Confirmer réception">✓ Réceptionner</button>` : ''}
          ${['COMPLET','PARTIEL'].includes(r.statut) && !r.fa_id && typeof afLitige === 'function'
            ? `<button class="fbtn" style="color:${r.litige ? 'var(--green)' : '#F59E0B'}" onclick="afLitige(${r.id},'${escapeJs(r.numero)}',${escapeHtml(!!r.litige)})" title="${escapeHtml(r.litige ? 'Lever le litige' : 'Contester auprès du fournisseur')}">${escapeHtml(r.litige ? '✓ Lever litige' : '⚠ Contester')}</button>` : ''}
          ${r.statut === 'PARTIEL' ? `<button class="fbtn" style="color:var(--muted);cursor:not-allowed" disabled title="Cascading BR">⏸ Partiel</button>` : ''}
          ${!['CANCELLED','COMPLET','ANNULE'].includes(r.statut) && r.statut !== 'PARTIEL' ? `<button class="fbtn" style="color:var(--accent)" onclick="cancelBR(${r.id},'${escapeJs(r.numero)}','${r.statut}')" title="Annuler">◌</button>` : ''}
          <button class="fbtn" onclick="editBR(${r.id})" title="Éditer">✎</button>
          <button class="fbtn" style="color:var(--muted)" onclick="openTracePanel('BR',${r.id},'${escapeJs(r.numero)}')" title="Traçabilité">🔗</button>
          <button class="fbtn" style="color:var(--red)" onclick="deleteBR(${r.id})" title="Supprimer">🗑</button>
        </div>`
      },
    ],
    idKey:'id', selectable:false, exportable:true, searchable:true, columnFilters:true,
    exportFilename:'bons_reception', storageKey:'br', emptyMsg:'Aucun bon de réception',
  });
}

// Enhanced loadDA with filtering
async function loadDA(queryString = '') {
  try {
    const params = new URLSearchParams(queryString);
    const search = params.get('search') || '';
    const statut = params.get('statut') || '';

    const das = await api('/api/achats/da') || [];
    window._daCache = Object.fromEntries(das.map(d => [d.id, d]));

    let filtered = das;
    if (search) {
      filtered = filtered.filter(d =>
        (d.numero && d.numero.toLowerCase().includes(search.toLowerCase())) ||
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
  _initDaDT();
  _daDT.render(das);
}

// Enhanced loadBC with filtering
async function loadBC(queryString = '') {
  try {
    const params = new URLSearchParams(queryString);
    const search = params.get('search') || '';
    const statut = params.get('statut') || '';
    
    const bcs = await api('/api/achats/bc') || [];
    let filtered = bcs;
    
    // Search in numero and fournisseur
    if (search) {
      const searchLower = search.toLowerCase();
      filtered = filtered.filter(b =>
        (b.numero && b.numero.toLowerCase().includes(searchLower)) ||
        (b.fournisseur && b.fournisseur.toLowerCase().includes(searchLower))
      );
    }
    
    // Filter by exact statut match
    if (statut) {
      filtered = filtered.filter(b => b.statut === statut);
    }
    
    renderBCTable(filtered);
  } catch(e) { toast('Erreur BC: ' + e.message, 'err'); }
}

function renderBCTable(bcs) {
  _initBcDT();
  _bcDT.render(bcs);
}

// Enhanced loadBR with filtering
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
  _initBrDT();
  _brDT.render(brs);
}

// ── Achats KPI strip ────────────────────────────────────────
let _achatsKpiData = null;
let _achatsKpiLoading = false;

async function _loadAchatsKPIs(containerId) {
  const el = $(containerId);
  if (!el) return;
  if (!_achatsKpiData && !_achatsKpiLoading) {
    _achatsKpiLoading = true;
    try { _achatsKpiData = await api('/api/analytics/achats'); } catch(_) {}
    _achatsKpiLoading = false;
  }
  if (!_achatsKpiData) return;
  const d = _achatsKpiData;
  const pip = d.pipeline || {};
  const overdue = d.overdue_bc || 0;
  const delai = d.delai_livraison || {};
  const stockH = d.stock_health || {};

  const depMois = (d.depenses_mensuelles || []).slice(-1)[0]?.montant || 0;
  const fmtTND = v => parseFloat(v||0).toLocaleString('fr-TN',{minimumFractionDigits:3,maximumFractionDigits:3});

  const kpis = {
    'da': [
      { label:'DA en attente', value: pip.da_pending || 0, icon:'📋', color: pip.da_pending > 0 ? 'var(--yellow,#f59e0b)' : 'var(--green)' },
      { label:'DA commandées', value: pip.da_ordered || 0, icon:'✅', color:'var(--green)' },
      { label:'Stock critique', value: stockH.critique || 0, icon:'⚠', color: stockH.critique > 0 ? 'var(--red)' : 'var(--green)' },
      { label:'Délai livraison moy.', value: delai.avg_days ? `${parseFloat(delai.avg_days).toFixed(1)} j` : '—', icon:'📅', color:'var(--accent)' },
    ],
    'bc': [
      { label:'BC envoyés', value: pip.bc_envoye || 0, icon:'📤', color:'var(--accent)' },
      { label:'BC en retard', value: overdue, icon:'⚠', color: overdue > 0 ? 'var(--red)' : 'var(--green)' },
      { label:'Dépenses ce mois', value: depMois > 0 ? fmtTND(depMois)+' TND' : '—', icon:'💰', color:'var(--accent)' },
      { label:'Délai livraison moy.', value: delai.avg_days ? `${parseFloat(delai.avg_days).toFixed(1)} j` : '—', icon:'🚚', color:'var(--muted)' },
    ],
    'br': [
      { label:'BR en attente', value: pip.br_attente || 0, icon:'📦', color: pip.br_attente > 0 ? 'var(--yellow,#f59e0b)' : 'var(--green)' },
      { label:'Dépenses ce mois', value: depMois > 0 ? fmtTND(depMois)+' TND' : '—', icon:'💰', color:'var(--accent)' },
      { label:'Stock OK', value: stockH.ok || 0, icon:'✅', color:'var(--green)' },
      { label:'Stock bas / critique', value: `${stockH.bas||0} / ${stockH.critique||0}`, icon:'📉', color: (stockH.bas||0)+(stockH.critique||0) > 0 ? 'var(--yellow,#f59e0b)' : 'var(--green)' },
    ],
  };

  const prefix = containerId.replace('-kpis','');
  const items = kpis[prefix] || [];
  el.innerHTML = items.map(k => `<div class="kpi-card" style="min-width:120px">
    <div class="kpi-icon">${k.icon}</div>
    <div class="kpi-value" style="color:${k.color}">${k.value}</div>
    <div class="kpi-label">${escapeHtml(k.label)}</div>
  </div>`).join('');
}

// ── Page Loaders ───────────────────────────────────────────
window.pageLoaders = window.pageLoaders || {};

window.pageLoaders['da'] = () => { _achatsKpiData = null; loadDA(); _loadAchatsKPIs('da-kpis'); };
window.pageLoaders['bc'] = () => { _achatsKpiData = null; loadBC(); _loadAchatsKPIs('bc-kpis'); };
window.pageLoaders['br'] = () => { _achatsKpiData = null; loadBR(); _loadAchatsKPIs('br-kpis'); };
window.pageLoaders['fa'] = () => { loadFA(); };

// Auto-fill the supplier from the chosen BC in the Facture Achat modal
function faBcChanged() {
  const sel = document.getElementById('fa-bc');
  const opt = sel && sel.options[sel.selectedIndex];
  const four = opt && opt.getAttribute('data-four');
  if (four && document.getElementById('fa-four')) document.getElementById('fa-four').value = four;
}


async function loadFA() {
  try {
    const [fas, bcs] = await Promise.all([
      api('/api/achats/fa'), api('/api/achats/bc')
    ]);

    // Populate BC select
    if (bcs && $('fa-bc')) {
      $('fa-bc').innerHTML = '<option value="">— Sélectionner BC —</option>' +
        bcs.map(b => `<option value="${b.id}" data-four="${escapeHtml(b.fournisseur || '')}">${escapeHtml(b.bc_numero)} — ${escapeHtml(b.fournisseur)} (${b.statut})</option>`).join('');
    }

    if (!$('fa-tb')) return;  // page not mounted
    if (typeof afLoadBRAFacturer === 'function') afLoadBRAFacturer();
    const _m = v => (Number(v) || 0).toLocaleString('fr-FR', { minimumFractionDigits: 3, maximumFractionDigits: 3 });
    const today = new Date().toISOString().slice(0, 10);
    $('fa-tb').innerHTML = (fas || []).length === 0 ? empty(6) : fas.map(fa => {
      const reste = (+fa.montant_ttc || 0) - (+fa.montant_paye || 0);
      const late = reste > 0.0005 && fa.date_echeance && String(fa.date_echeance).slice(0, 10) < today && !['PAYEE','ANNULEE','ANNULE'].includes(fa.statut);
      return `<tr>
        <td><span class="of-num">${escapeHtml(fa.fa_numero)}</span>${fa.numero_fournisseur ? `<div style="font-size:9px;color:var(--muted)">${escapeHtml(fa.numero_fournisseur)}</div>` : ''}</td>
        <td>${escapeHtml(fa.fournisseur || '—')}</td>
        <td style="font-size:10px;color:var(--accent)">${fa.source === 'BR' ? 'Réceptions' : (escapeHtml(fa.bc_numero || '') || ('Directe' + (fa.categorie ? ' · ' + escapeHtml(fa.categorie) : '')))}
          ${fa.date_echeance ? `<div style="font-size:9px;color:${late ? 'var(--red)' : 'var(--muted)'}">échéance ${String(fa.date_echeance).slice(0, 10)}${late ? ' ⚠' : ''}</div>` : ''}</td>
        <td style="font-family:'IBM Plex Mono',monospace;font-size:10px">${_m(fa.montant_ht)} HT<div style="font-weight:700">${_m(fa.montant_ttc)} TTC</div>
          ${(+fa.montant_paye || 0) > 0.0005 && fa.statut !== 'PAYEE' ? `<div style="font-size:9px;color:var(--red)">reste ${_m(reste)}</div>` : ''}
          ${+fa.montant_avoir ? `<div style="font-size:9px;color:var(--muted)">avoir ${_m(fa.montant_avoir)}</div>` : ''}${+fa.montant_retenue ? `<div style="font-size:9px;color:var(--muted)">RS ${_m(fa.montant_retenue)}</div>` : ''}</td>
        <td style="font-size:9px;color:var(--muted)">${escapeHtml(fa.notes || '—')}</td>
        <td style="display:flex;gap:4px;flex-wrap:wrap;align-items:center">
          <button class="btn btn-ghost btn-sm" onclick="const token = localStorage.getItem('token'); window.open('/api/achats/fa/${fa.id}/pdf?token=' + encodeURIComponent(token), '_blank')">🖨️ PDF</button>
          ${(fa.statut === 'PAYEE')
            ? `<span style="font-size:9px;color:var(--green);font-weight:700">✓ Payée${fa.date_paiement ? ' · ' + String(fa.date_paiement).slice(0,10) : ''}</span>`
            : (fa.statut === 'ANNULEE' || fa.statut === 'ANNULE')
              ? `<span style="font-size:9px;color:var(--muted)">Annulée</span>`
              : (fa.fournisseur_id && typeof afOpenPaiement === 'function'
                  ? `<button class="btn btn-sm" style="background:var(--green);font-size:9px;padding:3px 8px" onclick="afOpenPaiement(${fa.fournisseur_id},${fa.id})" title="Régler (virement, chèque, traite, espèces, retenue)">💶 Régler${fa.statut === 'PARTIELLE' ? ' le reste' : ''}</button>`
                  : `<button class="btn btn-sm" style="background:var(--green);font-size:9px;padding:3px 8px" onclick="payFA(${fa.id},'${escapeJs(fa.fa_numero)}')">✓ Payer</button>`)}
          ${fa.fournisseur_id && !['ANNULEE','ANNULE'].includes(fa.statut) && typeof afOpenAvoir === 'function'
              ? `<button class="fbtn" onclick="afOpenAvoir(${fa.fournisseur_id},${fa.id})" title="Avoir / retour fournisseur">↩</button>` : ''}
          <button class="fbtn" style="color:var(--muted)" onclick="openTracePanel('FA',${fa.id},'${escapeJs(fa.fa_numero)}')" title="Traçabilité">🔗</button>
        </td>
      </tr>`;
    }).join('');
  } catch (e) { toast('Erreur FA: ' + e.message, 'err'); }
}

// Mark a supplier invoice as paid → records a cash outflow (treasury "sorties")
async function payFA(id, numero) {
  if (!confirm(`Marquer la facture ${numero} comme payée ?\n\nCela enregistre un décaissement (sortie de trésorerie) à la date du jour.`)) return;
  try {
    await api(`/api/achats/fa/${id}/payer`, 'PUT');
    toast(`${numero} payée ✓`); loadFA();
  } catch (e) { toast(e.message, 'err'); }
}

// ── FA modal: reset + BC/Directe toggle ──────────────────────────────────
function openFAModal() {
  const bcRadio = document.querySelector('input[name="fa-type"][value="bc"]');
  if (bcRadio) bcRadio.checked = true;
  ['fa-four','fa-bc','fa-notes','fa-d-four-new'].forEach(id => $(id) && ($(id).value = ''));
  if ($('fa-date')) $('fa-date').value = new Date().toISOString().split('T')[0];
  if ($('fa-d-lines')) $('fa-d-lines').innerHTML = '';
  if ($('fa-d-four-new-wrap')) $('fa-d-four-new-wrap').style.display = 'none';
  if ($('fa-d-file')) $('fa-d-file').value = '';
  if ($('fa-d-cat')) $('fa-d-cat').value = 'OUTILLAGE';
  faTypeChanged();
  openModal('m-fa');
}

function faTypeChanged() {
  const type = document.querySelector('input[name="fa-type"]:checked')?.value || 'bc';
  if ($('fa-sec-bc'))     $('fa-sec-bc').style.display     = type === 'bc' ? '' : 'none';
  if ($('fa-sec-direct')) $('fa-sec-direct').style.display = type === 'directe' ? '' : 'none';
  if (type === 'directe') {
    _faLoadSuppliers();
    if (!document.querySelector('#fa-d-lines tr')) faAddLine();
  }
}

let _faSuppliersLoaded = false;
async function _faLoadSuppliers(force) {
  const sel = $('fa-d-four'); if (!sel) return;
  if (_faSuppliersLoaded && !force) return;
  try {
    const sup = await api('/api/fournisseurs') || [];
    sel.innerHTML = '<option value="">— Choisir —</option>' +
      sup.filter(f => f.statut !== 'INACTIF').map(f =>
        `<option value="${f.id}" data-nom="${escapeHtml(f.nom || '')}">${escapeHtml(f.nom)}${f.ville ? ' · ' + escapeHtml(f.ville) : ''}</option>`
      ).join('') +
      '<option value="__new__">— Autre (saisir le nom) —</option>';
    _faSuppliersLoaded = true;
  } catch (e) {
    sel.innerHTML = '<option value="">— Choisir —</option><option value="__new__">— Autre (saisir le nom) —</option>';
  }
}

function faDirectFournChanged() {
  const v = $('fa-d-four')?.value;
  if ($('fa-d-four-new-wrap')) $('fa-d-four-new-wrap').style.display = v === '__new__' ? '' : 'none';
}

const _FA_LINE_INPUT = "width:100%;background:var(--bg2);border:1px solid var(--border);border-radius:4px;padding:3px 5px;color:var(--text);font-size:10px";
function faAddLine() {
  const tb = $('fa-d-lines'); if (!tb) return;
  const tr = document.createElement('tr');
  tr.innerHTML = `
    <td style="padding:2px"><input class="fa-l-desc" type="text" placeholder="Désignation" style="${_FA_LINE_INPUT}"></td>
    <td style="padding:2px"><input class="fa-l-qte" type="number" min="0" step="0.001" value="1" oninput="faRecalcLines()" style="${_FA_LINE_INPUT};text-align:right"></td>
    <td style="padding:2px"><input class="fa-l-pu" type="number" min="0" step="0.001" value="0" oninput="faRecalcLines()" style="${_FA_LINE_INPUT};text-align:right"></td>
    <td class="fa-l-total" style="padding:2px;text-align:right;font-family:'IBM Plex Mono',monospace">0.000</td>
    <td style="padding:2px;text-align:center"><button type="button" class="fbtn" style="color:var(--red)" onclick="this.closest('tr').remove(); faRecalcLines()">✕</button></td>`;
  tb.appendChild(tr);
  faRecalcLines();
}

function faRecalcLines() {
  let ht = 0;
  document.querySelectorAll('#fa-d-lines tr').forEach(tr => {
    const qte = parseFloat(tr.querySelector('.fa-l-qte')?.value) || 0;
    const pu  = parseFloat(tr.querySelector('.fa-l-pu')?.value) || 0;
    const tot = qte * pu;
    const cell = tr.querySelector('.fa-l-total'); if (cell) cell.textContent = tot.toFixed(3);
    ht += tot;
  });
  const tva = ht * 0.19;  // display estimate — backend recomputes from settings
  const el = $('fa-d-totals');
  if (el) el.innerHTML = `HT: <b>${ht.toFixed(3)}</b> · TVA(19%): ${tva.toFixed(3)} · TTC: <b style="color:var(--accent)">${(ht + tva).toFixed(3)}</b> TND`;
}

function _faFileToBase64(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1]);
    r.onerror = reject;
    r.readAsDataURL(file);
  });
}

async function saveFA() {
  const type = document.querySelector('input[name="fa-type"]:checked')?.value || 'bc';
  const date = $('fa-date')?.value;
  const notes = $('fa-notes')?.value || null;
  if (!date) { toast('Date requise', 'err'); return; }

  // ── From BC ──
  if (type === 'bc') {
    const bcId = parseInt($('fa-bc')?.value);
    const four = $('fa-four')?.value;
    if (!bcId || !four) { toast('BC et Fournisseur requis', 'err'); return; }
    try {
      const res = await api('/api/achats/fa', 'POST', { bc_id: bcId, fournisseur: four, date_facture: date, notes });
      toast(`${res.fa_numero} créé ✓`); closeModal('m-fa'); loadFA();
    } catch (e) { toast(e.message, 'err'); }
    return;
  }

  // ── Directe (hors commande) ──
  const fourSel = $('fa-d-four')?.value;
  let fournisseur_id = null, fournisseur = null;
  if (fourSel === '__new__') {
    fournisseur = ($('fa-d-four-new')?.value || '').trim();
    if (!fournisseur) { toast('Nom du fournisseur requis', 'err'); return; }
  } else if (fourSel) {
    fournisseur_id = parseInt(fourSel);
    const opt = $('fa-d-four').options[$('fa-d-four').selectedIndex];
    fournisseur = opt ? opt.getAttribute('data-nom') : null;
  } else {
    toast('Fournisseur requis', 'err'); return;
  }

  const lignes = [...document.querySelectorAll('#fa-d-lines tr')].map(tr => ({
    description: (tr.querySelector('.fa-l-desc')?.value || '').trim(),
    quantite: parseFloat(tr.querySelector('.fa-l-qte')?.value) || 0,
    prix_unitaire: parseFloat(tr.querySelector('.fa-l-pu')?.value) || 0,
    unite: 'pcs'
  })).filter(l => l.description && l.quantite > 0);
  if (!lignes.length) { toast('Ajoutez au moins une ligne valide', 'err'); return; }

  try {
    const res = await api('/api/achats/fa', 'POST', {
      fournisseur_id, fournisseur, categorie: $('fa-d-cat')?.value || 'AUTRE',
      date_facture: date, notes, lignes
    });
    // Optional scanned-invoice attachment
    const fileInput = $('fa-d-file');
    const file = fileInput && fileInput.files && fileInput.files[0];
    if (file) {
      if (file.size > 5 * 1024 * 1024) {
        toast('FA créée ✓ — fichier > 5 Mo non joint', 'err');
      } else {
        try {
          const b64 = await _faFileToBase64(file);
          await api(`/api/achats/fa/${res.id}/files`, 'POST', {
            filename: file.name, content_type: file.type || 'application/octet-stream', file_data: b64
          });
        } catch (e) { toast('FA créée ✓ — échec pièce jointe: ' + e.message, 'err'); }
      }
    }
    toast(`${res.fa_numero} créé ✓`); closeModal('m-fa'); loadFA();
  } catch (e) { toast(e.message, 'err'); }
}

// Stub functions for edit/delete actions
async function editDA(id) {
  try {
    const das = await api('/api/achats/da') || [];
    const da = (das || []).find(d => parseInt(d.id) === parseInt(id));
    if (!da) { toast('DA introuvable', 'err'); return; }
    // Support different number keys (`numero` or `da_numero`) from older APIs
    const numero = da.numero || da.da_numero || '';
    openEditDA(da.id, numero, da.description || '', da.quantite || 0, da.unite || 'pcs');
  } catch (e) { toast('Erreur ouverture édition DA: ' + e.message, 'err'); }
}
function deleteDA(id) { 
  if (confirm('Supprimer cette DA ?')) { 
    toast('Suppression DA #' + id + ' — à implémenter'); 
  } 
}
function editBC(id) { 
  // Get BC data and open modal for editing
  toast('Édition BC — à implémenter complet', 'info'); 
}
function printBC(id, numero) { 
  const token = localStorage.getItem('token');
  window.open(`/api/achats/bc/${id}/pdf?token=${encodeURIComponent(token)}`, '_blank');
}
function deleteBC(id) { 
  if (confirm('Supprimer ce BC ?')) { 
    toast('Suppression BC #' + id + ' — à implémenter'); 
  } 
}
function editBR(id) { 
  // Get BR data and open modal for editing
  toast('Édition BR — à implémenter complet', 'info'); 
}
function deleteBR(id) { 
  if (confirm('Supprimer ce BR ?')) { 
    toast('Suppression BR #' + id + ' — à implémenter'); 
  } 
}

function ensureDAModal() {
  if (document.getElementById('m-da-edit')) return true;

  const html = `
<div class="overlay" id="m-da-edit">
  <div class="modal">
    <div class="modal-h"><div class="modal-title">MODIFIER LA QUANTITÉ DA</div><button class="x" onclick="closeModal('m-da-edit')">✕</button></div>
    <div class="modal-b">
      <input type="hidden" id="da-edit-id">
      <div class="fg"><label>DA N°</label><div id="da-edit-num" style="font-weight:700;color:var(--accent)"></div></div>
      <div class="fg"><label>Description</label><div id="da-edit-desc" style="color:var(--muted)"></div></div>
      <div class="row2">
        <div class="fg"><label>Quantité requise *</label>
          <input type="number" id="da-edit-qte" min="0.01" step="0.01" value="1"></div>
        <div class="fg"><label>Unité</label><input type="text" id="da-edit-unite" value="pcs"></div>
      </div>
      <div class="fg"><label>Notes (optionnel)</label><textarea id="da-edit-notes" rows="2"></textarea></div>
    </div>
    <div class="modal-f"><button class="btn btn-ghost" onclick="closeModal('m-da-edit')">Annuler</button><button class="btn" onclick="saveEditDA()">Enregistrer</button></div>
  </div>
</div>`;

  document.body.insertAdjacentHTML('beforeend', html);
  return true;
}

function openEditDA(id, numero, description, quantite, unite) {
  if (!ensureDAModal()) {
    toast('Modal édition DA introuvable', 'err');
    return;
  }

  const idEl = $('da-edit-id');
  const numEl = $('da-edit-num');
  const descEl = $('da-edit-desc');
  const qteEl = $('da-edit-qte');
  const uniteEl = $('da-edit-unite');
  const notesEl = $('da-edit-notes');

  if (!idEl || !numEl || !descEl || !qteEl || !uniteEl || !notesEl) {
    toast('Modal édition DA incomplète', 'err');
    return;
  }

  idEl.value = id;
  numEl.textContent = numero || '';
  descEl.textContent = description || '';
  qteEl.value = quantite || 0;
  uniteEl.value = unite || 'pcs';
  notesEl.value = '';
  openModal('m-da-edit');
}

async function saveEditDA() {
  if (!ensureDAModal()) {
    toast('Modal édition DA introuvable', 'err');
    return;
  }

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