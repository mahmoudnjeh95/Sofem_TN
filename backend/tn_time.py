"""Business time zone for SOFEM (Tunisia, UTC+1, no daylight saving).

Servers (Render, most Linux hosts, Docker images) run on UTC. Without this, between
00:00 and 01:00 in Tunis every ``date.today()`` / ``CURRENT_DATE`` was still yesterday:
documents got the wrong date, and on 1 January an invoice could land in the previous
year's series. Importing this module sets the process time zone; migration
0007_business_timezone sets the database default (ALTER DATABASE ... SET timezone),
which also works through Neon's connection pooler, so Python and SQL agree on "today".

Override with APP_TIMEZONE (an IANA name) if the company ever moves.
"""
import os
import time

APP_TIMEZONE = os.environ.get("APP_TIMEZONE", "Africa/Tunis")


def apply_timezone() -> str:
    tz = APP_TIMEZONE
    if not os.path.exists(f"/usr/share/zoneinfo/{tz}") and tz == "Africa/Tunis":
        tz = "CET-1"            # POSIX form: UTC+1 all year, works without the tzdata package
    os.environ["TZ"] = tz
    if hasattr(time, "tzset"):
        time.tzset()
    return tz


apply_timezone()
