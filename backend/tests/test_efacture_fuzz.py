"""E-Facture: random invoices built with the app's own line arithmetic (routes.ventes_stock.line_amounts,
the same as invoices from delivery notes) must all give TEIF files that TTN's schema accepts, whose
amounts add up, and that sign and verify. Mixed VAT rates (0/7/13/19), FODEC on some lines, discounts,
decimal quantities, odd prices, awkward text, invoices and credit notes."""
import os
import random
import sys
from datetime import date, timedelta
from decimal import Decimal

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))
import xml.etree.ElementTree as ET  # noqa: E402

from efacture.signing import sign_teif, verify  # noqa: E402
from efacture.teif import build_teif, validate, validate_signed  # noqa: E402
from routes.ventes_stock import line_amounts  # noqa: E402
from tests.test_efacture import SELLER  # noqa: E402
from tests.test_efacture_signing import CERT, KEY  # noqa: E402

TEXTS = ["Tôle galvanisée 2 mm", "Vis M8 × 40 « inox »", "قطعة غيار للمضخة", "Transport & montage <site>",
         "Hélice 🔧 Ø 300", "Pièce\x01 copiée d'Excel\x0b", "   Service   ", "X" * 600]


def _random_invoice(rng: random.Random, n: int):
    fodec_rate = Decimal("1")
    lignes, ht, fo, tva = [], Decimal(0), Decimal(0), Decimal(0)
    exempt = rng.random() < 0.15
    for i in range(rng.randint(1, 12)):
        qte = Decimal(str(rng.choice([1, 2, 3, 0.5, 1.25, 7.333, 1000, 0.001, 12.5])))
        pu = Decimal(str(round(rng.uniform(0.001, 25000), 3)))
        remise = Decimal(str(rng.choice([0, 0, 0, 5, 10, 12.5, 33.33, 100])))
        taux = Decimal(0) if exempt else Decimal(rng.choice([0, 7, 13, 19, 19]))
        soumis = (not exempt) and rng.random() < 0.6
        a = line_amounts(qte, pu, remise, taux, soumis, fodec_rate)
        lignes.append({"designation": rng.choice(TEXTS), "code": rng.choice([None, f"P-{i}", "  "]),
                       "unite": rng.choice(["u", "kg", "m²", "forfait", None]), "quantite": qte,
                       "prix_unitaire_ht": pu, "remise_pct": remise, "montant_ht": a["montant_ht"],
                       "taux_tva": taux, "montant_fodec": a["montant_fodec"], "montant_tva": a["montant_tva"]})
        ht, fo, tva = ht + a["montant_ht"], fo + a["montant_fodec"], tva + a["montant_tva"]
    avoir = rng.random() < 0.25
    timbre = Decimal(0) if (avoir or exempt or rng.random() < 0.2) else Decimal(1)
    d = date(2026, 1, 1) + timedelta(days=rng.randint(0, 364))
    fac = {"numero": f"{'AV' if avoir else 'FAC'}-2026-{n:04d}", "date_facture": d.isoformat(),
           "date_echeance": None if avoir else (d + timedelta(days=30)).isoformat(),
           "montant_ht": ht, "montant_fodec": fo, "montant_tva": tva, "timbre": timbre,
           "montant_ttc": ht + fo + tva + timbre}
    if avoir:
        fac["avoir_de"] = {"numero": f"FAC-2026-{n:04d}", "date": d.isoformat()}
    buyer = {"identifier": rng.choice(["0914089JAM000", "04801333", "1234567ABP000"]),
             "nom": rng.choice(TEXTS), "adresse": rng.choice(TEXTS + [""]), "ville": rng.choice(["Sfax", "", "صفاقس"])}
    return fac, lignes, buyer


def test_random_invoices_give_valid_signed_teif():
    rng = random.Random(20261212)
    failures = []
    for n in range(150):
        fac, lignes, buyer = _random_invoice(rng, n)
        xml = build_teif(fac, lignes, SELLER, buyer, "montant en lettres")
        errors = validate(xml)
        if errors:
            failures.append((fac["numero"], errors[:2]))
            continue
        doc = ET.fromstring(xml)
        ttc = Decimal(doc.findtext("InvoiceBody/InvoiceMoa/AmountDetails/Moa[@amountTypeCode='I-180']/Amount"))
        assert ttc == fac["montant_ttc"].quantize(Decimal("0.001")), fac["numero"]
        if n % 5 == 0:   # signing is the slow part: one file in five
            signed = sign_teif(xml, KEY, CERT, [], "Gérant")
            ok, why = verify(signed)
            if not ok or validate_signed(signed):
                failures.append((fac["numero"], why or validate_signed(signed)[:2]))
    assert not failures, failures[:5]
