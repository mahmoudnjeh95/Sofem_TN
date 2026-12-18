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
