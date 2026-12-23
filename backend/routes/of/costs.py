"""Margin percentage, as the reports store it."""

_MAX = 999.99   # of_invoice_snapshot.marge_pourcentage* are NUMERIC(5,2)


def marge_pct(marge, vente) -> float:
    """Margin in % of the sales amount, capped to what the column holds: beyond it the whole row
    (actual costs included) was refused by the database."""
    vente = float(vente or 0)
    if vente <= 0:
        return 0.0
    return max(-_MAX, min(_MAX, round(float(marge or 0) / vente * 100, 2)))
