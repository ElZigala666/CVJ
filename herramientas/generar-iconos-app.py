"""Iconos de la app (Ajustes → Icono de la app): genera img/iconos/ a partir del diseño.

Uso:  python herramientas/generar-iconos-app.py <carpeta temporal> [fuente Space Grotesk .woff2]
Dibuja los SVG con Chrome sin ventana (una hoja de contactos) y los recorta con Pillow.
Por variante: -512, -192, -mask (512), -180 (iPhone), -64 (pestaña) y su .webmanifest.
Además, cp-64.png: el icono de la pestaña dentro de CP. La lista, también en js/icono-app.js.
"""
import json
import math
import subprocess
import sys
from pathlib import Path
from PIL import Image, ImageDraw

RAIZ = Path(__file__).resolve().parent.parent
SALIDA = RAIZ / 'img' / 'iconos'
CHROME = r'C:\Program Files\Google\Chrome\Application\chrome.exe'
HEX = 'M256 86 403 171v170L256 426 109 341V171z'
FLECHA = 'M176 292 256 212 336 292'
FINA = 'M186 288 256 218 326 288'


def linea(d, color, ancho, extra=''):
    return f'<path d="{d}" stroke="{color}" stroke-width="{ancho}" stroke-linecap="round" stroke-linejoin="round" fill="none" {extra}/>'


def rect(c):
    return f'<rect width="512" height="512" fill="{c}"/>'


# id: (color base, (defs, fondo, logo)) con escala 1.12 / 0.92 (1.0 / 0.82 los gamberros)
VAR = {
    'clasico': ('#FFE600', '', rect('#FFE600'), f'<path d="{HEX}" fill="#141218"/>' + linea(FLECHA, '#FFE600', 46)),
    'oscuro': ('#0B0A0F', '<radialGradient id="osc" cx="50%" cy="20%" r="80%"><stop offset="0" stop-color="#2A2733"/><stop offset="1" stop-color="#0B0A0F"/></radialGradient>',
               rect('url(#osc)'), f'<path d="{HEX}" fill="none" stroke="#FFE600" stroke-width="20" stroke-linejoin="round"/>' + linea(FINA, '#FFE600', 30)),
    'claro': ('#FFFFFF', '', rect('#FFFFFF'), '<path d="M256 100 403 185v170L256 440 109 355V185z" fill="#E9E5DA"/>' + f'<path d="{HEX}" fill="#FFE600"/>' + linea(FLECHA, '#141218', 46)),
    'neon': ('#07050C', '<radialGradient id="neo" cx="50%" cy="50%" r="70%"><stop offset="0" stop-color="#2A0D3A"/><stop offset="1" stop-color="#07050C"/></radialGradient><filter id="glow" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="9" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>',
             rect('url(#neo)'), f'<path d="{HEX}" fill="rgba(255,62,165,.08)" stroke="#FF3EA5" stroke-width="14" stroke-linejoin="round" filter="url(#glow)"/>' + linea(FINA, '#3EF0FF', 20, 'filter="url(#glow)"') + f'<path d="{HEX}" fill="none" stroke="#FFD1EA" stroke-width="4" stroke-linejoin="round"/>' + linea(FINA, '#E0FDFF', 6)),
    'dorado': ('#060504', '<radialGradient id="obg" cx="50%" cy="30%" r="80%"><stop offset="0" stop-color="#2A2016"/><stop offset="1" stop-color="#060504"/></radialGradient><linearGradient id="oro" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7A5410"/><stop offset=".3" stop-color="#F7D774"/><stop offset=".5" stop-color="#B8862B"/><stop offset=".72" stop-color="#FFF0B0"/><stop offset="1" stop-color="#8A6215"/></linearGradient><linearGradient id="oro2" x1="1" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#9A7020"/><stop offset=".5" stop-color="#FCE49A"/><stop offset="1" stop-color="#6A4A0E"/></linearGradient>',
               rect('url(#obg)'), f'<path d="{HEX}" fill="url(#oro)"/><path d="M256 114 379 185v142L256 398 133 327V185z" fill="url(#oro2)"/>' + linea('M176 296 256 216 336 296', '#FFF0B0', 42) + linea('M176 290 256 210 336 290', '#4A320A', 42)),
    'derretido': ('#FF3E8A', '', rect('#FF3E8A'), f'<g transform="rotate(-7 256 256)"><g fill="#FFE600"><path d="{HEX}"/><path d="M138 300h30v92a15 15 0 0 1-30 0z"/><path d="M196 340h38v118a19 19 0 0 1-38 0z"/><path d="M286 360h26v66a13 13 0 0 1-26 0z"/><path d="M344 300h24v130a12 12 0 0 1-24 0z"/></g>' + linea(FLECHA, '#141218', 46) + '<circle cx="352" cy="480" r="10" fill="#FFE600"/></g>'),
    'pegatina': ('#2A2218', '<pattern id="peg" width="22" height="22" patternUnits="userSpaceOnUse"><circle cx="11" cy="11" r="4" fill="#3A2E10"/></pattern>',
                 rect('#2A2218') + rect('url(#peg)'), f'<g transform="rotate(-11 256 256)"><path d="M256 98 403 183v170L256 438 109 353V183z" fill="rgba(0,0,0,.45)"/><path d="{HEX}" fill="#FFE600" stroke="#FFFFFF" stroke-width="30" stroke-linejoin="round"/>' + linea(FLECHA, '#141218', 46) + '</g><g transform="rotate(14 372 150)"><circle cx="372" cy="150" r="62" fill="#E63946" stroke="#FFFFFF" stroke-width="10"/><text x="372" y="176" text-anchor="middle" font-family="Space Grotesk, sans-serif" font-weight="700" font-size="76" fill="#FFFFFF">S</text></g>'),
}
GRAD = {  # id: (inicio, final, tipo, hexágono, flecha, theme_color)
    'g-medianoche': ('#2B3A80', '#0B0F24', 'solid', '#FFE600', '#0B0F24', '#0B0F24'),
    'g-aurora': ('#7A35B5', '#140F1F', 'tinted', 'rgba(255,255,255,.14)', '#FFE600', '#140F1F'),
    'g-bosque': ('#23805E', '#0A1A14', 'solid', '#8FF5C4', '#0A1A14', '#0A1A14'),
    'g-brasa': ('#FF6B3D', '#5A0F2E', 'solid', '#FFE7BC', '#5A0F2E', '#5A0F2E'),
    'g-oceano': ('#1FB5CC', '#0A2540', 'mini', 'rgba(255,255,255,.9)', '#0A2540', '#0A2540'),
    'g-tinta': ('#22202A', '#0B0A0F', 'mini', 'rgba(255,255,255,.12)', '#FFE600', '#0B0A0F'),
    'g-melocoton': ('#FFD6BC', '#FF94A6', 'solid', '#FFFFFF', '#FF6B7A', '#FFD6BC'),
    'g-lavanda': ('#F1EDFF', '#B9A9F2', 'mini', 'rgba(255,255,255,.75)', '#4C3CA8', '#F1EDFF'),
    'g-menta': ('#E4FAF0', '#96DFC2', 'solid', '#0F3D2E', '#96DFC2', '#E4FAF0'),
    'g-cielo': ('#E6F4FF', '#93C3F4', 'outline', '#1E3A8A', '#1E3A8A', '#E6F4FF'),
    'g-limon': ('#FFF9C4', '#FFE600', 'mini', '#141218', '#FFE600', '#FFF9C4'),
    'g-papel': ('#F7F6F2', '#E6E3DA', 'mini', 'rgba(20,18,24,.08)', '#141218', '#F7F6F2'),
}
CP = ('<defs><linearGradient id="v" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#9A2620"/><stop offset="1" stop-color="#5E120F"/></linearGradient></defs>'
      '<rect width="512" height="512" fill="url(#v)"/><rect x="26" y="26" width="460" height="460" rx="92" fill="none" stroke="#C9973F" stroke-width="28"/>'
      '<g stroke="#FFD27A" stroke-width="32" stroke-linecap="round" stroke-dasharray="0 64"><path d="M96 92H420M96 420H420"/></g>'
      '<text x="256" y="336" text-anchor="middle" font-family="Space Grotesk, sans-serif" font-weight="700" font-size="236" fill="#F6EBDD">CP</text>')


def dibujo(v, mask, peq=False):
    k = .92 if mask else 1.12
    if v in ('derretido', 'pegatina'):
        k = .82 if mask else 1.0
    if v in GRAD:
        a, b, t, hexa, fle, _ = GRAD[v]
        if t == 'mini':
            k *= .62
        ol = t == 'outline'
        defs = (f'<linearGradient id="gr" x1="0" y1="0" x2="0.6" y2="1"><stop offset="0" stop-color="{a}"/><stop offset="1" stop-color="{b}"/></linearGradient>'
                '<radialGradient id="hl" cx="20%" cy="8%" r="75%"><stop offset="0" stop-color="#FFF" stop-opacity=".22"/><stop offset="1" stop-color="#FFF" stop-opacity="0"/></radialGradient>')
        fondo = rect('url(#gr)') + rect('url(#hl)')
        logo = (f'<path d="{HEX}" fill="none" stroke="{hexa}" stroke-width="18" stroke-linejoin="round"/>' if ol else f'<path d="{HEX}" fill="{hexa}"/>') + linea(FLECHA, fle, 28 if ol else 40 if t == 'mini' else 46)
    else:
        _, defs, fondo, logo = VAR[v]
        if v == 'oscuro' and peq:  # en pequeño, trazo más grueso (nota del diseño)
            logo = logo.replace('stroke-width="20"', 'stroke-width="32"').replace('stroke-width="30"', 'stroke-width="46"')
    return f'<defs>{defs}</defs>{fondo}<g transform="translate(256 256) scale({k:.4f}) translate(-256 -256)">{logo}</g>'


def pixel(lado, mask):
    """Retro pixel: cuadrícula de 24 sin suavizado (y líneas de barrido)."""
    k = .92 if mask else 1.12
    N, R, c, s = 24, 170 * k, 256, 512 / 24
    img = Image.new('RGB', (lado, lado), '#24163D')
    d = ImageDraw.Draw(img)

    def dentro(x, y):
        dx, dy = abs(x - c), abs(y - c)
        return dx <= R * .866 and dy <= R - dx * .57735

    P = [(c + (x - c) * k, c + (y - c) * k) for x, y in ((176, 292), (256, 212), (336, 292))]

    def seg(x, y, a, b):
        vx, vy = b[0] - a[0], b[1] - a[1]
        t = max(0, min(1, ((x - a[0]) * vx + (y - a[1]) * vy) / (vx * vx + vy * vy)))
        return math.hypot(x - a[0] - t * vx, y - a[1] - t * vy)

    def celda(i, j, color):
        u = lado / N
        d.rectangle([round(i * u), round(j * u), round((i + 1) * u) - 1, round((j + 1) * u) - 1], fill=color)

    for j in range(N):
        for i in range(N):
            x, y = (i + .5) * s, (j + .5) * s
            if not dentro(x, y):
                continue
            borde = not all((dentro(x + s, y), dentro(x - s, y), dentro(x, y + s), dentro(x, y - s)))
            celda(i, j, '#181018' if min(seg(x, y, P[0], P[1]), seg(x, y, P[1], P[2])) <= 24 * k else '#C07A10' if borde else '#F8D838')
    for i, j in ((2, 3), (20, 2), (4, 19), (21, 20), (18, 6), (3, 11)):
        celda(i, j, '#FFFFFF')
    if lado >= 180:
        px = img.load()
        for y in range(lado):
            if y % 4 < 2:
                for x in range(lado):
                    px[x, y] = tuple(round(q * .82) for q in px[x, y])
    return img


def redondear(img):
    """Pestaña: esquinas redondeadas (22 %)."""
    L = img.width
    m = Image.new('L', (L * 4, L * 4), 0)
    ImageDraw.Draw(m).rounded_rectangle([0, 0, L * 4 - 1, L * 4 - 1], radius=L * 4 * .22, fill=255)
    img = img.convert('RGBA')
    img.putalpha(m.resize((L, L), Image.LANCZOS))
    return img


def main():
    tmp = Path(sys.argv[1]).resolve()
    fuente = Path(sys.argv[2]).resolve().as_uri() if len(sys.argv) > 2 else ''
    SALIDA.mkdir(parents=True, exist_ok=True)
    ids = [*VAR, *GRAD]
    celdas = []
    for v in ids:
        celdas += [dibujo(v, False), dibujo(v, True), dibujo(v, False, True)]
    celdas.append(CP)
    # Cada dibujo en su iframe (los ids de los degradados se repiten): 6 por fila.
    def svg(x):
        return ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512" style="display:block">' + x + '</svg>')
    estilo = f'<style>@font-face{{font-family:"Space Grotesk";font-weight:700;src:url("{fuente}")}}body{{margin:0}}</style>'
    cuerpo = ''
    for i, x in enumerate(celdas):
        for n in ('osc', 'neo', 'glow', 'obg', 'oro2', 'oro', 'peg', 'gr', 'hl', 'v'):
            x = x.replace(f'id="{n}"', f'id="{n}{i}"').replace(f'url(#{n})', f'url(#{n}{i})')
        cuerpo += f'<div style="position:absolute;left:{i % 6 * 512}px;top:{i // 6 * 512}px">{svg(x)}</div>'
    (tmp / 'hoja.html').write_text('<!doctype html><meta charset="utf-8">' + estilo + cuerpo, encoding='utf-8')
    filas = -(-len(celdas) // 6)
    subprocess.run([CHROME, '--headless', '--disable-gpu', '--hide-scrollbars', '--allow-file-access-from-files', f'--user-data-dir={tmp / "perfil"}',
                    '--virtual-time-budget=3000', f'--window-size=3072,{filas * 512}', f'--screenshot={tmp / "hoja.png"}', (tmp / 'hoja.html').as_uri()], check=True, capture_output=True)
    hoja = Image.open(tmp / 'hoja.png').convert('RGB')
    corte = lambda i: hoja.crop((i % 6 * 512, i // 6 * 512, i % 6 * 512 + 512, i // 6 * 512 + 512))
    peq = lambda im, n: im.resize((n, n), Image.LANCZOS)
    guardar = lambda im, n: im.save(SALIDA / n, optimize=True)
    for i, v in enumerate(ids):
        a, m, p = corte(i * 3), corte(i * 3 + 1), corte(i * 3 + 2)
        guardar(a, f'{v}-512.png'); guardar(m, f'{v}-mask.png')
        guardar(peq(a, 192), f'{v}-192.png'); guardar(peq(a, 180), f'{v}-180.png')
        guardar(redondear(peq(p, 64)), f'{v}-64.png')
    for n in (512, 192, 180):
        guardar(pixel(n, False), f'pixel-{n}.png')
    guardar(pixel(512, True), 'pixel-mask.png')
    guardar(redondear(pixel(72, False).resize((64, 64), Image.LANCZOS)), 'pixel-64.png')
    guardar(redondear(peq(corte(len(ids) * 3), 64)), 'cp-64.png')
    # Un manifest por variante: el de siempre con otros iconos y colores (rutas desde img/iconos/).
    base = json.loads((RAIZ / 'manifest.webmanifest').read_text(encoding='utf-8'))
    for v in [*ids, 'pixel']:
        fondo = GRAD[v][1] if v in GRAD else VAR[v][0] if v in VAR else '#24163D'
        x = dict(base, start_url='../../', scope='../../', background_color=fondo, theme_color=GRAD[v][5] if v in GRAD else fondo, icons=[
            {'src': f'{v}-192.png', 'sizes': '192x192', 'type': 'image/png', 'purpose': 'any'},
            {'src': f'{v}-512.png', 'sizes': '512x512', 'type': 'image/png', 'purpose': 'any'},
            {'src': f'{v}-mask.png', 'sizes': '512x512', 'type': 'image/png', 'purpose': 'maskable'}])
        (SALIDA / f'{v}.webmanifest').write_text(json.dumps(x, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


if __name__ == '__main__':
    main()
