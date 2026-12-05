#!/usr/bin/env python3
"""Generate random secrets for every app/environment into infra/.secrets (gitignored).

Outputs:
  infra/.secrets/infra.env                  -> MySQL root + 6 database passwords (used by infra/docker-compose.yml)
  infra/.secrets/creds/app<N>-<env>-env.env -> content of the Jenkins "Secret file" credentials
  infra/.secrets/CREDENCIALES.md            -> human readable summary (superadmin logins, URLs)
"""
import secrets
import string
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "infra" / ".secrets"
APPS = {1: "app1-inventario", 2: "app2-citas", 3: "app3-biblioteca"}
ALPHABET = string.ascii_letters + string.digits


def rnd(n=24):
    return "".join(secrets.choice(ALPHABET) for _ in range(n))


def main():
    (OUT / "creds").mkdir(parents=True, exist_ok=True)
    if (OUT / "infra.env").exists():
        print("secrets already exist, nothing to do")
        return
    infra = [f"MYSQL_ROOT_PASSWORD={rnd(28)}"]
    summary = ["# Credenciales (NO subir a git)\n"]
    summary.append("| App | Ambiente | SuperAdmin | Contraseña | BD / usuario | Contraseña BD |")
    summary.append("|---|---|---|---|---|---|")
    for n, folder in APPS.items():
        for env in ("prod", "test"):
            db_pass = rnd(24)
            admin_pass = rnd(14) + "9a"  # letters + digits, satisfies the password policy
            infra.append(f"APP{n}_{env.upper()}_DB_PASSWORD={db_pass}")
            body = [
                f"DEPLOY_ENV={env}",
                f"DB_NAME=app{n}_{env}",
                f"DB_USER=app{n}_{env}",
                f"DB_PASSWORD={db_pass}",
                f"JWT_SECRET={rnd(48)}",
                f"SUPERADMIN_EMAIL=admin@app{n}.com",
                f"SUPERADMIN_PASSWORD={admin_pass}",
            ]
            (OUT / "creds" / f"app{n}-{env}-env.env").write_text("\n".join(body) + "\n")
            summary.append(f"| {folder} | {env} | admin@app{n}.com | `{admin_pass}` | app{n}_{env} | `{db_pass}` |")
    (OUT / "infra.env").write_text("\n".join(infra) + "\n")
    (OUT / "CREDENCIALES.md").write_text("\n".join(summary) + "\n")
    print("secrets generated in", OUT)


if __name__ == "__main__":
    main()
