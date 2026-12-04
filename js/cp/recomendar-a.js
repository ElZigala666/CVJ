// Elegir qué recomendar: una lista de lo que he visto (lo que más me gustó, primero). Con "para", solo lo
// que esa persona no ha visto y aún no le he recomendado; después, el mensaje (js/recomendar.js).
import { usuarioActual } from '../sesion.js';
import { abrirHoja } from '../hoja.js';
import { chipLetra } from '../ui.js';
import { formatearNota, notaALetra } from '../notas.js';
import { recomendarCosa } from '../recomendar.js';
import * as datos from './datos.js';
import { esc, poster, visto } from './ui.js';
import { titulosDe } from './titulos.js';

const normal = (t) => String(t ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

export function elegirParaRecomendar(para = null) {
  const yo = usuarioActual()?.id;
  const ya = new Set(datos.recomendaciones().filter((r) => r.de === yo && r.para === para).map((r) => r.medio_id));
  const lista = datos.valoracionesDeUsuario(yo).filter((v) => visto(v) && datos.medio(v.medio_id))
    .filter((v) => !para || (!ya.has(v.medio_id) && !visto(datos.miValoracion(para, v.medio_id))))
    .sort((a, b) => b.favorita - a.favorita || Number(b.nota ?? -1) - Number(a.nota ?? -1) || String(b.estado_en).localeCompare(String(a.estado_en)));
  const nombre = datos.usuario(para)?.nombre;
  abrirHoja({
    titulo: nombre ? `¿Qué le recomiendas a ${nombre}?` : '¿Qué recomiendas?',
    html: lista.length ? `
      <label class="cp-buscador"><input type="search" data-ra placeholder="Buscar en lo que has visto" autocomplete="off" aria-label="Buscar"></label>
      <div class="cp-bib-rejilla cp-ra-lista" data-ref="lista"></div>`
      : `<p class="ajustes-nota">${nombre ? `${esc(nombre)} ya ha visto (o ya le has recomendado) todo lo que tú has visto.` : 'Cuando marques algo como visto, podrás recomendarlo.'}</p>`,
    alMontar(cuerpo, cerrar) {
      const cont = cuerpo.querySelector('[data-ref="lista"]');
      if (!cont) return;
      const pintar = (q = '') => {
        const l = lista.filter((v) => titulosDe(datos.medio(v.medio_id)).some((t) => normal(t).includes(normal(q).trim()))).slice(0, 60);
        cont.innerHTML = l.map((v) => {
          const m = datos.medio(v.medio_id);
          return `<button type="button" class="cp-bib-item" data-ra-id="${esc(m.id)}">${poster(m, { ancho: 110, clase: 'cp-poster-bib', franja: true })}<span class="cp-bib-titulo">${esc(m.titulo)}</span>${v.nota != null ? `<span class="cp-bib-pie">${formatearNota(v.nota)}${chipLetra(notaALetra(v.nota), 'mini')}</span>` : ''}</button>`;
        }).join('') || '<p class="ajustes-nota">Nada con ese título.</p>';
      };
      cuerpo.querySelector('[data-ra]').addEventListener('input', (e) => pintar(e.target.value));
      cont.addEventListener('click', (e) => {
        const b = e.target.closest('[data-ra-id]');
        if (!b) return;
        cerrar(true);
        setTimeout(() => recomendarCosa('cp', b.dataset.raId, para), 220);
      });
      pintar();
    },
  });
}
