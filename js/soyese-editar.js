// "Soy ese": crear personajes y cambiar sus fotos (admin) y pedírselo al admin (los demás).
//  · hojaEditor(): nombre y foto; la foto sale de lo etiquetado del actor, de la obra, de las fotos
//    del actor, de la wiki de Fandom y de IGDB (juegos), de Google, pegada o subida. Se guarda la
//    imagen ENTERA y, aparte, el encuadre { x, y, zoom } (arrastrar y zoom; "Reencuadrar" lo cambia).
//  · solicitudes: htmlSolicitudes() y clicSolicitudes(), en Gestionar grupo y en #…/soyese/solicitudes.
import { icono } from './icons.js';
import { esc, aviso, avatar, tiempoRelativo } from './ui.js';
import { abrirHoja } from './hoja.js';
import { cliente } from './supabase.js';
import { usuarioActual } from './sesion.js';
import { llamarAdmin } from './admin-api.js';
import * as datos from './datos.js';
import * as se from './soyese.js';

const MAX_LADO = 1600; // la original se guarda entera, como mucho a este tamaño
const MAX_ZOOM = 8;
const BUCKET = 'avatares';
export const soyAdmin = () => !!datos.usuario(usuarioActual()?.id)?.es_admin;

const deWiki = (r) => /^https:\/\/static\.wikia/.test(r);
const entera = (r) => /^https:\/\/s4\.anilist\.co/.test(r); // AniList solo tiene un tamaño
const miniatura = (r) => (entera(r) ? r : deWiki(r) ? `${r}/scale-to-width-down/260` : r.startsWith('igdb:') ? `https://images.igdb.com/igdb/image/upload/t_screenshot_med/${r.slice(5)}.jpg` : `https://image.tmdb.org/t/p/w300${r}`);
const grande = (r) => (deWiki(r) || entera(r) ? r : r.startsWith('igdb:') ? `https://images.igdb.com/igdb/image/upload/t_1080p/${r.slice(5)}.jpg` : `https://image.tmdb.org/t/p/w1280${r}`);

/** Sube una imagen propia entera (reducida si es enorme) y devuelve su URL. */
async function subir(archivo) {
  const url = URL.createObjectURL(archivo);
  try {
    const img = await new Promise((ok, mal) => { const i = new Image(); i.onload = () => ok(i); i.onerror = mal; i.src = url; });
    const k = Math.min(1, MAX_LADO / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.naturalWidth * k));
    c.height = Math.max(1, Math.round(img.naturalHeight * k));
    const ctx = c.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, c.width, c.height);
    const aBlob = (t, q) => new Promise((r) => c.toBlob(r, t, q));
    let b = await aBlob('image/webp', 0.88);
    if (b?.type !== 'image/webp') b = await aBlob('image/jpeg', 0.88);
    if (b && b.size > 950000) b = await aBlob(b.type, 0.7);
    if (!b) throw new Error('imagen');
    const sb = await cliente();
    const ruta = `personajes/${crypto.randomUUID()}.${b.type === 'image/webp' ? 'webp' : 'jpg'}`;
    const r = await sb.storage.from(BUCKET).upload(ruta, b, { contentType: b.type, cacheControl: '31536000', upsert: false });
    if (r.error) throw r.error;
    return sb.storage.from(BUCKET).getPublicUrl(ruta).data.publicUrl;
  } finally { URL.revokeObjectURL(url); }
}

/** Encuadre cuadrado sobre la imagen entera, dentro de `cont`. → { valor() } = { x, y, zoom } o null */
function recortador(cont, src, inicial, alFallar) {
  cont.innerHTML = `
    <div class="foto-marco se-marco"><img alt="" draggable="false"></div>
    <label class="foto-zoom"><span>Zoom</span><input type="range" min="1" max="${MAX_ZOOM}" step="0.01" value="${inicial?.zoom ?? 1}" class="deslizador" aria-label="Zoom"></label>
    <p class="ajustes-nota">Arrastra hasta que se vea bien la cara.</p>`;
  const marco = cont.querySelector('.foto-marco');
  const vista = marco.querySelector('img');
  const zoom = cont.querySelector('input');
  // Lo que sobra por cada lado (px) y dónde está la imagen: x, y en % de ese sobrante.
  const s = { W: 0, H: 0, zoom: Number(inicial?.zoom ?? 1), x: Number(inicial?.x ?? 50), y: Number(inicial?.y ?? 18) };
  const tam = () => { const l = marco.clientWidth; const e = (l / Math.min(s.W, s.H)) * s.zoom; return { l, w: s.W * e, h: s.H * e }; };
  const entre = (v) => Math.min(100, Math.max(0, v));
  const pintar = () => {
    if (!s.W) return;
    const { l, w, h } = tam();
    Object.assign(vista.style, { left: '0', top: '0', width: `${w}px`, height: `${h}px`, transform: `translate(${-(w - l) * s.x / 100}px, ${-(h - l) * s.y / 100}px)` });
  };
  vista.onload = () => { s.W = vista.naturalWidth; s.H = vista.naturalHeight; pintar(); };
  vista.onerror = alFallar;
  vista.src = src;
  const mover = (dx, dy) => {
    const { l, w, h } = tam();
    if (w - l > 1) s.x = entre(s.x - (dx / (w - l)) * 100);
    if (h - l > 1) s.y = entre(s.y - (dy / (h - l)) * 100);
    pintar();
  };
  const ampliar = (z) => {
    if (!s.W) return;
    // El centro de lo que se ve no se mueve.
    const a = tam();
    const cx = ((a.w - a.l) * s.x / 100 + a.l / 2) / a.w;
    const cy = ((a.h - a.l) * s.y / 100 + a.l / 2) / a.h;
    s.zoom = Math.min(MAX_ZOOM, Math.max(1, z));
    const b = tam();
    s.x = b.w - b.l > 1 ? entre(((cx * b.w - b.l / 2) / (b.w - b.l)) * 100) : 50;
    s.y = b.h - b.l > 1 ? entre(((cy * b.h - b.l / 2) / (b.h - b.l)) * 100) : 50;
    zoom.value = String(s.zoom);
    pintar();
  };
  zoom.addEventListener('input', () => ampliar(Number(zoom.value)));
  // Un dedo arrastra; dos, zoom.
  const dedos = new Map();
  let dist = 0;
  marco.addEventListener('pointerdown', (e) => { dedos.set(e.pointerId, { x: e.clientX, y: e.clientY }); dist = 0; try { marco.setPointerCapture(e.pointerId); } catch { /* nada */ } });
  marco.addEventListener('pointermove', (e) => {
    const d = dedos.get(e.pointerId);
    if (!d || !s.W) return;
    if (dedos.size === 1) mover(e.clientX - d.x, e.clientY - d.y);
    dedos.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (dedos.size === 2) {
      const [p, q] = [...dedos.values()];
      const n = Math.hypot(p.x - q.x, p.y - q.y);
      if (dist) ampliar(s.zoom * (n / dist));
      dist = n;
    }
  });
  for (const t of ['pointerup', 'pointercancel']) marco.addEventListener(t, (e) => { dedos.delete(e.pointerId); dist = 0; });
  marco.addEventListener('wheel', (e) => { e.preventDefault(); ampliar(s.zoom * (e.deltaY < 0 ? 1.08 : 0.92)); }, { passive: false });
  const red = (v) => Math.round(v * 10) / 10;
  return { valor: () => (s.W ? { x: red(s.x), y: red(s.y), zoom: Math.round(s.zoom * 100) / 100 } : null) };
}

/**
 * Nombre y foto de un personaje. alGuardar({ nombre, foto, encuadre }) → true si ha ido bien (foto:
 * URL nueva, null = quitar la puesta, undefined = no cambia).
 */
function hojaEditor({ titulo, grupo, personaje = null, nombre = '', imagen = null, conNombre = true, galeria = true, boton, nota = '', directo = false, propias = true, alGuardar }) {
  let foto = imagen ?? undefined; // lo que se guardará
  let encuadre;
  let recorte = null;
  let ocupado = false;
  let pegar = null;
  const cvj = se.ambitoDe(grupo) === 'cvj';
  abrirHoja({
    titulo,
    antetitulo: se.nombreGrupo(grupo),
    html: '<div class="rec-hoja se-editor" data-ref="ed"></div>',
    alCerrar() { if (pegar) document.removeEventListener('paste', pegar); },
    alMontar(cuerpo, cerrar) {
      const cont = cuerpo.querySelector('[data-ref="ed"]');
      const google = () => `https://www.google.com/search?tbm=isch&q=${encodeURIComponent(`${nombre || personaje?.nombre || ''} ${personaje?.juegos?.[0]?.nombre ?? se.nombreGrupo(grupo)}`.trim())}`;
      const previa = () => ({ ...(personaje ?? {}), nombre: nombre || personaje?.nombre || '?', ...(foto ? { foto: { url: foto }, encuadre } : foto === null ? { foto: null, encuadre: null } : {}) });
      const inicio = () => {
        recorte = null;
        cont.innerHTML = `
          ${nota ? `<p class="ajustes-nota">${esc(nota)}</p>` : ''}
          <div class="se-editor-foto">${se.foto(previa(), 132)}</div>
          ${conNombre ? `<label class="rec-campo"><span>Nombre</span><input class="psn-input" data-nombre maxlength="80" autocomplete="off" value="${esc(nombre)}"></label>` : ''}
          ${galeria ? `<button type="button" class="boton-secundario neutro" data-a="galeria">${cvj ? 'Imágenes de la wiki y de IGDB' : 'Elegir una imagen'}</button>` : ''}
          ${propias ? `<a class="boton-secundario neutro se-google" data-google href="${esc(google())}" target="_blank" rel="noopener">Buscar en Google ${icono('externo', { tam: 16, color: 'currentColor' })}</a>
          <div class="fila-botones">
            <button type="button" class="boton-secundario neutro" data-a="pegar">Pegar imagen</button>
            <label class="boton-secundario neutro foto-elegir"><input type="file" accept="image/*" data-archivo hidden><span>Subir archivo</span></label>
          </div>` : ''}
          ${foto ? '<button type="button" class="enlace-discreto" data-a="encuadrar">Ajustar el encuadre</button>' : ''}
          ${propias && (foto || (foto === undefined && personaje?.foto && galeria)) ? '<button type="button" class="enlace-discreto" data-a="quitar">Quitar esta foto</button>' : ''}
          <button type="button" class="boton-principal" data-a="guardar">${esc(boton)}</button>`;
      };
      const recortar = (src, valor = null) => {
        foto = src;
        cont.innerHTML = '<div data-ref="rec"></div><div class="fila-botones"><button type="button" class="boton-secundario neutro" data-a="otra">Elegir otra</button><button type="button" class="boton-principal" data-a="usar">Usar esta foto</button></div>';
        recorte = recortador(cont.querySelector('[data-ref="rec"]'), src, valor, () => { aviso('No se ha podido abrir esa imagen'); foto = undefined; inicio(); });
      };
      const conArchivo = async (f) => {
        if (!f || ocupado) return;
        ocupado = true;
        cont.innerHTML = '<p class="ajustes-nota">Subiendo la imagen…</p>';
        try { recortar(await subir(f)); } catch (err) {
          console.warn('[soy ese] foto', err?.message || err);
          aviso('No se ha podido usar esa imagen. Prueba otra.');
          inicio();
        }
        ocupado = false;
      };
      const elegir = async () => {
        cont.innerHTML = '<p class="ajustes-nota">Buscando imágenes…</p><button type="button" class="enlace-discreto" data-a="inicio">Cancelar</button>';
        try {
          const d = await se.imagenesPara(grupo, personaje?.id, nombre);
          if (!cont.isConnected || !cont.querySelector('[data-a="inicio"]')) return;
          const secciones = [['Del personaje · AniList', d.anilist], ['Del personaje · Wiki de Fandom', d.wiki], ['Con el actor etiquetado', d.etiquetadas], [cvj ? 'De IGDB' : 'De la película o serie', d.obra], ['Del actor', d.actor]].filter(([, l]) => l?.length);
          cont.innerHTML = `
            <button type="button" class="enlace-discreto" data-a="inicio">Volver</button>
            ${nota ? `<p class="ajustes-nota">${esc(nota)}</p>` : ''}
            ${secciones.map(([t, l]) => `<span class="campo-titulo">${t} (${l.length})</span><div class="se-galeria">${l.map((r) => `<button type="button" data-img="${esc(r)}"><img src="${esc(miniatura(r))}" alt="" loading="lazy" decoding="async"></button>`).join('')}</div>`).join('')
            || `<p class="ajustes-nota">No hay imágenes.${propias ? ' Búscala en Google o sube una.' : ''}</p>`}`;
        } catch {
          if (cont.isConnected) cont.innerHTML = '<p class="ajustes-nota">No se han podido cargar las imágenes.</p><div class="fila-botones"><button type="button" class="boton-secundario neutro" data-a="inicio">Volver</button><button type="button" class="boton-principal" data-a="galeria">Reintentar</button></div>';
        }
      };
      // Pegar: con el botón o con Ctrl+V.
      pegar = (e) => {
        const f = [...(e.clipboardData?.items ?? [])].find((x) => x.type.startsWith('image/'))?.getAsFile();
        if (f && cont.isConnected) { e.preventDefault(); conArchivo(f); }
      };
      if (propias) document.addEventListener('paste', pegar);
      const delPortapapeles = async () => {
        try {
          for (const it of await navigator.clipboard.read()) {
            const t = it.types.find((x) => x.startsWith('image/'));
            if (t) { await conArchivo(await it.getType(t)); return; }
          }
          aviso('No hay ninguna imagen copiada');
        } catch { aviso('El navegador no deja leer lo copiado. Prueba con Ctrl+V o «Subir archivo».'); }
      };
      cont.addEventListener('input', (e) => {
        if (!e.target.matches('[data-nombre]')) return;
        nombre = e.target.value;
        cont.querySelector('[data-google]')?.setAttribute('href', google());
      });
      cont.addEventListener('change', (e) => { if (e.target.matches('[data-archivo]')) conArchivo(e.target.files?.[0]); });
      cont.addEventListener('click', async (e) => {
        const im = e.target.closest('[data-img]');
        if (im) { recortar(grande(im.dataset.img)); return; }
        const b = e.target.closest('[data-a]');
        if (!b || ocupado) return;
        const a = b.dataset.a;
        if (a === 'inicio') inicio();
        else if (a === 'otra') { foto = imagen ?? undefined; inicio(); }
        else if (a === 'galeria') elegir();
        else if (a === 'pegar') delPortapapeles();
        else if (a === 'encuadrar') recortar(foto, encuadre);
        else if (a === 'quitar') { foto = personaje?.foto && galeria ? null : undefined; encuadre = undefined; inicio(); }
        else if (a === 'usar') {
          encuadre = recorte?.valor() ?? undefined;
          if (!encuadre) { aviso('Espera a que cargue la imagen'); return; }
          inicio();
        } else if (a === 'guardar') {
          const n = nombre.replace(/\s+/g, ' ').trim();
          if (conNombre && !n) { aviso('Escribe un nombre'); return; }
          ocupado = true;
          b.disabled = true;
          const ok = await alGuardar({ nombre: conNombre ? n : undefined, foto, encuadre: foto ? encuadre : undefined });
          ocupado = false;
          if (ok) cerrar(); else b.disabled = false;
        }
      });
      inicio();
      if (directo) elegir();
    },
  });
}

const trasCambiar = async (grupo) => {
  await Promise.all([se.refrescarTodo(grupo), datos.refrescar()]);
  window.dispatchEvent(new Event('cvj:soyese'));
};
async function porAdmin(accion, extra, hecho, grupo) {
  const r = await llamarAdmin(accion, extra);
  if (!r.ok) { aviso(r.error ?? 'No se ha podido guardar'); return false; }
  aviso(typeof hecho === 'function' ? hecho(r) : hecho);
  await trasCambiar(grupo);
  return true;
}

/** Admin: cambiar un personaje o crear uno nuevo. */
export const editarPersonaje = (p) => hojaEditor({
  titulo: 'Cambiar personaje', grupo: p.grupo, personaje: p, nombre: p.nombre, boton: 'Guardar',
  alGuardar: (c) => porAdmin('se_personaje', { personaje_id: p.id, ...c }, 'Personaje guardado', p.grupo),
});
export const ponerFoto = (p) => hojaEditor({
  titulo: `Foto de ${p.nombre}`, grupo: p.grupo, personaje: p, conNombre: false, boton: 'Guardar', directo: true,
  alGuardar: (c) => (c.foto === undefined ? Promise.resolve(true) : porAdmin('se_personaje', { personaje_id: p.id, foto: c.foto, encuadre: c.encuadre }, 'Foto guardada', p.grupo)),
});
/** Cualquiera: elegir entre las imágenes de la app (nada propio). */
export const cambiarFoto = (p) => (soyAdmin() ? ponerFoto(p) : hojaEditor({
  titulo: `Foto de ${p.nombre}`, grupo: p.grupo, personaje: p, conNombre: false, boton: 'Guardar', directo: true, propias: false,
  nota: 'Elige una imagen en la que se vea bien al personaje',
  alGuardar: async (c) => {
    if (!c.foto) return true;
    try { await se.cambiarFoto(p, c.foto, c.encuadre); aviso('Foto cambiada'); return true; } catch (e) { aviso(e.message); return false; }
  },
}));
/** Mover o ampliar la foto que ya tiene, sin cambiarla. */
export function reencuadrar(p) {
  const src = se.urlOriginal(p);
  if (!src) return;
  abrirHoja({
    titulo: 'Reencuadrar',
    antetitulo: p.nombre,
    html: '<div class="rec-hoja"><div data-ref="rec"></div><button type="button" class="boton-principal" data-a="guardar">Guardar encuadre</button></div>',
    alMontar(cuerpo, cerrar) {
      const r = recortador(cuerpo.querySelector('[data-ref="rec"]'), src, p.encuadre, () => aviso('No se ha podido abrir la foto'));
      cuerpo.querySelector('[data-a="guardar"]').addEventListener('click', async (e) => {
        const encuadre = r.valor();
        if (!encuadre) return;
        const b = e.currentTarget;
        b.disabled = true;
        if (soyAdmin()) { if (await porAdmin('se_personaje', { personaje_id: p.id, encuadre }, 'Encuadre guardado', p.grupo)) cerrar(); else b.disabled = false; return; }
        try { await se.cambiarFoto(p, null, encuadre); aviso('Encuadre guardado'); cerrar(); } catch (err) { aviso(err.message); b.disabled = false; }
      });
    },
  });
}
export const crearPersonaje = (grupo, nombre = '') => hojaEditor({
  titulo: 'Crear personaje', grupo, nombre, boton: 'Crear', galeria: se.ambitoDe(grupo) === 'cvj',
  nota: se.ambitoDe(grupo) === 'cvj' ? '' : 'Para elegir entre las imágenes de la película o serie, créalo primero y luego cámbiale la foto.',
  alGuardar: async (c) => {
    const ok = await porAdmin('se_personaje', { grupo, ...c }, 'Personaje creado', grupo);
    if (ok && !c.foto && se.ambitoDe(grupo) === 'cvj') se.buscarFotos(grupo).then(() => se.refrescarTodo(grupo)).catch(() => {});
    return ok;
  },
});

// ---------------------------------------------------------------------------
// Solicitudes
// ---------------------------------------------------------------------------
const enviar = async (cuerpo) => {
  try { await se.solicitar({ p_usuario: usuarioActual().id, p_personaje: null, p_nombre: null, p_imagen: null, ...cuerpo }); aviso('Solicitud enviada'); return true; } catch (e) { aviso(e.message); return false; }
};
export const pedirPersonaje = (grupo, nombre = '') => hojaEditor({
  titulo: 'Pedir un personaje', grupo, nombre, boton: 'Enviar solicitud', galeria: false, nota: 'El admin lo revisa y lo crea. La imagen es opcional.',
  alGuardar: (c) => enviar({ p_tipo: 'crear', p_grupo: grupo, p_nombre: c.nombre, p_imagen: c.foto ?? null }),
});

// Lo que el admin lleva marcado en cada petición de ser más de uno (por defecto, todos y sin permiso).
const sinMarcar = new Map(); // solicitud → Set de personajes que no
const conPermiso = new Set();
const libre = (p) => !p.oculto && !se.dePersonaje(p.id).length;
const marcados = (s) => se.pedidos(s).filter((p) => libre(p) && !sinMarcar.get(s.id)?.has(p.id));
const textoAprobar = (s) => {
  const n = marcados(s).length;
  const de = se.pedidos(s).length;
  return de === 1 ? 'Aprobar' : n === de ? `Aprobar los ${n}` : n ? `Aprobar ${n} de ${de}` : 'Aprobar';
};
function htmlElegidos(s) {
  const l = se.pedidos(s);
  const u = datos.usuario(s.de);
  return `
    ${l.length > 1 || l.some((p) => !libre(p)) ? `<div class="se-casillas">${l.map((p) => {
      const due = se.dePersonaje(p.id).map((a) => datos.usuario(a.usuario_id)?.nombre).filter(Boolean);
      return `<label class="se-casilla"><input type="checkbox" data-sol-pj="${esc(p.id)}" data-sol="${esc(s.id)}"${!libre(p) ? ' disabled' : sinMarcar.get(s.id)?.has(p.id) ? '' : ' checked'}>${se.foto(p, 40, 'alta')}<span>${esc(p.nombre)}${libre(p) ? '' : `<small>${due.length ? `Ya es de ${esc(due.join(' y '))}` : 'Ya no está'}</small>`}</span></label>`;
    }).join('')}</div>` : ''}
    ${se.sinPedir(s.de, s.grupo) ? '' : `<label class="se-casilla"><input type="checkbox" data-sol-permiso="${esc(s.id)}"${conPermiso.has(s.id) ? ' checked' : ''}><span>Dejarle elegir más en esta saga sin pedir permiso<small>${esc(u?.nombre ?? '')} podrá coger personajes libres por su cuenta</small></span></label>`}`;
}

/** Las pendientes (admin). ambito: 'cvj', 'cp' o null = todas. */
export function htmlSolicitudes(ambito = null) {
  return se.solicitudes(ambito).map((s) => {
    const u = datos.usuario(s.de);
    const ya = s.tipo === 'segundo' ? se.mias(s.de, s.grupo).map((a) => a.personaje.nombre).join(' y ') : '';
    const varios = se.pedidos(s).length;
    const que = s.tipo === 'segundo' ? `Ya es <strong>${esc(ya || 'nadie')}</strong> y pide ser también ${varios > 1 ? `<strong>${varios} más</strong>` : `<strong>${esc(s.personaje?.nombre ?? '')}</strong>`}` : s.tipo === 'crear' ? `Crear a <strong>${esc(s.nombre)}</strong>` : `Cambiar la foto de <strong>${esc(s.personaje?.nombre ?? '')}</strong>`;
    return `
      <div class="se-solicitud" data-k="sol-${esc(s.id)}">
        <div class="se-linea">
          ${s.imagen || s.personaje ? se.foto(s.imagen ? { nombre: s.nombre ?? s.personaje?.nombre, foto: { url: s.imagen } } : s.personaje, 64) : se.foto({ nombre: s.nombre }, 64)}
          <span><span>${que}</span><small>${s.ambito === 'cp' ? 'CP' : 'CVJ'} · ${esc(se.nombreGrupo(s.grupo))}</small><small>${esc(u?.nombre ?? '')}, ${esc(tiempoRelativo(s.creado_en).toLowerCase())}${s.tipo === 'foto' ? (s.imagen ? ' · con imagen' : ' · sin imagen') : ''}</small></span>
          ${u ? avatar(u, 32) : ''}
        </div>
        ${s.tipo === 'segundo' ? htmlElegidos(s) : ''}
        <div class="fila-botones">
          <button type="button" class="boton-secundario neutro boton-pequeno" data-sol-no="${esc(s.id)}">${varios > 1 ? 'Ninguno' : 'Rechazar'}</button>
          <button type="button" class="boton-principal boton-pequeno" data-sol-si="${esc(s.id)}"${s.tipo === 'segundo' && !marcados(s).length ? ' disabled' : ''}>${s.tipo === 'segundo' ? textoAprobar(s) : 'Revisar y aprobar'}</button>
        </div>
      </div>`;
  }).join('');
}
/** Permisos abiertos (admin): los de una saga o, sin ella, todos. */
export function htmlPermisos(grupo = null) {
  return se.permisos(grupo).map((p) => {
    const u = datos.usuario(p.usuario_id);
    return `
      <div class="se-linea" data-k="perm-${esc(p.grupo)}-${esc(p.usuario_id)}">
        ${avatar(u, 32)}
        <span><strong>${esc(u?.nombre ?? '')}</strong><small>${grupo ? 'Elige más personajes sin pedirlo' : esc(se.nombreGrupo(p.grupo))}</small></span>
        <button type="button" class="se-boton" data-perm-quitar="${esc(p.usuario_id)}" data-grupo="${esc(p.grupo)}">Quitar</button>
      </div>`;
  }).join('');
}
function quitarPermiso(uid, grupo) {
  const u = datos.usuario(uid);
  abrirHoja({
    titulo: `¿Quitar el permiso a ${u?.nombre ?? ''}?`,
    antetitulo: se.nombreGrupo(grupo),
    html: '<div class="rec-hoja"><p class="ajustes-nota">Conserva los personajes que ya tiene. Para ser alguno más, volverá a pedirlo.</p><div class="fila-botones"><button type="button" class="boton-secundario neutro" data-r="no">Cancelar</button><button type="button" class="boton-secundario peligro" data-r="si">Quitar</button></div></div>',
    alMontar(cuerpo, cerrar) {
      cuerpo.addEventListener('click', (e) => {
        const b = e.target.closest('[data-r]');
        if (!b) return;
        cerrar(true);
        if (b.dataset.r === 'si') porAdmin('se_permiso_quitar', { usuario_id: uid, grupo }, 'Permiso quitado', grupo);
      });
    },
  });
}
/** Sección de Gestionar grupo. */
export function bloqueSolicitudes() {
  const h = htmlSolicitudes();
  const p = htmlPermisos();
  return `${h ? `<section class="ajustes-bloque"><span class="campo-titulo">Solicitudes de personajes</span>${h}</section>` : ''}${p ? `<section class="ajustes-bloque"><span class="campo-titulo">Permisos abiertos en Soy ese</span><p class="ajustes-nota">Eligen más personajes libres de esa saga sin pedirlo.</p>${p}</section>` : ''}`;
}
/** true si el clic era suyo. */
export function clicSolicitudes(e) {
  const qp = e.target.closest?.('[data-perm-quitar]');
  if (qp) { quitarPermiso(qp.dataset.permQuitar, qp.dataset.grupo); return true; }
  const c = e.target.closest?.('.se-casilla');
  if (c) { // el clic en el texto llega otra vez, ya en la casilla
    const x = e.target.matches('input') ? e.target : null;
    if (x?.dataset.solPermiso) conPermiso[x.checked ? 'add' : 'delete'](x.dataset.solPermiso);
    const sol = x?.dataset.solPj ? se.solicitudes().find((y) => y.id === x.dataset.sol) : null;
    if (sol) {
      const no = sinMarcar.get(sol.id) ?? new Set();
      no[x.checked ? 'delete' : 'add'](x.dataset.solPj);
      sinMarcar.set(sol.id, no);
      const si = c.closest('.se-solicitud')?.querySelector('[data-sol-si]');
      if (si) { si.textContent = textoAprobar(sol); si.disabled = !marcados(sol).length; }
    }
    return true;
  }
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
  if (s.tipo === 'segundo') {
    b.disabled = true;
    porAdmin('se_solicitud', { solicitud_id: id, aprobar: true, personajes: marcados(s).map((p) => p.id), permiso: conPermiso.has(id) },
      (r) => `Aprobado: también es ${r.puestos ?? ''}${r.fuera ? `. Se queda fuera ${r.fuera}` : ''}`, s.grupo).then((ok) => { if (!ok) b.disabled = false; });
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

/** La wiki de Fandom de la que salen los personajes y las fotos de una saga de juegos. */
const wikiDe = (grupo) => se.grupo(grupo)?.wikis?.[0] ?? '';
/** En la pantalla de un grupo: crear (admin) o pedir un personaje que falta y, en juegos, las fotos. */
export const botonFalta = (grupo) => `
  <div class="se-extra">
    <button type="button" class="enlace-discreto se-falta" data-se-falta>${icono('mas', { tam: 16, color: 'currentColor' })}${se.ambitoDe(grupo) === 'cvj' || soyAdmin() ? 'Añadir un personaje' : '¿Falta alguien? Pídelo'}</button>
    ${soyAdmin() && se.ambitoDe(grupo) === 'cvj' ? `<button type="button" class="enlace-discreto se-falta" data-se-completar>${icono('imagen', { tam: 16, color: 'currentColor' })}Completar fotos de la saga</button>` : ''}
    ${soyAdmin() ? `
      ${parecidos(grupo).length ? `<button type="button" class="enlace-discreto se-falta" data-se-duplicados>${icono('fusionar', { tam: 16, color: 'currentColor' })}Posibles duplicados (${parecidos(grupo).length})</button>` : ''}
      <button type="button" class="enlace-discreto se-falta" data-se-reimportar>${icono('recargar', { tam: 16, color: 'currentColor' })}Reimportar personajes</button>
      ${se.ambitoDe(grupo) === 'cvj' ? `<p class="se-wiki-linea">Wiki: ${wikiDe(grupo) ? `<a href="https://${esc(wikiDe(grupo))}" target="_blank" rel="noopener">${esc(wikiDe(grupo))}</a>` : 'ninguna'} · <button type="button" class="enlace-discreto" data-se-wiki>Cambiar</button></p>` : ''}` : ''}
  </div>`;

// ---------------------------------------------------------------------------
// Buscar en todas las fuentes (videojuegos): en la lista de la saga y en "Añadir personajes"
// ---------------------------------------------------------------------------
const aprox = (a, b) => a === b || (a.length >= 3 && b.startsWith(a)) || (Math.min(a.length, b.length) >= 4 && letras(a, b) >= (a.length >= 8 ? 0.74 : 0.79));
/** ¿Encaja lo escrito con este personaje? (nombre, otros nombres y actor; parcial, con títulos o erratas) */
export function encaja(q, p) {
  const w = palabras(q).length ? palabras(q) : limpia(q).split(' ').filter(Boolean);
  if (!w.length) return true;
  return [p.nombre, p.actor, ...(p.buscable ?? []), ...(p.alias ?? []).filter((a) => !/^(igdb|fandom):/.test(a))].filter(Boolean).some((n) => {
    if (limpia(n).includes(limpia(q))) return true;
    const x = limpia(n).split(' ');
    // Con "de Siwa", "of Siwa"…: basta con que case más de la mitad de lo que se escribe.
    return w.filter((a) => x.some((b) => aprox(a, b))).length / w.length > 0.5;
  });
}

/** Búsqueda en vivo. alCambiar: repintar. → { buscar(texto), html(), clic(e), ya() } */
export function buscadorEnVivo(grupo, alCambiar) {
  let reloj = 0;
  let turno = 0;
  let s = { texto: '', cargando: false, error: false, res: null };
  const anadiendo = new Set();
  const refDe = (fuente, x) => (fuente === 'igdb' ? { fuente: 'igdb', id: x.id } : { fuente: 'fandom', host: x.host, titulo: x.titulo });
  const lanzar = async (texto) => {
    const mio = ++turno;
    try {
      const res = await se.buscar(grupo, texto);
      if (mio === turno) { s = { texto, cargando: false, error: false, res }; alCambiar(); }
    } catch { if (mio === turno) { s = { texto, cargando: false, error: true, res: null }; alCambiar(); } }
  };
  const FUENTES = [['igdb', 'IGDB'], ['fandom', 'Wiki de Fandom'], ['es', 'Wiki de Fandom en español']];
  return {
    buscar(texto) {
      const t = texto.trim();
      clearTimeout(reloj);
      turno++;
      if (t.length < 2) { s = { texto: '', cargando: false, error: false, res: null }; return; }
      s = { ...s, texto: t, cargando: true, error: false };
      reloj = setTimeout(() => lanzar(t), 450);
    },
    /** Los ya importados que la búsqueda reconoce (por otro nombre, en otro idioma…). */
    ya: () => s.res?.ya ?? [],
    cargando: () => s.cargando,
    hay: () => FUENTES.some(([f]) => s.res?.[f]?.length),
    html() {
      if (!s.texto) return '';
      const l = FUENTES.filter(([f]) => s.res?.[f]?.length);
      return `
        <div class="se-vivo" data-k="se-vivo">
          ${l.map(([f, t]) => `
            <span class="campo-titulo">${t}</span>
            ${s.res[f].map((x, i) => {
              const k = `${f}:${i}`;
              return `
                <div class="se-linea" data-k="v-${esc(k)}-${esc(x.nombre)}">
                  ${se.fotoDe(x, 56)}
                  <span><strong>${esc(x.nombre)}</strong><small>${esc((x.juegos ?? []).join(', ') || se.nombreGrupo(grupo))}</small></span>
                  <button type="button" class="boton-secundario boton-pequeno" data-vivo="${esc(k)}"${anadiendo.has(k) ? ' disabled' : ''}>${anadiendo.has(k) ? 'Añadiendo…' : 'Añadir'}</button>
                </div>`;
            }).join('')}`).join('')}
          ${s.cargando ? '<p class="ajustes-nota">Buscando en IGDB y en las wikis…</p>' : s.error ? '<p class="ajustes-nota">No se ha podido buscar fuera. <button type="button" class="enlace-discreto" data-vivo-otra>Reintentar</button></p>'
            : s.res && !l.length ? `<p class="ajustes-nota">${s.res.ya?.length ? 'No hay nadie más con ese nombre en las otras fuentes.' : 'No está en IGDB ni en las wikis de esta saga.'}</p>` : ''}
        </div>`;
    },
    /** true si el clic era suyo. */
    clic(e) {
      if (e.target.closest('[data-vivo-otra]')) { s = { ...s, cargando: true, error: false }; alCambiar(); lanzar(s.texto); return true; }
      const b = e.target.closest('[data-vivo]');
      if (!b) return false;
      const [f, i] = b.dataset.vivo.split(':');
      const x = s.res?.[f]?.[Number(i)];
      if (!x || anadiendo.has(b.dataset.vivo)) return true;
      anadiendo.add(b.dataset.vivo);
      alCambiar();
      se.anadir(grupo, refDe(f, x)).then(async (r) => {
        await trasCambiar(grupo);
        // Fuera de los resultados: ya está en la lista.
        s.res = { ...s.res, [f]: s.res[f].filter((y) => y !== x), ya: [...(s.res.ya ?? []), r.id] };
        aviso(`${x.nombre}: ${r.nuevo ? 'añadido' : 'ya estaba'}`);
      }).catch((err) => aviso(err.message || 'No se ha podido añadir')).finally(() => { anadiendo.clear(); alCambiar(); });
      return true;
    },
  };
}

/** Falta alguien: en juegos, se busca en todas las fuentes; si no está en ninguna, a mano (admin) o solicitud. */
export function faltaPersonaje(grupo, texto = '') {
  const admin = soyAdmin();
  const aMano = (n) => (admin ? crearPersonaje(grupo, n) : pedirPersonaje(grupo, n));
  if (se.ambitoDe(grupo) === 'cp') { aMano(''); return; }
  let q = texto;
  abrirHoja({
    titulo: 'Añadir personajes',
    antetitulo: se.nombreGrupo(grupo),
    html: `
      <div class="rec-hoja">
        <input type="search" class="psn-input" data-q placeholder="Nombre del personaje" autocomplete="off" value="${esc(q)}">
        <div data-ref="res"></div>
        <button type="button" class="enlace-discreto" data-a="mano"></button>
      </div>`,
    alMontar(cuerpo, cerrar) {
      const res = cuerpo.querySelector('[data-ref="res"]');
      const pintar = () => {
        if (!cuerpo.isConnected) return;
        const ids = new Set(vivo.ya());
        const estan = q.trim().length > 1 ? (se.personajes(grupo) ?? []).filter((p) => ids.has(p.id) || encaja(q, p)).slice(0, 8) : [];
        res.innerHTML = q.trim().length < 2 ? '<p class="ajustes-nota">Escribe un nombre, en español o en inglés. Se busca en IGDB y en las wikis.</p>' : `
          ${estan.length ? `<span class="campo-titulo">Ya en la lista</span>${estan.map((p) => `<div class="se-linea">${se.foto(p, 48)}<span><strong>${esc(p.nombre)}</strong></span></div>`).join('')}` : ''}
          ${vivo.html()}`;
        cuerpo.querySelector('[data-a="mano"]').textContent = admin ? 'No está en ninguna: crearlo a mano' : 'No está en ninguna: pedírselo al admin';
      };
      const vivo = buscadorEnVivo(grupo, pintar);
      cuerpo.addEventListener('input', (e) => { if (e.target.matches('[data-q]')) { q = e.target.value; vivo.buscar(q); pintar(); } });
      cuerpo.addEventListener('click', (e) => {
        if (vivo.clic(e)) return;
        if (e.target.closest('[data-a="mano"]')) { cerrar(true); setTimeout(() => aMano(q.trim()), 220); }
      });
      if (q) vivo.buscar(q);
      pintar();
    },
  });
}

/** Admin: una foto candidata para cada personaje sin foto; aceptar o descartar de un toque. */
export function completarFotos(grupo) {
  abrirHoja({
    titulo: 'Completar fotos',
    antetitulo: se.nombreGrupo(grupo),
    html: '<div class="rec-hoja" data-ref="cf"><p class="ajustes-nota">Buscando en las wikis de Fandom… Puede tardar un poco.</p></div>',
    alMontar(cuerpo) {
      const cont = cuerpo.querySelector('[data-ref="cf"]');
      let lista = [];
      const pintar = () => {
        cont.innerHTML = lista.length ? `
          <p class="ajustes-nota">${lista.length === 1 ? '1 foto' : `${lista.length} fotos`} por revisar. Debajo de cada una, la página de donde sale.</p>
          <div class="se-rejilla">${lista.map((x) => `
            <div class="se-carta" data-id="${esc(x.id)}">
              ${se.foto({ nombre: x.nombre, foto: { url: x.url }, encuadre: x.encuadre }, 100)}
              <strong>${esc(x.nombre)}</strong><small class="libre">${esc(x.titulo)}</small>
              <span class="se-si-no"><button type="button" data-no aria-label="Descartar">${icono('cerrar', { tam: 18, color: 'currentColor' })}</button><button type="button" class="si" data-si aria-label="Aceptar">${icono('hecho', { tam: 18, color: 'currentColor' })}</button></span>
            </div>`).join('')}</div>
          ${lista.length > 1 ? '<button type="button" class="boton-principal" data-todas>Aceptar todas</button>' : ''}`
          : '<p class="ajustes-nota">Nada por revisar. Para los que falten, toca el personaje y elige «Cambiar foto o nombre».</p>';
      };
      const guardar = (x) => llamarAdmin('se_personaje', { personaje_id: x.id, foto: x.url, encuadre: x.encuadre });
      const buscar = () => se.candidatas(grupo).then((d) => { lista = d.lista ?? []; if (cont.isConnected) pintar(); })
        .catch(() => { if (cont.isConnected) cont.innerHTML = '<p class="ajustes-nota">No se ha podido buscar. <button type="button" class="enlace-discreto" data-otra>Reintentar</button></p>'; });
      buscar();
      cont.addEventListener('click', async (e) => {
        if (e.target.closest('[data-otra]')) { cont.innerHTML = '<p class="ajustes-nota">Buscando…</p>'; buscar(); return; }
        const todas = e.target.closest('[data-todas]');
        if (todas) {
          todas.disabled = true;
          todas.textContent = 'Guardando…';
          const quedan = [];
          for (const x of lista) if (!(await guardar(x)).ok) quedan.push(x);
          lista = quedan;
          pintar();
          trasCambiar(grupo);
          return;
        }
        const c = e.target.closest('[data-id]');
        const si = e.target.closest('[data-si]');
        if (!c || !(si || e.target.closest('[data-no]'))) return;
        const x = lista.find((y) => y.id === c.dataset.id);
        lista = lista.filter((y) => y !== x);
        pintar();
        if (!si) return;
        const r = await guardar(x);
        if (!r.ok) { aviso(r.error ?? 'No se ha podido guardar'); lista = [x, ...lista]; pintar(); } else trasCambiar(grupo);
      });
    },
  });
}

// ---------------------------------------------------------------------------
// Gestión de personajes (admin): eliminar, fusionar, posibles duplicados y reimportar
// ---------------------------------------------------------------------------
const gente = (ids) => [...new Set(ids)].map((x) => datos.usuario(x)?.nombre).filter(Boolean).join(', ');

export function eliminar(p) {
  const u = se.usos(p.id);
  const afecta = [
    u.tienen.length ? `Lo ${u.tienen.length === 1 ? 'tiene' : 'tienen'}: ${gente(u.tienen.map((a) => a.usuario_id))}.` : '',
    u.propuestas.length ? `Hay ${u.propuestas.length === 1 ? 'una propuesta' : `${u.propuestas.length} propuestas`} sin responder.` : '',
  ].filter(Boolean).join(' ');
  abrirHoja({
    titulo: `¿Eliminar a ${p.nombre}?`,
    antetitulo: se.nombreGrupo(p.grupo),
    html: `
      <div class="rec-hoja">
        <p class="ajustes-nota">${afecta ? `${esc(afecta)} Se quedarán sin él y se les avisará.` : 'Nadie lo tiene ni se lo han propuesto a nadie.'} Si vino de IGDB o TMDB, queda oculto: se puede recuperar al reimportar.</p>
        <div class="fila-botones"><button type="button" class="boton-secundario neutro" data-cerrar>Cancelar</button><button type="button" class="boton-secundario peligro" data-a="si">Eliminar</button></div>
      </div>`,
    alMontar(cuerpo, cerrar) {
      cuerpo.querySelector('[data-a="si"]').addEventListener('click', async (e) => {
        const b = e.currentTarget;
        b.disabled = true;
        if (await porAdmin('se_eliminar', { personaje_id: p.id }, `${p.nombre}: eliminado`, p.grupo)) cerrar(); else b.disabled = false;
      });
    },
  });
}

/** Elegir con quién fusionar: los más parecidos, primero. */
export function elegirFusion(p) {
  const todos = (se.personajes(p.grupo) ?? []).filter((x) => x.id !== p.id);
  let q = '';
  abrirHoja({
    titulo: '¿Con quién?',
    antetitulo: `Fusionar ${p.nombre}`,
    html: '<div class="rec-hoja"><input type="search" class="psn-input" data-q placeholder="Buscar personaje" autocomplete="off"><div class="se-wiki" data-ref="l"></div></div>',
    alMontar(cuerpo, cerrar) {
      const pintar = () => {
        const l = todos.filter((x) => !q || limpia(x.nombre).includes(limpia(q))).sort((a, b) => parecido(b.nombre, p.nombre) - parecido(a.nombre, p.nombre)).slice(0, 60);
        cuerpo.querySelector('[data-ref="l"]').innerHTML = l.map((x) => `<button type="button" class="rec-persona" data-id="${esc(x.id)}">${se.foto(x, 44)}<span class="rec-texto"><strong>${esc(x.nombre)}</strong>${x.actor ? `<small>${esc(x.actor)}</small>` : ''}</span></button>`).join('') || '<p class="ajustes-nota">Nadie con ese nombre.</p>';
      };
      cuerpo.addEventListener('input', (e) => { if (e.target.matches('[data-q]')) { q = e.target.value.trim(); pintar(); } });
      cuerpo.addEventListener('click', (e) => {
        const b = e.target.closest('[data-id]');
        if (!b) return;
        cerrar(true);
        setTimeout(() => fusionar(p, todos.find((x) => x.id === b.dataset.id)), 220);
      });
      pintar();
    },
  });
}

/** Cuál se queda y con qué foto. */
export function fusionar(a, b, alTerminar = null) {
  let queda = a.id;
  // De salida, la foto del que la tenga.
  let deFoto = se.hayFoto(a) || !se.hayFoto(b) ? a.id : b.id;
  abrirHoja({
    titulo: 'Fusionar personajes',
    antetitulo: se.nombreGrupo(a.grupo),
    html: '<div class="rec-hoja" data-ref="f"></div>',
    alMontar(cuerpo, cerrar) {
      const cont = cuerpo.querySelector('[data-ref="f"]');
      const opcion = (x, que, on) => `<button type="button" class="rec-persona" data-${que}="${esc(x.id)}" aria-pressed="${on}">${se.foto(x, 64)}<span class="rec-texto"><strong>${esc(x.nombre)}</strong></span><i class="rec-check" aria-hidden="true">${icono('hecho', { tam: 16, color: 'currentColor' })}</i></button>`;
      const pintar = () => {
        const tienen = [a, b].map((x) => se.usos(x.id).tienen.map((y) => y.usuario_id));
        const choca = tienen[0].length && tienen[1].length && gente(tienen[0]) !== gente(tienen[1]);
        cont.innerHTML = `
          <span class="campo-titulo">¿Cuál se queda?</span>${opcion(a, 'queda', queda === a.id)}${opcion(b, 'queda', queda === b.id)}
          <span class="campo-titulo">¿Con qué foto?</span>${opcion(a, 'foto', deFoto === a.id)}${opcion(b, 'foto', deFoto === b.id)}
          <p class="ajustes-nota">${choca ? `${esc(gente([...tienen[0], ...tienen[1]]))} quedarán en disputa por él. ` : 'Quien tuviera cualquiera de los dos tendrá el que se queda. '}No se puede deshacer.</p>
          <button type="button" class="boton-principal" data-a="si">Fusionar</button>`;
      };
      pintar();
      cont.addEventListener('click', async (e) => {
        const q = e.target.closest('[data-queda]');
        if (q) { queda = q.dataset.queda; pintar(); return; }
        const f = e.target.closest('[data-foto]');
        if (f) { deFoto = f.dataset.foto; pintar(); return; }
        const s = e.target.closest('[data-a="si"]');
        if (!s) return;
        s.disabled = true;
        if (await porAdmin('se_fusionar', { queda, sobra: queda === a.id ? b.id : a.id, foto_de: deFoto }, 'Fusionados', a.grupo)) { cerrar(true); alTerminar?.(); } else s.disabled = false;
      });
    },
  });
}

// --- Posibles duplicados: nombres parecidos (solo se sugieren) --------------------
const limpia = (t) => String(t ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const TITULOS = new Set(['the', 'dr', 'mr', 'mrs', 'ms', 'sir', 'lord', 'lady', 'captain', 'general', 'detective', 'agent', 'don', 'king', 'queen', 'young', 'old']);
const palabras = (t) => limpia(t).split(' ').filter((x) => x.length > 1 && !TITULOS.has(x));
function letras(a, b) {
  let previa = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const fila = [i];
    for (let j = 1; j <= b.length; j++) fila[j] = Math.min(previa[j] + 1, fila[j - 1] + 1, previa[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    previa = fila;
  }
  return 1 - previa[b.length] / Math.max(1, a.length, b.length);
}
/** De 0 a 1. "Vito" y "Vito Scaletta": 0,9 (uno contiene al otro). */
function parecido(a, b) {
  const x = palabras(a);
  const y = palabras(b);
  if (!x.length || !y.length) return 0;
  const [corto, largo] = x.length <= y.length ? [x, y] : [y, x];
  return Math.max(corto.every((w) => largo.includes(w)) ? 0.9 : 0, letras(x.join(' '), y.join(' ')));
}
const memoria = new Map(); // grupo → { clave, lista }
export function parecidos(grupo) {
  const l = se.personajes(grupo) ?? [];
  const no = new Set(se.grupo(grupo)?.distintos ?? []);
  const clave = `${l.map((p) => p.id + p.nombre).join()}#${no.size}`;
  const m = memoria.get(grupo);
  if (m?.clave === clave) return m.lista;
  // Un nombre suelto que encaja con varios ("John") no dice nada.
  const encajan = (p) => l.filter((x) => x !== p && palabras(p.nombre).length === 1 && palabras(x.nombre).includes(palabras(p.nombre)[0])).length;
  const lista = [];
  for (let i = 0; i < l.length; i++) {
    for (let j = i + 1; j < l.length; j++) {
      const n = parecido(l[i].nombre, l[j].nombre);
      if (n < 0.84 || no.has(`${l[i].id}|${l[j].id}`) || no.has(`${l[j].id}|${l[i].id}`)) continue;
      if (encajan(l[i]) > 1 || encajan(l[j]) > 1) continue;
      // Números o letras distintos al final ("Soldado 1" y "Soldado 2"): no son el mismo.
      if (l[i].nombre.replace(/\D/g, '') !== l[j].nombre.replace(/\D/g, '')) continue;
      lista.push({ a: l[i], b: l[j], n });
    }
  }
  lista.sort((x, y) => y.n - x.n);
  memoria.set(grupo, { clave, lista: lista.slice(0, 40) });
  return memoria.get(grupo).lista;
}
export function duplicados(grupo) {
  abrirHoja({
    titulo: 'Posibles duplicados',
    antetitulo: se.nombreGrupo(grupo),
    html: '<div class="rec-hoja" data-ref="d"></div>',
    alMontar(cuerpo, cerrar) {
      const cont = cuerpo.querySelector('[data-ref="d"]');
      const pintar = () => {
        cont.innerHTML = parecidos(grupo).map(({ a, b }) => `
          <div class="se-solicitud" data-par="${esc(`${a.id}|${b.id}`)}">
            <div class="se-linea">${se.foto(a, 52)}<span><strong>${esc(a.nombre)}</strong><small>y</small><strong>${esc(b.nombre)}</strong></span>${se.foto(b, 52)}</div>
            <div class="fila-botones"><button type="button" class="boton-secundario neutro boton-pequeno" data-a="no">No son el mismo</button><button type="button" class="boton-principal boton-pequeno" data-a="si">Fusionar…</button></div>
          </div>`).join('') || '<p class="ajustes-nota">No queda ninguno por revisar.</p>';
      };
      pintar();
      cont.addEventListener('click', async (e) => {
        const bt = e.target.closest('[data-a]');
        if (!bt) return;
        const par = bt.closest('[data-par]').dataset.par;
        const x = parecidos(grupo).find(({ a, b }) => `${a.id}|${b.id}` === par);
        if (!x) return;
        if (bt.dataset.a === 'si') { cerrar(true); setTimeout(() => fusionar(x.a, x.b, () => { if (parecidos(grupo).length) setTimeout(() => duplicados(grupo), 250); }), 220); return; }
        bt.disabled = true;
        if (await porAdmin('se_distintos', { grupo, pareja: par }, 'Anotado', grupo)) pintar(); else bt.disabled = false;
      });
    },
  });
}

/** Admin: de qué wiki salen. Al cambiarla, se reimporta. */
export function cambiarWiki(grupo) {
  const g = se.grupo(grupo);
  abrirHoja({
    titulo: 'Wiki de la saga',
    antetitulo: se.nombreGrupo(grupo),
    html: `
      <div class="rec-hoja">
        <input type="url" class="psn-input" data-dir placeholder="monster-prom.fandom.com" aria-label="Dirección de la wiki" autocomplete="off" autocapitalize="off" spellcheck="false" value="${esc(wikiDe(grupo))}">
        <p class="ajustes-nota">Pega la dirección de su wiki en Fandom (en inglés); vale la de cualquier página. Se vuelven a traer los personajes y las fotos, sin tocar lo que hayas cambiado tú.</p>
        <button type="button" class="boton-principal" data-a="si">Guardar y reimportar</button>
        ${g?.wiki_manual ? '<button type="button" class="enlace-discreto" data-a="auto">Que se elija sola</button>' : ''}
      </div>`,
    alMontar(cuerpo, cerrar) {
      cuerpo.addEventListener('click', async (e) => {
        const b = e.target.closest('[data-a]');
        if (!b) return;
        const direccion = b.dataset.a === 'auto' ? '' : cuerpo.querySelector('[data-dir]').value.trim();
        if (b.dataset.a === 'si' && !direccion) { aviso('Pega la dirección de la wiki'); return; }
        const texto = b.textContent;
        cuerpo.querySelectorAll('[data-a]').forEach((x) => { x.disabled = true; });
        b.textContent = 'Trayéndolos…';
        try {
          const r = await llamarAdmin('se_wiki', { grupo, direccion });
          if (!r.ok) throw new Error(r.error);
          try { await se.reimportar(grupo); } finally { await trasCambiar(grupo); }
          aviso('Wiki cambiada y personajes al día');
          cerrar();
        } catch (err) {
          aviso(err.message || 'No se ha podido. Prueba otra vez.');
          cuerpo.querySelectorAll('[data-a]').forEach((x) => { x.disabled = false; });
          b.textContent = texto;
        }
      });
    },
  });
}

export function reimportar(grupo) {
  abrirHoja({
    titulo: 'Reimportar personajes',
    antetitulo: se.nombreGrupo(grupo),
    html: `
      <div class="rec-hoja">
        <p class="ajustes-nota">Vuelve a traerlos de ${se.ambitoDe(grupo) === 'cvj' ? 'IGDB, con sus fotos de Fandom' : 'TMDB'}. No toca los que has creado tú ni las fotos o encuadres que hayas cambiado.</p>
        <label class="interruptor"><input type="checkbox" data-rec><span class="interruptor-texto"><strong>Recuperar también los que oculté</strong></span></label>
        <button type="button" class="boton-principal" data-a="si">Reimportar</button>
      </div>`,
    alMontar(cuerpo, cerrar) {
      cuerpo.querySelector('[data-a="si"]').addEventListener('click', async (e) => {
        const b = e.currentTarget;
        b.disabled = true;
        b.textContent = 'Trayéndolos…';
        try {
          if (cuerpo.querySelector('[data-rec]').checked) {
            const r = await llamarAdmin('se_recuperar', { grupo });
            if (!r.ok) throw new Error(r.error);
          }
          await se.reimportar(grupo);
          await trasCambiar(grupo);
          aviso('Personajes al día');
          cerrar();
        } catch (err) {
          aviso(err.message || 'No se han podido traer. Prueba otra vez.');
          b.disabled = false;
          b.textContent = 'Reimportar';
        }
      });
    },
  });
}
