# SOFEM MES v10.0 — Procurement Workflow

## Overview

The procurement workflow has been restructured to separate material sourcing (quantity-based) from cost accounting (price-based).

---

## Workflow Stages

### 1. **DA (Demande d'Achat) — Purchase Request**
- **Purpose**: Request materials needed for production orders (OF)
- **Contains**: Material ID, Description, Quantity, Unit, Urgency level, Notes
- **Does NOT contain**: Prices
- **Created by**: Planning or shop floor staff
- **Status flow**: DRAFT → PENDING → APPROVED → ORDERED → RECEIVED

### 2. **BC (Bon de Commande) — Purchase Order**
- **Purpose**: Send order to supplier based on approved DA
- **Contains**: Supplier info, Material description, Quantity, Unit
- **Does NOT contain**: Prices
- **Auto-created when**: DA is approved (automatic BC + BR pair)
- **Pricing**: Set by supplier; prices entered in BR at reception, not at ordering
- **Status flow**: DRAFT → ENVOYE → CONFIRME → (Awaiting BR) → RECU

### 3. **BR (Bon de Réception) — Receiving Note**
- **Purpose**: Record goods received AND capture actual purchase prices
- **Contains**: Quantity received, **Prices entered manually by receiving staff**
- **Pricing model**: Frozen at reception (prix_unitaire_snapshot) for audit trail
- **Auto-created when**: DA is approved (paired with BC)
- **Status**: EN_ATTENTE (awaiting confirmation) → COMPLET/PARTIEL

**Key:** Prices are entered ONLY here, manually by receiving/accounting staff
- Lines can be edited/updated before confirmation
- Prices snapshot immutable once confirmed
- Updates material stock immediately

### 4. **FA (Facture Achat) — Purchase Invoice**
- **Purpose**: Record supplier invoice for accounting
- **Contains**: Invoice lines with costs from BR
- **Reads prices from**: BR lignes (prix_unitaire_snapshot)
- **Usage**: Cost accounting, budget tracking

### 5. **BL (Bon de Livraison) — Delivery Note**
- **Purpose**: Hand over finished goods to customer/internal warehouse
- **Auto-created when**: OF is marked COMPLETED
- **Status**: DRAFT → LIVRÉ
- **Contents**: OF reference, Product name/code, Quantity produced

---

## Data Flow

```
OF Created
  ↓
DA Created (Material needed for OF)
  ├→ DA APPROVED
  │   ├→ BC auto-created (no prices)
  │   └→ BR auto-created (prices = 0, awaiting manual entry)
  │       ↓
  │   BR COMPLETED by receiving staff
  │   (Quantities received + Prices entered manually)
  │       ↓
  │   FA created from BR data
  │
  └→ OF progresses → COMPLETED
      ↓
    BL auto-created (Delivery Note)
```

---

## Key Business Rules

### DA → BC → BR Sequence
1. **DA is approved** → BC + BR are automatically created as a pair
   - BC: Supplier-facing document (quantities only)
   - BR: Internal receiving document (quantities + prices)
2. **Prices are NOT set in BC** — supplier has flexibility in quoting
3. **Prices are entered in BR** — at moment of goods reception
   - Allows for negotiated or spot-market pricing
   - Frozen snapshot for audit trail

### OF → BL
1. **OF marked COMPLETED** → BL automatically created with DRAFT status
2. **BL contains**: OF reference, product info, quantities produced
3. **Can be edited before final delivery**: Update destinataire, address, notes

### Pricing vs Quantities
- **BC/DA**: Quantities only (business/planning focus)
- **BR**: Quantities + Prices (financial/accounting focus)
- **Separation of concerns**: Planning doesn't need to know prices; Accounting doesn't approve quantities

---

## Procurement Fields

### DA (Demande d'Achat)
```
- of_id: Reference to production order
- materiau_id: Material being requested
- description: What is needed
- quantite: How much
- unite: Unit (pcs, kg, etc.)
- urgence: NORMAL / URGENT
- statut: DRAFT / PENDING / APPROVED / ORDERED / RECEIVED
- Notes: Additional info
```
**NO PRICING FIELDS**

### BC (Bon de Commande)
```
- fournisseur: Supplier name
- da_id: Linked DA
- bc_lignes[]:
  - materiau_id
  - description
  - quantite
  - unite
- statut: DRAFT / ENVOYE / CONFIRME / RECU
```
**NO PRICING FIELDS**

### BR (Bon de Réception)
```
- bc_id: Linked BC
- br_lignes[]:
  - bc_ligne_id: Reference to BC line
  - quantite_recue: Actual received
  - prix_unitaire: ENTERED MANUALLY HERE ← ONLY PLACE FOR PRICES
  - prix_unitaire_snapshot: Frozen copy for history
- statut: EN_ATTENTE / COMPLET / PARTIEL
```
**PRICES ENTERED HERE ONLY**

### FA (Facture Achat)
```
- bc_id: Source BC
- fa_lignes[]:
  - Copies prices from BR (prix_unitaire_snapshot)
```
**READS PRICES FROM BR**

---

## Implementation Notes

### Code Changes
1. **DA.create** — No prix_unitaire field
2. **BC.create_bc_br()** — Does NOT copy prices from materiau table
3. **BR.create_br()** — Accepts manual prix_unitaire for each line
4. **OF.complete** — Auto-creates BL with DRAFT status
5. **BC display** — Shows quantity totals only (no pricing)

### Audit Trail
- **prix_unitaire_snapshot** in br_lignes is frozen when BR is confirmed
- Preserves original purchase price for cost accounting
- Allows BR lines to be re-edited before final confirmation

---

## Workflow State Diagram

```
Planning Phase → Procurement Phase → Receiving Phase → Delivery Phase

DA (Quantity)         BC (Supplier)      BR (Receiving)      BL (Customer)
PENDING ────────→ DRAFT ──────────→ EN_ATTENTE ────→ DRAFT
  ↓                  ↓                   ↓              ↓
APPROVED ────────→ ENVOYE ────────→ (manual prices) LIVRÉ
  ↕                  ↓                   ↓
ORDERED ────────→ CONFIRME ────────→ COMPLET
  ↓                  ↓                   ↓
RECEIVED ────────→ RECU ────────────→ (stock updated)
```

---

## User Roles & Responsibilities

### Planning/Shop Floor
- **Creates**: DA (what materials needed)
- **No access to**: Pricing operations

### Procurement
- **Creates/Sends**: BC (when DA approved)
- **Doesn't set prices** in BC
- **Works with**: Supplier on quantities/delivery

### Receiving/Warehouse
- **Receives goods**: Confirms BR quantities
- **Enters prices**: Manual entry in BR at reception
- **Updates stock**: Automatic on BR completion

### Accounting
- **Reads**: BR (for purchase costs)
- **Creates**: FA (purchase invoices)
- **Uses**: Snapshot prices for audit trail

### Sales/Delivery
- **Receives**: Auto-created BL
- **Finalizes**: Destinataire, addresses, notes
- **Ships**: Based on BL

---

## FAQ

**Q: Why are prices not in BC?**  
A: Suppliers often quote after receiving order. Keeping BC price-free gives flexibility.

**Q: When are prices frozen?**  
A: At BR confirmation. prix_unitaire_snapshot saves the approved purchase price.

**Q: Can prices be changed after BR confirmation?**  
A: Not in the snapshot (audit trail). New BR can be created if correction needed.

**Q: Why is BL auto-created?**  
A: OF completion triggers delivery workflow automatically. Manual adjustment possible.

**Q: Who enters prices in BR?**  
A: Receiving/Warehouse staff or Accounting, with supplier invoice.

---

Last Updated: 2026-04-08  
Version: v10.0
