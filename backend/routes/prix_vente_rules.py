"""Changing the unit selling price (HT) of a line, at any stage of the sale. Managers only (routes/prix_vente.py).

Until the invoice is issued, the price is corrected everywhere at once: the order line, its work orders (with their
margin), its delivery notes not invoiced yet and the draft invoices made from them. What is already on an ISSUED
invoice keeps its price: when only part of an order line is invoiced, the line is split, the invoiced quantity at the
old price and the rest at the new one.

An issued invoice is a tax document and is never edited: a higher price makes a draft complementary invoice for the
difference, a lower one a credit note.
"""
from collections import OrderedDict
from datetime import date, timedelta
from decimal import Decimal

from fastapi import HTTPException

from database import exe, log_activity, q
from fiscal import client_regime, totaux_document
from routes.of.costs import marge_pct
from routes.ventes_stock import D, DELIVERED, EPS, _recompute_bl_totals, _rows, _user_nom, company_rates, line_amounts, r3, tx
from services.sales_docs import _insert_line, resync_commande_amount
from services.settings_store import get_all_settings

ISSUED = "f.statut NOT IN ('BROUILLON','ANNULEE')"


def _one(cur, sql, params):
    cur.execute(sql, params)
    return cur.fetchone()


def _all(cur, sql, params):
    cur.execute(sql, params)
    return [dict(r) for r in cur.fetchall()]


# ── Which work orders fulfil which order line ────────────────────────────────

def _of_qty(o):
    return D(o["quantite_facturee"] if o.get("quantite_facturee") is not None else o["quantite"])


def _ofs_by_line(lignes, ofs):
    """{order line id: [work orders]}. Work orders are linked to the order, not to the line: with one line for the
    product they are all its own; otherwise they are paired by quantity, price and options, then by rank."""
    out = {l["id"]: [] for l in lignes}
    for pid in {l["produit_id"] for l in lignes if l.get("produit_id")}:
        ls = [l for l in lignes if l.get("produit_id") == pid]
        os_ = [o for o in ofs if o["produit_id"] == pid]
        if len(ls) == 1:
            out[ls[0]["id"]] = os_
            continue
        left_l, left_o = list(ls), list(os_)
        for l in ls:
            for o in left_o:
                if (abs(_of_qty(o) - D(l["quantite"])) <= EPS and abs(D(o["produit_prix_snapshot"]) - D(l["prix_unitaire_ht"])) <= EPS
                        and (o.get("variant_key") or None) == (l.get("variant_key") or None)):
                    out[l["id"]].append(o)
                    left_o.remove(o)
                    left_l.remove(l)
                    break
        if not left_o:
            continue
        if len(left_l) != len(left_o):
            raise HTTPException(409, "Plusieurs lignes de cette commande portent le même article et leurs OF ne correspondent "
                                     "plus aux quantités commandées : impossible de savoir quel OF changer")
        for l, o in zip(left_l, left_o):
            out[l["id"]].append(o)
    return out


# ── What the price applies to ────────────────────────────────────────────────

def _facture_ligne(cur, ligne_id):
    fl = _one(cur, """SELECT fl.*, f.numero AS f_numero, f.statut AS f_statut, f.source AS f_source, f.of_id AS f_of_id
                      FROM facture_lignes fl JOIN factures f ON f.id = fl.facture_id WHERE fl.id=%s""", (ligne_id,))
    if not fl:
        raise HTTPException(404, "Ligne de facture introuvable")
    if fl.get("acompte_facture_id") or D(fl["montant_ht"]) < 0:
        raise HTTPException(409, "Cette ligne déduit un acompte : son montant est celui de la facture d'acompte")
    if fl["f_source"] in ("ACOMPTE", "COMPLEMENT"):
        raise HTTPException(409, "Le prix se change sur la commande ou sur la facture d'origine, pas sur une facture "
                                 + ("d'acompte" if fl["f_source"] == "ACOMPTE" else "complémentaire"))
    if fl["f_statut"] == "ANNULEE":
        raise HTTPException(409, "Facture annulée")
    return fl


def _resolve(cur, source, ligne_id):
    """(order line id, work order id, delivery note line id) behind the line the user clicked."""
    if source == "facture":
        fl = _facture_ligne(cur, ligne_id)
        of_id = fl.get("of_id") or fl.get("f_of_id")
        if fl.get("bl_ligne_id"):
            source, ligne_id = "bl", fl["bl_ligne_id"]
        elif fl.get("commande_ligne_id"):
            source, ligne_id = "commande", fl["commande_ligne_id"]
        elif of_id:
            source, ligne_id = "of", of_id
        else:
            raise HTTPException(409, "Cette ligne n'est liée à aucune commande, OF ou BL : supprimez le brouillon et refaites-le")
    if source == "commande":
        if not _one(cur, "SELECT 1 AS x FROM commande_client_lignes WHERE id=%s", (ligne_id,)):
            raise HTTPException(404, "Ligne de commande introuvable")
        return ligne_id, None, None
    if source == "bl":
        bll = _one(cur, """SELECT bll.commande_ligne_id, bl.statut FROM bl_lignes bll JOIN bons_livraison bl ON bl.id = bll.bl_id
                           WHERE bll.id=%s""", (ligne_id,))
        if not bll:
            raise HTTPException(404, "Ligne de BL introuvable")
        if bll["statut"] == "ANNULE":
            raise HTTPException(409, "BL annulé")
        return bll["commande_ligne_id"], None, ligne_id
    of = _one(cur, "SELECT id, commande_id, statut FROM ordres_fabrication WHERE id=%s", (ligne_id,))
    if not of:
        raise HTTPException(404, "OF non trouvé")
    if of["statut"] == "CANCELLED":
        raise HTTPException(409, "OF annulé")
    if of["commande_id"]:
        for lid, ofs in _ofs_by_line(*_order_rows(cur, of["commande_id"])).items():
            if any(o["id"] == of["id"] for o in ofs):
                return lid, of["id"], None
    return None, of["id"], None


def _order_rows(cur, cmd_id):
    return (_all(cur, "SELECT * FROM commande_client_lignes WHERE commande_id=%s ORDER BY id", (cmd_id,)),
            _all(cur, "SELECT * FROM ordres_fabrication WHERE commande_id=%s AND statut <> 'CANCELLED' ORDER BY id", (cmd_id,)))


def _invoice_of(cur, where, params):
    """The live invoice (locked) carrying something, or None."""
    return _one(cur, f"""SELECT f.id, f.numero, f.statut FROM factures f WHERE f.statut <> 'ANNULEE' AND {where}
                         ORDER BY (f.statut = 'BROUILLON'), f.id DESC LIMIT 1 FOR UPDATE""", params)


# ── Changing the price before the invoice is issued ──────────────────────────

def _changer_avant_facture(cur, db, source, ligne_id, prix, cfg, attendu):
    cl_id, of_id, bll_id = _resolve(cur, source, ligne_id)
    cmd, ligne = None, None
    if cl_id:
        cmd = _one(cur, """SELECT cc.* FROM commandes_client cc JOIN commande_client_lignes cl ON cl.commande_id = cc.id
                           WHERE cl.id=%s FOR UPDATE OF cc""", (cl_id,))
        if (cmd["statut"] or "").upper() == "ANNULEE":
            raise HTTPException(409, "Commande annulée")
        lignes, ofs_cmd = _order_rows(cur, cmd["id"])
        ligne = next(l for l in lignes if l["id"] == cl_id)
        of_ids = [o["id"] for o in _ofs_by_line(lignes, ofs_cmd)[cl_id]]
        bll_ids = [r["id"] for r in _all(cur, "SELECT id FROM bl_lignes WHERE commande_ligne_id=%s", (cl_id,))]
    else:
        of_ids = [of_id] if of_id else []
        bll_ids = [bll_id] if bll_id else []
    ofs = _all(cur, "SELECT * FROM ordres_fabrication WHERE id = ANY(%s) ORDER BY id FOR UPDATE", (of_ids,))
    blls = _all(cur, """SELECT bll.*, bl.numero AS bl_numero, bl.statut AS bl_statut FROM bl_lignes bll
                        JOIN bons_livraison bl ON bl.id = bll.bl_id
                        WHERE bll.id = ANY(%s) AND bl.statut <> 'ANNULE' ORDER BY bll.id FOR UPDATE OF bl""", (bll_ids,))

    # Already on an issued invoice: keeps its price
    for o in ofs:
        o["facture"] = _invoice_of(cur, "(f.of_id = %s OR f.id IN (SELECT facture_id FROM facture_lignes WHERE of_id = %s))", (o["id"], o["id"]))
    for b in blls:
        b["facture"] = _invoice_of(cur, "f.id IN (SELECT facture_id FROM facture_lignes WHERE bl_ligne_id = %s)", (b["id"],))
    direct = _invoice_of(cur, "f.id IN (SELECT facture_id FROM facture_lignes WHERE commande_ligne_id = %s)", (cl_id,)) if cl_id else None
    issued = lambda f: bool(f) and f["statut"] != "BROUILLON"      # noqa: E731
    kept = OrderedDict((x["id"], x["numero"]) for x in [r["facture"] for r in ofs + blls] + [direct] if issued(x))
    clicked = next((r for r in ofs if r["id"] == of_id), None) or next((r for r in blls if r["id"] == bll_id), None)
    if clicked and issued(clicked["facture"]):
        raise HTTPException(409, f"Déjà facturé ({clicked['facture']['numero']}) : changez le prix depuis cette facture")
    facture_qte = sum((_of_qty(o) for o in ofs if issued(o["facture"])), Decimal(0)) \
        + sum((D(b["quantite_livree"]) for b in blls if issued(b["facture"])), Decimal(0)) \
        + (D(ligne["quantite"]) if ligne and issued(direct) else Decimal(0))
    if ligne and kept and D(ligne["quantite"]) - facture_qte <= EPS:
        raise HTTPException(409, f"Ligne entièrement facturée ({', '.join(kept.values())}) : changez le prix depuis la facture")
    ofs = [o for o in ofs if not issued(o["facture"])]
    blls = [b for b in blls if not issued(b["facture"])]

    ref = ligne or (ofs[0] if ofs else blls[0])
    ancien = r3(ref["prix_unitaire_ht"] if "prix_unitaire_ht" in ref else ref["produit_prix_snapshot"])
    _check_attendu(attendu, ancien)
    if prix == ancien:
        raise HTTPException(400, "Le nouveau prix est identique au prix actuel")
    docs = []

    # Order line (split when part of it is invoiced)
    new_line_id = cl_id
    if ligne:
        old_ttc = D(cmd["montant_ttc"])
        if kept and facture_qte > 0:
            rest = D(ligne["quantite"]) - facture_qte
            exe(db, "UPDATE commande_client_lignes SET quantite=%s, montant_ht=%s WHERE id=%s", (facture_qte, r3(facture_qte * ancien), cl_id))
            _insert_line(db, "commande_client_lignes", "commande_id", cmd["id"],
                         dict(ligne, quantite=rest, prix_unitaire_ht=prix, montant_ht=r3(rest * prix)))
            new_line_id = _one(cur, "SELECT MAX(id) AS id FROM commande_client_lignes WHERE commande_id=%s", (cmd["id"],))["id"]
        else:
            exe(db, "UPDATE commande_client_lignes SET prix_unitaire_ht=%s, montant_ht=%s WHERE id=%s", (prix, r3(D(ligne["quantite"]) * prix), cl_id))

    for o in ofs:
        exe(db, "UPDATE ordres_fabrication SET produit_prix_snapshot=%s WHERE id=%s", (prix, o["id"]))
        _reprice_of_margin(db, o["id"], prix)
        qte = _of_qty(o)
        docs.append({"type": "OF", "id": o["id"], "numero": o["numero"], "statut": o["statut"],
                     "ancien_ht": r3(qte * D(o["produit_prix_snapshot"])), "nouveau_ht": r3(qte * prix)})

    if ligne:
        _recompute_order(cur, db, cmd, cfg, split=new_line_id != cl_id)
        after = _one(cur, "SELECT montant_ht, montant_ttc FROM commandes_client WHERE id=%s", (cmd["id"],))
        from routes.factures_bl import _avoirs_sql
        acomptes = D(_one(cur, f"""SELECT COALESCE(SUM(f.montant_ht - {_avoirs_sql('montant_ht')}), 0) AS s FROM factures f
                                   WHERE f.source='ACOMPTE' AND f.commande_id=%s AND f.statut <> 'ANNULEE'""", (cmd["id"],))["s"])
        if acomptes > D(after["montant_ht"]) + EPS and prix < ancien:
            raise HTTPException(409, f"Les acomptes déjà facturés ({acomptes:.3f} HT) dépasseraient le nouveau montant de la "
                                     f"commande ({D(after['montant_ht']):.3f} HT) : faites d'abord un avoir sur l'acompte")
        docs.insert(0, {"type": "COMMANDE", "id": cmd["id"], "numero": cmd["numero"], "statut": cmd["statut"],
                        "ancien_ttc": old_ttc, "nouveau_ttc": D(after["montant_ttc"])})

    # Delivery notes: the price only, never the quantities nor the stock
    for b in blls:
        delivered = b["bl_statut"] in DELIVERED
        old = D(_one(cur, "SELECT montant_ttc FROM bons_livraison WHERE id=%s", (b["bl_id"],))["montant_ttc"])
        ht = line_amounts(b["quantite"], prix, b["remise_pct"], 0, False, 0)["montant_ht"]
        exe(db, "UPDATE bl_lignes SET prix_unitaire_ht=%s, montant_ht=%s, commande_ligne_id=%s WHERE id=%s",
            (prix, ht, new_line_id or b["commande_ligne_id"], b["id"]))
        if delivered:       # like the validation of the BL: the line amount is that of the delivered quantity
            exe(db, "UPDATE bl_lignes SET montant_ht=%s WHERE id=%s",
                (line_amounts(b["quantite_livree"], prix, b["remise_pct"], 0, False, 0)["montant_ht"], b["id"]))
        _recompute_bl_totals(cur, b["bl_id"], cfg, delivered)
        new = D(_one(cur, "SELECT montant_ttc FROM bons_livraison WHERE id=%s", (b["bl_id"],))["montant_ttc"])
        docs.append({"type": "BL", "id": b["bl_id"], "numero": b["bl_numero"], "statut": b["bl_statut"], "ancien_ttc": old, "nouveau_ttc": new})

    # Draft invoices
    drafts = OrderedDict((f["id"], f["numero"]) for f in [r["facture"] for r in ofs + blls] + [direct] if f and f["statut"] == "BROUILLON")
    for fid, numero in drafts.items():
        old = D(_one(cur, "SELECT montant_ttc FROM factures WHERE id=%s", (fid,))["montant_ttc"])
        cur.execute("""UPDATE facture_lignes fl SET prix_unitaire_ht=%s FROM factures f
                       WHERE f.id = fl.facture_id AND f.id=%s AND fl.acompte_facture_id IS NULL
                         AND (fl.bl_ligne_id = ANY(%s) OR fl.of_id = ANY(%s) OR f.of_id = ANY(%s) OR fl.commande_ligne_id = %s)""",
                    (prix, fid, [b["id"] for b in blls], [o["id"] for o in ofs], [o["id"] for o in ofs], cl_id))
        if not cur.rowcount:
            raise HTTPException(409, f"{numero} est un ancien brouillon sans lignes : supprimez-le et refaites-le après le changement de prix")
        new = _recompute_draft(cur, db, fid, cfg)
        docs.append({"type": "FACTURE", "id": fid, "numero": numero, "statut": "BROUILLON", "ancien_ttc": old, "nouveau_ttc": new})
    return {"mode": "DIRECT", "ancien_prix": ancien, "nouveau_prix": prix, "documents": docs, "factures_conservees": list(kept.values())}


def _reprice_of_margin(db, of_id, prix):
    """The frozen sales amount of the work order and its margins (estimated, and actual once finished)."""
    s = q(db, "SELECT quantite_of, cost_total_estime, cost_total_reel FROM of_invoice_snapshot WHERE of_id=%s", (of_id,), fetch_one=True)
    if not s:
        return
    vente = float(D(s["quantite_of"]) * prix)
    est = vente - float(s["cost_total_estime"] or 0)
    exe(db, """UPDATE of_invoice_snapshot SET produit_prix_unitaire=%s, montant_vente_ht=%s, marge_brute_estime=%s, marge_pourcentage=%s
               WHERE of_id=%s""", (prix, vente, est, marge_pct(est, vente), of_id))
    if s["cost_total_reel"] is not None:
        reel = vente - float(s["cost_total_reel"])
        exe(db, "UPDATE of_invoice_snapshot SET marge_brute_reel=%s, marge_pourcentage_reel=%s WHERE of_id=%s",
            (reel, marge_pct(reel, vente), of_id))


def _recompute_order(cur, db, cmd, cfg, split):
    """Order totals from its lines, at the rates the lines were agreed with."""
    if cmd.get("auto_from_of") and not split:
        resync_commande_amount(db, cmd["id"])       # an order made from its work orders follows them
        return
    lignes = _all(cur, """SELECT cl.id, cl.montant_ht, COALESCE(cl.taux_tva, p.taux_tva) AS taux_tva,
                                 COALESCE(cl.soumis_fodec, p.soumis_fodec, cl.nouveau_produit, FALSE) AS soumis_fodec
                          FROM commande_client_lignes cl LEFT JOIN produits p ON p.id = cl.produit_id
                          WHERE cl.commande_id=%s ORDER BY cl.id""", (cmd["id"],))
    tva, fodec, timbre = company_rates(cfg)
    regime = client_regime(cur, cmd["client_id"], cmd["date_commande"], strict=False) if cmd.get("client_id") else {}
    t = totaux_document(lignes, tva, fodec, timbre, regime)
    for l in lignes:
        exe(db, "UPDATE commande_client_lignes SET taux_tva=%s, soumis_fodec=%s, montant_fodec=%s, montant_tva=%s WHERE id=%s",
            (l["taux_tva"], l["soumis_fodec"], l["montant_fodec"], l["montant_tva"], l["id"]))
    exe(db, """UPDATE commandes_client SET montant_ht=%s, montant_fodec=%s, taux_tva=%s, montant_tva=%s, timbre=%s, montant_ttc=%s,
                      updated_at=CURRENT_TIMESTAMP WHERE id=%s""",
        (t["montant_ht"], t["montant_fodec"], t["taux_tva"], t["montant_tva"], t["timbre"], t["montant_ttc"], cmd["id"]))


def _recompute_draft(cur, db, facture_id, cfg):
    """Amounts of a draft invoice from its lines (rates, stamp and deducted down payments unchanged). Returns its TTC."""
    from routes.factures_bl import _balance_vat
    _, fodec_rate, _ = company_rates(cfg)
    f = _one(cur, "SELECT timbre FROM factures WHERE id=%s", (facture_id,))
    lignes = _all(cur, "SELECT * FROM facture_lignes WHERE facture_id=%s ORDER BY id", (facture_id,))
    tot = {k: Decimal(0) for k in ("montant_ht", "montant_fodec", "montant_tva")}
    recap = {}
    for l in lignes:
        l.update(line_amounts(l["quantite"], l["prix_unitaire_ht"], l["remise_pct"], l["taux_tva"], l["soumis_fodec"], fodec_rate))
        for k in tot:
            tot[k] += l[k]
        r = recap.setdefault(D(l["taux_tva"]).normalize(), {"taux_tva": D(l["taux_tva"]), "base": Decimal(0), "montant_tva": Decimal(0)})
        r["base"] += l["montant_ht"] + l["montant_fodec"]
        r["montant_tva"] += l["montant_tva"]
    _balance_vat(lignes, tot, recap)
    hors_timbre = sum(tot.values())
    if hors_timbre <= 0:
        raise HTTPException(409, "Les acomptes déduits dépasseraient le montant de la facture en brouillon")
    for l in lignes:
        exe(db, "UPDATE facture_lignes SET montant_ht=%s, montant_fodec=%s, montant_tva=%s, montant_ttc=%s WHERE id=%s",
            (l["montant_ht"], l["montant_fodec"], l["montant_tva"], l["montant_ttc"], l["id"]))
    ttc = hors_timbre + D(f["timbre"])
    exe(db, """UPDATE factures SET montant_ht=%s, montant_fodec=%s, montant_tva=%s, montant_ttc=%s, updated_at=CURRENT_TIMESTAMP
               WHERE id=%s""", (tot["montant_ht"], tot["montant_fodec"], tot["montant_tva"], ttc, facture_id))
    # The withholding expected from the customer follows, unless its certificate is already recorded
    exe(db, "UPDATE retenues_clients SET statut='ANNULE' WHERE facture_id=%s AND statut<>'ANNULE' AND numero_certificat IS NULL", (facture_id,))
    from routes.creances_ext import auto_retenue, recompute
    auto_retenue(db, facture_id)
    recompute(db, [facture_id])
    return ttc


# ── Changing the price of an issued invoice ──────────────────────────────────

def _corriger_facture_emise(cur, db, request, user, fl, prix, motif, cfg, attendu):
    f = _one(cur, "SELECT * FROM factures WHERE id=%s FOR UPDATE", (fl["facture_id"],))
    if f["statut"] == "ANNULEE":
        raise HTTPException(409, "Facture annulée")
    from routes.creances_ext import AvoirCreate, AvoirLigneIn, _credited_by_line, create_avoir
    pending = _one(cur, """SELECT f.numero FROM facture_lignes c JOIN factures f ON f.id = c.facture_id
                           WHERE c.ligne_origine_id=%s AND f.statut='BROUILLON' LIMIT 1""", (fl["id"],))
    if pending:
        raise HTTPException(409, f"Un complément de prix est déjà en brouillon ({pending['numero']}) : émettez-le ou supprimez-le d'abord")
    # The price in force: what was invoiced for the line, plus its complements, less its credit notes, per unit kept
    deja = _credited_by_line(cur, f["id"]).get(fl["id"], {})
    qte = D(fl["quantite"]) - D(deja.get("qte_retour"))
    base = qte * (1 - D(fl["remise_pct"]) / 100)
    if base <= EPS:
        raise HTTPException(409, "Cette ligne est entièrement retournée ou offerte : plus de prix à changer")
    net = D(fl["montant_ht"]) - D(deja.get("ht"))
    for c in _all(cur, f"""SELECT c.montant_ht - COALESCE((SELECT SUM(al.montant_ht) FROM avoir_lignes al JOIN avoirs av ON av.id = al.avoir_id
                                                          WHERE al.facture_ligne_id = c.id AND av.statut = 'VALIDE'), 0) AS ht
                          FROM facture_lignes c JOIN factures f ON f.id = c.facture_id
                          WHERE c.ligne_origine_id=%s AND {ISSUED}""", (fl["id"],)):
        net += D(c["ht"])
    ancien = r3(net / base)
    _check_attendu(attendu, ancien)
    if prix == ancien:
        raise HTTPException(400, "Le nouveau prix est identique au prix actuel")
    diff = prix - ancien
    out = {"ancien_prix": ancien, "nouveau_prix": prix, "factures_conservees": [f["numero"]]}

    if diff < 0:
        a = create_avoir(AvoirCreate(facture_id=f["id"], motif=motif, lignes=[AvoirLigneIn(
            facture_ligne_id=fl["id"], quantite=float(qte), prix_unitaire_ht=float(-diff), action_stock="AUCUN")]), request, user=user, db=db)
        return {**out, "mode": "AVOIR", "documents": [{"type": "AVOIR", "id": a["id"], "numero": a["numero"], "statut": "VALIDE",
                                                      "nouveau_ttc": D(a["montant_ttc"])}]}

    from routes.creances_ext import auto_retenue
    from routes.factures import draft_numero, provisional_placeholder
    from routes.tresorerie_comptes import check_periode
    today = date.today()
    check_periode(db, today, "La facture complémentaire")
    _, fodec_rate, timbre = company_rates(cfg)
    if client_regime(cur, f["client_id"], today, strict=False).get("sans_timbre"):
        timbre = Decimal(0)
    # Same sale: the difference carries the VAT rate, FODEC and regime of the line it completes
    a = line_amounts(qte, diff, fl["remise_pct"], fl["taux_tva"], fl["soumis_fodec"], fodec_rate)
    ttc = a["montant_ttc"] + timbre
    c = _one(cur, "SELECT nom, delai_paiement_jours FROM clients WHERE id=%s", (f["client_id"],)) or {}
    delai = c.get("delai_paiement_jours")
    if delai is None:
        delai = int(D(cfg.get("delai_paiement_jours", 30), "30"))
    cmd = _one(cur, """SELECT COALESCE((SELECT commande_id FROM bons_livraison WHERE id=%s),
                                       (SELECT commande_id FROM ordres_fabrication WHERE id=%s), %s) AS id""",
               (fl.get("bl_id"), fl.get("of_id") or f.get("of_id"), f.get("commande_id")))["id"]
    fid = _one(cur, """
        INSERT INTO factures (numero, source, client_id, client_nom, commande_id, date_facture, date_echeance, montant_ht, montant_fodec,
                              taux_tva, montant_tva, timbre, montant_ttc, montant_paye, statut, notes, created_by, regime_tva,
                              mention_fiscale, facture_origine_id)
        VALUES (%s,'COMPLEMENT',%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,0,'BROUILLON',%s,%s,%s,%s,%s) RETURNING id""",
        (provisional_placeholder(), f["client_id"], c.get("nom") or f["client_nom"], cmd, today, today + timedelta(days=int(delai)),
         a["montant_ht"], a["montant_fodec"], fl["taux_tva"], a["montant_tva"], timbre, ttc,
         f"Complément de prix sur la facture {f['numero']} — {motif}", user.get("id"), f["regime_tva"], f["mention_fiscale"], f["id"]))["id"]
    numero = draft_numero(cur, fid)
    exe(db, "UPDATE factures SET numero=%s WHERE id=%s", (numero, fid))
    exe(db, """INSERT INTO facture_lignes (facture_id, produit_id, designation, unite, quantite, prix_unitaire_ht, remise_pct, montant_ht,
                                          soumis_fodec, montant_fodec, taux_tva, montant_tva, montant_ttc, ligne_origine_id)
               VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)""",
        (fid, fl["produit_id"], f"Complément de prix — {fl['designation']} ({f['numero']} : {ancien:.3f} → {prix:.3f})"[:500], fl["unite"], qte,
         diff, fl["remise_pct"], a["montant_ht"], fl["soumis_fodec"], a["montant_fodec"], fl["taux_tva"], a["montant_tva"],
         a["montant_ttc"], fl["id"]))
    auto_retenue(db, fid, user)
    return {**out, "mode": "COMPLEMENT", "documents": [{"type": "FACTURE", "id": fid, "numero": numero, "statut": "BROUILLON", "nouveau_ttc": ttc}]}


def _check_attendu(attendu, actuel):
    if attendu is not None and abs(D(attendu) - actuel) > EPS:
        raise HTTPException(409, f"Le prix a changé entre-temps (il est maintenant de {actuel:.3f}) : vérifiez avant de confirmer")


def changer_prix(db, source, ligne_id, prix, motif, user, request=None, attendu=None):
    """Change the unit price behind a line of an order, a work order, a delivery note or an invoice, and say what changed.
    The caller holds the transaction (or rolls it back: preview)."""
    prix = r3(prix)
    if prix <= 0:
        raise HTTPException(400, "Le prix doit être supérieur à zéro")
    cfg = get_all_settings(db)
    with tx(db) as cur:
        fl = _facture_ligne(cur, ligne_id) if source == "facture" else None
        if fl:      # locked first, then read again: the draft may have just been issued
            cur.execute("SELECT id FROM factures WHERE id=%s FOR UPDATE", (fl["facture_id"],))
            fl = _facture_ligne(cur, ligne_id)
        if fl and fl["f_statut"] != "BROUILLON":
            res = _corriger_facture_emise(cur, db, request, user, fl, prix, motif, cfg, attendu)
            logged = [{"type": "FACTURE", "id": fl["facture_id"], "numero": fl["f_numero"]}] + res["documents"]
        else:
            res = _changer_avant_facture(cur, db, source, ligne_id, prix, cfg, attendu)
            logged = res["documents"]
    entities = {"COMMANDE": "COMMANDE_CLIENT", "FACTURE": "FACTURE", "OF": "OF", "BL": "BL", "AVOIR": "AVOIR"}
    for d in logged:
        log_activity(db, action="PRICE_UPDATE", entity_type=entities[d["type"]], entity_id=d["id"], entity_numero=d["numero"],
                     user_id=user.get("id"), user_nom=_user_nom(user), user_role=user.get("role"),
                     ip_address=request.client.host if request and request.client else None,
                     old_value={"prix_unitaire_ht": float(res["ancien_prix"])}, new_value={"prix_unitaire_ht": float(prix)},
                     reason=motif, application_module="VENTES.PRIX",
                     changes_summary=f"Prix unitaire HT : {res['ancien_prix']:.3f} → {prix:.3f} TND — motif : {motif}")
    return res


# ── Delivery notes edited by other roles ─────────────────────────────────────

def refuser_autre_prix(cur, user, commande_id, lignes, bl_id=None):
    """On the delivery note of an order, only a manager may depart from the agreed price: other roles keep the
    order's price (or the one a manager already put on this delivery note)."""
    if not commande_id or (user.get("role") or "").upper() in ("ADMIN", "MANAGER"):
        return
    net = lambda l: r3(D(l["prix_unitaire_ht"]) * (1 - D(l.get("remise_pct")) / 100))      # noqa: E731
    agreed = _rows(_all(cur, "SELECT id, produit_id, prix_unitaire_ht FROM commande_client_lignes WHERE commande_id=%s", (commande_id,)))
    here = _all(cur, "SELECT commande_ligne_id, produit_id, prix_unitaire_ht, remise_pct FROM bl_lignes WHERE bl_id=%s", (bl_id,)) if bl_id else []
    for l in lignes:
        cl = l.get("commande_ligne_id")
        ok = [net(a) for a in agreed if (a["id"] == cl if cl else l.get("produit_id") and a["produit_id"] == l["produit_id"])]
        if not ok:
            continue        # an article that is not on the order
        ok += [net(h) for h in here if (h["commande_ligne_id"] == cl if cl else h["produit_id"] == l["produit_id"])]
        if all(abs(net(l) - p) > EPS for p in ok):
            raise HTTPException(403, f"« {l['designation']} » : seul un administrateur ou un manager peut changer le prix convenu sur la commande")
