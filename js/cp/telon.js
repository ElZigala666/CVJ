// La puerta de la sala (cp-diseno 01): el telón al entrar en CP y al salir. Solo aquí hay
// animación; dentro de CP, navegar es instantáneo.
//
// Se dibuja en un <canvas> a pantalla completa, fila a fila (tiras de 4 px): cada tira es la tela
// (una textura de pliegues de terciopelo hecha una vez) estirada entre el borde de fuera y el de
// dentro del paño. Al recogerse, la tela se comprime y los pliegues se aprietan y se marcan más;
// la parte de abajo va con retraso y se pasa un poco de largo (el peso de la tela); mientras se
// mueve, una onda recorre los pliegues y el borde se mece. Sombra sobre el escenario, ribete
// dorado en el borde y una galería con flecos arriba. Unas 800 operaciones de dibujo sencillas por
// fotograma: fluido a 60 fps en el móvil (el lienzo va como mucho a 1,5x).
//
//  · Entrar y salir, igual (~1,35 s): se CIERRA sobre la pantalla que se está viendo, sale el logo
//    (la marquesina de CP o el de CVJ), js/app.js monta la otra detrás a los 480 ms (ya cerrado) y
//    se ABRE mostrándola. Si la otra tarda, espera cerrado a su 'cvj:pantalla' (2,5 s como mucho).
//  · "Reducir movimiento": un fundido corto, sin telón.
// fotograma(tipo, ms) dibuja un instante quieto (para revisarlo fotograma a fotograma).
import { icono } from '../icons.js';

export const reducido = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
const CAMBIO = 480; // ya cerrado del todo
export const cambio = () => (reducido() ? 75 : CAMBIO);

const FASES = { aparece: 70, cierra: 430, logo: 280, abre: 600, dura: 620, funde: 1170, fin: 1350 };
const ESPERA = 2500;

// ---------------------------------------------------------------------------
// Texturas (una vez): la tela con sus pliegues (suave y honda) y la sombra del borde
// ---------------------------------------------------------------------------
const TW = 600;       // ancho de una tela (se repite dos veces para poder desplazar la fase)
const PLIEGUES = 7;   // pliegues por paño (anchos y blandos con el telón cerrado)
let texturas = null;

function mezclar(a, b, t) { return a.map((v, i) => Math.round(v + (b[i] - v) * t)); }

function tela(hondo) {
  const c = document.createElement('canvas');
  c.width = TW * 2;
  c.height = 1;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(TW * 2, 1);
  const oscuro = hondo ? [26, 3, 3] : [52, 8, 7];
  const claro = hondo ? [196, 60, 48] : [170, 42, 34];
  let ruido = 0;
  for (let x = 0; x < TW * 2; x++) {
    const f = (x % TW) / TW;
    // Pliegue asimétrico: la cresta se ilumina y el valle cae en sombra más deprisa.
    const fase = (f * PLIEGUES) % 1;
    const s = 0.5 + 0.5 * Math.cos(2 * Math.PI * (fase + 0.18 * Math.sin(2 * Math.PI * fase)));
    let col = mezclar(oscuro, claro, Math.pow(s, hondo ? 1.9 : 1.15));
    if (s > 0.9) col = mezclar(col, [226, 104, 86], (s - 0.9) * (hondo ? 2.4 : 1.6)); // brillo del terciopelo
    ruido = ruido * 0.8 + Math.abs(Math.sin(x * 12.9898) * 43758.5453 % 1) * 0.2;
    const k = 0.98 + ruido * 0.04;
    img.data.set([col[0] * k, col[1] * k, col[2] * k, 255], x * 4);
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

function sombra() {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 1;
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 64, 0);
  g.addColorStop(0, 'rgba(0,0,0,0.55)');
  g.addColorStop(0.35, 'rgba(0,0,0,0.22)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 1);
  return c;
}

const prepararTexturas = () => (texturas ??= { suave: tela(false), hondo: tela(true), sombra: sombra() });

// ---------------------------------------------------------------------------
// Física sencilla de un paño
// ---------------------------------------------------------------------------
const limitar = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const suave = (x) => x * x * (3 - 2 * x);
const enOut = (x) => 1 - Math.pow(1 - x, 3);
const enInOut = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);

/**
 * Cuánto está recogido el paño en la fila yn (0 arriba, 1 abajo) en el instante x (0-1 del
 * movimiento): 0 = cerrado, 1 = recogido. Abajo va con retraso y se pasa un poco (peso).
 */
function recogido(x, yn, abriendo) {
  const retraso = 0.28 * Math.pow(yn, 1.9);
  const l = limitar((x - retraso) / (1 - retraso));
  const base = abriendo ? enInOut(l) : enOut(l);
  const pasa = 0.07 * yn * Math.sin(Math.PI * limitar((l - 0.55) / 0.45)); // se pasa y vuelve
  return abriendo ? base + pasa : base - pasa;
}

// ---------------------------------------------------------------------------
// Dibujo
// ---------------------------------------------------------------------------
function dibujar(ctx, W, H, esc, estado) {
  const { abierto, mov, t } = estado; // abierto(yn) → 0..1; mov = cuánto se mueve (0..1); t en ms
  const T = prepararTexturas();
  ctx.clearRect(0, 0, W, H);
  const fila = Math.max(2, Math.round(4 * esc));
  const mitad = W / 2;
  const recogidoAncho = W * 0.085;
  const galeria = Math.min(96 * esc, H * 0.11);
  for (let y = Math.floor(galeria * 0.6); y < H; y += fila) {
    const yn = y / H;
    const alto = fila + 1; // cada tira tapa la costura con la siguiente
    const p = abierto(yn);
    // Borde de dentro de cada paño (con un leve vaivén mientras se mueve).
    const vaiven = W * 0.014 * mov * Math.sin(yn * Math.PI * 1.3 - t / 95);
    const dentro = mitad + 4 * esc + (recogidoAncho + W * 0.025 * yn - mitad - 4 * esc) * p + vaiven;
    const ancho = Math.max(6, dentro);
    const compresion = limitar(ancho / mitad);
    // Onda que baja por los pliegues mientras se mueve.
    const fase = 0.3 * mov * Math.sin(yn * 6 - t / 110) + 0.06 * yn;
    const sx = ((fase % 1) + 1) % 1 * (TW / PLIEGUES) + 0.5;
    const luz = 0.25 * (1 - Math.sin(Math.PI * (0.06 + 0.88 * yn))) + 0.1 * (1 - compresion) * yn; // arriba y abajo, más oscuro
    for (const lado of [0, 1]) {
      ctx.save();
      if (lado) { ctx.translate(W, 0); ctx.scale(-1, 1); }
      ctx.globalAlpha = 1;
      ctx.drawImage(T.suave, sx, 0, TW, 1, 0, y, ancho, alto);
      ctx.globalAlpha = limitar((1 - compresion) * 0.9 + 0.1);
      ctx.drawImage(T.hondo, sx, 0, TW, 1, 0, y, ancho, alto);
      ctx.globalAlpha = 1;
      ctx.fillStyle = `rgba(10,2,2,${luz.toFixed(3)})`;
      ctx.fillRect(0, y, ancho, alto);
      // Dobladillo: el borde de dentro más oscuro y un ribete dorado.
      ctx.fillStyle = 'rgba(20,3,3,0.45)';
      ctx.fillRect(ancho - 9 * esc, y, 9 * esc, fila);
      ctx.fillStyle = '#B88935';
      ctx.fillRect(ancho - 2.5 * esc, y, 2.5 * esc, fila);
      // Sombra sobre el escenario (solo cuando el paño se ha apartado).
      if (p > 0.02) {
        ctx.globalAlpha = limitar(p * 1.4);
        ctx.drawImage(T.sombra, 0, 0, 64, 1, ancho, y, 46 * esc, fila);
        ctx.globalAlpha = 1;
      }
      ctx.restore();
    }
  }
  // Flecos dorados al pie de cada paño (siguen al borde).
  const pie = H - 7 * esc;
  for (const lado of [0, 1]) {
    ctx.save();
    if (lado) { ctx.translate(W, 0); ctx.scale(-1, 1); }
    const p = abierto(1);
    const dentro = Math.max(6, mitad + 4 * esc + (recogidoAncho + W * 0.025 - mitad - 4 * esc) * p);
    ctx.fillStyle = '#8E6826';
    ctx.fillRect(0, pie, dentro, 7 * esc);
    ctx.fillStyle = '#D9A84A';
    for (let x = 2 * esc; x < dentro; x += 5 * esc) ctx.fillRect(x, pie + 1 * esc, 2 * esc, 6 * esc);
    ctx.restore();
  }
  // La galería de arriba: terciopelo con ondas, ribete y flecos dorados.
  dibujarGaleria(ctx, W, galeria, esc, T);
}

function dibujarGaleria(ctx, W, alto, esc, T) {
  const fila = Math.max(2, Math.round(3 * esc));
  for (let y = 0; y < alto; y += fila) {
    ctx.drawImage(T.suave, 0, 0, TW * 0.5, 1, 0, y, W, fila);
    ctx.fillStyle = `rgba(10,2,2,${(0.35 - 0.25 * (y / alto)).toFixed(3)})`;
    ctx.fillRect(0, y, W, fila);
  }
  // Ondas (bambalinas) en el borde de abajo.
  const ondas = Math.max(4, Math.round(W / (120 * esc)));
  const a = W / ondas;
  ctx.fillStyle = '#5E0F0C';
  for (let i = 0; i < ondas; i++) {
    ctx.beginPath();
    ctx.ellipse(a * (i + 0.5), alto, a / 2, alto * 0.22, 0, 0, Math.PI);
    ctx.fill();
  }
  ctx.strokeStyle = '#C9973F';
  ctx.lineWidth = 2.5 * esc;
  for (let i = 0; i < ondas; i++) {
    ctx.beginPath();
    ctx.ellipse(a * (i + 0.5), alto, a / 2, alto * 0.22, 0, 0, Math.PI);
    ctx.stroke();
  }
  ctx.fillStyle = '#D9A84A';
  ctx.fillRect(0, alto - 3 * esc, W, 2 * esc);
}

// ---------------------------------------------------------------------------
// La capa (lienzo + logo) y las dos animaciones
// ---------------------------------------------------------------------------
let capa = null;
let parar = null;
function limpiar() { parar?.(); parar = null; capa?.remove(); capa = null; }

function crear(clase, logo) {
  limpiar();
  capa = document.createElement('div');
  capa.className = `cp-telon ${clase}`;
  capa.setAttribute('aria-hidden', 'true');
  capa.innerHTML = `<canvas class="cp-telon-lienzo"></canvas>${logo}`;
  document.body.appendChild(capa);
  const lienzo = capa.querySelector('canvas');
  const esc = Math.min(1.5, window.devicePixelRatio || 1);
  lienzo.width = Math.round(window.innerWidth * esc);
  lienzo.height = Math.round(window.innerHeight * esc);
  return { c: capa, ctx: lienzo.getContext('2d', { alpha: true }), W: lienzo.width, H: lienzo.height, esc };
}

const logoCp = '<span class="cp-telon-logo"><span class="cp-marquesina cp-marquesina-xl"><i class="cp-bombillas arriba apagadas"></i><i class="cp-bombillas abajo apagadas"></i><i class="cp-bombillas arriba"></i><i class="cp-bombillas abajo"></i><b>CP</b></span></span>';
const logoCvj = () => `<span class="cp-telon-cvj">${icono('logo', { tam: 56, color: 'var(--acento-base, #7C3AED)' })}<b>CVJ</b></span>`;

/** Estado del telón en el instante t (ms): se cierra, espera cerrado y se abre. */
function estadoDe(t) {
  const abriendo = t >= FASES.abre;
  const x = limitar(abriendo ? (t - FASES.abre) / FASES.dura : t / FASES.cierra);
  return {
    t,
    mov: Math.sin(Math.PI * x),
    abierto: (yn) => (abriendo ? recogido(x, yn, true) : 1 - recogido(x, yn, false)),
    opacidad: t < FASES.aparece ? enOut(t / FASES.aparece) : 1 - suave(limitar((t - FASES.funde) / (FASES.fin - FASES.funde))),
    logo: abriendo ? 1 - limitar((t - FASES.abre) / 160) : limitar((t - FASES.logo) / 120),
  };
}

function animar(tipo) {
  const { c, ctx, W, H, esc } = crear(tipo, tipo === 'entrar' ? logoCp : logoCvj());
  const logo = c.querySelector('.cp-telon-logo, .cp-telon-cvj');
  let listo = false;
  const alMontar = () => { listo = true; };
  window.addEventListener('cvj:pantalla', alMontar, { once: true });
  const inicio = performance.now();
  let t = 0;
  let antes = inicio;
  let id = 0;
  const paso = (ahora) => {
    if (capa !== c) return;
    // Cerrándose, con el reloj (el cambio va a los 480 ms). Desde ahí, sin saltos si montar la
    // pantalla se come fotogramas, y sin abrirse hasta que esté.
    t = t < FASES.cierra ? Math.min(ahora - inicio, FASES.abre - 1) : t + Math.min(34, ahora - antes);
    antes = ahora;
    if (t >= FASES.abre && !listo && ahora - inicio < ESPERA) t = FASES.abre - 1;
    const e = estadoDe(Math.max(0, t));
    c.style.opacity = e.opacidad.toFixed(3);
    if (logo) logo.style.opacity = limitar(e.logo).toFixed(3);
    if (t >= FASES.logo) c.classList.add('luces');
    dibujar(ctx, W, H, esc, e);
    if (t < FASES.fin) id = requestAnimationFrame(paso);
    else limpiar();
  };
  id = requestAnimationFrame(paso);
  parar = () => { cancelAnimationFrame(id); window.removeEventListener('cvj:pantalla', alMontar); };
}

function fundido(sala) {
  limpiar();
  capa = document.createElement('div');
  capa.className = `cp-telon fundido${sala ? ' sala' : ''}`;
  capa.setAttribute('aria-hidden', 'true');
  document.body.appendChild(capa);
  const c = capa;
  requestAnimationFrame(() => c.classList.add('negro'));
  setTimeout(() => { c.classList.remove('negro'); setTimeout(() => { if (capa === c) limpiar(); }, 90); }, 75);
}

/** Entrar en CP. */
export function entrar() {
  if (navigator.userActivation?.hasBeenActive) try { navigator.vibrate?.(12); } catch { /* nada */ }
  if (reducido()) { fundido(false); return; }
  animar('entrar');
}

/** Salir de CP (a CVJ). */
export function salir() {
  if (reducido()) { fundido(true); return; }
  animar('salir');
}

/** Un instante quieto del telón (para revisarlo): tipo 'entrar' | 'salir', ms desde el inicio. */
export function fotograma(tipo, ms) {
  const { c, ctx, W, H, esc } = crear(tipo, tipo === 'entrar' ? logoCp : logoCvj());
  if (tipo === 'entrar') c.classList.add('luces');
  const e = estadoDe(ms);
  c.style.opacity = String(e.opacidad);
  const logo = c.querySelector('.cp-telon-logo, .cp-telon-cvj');
  if (logo) logo.style.opacity = String(limitar(e.logo));
  dibujar(ctx, W, H, esc, e);
  return limpiar;
}
