/**
 * SOFEM Filter Bar Configurations
 * Pre-defined filter setups for each module (DA, BC, BR, FA, Materials, etc.)
 */

const FILTER_CONFIGS = {
  // ============ PROCUREMENT (Achats) ============
  
  // DA: Demandes d'Achat
  da: [
    {
      name: 'search',
      type: 'text',
      placeholder: 'Numéro DA, matériau...',
    },
    {
      name: 'statut',
      type: 'select',
      label: 'Statut',
      options: [
        { value: 'BROUILLON', label: '📝 Brouillon' },
        { value: 'EN_ATTENTE', label: '⏳ En Attente' },
        { value: 'VALIDEE', label: '✓ Validée' },
        { value: 'REJETEE', label: '✗ Rejetée' },
        { value: 'ARCHIVEE', label: '📦 Archivée' }
      ]
    },
    {
      name: 'priorite',
      type: 'select',
      label: 'Priorité',
      options: [
        { value: 'URGENT', label: '🔴 Urgent' },
        { value: 'HIGH', label: '🟠 Haute' },
        { value: 'NORMAL', label: '🟡 Normal' },
        { value: 'LOW', label: '🟢 Basse' }
      ]
    },
    {
      name: 'date_range',
      type: 'daterange',
      label: 'Période'
    },
    {
      name: 'montant_range',
      type: 'numberrange',
      label: 'Montant (DT)'
    }
  ],

  // BC: Bons de Commande
  bc: [
    {
      name: 'search',
      type: 'text',
      placeholder: 'Numéro BC, OF...',
    },
    {
      name: 'statut',
      type: 'select',
      label: 'Statut',
      options: [
        { value: 'BROUILLON', label: '📝 Brouillon' },
        { value: 'EN_COMMANDE', label: '🛒 En Commande' },
        { value: 'PARTIELLEMENT_RECU', label: '📥 Partiellement Reçu' },
        { value: 'ENTIEREMENT_RECU', label: '✓ Entièrement Reçu' },
        { value: 'ANNULEE', label: '✗ Annulée' }
      ]
    },
    {
      name: 'fournisseur',
      type: 'select',
      label: 'Fournisseur',
      options: [] // Will be populated dynamically
    },
    {
      name: 'date_range',
      type: 'daterange',
      label: 'Période'
    },
    {
      name: 'montant_range',
      type: 'numberrange',
      label: 'Montant (DT)'
    }
  ],

  // BR: Bons de Réception
  br: [
    {
      name: 'search',
      type: 'text',
      placeholder: 'Numéro BR, matériau...',
    },
    {
      name: 'statut',
      type: 'select',
      label: 'Statut',
      options: [
        { value: 'EN_ATTENTE', label: '⏳ En Attente' },
        { value: 'PARTIELLEMENT_RECU', label: '📥 Partiellement Reçu' },
        { value: 'ENTIEREMENT_RECU', label: '✓ Entièrement Reçu' },
        { value: 'REJETE', label: '✗ Rejeté' }
      ]
    },
    {
      name: 'fournisseur',
      type: 'select',
      label: 'Fournisseur',
      options: []
    },
    {
      name: 'date_range',
      type: 'daterange',
      label: 'Période'
    },
    {
      name: 'quantite_range',
      type: 'numberrange',
      label: 'Quantité'
    }
  ],

  // FA: Factures Achat
  fa: [
    {
      name: 'search',
      type: 'text',
      placeholder: 'Numéro Facture, BC...',
    },
    {
      name: 'statut',
      type: 'select',
      label: 'Statut',
      options: [
        { value: 'REÇUE', label: '📨 Reçue' },
        { value: 'EN_COURS_PAIEMENT', label: '💳 En cours de paiement' },
        { value: 'PAYEE', label: '✓ Payée' },
        { value: 'PARTIELLE', label: '📊 Paiement Partiel' },
        { value: 'LITIGIEUSE', label: '⚠️ Litigieuse' }
      ]
    },
    {
      name: 'fournisseur',
      type: 'select',
      label: 'Fournisseur',
      options: []
    },
    {
      name: 'date_range',
      type: 'daterange',
      label: 'Période'
    },
    {
      name: 'montant_range',
      type: 'numberrange',
      label: 'Montant (DT)'
    }
  ],

  // ============ MANAGEMENT (Gestion) ============

  // Matériaux
  materials: [
    {
      name: 'search',
      type: 'text',
      placeholder: 'Code, nom, description...',
    },
    {
      name: 'fournisseur',
      type: 'multiselect',
      label: 'Fournisseur(s)',
      options: []
    },
    {
      name: 'statut',
      type: 'select',
      label: 'Statut',
      options: [
        { value: 'ACTIF', label: '🟢 Actif' },
        { value: 'INACTIF', label: '⚪ Inactif' },
        { value: 'DISCONTINUED', label: '✗ Discontinued' }
      ]
    },
    {
      name: 'prix_range',
      type: 'numberrange',
      label: 'Prix Unitaire (DT)'
    },
    {
      name: 'stock_range',
      type: 'numberrange',
      label: 'Stock Disponible'
    }
  ],

  // Produits
  products: [
    {
      name: 'search',
      type: 'text',
      placeholder: 'Code, nom, référence...',
    },
    {
      name: 'categorie',
      type: 'select',
      label: 'Catégorie',
      options: []
    },
    {
      name: 'statut',
      type: 'select',
      label: 'Statut',
      options: [
        { value: 'EN_PRODUCTION', label: '🏭 En Production' },
        { value: 'EN_ATTENTE', label: '⏳ En Attente' },
        { value: 'ARCHIVÉ', label: '📦 Archivé' }
      ]
    },
    {
      name: 'prix_range',
      type: 'numberrange',
      label: 'Prix de Vente (DT)'
    }
  ],

  // Clients
  clients: [
    {
      name: 'search',
      type: 'text',
      placeholder: 'Nom, contact, localité...',
    },
    {
      name: 'statut',
      type: 'select',
      label: 'Statut',
      options: [
        { value: 'ACTIF', label: '🟢 Actif' },
        { value: 'INACTIF', label: '⚪ Inactif' },
        { value: 'SUSPENDU', label: '🔒 Suspendu' }
      ]
    },
    {
      name: 'localite',
      type: 'select',
      label: 'Localité',
      options: []
    },
    {
      name: 'type',
      type: 'select',
      label: 'Type',
      options: [
        { value: 'ENTREPRISE', label: '🏢 Entreprise' },
        { value: 'PARTICULIER', label: '👤 Particulier' }
      ]
    }
  ],

  // Opérateurs
  operators: [
    {
      name: 'search',
      type: 'text',
      placeholder: 'Nom, prénom, matricule...',
    },
    {
      name: 'statut',
      type: 'select',
      label: 'Statut',
      options: [
        { value: 'ACTIF', label: '🟢 Actif' },
        { value: 'CONGE', label: '🏖️ Congé' },
        { value: 'INACTIF', label: '⚪ Inactif' },
        { value: 'RETRAITE', label: '🏛️ Retraité' }
      ]
    },
    {
      name: 'departement',
      type: 'select',
      label: 'Département',
      options: []
    },
    {
      name: 'qualification',
      type: 'multiselect',
      label: 'Qualification(s)',
      options: []
    }
  ],

  // ============ MANUFACTURING (Production) ============

  // Ordres de Fabrication
  orders: [
    {
      name: 'search',
      type: 'text',
      placeholder: 'Numéro OF, produit...',
    },
    {
      name: 'statut',
      type: 'select',
      label: 'Statut',
      options: [
        { value: 'BROUILLON', label: '📝 Brouillon' },
        { value: 'PLANIFIEE', label: '📅 Planifiée' },
        { value: 'EN_COURS', label: '🔄 En Cours' },
        { value: 'SUSPENDUE', label: '⏸️ Suspendue' },
        { value: 'COMPLETE', label: '✓ Complète' },
        { value: 'ANNULEE', label: '✗ Annulée' }
      ]
    },
    {
      name: 'priorite',
      type: 'select',
      label: 'Priorité',
      options: [
        { value: 'URGENT', label: '🔴 Urgent' },
        { value: 'HIGH', label: '🟠 Haute' },
        { value: 'NORMAL', label: '🟡 Normal' },
        { value: 'LOW', label: '🟢 Basse' }
      ]
    },
    {
      name: 'date_range',
      type: 'daterange',
      label: 'Deadline'
    },
    {
      name: 'client',
      type: 'select',
      label: 'Client',
      options: []
    }
  ],

  // Bons de Livraison
  bl: [
    {
      name: 'search',
      type: 'text',
      placeholder: 'Numéro BL, client...',
    },
    {
      name: 'statut',
      type: 'select',
      label: 'Statut',
      options: [
        { value: 'BROUILLON', label: '📝 Brouillon' },
        { value: 'PREPARE', label: '📦 Préparé' },
        { value: 'EN_COURS_LIVRAISON', label: '🚚 En Cours de Livraison' },
        { value: 'LIVREE', label: '✓ Livrée' },
        { value: 'REJETE', label: '✗ Rejeté' }
      ]
    },
    {
      name: 'client',
      type: 'select',
      label: 'Client',
      options: []
    },
    {
      name: 'date_range',
      type: 'daterange',
      label: 'Période'
    },
    {
      name: 'montant_range',
      type: 'numberrange',
      label: 'Montant (DT)'
    }
  ],

  // ============ QUALITY (Qualité) ============

  // Contrôle Qualité
  qualite: [
    {
      name: 'search',
      type: 'text',
      placeholder: 'Référence, numéro lot...',
    },
    {
      name: 'statut',
      type: 'select',
      label: 'Statut',
      options: [
        { value: 'EN_ATTENTE', label: '⏳ En Attente' },
        { value: 'ACCEPTE', label: '✓ Accepté' },
        { value: 'REJETE', label: '✗ Rejeté' },
        { value: 'CONDITIONNEL', label: '⚠️ Conditionnel' }
      ]
    },
    {
      name: 'type_produit',
      type: 'select',
      label: 'Produit',
      options: []
    },
    {
      name: 'date_range',
      type: 'daterange',
      label: 'Période'
    }
  ],

  // Non-Conformités
  nc: [
    {
      name: 'search',
      type: 'text',
      placeholder: 'Numéro NC, description...',
    },
    {
      name: 'gravite',
      type: 'select',
      label: 'Gravité',
      options: [
        { value: 'CRITIQUE', label: '🔴 Critique' },
        { value: 'MAJEURE', label: '🟠 Majeure' },
        { value: 'MINEURE', label: '🟡 Mineure' }
      ]
    },
    {
      name: 'statut',
      type: 'select',
      label: 'Statut',
      options: [
        { value: 'OUVERTE', label: '🔓 Ouverte' },
        { value: 'EN_CORRECTION', label: '🔧 En Correction' },
        { value: 'FERMEE', label: '✓ Fermée' }
      ]
    },
    {
      name: 'date_range',
      type: 'daterange',
      label: 'Période'
    }
  ],

  // ============ EQUIPMENT (Équipements) ============

  // Machines
  machines: [
    {
      name: 'search',
      type: 'text',
      placeholder: 'Code, nom, marque...',
    },
    {
      name: 'statut',
      type: 'select',
      label: 'Statut',
      options: [
        { value: 'OPERATIONNELLE', label: '🟢 Opérationnelle' },
        { value: 'EN_MAINTENANCE', label: '🔧 En Maintenance' },
        { value: 'EN_PANNE', label: '🔴 En Panne' },
        { value: 'ARRETEE', label: '⚫ Arrêtée' }
      ]
    },
    {
      name: 'departement',
      type: 'select',
      label: 'Département',
      options: []
    },
    {
      name: 'type',
      type: 'select',
      label: 'Type',
      options: []
    }
  ],

  // Maintenance
  maintenance: [
    {
      name: 'search',
      type: 'text',
      placeholder: 'Numéro, machine...',
    },
    {
      name: 'statut',
      type: 'select',
      label: 'Statut',
      options: [
        { value: 'PREVUE', label: '📅 Prévue' },
        { value: 'EN_COURS', label: '🔧 En Cours' },
        { value: 'COMPLETEE', label: '✓ Complétée' },
        { value: 'ANNULEE', label: '✗ Annulée' }
      ]
    },
    {
      name: 'machine',
      type: 'select',
      label: 'Machine',
      options: []
    },
    {
      name: 'type_maintenance',
      type: 'select',
      label: 'Type',
      options: [
        { value: 'PREVENTIVE', label: '✓ Préventive' },
        { value: 'CORRECTIVE', label: '⚠️ Corrective' },
        { value: 'PREDICTIVE', label: '📊 Prédictive' }
      ]
    },
    {
      name: 'date_range',
      type: 'daterange',
      label: 'Période'
    },
    {
      name: 'cout_range',
      type: 'numberrange',
      label: 'Coût (DT)'
    }
  ],

  // Planning
  planning: [
    {
      name: 'search',
      type: 'text',
      placeholder: 'Machine, opérateur...',
    },
    {
      name: 'machine',
      type: 'select',
      label: 'Machine',
      options: []
    },
    {
      name: 'operateur',
      type: 'select',
      label: 'Opérateur',
      options: []
    },
    {
      name: 'statut',
      type: 'select',
      label: 'Statut',
      options: [
        { value: 'PLANIFIEE', label: '📅 Planifiée' },
        { value: 'EN_COURS', label: '🔄 En Cours' },
        { value: 'COMPLETEE', label: '✓ Complétée' }
      ]
    },
    {
      name: 'date_range',
      type: 'daterange',
      label: 'Période'
    }
  ],

  // ============ SUPPLIERS (Fournisseurs) ============

  fournisseurs: [
    {
      name: 'search',
      type: 'text',
      placeholder: 'Nom, contact, localité...',
    },
    {
      name: 'specialite',
      type: 'multiselect',
      label: 'Spécialité(s)',
      options: []
    },
    {
      name: 'statut',
      type: 'select',
      label: 'Statut',
      options: [
        { value: 'APPROUVE', label: '✓ Approuvé' },
        { value: 'EN_EVALUATION', label: '🔍 En Évaluation' },
        { value: 'SUSPENDU', label: '🔒 Suspendu' },
        { value: 'REJETE', label: '✗ Rejeté' }
      ]
    },
    {
      name: 'localite',
      type: 'select',
      label: 'Localité',
      options: []
    }
  ],

  // ============ MONITORING (Monitoring) ============

  monitor: [
    {
      name: 'search',
      type: 'text',
      placeholder: 'Machine, OF, opérateur...',
    },
    {
      name: 'machine',
      type: 'select',
      label: 'Machine',
      options: []
    },
    {
      name: 'statut',
      type: 'select',
      label: 'Statut',
      options: [
        { value: 'EN_SERVICE', label: '🟢 En Service' },
        { value: 'EN_ALERTE', label: '🟠 En Alerte' },
        { value: 'EN_PANNE', label: '🔴 En Panne' },
        { value: 'ARRETEE', label: '⚫ Arrêtée' }
      ]
    },
    {
      name: 'type_alerte',
      type: 'select',
      label: 'Type d\'Alerte',
      options: [
        { value: 'TEMPERATURE', label: '🌡️ Température' },
        { value: 'PRESSION', label: '📊 Pression' },
        { value: 'VIBRATION', label: '📈 Vibration' },
        { value: 'CONSOMMATION', label: '⚡ Consommation' }
      ]
    }
  ],

  // ============ CALENDAR (Calendrier) ============

  calendar: [
    {
      name: 'search',
      type: 'text',
      placeholder: 'Machine, opérateur, OF...',
    },
    {
      name: 'machine',
      type: 'select',
      label: 'Machine',
      options: []
    },
    {
      name: 'operateur',
      type: 'select',
      label: 'Opérateur',
      options: []
    },
    {
      name: 'date_range',
      type: 'daterange',
      label: 'Mois'
    }
  ]
};

// Helper function to get filter config for a module
function getFilterConfig(moduleName) {
  return FILTER_CONFIGS[moduleName] || [];
}

// Helper to dynamically populate select options (e.g. with API data)
function enhanceFilterConfig(config, dynamicData = {}) {
  return config.map(filter => {
    if (dynamicData[filter.name]) {
      filter.options = dynamicData[filter.name];
    }
    return filter;
  });
}

console.log('[filterConfigs.js] ✓ Filter configurations loaded');
