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


# ── Capacity: machine load by week, and the work orders it puts at risk ───────────────────────────
from datetime import date, timedelta

OVERLOAD_PCT = 100.0


def _monday(d: date) -> date:
    return d - timedelta(days=d.weekday())


def build_capacity(machines: list[dict], ops: list[dict], maintenance: list[dict], today: date,
                   weeks: int = 8, hours_per_week: float = 40.0) -> dict:
    """Open operations are loaded on their machine in the week their work order is due (overdue ones count this week).

    load % = remaining hours / (hours per week - maintenance hours that week). A work order is at risk when
    one of its operations sits on a machine loaded above 100 % in that week.
    """
    start = _monday(today)
    wk = lambda d: max(0, min((_monday(d) - start).days // 7, weeks)) if d else 0   # weeks == outside the window
    hours = {m["id"]: [0.0] * weeks for m in machines}
    maint = {m["id"]: [0.0] * weeks for m in machines}
    for o in ops:
        i = wk(o.get("date_echeance"))
        if o["machine_id"] in hours and i < weeks:
            hours[o["machine_id"]][i] += _f(o.get("remaining"))
    for m in maintenance:
        i = wk(m.get("date_planifiee"))
        if m["machine_id"] in maint and i < weeks and m.get("date_planifiee") and m["date_planifiee"] >= start:
            maint[m["machine_id"]][i] += _f(m.get("heures"))

    def load(mid, i):
        cap = max(hours_per_week - maint[mid][i], 0.0)
        return round(100 * hours[mid][i] / cap, 1) if cap > 0 else (999.0 if hours[mid][i] > 0 else 0.0)

    grid = [{"id": m["id"], "nom": m["nom"], "atelier": m.get("atelier") or "",
             "load": [load(m["id"], i) for i in range(weeks)], "hours": [round(h, 1) for h in hours[m["id"]]]} for m in machines]
    names = {m["id"]: m["nom"] for m in machines}
    risk: dict[str, dict] = {}
    for o in ops:
        mid = o["machine_id"]
        if mid not in hours or _f(o.get("remaining")) <= 0:
            continue
        i = wk(o.get("date_echeance"))
        if i >= weeks:
            continue
        pct = load(mid, i)
        if pct > OVERLOAD_PCT:
            cur = risk.get(o["numero"])
            if cur is None or pct > cur["load"]:
                risk[o["numero"]] = {"numero": o["numero"], "produit": o.get("produit") or "", "client": o.get("client") or "",
                                     "date_echeance": str(o.get("date_echeance")), "value": round(_f(o.get("value")), 3),
                                     "machine": names[mid], "load": pct}
    at_risk = sorted(risk.values(), key=lambda r: r["value"], reverse=True)[:10]
    return {"week_start": start.isoformat(), "weeks": weeks, "hours_per_week": hours_per_week, "machines": grid,
            "at_risk": at_risk, "overloaded_cells": sum(1 for g in grid for p in g["load"] if p > OVERLOAD_PCT)}
