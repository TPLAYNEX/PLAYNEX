"""Genera el kit final del logo GNOHUB (antes PuntoLab) — propuesta «Teselas».

Salida en la carpeta brand/ del proyecto: SVG (texto convertido a trazos) y PNG.
"""
import os
import subprocess
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.boundsPen import BoundsPen

FONT = "/home/claude/outfitio/outfit-fonts/fonts/ttf/Outfit-SemiBold.ttf"
OUT = os.path.dirname(os.path.abspath(__file__))
NAME = "GNOHUB"
PREFIX = "gnohub"

PETROL = "#0D4C5A"
TURQ = "#2BD4C4"
TURQ_DARK = "#0E9E92"
MIST = "#E8F3F2"
WHITE = "#FFFFFF"
BLACK = "#0A1F24"


def wordmark_path(text=NAME, size=100.0, tracking=0.03):
    """Devuelve (d, ancho, alto_mayúsculas) del texto como trazo, con la línea base en y=cap."""
    font = TTFont(FONT)
    gs = font.getGlyphSet()
    cmap = font.getBestCmap()
    upm = font["head"].unitsPerEm
    cap = font["OS/2"].sCapHeight
    scale = size / upm
    pen = SVGPathPen(gs)
    x = 0.0
    names = [cmap[ord(c)] for c in text]
    for i, name in enumerate(names):
        # y invertida: la línea base queda en y = cap*scale
        tp = TransformPen(pen, (scale, 0, 0, -scale, x, cap * scale))
        gs[name].draw(tp)
        x += gs[name].width * scale
        if i < len(names) - 1:
            x += tracking * size
    # ancho visual real (sin el avance final)
    bp = BoundsPen(gs)
    gs[names[-1]].draw(bp)
    last_adv = gs[names[-1]].width * scale
    right_bearing = (gs[names[-1]].width - bp.bounds[2]) * scale
    width = x - right_bearing
    first = BoundsPen(gs)
    gs[names[0]].draw(first)
    left = first.bounds[0] * scale
    return pen.getCommands(), left, width, cap * scale


def symbol(fg, acc, stroke=10):
    """Símbolo en caja 120×120: dos teselas que se cruzan con núcleo turquesa."""
    return (
        f'<rect x="20" y="20" width="54" height="54" rx="12" fill="none" stroke="{fg}" stroke-width="{stroke}"/>'
        f'<rect x="46" y="46" width="54" height="54" rx="12" fill="none" stroke="{fg}" stroke-width="{stroke}"/>'
        f'<rect x="51" y="51" width="18" height="18" rx="4" fill="{acc}"/>'
    )


def doc(w, h, body, bg=None, title=NAME):
    rect = f'<rect width="{w}" height="{h}" fill="{bg}"/>' if bg else ""
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{w:g}" height="{h:g}" viewBox="0 0 {w:g} {h:g}" role="img" aria-label="{title}">'
        f"<title>{title}</title>{rect}{body}</svg>\n"
    )


def horizontal(fg, acc, bg=None):
    d, left, ww, cap = wordmark_path(size=100)
    # símbolo de 120 (contenido 15..105) ; texto con mayúsculas de cap px centradas
    sym_h = 120
    gap = 26
    text_x = sym_h + gap - left
    pad = 0
    w = sym_h + gap + ww - left + 15
    ty = (sym_h - cap) / 2
    body = f'<g>{symbol(fg, acc)}</g><path transform="translate({text_x:.2f} {ty:.2f})" d="{d}" fill="{fg}"/>'
    # recorte de márgenes: el símbolo dibuja de 15 a 105 → desplazamos -15
    body = f'<g transform="translate(-15 -15)">{body}</g>'
    return doc(w - 15, sym_h - 30, body, bg)


def vertical(fg, acc, bg=None):
    d, left, ww, cap = wordmark_path(size=60)
    sym = 120
    w = max(ww - left, 90) + 0
    width = max(w, 90)
    sx = (width - 90) / 2 - 15
    tx = (width - (ww - left)) / 2 - left
    ty = 90 + 24
    body = f'<g transform="translate({sx:.2f} -15)">{symbol(fg, acc)}</g><path transform="translate({tx:.2f} {ty:.2f})" d="{d}" fill="{fg}"/>'
    return doc(width, ty + cap, body, bg)


def symbol_only(fg, acc, bg=None):
    return doc(90, 90, f'<g transform="translate(-15 -15)">{symbol(fg, acc)}</g>', bg, f"{NAME} símbolo")


def app_icon(size=1024, radius=True):
    r = 0.225 * 120 if radius else 0
    body = (
        f'<rect width="120" height="120" rx="{r:g}" fill="{PETROL}"/>'
        f'<g transform="translate(60 60) scale(0.78) translate(-60 -60)">{symbol(WHITE, TURQ)}</g>'
    )
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{size}" height="{size}" viewBox="0 0 120 120" role="img" aria-label="{NAME}">'
        f"<title>{NAME}</title>{body}</svg>\n"
    )


def favicon_small():
    """Versión simplificada para 16–32 px: trazos más gruesos."""
    body = (
        f'<rect width="120" height="120" rx="26" fill="{PETROL}"/>'
        f'<g transform="translate(60 60) scale(0.82) translate(-60 -60)">{symbol(WHITE, TURQ, stroke=13)}</g>'
    )
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><title>{NAME}</title>{body}</svg>\n'


def write(name, content):
    path = os.path.join(OUT, "svg", name)
    with open(path, "w") as f:
        f.write(content)
    return path


def png(svg_path, out_name, width=None, height=None):
    args = ["rsvg-convert", svg_path, "-o", os.path.join(OUT, "png", out_name)]
    if width:
        args += ["-w", str(width)]
    if height:
        args += ["-h", str(height)]
    subprocess.run(args, check=True)


def main():
    os.makedirs(os.path.join(OUT, "svg"), exist_ok=True)
    os.makedirs(os.path.join(OUT, "png"), exist_ok=True)
    variants = {
        "color": (PETROL, TURQ_DARK, None),
        "negativo": (WHITE, TURQ, None),
        "mono-petroleo": (PETROL, PETROL, None),
        "mono-negro": (BLACK, BLACK, None),
        "mono-blanco": (WHITE, WHITE, None),
    }
    for kind, fn in [("horizontal", horizontal), ("vertical", vertical), ("simbolo", symbol_only)]:
        for v, (fg, acc, bg) in variants.items():
            p = write(f"{PREFIX}-{kind}-{v}.svg", fn(fg, acc, bg))
            if kind == "simbolo":
                png(p, f"{PREFIX}-{kind}-{v}-512.png", width=512)
            else:
                png(p, f"{PREFIX}-{kind}-{v}-2000.png", width=2000)
                png(p, f"{PREFIX}-{kind}-{v}-600.png", width=600)
        # con fondo, para vista previa y redes
    p = write(f"{PREFIX}-horizontal-sobre-petroleo.svg", horizontal(WHITE, TURQ, PETROL))
    p = write(f"{PREFIX}-icono-app.svg", app_icon())
    for s in (1024, 512, 192, 180):
        png(p, f"{PREFIX}-icono-app-{s}.png", width=s)
    p = write(f"{PREFIX}-icono-app-cuadrado.svg", app_icon(radius=False))
    png(p, f"{PREFIX}-icono-app-cuadrado-1024.png", width=1024)
    p = write("favicon.svg", favicon_small())
    for s in (16, 32, 48):
        png(p, f"favicon-{s}.png", width=s)
    print("ok")


if __name__ == "__main__":
    main()
