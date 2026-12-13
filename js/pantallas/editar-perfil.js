// #editar-perfil: todo lo personalizable de MI perfil en un sitio: foto, cabecera (tipo, imagen y
// encuadre), biografía, "Ahora mismo", plataforma principal, juego favorito, top 3, orden de la
// vitrina de Soy ese, insignias destacadas y el enlace a Apariencia. Se guarda solo
// (usuarios.perfil_datos); la foto, la cabecera, el orden y las insignias, en su hoja de siempre.
// Los textos se pintan una vez (no se pisa lo que se escribe); lo demás, al cambiar los datos.
import { icono } from '../icons.js';
import { esc, aviso, avatar, portada, pintarHtml } from '../ui.js';
import * as datos from '../datos.js';
import * as metricas from '../metricas.js';
import * as soyese from '../soyese.js';
import * as insignias from '../insignias.js';
import { usuarioActual } from '../sesion.js';
import { volver } from '../navegacion.js';
import { elegirJuegos } from '../colecciones-ui.js';
import { perfilDe, capasCabecera, cabeceraEfectiva, MAX_BIO, MAX_ESTADO, MAX_VITRINA, PLATAFORMAS_PERFIL } from '../perfil-personal.js';

const ESPERA_TEXTO = 900;

export function render(el) {
  document.title = 'CVJ · Editar perfil';
  const uid = usuarioActual()?.id;
  const yo = () => datos.usuario(uid);
  const perfil = () => perfilDe(yo());

  /** Guardar unos campos sin tocar lo demás del perfil (lo vacío se quita). */
  const guardar = (cambios) => {
    const u = yo();
    if (!u) return;
    const pd = { ...(u.perfil_datos ?? {}) };
    for (const [k, v] of Object.entries(cambios)) {
      if (Array.isArray(v) ? v.length : v) pd[k] = v; else delete pd[k];
    }
    datos.actualizarUsuario(uid, { perfil_datos: Object.keys(pd).length ? pd : null }, aviso, 'No se ha podido guardar. Se ha deshecho el cambio.');
  };

  // ----- Textos: se guardan al dejar de escribir, al salir del campo o de la pantalla ------------
  let reloj = 0;
  const guardarTextos = () => {
    clearTimeout(reloj);
    const bio = el.querySelector('#ep-bio');
    const estado = el.querySelector('#ep-estado');
    if (!bio || !yo()) return;
    const p = perfil();
    const n = { bio: bio.value.trim().slice(0, MAX_BIO), estado: estado.value.trim().slice(0, MAX_ESTADO) };
    if (n.bio !== p.bio || n.estado !== p.estado) guardar(n);
  };

  const juegoMini = (id, acciones) => {
    const j = datos.juegoConocido(id);
    return j ? `
      <span class="editar-juego" data-k="j-${j.igdb_id}">
        ${portada(j, { clase: 'portada-lista' })}
        <span class="editar-juego-nombre">${esc(j.nombre)}</span>
        ${acciones(j)}
      </span>` : '';
  };
  const quitar = (dato, j) => `<button type="button" class="boton-cuadrado" ${dato} aria-label="Quitar ${esc(j.nombre)}">${icono('cerrar', { tam: 14, color: 'var(--texto)' })}</button>`;
  const fila = (atributos, ic, titulo, sub) => `
    <button type="button" class="enlace-fila" ${atributos}>
      ${icono(ic, { tam: 20, color: 'var(--acento)', trazo: 'var(--superficie)' })}
      <span class="enlace-fila-texto">${titulo}<small>${sub}</small></span>
      ${icono('adelante', { tam: 18, color: 'var(--texto-2)' })}
    </button>`;

  const partes = {
    previa: (u) => `
      <div class="cabed-previa perfil-cabecera">
        ${capasCabecera(cabeceraEfectiva(u), u.acento || '#7C3AED', 'hexpat-ep')}
        <div class="cabed-quien">${avatar(u, 64)}<strong>${esc(u.nombre)}</strong></div>
      </div>
      <div class="fila-botones">
        ${'foto_url' in u ? `<button type="button" class="boton-secundario neutro" data-foto="${esc(u.id)}">${u.foto_url ? 'Cambiar foto' : 'Poner foto'}</button>` : ''}
        <button type="button" class="boton-secundario neutro" data-ep="cabecera">Cambiar cabecera</button>
      </div>`,
    sugerencias: () => {
      const jugando = metricas.valoracionesDe(uid).filter((v) => v.estado === 'jugando' || (v.estado === 'completado' && v.rejugando)).map((v) => datos.juegoConocido(v.juego_id)?.nombre).filter(Boolean).slice(0, 3);
      return jugando.length ? `<div class="chips-plataforma">${jugando.map((n) => `<button type="button" class="chip" data-ep-estado="${esc(`Jugando a ${n}`.slice(0, MAX_ESTADO))}">Jugando a ${esc(n)}</button>`).join('')}</div>` : '';
    },
    resto: (u) => {
      const p = perfil();
      const personajes = soyese.misPersonajes(uid, 'cvj').length;
      return `
        <section class="ajustes-bloque" data-k="plat">
          <span class="campo-titulo">Plataforma principal</span>
          <div class="chips-plataforma">
            <button type="button" class="chip${p.plataforma ? '' : ' activo'}" data-ep-plat="">Automática</button>
            ${PLATAFORMAS_PERFIL.map((x) => `<button type="button" class="chip${p.plataforma === x ? ' activo' : ''}" data-ep-plat="${esc(x)}">${esc(x)}</button>`).join('')}
          </div>
        </section>
        <section class="ajustes-bloque" data-k="fav">
          <span class="campo-titulo">Juego favorito</span>
          ${p.favorito ? juegoMini(p.favorito, (j) => quitar('data-ep="sin-favorito"', j)) : ''}
          <button type="button" class="boton-secundario neutro boton-pequeno" data-ep="favorito">${p.favorito ? 'Cambiar' : 'Elegir juego favorito'}</button>
        </section>
        <section class="ajustes-bloque" data-k="top">
          <span class="campo-titulo">Mi top ${MAX_VITRINA}</span>
          ${p.vitrina.map((id, i) => juegoMini(id, (j) => `${i ? `<button type="button" class="boton-cuadrado" data-ep-subir="${id}" aria-label="Subir ${esc(j.nombre)}">${icono('desplegable', { tam: 12, color: 'var(--texto)', clase: 'girar-180' })}</button>` : ''}${quitar(`data-ep-fuera="${id}"`, j)}`)).join('')}
          ${p.vitrina.length < MAX_VITRINA ? `<button type="button" class="boton-secundario neutro boton-pequeno" data-ep="top">${p.vitrina.length ? 'Añadir otro' : `Elegir hasta ${MAX_VITRINA} juegos`}</button>` : ''}
        </section>
        <section class="ajustes-bloque" data-k="mas">
          ${personajes > 1 ? fila('data-se-ordenar data-portal="cvj"', 'pacto', 'Orden de Soy ese', 'Tus sagas y personajes en el perfil') : ''}
          ${fila('data-ep="insignias"', 'sello', 'Insignias destacadas', 'Las que luces en tu perfil')}
          ${fila('data-ep="apariencia"', 'imagen', 'Apariencia', 'Color de acento y fondo de la app')}
        </section>`;
    },
  };

  let montado = false;
  const pintar = () => {
    const u = yo();
    if (!u) return;
    if (!montado) {
      montado = true;
      const p = perfil();
      el.innerHTML = `
        <section class="evento-editar editar-perfil-pantalla">
          <header class="cementerio-cab">
            <button type="button" class="boton-cuadrado" data-ep="atras" aria-label="Volver">${icono('atras', { tam: 20, color: 'var(--texto)' })}</button>
            <div class="cementerio-cab-texto"><h1 class="cementerio-titulo evento-editar-titulo">Editar perfil</h1><p class="cementerio-cuenta">Los cambios se guardan solos</p></div>
          </header>
          <section class="ajustes-bloque" data-ref="previa"></section>
          <section class="ajustes-bloque">
            <label class="campo-titulo" for="ep-bio">Biografía</label>
            <textarea id="ep-bio" class="resena" rows="3" maxlength="${MAX_BIO}" placeholder="Una o dos frases: qué juegas, qué te gusta…">${esc(p.bio)}</textarea>
            <span class="contador" data-ref="cuenta">${p.bio.length} / ${MAX_BIO}</span>
            <label class="campo-titulo" for="ep-estado">Ahora mismo</label>
            <input id="ep-estado" class="resena" maxlength="${MAX_ESTADO}" placeholder="Enganchado a…, buscando el platino de…" value="${esc(p.estado)}" autocomplete="off">
            <div data-ref="sugerencias"></div>
          </section>
          <div class="editar-perfil-resto" data-ref="resto"></div>
        </section>`;
    }
    for (const [k, fn] of Object.entries(partes)) pintarHtml(el.querySelector(`[data-ref="${k}"]`), fn(u));
  };

  // Mis juegos, los mejor valorados primero: lo normal es elegir entre ellos.
  const mios = () => metricas.valoracionesDe(uid).slice().sort((a, b) => (Number(b.nota) || 0) - (Number(a.nota) || 0)).map((v) => Number(v.juego_id));

  const clic = (e) => {
    const t = e.target;
    const sug = t.closest('[data-ep-estado]');
    if (sug) { el.querySelector('#ep-estado').value = sug.dataset.epEstado; guardarTextos(); return; }
    const plat = t.closest('[data-ep-plat]');
    if (plat) { guardar({ plataforma: plat.dataset.epPlat }); return; }
    const fuera = t.closest('[data-ep-fuera]');
    if (fuera) { guardar({ vitrina: perfil().vitrina.filter((x) => x !== Number(fuera.dataset.epFuera)) }); return; }
    const sube = t.closest('[data-ep-subir]');
    if (sube) {
      const l = [...perfil().vitrina];
      const i = l.indexOf(Number(sube.dataset.epSubir));
      if (i > 0) { [l[i - 1], l[i]] = [l[i], l[i - 1]]; guardar({ vitrina: l }); }
      return;
    }
    const que = t.closest('[data-ep]')?.dataset.ep;
    if (que === 'atras') volver('#perfil');
    else if (que === 'cabecera') import('../cabecera-editar.js').then((m) => m.abrirEditarCabecera(uid));
    else if (que === 'insignias') insignias.abrirColeccion(uid, { editar: true });
    else if (que === 'apariencia') import('../ajustes-apariencia.js').then((m) => m.abrirApariencia());
    else if (que === 'sin-favorito') guardar({ favorito: null });
    else if (que === 'favorito') elegirJuegos({ titulo: 'Tu juego favorito', primero: mios(), alElegir: ([id]) => guardar({ favorito: datos.canonico(id) }) });
    else if (que === 'top') {
      const ya = perfil().vitrina;
      const hueco = MAX_VITRINA - ya.length;
      elegirJuegos({
        titulo: `Tu top ${MAX_VITRINA}`, antetitulo: hueco === 1 ? 'Queda un hueco' : `Quedan ${hueco} huecos`, multiple: true, max: hueco, boton: 'Añadir', excluir: ya, primero: mios(),
        alElegir: (ids) => guardar({ vitrina: [...new Set([...ya, ...ids.map((x) => datos.canonico(x))])].slice(0, MAX_VITRINA) }),
      });
    }
  };
  const escribir = (e) => {
    if (e.target.id === 'ep-bio') el.querySelector('[data-ref="cuenta"]').textContent = `${e.target.value.length} / ${MAX_BIO}`;
    if (!/^ep-/.test(e.target.id)) return;
    clearTimeout(reloj);
    reloj = setTimeout(guardarTextos, ESPERA_TEXTO);
  };
  const salir = (e) => { if (/^ep-/.test(e.target.id)) guardarTextos(); };
  el.addEventListener('click', clic);
  el.addEventListener('input', escribir);
  el.addEventListener('change', salir);
  pintar();
  const quitarD = datos.suscribir(pintar);
  const quitarS = soyese.suscribir(pintar);
  return () => {
    guardarTextos();
    quitarD(); quitarS();
    el.removeEventListener('click', clic);
    el.removeEventListener('input', escribir);
    el.removeEventListener('change', salir);
  };
}
