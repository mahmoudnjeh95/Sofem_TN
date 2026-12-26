"""
SOFEM — Demandes de prix (price requests / RFQ) to several suppliers

    Demande de prix DP-YYYY-NNN  (materials + quantities, suppliers asked)
        → each supplier's offer (unit price, lead time per line)
        → comparison: cheapest valid offer per line proposed
        → "Passer les commandes": one BC (DRAFT, with the agreed prices) per chosen supplier

The agreed price goes on the BC line and is proposed on the reception (BR).
Steel prices move a lot, so the offer history per material is kept.
"""
import io
import logging
from datetime import date, datetime
from decimal import Decimal
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.pdfgen import canvas as rl_canvas

from auth import get_current_user, get_pdf_user, require_pdf_roles, require_roles_decorator
from database import get_db, log_activity, q, serialize, temp_numero
from routes.achats.suivi import ANNULES
from routes.creances_ext import next_numero
from routes.ventes_stock import D, EPS, r3, tx, _rows, _user_nom
from safe import swallow_audit

logger = logging.getLogger("sofem-demandes-prix")
router = APIRouter(prefix="/api/achats/demandes-prix", tags=["demandes-prix"])
# RFQ page (nav.ts): warehouse manager runs purchasing.
ROLES = ["ADMIN", "MANAGER", "WAREHOUSE_MANAGER"]


class DPLigne(BaseModel):
    materiau_id: Optional[int] = None
    description: Optional[str] = None
    quantite: float
    unite: Optional[str] = None
    da_id: Optional[int] = None               # the purchase request this line answers


class DPCreate(BaseModel):
    objet: Optional[str] = None
    date_limite: Optional[date] = None
    notes: Optional[str] = None
    fournisseur_ids: List[int]
    lignes: List[DPLigne]


class OffreLigne(BaseModel):
    ligne_id: int
    prix_unitaire: Optional[float] = None     # empty = no offer on this line
    delai_jours: Optional[int] = None
    notes: Optional[str] = None


class OffreIn(BaseModel):
    fournisseur_id: int
    offres: List[OffreLigne]
    notes: Optional[str] = None


class Choix(BaseModel):
    ligne_id: int
    fournisseur_id: int


class Commander(BaseModel):
    choix: Optional[List[Choix]] = None       # default: cheapest offer per line
    date_livraison_prevue: Optional[date] = None


def _audit(db, user, request, action, did, numero, summary):
    try:
        log_activity(db, action=action, entity_type="DEMANDE_PRIX", entity_id=did, entity_numero=numero,
                     user_id=user.get("id"), user_nom=_user_nom(user), user_role=user.get("role"),
                     ip_address=request.client.host if request and request.client else None, changes_summary=summary)
    except Exception:
        swallow_audit()


def _check_da_ouverte(cur, da_id):
    """The purchase request, locked. Refused when it is no longer to be ordered: the need would be bought twice."""
    cur.execute("SELECT id, numero, statut FROM demandes_achat WHERE id=%s FOR UPDATE", (da_id,))
    da = cur.fetchone()
    if not da:
        raise HTTPException(404, "Demande d'achat introuvable")
    cur.execute(f"""SELECT 1 FROM bons_commande bc WHERE COALESCE(bc.statut,'') NOT IN {ANNULES}
                    AND (bc.da_id=%s OR bc.id IN (SELECT bc_id FROM bc_lignes WHERE da_id=%s)) LIMIT 1""", (da_id, da_id))
    if cur.fetchone() or da["statut"] not in ("DRAFT", "PENDING", "EN_ATTENTE", "APPROVED", None):
        raise HTTPException(409, f"La demande d'achat {da['numero']} est déjà commandée ou clôturée")
    return da


@router.post("", status_code=201, dependencies=[Depends(require_roles_decorator(ROLES))])
def create_dp(data: DPCreate, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    fids = sorted({int(f) for f in data.fournisseur_ids or []})
    if not fids:
        raise HTTPException(400, "Choisissez au moins un fournisseur")
    with tx(db) as cur:
        cur.execute("SELECT id FROM fournisseurs WHERE id = ANY(%s)", (fids,))
        if len(cur.fetchall()) != len(fids):
            raise HTTPException(404, "Fournisseur introuvable")
        lignes = []
        for i, l in enumerate(data.lignes, 1):
            if D(l.quantite) <= 0:
                continue
            desc, unite = (l.description or "").strip(), l.unite
            if l.materiau_id:
                cur.execute("SELECT nom, unite FROM materiaux WHERE id=%s", (l.materiau_id,))
                m = cur.fetchone()
                if not m:
                    raise HTTPException(404, f"Ligne {i}: matériau introuvable")
                desc, unite = desc or m["nom"], unite or m["unite"]
            if not desc:
                raise HTTPException(400, f"Ligne {i}: désignation obligatoire")
            if l.da_id:
                _check_da_ouverte(cur, l.da_id)
            lignes.append((l.materiau_id, desc[:500], D(l.quantite), unite, l.da_id))
        if not lignes:
            raise HTTPException(400, "Au moins une ligne avec une quantité")
        numero = next_numero(cur, "demandes_prix", "DP")
        cur.execute("""INSERT INTO demandes_prix (numero, objet, date_limite, notes, created_by)
                       VALUES (%s,%s,%s,%s,%s) RETURNING id""",
                    (numero, data.objet, data.date_limite, data.notes, user.get("id")))
        did = cur.fetchone()["id"]
        for m, d, qte, u, da in lignes:
            cur.execute("""INSERT INTO demande_prix_lignes (dp_id, materiau_id, description, quantite, unite, da_id)
                           VALUES (%s,%s,%s,%s,%s,%s)""", (did, m, d, qte, u, da))
        for f in fids:
            cur.execute("INSERT INTO demande_prix_fournisseurs (dp_id, fournisseur_id) VALUES (%s,%s)", (did, f))
    _audit(db, user, request, "CREATE", did, numero, f"Demande de prix {numero}: {len(lignes)} ligne(s), {len(fids)} fournisseur(s)")
    return dp_detail(db, did)


def dp_detail(db, did):
    d = q(db, "SELECT * FROM demandes_prix WHERE id=%s", (did,), fetch_one=True)
    if not d:
        raise HTTPException(404, "Demande de prix introuvable")
    d = serialize(d)
    d["lignes"] = serialize(_rows(q(db, """SELECT l.*, m.code AS materiau_code,
                                                  (SELECT MIN(COALESCE(NULLIF(brl.prix_unitaire,0), brl.prix_unitaire_snapshot))
                                                   FROM br_lignes brl LEFT JOIN bc_lignes bcl ON bcl.id = brl.bc_ligne_id
                                                   WHERE COALESCE(brl.materiau_id, bcl.materiau_id) = l.materiau_id
                                                     AND brl.quantite_recue > 0) AS dernier_prix_min
                                           FROM demande_prix_lignes l LEFT JOIN materiaux m ON m.id = l.materiau_id
                                           WHERE l.dp_id=%s ORDER BY l.id""", (did,))))
    d["fournisseurs"] = serialize(_rows(q(db, """SELECT x.*, f.nom, f.email, f.telephone FROM demande_prix_fournisseurs x
                                                 JOIN fournisseurs f ON f.id = x.fournisseur_id
                                                 WHERE x.dp_id=%s ORDER BY f.nom""", (did,))))
    offres = serialize(_rows(q(db, "SELECT * FROM offres_prix WHERE dp_id=%s", (did,))))
    # Comparison: per line, each supplier's offer, the cheapest marked
    for l in d["lignes"]:
        lo = [o for o in offres if o["ligne_id"] == l["id"]]
        l["offres"] = {str(o["fournisseur_id"]): o for o in lo}
        best = min(lo, key=lambda o: (float(o["prix_unitaire"]), o.get("delai_jours") or 9999)) if lo else None
        l["meilleur_fournisseur_id"] = best["fournisseur_id"] if best else None
        l["meilleur_prix"] = float(best["prix_unitaire"]) if best else None
    totals = {}
    for f in d["fournisseurs"]:
        fid = str(f["fournisseur_id"])
        lines = [l for l in d["lignes"] if fid in l["offres"]]
        f["nb_lignes_offertes"] = len(lines)
        f["total_offre"] = round(sum(float(l["offres"][fid]["prix_unitaire"]) * float(l["quantite"]) for l in lines), 3)
        f["complet"] = len(lines) == len(d["lignes"])
    d["total_meilleur"] = round(sum((l["meilleur_prix"] or 0) * float(l["quantite"]) for l in d["lignes"]), 3)
    d["bcs"] = serialize(_rows(q(db, """SELECT id, numero, fournisseur, statut, montant_total FROM bons_commande
                                        WHERE demande_prix_id=%s ORDER BY id""", (did,))))
    return d


@router.get("", dependencies=[Depends(require_roles_decorator(ROLES))])
def list_dp(db=Depends(get_db)):
    return serialize(_rows(q(db, """
        SELECT d.*, (SELECT COUNT(*) FROM demande_prix_lignes WHERE dp_id=d.id) AS nb_lignes,
               (SELECT COUNT(*) FROM demande_prix_fournisseurs WHERE dp_id=d.id) AS nb_fournisseurs,
               (SELECT COUNT(DISTINCT fournisseur_id) FROM offres_prix WHERE dp_id=d.id) AS nb_reponses,
               (SELECT string_agg(f.nom, ', ' ORDER BY f.nom) FROM demande_prix_fournisseurs x
                JOIN fournisseurs f ON f.id = x.fournisseur_id WHERE x.dp_id=d.id) AS fournisseurs
        FROM demandes_prix d ORDER BY d.id DESC""")))


@router.get("/{did}", dependencies=[Depends(require_roles_decorator(ROLES))])
def get_dp(did: int, db=Depends(get_db)):
    return dp_detail(db, did)


@router.put("/{did}/offres", dependencies=[Depends(require_roles_decorator(ROLES))])
def save_offre(did: int, data: OffreIn, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    """Type (or correct) one supplier's answer. A supplier may quote only some lines."""
    with tx(db) as cur:
        cur.execute("SELECT * FROM demandes_prix WHERE id=%s FOR UPDATE", (did,))
        d = cur.fetchone()
        if not d:
            raise HTTPException(404, "Demande de prix introuvable")
        if d["statut"] != "OUVERTE":
            raise HTTPException(409, "Demande déjà commandée ou annulée")
        cur.execute("SELECT 1 FROM demande_prix_fournisseurs WHERE dp_id=%s AND fournisseur_id=%s", (did, data.fournisseur_id))
        if not cur.fetchone():
            cur.execute("INSERT INTO demande_prix_fournisseurs (dp_id, fournisseur_id) VALUES (%s,%s)", (did, data.fournisseur_id))
        cur.execute("SELECT id FROM demande_prix_lignes WHERE dp_id=%s", (did,))
        ids = {r["id"] for r in cur.fetchall()}
        for o in data.offres:
            if o.ligne_id not in ids:
                raise HTTPException(400, f"Ligne {o.ligne_id} n'appartient pas à la demande")
            if o.prix_unitaire is None or o.prix_unitaire == "":
                cur.execute("DELETE FROM offres_prix WHERE ligne_id=%s AND fournisseur_id=%s", (o.ligne_id, data.fournisseur_id))
                continue
            if D(o.prix_unitaire) < 0:
                raise HTTPException(400, "Prix négatif")
            cur.execute("""INSERT INTO offres_prix (dp_id, ligne_id, fournisseur_id, prix_unitaire, delai_jours, notes)
                           VALUES (%s,%s,%s,%s,%s,%s)
                           ON CONFLICT (ligne_id, fournisseur_id) DO UPDATE
                           SET prix_unitaire=EXCLUDED.prix_unitaire, delai_jours=EXCLUDED.delai_jours, notes=EXCLUDED.notes""",
                        (did, o.ligne_id, data.fournisseur_id, r3(D(o.prix_unitaire)), o.delai_jours, o.notes))
        cur.execute("UPDATE demande_prix_fournisseurs SET date_reponse=CURRENT_DATE, notes=COALESCE(%s, notes) "
                    "WHERE dp_id=%s AND fournisseur_id=%s", (data.notes, did, data.fournisseur_id))
    _audit(db, user, request, "OFFRE", did, d["numero"], f"Offre du fournisseur {data.fournisseur_id} saisie")
    return dp_detail(db, did)


@router.post("/{did}/commander", status_code=201, dependencies=[Depends(require_roles_decorator(
        ["ADMIN", "MANAGER", "WAREHOUSE_MANAGER"]))])
def commander(did: int, data: Commander, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    """One draft BC per chosen supplier, with the offered prices."""
    d = dp_detail(db, did)
    if d["statut"] != "OUVERTE":
        raise HTTPException(409, "Demande déjà commandée ou annulée")
    choix = {c.ligne_id: c.fournisseur_id for c in (data.choix or [])}
    plan = {}   # fournisseur_id → [(ligne, offre)]
    for l in d["lignes"]:
        fid = choix.get(l["id"], l["meilleur_fournisseur_id"])
        if fid is None:
            continue   # nobody quoted this line: left out
        o = l["offres"].get(str(fid))
        if not o:
            raise HTTPException(400, f"« {l['description']} »: pas d'offre de ce fournisseur")
        plan.setdefault(int(fid), []).append((l, o))
    if not plan:
        raise HTTPException(400, "Aucune offre à commander")
    from routes.achats.da import _check_seuil
    created = []
    with tx(db) as cur:
        # Checked under a lock: a double click must not order twice
        cur.execute("SELECT statut FROM demandes_prix WHERE id=%s FOR UPDATE", (did,))
        if cur.fetchone()["statut"] != "OUVERTE":
            raise HTTPException(409, "Demande déjà commandée ou annulée")
        commandees = sorted({l["da_id"] for items in plan.values() for l, _ in items if l.get("da_id")})
        for da_id in commandees:
            _check_da_ouverte(cur, da_id)
            # Ordering approves the request: same amount limit, at the price quoted
            _check_seuil(db, user, da_id, montant_commande=sum(float(D(o["prix_unitaire"]) * D(l["quantite"]))
                                                               for items in plan.values() for l, o in items if l.get("da_id") == da_id))
        for fid, items in plan.items():
            cur.execute("SELECT nom FROM fournisseurs WHERE id=%s", (fid,))
            nom = cur.fetchone()["nom"]
            total = sum((D(o["prix_unitaire"]) * D(l["quantite"]) for l, o in items), Decimal(0))
            numero = temp_numero("BC", db)
            cur.execute("""INSERT INTO bons_commande (numero, fournisseur_id, fournisseur, date_livraison_prevue, montant_total,
                               statut, notes, demande_prix_id)
                           VALUES (%s,%s,%s,%s,%s,'DRAFT',%s,%s) RETURNING id""",
                        (numero, fid, nom, data.date_livraison_prevue, r3(total), f"Demande de prix {d['numero']}", did))
            bc_id = cur.fetchone()["id"]
            for l, o in items:
                cur.execute("""INSERT INTO bc_lignes (bc_id, materiau_id, description, quantite, unite, prix_unitaire, montant, da_id)
                               VALUES (%s,%s,%s,%s,%s,%s,%s,%s)""",
                            (bc_id, l["materiau_id"], l["description"], l["quantite"], l["unite"], o["prix_unitaire"],
                             r3(D(o["prix_unitaire"]) * D(l["quantite"])), l.get("da_id")))
            created.append({"id": bc_id, "numero": numero, "fournisseur": nom, "montant": float(r3(total))})
        if commandees:
            cur.execute("UPDATE demandes_achat SET statut='ORDERED' WHERE id = ANY(%s)", (commandees,))
        cur.execute("UPDATE demandes_prix SET statut='COMMANDEE' WHERE id=%s", (did,))
    _audit(db, user, request, "COMMANDE", did, d["numero"], "BC: " + ", ".join(f"{c['numero']} ({c['fournisseur']})" for c in created))
    return {"ok": True, "bcs": created, "non_commandees": [l["description"] for l in d["lignes"]
                                                           if l["id"] not in {x[0]["id"] for v in plan.values() for x in v}]}


@router.post("/{did}/annuler", dependencies=[Depends(require_roles_decorator(ROLES))])
def annuler_dp(did: int, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    d = q(db, "SELECT numero, statut FROM demandes_prix WHERE id=%s", (did,), fetch_one=True)
    if not d or d["statut"] != "OUVERTE":
        raise HTTPException(409, "Seule une demande ouverte peut être annulée")
    with tx(db) as cur:
        cur.execute("UPDATE demandes_prix SET statut='ANNULEE' WHERE id=%s", (did,))
    _audit(db, user, request, "ANNULE", did, d["numero"], "Demande de prix annulée")
    return {"ok": True}


@router.get("/{did}/pdf")
def dp_pdf(did: int, fournisseur_id: Optional[int] = None, user=Depends(require_pdf_roles(ROLES)), db=Depends(get_db)):
    """The request to send to a supplier: materials and quantities, no prices."""
    from routes.devis import _load_cfg, _pdf_colors, _draw_client_block, _draw_notes, _draw_signature
    from routes.facture import draw_header, draw_footer
    d = dp_detail(db, did)
    f = next((x for x in d["fournisseurs"] if x["fournisseur_id"] == fournisseur_id), None) if fournisseur_id else None
    cfg, s = _load_cfg(db)
    co = _pdf_colors(cfg)
    W, H = A4
    buf = io.BytesIO()
    now = datetime.now().strftime("%d/%m/%Y")
    c = rl_canvas.Canvas(buf, pagesize=A4)
    draw_header(c, W, H, colors, "DEMANDE DE PRIX", d["numero"], now, cfg=cfg)
    y = H - 63 * mm
    _draw_client_block(c, W, y, {"nom": (f or {}).get("nom") or "Fournisseur", "telephone": (f or {}).get("telephone")}, co)
    y_cur = y - 8 * mm
    c.setFillColor(co["DARK"]); c.setFont("Helvetica", 8.5)
    if d.get("objet"):
        c.drawString(15 * mm, y_cur, f"Objet: {d['objet']}"[:110]); y_cur -= 5 * mm
    c.drawString(15 * mm, y_cur, "Merci de nous communiquer vos meilleurs prix unitaires HT et délais pour les articles suivants"
                 + (f", avant le {str(d['date_limite'])[:10]}." if d.get("date_limite") else "."))
    y_cur -= 10 * mm
    cols = [15 * mm, 110 * mm, 130 * mm, 150 * mm, 172 * mm]
    hdrs = ["DÉSIGNATION", "QTÉ", "UNITÉ", "P.U. HT", "DÉLAI"]
    c.setFillColor(co["HEAD"]); c.rect(15 * mm, y_cur - 6 * mm, W - 30 * mm, 8 * mm, fill=1, stroke=0)
    c.setFillColor(co["WHITE"]); c.setFont("Helvetica-Bold", 7)
    for i, h in enumerate(hdrs):
        c.drawString(cols[i] + 1.5 * mm, y_cur - 3 * mm, h)
    y_cur -= 6 * mm
    for l in d["lignes"]:
        y_cur -= 9 * mm
        c.setFillColor(co["DARK"]); c.setFont("Helvetica", 8.5)
        c.drawString(cols[0] + 1.5 * mm, y_cur + 3 * mm, str(l["description"])[:60])
        c.drawString(cols[1] + 1.5 * mm, y_cur + 3 * mm, f"{float(l['quantite']):g}")
        c.drawString(cols[2] + 1.5 * mm, y_cur + 3 * mm, str(l.get("unite") or ""))
        c.setStrokeColor(co["BORDER"]); c.setLineWidth(0.3); c.line(15 * mm, y_cur, W - 15 * mm, y_cur)
        c.line(cols[3], y_cur + 1.5 * mm, cols[4] - 3 * mm, y_cur + 1.5 * mm)
        c.line(cols[4] + 1 * mm, y_cur + 1.5 * mm, W - 17 * mm, y_cur + 1.5 * mm)
    y_cur = _draw_notes(c, y_cur - 4 * mm, d.get("notes"), co)
    _draw_signature(c, W, y_cur, co)
    draw_footer(c, W, colors, d["numero"], now, s["nom"], s["tag"], s["addr"], s["ville"], s["web"], s["mf"], s["pied"], cfg=cfg)
    c.save()
    buf.seek(0)
    return StreamingResponse(buf, media_type="application/pdf", headers={"Content-Disposition": f'inline; filename="{d["numero"]}.pdf"'})
