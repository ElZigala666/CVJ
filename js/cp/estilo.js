// "Estilo de tu sala" (Ajustes de CP, cp-diseno-v2 19): los seis estilos con su vista previa (las piezas de
// verdad) y el color de acento. Cada cambio se ve y se guarda al momento. Solo cambia MI CP: los demás ven
// mi sala con su propio estilo. La forma de cada uno está en css/cp-salas.css.
import { esc, aviso, avatar, chipLetra } from '../ui.js';
import { abrirHoja } from '../hoja.js';
import { usuarioActual } from '../sesion.js';
import * as cvj from '../datos.js';
import { PALETA_ACENTO } from '../apariencia.js';
import * as datos from './datos.js';
import * as prefs from './preferencias.js';
import { htmlDestacada } from './actividad.js';
import { matriz, poster, tituloSeccion } from './ui.js';
import { urlFondo } from './tmdb.js';

let previa = 'resena';

/** Lo que se enseña: mi última película con nota (o una de ejemplo). */
function ejemplo() {
  const yo = usuarioActual().id;
  const v = datos.valoracionesDeUsuario(yo).filter((x) => x.nota != null && datos.medio(x.medio_id)?.tipo === 'pelicula').sort((a, b) => String(b.estado_en).localeCompare(String(a.estado_en)))[0];
  return v ? { v: { ...v, resena: v.resena?.trim() || 'Vedla en la pantalla más grande que podáis.' }, m: datos.medio(v.medio_id) } : null;
}

function htmlPrevia() {
  const yo = usuarioActual().id;
  const u = cvj.usuario(yo);
  const x = ejemplo();
  if (!x) return '<p class="ajustes-nota">Cuando puntúes una película, verás aquí cómo queda.</p>';
  if (previa === 'cabecera') {
    return `<div class="cp-sala"><div class="cp-perfil-telon"></div><section class="cp-sala-cab"><div class="cp-revista"><span>CP</span><span>Mi sala</span></div><div class="cp-sala-quien">${avatar(u, 64)}<div><small>Mi sala</small><h1>${esc(u.nombre)}</h1></div><span class="cp-sala-nota"><b>7.8</b>${chipLetra('B', 'sm')}</span></div></section></div>`;
  }
  if (previa === 'ficha') {
    return `<div class="cp-ficha cpe-ficha"><section class="cp-ficha-cab">${poster(x.m, { ancho: 110, clase: 'cp-poster-ficha' })}<div class="cp-ficha-datos"><h1>${esc(x.m.titulo)}</h1><span class="cp-ficha-meta">${esc(String(x.m.anio ?? ''))}</span></div></section><section class="cp-ficha-acciones"><span class="cp-ficha-estado activo">Vista</span><span class="cp-ficha-estado" data-cp-estado="quiero">Quiero verla</span></section></div>`;
  }
  return `${tituloSeccion('Lo último')}${htmlDestacada({ u, modo: 'vio', vs: [x.v], fecha: x.v.estado_en }, '', urlFondo)}<div class="cp-entrada cp-troquel en-ficha"><div class="cp-entrada-cuerpo"><div class="cp-entrada-quien"><strong>${esc(u.nombre)}</strong></div><p class="cp-entrada-resena">«${esc(x.v.resena)}»</p></div>${matriz({ ...x.v, favorita: false })}</div>`;
}

export function abrirEstilo() {
  abrirHoja({
    titulo: 'Estilo de tu sala',
    antetitulo: 'Ajustes de CP',
    html: '<div class="cpe" data-ref="e"></div>',
    alMontar(cuerpo) {
      const cont = cuerpo.querySelector('[data-ref="e"]');
      const pintar = () => {
        const p = prefs.de();
        const accCvj = cvj.usuario(usuarioActual().id)?.acento || '#7C3AED';
        cont.innerHTML = `
          <section class="cpe-previa">
            <div class="cpe-cab"><small>Vista previa</small><div class="cp-segmentado" role="tablist">${[['resena', 'Reseña'], ['cabecera', 'Cabecera'], ['ficha', 'Ficha']].map(([v, t]) => `<button type="button" role="tab" class="${previa === v ? 'activo' : ''}" aria-selected="${previa === v}" data-e-previa="${v}">${t}</button>`).join('')}</div></div>
            <div class="cpe-caja cp" inert>${htmlPrevia()}</div>
          </section>
          <h2 class="cpe-titulo">Elige un estilo</h2>
          <div class="cpe-estilos" role="radiogroup" aria-label="Estilo">
            ${Object.entries(prefs.SALAS).map(([id, s]) => `
              <button type="button" role="radio" aria-checked="${p.sala === id}" class="cpe-estilo${p.sala === id ? ' activo' : ''}" data-e-sala="${id}"><i style="background:${s.muestra[0]}"><b style="background:${s.muestra[1]}"></b></i><strong>${esc(s.nombre)}</strong><small>${esc(s.sub)}</small></button>`).join('')}
          </div>
          <h2 class="cpe-titulo">Color de acento</h2>
          <div class="cpa-colores" role="radiogroup" aria-label="Color de acento">
            <button type="button" role="radio" class="cpa-color como-cvj${!p.acento ? ' activo' : ''}" aria-checked="${!p.acento}" data-e-acento="" style="--c:${esc(accCvj)}"><i></i><span>Como en CVJ</span></button>
            ${PALETA_ACENTO.map((c) => `<button type="button" role="radio" class="cpa-color${p.acento === c ? ' activo' : ''}" aria-checked="${p.acento === c}" data-e-acento="${c}" style="--c:${c}" aria-label="Color ${c}"><i></i></button>`).join('')}
          </div>
          <p class="ajustes-nota">El estilo y el acento solo cambian tu CP. Lo que ven tus amigos en tu sala sigue su propio estilo.</p>`;
      };
      pintar();
      cont.addEventListener('click', (e) => {
        const pv = e.target.closest('[data-e-previa]');
        if (pv) { previa = pv.dataset.ePrevia; pintar(); return; }
        const s = e.target.closest('[data-e-sala]');
        if (s) { prefs.guardar({ sala: s.dataset.eSala }, aviso); pintar(); return; }
        const a = e.target.closest('[data-e-acento]');
        if (a) { prefs.guardar({ acento: a.dataset.eAcento || null }, aviso); pintar(); }
      });
      const quitar = cvj.suscribir(pintar);
      const vigilar = new MutationObserver(() => { if (!cuerpo.isConnected) { quitar(); vigilar.disconnect(); } });
      vigilar.observe(document.body, { childList: true });
    },
  });
}
