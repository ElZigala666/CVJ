// Ajustes → Eventos: para todos, "Eventos pasados" (#eventos); para el admin, además, la lista con su
// estado (Activo, Programado, Borrador, Archivado) y "Nuevo evento" (js/pantallas/evento-editar.js).
import { icono } from './icons.js';
import { esc } from './ui.js';
import * as datos from './datos.js';
import * as ev from './eventos.js';
import { usuarioActual } from './sesion.js';

const ORDEN = ['activo', 'programado', 'borrador', 'archivado'];

export function bloqueEventos() {
  const admin = !!datos.usuario(usuarioActual()?.id)?.es_admin;
  const pasados = ev.pasados().length;
  const lista = admin ? [...datos.eventos()].sort((a, b) => ORDEN.indexOf(ev.estadoDe(a)) - ORDEN.indexOf(ev.estadoDe(b)) || new Date(b.inicio) - new Date(a.inicio)) : [];
  return `
    <a class="enlace-fila" href="#eventos">
      ${icono('trofeo', { tam: 20, color: 'var(--acento)', trazo: 'var(--superficie)' })}
      <span class="enlace-fila-texto">Eventos pasados<small>${pasados ? `${pasados} con sus resultados y su porra` : 'Aún no hay ninguno'}</small></span>
      ${icono('adelante', { tam: 18, color: 'var(--texto-2)' })}
    </a>
    ${admin ? `
      <section class="ajustes-bloque">
        <span class="campo-titulo">Gestionar eventos</span>
        ${lista.length ? `<div class="grupo-lista">${lista.map((e) => {
          const n = datos.categoriasDe(e.id).length;
          return `
          <a class="grupo-persona grupo-evento" href="#evento/${esc(e.id)}/editar" data-k="ev-${esc(e.id)}">
            <span class="grupo-evento-color" style="background:${esc(ev.colorDe(e))}"></span>
            <span class="grupo-persona-texto"><strong>${esc(e.titulo)}</strong><small>${ev.NOMBRE_ESTADO[ev.estadoDe(e)]} · ${ev.esGala(e) ? `Gala con porra${n ? ` · ${n} ${n === 1 ? 'categoría' : 'categorías'}` : ''}` : 'Anuncio'}</small></span>
            ${icono('adelante', { tam: 16, color: 'var(--texto-2)' })}
          </a>`;
        }).join('')}</div>` : '<p class="ajustes-nota">Un anuncio (banner con enlace y cuenta atrás) o una gala con porra: salen arriba en Inicio.</p>'}
        <a class="boton-secundario con-icono" href="#evento/nuevo">${icono('mas', { tam: 18, color: 'currentColor' })}<span>Nuevo evento</span></a>
      </section>` : ''}`;
}
