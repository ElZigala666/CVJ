// Banda sonora de una entrada de columna (entradas.banda_sonora, migración 073): un enlace de
// Spotify (canción, disco, lista...) o de YouTube con un texto del autor. En la lectura, arriba:
// tarjeta compacta (portada, título, artista), botón grande "Escuchar en Spotify" / "Ver en YouTube"
// (abre la app del lector: en el móvil los enlaces de open.spotify.com y youtube.com abren su app)
// y, plegado y pequeño, el reproductor oficial incrustado (se carga solo al abrirlo).
// Los datos del enlace los saca la función igdb (acción "enlace"); las URL se rehacen siempre
// con tipo, clase e id validados, nunca con lo guardado tal cual.
import { icono } from './icons.js';
import { esc, aviso } from './ui.js';
import { abrirHoja } from './hoja.js';
import { datosEnlace } from './igdb.js';

const CLASES = { spotify: ['track', 'album', 'playlist', 'artist', 'episode', 'show'], youtube: ['video', 'playlist'] };
const ID = /^[A-Za-z0-9_-]{6,64}$/;
const MAX_TEXTO = 120;

/** ¿Es una banda sonora bien formada? */
export const valida = (b) => !!b && CLASES[b.tipo]?.includes(b.clase) && ID.test(String(b.id ?? ''));

function urls(b) {
  if (b.tipo === 'spotify') {
    return { abrir: `https://open.spotify.com/${b.clase}/${b.id}`, embed: `https://open.spotify.com/embed/${b.clase}/${b.id}`, alto: b.clase === 'track' || b.clase === 'episode' ? 80 : 152 };
  }
  return b.clase === 'playlist'
    ? { abrir: `https://www.youtube.com/playlist?list=${b.id}`, embed: `https://www.youtube-nocookie.com/embed/videoseries?list=${b.id}`, alto: 0 }
    : { abrir: `https://www.youtube.com/watch?v=${b.id}`, embed: `https://www.youtube-nocookie.com/embed/${b.id}`, alto: 0 };
}
const QUE = { track: 'Canción', album: 'Disco', playlist: 'Lista', artist: 'Artista', episode: 'Episodio', show: 'Podcast', video: 'Vídeo' };

/** La tarjeta de la lectura (y de la vista previa del editor). '' si no hay. */
export function htmlBanda(b) {
  if (!valida(b)) return '';
  const u = urls(b);
  const spotify = b.tipo === 'spotify';
  const portada = /^https:\/\//.test(b.portada ?? '') ? `<img class="banda-portada" src="${esc(b.portada)}" alt="" loading="lazy" decoding="async">` : `<span class="banda-portada vacia">${icono('columnas', { tam: 22, color: 'currentColor' })}</span>`;
  return `
    <section class="banda banda-${b.tipo}" aria-label="Banda sonora">
      <p class="banda-etq">Banda sonora${b.texto ? ` · <span>${esc(b.texto)}</span>` : ''}</p>
      <div class="banda-tarjeta">
        ${portada}
        <div class="banda-info"><strong>${esc(b.titulo || (spotify ? 'Spotify' : 'YouTube'))}</strong><small>${esc([b.artista, QUE[b.clase]].filter(Boolean).join(' · '))}</small></div>
      </div>
      <a class="boton-principal banda-boton" href="${esc(u.abrir)}" target="_blank" rel="noopener noreferrer">${spotify ? 'Escuchar en Spotify' : 'Ver en YouTube'}${icono('externo', { tam: 16, color: 'currentColor' })}</a>
      <details class="banda-reproductor" data-banda-src="${esc(u.embed)}" data-banda-alto="${u.alto}">
        <summary>${spotify ? 'Reproductor de Spotify aquí' : 'Ver aquí'}${spotify ? '<small>Sin sesión de Spotify en el navegador suena solo un fragmento</small>' : ''}</summary>
      </details>
    </section>`;
}

// El reproductor incrustado, solo al abrirlo (nada se carga de Spotify ni YouTube antes).
document.addEventListener('toggle', (e) => {
  const d = e.target;
  if (!d.matches?.('.banda-reproductor') || !d.open || d.querySelector('iframe')) return;
  const src = d.dataset.bandaSrc;
  if (!/^https:\/\/(open\.spotify\.com\/embed\/|www\.youtube-nocookie\.com\/embed\/)/.test(src)) return;
  const f = document.createElement('iframe');
  f.src = src;
  f.loading = 'lazy';
  f.allow = 'autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture';
  f.title = 'Reproductor';
  f.className = Number(d.dataset.bandaAlto) ? 'banda-iframe' : 'banda-iframe video';
  if (Number(d.dataset.bandaAlto)) f.height = d.dataset.bandaAlto;
  d.appendChild(f);
}, true);

/** La hoja del editor: pegar el enlace, el texto, ver cómo queda y guardar o quitar. */
export function abrirEditarBanda({ actual = null, alGuardar }) {
  let b = valida(actual) ? { ...actual } : null;
  let control = null;
  abrirHoja({
    titulo: 'Banda sonora',
    html: `
      <div class="banda-editar">
        <p class="ajustes-nota">Pega un enlace de Spotify (canción, disco o lista) o de YouTube. Saldrá arriba de la entrada con un botón para escucharla en la app de cada uno.</p>
        <label class="campo"><span>Enlace</span><input type="url" data-ref="url" placeholder="https://open.spotify.com/…" autocomplete="off" inputmode="url" value="${esc(actual?.tipo ? urls(actual).abrir : '')}"></label>
        <label class="campo"><span>Texto (opcional)</span><input type="text" data-ref="texto" maxlength="${MAX_TEXTO}" placeholder="Para leer esto: jazz de fondo" value="${esc(actual?.texto ?? '')}"></label>
        <div data-ref="previa" class="banda-previa"></div>
        <div class="fila-botones">
          ${actual ? '<button type="button" class="boton-secundario peligro" data-ref="quitar">Quitar</button>' : ''}
          <button type="button" class="boton-principal" data-ref="guardar" disabled>Guardar</button>
        </div>
      </div>`,
    alMontar(c, cerrar) {
      const $ = (r) => c.querySelector(`[data-ref="${r}"]`);
      const previa = () => {
        $('previa').innerHTML = b ? htmlBanda({ ...b, texto: $('texto').value.trim() }) : '';
        $('guardar').disabled = !b;
      };
      let reloj = 0;
      const buscar = () => {
        const url = $('url').value.trim();
        control?.abort();
        if (!url) { b = null; previa(); return; }
        control = new AbortController();
        const mio = control;
        $('previa').innerHTML = '<p class="ajustes-nota">Buscando…</p>';
        $('guardar').disabled = true;
        datosEnlace(url, mio.signal).then((d) => {
          if (mio !== control) return;
          b = valida(d) ? d : null;
          if (!b) $('previa').innerHTML = '<p class="ajustes-nota">Ese enlace no es de Spotify ni de YouTube.</p>';
          else previa();
        }).catch((e) => {
          if (mio !== control || e?.name === 'AbortError') return;
          b = null;
          $('previa').innerHTML = `<p class="ajustes-nota">${esc(e?.message || 'No se ha podido leer el enlace.')}</p>`;
        });
      };
      $('url').addEventListener('input', () => { clearTimeout(reloj); reloj = setTimeout(buscar, 450); });
      $('texto').addEventListener('input', () => { if (b) previa(); });
      $('guardar').addEventListener('click', () => {
        if (!b) return;
        alGuardar({ tipo: b.tipo, clase: b.clase, id: b.id, titulo: b.titulo ?? null, artista: b.artista ?? null, portada: b.portada ?? null, texto: $('texto').value.trim().slice(0, MAX_TEXTO) || null });
        cerrar();
      });
      $('quitar')?.addEventListener('click', () => { alGuardar(null); aviso('Banda sonora quitada'); cerrar(); });
      previa();
    },
  });
}
