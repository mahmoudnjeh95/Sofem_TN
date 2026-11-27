"""SOFEM MES v6.0 — Main Entry Point"""

import os, logging
from pathlib import Path
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.trustedhost import TrustedHostMiddleware
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse, JSONResponse
# PostgreSQL 14 driver (Neon compatible)
from database_postgres import init_postgres as init_db
# ── OF module
from routes.of.of         import router as of_router
from routes.of.operations import router as of_ops_router
from routes.of.bom        import router as of_bom_router
from routes.of.fiche      import router as of_fiche_router

# ── Produits module
from routes.produits.produits import router as produits_router
from routes.produits.bom      import router as produits_bom_router

# ── Achats module
from routes.achats.da import router as da_router
from routes.achats.bc import router as bc_router
from routes.achats.br import router as br_router
from routes.achats.fa import router as fa_router

# ── Standalone routes
from routes.clients          import router as clients_router
from routes.operation_types  import router as op_types_router
from routes.settings          import router as settings_router
from routes.admin_backup      import router as admin_backup_router
from routes.facture      import router as facture_router
from routes.factures     import router as factures_router
from routes.creances     import router as creances_router
from routes.tva          import router as tva_router
from routes.devis        import router as devis_router, router_cmd as commandes_client_router
from routes.operateurs   import router as operateurs_router
from routes.operator_dashboard import router as operator_dashboard_router
from routes.ventes_stock import router as ventes_stock_router
from routes.achats_finance import router as achats_finance_router
from routes.demandes_prix import router as demandes_prix_router
from routes.tresorerie_comptes import router as tresorerie_comptes_router
from routes.charges import router as charges_router
from routes.paie import router as paie_router
from routes.cloture import router as cloture_router
from routes.creances_ext import (router_avoirs as avoirs_router, router_retenues as retenues_router,
                                 router_remb as remboursements_router, router_misc as creances_ext_router)
from routes.factures_bl  import router as factures_bl_router
from routes.bl           import router as bl_router
from routes.materiaux    import router as materiaux_router
from routes.achats_list  import router as achats_list_router
from routes.dashboard    import router as dashboard_router
from routes.rapports     import router as rapports_router
from routes.auth_routes  import router as auth_router
from routes.machines     import router as machines_router
from routes.maintenance  import router as maintenance_router
from routes.planification import router as planification_router
from routes.qualite      import router as qualite_router
from routes.fournisseurs import router as fournisseurs_router
from routes.inventory   import router as inventory_router
from routes.inventory_procurement import router as inventory_procurement_router
from routes.analytics    import router as analytics_router
from routes.shifts       import router as shifts_router
from routes.notifications import router as notifications_router
from routes.dossier      import router as dossier_router
from routes.tresorerie   import router as tresorerie_router
from routes.encaissements import router as encaissements_router
from routes.echeanciers   import router as echeanciers_router
from routes.authz         import router as authz_router
from routes.approvals     import router as approvals_router
from routes.warehouses    import router as warehouses_router
from routes.atp           import router as atp_router
from routes.mrp           import router as mrp_router
from routes.pricing       import router as pricing_router
from routes.variants      import router as variants_router

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("sofem-mes")

BASE_DIR     = Path(__file__).parent.parent
FRONTEND_DIR = BASE_DIR / "frontend"

# ── CORS Configuration ─────────────────────────────────────
# Allow specific origins from environment or use defaults
ALLOWED_ORIGINS = os.environ.get("ALLOWED_ORIGINS", 
    "http://localhost:3000,http://localhost:5173,https://sofem-tn.onrender.com"
).split(",")

app = FastAPI(title="SOFEM MES API v6.0", version="6.0.0",
              description="Manufacturing Execution System — SOFEM Sfax · SMARTMOVE")

# ── Security Middleware ────────────────────────────────────
app.add_middleware(TrustedHostMiddleware, allowed_hosts=os.environ.get("ALLOWED_HOSTS", 
    "localhost,127.0.0.1,sofem-tn.onrender.com").split(","))

app.add_middleware(CORSMiddleware, 
                   allow_origins=ALLOWED_ORIGINS,
                   allow_credentials=True,
                   allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"],
                   allow_headers=["Content-Type", "Authorization"])

# Add security headers via custom middleware
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.responses import Response

class SecurityHeadersMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request, call_next):
        response = await call_next(request)
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["X-XSS-Protection"] = "1; mode=block"
        response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
        response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
        response.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
        # Report-Only first: the UI still uses inline handlers/styles. Watch the
        # browser console, then tighten and switch to Content-Security-Policy.
        response.headers["Content-Security-Policy-Report-Only"] = (
            "default-src 'self'; script-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net; "
            "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; "
            "font-src 'self' https://fonts.gstatic.com; img-src 'self' data: blob:; "
            "connect-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'self'")
        return response

app.add_middleware(SecurityHeadersMiddleware)


# ── Request Timeout Middleware (for OCR and heavy operations) ────────
import asyncio

class TimeoutMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request, call_next):
        # Extend timeout for OCR endpoints
        if "/extract-scan" in request.url.path:
            try:
                # Give OCR 120 seconds to complete
                response = await asyncio.wait_for(call_next(request), timeout=120)
                return response
            except asyncio.TimeoutError:
                logger.error(f"❌ Request timeout for {request.url.path}")
                return JSONResponse(
                    status_code=504,
                    content={"detail": "Traitement trop long. Veuillez réessayer avec un fichier plus petit (max 5MB)."}
                )
        else:
            response = await call_next(request)
            return response

app.add_middleware(TimeoutMiddleware)


# ── Global error handler — consistent JSON responses ───────
from fastapi import Request as FARequest
from fastapi.exceptions import RequestValidationError
from fastapi.encoders import jsonable_encoder
from starlette.exceptions import HTTPException as StarletteHTTPException

@app.exception_handler(StarletteHTTPException)
async def http_exception_handler(request: FARequest, exc: StarletteHTTPException):
    return JSONResponse(
        status_code=exc.status_code,
        content={"ok": False, "error": exc.detail, "detail": exc.detail, "code": f"HTTP_{exc.status_code}"},
        headers=getattr(exc, "headers", None),
    )

@app.exception_handler(RequestValidationError)
async def validation_exception_handler(request: FARequest, exc: RequestValidationError):
    return JSONResponse(
        status_code=422,
        content={"ok": False, "error": "Données invalides", "detail": "Données invalides",
                 "code": "VALIDATION_ERROR", "details": jsonable_encoder(exc.errors())}
    )

@app.exception_handler(Exception)
async def generic_exception_handler(request: FARequest, exc: Exception):
    logger.error(f"Unhandled exception on {request.url.path}: {exc}", exc_info=True)
    return JSONResponse(
        status_code=500,
        content={"ok": False, "error": "Erreur interne du serveur", "detail": "Erreur interne du serveur", "code": "INTERNAL_ERROR"}
    )


@app.on_event("startup")
def startup():
    init_db()
    _run_column_migrations()
    logger.info(f"✅ Frontend: {FRONTEND_DIR}")


def _run_column_migrations():
    """Idempotent ALTER TABLE migrations that must exist before any SELECT runs."""
    from database import get_db
    db = next(get_db())
    from database import exe
    migrations = [
        "ALTER TABLE materiaux ADD COLUMN IF NOT EXISTS prix_wac NUMERIC(12,4)",
        "ALTER TABLE br_lignes ADD COLUMN IF NOT EXISTS lot_numero VARCHAR(64)",
        "ALTER TABLE br_lignes ADD COLUMN IF NOT EXISTS date_expiration DATE",
        "ALTER TABLE mouvements_stock ADD COLUMN IF NOT EXISTS lot_numero VARCHAR(64)",
        # Allow produit_id to be NULL so a product can be force-deleted while keeping its OFs
        "ALTER TABLE ordres_fabrication ALTER COLUMN produit_id DROP NOT NULL",
        "ALTER TABLE ordres_fabrication DROP CONSTRAINT IF EXISTS fk_of_produit",
        "ALTER TABLE ordres_fabrication ADD CONSTRAINT fk_of_produit FOREIGN KEY (produit_id) REFERENCES produits(id) ON DELETE SET NULL",
        "ALTER TABLE of_invoice_snapshot ALTER COLUMN produit_id DROP NOT NULL",
        "ALTER TABLE of_invoice_snapshot DROP CONSTRAINT IF EXISTS fk_ois_produit",
        "ALTER TABLE of_invoice_snapshot ADD CONSTRAINT fk_ois_produit FOREIGN KEY (produit_id) REFERENCES produits(id) ON DELETE SET NULL",
        # Allow fournisseur_id to be NULL so a supplier can be force-deleted while keeping BCs/lettres
        "ALTER TABLE bons_commande ALTER COLUMN fournisseur_id DROP NOT NULL",
        "ALTER TABLE bons_commande DROP CONSTRAINT IF EXISTS bons_commande_fournisseur_id_fkey",
        "ALTER TABLE bons_commande DROP CONSTRAINT IF EXISTS fk_bc_fournisseur",
        "ALTER TABLE bons_commande ADD CONSTRAINT fk_bc_fournisseur FOREIGN KEY (fournisseur_id) REFERENCES fournisseurs(id) ON DELETE SET NULL",
        "ALTER TABLE lettres_change ALTER COLUMN fournisseur_id DROP NOT NULL",
        "ALTER TABLE lettres_change DROP CONSTRAINT IF EXISTS lettres_change_fournisseur_id_fkey",
        "ALTER TABLE lettres_change DROP CONSTRAINT IF EXISTS fk_lc_fournisseur",
        "ALTER TABLE lettres_change ADD CONSTRAINT fk_lc_fournisseur FOREIGN KEY (fournisseur_id) REFERENCES fournisseurs(id) ON DELETE SET NULL",
        # ── Sales invoices register (factures) ──
        """CREATE TABLE IF NOT EXISTS factures (
            id SERIAL PRIMARY KEY,
            numero VARCHAR(50) NOT NULL UNIQUE,
            of_id INTEGER REFERENCES ordres_fabrication(id) ON DELETE SET NULL,
            client_id INTEGER REFERENCES clients(id) ON DELETE SET NULL,
            client_nom VARCHAR(255),
            date_facture DATE NOT NULL DEFAULT CURRENT_DATE,
            date_echeance DATE,
            montant_ht NUMERIC(15,3) NOT NULL DEFAULT 0,
            montant_fodec NUMERIC(15,3) NOT NULL DEFAULT 0,
            taux_tva NUMERIC(6,3) NOT NULL DEFAULT 19,
            montant_tva NUMERIC(15,3) NOT NULL DEFAULT 0,
            timbre NUMERIC(15,3) NOT NULL DEFAULT 0,
            montant_ttc NUMERIC(15,3) NOT NULL DEFAULT 0,
            montant_paye NUMERIC(15,3) NOT NULL DEFAULT 0,
            statut VARCHAR(20) NOT NULL DEFAULT 'BROUILLON',
            notes TEXT,
            created_by INTEGER,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )""",
        "CREATE INDEX IF NOT EXISTS idx_factures_client_id ON factures(client_id)",
        "CREATE INDEX IF NOT EXISTS idx_factures_statut ON factures(statut)",
        "CREATE INDEX IF NOT EXISTS idx_factures_date ON factures(date_facture)",
        "CREATE INDEX IF NOT EXISTS idx_factures_of_id ON factures(of_id)",
        # ── Link payments (cheques/lettres) to a specific sales invoice ──
        "ALTER TABLE cheques ADD COLUMN IF NOT EXISTS facture_id INTEGER REFERENCES factures(id) ON DELETE SET NULL",
        "ALTER TABLE lettres_change ADD COLUMN IF NOT EXISTS facture_id INTEGER REFERENCES factures(id) ON DELETE SET NULL",
        "CREATE INDEX IF NOT EXISTS idx_cheques_facture_id ON cheques(facture_id)",
        "CREATE INDEX IF NOT EXISTS idx_lettres_facture_id ON lettres_change(facture_id)",
        # ── Devis (quotations) → Commandes Client (sales orders) ──
        """CREATE TABLE IF NOT EXISTS devis (
            id SERIAL PRIMARY KEY,
            numero VARCHAR(50) NOT NULL UNIQUE,
            client_id INTEGER REFERENCES clients(id) ON DELETE SET NULL,
            client_nom VARCHAR(255),
            date_devis DATE NOT NULL DEFAULT CURRENT_DATE,
            date_validite DATE,
            montant_ht NUMERIC(15,3) NOT NULL DEFAULT 0,
            montant_fodec NUMERIC(15,3) NOT NULL DEFAULT 0,
            taux_tva NUMERIC(6,3) NOT NULL DEFAULT 19,
            montant_tva NUMERIC(15,3) NOT NULL DEFAULT 0,
            timbre NUMERIC(15,3) NOT NULL DEFAULT 0,
            montant_ttc NUMERIC(15,3) NOT NULL DEFAULT 0,
            statut VARCHAR(20) NOT NULL DEFAULT 'BROUILLON',
            notes TEXT,
            created_by INTEGER,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )""",
        """CREATE TABLE IF NOT EXISTS devis_lignes (
            id SERIAL PRIMARY KEY,
            devis_id INTEGER NOT NULL REFERENCES devis(id) ON DELETE CASCADE,
            produit_id INTEGER REFERENCES produits(id) ON DELETE SET NULL,
            designation VARCHAR(500) NOT NULL,
            quantite NUMERIC(15,3) NOT NULL DEFAULT 1,
            prix_unitaire_ht NUMERIC(15,3) NOT NULL DEFAULT 0,
            montant_ht NUMERIC(15,3) NOT NULL DEFAULT 0
        )""",
        """CREATE TABLE IF NOT EXISTS commandes_client (
            id SERIAL PRIMARY KEY,
            numero VARCHAR(50) NOT NULL UNIQUE,
            devis_id INTEGER REFERENCES devis(id) ON DELETE SET NULL,
            client_id INTEGER REFERENCES clients(id) ON DELETE SET NULL,
            client_nom VARCHAR(255),
            date_commande DATE NOT NULL DEFAULT CURRENT_DATE,
            date_livraison_prevue DATE,
            montant_ht NUMERIC(15,3) NOT NULL DEFAULT 0,
            montant_fodec NUMERIC(15,3) NOT NULL DEFAULT 0,
            taux_tva NUMERIC(6,3) NOT NULL DEFAULT 19,
            montant_tva NUMERIC(15,3) NOT NULL DEFAULT 0,
            timbre NUMERIC(15,3) NOT NULL DEFAULT 0,
            montant_ttc NUMERIC(15,3) NOT NULL DEFAULT 0,
            statut VARCHAR(20) NOT NULL DEFAULT 'CONFIRMEE',
            notes TEXT,
            created_by INTEGER,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )""",
        """CREATE TABLE IF NOT EXISTS commande_client_lignes (
            id SERIAL PRIMARY KEY,
            commande_id INTEGER NOT NULL REFERENCES commandes_client(id) ON DELETE CASCADE,
            produit_id INTEGER REFERENCES produits(id) ON DELETE SET NULL,
            designation VARCHAR(500) NOT NULL,
            quantite NUMERIC(15,3) NOT NULL DEFAULT 1,
            prix_unitaire_ht NUMERIC(15,3) NOT NULL DEFAULT 0,
            montant_ht NUMERIC(15,3) NOT NULL DEFAULT 0
        )""",
        "CREATE INDEX IF NOT EXISTS idx_devis_client_id ON devis(client_id)",
        "CREATE INDEX IF NOT EXISTS idx_devis_statut ON devis(statut)",
        "CREATE INDEX IF NOT EXISTS idx_cmd_client_id ON commandes_client(client_id)",
        "CREATE INDEX IF NOT EXISTS idx_cmd_statut ON commandes_client(statut)",
        # ── OF ↔ Commande Client link (sales order is the master document) ──
        "ALTER TABLE ordres_fabrication ADD COLUMN IF NOT EXISTS commande_id INTEGER REFERENCES commandes_client(id) ON DELETE SET NULL",
        "CREATE INDEX IF NOT EXISTS idx_of_commande_id ON ordres_fabrication(commande_id)",
        # ── Partial delivery: quantity actually delivered on a BL ──
        "ALTER TABLE bons_livraison ADD COLUMN IF NOT EXISTS quantite_livree NUMERIC(15,3)",
        # ── Split-on-partial: each BL carries its own target qty + link to the BL it split from ──
        "ALTER TABLE bons_livraison ADD COLUMN IF NOT EXISTS quantite NUMERIC(15,3)",
        "ALTER TABLE bons_livraison ADD COLUMN IF NOT EXISTS parent_bl_id INTEGER REFERENCES bons_livraison(id) ON DELETE SET NULL",
        # ── Cash receipts (encaissements espèces) against sales invoices ──
        """CREATE TABLE IF NOT EXISTS encaissements_especes (
            id SERIAL PRIMARY KEY,
            numero VARCHAR(50) NOT NULL UNIQUE,
            montant NUMERIC(15,3) NOT NULL,
            devise VARCHAR(10) DEFAULT 'TND',
            client_id INTEGER REFERENCES clients(id) ON DELETE SET NULL,
            facture_id INTEGER REFERENCES factures(id) ON DELETE CASCADE,
            date_recu DATE NOT NULL DEFAULT CURRENT_DATE,
            notes TEXT,
            created_by INTEGER,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )""",
        "CREATE INDEX IF NOT EXISTS idx_esp_facture ON encaissements_especes(facture_id)",
        "CREATE INDEX IF NOT EXISTS idx_esp_client ON encaissements_especes(client_id)",
        # ── Unified incoming payments + allocation/lettrage (SAP FI-AR style) ──
        # One payment (any method) can be cleared against many invoices; an
        # invoice can be cleared by many payments; unallocated amount = avance.
        """CREATE TABLE IF NOT EXISTS encaissements (
            id SERIAL PRIMARY KEY,
            numero VARCHAR(50) NOT NULL UNIQUE,
            methode VARCHAR(20) NOT NULL DEFAULT 'VIREMENT',  -- VIREMENT, CHEQUE, ESPECES, TRAITE
            montant NUMERIC(15,3) NOT NULL,
            devise VARCHAR(10) DEFAULT 'TND',
            client_id INTEGER REFERENCES clients(id) ON DELETE SET NULL,
            date_paiement DATE NOT NULL DEFAULT CURRENT_DATE,
            banque VARCHAR(255),
            reference VARCHAR(160),
            statut VARCHAR(20) NOT NULL DEFAULT 'RECU',       -- RECU, ENCAISSE, REFUSE, ANNULE
            rapproche BOOLEAN NOT NULL DEFAULT FALSE,
            date_rapprochement DATE,
            notes TEXT,
            created_by INTEGER,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )""",
        """CREATE TABLE IF NOT EXISTS encaissement_affectations (
            id SERIAL PRIMARY KEY,
            encaissement_id INTEGER NOT NULL REFERENCES encaissements(id) ON DELETE CASCADE,
            facture_id INTEGER NOT NULL REFERENCES factures(id) ON DELETE CASCADE,
            montant_affecte NUMERIC(15,3) NOT NULL DEFAULT 0,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )""",
        "CREATE INDEX IF NOT EXISTS idx_enc_client ON encaissements(client_id)",
        "CREATE INDEX IF NOT EXISTS idx_enc_statut ON encaissements(statut)",
        "CREATE INDEX IF NOT EXISTS idx_affect_enc ON encaissement_affectations(encaissement_id)",
        "CREATE INDEX IF NOT EXISTS idx_affect_facture ON encaissement_affectations(facture_id)",
        # ── Dunning / relances (collection reminders) ──
        """CREATE TABLE IF NOT EXISTS relances (
            id SERIAL PRIMARY KEY,
            client_id INTEGER REFERENCES clients(id) ON DELETE CASCADE,
            facture_id INTEGER REFERENCES factures(id) ON DELETE SET NULL,
            niveau INTEGER NOT NULL DEFAULT 1,                -- 1 Rappel, 2 Relance, 3 Mise en demeure, 4 Contentieux
            canal VARCHAR(20) DEFAULT 'EMAIL',                -- EMAIL, TELEPHONE, COURRIER
            montant_du NUMERIC(15,3),
            notes TEXT,
            created_by INTEGER,
            date_relance DATE NOT NULL DEFAULT CURRENT_DATE,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )""",
        "CREATE INDEX IF NOT EXISTS idx_relances_client ON relances(client_id)",
        # ── Link Trésorerie instruments back to a unified payment (mirror) ──
        "ALTER TABLE cheques ADD COLUMN IF NOT EXISTS encaissement_id INTEGER REFERENCES encaissements(id) ON DELETE CASCADE",
        "ALTER TABLE lettres_change ADD COLUMN IF NOT EXISTS encaissement_id INTEGER REFERENCES encaissements(id) ON DELETE CASCADE",
        # ── Flag auto-generated (OF-first) orders so their amount can resync ──
        "ALTER TABLE commandes_client ADD COLUMN IF NOT EXISTS auto_from_of BOOLEAN DEFAULT FALSE",
        "UPDATE commandes_client SET auto_from_of=TRUE WHERE devis_id IS NULL AND auto_from_of IS NOT TRUE AND notes LIKE 'Commande générée automatiquement depuis%'",
        # ── Due date on payment instruments (post-dated chèques / traites) ──
        "ALTER TABLE encaissements ADD COLUMN IF NOT EXISTS date_echeance DATE",
        "ALTER TABLE cheques ADD COLUMN IF NOT EXISTS date_echeance DATE",
        "ALTER TABLE lettres_change ADD COLUMN IF NOT EXISTS date_echeance DATE",
        # ── Échéanciers (client payment-installment plans) ──
        # A plan splits a client's outstanding balance into scheduled lines, each
        # with its own due date and instrument (mixed allowed). Lines are PLANIFIE
        # and do NOT count toward invoices until "encaissé" — at which point a line
        # materialises into a real encaissement (allocated FIFO across the plan's
        # invoices), reusing the existing AR engine so tracking is identical.
        """CREATE TABLE IF NOT EXISTS echeanciers (
            id SERIAL PRIMARY KEY,
            numero VARCHAR(50) NOT NULL UNIQUE,
            client_id INTEGER REFERENCES clients(id) ON DELETE SET NULL,
            client_nom VARCHAR(255),
            montant_total NUMERIC(15,3) NOT NULL DEFAULT 0,
            nb_echeances INTEGER NOT NULL DEFAULT 0,
            premiere_echeance DATE,
            periode_mois INTEGER NOT NULL DEFAULT 1,
            acompte NUMERIC(15,3) NOT NULL DEFAULT 0,
            statut VARCHAR(20) NOT NULL DEFAULT 'EN_COURS',  -- EN_COURS, SOLDE, ANNULE
            notes TEXT,
            created_by INTEGER,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )""",
        """CREATE TABLE IF NOT EXISTS echeancier_lignes (
            id SERIAL PRIMARY KEY,
            echeancier_id INTEGER NOT NULL REFERENCES echeanciers(id) ON DELETE CASCADE,
            rang INTEGER NOT NULL DEFAULT 1,
            date_echeance DATE NOT NULL,
            montant NUMERIC(15,3) NOT NULL DEFAULT 0,
            instrument VARCHAR(20) NOT NULL DEFAULT 'TRAITE',  -- TRAITE, CHEQUE, VIREMENT, ESPECES
            reference VARCHAR(160),                            -- bank traite/chèque number (manual)
            banque VARCHAR(255),
            statut VARCHAR(20) NOT NULL DEFAULT 'PLANIFIE',    -- PLANIFIE, ENCAISSE, REFUSE, ANNULE
            encaissement_id INTEGER REFERENCES encaissements(id) ON DELETE SET NULL,
            notes TEXT,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )""",
        """CREATE TABLE IF NOT EXISTS echeancier_factures (
            id SERIAL PRIMARY KEY,
            echeancier_id INTEGER NOT NULL REFERENCES echeanciers(id) ON DELETE CASCADE,
            facture_id INTEGER NOT NULL REFERENCES factures(id) ON DELETE CASCADE
        )""",
        "CREATE INDEX IF NOT EXISTS idx_echeanciers_client ON echeanciers(client_id)",
        "CREATE INDEX IF NOT EXISTS idx_echeanciers_statut ON echeanciers(statut)",
        "CREATE INDEX IF NOT EXISTS idx_ech_lignes_ech ON echeancier_lignes(echeancier_id)",
        "CREATE INDEX IF NOT EXISTS idx_ech_lignes_statut ON echeancier_lignes(statut)",
        "CREATE INDEX IF NOT EXISTS idx_ech_factures_ech ON echeancier_factures(echeancier_id)",
        "CREATE INDEX IF NOT EXISTS idx_ech_factures_fac ON echeancier_factures(facture_id)",
        # ── Approval limits (value-level authorization) ──
        # Max amount a role may approve per document type. No row / NULL = unlimited.
        # Enforced by routes.authz.check_approval_authority on approval actions.
        # societe_id is forward-compat for future multi-company scoping.
        """CREATE TABLE IF NOT EXISTS approval_limits (
            id SERIAL PRIMARY KEY,
            societe_id INTEGER,
            role VARCHAR(40) NOT NULL,
            document_type VARCHAR(30) NOT NULL,
            max_amount NUMERIC(15,3),
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            UNIQUE (role, document_type)
        )""",
        "CREATE INDEX IF NOT EXISTS idx_approval_limits_role ON approval_limits(role)",
        # ── Approval workflow (park → approve) ──
        # When an action exceeds a role's ceiling (approval_limits) it is parked
        # here as PENDING instead of being hard-blocked; a manager approves/rejects.
        # An APPROVED request authorises the original action once (then CONSUMED).
        """CREATE TABLE IF NOT EXISTS approval_requests (
            id SERIAL PRIMARY KEY,
            societe_id INTEGER,
            document_type VARCHAR(30) NOT NULL,
            document_id INTEGER NOT NULL,
            document_numero VARCHAR(50),
            action VARCHAR(60) NOT NULL DEFAULT 'VALIDATE',
            amount NUMERIC(15,3),
            statut VARCHAR(20) NOT NULL DEFAULT 'PENDING',  -- PENDING, APPROVED, REJECTED, CONSUMED
            requested_by INTEGER, requested_by_nom VARCHAR(160), requested_role VARCHAR(40),
            decided_by INTEGER, decided_by_nom VARCHAR(160), decided_at TIMESTAMP,
            motif TEXT,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )""",
        "CREATE INDEX IF NOT EXISTS idx_approval_req_statut ON approval_requests(statut)",
        "CREATE INDEX IF NOT EXISTS idx_approval_req_doc ON approval_requests(document_type, document_id)",
        # ── Stock foundation: shared quant model (warehouse → bin → quant) ──
        # Additive: existing materiaux.stock_actuel / mouvements_stock stay the source
        # of truth for now; quants give a per-location/lot breakdown that ATP, WM and
        # batch/serial build on. The backfill below seeds a default warehouse+bin from
        # current stock so nothing breaks. societe_id is forward-compat (multi-company).
        """CREATE TABLE IF NOT EXISTS warehouses (
            id SERIAL PRIMARY KEY,
            societe_id INTEGER,
            code VARCHAR(40) NOT NULL UNIQUE,
            nom VARCHAR(160) NOT NULL,
            adresse TEXT,
            is_default BOOLEAN NOT NULL DEFAULT FALSE,
            actif BOOLEAN NOT NULL DEFAULT TRUE,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )""",
        """CREATE TABLE IF NOT EXISTS bins (
            id SERIAL PRIMARY KEY,
            warehouse_id INTEGER NOT NULL REFERENCES warehouses(id) ON DELETE CASCADE,
            code VARCHAR(40) NOT NULL,
            zone VARCHAR(40),
            description VARCHAR(200),
            actif BOOLEAN NOT NULL DEFAULT TRUE,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            UNIQUE (warehouse_id, code)
        )""",
        """CREATE TABLE IF NOT EXISTS stock_quants (
            id BIGSERIAL PRIMARY KEY,
            materiau_id BIGINT NOT NULL REFERENCES materiaux(id) ON DELETE CASCADE,
            warehouse_id INTEGER NOT NULL REFERENCES warehouses(id) ON DELETE CASCADE,
            bin_id INTEGER REFERENCES bins(id) ON DELETE SET NULL,
            lot_number VARCHAR(100),
            serial_number VARCHAR(100),
            quantity DECIMAL(14,3) NOT NULL DEFAULT 0,
            unit_cost DECIMAL(14,3) NOT NULL DEFAULT 0,
            expires_at DATE,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            UNIQUE (materiau_id, warehouse_id, bin_id, lot_number, serial_number)
        )""",
        "CREATE INDEX IF NOT EXISTS idx_quants_materiau ON stock_quants(materiau_id)",
        "CREATE INDEX IF NOT EXISTS idx_quants_wh ON stock_quants(warehouse_id)",
        "CREATE INDEX IF NOT EXISTS idx_quants_bin ON stock_quants(bin_id)",
        # ── Quant ledger: lot-aware relocations (total-neutral) for traceability ──
        """CREATE TABLE IF NOT EXISTS stock_quant_moves (
            id BIGSERIAL PRIMARY KEY,
            materiau_id BIGINT NOT NULL REFERENCES materiaux(id) ON DELETE CASCADE,
            type VARCHAR(20) NOT NULL DEFAULT 'TRANSFER',
            from_warehouse_id INTEGER, from_bin_id INTEGER, from_lot VARCHAR(100), from_serial VARCHAR(100),
            to_warehouse_id INTEGER, to_bin_id INTEGER, to_lot VARCHAR(100), to_serial VARCHAR(100),
            quantity DECIMAL(14,3) NOT NULL,
            unit_cost DECIMAL(14,3),
            reference VARCHAR(120),
            user_id INTEGER, user_nom VARCHAR(160),
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )""",
        "CREATE INDEX IF NOT EXISTS idx_qmoves_materiau ON stock_quant_moves(materiau_id)",
        "CREATE INDEX IF NOT EXISTS idx_qmoves_to_lot ON stock_quant_moves(to_lot)",
        "CREATE INDEX IF NOT EXISTS idx_qmoves_from_lot ON stock_quant_moves(from_lot)",
        # ── MRP inputs: reorder point / qty on materials (idempotent) ──
        "ALTER TABLE materiaux ADD COLUMN IF NOT EXISTS reorder_point DECIMAL(12,2) NOT NULL DEFAULT 0",
        "ALTER TABLE materiaux ADD COLUMN IF NOT EXISTS reorder_qty DECIMAL(12,2) NOT NULL DEFAULT 0",
        # MRP→DA: optional intended supplier captured when a DA is generated from MRP
        "ALTER TABLE demandes_achat ADD COLUMN IF NOT EXISTS fournisseur_id INTEGER REFERENCES fournisseurs(id) ON DELETE SET NULL",
        # Purchase invoice stores the supplier name snapshot (create_fa writes it)
        "ALTER TABLE factures_achat ADD COLUMN IF NOT EXISTS fournisseur VARCHAR(255)",
        # fournisseur_id is meaningless for OF-based (sales) factures and may be NULL on the BC — relax NOT NULL
        "ALTER TABLE factures_achat ALTER COLUMN fournisseur_id DROP NOT NULL",
        # Direct (non-BC) purchase invoices: expense category + allow manual lines (no BC ligne)
        "ALTER TABLE factures_achat ADD COLUMN IF NOT EXISTS categorie VARCHAR(50)",
        # Cash-flow: actual payment date of a supplier invoice (stamped when marked PAYEE)
        "ALTER TABLE factures_achat ADD COLUMN IF NOT EXISTS date_paiement DATE",
        # Link a supplier bill-of-exchange (traite) to the FA it settles → avoids double-counting in cash-flow
        "ALTER TABLE lettres_change ADD COLUMN IF NOT EXISTS fa_id INTEGER REFERENCES factures_achat(id) ON DELETE SET NULL",
        "CREATE INDEX IF NOT EXISTS idx_lettres_fa_id ON lettres_change(fa_id)",
        "ALTER TABLE factures_achat ALTER COLUMN bc_id DROP NOT NULL",
        "ALTER TABLE fa_lignes ALTER COLUMN bc_ligne_id DROP NOT NULL",
        # Scanned supplier-invoice attachments for FAs
        """CREATE TABLE IF NOT EXISTS fa_files (
            id            SERIAL PRIMARY KEY,
            fa_id         INTEGER NOT NULL REFERENCES factures_achat(id) ON DELETE CASCADE,
            filename      TEXT    NOT NULL,
            content_type  TEXT    NOT NULL DEFAULT 'application/octet-stream',
            file_data     TEXT    NOT NULL,
            file_size     INTEGER DEFAULT 0,
            uploaded_at   TIMESTAMP DEFAULT NOW()
        )""",
        # ── Idempotent backfill (safe to run on every startup) ──
        """INSERT INTO warehouses (code, nom, is_default)
           SELECT 'PRINCIPAL', 'Entrepôt principal', TRUE
           WHERE NOT EXISTS (SELECT 1 FROM warehouses)""",
        """INSERT INTO bins (warehouse_id, code, zone)
           SELECT w.id, 'DEFAUT', 'GENERAL' FROM warehouses w
           WHERE w.is_default = TRUE
             AND NOT EXISTS (SELECT 1 FROM bins b WHERE b.warehouse_id = w.id AND b.code = 'DEFAUT')""",
        """INSERT INTO stock_quants (materiau_id, warehouse_id, bin_id, quantity, unit_cost)
           SELECT m.id, w.id, b.id, m.stock_actuel, COALESCE(m.prix_unitaire, 0)
           FROM materiaux m
           JOIN warehouses w ON w.is_default = TRUE
           JOIN bins b ON b.warehouse_id = w.id AND b.code = 'DEFAUT'
           WHERE COALESCE(m.stock_actuel, 0) <> 0
             AND NOT EXISTS (SELECT 1 FROM stock_quants q WHERE q.materiau_id = m.id)""",
        # ── Pricing procedure: condition records (variant-ready via variant_key) ──
        # Line price = base, then cascading conditions REMISE_VOLUME → REMISE_CLIENT
        # → MAJORATION. Scope NULLs are wildcards; most specific match wins per type.
        """CREATE TABLE IF NOT EXISTS price_conditions (
            id SERIAL PRIMARY KEY,
            societe_id INTEGER,
            condition_type VARCHAR(20) NOT NULL,
            client_id INTEGER REFERENCES clients(id) ON DELETE CASCADE,
            produit_id INTEGER,
            materiau_id INTEGER,
            variant_key VARCHAR(120),
            min_qty DECIMAL(14,3) NOT NULL DEFAULT 0,
            value_type VARCHAR(10) NOT NULL DEFAULT 'PERCENT',
            value DECIMAL(14,3) NOT NULL DEFAULT 0,
            devise VARCHAR(10) DEFAULT 'TND',
            valid_from DATE, valid_to DATE,
            actif BOOLEAN NOT NULL DEFAULT TRUE,
            notes VARCHAR(200),
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )""",
        "CREATE INDEX IF NOT EXISTS idx_pricecond_type ON price_conditions(condition_type)",
        "CREATE INDEX IF NOT EXISTS idx_pricecond_client ON price_conditions(client_id)",
        "CREATE INDEX IF NOT EXISTS idx_pricecond_produit ON price_conditions(produit_id)",
        # ── Variant configuration: characteristics + values (options) ──
        # A configurable product has characteristics (e.g. COULEUR), each with values
        # (ROUGE…). A configuration → a variant_key (ties to pricing) + a price delta
        # + optional extra BOM components (ties to MRP). Additive.
        "ALTER TABLE produits ADD COLUMN IF NOT EXISTS is_configurable BOOLEAN NOT NULL DEFAULT FALSE",
        """CREATE TABLE IF NOT EXISTS product_characteristics (
            id SERIAL PRIMARY KEY,
            produit_id INTEGER NOT NULL,
            code VARCHAR(40) NOT NULL,
            label VARCHAR(120),
            sequence INTEGER NOT NULL DEFAULT 0,
            required BOOLEAN NOT NULL DEFAULT TRUE,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            UNIQUE (produit_id, code)
        )""",
        """CREATE TABLE IF NOT EXISTS characteristic_values (
            id SERIAL PRIMARY KEY,
            characteristic_id INTEGER NOT NULL REFERENCES product_characteristics(id) ON DELETE CASCADE,
            value VARCHAR(80) NOT NULL,
            label VARCHAR(120),
            price_delta DECIMAL(14,3) NOT NULL DEFAULT 0,
            materiau_id INTEGER,
            materiau_qty DECIMAL(14,3) NOT NULL DEFAULT 0,
            sequence INTEGER NOT NULL DEFAULT 0,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )""",
        "CREATE INDEX IF NOT EXISTS idx_pchar_produit ON product_characteristics(produit_id)",
        "CREATE INDEX IF NOT EXISTS idx_cval_char ON characteristic_values(characteristic_id)",
        # ── Variant snapshot on documents (configure-to-order) ──
        # The chosen configuration is captured on the OF / devis line / commande line:
        # variant_key (ties to pricing), the resolved price delta, and the raw
        # selections (for re-display / analytics). No per-variant master data / stock.
        "ALTER TABLE ordres_fabrication ADD COLUMN IF NOT EXISTS variant_key TEXT",
        "ALTER TABLE ordres_fabrication ADD COLUMN IF NOT EXISTS variant_selections JSONB",
        "ALTER TABLE ordres_fabrication ADD COLUMN IF NOT EXISTS variant_price_delta NUMERIC(14,3) NOT NULL DEFAULT 0",
        "ALTER TABLE devis_lignes ADD COLUMN IF NOT EXISTS variant_key TEXT",
        "ALTER TABLE devis_lignes ADD COLUMN IF NOT EXISTS variant_selections JSONB",
        "ALTER TABLE devis_lignes ADD COLUMN IF NOT EXISTS variant_price_delta NUMERIC(14,3) NOT NULL DEFAULT 0",
        "ALTER TABLE commande_client_lignes ADD COLUMN IF NOT EXISTS variant_key TEXT",
        "ALTER TABLE commande_client_lignes ADD COLUMN IF NOT EXISTS variant_selections JSONB",
        "ALTER TABLE commande_client_lignes ADD COLUMN IF NOT EXISTS variant_price_delta NUMERIC(14,3) NOT NULL DEFAULT 0",
        "CREATE INDEX IF NOT EXISTS idx_of_variant_key ON ordres_fabrication(variant_key)",
        # ── Operation labor-cost override (mode + manual rates) ──
        "ALTER TABLE of_operations ADD COLUMN IF NOT EXISTS mode_calcul_mo VARCHAR(20) DEFAULT 'AUTO'",
        "ALTER TABLE of_operations ADD COLUMN IF NOT EXISTS montant_mo_pcs  NUMERIC(12,3)",
        "ALTER TABLE of_operations ADD COLUMN IF NOT EXISTS montant_mo_heure NUMERIC(12,3)",
        # ── Sales from stock (négoce / distribution) ──
        # A product sold from stock points to the stocked article (materiau) it
        # draws from. VAT and FODEC are per product (NULL VAT = company default).
        "ALTER TABLE produits ADD COLUMN IF NOT EXISTS materiau_id BIGINT REFERENCES materiaux(id) ON DELETE SET NULL",
        "ALTER TABLE produits ADD COLUMN IF NOT EXISTS taux_tva NUMERIC(6,3)",
        "ALTER TABLE produits ADD COLUMN IF NOT EXISTS soumis_fodec BOOLEAN NOT NULL DEFAULT TRUE",
        # Lot ledger columns read by FEFO (some deployments lack them)
        "ALTER TABLE mouvements_stock ADD COLUMN IF NOT EXISTS lot_number VARCHAR(100)",
        "ALTER TABLE mouvements_stock ADD COLUMN IF NOT EXISTS unit_cost NUMERIC(14,4)",
        "ALTER TABLE mouvements_stock ADD COLUMN IF NOT EXISTS document_type VARCHAR(30)",
        "ALTER TABLE mouvements_stock ADD COLUMN IF NOT EXISTS document_id BIGINT",
        "ALTER TABLE mouvements_stock ADD COLUMN IF NOT EXISTS reference VARCHAR(120)",
        "ALTER TABLE mouvements_stock ADD COLUMN IF NOT EXISTS date_expiration DATE",
        # A BL is either the delivery of an OF ('OF', legacy) or a sale from stock ('STOCK')
        "ALTER TABLE bons_livraison ADD COLUMN IF NOT EXISTS type_bl VARCHAR(10) NOT NULL DEFAULT 'OF'",
        "ALTER TABLE bons_livraison ADD COLUMN IF NOT EXISTS commande_id INTEGER REFERENCES commandes_client(id) ON DELETE SET NULL",
        "ALTER TABLE bons_livraison ADD COLUMN IF NOT EXISTS facture_id INTEGER REFERENCES factures(id) ON DELETE SET NULL",
        "ALTER TABLE bons_livraison ADD COLUMN IF NOT EXISTS montant_ht NUMERIC(15,3)",
        "ALTER TABLE bons_livraison ADD COLUMN IF NOT EXISTS montant_tva NUMERIC(15,3)",
        "ALTER TABLE bons_livraison ADD COLUMN IF NOT EXISTS montant_ttc NUMERIC(15,3)",
        "ALTER TABLE bons_livraison ADD COLUMN IF NOT EXISTS cout_total NUMERIC(15,3)",
        "ALTER TABLE bons_livraison ADD COLUMN IF NOT EXISTS valide_le TIMESTAMP",
        "ALTER TABLE bons_livraison ADD COLUMN IF NOT EXISTS valide_par INTEGER",
        "CREATE INDEX IF NOT EXISTS idx_bl_commande ON bons_livraison(commande_id)",
        "CREATE INDEX IF NOT EXISTS idx_bl_facture ON bons_livraison(facture_id)",
        "CREATE INDEX IF NOT EXISTS idx_bl_client ON bons_livraison(client_id)",
        """CREATE TABLE IF NOT EXISTS bl_lignes (
            id SERIAL PRIMARY KEY,
            bl_id BIGINT NOT NULL REFERENCES bons_livraison(id) ON DELETE CASCADE,
            commande_ligne_id INTEGER REFERENCES commande_client_lignes(id) ON DELETE SET NULL,
            produit_id BIGINT REFERENCES produits(id) ON DELETE SET NULL,
            materiau_id BIGINT REFERENCES materiaux(id) ON DELETE SET NULL,
            designation VARCHAR(500) NOT NULL,
            unite VARCHAR(20),
            quantite NUMERIC(15,3) NOT NULL DEFAULT 0,
            quantite_livree NUMERIC(15,3),
            prix_unitaire_ht NUMERIC(15,3) NOT NULL DEFAULT 0,
            remise_pct NUMERIC(6,3) NOT NULL DEFAULT 0,
            taux_tva NUMERIC(6,3) NOT NULL DEFAULT 19,
            soumis_fodec BOOLEAN NOT NULL DEFAULT TRUE,
            montant_ht NUMERIC(15,3) NOT NULL DEFAULT 0,
            cout_unitaire NUMERIC(15,4),
            cout_total NUMERIC(15,3),
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )""",
        "CREATE INDEX IF NOT EXISTS idx_bll_bl ON bl_lignes(bl_id)",
        "CREATE INDEX IF NOT EXISTS idx_bll_cmd_ligne ON bl_lignes(commande_ligne_id)",
        # Lots picked for a delivered BL line (FEFO or chosen); one stock movement each
        """CREATE TABLE IF NOT EXISTS bl_ligne_lots (
            id SERIAL PRIMARY KEY,
            bl_ligne_id INTEGER NOT NULL REFERENCES bl_lignes(id) ON DELETE CASCADE,
            materiau_id BIGINT NOT NULL REFERENCES materiaux(id),
            lot_numero VARCHAR(64),
            date_expiration DATE,
            quantite NUMERIC(15,3) NOT NULL,
            unit_cost NUMERIC(15,4) NOT NULL DEFAULT 0,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )""",
        "CREATE INDEX IF NOT EXISTS idx_blll_ligne ON bl_ligne_lots(bl_ligne_id)",
        # Invoice lines (an invoice built from one or several BLs; VAT per line)
        "ALTER TABLE factures ADD COLUMN IF NOT EXISTS source VARCHAR(10) NOT NULL DEFAULT 'OF'",
        """CREATE TABLE IF NOT EXISTS facture_lignes (
            id SERIAL PRIMARY KEY,
            facture_id INTEGER NOT NULL REFERENCES factures(id) ON DELETE CASCADE,
            bl_id BIGINT REFERENCES bons_livraison(id) ON DELETE SET NULL,
            bl_ligne_id INTEGER REFERENCES bl_lignes(id) ON DELETE SET NULL,
            produit_id BIGINT REFERENCES produits(id) ON DELETE SET NULL,
            designation VARCHAR(500) NOT NULL,
            unite VARCHAR(20),
            quantite NUMERIC(15,3) NOT NULL DEFAULT 0,
            prix_unitaire_ht NUMERIC(15,3) NOT NULL DEFAULT 0,
            remise_pct NUMERIC(6,3) NOT NULL DEFAULT 0,
            montant_ht NUMERIC(15,3) NOT NULL DEFAULT 0,
            soumis_fodec BOOLEAN NOT NULL DEFAULT TRUE,
            montant_fodec NUMERIC(15,3) NOT NULL DEFAULT 0,
            taux_tva NUMERIC(6,3) NOT NULL DEFAULT 19,
            montant_tva NUMERIC(15,3) NOT NULL DEFAULT 0,
            montant_ttc NUMERIC(15,3) NOT NULL DEFAULT 0
        )""",
        "CREATE INDEX IF NOT EXISTS idx_facl_facture ON facture_lignes(facture_id)",
        "CREATE INDEX IF NOT EXISTS idx_facl_bl ON facture_lignes(bl_id)",
        # ── Customer side: credit limit, withholding, terms; invoice settlement breakdown ──
        "ALTER TABLE clients ADD COLUMN IF NOT EXISTS plafond_credit NUMERIC(15,3)",
        "ALTER TABLE clients ADD COLUMN IF NOT EXISTS soumis_retenue BOOLEAN NOT NULL DEFAULT FALSE",
        "ALTER TABLE clients ADD COLUMN IF NOT EXISTS delai_paiement_jours INTEGER",
        # montant_paye = everything that settles the invoice (payments + credit notes +
        # withholding + write-offs); these columns say how much of it is not cash.
        "ALTER TABLE factures ADD COLUMN IF NOT EXISTS montant_avoir NUMERIC(15,3) NOT NULL DEFAULT 0",
        "ALTER TABLE factures ADD COLUMN IF NOT EXISTS montant_retenue NUMERIC(15,3) NOT NULL DEFAULT 0",
        "ALTER TABLE factures ADD COLUMN IF NOT EXISTS montant_abandon NUMERIC(15,3) NOT NULL DEFAULT 0",
        # Credit notes (avoirs clients)
        """CREATE TABLE IF NOT EXISTS avoirs (
            id SERIAL PRIMARY KEY,
            numero VARCHAR(50) NOT NULL UNIQUE,
            facture_id INTEGER NOT NULL REFERENCES factures(id),
            client_id INTEGER REFERENCES clients(id) ON DELETE SET NULL,
            date_avoir DATE NOT NULL DEFAULT CURRENT_DATE,
            motif TEXT NOT NULL,
            montant_ht NUMERIC(15,3) NOT NULL DEFAULT 0,
            montant_fodec NUMERIC(15,3) NOT NULL DEFAULT 0,
            montant_tva NUMERIC(15,3) NOT NULL DEFAULT 0,
            montant_ttc NUMERIC(15,3) NOT NULL DEFAULT 0,
            statut VARCHAR(20) NOT NULL DEFAULT 'VALIDE',
            created_by INTEGER,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            annule_le TIMESTAMP, annule_par INTEGER, annule_motif TEXT
        )""",
        "CREATE INDEX IF NOT EXISTS idx_avoirs_facture ON avoirs(facture_id)",
        "CREATE INDEX IF NOT EXISTS idx_avoirs_client ON avoirs(client_id)",
        """CREATE TABLE IF NOT EXISTS avoir_lignes (
            id SERIAL PRIMARY KEY,
            avoir_id INTEGER NOT NULL REFERENCES avoirs(id) ON DELETE CASCADE,
            facture_ligne_id INTEGER REFERENCES facture_lignes(id) ON DELETE SET NULL,
            produit_id BIGINT, materiau_id BIGINT,
            designation VARCHAR(500) NOT NULL,
            unite VARCHAR(20),
            quantite NUMERIC(15,3) NOT NULL DEFAULT 0,
            prix_unitaire_ht NUMERIC(15,3) NOT NULL DEFAULT 0,
            remise_pct NUMERIC(6,3) NOT NULL DEFAULT 0,
            soumis_fodec BOOLEAN NOT NULL DEFAULT FALSE,
            montant_ht NUMERIC(15,3) NOT NULL DEFAULT 0,
            montant_fodec NUMERIC(15,3) NOT NULL DEFAULT 0,
            taux_tva NUMERIC(6,3) NOT NULL DEFAULT 0,
            montant_tva NUMERIC(15,3) NOT NULL DEFAULT 0,
            montant_ttc NUMERIC(15,3) NOT NULL DEFAULT 0,
            action_stock VARCHAR(10) NOT NULL DEFAULT 'AUCUN',
            cout_total NUMERIC(15,3)
        )""",
        "CREATE INDEX IF NOT EXISTS idx_avl_avoir ON avoir_lignes(avoir_id)",
        "CREATE INDEX IF NOT EXISTS idx_avl_fl ON avoir_lignes(facture_ligne_id)",
        """CREATE TABLE IF NOT EXISTS avoir_ligne_lots (
            id SERIAL PRIMARY KEY,
            avoir_ligne_id INTEGER NOT NULL REFERENCES avoir_lignes(id) ON DELETE CASCADE,
            materiau_id BIGINT NOT NULL,
            lot_numero VARCHAR(64),
            date_expiration DATE,
            quantite NUMERIC(15,3) NOT NULL,
            unit_cost NUMERIC(15,4) NOT NULL DEFAULT 0
        )""",
        """CREATE TABLE IF NOT EXISTS avoir_affectations (
            id SERIAL PRIMARY KEY,
            avoir_id INTEGER NOT NULL REFERENCES avoirs(id) ON DELETE CASCADE,
            facture_id INTEGER NOT NULL REFERENCES factures(id) ON DELETE CASCADE,
            montant NUMERIC(15,3) NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )""",
        "CREATE INDEX IF NOT EXISTS idx_avaff_facture ON avoir_affectations(facture_id)",
        "CREATE INDEX IF NOT EXISTS idx_avaff_avoir ON avoir_affectations(avoir_id)",
        # Withholding tax made by the customer (retenue à la source) + its certificate
        """CREATE TABLE IF NOT EXISTS retenues_clients (
            id SERIAL PRIMARY KEY,
            facture_id INTEGER NOT NULL REFERENCES factures(id) ON DELETE CASCADE,
            client_id INTEGER REFERENCES clients(id) ON DELETE SET NULL,
            taux NUMERIC(6,3) NOT NULL,
            base NUMERIC(15,3) NOT NULL,
            montant NUMERIC(15,3) NOT NULL,
            numero_certificat VARCHAR(80),
            date_certificat DATE,
            statut VARCHAR(20) NOT NULL DEFAULT 'ATTENDU',
            notes TEXT,
            created_by INTEGER,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )""",
        "CREATE INDEX IF NOT EXISTS idx_ret_facture ON retenues_clients(facture_id)",
        # Write-off of what is left on an invoice (abandon de créance), with its reason
        """CREATE TABLE IF NOT EXISTS abandons_creances (
            id SERIAL PRIMARY KEY,
            numero VARCHAR(50) NOT NULL UNIQUE,
            facture_id INTEGER NOT NULL REFERENCES factures(id) ON DELETE CASCADE,
            client_id INTEGER REFERENCES clients(id) ON DELETE SET NULL,
            montant NUMERIC(15,3) NOT NULL,
            motif TEXT NOT NULL,
            statut VARCHAR(20) NOT NULL DEFAULT 'VALIDE',
            created_by INTEGER,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )""",
        "CREATE INDEX IF NOT EXISTS idx_aband_facture ON abandons_creances(facture_id)",
        # Money given back to a customer from a credit note or an advance
        """CREATE TABLE IF NOT EXISTS remboursements_clients (
            id SERIAL PRIMARY KEY,
            numero VARCHAR(50) NOT NULL UNIQUE,
            client_id INTEGER REFERENCES clients(id) ON DELETE SET NULL,
            avoir_id INTEGER REFERENCES avoirs(id),
            encaissement_id INTEGER REFERENCES encaissements(id),
            montant NUMERIC(15,3) NOT NULL,
            methode VARCHAR(20) NOT NULL DEFAULT 'VIREMENT',
            date_remboursement DATE NOT NULL DEFAULT CURRENT_DATE,
            reference VARCHAR(160),
            notes TEXT,
            statut VARCHAR(20) NOT NULL DEFAULT 'VALIDE',
            created_by INTEGER,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )""",
        "CREATE INDEX IF NOT EXISTS idx_remb_client ON remboursements_clients(client_id)",
        # ── Supplier side (step 3) ──
        # Supplier terms: payment delay, default VAT, withholding SOFEM makes on its payments
        "ALTER TABLE fournisseurs ADD COLUMN IF NOT EXISTS matricule_fiscal VARCHAR(50)",
        "ALTER TABLE fournisseurs ADD COLUMN IF NOT EXISTS delai_paiement_jours INTEGER",
        "ALTER TABLE fournisseurs ADD COLUMN IF NOT EXISTS tva_defaut NUMERIC(6,3)",
        "ALTER TABLE fournisseurs ADD COLUMN IF NOT EXISTS soumis_retenue BOOLEAN NOT NULL DEFAULT FALSE",
        "ALTER TABLE fournisseurs ADD COLUMN IF NOT EXISTS taux_retenue NUMERIC(6,3)",
        # Supplier invoices: millimes, due date, the supplier's own number and paper total,
        # what settles them (payments, credit notes, withholding)
        "ALTER TABLE factures_achat ALTER COLUMN montant_ht TYPE NUMERIC(15,3)",
        "ALTER TABLE factures_achat ALTER COLUMN montant_tva TYPE NUMERIC(15,3)",
        "ALTER TABLE factures_achat ALTER COLUMN montant_ttc TYPE NUMERIC(15,3)",
        "ALTER TABLE fa_lignes ALTER COLUMN montant TYPE NUMERIC(15,3)",
        "ALTER TABLE fa_lignes ALTER COLUMN quantite TYPE NUMERIC(15,3)",
        "ALTER TABLE factures_achat ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP",
        "ALTER TABLE factures_achat ADD COLUMN IF NOT EXISTS source VARCHAR(10) NOT NULL DEFAULT 'BC'",
        "ALTER TABLE factures_achat ADD COLUMN IF NOT EXISTS date_echeance DATE",
        "ALTER TABLE factures_achat ADD COLUMN IF NOT EXISTS numero_fournisseur VARCHAR(80)",
        "ALTER TABLE factures_achat ADD COLUMN IF NOT EXISTS montant_papier NUMERIC(15,3)",
        "ALTER TABLE factures_achat ADD COLUMN IF NOT EXISTS timbre NUMERIC(15,3) NOT NULL DEFAULT 0",
        "ALTER TABLE factures_achat ADD COLUMN IF NOT EXISTS montant_paye NUMERIC(15,3) NOT NULL DEFAULT 0",
        "ALTER TABLE factures_achat ADD COLUMN IF NOT EXISTS montant_avoir NUMERIC(15,3) NOT NULL DEFAULT 0",
        "ALTER TABLE factures_achat ADD COLUMN IF NOT EXISTS montant_retenue NUMERIC(15,3) NOT NULL DEFAULT 0",
        "ALTER TABLE fa_lignes ADD COLUMN IF NOT EXISTS br_ligne_id BIGINT",
        "ALTER TABLE fa_lignes ADD COLUMN IF NOT EXISTS materiau_id BIGINT",
        "ALTER TABLE fa_lignes ADD COLUMN IF NOT EXISTS taux_tva NUMERIC(6,3)",
        "ALTER TABLE fa_lignes ADD COLUMN IF NOT EXISTS montant_tva NUMERIC(15,3)",
        # A reception is invoiced at most once; a contested one is not invoiced
        "ALTER TABLE bons_reception ADD COLUMN IF NOT EXISTS fa_id BIGINT REFERENCES factures_achat(id) ON DELETE SET NULL",
        "ALTER TABLE bons_reception ADD COLUMN IF NOT EXISTS litige BOOLEAN NOT NULL DEFAULT FALSE",
        "ALTER TABLE bons_reception ADD COLUMN IF NOT EXISTS litige_motif TEXT",
        "ALTER TABLE bons_reception ADD COLUMN IF NOT EXISTS litige_le TIMESTAMP",
        "CREATE INDEX IF NOT EXISTS idx_br_fa ON bons_reception(fa_id)",
        # Supplier payments: several means, split over several invoices
        """CREATE TABLE IF NOT EXISTS paiements_fournisseurs (
            id SERIAL PRIMARY KEY,
            numero VARCHAR(50) NOT NULL UNIQUE,
            fournisseur_id BIGINT REFERENCES fournisseurs(id) ON DELETE SET NULL,
            date_paiement DATE NOT NULL DEFAULT CURRENT_DATE,
            montant_total NUMERIC(15,3) NOT NULL,
            statut VARCHAR(20) NOT NULL DEFAULT 'VALIDE',
            notes TEXT,
            created_by INTEGER,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            annule_motif TEXT
        )""",
        "CREATE INDEX IF NOT EXISTS idx_pf_fournisseur ON paiements_fournisseurs(fournisseur_id)",
        """CREATE TABLE IF NOT EXISTS paiement_fournisseur_lignes (
            id SERIAL PRIMARY KEY,
            paiement_id INTEGER NOT NULL REFERENCES paiements_fournisseurs(id) ON DELETE CASCADE,
            methode VARCHAR(20) NOT NULL,
            montant NUMERIC(15,3) NOT NULL,
            reference VARCHAR(160),
            banque VARCHAR(160),
            date_echeance DATE,
            -- effets (CHEQUE/TRAITE): EMIS → DEBITE | REJETE ; others DEBITE ; RETENUE RETENU
            statut VARCHAR(20) NOT NULL DEFAULT 'DEBITE',
            date_debit DATE,
            motif_rejet TEXT,
            montant_rejete NUMERIC(15,3) NOT NULL DEFAULT 0,
            -- RETENUE: withholding made by SOFEM on this supplier invoice
            fa_id BIGINT REFERENCES factures_achat(id) ON DELETE SET NULL,
            taux NUMERIC(6,3),
            base NUMERIC(15,3),
            numero_certificat VARCHAR(50)
        )""",
        "CREATE INDEX IF NOT EXISTS idx_pfl_paiement ON paiement_fournisseur_lignes(paiement_id)",
        """CREATE TABLE IF NOT EXISTS paiement_fournisseur_affectations (
            id SERIAL PRIMARY KEY,
            paiement_id INTEGER NOT NULL REFERENCES paiements_fournisseurs(id) ON DELETE CASCADE,
            fa_id BIGINT NOT NULL REFERENCES factures_achat(id) ON DELETE CASCADE,
            montant NUMERIC(15,3) NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )""",
        "CREATE INDEX IF NOT EXISTS idx_pfa_fa ON paiement_fournisseur_affectations(fa_id)",
        # Supplier credit notes (returns / price reductions)
        """CREATE TABLE IF NOT EXISTS avoirs_fournisseurs (
            id SERIAL PRIMARY KEY,
            numero VARCHAR(50) NOT NULL UNIQUE,
            fournisseur_id BIGINT REFERENCES fournisseurs(id) ON DELETE SET NULL,
            fa_id BIGINT REFERENCES factures_achat(id) ON DELETE SET NULL,
            reference_fournisseur VARCHAR(80),
            date_avoir DATE NOT NULL DEFAULT CURRENT_DATE,
            motif TEXT NOT NULL,
            montant_ht NUMERIC(15,3) NOT NULL DEFAULT 0,
            montant_tva NUMERIC(15,3) NOT NULL DEFAULT 0,
            montant_ttc NUMERIC(15,3) NOT NULL DEFAULT 0,
            statut VARCHAR(20) NOT NULL DEFAULT 'VALIDE',
            created_by INTEGER,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            annule_motif TEXT
        )""",
        """CREATE TABLE IF NOT EXISTS avoir_fournisseur_lignes (
            id SERIAL PRIMARY KEY,
            avoir_id INTEGER NOT NULL REFERENCES avoirs_fournisseurs(id) ON DELETE CASCADE,
            materiau_id BIGINT REFERENCES materiaux(id) ON DELETE SET NULL,
            description VARCHAR(500) NOT NULL,
            quantite NUMERIC(15,3) NOT NULL DEFAULT 0,
            prix_unitaire_ht NUMERIC(15,3) NOT NULL DEFAULT 0,
            taux_tva NUMERIC(6,3) NOT NULL DEFAULT 0,
            montant_ht NUMERIC(15,3) NOT NULL DEFAULT 0,
            montant_tva NUMERIC(15,3) NOT NULL DEFAULT 0,
            action_stock VARCHAR(10) NOT NULL DEFAULT 'AUCUN',
            lot_numero VARCHAR(64),
            unit_cost NUMERIC(15,4)
        )""",
        """CREATE TABLE IF NOT EXISTS avoir_fournisseur_affectations (
            id SERIAL PRIMARY KEY,
            avoir_id INTEGER NOT NULL REFERENCES avoirs_fournisseurs(id) ON DELETE CASCADE,
            fa_id BIGINT NOT NULL REFERENCES factures_achat(id) ON DELETE CASCADE,
            montant NUMERIC(15,3) NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )""",
        "CREATE INDEX IF NOT EXISTS idx_afa_fa ON avoir_fournisseur_affectations(fa_id)",
        # Price requests to several suppliers (RFQ) → offers compared → BCs
        """CREATE TABLE IF NOT EXISTS demandes_prix (
            id SERIAL PRIMARY KEY,
            numero VARCHAR(50) NOT NULL UNIQUE,
            objet VARCHAR(300),
            date_demande DATE NOT NULL DEFAULT CURRENT_DATE,
            date_limite DATE,
            statut VARCHAR(20) NOT NULL DEFAULT 'OUVERTE',
            notes TEXT,
            created_by INTEGER,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )""",
        """CREATE TABLE IF NOT EXISTS demande_prix_lignes (
            id SERIAL PRIMARY KEY,
            dp_id INTEGER NOT NULL REFERENCES demandes_prix(id) ON DELETE CASCADE,
            materiau_id BIGINT REFERENCES materiaux(id) ON DELETE SET NULL,
            description VARCHAR(500) NOT NULL,
            quantite NUMERIC(15,3) NOT NULL,
            unite VARCHAR(20)
        )""",
        """CREATE TABLE IF NOT EXISTS demande_prix_fournisseurs (
            id SERIAL PRIMARY KEY,
            dp_id INTEGER NOT NULL REFERENCES demandes_prix(id) ON DELETE CASCADE,
            fournisseur_id BIGINT NOT NULL REFERENCES fournisseurs(id),
            date_reponse DATE,
            notes TEXT,
            UNIQUE (dp_id, fournisseur_id)
        )""",
        """CREATE TABLE IF NOT EXISTS offres_prix (
            id SERIAL PRIMARY KEY,
            dp_id INTEGER NOT NULL REFERENCES demandes_prix(id) ON DELETE CASCADE,
            ligne_id INTEGER NOT NULL REFERENCES demande_prix_lignes(id) ON DELETE CASCADE,
            fournisseur_id BIGINT NOT NULL REFERENCES fournisseurs(id),
            prix_unitaire NUMERIC(15,3) NOT NULL,
            delai_jours INTEGER,
            notes VARCHAR(300),
            UNIQUE (ligne_id, fournisseur_id)
        )""",
        "ALTER TABLE bons_commande ADD COLUMN IF NOT EXISTS demande_prix_id INTEGER REFERENCES demandes_prix(id) ON DELETE SET NULL",
        # ── Trésorerie (step 4): banks, cash and bank accounts, movement ledger ──
        """CREATE TABLE IF NOT EXISTS banques (
            id SERIAL PRIMARY KEY,
            code VARCHAR(20) NOT NULL UNIQUE,
            nom VARCHAR(160) NOT NULL,
            actif BOOLEAN NOT NULL DEFAULT TRUE
        )""",
        """INSERT INTO banques (code, nom) VALUES
            ('BIAT','Banque Internationale Arabe de Tunisie'), ('STB','Société Tunisienne de Banque'),
            ('BNA','Banque Nationale Agricole'), ('AMEN','Amen Bank'), ('ATTIJARI','Attijari Bank'),
            ('BH','BH Bank'), ('UIB','Union Internationale de Banques'), ('UBCI','UBCI'),
            ('BT','Banque de Tunisie'), ('ATB','Arab Tunisian Bank'), ('ZITOUNA','Banque Zitouna'),
            ('QNB','QNB Tunis'), ('BTK','BTK Bank'), ('WIFAK','Wifak Bank'), ('ALBARAKA','Al Baraka Bank'),
            ('BTE','Banque de Tunisie et des Emirats'), ('CITIBANK','Citibank Tunis'), ('POSTE','La Poste Tunisienne (CCP)')
           ON CONFLICT (code) DO NOTHING""",
        """CREATE TABLE IF NOT EXISTS comptes_tresorerie (
            id SERIAL PRIMARY KEY,
            code VARCHAR(30) NOT NULL UNIQUE,
            nom VARCHAR(160) NOT NULL,
            type VARCHAR(10) NOT NULL,             -- CAISSE | BANQUE
            banque_id INTEGER REFERENCES banques(id) ON DELETE SET NULL,
            rib VARCHAR(40),
            solde_initial NUMERIC(15,3) NOT NULL DEFAULT 0,
            date_ouverture DATE NOT NULL DEFAULT CURRENT_DATE,
            par_defaut BOOLEAN NOT NULL DEFAULT FALSE,  -- default account of its type
            actif BOOLEAN NOT NULL DEFAULT TRUE,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )""",
        """INSERT INTO comptes_tresorerie (code, nom, type, par_defaut)
           SELECT 'CAISSE', 'Caisse principale', 'CAISSE', TRUE
           WHERE NOT EXISTS (SELECT 1 FROM comptes_tresorerie WHERE type='CAISSE')""",
        """INSERT INTO comptes_tresorerie (code, nom, type, par_defaut)
           SELECT 'BANQUE', 'Banque principale', 'BANQUE', TRUE
           WHERE NOT EXISTS (SELECT 1 FROM comptes_tresorerie WHERE type='BANQUE')""",
        # Append-only ledger. Movements derived from payments carry (source_type, source_id, nature):
        # ORIG when money moved, ANNUL for the reversal when the source is cancelled/rejected.
        """CREATE TABLE IF NOT EXISTS mouvements_tresorerie (
            id SERIAL PRIMARY KEY,
            compte_id INTEGER NOT NULL REFERENCES comptes_tresorerie(id),
            date_mvt DATE NOT NULL,
            sens VARCHAR(7) NOT NULL,              -- ENTREE | SORTIE
            montant NUMERIC(15,3) NOT NULL CHECK (montant >= 0),
            libelle VARCHAR(300),
            tiers VARCHAR(200),
            reference VARCHAR(120),
            categorie VARCHAR(30),                 -- REGLEMENT_CLIENT, REGLEMENT_FOURNISSEUR, VIREMENT, FRAIS_BANCAIRES, ECART_CAISSE…
            source_type VARCHAR(30),
            source_id INTEGER,
            nature VARCHAR(5) NOT NULL DEFAULT 'ORIG',
            contrepasse_de INTEGER REFERENCES mouvements_tresorerie(id),
            rapproche BOOLEAN NOT NULL DEFAULT FALSE,
            date_rapprochement DATE,
            created_by INTEGER,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )""",
        "CREATE UNIQUE INDEX IF NOT EXISTS uq_mvt_source ON mouvements_tresorerie(source_type, source_id, nature) WHERE source_type IS NOT NULL",
        "CREATE INDEX IF NOT EXISTS idx_mvt_compte_date ON mouvements_tresorerie(compte_id, date_mvt)",
        # The account money went to/came from, when known at entry (else the default of its type)
        "ALTER TABLE encaissements ADD COLUMN IF NOT EXISTS compte_id INTEGER REFERENCES comptes_tresorerie(id)",
        "ALTER TABLE encaissements_especes ADD COLUMN IF NOT EXISTS compte_id INTEGER REFERENCES comptes_tresorerie(id)",
        "ALTER TABLE cheques ADD COLUMN IF NOT EXISTS compte_id INTEGER REFERENCES comptes_tresorerie(id)",
        "ALTER TABLE lettres_change ADD COLUMN IF NOT EXISTS compte_id INTEGER REFERENCES comptes_tresorerie(id)",
        "ALTER TABLE batch_soumissions ADD COLUMN IF NOT EXISTS compte_id INTEGER REFERENCES comptes_tresorerie(id)",
        "ALTER TABLE remboursements_clients ADD COLUMN IF NOT EXISTS compte_id INTEGER REFERENCES comptes_tresorerie(id)",
        "ALTER TABLE paiement_fournisseur_lignes ADD COLUMN IF NOT EXISTS compte_id INTEGER REFERENCES comptes_tresorerie(id)",
        """CREATE TABLE IF NOT EXISTS virements_internes (
            id SERIAL PRIMARY KEY,
            numero VARCHAR(50) NOT NULL UNIQUE,
            type VARCHAR(12) NOT NULL,             -- VERSEMENT (caisse→banque) | RETRAIT | VIREMENT
            compte_source_id INTEGER NOT NULL REFERENCES comptes_tresorerie(id),
            compte_dest_id INTEGER NOT NULL REFERENCES comptes_tresorerie(id),
            montant NUMERIC(15,3) NOT NULL,
            date_virement DATE NOT NULL,
            reference VARCHAR(120),
            libelle VARCHAR(300),
            statut VARCHAR(10) NOT NULL DEFAULT 'VALIDE',
            created_by INTEGER,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )""",
        # Cash count (arrêté de caisse): counted vs book balance; the gap is posted
        """CREATE TABLE IF NOT EXISTS arretes_caisse (
            id SERIAL PRIMARY KEY,
            numero VARCHAR(50) NOT NULL UNIQUE,
            compte_id INTEGER NOT NULL REFERENCES comptes_tresorerie(id),
            date_arrete DATE NOT NULL,
            solde_theorique NUMERIC(15,3) NOT NULL,
            montant_compte NUMERIC(15,3) NOT NULL,
            ecart NUMERIC(15,3) NOT NULL,
            billetage JSONB,
            justification TEXT,
            mouvement_id INTEGER REFERENCES mouvements_tresorerie(id),
            created_by INTEGER,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )""",
        # Bank statement lines imported for matching (rapprochement bancaire)
        """CREATE TABLE IF NOT EXISTS releve_bancaire_lignes (
            id SERIAL PRIMARY KEY,
            compte_id INTEGER NOT NULL REFERENCES comptes_tresorerie(id),
            date_operation DATE NOT NULL,
            libelle VARCHAR(300),
            montant NUMERIC(15,3) NOT NULL,        -- + credit, − debit
            mouvement_id INTEGER REFERENCES mouvements_tresorerie(id),
            import_lot VARCHAR(40),
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )""",
        "CREATE INDEX IF NOT EXISTS idx_rbl_compte ON releve_bancaire_lignes(compte_id, date_operation)",
        # ── Charges (step 5): expense categories, expenses with approval, recurring charges ──
        """CREATE TABLE IF NOT EXISTS categories_charges (
            id SERIAL PRIMARY KEY,
            code VARCHAR(30) NOT NULL UNIQUE,
            nom VARCHAR(120) NOT NULL,
            compte_comptable VARCHAR(20),
            tva_deductible BOOLEAN NOT NULL DEFAULT TRUE,
            actif BOOLEAN NOT NULL DEFAULT TRUE
        )""",
        """INSERT INTO categories_charges (code, nom, compte_comptable, tva_deductible) VALUES
            ('LOYER','Loyer et charges locatives','6132',TRUE), ('ELECTRICITE','Électricité (STEG)','6061',TRUE),
            ('EAU','Eau (SONEDE)','6061',TRUE), ('GAZ','Gaz industriel / oxygène / argon','6022',TRUE),
            ('CARBURANT','Carburant','6066',FALSE), ('ENTRETIEN','Entretien et réparation machines','615',TRUE),
            ('SOUS_TRAITANCE','Sous-traitance (galvanisation, peinture, découpe…)','604',TRUE),
            ('TRANSPORT','Transport et livraison','624',TRUE), ('TELECOM','Téléphone et internet','626',TRUE),
            ('ASSURANCE','Assurances','616',FALSE), ('HONORAIRES','Honoraires (comptable, avocat…)','622',TRUE),
            ('FOURNITURES','Fournitures de bureau et petit outillage','6064',TRUE),
            ('EPI','Équipements de protection (EPI)','6068',TRUE), ('IMPOTS','Impôts et taxes','63',FALSE),
            ('FRAIS_BANCAIRES','Frais bancaires','627',FALSE), ('DIVERS','Divers','658',TRUE)
           ON CONFLICT (code) DO NOTHING""",
        """CREATE TABLE IF NOT EXISTS charges_recurrentes (
            id SERIAL PRIMARY KEY,
            libelle VARCHAR(300) NOT NULL,
            categorie_id INTEGER NOT NULL REFERENCES categories_charges(id),
            fournisseur_id BIGINT REFERENCES fournisseurs(id) ON DELETE SET NULL,
            fournisseur_nom VARCHAR(200),
            montant_ht NUMERIC(15,3) NOT NULL,
            taux_tva NUMERIC(6,3) NOT NULL DEFAULT 0,
            jour_echeance INTEGER NOT NULL DEFAULT 5,
            actif BOOLEAN NOT NULL DEFAULT TRUE
        )""",
        """CREATE TABLE IF NOT EXISTS charges (
            id SERIAL PRIMARY KEY,
            numero VARCHAR(50) NOT NULL UNIQUE,
            date_charge DATE NOT NULL,
            categorie_id INTEGER NOT NULL REFERENCES categories_charges(id),
            fournisseur_id BIGINT REFERENCES fournisseurs(id) ON DELETE SET NULL,
            fournisseur_nom VARCHAR(200),
            libelle VARCHAR(300) NOT NULL,
            numero_piece VARCHAR(80),
            montant_ht NUMERIC(15,3) NOT NULL DEFAULT 0,
            taux_tva NUMERIC(6,3) NOT NULL DEFAULT 0,
            montant_tva NUMERIC(15,3) NOT NULL DEFAULT 0,
            timbre NUMERIC(15,3) NOT NULL DEFAULT 0,
            montant_ttc NUMERIC(15,3) NOT NULL DEFAULT 0,
            of_id BIGINT REFERENCES ordres_fabrication(id) ON DELETE SET NULL,
            machine_id BIGINT REFERENCES machines(id) ON DELETE SET NULL,
            -- BROUILLON → A_APPROUVER → APPROUVEE → PAYEE ; REJETEE ; ANNULEE
            statut VARCHAR(20) NOT NULL DEFAULT 'BROUILLON',
            date_echeance DATE,
            mode_paiement VARCHAR(20),
            compte_id INTEGER REFERENCES comptes_tresorerie(id),
            date_paiement DATE,
            reference_paiement VARCHAR(120),
            approuve_par INTEGER, approuve_le TIMESTAMP, motif_rejet TEXT,
            recurrente_id INTEGER REFERENCES charges_recurrentes(id) ON DELETE SET NULL,
            periode CHAR(7),
            justificatif TEXT, justificatif_nom VARCHAR(200), justificatif_type VARCHAR(80),
            created_by INTEGER,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )""",
        "CREATE INDEX IF NOT EXISTS idx_charges_date ON charges(date_charge)",
        "CREATE INDEX IF NOT EXISTS idx_charges_statut ON charges(statut)",
        "CREATE UNIQUE INDEX IF NOT EXISTS uq_charge_recurrente ON charges(recurrente_id, periode) WHERE recurrente_id IS NOT NULL AND statut <> 'ANNULEE'",
        # ── Payroll: employees, advances, monthly pay ──
        """CREATE TABLE IF NOT EXISTS employes (
            id SERIAL PRIMARY KEY,
            matricule VARCHAR(30) NOT NULL UNIQUE,
            nom VARCHAR(120) NOT NULL,
            prenom VARCHAR(120),
            poste VARCHAR(120),
            operateur_id BIGINT REFERENCES operateurs(id) ON DELETE SET NULL,
            cin VARCHAR(20), cnss VARCHAR(30),
            date_embauche DATE,
            salaire_base NUMERIC(15,3) NOT NULL DEFAULT 0,
            mode_paiement VARCHAR(20) NOT NULL DEFAULT 'VIREMENT',
            rib VARCHAR(40),
            actif BOOLEAN NOT NULL DEFAULT TRUE,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )""",
        """CREATE TABLE IF NOT EXISTS salaires (
            id SERIAL PRIMARY KEY,
            numero VARCHAR(50) NOT NULL UNIQUE,
            employe_id INTEGER NOT NULL REFERENCES employes(id),
            periode CHAR(7) NOT NULL,
            salaire_base NUMERIC(15,3) NOT NULL DEFAULT 0,
            heures_sup NUMERIC(15,3) NOT NULL DEFAULT 0,
            primes NUMERIC(15,3) NOT NULL DEFAULT 0,
            indemnites NUMERIC(15,3) NOT NULL DEFAULT 0,
            absences NUMERIC(15,3) NOT NULL DEFAULT 0,
            brut NUMERIC(15,3) NOT NULL DEFAULT 0,
            cnss_salarie NUMERIC(15,3) NOT NULL DEFAULT 0,
            irpp NUMERIC(15,3) NOT NULL DEFAULT 0,
            autres_retenues NUMERIC(15,3) NOT NULL DEFAULT 0,
            avances NUMERIC(15,3) NOT NULL DEFAULT 0,
            net_a_payer NUMERIC(15,3) NOT NULL DEFAULT 0,
            cnss_patronal NUMERIC(15,3) NOT NULL DEFAULT 0,
            statut VARCHAR(12) NOT NULL DEFAULT 'BROUILLON',   -- BROUILLON → VALIDE → PAYE ; ANNULE
            mode_paiement VARCHAR(20),
            compte_id INTEGER REFERENCES comptes_tresorerie(id),
            date_paiement DATE,
            reference VARCHAR(120),
            notes TEXT,
            created_by INTEGER,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )""",
        "CREATE UNIQUE INDEX IF NOT EXISTS uq_salaire_mois ON salaires(employe_id, periode) WHERE statut <> 'ANNULE'",
        """CREATE TABLE IF NOT EXISTS avances_salaire (
            id SERIAL PRIMARY KEY,
            numero VARCHAR(50) NOT NULL UNIQUE,
            employe_id INTEGER NOT NULL REFERENCES employes(id),
            date_avance DATE NOT NULL,
            montant NUMERIC(15,3) NOT NULL,
            mode_paiement VARCHAR(20) NOT NULL DEFAULT 'ESPECES',
            compte_id INTEGER REFERENCES comptes_tresorerie(id),
            salaire_id INTEGER REFERENCES salaires(id) ON DELETE SET NULL,   -- pay slip it was deducted on
            statut VARCHAR(10) NOT NULL DEFAULT 'VALIDE',
            notes TEXT,
            created_by INTEGER,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )""",
        "ALTER TABLE avances_salaire ADD COLUMN IF NOT EXISTS montant_deduit NUMERIC(15,3) NOT NULL DEFAULT 0",
        """CREATE TABLE IF NOT EXISTS avances_deductions (
            id SERIAL PRIMARY KEY,
            avance_id INTEGER NOT NULL REFERENCES avances_salaire(id),
            salaire_id INTEGER NOT NULL REFERENCES salaires(id),
            montant NUMERIC(15,3) NOT NULL
        )""",
        # ── Monthly closing ──
        """CREATE TABLE IF NOT EXISTS clotures_mensuelles (
            id SERIAL PRIMARY KEY,
            periode CHAR(7) NOT NULL UNIQUE,
            statut VARCHAR(10) NOT NULL DEFAULT 'CLOTUREE',     -- CLOTUREE | ROUVERTE
            chiffres JSONB,
            cloture_par INTEGER, cloture_le TIMESTAMP,
            rouvert_par INTEGER, rouvert_le TIMESTAMP, motif_reouverture TEXT
        )""",
    ]
    for sql in migrations:
        try:
            exe(db, sql)
        except Exception as e:
            logger.warning(f"Migration skipped: {e}")
    logger.info("✅ Column migrations done")
    _backfill_of_commandes(db)


def _backfill_of_commandes(db):
    """One-time, idempotent: ensure every existing OF is attached to a sales
    order so it appears in Commandes Client with a derived status. Only touches
    OFs that have no commande_id yet, so re-running is a no-op."""
    from database import q
    try:
        rows = q(db, "SELECT id FROM ordres_fabrication WHERE commande_id IS NULL AND statut <> 'CANCELLED' ORDER BY id") or []
    except Exception as e:
        logger.warning(f"OF→Commande backfill query failed: {e}")
        return
    if not rows:
        return
    from routes.devis import create_commande_from_of
    n = 0
    for r in rows:
        try:
            if create_commande_from_of(db, r["id"]):
                n += 1
        except Exception as e:
            logger.warning(f"Backfill commande for OF {r['id']} failed: {e}")
    if n:
        logger.info(f"✅ Backfilled {n} commande(s) for existing OFs")

# ── Register all routers ──────────────────────────────────
app.include_router(auth_router)
app.include_router(dashboard_router)

# OF module
app.include_router(of_router)
app.include_router(of_ops_router)
app.include_router(of_bom_router)
app.include_router(of_fiche_router)

# Produits module
app.include_router(produits_router)
app.include_router(produits_bom_router)

# Achats module
app.include_router(achats_finance_router)
app.include_router(demandes_prix_router)
app.include_router(da_router)
app.include_router(bc_router)
app.include_router(br_router)
app.include_router(fa_router)

# Standalone
app.include_router(clients_router)
app.include_router(op_types_router)
app.include_router(settings_router)
app.include_router(admin_backup_router)
app.include_router(facture_router)
# Before factures_router / bl_router: their "/{id}" routes would catch these paths
app.include_router(factures_bl_router)
app.include_router(creances_ext_router)
app.include_router(avoirs_router)
app.include_router(retenues_router)
app.include_router(remboursements_router)
app.include_router(ventes_stock_router)
app.include_router(factures_router)
app.include_router(creances_router)
app.include_router(tva_router)
app.include_router(devis_router)
app.include_router(commandes_client_router)
app.include_router(operateurs_router)
app.include_router(operator_dashboard_router)
app.include_router(bl_router)
app.include_router(materiaux_router)
app.include_router(achats_list_router)
app.include_router(rapports_router)
app.include_router(machines_router)
app.include_router(maintenance_router)
app.include_router(planification_router)
app.include_router(qualite_router)
app.include_router(fournisseurs_router)
app.include_router(inventory_router)
app.include_router(inventory_procurement_router)
app.include_router(analytics_router)
app.include_router(shifts_router)
app.include_router(notifications_router)
app.include_router(dossier_router)
app.include_router(tresorerie_comptes_router)
app.include_router(charges_router)
app.include_router(paie_router)
app.include_router(cloture_router)
app.include_router(tresorerie_router)
app.include_router(encaissements_router)
app.include_router(echeanciers_router)
app.include_router(authz_router)
app.include_router(approvals_router)
app.include_router(warehouses_router)
app.include_router(atp_router)
app.include_router(mrp_router)
app.include_router(pricing_router)
app.include_router(variants_router)

# ── Health ───────────────────────────────────────────────
@app.get("/api/health")
def health():
    return {"status": "ok", "version": "6.0.0"}

# ── Frontend ─────────────────────────────────────────────
# Never cache the SPA shells: the HTML references versioned (?v=N) JS/CSS, so the
# HTML itself must always be revalidated, otherwise a stale cached index.html can
# point at old assets (or miss new nav/scripts) after a deploy.
_HTML_NO_CACHE = {
    "Cache-Control": "no-cache, no-store, must-revalidate",
    "Pragma": "no-cache",
    "Expires": "0",
}

@app.get("/admin",    include_in_schema=False)
@app.get("/admin/",   include_in_schema=False)
@app.head("/admin",   include_in_schema=False)
@app.head("/admin/",  include_in_schema=False)
def admin():
    return FileResponse(str(FRONTEND_DIR / "admin" / "index.html"), headers=_HTML_NO_CACHE)

@app.get("/operator",  include_in_schema=False)
@app.get("/operator/", include_in_schema=False)
def operator():
    return FileResponse(str(FRONTEND_DIR / "operator" / "index.html"), headers=_HTML_NO_CACHE)

@app.get("/", include_in_schema=False)
def root():
    return FileResponse(str(FRONTEND_DIR / "index.html"), headers=_HTML_NO_CACHE)

assets_dir = FRONTEND_DIR / "assets"
if assets_dir.exists():
    app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="assets")

# Serve admin JS files
admin_js = FRONTEND_DIR / "admin" / "js"
if admin_js.exists():
    app.mount("/admin/js", StaticFiles(directory=str(admin_js)), name="admin-js")
    app.mount("/js",       StaticFiles(directory=str(admin_js)), name="js-root")

# Serve admin CSS
admin_css = FRONTEND_DIR / "admin" / "css"
if admin_css.exists():
    app.mount("/admin/css", StaticFiles(directory=str(admin_css)), name="admin-css")
    app.mount("/css",       StaticFiles(directory=str(admin_css)), name="css-root")

# Serve page fragments (analytics, modals)
admin_pages = FRONTEND_DIR / "admin" / "pages"
if admin_pages.exists():
    app.mount("/admin/pages", StaticFiles(directory=str(admin_pages)), name="admin-pages")

# Serve frontend images
images_dir = FRONTEND_DIR / "images"
if images_dir.exists():
    app.mount("/images", StaticFiles(directory=str(images_dir)), name="images")

# New React frontend (frontend-v2 builds to frontend/app) — served at /app with SPA fallback
from spa import register_spa
register_spa(app, FRONTEND_DIR / "app")
