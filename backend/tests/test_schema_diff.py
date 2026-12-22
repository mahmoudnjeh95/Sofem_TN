"""schema_diff: a database built from the migrations matches itself, and hand-made changes are found."""
import psycopg2
import pytest

import schema_diff as sd


def admin(url, sql):
    c = psycopg2.connect(url)
    try:
        c.autocommit = True
        c.cursor().execute(sql)
    finally:
        c.close()


@pytest.fixture()
def twin(pg_app):
    """A second database on the same server, built from the migrations."""
    from migrate import run_migrations
    base = pg_app.uri
    twin_url = base.replace("/postgres?", "/drift_twin?")
    if twin_url == base:
        pytest.skip("unusual connection URL")
    admin(base, "DROP DATABASE IF EXISTS drift_twin WITH (FORCE)")
    admin(base, "CREATE DATABASE drift_twin")
    run_migrations(twin_url)
    yield twin_url
    admin(base, "DROP DATABASE IF EXISTS drift_twin WITH (FORCE)")


def run(live, reference):
    return sd.diff(sd.snapshot(reference), sd.snapshot(live))


def test_identical_schemas_have_no_differences(pg_app, twin):
    assert run(twin, pg_app.uri) == ([], [], [])


def test_manual_changes_are_reported(pg_app, twin):
    for stmt in ("ALTER TABLE clients ADD COLUMN hand_made TEXT", "ALTER TABLE clients DROP COLUMN notes",
                 "ALTER TABLE devis ALTER COLUMN statut TYPE VARCHAR(7)"):
        admin(twin, stmt)
    missing, different, extra = run(twin, pg_app.uri)
    assert "column clients.notes" in missing
    assert any(d.startswith("column devis.statut") for d in different)
    assert "column clients.hand_made" in extra


def test_cli_exit_codes(pg_app, twin, capsys):
    assert sd.main(["--live", twin, "--reference", pg_app.uri]) == 0
    admin(twin, "ALTER TABLE clients ADD COLUMN stray INT")
    assert sd.main(["--live", twin, "--reference", pg_app.uri]) == 1
    assert sd.main(["--live", twin, "--reference", pg_app.uri, "--allow-extra"]) == 0
