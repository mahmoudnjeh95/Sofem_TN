"""Today's date for the payroll date rules (review R1.5: no execution date in the past, no payment
dated in the future). One function so the tests can pin "today" (``set_today``) instead of depending
on the day they run; production always uses the server's date."""
from datetime import date
from typing import Optional

_override: Optional[date] = None


def today() -> date:
    return _override or date.today()


def set_today(d: Optional[date]) -> None:
    """Pin today's date (tests only); ``None`` goes back to the real date."""
    global _override
    _override = d
