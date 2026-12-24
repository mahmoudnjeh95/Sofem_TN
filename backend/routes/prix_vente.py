"""One agreed selling price, the same on every document of a sale.

A price can be changed from the order, the work order, the delivery note or the draft invoice. Whichever is used,
``changer_prix`` finds the other documents carrying the same line and changes them together, with their totals:

    order line ── work order(s) ── line of the draft invoice
        └──────── delivery note line(s) ── line of the draft invoice

A manager may also change an ISSUED invoice (a deal agreed after billing): it keeps its number and date, the version it
replaces is kept (facture_versions) and the PDF says that it replaces it. ``_verifier_emise`` lists when that is refused.
When part of an order line is on another issued invoice, only the document asked for changes: the order line keeps the
price that part was sold at.
The caller runs it in a transaction (@atomic).
"""
from collections import OrderedDict
from decimal import Decimal

from fastapi import HTTPException

from database import exe, log_activity, q
from fiscal import D, client_regime, r3, totaux_document
from routes.of.costs import marge_pct
from services.document_pdf import _rates
from services.settings_store import get_all_settings

ORIGINES = {"commande", "of", "bl", "facture"}
LIVRE = ("LIVRE", "LIVRE_PARTIEL")


def _un(db, sql, params):
    return q(db, sql, params, fetch_one=True)


def _prix(valeur) -> Decimal:
    p = r3(valeur)
    if not p.is_finite() or p <= 0:
        raise HTTPException(400, "Le prix doit être supérieur à zéro")
    if p >= 10_000_000:                      # the narrowest price column (work orders)
        raise HTTPException(400, "Prix trop élevé")
    return p


# ── Which documents carry the same line ──────────────────────────────────────

def _ofs_de_ligne(db, ligne):
    """Work orders of an order line. They are linked by order and product only: when the order has the product on several
    lines, they are matched in order of creation, or by price when the numbers differ (an order was cancelled)."""
    if not ligne.get("produit_id"):
        return []
    ofs = q(db, """SELECT * FROM ordres_fabrication WHERE commande_id=%s AND produit_id=%s AND statut<>'CANCELLED'
                   ORDER BY id FOR UPDATE""", (ligne["commande_id"], ligne["produit_id"])) or []
    freres = q(db, "SELECT id, prix_unitaire_ht FROM commande_client_lignes WHERE commande_id=%s AND produit_id=%s ORDER BY id",
               (ligne["commande_id"], ligne["produit_id"])) or []
    if len(freres) <= 1:
        return ofs
    if len(freres) == len(ofs):
        return [o for o, f in zip(ofs, freres) if f["id"] == ligne["id"]]
    if sum(D(f["prix_unitaire_ht"]) == D(ligne["prix_unitaire_ht"]) for f in freres) > 1:
        if ofs:
            raise HTTPException(409, "Ce produit est sur plusieurs lignes de la commande au même prix : "
                                     "changez le prix sur chaque ordre de fabrication")
        return []
    return [o for o in ofs if D(o["produit_prix_snapshot"]) == D(ligne["prix_unitaire_ht"])]


def _ligne_de_of(db, of):
    if not of.get("commande_id") or not of.get("produit_id"):
        return None
    lignes = q(db, "SELECT * FROM commande_client_lignes WHERE commande_id=%s AND produit_id=%s ORDER BY id",
               (of["commande_id"], of["produit_id"])) or []
    if len(lignes) == 1:
        return lignes[0]
    for l in lignes:
        try:
            if any(o["id"] == of["id"] for o in _ofs_de_ligne(db, l)):
                return l
        except HTTPException:
            return None                      # cannot tell which line: this work order alone
    return None


def _bls(db, where, params):
    return q(db, f"""SELECT bll.*, bl.numero AS bl_numero, bl.statut AS bl_statut FROM bl_lignes bll
                     JOIN bons_livraison bl ON bl.id = bll.bl_id
                     WHERE {where} AND bl.statut <> 'ANNULE' ORDER BY bll.id FOR UPDATE OF bl""", params) or []


def _factures(db, ligne_ids, of_ids, bl_ids):
    """Lines of the invoices in force carrying these documents (an invoice of one work order holds it in its header)."""
    return q(db, """SELECT fl.*, f.numero AS facture_numero, f.statut AS facture_statut FROM facture_lignes fl
                    JOIN factures f ON f.id = fl.facture_id
                    WHERE f.statut <> 'ANNULEE' AND fl.acompte_facture_id IS NULL
                      AND (fl.commande_ligne_id = ANY(%s) OR fl.of_id = ANY(%s) OR fl.bl_ligne_id = ANY(%s) OR f.of_id = ANY(%s))
                    ORDER BY fl.id FOR UPDATE OF f""", (ligne_ids, of_ids, bl_ids, of_ids)) or []


def _emises(factures):
    return sorted({f["facture_numero"] for f in factures if f["facture_statut"] != "BROUILLON"})


def _refus_emise(numeros):
    raise HTTPException(409, detail={
        "code": "FACTURE_EMISE", "factures": numeros,
        "error": f"Déjà facturé sur {', '.join(numeros)}. Seul un Manager ou un Admin peut modifier une facture émise ; "
                 "sinon, faites un avoir"})


def _lies(db, ligne):
    ofs = _ofs_de_ligne(db, ligne)
    bls = _bls(db, "bll.commande_ligne_id=%s", (ligne["id"],))
    return ofs, bls, _factures(db, [ligne["id"]], [o["id"] for o in ofs], [b["id"] for b in bls])


def documents_du_prix(db, origine: str, ligne_id: int, emises: bool = False) -> dict:
    """{ligne, ofs, bls, factures, seul}: what changes with this price. ``seul``: the invoices that keep the rest of the sale
    out of it. ``emises``: issued invoices may change too. Raises when this line itself cannot. Rows are locked, the order first."""
    if origine not in ORIGINES:
        raise ValueError(origine)
    ligne, of, bl, fac = None, None, None, None
    if origine == "facture":
        fac = _un(db, """SELECT fl.*, f.numero AS facture_numero, f.statut AS facture_statut, f.source, f.of_id AS f_of_id
                         FROM facture_lignes fl JOIN factures f ON f.id = fl.facture_id WHERE fl.id=%s""", (ligne_id,))
        if not fac:
            raise HTTPException(404, "Ligne de facture introuvable")
        if fac["facture_statut"] == "ANNULEE":
            raise HTTPException(409, "Facture annulée")
        if fac["facture_statut"] != "BROUILLON" and not emises:
            _refus_emise([fac["facture_numero"]])
        if fac["source"] == "ACOMPTE" or fac["acompte_facture_id"]:
            raise HTTPException(409, "Le montant d'un acompte n'est pas un prix de vente")
        of_id = fac["of_id"] or fac["f_of_id"]
        if fac["bl_ligne_id"]:
            origine, ligne_id = "bl", fac["bl_ligne_id"]
        elif of_id:
            origine, ligne_id = "of", of_id
        elif fac["commande_ligne_id"]:
            origine, ligne_id = "commande", fac["commande_ligne_id"]
        else:
            return {"ligne": None, "ofs": [], "bls": [], "factures": [fac], "seul": []}
    if origine == "of":
        of = _un(db, "SELECT * FROM ordres_fabrication WHERE id=%s", (ligne_id,))
        if not of:
            raise HTTPException(404, "OF non trouvé")
        if of["statut"] == "CANCELLED":
            raise HTTPException(409, "Ordre de fabrication annulé")
        ligne = _ligne_de_of(db, of)
    elif origine == "bl":
        bl = _un(db, """SELECT bll.*, bl.numero AS bl_numero, bl.statut AS bl_statut FROM bl_lignes bll
                        JOIN bons_livraison bl ON bl.id = bll.bl_id WHERE bll.id=%s""", (ligne_id,))
        if not bl:
            raise HTTPException(404, "Ligne de BL introuvable")
        if bl["bl_statut"] == "ANNULE":
            raise HTTPException(409, "Bon de livraison annulé")
        if bl["commande_ligne_id"]:
            ligne = _un(db, "SELECT * FROM commande_client_lignes WHERE id=%s", (bl["commande_ligne_id"],))
    else:
        ligne = _un(db, "SELECT * FROM commande_client_lignes WHERE id=%s", (ligne_id,))
        if not ligne:
            raise HTTPException(404, "Ligne de commande introuvable")

    # What this document alone carries, then the whole sale behind its order line
    ofs = (q(db, "SELECT * FROM ordres_fabrication WHERE id=%s", (of["id"],)) or []) if of else []
    propres = _factures(db, [], [of["id"]] if of else [], [bl["id"]] if bl else [])
    seul = []
    if ligne:
        cc = _un(db, "SELECT statut FROM commandes_client WHERE id=%s FOR UPDATE", (ligne["commande_id"],))
        if (cc["statut"] or "").upper() == "ANNULEE":
            raise HTTPException(409, "Commande annulée")
        l_ofs, l_bls, l_factures = _lies(db, ligne)
        seul = [] if origine == "commande" else sorted(set(_emises(l_factures)) - set(_emises(propres)))
        if not seul:
            if _emises(l_factures) and not emises:
                _refus_emise(_emises(l_factures))
            return {"ligne": ligne, "ofs": l_ofs, "bls": l_bls, "factures": l_factures, "seul": []}
    # On its own: no order line behind it, or another part of the order is already invoiced
    if _emises(propres) and not emises:
        _refus_emise(_emises(propres))
    return {"ligne": None, "ofs": ofs, "bls": _bls(db, "bll.id=%s", (bl["id"],)) if bl else [], "factures": propres, "seul": seul}


# ── An issued invoice ────────────────────────────────────────────────────────

def _verifier_emise(db, f: dict, motif: str):
    """Refuse the change of an issued invoice that something outside this application, or a later document, relies on."""
    from routes.efacture import TTN_IN_PROGRESS
    from routes.tresorerie_comptes import check_periode
    n = f["numero"]
    if len(motif) < 5:
        raise HTTPException(400, "Motif obligatoire pour modifier une facture émise (5 caractères minimum)")
    if f["efacture_soumise"] or f["efacture_ttn_statut"] in TTN_IN_PROGRESS:
        raise HTTPException(409, f"{n} est déjà déposée à la plateforme fiscale (TTN) : seul un avoir peut la corriger")
    check_periode(db, f["date_facture"], f"La facture {n}")
    if _un(db, "SELECT 1 AS x FROM declarations_mensuelles WHERE periode=%s", (str(f["date_facture"])[:7],)):
        raise HTTPException(409, f"{n} : la déclaration de TVA de son mois est déjà déposée. Faites un avoir, daté d'aujourd'hui")
    if _un(db, "SELECT 1 AS x FROM avoirs WHERE facture_id=%s AND statut='VALIDE'", (f["id"],)):
        raise HTTPException(409, f"{n} a déjà un avoir, calculé sur l'ancien prix : annulez-le d'abord")
    if _un(db, """SELECT 1 AS x FROM echeancier_factures ef JOIN echeanciers e ON e.id = ef.echeancier_id
                  WHERE ef.facture_id=%s AND e.statut <> 'ANNULE'""", (f["id"],)):
        raise HTTPException(409, f"{n} est dans un échéancier de paiement : annulez-le d'abord")
    if _un(db, """SELECT 1 AS x FROM retenues_clients WHERE facture_id=%s AND statut<>'ANNULE'
                  AND COALESCE(numero_certificat, '') <> ''""", (f["id"],)):
        raise HTTPException(409, f"{n} : le client a déjà remis son certificat de retenue sur l'ancien montant. Faites un avoir")


def _archiver(db, facture_id: int, motif: str, user: dict):
    """Keep the issued version as it was printed, before it changes."""
    import json
    from routes.factures_bl import facture_detail
    f = facture_detail(db, facture_id)
    f.pop("efacture_ttn_xml", None)
    exe(db, "INSERT INTO facture_versions (facture_id, contenu, motif, par_id, par_nom) VALUES (%s,%s,%s,%s,%s)",
        (facture_id, json.dumps(f, default=str), motif, user.get("id"),
         f"{user.get('prenom', '')} {user.get('nom', '')}".strip() or None))


def _apres_emise(db, facture_id: int, user: dict):
    """The new amounts must cover what is already paid, and stay within what this person may issue."""
    from routes.approvals import _within_authority
    from routes.tresorerie import _recompute_facture_paid
    _recompute_facture_paid(db, facture_id)
    f = _un(db, """SELECT numero, montant_ttc, montant_paye,
                          COALESCE((SELECT SUM(a.montant_affecte) FROM encaissement_affectations a JOIN encaissements e ON e.id = a.encaissement_id
                                    WHERE a.facture_id = f.id AND e.statut = 'EN_ATTENTE' AND e.rapproche IS NOT TRUE), 0) AS attente
                   FROM factures f WHERE id=%s""", (facture_id,))
    regle = D(f["montant_paye"]) + D(f["attente"])
    if regle > D(f["montant_ttc"]) + Decimal("0.001"):
        raise HTTPException(409, f"{f['numero']} : {regle:.3f} TND sont déjà réglés, plus que le nouveau total "
                                 f"({D(f['montant_ttc']):.3f} TND). Faites un avoir pour rendre la différence")
    if not _within_authority(db, user.get("role"), "FACTURE", f["montant_ttc"]):
        raise HTTPException(403, f"{f['numero']} : le nouveau total dépasse votre plafond, demandez à un administrateur")
    # A file made for the tax platform but never sent describes the old amounts
    exe(db, """UPDATE factures SET efacture_genere_at=NULL, efacture_ttn_statut=NULL, efacture_ttn_message=NULL WHERE id=%s""", (facture_id,))


# ── Totals of each document ──────────────────────────────────────────────────

def _totaux_document(db, cfg, table, lignes_table, parent, doc_id, jour):
    """Totals of a quote or an order from its saved lines, at the VAT and FODEC each line already has."""
    from services.sales_docs import _doc_totals
    doc = _un(db, f"SELECT client_id, {jour} AS jour FROM {table} WHERE id=%s", (doc_id,))
    lignes = [dict(l) for l in q(db, f"SELECT * FROM {lignes_table} WHERE {parent}=%s ORDER BY id", (doc_id,))]
    if any(l["taux_tva"] is None or l["soumis_fodec"] is None for l in lignes):
        t = _doc_totals(db, cfg, doc["client_id"], lignes, doc["jour"])       # saved before lines kept their rates
    else:
        regime = client_regime(db, doc["client_id"], doc["jour"], strict=False) if doc["client_id"] else {}
        t = totaux_document(lignes, *_rates(cfg), regime)
    for l in lignes:
        exe(db, f"UPDATE {lignes_table} SET taux_tva=%s, soumis_fodec=%s, montant_fodec=%s, montant_tva=%s WHERE id=%s",
            (l["taux_tva"], l["soumis_fodec"], l["montant_fodec"], l["montant_tva"], l["id"]))
    exe(db, f"""UPDATE {table} SET montant_ht=%s, montant_fodec=%s, taux_tva=%s, montant_tva=%s, timbre=%s, montant_ttc=%s,
                       updated_at=CURRENT_TIMESTAMP WHERE id=%s""",
        (t["montant_ht"], t["montant_fodec"], t["taux_tva"], t["montant_tva"], t["timbre"], t["montant_ttc"], doc_id))


def _totaux_facture(db, cfg, facture_id, user):
    """A draft invoice from its saved lines (its stamp and its down payments stay), then the withholding expected on it."""
    from routes.creances_ext import auto_retenue
    from routes.factures_bl import _balance_vat
    from routes.ventes_stock import company_rates, line_amounts
    _, fodec_rate, _ = company_rates(cfg)
    lignes = [dict(l) for l in q(db, "SELECT * FROM facture_lignes WHERE facture_id=%s ORDER BY id", (facture_id,))]
    tot = {k: Decimal(0) for k in ("montant_ht", "montant_fodec", "montant_tva")}
    recap = OrderedDict()
    for l in lignes:
        a = line_amounts(l["quantite"], l["prix_unitaire_ht"], l["remise_pct"] or 0, l["taux_tva"], l["soumis_fodec"], fodec_rate)
        l.update(a)
        for k in tot:
            tot[k] += a[k]
        r = recap.setdefault(D(l["taux_tva"]).normalize(), {"taux_tva": D(l["taux_tva"]), "base": Decimal(0), "montant_tva": Decimal(0)})
        r["base"] += a["montant_ht"] + a["montant_fodec"]
        r["montant_tva"] += a["montant_tva"]
    if any(l["acompte_facture_id"] for l in lignes) and sum(tot.values()) <= 0:
        raise HTTPException(400, "À ce prix, les acomptes déduits dépassent le montant de la facture")
    _balance_vat(lignes, tot, recap)
    for l in lignes:
        exe(db, "UPDATE facture_lignes SET montant_ht=%s, montant_fodec=%s, montant_tva=%s, montant_ttc=%s WHERE id=%s",
            (l["montant_ht"], l["montant_fodec"], l["montant_tva"], l["montant_ttc"], l["id"]))
    exe(db, """UPDATE factures SET montant_ht=%s, montant_fodec=%s, montant_tva=%s, montant_ttc=%s + COALESCE(timbre, 0),
                      updated_at=CURRENT_TIMESTAMP WHERE id=%s""",
        (tot["montant_ht"], tot["montant_fodec"], tot["montant_tva"], sum(tot.values()), facture_id))
    retenues = q(db, "SELECT id, statut, numero_certificat FROM retenues_clients WHERE facture_id=%s", (facture_id,)) or []
    actives = [r for r in retenues if r["statut"] != "ANNULE"]
    if actives and all(not r["numero_certificat"] for r in actives):
        exe(db, "DELETE FROM retenues_clients WHERE id = ANY(%s)", ([r["id"] for r in actives],))
        retenues = []
    if not retenues:                         # one cancelled by hand, or with its certificate, stays as it is
        auto_retenue(db, facture_id, user)


def _prix_of(db, of, prix):
    exe(db, "UPDATE ordres_fabrication SET produit_prix_snapshot=%s, updated_at=CURRENT_TIMESTAMP WHERE id=%s", (prix, of["id"]))
    s = _un(db, "SELECT quantite_of, cost_total_estime, cost_total_reel FROM of_invoice_snapshot WHERE of_id=%s", (of["id"],))
    if not s:
        return
    vente = r3(D(s["quantite_of"]) * prix)
    marge = vente - D(s["cost_total_estime"])
    exe(db, """UPDATE of_invoice_snapshot SET produit_prix_unitaire=%s, montant_vente_ht=%s, marge_brute_estime=%s,
                      marge_pourcentage=%s WHERE of_id=%s""", (prix, vente, marge, marge_pct(float(marge), float(vente)), of["id"]))
    if s["cost_total_reel"] is not None:
        reelle = vente - D(s["cost_total_reel"])
        exe(db, "UPDATE of_invoice_snapshot SET marge_brute_reel=%s, marge_pourcentage_reel=%s WHERE of_id=%s",
            (reelle, marge_pct(float(reelle), float(vente)), of["id"]))


def _prix_bl(db, cfg, bls, prix):
    from routes.ventes_stock import _recompute_bl_totals, tx
    for b in bls:
        livre = b["bl_statut"] in LIVRE
        qte = D(b["quantite_livree"]) if livre else D(b["quantite"])
        exe(db, "UPDATE bl_lignes SET prix_unitaire_ht=%s, montant_ht=%s WHERE id=%s",
            (prix, r3(qte * prix * (1 - D(b["remise_pct"]) / 100)), b["id"]))
    for bl_id, livre in {b["bl_id"]: b["bl_statut"] in LIVRE for b in bls}.items():
        with tx(db) as cur:
            _recompute_bl_totals(cur, bl_id, cfg, delivered=livre)


# ── The change itself ────────────────────────────────────────────────────────

def changer_prix(db, origine: str, ligne_id: int, prix, user: dict, ip=None, motif: str = "", emises: bool = False) -> dict:
    """Set the unit price of a line and of every document carrying it. ``emises``: issued invoices too (managers, with a
    reason). Returns {prix, documents, non_modifies}."""
    prix = _prix(prix)
    if emises and user.get("role") not in ("ADMIN", "MANAGER"):
        raise HTTPException(403, "Modifier une facture émise est réservé aux responsables (Manager / Admin)")
    d = documents_du_prix(db, origine, ligne_id, emises)
    modifiees = sorted({f["facture_id"] for f in d["factures"] if f["facture_statut"] != "BROUILLON"})
    for fid in modifiees:
        _verifier_emise(db, _un(db, "SELECT * FROM factures WHERE id=%s", (fid,)), motif)
        _archiver(db, fid, motif, user)
    cfg = get_all_settings(db)
    touches = OrderedDict()                  # (type, id) -> (number, old price)

    if d["ligne"]:
        l = d["ligne"]
        num = _un(db, "SELECT numero FROM commandes_client WHERE id=%s", (l["commande_id"],))["numero"]
        touches["COMMANDE_CLIENT", l["commande_id"]] = (num, l["prix_unitaire_ht"])
        exe(db, "UPDATE commande_client_lignes SET prix_unitaire_ht=%s, montant_ht=%s WHERE id=%s",
            (prix, r3(D(l["quantite"]) * prix), l["id"]))
        _totaux_document(db, cfg, "commandes_client", "commande_client_lignes", "commande_id", l["commande_id"], "date_commande")
    for o in d["ofs"]:
        touches["OF", o["id"]] = (o["numero"], o["produit_prix_snapshot"])
        _prix_of(db, o, prix)
    for b in d["bls"]:
        touches["BL", b["bl_id"]] = (b["bl_numero"], b["prix_unitaire_ht"])
    _prix_bl(db, cfg, d["bls"], prix)
    for f in d["factures"]:
        touches["FACTURE", f["facture_id"]] = (f["facture_numero"], f["prix_unitaire_ht"])
        exe(db, "UPDATE facture_lignes SET prix_unitaire_ht=%s WHERE id=%s", (prix, f["id"]))
    for fid in sorted({f["facture_id"] for f in d["factures"]}):
        _totaux_facture(db, cfg, fid, user)
    for fid in modifiees:
        _apres_emise(db, fid, user)

    for (typ, doc_id), (numero, ancien) in touches.items():
        log_activity(db, action="PRICE_UPDATE", entity_type=typ, entity_id=doc_id, entity_numero=numero,
                     user_id=user.get("id"), user_nom=f"{user.get('prenom', '')} {user.get('nom', '')}".strip(),
                     user_role=user.get("role"), ip_address=ip, reason=motif or None,
                     old_value={"prix_unitaire_ht": float(ancien or 0)}, new_value={"prix_unitaire_ht": float(prix)},
                     changes_summary=f"Prix de vente : {float(ancien or 0):.3f} → {float(prix):.3f} TND")
    return {"prix": float(prix), "documents": [{"type": t, "id": i, "numero": n} for (t, i), (n, _) in touches.items()],
            "non_modifies": d["seul"]}


# ── A new catalogue price, carried to the open documents ─────────────────────

def documents_ouverts(db, produit_id: int) -> list:
    """Lines of this product that can still take a new price: draft quotes, orders not invoiced, stock delivery notes made
    without an order. ``au_catalogue``: still at the catalogue price, so nothing special was agreed on it."""
    p = _un(db, "SELECT prix_vente_ht FROM produits WHERE id=%s", (produit_id,))
    if not p:
        raise HTTPException(404, "Produit introuvable")
    rows = q(db, """
        SELECT 'DEVIS' AS type, l.id AS ligne_id, d.id, d.numero, d.statut, COALESCE(c.nom, d.client_nom) AS client,
               l.quantite, l.prix_unitaire_ht, COALESCE(l.variant_price_delta, 0) AS delta
        FROM devis_lignes l JOIN devis d ON d.id = l.devis_id LEFT JOIN clients c ON c.id = d.client_id
        WHERE l.produit_id = %(p)s AND d.statut = 'BROUILLON'
        UNION ALL
        SELECT 'COMMANDE', l.id, cc.id, cc.numero, cc.statut, COALESCE(c.nom, cc.client_nom),
               l.quantite, l.prix_unitaire_ht, COALESCE(l.variant_price_delta, 0)
        FROM commande_client_lignes l JOIN commandes_client cc ON cc.id = l.commande_id LEFT JOIN clients c ON c.id = cc.client_id
        WHERE l.produit_id = %(p)s AND cc.statut NOT IN ('ANNULEE', 'FACTUREE')
          AND NOT EXISTS (SELECT 1 FROM facture_lignes fl JOIN factures f ON f.id = fl.facture_id
                          LEFT JOIN bl_lignes bll ON bll.id = fl.bl_ligne_id
                          LEFT JOIN ordres_fabrication o ON o.id = COALESCE(fl.of_id, f.of_id)
                          WHERE f.statut NOT IN ('BROUILLON', 'ANNULEE') AND fl.acompte_facture_id IS NULL
                            AND (fl.commande_ligne_id = l.id OR bll.commande_ligne_id = l.id
                                 OR (o.commande_id = cc.id AND o.produit_id = l.produit_id)))
        UNION ALL
        SELECT 'BL', l.id, bl.id, bl.numero, bl.statut, c.nom, l.quantite, l.prix_unitaire_ht, 0
        FROM bl_lignes l JOIN bons_livraison bl ON bl.id = l.bl_id LEFT JOIN clients c ON c.id = bl.client_id
        LEFT JOIN factures f ON f.id = bl.facture_id
        WHERE l.produit_id = %(p)s AND l.commande_ligne_id IS NULL AND bl.statut <> 'ANNULE'
          AND (f.id IS NULL OR f.statut IN ('BROUILLON', 'ANNULEE'))
        ORDER BY 1, 3 DESC, 2""", {"p": produit_id}) or []
    base = D(p["prix_vente_ht"])
    return [{**r, "au_catalogue": D(r["prix_unitaire_ht"]) == base + D(r["delta"])} for r in rows]


def appliquer_prix_catalogue(db, produit_id: int, choix: list, user: dict, ip=None) -> dict:
    """Give the chosen open lines (``[{type, ligne_id}]``) the product's catalogue price, plus their variant's supplement."""
    base = D((_un(db, "SELECT prix_vente_ht FROM produits WHERE id=%s", (produit_id,)) or {}).get("prix_vente_ht"))
    ouverts = {(r["type"], r["ligne_id"]): r for r in documents_ouverts(db, produit_id)}
    cfg, documents = get_all_settings(db), OrderedDict()
    for typ, ligne_id in OrderedDict.fromkeys((c["type"], c["ligne_id"]) for c in choix):
        r = ouverts.get((typ, ligne_id))
        if not r:
            raise HTTPException(409, "Un des documents choisis vient d'être envoyé, facturé ou annulé : rechargez la liste")
        prix = _prix(base + D(r["delta"]))
        if typ != "DEVIS":
            for d in changer_prix(db, typ.lower(), ligne_id, prix, user, ip, "Nouveau prix catalogue")["documents"]:
                documents[d["type"], d["id"]] = d
            continue
        if (_un(db, "SELECT statut FROM devis WHERE id=%s FOR UPDATE", (r["id"],)) or {}).get("statut") != "BROUILLON":
            raise HTTPException(409, f"Le devis {r['numero']} n'est plus un brouillon")
        exe(db, "UPDATE devis_lignes SET prix_unitaire_ht=%s, montant_ht=%s WHERE id=%s", (prix, r3(D(r["quantite"]) * prix), ligne_id))
        _totaux_document(db, cfg, "devis", "devis_lignes", "devis_id", r["id"], "date_devis")
        log_activity(db, action="PRICE_UPDATE", entity_type="DEVIS", entity_id=r["id"], entity_numero=r["numero"],
                     user_id=user.get("id"), user_nom=f"{user.get('prenom', '')} {user.get('nom', '')}".strip(),
                     user_role=user.get("role"), ip_address=ip,
                     changes_summary=f"Nouveau prix catalogue : {float(r['prix_unitaire_ht']):.3f} → {float(prix):.3f} TND")
        documents["DEVIS", r["id"]] = {"type": "DEVIS", "id": r["id"], "numero": r["numero"]}
    return {"documents": list(documents.values())}


# ── Shared by the routes of the four documents ───────────────────────────────

def demande_prix(db, origine: str, ligne_id: int, data: dict, user: dict, request=None, produit_id=None, delta=0) -> dict:
    """Body ``{prix, motif?, catalogue?, emises?}``: change the price of the line everywhere and, when asked (managers), the
    catalogue price of the product too, for the next sales."""
    from validation import num
    prix = num(data.get("prix"), "Prix de vente", required=True, gt=0)
    motif = str(data.get("motif") or "").strip()[:300]
    ip = request.client.host if request is not None and request.client else None
    out = changer_prix(db, origine, ligne_id, prix, user, ip, motif, bool(data.get("emises")))
    if data.get("catalogue") and produit_id:
        if user.get("role") not in ("ADMIN", "MANAGER"):
            raise HTTPException(403, "Le prix catalogue est réservé aux responsables (Manager / Admin)")
        from routes.produits.produits import update_produit_price
        update_produit_price(produit_id, float(_prix(D(out["prix"]) - D(delta))), motif or "Changé depuis un document de vente",
                             request=request, user=user, db=db)
    return out
