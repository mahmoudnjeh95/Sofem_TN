"""One definition of revenue (chiffre d'affaires, CA) for every screen that shows it.

CA = issued sales invoices before tax, by invoice date
     - validated customer credit notes before tax, by credit-note date.

Drafts and cancelled invoices do not count, and neither do opening-balance invoices
(source OUVERTURE: debts carried over at go-live, not sales of the period). This is the
same rule as the month-end closing (routes/cloture.py).

CA_MOUVEMENTS is a subquery with one row per invoice or credit note:
  d       the date the amount counts on
  ht      the amount before tax (negative for a credit note)
  facture 1 for an invoice, 0 for a credit note
  avoir   1 for a credit note, 0 for an invoice
"""

CA_MOUVEMENTS = """(
    SELECT date_facture AS d, montant_ht AS ht, 1 AS facture, 0 AS avoir
      FROM factures
     WHERE statut NOT IN ('BROUILLON', 'ANNULEE') AND COALESCE(source, 'OF') <> 'OUVERTURE'
    UNION ALL
    SELECT date_avoir, -montant_ht, 0, 1
      FROM avoirs
     WHERE statut = 'VALIDE'
)"""
