// ── operators.js ─────────────────────────────────────────
let _opsDT = null;

const _ROLE_LABEL = { CHEF_ATELIER:'Chef Atelier', RESPONSABLE:'Responsable', TECHNICIEN:'Technicien', OPERATEUR:'Opérateur' };
const _ROLE_CLS   = { CHEF_ATELIER:'b-approved', RESPONSABLE:'b-inprogress', TECHNICIEN:'b-normal', OPERATEUR:'b-draft' };

function _initOpsDT() {
  if (_opsDT) return;
  _opsDT = new DataTable('ops-dt', {
    columns: [
      {
        key: '_avatar', label: '', width: '46px',
        render: o => {
          const init = (o.prenom[0]||'') + (o.nom[0]||'');
          return `<div style="width:34px;height:34px;border-radius:50%;background:var(--red);display:flex;align-items:center;justify-content:center;font-family:'Bebas Neue',sans-serif;font-size:14px;color:#fff;flex-shrink:0">${init}</div>`;
        }
      },
      { key: 'prenom', label: 'Prénom', sortable: true },
      { key: 'nom',    label: 'Nom',    sortable: true, render: o => `<strong>${escapeHtml(o.nom)}</strong>` },
      {
        key: 'specialite', label: 'Spécialité', sortable: true,
        render: o => `<span class="badge b-draft">${escapeHtml(o.specialite || '—')}</span>`
      },
      {
        key: 'role', label: 'Rôle', sortable: true,
        render: o => {
          const lbl = _ROLE_LABEL[o.role || 'OPERATEUR'] || 'Opérateur';
          const cls = _ROLE_CLS[o.role  || 'OPERATEUR'] || 'b-draft';
          return `<span class="badge ${cls}" style="font-size:9px">${lbl}</span>`;
        }
      },
      {
        key: 'telephone', label: 'Téléphone', width: '120px',
        render: o => `<span style="font-family:'IBM Plex Mono',monospace;font-size:11px">${escapeHtml(o.telephone || '—')}</span>`
      },
      {
        key: 'taux_horaire', label: 'Taux', sortable: true, type: 'number',
        render: o => {
          const t = o.type_taux === 'PIECE' ? `${o.taux_piece} TND/pcs`
                  : o.type_taux === 'BOTH'  ? `${o.taux_horaire} TND/h + ${o.taux_piece} TND/pcs`
                  :                           `${o.taux_horaire} TND/h`;
          return `<span style="font-family:'IBM Plex Mono',monospace;font-size:11px;color:var(--accent)">${t}</span>`;
        }
      },
      {
        key: 'statut', label: 'Statut', sortable: true,
        render: o => {
          let lbl = 'ACTIF', cls = 'b-completed';
          if (o.statut) {
            lbl = o.statut;
            cls = o.statut === 'ACTIF' ? 'b-completed' : (o.statut === 'CONGE' ? 'b-normal' : 'b-draft');
          } else {
            const active = o.actif !== undefined ? !!o.actif : true;
            lbl = active ? 'ACTIF' : 'INACTIF';
            cls = active ? 'b-completed' : 'b-draft';
          }
          return `<span class="badge ${cls}">${lbl}</span>`;
        }
      },
      {
        key: '_actions', label: t('col.actions'), width: '100px',
        render: o => {
          const oJson = escapeHtml(JSON.stringify(o));
          const editBtn = `<button class="fbtn" onclick="openEditOperateur(${oJson})" title="Modifier">✎</button>`;
          const delBtn  = `<button class="fbtn" style="color:var(--red)" onclick="deleteOperateur(${o.id})" title="Désactiver">✕</button>`;
          const userBtn = o.user_id
            ? `<button class="fbtn" onclick="goToUserAccount('${(o.prenom+' '+o.nom).replace(/'/g,"\\'")}')" title="Compte lié (${o.user_role||'OPERATOR'}) — cliquer pour voir" style="color:#4caf50;font-size:14px">🔓</button>`
            : `<button class="fbtn" onclick="openCreateUserModal(${oJson})" title="Aucun compte — créer un accès" style="color:var(--muted);font-size:14px">🔒</button>`;
          return `<div style="display:flex;gap:3px">${userBtn}${editBtn}${delBtn}</div>`;
        }
      },
    ],
    idKey:          'id',
    selectable:     false,
    exportable:     true,
    searchable:     true,
    columnFilters:  true,
    exportFilename: 'operateurs',
    storageKey:     'operators',
    emptyMsg:       'Aucun opérateur',
  });
}

async function loadOperators(queryString = '') {
  try {
    const params = new URLSearchParams(queryString);
    const search = params.get('search') || '';
    const roles = params.getAll('role').length ? params.getAll('role') : (params.get('role') ? [params.get('role')] : []);

    const ops = await api('/api/operateurs') || [];
    let filtered = ops;

    const normalize = txt => (txt||'').toString().normalize('NFD').replace(/\p{Diacritic}/gu,'').toUpperCase();

    if (search) {
      const q = search.toLowerCase();
      filtered = filtered.filter(o =>
        (o.prenom && o.prenom.toLowerCase().includes(q)) ||
        (o.nom && o.nom.toLowerCase().includes(q))
      );
    }

    if (roles && roles.length) {
      const roleMap = {
        'CHEF ATELIER': 'CHEF_ATELIER', 'CHEF_ATELIER': 'CHEF_ATELIER',
        'RESPONSABLE': 'RESPONSABLE', 'TECHNICIEN': 'TECHNICIEN',
        'OPERATEUR': 'OPERATEUR', 'OPERADOR': 'OPERATEUR'
      };
      const wanted = roles.map(r => roleMap[ normalize(r) ] || normalize(r));
      filtered = filtered.filter(o => wanted.includes( normalize(o.role) ));
    }

    const statusRaw = params.get('status') || '';
    if (statusRaw) {
      const statusMap = {
        'ACTIF':'ACTIF','ACTIVE':'ACTIF','INACTIF':'INACTIF','INACTIVE':'INACTIF',
        'CONGE':'CONGE','RETRAITE':'RETRAITE','TRUE':'ACTIF','FALSE':'INACTIF'
      };
      const mappedStatus = statusMap[statusRaw.toUpperCase()] || statusRaw.toUpperCase();
      filtered = filtered.filter(o => {
        if (o.statut) return o.statut === mappedStatus;
        if (o.actif !== undefined) return (!!o.actif ? 'ACTIF' : 'INACTIF') === mappedStatus;
        return mappedStatus === 'ACTIF';
      });
    }

    _initOpsDT();
    _opsDT.render(filtered);
  } catch(e) { toast('Erreur opérateurs: ' + e.message, 'err'); }
}

function openNewOperateur() {
  $('op-edit-id').value = '';
  ['op-prenom','op-nom','op-tel','op-email'].forEach(id => $(id).value='');
  $('op-spec').value = 'Ponçage';
  if ($('op-role')) $('op-role').value = 'OPERATEUR';
  if ($('op-status')) $('op-status').value = 'ACTIF';
  $('op-taux-type').value = 'HORAIRE';
  $('op-taux-h').value = '0'; $('op-taux-p').value = '0';
  onTauxTypeChange();
  openModal('m-op');
}

function openEditOperateur(o) {
  $('op-edit-id').value  = o.id;
  $('op-prenom').value   = o.prenom;
  $('op-nom').value      = o.nom;
  $('op-spec').value     = o.specialite;
  $('op-tel').value      = o.telephone||'';
  $('op-email').value    = o.email||'';
  if ($('op-role')) $('op-role').value = o.role || 'OPERATEUR';
  let status = 'ACTIF';
  if (o.statut) { status = o.statut; }
  else if (o.actif !== undefined) { status = !!o.actif ? 'ACTIF' : 'INACTIF'; }
  if ($('op-status')) $('op-status').value = status;
  $('op-taux-type').value = o.type_taux||'HORAIRE';
  $('op-taux-h').value   = o.taux_horaire||0;
  $('op-taux-p').value   = o.taux_piece||0;
  onTauxTypeChange();
  openModal('m-op');
}

function onTauxTypeChange() {
  const t = $('op-taux-type').value;
  $('taux-h-row').style.display = t==='PIECE' ? 'none' : '';
  $('taux-p-row').style.display = t==='HORAIRE' ? 'none' : '';
}

async function saveOperateur() {
  const id = $('op-edit-id').value;
  if (!$('op-prenom').value||!$('op-nom').value) { toast('Prénom et Nom requis','err'); return; }
  const statusValue = $('op-status')?.value || 'ACTIF';
  const data = {
    prenom: $('op-prenom').value, nom: $('op-nom').value,
    specialite: $('op-spec').value,
    role: $('op-role')?.value || 'OPERATEUR',
    statut: statusValue,
    actif: statusValue === 'ACTIF' ? true : false,
    telephone: $('op-tel').value||null, email: $('op-email').value||null,
    type_taux: $('op-taux-type').value,
    taux_horaire: parseFloat($('op-taux-h').value)||0,
    taux_piece:   parseFloat($('op-taux-p').value)||0,
  };
  try {
    if (id) { await api(`/api/operateurs/${id}`,'PUT',data); toast('Opérateur mis à jour ✓'); }
    else    { await api('/api/operateurs','POST',data); toast('Opérateur créé ✓'); }
    closeModal('m-op'); loadOperators();
  } catch(e) { toast(e.message,'err'); }
}

async function deleteOperateur(id) {
  if (!confirm('Désactiver cet opérateur ?')) return;
  try { await api(`/api/operateurs/${id}`,'DELETE'); toast('Opérateur désactivé'); loadOperators(); }
  catch(e) { toast(e.message,'err'); }
}

// ── Créer compte utilisateur ──────────────────────────────

function regenPin() {
  const pin = String(Math.floor(1000 + Math.random() * 9000));
  $('op-user-pin').value = pin;
}

function openCreateUserModal(o) {
  $('op-user-op-id').value = o.id;
  $('op-user-name').textContent = `${o.prenom} ${o.nom}`;
  $('op-user-role').value = 'OPERATOR';
  regenPin();
  openModal('m-op-user');
}

function goToUserAccount(name) {
  navigate('users');
  setTimeout(() => {
    const searchEl = document.querySelector('#users-dt input[type="text"]');
    if (searchEl) { searchEl.value = name; searchEl.dispatchEvent(new Event('input')); }
  }, 350);
}

async function saveOperateurUser() {
  const opId = $('op-user-op-id').value;
  const pin  = ($('op-user-pin').value || '').trim();
  const role = $('op-user-role').value;
  if (!pin || pin.length < 4) { toast('PIN trop court (minimum 4 chiffres)', 'err'); return; }
  if (!/^\d+$/.test(pin))     { toast('Le PIN doit contenir uniquement des chiffres', 'err'); return; }
  try {
    const res = await api(`/api/operateurs/${opId}/create-user`, 'POST', { pin, role });
    closeModal('m-op-user');
    const finalPin = (res && res.pin) || pin;   // non-admins get a server-generated PIN
    if (navigator.clipboard) navigator.clipboard.writeText(finalPin).catch(() => {});
    toast(`Compte créé · PIN: ${finalPin} (copié dans le presse-papiers)`, 'ok');
    loadOperators();
  } catch(e) { toast(e.message, 'err'); }
}

function initOperatorsFilterBar() { /* no-op — filter bar removed */ }

// ── Page Loader ────────────────────────────────────────────
window.pageLoaders = window.pageLoaders || {};
window.pageLoaders['operators'] = () => { loadOperators(); };
