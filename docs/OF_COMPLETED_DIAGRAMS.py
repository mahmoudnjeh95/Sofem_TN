"""
OF COMPLETED SNAPSHOT - Data Flow Diagrams
"""

# DIAGRAM 1: Timeline of OF Lifecycle with Snapshot Freezing
DIAGRAM_1 = """
OF LIFECYCLE WITH IMMUTABLE SNAPSHOT
═════════════════════════════════════════════════════════════════════

┌─────────────────────────────────────────────────────────────────────┐
│ STAGE 1: OF CREATED (DRAFT)                                         │
│ Status: DRAFT                                                        │
│ ✓ Product selected, quantity set                                   │
│ ✓ BOM prepared for materials                                        │
│ ✓ Operations planned                                                │
├─────────────────────────────────────────────────────────────────────┤
│ Active Records (can change):                                         │
│   - ordres_fabrication.quantite, statut                            │
│   - of_bom (materials)                                             │
│   - of_operations (planned steps)                                  │
└─────────────────────────────────────────────────────────────────────┘
                              ↓
┌─────────────────────────────────────────────────────────────────────┐
│ STAGE 2: OF IN PROGRESS (IN_PROGRESS)                              │
│ Status: IN_PROGRESS                                                 │
│ ✓ Materials consumed (tracked in mouvements_stock)                  │
│ ✓ Operations executed (time logged, quality recorded)               │
│ ✓ Actual durations measured                                         │
│ ✓ Actual material waste recorded                                    │
├─────────────────────────────────────────────────────────────────────┤
│ Active Records (can change):                                         │
│   - of_operations.duree_reelle, statut                             │
│   - mouvements_stock (quantity consumed)                           │
│   - Quality data (OK/NOK pieces)                                   │
└─────────────────────────────────────────────────────────────────────┘
                              ↓
        ╔═══════════════════════════════════════════════════════╗
        ║ CRITICAL MOMENT: OF COMPLETION (→ COMPLETED)          ║
        ║ ════════════════════════════════════════════════════  ║
        ║ ✅ SNAPSHOT CREATED & FROZEN                          ║
        ║                                                        ║
        ║ At this moment:                                       ║
        ║ 📌 Product price ← captured to of_completed           ║
        ║ 📌 Material prices → captured to of_completed_materials
        ║ 📌 Operation rates → captured to of_completed_operations
        ║ 📌 All costs calculated & FROZEN                      ║
        ║ 📌 All quantities FROZEN                              ║
        ║ 📌 Margin % calculated & FROZEN                       ║
        ║                                                        ║
        ║ Result: IMMUTABLE RECORD CREATED ✓                   ║
        ╚═══════════════════════════════════════════════════════╝
                              ↓
┌──────────────────────────────────────────────────────────────────────┐
│ STAGE 3: OF COMPLETED (COMPLETED)                                   │
│ Status: COMPLETED                                                    │
│ ✓ Snapshot exists (immutable)                                       │
│ ✓ Facture (invoice) references snapshot                             │
│ ✓ Fiche (worksheet) references snapshot                             │
├──────────────────────────────────────────────────────────────────────┤
│ Immutable Records (never change):                                    │
│   ✓ of_completed (snapshot master)                                  │
│   ✓ of_completed_materials (material detail)                        │
│   ✓ of_completed_operations (operation detail)                      │
│                                                                      │
│ References (always use snapshot):                                    │
│   → factures_achat.of_completed_id                                 │
│   → fiches.of_completed_id                                          │
└──────────────────────────────────────────────────────────────────────┘
                              ↓
┌──────────────────────────────────────────────────────────────────────┐
│ STAGE 4+: FUTURE (PRICES CHANGE, TIME PASSES)                      │
│ ✓ Product price updated to $99                                      │
│ ✓ Material prices updated                                           │
│ ✓ Hourly rates updated                                              │
├──────────────────────────────────────────────────────────────────────┤
│ Impact on OF COMPLETED snapshot:                                     │
│   ✗ NO CHANGE ✗                                                    │
│                                                                      │
│ Impact on OF COMPLETED invoices/fiches:                             │
│   ✗ NO CHANGE ✗ (still use frozen snapshot data)                  │
│                                                                      │
│ Impact on NEW OFs:                                                   │
│   ✓ Use new prices ✓                                               │
│   ✓ Will have their own snapshots ✓                                │
└──────────────────────────────────────────────────────────────────────┘
"""

# DIAGRAM 2: Data References (Who Uses What)
DIAGRAM_2 = """
DATA REFERENCE ARCHITECTURE
═════════════════════════════════════════════════════════════════════

BEFORE (Broken References):
┌─────────────────────────────────────────────────┐
│ Invoice #FA-100                                 │
│ ├─ References: ordres_fabrication (OF #100)   │
│ │  └─ Gets current product price               │
│ │     ^                                          │
│ │     └─ DANGER: Price can change!             │
│ │        → Old invoice shows wrong price ❌     │
│ └─ References: materiaux (current prices)      │
│    └─ DANGER: Material prices can change!      │
│       → Old invoice costs inaccurate ❌         │
└─────────────────────────────────────────────────┘
                    ↓
         Invoice broken if prices change!

AFTER (Immutable References):
┌──────────────────────────────────────────────────┐
│ Invoice #FA-100                                  │
│ ├─ References: of_completed (snapshot)          │
│ │  └─ Contains FROZEN product price             │
│ │     └─ Price LOCKED at completion time        │
│ │        → Old invoice ALWAYS correct ✅        │
│ └─ References: of_completed_materials (snapshot)│
│    └─ Contains FROZEN material prices           │
│       └─ Prices LOCKED at consumption time      │
│          → Old invoice ALWAYS correct ✅        │
└──────────────────────────────────────────────────┘
                    ↓
         Invoice ALWAYS accurate!
"""

# DIAGRAM 3: Database Schema Relationships
DIAGRAM_3 = """
DATABASE SCHEMA: OF COMPLETION SNAPSHOT
═════════════════════════════════════════════════════════════════════

ordres_fabrication (Master OF)
    │id (PK)
    │numero
    │produit_id → produits
    │client_id → clients
    │quantite_commandee
    │quantite_realisee
    │statut (IN_PROGRESS → COMPLETED)
    └─ When statut='COMPLETED':
       └──→ Creates snapshot

            ↓↓↓ SNAPSHOT CREATED ↓↓↓

of_completed (Immutable Snapshot) ✓ FROZEN
    │id (PK)
    │of_id (FK to ordres_fabrication) UNIQUE ← One-to-one!
    │of_numero
    │client_nom (captured)
    │produit_nom (captured)
    │quantite_realisee (captured)
    │prix_unitaire_vente_ht (FROZEN) ✓
    │montant_vente_ttc (FROZEN) ✓
    │cost_materiau_total_ht (FROZEN) ✓
    │cost_main_oeuvre_total (FROZEN) ✓
    │marge_brute_pourcentage (FROZEN) ✓
    │completed_at (timestamp)
    │created_by (user who completed)
    ├─ 1─→ of_completed_materials (details)
    │       │id
    │       │of_completed_id (FK)
    │       │materiau_nom (captured)
    │       │quantite_consommée (actual)
    │       │prix_unitaire_achat_ht (FROZEN) ✓
    │       │montant_achat_ttc (FROZEN) ✓
    │       └─ ...
    └─ 1─→ of_completed_operations (details)
            │id
            │of_completed_id (FK)
            │operation_nom (captured)
            │duree_reelle_heures (actual)
            │taux_horaire_operation (FROZEN) ✓
            │cout_operation_total (FROZEN) ✓
            └─ ...

References (Use frozen data):
    ↓
factures_achat                    fiches
│id                              │id
│of_completed_id ──────────┐     │of_completed_id ──┐
│(references snapshot)      │     │(references snap) │
│                           ↓     │                  ↓
└──→ Use only of_completed data  └──→ Use only of_completed data
     for printing (never recalculate)  (never recalculate)
"""

# DIAGRAM 4: Cost Calculation Flow
DIAGRAM_4 = """
COST CALCULATION & FREEZING FLOW
═════════════════════════════════════════════════════════════════════

REVENUE SIDE (Frozen at OF Completion)
┌──────────────────────────────────────────────────────────┐
│ Product Price History                                    │
│ - Day 1: $100/unit                                       │
│ - Day 15 (OF Complete): $100/unit ← FREEZE in snapshot │
│ - Day 20: $99/unit (changed, but snapshot unaffected)   │
└──────────────────────────────────────────────────────────┘
             ↓
┌──────────────────────────────────────────────────────────┐
│ of_completed.prix_unitaire_vente_ht = $100 ✓ IMMUTABLE │
│ of_completed.quantite_realisee = 98 units               │
│ of_completed.montant_vente_ht = 98 × $100 = $9,800     │
│ of_completed.tva_pourcentage = 19%                      │
│ of_completed.tva_montant = $1,862                       │
│ of_completed.montant_vente_ttc = $11,662 ✓ IMMUTABLE  │
└──────────────────────────────────────────────────────────┘


MATERIAL COSTS SIDE (Frozen at Material Consumption)
┌──────────────────────────────────────────────────────────┐
│ Material Prices History (changing)                       │
│ - Week 1: Steel $2.50/kg                                │
│ - Week 2 (consumed): Steel $2.50/kg ← FREEZE in mat.table │
│ - Week 3: Steel updated to $2.40/kg (too late!)         │
└──────────────────────────────────────────────────────────┘
             ↓
┌──────────────────────────────────────────────────────────┐
│ of_completed_materials (for each material consumed):     │
│ - Steel: qty=485kg, price=$2.50/kg                      │
│   → cost_ht = 485 × $2.50 = $1,212.50 ✓ IMMUTABLE     │
│                                                          │
│ Total Material Cost:                                     │
│ of_completed.cost_materiau_total_ht = $1,212.50        │
│ (whether material prices change later or not)           │
└──────────────────────────────────────────────────────────┘


LABOR COSTS SIDE (Frozen at Operation Completion)
┌──────────────────────────────────────────────────────────┐
│ Operator Rates History (changing)                        │
│ - Before: Welding $25/hour                              │
│ - Completed: Welding $25/hour ← FREEZE in ops table    │
│ - After: Welding updated to $28/hour (too late!)        │
└──────────────────────────────────────────────────────────┘
             ↓
┌──────────────────────────────────────────────────────────┐
│ of_completed_operations (for each operation):            │
│ - Welding: duration=8.5hrs, rate=$25/hr                 │
│   → cost = 8.5 × $25 = $212.50 ✓ IMMUTABLE            │
│                                                          │
│ Total Labor Cost:                                        │
│ of_completed.cost_main_oeuvre_total = $800 (example)    │
│ (whether operator rates change later or not)            │
└──────────────────────────────────────────────────────────┘


PROFITABILITY CALCULATION (Frozen at Completion)
┌──────────────────────────────────────────────────────────┐
│ Revenue (HT):         $9,800                             │
│ - Materials:          $1,212.50                          │
│ - Labor:              $800.00                            │
│ - Overhead:           $200.00                            │
│ = Gross Margin:       $7,587.50                          │
│ = Margin %:           77.4%                              │
│                                                          │
│ ALL FROZEN in of_completed ✓ IMMUTABLE                 │
│                                                          │
│ Even if prices change later:                            │
│ → Invoice still shows 77.4% margin                      │
│ → Auditors see actual margin achieved (not recalc)      │
│ → Profitability analysis accurate                       │
└──────────────────────────────────────────────────────────┘
"""

# DIAGRAM 5: Query Flow for Invoice Printing
DIAGRAM_5 = """
INVOICE PRINTING DATA FLOW
═════════════════════════════════════════════════════════════════════

User clicks "Print Invoice #FA-100"
                    ↓

BEFORE (Broken):
    ├─ Get: factures_achat WHERE id=100
    ├─ Find: ordres_fabrication WHERE id=FA.of_id
    └─ Calculate: qty × of.prix_vente_ht
       └─ DANGER: of.prix_vente_ht might be CURRENT price!
          → Invoice shows wrong total ❌


AFTER (Fixed):
    ├─ Get: factures_achat WHERE id=100
    ├─ Get: of_completed WHERE of_id=FA.of_id
    └─ Use frozen data:
       ├─ Client name (from snapshot)
       ├─ Product name (from snapshot)
       ├─ Quantity (from snapshot)
       ├─ Unit price (FROZEN from snapshot) ✓
       ├─ Total HT (FROZEN from snapshot) ✓
       ├─ Total TTC (FROZEN from snapshot) ✓
       ├─ Materials consumed (from snapshot)
       │  └─ Each material qty & price (FROZEN) ✓
       ├─ Operations performed (from snapshot)
       │  └─ Each operation duration & cost (FROZEN) ✓
       └─ Margin % (FROZEN from snapshot) ✓

                    ↓
          PDF generated with
        all frozen data ✓

Result:
    ├─ Same invoice printed 100 times = 100% identical
    ├─ Audit trail verified
    ├─ Prices match what customer received ✓
    └─ Compliance requirement met ✓
"""

if __name__ == "__main__":
    import sys
    
    diagrams = {
        "1": ("OF Lifecycle Timeline", DIAGRAM_1),
        "2": ("Data References", DIAGRAM_2),
        "3": ("Database Schema", DIAGRAM_3),
        "4": ("Cost Calculation Flow", DIAGRAM_4),
        "5": ("Invoice Printing Flow", DIAGRAM_5),
    }
    
    if len(sys.argv) > 1:
        choice = sys.argv[1]
        if choice in diagrams:
            title, diagram = diagrams[choice]
            print(f"\n{title}")
            print("=" * 70)
            print(diagram)
    else:
        print("\nOF COMPLETED SNAPSHOT - Data Flow Diagrams")
        print("=" * 70)
        print("\nUsage: python diagrams.py [1-5]")
        print("\n1. OF Lifecycle Timeline")
        print("2. Data References (Before/After)")
        print("3. Database Schema")
        print("4. Cost Calculation Flow")
        print("5. Invoice Printing Flow")
        print("\nExample: python diagrams.py 1")
        
        # Show all
        for key in sorted(diagrams.keys()):
            title, diagram = diagrams[key]
            print(f"\n\n{title.upper()}")
            print("=" * 70)
            print(diagram)
