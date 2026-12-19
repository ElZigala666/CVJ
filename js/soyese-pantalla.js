// Pantalla "Soy ese" (#soyese y #cp/soyese): todos los pactos, las disputas y las propuestas;
//   /grupo/{id}  los personajes de una saga, serie, película o juego;
//   /solicitudes las peticiones de personajes y fotos (admin);
//   /pacto/{id}  "¿Pacto?": aceptar o rechazar una propuesta.
import { icono } from './icons.js';
import { esc, avatar, aviso, pintarHtml, conservarScroll, tiempoRelativo } from './ui.js';
import { abrirHoja } from './hoja.js';
import { volver } from './navegacion.js';
import { usuarioActual } from './sesion.js';
import * as datos from './datos.js';
import * as se from './soyese.js';
import * as ed from './soyese-editar.js';
import { crearMarcador } from './soyese-marcar.js';
import { tutorialPrimeraVez, enlaceTutorial } from './tutorial.js';
import * as sinc from './sincronizar.js';

const normal = (t) => String(t ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const lacre = (tam) => icono('lacre', { tam, color: 'var(--se-lacre)', trazo: 'var(--se-papel)' });

// En la página de CVJ: qué se ve (se recuerda mientras la app está abierta).
let filtro = 'todo';
const FILTROS = [['todo', 'Todo'], ['cvj', 'Videojuegos'], ['cp', 'Cine y series']];

/** ambito: el portal desde el que se abre. Desde CVJ se gestionan los dos. */
export function montar(el, { ambito: portal, params = [], nav = '' }) {
  const yo = usuarioActual();
  const [sub, id, abrirAl] = params;
  let porAbrir = sub === 'grupo' ? abrirAl ?? null : null; // /grupo/{id}/{personaje}: abre su hoja al llegar
  const ambito = sub === 'grupo' ? se.ambitoDe(id) : portal;
  const s = { texto: '', error: null, pidiendo: false, ocupado: false, varios: null }; // varios: Set de los elegidos (pedir varios a la vez)
  let vivo = true;
  let marcador = null; // pacto de una saga que aún no he jugado o visto

  // Videojuegos: lo que se escribe se busca también fuera (IGDB, Fandom, Wikidata).
  const fuera = ambito === 'cvj' && sub === 'grupo' ? ed.buscadorEnVivo(id, () => pintar()) : null;

  const cargar = () => {
    s.error = null;
    se.cargarAptos(id).catch(() => {}); // si falla, el servidor lo comprueba igual
    s.pidiendo = true;
    se.cargarPersonajes(id).catch((e) => { s.error = e.message || 'No se han podido cargar.'; }).finally(() => { s.pidiendo = false; pintar(); });
  };
  const barra = (t, antes) => `
    <header class="se-cab">
      <button type="button" class="se-atras" data-se-atras aria-label="Volver">${icono('atras', { tam: 20, color: 'currentColor' })}</button>
      <div><small>${antes}</small><h1>${esc(t)}</h1>${sub ? '' : enlaceTutorial('soyese')}</div>
      ${sub ? '' : `<button type="button" class="se-atras se-mas" data-se-mas aria-label="Elegir una saga">${icono('mas', { tam: 20, color: 'currentColor' })}</button>`}
      ${sub && portal === 'cp' ? `<button type="button" class="se-atras se-cvj" data-cp-salir aria-label="Volver a CVJ">${icono('logo', { tam: 20, color: 'var(--acento-base)', trazo: 'transparent' })}</button>` : ''}
    </header>${sub ? '' : nav}`;
  const sinDatos = (nada) => (se.estadoCarga() === 'cargando' ? 'Cargando…' : se.estadoCarga() === 'fallo' ? 'No se ha podido cargar. <button type="button" class="enlace-discreto" data-se-otra>Reintentar</button>' : nada);

  const hacer = async (fn, hecho) => {
    if (s.ocupado) return false;
    s.ocupado = true;
    pintar();
    try { const r = await fn(); aviso(typeof hecho === 'function' ? hecho(r) : hecho); return true; } catch (e) { aviso(e.message); return false; } finally { s.ocupado = false; pintar(); }
  };

  function htmlPacto() {
    const p = se.propuesta(id);
    if (!p?.personaje) return `${barra('¿Pacto?', 'Soy ese')}<p class="se-nota">${sinDatos('Esta propuesta ya no existe.')}</p>`;
    const de = datos.usuario(p.de);
    const para = datos.usuario(p.para);
    const otra = p.otro ?? se.mia(p.de, p.grupo)?.personaje;
    const ocupado = se.dePersonaje(p.personaje_id).filter((a) => a.usuario_id !== yo.id);
    const mia = p.para === yo.id && p.estado === 'pendiente';
    const fin = { aceptada: 'Pacto sellado', rechazada: 'Pacto rechazado', retirada: 'Propuesta retirada', pendiente: 'Esperando respuesta' }[p.estado];
    const sinCp = p.estado === 'pendiente' && se.sinCp(p.para, p.ambito);
    const off = s.ocupado ? ' disabled' : '';
    const falta = mia && se.aptosDe(p.grupo) && !se.aptosDe(p.grupo).has(yo.id);
    if (falta) marcador ??= crearMarcador(p.grupo, () => pintar());
    const sinFoto = !se.hayFoto(p.personaje);
    const juegos = (s.ficha?.juegos ?? p.personaje.juegos ?? []).map((x) => x.nombre);
    const quien = s.ficha?.descripcion ?? p.personaje.descripcion;
    return `
      <div class="se-pacto">
        <button type="button" class="se-atras" data-se-atras aria-label="Volver">${icono('atras', { tam: 20, color: 'currentColor' })}</button>
        <span class="se-pacto-saga">${esc(se.nombreGrupo(p.grupo))}</span>
        <div class="se-pacto-caras">
          <span>${otra ? se.foto(otra, 96) : avatar(de, 96)}<small>${esc(de?.nombre ?? '')}</small></span>
          <span class="se-manos">${p.estado === 'aceptada' ? lacre(64) : icono('pacto', { tam: 64, color: 'currentColor' })}</span>
          <span>${se.foto(p.personaje, 96)}<small>${esc(para?.nombre ?? '')}</small></span>
        </div>
        <h1>${mia ? '¿Pacto?' : fin}</h1>
        <p class="se-pacto-frase"><strong>${esc(de?.nombre ?? '')}</strong> ${mia ? 'te propone ser' : `propone a <strong>${esc(para?.nombre ?? '')}</strong> ser`} <b>${esc(p.personaje.nombre)}</b></p>
        ${sinFoto ? `
          <div class="se-pacto-quien">
            ${quien ? `<p>${esc(quien)}</p>` : p.personaje.actor ? `<p>Interpretado por ${esc(p.personaje.actor)}</p>` : ''}
            ${juegos.length ? `<small>Sale en ${esc(juegos.slice(0, 5).join(', '))}${juegos.length > 5 ? ` y ${juegos.length - 5} más` : ''}</small>` : ''}
            <button type="button" class="enlace-discreto" data-se-poner>Poner foto</button>
          </div>` : ''}
        ${otra ? `<p class="se-nota">${p.de === yo.id ? 'Tú eres' : `${esc(de?.nombre ?? '')} es`} ${esc(otra.nombre)}.</p>` : ''}
        ${sinCp && !mia ? `<p class="se-nota">Pendiente: ${esc(para?.nombre ?? '')} aún no ha activado CP.</p>` : ''}
        ${mia && ocupado.length ? `<p class="se-nota">${esc(ocupado.map((a) => datos.usuario(a.usuario_id)?.nombre).join(' y '))} ya lo quiere. Si aceptas, quedará en disputa.</p>` : ''}
        ${mia ? `
          <div class="se-pacto-botones">
            ${falta ? marcador?.html() ?? '' : `<button type="button" class="boton-principal" data-se-acepta="cambiar"${off}>Aceptar el pacto</button>`}
            <button type="button" class="boton-secundario neutro" data-se-acepta="no"${off}>Rechazar</button>
          </div>` : `
          <div class="se-pacto-botones">
            ${p.estado === 'pendiente' && p.de === yo.id ? `<button type="button" class="boton-secundario neutro" data-se-retirar${off}>Retirar la propuesta</button>` : ''}
            <a class="enlace-discreto" href="${se.rutaGrupo(p.grupo, portal)}">Ver los personajes</a>
          </div>`}
      </div>`;
  }

  function carta(p) {
    const as = se.dePersonaje(p.id);
    const quien = as.length > 1 ? '<small class="se-disputa">En disputa</small>'
      : as.length ? `<small>${as[0].usuario_id === yo.id ? 'Eres tú' : `Es ${esc(datos.usuario(as[0].usuario_id)?.nombre ?? '')}`}</small>`
      : `<small class="libre">${esc(p.actor ?? 'Libre')}</small>`;
    return `
      <button type="button" class="se-carta${as.length > 1 ? ' disputa' : as.length ? ' cogida' : ''}" data-se-personaje="${esc(p.id)}" data-k="p-${esc(p.id)}">
        ${se.foto(p, 100)}
        <strong>${esc(p.nombre)}</strong>${quien}
        ${as.length ? `<span class="se-carta-caras">${as.map((a) => avatar(datos.usuario(a.usuario_id), 24)).join('')}</span>` : ''}
      </button>`;
  }

  function htmlGrupo() {
    const lista = se.personajes(id) ?? [];
    const q = normal(s.texto).trim();
    const otros = new Set(fuera?.ya() ?? []);
    const ver = lista.filter((p) => !q || otros.has(p.id) || ed.encaja(q, p)); // ya por importancia
    const as = [...se.deGrupo(id)].sort((a, b) => se.porImportancia(a.personaje, b.personaje) || (b.usuario_id === yo.id) - (a.usuario_id === yo.id));
    const disputas = [...new Set(as.filter((a) => se.enDisputa(a.personaje_id)).map((a) => a.personaje_id))];
    const gente = new Set(as.map((a) => a.usuario_id)).size;
    const libres = ver.filter((p) => !se.dePersonaje(p.id).length);
    const cogidos = q ? ver.filter((p) => se.dePersonaje(p.id).length) : [];
    const vacia = s.error ? `${esc(s.error)} <button type="button" class="enlace-discreto" data-se-otra>Reintentar</button>`
      : s.pidiendo ? 'Buscando los personajes…' : q && fuera?.cargando() ? '' : q ? (fuera ? (fuera.hay() ? 'Aún no está en la lista, pero lo he encontrado:' : 'Nadie con ese nombre en la lista.') : 'Nadie con ese nombre.') : 'No se han encontrado personajes.';
    // Ser más de uno: se eligen varios y van en una sola solicitud (o sin ella, con permiso).
    const solo = se.sinPedir(yo.id, id);
    const puedoVarios = !!se.mia(yo.id, id) && (!se.aptosDe(id) || se.aptosDe(id).has(yo.id)) && lista.some((p) => !se.dePersonaje(p.id).length && !se.pedido(yo.id, p.id));
    if (s.varios) {
      if (!puedoVarios) s.varios = null;
      else for (const x of [...s.varios]) if (se.dePersonaje(x).length || se.pedido(yo.id, x)) s.varios.delete(x);
    }
    const n = s.varios?.size ?? 0;
    const elegible = (p) => {
      const ya = se.pedido(yo.id, p.id);
      const si = s.varios.has(p.id);
      return `
      <div class="se-libre${si ? ' elegido' : ''}" data-k="p-${esc(p.id)}">
        <button type="button" data-se-elige="${esc(p.id)}" aria-pressed="${si}" aria-label="${esc(p.nombre)}"${ya ? ' disabled' : ''}>${se.foto(p, 113, 'alta')}<strong>${esc(p.nombre)}</strong>${p.actor ? `<small>${esc(p.actor)}</small>` : ''}</button>
        <button type="button" class="se-boton${si ? ' acento' : ''}" data-se-elige="${esc(p.id)}" aria-pressed="${si}"${ya ? ' disabled' : ''}>${ya ? 'Pedido' : si ? 'Elegido' : 'Elegir'}</button>
      </div>`;
    };
    const libre = (p) => s.varios ? elegible(p) : `
      <div class="se-libre" data-k="p-${esc(p.id)}">
        <button type="button" data-se-personaje="${esc(p.id)}" aria-label="${esc(p.nombre)}">${se.foto(p, 113, 'alta')}<strong>${esc(p.nombre)}</strong>${p.actor ? `<small>${esc(p.actor)}</small>` : ''}</button>
        <button type="button" class="se-boton" data-se-personaje="${esc(p.id)}">${se.pedido(yo.id, p.id) ? 'Pedido' : 'Pedir'}</button>
      </div>`;
    return `
      <header class="se-hero">
        ${se.fondoHtml(id, 1280)}
        <div class="se-hero-barra"><button type="button" class="se-atras" data-se-atras aria-label="Volver">${icono('atras', { tam: 20, color: 'currentColor' })}</button>${portal === 'cp' ? `<button type="button" class="se-atras" data-cp-salir aria-label="Volver a CVJ">${icono('logo', { tam: 20, color: 'var(--acento-base)', trazo: 'transparent' })}</button>` : ''}</div>
        <div class="se-hero-texto"><small>Soy ese · ${esc(se.obrasTexto(id))}</small><h1>${esc(se.nombreGrupo(id))}</h1><p>${[gente ? `${gente} del grupo ${gente === 1 ? 'tiene' : 'tienen'} papel` : 'Nadie tiene papel todavía', disputas.length ? `${disputas.length} ${disputas.length === 1 ? 'personaje' : 'personajes'} en disputa` : ''].filter(Boolean).join(' · ')}</p></div>
      </header>
      ${as.length ? `<div class="se-asignados">${as.map((a) => `
        <button type="button" class="se-asignado${a.usuario_id === yo.id ? ' mio' : ''}" data-se-personaje="${esc(a.personaje_id)}" data-k="a-${esc(a.id)}">
          <span>${se.foto(a.personaje, 113, 'alta')}${avatar(datos.usuario(a.usuario_id), 30)}</span>
          <span>${se.es(a.usuario_id, yo.id)}<br><strong>${esc(a.personaje.nombre)}</strong>${se.enDisputa(a.personaje_id) ? '<em>En disputa</em>' : ''}</span>
        </button>`).join('')}</div>` : ''}
      ${disputas.length ? `<section class="se-seccion" data-k="disputas">${titulo('En disputa')}${disputas.map((x) => se.htmlDisputa(x, { compacta: false })).join('')}</section>` : ''}
      <section class="se-seccion" data-k="libres">
        ${titulo('Sin asignar')}
        ${puedoVarios && !s.varios ? `<button type="button" class="boton-secundario neutro boton-pequeno se-varios" data-se-varios>${solo ? 'Elegir varios' : 'Pedir varios a la vez'}</button>` : ''}
        ${lista.length > 8 || fuera ? `<input type="search" class="psn-input se-buscar" data-se-texto placeholder="${fuera ? 'Buscar en la saga y en las wikis' : 'Buscar personaje'}" autocomplete="off" value="${esc(s.texto)}">` : ''}
        ${cogidos.length ? `<div class="se-rejilla">${cogidos.map(carta).join('')}</div>` : ''}
        ${libres.length ? `<div class="se-libres">${libres.map(libre).join('')}</div>` : vacia && !cogidos.length ? `<p class="se-nota">${lista.length && !q ? 'Todos tienen dueño.' : vacia}</p>` : ''}
        ${q && fuera ? fuera.html() : ''}
        ${s.varios ? `
          <div class="se-varios-barra">
            <p>${n ? `${n} ${n === 1 ? 'elegido' : 'elegidos'}` : 'Toca los que quieras ser'}<small>${solo ? 'Serán tuyos al momento' : 'Va en una sola solicitud al admin'}</small></p>
            <div class="fila-botones"><button type="button" class="boton-secundario neutro boton-pequeno" data-se-varios-no>Cancelar</button><button type="button" class="boton-principal boton-pequeno" data-se-varios-si${!n || s.ocupado ? ' disabled' : ''}>${solo ? 'Ser también' : 'Pedir'}${n ? ` (${n})` : ''}</button></div>
          </div>` : s.pidiendo && !lista.length || !se.grupo(id) ? '' : ed.botonFalta(id)}
      </section>
      ${ed.soyAdmin() && se.permisos(id).length ? `<section class="se-seccion" data-k="permisos">${titulo('Permisos abiertos')}${ed.htmlPermisos(id)}</section>` : ''}`;
  }

  function filaPropuesta(p) {
    const mia = p.para === yo.id;
    return `
      <div class="se-prop" data-k="pr-${esc(p.id)}">
        <a href="${se.base(portal)}/pacto/${esc(p.id)}"><span class="se-con-marca">${se.foto(p.personaje, 44, 'alta')}${se.marcaCp(p.ambito, portal)}</span>
        <span><span><strong>${esc(p.de === yo.id ? 'Tú' : datos.usuario(p.de)?.nombre ?? '')}</strong> ${p.de === yo.id ? 'propones' : 'propone'} que ${mia ? 'tú seas' : `${esc(datos.usuario(p.para)?.nombre ?? '')} sea`} <strong>${esc(p.personaje.nombre)}</strong></span><small>${esc(se.nombreGrupo(p.grupo))} · ${se.sinCp(p.para, p.ambito) ? 'aún no ha activado CP' : esc(tiempoRelativo(p.creado_en).toLowerCase())}</small></span></a>
        ${mia ? `<button type="button" class="se-boton acento" data-se-prop="si" data-id="${esc(p.id)}"${s.ocupado ? ' disabled' : ''}>Aceptar</button><button type="button" class="se-boton cuadrado" data-se-prop="no" data-id="${esc(p.id)}" aria-label="Rechazar"${s.ocupado ? ' disabled' : ''}>${icono('cerrar', { tam: 14, color: 'currentColor' })}</button>`
    : p.de === yo.id ? `<button type="button" class="se-boton" data-se-prop="retirar" data-id="${esc(p.id)}"${s.ocupado ? ' disabled' : ''}>Retirar</button>` : ''}
      </div>`;
  }

  const titulo = (t) => `<h2 class="se-titulo"><i></i>${t}<span></span></h2>`;
  function htmlTodo() {
    const todos = se.ambitosDe(portal);
    const ams = portal === 'cvj' && todos.includes(filtro) ? [filtro] : todos;
    const as = ams.flatMap((a) => se.asignaciones(a));
    const pend = ams.flatMap((a) => se.propuestas(a)).filter((p) => p.estado === 'pendiente').sort((a, b) => (b.para === yo.id) - (a.para === yo.id) || (b.de === yo.id) - (a.de === yo.id));
    const paraMi = pend.filter((p) => p.para === yo.id).length;
    const mias = pend.filter((p) => p.de === yo.id).length;
    const grupos = new Map();
    for (const a of as) grupos.set(a.grupo, [...(grupos.get(a.grupo) ?? []), a]);
    const disputas = [...new Set(as.filter((a) => se.enDisputa(a.personaje_id)).map((a) => a.personaje_id))]
      .sort((a, b) => se.dePersonaje(b).some((x) => x.usuario_id === yo.id) - se.dePersonaje(a).some((x) => x.usuario_id === yo.id));
    const peticiones = ed.soyAdmin() ? ams.flatMap((a) => se.solicitudes(a)).length : 0;
    const personas = (l) => new Set(l.map((a) => a.usuario_id)).size;
    const lista = [...grupos.entries()].sort((a, b) => personas(b[1]) - personas(a[1]) || b[1].length - a[1].length || se.nombreGrupo(a[0]).localeCompare(se.nombreGrupo(b[0]), 'es'));
    const repartos = lista.filter(([, l]) => personas(l) > 1);
    const solos = lista.filter(([, l]) => personas(l) === 1);
    const soloYo = solos.filter(([, l]) => l[0].usuario_id === yo.id).flatMap(([, l]) => l);
    const soloOtros = solos.filter(([, l]) => l[0].usuario_id !== yo.id).flatMap(([, l]) => l);
    const ficha = (a) => `<a class="se-solo" href="${se.rutaGrupo(a.grupo, portal)}" data-k="s-${esc(a.id)}"><span class="se-con-marca">${se.foto(a.personaje, 36, 'alta')}${se.marcaCp(a.ambito, portal)}</span><span><strong>${esc(a.personaje.nombre)}</strong><small>${a.usuario_id === yo.id ? '' : `${esc(datos.usuario(a.usuario_id)?.nombre ?? '')} · `}${esc(se.nombreGrupo(a.grupo))}</small></span></a>`;
    return `
      ${barra('Soy ese', 'Pacto de caballeros')}
      ${todos.length > 1 ? `<div class="segmentado" role="tablist" aria-label="Qué ver">${FILTROS.map(([v, t]) => `<button type="button" role="tab" class="${filtro === v ? 'activo' : ''}" aria-selected="${filtro === v}" data-se-filtro="${v}">${t}</button>`).join('')}</div>` : ''}
      ${se.misPersonajes(yo.id, portal).length > 1 ? `<button type="button" class="enlace-discreto se-ordenar-enlace" data-se-ordenar data-portal="${portal}">Ordenar mis personajes</button>` : ''}
      ${peticiones ? `<a class="se-pendiente" href="${se.base(portal)}/solicitudes">${icono('imagen', { tam: 20, color: 'currentColor' })}<span>${peticiones === 1 ? '1 solicitud de personajes' : `${peticiones} solicitudes de personajes`}</span></a>` : ''}
      ${pend.length ? `
        <section class="se-props${s.abiertas ? ' abiertas' : ''}" data-k="props">
          <button type="button" data-se-props aria-expanded="${!!s.abiertas}"><b>${pend.length}</b><span>Propuestas pendientes<small>${[paraMi ? `${paraMi} para ti` : '', mias ? `${mias} ${mias === 1 ? 'tuya' : 'tuyas'}` : ''].filter(Boolean).join(', ')}</small></span>${icono('desplegable', { tam: 12, color: 'currentColor' })}</button>
          ${s.abiertas ? pend.map(filaPropuesta).join('') : ''}
        </section>` : ''}
      ${disputas.length ? `<section class="se-seccion" data-k="disputas">${titulo('En disputa')}${disputas.map((x) => se.htmlDisputa(x)).join('')}</section>` : ''}
      ${repartos.length ? `<section class="se-seccion" data-k="repartos">${titulo('Repartos del grupo')}${repartos.map(([g, l]) => `
        <a class="se-reparto" href="${se.rutaGrupo(g, portal)}" data-k="r-${esc(g)}">
          ${se.fondoHtml(g, 780)}
          <span class="se-reparto-cab"><strong>${esc(se.nombreGrupo(g))}${se.ambitoDe(g) === 'cp' && portal === 'cvj' ? '<i class="se-cp en-linea">CP</i>' : ''}</strong><small>${personas(l)} del grupo</small></span>
          <span class="se-reparto-caras">${[...l].sort((x, y) => se.porImportancia(x.personaje, y.personaje)).map((a) => se.cara(a)).join('')}</span>
        </a>`).join('')}</section>` : ''}
      ${soloYo.length ? `<section class="se-seccion" data-k="solo">${titulo('Solo tú')}<div class="se-solos">${soloYo.map(ficha).join('')}</div></section>` : ''}
      ${soloOtros.length ? `<section class="se-seccion" data-k="otros">${titulo('Solo uno')}<div class="se-solos">${soloOtros.map(ficha).join('')}</div></section>` : ''}
      ${!as.length && !pend.length ? `
        <div class="se-vacio">${icono('pacto', { tam: 64, color: 'currentColor' })}
          <p>${sinDatos(`Nadie ha sellado un pacto todavía. Pulsa «+» o entra en la ficha de ${ams.length > 1 ? 'un juego, una película o una serie' : ams[0] === 'cp' ? 'una película o serie' : 'un juego o una saga'} y elige quién eres.`)}</p></div>` : ''}`;
  }

  function htmlSolicitudes() {
    const h = ed.soyAdmin() ? ed.htmlSolicitudes(portal === 'cp' ? 'cp' : null) : '';
    return `${barra('Solicitudes', 'Soy ese')}${h || `<p class="se-nota">${ed.soyAdmin() ? sinDatos('No hay ninguna pendiente.') : 'Solo las ve el admin.'}</p>`}`;
  }

  /** Un personaje o pacto de CP, sin tener CP activado. */
  const sinAcceso = () => !se.conCp() && (sub === 'grupo' ? ambito === 'cp' : sub === 'pacto' && se.propuesta(id)?.ambito === 'cp');

  function pintar() {
    if (!vivo) return;
    if (porAbrir && se.personaje(porAbrir)) { const x = se.personaje(porAbrir); porAbrir = null; setTimeout(() => { if (vivo) hojaPersonaje(x); }, 60); }
    if (sub === 'pacto' && !s.aptos && se.propuesta(id)) { s.aptos = true; se.cargarAptos(se.propuesta(id).grupo).catch(() => {}); } // si falla, lo comprueba el servidor
    // Sin foto: quién es y en qué juegos sale (una vez).
    const per = sub === 'pacto' ? se.propuesta(id)?.personaje : null;
    if (per && se.ambitoDe(per.grupo) === 'cvj' && !s.fichaPedida && !se.hayFoto(per)) {
      s.fichaPedida = true;
      se.ficha(per.id).then((d) => { s.ficha = d; pintar(); }).catch(() => {});
    }
    if (!el.hidden) document.title = `${portal === 'cp' ? 'CP' : 'CVJ'} · Soy ese`;
    conservarScroll(el, () => pintarHtml(el, `<div class="se-pantalla${sub === 'pacto' ? ' es-pacto' : sub === 'grupo' ? ' es-grupo' : ''}">${sinAcceso() ? `${barra('Soy ese', 'Cine y series')}<p class="se-nota">Esto es de CP. Actívalo en Ajustes para verlo.</p><button type="button" class="boton-principal" data-se-activar>Ir a Ajustes</button>` : sub === 'pacto' ? htmlPacto() : sub === 'grupo' ? htmlGrupo() : sub === 'solicitudes' ? htmlSolicitudes() : htmlTodo()}</div>`));
  }

  function confirmarCeder(pid) {
    const a = se.dePersonaje(pid).find((x) => x.usuario_id === yo.id);
    if (!a) return;
    abrirHoja({
      titulo: `¿Renunciar a ${a.personaje.nombre}?`,
      html: '<div class="rec-hoja"><p class="ajustes-nota">Dejas la disputa. Podrás volver a pedirlo.</p><div class="fila-botones"><button type="button" class="boton-secundario neutro" data-r="no">Cancelar</button><button type="button" class="boton-secundario peligro" data-r="si">Renunciar</button></div></div>',
      alMontar(cuerpo, cerrar) {
        cuerpo.addEventListener('click', (e) => {
          const b = e.target.closest('[data-r]');
          if (!b) return;
          cerrar(true);
          if (b.dataset.r === 'si') hacer(() => se.renunciar(yo.id, a.grupo, pid), `Has renunciado a ser ${a.personaje.nombre}`);
        });
      },
    });
  }

  function hojaPersonaje(p) {
    const as = se.dePersonaje(p.id);
    const soy = as.some((a) => a.usuario_id === yo.id);
    const misP = se.mias(yo.id, id);
    const m = misP[0];
    const pedido = se.pedido(yo.id, p.id);
    const puedo = !se.aptosDe(id) || se.aptosDe(id).has(yo.id);
    const otros = as.filter((a) => a.usuario_id !== yo.id).map((a) => datos.usuario(a.usuario_id)?.nombre);
    const solo = se.sinPedir(yo.id, id);
    const lleno = !se.cabeOtro(yo.id, id, m ? 'otro' : 'cambiar'); // sin plataforma: como mucho 3
    abrirHoja({
      titulo: p.nombre,
      antetitulo: se.nombreGrupo(id),
      subtitulo: p.actor ?? '',
      previa: se.foto(p, 56),
      html: `
        <div class="rec-hoja">
          ${otros.length ? `<p class="ajustes-nota">${soy ? 'Lo disputas con' : otros.length > 1 ? 'Lo quieren' : 'Lo tiene'} ${esc(otros.join(' y '))}.${soy ? '' : misP.length > 1 ? '' : ' Si lo quieres, quedará en disputa hasta que uno renuncie o elija otro.'}</p>` : ''}
          ${!soy && m ? `<p class="ajustes-nota">${pedido ? 'Has pedido ser también este: lo decide el admin.' : `Ya eres ${esc(misP.map((a) => a.personaje.nombre).join(' y '))}. ${otros.length ? 'Para ser otro más, tiene que estar libre.' : solo ? 'Puedes ser también este sin pedir permiso.' : 'Ser otro más lo tiene que aprobar el admin.'}`}</p>` : ''}
          ${!soy && lleno ? sinc.htmlLinea(sinc.POR.soyese) : ''}
          ${!soy && !puedo ? `<p class="ajustes-nota">Aún no has ${se.verbo(id)} esta saga: hasta entonces no puedes ser nadie aquí.</p>` : ''}
          ${soy ? '<button type="button" class="boton-secundario peligro" data-r="renunciar">Renunciar</button>' : !puedo ? '<button type="button" class="boton-principal" disabled>Soy yo</button>' : !m ? `<button type="button" class="boton-principal" data-r="soy"${lleno ? ' disabled' : ''}>${otros.length ? 'Lo quiero yo' : 'Soy yo'}</button>` : `
            ${misP.length === 1 ? `<button type="button" class="boton-principal" data-r="soy">Cambiar (dejo de ser ${esc(m.personaje.nombre)})</button>` : ''}
            ${pedido || otros.length ? '' : `<button type="button" class="boton-secundario neutro" data-r="otro"${lleno ? ' disabled' : ''}>${solo ? 'Ser también este' : 'Pedir ser también este'}</button>`}`}
          ${soy ? '' : '<button type="button" class="boton-secundario neutro" data-r="proponer">Proponérselo a otro…</button>'}
          <button type="button" class="enlace-discreto" data-r="foto">${ed.soyAdmin() ? 'Cambiar foto o nombre' : 'Cambiar la foto'}</button>
          ${se.hayFoto(p) ? '<button type="button" class="enlace-discreto" data-r="reencuadrar">Reencuadrar la foto</button>' : ''}
          ${ed.soyAdmin() ? '<button type="button" class="enlace-discreto" data-r="fusionar">Fusionar con otro…</button><button type="button" class="enlace-discreto peligro-texto" data-r="eliminar">Eliminar personaje</button>' : ''}
        </div>`,
      alMontar(cuerpo, cerrar) {
        cuerpo.addEventListener('click', (e) => {
          const b = e.target.closest('[data-r]');
          if (!b) return;
          cerrar(true);
          if (b.dataset.r === 'otro') hacer(() => se.reclamar(yo.id, p.id, 'otro'), (r) => (r === 'pedido' ? 'Pedido al admin' : `También eres ${p.nombre}`));
          else if (b.dataset.r === 'fusionar') setTimeout(() => ed.elegirFusion(p), 220);
          else if (b.dataset.r === 'eliminar') setTimeout(() => ed.eliminar(p), 220);
          else if (b.dataset.r === 'soy') hacer(() => se.reclamar(yo.id, p.id), otros.length ? `${p.nombre}: en disputa` : `Eres ${p.nombre}`);
          else if (b.dataset.r === 'renunciar') hacer(() => se.renunciar(yo.id, id, p.id), `Has renunciado a ser ${p.nombre}`);
          else if (b.dataset.r === 'foto') setTimeout(() => (ed.soyAdmin() ? ed.editarPersonaje(p) : ed.cambiarFoto(p)), 220);
          else if (b.dataset.r === 'reencuadrar') setTimeout(() => ed.reencuadrar(p), 220);
          else setTimeout(() => hojaProponer(p), 220);
        });
      },
    });
  }

  function hojaProponer(p) {
    const l = se.gente().filter((u) => u.id !== yo.id).map((u) => ({ u, no: se.noProponer(u.id, id) })).sort((a, b) => !!a.no - !!b.no || a.u.nombre.localeCompare(b.u.nombre, 'es'));
    abrirHoja({
      titulo: '¿A quién se lo propones?',
      antetitulo: p.nombre,
      html: `<div class="rec-hoja"><p class="ajustes-nota">Le llegará el pacto. Hasta que lo acepte, no cuenta.</p><div class="rec-gente">${l.map(({ u, no }) => `<button type="button" class="rec-persona" data-uid="${esc(u.id)}"${no ? ' disabled' : ''}>${avatar(u, 40)}<span class="rec-texto"><strong>${esc(u.nombre)}</strong>${no ? `<small>${esc(no)}</small>` : se.sinCp(u.id, ambito) ? '<small>Sin CP</small>' : ''}</span></button>`).join('')}</div></div>`,
      alMontar(cuerpo, cerrar) {
        cuerpo.addEventListener('click', (e) => {
          const b = e.target.closest('[data-uid]');
          if (!b) return;
          cerrar(true);
          hacer(() => se.proponer(yo.id, b.dataset.uid, p.id), `Pacto propuesto a ${datos.usuario(b.dataset.uid)?.nombre ?? ''}`);
        });
      },
    });
  }

  const clic = (e) => {
    const t = e.target;
    if (t.closest('[data-se-atras]')) { volver(sub ? se.base(portal) : portal === 'cp' ? '#cp/perfil' : '#inicio'); return; }
    const fl = t.closest('[data-se-filtro]');
    if (fl) { filtro = fl.dataset.seFiltro; pintar(); return; }
    if (t.closest('[data-se-props]')) { s.abiertas = !s.abiertas; pintar(); return; }
    if (t.closest('[data-se-mas]')) { import('./soyese-elegir.js').then((m) => m.elegirSaga(portal)); return; }
    const ir = t.closest('[data-se-ir]');
    if (ir) { e.preventDefault(); location.hash = se.rutaGrupo(ir.dataset.seIr, portal); return; }
    const ap = t.closest('[data-se-apoyar]');
    if (ap) {
      const otra = se.miApoyo(ap.dataset.seApoyar) === ap.dataset.a ? null : ap.dataset.a;
      se.apoyar(ap.dataset.seApoyar, otra).then(() => aviso(otra ? `Apoyas a ${datos.usuario(otra)?.nombre ?? ''}` : 'Apoyo retirado'), (err) => aviso(err.message));
      return;
    }
    const ced = t.closest('[data-se-ceder]');
    if (ced) { confirmarCeder(ced.dataset.seCeder); return; }
    const pr = t.closest('[data-se-prop]');
    if (pr) {
      const x = se.propuesta(pr.dataset.id);
      if (!x) return;
      if (pr.dataset.seProp === 'retirar') hacer(() => se.retirar(yo.id, x.id), 'Propuesta retirada');
      else if (pr.dataset.seProp === 'no') hacer(() => se.responder(yo.id, x.id, false), 'Pacto rechazado');
      else if (!se.cabeOtro(yo.id, x.grupo)) sinc.pedirConectar(sinc.POR.soyese);
      // Si aún no ha jugado o visto la saga, se marca en la pantalla del pacto.
      else se.responder(yo.id, x.id, true).then(() => aviso('Pacto sellado'), (err) => { aviso(err.message); location.hash = `${se.base(portal)}/pacto/${x.id}`; });
      return;
    }
    if (t.closest('[data-se-activar]')) { window.dispatchEvent(new Event('cvj:ajustes-cp')); return; }
    if (t.closest('[data-se-otra]')) { if (sub === 'grupo') cargar(); se.refrescarYa(); pintar(); return; }
    if (marcador?.clic(e)) return;
    if (ed.clicSolicitudes(e) || fuera?.clic(e)) return;
    if (t.closest('[data-se-falta]')) { ed.faltaPersonaje(id, s.texto.trim()); return; }
    if (t.closest('[data-se-duplicados]')) { ed.duplicados(id); return; }
    if (t.closest('[data-se-wiki]')) { ed.cambiarWiki(id); return; }
    if (t.closest('[data-se-reimportar]')) { ed.reimportar(id); return; }
    if (t.closest('[data-se-completar]')) { ed.completarFotos(id); return; }
    if (t.closest('[data-se-poner]')) { const x = se.propuesta(id)?.personaje; if (x) ed.cambiarFoto(x); return; }
    if (t.closest('[data-se-varios]')) { s.varios = new Set(); pintar(); return; }
    if (t.closest('[data-se-varios-no]')) { s.varios = null; pintar(); return; }
    const el1 = t.closest('[data-se-elige]');
    if (el1 && s.varios) {
      const x = el1.dataset.seElige;
      if (s.varios.has(x)) s.varios.delete(x);
      else if (s.varios.size >= se.huecos(yo.id)) { sinc.pedirConectar(sinc.POR.soyese); return; }
      else if (s.varios.size >= 30) { aviso('Como mucho, 30 a la vez'); return; }
      else s.varios.add(x);
      pintar();
      return;
    }
    if (t.closest('[data-se-varios-si]')) {
      const ids = [...(s.varios ?? [])];
      if (!ids.length) return;
      hacer(() => se.pedirVarios(yo.id, id, ids), (r) => (r === 'pedido' ? 'Pedido al admin' : ids.length === 1 ? 'Ya es tuyo' : `Ya son tuyos los ${ids.length}`)).then((ok) => { if (ok) { s.varios = null; pintar(); } });
      return;
    }
    const p = t.closest('[data-se-personaje]');
    if (p) { const x = se.personaje(p.dataset.sePersonaje); if (x) hojaPersonaje(x); return; }
    const ren = t.closest('[data-se-renunciar]');
    if (ren) {
      const m = se.mias(yo.id, id).find((a) => a.personaje_id === ren.dataset.seRenunciar);
      if (m) hacer(() => se.renunciar(yo.id, id, m.personaje_id), `Has renunciado a ser ${m.personaje.nombre}`);
      return;
    }
    if (t.closest('[data-se-retirar]')) { hacer(() => se.retirar(yo.id, id), 'Propuesta retirada'); return; }
    const a = t.closest('[data-se-acepta]');
    if (!a) return;
    const si = a.dataset.seAcepta !== 'no';
    if (si && !se.cabeOtro(yo.id, se.propuesta(id)?.grupo, a.dataset.seAcepta)) { sinc.pedirConectar(sinc.POR.soyese); return; }
    hacer(() => se.responder(yo.id, id, si, si ? a.dataset.seAcepta : 'cambiar'), (r) => (r === 'pedido' ? 'Pedido al admin' : si ? 'Pacto sellado' : 'Pacto rechazado')).then((ok) => {
      if (ok && si) try { navigator.vibrate?.([20, 60, 40]); } catch { /* nada */ }
    });
  };
  const escribir = (e) => { if (e.target.matches('[data-se-texto]')) { s.texto = e.target.value; fuera?.buscar(s.texto); pintar(); } };
  el.addEventListener('click', clic);
  el.addEventListener('input', escribir);
  if (!sub || sub === 'grupo') tutorialPrimeraVez('soyese'); // no encima de un pacto por responder
  if (sub === 'grupo') cargar();
  pintar();
  const quitar = se.suscribir(pintar);
  const quitarD = datos.suscribir(pintar);
  se.refrescarYa(); // lo que hay en el servidor, no la copia de hace un rato
  return () => { vivo = false; quitar(); quitarD(); el.removeEventListener('click', clic); el.removeEventListener('input', escribir); };
}
