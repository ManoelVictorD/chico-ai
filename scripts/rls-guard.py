#!/usr/bin/env python3
"""Gate estático de regressão de RLS (baseline A37) — Chico Aí.

Roda no CI em todo push/PR. Falha (exit 1) quando encontra:
  R1. tabela criada em supabase/migrations/ sem ENABLE ROW LEVEL SECURITY;
  R2. política com USING (true) / WITH CHECK (true) fora das tabelas de
      dado público documentado (app_config, categories, events);
  R3. função SECURITY DEFINER sem SET search_path fixo;
  R4. função SECURITY DEFINER sem check de autorização interno e sem
      REVOKE EXECUTE FROM public no conjunto das migrations, fora da
      allowlist documentada abaixo;
  R5. segredo (service_role / sb_secret) em código de cliente (src/) ou
      valor real no .env.example.

Só stdlib. Uso: python3 scripts/rls-guard.py [--migrations DIR] [--root DIR]
"""

import re
import sys
from pathlib import Path

# Dado público por desenho (leitura aberta, documentado no THREAT-MODEL):
# app_config (config pública do app), categories (catálogo), events (eventos).
PUBLIC_TABLES = {"app_config", "categories", "events"}

# Funções SECURITY DEFINER sem check de autorização interno cuja exposição é
# intencional e documentada (motivo em cada entrada). Qualquer outra função
# sem check interno precisa de REVOKE EXECUTE FROM public nas migrations.
ALLOWLIST_NO_AUTH_CHECK = {
    # Auxiliares chamadas PELAS POLÍTICAS RLS (exceção B16): booleanos
    # read-only, devolvem false/null para quem não tem o papel.
    "is_admin": "auxiliar de política RLS (B16)",
    "is_business_owner": "auxiliar de política RLS (B16)",
    "is_order_courier": "auxiliar de política RLS (B16)",
    "chat_partner_id": "auxiliar de política RLS, usa auth.uid() (B16)",
    # Leitura de dado público por desenho (a baseline cita "preço vigente"
    # como exemplo de função pública intencional).
    "preco_vigente": "leitura de preço público (catálogo)",
    "increment_business_counter": "contador público de vaidade, risco aceito no THREAT-MODEL",
    # Manutenção agendada: sem parâmetro, só processa item vencido/encalado;
    # chamada pelos workflows agendados com a anon key (documentado no
    # cabeçalho de cada workflow).
    "apply_complaint_defaults": "manutenção agendada, só reclamação vencida",
    "cancel_unconfirmed_orders": "manutenção agendada, só pedido encalado",
    # Primitiva interna de rate limiting: chamada só pelas Edge Functions
    # com o cliente service_role (migração 020 revoga o acesso público).
    "check_rate_limit": "primitiva interna, só service_role (020)",
    # Lookup puro (sem escrita, sem dado sensível).
    "complaint_default_option": "lookup puro por categoria",
}

# Funções de trigger/validador: só fazem sentido no contexto do trigger
# (lêem NEW/OLD); chamada direta via RPC não executa nada útil.
TRIGGER_PREFIXES = ("prevent_", "validate_", "handle_", "sync_", "notify_")
TRIGGER_FUNCTIONS = {"log_audit", "cleanup_courier_location"}


def strip_sql_comments(sql: str) -> str:
    sql = re.sub(r"--[^\n]*", "", sql)
    sql = re.sub(r"/\*.*?\*/", "", sql, flags=re.S)
    return sql


def strip_ts_comments(text: str) -> str:
    text = re.sub(r"//[^\n]*", "", text)
    text = re.sub(r"/\*.*?\*/", "", text, flags=re.S)
    return text


def parse_migrations(migrations_dir: Path):
    """Retorna (tabelas_criadas, tabelas_com_rls, politicas, funcoes, revokes)."""
    sql_all = ""
    for f in sorted(migrations_dir.glob("*.sql")):
        sql_all += "\n" + strip_sql_comments(f.read_text())
    created = set(
        re.findall(
            r"CREATE TABLE (?:IF NOT EXISTS )?(?:public\.)?([a-z0-9_]+)",
            sql_all,
            re.I,
        )
    )
    rls = set(
        re.findall(
            r"ALTER TABLE (?:IF EXISTS )?(?:public\.)?([a-z0-9_]+)\s+ENABLE ROW LEVEL SECURITY",
            sql_all,
            re.I,
        )
    )
    # Também vale "alter table x enable row level security" dentro de bloco.
    rls |= set(
        re.findall(r"ENABLE ROW LEVEL SECURITY", sql_all, re.I)
        and re.findall(
            r"ALTER TABLE\s+(?:public\.)?([a-z0-9_]+)[^;]*?ENABLE ROW LEVEL SECURITY",
            sql_all,
            re.I | re.S,
        )
    )
    policies = []
    for m in re.finditer(
        r"CREATE POLICY\s+\"?([a-z0-9_]+)\"?\s+ON\s+([a-z0-9_.]+)\s+"
        r"FOR\s+(\w+)(?:\s+TO\s+([a-z0-9_, ]+?))?\s+"
        r"(USING\s*\([^;]*?\)|WITH CHECK\s*\([^;]*?\))?",
        sql_all,
        re.I | re.S,
    ):
        name, table, op, roles, clause = m.groups()
        policies.append(
            {
                "name": name,
                "table": table.split(".")[-1],
                "op": op.lower(),
                "roles": (roles or "").strip().lower(),
                "clause": (clause or "").strip().lower(),
                "raw": m.group(0).lower(),
            }
        )
    functions = []
    for m in re.finditer(
        r"CREATE (?:OR REPLACE )?FUNCTION\s+(?:public\.)?([a-z0-9_]+)\s*\(",
        sql_all,
        re.I,
    ):
        name = m.group(1)
        rest = sql_all[m.end() : m.end() + 2500]
        dollar = re.search(r"\$\$?", rest)
        header = rest[: dollar.start()] if dollar else rest[:500]
        is_definer = bool(re.search(r"security\s+definer", header, re.I))
        has_search_path = bool(re.search(r"set\s+search_path\s*=", header, re.I))
        body = ""
        if dollar:
            body_m = re.search(r"\$\$(.*?)\$\$", rest[dollar.start() :], re.S)
            body = body_m.group(1) if body_m else ""
        has_auth = any(
            tok in body
            for tok in ("auth.uid()", "is_admin()", "is_business_owner()")
        )
        functions.append(
            {
                "name": name,
                "definer": is_definer,
                "search_path": has_search_path,
                "auth": has_auth,
            }
        )
    revokes = set(
        re.findall(
            r"REVOKE\s+(?:ALL|EXECUTE)[^\n;]*?ON FUNCTION\s+(?:public\.)?([a-z0-9_]+)",
            sql_all,
            re.I,
        )
    )
    return created, rls, policies, functions, revokes


def main() -> int:
    root = Path(sys.argv[sys.argv.index("--root") + 1]) if "--root" in sys.argv else Path(".")
    mig_dir = (
        Path(sys.argv[sys.argv.index("--migrations") + 1])
        if "--migrations" in sys.argv
        else root / "supabase" / "migrations"
    )
    errors: list[str] = []
    created, rls, policies, functions, revokes = parse_migrations(mig_dir)

    # R1 — tabela sem RLS.
    for table in sorted(created - rls):
        errors.append(
            f"R1: tabela '{table}' criada sem ENABLE ROW LEVEL SECURITY"
        )

    # R2 — USING (true) / WITH CHECK (true) fora de dado público.
    for p in policies:
        if re.search(r"using\s*\(\s*true\s*\)", p["raw"]) or re.search(
            r"with check\s*\(\s*true\s*\)", p["raw"]
        ):
            if p["table"] not in PUBLIC_TABLES:
                errors.append(
                    f"R2: política '{p['name']}' em '{p['table']}' usa "
                    f"USING/WITH CHECK (true) fora de dado público"
                )

    # R3/R4 — SECURITY DEFINER.
    for fn in functions:
        if not fn["definer"]:
            continue
        name = fn["name"]
        if not fn["search_path"]:
            errors.append(
                f"R3: função SECURITY DEFINER '{name}' sem SET search_path fixo"
            )
        if not fn["auth"]:
            if name in ALLOWLIST_NO_AUTH_CHECK:
                continue
            if name in TRIGGER_FUNCTIONS or name.startswith(TRIGGER_PREFIXES):
                continue
            if name in revokes:
                continue
            errors.append(
                f"R4: função SECURITY DEFINER '{name}' sem check de "
                f"autorização interno, sem REVOKE FROM public e fora da "
                f"allowlist — exporia escrita/leitura via RPC"
            )

    # R5 — segredo em código de cliente.
    src_dir = root / "src"
    if src_dir.exists():
        for f in sorted(src_dir.rglob("*.ts*")):
            code = strip_ts_comments(f.read_text(errors="ignore"))
            for token in ("service_role", "SUPABASE_SERVICE_ROLE_KEY", "sb_secret_"):
                if token in code:
                    errors.append(
                        f"R5: segredo '{token}' em código de cliente: {f}"
                    )
    env_example = root / ".env.example"
    if env_example.exists():
        for line in env_example.read_text(errors="ignore").splitlines():
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, _, value = line.partition("=")
            if value.strip() and re.search(
                r"SERVICE_ROLE|SECRET|sb_secret", key, re.I
            ):
                errors.append(
                    f"R5: .env.example traz valor real para '{key.strip()}'"
                )

    if errors:
        print(f"rls-guard: {len(errors)} violação(ões) — A37 NÃO PASSA")
        for e in errors:
            print(f"  - {e}")
        return 1
    print(
        f"rls-guard: OK — {len(created)} tabelas com RLS, "
        f"{len(policies)} políticas, {len(functions)} funções verificadas"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
