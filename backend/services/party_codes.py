"""Customer codes (CLT-001…). Below the routes so quote conversion can create a customer without importing the clients router."""
from database import q


def next_code(db) -> str:
    rows = q(db, """
        SELECT COALESCE(
            MAX(CAST(SUBSTRING(code FROM '[0-9]+') AS INTEGER)), 0
        ) as max_code_num
        FROM clients
        WHERE code ~ 'CLT-[0-9]+'
    """)
    max_num = rows[0].get("max_code_num") or 0 if rows else 0
    return f"CLT-{str(max_num + 1).zfill(3)}"
