// Valorar en CP (cp-diseno 06): hoja rápida de papel crema, como la de CVJ. Estado (películas:
// Vista / Quiero verla; series: Viendo / Vista / La dejé / Quiero verla), "Vas por" la temporada,
// nota 0-10 o letra S-F (provisional mientras la ves), favorita y reseña corta (≤ 280).
import { icono } from '../icons.js';
import { usuarioActual } from '../sesion.js';
import { aviso, avisoAccion } from '../ui.js';
import { abrirHoja } from '../hoja.js';
import { notaALetra, letraANota, redondear, formatearNota, LETRAS } from '../notas.js';
import * as datos from './datos.js';
import * as tmdb from './tmdb.js';
import { htmlMatiz, cambiosMatiz, cuentaPorDefecto, serieLarga } from './matiz.js';
import { esc, poster, ESTADOS, estadosDe, tipoTexto, metaMedio } from './ui.js';

const CLAVE_MODO = 'cvj.cp.modo-nota';
const NOTA_INICIAL = 7;
const MAX_RESENA = 280;
const leerModo = () => { try { return localStorage.getItem(CLAVE_MODO) === 'letra' ? 'letra' : 'nota'; } catch { return 'nota'; } };

/** Abre Valorar para una película o serie ('p603' / 's1396'). */
export function abrirValorar(medioId, { alFallar = aviso, alGuardar = null } = {}) {
  const yo = usuarioActual();
  if (!yo) return;
  let m = datos.medio(medioId);
  if (!m) {
    // Sin nada en memoria (enlace directo): primero la ficha.
    aviso('Cargando…', 1500);
    tmdb.asegurar(medioId).then((x) => { if (x) abrirValorar(medioId, { alFallar, alGuardar }); }).catch(() => alFallar('No se ha podido cargar. Revisa la conexión.'));
    return;
  }
  // Las series de la búsqueda sin ficha no traen temporadas: se piden mientras tanto.
  if (m.parcial || !datos.enTabla(medioId)) tmdb.ficha(medioId).then((x) => { if (x) { m = x; pintar?.(); } }).catch(() => {});

  const antes = datos.miValoracion(yo.id, medioId);
  const s = {
    estado: antes?.estado ?? 'vista',
    favorita: antes?.favorita ?? false,
    nota: antes?.nota != null ? Number(antes.nota) : null,
    resena: antes?.resena ?? '',
    temporada: antes?.temporada ?? null,
    cuenta: antes?.cuenta_ranking !== false,
    matiz: antes?.matiz ?? null, // cómo la viste (solo con "Vista")
    modo: leerModo(),
    guardando: false,
    confirmandoQuitar: false,
  };
  let pintar = null;
  // Recién vista y sin elegir cómo: las series largas, "A ratos".
  const porDefecto = () => { if (!s.matizTocado && antes?.estado !== 'vista') s.matiz = s.estado === 'vista' && serieLarga(m) ? 'ratos' : null; };

  abrirHoja({
    clase: 'cp-hoja',
    antetitulo: 'Tu entrada',
    titulo: m.titulo,
    subtitulo: [tipoTexto(m), metaMedio(m), m.direccion].filter(Boolean).join(' · '),
    previa: poster(m, { ancho: 44, clase: 'cp-poster-hoja' }),
    html: `
      <div class="cp-valorar">
        <div class="cp-troquel-linea" aria-hidden="true"></div>
        <div class="cp-val-estados" role="radiogroup" aria-label="Estado" data-ref="estados"></div>
        <div class="cp-val-temporadas" data-ref="temporadas"></div>
        <div data-ref="matiz"></div>
        <div class="cp-val-nota" data-ref="bloque-nota">
          <div class="cp-val-fila">
            <span class="cp-val-titulo" data-ref="titulo-nota">Tu nota</span>
            <div class="cp-conmutador" role="group" aria-label="Valorar con">
              <button type="button" data-modo="nota">Nota</button>
              <button type="button" data-modo="letra">Letra</button>
            </div>
          </div>
          <div data-panel="nota">
            <div class="cp-val-control">
              <button type="button" class="cp-val-paso" data-paso="-1" aria-label="Bajar 0,1">−</button>
              <div class="cp-val-num"><b data-ref="num">–</b><span data-ref="letra"></span></div>
              <button type="button" class="cp-val-paso" data-paso="1" aria-label="Subir 0,1">+</button>
            </div>
            <label for="cp-slider" class="sr">Nota de 0 a 10</label>
            <input id="cp-slider" class="cp-deslizador" type="range" min="0" max="10" step="0.1">
          </div>
          <div class="cp-val-letras" data-panel="letra" role="group" aria-label="Letra">
            ${LETRAS.map((l) => `<button type="button" class="letra-btn" data-letra="${l}" data-tier="${l}">${l}</button>`).join('')}
          </div>
          <div class="cp-val-pie"><span data-ref="pista"></span><button type="button" class="enlace-discreto" data-accion="quitar-nota">Quitar nota</button></div>
        </div>
        <button type="button" class="cp-val-favorita" data-accion="favorita" aria-pressed="false">${icono('favorita', { tam: 20, color: 'currentColor' })}<span>Es una de mis favoritas</span></button>
        <label class="interruptor cp-val-cuenta" data-ref="bloque-cuenta">
          <input type="checkbox" data-cuenta${s.cuenta ? ' checked' : ''}>
          <span class="interruptor-texto"><strong>Contar en mi tier list</strong><small>Si no, se queda en tu biblioteca pero no sale en la tier list.</small></span>
        </label>
        <div class="cp-val-resena" data-ref="bloque-resena">
          <label for="cp-resena" class="cp-val-titulo">Reseña corta <span>(opcional)</span></label>
          <textarea id="cp-resena" rows="2" maxlength="${MAX_RESENA}" placeholder="Una o dos frases para el grupo">${esc(s.resena)}</textarea>
          <small class="cp-val-contador" data-ref="contador"></small>
        </div>
        <button type="button" class="cp-val-guardar" data-accion="guardar">Guardar entrada</button>
        ${antes ? `<div class="cp-val-quitar" data-ref="quitar"></div>` : ''}
      </div>`,
    alMontar(cuerpo, cerrar) {
      const $ = (sel) => cuerpo.querySelector(sel);
      const slider = $('#cp-slider');
      const resena = $('#cp-resena');

      pintar = () => {
        const estados = estadosDe(m);
        $('[data-ref="estados"]').className = `cp-val-estados n${estados.length}`;
        $('[data-ref="estados"]').innerHTML = estados.map((id) => `
          <button type="button" role="radio" aria-checked="${s.estado === id}" class="cp-val-estado${s.estado === id ? ' activo' : ''}" data-estado="${id}">
            ${icono(ESTADOS[id].icono, { tam: 20, color: 'currentColor', trazo: s.estado === id ? 'var(--cp-terciopelo)' : 'var(--cp-papel)' })}<span>${ESTADOS[id].texto}</span>
          </button>`).join('');
        // "Vas por": solo series que se están viendo o que se dejaron.
        const n = Math.min(m.temporadas ?? 0, 40);
        const conTemporada = m.tipo === 'serie' && n > 1 && (s.estado === 'viendo' || s.estado === 'dejada');
        $('[data-ref="temporadas"]').hidden = !conTemporada;
        $('[data-ref="temporadas"]').innerHTML = conTemporada ? `
          <span>${s.estado === 'dejada' ? 'La dejé en' : 'Vas por'}</span>
          <div class="cp-val-ts">${Array.from({ length: n }, (_, i) => i + 1).map((t) => `<button type="button" class="cp-val-t${s.temporada === t ? ' activo' : ''}" data-temporada="${t}" aria-pressed="${s.temporada === t}">T${t}</button>`).join('')}</div>` : '';
        porDefecto();
        const quiero = s.estado === 'quiero';
        const vista = s.estado === 'vista';
        $('[data-ref="matiz"]').hidden = !vista;
        $('[data-ref="matiz"]').innerHTML = vista ? htmlMatiz(s.matiz, { serie: m.tipo === 'serie' }) : '';
        $('[data-ref="bloque-nota"]').hidden = quiero;
        $('[data-ref="bloque-resena"]').hidden = quiero;
        $('[data-accion="favorita"]').hidden = quiero;
        $('[data-ref="bloque-cuenta"]').hidden = quiero;
        $('[data-ref="titulo-nota"]').innerHTML = s.estado === 'viendo' ? 'Tu nota <span>(provisional)</span>' : 'Tu nota';
        for (const b of cuerpo.querySelectorAll('[data-modo]')) b.classList.toggle('activo', b.dataset.modo === s.modo);
        $('[data-panel="nota"]').hidden = s.modo !== 'nota';
        $('[data-panel="letra"]').hidden = s.modo !== 'letra';
        pintarNota();
        const fav = $('[data-accion="favorita"]');
        fav.classList.toggle('activa', s.favorita);
        fav.setAttribute('aria-pressed', String(s.favorita));
        const g = $('[data-accion="guardar"]');
        g.disabled = s.guardando;
        g.textContent = s.guardando ? 'Guardando…' : quiero ? 'Guardar en Quiero ver' : 'Guardar entrada';
        const q = $('[data-ref="quitar"]');
        if (q) {
          q.innerHTML = s.confirmandoQuitar ? `
            <p>¿Quitarla de tus listas? Se borran tu nota y tu reseña.</p>
            <div class="fila-botones"><button type="button" class="cp-boton-papel" data-accion="no-quitar">Cancelar</button><button type="button" class="cp-boton-papel peligro" data-accion="quitar">Quitar</button></div>`
            : '<button type="button" class="enlace-discreto" data-accion="pedir-quitar">Quitar de mis listas</button>';
        }
      };
      // "Contar en mi tier list" sigue a su valor por defecto mientras no se toque a mano.
      let defecto = cuentaPorDefecto(s);
      const ajustarCuenta = () => {
        const nuevo = cuentaPorDefecto(s);
        if (!s.cuentaTocada && s.cuenta === defecto) s.cuenta = nuevo;
        defecto = nuevo;
        $('[data-cuenta]').checked = s.cuenta;
      };
      const pintarNota = () => {
        ajustarCuenta();
        const hay = s.nota !== null;
        const l = hay ? notaALetra(s.nota) : null;
        $('[data-ref="num"]').textContent = hay ? formatearNota(s.nota) : '–';
        $('[data-ref="num"]').classList.toggle('vacia', !hay);
        $('[data-ref="letra"]').innerHTML = l ? `<span class="letra letra-xl" data-tier="${l}">${l}</span>` : '';
        slider.value = String(hay ? s.nota : NOTA_INICIAL);
        slider.classList.toggle('sin-valor', !hay);
        slider.style.setProperty('--pct', `${(hay ? s.nota : 0) * 10}%`);
        for (const b of cuerpo.querySelectorAll('[data-letra]')) b.classList.toggle('activo', b.dataset.letra === l);
        $('[data-accion="quitar-nota"]').hidden = !hay;
        $('[data-ref="pista"]').textContent = !hay && s.matiz ? '' : !hay ? (s.estado === 'viendo' ? 'La nota es opcional mientras la ves.' : 'Ponle nota para que cuente en la del grupo.') : '';
      };
      const pintarContador = () => {
        const n = resena.value.length;
        $('[data-ref="contador"]').textContent = n >= MAX_RESENA - 60 ? `${n}/${MAX_RESENA}` : '';
      };

      async function guardar() {
        if (s.guardando) return;
        const quiero = s.estado === 'quiero';
        const cambios = {
          estado: s.estado,
          favorita: quiero ? false : s.favorita,
          nota: quiero ? null : s.nota,
          resena: quiero ? null : (resena.value.trim() || null),
          temporada: m.tipo === 'serie' && (s.estado === 'viendo' || s.estado === 'dejada') ? s.temporada : null,
          cuenta_ranking: s.cuenta,
          matiz: s.estado === 'vista' ? s.matiz : null,
        };
        // Las valoraciones apuntan a la tabla medios: primero, que esté (la guarda la función).
        if (!datos.enTabla(medioId)) {
          s.guardando = true;
          pintar();
          try {
            m = (await tmdb.asegurar(medioId)) ?? m;
            porDefecto();
            ajustarCuenta();
            Object.assign(cambios, { matiz: s.estado === 'vista' ? s.matiz : null, cuenta_ranking: s.cuenta });
          } catch {
            s.guardando = false;
            pintar();
            aviso('No se ha podido guardar. Revisa la conexión.');
            return;
          }
        }
        cerrar();
        datos.guardarValoracion(yo.id, medioId, cambios, aviso).then((ok) => {
          if (ok && s.matiz === 'ratos' && !s.matizTocado && antes?.estado !== 'vista') avisoAccion('Marcada como vista a ratos', 'Cambiar', () => { datos.guardarValoracion(yo.id, medioId, cambiosMatiz(null), aviso); aviso('Vista: entera', 1400); });
          else if (ok) aviso(quiero ? 'En tu Quiero ver' : 'Entrada guardada');
        });
        alGuardar?.(cambios);
      }

      cuerpo.addEventListener('click', (e) => {
        const b = e.target.closest('button');
        if (!b) return;
        const d = b.dataset;
        if (d.matiz !== undefined) {
          s.matiz = cambiosMatiz(d.matiz).matiz;
          s.matizTocado = true;
        } else if (d.estado) {
          s.estado = d.estado;
          if (s.estado !== 'vista') s.matiz = null;
          if (s.estado === 'vista') s.temporada = null;
        } else if (d.temporada) s.temporada = s.temporada === Number(d.temporada) ? null : Number(d.temporada);
        else if (d.modo) { s.modo = d.modo; try { localStorage.setItem(CLAVE_MODO, d.modo); } catch { /* nada */ } }
        else if (d.paso) s.nota = redondear((s.nota ?? NOTA_INICIAL - Number(d.paso) * 0.1) + Number(d.paso) * 0.1);
        else if (d.letra) s.nota = letraANota(d.letra);
        else if (d.accion === 'quitar-nota') s.nota = null;
        else if (d.accion === 'favorita') s.favorita = !s.favorita;
        else if (d.accion === 'pedir-quitar') s.confirmandoQuitar = true;
        else if (d.accion === 'no-quitar') s.confirmandoQuitar = false;
        else if (d.accion === 'quitar') {
          cerrar();
          datos.borrarValoracion(yo.id, medioId, aviso).then((ok) => { if (ok) aviso('Quitada de tus listas'); });
          return;
        } else if (d.accion === 'guardar') { guardar(); return; }
        else return;
        pintar();
      });
      slider.addEventListener('input', () => { s.nota = redondear(slider.value); pintarNota(); });
      resena.addEventListener('input', pintarContador);
      $('[data-cuenta]').addEventListener('change', (e) => { s.cuenta = e.target.checked; s.cuentaTocada = true; });
      pintar();
      pintarContador();
    },
    alCerrar() { pintar = null; },
  });
}
