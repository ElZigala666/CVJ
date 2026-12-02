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
import { tutorialPrimeraVez, enlaceTutorial } from './tutorial.js';

const normal = (t) => String(t ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const lacre = (tam) => icono('lacre', { tam, color: 'var(--se-lacre)', trazo: 'var(--se-papel)' });

export function montar(el, { ambito, params = [] }) {
  const yo = usuarioActual();
  const [sub, id] = params;
  const s = { texto: '', error: null, pidiendo: false, ocupado: false };
  let vivo = true;

  // Videojuegos: lo que se escribe se busca también fuera (IGDB, Fandom, Wikidata).
  const fuera = ambito === 'cvj' && sub === 'grupo' ? ed.buscadorEnVivo(id, () => pintar()) : null;

  const cargar = () => {
    s.error = null;
    s.pidiendo = true;
    se.cargarPersonajes(id).catch((e) => { s.error = e.message || 'No se han podido cargar.'; }).finally(() => { s.pidiendo = false; pintar(); });
  };
  const barra = (t, antes) => `
    <header class="se-cab">
      <button type="button" class="se-atras" data-se-atras aria-label="Volver">${icono('atras', { tam: 20, color: 'currentColor' })}</button>
      <div><small>${antes}</small><h1>${esc(t)}</h1>${sub ? '' : enlaceTutorial('soyese')}</div>
    </header>`;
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
    const actuales = se.mias(yo.id, p.grupo);
    const actual = actuales[0] ?? null;
    const pedido = se.pedido(yo.id, p.personaje_id);
    const losMios = actuales.map((a) => a.personaje.nombre).join(' y ');
    const ocupado = se.dePersonaje(p.personaje_id).filter((a) => a.usuario_id !== yo.id);
    const mia = p.para === yo.id && p.estado === 'pendiente';
    const fin = { aceptada: 'Pacto sellado', rechazada: 'Pacto rechazado', retirada: 'Propuesta retirada', pendiente: 'Esperando respuesta' }[p.estado];
    const sinCp = p.estado === 'pendiente' && se.sinCp(p.para, ambito);
    const off = s.ocupado ? ' disabled' : '';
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
            <button type="button" class="enlace-discreto" data-se-poner>${ed.soyAdmin() ? 'Poner foto' : 'Sugerir foto'}</button>
          </div>` : ''}
        ${otra ? `<p class="se-nota">${p.de === yo.id ? 'Tú eres' : `${esc(de?.nombre ?? '')} es`} ${esc(otra.nombre)}.</p>` : ''}
        ${sinCp && !mia ? `<p class="se-nota">Pendiente: ${esc(para?.nombre ?? '')} aún no ha activado CP.</p>` : ''}
        ${mia && ocupado.length ? `<p class="se-nota">${esc(ocupado.map((a) => datos.usuario(a.usuario_id)?.nombre).join(' y '))} ya lo quiere. Si aceptas, quedará en disputa.</p>` : ''}
        ${mia && actual ? `<p class="se-nota">${pedido ? `Ya eres ${esc(losMios)}. Has pedido ser también este: lo decide el admin.` : `Ahora eres ${esc(losMios)}.`}</p>` : ''}
        ${mia ? `
          <div class="se-pacto-botones">
            ${!actual ? `<button type="button" class="boton-principal" data-se-acepta="cambiar"${off}>Aceptar el pacto</button>` : `
              ${actuales.length === 1 ? `<button type="button" class="boton-principal" data-se-acepta="cambiar"${off}>Aceptar y dejar de ser ${esc(actual.personaje.nombre)}</button>` : ''}
              ${pedido ? '' : `<button type="button" class="boton-secundario neutro" data-se-acepta="otro"${off}>${ed.soyAdmin() ? 'Aceptar y ser los dos' : 'Pedir ser los dos'}</button>`}`}
            <button type="button" class="boton-secundario neutro" data-se-acepta="no"${off}>Rechazar</button>
          </div>` : `
          <div class="se-pacto-botones">
            ${p.estado === 'pendiente' && p.de === yo.id ? `<button type="button" class="boton-secundario neutro" data-se-retirar${off}>Retirar la propuesta</button>` : ''}
            <a class="enlace-discreto" href="${se.rutaGrupo(p.grupo)}">Ver los personajes</a>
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
    const ver = lista.filter((p) => !q || otros.has(p.id) || ed.encaja(q, p));
    const cogido = (p) => (se.dePersonaje(p.id).length ? 1 : 0);
    const orden = [...ver].sort((a, b) => cogido(b) - cogido(a)); // los cogidos, primero
    const misP = se.mias(yo.id, id);
    const vacia = s.error ? `${esc(s.error)} <button type="button" class="enlace-discreto" data-se-otra>Reintentar</button>`
      : s.pidiendo ? 'Buscando los personajes…' : q && fuera?.cargando() ? '' : q ? (fuera ? (fuera.hay() ? 'Aún no está en la lista, pero lo he encontrado:' : 'Nadie con ese nombre en la lista.') : 'Nadie con ese nombre.') : 'No se han encontrado personajes.';
    return `
      ${barra(se.nombreGrupo(id), 'Soy ese')}
      ${misP.map((m) => `
        <div class="se-mio" data-k="mio-${esc(m.id)}">
          ${se.foto(m.personaje, 64)}
          <span><small>${se.enDisputa(m.personaje_id) ? 'En disputa' : 'Eres'}</small><strong>${esc(m.personaje.nombre)}</strong></span>
          <button type="button" class="boton-secundario neutro boton-pequeno" data-se-renunciar="${esc(m.personaje_id)}"${s.ocupado ? ' disabled' : ''}>Renunciar</button>
        </div>`).join('')}
      ${lista.length > 8 || fuera ? `<input type="search" class="psn-input se-buscar" data-se-texto placeholder="${fuera ? 'Buscar en la saga y en las wikis' : 'Buscar personaje'}" autocomplete="off" value="${esc(s.texto)}">` : ''}
      ${orden.length ? `<div class="se-rejilla">${orden.map(carta).join('')}</div>` : vacia ? `<p class="se-nota">${vacia}</p>` : ''}
      ${q && fuera ? fuera.html() : ''}
      ${s.pidiendo && !lista.length || !se.grupo(id) ? '' : ed.botonFalta(id)}`;
  }

  function filaPropuesta(p) {
    const mia = p.para === yo.id;
    return `
      <a class="se-linea" href="${se.base(ambito)}/pacto/${esc(p.id)}" data-k="pr-${esc(p.id)}">
        ${se.foto(p.personaje, 52)}
        <span><span><strong>${esc(datos.usuario(p.de)?.nombre ?? '')}</strong> ${mia ? 'te propone' : `propone a <strong>${esc(datos.usuario(p.para)?.nombre ?? '')}</strong>`} ser ${esc(p.personaje.nombre)}</span><small>${esc(se.nombreGrupo(p.grupo))} · ${se.sinCp(p.para, ambito) ? `Pendiente: ${esc(datos.usuario(p.para)?.nombre ?? '')} aún no ha activado CP` : esc(tiempoRelativo(p.creado_en).toLowerCase())}</small></span>
        ${mia ? '<b class="se-responder">Responder</b>' : icono('adelante', { tam: 16, color: 'currentColor' })}
      </a>`;
  }

  function htmlTodo() {
    const as = se.asignaciones(ambito);
    const pend = se.propuestas(ambito).filter((p) => p.estado === 'pendiente').sort((a, b) => (b.para === yo.id) - (a.para === yo.id));
    const grupos = new Map();
    for (const a of as) grupos.set(a.grupo, [...(grupos.get(a.grupo) ?? []), a]);
    const disputas = [...new Set(as.filter((a) => se.enDisputa(a.personaje_id)).map((a) => a.personaje_id))];
    const sellados = new Set(se.pactos(ambito).map((p) => p.grupo));
    const peticiones = ed.soyAdmin() ? se.solicitudes(ambito).length : 0;
    const seccion = (t, ic, dentro) => `<section class="se-seccion"><h2>${icono(ic, { tam: 20, color: 'currentColor' })}${t}</h2>${dentro}</section>`;
    const orden = [...grupos.entries()].sort((a, b) => b[1].length - a[1].length || se.nombreGrupo(a[0]).localeCompare(se.nombreGrupo(b[0]), 'es'));
    return `
      ${barra('Soy ese', 'Pacto de caballeros')}
      ${peticiones ? `<a class="se-pendiente" href="${se.base(ambito)}/solicitudes">${icono('imagen', { tam: 20, color: 'currentColor' })}<span>${peticiones === 1 ? '1 solicitud de personajes' : `${peticiones} solicitudes de personajes`}</span></a>` : ''}
      ${pend.length ? seccion('Propuestas pendientes', 'lacre', pend.map(filaPropuesta).join('')) : ''}
      ${disputas.length ? seccion('En disputa', 'pacto', disputas.map((pid) => {
        const l = se.dePersonaje(pid);
        return `<a class="se-linea disputa" href="${se.rutaGrupo(l[0].grupo)}" data-k="d-${esc(pid)}">${se.foto(l[0].personaje, 52)}<span><strong>${esc(l[0].personaje.nombre)}</strong><small>${esc(se.nombreGrupo(l[0].grupo))} · ${esc(l.map((a) => (a.usuario_id === yo.id ? 'tú' : datos.usuario(a.usuario_id)?.nombre)).join(' contra '))}</small></span><span class="se-carta-caras en-linea">${l.map((a) => avatar(datos.usuario(a.usuario_id), 28)).join('')}</span></a>`;
      }).join('')) : ''}
      ${orden.map(([g, l]) => `
        <section class="se-seccion" data-k="g-${esc(g)}">
          <h2><a href="${se.rutaGrupo(g)}">${esc(se.nombreGrupo(g))}${sellados.has(g) ? lacre(22) : ''}</a></h2>
          <div class="se-fila" data-scroll="${esc(g)}">${l.map((a) => `
            <a class="se-mini${se.enDisputa(a.personaje_id) ? ' disputa' : ''}" href="${se.rutaGrupo(g)}" data-k="${esc(a.id)}">${se.foto(a.personaje, 72)}<span>${se.es(a.usuario_id, yo.id)}</span><small>${esc(a.personaje.nombre)}</small></a>`).join('')}</div>
        </section>`).join('')}
      ${!as.length && !pend.length ? `
        <div class="se-vacio">${icono('pacto', { tam: 64, color: 'currentColor' })}
          <p>${sinDatos(`Nadie ha sellado un pacto todavía. Entra en la ficha de ${ambito === 'cp' ? 'una película o serie' : 'un juego o una saga'} y elige quién eres.`)}</p></div>` : ''}`;
  }

  function htmlSolicitudes() {
    const h = ed.soyAdmin() ? ed.htmlSolicitudes(ambito) : '';
    return `${barra('Solicitudes', 'Soy ese')}${h || `<p class="se-nota">${ed.soyAdmin() ? sinDatos('No hay ninguna pendiente.') : 'Solo las ve el admin.'}</p>`}`;
  }

  function pintar() {
    if (!vivo) return;
    // Sin foto: quién es y en qué juegos sale (una vez).
    const per = sub === 'pacto' ? se.propuesta(id)?.personaje : null;
    if (per && ambito === 'cvj' && !s.fichaPedida && !se.hayFoto(per)) {
      s.fichaPedida = true;
      se.ficha(per.id).then((d) => { s.ficha = d; pintar(); }).catch(() => {});
    }
    if (!el.hidden) document.title = `${ambito === 'cp' ? 'CP' : 'CVJ'} · Soy ese`;
    conservarScroll(el, () => pintarHtml(el, `<div class="se-pantalla${sub === 'pacto' ? ' es-pacto' : ''}">${sub === 'pacto' ? htmlPacto() : sub === 'grupo' ? htmlGrupo() : sub === 'solicitudes' ? htmlSolicitudes() : htmlTodo()}</div>`));
  }

  function hojaPersonaje(p) {
    const as = se.dePersonaje(p.id);
    const soy = as.some((a) => a.usuario_id === yo.id);
    const misP = se.mias(yo.id, id);
    const m = misP[0];
    const pedido = se.pedido(yo.id, p.id);
    const otros = as.filter((a) => a.usuario_id !== yo.id).map((a) => datos.usuario(a.usuario_id)?.nombre);
    abrirHoja({
      titulo: p.nombre,
      antetitulo: se.nombreGrupo(id),
      subtitulo: p.actor ?? '',
      previa: se.foto(p, 56),
      html: `
        <div class="rec-hoja">
          ${otros.length ? `<p class="ajustes-nota">${soy ? 'Lo disputas con' : otros.length > 1 ? 'Lo quieren' : 'Lo tiene'} ${esc(otros.join(' y '))}.${soy ? '' : ' Si lo quieres, quedará en disputa hasta que uno renuncie o elija otro.'}</p>` : ''}
          ${!soy && m ? `<p class="ajustes-nota">${pedido ? 'Has pedido ser también este: lo decide el admin.' : `Ya eres ${esc(misP.map((a) => a.personaje.nombre).join(' y '))}. Ser otro más lo tiene que aprobar el admin.`}</p>` : ''}
          ${soy ? '<button type="button" class="boton-secundario peligro" data-r="renunciar">Renunciar</button>' : !m ? `<button type="button" class="boton-principal" data-r="soy">${otros.length ? 'Lo quiero yo' : 'Soy yo'}</button>` : `
            ${misP.length === 1 ? `<button type="button" class="boton-principal" data-r="soy">Cambiar (dejo de ser ${esc(m.personaje.nombre)})</button>` : ''}
            ${pedido ? '' : `<button type="button" class="boton-secundario neutro" data-r="otro">${ed.soyAdmin() ? 'Ser también este' : 'Pedir ser también este'}</button>`}`}
          ${soy ? '' : '<button type="button" class="boton-secundario neutro" data-r="proponer">Proponérselo a otro…</button>'}
          <button type="button" class="enlace-discreto" data-r="foto">${ed.soyAdmin() ? 'Cambiar foto o nombre' : 'Pedir que cambien la foto'}</button>
          ${ed.soyAdmin() && se.hayFoto(p) ? '<button type="button" class="enlace-discreto" data-r="reencuadrar">Reencuadrar la foto</button>' : ''}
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
          else if (b.dataset.r === 'foto') setTimeout(() => (ed.soyAdmin() ? ed.editarPersonaje(p) : ed.pedirFoto(p)), 220);
          else if (b.dataset.r === 'reencuadrar') setTimeout(() => ed.reencuadrar(p), 220);
          else setTimeout(() => hojaProponer(p), 220);
        });
      },
    });
  }

  function hojaProponer(p) {
    const tiene = new Set(se.dePersonaje(p.id).map((a) => a.usuario_id));
    const l = se.gente().filter((u) => u.id !== yo.id);
    abrirHoja({
      titulo: '¿A quién se lo propones?',
      antetitulo: p.nombre,
      html: `<div class="rec-hoja"><p class="ajustes-nota">Le llegará el pacto. Hasta que lo acepte, no cuenta.</p><div class="rec-gente">${l.map((u) => {
        const su = se.mias(u.id, id).map((a) => a.personaje.nombre).join(' y ');
        return `<button type="button" class="rec-persona" data-uid="${esc(u.id)}"${tiene.has(u.id) ? ' disabled' : ''}>${avatar(u, 40)}<span class="rec-texto"><strong>${esc(u.nombre)}</strong>${su ? `<small>Ahora es ${esc(su)}</small>` : se.sinCp(u.id, ambito) ? '<small>Sin CP</small>' : ''}</span></button>`;
      }).join('')}</div></div>`,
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
    if (t.closest('[data-se-atras]')) { volver(sub ? se.base(ambito) : ambito === 'cp' ? '#cp' : '#inicio'); return; }
    if (t.closest('[data-se-otra]')) { if (sub === 'grupo') cargar(); se.refrescar(); pintar(); return; }
    if (ed.clicSolicitudes(e) || fuera?.clic(e)) return;
    if (t.closest('[data-se-falta]')) { ed.faltaPersonaje(id, s.texto.trim()); return; }
    if (t.closest('[data-se-duplicados]')) { ed.duplicados(id); return; }
    if (t.closest('[data-se-reimportar]')) { ed.reimportar(id); return; }
    if (t.closest('[data-se-completar]')) { ed.completarFotos(id); return; }
    if (t.closest('[data-se-poner]')) { const x = se.propuesta(id)?.personaje; if (x) (ed.soyAdmin() ? ed.ponerFoto : ed.pedirFoto)(x); return; }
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
  // Al llegar desde un aviso puede faltar esa propuesta en la copia de este dispositivo.
  if (sub === 'pacto' && !se.propuesta(id)) se.refrescar();
  return () => { vivo = false; quitar(); quitarD(); el.removeEventListener('click', clic); el.removeEventListener('input', escribir); };
}
