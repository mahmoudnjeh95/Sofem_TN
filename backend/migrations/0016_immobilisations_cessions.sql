-- Fixed assets: accounts for disposals (gain / loss)
INSERT INTO plan_comptable (numero, libelle) VALUES
  ('631','Charges nettes sur cessions d''immobilisations'), ('731','Produits nets sur cessions d''immobilisations')
ON CONFLICT (numero) DO NOTHING;

INSERT INTO compta_parametres (role, numero, libelle) VALUES
  ('pertes_cessions','631','Pertes sur cessions et mises au rebut d''immobilisations'),
  ('gains_cessions','731','Gains sur cessions d''immobilisations')
ON CONFLICT (role) DO NOTHING;

CREATE INDEX IF NOT EXISTS idx_immobilisations_statut ON immobilisations(statut);

-- Result of past financial years in the opening balance (until the accountant allocates it)
INSERT INTO compta_parametres (role, numero, libelle) VALUES
  ('report_resultat','121','Résultats des exercices antérieurs (à-nouveaux)')
ON CONFLICT (role) DO NOTHING;
