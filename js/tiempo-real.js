// Tiempo real (Supabase Realtime, migración 079): con la app abierta, lo que cambia en el servidor
// llega solo. El mensaje solo dice "esta tabla ha cambiado": cada almacén de datos (js/datos.js,
// js/soyese.js, js/cp/datos.js) se apunta con alCambiar() y vuelve a pedir lo suyo. Si el canal no
// va (sin red, bloqueado), siguen los refrescos de siempre: cada minuto, al volver y al abrir algo.
//   alDia(): todo lo apuntado, pedido AHORA al servidor (al abrir un aviso).
import { cliente } from './supabase.js';

const MIAS = new Set(['notificaciones', 'cp_avisos']); // solo lo de esta persona
const ESPERA = 250; // los cambios seguidos, en una sola petición

const almacenes = []; // { tablas: Set, fn(tablas | null), sucias: Set, reloj }

/** fn(tablas) cuando cambie alguna de esas tablas; fn(null) = ponerlo todo al día. */
export function alCambiar(tablas, fn) {
  almacenes.push({ tablas: new Set(tablas), fn, sucias: new Set(), reloj: 0 });
  if (uidCanal) conectar(uidCanal, true); // se ha cargado otro almacén: sus tablas también
}
export const alDia = () => Promise.all(almacenes.map((a) => a.fn(null))).catch(() => {});

function cambio(tabla) {
  for (const a of almacenes) {
    if (!a.tablas.has(tabla)) continue;
    a.sucias.add(tabla);
    clearTimeout(a.reloj);
    a.reloj = setTimeout(() => {
      if (document.visibilityState === 'hidden') return; // al volver, se pide todo
      const t = new Set(a.sucias);
      a.sucias.clear();
      a.fn(t);
    }, ESPERA);
  }
}

let canal = null;
let uidCanal = null;
let turno = 0;

async function conectar(uid, otraVez = false) {
  if (uidCanal === uid && !otraVez) return;
  uidCanal = uid;
  const mio = ++turno;
  try {
    const sb = await cliente();
    await null; // los almacenes que se apuntan a la vez, en un solo canal
    if (mio !== turno) return;
    if (canal) sb.removeChannel(canal);
    canal = null;
    if (!uid) return;
    let c = sb.channel(`cvj-${uid}-${mio}`);
    for (const t of new Set(almacenes.flatMap((a) => [...a.tablas]))) {
      c = c.on('postgres_changes', { event: '*', schema: 'public', table: t, ...(MIAS.has(t) ? { filter: `usuario_id=eq.${uid}` } : {}) }, () => cambio(t));
    }
    let antes = false;
    canal = c.subscribe((estado) => {
      if (estado !== 'SUBSCRIBED') return;
      // Se cortó y ha vuelto: lo que haya pasado entremedias.
      if (antes && document.visibilityState === 'visible') alDia();
      antes = true;
    });
  } catch (e) {
    console.warn('[tiempo real]', e?.message || e);
    if (mio === turno) uidCanal = null;
  }
}
/** Con sesión (uid) o sin ella (null). Se puede llamar las veces que haga falta. */
export const escuchar = (uid) => { if (uid || uidCanal) conectar(uid ?? null); };
