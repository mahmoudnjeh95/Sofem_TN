"""Payroll engine on the shared fixtures (spec D4) + the "no literal" guard (T-P0.8-5) + the
catalogue / migration agreement (P0.8). No database needed."""
import copy
import json
import os
import subprocess
import sys
from decimal import Decimal

import pytest

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
sys.path.insert(0, HERE)

from payroll_fixture_tools import FIXTURE, build, run_case  # noqa: E402
from payroll import catalogue as cat  # noqa: E402
from payroll.params import SLIP_KEYS  # noqa: E402

CASES = json.load(open(FIXTURE, encoding="utf-8"))["cases"]
AMOUNTS = ("brut", "cnss_salarie", "irpp", "css", "net_a_payer", "cnss_patronal", "accident_travail", "tfp", "foprolos",
           "cout_total", "heures_sup", "base_cnss", "taux_horaire", "smig_alertes")


@pytest.mark.parametrize("case", CASES, ids=[c["id"] for c in CASES])
def test_fixture_case(case):
    assert run_case(case) == case["expected"]


def test_fixture_file_is_up_to_date():
    """The committed JSON is what the generator gives (regenerate: python backend/tests/payroll_fixture_tools.py)."""
    assert build() == CASES


def test_spec_figures_are_in_the_fixtures():
    ids = {c["id"] for c in CASES}
    assert {"T-P0.2-1", "T-P0.2-2", "T-P0.2-3", "T-P0.3-1", "T-P0.3-2"} <= ids
    t = next(c for c in CASES if c["id"] == "T-P0.2-1")["expected"]
    assert (t["cnss_salarie"], t["irpp"], t["css"], t["net_a_payer"], t["cout_total"]) == \
           ("157.416", "174.227", "6.401", "1288.158", "1944.450")


# ── T-P0.8-5: every numeric parameter x 1.1 must change every engine test ─────────
NUMERIC_TYPES = cat.NUMERIC


def _scaled(value, cle, factor=Decimal("1.1")):
    t = cat.BY_KEY[cle].type
    if cle == "bareme_irpp":
        return [[None if b is None else str(Decimal(b) * factor), str(Decimal(r) * factor)] for b, r in value]
    if t == "BOOLEEN":
        return not value
    if t in NUMERIC_TYPES and value not in (None, ""):
        d = Decimal(str(value))
        if t in ("NOMBRE", "MOIS", "JOUR_DU_MOIS"):
            return str(d + 1)            # a count: x 1.1 would round back to itself
        return str(d * factor)
    return value


def _all_scaled(params):
    out = copy.deepcopy(params)
    for k, v in params.items():
        if k in cat.BY_KEY and (cat.BY_KEY[k].type in NUMERIC_TYPES or k == "bareme_irpp"):
            out[k] = _scaled(v, k)
    return out


def _amounts(res):
    return {k: res.get(k) for k in AMOUNTS} if "error" not in res else res


@pytest.mark.parametrize("case", [c for c in CASES if "error" not in c["expected"]], ids=lambda c: c["id"])
def test_T_P0_8_5_all_parameters_times_1_1_change_the_result(case):
    assert _amounts(run_case(case, _all_scaled(case["params"]))) != _amounts(case["expected"])


# Numeric parameters of the slip set that phases 0-1 do not compute with yet (later phases consume them).
LATER_PHASES = {
    "jours_ouvrables_mois", "jours_ouvrables_mois_40", "temps_partiel_max_pct", "paie_jour_paiement", "maladie_jours_payes_employeur", "maternite_jours",
    "retenue_max_pct_net", "retenue_alerte_pct_net", "prime_alerte_mois_consecutifs", "attestation_salaire_nb_mois",
    "paie_impression_max_fiches", "archivage_paie_annees", "cnss_tolerance_ecart", "cnss_ds_lignes_par_page",
    "irpp_deduction_etudiant", "irpp_deduction_handicape", "irpp_parent_taux", "irpp_parent_plafond",
    "hs_40_tranche1_heures", "maj_hs_40_tranche2", "maj_jour_ferie_travaille", "maj_repos_hebdo", "hs_max_hebdo_total",
    "smag_journalier", "irpp_calcul_auto", "irpp_enfants_speciaux_dans_max", "regul_decembre", "regul_remboursement_autorise",
    "regul_sortie", "regul_css", "provision_13eme", "virement_mouvement_groupe", "certificat_libre_engagement",
}


def test_T_P0_8_5_each_parameter_is_read_by_the_engine():
    """Changing any single parameter the engine uses changes at least one fixture result: no copy of a
    value is hard-coded (the figures in the spec are only the parameters' defaults)."""
    used = [k for k in SLIP_KEYS if k not in LATER_PHASES and (cat.BY_KEY[k].type in NUMERIC_TYPES | {"BOOLEEN", "BAREME_JSON"})]
    assert "cnss_salarie" in used and "bareme_irpp" in used and "smig_mensuel_48" in used
    dead = []
    for k in used:
        changed = False
        for c in CASES:
            if "error" in c["expected"]:
                continue
            p = dict(c["params"])
            if k not in p or p[k] in (None, ""):
                continue
            p[k] = _scaled(p[k], k)
            if _amounts(run_case(c, p)) != _amounts(c["expected"]):
                changed = True
                break
        if not changed:
            dead.append(k)
    assert dead == [], f"parameters with no effect on any engine test: {dead}"


# ── Catalogue ↔ migration ─────────────────────────────────────────────
def test_catalogue_generated_block_matches_migration():
    sys.path.insert(0, os.path.join(ROOT, "scripts"))
    import gen_param_catalogue as g
    text = g.MIGRATION.read_text(encoding="utf-8")
    assert g.current_block(text) == g.block(), "run: python scripts/gen_param_catalogue.py"


def test_catalogue_is_complete_and_consistent():
    keys = [p.cle for p in cat.CATALOGUE]
    assert len(keys) == len(set(keys))
    assert set(cat.SOUS_SECTIONS) >= {p.ss for p in cat.CATALOGUE}
    must = {"cnss_salarie", "perte_emploi_salarie", "cnss_patronal", "perte_emploi_patronal", "accident_travail", "tfp", "foprolos",
            "css_taux", "css_seuil_exoneration", "bareme_irpp", "smig_mensuel_48", "smig_mensuel_40", "maj_hs_48",
            "declaration_mensuelle_jour", "cnss_echeance_jour", "declaration_employeur_date", "compte_salaires",
            "compte_irpp_salaires", "tva_rate", "fodec_rate", "timbre_montant"}
    assert must <= set(keys)
    for p in cat.CATALOGUE:
        assert p.edit in cat.EDIT_ROLES, p.cle
        if p.type == "ENUM":
            assert p.enum and cat.default_text(p) in p.enum, p.cle
        for d, v, _ac in cat.seed_rows(p):
            raw = v[2] if isinstance(v, tuple) else v
            from payroll.params import validate_value
            if raw != "":
                validate_value(p.cle, raw)       # every seed passes the screen's validation


def test_edit_rights_decision_q23():
    """Open question 23 decided: ADMIN + FINANCE edit every parameter; MANAGER reads only."""
    for p in cat.CATALOGUE:
        assert set(cat.EDIT_ROLES[p.edit]) == {"ADMIN", "FINANCE"}
    assert "MANAGER" in cat.READ_ROLES


def test_seed_values_of_the_spec():
    from payroll_fixture_tools import seed_store
    from datetime import date
    st = seed_store()
    assert str(st.get("css_taux", date(2026, 12, 31))) == "0.5" and str(st.get("css_taux", date(2027, 1, 1))) == "1.0"
    assert str(st.get("smig_mensuel_48", date(2027, 1, 1))) == "582.400"
    assert st.raw("declaration_employeur_date", date.today()) == "30-04"
    assert json.loads(st.raw("is_acomptes_dates", date.today())) == ["28-06", "28-09", "28-12"]


def test_no_payroll_rate_literal_left_in_code():
    """The old hard-coded copies are gone from payroll / declaration code (D1: read the parameter)."""
    import re
    files = [os.path.join(ROOT, "backend", f) for f in ("payroll/engine.py", "fiscal.py", "routes/paie.py", "routes/tva.py")]
    pattern = re.compile(r"BAREME_IRPP_2025|\b9\.18\b|\b16\.57\b|528\.320|554\.736|\"173\.333\"|\"208\"")
    for f in files:
        src = open(f, encoding="utf-8").read()
        assert not pattern.search(src), f"{f}: {pattern.search(src).group(0)}"
