-- Performance indexes on FK / filter / sort columns used by the big list screens.
-- Idempotent; existing indexes (client_id, statut, factures.date_facture, ...) are not repeated.
CREATE INDEX IF NOT EXISTS idx_devis_date_devis ON devis(date_devis DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_devis_lignes_devis ON devis_lignes(devis_id);
CREATE INDEX IF NOT EXISTS idx_cmd_date_commande ON commandes_client(date_commande DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_cmd_devis_id ON commandes_client(devis_id);
CREATE INDEX IF NOT EXISTS idx_cmd_lignes_commande ON commande_client_lignes(commande_id);
CREATE INDEX IF NOT EXISTS idx_bl_created_at ON bons_livraison(created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_bl_date_livraison ON bons_livraison(date_livraison);
CREATE INDEX IF NOT EXISTS idx_mouvements_stock_created ON mouvements_stock(created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_factures_client_statut ON factures(client_id, statut);
