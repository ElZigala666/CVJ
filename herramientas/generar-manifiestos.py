"""Un manifest por icono de la app y fondo (img/manifiestos/{icono}-{fondo}.webmanifest): theme_color y
background_color = el color del fondo, para que ni la pantalla de arranque ni las barras del sistema
salgan en blanco. Los elige js/apariencia.js (ponerManifiesto) y, antes de pintar, index.html.
Parte de manifest.webmanifest y de los de img/iconos/. Volver a ejecutarlo si cambian los iconos o los fondos."""
import json
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
SALIDA = RAIZ / 'img' / 'manifiestos'
# Los mismos colores que FONDOS (js/apariencia.js). "Tu imagen" usa carbon o blanco.
FONDOS = {'blanco': '#FFFFFF', 'niebla': '#F1F0F6', 'papel': '#F7F3EB', 'medianoche': '#0D1020',
          'aurora': '#140F1F', 'bosque': '#0C1613', 'carbon': '#121214', 'acento': '#121016'}

SALIDA.mkdir(exist_ok=True)
origen = {'cvj': RAIZ / 'manifest.webmanifest'} | {p.stem: p for p in sorted((RAIZ / 'img' / 'iconos').glob('*.webmanifest'))}
for icono, ruta in origen.items():
    m = json.loads(ruta.read_text(encoding='utf-8'))
    m['start_url'] = m['scope'] = '../../'
    for i in m['icons']:
        i['src'] = i['src'].replace('img/', '../') if icono == 'cvj' else f"../iconos/{i['src']}"
    for fondo, color in FONDOS.items():
        x = dict(m, theme_color=color, background_color=color)
        (SALIDA / f'{icono}-{fondo}.webmanifest').write_text(json.dumps(x, ensure_ascii=False) + '\n', encoding='utf-8', newline='\n')
