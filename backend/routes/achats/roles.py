"""Who does what in purchasing (mirrors nav.ts ROLE_PAGES and access_policy.py).

The warehouse manager runs purchasing (requests, RFQ, orders, receipts, suppliers); finance books
and pays supplier invoices; the workshop chief and the supervisor see purchase documents on the
calendar and may ask for material.
"""
PURCHASING_ROLES = ["ADMIN", "MANAGER", "WAREHOUSE_MANAGER"]                    # create / change orders, receipts
PURCHASE_LIST_ROLES = ["ADMIN", "MANAGER", "SUPERVISOR", "CHEF_ATELIER", "WAREHOUSE_MANAGER", "FINANCE"]
PURCHASE_DOC_ROLES = ["ADMIN", "MANAGER", "WAREHOUSE_MANAGER", "FINANCE"]      # open one document / its PDF
DA_CREATE_ROLES = ["ADMIN", "MANAGER", "SUPERVISOR", "CHEF_ATELIER", "WAREHOUSE_MANAGER"]
DA_EDIT_ROLES = ["ADMIN", "MANAGER", "CHEF_ATELIER", "WAREHOUSE_MANAGER"]
DA_APPROVE_ROLES = ["ADMIN", "MANAGER", "SUPERVISOR"]
# One request at a time: the warehouse manager too (see the roles matrix in docs/), never the workshop chief who asks for it
DA_DECIDE_ROLES = DA_APPROVE_ROLES + ["WAREHOUSE_MANAGER"]
SUPPLIER_INVOICE_ROLES = ["ADMIN", "MANAGER", "FINANCE"]                        # book / pay a supplier invoice
SUPPLIER_INVOICE_FILE_ROLES = ["ADMIN", "MANAGER", "WAREHOUSE_MANAGER", "FINANCE"]
