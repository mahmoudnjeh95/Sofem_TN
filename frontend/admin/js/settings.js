// ── settings.js v11 ──────────────────────────────────────
let _settings = {};
let _displaySettings = {};
let _activeTab = 'systeme';

// Audit tab state
let _auditAllRows = [];
let _auditPage    = 0;
let _auditFilter  = '';
const AUDIT_PAGE_SIZE = 50;

// Users tab state
let _settingsUsers   = [];
let _settingsOps     = [];
let _settingsOptypes = [];
let _editOpsUserId   = null;
const _pinOrigHTML   = {};

// ── Display settings (localStorage) ──────────────────────
const DISPLAY_DEFAULTS = {
  date_format:       'DD/MM/YYYY',
  number_format:     'FR',
  currency_position: 'after',
  dash_of_count:     6,
  auto_refresh_sec:  0,
  default_page:      'dashboard',
  accent_color:      '#D42B2B',
  toast_duration:    3,
  show_bl_col:       true,
  show_chef_col:     true,
  show_client_col:   true,
  compact_table:     false,
  theme:             'dark',
};

function loadDisplaySettings() {
  try {
    const saved = JSON.parse(localStorage.getItem('sofem_display') || '{}');
    _displaySettings = { ...DISPLAY_DEFAULTS, ...saved };
  } catch { _displaySettings = { ...DISPLAY_DEFAULTS }; }
}

function saveDisplaySettings() {
  localStorage.setItem('sofem_display', JSON.stringify(_displaySettings));
}

window.getDisplaySetting = (key) => _displaySettings[key] ?? DISPLAY_DEFAULTS[key];

// ── System settings groups ────────────────────────────────
const SYSTEM_GROUPS = {
  societe: {
    icon: '🏢', label: 'Informations Société',
    desc: 'Apparaissent sur tous les PDFs — Fiche, Facture, BL, DA, BC',
    color: 'var(--blue)',
    fields: [
      { cle:'societe_nom',       label:'Nom société',          type:'text',  full:false },
      { cle:'societe_tagline',   label:'Activité / Tagline',   type:'text',  full:true  },
      { cle:'societe_adresse',   label:'Adresse',              type:'text',  full:false },
      { cle:'societe_ville',     label:'Ville',                type:'text',  full:false },
      { cle:'societe_telephone', label:'Téléphone',            type:'text',  full:false },
      { cle:'societe_email',     label:'Email',                type:'email', full:false },
      { cle:'societe_website',   label:'Site web',             type:'text',  full:false },
      { cle:'societe_mf',        label:'Matricule Fiscal',     type:'text',  full:false },
      { cle:'societe_rc',        label:'Registre de Commerce', type:'text',  full:false },
    ]
  },
  finance: {
    icon: '💰', label: 'Paramètres Financiers',
    desc: 'Utilisés dans les calculs de coût et les factures',
    color: 'var(--green)',
    fields: [
      { cle:'tva_rate',            label:'TVA (%)',                     type:'number', step:'0.1',   full:false },
      { cle:'fodec_rate',          label:'FODEC (%)',                   type:'number', step:'0.1',   full:false, default:1 },
      { cle:'timbre_montant',      label:'Montant Timbre (TND)',        type:'number', step:'0.001', full:false },
      { cle:'devise',              label:'Devise',                      type:'text',                 full:false },
      { cle:'overhead_pct',        label:'Frais généraux (%)',          type:'number', step:'0.1',   full:false },
      { cle:'prix_horaire_defaut', label:'Prix horaire défaut (TND/h)', type:'number', step:'0.001', full:false },
      { cle:'prix_piece_defaut',   label:'Prix pièce défaut (TND/pcs)', type:'number', step:'0.001', full:false },
    ]
  },
  workflow: {
    icon: '🔄', label: 'Workflow Production',
    desc: 'Contrôle le comportement automatique du système',
    color: 'var(--accent)',
    fields: [
      { cle:'bl_auto_creation',     label:'Créer BL automatiquement à la création OF',              type:'boolean', full:true },
      { cle:'stock_deduction_auto', label:'Déduire stock au démarrage production',                  type:'boolean', full:true },
      { cle:'cq_avant_completed',   label:'Exiger contrôle qualité avant OF TERMINÉ',               type:'boolean', full:true },
      { cle:'cq_auto_creation',     label:'Créer automatiquement ticket qualité après OF terminé',  type:'boolean', full:true },
    ]
  },
  numerotation: {
    icon: '🔢', label: 'Numérotation Documents',
    desc: 'Formats de série pour tous les types de documents (ex: OF-{YYYY}-{NNN})',
    color: '#06B6D4',
    fields: [
      { cle:'of_numero_format', label:'Format numéro OF',      type:'text', full:false, default:'OF-{YYYY}-{NNN}' },
      { cle:'da_numero_format', label:'Format numéro DA',      type:'text', full:false, default:'DA-{YYYY}-{NNN}' },
      { cle:'bc_numero_format', label:'Format numéro BC',      type:'text', full:false, default:'BC-{YYYY}-{NNN}' },
      { cle:'fa_numero_format', label:'Format numéro Facture', type:'text', full:false, default:'FA-{YYYY}-{NNN}' },
      { cle:'bl_numero_format', label:'Format numéro BL',      type:'text', full:false, default:'BL-{YYYY}-{NNN}' },
    ]
  },
  planification: {
    icon: '🏭', label: 'Calendrier Usine',
    desc: 'Heures et jours ouvrés — utilisés par le calcul OEE et les alertes de retard',
    color: '#10B981',
    fields: [
      { cle:'usine_heure_debut',     label:'Heure début (HH:MM)',            type:'text',   full:false, default:'08:00' },
      { cle:'usine_heure_fin',       label:'Heure fin (HH:MM)',              type:'text',   full:false, default:'17:00' },
      { cle:'usine_nb_shifts',       label:'Nombre de shifts / jour',        type:'number', full:false, default:1 },
      { cle:'usine_duree_pause_min', label:'Durée pauses totales (min/jour)',type:'number', full:false, default:60 },
      { cle:'capacite_journaliere_h',label:'Capacité journalière (heures)',  type:'number', step:'0.5', full:false, default:8 },
      { cle:'usine_jours_travail',   label:'Jours ouvrés (1=Lun … 7=Dim, ex: 1,2,3,4,5)', type:'text', full:true, default:'1,2,3,4,5' },
    ]
  },
  alertes: {
    icon: '🔔', label: 'Seuils & Alertes',
    desc: 'Déclencheurs pour les alertes automatiques',
    color: '#F97316',
    fields: [
      { cle:'stock_alerte_auto',   label:'Alertes stock automatiques',              type:'boolean', full:true  },
      { cle:'retard_alerte_jours', label:'Alerte retard OF (jours avant échéance)', type:'number',  full:false },
      { cle:'urgent_auto_jours',   label:'Auto-URGENT si retard > X jours',         type:'number',  full:false },
    ]
  },
  pdf: {
    icon: '📄', label: 'Documents & PDF',
    desc: 'Personnalisation des documents générés',
    color: '#8B5CF6',
    fields: [
      { cle:'pdf_rev',           label:'Révision documents (ENR)', type:'text',     full:false },
      { cle:'pdf_pied_custom',   label:'Pied de page PDF',         type:'text',     full:true  },
      { cle:'pdf_entete_custom', label:'En-tête personnalisé',     type:'textarea', full:true  },
    ]
  },
  backup: {
    icon: '💽', label: 'Sauvegardes',
    desc: 'Dossier local utilisé par la sauvegarde nocturne et les exports manuels',
    color: 'var(--accent)',
    fields: [
      { cle:'backup_local_path', label:'Dossier local des sauvegardes', type:'text', full:true, default:'C:\\SOFEM_BACKUPS' },
    ]
  },
  acces: {
    icon: '🔐', label: 'Gestion des Accès',
    desc: 'Politiques de sécurité, de rôles et d\'approbation',
    color: 'var(--red)',
    fields: [
      { cle:'session_timeout_min',   label:'Timeout session (minutes)',             type:'number', full:false },
      { cle:'pin_min_length',        label:'Longueur PIN minimum',                  type:'number', full:false },
      { cle:'da_auto_approve_seuil', label:'Auto-approuver DA sous X TND (0=off)', type:'number', full:false },
      { cle:'da_approve_role',       label:'Rôle requis pour approuver DA',         type:'select', full:false, options:['MANAGER','ADMIN'] },
      { cle:'of_delete_role',        label:'Rôle requis pour supprimer OF',         type:'select', full:false, options:['MANAGER','ADMIN'] },
    ]
  },
  produits: {
    icon: '📦', label: 'Produits',
    desc: 'Codification et gestion des produits finis',
    color: 'var(--green)',
    fields: [
      { cle:'produit_code_mode', label:'Mode de codification produit', type:'select', full:true,
        options:['AUTO','MANUAL'],
        description:'AUTO génère SOFEM-XXX automatiquement. MANUAL permet de saisir un code libre.' },
    ]
  }
};

// ── Main load ─────────────────────────────────────────────
async function loadSettings() {
  loadDisplaySettings();
  try {
    const data = await api('/api/settings');
    if (data) {
      Object.values(data).forEach(group =>
        (Array.isArray(group) ? group : []).forEach(s => { _settings[s.cle] = s.valeur_parsed; })
      );
    }
  } catch(e) { console.warn('Settings API error:', e.message); }
  renderSettingsPage();
  setTimeout(() => {
    if (_activeTab === 'systeme')      loadApropos();
    if (_activeTab === 'journal')      loadAuditLogs();
    if (_activeTab === 'utilisateurs') loadSettingsUsers();
  }, 80);
}

// ── Render full page ──────────────────────────────────────
function renderSettingsPage() {
  const container = $('settings-container');
  if (!container) return;

  container.innerHTML = `
    <div style="display:flex;gap:0;border-bottom:2px solid var(--border);margin-bottom:1.5rem">
      <button class="stab ${_activeTab==='systeme'?'stab-active':''}"      onclick="switchSettingsTab('systeme')">⚙️ Système</button>
      <button class="stab ${_activeTab==='affichage'?'stab-active':''}"    onclick="switchSettingsTab('affichage')">🖥️ Affichage</button>
      <button class="stab ${_activeTab==='utilisateurs'?'stab-active':''}" onclick="switchSettingsTab('utilisateurs')">🔐 Utilisateurs</button>
      <button class="stab ${_activeTab==='journal'?'stab-active':''}"      onclick="switchSettingsTab('journal')">📋 Journal</button>
      <button class="stab ${_activeTab==='authz'?'stab-active':''}"        onclick="switchSettingsTab('authz')">🔑 Autorisations</button>
    </div>
    <div id="stab-systeme"      style="display:${_activeTab==='systeme'?'block':'none'}">${renderSystemeTab()}</div>
    <div id="stab-affichage"    style="display:${_activeTab==='affichage'?'block':'none'}">${renderAffichageTab()}</div>
    <div id="stab-utilisateurs" style="display:${_activeTab==='utilisateurs'?'block':'none'}">${renderUtilisateursTab()}</div>
    <div id="stab-journal"      style="display:${_activeTab==='journal'?'block':'none'}">${renderAuditTab()}</div>
    <div id="stab-authz"        style="display:${_activeTab==='authz'?'block':'none'}"><div id="authz-body"><div class="loading"><div class="spin"></div></div></div></div>
  `;
  injectSettingsCSS();
}

function injectSettingsCSS() {
  if (document.getElementById('stab-css')) return;
  const style = document.createElement('style');
  style.id = 'stab-css';
  style.textContent = `
    .stab{background:none;border:none;padding:.6rem 1.4rem;font-family:'IBM Plex Mono',monospace;
      font-size:11px;text-transform:uppercase;letter-spacing:1px;color:var(--muted);
      cursor:pointer;border-bottom:2px solid transparent;margin-bottom:-2px;transition:all .15s}
    .stab:hover{color:var(--text)}
    .stab-active{color:var(--red);border-bottom-color:var(--red)}
    .scard{background:var(--bg2);border:1px solid var(--border);border-radius:8px;
      padding:1.25rem;margin-bottom:1rem}
    .scard-head{display:flex;align-items:center;gap:.75rem;margin-bottom:1rem;
      padding-bottom:.75rem;border-bottom:1px solid var(--border)}
    .scard-icon{width:36px;height:36px;border-radius:8px;display:flex;align-items:center;
      justify-content:center;font-size:18px;background:var(--bg3);flex-shrink:0}
    .scard-title{font-family:'IBM Plex Mono',monospace;font-size:11px;text-transform:uppercase;
      letter-spacing:1px;color:var(--text);font-weight:600}
    .scard-desc{font-size:10px;color:var(--muted);margin-top:2px}
    .scard-save{margin-left:auto;font-size:10px;padding:4px 12px}
    .sfgrid{display:grid;grid-template-columns:repeat(2,1fr);gap:.75rem}
    .sfull{grid-column:span 2}
    .stoggle{display:flex;align-items:center;justify-content:space-between;
      background:var(--bg3);border:1px solid var(--border);border-radius:6px;
      padding:.5rem .75rem;cursor:pointer;gap:1rem}
    .stoggle label{font-size:11px;color:var(--text);cursor:pointer;flex:1;min-width:0}
    .toggle-wrap{display:flex;align-items:center;flex-shrink:0}
    .toggle-track{position:relative;display:inline-block;width:44px;height:24px;flex-shrink:0}
    .toggle-track input{opacity:0;width:0;height:0;position:absolute}
    .toggle-thumb{position:absolute;cursor:pointer;inset:0;border-radius:24px;
      background:var(--bg2);border:1px solid var(--border);transition:.2s}
    .toggle-thumb:before{content:'';position:absolute;height:18px;width:18px;
      left:2px;bottom:2px;border-radius:50%;background:var(--muted);transition:.2s}
    input:checked + .toggle-thumb{background:var(--red);border-color:var(--red)}
    input:checked + .toggle-thumb:before{transform:translateX(20px);background:#fff}
    .sfield label{font-size:9px;color:var(--muted);font-family:'IBM Plex Mono',monospace;
      text-transform:uppercase;letter-spacing:1px;display:block;margin-bottom:4px}
    .sfield input,.sfield select,.sfield textarea{width:100%;background:var(--bg3);
      border:1px solid var(--border);border-radius:4px;padding:7px 10px;color:var(--text);
      font-size:12px;box-sizing:border-box;transition:border-color .15s}
    .sfield input:focus,.sfield select:focus,.sfield textarea:focus{outline:none;border-color:var(--red)}
    .audit-sel{background:var(--bg3);border:1px solid var(--border);border-radius:4px;
      padding:6px 10px;color:var(--text);font-size:11px;cursor:pointer}
    .audit-sel:focus{outline:none;border-color:var(--red)}
  `;
  document.head.appendChild(style);
}

// ── Système tab ───────────────────────────────────────────
function renderSystemeTab() {
  const groups = Object.entries(SYSTEM_GROUPS).map(([g, m]) => renderSystemeGroup(g, m)).join('');
  return `
    <div style="display:flex;justify-content:flex-end;gap:.5rem;margin-bottom:1rem;flex-wrap:wrap">
      <button class="btn btn-ghost" onclick="importSettingsJSON()" title="Restaurer depuis un fichier JSON">📂 Importer</button>
      <button class="btn btn-ghost" onclick="exportSettingsJSON()" title="Télécharger les paramètres en JSON">⬇️ Exporter</button>
      <button class="btn" onclick="saveAllSettings()">💾 Tout sauvegarder</button>
    </div>
    ${groups}
    <div class="scard">
      <div class="scard-head">
        <div class="scard-icon">🌐</div>
        <div>
          <div class="scard-title">${t('settings.language')}</div>
          <div class="scard-desc">${t('settings.lang_hint')}</div>
        </div>
      </div>
      <div style="display:flex;gap:.75rem;align-items:center;flex-wrap:wrap;padding:.25rem 0">
        <button onclick="setLang('fr')" style="padding:.4rem 1.2rem;border-radius:6px;border:2px solid ${currentLang()==='fr'?'var(--red)':'var(--border)'};background:${currentLang()==='fr'?'rgba(212,43,43,.12)':'var(--bg3)'};color:var(--text);cursor:pointer;font-size:13px;font-weight:${currentLang()==='fr'?'700':'400'};transition:all .2s">${t('settings.lang_fr')}</button>
        <button onclick="setLang('en')" style="padding:.4rem 1.2rem;border-radius:6px;border:2px solid ${currentLang()==='en'?'var(--red)':'var(--border)'};background:${currentLang()==='en'?'rgba(212,43,43,.12)':'var(--bg3)'};color:var(--text);cursor:pointer;font-size:13px;font-weight:${currentLang()==='en'?'700':'400'};transition:all .2s">${t('settings.lang_en')}</button>
      </div>
    </div>
    <div class="scard">
      <div class="scard-head">
        <div class="scard-icon">ℹ️</div>
        <div>
          <div class="scard-title">À Propos du Système</div>
          <div class="scard-desc">Informations sur le serveur et la base de données</div>
        </div>
        <button class="btn btn-ghost scard-save" onclick="loadApropos()">🔄 Actualiser</button>
      </div>
      <div id="apropos-content" style="color:var(--muted);font-size:12px;padding:.25rem 0">Chargement…</div>
    </div>
  `;
}

function renderSystemeGroup(groupe, meta) {
  return `
    <div class="scard">
      <div class="scard-head">
        <div class="scard-icon">${meta.icon}</div>
        <div>
          <div class="scard-title">${escapeHtml(meta.label)}</div>
          <div class="scard-desc">${escapeHtml(meta.desc)}</div>
        </div>
        <button class="btn btn-ghost scard-save" onclick="saveGroup('${groupe}')">💾 Sauvegarder</button>
      </div>
      <div class="sfgrid">
        ${meta.fields.map(f => renderSystemField(f)).join('')}
      </div>
      ${groupe === 'backup' ? renderBackupActionsHTML() : ''}
    </div>
  `;
}

function renderBackupActionsHTML() {
  return `
    <div style="margin-top:1rem;padding:1rem;background:var(--bg3);border:1px solid var(--border);border-radius:8px">
      <div style="display:flex;gap:.75rem;flex-wrap:wrap;align-items:center">
        <button class="btn" id="btn-download-backup" onclick="downloadBackupNow()">⬇️ Télécharger une sauvegarde</button>
        <button class="btn btn-ghost" id="btn-local-backup" onclick="createLocalBackupNow()">💾 Créer la sauvegarde locale maintenant</button>
        <span style="font-size:11px;color:var(--muted)">Le script planifié utilisera le chemin défini ci-dessus.</span>
      </div>
      <div id="backup-progress-container" style="display:none;margin-top:1rem">
        <div style="display:flex;align-items:center;gap:.75rem">
          <div style="width:100%;height:6px;background:var(--border);border-radius:3px;overflow:hidden">
            <div id="backup-progress-bar" style="width:0%;height:100%;background:linear-gradient(90deg,#4f46e5,#7c3aed);transition:width 0.3s ease"></div>
          </div>
        </div>
        <div id="backup-status-text" style="margin-top:.5rem;font-size:13px;color:var(--muted);display:flex;align-items:center;gap:.5rem">
          <span id="status-spinner">⏳</span>
          <span id="status-message">Initialisation…</span>
        </div>
      </div>
    </div>
  `;
}

function renderSystemField(f) {
  const val = _settings[f.cle] ?? (f.default ?? '');
  const id  = `stg-${f.cle}`;
  const fullClass = f.full ? 'sfull' : '';

  if (f.type === 'boolean') {
    const checked = val === true || val === 'true' || val === 1;
    return `<div class="stoggle ${fullClass}">
      <label for="${id}" style="cursor:pointer">${escapeHtml(f.label)}</label>
      <div class="toggle-wrap">
        <label class="toggle-track">
          <input type="checkbox" id="${id}" ${checked?'checked':''}
            onchange="updateSettingLocal('${f.cle}',this.checked)">
          <span class="toggle-thumb"></span>
        </label>
      </div>
    </div>`;
  }

  if (f.type === 'select') {
    return `<div class="sfield ${fullClass}">
      <label>${escapeHtml(f.label)}</label>
      <select id="${id}" onchange="updateSettingLocal('${f.cle}',this.value)">
        ${(f.options||[]).map(o => `<option value="${o}" ${val===o?'selected':''}>${o}</option>`).join('')}
      </select>
      ${f.description ? `<div style="font-size:10px;color:var(--muted);margin-top:4px">${escapeHtml(f.description)}</div>` : ''}
    </div>`;
  }

  if (f.type === 'textarea') {
    return `<div class="sfield ${fullClass}">
      <label>${escapeHtml(f.label)}</label>
      <textarea id="${id}" rows="2" onchange="updateSettingLocal('${f.cle}',this.value)">${val}</textarea>
    </div>`;
  }

  return `<div class="sfield ${fullClass}">
    <label>${escapeHtml(f.label)}</label>
    <input type="${f.type}" id="${id}" value="${val}" ${f.step?`step="${escapeHtml(f.step)}"`:''}
      onchange="updateSettingLocal('${f.cle}',this.value)">
  </div>`;
}

// ── Affichage tab ─────────────────────────────────────────
function renderAffichageTab() {
  const d = _displaySettings;
  const pages = [
    {v:'dashboard',l:'📊 Tableau de Bord'},
    {v:'orders',   l:'📋 Ordres de Fab.'},
    {v:'monitor',  l:'📡 Monitoring'},
    {v:'bl',       l:'🚚 Bons de Livraison'},
  ];
  const accents = [
    {v:'#D42B2B',c:'Rouge SOFEM (défaut)'},
    {v:'#3B82F6',c:'Bleu'},
    {v:'#22C55E',c:'Vert'},
    {v:'#F59E0B',c:'Orange'},
    {v:'#8B5CF6',c:'Violet'},
    {v:'#EC4899',c:'Rose'},
  ];

  return `
    <div style="display:flex;justify-content:flex-end;margin-bottom:1rem">
      <button class="btn" onclick="saveDisplayAll()">💾 Sauvegarder affichage</button>
    </div>

    <div class="scard">
      <div class="scard-head">
        <div class="scard-icon">🗓️</div>
        <div><div class="scard-title">Format & Localisation</div><div class="scard-desc">Format des dates, nombres et devises</div></div>
      </div>
      <div class="sfgrid">
        <div class="sfield">
          <label>Format de date</label>
          <select id="d-date-format" onchange="_displaySettings.date_format=this.value;updateDatePreview()">
            <option value="DD/MM/YYYY"  ${escapeHtml(d.date_format==='DD/MM/YYYY' ?'selected':'')}>DD/MM/YYYY (19/03/2026)</option>
            <option value="YYYY-MM-DD"  ${escapeHtml(d.date_format==='YYYY-MM-DD' ?'selected':'')}>YYYY-MM-DD (2026-03-19)</option>
            <option value="DD MMM YYYY" ${escapeHtml(d.date_format==='DD MMM YYYY'?'selected':'')}>DD MMM YYYY (19 Mars 2026)</option>
          </select>
          <div id="date-preview" style="margin-top:6px;font-family:'IBM Plex Mono',monospace;font-size:10px;color:var(--accent)">
            Aperçu: ${formatDate(new Date(), d.date_format)}
          </div>
        </div>
        <div class="sfield">
          <label>Format des nombres</label>
          <select id="d-number-format" onchange="_displaySettings.number_format=this.value;updateNumberPreview()">
            <option value="FR" ${escapeHtml(d.number_format==='FR'?'selected':'')}>Français — 1 234,56</option>
            <option value="EN" ${escapeHtml(d.number_format==='EN'?'selected':'')}>International — 1,234.56</option>
          </select>
          <div id="number-preview" style="margin-top:6px;font-family:'IBM Plex Mono',monospace;font-size:10px;color:var(--accent)">
            Aperçu: ${formatNumber(1234.567, d.number_format)} TND
          </div>
        </div>
        <div class="sfield">
          <label>Position devise</label>
          <select id="d-currency-pos" onchange="_displaySettings.currency_position=this.value">
            <option value="after"  ${escapeHtml(d.currency_position==='after' ?'selected':'')}>Après — 1 500 TND</option>
            <option value="before" ${escapeHtml(d.currency_position==='before'?'selected':'')}>Avant — TND 1 500</option>
          </select>
        </div>
      </div>
    </div>

    <div class="scard">
      <div class="scard-head">
        <div class="scard-icon">📊</div>
        <div><div class="scard-title">Tableau de Bord</div><div class="scard-desc">Comportement de la page principale</div></div>
      </div>
      <div class="sfgrid">
        <div class="sfield">
          <label>OFs récents affichés</label>
          <input type="range" id="d-of-count" min="3" max="20" value="${d.dash_of_count}"
            oninput="$('of-count-val').textContent=this.value;_displaySettings.dash_of_count=parseInt(this.value)"
            style="width:100%;accent-color:var(--red);margin-top:8px">
          <div style="display:flex;justify-content:space-between;font-size:10px;color:var(--muted);margin-top:4px">
            <span>3</span><span id="of-count-val" style="color:var(--red);font-weight:600">${d.dash_of_count}</span><span>20</span>
          </div>
        </div>
        <div class="sfield">
          <label>Auto-actualisation monitoring (secondes)</label>
          <input type="range" id="d-refresh" min="0" max="60" step="5" value="${escapeHtml(d.auto_refresh_sec)}"
            oninput="$('refresh-val').textContent=this.value==0?'Désactivé':this.value+'s';_displaySettings.auto_refresh_sec=parseInt(this.value)"
            style="width:100%;accent-color:var(--red);margin-top:8px">
          <div style="display:flex;justify-content:space-between;font-size:10px;color:var(--muted);margin-top:4px">
            <span>Off</span><span id="refresh-val" style="color:var(--red);font-weight:600">${escapeHtml(d.auto_refresh_sec===0?'Désactivé':d.auto_refresh_sec+'s')}</span><span>60s</span>
          </div>
        </div>
        <div class="sfield">
          <label>Page par défaut au login</label>
          <select id="d-default-page" onchange="_displaySettings.default_page=this.value">
            ${pages.map(p => `<option value="${p.v}" ${d.default_page===p.v?'selected':''}>${p.l}</option>`).join('')}
          </select>
        </div>
        <div class="sfield">
          <label>Durée des notifications (secondes)</label>
          <input type="range" id="d-toast" min="1" max="10" value="${escapeHtml(d.toast_duration)}"
            oninput="$('toast-val').textContent=this.value+'s';_displaySettings.toast_duration=parseInt(this.value)"
            style="width:100%;accent-color:var(--red);margin-top:8px">
          <div style="display:flex;justify-content:space-between;font-size:10px;color:var(--muted);margin-top:4px">
            <span>1s</span><span id="toast-val" style="color:var(--red);font-weight:600">${escapeHtml(d.toast_duration)}s</span><span>10s</span>
          </div>
        </div>
      </div>
    </div>

    <div class="scard">
      <div class="scard-head">
        <div class="scard-icon">📋</div>
        <div><div class="scard-title">Colonnes — Liste des OFs</div><div class="scard-desc">Choisir les colonnes visibles dans le tableau des ordres de fabrication</div></div>
      </div>
      <div class="sfgrid">
        ${[
          {k:'show_bl_col',     l:'Colonne BL (Bon de Livraison)'},
          {k:'show_chef_col',   l:'Colonne Chef Atelier'},
          {k:'show_client_col', l:'Colonne Client'},
          {k:'compact_table',   l:'Mode compact (lignes réduites)'},
        ].map(item => {
          const checked = d[item.k];
          return `<div class="stoggle">
            <label for="d-${item.k}" style="cursor:pointer">${item.l}</label>
            <div class="toggle-wrap">
              <label class="toggle-track">
                <input type="checkbox" id="d-${item.k}" ${checked?'checked':''}
                  onchange="_displaySettings['${item.k}']=this.checked">
                <span class="toggle-thumb"></span>
              </label>
            </div>
          </div>`;
        }).join('')}
      </div>
    </div>

    <div class="scard">
      <div class="scard-head">
        <div class="scard-icon">🌓</div>
        <div><div class="scard-title">Thème de l'Interface</div><div class="scard-desc">Basculer entre le mode sombre et le mode clair</div></div>
      </div>
      <div style="display:flex;gap:1rem;padding:.25rem 0">
        <div onclick="setTheme('dark')" style="flex:1;cursor:pointer;border-radius:10px;overflow:hidden;
          border:3px solid ${d.theme==='dark'?'var(--red)':'var(--border)'};transition:all .2s">
          <div style="background:#0E0F11;padding:1rem;display:flex;flex-direction:column;gap:6px">
            <div style="height:8px;border-radius:4px;background:#1C1F25;width:60%"></div>
            <div style="height:8px;border-radius:4px;background:#1C1F25;width:80%"></div>
            <div style="height:8px;border-radius:4px;background:#D42B2B;width:40%"></div>
          </div>
          <div style="background:#14161A;padding:.5rem .75rem;display:flex;align-items:center;
            justify-content:space-between;border-top:1px solid rgba(255,255,255,0.07)">
            <span style="font-family:'IBM Plex Mono',monospace;font-size:10px;color:#E8E9EB">🌙 Mode Sombre</span>
            ${d.theme==='dark'?'<span style="color:var(--red);font-size:14px">✓</span>':''}
          </div>
        </div>
        <div onclick="setTheme('light')" style="flex:1;cursor:pointer;border-radius:10px;overflow:hidden;
          border:3px solid ${d.theme==='light'?'var(--red)':'var(--border)'};transition:all .2s">
          <div style="background:#F3F4F6;padding:1rem;display:flex;flex-direction:column;gap:6px">
            <div style="height:8px;border-radius:4px;background:#E5E7EB;width:60%"></div>
            <div style="height:8px;border-radius:4px;background:#E5E7EB;width:80%"></div>
            <div style="height:8px;border-radius:4px;background:#D42B2B;width:40%"></div>
          </div>
          <div style="background:#FFFFFF;padding:.5rem .75rem;display:flex;align-items:center;
            justify-content:space-between;border-top:1px solid rgba(0,0,0,0.08)">
            <span style="font-family:'IBM Plex Mono',monospace;font-size:10px;color:#111827">☀️ Mode Clair</span>
            ${d.theme==='light'?'<span style="color:var(--red);font-size:14px">✓</span>':''}
          </div>
        </div>
      </div>
    </div>

    <div class="scard">
      <div class="scard-head">
        <div class="scard-icon">🎨</div>
        <div><div class="scard-title">Couleur d'Accentuation</div><div class="scard-desc">Couleur principale de l'interface</div></div>
      </div>
      <div style="display:flex;gap:.75rem;flex-wrap:wrap;padding:.25rem 0">
        ${accents.map(a => `
          <div onclick="setAccentColor('${a.v}')" title="${a.c}" data-accent-swatch="${a.v}"
            style="width:44px;height:44px;border-radius:10px;background:${a.v};cursor:pointer;
              border:3px solid ${d.accent_color===a.v?'#fff':'transparent'};
              box-shadow:${d.accent_color===a.v?'0 0 0 2px '+a.v:'none'};
              transition:all .15s;display:flex;align-items:center;justify-content:center">
            ${d.accent_color===a.v?'<span style="color:#fff;font-size:18px">✓</span>':''}
          </div>`).join('')}
        <div style="display:flex;align-items:center;gap:.5rem;margin-left:.5rem">
          <input type="color" value="${d.accent_color}"
            oninput="setAccentColor(this.value)"
            style="width:44px;height:44px;border:none;background:none;cursor:pointer;border-radius:8px">
          <span style="font-size:10px;color:var(--muted)">Personnalisé</span>
        </div>
      </div>
      <div style="margin-top:.75rem;padding:.5rem .75rem;background:var(--bg3);border-radius:6px;font-size:11px;color:var(--muted)">
        ℹ️ La couleur s'applique immédiatement. Rechargez la page pour un rendu complet.
      </div>
    </div>
  `;
}

// ── Journal d'Audit tab ───────────────────────────────────
function renderAuditTab() {
  return `
    <div class="scard">
      <div class="scard-head">
        <div class="scard-icon" style="background:rgba(99,102,241,.15)">📋</div>
        <div>
          <div class="scard-title">Journal des Activités</div>
          <div class="scard-desc">Toutes les actions enregistrées dans le système</div>
        </div>
        <button class="btn btn-ghost scard-save" onclick="exportAuditCSV()">⬇️ CSV</button>
      </div>

      <div style="display:flex;gap:.5rem;margin-bottom:1rem;flex-wrap:wrap;align-items:center">
        <select id="audit-action" class="audit-sel" onchange="loadAuditLogs()">
          <option value="">Toutes les actions</option>
          <option value="CREATE">CREATE</option>
          <option value="UPDATE">UPDATE</option>
          <option value="DELETE">DELETE</option>
          <option value="LOGIN">LOGIN</option>
          <option value="CANCEL">CANCEL</option>
        </select>
        <select id="audit-entity" class="audit-sel" onchange="loadAuditLogs()">
          <option value="">Tous les types</option>
          ${['USER','OF','BC','DA','BR','FA','BL','MATERIAU','MACHINE','MAINTENANCE','QUALITE','NC'].map(e =>
            `<option value="${e}">${e}</option>`).join('')}
        </select>
        <select id="audit-hours" class="audit-sel" onchange="loadAuditLogs()">
          <option value="24">24 heures</option>
          <option value="168">7 jours</option>
          <option value="720">30 jours</option>
          <option value="4320" selected>6 mois</option>
        </select>
        <input id="audit-search" placeholder="Rechercher dans les résultats…"
          oninput="filterAuditTable()"
          style="flex:1;min-width:160px;background:var(--bg3);border:1px solid var(--border);
            border-radius:4px;padding:6px 10px;color:var(--text);font-size:11px">
        <button class="btn btn-ghost" onclick="loadAuditLogs()" title="Actualiser">🔄</button>
      </div>

      <div id="audit-stats" style="display:flex;gap:.5rem;flex-wrap:wrap;margin-bottom:1rem;align-items:center"></div>

      <div class="tw">
        <table>
          <thead><tr>
            <th style="white-space:nowrap">Date / Heure</th>
            <th>Action</th>
            <th>Type</th>
            <th>Document</th>
            <th>Utilisateur</th>
            <th>Résumé</th>
          </tr></thead>
          <tbody id="audit-tbody">
            <tr><td colspan="6" class="loading"><div class="spin"></div></td></tr>
          </tbody>
        </table>
      </div>
      <div id="audit-pagination" style="display:flex;gap:.4rem;justify-content:center;margin-top:1rem;flex-wrap:wrap"></div>
    </div>
  `;
}

// ── Tab switching ─────────────────────────────────────────
function switchSettingsTab(tab) {
  _activeTab = tab;
  document.querySelectorAll('.stab').forEach(b => b.classList.remove('stab-active'));
  event.target.classList.add('stab-active');
  document.getElementById('stab-systeme').style.display      = tab === 'systeme'      ? 'block' : 'none';
  document.getElementById('stab-affichage').style.display    = tab === 'affichage'    ? 'block' : 'none';
  document.getElementById('stab-utilisateurs').style.display = tab === 'utilisateurs' ? 'block' : 'none';
  document.getElementById('stab-journal').style.display      = tab === 'journal'      ? 'block' : 'none';
  document.getElementById('stab-authz').style.display        = tab === 'authz'        ? 'block' : 'none';
  if (tab === 'utilisateurs') loadSettingsUsers();
  if (tab === 'journal')      loadAuditLogs();
  if (tab === 'systeme')      loadApropos();
  if (tab === 'authz')        loadApprovalLimits();
}

// ── Approval limits (value-level authorization) ────────────
function _authzMoney(v) { return v == null || v === '' ? '' : (Number(v) || 0); }

async function loadApprovalLimits() {
  const el = $('authz-body');
  if (!el) return;
  el.innerHTML = '<div class="loading"><div class="spin"></div></div>';
  try {
    const d = await api('/api/authz/approval-limits');
    const roles = d.roles || [], docs = d.document_types || [];
    // index existing limits by role|doc
    const cur = {};
    (d.limits || []).forEach(l => { cur[`${l.role}|${l.document_type}`] = l.max_amount; });
    const inp = 'width:110px;padding:5px;border:1px solid var(--border);border-radius:5px;background:var(--bg);color:var(--text);font-size:11px;text-align:right';
    const head = `<tr><th style="text-align:left;padding:6px">RÔLE \\ DOCUMENT</th>${docs.map(dt => `<th style="padding:6px;text-align:right">${dt}</th>`).join('')}</tr>`;
    const body = roles.map(r => `<tr style="border-top:1px solid var(--border)">
        <td style="padding:6px;font-weight:600">${r}</td>
        ${docs.map(dt => {
          const v = cur[`${r}|${dt}`];
          return `<td style="padding:4px;text-align:right"><input type="number" min="0" step="0.001" class="authz-cell" data-role="${r}" data-doc="${dt}" value="${v == null ? '' : (+v).toFixed(3)}" placeholder="∞" style="${inp}"></td>`;
        }).join('')}
      </tr>`).join('');
    el.innerHTML = `
      <div class="sec" style="padding:14px">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:.6rem">
          <div>
            <div style="font-weight:600">Plafonds d'approbation par rôle</div>
            <div style="font-size:11px;color:var(--muted)">Montant max (TND) qu'un rôle peut valider par type de document. Vide = illimité. ADMIN toujours illimité.</div>
          </div>
          <button class="btn" onclick="saveApprovalLimits()">💾 Enregistrer</button>
        </div>
        <table style="width:100%;border-collapse:collapse;font-size:12px"><thead style="color:var(--muted)">${head}</thead><tbody>${body}</tbody></table>
      </div>`;
  } catch (e) {
    el.innerHTML = `<div style="padding:16px;color:var(--red)">Erreur: ${e.message}</div>`;
  }
}

async function saveApprovalLimits() {
  const limits = [...document.querySelectorAll('.authz-cell')].map(i => ({
    role: i.dataset.role, document_type: i.dataset.doc,
    max_amount: i.value === '' ? null : parseFloat(i.value),
  }));
  try {
    await api('/api/authz/approval-limits', 'PUT', { limits });
    toast('Plafonds enregistrés ✓', 'ok');
  } catch (e) { toast('Erreur: ' + e.message, 'err'); }
}

// ── Helpers ───────────────────────────────────────────────
function formatDate(d, fmt) {
  const dd   = String(d.getDate()).padStart(2,'0');
  const mm   = String(d.getMonth()+1).padStart(2,'0');
  const yyyy = d.getFullYear();
  const months = ['Jan','Fév','Mar','Avr','Mai','Jun','Jul','Aoû','Sep','Oct','Nov','Déc'];
  if (fmt === 'YYYY-MM-DD')  return `${yyyy}-${mm}-${dd}`;
  if (fmt === 'DD MMM YYYY') return `${dd} ${months[d.getMonth()]} ${yyyy}`;
  return `${dd}/${mm}/${yyyy}`;
}

function formatNumber(n, fmt) {
  if (fmt === 'EN') return n.toLocaleString('en-US', {minimumFractionDigits:2, maximumFractionDigits:3});
  return n.toLocaleString('fr-FR', {minimumFractionDigits:2, maximumFractionDigits:3});
}

function updateDatePreview() {
  const el = $('date-preview');
  if (el) el.textContent = 'Aperçu: ' + formatDate(new Date(), _displaySettings.date_format);
}

function updateNumberPreview() {
  const el = $('number-preview');
  if (el) el.textContent = 'Aperçu: ' + formatNumber(1234.567, _displaySettings.number_format) + ' TND';
}

function setTheme(theme) {
  _displaySettings.theme = theme;
  document.documentElement.setAttribute('data-theme', theme);
  saveDisplaySettings();
  renderSettingsPage();
  setTimeout(loadApropos, 80);
  toast(theme === 'dark' ? '🌙 Mode Sombre activé' : '☀️ Mode Clair activé');
}

// Fixed: no full page re-render — just update swatch borders
function setAccentColor(color) {
  _displaySettings.accent_color = color;
  document.documentElement.style.setProperty('--red',   color);
  document.documentElement.style.setProperty('--red-d', color);
  document.querySelectorAll('[data-accent-swatch]').forEach(el => {
    const v = el.dataset.accentSwatch;
    const active = v === color;
    el.style.border     = `3px solid ${active ? '#fff' : 'transparent'}`;
    el.style.boxShadow  = active ? `0 0 0 2px ${v}` : 'none';
    el.innerHTML        = active ? '<span style="color:#fff;font-size:18px">✓</span>' : '';
  });
}

// ── Save functions ────────────────────────────────────────
function updateSettingLocal(cle, val) {
  _settings[cle] = val;
}

async function saveGroup(groupe) {
  const meta = SYSTEM_GROUPS[groupe];
  if (!meta) return;
  const updates = {};
  meta.fields.forEach(f => {
    const el = $(`stg-${f.cle}`);
    if (!el) return;
    updates[f.cle] = f.type === 'boolean' ? (el.checked ? 'true' : 'false') : el.value;
  });
  try {
    await api('/api/settings/bulk', 'PUT', { settings: updates });
    toast(`${meta.icon} ${meta.label} sauvegardé ✓`);
  } catch(e) { toast(e.message, 'err'); }
}

async function saveAllSettings() {
  const updates = {};
  Object.values(SYSTEM_GROUPS).forEach(meta => {
    meta.fields.forEach(f => {
      const el = $(`stg-${f.cle}`);
      if (!el) return;
      updates[f.cle] = f.type === 'boolean' ? (el.checked ? 'true' : 'false') : el.value;
    });
  });
  try {
    await api('/api/settings/bulk', 'PUT', { settings: updates });
    toast('✅ Tous les paramètres système sauvegardés');
  } catch(e) { toast(e.message, 'err'); }
}

// ── Export / Import settings JSON ────────────────────────
async function exportSettingsJSON() {
  try {
    const data = await api('/api/settings');
    const flat = {};
    Object.values(data).forEach(group =>
      (Array.isArray(group) ? group : []).forEach(s => { flat[s.cle] = s.valeur_parsed; })
    );
    const blob = new Blob([JSON.stringify(flat, null, 2)], { type: 'application/json' });
    const url  = URL.createObjectURL(blob);
    const a    = document.createElement('a');
    a.href = url;
    a.download = `sofem_settings_${new Date().toISOString().slice(0,10)}.json`;
    document.body.appendChild(a); a.click(); a.remove();
    URL.revokeObjectURL(url);
    toast('⬇️ Paramètres exportés ✓');
  } catch(e) { toast(e.message, 'err'); }
}

function importSettingsJSON() {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.json';
  input.onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const settings = JSON.parse(await file.text());
      if (typeof settings !== 'object' || Array.isArray(settings)) {
        toast('Format JSON invalide', 'err'); return;
      }
      const count = Object.keys(settings).length;
      if (!confirm(`Importer ${count} paramètre(s) ?\nLes valeurs actuelles seront remplacées.`)) return;
      await api('/api/settings/bulk', 'PUT', { settings });
      toast(`✅ ${count} paramètre(s) importés`);
      loadSettings();
    } catch(e) { toast('Erreur import: ' + e.message, 'err'); }
  };
  input.click();
}

// ── Backup helpers ────────────────────────────────────────
function showBackupProgress(show = true) {
  const c = document.getElementById('backup-progress-container');
  if (c) c.style.display = show ? 'block' : 'none';
}
function setBackupStatus(message, spinner = '⏳') {
  const m = document.getElementById('status-message');
  const s = document.getElementById('status-spinner');
  if (m) m.textContent = message;
  if (s) s.textContent = spinner;
}
function disableBackupButtons(disabled = true) {
  const b1 = document.getElementById('btn-download-backup');
  const b2 = document.getElementById('btn-local-backup');
  if (b1) b1.disabled = disabled;
  if (b2) b2.disabled = disabled;
}

async function createLocalBackupNow() {
  try {
    showBackupProgress(true); setBackupStatus('Préparation…', '🔄'); disableBackupButtons(true);
    const result = await api('/api/admin/backups/run', 'POST');
    setBackupStatus(`Sauvegarde créée: ${result.filename}`, '✅');
    await new Promise(r => setTimeout(r, 2000));
    showBackupProgress(false); disableBackupButtons(false);
    toast(`💾 Sauvegarde locale créée: ${result.path}`);
  } catch(e) {
    setBackupStatus(`Erreur: ${e.message}`, '❌'); disableBackupButtons(false);
    await new Promise(r => setTimeout(r, 3000));
    showBackupProgress(false); toast(e.message, 'err');
  }
}

async function downloadBackupNow() {
  try {
    showBackupProgress(true); setBackupStatus('Préparation…', '🔄'); disableBackupButtons(true);
    const token = localStorage.getItem('token');
    setBackupStatus('Création de la sauvegarde…', '⏳');
    const response = await fetch(`${API}/api/admin/backups/download`, {
      method: 'GET',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!response.ok) {
      const err = await response.json().catch(() => ({ detail: response.statusText }));
      throw new Error(err.detail || 'Erreur téléchargement');
    }
    setBackupStatus('Téléchargement…', '📥');
    const blob = await response.blob();
    const cd   = response.headers.get('Content-Disposition') || '';
    const m    = cd.match(/filename="?([^";]+)"?/i);
    const filename = m?.[1] || `sofem_backup_${Date.now()}.sql`;
    const url  = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url; link.download = filename;
    document.body.appendChild(link); link.click(); link.remove();
    URL.revokeObjectURL(url);
    setBackupStatus(`Téléchargé: ${filename}`, '✅');
    await new Promise(r => setTimeout(r, 2000));
    showBackupProgress(false); disableBackupButtons(false);
    toast('⬇️ Sauvegarde téléchargée ✓');
  } catch(e) {
    setBackupStatus(`Erreur: ${e.message}`, '❌'); disableBackupButtons(false);
    await new Promise(r => setTimeout(r, 3000));
    showBackupProgress(false); toast(e.message, 'err');
  }
}

// ── saveDisplayAll — Fixed ID mapping ────────────────────
function saveDisplayAll() {
  // Select fields: explicit map because some HTML ids differ from the key pattern
  const selectMap = {
    date_format:       'd-date-format',
    number_format:     'd-number-format',
    currency_position: 'd-currency-pos',   // HTML id is -pos, not -position
    default_page:      'd-default-page',
  };
  Object.entries(selectMap).forEach(([key, id]) => {
    const el = $(id); if (el) _displaySettings[key] = el.value;
  });
  // Slider fields: HTML ids are shortened
  const sliderMap = {
    dash_of_count:    'd-of-count',
    auto_refresh_sec: 'd-refresh',
    toast_duration:   'd-toast',
  };
  Object.entries(sliderMap).forEach(([key, id]) => {
    const el = $(id); if (el) _displaySettings[key] = parseInt(el.value);
  });
  // Checkboxes
  ['show_bl_col','show_chef_col','show_client_col','compact_table'].forEach(k => {
    const el = $(`d-${k}`); if (el) _displaySettings[k] = el.checked;
  });
  saveDisplaySettings();
  document.documentElement.style.setProperty('--red', _displaySettings.accent_color);
  toast('🖥️ Paramètres d\'affichage sauvegardés ✓');
}

function applyDisplaySettings() {
  loadDisplaySettings();
  const d = _displaySettings;
  document.documentElement.setAttribute('data-theme', d.theme || 'light');
  if (d.accent_color && d.accent_color !== '#D42B2B') {
    document.documentElement.style.setProperty('--red',   d.accent_color);
    document.documentElement.style.setProperty('--red-d', d.accent_color);
  }
}
applyDisplaySettings();

// ── À Propos ──────────────────────────────────────────────
async function loadApropos() {
  const el = $('apropos-content');
  if (!el) return;
  try {
    const info   = await api('/api/settings/info');
    const counts = info.counts || {};
    const fmtDt  = s => s ? new Date(s).toLocaleString('fr-FR', {dateStyle:'short', timeStyle:'short'}) : '—';
    el.innerHTML = `
      <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:.75rem;margin-bottom:.75rem">
        ${[
          ['🖥️','Version',       'SOFEM MES v' + (info.version||'6.0.0')],
          ['🗄️','Base de données', info.db_size || 'N/A'],
          ['⚡','Dernière activité', fmtDt(info.last_activity)],
        ].map(([icon,label,val]) => `
          <div style="background:var(--bg3);border:1px solid var(--border);border-radius:8px;padding:.75rem">
            <div style="font-size:20px;margin-bottom:4px">${icon}</div>
            <div style="font-size:9px;color:var(--muted);text-transform:uppercase;letter-spacing:1px">${label}</div>
            <div style="font-size:13px;font-weight:600;margin-top:2px">${val}</div>
          </div>`).join('')}
      </div>
      <div style="display:grid;grid-template-columns:repeat(5,1fr);gap:.5rem">
        ${[
          ['👤','Utilisateurs', counts.users||0],
          ['🏭','OFs',          counts.ofs||0],
          ['📦','BCs',          counts.bcs||0],
          ['🔩','Matériaux',    counts.materiaux||0],
          ['📋','Logs',         counts.logs||0],
        ].map(([icon,label,val]) => `
          <div style="text-align:center;background:var(--bg3);border:1px solid var(--border);border-radius:8px;padding:.75rem">
            <div style="font-size:18px">${icon}</div>
            <div style="font-size:18px;font-weight:700;color:var(--red);margin:4px 0">${Number(val).toLocaleString('fr-FR')}</div>
            <div style="font-size:9px;color:var(--muted)">${label}</div>
          </div>`).join('')}
      </div>
    `;
  } catch(e) {
    el.innerHTML = `<span style="color:var(--muted);font-size:12px">Infos système indisponibles: ${e.message}</span>`;
  }
}

// ── Journal d'audit logic ─────────────────────────────────
async function loadAuditLogs() {
  const tbody = $('audit-tbody');
  if (!tbody) return;
  tbody.innerHTML = '<tr><td colspan="6" class="loading"><div class="spin"></div></td></tr>';
  const statsEl = $('audit-stats');
  if (statsEl) statsEl.innerHTML = '';

  const action = $('audit-action')?.value || '';
  const entity = $('audit-entity')?.value || '';
  const hours  = $('audit-hours')?.value  || '4320';

  let url = `/api/auth/activity-logs?limit=200&offset=0&hours=${hours}`;
  if (action) url += `&action=${encodeURIComponent(action)}`;
  if (entity) url += `&entity_type=${encodeURIComponent(entity)}`;

  try {
    const data = await api(url);
    _auditAllRows = data.rows || [];
    _auditPage    = 0;
    renderAuditStats(data.total);
    renderAuditTable();
  } catch(e) {
    tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;color:var(--red);padding:2rem">${e.message}</td></tr>`;
  }
}

function renderAuditStats(total) {
  const el = $('audit-stats');
  if (!el) return;
  const byAction = {};
  _auditAllRows.forEach(r => { byAction[r.action] = (byAction[r.action]||0)+1; });
  const clr = { CREATE:'#22c55e', UPDATE:'#3b82f6', DELETE:'#ef4444', LOGIN:'#6b7280', CANCEL:'#f97316' };
  el.innerHTML = `
    <span style="font-size:11px;color:var(--muted);padding:.25rem .5rem;align-self:center">
      ${(total||_auditAllRows.length).toLocaleString('fr-FR')} action(s)
    </span>
    ${Object.entries(byAction).map(([a,c]) => {
      const color = clr[a] || '#6b7280';
      return `<span style="font-size:10px;padding:3px 10px;border-radius:20px;font-weight:600;
        background:${color}22;color:${color};border:1px solid ${color}44">${a}: ${c}</span>`;
    }).join('')}
  `;
}

function filterAuditTable() {
  _auditFilter = $('audit-search')?.value?.toLowerCase() || '';
  _auditPage   = 0;
  renderAuditTable();
}

function renderAuditTable() {
  const tbody = $('audit-tbody');
  const pagEl = $('audit-pagination');
  if (!tbody) return;

  const rows = _auditFilter
    ? _auditAllRows.filter(r =>
        (r.changes_summary||'').toLowerCase().includes(_auditFilter) ||
        (r.document_numero||'').toLowerCase().includes(_auditFilter) ||
        (r.user_nom||'').toLowerCase().includes(_auditFilter) ||
        (r.entity_type||'').toLowerCase().includes(_auditFilter))
    : _auditAllRows;

  const total = rows.length;
  const pages = Math.ceil(total / AUDIT_PAGE_SIZE);
  const start = _auditPage * AUDIT_PAGE_SIZE;
  const page  = rows.slice(start, start + AUDIT_PAGE_SIZE);

  if (!page.length) {
    tbody.innerHTML = '<tr><td colspan="6" class="empty">Aucun résultat</td></tr>';
    if (pagEl) pagEl.innerHTML = '';
    return;
  }

  const ast = {
    CREATE:'background:#064e3b;color:#6ee7b7',
    UPDATE:'background:#1e3a5f;color:#93c5fd',
    DELETE:'background:#450a0a;color:#fca5a5',
    LOGIN: 'background:#1f2937;color:#9ca3af',
    CANCEL:'background:#451a03;color:#fdba74',
  };

  tbody.innerHTML = page.map(r => {
    const s   = ast[r.action] || 'background:var(--bg3);color:var(--muted)';
    const dt  = r.created_at
      ? new Date(r.created_at).toLocaleString('fr-FR',{dateStyle:'short',timeStyle:'short'})
      : '—';
    const sum = (r.changes_summary||'—').replace(/</g,'&lt;').replace(/>/g,'&gt;');
    return `<tr>
      <td style="white-space:nowrap;font-size:11px;color:var(--muted)">${dt}</td>
      <td><span style="font-size:9px;padding:2px 8px;border-radius:4px;font-weight:700;
        letter-spacing:1px;font-family:'IBM Plex Mono',monospace;${s}">${escapeHtml(r.action||'?')}</span></td>
      <td style="font-size:11px;color:var(--muted)">${r.entity_type||'—'}</td>
      <td style="font-family:'IBM Plex Mono',monospace;font-size:11px">${escapeHtml(r.document_numero||'—')}</td>
      <td style="font-size:11px">${escapeHtml(r.user_nom||'—')}</td>
      <td style="font-size:11px;max-width:260px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis"
        title="${escapeHtml((r.changes_summary||'').replace(/"/g,"'"))}">${sum}</td>
    </tr>`;
  }).join('');

  if (pagEl) {
    pagEl.innerHTML = pages > 1
      ? Array.from({length:pages}, (_,i) => `
          <button onclick="setAuditPage(${i})"
            style="min-width:30px;padding:4px 8px;border-radius:4px;cursor:pointer;font-size:11px;
              background:${i===_auditPage?'var(--red)':'var(--bg3)'};
              color:${i===_auditPage?'#fff':'var(--text)'};border:1px solid var(--border)">${i+1}</button>`
        ).join('')
      : `<span style="font-size:11px;color:var(--muted)">${total} résultat(s)</span>`;
  }
}

function setAuditPage(n) {
  _auditPage = n;
  renderAuditTable();
}

function exportAuditCSV() {
  if (!_auditAllRows.length) { toast('Aucune donnée à exporter', 'err'); return; }
  const headers = ['Date/Heure','Action','Type','Document','Utilisateur','Résumé'];
  const csvRows = _auditAllRows.map(r => [
    r.created_at ? new Date(r.created_at).toLocaleString('fr-FR') : '',
    r.action      || '',
    r.entity_type || '',
    r.document_numero || '',
    r.user_nom    || '',
    (r.changes_summary || '').replace(/"/g,'""'),
  ].map(v => `"${v}"`).join(';'));
  const csv  = '﻿' + [headers.join(';'), ...csvRows].join('\r\n');
  const blob = new Blob([csv], { type:'text/csv;charset=utf-8' });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement('a');
  a.href = url;
  a.download = `sofem_audit_${new Date().toISOString().slice(0,10)}.csv`;
  document.body.appendChild(a); a.click(); a.remove();
  URL.revokeObjectURL(url);
  toast('⬇️ Journal exporté ✓');
}

// ── Utilisateurs tab ──────────────────────────────────────
function renderUtilisateursTab() {
  return `
    <!-- Operations edit modal -->
    <div id="ops-modal" onclick="if(event.target===this)closeOpsModal()"
      style="display:none;position:fixed;inset:0;z-index:9100;background:rgba(0,0,0,.6);
        align-items:center;justify-content:center">
      <div style="background:var(--bg2);border:1px solid var(--border);border-radius:12px;
        padding:1.5rem;width:420px;max-height:70vh;overflow-y:auto;box-shadow:0 20px 60px rgba(0,0,0,.5)">
        <div style="font-family:'IBM Plex Mono',monospace;font-size:9px;color:var(--red);
          letter-spacing:2px;text-transform:uppercase;margin-bottom:.75rem">
          OPÉRATIONS — <span id="ops-modal-user" style="color:var(--text)"></span>
        </div>
        <div id="ops-modal-list" style="display:flex;flex-direction:column;gap:5px"></div>
        <div style="display:flex;gap:.5rem;justify-content:flex-end;margin-top:1.25rem">
          <button class="btn btn-ghost btn-sm" onclick="closeOpsModal()">Annuler</button>
          <button class="btn btn-sm" onclick="saveUserOpsModal()">Sauvegarder</button>
        </div>
      </div>
    </div>

    <div class="scard">
      <div class="scard-head">
        <div class="scard-icon" style="background:rgba(212,43,43,.15)">🔐</div>
        <div>
          <div class="scard-title">Gestion des Utilisateurs</div>
          <div class="scard-desc">Ajouter, modifier le PIN, changer le rôle, activer/désactiver</div>
        </div>
        <button class="btn btn-sm" style="margin-left:auto" onclick="openAddUserInline()">+ Ajouter</button>
      </div>

      <div id="add-user-form" style="display:none;background:var(--bg3);border:1px solid var(--border);
        border-radius:8px;padding:1rem;margin-bottom:1rem">
        <div style="font-family:'IBM Plex Mono',monospace;font-size:9px;color:var(--red);
          letter-spacing:2px;text-transform:uppercase;margin-bottom:.75rem">NOUVEL UTILISATEUR</div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:.75rem;margin-bottom:.75rem">
          <div class="fg"><label>Prénom *</label><input id="su-prenom" type="text" placeholder="Prénom"></div>
          <div class="fg"><label>Nom *</label><input id="su-nom" type="text" placeholder="Nom"></div>
          <div class="fg"><label>Rôle *</label>
            <select id="su-role">
              <option value="OPERATOR">Opérateur</option>
              <option value="MANAGER">Manager</option>
              <option value="ADMIN">Admin</option>
            </select>
          </div>
          <div class="fg"><label>PIN (4 chiffres) *</label>
            <input id="su-pin" type="password" maxlength="4" placeholder="••••"
              style="font-size:20px;letter-spacing:6px;text-align:center"></div>
          <div class="fg" style="grid-column:1/-1"><label>Opérations Assignées</label>
            <div id="su-ops-box" style="border:1px solid var(--border);border-radius:6px;
              padding:10px;max-height:150px;overflow-y:auto;background:var(--bg)"></div>
          </div>
        </div>
        <div style="display:flex;gap:.5rem;justify-content:flex-end">
          <button class="btn btn-ghost btn-sm" onclick="closeAddUserInline()">Annuler</button>
          <button class="btn btn-sm" onclick="saveSettingsUser()">Créer utilisateur</button>
        </div>
      </div>

      <div class="tw">
        <table>
          <thead><tr>
            <th>Utilisateur</th><th>Rôle</th><th>Opérations</th>
            <th>Statut</th><th style="white-space:nowrap">Dernière connexion</th><th>PIN</th><th>Actions</th>
          </tr></thead>
          <tbody id="su-table">
            <tr><td colspan="7" class="loading"><div class="spin"></div></td></tr>
          </tbody>
        </table>
      </div>
    </div>

    <div class="scard">
      <div class="scard-head">
        <div class="scard-icon" style="background:rgba(59,130,246,.15)">💡</div>
        <div>
          <div class="scard-title">Bonnes Pratiques Sécurité</div>
          <div class="scard-desc">Recommandations pour la gestion des accès</div>
        </div>
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:.75rem">
        ${[
          ['🔑','PIN unique par utilisateur','Ne pas partager les codes PIN entre collègues'],
          ['👤','Un compte par personne',    'Éviter les comptes génériques partagés'],
          ['🔒','Désactiver les inactifs',   "Retirer les accès dès qu'un employé quitte"],
          ['📋','Rôles minimaux',            'Donner uniquement les droits nécessaires'],
          ['🔄','Changer les PINs régulièrement','Recommandé tous les 3 mois'],
          ['👁','Surveiller les connexions', "Vérifier les logs d'accès périodiquement"],
        ].map(([icon,title,desc]) => `
          <div style="display:flex;gap:.6rem;padding:.6rem;background:var(--bg3);border-radius:6px">
            <span style="font-size:16px;flex-shrink:0">${icon}</span>
            <div>
              <div style="font-size:11px;font-weight:600;margin-bottom:2px">${title}</div>
              <div style="font-size:10px;color:var(--muted)">${desc}</div>
            </div>
          </div>`).join('')}
      </div>
    </div>
  `;
}

async function loadSettingsUsers() {
  try {
    const [users, ops, optypes] = await Promise.all([
      api('/api/auth/users'),
      api('/api/operateurs'),
      api('/api/operation-types'),
    ]);
    _settingsUsers   = users   || [];
    _settingsOps     = ops     || [];
    _settingsOptypes = optypes || [];

    const suOpsBox = $('su-ops-box');
    if (suOpsBox) {
      suOpsBox.innerHTML = (_settingsOptypes).map(op => `
        <label style="display:flex;align-items:center;gap:8px;padding:6px;cursor:pointer;
          font-size:11px;background:var(--bg);border-radius:4px;margin-bottom:4px;border:1px solid var(--border)">
          <input type="checkbox" value="${op.id}" class="su-opts-cb" style="cursor:pointer">
          <strong>${escapeHtml(op.nom)}</strong>
          ${op.description?`<span style="color:var(--muted);font-size:10px">(${escapeHtml(op.description)})</span>`:''}
        </label>`).join('');
    }

    const roleLabels = { ADMIN:'Admin', MANAGER:'Manager', OPERATOR:'Opérateur' };
    const tbody      = $('su-table');
    if (!tbody) return;

    tbody.innerHTML = !_settingsUsers.length
      ? '<tr><td colspan="7" class="empty">Aucun utilisateur</td></tr>'
      : _settingsUsers.map(u => {
          const userOps  = u.operations_ids ? u.operations_ids.split(',').map(Number) : [];
          const opNames  = _settingsOptypes.filter(op => userOps.includes(op.id)).map(op => op.nom).join(', ');
          const init     = (u.prenom?.[0]||'') + (u.nom?.[0]||'');
          const lastLog  = u.last_login
            ? new Date(u.last_login).toLocaleDateString('fr-FR',{day:'2-digit',month:'short',year:'2-digit'})
            : '—';
          return `<tr id="su-row-${u.id}">
            <td>
              <div style="display:flex;align-items:center;gap:.6rem">
                <div style="width:28px;height:28px;border-radius:50%;background:var(--red-g);border:1px solid var(--red);
                  display:flex;align-items:center;justify-content:center;font-size:10px;font-weight:600;
                  color:var(--red);flex-shrink:0">${init}</div>
                <div style="font-size:12px;font-weight:500">${escapeHtml(u.prenom)} ${escapeHtml(u.nom)}</div>
              </div>
            </td>
            <td>
              <select onchange="changeUserRole(${u.id},this.value)"
                style="background:var(--bg3);border:1px solid var(--border);border-radius:4px;
                  padding:3px 6px;color:var(--text);font-size:10px;font-family:'IBM Plex Mono',monospace">
                <option value="OPERATOR" ${u.role==='OPERATOR'?'selected':''}>Opérateur</option>
                <option value="MANAGER"  ${u.role==='MANAGER' ?'selected':''}>Manager</option>
                <option value="ADMIN"    ${u.role==='ADMIN'   ?'selected':''}>Admin</option>
              </select>
            </td>
            <td>
              <div style="display:flex;align-items:center;gap:4px">
                <span style="font-size:11px;color:var(--muted);max-width:140px;overflow:hidden;
                  text-overflow:ellipsis;white-space:nowrap" title="${opNames}">${opNames||'—'}</span>
                <button class="fbtn" title="Modifier opérations"
                  onclick="editUserOps(${u.id},'${escapeJs(u.prenom)} ${escapeJs(u.nom)}')" style="color:var(--accent)">✏️</button>
              </div>
            </td>
            <td>${u.actif
              ? '<span class="badge b-completed">ACTIF</span>'
              : '<span class="badge b-draft">INACTIF</span>'}</td>
            <td style="font-size:11px;color:var(--muted);white-space:nowrap">${lastLog}</td>
            <td id="pin-cell-${u.id}">
              <button class="fbtn" style="color:var(--accent)"
                onclick="changePinInline(${u.id},'${escapeJs(u.prenom)} ${escapeJs(u.nom)}')">🔑 Modifier</button>
            </td>
            <td style="display:flex;gap:4px;align-items:center">
              ${u.actif
                ? `<button class="fbtn" style="color:var(--red)" onclick="toggleUserActive(${u.id},false)">Désactiver</button>`
                : `<button class="fbtn" style="color:var(--green)" onclick="toggleUserActive(${u.id},true)">Activer</button>
                   <button class="fbtn" style="color:var(--red)" title="Supprimer définitivement"
                     onclick="deleteUser(${u.id},'${escapeJs(u.prenom)} ${escapeJs(u.nom)}')">🗑</button>`
              }
            </td>
          </tr>`;
        }).join('');
  } catch(e) { toast('Erreur utilisateurs: '+e.message, 'err'); }
}

function openAddUserInline() {
  const f = $('add-user-form');
  if (f) { f.style.display = 'block'; $('su-prenom')?.focus(); }
}

function closeAddUserInline() {
  const f = $('add-user-form');
  if (f) f.style.display = 'none';
  ['su-prenom','su-nom','su-pin'].forEach(id => { const el=$(id); if(el) el.value=''; });
  if ($('su-role')) $('su-role').value = 'OPERATOR';
  document.querySelectorAll('.su-opts-cb').forEach(cb => cb.checked = false);
}

async function saveSettingsUser() {
  const prenom = $('su-prenom')?.value?.trim();
  const nom    = $('su-nom')?.value?.trim();
  const pin    = $('su-pin')?.value?.trim();
  const role   = $('su-role')?.value;
  const selectedOps = Array.from(document.querySelectorAll('.su-opts-cb:checked')).map(cb => parseInt(cb.value));

  if (!prenom || !nom) { toast('Prénom et nom requis', 'err'); return; }
  if (!pin || !/^\d{4}$/.test(pin)) { toast('PIN doit être exactement 4 chiffres', 'err'); return; }
  try {
    await api('/api/auth/users', 'POST', { prenom, nom, role, pin, operations_ids: selectedOps });
    toast(`Utilisateur ${prenom} ${nom} créé ✓`);
    closeAddUserInline();
    loadSettingsUsers();
  } catch(e) { toast(e.message, 'err'); }
}

async function changeUserRole(userId, newRole) {
  try {
    await api(`/api/auth/users/${userId}`, 'PUT', { role: newRole });
    const labels = { ADMIN:'Admin', MANAGER:'Manager', OPERATOR:'Opérateur' };
    toast(`Rôle mis à jour → ${labels[newRole]||newRole} ✓`);
  } catch(e) { toast(e.message,'err'); loadSettingsUsers(); }
}

async function toggleUserActive(userId, active) {
  try {
    await api(`/api/auth/users/${userId}`, 'PUT', { actif: active });
    toast(active ? 'Utilisateur activé ✓' : 'Utilisateur désactivé');
    loadSettingsUsers();
  } catch(e) { toast(e.message, 'err'); }
}

async function deleteUser(userId, userName) {
  if (!confirm(`Supprimer ${userName} ?\n\nL'utilisateur sera désactivé définitivement.`)) return;
  try {
    await api(`/api/auth/users/${userId}`, 'DELETE');
    toast(`Utilisateur ${userName} supprimé`);
    loadSettingsUsers();
  } catch(e) { toast(e.message, 'err'); }
}

// ── Inline PIN change (replaces prompt()) ────────────────
function changePinInline(userId, userName) {
  const cell = $(`pin-cell-${userId}`);
  if (!cell) return;
  _pinOrigHTML[userId] = cell.innerHTML;
  cell.innerHTML = `
    <div style="display:flex;gap:4px;align-items:center">
      <input type="password" id="pin-input-${userId}" maxlength="4" placeholder="••••"
        style="width:58px;text-align:center;letter-spacing:6px;font-size:16px;
          background:var(--bg3);border:1px solid var(--red);border-radius:4px;padding:4px;color:var(--text)"
        onkeydown="if(event.key==='Enter')confirmPinChange(${userId},'${userName}');
                   if(event.key==='Escape')cancelPinChange(${userId})">
      <button class="fbtn" style="color:var(--green);font-size:15px" title="Confirmer"
        onclick="confirmPinChange(${userId},'${userName}')">✓</button>
      <button class="fbtn" style="color:var(--red);font-size:15px" title="Annuler"
        onclick="cancelPinChange(${userId})">✗</button>
    </div>
  `;
  document.getElementById(`pin-input-${userId}`)?.focus();
}

async function confirmPinChange(userId, userName) {
  const pin = document.getElementById(`pin-input-${userId}`)?.value;
  if (!/^\d{4}$/.test(pin)) { toast('PIN doit être exactement 4 chiffres', 'err'); return; }
  try {
    await api(`/api/auth/users/${userId}`, 'PUT', { pin });
    toast(`PIN de ${userName} modifié ✓`);
    const cell = $(`pin-cell-${userId}`);
    if (cell && _pinOrigHTML[userId]) cell.innerHTML = _pinOrigHTML[userId];
    delete _pinOrigHTML[userId];
  } catch(e) { toast(e.message, 'err'); }
}

function cancelPinChange(userId) {
  const cell = $(`pin-cell-${userId}`);
  if (cell && _pinOrigHTML[userId]) {
    cell.innerHTML = _pinOrigHTML[userId];
    delete _pinOrigHTML[userId];
  }
}

// ── Operations edit modal ─────────────────────────────────
function editUserOps(userId, userName) {
  _editOpsUserId = userId;
  const modal  = $('ops-modal');
  const userEl = $('ops-modal-user');
  const listEl = $('ops-modal-list');
  if (!modal || !listEl) return;

  if (userEl) userEl.textContent = userName;

  const u           = _settingsUsers.find(u => u.id === userId);
  const currentOps  = u?.operations_ids
    ? u.operations_ids.split(',').map(Number).filter(Boolean)
    : [];

  listEl.innerHTML = _settingsOptypes.map(op => `
    <label style="display:flex;align-items:center;gap:8px;padding:8px;cursor:pointer;
      font-size:11px;background:var(--bg);border-radius:4px;border:1px solid var(--border)">
      <input type="checkbox" value="${op.id}" class="ops-modal-cb"
        ${currentOps.includes(op.id)?'checked':''} style="cursor:pointer">
      <strong>${escapeHtml(op.nom)}</strong>
      ${op.description?`<span style="color:var(--muted);font-size:10px"> — ${escapeHtml(op.description)}</span>`:''}
    </label>`).join('');

  modal.style.display = 'flex';
}

function closeOpsModal() {
  const modal = $('ops-modal');
  if (modal) modal.style.display = 'none';
  _editOpsUserId = null;
}

async function saveUserOpsModal() {
  if (!_editOpsUserId) return;
  const selected = Array.from(document.querySelectorAll('.ops-modal-cb:checked'))
    .map(cb => parseInt(cb.value));
  try {
    await api(`/api/auth/users/${_editOpsUserId}`, 'PUT', { operations_ids: selected });
    toast('Opérations mises à jour ✓');
    closeOpsModal();
    loadSettingsUsers();
  } catch(e) { toast(e.message, 'err'); }
}
