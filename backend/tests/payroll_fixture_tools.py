"""Shared payroll fixtures (spec D4): frontend-v2/src/features/finance/payroll/fixtures/payroll_cases.json is read by pytest
(test_payroll_engine.py) and by vitest (payrollMath.test.ts) so both engines cannot diverge.

Each case: the slip's parameter set (as stored on a slip, payroll.params.to_json), the slip input,
the employee's regime / family, and the expected amounts. The spec's acceptance examples (T-P0.x)
carry the accountant's figures; the other cases pin the current behaviour.

    python backend/tests/payroll_fixture_tools.py     # rewrite the fixture file from CASES below
"""
import json
import os
import sys
from decimal import Decimal

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))

from payroll import catalogue as cat  # noqa: E402
from payroll import engine  # noqa: E402
from payroll.params import ParamStore, from_json, slip_params, to_json  # noqa: E402

# Lives in frontend-v2 so the frontend build (Docker copies only frontend-v2/) can read it too.
FIXTURE = os.path.join(os.path.dirname(os.path.dirname(HERE)), *"frontend-v2/src/features/finance/payroll/fixtures/payroll_cases.json".split("/"))
OUT_KEYS = ("heures_sup", "brut", "base_cnss", "cnss", "perte_emploi_salarie", "cnss_salarie", "salaire_imposable", "irpp", "css",
            "net_a_payer", "cnss_patronal_seul", "perte_emploi_patronal", "cnss_patronal", "accident_travail", "tfp", "foprolos",
            "cout_total")


def seed_store(overrides=None):
    rows = []
    for p in cat.CATALOGUE:
        for d, v, _ac in cat.seed_rows(p):
            rows.append({"cle": p.cle, "date_effet": d, "valeur": v[2] if isinstance(v, tuple) else v})
    for (cle, d), v in (overrides or {}).items():
        rows.append({"cle": cle, "date_effet": d, "valeur": v})
    return ParamStore(rows)


def params_for(periode, date_paiement, overrides=None):
    p = to_json(slip_params(seed_store(overrides), periode, date_paiement))
    return {k: v for k, v in p.items() if not k.startswith("_")}


def run_case(c, params=None):
    """Compute a fixture case with the reference engine; returns the amounts as '0.000' strings."""
    p = from_json(params if params is not None else c["params"])
    regime = engine.regime_of(c.get("regime"), c.get("regime_defaut"))
    inp = dict(c["input"])
    th = engine.taux_horaire(inp.get("base_contrat", inp.get("salaire_base")), p, regime, c.get("taux_temps_partiel", 100),
                             c.get("regime_defaut"))
    maj = inp.get("hs_majoration")
    maj = Decimal(str(maj)) if maj is not None else engine.majoration_hs(p, regime)
    s = {k: (Decimal(str(v)) if isinstance(v, (int, float, str)) and not isinstance(v, bool) else v) for k, v in inp.items()}
    s.update({"taux_horaire": th, "hs_majoration": maj})
    try:
        out = engine.compute_slip(s, p, bool(c.get("chef_famille")), int(c.get("nb_enfants", 0)), c.get("irpp_auto", True))
    except ValueError as e:
        return {"error": e.args[0]}
    res = {k: f"{out[k]:.3f}" for k in OUT_KEYS}
    res["smig_alertes"] = (engine.smig_alertes(inp.get("base_contrat", inp.get("salaire_base")), regime,
                                                   c.get("taux_temps_partiel", 100), p, c.get("regime_defaut")))
    res["taux_horaire"] = f"{th:.6f}"
    return res


Z = {"salaire_base": 0, "heures_sup": 0, "primes": 0, "indemnites": 0, "absences": 0, "autres_retenues": 0, "avances": 0}
DEC26 = ("2026-12", "2026-12-31")
CASES = [
    # spec acceptance examples (figures from docs/payroll/ACCOUNTANT_SPEC.md)
    {"id": "T-P0.2-1", "when": DEC26, "input": {**Z, "salaire_base": 1500, "hs_heures": 10}, "regime": "48", "chef_famille": True,
     "nb_enfants": 2, "spec": {"heures_sup": "126.202", "brut": "1626.202", "cnss_salarie": "157.416", "irpp": "174.227",
                               "css": "6.401", "net_a_payer": "1288.158", "cnss_patronal": "277.593", "accident_travail": "8.131",
                               "tfp": "16.262", "foprolos": "16.262", "cout_total": "1944.450"}},
    {"id": "T-P0.2-2", "when": ("2026-12", "2027-01-31"), "input": {**Z, "salaire_base": 1500, "hs_heures": 10}, "regime": "48",
     "chef_famille": True, "nb_enfants": 2, "spec": {"css": "12.802", "net_a_payer": "1281.757", "irpp": "174.227"}},
    {"id": "T-P0.2-3", "when": DEC26, "over": {("perte_emploi_salarie", "2026-12-01"): "0", ("perte_emploi_patronal", "2026-12-01"): "0"},
     "input": {**Z, "salaire_base": 1500, "hs_heures": 10}, "regime": "48", "chef_famille": True, "nb_enfants": 2,
     "spec": {"cnss_salarie": "149.285", "irpp": "176.056", "css": "6.438"}},
    {"id": "T-P0.3-1", "when": DEC26, "input": {**Z, "salaire_base": 2000}, "chef_famille": False, "nb_enfants": 3,
     "spec": {"cnss_salarie": "193.600", "irpp": "264.100", "css": "8.199"}},
    {"id": "T-P0.3-2", "when": DEC26, "over": {("perte_emploi_salarie", "2026-12-01"): "0"}, "input": {**Z, "salaire_base": 2500},
     "chef_famille": True, "nb_enfants": 2, "spec": {"irpp": "389.483"}},
    # behaviour pinned (engine reference)
    {"id": "regime-40-overtime", "when": DEC26, "input": {**Z, "salaire_base": 1200, "hs_heures": 6, "primes": 80}, "regime": "40"},
    {"id": "part-time-70", "when": DEC26, "input": {**Z, "salaire_base": 700, "hs_heures": 4}, "regime": "PARTIEL",
     "taux_temps_partiel": 70, "regime_defaut": "48"},
    {"id": "below-smig", "when": ("2026-03", "2026-03-31"), "input": {**Z, "salaire_base": 540}, "regime": "48"},
    {"id": "below-smig-40h", "when": ("2026-06", "2026-06-30"), "input": {**Z, "salaire_base": 460}, "regime": "40"},
    {"id": "bonus-13th-month", "when": DEC26, "input": {**Z, "salaire_base": 2500, "primes": 2500}, "chef_famille": True, "nb_enfants": 2},
    {"id": "manual-irpp", "when": DEC26, "input": {**Z, "salaire_base": 1800, "irpp": 150, "css": 7, "irpp_manuel": True,
                                                   "autres_retenues": 12.5, "avances": 100}},
    {"id": "five-children-cap", "when": DEC26, "input": {**Z, "salaire_base": 3200, "indemnites": 150, "absences": 75.5},
     "chef_famille": True, "nb_enfants": 6},
    {"id": "high-salary", "when": ("2027-01", "2027-01-31"), "input": {**Z, "salaire_base": 9000, "primes": 1000}, "chef_famille": True,
     "nb_enfants": 1},
    {"id": "cnss-ceiling", "when": DEC26, "over": {("cnss_plafond_mensuel", "2026-12-01"): "3000"},
     "input": {**Z, "salaire_base": 4000}},
    {"id": "tfp-exempt", "when": DEC26, "over": {("tfp_exoneree", "2026-12-01"): "true"}, "input": {**Z, "salaire_base": 1500}},
    {"id": "negative-net", "when": DEC26, "input": {**Z, "salaire_base": 100, "avances": 100}},
    {"id": "negative-brut", "when": DEC26, "input": {**Z, "salaire_base": 100, "absences": 150}},
]


def build():
    out = []
    for c in CASES:
        params = params_for(*c["when"], overrides=c.get("over"))
        case = {k: v for k, v in c.items() if k not in ("when", "over", "spec")}
        case["params"] = params
        case["periode"], case["date_paiement"] = c["when"]
        exp = run_case(case)
        for k, v in (c.get("spec") or {}).items():
            assert exp[k] == v, (c["id"], k, exp[k], v)          # the engine must give the accountant's figures
        case["spec_keys"] = sorted((c.get("spec") or {}).keys())
        case["expected"] = exp
        out.append(case)
    return out


if __name__ == "__main__":
    with open(FIXTURE, "w", encoding="utf-8") as f:
        json.dump({"_doc": "Generated by backend/tests/payroll_fixture_tools.py — shared by pytest and vitest (spec D4).",
                   "cases": build()}, f, ensure_ascii=False, indent=1)
        f.write("\n")
    print("wrote", FIXTURE)
