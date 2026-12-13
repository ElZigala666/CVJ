// #eventos: "Eventos pasados": los archivados (a mano o solos, al pasar su fecha de fin), el último
// primero, con quién ganó la porra. Tocar uno abre su página con los resultados (#evento/{id}).
import { icono } from '../icons.js';
import * as datos from '../datos.js';
import * as ev from '../eventos.js';
import { esc, avatar, pintarHtml, esperaDatos, estadoVacio } from '../ui.js';
import { volver } from '../navegacion.js';

const FECHA = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Madrid' });

function tarjeta(e) {
  const img = ev.imagenDe(e);
  const p = ev.esGala(e) ? ev.porra(e.id) : null;
  const g = p?.ganadores ?? [];
  const resumen = g.length
    ? `${g.map((f) => avatar(f.u, 24)).join('')}<span><strong>${esc(ev.nombres(g.map((f) => f.u)))}</strong> ${g.length > 1 ? 'ganaron' : 'ganó'} la porra con ${g[0].puntos} ${g[0].puntos === 1 ? 'punto' : 'puntos'}</span>`
    : `<span>${ev.esGala(e) ? 'Sin ganador de la porra' : 'Anuncio'}</span>`;
  return `
    <a class="evento-pasado" href="#evento/${esc(e.id)}" data-k="ev-${esc(e.id)}" style="--evento:${esc(ev.colorDe(e))}">
      ${img ? `<img src="${esc(img)}" alt="" loading="lazy" decoding="async" crossorigin="anonymous" style="object-position:${ev.foco(e)}">` : ''}
      <span class="evento-banner-velo"></span>
      <span class="evento-pasado-texto">
        <small>${esc(FECHA.format(new Date(e.fecha_clave ?? e.fin)))}</small>
        <strong class="evento-pasado-titulo">${esc(e.titulo)}</strong>
        <span class="evento-pasado-porra">${resumen}</span>
      </span>
    </a>`;
}

export function render(el) {
  const pintar = () => {
    if (!el.hidden) document.title = 'CVJ · Eventos pasados';
    const lista = ev.pasados();
    pintarHtml(el, `
      <section class="evento-editar eventos-pasados">
        <header class="cementerio-cab">
          <button type="button" class="boton-cuadrado" data-accion="atras" aria-label="Volver">${icono('atras', { tam: 20, color: 'var(--texto)' })}</button>
          <div class="cementerio-cab-texto"><h1 class="cementerio-titulo evento-editar-titulo">Eventos pasados</h1></div>
        </header>
        ${lista.length ? `<div class="eventos-pasados-lista">${lista.map(tarjeta).join('')}</div>`
          : datos.estadoCarga() === 'frescos' ? estadoVacio({ icono: 'trofeo', titulo: 'Todavía ninguno', texto: 'Cuando termine una gala o un anuncio, se queda aquí con sus resultados y su porra.' })
            : `<div class="vacio">${esperaDatos(datos.estadoCarga(), '', 'vacio-texto')}</div>`}
      </section>`);
  };
  const clic = (e) => { if (e.target.closest('[data-accion="atras"]')) volver('#inicio'); };
  el.addEventListener('click', clic);
  pintar();
  const quitar = datos.suscribir(pintar);
  return () => { quitar(); el.removeEventListener('click', clic); };
}
