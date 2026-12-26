"""SOFEM MES v6.0 — Pydantic Models (Commit 01 — ISO 9001 soft delete)"""

from pydantic import BaseModel as _PydanticBaseModel, ConfigDict, Field, validator


class BaseModel(_PydanticBaseModel):
    # NaN / Infinity in a number field are always a client bug: reject them (422)
    # instead of storing them (PostgreSQL NUMERIC accepts NaN, JSON output does not).
    model_config = ConfigDict(allow_inf_nan=False)

from typing import Optional, List, Dict, Any
from datetime import date

# ── AUTH ──────────────────────────────────────────────────
class PINLogin(BaseModel):
    """Sign-in: username + password (PIN-only sign-in only when ALLOW_PIN_LOGIN=1)."""
    username: Optional[str] = None
    password: Optional[str] = None
    pin: Optional[str] = None
    mfa_code: Optional[str] = None

class PasswordSetup(BaseModel):
    setup_token: str
    new_password: str

class PasswordChange(BaseModel):
    current_password: str
    new_password: str

class UserCreate(BaseModel):
    nom: str; prenom: str; role: str
    password: Optional[str] = None
    pin: Optional[str] = None
    must_change_password: bool = True
    username: Optional[str] = None
    email: Optional[str] = None
    operateur_id: Optional[int] = None; actif: bool = True
    operations_ids: Optional[List[int]] = None
    mfa_enabled: bool = False

class UserUpdate(BaseModel):
    nom: Optional[str]=None; prenom: Optional[str]=None
    role: Optional[str]=None; pin: Optional[str]=None; actif: Optional[bool]=None
    password: Optional[str]=None
    must_change_password: Optional[bool]=None
    operateur_id: Optional[int]=None
    operations_ids: Optional[List[int]]=None
    mfa_enabled: Optional[bool]=None

# ── ISO 9001 — CANCELLATION & AUDIT ───────────────────────

class CancelRequest(BaseModel):
    """
    Used for every cancellation endpoint.
    Reason is mandatory — ISO 9001 Clause 7.5 requires traceability.
    """
    reason: str

    @validator('reason')
    def reason_not_empty(cls, v):
        if not v or not v.strip():
            raise ValueError('Une raison est obligatoire pour annuler un document')
        if len(v.strip()) < 5:
            raise ValueError('La raison doit contenir au moins 5 caractères')
        return v.strip()


class DeactivateRequest(BaseModel):
    """
    Used for soft-deleting master data records (materiaux, machines, etc.)
    """
    reason: Optional[str] = None


class ActivityLogEntry(BaseModel):
    """Read model for activity log entries."""
    id: int
    created_at: str
    user_id: Optional[int]
    user_nom: Optional[str]
    action: str
    entity_type: str
    entity_id: Optional[int]
    entity_numero: Optional[str]
    reason: Optional[str]
    detail: Optional[str]


import re as _re
_EMAIL_RE = _re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


def _clean_nom(v, required=True):
    if v is None:
        if required:
            raise ValueError("Le nom est obligatoire")
        return v
    v = v.strip()
    if not v:
        raise ValueError("Le nom est obligatoire")
    if len(v) > 200:
        raise ValueError("Le nom ne peut pas dépasser 200 caractères")
    return v


def _clean_email(v):
    if v is None:
        return v
    v = v.strip()
    if not v:
        return None
    if not _EMAIL_RE.match(v):
        raise ValueError("Adresse e-mail invalide")
    return v


# ── CLIENTS ───────────────────────────────────────────────
class ClientCreate(BaseModel):
    nom: str
    contact: Optional[str] = None
    matricule_fiscal: Optional[str] = None
    adresse: Optional[str] = None
    ville: Optional[str] = None
    pays: Optional[str] = "Tunisie"
    telephone: Optional[str] = None
    email: Optional[str] = None
    mode_reglement: Optional[str] = None
    notes: Optional[str] = None
    parametres_custom: Optional[Dict] = {}
    plafond_credit: Optional[float] = Field(None, ge=0)        # None = no limit
    soumis_retenue: Optional[bool] = False         # customer withholds tax at source
    delai_paiement_jours: Optional[int] = None     # None = company default
    regime_tva: Optional[str] = "ASSUJETTI"        # ASSUJETTI, NON_ASSUJETTI, EXONERE, SUSPENSION, EXPORT
    attestation_numero: Optional[str] = None       # exemption / suspension certificate
    attestation_date_fin: Optional[date] = None
    taux_retenue: Optional[float] = Field(None, ge=0, le=100)   # None = company rate
    retenue_tva: Optional[bool] = False            # public body: also withholds 25 % of the VAT
    tva_defaut: Optional[float] = Field(None, ge=0, le=100)     # this customer's VAT %; None = company rate
    modele_facture_id: Optional[int] = None        # invoice template; None = default template
    compte_comptable: Optional[str] = None         # None = 411 + code

    @validator("nom")
    def _nom(cls, v): return _clean_nom(v)

    @validator("email")
    def _email(cls, v): return _clean_email(v)

class ClientUpdate(BaseModel):
    nom: Optional[str] = None
    contact: Optional[str] = None
    matricule_fiscal: Optional[str] = None
    adresse: Optional[str] = None
    ville: Optional[str] = None
    pays: Optional[str] = None
    telephone: Optional[str] = None
    email: Optional[str] = None
    mode_reglement: Optional[str] = None
    notes: Optional[str] = None
    parametres_custom: Optional[Dict] = None
    actif: Optional[bool] = None
    alerte_paiement: Optional[bool] = None
    alerte_paiement_motif: Optional[str] = None
    plafond_credit: Optional[float] = Field(None, ge=0)        # send null to remove the limit
    soumis_retenue: Optional[bool] = None
    delai_paiement_jours: Optional[int] = None    # send null for the company default
    regime_tva: Optional[str] = None
    attestation_numero: Optional[str] = None
    attestation_date_fin: Optional[date] = None
    taux_retenue: Optional[float] = Field(None, ge=0, le=100)
    retenue_tva: Optional[bool] = None
    tva_defaut: Optional[float] = Field(None, ge=0, le=100)     # send null for the company rate
    modele_facture_id: Optional[int] = None        # send null for the default template
    compte_comptable: Optional[str] = None

    @validator("nom")
    def _nom(cls, v): return _clean_nom(v, required=False)

    @validator("email")
    def _email(cls, v): return _clean_email(v)

class ClientFileCreate(BaseModel):
    filename: str
    content_type: str
    file_data: str  # base64-encoded

# ── OPERATEURS ────────────────────────────────────────────
class OperateurCreate(BaseModel):
    nom: str; prenom: str; specialite: str
    role: str = "OPERATEUR"
    telephone: Optional[str]=None; email: Optional[str]=None
    taux_horaire: float = 0
    taux_piece: float = 0
    type_taux: str = "HORAIRE"
    statut: Optional[str] = "ACTIF"
    actif: Optional[bool] = None

class OperateurUpdate(BaseModel):
    nom: Optional[str]=None; prenom: Optional[str]=None
    specialite: Optional[str]=None; telephone: Optional[str]=None
    email: Optional[str]=None; actif: Optional[bool]=None
    role: Optional[str]=None
    taux_horaire: Optional[float]=None
    taux_piece: Optional[float]=None
    type_taux: Optional[str]=None
    statut: Optional[str]=None

class OperateurUserCreate(BaseModel):
    pin: Optional[str] = None      # ADMIN only; for anyone else the server generates it
    role: str = "OPERATOR"
    username: Optional[str] = None  # default: initial + last name, in Latin letters

# ── OF ────────────────────────────────────────────────────
class OperationIn(BaseModel):
    operation_nom: str
    machine_id: Optional[int] = None
    operateur_ids: List[int] = []
    ordre: Optional[int] = None

class BOMOverride(BaseModel):
    materiau_id: int
    quantite_requise: float

class OFCreate(BaseModel):
    produit_id: int
    quantite: int
    priorite: str = "NORMAL"
    chef_projet_id: Optional[int] = None
    client_id: Optional[int] = None
    # When set, the OF is attached to an existing sales order (one CMD → many OFs).
    # When None, a sales order is auto-created so every OF is traceable to one (ISO 9001).
    commande_id: Optional[int] = None
    plan_numero: Optional[str] = None
    atelier: Optional[str] = None   # the workshops of the machines (no built-in list)
    date_echeance: str
    notes: Optional[str] = None
    sous_traitant: Optional[str] = None
    sous_traitant_op: Optional[str] = None
    sous_traitant_cout: float = 0
    operations: List[OperationIn] = []
    bom_overrides: List[BOMOverride] = []
    # Configure-to-order: chosen option values for a configurable product.
    # The OF stores the resolved variant_key + price delta + extra BOM snapshot.
    selections: Optional[dict] = None
    variant_key: Optional[str] = None

class OFUpdate(BaseModel):
    statut: Optional[str] = None
    priorite: Optional[str] = None
    chef_projet_id: Optional[int] = None
    client_id: Optional[int] = None
    plan_numero: Optional[str] = None
    atelier: Optional[str] = None
    notes: Optional[str] = None
    sous_traitant: Optional[str] = None
    sous_traitant_op: Optional[str] = None
    sous_traitant_cout: Optional[float] = None

class OperationCreate(BaseModel):
    operation_nom: str
    machine_id: Optional[int] = None
    operateur_ids: List[int] = []
    ordre: Optional[int] = None

class OperationUpdate(BaseModel):
    pause: Optional[bool] = None            # True: pause the running operation, False: resume
    differe_secondes: Optional[float] = None  # typed offline: seconds between the action and its sending
    operation_nom: Optional[str] = None
    machine_id: Optional[int] = None
    statut: Optional[str] = None
    duree_reelle: Optional[int] = Field(None, ge=0)
    quantite_rebut: Optional[float] = Field(None, ge=0, le=999999999)
    notes: Optional[str] = None
    mode_calcul_mo: Optional[str] = None   # AUTO | MANUEL_PCS | MANUEL_HEURE
    montant_mo_pcs: Optional[float] = None  # rate per piece (cost = rate × qty)
    montant_mo_heure: Optional[float] = None  # rate per hour (cost = rate × hours)

# ── PRODUITS ──────────────────────────────────────────────
class ProduitCreate(BaseModel):
    nom: str
    description: Optional[str] = None
    unite: Optional[str] = None
    prix_vente_ht: float = Field(0.0, ge=0)
    famille: Optional[str] = None
    code_manuel: Optional[str] = None  # used when code mode = MANUAL
    # Sales from stock: the stocked article this product draws from, VAT % (None =
    # company default) and FODEC flag.
    materiau_id: Optional[int] = None
    taux_tva: Optional[float] = None
    soumis_fodec: Optional[bool] = None
    est_service: Optional[bool] = None   # a service (installation, transport…): never manufactured, no FODEC
    # Sold without a work order: quantity already in stock (POST /api/produits only) and its unit cost
    stock_initial: Optional[float] = Field(None, gt=0)
    cout_unitaire: Optional[float] = Field(None, ge=0)

class ProduitUpdate(BaseModel):
    nom: Optional[str] = None
    description: Optional[str] = None
    unite: Optional[str] = None
    prix_vente_ht: Optional[float] = Field(None, ge=0)
    famille: Optional[str] = None
    materiau_id: Optional[int] = None   # send null to unlink
    taux_tva: Optional[float] = None    # send null for the company default
    soumis_fodec: Optional[bool] = None
    est_service: Optional[bool] = None

class BOMLine(BaseModel):
    materiau_id: int
    quantite_par_unite: float

# ── MATERIAUX ─────────────────────────────────────────────
class MateriauCreate(BaseModel):
    code: str = ""; nom: str; unite: str
    stock_actuel: float = Field(0, ge=0); stock_minimum: float = Field(0, ge=0)
    fournisseur: Optional[str]=None
    prix_unitaire: float = Field(0.0, ge=0)
    lot_enabled: bool = False
    serial_enabled: bool = False
    valuation_method: Optional[str] = "WAC"
    reorder_point: Optional[float] = 0.0
    reorder_qty: Optional[float] = 0.0

class MateriauUpdate(BaseModel):
    nom:           Optional[str]   = None
    unite:         Optional[str]   = None
    stock_minimum: Optional[float] = Field(None, ge=0)
    fournisseur:   Optional[str]   = None
    prix_unitaire: Optional[float] = Field(None, ge=0)
    lot_enabled: Optional[bool] = None
    serial_enabled: Optional[bool] = None
    valuation_method: Optional[str] = None
    reorder_point: Optional[float] = None
    reorder_qty: Optional[float] = None

class MouvementCreate(BaseModel):
    materiau_id: int; of_id: Optional[int]=None
    type: str; quantite: float = Field(ge=0); motif: Optional[str]=None
    document_type: Optional[str] = None
    document_id: Optional[int] = None
    reference: Optional[str] = None
    lot_number: Optional[str] = None
    serial_number: Optional[str] = None
    unit_cost: Optional[float] = None

# ── ACHATS ────────────────────────────────────────────────
class DACreate(BaseModel):
    materiau_id: Optional[int] = None
    of_id: Optional[int] = None
    description: str
    objet: Optional[str] = None
    quantite: float
    unite: str = "pcs"
    urgence: str = "NORMAL"
    notes: Optional[str] = None
    demandeur_id: Optional[int] = None
    # Asked for as a draft (e.g. from the new-article popup): never auto-approved on creation
    brouillon: bool = False

class DAUpdate(BaseModel):
    statut: Optional[str] = None
    valideur_id: Optional[int] = None
    description: Optional[str] = None
    objet: Optional[str] = None
    notes: Optional[str] = None
    quantite: Optional[float] = None
    fournisseur_id: Optional[int] = None
    motif_refus: Optional[str] = None

class BCLigne(BaseModel):
    materiau_id: Optional[int]=None; description: str
    quantite: float; unite: str="pcs"

class BCCreate(BaseModel):
    fournisseur: str; da_id: Optional[int]=None
    date_livraison_prevue: Optional[date] = None
    notes: Optional[str]=None; lignes: List[BCLigne]=[]

class BRLigne(BaseModel):
    bc_ligne_id: int; quantite_recue: float; prix_unitaire: Optional[float]=None

class BRCreate(BaseModel):
    bc_id: int; date_reception: date
    statut: str="COMPLET"; notes: Optional[str]=None
    lignes: List[BRLigne]=[]

class BRConfirmLigne(BaseModel):
    br_ligne_id: int
    quantite_recue: float
    prix_unitaire: Optional[float] = None
    lot_numero: Optional[str] = None
    date_expiration: Optional[date] = None

class BRConfirm(BaseModel):
    """Request body for confirming BR reception with manual price input"""
    quantite_recue: float = 0
    prix_unitaire: float = 0  # Manually entered price at reception time
    notes: Optional[str] = None
    lot_numero: Optional[str] = None
    date_expiration: Optional[date] = None
    # Per-line quantities/prices (a BC with several materials); overrides the single values
    lignes: Optional[List[BRConfirmLigne]] = None

class InventoryRequisitionCreate(BaseModel):
    materiau_id: Optional[int] = None
    of_id: Optional[int] = None
    description: str
    objet: Optional[str] = None
    quantite: float
    unite: str = "pcs"
    urgence: str = "NORMAL"
    notes: Optional[str] = None
    demandeur_id: Optional[int] = None

class InventoryPurchaseOrderLine(BaseModel):
    materiau_id: Optional[int] = None
    description: str
    quantite: float
    unite: str = "pcs"

class InventoryPurchaseOrderCreate(BaseModel):
    fournisseur: str
    da_id: Optional[int] = None
    notes: Optional[str] = None
    lignes: List[InventoryPurchaseOrderLine] = []

class FALigneIn(BaseModel):
    description: str
    quantite: float = 1
    prix_unitaire: float = 0
    unite: Optional[str] = "pcs"

class FACreate(BaseModel):
    # For purchase invoices (materials)
    bc_id: Optional[int] = None
    # For sales invoices (OF sales)
    of_id: Optional[int] = None
    # Common fields
    fournisseur: Optional[str] = None  # supplier for purchase, or "SOFEM" for sales
    date_facture: date
    notes: Optional[str] = None
    # ── Direct (non-BC) purchase invoices: tools/services/expenses ──
    fournisseur_id: Optional[int] = None
    categorie: Optional[str] = None      # OUTILLAGE | SERVICES | FOURNITURES | MAINTENANCE | AUTRE
    lignes: Optional[List[FALigneIn]] = None

    class Config:
        validate_assignment = True

# ── BL ────────────────────────────────────────────────────
class BLCreate(BaseModel):
    of_id: int
    date_livraison: Optional[date] = None
    destinataire: Optional[str] = None   # default: the OF's customer, else the company
    adresse: Optional[str] = None
    notes: Optional[str] = None

class BLUpdate(BaseModel):
    # no status here: delivering and cancelling have their own endpoints and checks
    date_livraison: Optional[date] = None
    notes: Optional[str] = None

class BLLivrer(BaseModel):
    destinataire: str
    adresse: str
    date_livraison: date
    notes: Optional[str] = None
    # Cumulative quantity delivered so far. None ⇒ full delivery of the OF quantity.
    quantite_livree: Optional[float] = None

# ── MACHINES ──────────────────────────────────────────────
class MachineCreate(BaseModel):
    code: Optional[str]=None; nom: str
    type: Optional[str]=None; marque: Optional[str]=None
    modele: Optional[str]=None; numero_serie: Optional[str]=None
    atelier: str="Atelier A"; statut: str="OPERATIONNELLE"
    date_acquisition: Optional[date]=None; notes: Optional[str]=None

class MachineUpdate(BaseModel):
    nom: Optional[str]=None; type: Optional[str]=None
    marque: Optional[str]=None; modele: Optional[str]=None
    numero_serie: Optional[str]=None; atelier: Optional[str]=None
    statut: Optional[str]=None; date_acquisition: Optional[date]=None
    notes: Optional[str]=None

# ── FOURNISSEURS ──────────────────────────────────────────
class FournisseurCreate(BaseModel):
    code: Optional[str]=None; nom: str
    contact: Optional[str]=None; telephone: Optional[str]=None
    email: Optional[str]=None; adresse: Optional[str]=None
    ville: Optional[str]=None; pays: str="Tunisie"
    matricule_fiscal: Optional[str]=None; statut: str="ACTIF"
    notes: Optional[str]=None
    mode_reglement: Optional[str]=None
    parametres_custom: Optional[Dict]={}
    delai_paiement_jours: Optional[int]=None   # None = 30 days
    tva_defaut: Optional[float]=None           # None = company rate
    soumis_retenue: Optional[bool]=None        # SOFEM withholds tax on payments to this supplier
    taux_retenue: Optional[float]=None         # None = rate of the nature (settings)
    nature_retenue: Optional[str]=None         # ACHATS, HONORAIRES, LOYERS, NON_RESIDENT, AUCUNE
    compte_comptable: Optional[str]=None       # None = 401 + code

class FournisseurUpdate(BaseModel):
    nom: Optional[str]=None; contact: Optional[str]=None
    telephone: Optional[str]=None; email: Optional[str]=None
    adresse: Optional[str]=None; ville: Optional[str]=None
    pays: Optional[str]=None; matricule_fiscal: Optional[str]=None
    statut: Optional[str]=None; notes: Optional[str]=None
    mode_reglement: Optional[str]=None
    parametres_custom: Optional[Dict]=None
    delai_paiement_jours: Optional[int]=None
    tva_defaut: Optional[float]=None
    soumis_retenue: Optional[bool]=None
    taux_retenue: Optional[float]=None
    nature_retenue: Optional[str]=None
    compte_comptable: Optional[str]=None

class FournisseurFileCreate(BaseModel):
    filename: str
    content_type: str
    file_data: str  # base64-encoded

# ── QUALITÉ ───────────────────────────────────────────────
class CQCreate(BaseModel):
    of_id: Optional[int]=None; type_controle: str="FINAL"
    operateur_id: Optional[int]=None; date_controle: date
    statut: str="EN_ATTENTE"; quantite_controlee: float=0
    quantite_conforme: float=0; quantite_rebut: float=0
    notes: Optional[str]=None

class CQUpdate(BaseModel):
    statut: Optional[str]=None; quantite_controlee: Optional[float]=None
    quantite_conforme: Optional[float]=None; quantite_rebut: Optional[float]=None
    notes: Optional[str]=None

class NCCreate(BaseModel):
    cq_id: Optional[int]=None; of_id: Optional[int]=None
    type_defaut: str; description: Optional[str]=None
    gravite: str="MINEURE"; statut: str="OUVERTE"
    action_corrective: Optional[str]=None; responsable_id: Optional[int]=None
    confirm_duplicate: bool = False

class NCUpdate(BaseModel):
    statut: Optional[str]=None; gravite: Optional[str]=None
    action_corrective: Optional[str]=None
    responsable_id: Optional[int]=None; date_cloture: Optional[date]=None
    closure_reason: Optional[str]=None
    closure_checklist: Optional[Dict[str, Any]]=None
    transition_note: Optional[str]=None

# ── MAINTENANCE ───────────────────────────────────────────
class MaintenanceCreate(BaseModel):
    machine_id: int; type_maintenance: str="CORRECTIVE"
    titre: str; description: Optional[str]=None
    priorite: str="NORMAL"; statut: str="PLANIFIE"
    technicien_id: Optional[int]=None; date_planifiee: Optional[date]=None
    duree_estimee: int=0; cout_estime: float=0; notes: Optional[str]=None

class MaintenanceUpdate(BaseModel):
    type_maintenance: Optional[str]=None; titre: Optional[str]=None
    description: Optional[str]=None; priorite: Optional[str]=None
    statut: Optional[str]=None; technicien_id: Optional[int]=None
    date_planifiee: Optional[date]=None; date_debut: Optional[str]=None
    date_fin: Optional[str]=None; duree_estimee: Optional[int]=None
    cout_estime: Optional[float]=None; cout_reel: Optional[float]=None
    notes: Optional[str]=None

# ── PLANIFICATION ─────────────────────────────────────────
class PlanningCreate(BaseModel):
    type: str = "PRODUCTION"
    titre: Optional[str] = None
    priorite: str = "NORMALE"
    of_id: Optional[int] = None
    machine_id: Optional[int] = None
    operateur_id: Optional[int] = None
    maintenance_id: Optional[int] = None
    bl_id: Optional[int] = None
    bc_id: Optional[int] = None
    date_debut: str
    date_fin: str
    statut: str = "PLANIFIE"
    notes: Optional[str] = None

class PlanningUpdate(BaseModel):
    type: Optional[str] = None
    titre: Optional[str] = None
    priorite: Optional[str] = None
    of_id: Optional[int] = None
    machine_id: Optional[int] = None
    operateur_id: Optional[int] = None
    maintenance_id: Optional[int] = None
    bl_id: Optional[int] = None
    bc_id: Optional[int] = None
    date_debut: Optional[str] = None
    date_fin: Optional[str] = None
    statut: Optional[str] = None
    progression: Optional[int] = None
    notes: Optional[str] = None