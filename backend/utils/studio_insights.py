"""Sofem Studio: turns client and product figures into a ranked list of actions.

Pure functions (no database), so the rules are unit-tested on their own. Each action carries
a `kind` and `params` that the frontend renders in the user's language, an `impact` in TND
(money at stake, used to rank) and a `link` to the screen where the user fixes it.
"""

LATE_PAYER_DAYS = 45        # average days from invoice to payment above which a client is "slow"
TARGET_MARGIN_PCT = 15.0    # margin a product should reach; below it, price/cost is worth a look
CONCENTRATION_PCT = 40.0    # one client above this share of revenue is a dependency risk
MAX_ACTIONS = 8


def _f(v) -> float:
    try:
        return float(v or 0)
    except (TypeError, ValueError):
        return 0.0


def build_actions(clients: list[dict], products: list[dict]) -> list[dict]:
    actions: list[dict] = []
    total_rev = sum(_f(c.get("revenue")) for c in clients)

    for c in clients:
        name = c.get("nom") or "—"
        overdue = _f(c.get("overdue"))
        outstanding = _f(c.get("outstanding"))
        delay = c.get("avg_delay_days")
        if overdue > 0:
            actions.append({"kind": "collect", "severity": "high" if overdue >= 0.2 * max(_f(c.get("revenue")), 1) else "medium",
                            "impact": round(overdue, 3), "link": "/sales/receivables",
                            "params": {"client": name, "amount": round(overdue, 3)}})
        elif delay is not None and _f(delay) > LATE_PAYER_DAYS and outstanding > 0:
            actions.append({"kind": "slowPayer", "severity": "medium", "impact": round(outstanding, 3), "link": "/sales/receivables",
                            "params": {"client": name, "days": round(_f(delay)), "amount": round(outstanding, 3)}})
        share = 100 * _f(c.get("revenue")) / total_rev if total_rev > 0 else 0
        if share > CONCENTRATION_PCT and len(clients) > 1:
            actions.append({"kind": "concentration", "severity": "medium", "impact": round(_f(c.get("revenue")), 3), "link": "/sales/customers",
                            "params": {"client": name, "share": round(share, 1)}})

    for p in products:
        name = p.get("nom") or "—"
        rev, margin, pct = _f(p.get("revenue")), _f(p.get("margin")), p.get("margin_pct")
        if pct is None or rev <= 0:
            continue
        pct = _f(pct)
        if margin < 0:
            actions.append({"kind": "belowCost", "severity": "high", "impact": round(-margin, 3), "link": "/sales/pricing",
                            "params": {"product": name, "loss": round(-margin, 3), "pct": round(pct, 1)}})
        elif pct < TARGET_MARGIN_PCT:
            gain = rev * (TARGET_MARGIN_PCT - pct) / 100
            actions.append({"kind": "thinMargin", "severity": "low", "impact": round(gain, 3), "link": "/sales/pricing",
                            "params": {"product": name, "pct": round(pct, 1), "target": TARGET_MARGIN_PCT, "gain": round(gain, 3)}})

    actions.sort(key=lambda a: a["impact"], reverse=True)
    return actions[:MAX_ACTIONS]


def pareto(rows: list[dict], key: str = "revenue") -> list[dict]:
    """Rows sorted by `key` with the running share of the total (0-100), for an 80/20 chart."""
    ordered = sorted(rows, key=lambda r: _f(r.get(key)), reverse=True)
    total = sum(max(_f(r.get(key)), 0) for r in ordered)
    run = 0.0
    out = []
    for r in ordered:
        run += max(_f(r.get(key)), 0)
        out.append({**r, "cum_pct": round(100 * run / total, 1) if total > 0 else 0.0})
    return out
