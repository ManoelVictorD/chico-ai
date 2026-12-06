#!/usr/bin/env python3
"""Gera os ícones do PWA do Chico Aí (192, 512 e maskable 512).

Identidade própria: quadrado verde arredondado, cestinha de compras branca
(mercado da cidade) e um ponto âmbar (oferta). Sem texto — o ícone tem que
ser legível a 48px na tela inicial do celular.
"""
from PIL import Image, ImageDraw

GREEN = (30, 107, 60, 255)
GREEN_DARK = (20, 83, 45, 255)
CREAM = (250, 247, 242, 255)
AMBER = (232, 163, 23, 255)


def draw_basket(draw, cx, cy, s):
    """Cestinha de compras: alça + corpo trapezoidal + listras."""
    # Alça
    draw.arc(
        [cx - s * 0.28, cy - s * 0.52, cx + s * 0.28, cy - s * 0.05],
        start=180,
        end=360,
        fill=CREAM,
        width=max(3, int(s * 0.07)),
    )
    # Corpo (trapézio)
    top_y = cy - s * 0.08
    bot_y = cy + s * 0.32
    draw.polygon(
        [
            (cx - s * 0.34, top_y),
            (cx + s * 0.34, top_y),
            (cx + s * 0.24, bot_y),
            (cx - s * 0.24, bot_y),
        ],
        fill=CREAM,
    )
    # Listras verticais (recortadas no verde do fundo)
    for dx in (-0.14, 0.0, 0.14):
        x = cx + dx * s
        draw.line(
            [(x - s * 0.02, top_y + s * 0.04), (x - s * 0.012, bot_y - s * 0.03)],
            fill=GREEN,
            width=max(3, int(s * 0.045)),
        )
    # Ponto âmbar (oferta) no canto da cesta
    r = s * 0.075
    draw.ellipse(
        [cx + s * 0.30 - r, cy - s * 0.16 - r, cx + s * 0.30 + r, cy - s * 0.16 + r],
        fill=AMBER,
    )


def make_icon(size, maskable=False):
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    pad = int(size * (0.10 if maskable else 0.06))
    # Fundo verde arredondado (maskable: ocupa tudo, com margem de segurança)
    if maskable:
        draw.rectangle([0, 0, size, size], fill=GREEN)
        draw.rounded_rectangle(
            [pad, pad, size - pad, size - pad],
            radius=int(size * 0.16),
            fill=GREEN_DARK,
        )
    else:
        draw.rounded_rectangle(
            [0, 0, size, size], radius=int(size * 0.22), fill=GREEN
        )
    draw_basket(draw, size / 2, size / 2, size * 0.62)
    return img


if __name__ == "__main__":
    import sys
    from pathlib import Path

    out = Path(__file__).resolve().parent.parent / "public" / "icons"
    out.mkdir(parents=True, exist_ok=True)
    make_icon(192).save(out / "icon-192.png")
    make_icon(512).save(out / "icon-512.png")
    make_icon(512, maskable=True).save(out / "maskable-512.png")
    print("ícones gerados em", out)
    sys.exit(0)
