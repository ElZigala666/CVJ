// "+" de Soy ese: elegir una saga para ver sus personajes. En CVJ, lo que he jugado; en CP (o con CP
// activado), lo que he visto; y las que ya tienen personajes.
import { esc } from './ui.js';
import { abrirHoja } from './hoja.js';
import { usuarioActual } from './sesion.js';
import * as datos from './datos.js';
import * as se from './soyese.js';

const normal = (t) => String(t ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

async function sagas(portal) {
  const yo = usuarioActual()?.id;
  const l = new Map();
  const poner = (g, nombre) => { if (nombre && !l.has(g)) l.set(g, nombre); };
  if (portal === 'cvj') {
    const mios = new Set(datos.valoracionesEfectivas().filter((v) => v.usuario_id === yo && v.estado !== 'pendiente').map((v) => datos.canonico(v.juego_id)));
    const enSaga = new Set();
    for (const s of datos.estado.sagas ?? []) {
      if (!datos.sagaVisible(s)) continue;
      const js = datos.juegosDeSaga(s.id);
      if (!js.some((j) => mios.has(j))) continue;
      for (const j of js) enSaga.add(j);
      poner(`g${s.id}`, s.nombre);
    }
    for (const j of mios) if (!enSaga.has(j)) poner(`j${j}`, datos.juegoConocido(j)?.nombre);
  }
  if (se.ambitosDe(portal).includes('cp')) {
    const cp = await import('./cp/datos.js');
    cp.iniciar();
    if (!cp.hayDatos()) await cp.refrescar();
    for (const v of cp.valoracionesDeUsuario(yo)) {
      const m = cp.medio(v.medio_id);
      if (!m || !['vista', 'viendo', 'dejada'].includes(v.estado)) continue;
      if (m.tipo === 'serie') poner(m.id, m.titulo);
      else if (m.saga?.id) poner(`c${m.saga.id}`, m.saga.nombre ?? cp.saga(m.saga.id)?.nombre);
      else poner(m.id, m.titulo);
    }
  }
  return [...l.entries()].sort((a, b) => a[1].localeCompare(b[1], 'es'));
}

export function elegirSaga(portal) {
  abrirHoja({
    titulo: '¿De qué saga?',
    html: '<div class="rec-hoja"><input type="search" class="psn-input" data-q placeholder="Buscar" autocomplete="off" aria-label="Buscar una saga"><div class="se-elegir" data-ref="l"><p class="ajustes-nota">Cargando…</p></div></div>',
    alMontar(cuerpo, cerrar) {
      const cont = cuerpo.querySelector('[data-ref="l"]');
      const q = cuerpo.querySelector('[data-q]');
      let lista = null;
      const pintar = () => {
        if (!lista) return;
        const t = normal(q.value).trim();
        const l = lista.filter(([, n]) => normal(n).includes(t)).slice(0, 80);
        cont.innerHTML = l.map(([g, n]) => `<a href="${se.rutaGrupo(g, portal)}"><strong>${esc(n)}</strong>${se.marcaCp(se.ambitoDe(g), portal)}${se.deGrupo(g).length ? `<small>${se.deGrupo(g).length === 1 ? '1 con papel' : `${se.deGrupo(g).length} con papel`}</small>` : ''}</a>`).join('')
          || `<p class="ajustes-nota">${lista.length ? 'Nada con ese nombre.' : 'Cuando hayas jugado o visto algo, saldrá aquí.'}</p>`;
      };
      q.addEventListener('input', pintar);
      cont.addEventListener('click', (e) => { if (e.target.closest('a')) cerrar(true); });
      sagas(portal).then((l) => { lista = l; pintar(); }).catch(() => { if (cont.isConnected) cont.innerHTML = '<p class="ajustes-nota">No se ha podido cargar. Cierra y prueba otra vez.</p>'; });
    },
  });
}
