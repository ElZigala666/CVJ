// Mini tutoriales (Propuestas, Cementerio, Recomendaciones, Soy ese, Ponerse al día, Sagas que sigo y la
// bienvenida de CP): unas tarjetas animadas que se pasan deslizando
// (o con Siguiente), con "Saltar". Salen solos la primera vez que alguien entra en esa
// sección (por usuario: preferencias.vistos.t de su cuenta, con copia en el dispositivo) y luego con "¿Cómo funciona?" de su cabecera.
// Ilustraciones hechas con los iconos propios y animaciones CSS (.tut-* en css/app.css).
import { icono } from './icons.js';
import { esc } from './ui.js';
import * as datos from './datos.js';
import { usuarioActual } from './sesion.js';

const DICTADOR = 'El Dictador';
const ic = (n, tam, extra = '') => `<span class="tut-ic ${extra}">${icono(n, { tam, color: 'currentColor', trazo: 'var(--fondo)' })}</span>`;

// Escena sencilla: un icono grande que se mueve (flota | late | desliza) y dos que aparecen.
const escena = (grande, uno, dos, anim = 'flota') => `
    <div class="tut-escena tut-e-simple ${anim}">
      ${ic(grande, 88, 'tut-grande')}${ic(uno, 34, 'tut-sat tut-sat-1')}${ic(dos, 34, 'tut-sat tut-sat-2')}
    </div>`;

// Escenas: cada una, una pequeña ilustración animada.
const ESCENAS = {
  recomendar: escena('compartir', 'perfil', 'hecho', 'desliza'),
  responder: escena('comentario', 'hecho', 'cerrar'),
  pacto: escena('pacto', 'lacre', 'perfil', 'late'),
  disputa: escena('pacto', 'perfil', 'perfil', 'late'),
  lacre: escena('lacre', 'pacto', 'hecho'),
  cine: escena('cartelera', 'favorita', 'vista'),
  marcar: escena('vista', 'quiero', 'hecho', 'late'),
  tarjetas: escena('viendo', 'cerrar', 'vista', 'desliza'),
  sala: escena('trofeo', 'favorita', 'probados'),
  saga: escena('saga', 'vista', 'quiero'),
  lapida: `
    <div class="tut-escena tut-e-lapida">
      ${ic('lapida', 92, 'tut-lapida')}
      ${ic('vela', 34, 'tut-vela tut-vela-1')}${ic('vela', 28, 'tut-vela tut-vela-2')}
      <span class="tut-llama tut-llama-1"></span><span class="tut-llama tut-llama-2"></span>
    </div>`,
  reanimar: `
    <div class="tut-escena tut-e-reanimar">
      <span class="tut-boton">Reanimar</span>
      ${ic('compartir', 30, 'tut-viaja')}
      ${ic('lapida', 72, 'tut-lapida tut-brilla')}
      <span class="tut-chip tut-chip-12">12 h</span>
    </div>`,
  caduca: `
    <div class="tut-escena tut-e-caduca">
      ${ic('lapida', 72, 'tut-lapida tut-gris')}
      ${ic('candado', 34, 'tut-candado')}
      <span class="tut-chip tut-chip-72">72 h</span>
    </div>`,
  proponer: `
    <div class="tut-escena tut-e-proponer">
      ${ic('urna', 84, 'tut-urna')}
      ${ic('mas', 26, 'tut-mas')}
    </div>`,
  enlace: `
    <div class="tut-escena tut-e-enlace">
      ${ic('perfil', 46, 'tut-yo')}
      ${ic('compartir', 28, 'tut-viaja')}
      ${ic('perfil', 46, 'tut-el')}
      ${ic('hecho', 24, 'tut-ok')}
    </div>`,
  votar: `
    <div class="tut-escena tut-e-votar">
      <span class="tut-voto tut-voto-1">${icono('hecho', { tam: 16, color: 'currentColor' })}A favor</span>
      <span class="tut-voto tut-voto-2">${icono('hecho', { tam: 16, color: 'currentColor' })}A favor</span>
      <span class="tut-voto tut-voto-3 contra">${icono('cerrar', { tam: 14, color: 'currentColor' })}En contra</span>
      ${ic('sello', 64, 'tut-sello')}
    </div>`,
};

export const TUTORIALES = {
  cp: [
    { escena: 'cine', titulo: 'Bienvenido a la sala', texto: 'Esto es CP. En la Cartelera ves lo último que ha visto el grupo y lo que más queréis ver.' },
    { escena: 'marcar', titulo: 'Marca rápido', texto: 'El ojo: la has visto. El marcador: quieres verla. Y en «Ponerse al día» lo haces deslizando tarjetas.' },
    { escena: 'sala', titulo: 'Mi sala y tu tier list', texto: 'Aquí viven tus notas, tu biblioteca y tu tier list. Los demás también entran a juzgarte.' },
    { escena: 'saga', titulo: 'Sagas', texto: 'Cada película te enseña su saga. En «Sagas que sigo» ves por dónde vas y cuál te toca.' },
    { escena: 'pacto', titulo: 'Recomienda y pacta', texto: 'Recomienda desde cada ficha y reparte personajes en «Soy ese». Con cabeza.' },
  ],
  recs: [
    { escena: 'recomendar', titulo: 'Recomienda con criterio', texto: 'Elige a quién y, si quieres, dile por qué. Le llega un aviso.' },
    { escena: 'responder', titulo: 'Que se moje', texto: 'Puede aceptarla y la tendrá en sus pendientes, o soltarte un «Ni de coña». Las que te manden a ti salen en «Te recomiendan».' },
    { escena: 'sala', titulo: 'Se llevan cuentas', texto: 'Cuando le ponga nota, te enteras. Y con 2 notas o más entras en «Mejor recomendador».' },
  ],
  soyese: [
    { escena: 'pacto', titulo: 'Elige quién eres', texto: 'Entra en una saga y toca un personaje. Uno por persona y saga: piénsalo bien.' },
    { escena: 'lacre', titulo: 'Propón un pacto', texto: 'Ofrécele un personaje a otro. Hasta que no lo acepte, no hay trato.' },
    { escena: 'disputa', titulo: 'Si dos quieren el mismo', texto: 'Queda en disputa hasta que uno renuncie o elija otro. Como caballeros.' },
  ],
  aldia: [
    { escena: 'tarjetas', titulo: 'Desliza y decide', texto: 'A la derecha, la has visto. A la izquierda, no. Hacia arriba, quieres verla.' },
    { escena: 'marcar', titulo: 'Con nota o sin ella', texto: 'Tras «Vista» salen las letras por si quieres puntuar. Toca la tarjeta para valorarla entera. Y siempre puedes deshacer.' },
  ],
  sagas: [
    { escena: 'saga', titulo: 'Las que tú elijas', texto: 'Toca «Seguir saga» en la ficha de cualquiera de sus películas y aquí verás lo que llevas y cuál te toca.' },
    { escena: 'marcar', titulo: 'Tú mandas', texto: 'La X deja de seguirla. Para seguir otra, entra en la ficha de una de sus películas.' },
  ],
  cementerio: [
    { escena: 'lapida', titulo: 'Bienvenido al cementerio',
      texto: `Aquí acaban los que ${DICTADOR} expulsa. Sus notas siguen contando; ellos, no. Puedes dejarles una vela, que no cuesta nada.` },
    { escena: 'reanimar', titulo: 'Cómo se reanima',
      texto: `Pulsas Reanimar y le mandas el enlace al difunto. Cuando acepte, empieza una cuenta atrás de 12 h en la que ${DICTADOR} puede vetarlo.` },
    { escena: 'caduca', titulo: 'Sin aceptar, nadie vuelve',
      texto: 'Si el difunto no responde en 72 h, la llamada caduca. Y a los exorcizados no los saca ni la vela más gorda.' },
  ],
  propuestas: [
    { escena: 'proponer', titulo: 'Aquí nadie invita',
      texto: 'Si quieres que alguien entre, lo propones: quién es y por qué debería estar. Como mucho dos a la vez, así que elige bien.' },
    { escena: 'enlace', titulo: 'Que acepte el candidato',
      texto: 'Le mandas el enlace y tiene que aceptar él (tiene 7 días). Hasta entonces no se vota: nadie entra sin enterarse.' },
    { escena: 'votar', titulo: `Votáis y decide ${DICTADOR}`,
      texto: `Todos votáis a favor o en contra, con un comentario si queréis. La última palabra, como siempre, la tiene ${DICTADOR}.` },
  ],
};

const clave = (id) => `cvj.tutorial.${id}`;
// Lo visto por cada usuario: { t: [tutoriales], n: última novedad }.
const DE_CUENTA = ['cp', 'recs', 'soyese', 'aldia', 'sagas'];
const claveMia = () => `cvj.vistos.${usuarioActual()?.id ?? ''}`;
function vistos() {
  let l = {};
  try { l = JSON.parse(localStorage.getItem(claveMia()) || '{}') ?? {}; } catch { /* nada */ }
  const c = datos.usuario(usuarioActual()?.id)?.preferencias?.vistos ?? {};
  return { n: Math.max(Number(c.n) || 0, Number(l.n) || 0), t: [...new Set([...(c.t ?? []), ...(l.t ?? [])])] };
}
function guardarVistos(v) {
  const yo = usuarioActual();
  if (!yo) return;
  try { localStorage.setItem(claveMia(), JSON.stringify(v)); } catch { /* nada */ }
  const u = datos.usuario(yo.id);
  if (u && 'preferencias' in u) datos.actualizarUsuario(yo.id, { preferencias: { ...(u.preferencias ?? {}), vistos: v } });
}
export const novedadVista = () => vistos().n;
export const marcarNovedad = (n) => guardarVistos({ ...vistos(), n });
function yaVisto(id) {
  if (DE_CUENTA.includes(id)) return vistos().t.includes(id);
  try { return !!localStorage.getItem(clave(id)); } catch { return true; } // modo privado: no molestar
}
/** Cosas que salen una sola vez por cuenta (fuera de los tutoriales). */
export const unaVezVista = (id) => vistos().t.includes(id);
export const marcarUnaVez = (id) => { const v = vistos(); if (!v.t.includes(id)) guardarVistos({ ...v, t: [...v.t, id] }); };
function marcarVisto(id) {
  if (DE_CUENTA.includes(id)) { const v = vistos(); if (!v.t.includes(id)) guardarVistos({ ...v, t: [...v.t, id] }); return; }
  try { localStorage.setItem(clave(id), '1'); } catch { /* nada */ }
}

/** La primera vez que se entra en la sección (en este dispositivo), el tutorial. */
export function tutorialPrimeraVez(id) {
  if (yaVisto(id)) return;
  const enCuenta = DE_CUENTA.includes(id);
  // Espera a que no haya nada encima ("Mientras no estabas", una hoja) y solo si sigue ahí.
  const donde = () => location.hash.split('/').slice(0, location.hash.startsWith('#cp/') ? 2 : 1).join('/');
  const ruta = id === 'cp' ? '#cp' : donde();
  const sigueAhi = () => (id === 'cp' ? location.hash.startsWith('#cp') : donde() === ruta);
  let intentos = 0;
  const probar = () => {
    if (!usuarioActual() || !sigueAhi()) return;
    const dentroCp = document.documentElement.hasAttribute('data-cp');
    // Lo de la cuenta espera a tenerla al día (puede haberlo visto en otro sitio) y, en CP, a su bienvenida.
    const espera = document.querySelector('.resumen-capa, .capa-hoja, .tut-capa, .cp-telon')
      || (enCuenta && !datos.datosFrescos()) || (dentroCp && id !== 'cp' && !yaVisto('cp'));
    if (espera && intentos++ < 200) { setTimeout(probar, 500); return; }
    if (espera || yaVisto(id)) return;
    abrirTutorial(id);
  };
  setTimeout(probar, 350);
}

/** Enlace discreto para volver a verlo (va en la cabecera de la sección). */
export const enlaceTutorial = (id = '') => `<button type="button" class="enlace-discreto tut-enlace" data-tutorial="${id}">¿Cómo funciona?</button>`;
document.addEventListener('click', (e) => {
  const b = e.target.closest?.('[data-tutorial]');
  if (b?.dataset.tutorial) { e.preventDefault(); abrirTutorial(b.dataset.tutorial); }
});
/** Justo ahora (encima de una hoja): solo la primera vez. */
export function tutorialYa(id) { if (datos.datosFrescos() && !yaVisto(id)) abrirTutorial(id); }

/** tarjetas (por defecto, las de id): { escena, titulo, texto, boton?: { texto, hacer } }. */
export function abrirTutorial(id, { tarjetas = TUTORIALES[id], etiqueta = 'Cómo funciona', alCerrar = null } = {}) {
  if (!tarjetas || document.querySelector('.tut-capa')) return;
  if (TUTORIALES[id]) marcarVisto(id);
  const capa = document.createElement('div');
  capa.className = 'tut-capa';
  capa.innerHTML = `
    <div class="tut-fondo" data-tut-cerrar></div>
    <div class="tut-caja" role="dialog" aria-modal="true" aria-label="${esc(etiqueta)}">
      ${etiqueta === 'Cómo funciona' ? '' : `<span class="tut-etiqueta">${esc(etiqueta)}</span>`}
      <button type="button" class="tut-saltar" data-tut-cerrar>Saltar</button>
      <div class="tut-pista" data-ref="pista">
        ${tarjetas.map((t, i) => `
          <section class="tut-tarjeta${i === 0 ? ' activa' : ''}" aria-roledescription="tarjeta" aria-label="${i + 1} de ${tarjetas.length}">
            ${ESCENAS[t.escena]}
            <h2 class="tut-titulo">${esc(t.titulo)}</h2>
            <p class="tut-texto">${esc(t.texto)}</p>
            ${t.boton ? `<button type="button" class="boton-secundario boton-pequeno tut-accion" data-tut-accion="${i}">${esc(t.boton.texto)}</button>` : ''}
          </section>`).join('')}
      </div>
      <div class="tut-pie">
        <div class="tut-puntos" aria-hidden="true">${tarjetas.map((_, i) => `<i class="${i === 0 ? 'activo' : ''}"></i>`).join('')}</div>
        <button type="button" class="boton-principal tut-siguiente" data-ref="siguiente">Siguiente</button>
      </div>
    </div>`;
  document.body.appendChild(capa);
  const pista = capa.querySelector('[data-ref="pista"]');
  const sig = capa.querySelector('[data-ref="siguiente"]');
  const puntos = [...capa.querySelectorAll('.tut-puntos i')];
  const secciones = [...capa.querySelectorAll('.tut-tarjeta')];
  let actual = 0;

  const marcar = (i) => {
    if (i === actual) return;
    actual = i;
    puntos.forEach((p, k) => p.classList.toggle('activo', k === i));
    // Al llegar a una tarjeta, su animación empieza de nuevo.
    secciones.forEach((s, k) => s.classList.toggle('activa', k === i));
    sig.textContent = i === tarjetas.length - 1 ? 'Entendido' : 'Siguiente';
  };
  const ir = (i) => pista.scrollTo({ left: i * pista.clientWidth, behavior: 'smooth' });
  pista.addEventListener('scroll', () => marcar(Math.round(pista.scrollLeft / Math.max(1, pista.clientWidth))), { passive: true });

  let cerrada = false;
  const cerrar = (_e, seguir = true) => {
    if (cerrada) return;
    cerrada = true;
    capa.classList.add('saliendo');
    window.removeEventListener('hashchange', cerrar);
    document.removeEventListener('keydown', teclas);
    setTimeout(() => { capa.remove(); alCerrar?.(seguir); }, 200);
  };
  const teclas = (e) => {
    if (e.key === 'Escape') cerrar();
    else if (e.key === 'ArrowRight') ir(Math.min(tarjetas.length - 1, actual + 1));
    else if (e.key === 'ArrowLeft') ir(Math.max(0, actual - 1));
  };
  capa.addEventListener('click', (e) => {
    const ac = e.target.closest('[data-tut-accion]');
    if (ac) { cerrar(null, false); setTimeout(tarjetas[Number(ac.dataset.tutAccion)].boton.hacer, 220); return; }
    if (e.target.closest('[data-tut-cerrar]')) cerrar();
    else if (e.target.closest('[data-ref="siguiente"]')) { if (actual === tarjetas.length - 1) cerrar(); else ir(actual + 1); }
  });
  window.addEventListener('hashchange', cerrar);
  document.addEventListener('keydown', teclas);
  requestAnimationFrame(() => sig.focus({ preventScroll: true }));
}
