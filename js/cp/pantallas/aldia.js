// "Ponerse al día" (#cp/aldia; desde la Cartelera y Mi sala): tarjetas grandes de películas y
// series populares o mejor valoradas de TMDB (filtros: película o serie, década y género), sin
// repetir lo que ya tengo marcado. Gestos (la tarjeta sigue al dedo y gira un poco):
//   derecha = vista · izquierda = no la he visto (no se guarda nada) · arriba = quiero verla.
// Con botones equivalentes abajo (y flechas del teclado) y "Deshacer" el último. Tras "Vista",
// la fila de letras S-F opcional (js/cp/marcar.js).
import { icono } from '../../icons.js';
import { usuarioActual } from '../../sesion.js';
import { aviso } from '../../ui.js';
import { volver } from '../../navegacion.js';
import * as datos from '../datos.js';
import * as tmdb from '../tmdb.js';
import { esc, tipoTexto } from '../ui.js';
import { marcar, restaurar, mostrarLetras, cerrarLetras } from '../marcar.js';

const DECADAS = [['', 'Década'], ['2020', '2020s'], ['2010', '2010s'], ['2000', '2000s'], ['1990', '90s'], ['1980', '80s'], ['1970', '70s'], ['1960', '60s'], ['1950', '50s']];
const UMBRAL = 110;
const saltadas = new Set(); // "no la he visto" en esta sesión: no vuelven a salir
const filtros = { tipo: 'pelicula', orden: 'populares', decada: '', genero: '' };

export function render(el, { yo }) {
  let cola = [];
  let pagina = 0;
  let paginas = 1;
  let cargando = false;
  let error = null;
  let generos = null;
  const historial = []; // [{ m, accion, antes }]
  let vivo = true;

  const marcado = (id) => !!datos.miValoracion(yo.id, id);

  el.innerHTML = `
    <div class="cp-aldia">
      <header class="cp-aldia-cab">
        <button type="button" class="cp-ficha-atras" data-aldia-atras aria-label="Volver">${icono('atras', { tam: 20, color: 'currentColor' })}</button>
        <div><h1>Ponerse al día</h1><small data-ref="cuenta">Desliza: derecha, vista · izquierda, no · arriba, quiero verla</small></div>
      </header>
      <div class="cp-aldia-filtros" data-ref="filtros"></div>
      <div class="cp-aldia-pila" data-ref="pila"></div>
      <div class="cp-aldia-botones">
        <button type="button" class="cp-aldia-boton no" data-aldia="no" aria-label="No la he visto">${icono('cerrar', { tam: 26, color: 'currentColor' })}</button>
        <button type="button" class="cp-aldia-boton quiero" data-aldia="quiero" aria-label="Quiero verla">${icono('quiero', { tam: 24, color: 'currentColor' })}</button>
        <button type="button" class="cp-aldia-boton vista" data-aldia="vista" aria-label="La he visto">${icono('vista', { tam: 28, color: 'currentColor' })}</button>
      </div>
      <button type="button" class="enlace-discreto cp-aldia-deshacer" data-aldia="deshacer" disabled>${icono('deshacer', { tam: 16, color: 'currentColor' })}<span>Deshacer</span></button>
    </div>`;
  const $ = (r) => el.querySelector(`[data-ref="${r}"]`);

  const pintarFiltros = () => {
    const lista = generos?.[filtros.tipo] ?? [];
    $('filtros').innerHTML = `
      <div class="cp-segmentado">${[['pelicula', 'Películas'], ['serie', 'Series']].map(([v, t]) => `<button type="button" class="${filtros.tipo === v ? 'activo' : ''}" data-f-tipo="${v}">${t}</button>`).join('')}</div>
      <div class="cp-aldia-selects">
        <select data-f="orden" aria-label="Cuáles"><option value="populares"${filtros.orden === 'populares' ? ' selected' : ''}>Populares</option><option value="mejores"${filtros.orden === 'mejores' ? ' selected' : ''}>Mejor valoradas</option></select>
        <select data-f="decada" aria-label="Década">${DECADAS.map(([v, t]) => `<option value="${v}"${filtros.decada === v ? ' selected' : ''}>${t}</option>`).join('')}</select>
        <select data-f="genero" aria-label="Género"><option value="">Género</option>${lista.map((g) => `<option value="${g.id}"${String(filtros.genero) === String(g.id) ? ' selected' : ''}>${esc(g.nombre)}</option>`).join('')}</select>
      </div>`;
  };

  const carta = (m, i) => `
    <div class="cp-aldia-carta${i === 0 ? ' arriba' : ''}" data-id="${esc(m.id)}" style="--i:${i}">
      ${m.poster ? `<img src="${esc(tmdb.urlPoster(m.poster, 360))}" alt="" draggable="false" decoding="async">` : ''}
      <span class="cp-aldia-sello vista">Vista</span><span class="cp-aldia-sello no">No la he visto</span><span class="cp-aldia-sello quiero">Quiero verla</span>
      <div class="cp-aldia-pie"><strong>${esc(m.titulo)}</strong><small>${[m.anio, tipoTexto(m)].filter(Boolean).join(' · ')}</small></div>
    </div>`;

  const pintarPila = () => {
    const visibles = cola.slice(0, 3);
    const pila = $('pila');
    if (!visibles.length) {
      pila.innerHTML = `<div class="cp-aldia-vacio">${cargando ? '<p class="cp-cargando">Buscando películas y series…</p>' : error ? `<p>${esc(error)}</p><button type="button" class="cp-boton-acento" data-aldia="reintentar">Reintentar</button>` : '<p>No quedan más con estos filtros. Prueba con otra década o género.</p>'}</div>`;
    } else pila.innerHTML = visibles.map(carta).reverse().join('');
    const marcadas = historial.filter((h) => h.accion !== 'no').length;
    $('cuenta').textContent = marcadas ? `${marcadas} ${marcadas === 1 ? 'marcada' : 'marcadas'} en esta tanda` : 'Desliza: derecha, vista · izquierda, no · arriba, quiero verla';
    el.querySelector('[data-aldia="deshacer"]').disabled = !historial.length;
    for (const b of el.querySelectorAll('.cp-aldia-boton')) b.disabled = !visibles.length;
    // Los siguientes pósters, ya pedidos.
    for (const m of cola.slice(3, 7)) if (m.poster) { const im = new Image(); im.src = tmdb.urlPoster(m.poster, 360); }
  };

  async function cargar() {
    if (cargando || pagina >= paginas) return;
    cargando = true;
    error = null;
    if (!cola.length) pintarPila();
    const pedidos = { ...filtros };
    try {
      for (let vueltas = 0; vueltas < 4 && cola.length < 8 && pagina < paginas; vueltas++) {
        const r = await tmdb.descubrir({ tipo: pedidos.tipo, orden: pedidos.orden, pagina: pagina + 1, decada: pedidos.decada || null, genero: pedidos.genero || null });
        if (!vivo || JSON.stringify(pedidos) !== JSON.stringify(filtros)) return;
        pagina += 1;
        paginas = r.paginas;
        const ya = new Set(cola.map((m) => m.id));
        cola.push(...r.resultados.filter((m) => !marcado(m.id) && !saltadas.has(m.id) && !ya.has(m.id)));
      }
    } catch (e) {
      error = e?.estado ? 'No se ha podido cargar.' : 'Sin conexión con TMDB.';
    } finally {
      cargando = false;
      if (vivo) pintarPila();
    }
  }

  function reiniciar() {
    cola = [];
    pagina = 0;
    paginas = 1;
    pintarFiltros();
    pintarPila();
    cargar();
  }

  /** Decidir la de arriba: 'vista' | 'quiero' | 'no'. */
  function decidir(accion, carta = el.querySelector('.cp-aldia-carta.arriba')) {
    const m = cola[0];
    if (!m) return;
    cerrarLetras();
    let antes = null;
    if (accion === 'no') saltadas.add(m.id);
    else antes = marcar(m.id, accion, { conDeshacer: false })?.antes ?? null;
    historial.push({ m, accion, antes });
    // Sale volando hacia su lado y entra la siguiente.
    if (carta) {
      const x = accion === 'vista' ? 1 : accion === 'no' ? -1 : 0;
      carta.style.transition = 'transform 220ms ease-out, opacity 220ms ease-out';
      carta.style.transform = `translate(${x * window.innerWidth}px, ${accion === 'quiero' ? -window.innerHeight * 0.8 : 40}px) rotate(${x * 24}deg)`;
      carta.style.opacity = '0';
    }
    setTimeout(() => {
      cola.shift();
      pintarPila();
      if (cola.length < 5) cargar();
      if (accion === 'vista') mostrarLetras(el.querySelector('.cp-aldia-botones'), m.id, { segundos: 4500 });
    }, carta ? 200 : 0);
    try { if (navigator.userActivation?.hasBeenActive) navigator.vibrate?.(8); } catch { /* nada */ }
  }

  function deshacer() {
    const h = historial.pop();
    if (!h) return;
    cerrarLetras();
    if (h.accion === 'no') saltadas.delete(h.m.id);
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
    g = null;
    const accion = -dy > UMBRAL && -dy > Math.abs(dx) ? 'quiero' : dx > UMBRAL ? 'vista' : dx < -UMBRAL ? 'no' : null;
    if (accion) { decidir(accion, c); return; }
    c.style.transition = 'transform 240ms cubic-bezier(.2, 1.4, .4, 1)';
    c.style.transform = '';
    for (const v of ['--vista', '--no', '--quiero']) c.style.setProperty(v, '0');
  };
  pila.addEventListener('pointerup', soltar);
  pila.addEventListener('pointercancel', soltar);

  const clic = (e) => {
    if (e.target.closest('[data-aldia-atras]')) { volver('#cp'); return; }
    const t = e.target.closest('[data-f-tipo]');
    if (t) { filtros.tipo = t.dataset.fTipo; filtros.genero = ''; reiniciar(); return; }
    const b = e.target.closest('[data-aldia]');
    if (!b || b.disabled) return;
    const a = b.dataset.aldia;
    if (a === 'deshacer') deshacer();
    else if (a === 'reintentar') { pagina = Math.max(0, pagina); cargar(); }
    else decidir(a);
  };
  const cambio = (e) => {
    const s = e.target.closest('[data-f]');
    if (!s) return;
    filtros[s.dataset.f] = s.value;
    reiniciar();
  };
  const tecla = (e) => {
    if (el.hidden || e.target.closest?.('input, select, textarea') || document.body.classList.contains('hoja-abierta')) return;
    const a = { ArrowRight: 'vista', ArrowLeft: 'no', ArrowUp: 'quiero' }[e.key];
    if (a) { e.preventDefault(); decidir(a); }
    if ((e.ctrlKey || e.metaKey) && e.key === 'z') { e.preventDefault(); deshacer(); }
  };
  el.addEventListener('click', clic);
  el.addEventListener('change', cambio);
  document.addEventListener('keydown', tecla);
  if (!el.hidden) document.title = 'CP · Ponerse al día';
  pintarFiltros();
  reiniciar();
  tmdb.generos().then((gs) => { generos = gs; if (vivo) pintarFiltros(); }).catch(() => {});
  return () => { vivo = false; cerrarLetras(); el.removeEventListener('click', clic); el.removeEventListener('change', cambio); document.removeEventListener('keydown', tecla); };
}
