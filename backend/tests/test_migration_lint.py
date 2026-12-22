"""migration_lint: the rules that keep a rollback possible."""
import migration_lint as ml


def lint(sql, name="0100_x.sql"):
    return ml.lint_text(name, sql)


def test_the_real_migrations_pass():
    assert ml.lint_dir() == []


def test_old_migrations_are_left_alone():
    assert lint("DROP TABLE x;", "0010_old.sql") == []


def test_a_new_migration_needs_a_rollback_line():
    assert lint("ALTER TABLE t ADD COLUMN a INT;")
    assert lint("-- rollback: none, additive\nALTER TABLE t ADD COLUMN a INT;") == []
    assert lint("-- rollback:\nALTER TABLE t ADD COLUMN a INT;")          # an empty note does not count


def test_risky_statements_need_the_breaks_annotation():
    for stmt in ("DROP TABLE t;", "ALTER TABLE t DROP COLUMN c;", "ALTER TABLE t RENAME COLUMN a TO b;", "ALTER TABLE t RENAME TO u;",
                 "ALTER TABLE t ALTER COLUMN a TYPE BIGINT;", "ALTER TABLE t ALTER COLUMN a SET NOT NULL;", "TRUNCATE t;",
                 "ALTER TABLE t ADD COLUMN a INT NOT NULL;"):
        assert lint(f"-- rollback: restore from backup\n{stmt}"), stmt
        assert lint(f"-- rollback: restore from backup\n-- breaks-previous-release: v2 stopped reading it in the last release\n{stmt}") == [], stmt


def test_safe_statements_pass():
    ok = ("-- rollback: DROP COLUMN a\nALTER TABLE t ADD COLUMN IF NOT EXISTS a INT;\n"
          "ALTER TABLE t ADD COLUMN b INT NOT NULL DEFAULT 0;\nCREATE INDEX IF NOT EXISTS i ON t(a);\nDROP INDEX IF EXISTS j;")
    assert lint(ok) == []


def test_keywords_in_comments_and_strings_are_ignored():
    assert lint("-- rollback: none\n-- we DROP TABLE nothing here\nINSERT INTO t VALUES ('DROP TABLE x');") == []
