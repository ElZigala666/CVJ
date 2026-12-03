// Temporadas de una serie (solo en su ficha, si tiene más de una): fila de pósters con año y
// episodios, mi nota y la del grupo, y un gráfico de cómo ha ido según el grupo. Tocar una abre
// una hoja rápida: ponerle nota (S-F, opcional) y marcar hasta dónde la he visto. La nota de la
// serie es otra (cp_valoraciones): la que cuenta en la tier list.
import { icono } from '../icons.js';
import { usuarioActual } from '../sesion.js';
import { aviso, chipLetra } from '../ui.js';
import { abrirHoja } from '../hoja.js';
import { LETRAS, letraANota, notaALetra, formatearNota, mediaGrupo } from '../notas.js';
import * as datos from './datos.js';
import { cambiosMatiz } from './matiz.js';
import { esc, poster, tituloSeccion } from './ui.js';

const lista = (m) => (m?.tipo === 'serie' && Array.isArray(m.temporadas_info) ? m.temporadas_info : []);
const ultima = (m) => Math.max(...lista(m).map((t) => t.n));
const media = (m, n) => mediaGrupo(datos.temporadasDe(m.id).filter((x) => x.temporada === n && datos.cpActivo(x.usuario_id)));
const mia = (uid, m, n) => datos.temporadasDe(m.id).find((x) => x.usuario_id === uid && x.temporada === n)?.nota ?? null;

/** Hasta qué temporada la he visto (0 = ninguna). */
function hasta(uid, m) {
  const v = datos.miValoracion(uid, m.id);
  if (v?.estado === 'vista') return v.matiz === 'ratos' ? 0 : ultima(m); // a ratos: no se sabe cuáles
  return v?.estado === 'viendo' || v?.estado === 'dejada' ? v.temporada ?? 0 : 0;
}

export function htmlTemporadas(m, uid) {
  const ts = lista(m);
  if (ts.length < 2) return '';
  const h = hasta(uid, m);
  const v = datos.miValoracion(uid, m.id);
  const extra = v?.estado === 'viendo' && h ? `Viendo · T${h}` : v?.estado === 'dejada' && h ? `La dejé · T${h}` : String(ts.length);
  return `
    <section class="cp-seccion cp-temporadas" data-k="temporadas">
      ${tituloSeccion('Temporadas', { extra })}
      <div class="cp-carrusel" data-scroll="cp-temporadas">${ts.map((t) => {
        const nota = mia(uid, m, t.n);
        const g = media(m, t.n);
        return `
          <button type="button" class="cp-temporada" data-cp-temporada="${t.n}" data-k="t-${t.n}">
            ${poster({ ...m, poster: t.poster ?? m.poster, titulo: `T${t.n}` }, { ancho: 96, clase: 'cp-poster-mini' })}
            ${t.n <= h ? `<span class="cp-temporada-vista">${icono('vista', { tam: 16, color: 'currentColor' })}</span>` : ''}
            <strong>T${t.n}</strong>
            <small>${[t.anio, t.episodios ? `${t.episodios} ep.` : ''].filter(Boolean).join(' · ')}</small>
            ${nota != null ? `<span class="cp-temporada-nota">Tú <b>${formatearNota(nota)}</b>${chipLetra(notaALetra(nota), 'mini')}</span>` : ''}
            ${g.media != null ? `<span class="cp-temporada-nota">Grupo <b>${formatearNota(g.media)}</b>${chipLetra(notaALetra(g.media), 'mini')}</span>` : ''}
          </button>`;
      }).join('')}</div>
      ${grafico(m, ts)}
    </section>`;
}

/** Una barra por temporada con la nota media del grupo (con 2 temporadas con nota o más). */
function grafico(m, ts) {
  const medias = ts.map((t) => ({ n: t.n, nota: media(m, t.n).media }));
  const con = medias.filter((x) => x.nota != null);
  if (con.length < 2) return '';
  const max = Math.max(...con.map((x) => x.nota));
  const mejores = con.filter((x) => x.nota === max);
  return `
    <figure class="cp-temporadas-grafico">
      <figcaption>Según el grupo${mejores.length === 1 ? `, la <b>T${mejores[0].n}</b> es la mejor` : ''}</figcaption>
      <div role="img" aria-label="${medias.map((x) => `T${x.n}: ${x.nota != null ? formatearNota(x.nota) : 'sin nota'}`).join(', ')}">
        ${medias.map((x) => `<span class="${mejores.length === 1 && x.nota === max ? 'mejor' : ''}"><em>${x.nota != null ? formatearNota(x.nota) : '—'}</em><i style="height:${x.nota != null ? Math.max(3, x.nota * 7) : 2}px"></i><small>T${x.n}</small></span>`).join('')}
      </div>
    </figure>`;
}

/** La hoja rápida de una temporada. */
export function abrirTemporada(m, n) {
  const yo = usuarioActual();
  const t = lista(m).find((x) => x.n === n);
  if (!yo || !t) return;
  const nota = mia(yo.id, m, n);
  const letra = nota != null ? notaALetra(nota) : null;
  const fin = n === ultima(m);
  abrirHoja({
    titulo: `Temporada ${n}`,
    antetitulo: m.titulo,
    subtitulo: [t.anio, t.episodios ? `${t.episodios} episodios` : ''].filter(Boolean).join(' · '),
    html: `
      <div class="cp-hoja-temporada">
        <span class="campo-titulo">Tu nota de esta temporada (opcional)</span>
        <div class="panel-letra" role="group" aria-label="Nota">${LETRAS.map((l) => `<button type="button" class="letra-btn${letra === l ? ' activo' : ''}" data-tier="${l}" data-t-letra="${l}" aria-pressed="${letra === l}">${l}</button>`).join('')}</div>
        ${letra ? '<button type="button" class="enlace-discreto" data-t-quitar>Quitar nota</button>' : ''}
        <button type="button" class="boton-principal" data-t-hasta>${fin ? 'La he visto entera' : 'La he visto hasta aquí'}</button>
        <p class="ajustes-nota">La nota de la serie va aparte y es la que cuenta en tu tier list.</p>
      </div>`,
    alMontar(cuerpo, cerrar) {
      cuerpo.addEventListener('click', (e) => {
        const l = e.target.closest('[data-t-letra]');
        if (l) { datos.guardarTemporada(yo.id, m.id, n, letraANota(l.dataset.tLetra), aviso); cerrar(); return; }
        if (e.target.closest('[data-t-quitar]')) { datos.guardarTemporada(yo.id, m.id, n, null, aviso); cerrar(); return; }
        if (e.target.closest('[data-t-hasta]')) {
          const v = datos.miValoracion(yo.id, m.id);
          // La última = vista; si no, viendo por ahí (o dejada ahí, si ya estaba dejada).
          const cambios = fin ? { estado: 'vista', temporada: null, ...(v?.estado !== 'vista' || v.matiz === 'ratos' ? cambiosMatiz(null) : {}) } : { estado: v?.estado === 'dejada' ? 'dejada' : 'viendo', temporada: n };
          datos.guardarValoracion(yo.id, m.id, cambios, aviso);
          cerrar();
        }
      });
    },
  });
}
