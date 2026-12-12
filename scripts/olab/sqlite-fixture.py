"""In-memory source-DDL replay only. No device, filesystem DB or user records."""
import json
import sqlite3
import sys


def expect_integrity(db, statement, args, expected):
    try:
        with db:
            db.execute(statement, args)
    except sqlite3.IntegrityError as error:
        if error.sqlite_errorname != expected:
            raise
    else:
        raise AssertionError("Expected SQLite integrity rejection: " + expected)


def daily_regression(db):
    journal = "INSERT INTO personal_ledger_journal_v1 VALUES(?,?,?,?,?)"
    original = ("owner-a", "sale", "2026-12-01", None, b"opaque fixture")
    with db:
        db.execute(journal, original)
    expect_integrity(db, journal, original, "SQLITE_CONSTRAINT_PRIMARYKEY")
    expect_integrity(db, journal, ("owner-b", "undo", "2026-12-02", "sale", b"x"),
                     "SQLITE_CONSTRAINT_FOREIGNKEY")
    try:
        with db:
            db.execute(journal, ("owner-a", "rolled-back", "2026-12-03", None, b"x"))
            db.execute("INSERT INTO personal_ledger_outbox_v1 VALUES(?,?,?,?)",
                       ("owner-b", "rolled-back", "fixture", b"x"))
    except sqlite3.IntegrityError as error:
        if error.sqlite_errorname != "SQLITE_CONSTRAINT_FOREIGNKEY":
            raise
    else:
        raise AssertionError("Cross-owner write must roll back")
    assert db.execute("SELECT owner, operation FROM personal_ledger_journal_v1").fetchall() == [("owner-a", "sale")]
    return ["duplicate-id-rejected", "cross-owner-reversal-rejected", "failed-outbox-rolls-back-journal"]


def fixture(name, statements):
    db = sqlite3.connect(":memory:")
    try:
        db.execute("PRAGMA foreign_keys=ON")
        for _ in range(2):  # Migration initialization is idempotent.
            with db:
                for ddl in statements:
                    db.execute(ddl)
        names = db.execute(
            "SELECT name FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
        ).fetchall()
        assert not db.execute("PRAGMA foreign_key_check").fetchall()
        checks = daily_regression(db) if name == "daily-ledger" else []
        return {"checks": checks, "tables": [
            {
                "table": name,
                "fields": db.execute(
                    'SELECT name,type,"notnull",pk FROM pragma_table_info(?) ORDER BY cid', (name,)
                ).fetchall(),
                "foreignKeys": db.execute(
                    'SELECT id,seq,"from","table","to",on_update,on_delete FROM pragma_foreign_key_list(?) ORDER BY id,seq',
                    (name,),
                ).fetchall(),
            }
            for (name,) in names
        ]}
    finally:
        db.close()


if __name__ == "__main__":
    inputs = json.load(sys.stdin)
    output = {name: fixture(name, statements) for name, statements in sorted(inputs.items())}
    assert len(output["offline-primitives-not-live"]["tables"]) == 6
    assert len(output["daily-ledger"]["tables"]) == 5
    print(json.dumps({"scope": "DISPOSABLE_SQLITE_NOT_SQLCIPHER_OR_DEVICE",
                      "engine": sqlite3.sqlite_version, "suites": output}, sort_keys=True))
