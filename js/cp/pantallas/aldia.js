// "Ponerse al día" (#cp/aldia; desde la Cartelera y Mi sala): tarjetas grandes de películas o
// series, sin lo ya marcado ni lo descartado (cp_descartadas). "Para ti" mezcla, según PATRON:
//   g) lo que ha visto el grupo y yo no ("Lo vio Javi · S");
//   r) recomendaciones de TMDB a partir de lo que me ha gustado;
//   c) populares y mejor valoradas de los géneros, idiomas y países que más veo.
// Lo de r y c pasa por mis gustos (js/cp/gustos.js). No se acaba: cada fuente agotada deja sitio a
// las demás y c va abriendo la mano (variantes). Gestos (la tarjeta sigue al dedo y gira un poco):
//   derecha = vista · izquierda = no la he visto · arriba = quiero verla · tocar = su ficha (al volver, la misma tarjeta: `pausa`).
// Solo el póster (cp-diseno-v2, 04): Vista y No vista en los laterales, Quiero verla abajo (y flechas del
// teclado), los filtros en su hoja y "Deshacer" el último. Tras "Vista",
// la fila de letras S-F y "¿Cómo la viste?" (js/cp/marcar.js).
import { tutorialPrimeraVez, enlaceTutorial } from '../../tutorial.js';
import { abrirHoja } from '../../hoja.js';
import { porRevisar } from '../grupo.js';
import { icono } from '../../icons.js';
import { usuarioActual } from '../../sesion.js';
import { aviso } from '../../ui.js';
import { volver } from '../../navegacion.js';
import * as datos from '../datos.js';
import * as tmdb from '../tmdb.js';
import * as gustos from '../gustos.js';
import { notaALetra } from '../../notas.js';
import { esc, tipoTexto, rutaMedio, metaMedio } from '../ui.js';
import { marcar, restaurar, mostrarLetras, cerrarLetras } from '../marcar.js';

const DECADAS = [['', 'Década'], ['2020', '2020s'], ['2010', '2010s'], ['2000', '2000s'], ['1990', '90s'], ['1980', '80s'], ['1970', '70s'], ['1960', '60s'], ['1950', '50s']];
const UMBRAL = 110;
const PATRON = ['g', 'r', 'c', 'r', 'g', 'c'];
const saltadas = new Set(); // las de esta sesión (por si aún no se han guardado)
export const olvidarSaltadas = () => saltadas.clear();
let pausa = null; // la tanda, mientras se mira la ficha de una
const filtros = { tipo: 'pelicula', orden: 'ti', decada: '', genero: '' };

export function render(el, { yo }) {
  let cola = [];
  let fuentes = null; // { g, r, c }: lo que queda por sacar de cada una
  let turno = 0; // cambia con los filtros: lo pedido antes ya no vale
  let saliendo = false;
  let cargando = false;
  let error = null;
  let generos = null;
  let historial = []; // [{ m, accion, antes }]
  let vivo = true;
  let total = 0; // lo del grupo por revisar al empezar la tanda

  const marcado = (id) => !!datos.miValoracion(yo.id, id);

  el.innerHTML = `
    <div class="cp-aldia">
      <i class="cp-aldia-fondo" data-ref="fondo" aria-hidden="true"></i>
      <header class="cp-aldia-cab">
        <button type="button" class="cp-aldia-cerrar" data-aldia-atras aria-label="Cerrar">${icono('cerrar', { tam: 16, color: 'currentColor' })}</button>
        <button type="button" class="cp-aldia-que" data-aldia-filtros aria-haspopup="dialog"><span data-ref="que"></span>${icono('desplegable', { tam: 10, color: 'currentColor' })}</button>
        <span class="cp-aldia-cuenta" data-ref="cuenta"></span>
      </header>
      <i class="cp-aldia-progreso" aria-hidden="true"><i data-ref="progreso"></i></i>
      <div class="cp-aldia-pila" data-ref="pila" data-sin-deslizar></div>
      <button type="button" class="cp-aldia-lado no" data-aldia="no" aria-label="No la he visto"><span>No vista</span></button>
      <button type="button" class="cp-aldia-lado vista" data-aldia="vista" aria-label="La he visto"><span>Vista</span></button>
      <div class="cp-aldia-botones">
        <button type="button" class="cp-aldia-quiero" data-aldia="quiero">${icono('quiero', { tam: 16, color: 'var(--cp-bombilla)' })}<span>Quiero verla · o desliza hacia arriba</span></button>
        <button type="button" class="enlace-discreto cp-aldia-hace" data-aldia="hace">La vi hace mucho</button>
        <button type="button" class="enlace-discreto cp-aldia-deshacer" data-aldia="deshacer" disabled>${icono('deshacer', { tam: 16, color: 'currentColor' })}<span>Deshacer</span></button>
      </div>
    </div>`;
  const $ = (r) => el.querySelector(`[data-ref="${r}"]`);

  const ORDENES = { ti: 'Para ti', populares: 'Populares', mejores: 'Mejor valoradas' };
  const pintarFiltros = () => {
    const extra = [DECADAS.find(([v]) => v && v === filtros.decada)?.[1], nombreGenero()].filter(Boolean);
    $('que').textContent = [filtros.tipo === 'serie' ? 'Series' : 'Películas', extra.length ? extra.join(', ') : ORDENES[filtros.orden]].join(' · ');
  };
  const htmlFiltros = () => `
    <div class="cp-segmentado">${[['pelicula', 'Películas'], ['serie', 'Series']].map(([v, t]) => `<button type="button" class="${filtros.tipo === v ? 'activo' : ''}" data-f-tipo="${v}">${t}</button>`).join('')}</div>
    <div class="cp-aldia-selects">
      <select data-f="orden" aria-label="Cuáles">${Object.entries(ORDENES).map(([v, t]) => `<option value="${v}"${filtros.orden === v ? ' selected' : ''}>${t}</option>`).join('')}</select>
      <select data-f="decada" aria-label="Década">${DECADAS.map(([v, t]) => `<option value="${v}"${filtros.decada === v ? ' selected' : ''}>${t}</option>`).join('')}</select>
      <select data-f="genero" aria-label="Género"><option value="">Género</option>${(generos?.[filtros.tipo] ?? []).map((g) => `<option value="${g.id}"${String(filtros.genero) === String(g.id) ? ' selected' : ''}>${esc(g.nombre)}</option>`).join('')}</select>
    </div>
    <p class="ajustes-nota">Derecha, vista. Izquierda, no. Arriba, quiero verla. Toca el póster para ver su ficha.</p>
    ${enlaceTutorial('aldia')}`;
  const abrirFiltros = () => abrirHoja({
    titulo: 'Qué repasar',
    html: '<div class="cp-aldia-hoja" data-ref="f"></div>',
    alMontar(cuerpo, cerrar) {
      const cont = cuerpo.querySelector('[data-ref="f"]');
      cont.innerHTML = htmlFiltros();
      cont.addEventListener('click', (e) => {
        if (e.target.closest('[data-tutorial]')) { cerrar(true); return; }
        const b = e.target.closest('[data-f-tipo]');
        if (!b || b.dataset.fTipo === filtros.tipo) return;
        filtros.tipo = b.dataset.fTipo;
        filtros.genero = '';
        cont.innerHTML = htmlFiltros();
        reiniciar();
      });
      cont.addEventListener('change', (e) => {
        const x = e.target.closest('[data-f]');
        if (!x) return;
        filtros[x.dataset.f] = x.value;
        reiniciar();
      });
    },
  });

  const duracion = (m) => { const x = datos.medio(m.id) ?? m; return metaMedio({ ...x, anio: null }); };
  const carta = (m, i) => `
    <div class="cp-aldia-carta${i === 0 ? ' arriba' : ''}" data-id="${esc(m.id)}" style="--i:${i}">
      ${m.poster ? `<img src="${esc(tmdb.urlPoster(m.poster, 360))}" alt="" draggable="false" decoding="async">` : ''}
      <span class="cp-aldia-sello vista">Vista</span><span class="cp-aldia-sello no">No la he visto</span><span class="cp-aldia-sello quiero">Quiero verla</span>
      <div class="cp-aldia-pie">${m.etiqueta ? `<em>${esc(m.etiqueta)}</em>` : ''}<strong>${esc(m.titulo)}</strong><small>${[m.anio, tipoTexto(m), duracion(m)].filter(Boolean).join(' · ')}</small></div>
    </div>`;

  const pintarPila = () => {
    const visibles = cola.slice(0, 2);
    const pila = $('pila');
    if (!visibles.length) {
      pila.innerHTML = `<div class="cp-aldia-vacio">${cargando ? '<p class="cp-cargando">Buscando películas y series…</p>' : error ? `<p>${esc(error)}</p><button type="button" class="cp-boton-acento" data-aldia="reintentar">Reintentar</button>` : '<p>Nada nuevo por ahora.</p><button type="button" class="cp-boton-acento" data-aldia="reintentar">Buscar más</button>'}</div>`;
    } else pila.innerHTML = visibles.map(carta).reverse().join('');
    const voy = historial.length + 1;
    $('cuenta').textContent = total && voy <= total ? `${voy}/${total}` : String(voy);
    $('progreso').style.width = `${total ? Math.min(100, (voy / total) * 100) : 0}%`;
    $('fondo').style.backgroundImage = visibles[0]?.poster ? `url("${tmdb.urlPoster(visibles[0].poster, 90)}")` : '';
    const des = el.querySelector('[data-aldia="deshacer"]');
    des.disabled = !historial.length;
    for (const b of el.querySelectorAll('[data-aldia="no"], [data-aldia="vista"], [data-aldia="quiero"]')) b.disabled = !visibles.length;
    // Los siguientes pósters, ya pedidos.
    for (const m of cola.slice(3, 7)) if (m.poster) { const im = new Image(); im.src = tmdb.urlPoster(m.poster, 360); }
  };

  const libre = (id) => !marcado(id) && !saltadas.has(id) && !datos.descartadas().some((d) => d.medio_id === id);
  const enDecada = (m) => !filtros.decada || (m.anio >= Number(filtros.decada) && m.anio <= Number(filtros.decada) + 9);
  const nombreGenero = () => generos?.[filtros.tipo]?.find((g) => String(g.id) === String(filtros.genero))?.nombre;
  const enFiltros = (m) => enDecada(m) && (!filtros.genero || (m.generos ?? []).includes(nombreGenero()));

  function etiquetaGrupo({ v, n, notas }) {
    const nombre = datos.usuario(v.usuario_id)?.nombre ?? '';
    const letra = notas.length ? notaALetra(notas.reduce((a, b) => a + b, 0) / notas.length) : '';
    return `${n > 1 ? `Lo vieron ${nombre} y ${n - 1} más` : `Lo vio ${nombre}`}${letra ? ` · ${n > 1 ? 'media ' : ''}${letra}` : ''}`;
  }

  function prepararFuentes() {
    const p = gustos.perfil(yo.id);
    const ti = filtros.orden === 'ti';
    const grupo = gustos.delGrupo(yo.id, filtros.tipo);
    // Cada variante de c se recorre entera antes de pasar a la siguiente, cada vez más amplia.
    const ordenes = filtros.orden === 'mejores' ? ['mejores', 'populares'] : ['populares', 'mejores'];
    const f = { decada: filtros.decada || null, genero: filtros.genero || null };
    const deGusto = { generos: gustos.idsGenero(p, generos?.[filtros.tipo]), idiomas: p.idiomas, paises: p.paises };
    const variantes = [
      ...ordenes.map((orden) => ({ ...f, ...deGusto, orden })),
      ...ordenes.map((orden) => ({ ...f, idiomas: p.idiomas, orden })),
      { ...f, ...deGusto, orden: 'populares', amplio: true },
      ...(f.decada || f.genero ? [...ordenes.map((orden) => ({ ...deGusto, orden, fuera: true })), { ...deGusto, orden: 'populares', amplio: true, fuera: true }] : []),
    ].map((v) => ({ ...v, pagina: 0, paginas: 1 }));
    return {
      p,
      vistas: new Set(),
      delGrupo: new Map(grupo.map((x) => [x.m.id, etiquetaGrupo(x)])),
      g: ti ? grupo.filter((x) => enFiltros(x.m)).map((x) => x.m) : [],
      r: [],
      c: [],
      semillas: ti ? gustos.semillas(yo.id, filtros.tipo) : [],
      i: 0,
      pagR: 1,
      variantes,
      v: 0,
      paso: 0,
    };
  }

  const quedaR = (f) => f.semillas.length > 0 && f.pagR <= 5;
  const quedaC = (f) => f.v < f.variantes.length;
  // Lo que ha visto alguien del grupo vale aunque no sea de mis gustos.
  const vale = (f, m, sinGenero) => f.delGrupo.has(m.id) || gustos.encaja(f.p, m, { sinGenero });

  async function pedirR(f) {
    const l = await tmdb.recomendar(f.semillas.slice(f.i, f.i + 4), f.pagR);
    f.i += 4;
    if (f.i >= f.semillas.length) { f.i = 0; f.pagR += 1; }
    const de = {}; // como mucho 4 de cada título por tanda: más variedad
    f.r.push(...l.filter((m) => m.tipo === filtros.tipo && enFiltros(m) && libre(m.id) && !f.vistas.has(m.id) && vale(f, m, !!filtros.genero))
      .filter((m) => (de[m.por] = (de[m.por] ?? 0) + 1) <= 4)
      .map((m) => ({ ...m, etiqueta: datos.miValoracion(yo.id, m.por) ? `Porque viste ${datos.medio(m.por)?.titulo ?? ''}` : '' })));
  }

  async function pedirC(f) {
    const v = f.variantes[f.v];
    const { pagina, paginas, fuera, ...op } = v;
    const r = await tmdb.descubrir({ ...op, tipo: filtros.tipo, pagina: pagina + 1 });
    v.pagina += 1;
    v.paginas = r.paginas;
    if (v.pagina >= v.paginas) f.v += 1;
    f.c.push(...r.resultados.filter((m) => vale(f, m, !!op.genero)).map((m) => (fuera ? { ...m, etiqueta: 'Fuera de tus filtros' } : m)));
  }

  /** La siguiente según PATRON, sin repetir ni lo ya marcado o descartado. */
  function sacar(f) {
    for (let k = 0; k < PATRON.length; k++) {
      const l = f[PATRON[(f.paso + k) % PATRON.length]];
      while (l.length) {
        const m = l.shift();
        if (f.vistas.has(m.id) || !libre(m.id)) continue;
        f.paso += k + 1;
        f.vistas.add(m.id);
        return { ...m, etiqueta: f.delGrupo.get(m.id) ?? m.etiqueta };
      }
    }
    return null;
  }

  async function cargar() {
    if (cargando) return;
    cargando = true;
    error = null;
    const mio = turno;
    const f = fuentes;
    if (!cola.length) pintarPila();
    for (let vueltas = 0; vueltas < 25 && cola.length < 8; vueltas++) {
      const pedidos = [];
      if (f.r.length < 4 && quedaR(f)) pedidos.push(pedirR(f));
      if (f.c.length < 4 && quedaC(f)) pedidos.push(pedirC(f));
      const res = await Promise.allSettled(pedidos);
      if (!vivo || mio !== turno) return;
      const antes = cola.length;
      let m;
      while (cola.length < 8 && (m = sacar(f))) cola.push(m);
      if (!antes && cola.length && !saliendo) pintarPila(); // las primeras, sin esperar a las ocho
      const fallo = res.find((x) => x.status === 'rejected')?.reason;
      if (fallo) console.warn('[cp] Ponerse al día:', fallo?.message || fallo);
      if (fallo && !cola.length) error = fallo.estado ? 'No se ha podido cargar.' : 'Sin conexión con TMDB.';
      if (fallo || !pedidos.length) break;
    }
    cargando = false;
    // Agotado todo (rarísimo): la próxima vez, desde el principio.
    if (!quedaR(f) && !quedaC(f)) fuentes = prepararFuentes();
    if (!saliendo) pintarPila();
  }

  function reiniciar() {
    turno += 1;
    cargando = false;
    error = null;
    cola = [];
    historial = [];
    total = porRevisar(yo.id, filtros.tipo).length;
    fuentes = prepararFuentes();
    pintarFiltros();
    cargar();
  }

  /** La de arriba sale volando hacia su lado y entra la siguiente. */
  function pasar(carta, x, y, despues) {
    saliendo = true;
    if (carta) {
      carta.style.transition = 'transform 220ms ease-out, opacity 220ms ease-out';
      carta.style.transform = `translate(${x * window.innerWidth}px, ${y}px) rotate(${x * 24}deg)`;
      carta.style.opacity = '0';
    }
    setTimeout(() => {
      saliendo = false;
      if (!vivo) return;
      pintarPila();
      if (cola.length < 5) cargar();
      despues?.();
    }, carta ? 200 : 0);
  }

  /** Tocar la tarjeta: su ficha (la tanda se queda guardada para la vuelta). */
  function verFicha() {
    const m = cola[0];
    if (!m || saliendo || !vivo) return;
    cerrarLetras();
    pausa = { cola, fuentes, historial, total };
    location.hash = rutaMedio(m);
  }

  /** Decidir la de arriba: 'vista' | 'hace' (vista hace mucho: sin letras) | 'quiero' | 'no'. */
  function decidir(accion, carta = el.querySelector('.cp-aldia-carta.arriba')) {
    const m = cola[0];
    if (!m || saliendo) return;
    cerrarLetras();
    let antes = null;
    if (accion === 'no') { saltadas.add(m.id); datos.descartar(yo.id, m.id, true, aviso); }
    else antes = marcar(m.id, accion, { conDeshacer: false })?.antes ?? null;
    historial.push({ m, accion, antes });
    cola.shift();
    pasar(carta, accion === 'vista' || accion === 'hace' ? 1 : accion === 'no' ? -1 : 0, accion === 'quiero' ? -window.innerHeight * 0.8 : 40,
      () => { if (accion === 'vista') mostrarLetras(el.querySelector('.cp-aldia-botones'), m.id, { segundos: 4500 }); });
    try { if (navigator.userActivation?.hasBeenActive) navigator.vibrate?.(8); } catch { /* nada */ }
  }

  function deshacer() {
    if (saliendo) return;
    const h = historial.pop();
    if (!h) return;
    cerrarLetras();
    if (h.accion === 'no') { saltadas.delete(h.m.id); datos.descartar(yo.id, h.m.id, false, aviso); }
    else restaurar(h.m.id, h.antes);
    cola.unshift(h.m);
    pintarPila();
    aviso(`«${h.m.titulo}» otra vez`, 1400);
  }

  // ---- Gestos: la tarjeta sigue al dedo ----
  let g = null;
  const pila = $('pila');
  pila.addEventListener('pointerdown', (e) => {
    const c = e.target.closest('.cp-aldia-carta.arriba');
    if (!c || (e.pointerType === 'mouse' && e.button !== 0)) return;
    g = { c, x0: e.clientX, y0: e.clientY, id: e.pointerId, dx: 0, dy: 0 };
    c.style.transition = 'none';
    try { c.setPointerCapture(e.pointerId); } catch { /* nada */ }
  });
  pila.addEventListener('pointermove', (e) => {
    if (!g || e.pointerId !== g.id) return;
    g.dx = e.clientX - g.x0;
    g.dy = e.clientY - g.y0;
    g.c.style.transform = `translate(${g.dx}px, ${g.dy}px) rotate(${g.dx * 0.06}deg)`;
    const arriba = -g.dy > Math.abs(g.dx);
    g.c.style.setProperty('--vista', String(Math.max(0, Math.min(1, arriba ? 0 : g.dx / UMBRAL))));
    g.c.style.setProperty('--no', String(Math.max(0, Math.min(1, arriba ? 0 : -g.dx / UMBRAL))));
    g.c.style.setProperty('--quiero', String(Math.max(0, Math.min(1, arriba ? -g.dy / UMBRAL : 0))));
  });
  const soltar = (e) => {
    if (!g || e.pointerId !== g.id) return;
    const { c, dx, dy } = g;
    const toque = e.type === 'pointerup' && Math.hypot(dx, dy) < 8;
    g = null;
    const accion = -dy > UMBRAL && -dy > Math.abs(dx) ? 'quiero' : dx > UMBRAL ? 'vista' : dx < -UMBRAL ? 'no' : null;
    if (accion) { decidir(accion, c); return; }
    c.style.transition = 'transform 240ms cubic-bezier(.2, 1.4, .4, 1)';
    c.style.transform = '';
    for (const v of ['--vista', '--no', '--quiero']) c.style.setProperty(v, '0');
    if (toque) setTimeout(verFicha, 30); // tras el clic: que no caiga en la ficha
  };
  pila.addEventListener('pointerup', soltar);
  pila.addEventListener('pointercancel', soltar);

  const clic = (e) => {
    if (e.target.closest('[data-aldia-atras]')) { volver('#cp/descubrir'); return; }
    if (e.target.closest('[data-aldia-filtros]')) { abrirFiltros(); return; }
    const b = e.target.closest('[data-aldia]');
    if (!b || b.disabled) return;
    const a = b.dataset.aldia;
    if (a === 'deshacer') deshacer();
    else if (a === 'reintentar') cargar();
    else decidir(a);
  };
  const tecla = (e) => {
    if (el.hidden || e.target.closest?.('input, select, textarea') || document.body.classList.contains('hoja-abierta')) return;
    const a = { ArrowRight: 'vista', ArrowLeft: 'no', ArrowUp: 'quiero' }[e.key];
    if (a) { e.preventDefault(); decidir(a); }
    if ((e.ctrlKey || e.metaKey) && e.key === 'z') { e.preventDefault(); deshacer(); }
  };
  el.addEventListener('click', clic);
  document.addEventListener('keydown', tecla);
  if (!el.hidden) document.title = 'CP · Ponerse al día';
  tutorialPrimeraVez('aldia');
  pintarFiltros();
  // Entrando directo, las personas del grupo pueden tardar un momento más (6 s como mucho).
  const hayGrupo = async () => { for (let i = 0; i < 30 && vivo && !datos.activos().length; i++) await new Promise((ok) => setTimeout(ok, 200)); };
  const vuelta = pausa;
  pausa = null;
  if (vuelta) {
    // Al volver de la ficha: la misma tanda. Si allí se ha marcado, esa tarjeta pasa sola.
    ({ cola, fuentes, historial, total } = vuelta);
    turno = 1;
    pintarPila();
    const m = cola[0];
    if (m && marcado(m.id)) setTimeout(() => {
      if (!vivo || saliendo || cola[0]?.id !== m.id) return;
      historial.push({ m: cola.shift(), accion: 'valorada', antes: null });
      pasar(el.querySelector('.cp-aldia-carta.arriba'), 1, 40);
    }, 500);
    else if (cola.length < 5) cargar();
  } else {
    cargando = true;
    pintarPila();
  }
  // Los géneros (para pedir los que más veo) y mis datos, antes de empezar; sin ellos, igual empieza.
  Promise.allSettled([tmdb.generos().then((gs) => { generos = gs; }), datos.estadoCarga() === 'frescos' ? null : datos.refrescar(), hayGrupo()])
    .then(() => { if (vivo && !turno) reiniciar(); else if (vivo) pintarFiltros(); });
  return () => { vivo = false; cerrarLetras(); el.removeEventListener('click', clic); document.removeEventListener('keydown', tecla); };
}
