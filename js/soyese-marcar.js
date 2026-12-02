// "Soy ese": para aceptar un pacto hay que haber jugado o visto algo de la saga. Si falta, la pantalla
// del pacto enseña la lista y se marca con un toque (en juegos, como en Valorar; en CP, en su tabla).
import { esc, aviso } from './ui.js';
import { usuarioActual } from './sesion.js';
import * as datos from './datos.js';
import * as se from './soyese.js';

export function crearMarcador(grupo, pintar) {
  const cvj = se.ambitoDe(grupo) === 'cvj';
  const uid = usuarioActual()?.id;
  const s = { lista: null, error: false, ocupado: false, elegido: null };
  let cp = null; // js/cp/datos.js, solo si hace falta

  async function cargar() {
    s.error = false;
    try {
      if (cvj) {
        const ids = grupo[0] === 'g' ? datos.juegosDeSaga(grupo.slice(1)) : [Number(grupo.slice(1))];
        s.lista = ids.map((id) => {
          const j = datos.juegoConocido(id);
          return j && { id, nombre: j.nombre, anio: j.anio ?? '' };
        }).filter(Boolean);
      } else {
        const tmdb = await import('./cp/tmdb.js');
        cp = await import('./cp/datos.js');
        await cp.refrescar(); // sin lo mío fresco, se podría pisar una nota
        if (cp.estadoCarga() !== 'frescos') throw new Error('sin datos');
        const partes = grupo[0] === 'c' ? (cp.saga(grupo.slice(1)) ?? cp.saga(Number(grupo.slice(1))) ?? await tmdb.saga(Number(grupo.slice(1))))?.partes ?? [] : [{ id: grupo, titulo: cp.medio(grupo)?.titulo ?? se.nombreGrupo(grupo) }];
        s.lista = partes.map((x) => ({ id: x.id, nombre: x.titulo ?? x.nombre, anio: x.anio ?? '' }));
      }
    } catch (e) { console.warn('[soy ese] marcar', e.message); s.error = true; }
    pintar();
  }

  const opciones = (x) => (cvj ? [...(datos.esOnline(x.id) ? [] : [['completado', 'Completado']]), ['jugando', 'Jugando'], ['abandonado', 'Lo dejé']]
    : String(x.id)[0] === 's' ? [['vista', 'Vista'], ['viendo', 'Viendo'], ['dejada', 'La dejé']] : [['vista', 'Vista']]);

  async function marcar(id, estado) {
    if (s.ocupado) return;
    s.ocupado = true; s.elegido = `${id}|${estado}`;
    pintar();
    let ok = false;
    try {
      ok = cvj ? await datos.valoracionesEnLote(uid, [Number(id)], () => ({ estado }), aviso).ok
        : await cp.guardarValoracion(uid, id, { estado }, aviso);
      if (ok !== false) { await se.cargarAptos(grupo); aviso('Marcado. Ya puedes aceptar el pacto.'); }
    } catch { aviso('No se ha podido comprobar. Prueba otra vez.'); }
    s.ocupado = false; s.elegido = null;
    pintar();
  }

  cargar();
  return {
    html: () => `
      <div class="se-marcar">
        <strong>Para aceptar, marca qué has ${se.verbo(grupo)}</strong>
        ${s.error ? '<p class="se-nota">No se ha podido cargar la lista. <button type="button" class="enlace-discreto" data-se-marcar-otra>Reintentar</button></p>'
      : !s.lista ? '<p class="se-nota">Cargando…</p>' : !s.lista.length ? '<p class="se-nota">No hay nada de esta saga en la lista.</p>'
      : `<div class="se-marcar-lista">${s.lista.map((x) => `
          <div class="se-marcar-fila" data-k="m-${esc(x.id)}"><span>${esc(x.nombre)}${x.anio ? ` <small>${esc(x.anio)}</small>` : ''}</span>
            <div>${opciones(x).map(([v, t]) => `<button type="button" class="chip${s.elegido === `${x.id}|${v}` ? ' activo' : ''}" data-se-marcar="${esc(x.id)}" data-estado="${v}"${s.ocupado ? ' disabled' : ''}>${t}</button>`).join('')}</div>
          </div>`).join('')}</div>`}
      </div>`,
    clic(e) {
      if (e.target.closest('[data-se-marcar-otra]')) { cargar(); pintar(); return true; }
      const b = e.target.closest('[data-se-marcar]');
      if (!b) return false;
      marcar(b.dataset.seMarcar, b.dataset.estado);
      return true;
    },
  };
}
