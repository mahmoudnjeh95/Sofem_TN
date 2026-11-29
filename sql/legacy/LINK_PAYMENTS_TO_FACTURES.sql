-- ════════════════════════════════════════════════════════════════════════════════
-- SOFEM MES — Link treasury payments (cheques / lettres) to a sales invoice
-- A cheque or bill of exchange can be attached to the specific invoice it settles,
-- so the invoice's montant_paye / statut and the Accounts-Receivable balance stay
-- accurate. client_id already links the payment to the customer.
-- Idempotent — also applied automatically on startup by _run_column_migrations().
-- ════════════════════════════════════════════════════════════════════════════════

ALTER TABLE cheques        ADD COLUMN IF NOT EXISTS facture_id INTEGER REFERENCES factures(id) ON DELETE SET NULL;
ALTER TABLE lettres_change ADD COLUMN IF NOT EXISTS facture_id INTEGER REFERENCES factures(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_cheques_facture_id ON cheques(facture_id);
CREATE INDEX IF NOT EXISTS idx_lettres_facture_id ON lettres_change(facture_id);
