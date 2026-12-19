let _clientsLoadingInProgress = false;
let _clientsDT = null;
let _clientCustomParams = [];  // [{key:'', value:''}]
let _clientEditId = null;

function _initClientsDT() {
  if (_clientsDT) return;
  _clientsDT = new DataTable('clients-dt', {
    columns: [
      {
        key: 'code', label: 'Code', sortable: true, width: '90px',
        render: c => `<span class="of-num">${escapeHtml(c.code)}</span>`
      },
      {
        key: 'nom', label: 'Nom', sortable: true,
        render: c => {
          const pCount = Number(c.nb_parametres) || 0;   // the list carries the count only; the values load with the expanded row
          const alerteBadge = c.alerte_paiement
            ? `<span title="${escapeHtml((c.alerte_paiement_motif||'Paiement restreint').replace(/"/g,'&quot;'))}" style="margin-left:5px;font-size:9px;background:var(--red);color:#fff;border-radius:3px;padding:1px 5px;font-family:'IBM Plex Mono',monospace;vertical-align:middle;cursor:default">ESPECES</span>`
            : '';
          return `<strong>${escapeHtml(c.nom)}</strong>${alerteBadge}${pCount > 0
            ? `<span title="${pCount} paramètre(s)" style="margin-left:5px;font-size:9px;background:var(--accent);color:#fff;border-radius:3px;padding:1px 5px;font-family:'IBM Plex Mono',monospace;vertical-align:middle">${pCount}p</span>`
            : ''}`;
        }
      },
      {
        key: 'contact', label: 'Contact', width: '120px',
        render: c => `<span style="font-size:11px">${escapeHtml(c.contact || '—')}</span>`
      },
      {
        key: 'matricule_fiscal', label: 'MF', width: '110px',
        render: c => `<span style="font-family:'IBM Plex Mono',monospace;font-size:10px">${escapeHtml(c.matricule_fiscal || '—')}</span>`
      },
      {
        key: 'telephone', label: 'Téléphone', width: '110px',
        render: c => `<span style="font-size:11px">${escapeHtml(c.telephone || '—')}</span>`
      },
      {
        key: 'mode_reglement', label: 'Règlement', width: '110px',
        render: c => escapeHtml(c.mode_reglement)
          ? `<span style="font-size:10px;background:var(--bg3);border:1px solid var(--border);border-radius:3px;padding:1px 5px">${escapeHtml(c.mode_reglement)}</span>`
          : `<span style="color:var(--muted)">—</span>`
      },
      {
        key: 'ville', label: 'Ville', sortable: true,
        render: c => `<span style="font-size:11px">${escapeHtml(c.ville || '—')}</span>`
      },
      {
        key: '_actions', label: '', width: '56px',
        render: c => `<div style="display:flex;gap:3px">
          <button class="fbtn" onclick="showClientStatement(${c.id})" title="Releve de compte"
            style="font-size:9px;font-family:'IBM Plex Mono',monospace;padding:2px 5px">RLV</button>
          <button class="fbtn" onclick="editClient(${c.id})" title="Modifier">&#9998;</button>
          <button class="fbtn" style="color:var(--red)" onclick="deleteClient(${c.id})" title="Supprimer">&#10005;</button>
        </div>`
      },
    ],
    idKey:          'id',
    selectable:     false,
    exportable:     true,
    searchable:     true,
    columnFilters:  true,
    exportFilename: 'clients',
    storageKey:     'clients',
    emptyMsg:       'Aucun client',
    expandRender:   c => {
      setTimeout(() => { _loadClientExpandFiles(c.id); _loadClientExpandDetail(c.id); }, 0);
      return `
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:1.25rem">
          <div>
            <div style="font-size:9px;font-weight:700;color:var(--muted);text-transform:uppercase;letter-spacing:.8px;margin-bottom:.5rem">COORDONNÉES</div>
            ${[
              c.email     ? `<div style="font-size:11px;margin-bottom:4px">📧 <a href="mailto:${escapeHtml(c.email)}" style="color:var(--accent);text-decoration:none">${escapeHtml(c.email)}</a></div>` : '',
              c.telephone ? `<div style="font-size:11px;margin-bottom:4px">📞 ${escapeHtml(c.telephone)}</div>` : '',
              c.adresse   ? `<div style="font-size:11px;margin-bottom:4px">📍 ${escapeHtml(c.adresse)}</div>` : '',
              (c.ville||c.pays) ? `<div style="font-size:11px;margin-bottom:4px;color:var(--muted)">${[c.ville,c.pays].filter(Boolean).join(', ')}</div>` : '',
              c.mode_reglement ? `<div style="font-size:11px;margin-bottom:4px">&#x1F4B3; ${escapeHtml(c.mode_reglement)}</div>` : '',
            ].join('') || '<span style="font-size:11px;color:var(--muted)">—</span>'}
            <div id="clt-expand-notes-${c.id}"></div>
          </div>
          ${c.alerte_paiement ? `
          <div style="grid-column:1/-1;background:rgba(220,50,50,.08);border:1px solid var(--red);border-radius:6px;padding:.6rem .8rem;display:flex;align-items:flex-start;gap:.6rem">
            <span style="font-size:16px;line-height:1">&#9888;</span>
            <div>
              <div style="font-size:11px;font-weight:700;color:var(--red);font-family:'IBM Plex Mono',monospace;text-transform:uppercase;letter-spacing:.5px">Especes uniquement</div>
              ${c.alerte_paiement_motif ? `<div style="font-size:10px;color:var(--red);margin-top:2px;opacity:.85">${escapeHtml(c.alerte_paiement_motif)}</div>` : ''}
            </div>
          </div>` : ''}
          <div id="clt-expand-params-${c.id}" style="display:none"></div>
          <div>
            <div style="font-size:9px;font-weight:700;color:var(--muted);text-transform:uppercase;letter-spacing:.8px;margin-bottom:.5rem">FICHIERS</div>
            <div id="clt-expand-files-${c.id}" style="font-size:11px;color:var(--muted);font-style:italic">Chargement…</div>
          </div>
          <div style="display:flex;align-items:flex-start;justify-content:flex-end">
            <button class="btn" onclick="editClient(${c.id})" style="font-size:11px;padding:.3rem .7rem">✎ Modifier</button>
          </div>
        </div>`;
    },
  });
}

// Notes and custom parameters are not in the list rows: load the full record when a row is expanded.
async function _loadClientExpandDetail(cid) {
  const notesEl = document.getElementById(`clt-expand-notes-${cid}`);
  const paramsEl = document.getElementById(`clt-expand-params-${cid}`);
  if (!notesEl && !paramsEl) return;
  try {
    const c = await api(`/api/clients/${cid}`);
    if (!c) return;
    if (notesEl && c.notes) {
      notesEl.innerHTML = `<div style="font-size:10px;color:var(--muted);margin-top:.4rem;font-style:italic;border-left:2px solid var(--border);padding-left:.5rem">${escapeHtml(c.notes)}</div>`;
    }
    const entries = Object.entries(c.parametres_custom || {});
    if (paramsEl && entries.length) {
      paramsEl.style.display = '';
      paramsEl.innerHTML = `
        <div style="font-size:9px;font-weight:700;color:var(--muted);text-transform:uppercase;letter-spacing:.8px;margin-bottom:.5rem">PARAMÈTRES (${entries.length})</div>
        ${entries.map(([k, v]) => `
          <div style="display:flex;gap:.4rem;font-size:11px;margin-bottom:4px;font-family:'IBM Plex Mono',monospace">
            <span style="color:var(--muted);max-width:130px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex-shrink:0">${escapeHtml(k)}</span>
            <span style="color:var(--muted)">→</span>
            <span style="color:var(--text)">${escapeHtml(String(v))}</span>
          </div>`).join('')}`;
    }
  } catch { /* the rest of the expanded row stays usable */ }
}

async function _loadClientExpandFiles(cid) {
  const el = document.getElementById(`clt-expand-files-${cid}`);
  if (!el) return;
  try {
    const files = await api(`/api/clients/${cid}/files`) || [];
    if (!files.length) { el.innerHTML = '<span style="color:var(--muted)">Aucun fichier</span>'; el.style.fontStyle = 'normal'; return; }
    el.style.fontStyle = 'normal';
    el.innerHTML = files.map(f => {
      const isImg = (f.content_type || '').startsWith('image/');
      const sizeKb = Math.round((f.file_size || 0) / 1024);
      return `<div style="margin-bottom:4px">
        <span>${isImg ? '🖼️' : '📄'}</span>
        <a href="/api/clients/${cid}/files/${f.id}/download" target="_blank"
           style="color:var(--accent);text-decoration:none">${escapeHtml(f.filename)}</a>
        <span style="color:var(--muted);font-size:10px"> ${sizeKb}Ko</span>
      </div>`;
    }).join('');
  } catch { el.innerHTML = '<span style="color:var(--red)">Erreur</span>'; el.style.fontStyle = 'normal'; }
}

async function loadClients(queryString = '') {
  if (_clientsLoadingInProgress) return;
  _clientsLoadingInProgress = true;
  try {
    const params    = new URLSearchParams(queryString);
    const search    = params.get('search') || '';
    const statusRaw = params.get('status') || params.get('statut') || '';

    let clients = await api('/api/clients?show_inactive=true') || [];

    if (search) {
      const q = search.toLowerCase();
      clients = clients.filter(c =>
        (c.nom  && c.nom.toLowerCase().includes(q))  ||
        (c.code && c.code.toLowerCase().includes(q)) ||
        (c.contact && c.contact.toLowerCase().includes(q))
      );
    }
    if (statusRaw) {
      const s = (statusRaw || '').toString().normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase();
      if (s === 'true' || s === 'actifs' || s === 'actif') {
        clients = clients.filter(c => c.actif);
      } else if (s === 'false' || s === 'inactifs' || s === 'inactif') {
        clients = clients.filter(c => !c.actif);
      }
    } else {
      clients = clients.filter(c => c.actif);
    }

    const seen = new Set();
    clients = clients.filter(c => {
      const key = (c.code || '').trim() || `id:${c.id}`;
      if (seen.has(key)) return false;
      seen.add(key); return true;
    });

    clients.sort((a, b) => {
      const na = parseInt((a.code || '').replace(/\D/g,'')) || 0;
      const nb = parseInt((b.code || '').replace(/\D/g,'')) || 0;
      return na - nb;
    });

    _initClientsDT();
    _clientsDT.render(clients);
  } catch(e) {
    toast('Erreur clients: ' + e.message, 'err');
  } finally {
    _clientsLoadingInProgress = false;
  }
}

// ── Restriction paiement UI ────────────────────────────────

function toggleClientAlerte() {
  const body = document.getElementById('client-alerte-body');
  const icon = document.getElementById('client-alerte-toggle-icon');
  if (!body) return;
  const open = body.style.display === 'none';
  body.style.display = open ? 'block' : 'none';
  icon.innerHTML = open ? '&#9662;' : '&#9656;';
}

function onClientAlerteChange() {
  const checked = document.getElementById('client-alerte-check')?.checked;
  const motifWrap = document.getElementById('client-alerte-motif-wrap');
  const badge = document.getElementById('client-alerte-badge');
  if (motifWrap) motifWrap.style.display = checked ? 'block' : 'none';
  if (badge) badge.style.display = checked ? 'inline-block' : 'none';
}

// ── Custom params UI ───────────────────────────────────────

function toggleClientParams() {
  const body = document.getElementById('client-params-body');
  const icon = document.getElementById('client-params-toggle-icon');
  if (!body) return;
  const open = body.style.display === 'none';
  body.style.display = open ? 'block' : 'none';
  icon.textContent   = open ? '▼' : '▶';
}

function toggleClientFiles() {
  const body = document.getElementById('client-files-body');
  const icon = document.getElementById('client-files-toggle-icon');
  if (!body) return;
  const open = body.style.display === 'none';
  body.style.display = open ? 'block' : 'none';
  icon.textContent   = open ? '▼' : '▶';
}

function addClientParam(key = '', value = '') {
  _clientCustomParams.push({ key, value });
  renderClientParams();
}

function removeClientParam(idx) {
  _clientCustomParams.splice(idx, 1);
  renderClientParams();
}

function renderClientParams() {
  const list = document.getElementById('client-params-list');
  if (!list) return;
  const n = _clientCustomParams.length;
  const label = document.getElementById('client-params-label');
  if (label) label.textContent = n > 0 ? `Paramètres Personnalisés (${n})` : 'Paramètres Personnalisés';
  if (n === 0) {
    list.innerHTML = '<div style="font-size:10px;color:var(--muted);padding:.25rem 0">Aucun paramètre. Cliquez « + Ajouter » pour en créer.</div>';
    return;
  }
  list.innerHTML = _clientCustomParams.map((p, i) => `
    <div style="display:flex;gap:6px;align-items:center;margin-bottom:4px">
      <input type="text" placeholder="Clé" value="${(p.key||'').replaceAll('"','&quot;')}"
        style="flex:1;background:var(--bg3);border:1px solid var(--border);border-radius:4px;padding:4px 7px;color:var(--text);font-family:'IBM Plex Mono',monospace;font-size:11px"
        oninput="_clientCustomParams[${i}].key=this.value">
      <input type="text" placeholder="Valeur" value="${(p.value||'').replaceAll('"','&quot;')}"
        style="flex:2;background:var(--bg3);border:1px solid var(--border);border-radius:4px;padding:4px 7px;color:var(--text);font-size:11px"
        oninput="_clientCustomParams[${i}].value=this.value">
      <button class="fbtn" style="color:var(--red)" onclick="removeClientParam(${i})">✕</button>
    </div>
  `).join('');
}

// ── File handling ──────────────────────────────────────────

function handleClientFileDrop(event) {
  event.preventDefault();
  const zone = document.getElementById('client-drop-zone');
  if (zone) zone.style.borderColor = 'var(--border)';
  Array.from(event.dataTransfer.files).forEach(uploadClientFile);
}

function handleClientFileSelect(input) {
  Array.from(input.files).forEach(uploadClientFile);
  input.value = '';
}

function uploadClientFile(file) {
  const id = _clientEditId;
  if (!id) { toast('Enregistrez le client d\'abord', 'err'); return; }
  const allowed = ['image/jpeg','image/png','image/gif','image/webp','application/pdf','image/tiff'];
  if (!allowed.includes(file.type)) { toast(`Type non autorisé: ${file.type}`, 'err'); return; }
  if (file.size > 5 * 1024 * 1024) { toast('Fichier > 5 Mo', 'err'); return; }

  const reader = new FileReader();
  reader.onload = async e => {
    const b64 = e.target.result.split(',')[1];
    try {
      await api(`/api/clients/${id}/files`, 'POST', {
        filename:     file.name,
        content_type: file.type,
        file_data:    b64,
      });
      toast(`${file.name} ajouté ✓`);
      renderClientFileList(id);
    } catch(err) { toast(err.message, 'err'); }
  };
  reader.readAsDataURL(file);
}

async function renderClientFileList(cid) {
  const list = document.getElementById('client-files-list');
  if (!list) return;
  if (!cid) { list.innerHTML = ''; return; }
  try {
    const files = await api(`/api/clients/${cid}/files`) || [];
    if (!files.length) { list.innerHTML = '<div style="font-size:10px;color:var(--muted)">Aucun fichier</div>'; return; }
    list.innerHTML = files.map(f => {
      const sizeKb = Math.round((f.file_size || 0) / 1024);
      const isImg  = (f.content_type || '').startsWith('image/');
      return `<div style="display:flex;align-items:center;gap:6px;padding:3px 0;border-bottom:1px solid var(--border)">
        <span style="font-size:14px">${isImg ? '🖼️' : '📄'}</span>
        <a href="/api/clients/${cid}/files/${f.id}/download" target="_blank"
           style="flex:1;font-size:11px;color:var(--accent);text-decoration:none;overflow:hidden;text-overflow:ellipsis;white-space:nowrap"
           title="${escapeHtml(f.filename)}">${escapeHtml(f.filename)}</a>
        <span style="font-size:10px;color:var(--muted);white-space:nowrap">${sizeKb} Ko</span>
        <button class="fbtn" style="color:var(--red)" onclick="deleteClientFile(${cid},${f.id})">✕</button>
      </div>`;
    }).join('');
  } catch(e) { list.innerHTML = `<div style="color:var(--red);font-size:11px">${e.message}</div>`; }
}

async function deleteClientFile(cid, fid) {
  try {
    await api(`/api/clients/${cid}/files/${fid}`, 'DELETE');
    toast('Fichier supprimé');
    renderClientFileList(cid);
  } catch(e) { toast(e.message, 'err'); }
}

// ── Save / Edit / New ──────────────────────────────────────

async function saveClient() {
  const id  = $('client-edit-id').value;
  const nom = $('client-nom').value.trim();
  if (!nom) { toast('Nom obligatoire', 'err'); return; }

  const params = {};
  _clientCustomParams.filter(p => p.key.trim()).forEach(p => { params[p.key.trim()] = p.value; });

  const data = {
    nom,
    contact:          $('client-contact').value.trim()   || null,
    matricule_fiscal: $('client-mf').value.trim()        || null,
    telephone:        $('client-tel').value.trim()       || null,
    email:            $('client-email').value.trim()     || null,
    ville:            $('client-ville').value.trim()     || null,
    pays:             $('client-pays').value.trim()      || 'Tunisie',
    adresse:          $('client-adresse').value.trim()   || null,
    notes:            $('client-notes').value.trim()     || null,
    mode_reglement:   $('client-reglement').value        || null,
    plafond_credit:   $('client-plafond')?.value === '' ? null : parseFloat($('client-plafond').value),
    delai_paiement_jours: $('client-delai')?.value === '' ? null : parseInt($('client-delai').value, 10),
    soumis_retenue:   !!$('client-retenue')?.checked,
    actif:            $('client-status')?.value === 'true',
    parametres_custom: params,
    alerte_paiement:       !!document.getElementById('client-alerte-check')?.checked,
    alerte_paiement_motif: document.getElementById('client-alerte-motif')?.value.trim() || null,
  };

  try {
    if (id) {
      await api(`/api/clients/${id}`, 'PUT', data);
      toast('Client mis à jour ✓');
    } else {
      const res = await api('/api/clients', 'POST', data);
      _clientEditId = res.id;
      toast(`${res.code} créé ✓`);
    }
    closeModal('m-client');
    loadClients();
  } catch(e) { toast(e.message, 'err'); }
}

async function editClient(id) {
  try {
    const c = await api(`/api/clients/${id}`);
    _clientEditId = id;
    _clientCustomParams = [];

    // Populate form
    $('client-edit-id').value          = id;
    $('client-modal-title').textContent = 'MODIFIER CLIENT';
    $('client-nom').value              = c.nom || '';
    $('client-contact').value          = c.contact || '';
    $('client-mf').value               = c.matricule_fiscal || '';
    $('client-tel').value              = c.telephone || '';
    $('client-email').value            = c.email || '';
    $('client-ville').value            = c.ville || 'Sfax';
    $('client-pays').value             = c.pays || 'Tunisie';
    $('client-adresse').value          = c.adresse || '';
    $('client-notes').value            = c.notes || '';
    $('client-reglement').value        = c.mode_reglement || '';
    if ($('client-plafond')) $('client-plafond').value = c.plafond_credit == null ? '' : c.plafond_credit;
    if ($('client-delai'))   $('client-delai').value   = c.delai_paiement_jours == null ? '' : c.delai_paiement_jours;
    if ($('client-retenue')) $('client-retenue').checked = !!c.soumis_retenue;
    if ($('client-status')) $('client-status').value = c.actif ? 'true' : 'false';

    // Code preview (existing code)
    if ($('client-code-preview')) $('client-code-preview').textContent = c.code || '—';

    // Custom params — auto-expand section if there is data
    const raw = c.parametres_custom;
    if (raw && typeof raw === 'object') {
      Object.entries(raw).forEach(([k,v]) => _clientCustomParams.push({ key: k, value: String(v) }));
    }
    renderClientParams();
    const paramsBody = document.getElementById('client-params-body');
    const paramsIcon = document.getElementById('client-params-toggle-icon');
    const hasParams  = _clientCustomParams.length > 0;
    if (paramsBody) { paramsBody.style.display = hasParams ? 'block' : 'none'; }
    if (paramsIcon) { paramsIcon.textContent    = hasParams ? '▼' : '▶'; }

    // Alerte paiement
    const alerteCheck = document.getElementById('client-alerte-check');
    const alerteMotif = document.getElementById('client-alerte-motif');
    const alerteBody  = document.getElementById('client-alerte-body');
    const alerteIcon  = document.getElementById('client-alerte-toggle-icon');
    const alerteBadge = document.getElementById('client-alerte-badge');
    if (alerteCheck) alerteCheck.checked = !!c.alerte_paiement;
    if (alerteMotif) alerteMotif.value   = c.alerte_paiement_motif || '';
    const alerteOpen = !!c.alerte_paiement;
    if (alerteBody)  alerteBody.style.display = alerteOpen ? 'block' : 'none';
    if (alerteIcon)  alerteIcon.innerHTML     = alerteOpen ? '&#9662;' : '&#9656;';
    if (alerteBadge) alerteBadge.style.display = alerteOpen ? 'inline-block' : 'none';
    const alerteMotifWrap = document.getElementById('client-alerte-motif-wrap');
    if (alerteMotifWrap) alerteMotifWrap.style.display = alerteOpen ? 'block' : 'none';

    // Files — always open section when editing so the list is immediately visible
    const filesBody = document.getElementById('client-files-body');
    const filesIcon = document.getElementById('client-files-toggle-icon');
    if (filesBody) { filesBody.style.display = 'block'; }
    if (filesIcon) { filesIcon.textContent   = '▼'; }
    renderClientFileList(id);

    openModal('m-client');
  } catch(e) { toast('Erreur: ' + e.message, 'err'); }
}

async function newClient() {
  _clientEditId = null;
  _clientCustomParams = [];

  $('client-edit-id').value = '';
  $('client-modal-title').textContent = 'NOUVEAU CLIENT';
  ['client-nom','client-contact','client-mf','client-tel','client-email','client-adresse','client-notes']
    .forEach(id => { const el = $(id); if (el) el.value = ''; });
  $('client-ville').value    = 'Sfax';
  $('client-pays').value     = 'Tunisie';
  $('client-reglement').value = '';
  if ($('client-status')) $('client-status').value = 'true';

  // Load next code preview
  try {
    const res = await api('/api/clients/next-code');
    if ($('client-code-preview')) $('client-code-preview').textContent = res.code || 'CLT-XXX';
  } catch { if ($('client-code-preview')) $('client-code-preview').textContent = 'CLT-XXX'; }

  renderClientParams();
  const fileList = document.getElementById('client-files-list');
  if (fileList) fileList.innerHTML = '<div style="font-size:10px;color:var(--muted)">Enregistrez d\'abord le client pour pouvoir joindre des fichiers.</div>';

  // Reset alerte paiement section
  const alerteCheck2 = document.getElementById('client-alerte-check');
  const alerteMotif2 = document.getElementById('client-alerte-motif');
  if (alerteCheck2) alerteCheck2.checked = false;
  if (alerteMotif2) alerteMotif2.value   = '';
  const alerteBody2 = document.getElementById('client-alerte-body');
  const alerteIcon2 = document.getElementById('client-alerte-toggle-icon');
  const alerteBadge2 = document.getElementById('client-alerte-badge');
  const alerteMotifWrap2 = document.getElementById('client-alerte-motif-wrap');
  if (alerteBody2)     alerteBody2.style.display     = 'none';
  if (alerteIcon2)     alerteIcon2.innerHTML          = '&#9656;';
  if (alerteBadge2)    alerteBadge2.style.display     = 'none';
  if (alerteMotifWrap2) alerteMotifWrap2.style.display = 'none';

  // Close sections
  ['client-params-body','client-files-body'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.style.display = 'none';
  });
  const pi = document.getElementById('client-params-toggle-icon');
  const fi = document.getElementById('client-files-toggle-icon');
  if (pi) pi.innerHTML = '&#9656;';
  if (fi) fi.innerHTML = '&#9656;';

  openModal('m-client');
}

async function deleteClient(id) {
  if (!confirm('Supprimer ce client ?')) return;
  try {
    await api(`/api/clients/${id}`, 'DELETE', { reason: 'Suppression manuelle' });
    toast('Client supprimé'); loadClients();
  } catch(e) { toast(e.message, 'err'); }
}

// ── Client Statement (Relevé de compte) ───────────────────

let _cspData = null;

async function showClientStatement(cid) {
  const panel = document.getElementById('client-statement-panel');
  if (!panel) return;
  panel.style.display = 'flex';
  document.getElementById('csp-title').textContent = '…';
  document.getElementById('csp-kpis').innerHTML = '';
  document.getElementById('csp-body').innerHTML = '<div style="padding:2rem;color:var(--muted);font-size:12px">Chargement…</div>';

  try {
    const s = await api(`/api/clients/${cid}/statement`);
    _cspData = s;
    const c    = s.client || {};
    const ofs  = s.ofs    || [];
    const done = ofs.filter(o => o.statut === 'COMPLETED');
    const sm   = {
      total_ofs:          ofs.length,
      total_completed:    done.length,
      total_in_progress:  ofs.filter(o => o.statut === 'IN_PROGRESS').length,
      montant_ht_total:   done.reduce((acc, o) => acc + parseFloat(o.montant_ht || 0), 0),
    };

    document.getElementById('csp-title').textContent = c.nom || 'Client';

    const fmtM = v => {
      const n = parseFloat(v || 0);
      return n > 0 ? n.toLocaleString('fr-TN', {minimumFractionDigits:3, maximumFractionDigits:3}) + ' TND' : '—';
    };
    const kpi = (lbl, val, color='var(--text)') =>
      `<div style="padding:.65rem 1rem;border-right:1px solid var(--border)">
         <div style="font-size:9px;color:var(--muted);font-family:'IBM Plex Mono',monospace;letter-spacing:1px">${lbl}</div>
         <div style="font-size:16px;font-weight:700;color:${color};font-family:'IBM Plex Mono',monospace">${val}</div>
       </div>`;
    document.getElementById('csp-kpis').innerHTML =
      kpi('TOTAL OFs', sm.total_ofs || 0) +
      kpi('TERMINÉS', sm.total_completed || 0, 'var(--green)') +
      kpi('EN COURS', sm.total_in_progress || 0, '#f59e0b') +
      kpi('CA HT TOTAL', fmtM(sm.montant_ht_total), 'var(--accent)');

    const fmtD = d => d ? String(d).slice(0,10) : '—';
    const stBadge = s2 => {
      const m = {COMPLETED:'var(--green)',IN_PROGRESS:'#f59e0b',APPROVED:'var(--blue)',DRAFT:'var(--muted)',CANCELLED:'var(--red)'};
      return `<span style="font-size:9px;padding:1px 6px;border-radius:3px;background:${(m[s2]||'var(--muted)')}22;color:${m[s2]||'var(--muted)'};font-family:'IBM Plex Mono',monospace;border:1px solid ${m[s2]||'var(--muted)'}44">${s2||'—'}</span>`;
    };

    const rows = (s.ofs || []).map(o => `
      <tr style="border-bottom:1px solid var(--border);font-size:11px">
        <td style="padding:6px 8px;font-family:'IBM Plex Mono',monospace;font-size:10px;font-weight:600;color:var(--accent);cursor:pointer" onclick="closeClientStatement();openOFDetail(${o.id})">${escapeHtml(o.numero||'—')}</td>
        <td style="padding:6px 8px">${escapeHtml(o.produit_nom||'—')}</td>
        <td style="padding:6px 8px;text-align:center">${o.quantite||'—'}</td>
        <td style="padding:6px 8px">${stBadge(o.statut)}</td>
        <td style="padding:6px 8px;font-family:'IBM Plex Mono',monospace;font-size:10px;color:${parseFloat(o.montant_ht||0)>0?'var(--green)':'var(--muted)'}">
          ${fmtM(o.montant_ht)}</td>
        <td style="padding:6px 8px;font-family:'IBM Plex Mono',monospace;font-size:10px">${fmtD(o.date_echeance)}</td>
        <td style="padding:6px 8px;font-size:10px">${o.bl_numero ? `<span style="color:var(--accent)">${escapeHtml(o.bl_numero)}</span>` : '—'}</td>
      </tr>`).join('');

    document.getElementById('csp-body').innerHTML = `
      <div style="margin-bottom:1rem;padding:.65rem .85rem;background:var(--bg2);border:1px solid var(--border);border-radius:6px;font-size:11px">
        <div style="display:flex;gap:1.5rem;flex-wrap:wrap">
          ${c.code ? `<span style="color:var(--muted)">Code : <strong>${escapeHtml(c.code)}</strong></span>` : ''}
          ${c.matricule_fiscal ? `<span style="color:var(--muted)">MF : <strong>${escapeHtml(c.matricule_fiscal)}</strong></span>` : ''}
          ${c.telephone ? `<span style="color:var(--muted)">Tél : <strong>${escapeHtml(c.telephone)}</strong></span>` : ''}
          ${c.ville ? `<span style="color:var(--muted)">Ville : <strong>${escapeHtml(c.ville)}</strong></span>` : ''}
        </div>
      </div>
      ${rows.length ? `
      <div class="tw" style="overflow-x:auto">
        <table style="width:100%;border-collapse:collapse">
          <thead><tr style="background:var(--bg3);border-bottom:2px solid var(--border)">
            <th style="text-align:left;font-size:9px;font-family:'IBM Plex Mono',monospace;padding:6px 8px;color:var(--muted);letter-spacing:1px">N° OF</th>
            <th style="text-align:left;font-size:9px;font-family:'IBM Plex Mono',monospace;padding:6px 8px;color:var(--muted);letter-spacing:1px">PRODUIT</th>
            <th style="text-align:center;font-size:9px;font-family:'IBM Plex Mono',monospace;padding:6px 8px;color:var(--muted);letter-spacing:1px">QTÉ</th>
            <th style="text-align:left;font-size:9px;font-family:'IBM Plex Mono',monospace;padding:6px 8px;color:var(--muted);letter-spacing:1px">STATUT</th>
            <th style="text-align:left;font-size:9px;font-family:'IBM Plex Mono',monospace;padding:6px 8px;color:var(--muted);letter-spacing:1px">MONTANT HT</th>
            <th style="text-align:left;font-size:9px;font-family:'IBM Plex Mono',monospace;padding:6px 8px;color:var(--muted);letter-spacing:1px">ÉCHÉANCE</th>
            <th style="text-align:left;font-size:9px;font-family:'IBM Plex Mono',monospace;padding:6px 8px;color:var(--muted);letter-spacing:1px">BL</th>
          </tr></thead>
          <tbody>${rows}</tbody>
          <tfoot><tr style="background:var(--bg3);border-top:2px solid var(--border)">
            <td colspan="4" style="padding:8px;font-size:11px;font-weight:700;color:var(--text);font-family:'IBM Plex Mono',monospace">TOTAL TERMINÉS</td>
            <td style="padding:8px;font-family:'IBM Plex Mono',monospace;font-size:12px;font-weight:700;color:var(--green)">${fmtM(sm.montant_ht_total)}</td>
            <td colspan="2"></td>
          </tr></tfoot>
        </table>
      </div>` : '<div style="color:var(--muted);font-size:12px;text-align:center;padding:3rem">Aucun OF pour ce client</div>'}`;
  } catch(e) { toast('Erreur relevé: ' + e.message, 'err'); }
}

function closeClientStatement() {
  const panel = document.getElementById('client-statement-panel');
  if (panel) panel.style.display = 'none';
  _cspData = null;
}

function printClientStatement() {
  if (!_cspData) return;
  const s  = _cspData;
  const sm = s.summary || {};
  const c  = s.client  || {};
  const fmtM = v => parseFloat(v||0).toLocaleString('fr-TN',{minimumFractionDigits:3,maximumFractionDigits:3})+' TND';
  const fmtD = d => d ? String(d).slice(0,10) : '—';
  const rows = (s.ofs||[]).map(o => `<tr><td>${escapeHtml(o.numero||'—')}</td><td>${escapeHtml(o.produit_nom||'—')}</td>
    <td>${o.quantite||'—'}</td><td>${o.statut||'—'}</td>
    <td>${fmtM(o.montant_ht)}</td><td>${fmtD(o.date_echeance)}</td><td>${escapeHtml(o.bl_numero||'—')}</td></tr>`).join('');
  const w = window.open('','_blank','width=900,height=700,scrollbars=yes');
  if (!w) { toast('Popup bloquée par le navigateur', 'err'); return; }
  w.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>Relevé — ${escapeHtml(c.nom||'')}</title>
    <style>body{font-family:'Courier New',monospace;background:#fff;color:#111;margin:2rem}
    h1{font-size:14px;letter-spacing:2px;text-transform:uppercase;color:#d42b2b}
    table{width:100%;border-collapse:collapse;font-size:11px;margin-top:1rem}
    th{background:#f0f0f0;border:1px solid #ccc;padding:5px 8px;text-align:left}
    td{border:1px solid #ddd;padding:5px 8px}tfoot td{font-weight:700;background:#f9f9f9}
    .meta{font-size:11px;color:#555;margin:.25rem 0}</style></head><body>
    <h1>Relevé de compte — ${escapeHtml(c.nom||'')}</h1>
    <p class="meta">Code: ${escapeHtml(c.code||'—')} | MF: ${escapeHtml(c.matricule_fiscal||'—')} | Tél: ${escapeHtml(c.telephone||'—')}</p>
    <p class="meta">Total OFs: ${sm.total_ofs||0} | Terminés: ${sm.total_completed||0} | En cours: ${sm.total_in_progress||0}</p>
    <table><thead><tr><th>N° OF</th><th>Produit</th><th>Qté</th><th>Statut</th><th>Montant HT</th><th>Échéance</th><th>BL</th></tr></thead>
    <tbody>${rows}</tbody>
    <tfoot><tr><td colspan="4"><strong>TOTAL TERMINÉS</strong></td><td><strong>${fmtM(sm.montant_ht_total)}</strong></td><td colspan="2"></td></tr></tfoot>
    </table><script>window.print();<\/script></body></html>`);
  w.document.close();
}

// ── Page Loader ────────────────────────────────────────────
globalThis.pageLoaders = globalThis.pageLoaders || {};
globalThis.pageLoaders['clients'] = () => { loadClients(); };
