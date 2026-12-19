// ── fournisseurs.js v7 — parity with clients.js ───────────

let _fournisseursDT = null;

const _STATUT_MAP  = { ACTIF:'b-completed', INACTIF:'b-draft', BLACKLISTE:'b-urgent' };
const _STATUT_ICON = { ACTIF:'✓', INACTIF:'○', BLACKLISTE:'✕' };

function _initFournisseursDT() {
  if (_fournisseursDT) return;
  _fournisseursDT = new DataTable('fournisseurs-dt', {
    columns: [
      {
        key: 'code', label: 'Code', sortable: true, width: '120px',
        render: f => `<span class="of-num" style="font-size:9px;white-space:nowrap">${escapeHtml(f.code || '—')}</span>`
      },
      {
        key: 'nom', label: 'Raison Sociale', sortable: true,
        render: f => `<strong>${escapeHtml(f.nom)}</strong>${f.matricule_fiscal
          ? `<div style="font-size:9px;font-family:'IBM Plex Mono',monospace;color:var(--muted)">MF: ${escapeHtml(f.matricule_fiscal)}</div>`
          : ''}`
      },
      {
        key: 'contact', label: 'Contact', sortable: true,
        render: f => `<div style="font-size:11px">${escapeHtml(f.contact || '—')}</div>
          ${f.telephone ? `<div style="font-family:'IBM Plex Mono',monospace;font-size:9px;color:var(--muted)">${escapeHtml(f.telephone)}</div>` : ''}`
      },
      {
        key: 'email', label: 'Email', sortable: true,
        render: f => `<span style="font-size:11px;color:var(--muted)">${escapeHtml(f.email || '—')}</span>`
      },
      {
        key: 'ville', label: 'Ville', sortable: true, width: '90px',
        render: f => `<span style="font-size:11px">${escapeHtml(f.ville || '—')}</span>`
      },
      {
        key: 'mode_reglement', label: 'Règlement', sortable: true, width: '90px',
        render: f => escapeHtml(f.mode_reglement)
          ? `<span class="badge b-normal" style="font-size:9px">${escapeHtml(f.mode_reglement)}</span>`
          : '<span style="color:var(--muted)">—</span>'
      },
      {
        key: 'statut', label: 'Statut', sortable: true, width: '100px',
        render: f => `<span class="badge ${_STATUT_MAP[f.statut] || 'b-draft'}">${_STATUT_ICON[f.statut] || ''} ${f.statut}</span>`
      },
      {
        key: '_actions', label: '', width: '110px',
        render: f => {
          const nomSafe = escapeJs(f.nom);
          return `<div style="display:flex;gap:3px;align-items:center">
            <button class="fbtn" onclick="openEditFournisseur(${f.id})" title="Modifier">✎</button>
            <select class="fbtn" onchange="updateFournisseurStatut(${f.id},this.value);this.value=''"
              style="font-size:9px;padding:2px 4px;background:var(--bg3,#1f2937);border:1px solid var(--border);border-radius:4px;color:var(--text)">
              <option value="">Statut ▾</option>
              <option value="ACTIF">✓ Actif</option>
              <option value="INACTIF">○ Inactif</option>
              <option value="BLACKLISTE">✕ Blacklisté</option>
            </select>
            <button class="fbtn" style="color:var(--red)"
              onclick="deleteFournisseur(${f.id},'${nomSafe}')" title="Supprimer">🗑</button>
          </div>`;
        }
      },
    ],
    idKey: 'id', selectable: false, exportable: true, searchable: true,
    columnFilters: true, exportFilename: 'fournisseurs', storageKey: 'fournisseurs',
    emptyMsg: 'Aucun fournisseur',
    expandRender: f => {
      setTimeout(() => { _loadFournisseurExpandFiles(f.id); _loadFournisseurExpandDetail(f.id); }, 0);
      return `<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:1.25rem">
        <div>
          <div style="font-size:9px;font-weight:700;color:var(--muted);text-transform:uppercase;letter-spacing:.8px;margin-bottom:.5rem">COORDONNÉES</div>
          ${f.contact   ? `<div style="font-size:11px;margin-bottom:3px">👤 ${escapeHtml(f.contact)}</div>` : ''}
          ${f.telephone ? `<div style="font-size:11px;margin-bottom:3px">📞 ${escapeHtml(f.telephone)}</div>` : ''}
          ${f.email     ? `<div style="font-size:11px;margin-bottom:3px">📧 ${escapeHtml(f.email)}</div>` : ''}
          ${f.adresse   ? `<div style="font-size:10px;color:var(--muted);margin-bottom:3px">📍 ${escapeHtml(f.adresse)}, ${escapeHtml(f.ville||'')} ${escapeHtml(f.pays||'')}</div>` : ''}
          ${f.mode_reglement ? `<div style="font-size:10px;margin-bottom:3px">💳 ${escapeHtml(f.mode_reglement)}</div>` : ''}
          <div id="fourn-expand-notes-${f.id}"></div>
        </div>
        <div id="fourn-expand-params-${f.id}" style="display:none"></div>
        <div>
          <div id="fourn-expand-files-${f.id}" style="font-size:9px;color:var(--muted)">
            <div style="font-size:9px;font-weight:700;color:var(--muted);text-transform:uppercase;letter-spacing:.8px;margin-bottom:.5rem">PIÈCES JOINTES</div>
            <span class="spin" style="width:10px;height:10px;display:inline-block"></span>
          </div>
        </div>
        <div style="display:flex;align-items:flex-start;justify-content:flex-end">
          <button class="btn" onclick="openEditFournisseur(${f.id})" style="font-size:11px;padding:.3rem .7rem">✎ Modifier</button>
        </div>
      </div>`;
    },
  });
}

// Notes and custom parameters are not in the list rows: load the full record when a row is expanded.
async function _loadFournisseurExpandDetail(fid) {
  const notesEl = $(`fourn-expand-notes-${fid}`);
  const paramsEl = $(`fourn-expand-params-${fid}`);
  if (!notesEl && !paramsEl) return;
  try {
    const f = await api(`/api/fournisseurs/${fid}`);
    if (!f) return;
    if (notesEl && f.notes) {
      notesEl.innerHTML = `<div style="font-size:10px;color:var(--muted);border-left:2px solid var(--border);padding-left:.5rem;margin-top:.4rem;font-style:italic">${escapeHtml(f.notes)}</div>`;
    }
    const entries = Object.entries(f.parametres_custom || {});
    if (paramsEl && entries.length) {
      paramsEl.style.display = '';
      paramsEl.innerHTML = `
        <div style="font-size:9px;font-weight:700;color:var(--muted);text-transform:uppercase;letter-spacing:.8px;margin-bottom:.5rem">PARAMÈTRES (${entries.length})</div>
        ${entries.map(([k, v]) => `<div style="display:flex;gap:.5rem;font-size:10px;margin-bottom:3px">
          <span style="color:var(--muted);min-width:80px">${escapeHtml(k)}</span>
          <span style="font-family:'IBM Plex Mono',monospace;color:var(--accent)">${escapeHtml(String(v))}</span>
        </div>`).join('')}`;
    }
  } catch { /* the rest of the expanded row stays usable */ }
}

async function _loadFournisseurExpandFiles(fid) {
  const el = $(`fourn-expand-files-${fid}`);
  if (!el) return;
  try {
    const files = await api(`/api/fournisseurs/${fid}/files`) || [];
    if (!files.length) {
      el.innerHTML = '<div style="font-size:9px;font-weight:700;color:var(--muted);text-transform:uppercase;letter-spacing:.8px;margin-bottom:.5rem">PIÈCES JOINTES</div><span style="font-size:10px;color:var(--muted)">Aucun fichier</span>';
      return;
    }
    el.innerHTML = `<div style="font-size:9px;font-weight:700;color:var(--muted);text-transform:uppercase;letter-spacing:.8px;margin-bottom:.5rem">PIÈCES JOINTES (${files.length})</div>
      <div style="display:flex;flex-wrap:wrap;gap:.4rem">
        ${files.map(f => `<a href="/api/fournisseurs/${fid}/files/${f.id}" target="_blank"
          style="font-size:9px;font-family:'IBM Plex Mono',monospace;padding:3px 7px;background:var(--bg3);border:1px solid var(--border);border-radius:4px;color:var(--accent);text-decoration:none;cursor:pointer"
          title="${escapeHtml(f.filename)}">📎 ${escapeHtml(f.filename.length > 16 ? f.filename.slice(0,14)+'…' : f.filename)}</a>`).join('')}
      </div>`;
  } catch(_) {
    el.innerHTML = '<span style="font-size:10px;color:var(--muted)">—</span>';
  }
}

// ── Load ──────────────────────────────────────────────────

async function loadFournisseurs(queryString = '') {
  try {
    let fournisseurs = await api('/api/fournisseurs') || [];

    if (queryString) {
      const params     = new URLSearchParams(queryString);
      const search     = params.get('search') || '';
      const statut     = params.get('statut') || '';
      if (search) {
        const sq = search.toLowerCase();
        fournisseurs = fournisseurs.filter(f =>
          (f.nom     && f.nom.toLowerCase().includes(sq)) ||
          (f.contact && f.contact.toLowerCase().includes(sq)) ||
          (f.email   && f.email.toLowerCase().includes(sq)) ||
          (f.ville   && f.ville.toLowerCase().includes(sq))
        );
      }
      if (statut) fournisseurs = fournisseurs.filter(f => f.statut === statut);
    }

    // Auto-code preview — mirrors backend _next_code() logic
    const fournCodes = fournisseurs.filter(f => (f.code||'').startsWith('FOURN-'))
      .sort((a, b) => b.id - a.id);
    let lastN = 0;
    if (fournCodes.length) {
      try { lastN = parseInt(fournCodes[0].code.split('-')[1]) || 0; } catch(_) {}
    }
    if ($('fourn-code-preview')) $('fourn-code-preview').textContent = `FOURN-${String(lastN + 1).padStart(3, '0')}`;

    _initFournisseursDT();
    _fournisseursDT.render(fournisseurs);
  } catch(e) { toast('Erreur fournisseurs: ' + e.message, 'err'); }
}

// ── Modal helpers ─────────────────────────────────────────

function closeFournisseurModal() {
  closeModal('modal-fournisseur');
  _resetFournisseurModal();
}

function _resetFournisseurModal() {
  if ($('f-edit-id'))   $('f-edit-id').value   = '';
  if ($('f-nom'))       $('f-nom').value        = '';
  if ($('f-mf'))        $('f-mf').value         = '';
  if ($('f-contact'))   $('f-contact').value    = '';
  if ($('f-tel'))       $('f-tel').value        = '';
  if ($('f-email'))     $('f-email').value      = '';
  if ($('f-reglement')) $('f-reglement').value  = '';
  if ($('f-ville'))     $('f-ville').value      = 'Sfax';
  if ($('f-pays'))      $('f-pays').value       = 'Tunisie';
  if ($('f-adresse'))   $('f-adresse').value    = '';
  if ($('f-statut'))    $('f-statut').value     = 'ACTIF';
  if ($('f-notes'))     $('f-notes').value      = '';
  if ($('fourn-modal-title')) $('fourn-modal-title').textContent = 'NOUVEAU FOURNISSEUR';
  if ($('fourn-save-btn')) { $('fourn-save-btn').textContent = 'Enregistrer'; $('fourn-save-btn').onclick = saveFournisseur; }
  // Reset accordions
  if ($('fourn-params-body'))  $('fourn-params-body').style.display = 'none';
  if ($('fourn-params-toggle-icon')) $('fourn-params-toggle-icon').textContent = '▶';
  if ($('fourn-params-list'))  $('fourn-params-list').innerHTML = '';
  if ($('fourn-params-label')) $('fourn-params-label').textContent = 'Paramètres Personnalisés';
  if ($('fourn-files-body'))   $('fourn-files-body').style.display = 'none';
  if ($('fourn-files-toggle-icon')) $('fourn-files-toggle-icon').textContent = '▶';
  if ($('fourn-files-list'))   $('fourn-files-list').innerHTML = '';
  if ($('fourn-files-label'))  $('fourn-files-label').textContent = 'Pièces Jointes';
}

// ── CRUD ──────────────────────────────────────────────────

function _collectFournisseurPayload() {
  const params = {};
  document.querySelectorAll('#fourn-params-list .param-row').forEach(row => {
    const k = row.querySelector('.param-key')?.value?.trim();
    const v = row.querySelector('.param-val')?.value?.trim();
    if (k) params[k] = v || '';
  });
  return {
    nom:              $('f-nom')?.value.trim() || null,
    matricule_fiscal: $('f-mf')?.value.trim()  || null,
    contact:          $('f-contact')?.value.trim() || null,
    telephone:        $('f-tel')?.value.trim()     || null,
    email:            $('f-email')?.value.trim()   || null,
    mode_reglement:   $('f-reglement')?.value || null,
    ville:            $('f-ville')?.value.trim()   || null,
    pays:             $('f-pays')?.value.trim()    || 'Tunisie',
    adresse:          $('f-adresse')?.value.trim() || null,
    statut:           $('f-statut')?.value || 'ACTIF',
    notes:            $('f-notes')?.value.trim()   || null,
    parametres_custom: params,
  };
}

async function saveFournisseur() {
  if (!$('f-nom')?.value?.trim()) { toast('Nom obligatoire', 'err'); return; }
  try {
    const payload = _collectFournisseurPayload();
    payload.code = null; // auto-generated
    const res = await api('/api/fournisseurs', 'POST', payload);
    toast('Fournisseur créé ✓');
    closeFournisseurModal();
    loadFournisseurs();
  } catch(e) { toast(e.message, 'err'); }
}

async function openEditFournisseur(id) {
  try {
    const f = await api(`/api/fournisseurs/${id}`);
    if (!f) return;

    _resetFournisseurModal();

    $('f-edit-id').value   = id;
    $('f-nom').value       = f.nom        || '';
    $('f-mf').value        = f.matricule_fiscal || '';
    $('f-contact').value   = f.contact    || '';
    $('f-tel').value       = f.telephone  || '';
    $('f-email').value     = f.email      || '';
    $('f-reglement').value = f.mode_reglement || '';
    $('f-ville').value     = f.ville      || 'Sfax';
    $('f-pays').value      = f.pays       || 'Tunisie';
    $('f-adresse').value   = f.adresse    || '';
    $('f-statut').value    = f.statut     || 'ACTIF';
    $('f-notes').value     = f.notes      || '';
    if ($('fourn-code-preview')) $('fourn-code-preview').textContent = f.code || '—';

    // Populate params
    const params = f.parametres_custom || {};
    const pCount = Object.keys(params).length;
    if (pCount > 0) {
      renderFournisseurParams(params);
      if ($('fourn-params-body'))      $('fourn-params-body').style.display = 'block';
      if ($('fourn-params-toggle-icon')) $('fourn-params-toggle-icon').textContent = '▼';
      if ($('fourn-params-label'))     $('fourn-params-label').textContent = `Paramètres Personnalisés (${pCount})`;
    }

    // Populate files
    const files = f.files || [];
    if (files.length > 0) {
      renderFournisseurFilesList(files, id);
      if ($('fourn-files-body'))      $('fourn-files-body').style.display = 'block';
      if ($('fourn-files-toggle-icon')) $('fourn-files-toggle-icon').textContent = '▼';
      if ($('fourn-files-label'))     $('fourn-files-label').textContent = `Pièces Jointes (${files.length})`;
    }

    $('fourn-modal-title').textContent = `MODIFIER — ${f.nom}`;
    const btn = $('fourn-save-btn');
    btn.textContent = '💾 Enregistrer';
    btn.onclick = saveEditFournisseur;
    openModal('modal-fournisseur');
  } catch(e) { toast(e.message, 'err'); }
}

async function saveEditFournisseur() {
  const id = $('f-edit-id')?.value;
  if (!id) return;
  if (!$('f-nom')?.value?.trim()) { toast('Nom obligatoire', 'err'); return; }
  try {
    await api(`/api/fournisseurs/${id}`, 'PUT', _collectFournisseurPayload());
    toast('Fournisseur mis à jour ✓');
    closeFournisseurModal();
    loadFournisseurs();
  } catch(e) { toast(e.message, 'err'); }
}

async function updateFournisseurStatut(id, statut) {
  if (!statut) return;
  try {
    await api(`/api/fournisseurs/${id}`, 'PUT', { statut });
    toast(`Statut → ${statut} ✓`); loadFournisseurs();
  } catch(e) { toast(e.message, 'err'); }
}

// ── Params accordion ──────────────────────────────────────

function toggleFournisseurParams() {
  const body = $('fourn-params-body');
  const icon = $('fourn-params-toggle-icon');
  if (!body) return;
  const open = body.style.display !== 'none';
  body.style.display = open ? 'none' : 'block';
  if (icon) icon.textContent = open ? '▶' : '▼';
}

function renderFournisseurParams(params) {
  const list = $('fourn-params-list');
  if (!list) return;
  list.innerHTML = '';
  Object.entries(params).forEach(([k, v]) => _appendFournisseurParamRow(k, v));
}

function addFournisseurParam() {
  _appendFournisseurParamRow('', '');
  if ($('fourn-params-body')) $('fourn-params-body').style.display = 'block';
  if ($('fourn-params-toggle-icon')) $('fourn-params-toggle-icon').textContent = '▼';
}

function _appendFournisseurParamRow(key, val) {
  const list = $('fourn-params-list');
  if (!list) return;
  const row = document.createElement('div');
  row.className = 'param-row';
  row.style.cssText = 'display:grid;grid-template-columns:1fr 1fr auto;gap:.4rem;margin-bottom:.35rem;align-items:center';
  row.innerHTML = `
    <input class="param-key" placeholder="Clé" value="${escapeHtml(key || '')}"
      style="background:var(--bg3);border:1px solid var(--border);border-radius:4px;padding:4px 6px;font-size:11px;color:var(--text);font-family:'IBM Plex Mono',monospace">
    <input class="param-val" placeholder="Valeur" value="${escapeHtml(val || '')}"
      style="background:var(--bg3);border:1px solid var(--border);border-radius:4px;padding:4px 6px;font-size:11px;color:var(--text)">
    <button type="button" onclick="this.closest('.param-row').remove();_updateFournisseurParamsLabel()"
      style="background:none;border:none;color:var(--red);cursor:pointer;font-size:14px;padding:0 4px">✕</button>`;
  list.appendChild(row);
}

function _updateFournisseurParamsLabel() {
  const count = document.querySelectorAll('#fourn-params-list .param-row').length;
  const el = $('fourn-params-label');
  if (el) el.textContent = count > 0 ? `Paramètres Personnalisés (${count})` : 'Paramètres Personnalisés';
}

// ── Files accordion ───────────────────────────────────────

function toggleFournisseurFiles() {
  const body = $('fourn-files-body');
  const icon = $('fourn-files-toggle-icon');
  if (!body) return;
  const open = body.style.display !== 'none';
  body.style.display = open ? 'none' : 'block';
  if (icon) icon.textContent = open ? '▶' : '▼';
}

function renderFournisseurFilesList(files, fid) {
  const list = $('fourn-files-list');
  if (!list) return;
  if (!files.length) { list.innerHTML = ''; return; }
  list.innerHTML = `<div style="display:flex;flex-wrap:wrap;gap:.4rem;margin-bottom:.5rem">
    ${files.map(f => {
      const ext = f.filename.split('.').pop().toLowerCase();
      const icon = ext === 'pdf' ? '📄' : ['jpg','jpeg','png','gif','webp'].includes(ext) ? '🖼' : '📎';
      const size = f.file_size ? ` · ${(f.file_size/1024).toFixed(0)} Ko` : '';
      return `<div style="display:flex;align-items:center;gap:.3rem;background:var(--bg3);border:1px solid var(--border);border-radius:4px;padding:3px 8px">
        <a href="/api/fournisseurs/${fid || $('f-edit-id')?.value}/files/${f.id}" target="_blank"
          style="font-size:10px;color:var(--accent);text-decoration:none">${icon} ${escapeHtml(f.filename)}${size}</a>
        <button type="button" onclick="deleteFournisseurFile(${fid || $('f-edit-id')?.value},${f.id},this)"
          style="background:none;border:none;color:var(--red);cursor:pointer;font-size:11px;padding:0 2px">✕</button>
      </div>`;
    }).join('')}
  </div>`;
}

async function deleteFournisseurFile(fid, fileId, btn) {
  if (!confirm('Supprimer ce fichier ?')) return;
  try {
    await api(`/api/fournisseurs/${fid}/files/${fileId}`, 'DELETE');
    btn.closest('div[style]').remove();
    toast('Fichier supprimé');
    _updateFournisseurFilesLabel();
  } catch(e) { toast(e.message, 'err'); }
}

function _updateFournisseurFilesLabel() {
  const count = $('fourn-files-list')?.querySelectorAll('[style*="border-radius:4px"]').length || 0;
  const el = $('fourn-files-label');
  if (el) el.textContent = count > 0 ? `Pièces Jointes (${count})` : 'Pièces Jointes';
}

async function _uploadFournisseurFile(file) {
  const fid = $('f-edit-id')?.value;
  if (!fid) { toast('Enregistrez d\'abord le fournisseur pour attacher des fichiers', 'warn'); return; }
  if (file.size > 5 * 1024 * 1024) { toast(`${file.name}: trop volumineux (max 5 Mo)`, 'err'); return; }

  const reader = new FileReader();
  reader.onload = async e => {
    const b64 = e.target.result.split(',')[1];
    try {
      await api(`/api/fournisseurs/${fid}/files`, 'POST', {
        filename: file.name, content_type: file.type || 'application/octet-stream', file_data: b64
      });
      const files = await api(`/api/fournisseurs/${fid}/files`) || [];
      renderFournisseurFilesList(files, fid);
      const el = $('fourn-files-label');
      if (el) el.textContent = `Pièces Jointes (${files.length})`;
      toast(`${file.name} ajouté ✓`);
    } catch(err) { toast(err.message, 'err'); }
  };
  reader.readAsDataURL(file);
}

function handleFournisseurFileSelect(input) {
  Array.from(input.files).forEach(f => _uploadFournisseurFile(f));
  input.value = '';
}

function handleFournisseurFileDrop(event) {
  event.preventDefault();
  event.currentTarget.style.borderColor = 'var(--border)';
  Array.from(event.dataTransfer.files).forEach(f => _uploadFournisseurFile(f));
}

async function deleteFournisseur(id, nom) {
  if (!confirm(`Supprimer le fournisseur «${nom}» ?\n\nCette action est irréversible.`)) return;

  const token = localStorage.getItem('token');
  const headers = { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) };

  const res = await fetch(`${API}/api/fournisseurs/${id}`, { method: 'DELETE', headers });

  if (res.status === 409) {
    const err = await res.json().catch(() => ({}));
    const detail = err.error || err.detail || 'Ce fournisseur est lié à des données existantes.';
    const proceed = confirm(
      `⚠️ ATTENTION — Suppression avec références liées\n\n${detail}\n\n` +
      `• Bons de commande : le lien fournisseur sera supprimé (l'historique est conservé).\n` +
      `• Matériaux associés : la liaison fournisseur/matériau sera supprimée.\n` +
      `• Lettres de change : le lien fournisseur sera supprimé.\n\n` +
      `Voulez-vous quand même supprimer ce fournisseur ?`
    );
    if (!proceed) return;

    const res2 = await fetch(`${API}/api/fournisseurs/${id}?force=true`, { method: 'DELETE', headers });
    if (!res2.ok) {
      const e2 = await res2.json().catch(() => ({ error: res2.statusText }));
      toast(e2.error || e2.detail || 'Erreur suppression', 'err'); return;
    }
    toast(`Fournisseur «${nom}» supprimé ✓`);
    loadFournisseurs();
    return;
  }

  if (!res.ok) {
    const e = await res.json().catch(() => ({ error: res.statusText }));
    toast(e.error || e.detail || 'Erreur suppression', 'err'); return;
  }

  toast(`Fournisseur «${nom}» supprimé ✓`);
  loadFournisseurs();
}
