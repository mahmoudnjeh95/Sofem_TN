-- General accounting: chart of accounts (NCT / système comptable des entreprises),
-- the accounts each kind of document posts to, and manual journal entries (OD).
-- Entries of invoices, payments, payroll… are generated from the documents (routes/comptabilite.py).

CREATE TABLE IF NOT EXISTS plan_comptable (
            numero VARCHAR(20) PRIMARY KEY,
            libelle VARCHAR(200) NOT NULL,
            actif BOOLEAN NOT NULL DEFAULT TRUE,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );

INSERT INTO plan_comptable (numero, libelle) VALUES
  ('101','Capital social'), ('111','Réserves légales'), ('118','Autres réserves'),
  ('121','Résultats reportés'), ('128','Résultat de l''exercice'),
  ('161','Emprunts auprès des établissements financiers'),
  ('211','Logiciels'), ('222','Constructions'), ('223','Installations techniques, matériel et outillage industriels'),
  ('224','Matériel de transport'), ('228','Autres immobilisations corporelles (mobilier, matériel de bureau et informatique)'),
  ('2811','Amortissements des immobilisations incorporelles'), ('2822','Amortissements des constructions'),
  ('2823','Amortissements du matériel et outillage'), ('2824','Amortissements du matériel de transport'),
  ('2828','Amortissements des autres immobilisations corporelles'),
  ('31','Stocks de matières premières et fournitures liées'), ('35','Stocks de produits finis'),
  ('401','Fournisseurs d''exploitation'), ('404','Fournisseurs d''immobilisations'),
  ('411','Clients'), ('425','Personnel, rémunérations dues'),
  ('4351','État, retenues à la source subies (acomptes d''impôt)'),
  ('4353','État, retenues à la source opérées à reverser'),
  ('4362','État, TVA récupérable sur immobilisations'),
  ('4364','État, TVA récupérable sur autres biens et services'),
  ('4365','État, TVA retenue à la source par les clients'),
  ('4366','État, TVA collectée'), ('4367','État, crédit de TVA à reporter'),
  ('4368','État, FODEC collecté'), ('4371','État, droit de timbre collecté'),
  ('4372','État, TFP et FOPROLOS à payer'), ('437','État, autres impôts et taxes'),
  ('453','Sécurité sociale (CNSS)'), ('455','Associés, comptes courants'),
  ('471','Compte d''attente'), ('4719','Reprise des soldes à l''ouverture'),
  ('532','Banques'), ('541','Caisse'), ('581','Virements internes'),
  ('601','Achats stockés de matières premières et fournitures'), ('609','Rabais, remises et ristournes obtenus sur achats'),
  ('604','Achats d''études et prestations de services'), ('6022','Achats de gaz industriels'),
  ('6061','Achats non stockés : eau, électricité'), ('6064','Fournitures de bureau et petit outillage'),
  ('6066','Carburants'), ('6068','Autres achats non stockés'), ('6132','Locations'), ('615','Entretien et réparations'),
  ('616','Primes d''assurance'), ('622','Honoraires'), ('624','Transports'), ('626','Frais postaux et de télécommunications'),
  ('627','Services bancaires et assimilés'), ('63','Impôts, taxes et versements assimilés'),
  ('637','Droits d''enregistrement et de timbre'),
  ('640','Salaires et compléments de salaires'), ('647','Charges sociales légales'),
  ('661','Impôts et taxes sur rémunérations (TFP, FOPROLOS)'),
  ('651','Charges d''intérêts'), ('654','Pertes sur créances irrécouvrables'), ('658','Autres charges ordinaires'),
  ('681','Dotations aux amortissements et aux provisions'),
  ('701','Ventes de produits finis'), ('709','Rabais, remises et ristournes accordés'),
  ('756','Produits financiers'), ('758','Autres produits ordinaires')
ON CONFLICT (numero) DO NOTHING;

-- The account each role posts to (editable by the accountant)
CREATE TABLE IF NOT EXISTS compta_parametres (
            role VARCHAR(40) PRIMARY KEY,
            numero VARCHAR(20) NOT NULL,
            libelle VARCHAR(200) NOT NULL
        );

INSERT INTO compta_parametres (role, numero, libelle) VALUES
  ('clients','411','Clients'), ('fournisseurs','401','Fournisseurs'),
  ('immobilisations','228','Immobilisations (compte par défaut si la fiche n''en a pas)'),
  ('ventes','701','Ventes (HT)'), ('avoirs_ventes','709','Avoirs clients (HT)'),
  ('achats','601','Achats sur factures fournisseurs (HT)'), ('avoirs_achats','609','Avoirs fournisseurs (HT)'),
  ('tva_collectee','4366','TVA collectée'), ('tva_deductible','4364','TVA déductible sur achats et charges'),
  ('tva_deductible_immo','4362','TVA déductible sur immobilisations'), ('tva_retenue_clients','4365','TVA retenue par les clients'),
  ('fodec','4368','FODEC collecté'), ('timbre_ventes','4371','Droit de timbre sur factures de vente'),
  ('timbre_achats','637','Droit de timbre sur factures d''achat'),
  ('rs_subies','4351','Retenues à la source subies (clients)'), ('rs_operees','4353','Retenues à la source opérées (fournisseurs, salaires)'),
  ('pertes_creances','654','Abandons de créances'),
  ('salaires','640','Salaires bruts'), ('charges_sociales','647','CNSS patronale et accident du travail'),
  ('taxes_salaires','661','TFP et FOPROLOS'), ('etat_taxes_salaires','4372','TFP et FOPROLOS à payer'),
  ('personnel','425','Personnel, rémunérations dues'), ('cnss','453','CNSS'),
  ('banque','532','Banque (compte par défaut)'), ('caisse','541','Caisse (compte par défaut)'),
  ('virements','581','Virements internes'), ('frais_bancaires','627','Frais bancaires'), ('agios','651','Agios et intérêts payés'),
  ('interets','756','Intérêts reçus'), ('associes','455','Apports et prélèvements des associés'), ('impots','437','Impôts et taxes payés'),
  ('ecart_caisse_perte','658','Écarts de caisse (manquants)'), ('ecart_caisse_gain','758','Écarts de caisse (excédents)'),
  ('attente','471','Compte d''attente'), ('reprise_soldes','4719','Reprise des soldes à l''ouverture'),
  ('dotations','681','Dotations aux amortissements')
ON CONFLICT (role) DO NOTHING;

-- Treasury accounts can carry their own ledger account (5321 BIAT, 5322 STB…)
ALTER TABLE comptes_tresorerie ADD COLUMN IF NOT EXISTS compte_comptable VARCHAR(20);

-- Manual entries (opérations diverses): must balance; cancelled, never deleted
CREATE TABLE IF NOT EXISTS ecritures_od (
            id SERIAL PRIMARY KEY,
            numero VARCHAR(30) NOT NULL UNIQUE,
            journal VARCHAR(10) NOT NULL DEFAULT 'OD',
            date_ecriture DATE NOT NULL,
            libelle VARCHAR(300) NOT NULL,
            piece VARCHAR(80),
            statut VARCHAR(10) NOT NULL DEFAULT 'VALIDE',     -- VALIDE | ANNULEE
            annule_motif TEXT,
            created_by INTEGER,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );

CREATE TABLE IF NOT EXISTS ecritures_od_lignes (
            id SERIAL PRIMARY KEY,
            ecriture_id INTEGER NOT NULL REFERENCES ecritures_od(id) ON DELETE CASCADE,
            compte VARCHAR(20) NOT NULL,
            auxiliaire VARCHAR(40),
            libelle VARCHAR(300),
            debit NUMERIC(15,3) NOT NULL DEFAULT 0,
            credit NUMERIC(15,3) NOT NULL DEFAULT 0
        );

CREATE INDEX IF NOT EXISTS idx_od_date ON ecritures_od(date_ecriture);
