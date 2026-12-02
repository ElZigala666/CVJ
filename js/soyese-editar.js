// "Soy ese": crear personajes y cambiar sus fotos (admin) y pedírselo al admin (los demás).
//  · hojaEditor(): nombre y foto; la foto sale de lo etiquetado del actor, de la obra, de las fotos
//    del actor o de una imagen propia, y se recorta en cuadrado (arrastrar y zoom) a 400 px.
//  · solicitudes: htmlSolicitudes() y clicSolicitudes(), en Gestionar grupo y en #…/soyese/solicitudes.
import { icono } from './icons.js';
import { esc, aviso, avatar, tiempoRelativo } from './ui.js';
import { abrirHoja } from './hoja.js';
import { cliente } from './supabase.js';
import { usuarioActual } from './sesion.js';
import { llamarAdmin } from './admin-api.js';
import * as datos from './datos.js';
import * as se from './soyese.js';

const LADO = 400;
const BUCKET = 'avatares';
export const soyAdmin = () => !!datos.usuario(usuarioActual()?.id)?.es_admin;

const miniatura = (ref) => (ref.startsWith('igdb:') ? `https://images.igdb.com/igdb/image/upload/t_screenshot_med/${ref.slice(5)}.jpg` : `https://image.tmdb.org/t/p/w300${ref}`);
const grande = (ref) => (ref.startsWith('igdb:') ? `https://images.igdb.com/igdb/image/upload/t_1080p/${ref.slice(5)}.jpg` : `https://image.tmdb.org/t/p/w1280${ref}`);

async function subir(blob) {
  const sb = await cliente();
  const ruta = `personajes/${crypto.randomUUID()}.${blob.type === 'image/webp' ? 'webp' : 'jpg'}`;
  const r = await sb.storage.from(BUCKET).upload(ruta, blob, { contentType: blob.type, cacheControl: '31536000', upsert: false });
  if (r.error) throw r.error;
  return sb.storage.from(BUCKET).getPublicUrl(ruta).data.publicUrl;
}

/** Recorte cuadrado dentro de `cont`. → { blob() } */
function recortador(cont, src, alFallar) {
  cont.innerHTML = `
    <div class="foto-marco se-marco"><img alt="" draggable="false"></div>
    <label class="foto-zoom"><span>Zoom</span><input type="range" min="1" max="6" step="0.01" value="1" class="deslizador" aria-label="Zoom"></label>
    <p class="ajustes-nota">Arrastra hasta que se vea bien la cara.</p>`;
  const marco = cont.querySelector('.foto-marco');
  const vista = marco.querySelector('img');
  const zoom = cont.querySelector('input');
  const img = new Image();
  img.crossOrigin = 'anonymous';
  const s = { base: 1, zoom: 1, x: 0, y: 0, lista: false };
  const pintar = () => {
    if (!s.lista) return;
    const l = marco.clientWidth;
    s.base = l / Math.min(img.naturalWidth, img.naturalHeight);
    const e = s.base * s.zoom;
    const mx = Math.max(0, (img.naturalWidth * e - l) / 2);
    const my = Math.max(0, (img.naturalHeight * e - l) / 2);
    s.x = Math.min(mx, Math.max(-mx, s.x));
    s.y = Math.min(my, Math.max(-my, s.y));
    Object.assign(vista.style, { width: `${img.naturalWidth * e}px`, height: `${img.naturalHeight * e}px`, transform: `translate(calc(-50% + ${s.x}px), calc(-50% + ${s.y}px))` });
  };
  img.onload = () => {
    s.lista = true;
    vista.src = img.src;
    // Las caras suelen estar arriba: en las verticales se empieza por ahí.
    if (img.naturalHeight > img.naturalWidth) s.y = 1e6;
    pintar();
  };
  img.onerror = alFallar;
  img.src = src;
  zoom.addEventListener('input', () => {
    const antes = s.zoom;
    s.zoom = Number(zoom.value);
    s.x *= s.zoom / antes; s.y *= s.zoom / antes; // sin moverse de sitio
    pintar();
  });
  let a = null;
  marco.addEventListener('pointerdown', (e) => { if (!s.lista) return; a = { x: e.clientX - s.x, y: e.clientY - s.y }; try { marco.setPointerCapture(e.pointerId); } catch { /* nada */ } });
  marco.addEventListener('pointermove', (e) => { if (a) { s.x = e.clientX - a.x; s.y = e.clientY - a.y; pintar(); } });
  for (const t of ['pointerup', 'pointercancel']) marco.addEventListener(t, () => { a = null; });
  marco.addEventListener('wheel', (e) => { e.preventDefault(); zoom.value = String(s.zoom * (e.deltaY < 0 ? 1.08 : 0.92)); zoom.dispatchEvent(new Event('input')); }, { passive: false });
  return {
    async blob() {
      if (!s.lista) return null;
      const l = marco.clientWidth;
      const e = s.base * s.zoom;
      const c = document.createElement('canvas');
      c.width = c.height = LADO;
      const ctx = c.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, img.naturalWidth / 2 - (l / 2 + s.x) / e, img.naturalHeight / 2 - (l / 2 + s.y) / e, l / e, l / e, 0, 0, LADO, LADO);
      const aBlob = (t, q) => new Promise((r) => c.toBlob(r, t, q));
      const b = await aBlob('image/webp', 0.86);
      return b?.type === 'image/webp' ? b : aBlob('image/jpeg', 0.88);
    },
  };
}

/**
 * Nombre y foto de un personaje. alGuardar({ nombre, foto }) → true si ha ido bien (foto: URL nueva,
 * null = quitar la puesta, undefined = no cambia).
 * @param {{ titulo, grupo, personaje?, nombre?, imagen?, conNombre?, galeria?, boton, nota? }} op
 */
function hojaEditor({ titulo, grupo, personaje = null, nombre = '', imagen = null, conNombre = true, galeria = true, boton, nota = '', alGuardar }) {
  let foto = imagen ?? undefined; // lo que se guardará
  let propia = null;
  let recorte = null;
  let ocupado = false;
  abrirHoja({
    titulo,
    antetitulo: se.nombreGrupo(grupo),
    html: '<div class="rec-hoja se-editor" data-ref="ed"></div>',
    alCerrar() { if (propia) URL.revokeObjectURL(propia); },
    alMontar(cuerpo, cerrar) {
      const cont = cuerpo.querySelector('[data-ref="ed"]');
      const archivo = '<label class="boton-secundario neutro foto-elegir"><input type="file" accept="image/*" data-archivo hidden><span>Subir una imagen</span></label>';
      const inicio = () => {
        recorte = null;
        const previa = { ...(personaje ?? {}), nombre: nombre || personaje?.nombre || '?', foto: foto ? { url: foto } : foto === null ? null : personaje?.foto };
        cont.innerHTML = `
          ${nota ? `<p class="ajustes-nota">${esc(nota)}</p>` : ''}
          <div class="se-editor-foto">${se.foto(previa, 132)}</div>
          ${conNombre ? `<label class="rec-campo"><span>Nombre</span><input class="psn-input" data-nombre maxlength="80" autocomplete="off" value="${esc(nombre)}"></label>` : ''}
          ${galeria ? `<button type="button" class="boton-secundario neutro" data-a="galeria">Elegir una imagen</button>` : ''}
          ${archivo}
          ${foto || (foto === undefined && personaje?.foto && galeria) ? '<button type="button" class="enlace-discreto" data-a="quitar">Quitar esta foto</button>' : ''}
          <button type="button" class="boton-principal" data-a="guardar">${esc(boton)}</button>`;
      };
      const recortar = (src) => {
        cont.innerHTML = '<div data-ref="rec"></div><div class="fila-botones"><button type="button" class="boton-secundario neutro" data-a="inicio">Cancelar</button><button type="button" class="boton-principal" data-a="usar">Usar esta foto</button></div>';
        recorte = recortador(cont.querySelector('[data-ref="rec"]'), src, () => { aviso('No se ha podido abrir esa imagen'); inicio(); });
      };
      const elegir = async () => {
        cont.innerHTML = '<p class="ajustes-nota">Buscando imágenes…</p><button type="button" class="enlace-discreto" data-a="inicio">Cancelar</button>';
        try {
          const d = await se.imagenesPara(grupo, personaje?.id);
          if (!cont.isConnected || !cont.querySelector('[data-a="inicio"]')) return;
          const secciones = [['Con el actor etiquetado', d.etiquetadas], [se.ambitoDe(grupo) === 'cvj' ? 'De los juegos' : 'De la película o serie', d.obra], ['Del actor', d.actor]].filter(([, l]) => l?.length);
          cont.innerHTML = `
            <button type="button" class="enlace-discreto" data-a="inicio">Volver</button>
            ${secciones.map(([t, l]) => `<span class="campo-titulo">${t} (${l.length})</span><div class="se-galeria">${l.map((r) => `<button type="button" data-img="${esc(r)}"><img src="${esc(miniatura(r))}" alt="" loading="lazy" decoding="async"></button>`).join('')}</div>`).join('')
            || '<p class="ajustes-nota">No hay imágenes. Puedes subir una.</p>'}`;
        } catch (e) {
          if (cont.isConnected) cont.innerHTML = `<p class="ajustes-nota">No se han podido cargar las imágenes.</p><div class="fila-botones"><button type="button" class="boton-secundario neutro" data-a="inicio">Volver</button><button type="button" class="boton-principal" data-a="galeria">Reintentar</button></div>`;
        }
      };
      cont.addEventListener('input', (e) => { if (e.target.matches('[data-nombre]')) nombre = e.target.value; });
      cont.addEventListener('change', (e) => {
        const f = e.target.matches('[data-archivo]') && e.target.files?.[0];
        if (!f) return;
        if (propia) URL.revokeObjectURL(propia);
        propia = URL.createObjectURL(f);
        recortar(propia);
      });
      cont.addEventListener('click', async (e) => {
        const im = e.target.closest('[data-img]');
        if (im) { recortar(grande(im.dataset.img)); return; }
        const b = e.target.closest('[data-a]');
        if (!b || ocupado) return;
        const a = b.dataset.a;
        if (a === 'inicio') inicio();
        else if (a === 'galeria') elegir();
        else if (a === 'quitar') { foto = personaje?.foto && galeria ? null : undefined; inicio(); }
        else if (a === 'usar') {
          ocupado = true;
          b.disabled = true;
          b.textContent = 'Subiendo…';
          try {
            const blob = await recorte?.blob();
            if (!blob) throw new Error('sin imagen');
            foto = await subir(blob);
            inicio();
          } catch (err) {
            console.warn('[soy ese] foto', err?.message || err);
            aviso('No se ha podido subir la foto. Prueba otra vez.');
            b.disabled = false;
            b.textContent = 'Usar esta foto';
          }
          ocupado = false;
        } else if (a === 'guardar') {
          const n = nombre.replace(/\s+/g, ' ').trim();
          if (conNombre && !n) { aviso('Escribe un nombre'); return; }
          ocupado = true;
          b.disabled = true;
          const ok = await alGuardar({ nombre: conNombre ? n : undefined, foto });
          ocupado = false;
          if (ok) cerrar(); else b.disabled = false;
        }
      });
      inicio();
    },
  });
}

const trasCambiar = async (grupo) => { await se.refrescarTodo(grupo); };
async function porAdmin(accion, extra, hecho, grupo) {
  const r = await llamarAdmin(accion, extra);
  if (!r.ok) { aviso(r.error ?? 'No se ha podido guardar'); return false; }
  aviso(hecho);
  await trasCambiar(grupo);
  return true;
}

/** Admin: cambiar un personaje o crear uno nuevo. */
export const editarPersonaje = (p) => hojaEditor({
  titulo: 'Cambiar personaje', grupo: p.grupo, personaje: p, nombre: p.nombre, boton: 'Guardar',
  alGuardar: (c) => porAdmin('se_personaje', { personaje_id: p.id, ...c }, 'Personaje guardado', p.grupo),
});
export const crearPersonaje = (grupo) => hojaEditor({
  titulo: 'Crear personaje', grupo, boton: 'Crear', galeria: se.ambitoDe(grupo) === 'cvj',
  nota: se.ambitoDe(grupo) === 'cvj' ? '' : 'Para elegir entre las imágenes de la película o serie, créalo primero y luego cámbiale la foto.',
  alGuardar: (c) => porAdmin('se_personaje', { grupo, ...c }, 'Personaje creado', grupo),
});

// ---------------------------------------------------------------------------
// Solicitudes
// ---------------------------------------------------------------------------
const enviar = async (cuerpo) => {
  try { await se.solicitar({ p_usuario: usuarioActual().id, p_personaje: null, p_nombre: null, p_imagen: null, ...cuerpo }); aviso('Solicitud enviada'); return true; } catch (e) { aviso(e.message); return false; }
};
export const pedirPersonaje = (grupo) => hojaEditor({
  titulo: 'Pedir un personaje', grupo, boton: 'Enviar solicitud', galeria: false, nota: 'El admin lo revisa y lo crea. La imagen es opcional.',
  alGuardar: (c) => enviar({ p_tipo: 'crear', p_grupo: grupo, p_nombre: c.nombre, p_imagen: c.foto ?? null }),
});
export const pedirFoto = (p) => hojaEditor({
  titulo: `Cambiar la foto de ${p.nombre}`, grupo: p.grupo, personaje: p, conNombre: false, galeria: false, boton: 'Enviar solicitud', nota: 'El admin la revisa. Si quieres, propón una imagen.',
  alGuardar: (c) => enviar({ p_tipo: 'foto', p_grupo: p.grupo, p_personaje: p.id, p_imagen: c.foto ?? null }),
});

/** Las pendientes (admin). ambito: 'cvj', 'cp' o null = todas. */
export function htmlSolicitudes(ambito = null) {
  return se.solicitudes(ambito).map((s) => {
    const u = datos.usuario(s.de);
    const que = s.tipo === 'crear' ? `Crear a <strong>${esc(s.nombre)}</strong>` : `Cambiar la foto de <strong>${esc(s.personaje?.nombre ?? '')}</strong>`;
    return `
      <div class="se-solicitud" data-k="sol-${esc(s.id)}">
        <div class="se-linea">
          ${s.imagen || s.personaje ? se.foto(s.imagen ? { nombre: s.nombre ?? s.personaje?.nombre, foto: { url: s.imagen } } : s.personaje, 64) : se.foto({ nombre: s.nombre }, 64)}
          <span><span>${que}</span><small>${s.ambito === 'cp' ? 'CP' : 'CVJ'} · ${esc(se.nombreGrupo(s.grupo))}</small><small>${esc(u?.nombre ?? '')}, ${esc(tiempoRelativo(s.creado_en).toLowerCase())}${s.tipo === 'foto' ? (s.imagen ? ' · con imagen' : ' · sin imagen') : ''}</small></span>
          ${u ? avatar(u, 32) : ''}
        </div>
        <div class="fila-botones">
          <button type="button" class="boton-secundario neutro boton-pequeno" data-sol-no="${esc(s.id)}">Rechazar</button>
          <button type="button" class="boton-principal boton-pequeno" data-sol-si="${esc(s.id)}">Revisar y aprobar</button>
        </div>
      </div>`;
  }).join('');
}
/** Sección de Gestionar grupo. */
export function bloqueSolicitudes() {
  const h = htmlSolicitudes();
  return h ? `<section class="ajustes-bloque"><span class="campo-titulo">Solicitudes de personajes</span>${h}</section>` : '';
}
/** true si el clic era suyo. */
export function clicSolicitudes(e) {
  const b = e.target.closest?.('[data-sol-si], [data-sol-no]');
  if (!b) return false;
  const id = b.dataset.solSi ?? b.dataset.solNo;
  const s = se.solicitudes().find((x) => x.id === id);
  if (!s) return true;
  if (b.dataset.solNo) {
    b.disabled = true;
    porAdmin('se_solicitud', { solicitud_id: id, aprobar: false }, 'Solicitud rechazada', s.grupo).then((ok) => { if (!ok) b.disabled = false; });
    return true;
  }
  // Aprobar: se puede retocar antes (nombre, foto y recorte).
  hojaEditor({
    titulo: s.tipo === 'crear' ? 'Aprobar personaje' : 'Aprobar foto', grupo: s.grupo, personaje: s.personaje ?? null,
    nombre: s.nombre ?? s.personaje?.nombre ?? '', imagen: s.imagen, galeria: s.tipo === 'foto' || s.ambito === 'cvj', boton: 'Aprobar',
    alGuardar: (c) => porAdmin('se_solicitud', { solicitud_id: id, aprobar: true, ...c }, 'Solicitud aprobada', s.grupo),
  });
  return true;
}

/** En la pantalla de un grupo: crear (admin) o pedir un personaje que falta. */
export const botonFalta = () => `<button type="button" class="enlace-discreto se-falta" data-se-falta>${icono('mas', { tam: 16, color: 'currentColor' })}${soyAdmin() ? 'Crear un personaje' : '¿Falta alguien? Pídelo'}</button>`;
