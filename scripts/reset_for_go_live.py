"""Empty the test data before production starts, keeping the master data.

    python scripts/reset_for_go_live.py                      # dry run: counts only, changes nothing
    python scripts/reset_for_go_live.py --apply --confirm RESET            # keeps the work orders (OF)
    python scripts/reset_for_go_live.py --apply --confirm RESET --with-ofs # also empties the OFs

Reads DATABASE_URL. Take a backup first (the "Reset for go-live" GitHub workflow does it).

KEPT: customers, suppliers, articles (stock set to 0), products and BOMs, operators,
machines, users, settings, chart of accounts, banks and treasury accounts (opening balance
set to 0), recurring-charge templates, fixed assets, warehouses, price rules.
Also kept unless --with-ofs: the work orders and everything attached to them.

EMPTIED: quotes, customer orders, delivery notes, invoices, credit notes, payments,
cheques, bills of exchange (traites), withholdings, schedules, reminders, purchasing
(requests, price requests, orders, receptions, supplier invoices and payments),
stock movements and lots, treasury movements, cash, accounting entries and closings,
payroll, expenses, the activity log and login failures.

Safety: every table must be listed below as KEEP, EMPTY or OF; an unknown table stops
the script. Everything runs in ONE transaction: it all happens, or nothing does.
Document numbers restart at 001 because they are computed from what exists.
"""
import argparse
import os
import sys

import psycopg2

# Tables from an early design that the application never reads or writes: left untouched
LEGACY = {"audit_logs", "invoices", "journals", "purchase_orders", "stock_items", "stock_movements"}

KEEP = {
    "clients", "client_files", "fournisseurs", "fournisseur_files",
    "materiaux", "materiau_fournisseurs", "produits", "bom",
    "product_characteristics", "characteristic_values", "price_conditions",
    "price_history", "prix_historique",
    "operateurs", "operateur_rate_history", "operation_types", "employes",
    "machines", "ordres_maintenance", "warehouses", "bins",
    "users", "settings", "approval_limits", "schema_migrations",
    "plan_comptable", "compta_parametres", "banques", "comptes_tresorerie", "tresorerie_config",
    "categories_charges", "charges_recurrentes", "immobilisations",
    "document_snapshot_registry",      # only the OF snapshots are kept, see below
}

# Work orders and what hangs off them: kept for the demo, emptied with --with-ofs.
OF = {
    "ordres_fabrication", "of_bom", "of_operations", "op_operateurs", "of_documents",
    "of_invoice_snapshot", "of_costs", "of_completed", "of_completed_materials",
    "of_completed_operations", "etapes_production", "etape_operateurs",
    "planning_production", "controles_qualite", "non_conformites", "non_conformance_log",
}

EMPTY = {
    # sales
    "devis", "devis_lignes", "commandes_client", "commande_client_lignes",
    "bons_livraison", "bl_lignes", "bl_ligne_lots",
    "factures", "facture_lignes", "avoirs", "avoir_lignes", "avoir_ligne_lots", "avoir_affectations",
    # customer payments and receivables
    "encaissements", "encaissement_affectations", "encaissements_especes",
    "cheques", "lettres_change", "batch_soumissions", "batch_items",
    "retenues_clients", "remboursements_clients", "abandons_creances", "relances",
    "echeanciers", "echeancier_lignes", "echeancier_factures",
    # purchasing
    "demandes_achat", "demandes_prix", "demande_prix_lignes", "demande_prix_fournisseurs", "offres_prix",
    "bons_commande", "bc_lignes", "bons_reception", "br_lignes",
    "factures_achat", "fa_lignes", "fa_files",
    "avoirs_fournisseurs", "avoir_fournisseur_lignes", "avoir_fournisseur_affectations",
    "paiements_fournisseurs", "paiement_fournisseur_lignes", "paiement_fournisseur_affectations",
    # stock
    "mouvements_stock", "stock_lots", "stock_quants", "stock_quant_moves",
    # treasury, accounting, tax
    "mouvements_tresorerie", "virements_internes", "arretes_caisse", "releve_bancaire_lignes",
    "tresorerie_documents", "tresorerie_notifications",
    "ecritures_od", "ecritures_od_lignes", "clotures_mensuelles", "declarations_mensuelles",
    "charges",
    # payroll
    "salaires", "avances_salaire", "avances_deductions", "shifts",
    # approvals, logs, caches
    "approval_requests", "audit_log", "login_failures", "id_allocation_audit", "price_snapshot_cache",
}


def tables(cur):
    cur.execute("""SELECT table_name FROM information_schema.tables
                   WHERE table_schema='public' AND table_type='BASE TABLE'""")
    return {r[0] for r in cur.fetchall()}


def count(cur, t):
    cur.execute(f'SELECT count(*) FROM "{t}"')
    return cur.fetchone()[0]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--apply", action="store_true", help="really delete (default: dry run)")
    ap.add_argument("--confirm", default="", help='must be "RESET" with --apply')
    ap.add_argument("--with-ofs", action="store_true", help="also empty the work orders (after the demo)")
    a = ap.parse_args()
    if a.apply and a.confirm != "RESET":
        sys.exit('Refused: --apply needs --confirm RESET')

    url = os.environ.get("DATABASE_URL")
    if not url:
        sys.exit("DATABASE_URL is not set")
    cn = psycopg2.connect(url)
    cn.autocommit = False
    cur = cn.cursor()

    present = tables(cur)
    unknown = sorted(present - KEEP - OF - EMPTY - LEGACY)
    if unknown:
        sys.exit("Refused: tables not classified in this script: " + ", ".join(unknown)
                 + "\nAdd each to KEEP, OF or EMPTY, then run again.")
    to_empty = sorted((EMPTY | (OF if a.with_ofs else set())) & present)

    cur.execute("SELECT current_database()")
    print(f"Database: {cur.fetchone()[0]}   mode: {'APPLY' if a.apply else 'DRY RUN'}"
          f"   work orders: {'EMPTIED' if a.with_ofs else 'kept'}\n")
    print("To empty (rows now):")
    total = 0
    for t in to_empty:
        n = count(cur, t)
        total += n
        if n:
            print(f"  {t:38s} {n:>8}")
    print(f"  {'TOTAL':38s} {total:>8}\n")
    cur.execute("SELECT count(*), COALESCE(SUM(stock_actuel),0) FROM materiaux WHERE COALESCE(stock_actuel,0) <> 0")
    n, s = cur.fetchone()
    print(f"Articles whose stock goes to 0: {n} (total quantity {s})")
    cur.execute("SELECT count(*) FROM comptes_tresorerie WHERE COALESCE(solde_initial,0) <> 0")
    print(f"Treasury accounts whose opening balance goes to 0: {cur.fetchone()[0]}")
    print("Kept, with row counts: " + ", ".join(
        f"{t} {count(cur, t)}" for t in ("clients", "fournisseurs", "materiaux", "produits", "bom",
                                         "operateurs", "users", "ordres_fabrication")
        if t in present and t not in to_empty))
    legacy = sorted(LEGACY & present)
    if legacy:
        print("Unused old tables, left untouched: " + ", ".join(f"{t} {count(cur, t)}" for t in legacy))

    if not a.apply:
        cn.rollback()
        print("\nDry run: nothing changed. Add --apply --confirm RESET to do it.")
        return

    try:
        # Links from kept rows to rows being deleted are cleared first (all are nullable).
        cur.execute("UPDATE ordres_fabrication SET commande_id = NULL WHERE commande_id IS NOT NULL")
        cur.execute("UPDATE immobilisations SET fa_id = NULL WHERE fa_id IS NOT NULL")
        if a.with_ofs:
            cur.execute("DELETE FROM document_snapshot_registry")
        else:
            cur.execute("""DELETE FROM document_snapshot_registry
                           WHERE id NOT IN (SELECT snapshot_id FROM ordres_fabrication WHERE snapshot_id IS NOT NULL)""")
        # Delete in whatever order the foreign keys allow: retry the blocked tables until done.
        pending = list(to_empty)
        for _ in range(len(pending) + 1):
            blocked = []
            for t in pending:
                cur.execute("SAVEPOINT s")
                try:
                    cur.execute(f'DELETE FROM "{t}"')
                    cur.execute("RELEASE SAVEPOINT s")
                except psycopg2.errors.ForeignKeyViolation:
                    cur.execute("ROLLBACK TO SAVEPOINT s")
                    blocked.append(t)
            if not blocked:
                break
            if len(blocked) == len(pending):
                raise RuntimeError("cannot empty (foreign keys): " + ", ".join(blocked))
            pending = blocked
        cur.execute("UPDATE materiaux SET stock_actuel = 0 WHERE COALESCE(stock_actuel,0) <> 0")
        cur.execute("UPDATE comptes_tresorerie SET solde_initial = 0 WHERE COALESCE(solde_initial,0) <> 0")
        cur.execute("DELETE FROM settings WHERE cle = 'periode_cloturee_au'")
        # Identifiers of the emptied tables start again at 1
        # (every sequence owned by one of their columns, whatever the column is named)
        cur.execute(
            """SELECT s.oid::regclass::text FROM pg_class s
               JOIN pg_depend d ON d.objid = s.oid AND d.deptype IN ('a', 'i')
               JOIN pg_class t ON t.oid = d.refobjid
               JOIN pg_namespace n ON n.oid = t.relnamespace
               WHERE s.relkind = 'S' AND n.nspname = 'public' AND t.relname = ANY(%s)""",
            (list(to_empty),))
        for (seq,) in cur.fetchall():
            cur.execute("SELECT setval(%s, 1, false)", (seq,))
        left = {t: count(cur, t) for t in to_empty}
        if any(left.values()):
            raise RuntimeError(f"rows left after delete: { {k: v for k, v in left.items() if v} }")
        cn.commit()
    except Exception:
        cn.rollback()
        print("\nFAILED: everything rolled back, nothing changed.")
        raise
    print("\nDone: committed.")


if __name__ == "__main__":
    main()
