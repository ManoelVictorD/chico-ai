#!/usr/bin/env python3
"""Gera supabase/seed.sql a partir de estabelecimentos-francisco-dumont.json.

Insere as categorias, os 37 estabelecimentos (27 ativos + 10 pendentes) e os
3 eventos conhecidos. Nada é inventado: campo ausente vira NULL.
Rode depois da migração 001_init.sql.

Uso: python3 scripts/seed-supabase.py
Saída: supabase/seed.sql
"""
import json
import re
import sys
import unicodedata
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = Path("/home/hatch/workspace/francisco-dumont/estabelecimentos-francisco-dumont.json")

CATEGORIES = [
    ("padaria_lanchonete", "Padarias & Lanchonetes", "bread", 1),
    ("mercado_mercearia", "Mercados & Mercearias", "cart", 2),
    ("farmacia", "Farmácias", "cross", 3),
    ("restaurante_bar_pizzaria", "Restaurantes, Bares & Pizzarias", "plate", 4),
    ("beleza_barbearia", "Beleza & Barbearia", "scissors", 5),
    ("posto_gasolina", "Posto de Gasolina", "fuel", 6),
    ("servicos", "Comércio & Serviços", "wrench", 7),
    ("turismo", "Turismo & Hospedagem", "star", 8),
    ("utilidade_publica", "Utilidade Pública", "pin", 9),
    ("outros", "Outros comércios", "pin", 10),
]

# categoria do JSON -> id da categoria no app
CAT_MAP = {
    "padaria_lanchonete": "padaria_lanchonete",
    "mercado_mercearia": "mercado_mercearia",
    "farmacia": "farmacia",
    "restaurante_bar_pizzaria": "restaurante_bar_pizzaria",
    "beleza_barbearia": "beleza_barbearia",
    "posto_gasolina": "posto_gasolina",
    "servico_publico": "utilidade_publica",
    "empresa_registrada_cnpj_sem_contato": "servicos",
}

EVENTS = [
    ("EV-001", "Réveillon Retro", "31 de dezembro de 2026", "2026-12-31",
     "Réveillon com entrada franca e DJ no Zill Lounge Bar.",
     "Zill Lounge Bar — Praça Wan Dick Dumont", "FD-018"),
    ("EV-002", "Festa do Divino Espírito Santo e Nossa Senhora da Conceição",
     "Meados de julho", None,
     "A festa tradicional da cidade, padroeira Nossa Senhora da Conceição.",
     "Centro — Praça da Matriz", None),
    ("EV-003", "Folia de Reis", "Janeiro", None,
     "Folia de Reis de Natal — tradição da cidade.",
     "Francisco Dumont", None),
]


DAYS = ["dom", "seg", "ter", "qua", "qui", "sex", "sab"]
TIME_RE = re.compile(r"(\d{1,2}):(\d{2})\s*[–\-]\s*(\d{1,2}):(\d{2})\s*$")


def strip_accents(s: str) -> str:
    return "".join(
        c for c in unicodedata.normalize("NFD", s) if unicodedata.category(c) != "Mn"
    )


def norm_day(token: str) -> str:
    t = strip_accents(token.strip().lower())
    if t in DAYS:
        return t
    raise ValueError(f"dia desconhecido: {token!r}")


def expand_day_token(token: str) -> list:
    m = re.split(r"[–\-]", token.strip())
    if len(m) == 1:
        return [norm_day(m[0])]
    if len(m) == 2:
        si, ei = DAYS.index(norm_day(m[0])), DAYS.index(norm_day(m[1]))
        out, i = [], si
        while True:
            out.append(DAYS[i])
            if i == ei:
                break
            i = (i + 1) % 7
        return out
    raise ValueError(f"token de dia inválido: {token!r}")


def parse_horario(raw):
    """Mesma conversão do scripts/seed-from-json.py (manter sincronizado)."""
    if raw is None:
        return None
    hours = {d: None for d in DAYS}
    for group in raw.split(";"):
        group = group.strip()
        if not group:
            continue
        m = TIME_RE.search(group)
        if not m:
            raise ValueError(f"horário sem faixa de hora: {group!r}")
        open_s = f"{int(m.group(1)):02d}:{m.group(2)}"
        close_s = f"{int(m.group(3)):02d}:{m.group(4)}"
        days_part = group[: m.start()].strip()
        if strip_accents(days_part.lower()) == "todos os dias":
            days = list(DAYS)
        else:
            days = []
            for token in days_part.split(","):
                days.extend(expand_day_token(token))
        for d in days:
            hours[d] = [open_s, close_s]
    return hours


def sql_json(value):
    if value is None:
        return "NULL"
    return "'" + json.dumps(value, ensure_ascii=False).replace("'", "''") + "'::jsonb"


def sql_str(value):
    if value is None:
        return "NULL"
    return "'" + str(value).replace("'", "''") + "'"


def sql_num(value):
    if value is None:
        return "NULL"
    return str(value)


def sql_bool(value):
    return "true" if value else "false"


def main() -> int:
    data = json.loads(SRC.read_text(encoding="utf-8"))
    items = data["estabelecimentos"]
    lines = []
    lines.append("-- Chico Aí — seed (gerado por scripts/seed-supabase.py)")
    lines.append("-- Levantamento 06/12/2026. Rode APÓS a migração 001_init.sql.")
    lines.append("-- 27 ativos (verificados) + 10 pendentes (a validar em campo).")
    lines.append("begin;")
    lines.append("")
    lines.append("-- Categorias")
    for cid, nome, icone, ordem in CATEGORIES:
        lines.append(
            f"insert into public.categories (id, nome, icone, ordem) values "
            f"({sql_str(cid)}, {sql_str(nome)}, {sql_str(icone)}, {ordem}) "
            f"on conflict (id) do nothing;"
        )
    lines.append("")
    lines.append("-- Comércios (seed; owner_id NULL = cadastro do levantamento, sem dono ainda)")
    for b in items:
        status = "ativo" if b.get("verificado") else "pendente"
        hours = parse_horario(b.get("horario"))
        lines.append(
            "insert into public.businesses (id, owner_id, nome, categoria_id, descricao, "
            "endereco, bairro, cep, latitude, longitude, place_id, telefone, whatsapp, "
            "instagram, facebook, website, pix_chave, pix_tipo, horario, horario_original, "
            "foto_url, verificado, status, plano_status, plano_ate, fonte, observacao, "
            "visualizacoes, cliques_whatsapp) values ("
            f"{sql_str(b['id'])}, NULL, {sql_str(b['nome'])}, "
            f"{sql_str(CAT_MAP[b['categoria']])}, NULL, "
            f"{sql_str(b.get('endereco'))}, {sql_str(b.get('bairro'))}, {sql_str(b.get('cep'))}, "
            f"{sql_num(b.get('latitude'))}, {sql_num(b.get('longitude'))}, "
            f"{sql_str(b.get('place_id'))}, "
            f"{sql_str(b.get('telefone'))}, {sql_str(b.get('whatsapp'))}, "
            f"{sql_str(b.get('instagram'))}, {sql_str(b.get('facebook'))}, {sql_str(b.get('website'))}, "
            f"NULL, NULL, {sql_json(hours)}, {sql_str(b.get('horario'))}, NULL, "
            f"{sql_bool(b.get('verificado'))}, {sql_str(status)}, 'trial', NULL, "
            f"{sql_str(b.get('fonte'))}, {sql_str(b.get('observacoes'))}, 0, 0"
            f") on conflict (id) do nothing;"
        )
    lines.append("")
    lines.append("-- Eventos da cidade")
    for eid, titulo, data_texto, data, descricao, local, bid in EVENTS:
        lines.append(
            f"insert into public.events (id, titulo, data_texto, data, descricao, local, business_id) values "
            f"({sql_str(eid)}, {sql_str(titulo)}, {sql_str(data_texto)}, {sql_str(data)}, "
            f"{sql_str(descricao)}, {sql_str(local)}, {sql_str(bid)}) "
            f"on conflict (id) do nothing;"
        )
    lines.append("")
    lines.append("commit;")
    target = ROOT / "supabase" / "seed.sql"
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text("\n".join(lines) + "\n", encoding="utf-8")
    ativos = sum(1 for b in items if b.get("verificado"))
    print(f"categorias: {len(CATEGORIES)} | comércios: {len(items)} ({ativos} ativos, {len(items)-ativos} pendentes) | eventos: {len(EVENTS)}")
    print(f"escrito: {target}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
