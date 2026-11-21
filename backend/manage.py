"""python -m backend.manage migrate|seed — idempotent; safe to run on every deploy."""
import json, os, sys
from pathlib import Path
from argon2 import PasswordHasher
from backend.app import db

HERE = Path(__file__).parent

def migrate():
    with db() as c:
        c.execute("CREATE TABLE IF NOT EXISTS schema_log (version VARCHAR(64) PRIMARY KEY, applied_at DATETIME DEFAULT NOW())")
        for f in sorted((HERE / "migrations").glob("*.sql")):
            c.execute("SELECT 1 FROM schema_log WHERE version=%s", (f.name,))
            if c.fetchone() or f.name.startswith("001") and _has(c, "users"):
                c.execute("INSERT IGNORE INTO schema_log (version) VALUES (%s)", (f.name,)); continue
            for stmt in filter(str.strip, f.read_text().split(";\n")):
                c.execute(stmt)
            c.execute("INSERT INTO schema_log (version) VALUES (%s)", (f.name,)); print("applied", f.name)

def _has(c, table):
    c.execute("SHOW TABLES LIKE %s", (table,)); return bool(c.fetchone())

def seed():
    ph = PasswordHasher()
    with db() as c:
        for p in ("ADMIN", "EMPLOYEE", "INVESTIGATOR"):
            e = lambda k: os.environ.get(f"UNICARE_{p}_{k}")
            if not (e("EMAIL") and e("PASSWORD")): continue
            c.execute("""INSERT INTO users (id,name,email,role,password_hash)
                        VALUES (%s,%s,%s,%s,%s)
                        ON DUPLICATE KEY UPDATE
                            name=VALUES(name),
                            email=VALUES(email),
                            role=VALUES(role),
                            password_hash=VALUES(password_hash),
                            is_active=TRUE,
                            deactivated_at=NULL""",
                      (f"seed-{p.lower()}", e("NAME") or p.title(), e("EMAIL").lower(), e("ROLE"), ph.hash(e("PASSWORD"))))
        for m in json.loads((HERE / "modules_seed.json").read_text()):
            body = {k: m.get(k, []) for k in ("objectives", "lessons", "questions")}
            c.execute("""INSERT IGNORE INTO training_modules (id,title,summary,risk,minutes,status,content_json,created_by,updated_by)
                         VALUES (%s,%s,%s,%s,%s,'published',%s,'seed-admin','seed-admin')""",
                      (m["id"], m["title"], m["summary"], m.get("risk", "Medium"), int("".join(ch for ch in str(m.get("minutes", m.get("time", 10))) if ch.isdigit()) or 10), json.dumps(body)))
    print("seeded")

if __name__ == "__main__":
    {"migrate": migrate, "seed": seed}[sys.argv[1]]()
