// Hoja de Ajustes (icono de ajustes de mi perfil): apariencia (fondo y color, en su
// propia pantalla), plataformas, biblioteca, grupo, instalar y cerrar sesión.
import { icono } from './icons.js';
import { abrirHoja } from './hoja.js';
import { aviso, esc, pintarHtml } from './ui.js';
import { modoInstalacion, instalar } from './instalar.js';
import { usuarioActual } from './sesion.js';
import * as datos from './datos.js';
import { elegido as iconoElegido, imagen as imagenIcono, nombre as nombreIcono } from './icono-app.js';
import { modoTiers, guardarPreferencia } from './preferencias.js';
import * as metricas from './metricas.js';
import { VERSION_CORTA } from './version.js';
import { montarPlataformas } from './ajustes-plataformas.js';
import { montarGrupo } from './ajustes-grupo.js';
import { botonFoto } from './foto-perfil.js';
import { normalizar, FONDOS, ACENTO_DEFECTO } from './apariencia.js';
import { avatar } from './ui.js';

// Logo de TMDB (atribución obligatoria): el oficial, «Primary short», tal cual (img/tmdb-logo.svg).
const LOGO_TMDB = '<img class="logo-tmdb" src="img/tmdb-logo.svg" width="120" height="16" alt="TMDB, The Movie Database">';

/** Fila "Apariencia": el fondo (o la pareja del automático) y el color, y abre su pantalla. */
function bloqueApariencia(u) {
  const ap = normalizar(u?.apariencia);
  const acc = String(u?.acento || ACENTO_DEFECTO).toUpperCase();
  const texto = ap.modo === 'auto' ? `Automático · ${FONDOS[ap.dia].nombre} y ${FONDOS[ap.noche].nombre}` : FONDOS[ap.fondo].nombre;
  const mini = (id) => `<i style="background:${esc(id === 'imagen' && ap.imagen ? `url('${ap.imagen.url}') center / cover` : FONDOS[id].css(acc))}"></i>`;
  return `
    <section class="ajustes-bloque">
      <button type="button" class="enlace-fila ajustes-apariencia-fila" data-accion="apariencia">
        <span class="ap-fila-minis">${ap.modo === 'auto' ? mini(ap.dia) + mini(ap.noche) : mini(ap.fondo)}<b style="background:${acc}"></b></span>
        <span class="enlace-fila-texto">Fondo y color<small>${esc(texto)}</small></span>
        ${icono('adelante', { tam: 18, color: 'var(--texto-2)' })}
      </button>
    </section>`;
}

function bloqueInstalar(modo, abierto) {
  if (modo === 'instalada') return '';
  const pasos = modo === 'ios'
    ? `
      <ol class="pasos-instalar">
        <li>${icono('compartir', { tam: 22, color: 'var(--acento)' })}<span>Toca <strong>Compartir</strong> en la barra de Safari.</span></li>
        <li>${icono('anadir-inicio', { tam: 22, color: 'var(--acento)', trazo: 'var(--superficie)' })}<span>Elige <strong>Añadir a pantalla de inicio</strong>.</span></li>
        <li>${icono('completado', { tam: 22, color: 'var(--acento)', trazo: 'var(--superficie)' })}<span>Pulsa <strong>Añadir</strong>. CVJ aparecerá con su icono.</span></li>
      </ol>`
    : `
      <ol class="pasos-instalar">
        <li>${icono('ajustes', { tam: 22, color: 'var(--acento)' })}<span>Abre el menú del navegador (los tres puntos).</span></li>
        <li>${icono('anadir-inicio', { tam: 22, color: 'var(--acento)', trazo: 'var(--superficie)' })}<span>Elige <strong>Instalar app</strong> o <strong>Añadir a pantalla de inicio</strong>.</span></li>
      </ol>`;
  return `
    <section class="tarjeta-instalar">
      <div class="tarjeta-instalar-cab">
        <span class="tarjeta-instalar-icono">${icono('instalar', { tam: 22, color: 'var(--acento)' })}</span>
        <div class="tarjeta-instalar-texto">
          <strong>Instala CVJ</strong>
          <span>Ábrela desde la pantalla de inicio, como una app más.</span>
        </div>
      </div>
      <button type="button" class="boton-principal" data-accion="instalar">Instalar app</button>
      ${abierto ? pasos : ''}
    </section>`;
}

const normal = (t) => String(t ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

/** Una sección plegada. claves: otras palabras por las que se encuentra. */
const seccion = (id, titulo, ic, claves, dentro) => `
  <details class="ajustes-seccion" data-seccion-aj="${id}" data-claves="${claves}">
    <summary>${icono(ic, { tam: 20, color: 'var(--acento)', trazo: 'transparent' })}<span>${titulo}</span>${icono('desplegable', { tam: 12, color: 'var(--texto-2)' })}</summary>
    <div class="ajustes-seccion-cuerpo">${dentro}</div>
  </details>`;

/** El buscador: se ven (abiertas) las secciones con todas las palabras; sin texto, todas plegadas. */
function filtrarAjustes(cuerpo, texto) {
  const palabras = normal(texto).split(/\s+/).filter(Boolean);
  let hay = false;
  for (const d of cuerpo.querySelectorAll('[data-seccion-aj]')) {
    const todo = normal(`${d.dataset.claves} ${d.textContent}`);
    const si = palabras.every((p) => todo.includes(p));
    d.hidden = !si;
    d.open = si && palabras.length > 0;
    hay ||= si;
    // Dentro, solo los bloques que lo contienen (si no lo lleva el título o las claves).
    const suyos = [...d.querySelector('.ajustes-seccion-cuerpo').children];
    const conTexto = suyos.filter((b) => palabras.every((p) => normal(b.textContent).includes(p)));
    for (const b of suyos) b.hidden = palabras.length > 0 && conTexto.length > 0 && !conTexto.includes(b);
  }
  cuerpo.querySelector('[data-ref="nada"]').hidden = hay;
}

/** Abre la hoja de Ajustes. alSalir: cierra la sesión (lo pasa app.js). */
export function abrirAjustes(alSalir, { psn = false, steam = false, plataformas = false, cp = false } = {}) {
  let pasosAbiertos = false;
  abrirHoja({
    titulo: 'Ajustes',
    html: `
      <div class="ajustes">
        <label class="ajustes-buscar">${icono('buscar', { tam: 18, color: 'var(--texto-2)' })}<input type="search" data-ajustes-buscar placeholder="Buscar en Ajustes" autocomplete="off" aria-label="Buscar en Ajustes"></label>
        <p class="ajustes-nota" data-ref="nada" hidden>Nada con ese nombre.</p>
        ${seccion('cuenta', 'Cuenta', 'perfil', 'foto de perfil avatar instalar app cerrar sesion salir biblioteca probados estimar horas', `
          <div data-ref="foto"></div>
          <div data-ref="biblioteca"></div>
          <div data-ref="instalar"></div>
          <div><button type="button" class="boton-secundario neutro ajustes-salir" data-accion="salir">Cerrar sesión en este dispositivo</button></div>`)}
        ${seccion('apariencia', 'Apariencia', 'imagen', 'fondo color acento tema oscuro claro icono de la app tier list compacta completa', `
          <div data-ref="apariencia"></div>
          <section class="ajustes-bloque">
            <span class="campo-titulo">Icono de la app</span>
            <button type="button" class="enlace-fila" data-accion="icono-app">
              <img class="icono-app-mini" src="${imagenIcono(iconoElegido())}" alt="" width="32" height="32">
              <span class="enlace-fila-texto">${esc(nombreIcono(iconoElegido()))}<small>El de la pestaña y el de instalar</small></span>
              ${icono('adelante', { tam: 18, color: 'var(--texto-2)' })}
            </button>
          </section>
          <div data-ref="vista-tiers"></div>`)}
        ${seccion('plataformas', 'Plataformas', 'jugando', 'playstation psn xbox steam conectar sincronizar cuentas horas trofeos', `
          <div class="ajustes-plataformas" id="ajustes-plataformas" data-ref="plataformas"></div>`)}
        ${seccion('barra', 'Barra de navegación', 'inicio', 'pestanas movil ordenar al abrir la app', `
          <button type="button" class="enlace-fila" data-accion="barra-nav">
            ${icono('inicio', { tam: 20, color: 'var(--acento)', trazo: 'var(--superficie)' })}
            <span class="enlace-fila-texto">Pestañas del móvil<small>Elige y ordena las de la barra de abajo</small></span>
            ${icono('adelante', { tam: 18, color: 'var(--texto-2)' })}
          </button>`)}
        ${seccion('avisos', 'Notificaciones', 'aviso', 'avisos mientras no estabas resumen', '<div data-ref="avisos"></div>')}
        ${seccion('cp', 'CP', 'cp', 'peliculas series criticas cine activar', '<div data-ref="cp"></div>')}
        ${seccion('eventos', 'Eventos', 'trofeo', 'eventos pasados galas porra anuncio game awards banner nuevo evento', '<div class="ajustes-eventos" data-ref="eventos"></div>')}
        ${datos.usuario(usuarioActual()?.id)?.es_admin ? seccion('admin', 'Admin', 'sello', 'gestionar grupo personas codigo expulsar apelaciones columnas whatsapp solicitudes anadir', '<div data-ref="grupo"></div>') : '<div data-ref="grupo" hidden></div>'}
        ${seccion('acerca', 'Acerca de', 'logo', 'creditos tmdb igdb version', `
          <section class="ajustes-bloque ajustes-creditos" id="ajustes-creditos">
            <div class="creditos-tmdb">
              ${LOGO_TMDB}
              <p>This product uses the TMDB API but is not endorsed or certified by TMDB.</p>
            </div>
            <p class="ajustes-nota">Las películas y series de CP (pósters, fondos, fichas) vienen de <a href="https://www.themoviedb.org/" target="_blank" rel="noopener">The Movie Database (TMDB)</a>. Los juegos, de <a href="https://www.igdb.com/" target="_blank" rel="noopener">IGDB</a>.</p>
          </section>
          <p class="ajustes-version">CVJ · versión ${esc(VERSION_CORTA)}</p>`)}
      </div>`,
    alMontar(cuerpo, cerrar) {
      cuerpo.querySelector('[data-ajustes-buscar]').addEventListener('input', (e) => filtrarAjustes(cuerpo, e.target.value));
      const abrirla = cp ? 'cp' : psn || steam || plataformas ? 'plataformas' : null;
      if (abrirla) cuerpo.querySelector(`[data-seccion-aj="${abrirla}"]`).open = true;
      const pintarInstalar = () => {
        cuerpo.querySelector('[data-ref="instalar"]').innerHTML = bloqueInstalar(modoInstalacion(), pasosAbiertos);
      };
      pintarInstalar();
      // Foto de perfil (solo con la migración 005: la columna foto_url existe).
      const pintarFoto = () => {
        const u = datos.usuario(usuarioActual()?.id);
        cuerpo.querySelector('[data-ref="foto"]').innerHTML = u && 'foto_url' in u ? `
          <section class="ajustes-bloque">
            <span class="campo-titulo">Foto de perfil</span>
            <div class="foto-fila">${avatar(u, 56)}${botonFoto(u)}</div>
          </section>` : '';
      };
      pintarFoto();
      // Biblioteca: umbral de "Probados" (migración 009).
      const pintarUmbral = () => {
        const u = datos.usuario(usuarioActual()?.id);
        const cont = cuerpo.querySelector('[data-ref="biblioteca"]');
        if (!u || !('umbral_probados' in u)) { cont.innerHTML = ''; return; }
        const v = Number(u.umbral_probados ?? 1);
        cont.innerHTML = `
          <section class="ajustes-bloque">
            <span class="campo-titulo">Biblioteca</span>
            <label class="ajustes-fila-select">
              <span>Pasar a «Probados» los juegos con menos de</span>
              <select data-umbral>
                ${[[1, '1 h'], [2, '2 h'], [5, '5 h'], [0, 'Nunca']].map(([n, t]) => `<option value="${n}"${n === v ? ' selected' : ''}>${t}</option>`).join('')}
              </select>
            </label>
            <p class="ajustes-nota">Sin horas conocidas, cuenta tener menos de un 5 % de logros. Valorar un juego o jugarlo en los últimos 30 días lo deja siempre en «Mis juegos».</p>
            ${'estimar_horas' in u ? `
              <label class="interruptor">
                <input type="checkbox" data-estimar${u.estimar_horas ? ' checked' : ''}>
                <span class="interruptor-texto"><strong>Estimar horas de juegos completados sin registro</strong><small>Usa el tiempo para terminar de IGDB (Completo con platino o 100 % de logros; si no, Historia). Se ve con «≈». Si llegan horas reales, se quita sola; al apagarlo se quitan todas las automáticas.</small></span>
              </label>` : ''}
          </section>`;
      };
      pintarUmbral();
      cuerpo.addEventListener('change', (e) => {
        const est = e.target.closest('[data-estimar]');
        if (est) {
          const yoId = usuarioActual()?.id;
          if (!yoId) return;
          datos.actualizarUsuario(yoId, { estimar_horas: est.checked }, aviso, 'No se ha podido guardar. Se ha deshecho el cambio.');
          const { poner, quitar } = metricas.planEstimaciones(yoId);
          aviso(est.checked ? `${poner.length} ${poner.length === 1 ? 'juego' : 'juegos'} con horas estimadas` : `${quitar.length} ${quitar.length === 1 ? 'estimación quitada' : 'estimaciones quitadas'}`);
          return;
        }
        const sel = e.target.closest('[data-umbral]');
        if (!sel) return;
        const yoId = usuarioActual()?.id;
        if (yoId) datos.actualizarUsuario(yoId, { umbral_probados: Number(sel.value) }, aviso, 'No se ha podido guardar. Se ha deshecho el cambio.');
      });
      const pintarApariencia = () => { cuerpo.querySelector('[data-ref="apariencia"]').innerHTML = bloqueApariencia(datos.usuario(usuarioActual()?.id)); };
      pintarApariencia();
      // Tier list: Compacta o Completa (se guarda en la cuenta: js/preferencias.js).
      const pintarTiers = () => {
        const m = modoTiers();
        cuerpo.querySelector('[data-ref="vista-tiers"]').innerHTML = `
          <section class="ajustes-bloque">
            <span class="campo-titulo">Tier list</span>
            <div class="segmentado" role="tablist" aria-label="Vista de las tier lists">
              ${[['compacta', 'Compacta'], ['completa', 'Completa']].map(([v, t]) => `<button type="button" role="tab" data-ajuste-tiers="${v}" class="${m === v ? 'activo' : ''}" aria-selected="${m === v}">${t}</button>`).join('')}
            </div>
            <p class="ajustes-nota">Compacta: cada rango en una fila que se desliza (toca la letra para verlo entero). Completa: todo a la vista.</p>
          </section>`;
      };
      pintarTiers();
      cuerpo.addEventListener('click', (e) => {
        const b = e.target.closest('[data-ajuste-tiers]');
        if (!b) return;
        guardarPreferencia('tiers', b.dataset.ajusteTiers);
        pintarTiers();
        datos.repintar();
      });
      // Notificaciones: qué sale en el resumen al entrar ("Mientras no estabas").
      const pintarAvisos = () => import('./avisos.js').then((m) => { const c = cuerpo.querySelector('[data-ref="avisos"]'); if (c) pintarHtml(c, m.bloqueAjustes(datos.usuario(usuarioActual()?.id))); });
      pintarAvisos();
      cuerpo.addEventListener('change', (e) => { if (e.target.closest('[data-aviso-grupo]')) import('./avisos.js').then((m) => m.cambioAjustes(e)); });
      // CP · Críticas de Películas: voluntario. Sin activarlo, nada de CP en ningún sitio.
      const pintarCp = () => {
        const u = datos.usuario(usuarioActual()?.id);
        const cont = cuerpo.querySelector('[data-ref="cp"]');
        if (!u || !('cp_activo' in u)) { cont.innerHTML = ''; return; }
        pintarHtml(cont, `
          <section class="ajustes-bloque ajustes-cp" id="ajustes-cp">
            <label class="interruptor">
              <input type="checkbox" data-cp-activo${u.cp_activo ? ' checked' : ''}>
              <span class="interruptor-texto"><strong>Activar CP</strong></span>
            </label>
            <details class="ajustes-que-es">
              <summary>¿Qué es esto?</summary>
              <p>CP son las Críticas de Películas: un rincón aparte para valorar películas y series con el grupo, con su cartelera, sus listas y su tier list. No se mezcla con nada de CVJ, y quien no lo activa no lo ve en ningún sitio.</p>
            </details>
            ${u.cp_activo ? '<button type="button" class="enlace-fila" data-accion="entrar-cp">' + icono('cp', { tam: 20, color: 'var(--acento)' }) + '<span class="enlace-fila-texto">Entrar en CP<small>También desde tu perfil</small></span>' + icono('adelante', { tam: 18, color: 'var(--texto-2)' }) + '</button><button type="button" class="enlace-fila" data-accion="ajustes-cp">' + icono('ajustes', { tam: 20, color: 'var(--acento)' }) + '<span class="enlace-fila-texto">Ajustes de CP<small>Su sala, su barra y su cartelera</small></span>' + icono('adelante', { tam: 18, color: 'var(--texto-2)' }) + '</button>' : ''}
          </section>`);
      };
      pintarCp();
      cuerpo.addEventListener('change', (e) => {
        const c = e.target.closest('[data-cp-activo]');
        if (!c) return;
        const yo = usuarioActual();
        if (!yo) return;
        datos.actualizarUsuario(yo.id, { cp_activo: c.checked }, aviso, 'No se ha podido guardar. Se ha deshecho el cambio.').then((ok) => { if (ok) aviso(c.checked ? 'CP activado' : 'CP desactivado'); });
        window.dispatchEvent(new Event('cvj:barra'));
      });
      const pintarEventos = () => import('./ajustes-eventos.js').then((m) => { const c = cuerpo.querySelector('[data-ref="eventos"]'); if (c) pintarHtml(c, m.bloqueEventos()); });
      pintarEventos();
      const quitarFoto = datos.suscribir(() => { pintarEventos(); pintarFoto(); pintarUmbral(); pintarApariencia(); pintarAvisos(); pintarCp(); });
      // PlayStation (se quita la suscripción al cerrar la hoja).
      // PSN se abre desplegada desde el aviso de "Reconectar"; Steam, al volver de su inicio de sesión.
      const quitarPlataformas = montarPlataformas(cuerpo.querySelector('[data-ref="plataformas"]'), { abrir: psn ? 'psn' : steam ? 'steam' : null });
      const quitarGrupo = montarGrupo(cuerpo.querySelector('[data-ref="grupo"]'));
      // Abierta desde el aviso de "Reconectar": directamente al bloque de PlayStation.
      if (psn || steam || plataformas || cp) {
        setTimeout(() => {
          const bloque = cuerpo.querySelector(cp ? '#ajustes-cp' : steam ? '#ajustes-steam' : plataformas ? '#ajustes-plataformas' : '#ajustes-psn');
          const scroll = bloque?.closest('.hoja-cuerpo');
          if (bloque && scroll) scroll.scrollTop += bloque.getBoundingClientRect().top - scroll.getBoundingClientRect().top - 8;
        }, 450);
      }
      const vigilar = new MutationObserver(() => { if (!cuerpo.isConnected) { quitarPlataformas(); quitarGrupo(); quitarFoto(); vigilar.disconnect(); } });
      vigilar.observe(document.body, { childList: true });

      cuerpo.addEventListener('click', async (e) => {
        const b = e.target.closest('[data-accion]');
        if (!b) return;
        if (b.dataset.accion === 'apariencia') {
          cerrar(true);
          import('./ajustes-apariencia.js').then((m) => m.abrirApariencia());
        } else if (b.dataset.accion === 'icono-app') {
          cerrar(true);
          setTimeout(() => import('./ajustes-icono.js').then((m) => m.abrirIconoApp()), 220);
        } else if (b.dataset.accion === 'barra-nav') {
          cerrar(true);
          setTimeout(() => import('./ajustes-barra.js').then((m) => m.abrirBarra()), 220);
        } else if (b.dataset.accion === 'ajustes-cp') {
          cerrar(true);
          setTimeout(() => import('./cp/ajustes.js').then((m) => m.abrirAjustesCp()), 220);
        } else if (b.dataset.accion === 'entrar-cp') {
          cerrar(true);
          location.hash = '#cp';
        } else if (b.dataset.accion === 'salir') {
          cerrar(true);
          alSalir();
        } else if (b.dataset.accion === 'instalar') {
          if (modoInstalacion() === 'nativo') {
            if (await instalar()) aviso('Instalando CVJ…');
          } else {
            pasosAbiertos = !pasosAbiertos;
          }
          pintarInstalar();
        }
      });
    },
  });
}
