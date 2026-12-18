from utils.studio_insights import build_actions, pareto


def test_actions_ranked_by_money_at_stake():
    clients = [{"nom": "A", "revenue": 1000, "overdue": 400, "outstanding": 400, "avg_delay_days": 20},
               {"nom": "B", "revenue": 500, "overdue": 0, "outstanding": 90, "avg_delay_days": 70}]
    products = [{"nom": "P", "revenue": 800, "margin": -50, "margin_pct": -6.2},
                {"nom": "Q", "revenue": 1000, "margin": 50, "margin_pct": 5.0}]
    acts = build_actions(clients, products)
    assert [a["impact"] for a in acts] == sorted((a["impact"] for a in acts), reverse=True)
    kinds = {(a["kind"], a["params"].get("client") or a["params"].get("product")) for a in acts}
    assert ("collect", "A") in kinds and ("slowPayer", "B") in kinds
    assert ("belowCost", "P") in kinds and ("thinMargin", "Q") in kinds
    assert next(a for a in acts if a["kind"] == "thinMargin")["impact"] == 100.0  # 1000 * (15 - 5) %


def test_no_data_no_actions_and_concentration():
    assert build_actions([], []) == []
    acts = build_actions([{"nom": "Big", "revenue": 900}, {"nom": "Small", "revenue": 100}], [])
    assert [a["kind"] for a in acts] == ["concentration"]
    assert build_actions([{"nom": "Solo", "revenue": 900}], []) == []


def test_pareto_running_share():
    rows = pareto([{"nom": "x", "revenue": 20}, {"nom": "y", "revenue": 80}])
    assert [r["nom"] for r in rows] == ["y", "x"] and [r["cum_pct"] for r in rows] == [80.0, 100.0]
    assert pareto([{"nom": "z", "revenue": 0}])[0]["cum_pct"] == 0.0


from datetime import date

from utils.studio_insights import build_capacity


def test_capacity_loads_the_due_week_and_flags_overload():
    today = date(2026, 12, 16)   # Wednesday; week 0 starts Monday 14 Dec
    machines = [{"id": 1, "nom": "CNC", "atelier": "A"}, {"id": 2, "nom": "Press", "atelier": "A"}]
    ops = [
        {"machine_id": 1, "numero": "OF-1", "produit": "Axe", "client": "X", "date_echeance": date(2026, 12, 18), "remaining": 30, "value": 900},
        {"machine_id": 1, "numero": "OF-2", "produit": "Bride", "client": "Y", "date_echeance": date(2026, 12, 15), "remaining": 20, "value": 300},   # overdue: counts this week
        {"machine_id": 2, "numero": "OF-3", "produit": "Axe", "client": "X", "date_echeance": date(2026, 12, 28), "remaining": 10, "value": 100},
        {"machine_id": 2, "numero": "OF-4", "produit": "Axe", "client": "X", "date_echeance": date(2027, 6, 1), "remaining": 99, "value": 1},      # beyond the window
    ]
    maint = [{"machine_id": 2, "date_planifiee": date(2026, 12, 29), "heures": 20}]
    r = build_capacity(machines, ops, maint, today, weeks=4, hours_per_week=40)
    cnc, press = r["machines"]
    assert cnc["load"][0] == 125.0 and press["load"][2] == 50.0 and r["week_start"] == "2026-12-14"
    assert [a["numero"] for a in r["at_risk"]] == ["OF-1", "OF-2"] and r["overloaded_cells"] == 1
    assert press["load"][3] == 0.0   # the 29 Dec maintenance lands in week 2 (28 Dec), nothing else is due that week


def test_capacity_with_no_capacity_left():
    r = build_capacity([{"id": 1, "nom": "M"}], [{"machine_id": 1, "numero": "OF-9", "date_echeance": date(2026, 12, 15), "remaining": 5}],
                       [{"machine_id": 1, "date_planifiee": date(2026, 12, 15), "heures": 40}], date(2026, 12, 16), 4, 40)
    assert r["machines"][0]["load"][0] == 999.0 and r["at_risk"][0]["numero"] == "OF-9"
