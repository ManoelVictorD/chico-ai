#!/usr/bin/env python3
"""Gera src/data/seed.ts a partir de estabelecimentos-francisco-dumont.json.

Converte o campo `horario` (string livre, ex.: "seg–sáb 05:00–22:00; dom 06:00–22:00")
em horas estruturadas por dia da semana, normaliza telefones para E.164 e marca
os itens não verificados como `pendente` (não aparecem no diretório público até
a validação em campo). Nada é inventado: campo ausente vira null.

Uso: python3 scripts/seed-from-json.py
Saída: src/data/seed.ts (e um resumo no stdout; falha se algum horário não parsear).
"""
import json
import re
import sys
import unicodedata
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = Path("/home/hatch/workspace/francisco-dumont/estabelecimentos-francisco-dumont.json")

DAYS = ["dom", "seg", "ter", "qua", "qui", "sex", "sab"]  # 0=dom ... 6=sab

# Categoria do JSON -> (id da categoria no app, nome)
CATEGORIES = {
    "padaria_lanchonete": ("padaria_lanchonete", "Padarias & Lanchonetes"),
    "mercado_mercearia": ("mercado_mercearia", "Mercados & Mercearias"),
    "farmacia": ("farmacia", "Farmácias"),
    "restaurante_bar_pizzaria": ("restaurante_bar_pizzaria", "Restaurantes, Bares & Pizzarias"),
    "beleza_barbearia": ("beleza_barbearia", "Beleza & Barbearia"),
    "posto_gasolina": ("posto_gasolina", "Posto de Gasolina"),
    "servico_publico": ("utilidade_publica", "Utilidade Pública"),
    # Itens só-CNPJ: categoria real a confirmar em campo; vão para o balde
    # neutro "Comércio & Serviços" e ficam pendentes (não aparecem no público).
    "empresa_registrada_cnpj_sem_contato": ("servicos", "Comércio & Serviços"),
}


def strip_accents(s: str) -> str:
    return "".join(
        c for c in unicodedata.normalize("NFD", s) if unicodedata.category(c) != "Mn"
    )


def norm_day(token: str) -> str:
    """Normaliza um token de dia: 'sáb' -> 'sab', 'seg' -> 'seg'."""
    t = strip_accents(token.strip().lower())
    if t in DAYS:
        return t
    raise ValueError(f"dia desconhecido: {token!r}")


def expand_day_token(token: str) -> list:
    """Expande 'seg' -> ['seg'] e 'seg–sáb' -> ['seg','ter','qua','qui','sex','sab']."""
    token = token.strip()
    m = re.split(r"[–\-]", token)
    if len(m) == 1:
        return [norm_day(m[0])]
    if len(m) == 2:
        start, end = norm_day(m[0]), norm_day(m[1])
        si, ei = DAYS.index(start), DAYS.index(end)
        out = []
        i = si
        while True:
            out.append(DAYS[i])
            if i == ei:
                break
            i = (i + 1) % 7
        return out
    raise ValueError(f"token de dia inválido: {token!r}")


TIME_RE = re.compile(r"(\d{1,2}):(\d{2})\s*[–\-]\s*(\d{1,2}):(\d{2})\s*$")


def parse_horario(raw):
    """Converte a string de horário em {dia: [abre, fecha] | null}.

    'fecha' pode ser menor que 'abre' (ex.: 08:00–01:00 = fecha na madrugada
    do dia seguinte); o app trata isso em isOpenNow. Retorna None se raw for null.
    """
    if raw is None:
        return None
    hours = {d: None for d in DAYS}
    for group in raw.split(";"):
        group = group.strip()
        if not group:
            continue
        m = TIME_RE.search(group)
        if not m:
            raise ValueError(f"horário sem faixa de hora: {group!r} (em {raw!r})")
        open_h, open_m, close_h, close_m = m.groups()
        open_s = f"{int(open_h):02d}:{open_m}"
        close_s = f"{int(close_h):02d}:{close_m}"
        days_part = group[: m.start()].strip()
        if strip_accents(days_part.lower()) in ("todos os dias", "todos os dias "):
            days = list(DAYS)
        else:
            days = []
            for token in days_part.split(","):
                days.extend(expand_day_token(token))
        for d in days:
            hours[d] = [open_s, close_s]
    return hours


def digits_only(phone):
    if phone is None:
        return None
    d = re.sub(r"\D", "", phone)
    return d if d else None


def ts_str(value):
    """String TypeScript com escape, ou null."""
    if value is None:
        return "null"
    return json.dumps(value, ensure_ascii=False)


def main() -> int:
    data = json.loads(SRC.read_text(encoding="utf-8"))
    items = data["estabelecimentos"]
    parsed = 0
    failed = []
    out_lines = []
    out_lines.append("// Seed inicial — gerado por scripts/seed-from-json.py a partir de")
    out_lines.append("// estabelecimentos-francisco-dumont.json (levantamento 06/12/2026).")
    out_lines.append("// NÃO edite à mão: regenere com o script. Campo ausente = null (nada inventado).")
    out_lines.append("// Itens com verificado=false entram como status 'pendente' (fora do diretório")
    out_lines.append("// público) até a validação em campo com o Manoel.")
    out_lines.append("")
    out_lines.append('import type { BusinessSeed } from "../lib/types";')
    out_lines.append("")
    out_lines.append("export const SEED_BUSINESSES: BusinessSeed[] = [")
    for b in items:
        try:
            hours = parse_horario(b.get("horario"))
            parsed += 1
        except ValueError as exc:
            failed.append((b["id"], b.get("horario"), str(exc)))
            hours = None
        cat_id, _ = CATEGORIES[b["categoria"]]
        status = "ativo" if b.get("verificado") else "pendente"
        tel = digits_only(b.get("telefone"))
        wa = digits_only(b.get("whatsapp"))
        # E.164 com + para tel/whatsapp
        tel_e164 = f"+{tel}" if tel else None
        wa_e164 = f"+{wa}" if wa else None
        hours_ts = "null"
        if hours is not None:
            parts = []
            for d in DAYS:
                v = hours[d]
                parts.append(f"{d}: {json.dumps(v) if v else 'null'}")
            hours_ts = "{ " + ", ".join(parts) + " }"
        out_lines.append("  {")
        out_lines.append(f"    id: {ts_str(b['id'])},")
        out_lines.append(f"    nome: {ts_str(b['nome'])},")
        out_lines.append(f"    categoria_id: {ts_str(cat_id)},")
        out_lines.append(f"    descricao: null,")
        out_lines.append(f"    endereco: {ts_str(b.get('endereco'))},")
        out_lines.append(f"    bairro: {ts_str(b.get('bairro'))},")
        out_lines.append(f"    cep: {ts_str(b.get('cep'))},")
        out_lines.append(f"    latitude: {b.get('latitude') if b.get('latitude') is not None else 'null'},")
        out_lines.append(f"    longitude: {b.get('longitude') if b.get('longitude') is not None else 'null'},")
        out_lines.append(f"    place_id: {ts_str(b.get('place_id'))},")
        out_lines.append(f"    telefone: {ts_str(tel_e164)},")
        out_lines.append(f"    whatsapp: {ts_str(wa_e164)},")
        out_lines.append(f"    instagram: {ts_str(b.get('instagram'))},")
        out_lines.append(f"    facebook: {ts_str(b.get('facebook'))},")
        out_lines.append(f"    website: {ts_str(b.get('website'))},")
        out_lines.append(f"    pix_chave: null,")
        out_lines.append(f"    pix_tipo: null,")
        out_lines.append(f"    plano_status: 'trial',")
        out_lines.append(f"    plano_ate: null,")
        out_lines.append(f"    horario: {hours_ts},")
        out_lines.append(f"    horario_original: {ts_str(b.get('horario'))},")
        out_lines.append(f"    foto_url: null,")
        out_lines.append(f"    verificado: {str(bool(b.get('verificado'))).lower()},")
        out_lines.append(f"    status: {ts_str(status)},")
        out_lines.append(f"    fonte: {ts_str(b.get('fonte'))},")
        out_lines.append(f"    observacao: {ts_str(b.get('observacoes'))},")
        out_lines.append("  },")
    out_lines.append("];")
    out_lines.append("")
    out_lines.append("export const SEED_CATEGORIES = [")
    seen = []
    for _key, (cid, nome) in CATEGORIES.items():
        if cid in seen:
            continue
        seen.append(cid)
        out_lines.append(f"  {{ id: {ts_str(cid)}, nome: {ts_str(nome)} }},")
    out_lines.append("];")
    out_lines.append("")
    out = "\n".join(out_lines)
    target = ROOT / "src" / "data" / "seed.ts"
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(out, encoding="utf-8")
    ativos = sum(1 for b in items if b.get("verificado"))
    print(f"total: {len(items)} | ativos: {ativos} | pendentes: {len(items) - ativos}")
    print(f"horários parseados: {parsed}/{len(items)}")
    if failed:
        print("FALHAS DE PARSE:")
        for fid, raw, err in failed:
            print(f"  {fid}: {raw!r} -> {err}")
        return 1
    print(f"escrito: {target}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
