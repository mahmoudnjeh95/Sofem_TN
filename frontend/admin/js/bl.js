// ── bl.js v6 ─────────────────────────────────────────────
const BL_STATUS = {
  DRAFT:         'b-draft',
  BROUILLON:     'b-draft',
  LIVRE:         'b-completed',
  'LIVRÉ':       'b-completed',
  LIVRE_PARTIEL: 'b-progress',
  ANNULE:        'b-urgent',
  'ANNULÉ':      'b-urgent',
};
const BL_STATUT_LABEL = { LIVRE_PARTIEL: 'PARTIELLE', LIVRE: 'LIVRÉ', DRAFT: 'BROUILLON', ANNULE: 'ANNULÉ' };
function getBLStatusBadge(statut) { return BL_STATUS[statut] || 'b-draft'; }
function blStatutLabel(s) { return BL_STATUT_LABEL[s] || s; }

let _blDT = null;

function _initBlDT() {
  if (_blDT) return;
  _blDT = new DataTable('bl-dt', {
    columns: [
      {
        key: 'bl_numero', label: 'N° BL', sortable: true, width: '100px',
        render: bl => `<span class="of-num">${escapeHtml(bl.bl_numero)}</span>`
      },
      {
        key: 'of_numero', label: 'OF / Origine', sortable: true, width: '110px',
        render: bl => bl.type_bl === 'STOCK'
          ? `<span style="font-size:10px;color:var(--green)">📦 Stock</span><div style="font-family:'IBM Plex Mono',monospace;font-size:9px;color:var(--blue)">${escapeHtml(bl.commande_numero || 'Vente directe')}</div>${bl.facture_numero ? `<div style="font-family:'IBM Plex Mono',monospace;font-size:9px;color:var(--muted)">${escapeHtml(bl.facture_numero)}</div>` : ''}`
          : `<span style="font-family:'IBM Plex Mono',monospace;font-size:10px;color:var(--red)">${escapeHtml(bl.of_numero || '—')}</span>`
      },
      { key: 'produit_nom', label: 'Produit', sortable: true },
      {
        key: 'quantite', label: 'Qté', sortable: true, type: 'number', width: '60px',
        render: bl => `<span style="font-family:'IBM Plex Mono',monospace;font-size:10px">${bl.quantite || '—'}</span>`
      },
      { key: 'destinataire', label: 'Destinataire', sortable: true },
      {
        key: 'statut', label: 'Statut', sortable: true, width: '110px',
        render: bl => `<span class="badge ${getBLStatusBadge(bl.statut)}">${blStatutLabel(bl.statut)}</span>${bl.statut === 'LIVRE_PARTIEL' && bl.quantite ? `<div style="font-size:9px;color:var(--muted);margin-top:2px">${(+bl.quantite_livree||0)}/${bl.quantite}</div>` : ''}`
      },
      {
        key: 'date_livraison', label: 'Date Livraison', sortable: true, type: 'date', width: '120px',
        render: bl => {
          const d = bl.date_livraison_reelle || bl.date_livraison || '—';
          return `<span style="font-family:'IBM Plex Mono',monospace;font-size:10px;color:var(--muted)">${escapeHtml(d)}</span>`;
        }
      },
      {
        key: '_actions', label: t('col.actions'), width: '160px',
        render: bl => {
          if (bl.type_bl === 'STOCK') {
            const tok = encodeURIComponent(localStorage.getItem('token') || '');
            return `<div style="display:flex;gap:4px;flex-wrap:wrap">
              <button class="btn btn-sm" style="font-size:9px;padding:3px 8px${bl.statut === 'DRAFT' ? ';background:var(--green)' : ''}"
                onclick="vsOpenBLDetail(${bl.id})">${bl.statut === 'DRAFT' ? '✓ Livrer' : '👁 Détail'}</button>
              <button class="btn btn-ghost btn-sm" onclick="window.open('/api/bl/${bl.id}/pdf?token=${tok}','_blank')" title="PDF sans prix">[PDF]</button>
              <button class="btn btn-ghost btn-sm" style="color:var(--green)" onclick="window.open('/api/bl/${bl.id}/pdf?avec_prix=1&token=${tok}','_blank')" title="PDF avec prix">[PDF+PRIX]</button>
              <button class="btn btn-ghost btn-sm" onclick="openChangeLog('BL',${bl.id},'${escapeJs(bl.bl_numero)}')" title="Historique">📜</button>
            </div>`;
          }
          const dest  = escapeJs(bl.destinataire || '');
          const addr  = escapeJs(bl.adresse || '');
          const ofSt  = bl.of_statut || '';
          const isLivre  = bl.statut === 'LIVRE' || bl.statut === 'LIVRÉ';
          const isPartiel = bl.statut === 'LIVRE_PARTIEL';
          const isAnnule = bl.statut === 'ANNULE' || bl.statut === 'ANNULÉ';
          const clientEmail = bl.client_email || '';
          const ordered = (+bl.quantite || 0);
          const already = (+bl.quantite_livree || 0);
          return `<div style="display:flex;gap:4px;flex-wrap:wrap">
            <button class="btn btn-ghost btn-sm"
              onclick="const token=localStorage.getItem('token');window.open('/api/bl/${bl.id}/pdf?token='+encodeURIComponent(token),'_blank')" title="PDF sans prix">[PDF]</button>
            <button class="btn btn-ghost btn-sm" style="color:var(--green)"
              onclick="const token=localStorage.getItem('token');window.open('/api/bl/${bl.id}/pdf?avec_prix=1&token='+encodeURIComponent(token),'_blank')" title="PDF avec montant TTC">[PDF+TTC]</button>
            <button class="btn btn-ghost btn-sm" style="color:var(--accent)"
              onclick="partagerDocument('bl',${bl.id},'${escapeJs(clientEmail)}','${escapeJs(bl.bl_numero)}')" title="Partager">[PARTAGER]</button>
            <button class="btn btn-ghost btn-sm" style="color:var(--accent)"
              onclick="openBLEdit(${bl.id},'${escapeJs(bl.bl_numero)}','${escapeJs(dest)}','${escapeJs(addr)}')">&#9998;</button>
            ${!isLivre && !isPartiel && !isAnnule ? `<button class="btn btn-sm" style="background:var(--green);font-size:9px;padding:3px 8px"
              onclick="openLivrerBL(${bl.id},'${escapeJs(bl.bl_numero)}','${escapeJs(dest)}','${escapeJs(ofSt)}',${ordered},${already})">✓ Livrer</button>` : ''}
            ${!isLivre && !isPartiel && !isAnnule ? `<button class="fbtn" style="color:var(--red)"
              onclick="cancelBL(${bl.id},'${escapeJs(bl.bl_numero)}','${escapeJs(bl.of_numero || '')}','${bl.statut}')" title="Annuler">◌ Annuler</button>` : ''}
            <button class="btn btn-ghost btn-sm" onclick="openChangeLog('BL',${bl.id},'${escapeJs(bl.bl_numero)}')" title="Historique des modifications">📜</button>
          </div>`;
        }
      },
    ],
    idKey:          'id',
    selectable:     false,
    exportable:     true,
    searchable:     true,
    columnFilters:  true,
    exportFilename: 'bons_livraison',
    storageKey:     'bl',
    emptyMsg:       'Aucun bon de livraison',
  });
}

async function loadBL(filters = '') {
  try {
    const url = '/api/bl' + (filters ? '?' + filters : '');
    const blsRaw = await api(url) || [];
    let bls = blsRaw;

    // If filters were provided, apply a client-side normalization/filtering
    if (filters) {
      try {
        const params = new URLSearchParams(filters);
        for (const [key, value] of params.entries()) {
          if (!value) continue;
          // Support multiple values for same key
          const values = params.getAll(key);

          if (key === 'statut') {
            // Normalize matching: handle variations like LIVRE / LIVRÉ / LIVREE
            bls = bls.filter(bl => {
              const s = (bl.statut || '').toString().toUpperCase();
              return values.some(v => {
                const fv = (v || '').toString().toUpperCase();
                if (!fv) return false;
                if (fv === 'LIVREE' || fv === 'LIVRE' || fv === 'LIVRÉ' || fv === 'LIVRÊ') {
                  return s === 'LIVRE' || s === 'LIVRÉ' || s === 'LIVREE';
                }
                // Generic compare after removing accents and non-word chars
                const norm = txt => (txt || '').normalize('NFD').replace(/\p{Diacritic}/gu, '').replace(/[^A-Z0-9_]/g, '');
                return norm(s).includes(norm(fv));
              });
            });
          } else if (key === 'client') {
            // Try to match by client id or by destinataire name
            bls = bls.filter(bl => {
              const clientId = bl.client_id || bl.client || null;
              // direct id match
              if (clientId && values.includes(String(clientId))) return true;
              // fallback: match by client label from global filterDataCache if available
              if (window.filterDataCache && Array.isArray(window.filterDataCache.clients)) {
                for (const v of values) {
                  const match = window.filterDataCache.clients.find(c => String(c.value) === String(v));
                  if (match && (bl.destinataire || '').toLowerCase().includes((match.label || '').toLowerCase())) return true;
                }
              }
              // final fallback: substring match against destinataire
              return values.some(v => (bl.destinataire || '').toLowerCase().includes((v || '').toLowerCase()));
            });
          } else if (key === 'search') {
            const q = value.toLowerCase();
            bls = bls.filter(bl => (bl.bl_numero || '').toLowerCase().includes(q) || (bl.of_numero || '').toLowerCase().includes(q) || (bl.destinataire || '').toLowerCase().includes(q));
          }
        }
      } catch (err) {
        console.warn('[loadBL] Filter parsing failed, continuing without client-side filter:', err);
      }
    }
    _initBlDT();
    _blDT.render(bls);
  } catch (e) { toast('Erreur BL: ' + e.message, 'err'); }
}

// ── LIVRER ────────────────────────────────────────────────
let _blLivCtx = { ordered: 0, already: 0 };

function openLivrerBL(blId, blNum, dest, ofStatut, ordered, already) {
  if (ofStatut && ofStatut !== 'COMPLETED') {
    $('bl-notready-statut').textContent = `Statut OF actuel : ${ofStatut}`;
    openModal('m-bl-notready');
    return;
  }
  openLivrerModal(blId, blNum, dest, ordered, already);
}

function openLivrerModal(blId, blNum, dest, ordered, already) {
  _blLivCtx = { ordered: (+ordered || 0), already: (+already || 0) };
  const remaining = Math.max(0, _blLivCtx.ordered - _blLivCtx.already);
  $('bl-livrer-id').value = blId;
  $('bl-livrer-num').textContent = blNum;
  $('bl-dest').value = dest || '';
  $('bl-adresse').value = 'Route Sidi Salem 2.5KM, Sfax';
  $('bl-date-liv').value = new Date().toISOString().split('T')[0];
  $('bl-liv-notes').value = '';
  // Reset to complete mode
  const cm = document.querySelector('input[name="bl-livmode"][value="complete"]');
  if (cm) cm.checked = true;
  const qi = $('bl-qte-liv');
  if (qi) { qi.value = remaining || _blLivCtx.ordered || ''; qi.max = remaining || undefined; }
  const info = $('bl-livrer-qtyinfo');
  if (info) info.innerHTML = _blLivCtx.ordered
    ? `Qté de ce BL: <b>${escapeHtml(_blLivCtx.ordered)}</b> · Reste à livrer: <b style="color:var(--green)">${remaining}</b><br><span style="font-size:9px;color:var(--muted)">Une livraison partielle clôture ce BL et crée un nouveau BL (brouillon) pour le reste.</span>` : '';
  onBLLivModeChange();
  openModal('m-bl-livrer');
}

function onBLLivModeChange() {
  const mode = document.querySelector('input[name="bl-livmode"]:checked')?.value || 'complete';
  const wrap = $('bl-qty-wrap');
  if (wrap) wrap.style.display = (mode === 'partielle') ? '' : 'none';
}

async function confirmLivraison() {
  const id = $('bl-livrer-id').value;
  if (!$('bl-dest').value || !$('bl-date-liv').value) {
    toast('Destinataire et date requis', 'err'); return;
  }
  const mode = document.querySelector('input[name="bl-livmode"]:checked')?.value || 'complete';
  const payload = {
    destinataire: $('bl-dest').value,
    adresse: $('bl-adresse').value,
    date_livraison: $('bl-date-liv').value,
    notes: $('bl-liv-notes').value || null
  };
  if (mode === 'partielle') {
    const now = parseFloat($('bl-qte-liv').value);
    if (!(now > 0)) { toast('Quantité à livrer requise', 'err'); return; }
    // Quantity delivered on THIS BL (capped at the BL's own qty)
    payload.quantite_livree = _blLivCtx.ordered ? Math.min(now, _blLivCtx.ordered) : now;
  }
  try {
    const res = await api(`/api/bl/${id}/livrer`, 'PUT', payload);
    toast(res?.message || (res?.statut === 'LIVRE_PARTIEL' ? 'Livraison partielle enregistrée ✓' : 'BL livré ✓'));
    closeModal('m-bl-livrer');
    const token = localStorage.getItem('token');
    window.open(`/api/bl/${id}/pdf?token=${encodeURIComponent(token)}`, '_blank');
    loadBL();
  } catch (e) { toast(e.message, 'err'); }
}

// ── EDIT ──────────────────────────────────────────────────
async function openBLEdit(blId, blNum, dest, adresse) {
  $('bl-edit-id').value = blId;
  $('bl-edit-num').textContent = blNum;
  $('bl-edit-dest').value = dest || '';
  $('bl-edit-adresse').value = adresse || '';
  $('bl-edit-notes').value = '';
  // The list no longer carries the free-text notes: read them from the full BL
  try {
    const full = await api(`/api/bl/${blId}/detail`);
    if ($('bl-edit-id').value == blId) $('bl-edit-notes').value = (full && full.notes) || '';
  } catch (e) { toast(e.message, 'err'); return; }
  // Note: Version history endpoint not implemented - removed API call to eliminate console errors
  $('bl-version-history').innerHTML = '<div style="color:var(--muted);font-size:10px">—</div>';
  openModal('m-bl-edit');
}

async function saveBLEdit() {
  const id = $('bl-edit-id').value;
  const dest = $('bl-edit-dest').value;
  const addr = $('bl-edit-adresse').value;
  const nts = $('bl-edit-notes').value || null;
  try {
    const params = new URLSearchParams();
    if (dest) params.append('destinataire', dest);
    if (addr) params.append('adresse', addr);
    if (nts) params.append('notes', nts);
    const res = await fetch(`${API}/api/bl/${id}/details?${params}`, {
      method: 'PUT',
      headers: { 'Authorization': 'Bearer ' + localStorage.getItem('token') }
    });
    if (!res.ok) throw new Error('Erreur mise à jour BL');
    toast('BL mis à jour ✓');
    closeModal('m-bl-edit');
    loadBL();
  } catch (e) { toast(e.message, 'err'); }
}

// ── STATUS CHANGE ─────────────────────────────────────────
async function updateBL(id, statut) {
  try {
    const res = await api(`/api/bl/${id}`, 'PUT', { statut });
    toast(`BL → ${statut} ✓`);
    loadBL();
  } catch (e) { toast(e.message, 'err'); }
}

async function cancelBL(id, numero, ofNumero, statut) {
  const reason = prompt(`Annuler BL ${numero}?\n\nMotif d'annulation (obligatoire):`);
  if (!reason || reason.trim().length < 5) {
    toast('Motif requis (min. 5 caractères)', 'err');
    return;
  }

  try {
    const res = await api(`/api/bl/${id}/cancel`, 'PUT', { reason });
    toast(`${numero} annulé ✓`);
    loadBL();
  } catch (e) { toast(e.message, 'err'); }
}
