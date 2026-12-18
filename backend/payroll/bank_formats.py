"""Salary transfer files, one plugin per bank format (spec P1.6).

The parameter ``virement_format`` names the format of the file given to the bank. Only the generic CSV
exists: the bank-specific formats are À CONFIRMER with SOFEM's bank. To add one, subclass ``BankFormat``,
register it in ``FORMATS`` and add its code to the ENUM of ``virement_format`` in the catalogue (a new
migration re-emits the catalogue).

A format receives the frozen order (``ordres_virement`` row + its ``contenu``) and its lines
(beneficiaire, rib, banque, montant) and returns the file bytes.
"""
from __future__ import annotations

from decimal import Decimal


class BankFormat:
    code = ""
    label = ""
    extension = "txt"
    media_type = "text/plain"

    def render(self, ordre: dict, lignes: list) -> bytes:   # pragma: no cover - interface
        raise NotImplementedError

    def filename(self, ordre: dict) -> str:
        return f"{ordre['numero']}.{self.extension}"


class GenericCsv(BankFormat):
    """``nom;rib;montant;libelle`` — one line per transfer, header line first, amount with 3 decimals and a
    decimal comma, UTF-8 without BOM."""
    code = "GENERIC_CSV"
    label = "CSV de contrôle (pas le format de la banque)"  # Q-DEV-7: for checking only
    extension = "csv"
    media_type = "text/csv"

    def render(self, ordre: dict, lignes: list) -> bytes:
        def clean(t):
            return str(t or "").replace(";", " ").replace("\n", " ").replace("\r", " ").strip()
        out = ["nom;rib;montant;libelle"]
        lib = clean(f"Salaire {ordre['periode']} {ordre['numero']}")
        for x in lignes:
            out.append(";".join((clean(x["beneficiaire"]), clean(x["rib"]),
                                 f"{Decimal(str(x['montant'])):.3f}".replace(".", ","), lib)))
        return ("\r\n".join(out) + "\r\n").encode("utf-8")


FORMATS = {f.code: f for f in (GenericCsv(),)}


def get_format(code: str) -> BankFormat:
    return FORMATS.get(code or "GENERIC_CSV") or FORMATS["GENERIC_CSV"]
