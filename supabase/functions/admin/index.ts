// =============================================================================
// CVJ · Edge Function "admin": gestionar el grupo desde la app (solo admin).
// Desplegar con "Verify JWT" DESACTIVADO (la llama la app con la clave pública).
//
// Comprueba que quien llama (admin_id) es admin en la tabla usuarios. Entre amigos
// no hace falta más: la app no tiene Supabase Auth. El código personal NUNCA llega
// aquí: la app lo genera, lo enseña una vez y solo manda su hash (SHA-256 del
// código normalizado, el mismo que comprueba el login).
//
// Peticiones (POST, JSON) → { ok: true, ... } o { ok: false, codigo, error }:
//   { "accion": "crear", "admin_id", "nombre", "color", "codigo_hash", "propuesta_id"? }
//       con propuesta_id: la persona entra por esa propuesta (queda aceptada y enlazada)
//   { "accion": "nuevo_codigo", "admin_id", "usuario_id", "codigo_hash" }
//   { "accion": "editar", "admin_id", "usuario_id", "nombre"?, "color"?, "exento"? }
//   { "accion": "activo", "admin_id", "usuario_id", "activo": true|false }   (versiones de antes)
// El cementerio (todo en admin_vida(), migración 036, en una sola transacción):
//   { "accion": "expulsar", "admin_id", "usuario_id", "causa"? }
//   { "accion": "exorcizar", "admin_id", "usuario_id", "causa"? }   expulsión permanente
//   { "accion": "levantar", "admin_id", "usuario_id" }              levantar el exorcismo
//   { "accion": "readmitir", "admin_id", "usuario_id" }             volver a la vida, sin esperar
//   { "accion": "vetar" | "permitir", "admin_id", "reanimacion_id" } un intento de reanimación
// Propuestas de nuevos miembros (admin_propuesta(), migración 037):
//   { "accion": "aparcar" | "reabrir", "admin_id", "propuesta_id" }
//   { "accion": "rechazar", "admin_id", "propuesta_id", "motivo"? }   "no pasó el casting"
// Apelaciones de los expulsados (admin_apelacion(), migración 038). El texto es privado:
// solo sale de aquí (y al propio difunto, con su código).
//   { "accion": "apelaciones", "admin_id" }  → { apelaciones: [{ ...apelacion, texto, respuesta }] }
//   { "accion": "apelacion_aceptar", "admin_id", "apelacion_id" }
//   { "accion": "apelacion_rechazar", "admin_id", "apelacion_id", "respuesta"? }
// "Soy ese" (migración 061):
//   { "accion": "se_personaje", "admin_id", "personaje_id"? | "grupo", "nombre"?, "foto"?: url | null, "encuadre"?: {x, y, zoom} }
//   { "accion": "se_solicitud", "admin_id", "solicitud_id", "aprobar": true|false, "nombre"?, "foto"?,
//     "personajes"?: [ids aprobados], "permiso"?: true } · { "accion": "se_permiso_quitar", "usuario_id", "grupo" }
//   { "accion": "se_eliminar", "personaje_id" } · { "se_fusionar", "queda", "sobra", "foto_de" } ·
//   { "se_recuperar", "grupo" } (los ocultos) · { "se_distintos", "grupo", "pareja": "id|id" } ·
//   { "se_deshacer_foto", "cambio_id" } · { "se_wiki", "grupo", "direccion" } (vacía = que se busque sola)
// El WhatsApp del Dictador (migración 043, privado: solo sale en las páginas de enlace):
//   { "accion": "whatsapp", "admin_id" }                → { numero }
//   { "accion": "whatsapp", "admin_id", "numero": "" }  guardar (vacío = quitarlo)
// =============================================================================

import { createClient } from "npm:@supabase/supabase-js@2";
import { wikiDeDireccion } from "../igdb/fandom.ts";

const CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Max-Age": "86400",
};
const sb = createClient(Deno.env.get("SUPABASE_URL") ?? "", Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "", {
  auth: { persistSession: false, autoRefreshToken: false },
});

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HASH = /^[0-9a-f]{64}$/;
const COLOR = /^#[0-9a-f]{6}$/i;
const CAMPOS = "id, nombre, inicial, color, acento, creado_en, foto_url, es_admin, activo, exento_sincronizar";

function json(cuerpo: unknown, estado = 200): Response {
  return new Response(JSON.stringify(cuerpo), { status: estado, headers: { ...CORS, "Content-Type": "application/json" } });
}
class ErrorAdmin extends Error {
  constructor(public codigo: string, mensaje: string, public estado = 400) { super(mensaje); }
}

/** Nombre tal cual lo escriba, sin espacios de más (hasta 30 caracteres). */
function limpiarNombre(n: unknown): string {
  const s = String(n ?? "").replace(/\s+/g, " ").trim().slice(0, 30);
  if (!s) throw new ErrorAdmin("nombre", "Escribe un nombre.");
  return s;
}
const inicialDe = (nombre: string) => (nombre.match(/\p{L}|\p{N}/u)?.[0] ?? "?").toUpperCase();

async function comprobarAdmin(id: unknown) {
  if (!UUID.test(String(id ?? ""))) throw new ErrorAdmin("no_admin", "Solo el admin puede hacer esto.", 403);
  const { data, error } = await sb.from("usuarios").select("es_admin, activo").eq("id", id).maybeSingle();
  if (error) throw new ErrorAdmin("bd", error.message, 500);
  if (!data?.es_admin || data.activo === false) throw new ErrorAdmin("no_admin", "Solo el admin puede hacer esto.", 403);
}

/** El hash no puede ser el de otra persona (dos personas con el mismo código). */
async function hashLibre(hash: string, menos?: string) {
  if (!HASH.test(hash)) throw new ErrorAdmin("parametros", "Falta el código.");
  let q = sb.from("usuarios").select("id").eq("codigo_hash", hash);
  if (menos) q = q.neq("id", menos);
  const { data } = await q;
  if (data?.length) throw new ErrorAdmin("repetido", "Ese código ya lo tiene otra persona. Genera otro.");
}

async function crear(c: Record<string, unknown>) {
  const nombre = limpiarNombre(c.nombre);
  const color = COLOR.test(String(c.color ?? "")) ? String(c.color) : "#6D28D9";
  const hash = String(c.codigo_hash ?? "").toLowerCase();
  // Si viene de una propuesta, tiene que seguir sin decidir (antes de crear a nadie).
  const propuesta = c.propuesta_id ? String(c.propuesta_id) : null;
  if (propuesta) {
    if (!UUID.test(propuesta)) throw new ErrorAdmin("parametros", "Esa propuesta no existe.", 404);
    const { data: p } = await sb.from("propuestas").select("estado").eq("id", propuesta).maybeSingle();
    if (!p) throw new ErrorAdmin("parametros", "Esa propuesta no existe.", 404);
    if (!["esperando", "abierta", "aparcada"].includes(p.estado)) throw new ErrorAdmin("decidida", "Esa propuesta ya está decidida.");
  }
  await hashLibre(hash);
  const { data, error } = await sb.from("usuarios")
    .insert({ nombre, inicial: inicialDe(nombre), color, codigo_hash: hash, activo: true })
    .select(CAMPOS).single();
  if (error) throw new ErrorAdmin("bd", "No se ha podido crear: " + error.message, 500);
  if (propuesta) {
    const { data: r, error: e2 } = await sb.rpc("admin_propuesta", {
      p_admin: c.admin_id, p_accion: "aceptar", p_propuesta: propuesta, p_motivo: null, p_usuario: data.id,
    });
    // La persona ya está creada: si no se puede enlazar, se dice, pero el código vale.
    if (e2 || !r?.ok) return { ok: true, usuario: data, aviso: "Creado, pero no se ha podido enlazar con la propuesta." };
  }
  return { ok: true, usuario: data };
}

async function nuevoCodigo(c: Record<string, unknown>) {
  const id = String(c.usuario_id ?? "");
  if (!UUID.test(id)) throw new ErrorAdmin("parametros", "Ese usuario no existe.", 404);
  const hash = String(c.codigo_hash ?? "").toLowerCase();
  await hashLibre(hash, id);
  const { data, error } = await sb.from("usuarios").update({ codigo_hash: hash }).eq("id", id).select("id").maybeSingle();
  if (error) throw new ErrorAdmin("bd", error.message, 500);
  if (!data) throw new ErrorAdmin("parametros", "Ese usuario no existe.", 404);
  return { ok: true };
}

async function editar(c: Record<string, unknown>) {
  const id = String(c.usuario_id ?? "");
  if (!UUID.test(id)) throw new ErrorAdmin("parametros", "Ese usuario no existe.", 404);
  const cambios: Record<string, unknown> = {};
  if (c.nombre !== undefined) { cambios.nombre = limpiarNombre(c.nombre); cambios.inicial = inicialDe(cambios.nombre as string); }
  if (c.color !== undefined) {
    if (!COLOR.test(String(c.color))) throw new ErrorAdmin("parametros", "Color no válido.");
    cambios.color = c.color;
  }
  // "Eximir de sincronizar" (migración 077): sin ninguna plataforma, sin restricciones.
  if (c.exento !== undefined) cambios.exento_sincronizar = c.exento === true;
  if (!Object.keys(cambios).length) return { ok: true };
  const { data, error } = await sb.from("usuarios").update(cambios).eq("id", id).select(CAMPOS).maybeSingle();
  if (error) throw new ErrorAdmin("bd", error.message, 500);
  if (!data) throw new ErrorAdmin("parametros", "Ese usuario no existe.", 404);
  return { ok: true, usuario: data };
}

/** Expulsar, exorcizar, levantar, readmitir, vetar o permitir ya (admin_vida, migración 036). */
async function vida(accion: string, c: Record<string, unknown>) {
  const esIntento = accion === "vetar" || accion === "permitir";
  const usuario = esIntento ? null : String(c.usuario_id ?? "");
  const reanimacion = esIntento ? String(c.reanimacion_id ?? "") : null;
  if (usuario !== null && !UUID.test(usuario)) throw new ErrorAdmin("parametros", "Ese usuario no existe.", 404);
  if (reanimacion !== null && !UUID.test(reanimacion)) throw new ErrorAdmin("parametros", "Ese intento no existe.", 404);
  const causa = typeof c.causa === "string" ? c.causa.slice(0, 140) : null;
  const { data, error } = await sb.rpc("admin_vida", {
    p_admin: c.admin_id, p_accion: accion, p_usuario: usuario, p_causa: causa, p_reanimacion: reanimacion,
  });
  if (error) throw new ErrorAdmin("bd", error.message, 500);
  if (!data?.ok) throw new ErrorAdmin(data?.codigo ?? "parametros", data?.error ?? "No se ha podido hacer.");
  return { ok: true };
}

/** Aparcar, reabrir o rechazar una propuesta (admin_propuesta, migración 037). */
async function propuesta(accion: string, c: Record<string, unknown>) {
  const id = String(c.propuesta_id ?? "");
  if (!UUID.test(id)) throw new ErrorAdmin("parametros", "Esa propuesta no existe.", 404);
  const motivo = typeof c.motivo === "string" ? c.motivo.slice(0, 140) : null;
  const { data, error } = await sb.rpc("admin_propuesta", { p_admin: c.admin_id, p_accion: accion, p_propuesta: id, p_motivo: motivo, p_usuario: null });
  if (error) throw new ErrorAdmin("bd", error.message, 500);
  if (!data?.ok) throw new ErrorAdmin(data?.codigo ?? "parametros", data?.error ?? "No se ha podido hacer.");
  return { ok: true };
}

/** Todas las apelaciones con su texto y la respuesta (solo para el admin). */
async function apelaciones() {
  const { data, error } = await sb.from("apelaciones")
    .select("id, usuario_id, estado, exorcizado, creado_en, resuelta_en, resuelta_por, apelaciones_textos(texto, respuesta)")
    .order("creado_en", { ascending: false });
  if (error) throw new ErrorAdmin("bd", error.message, 500);
  return {
    ok: true,
    apelaciones: (data ?? []).map(({ apelaciones_textos: t, ...a }) => {
      const x = Array.isArray(t) ? t[0] : t;
      return { ...a, texto: x?.texto ?? "", respuesta: x?.respuesta ?? null };
    }),
  };
}

/** Aceptar o rechazar una apelación. */
async function apelacion(accion: string, c: Record<string, unknown>) {
  const id = String(c.apelacion_id ?? "");
  if (!UUID.test(id)) throw new ErrorAdmin("parametros", "Esa apelación no existe.", 404);
  const respuesta = typeof c.respuesta === "string" ? c.respuesta.slice(0, 300) : null;
  const { data, error } = await sb.rpc("admin_apelacion", { p_admin: c.admin_id, p_accion: accion, p_apelacion: id, p_respuesta: respuesta });
  if (error) throw new ErrorAdmin("bd", error.message, 500);
  if (!data?.ok) throw new ErrorAdmin(data?.codigo ?? "parametros", data?.error ?? "No se ha podido hacer.");
  return { ok: true };
}

/** Ver o guardar el WhatsApp del Dictador (solo cifras, con prefijo de país). */
async function whatsapp(c: Record<string, unknown>) {
  if (c.numero === undefined) {
    const { data, error } = await sb.from("ajustes_privados").select("valor").eq("clave", "whatsapp").maybeSingle();
    if (error) throw new ErrorAdmin("bd", error.message, 500);
    return { ok: true, numero: data?.valor ?? "" };
  }
  let n = String(c.numero ?? "").replace(/[^0-9]/g, "");
  if (n && n.length === 9) n = "34" + n; // un móvil español sin prefijo
  if (n && (n.length < 8 || n.length > 15)) throw new ErrorAdmin("parametros", "Ese número no parece un WhatsApp. Ponlo con el prefijo del país.");
  const { error } = await sb.from("ajustes_privados").upsert({ clave: "whatsapp", valor: n, actualizado_en: new Date().toISOString() });
  if (error) throw new ErrorAdmin("bd", error.message, 500);
  return { ok: true, numero: n };
}

// "Soy ese": crear o cambiar un personaje (nombre y foto) y resolver solicitudes.
const FOTO = /^https:\/\/[^\s"'<>]{5,480}$/;
async function sePersonaje(c: Record<string, unknown>): Promise<{ ok: true; id: string }> {
  const cambios: Record<string, unknown> = {};
  if (c.nombre !== undefined) {
    const n = String(c.nombre ?? "").replace(/\s+/g, " ").trim().slice(0, 80);
    if (!n) throw new ErrorAdmin("nombre", "Escribe un nombre.");
    cambios.nombre = n;
  }
  if (c.foto !== undefined) {
    if (c.foto !== null && !FOTO.test(String(c.foto))) throw new ErrorAdmin("parametros", "Esa imagen no vale.");
    cambios.foto = c.foto === null ? null : { url: String(c.foto) };
    cambios.encuadre = null; // el de la foto de antes no vale para otra
  }
  if (c.encuadre && typeof c.encuadre === "object") {
    const e = c.encuadre as Record<string, unknown>;
    const entre = (v: unknown, a: number, b: number, d: number) => { const n = Number(v); return Number.isFinite(n) ? Math.min(b, Math.max(a, Math.round(n * 100) / 100)) : d; };
    cambios.encuadre = { x: entre(e.x, 0, 100, 50), y: entre(e.y, 0, 100, 20), zoom: entre(e.zoom, 1, 8, 1) };
  }
  if (c.personaje_id) {
    if (!UUID.test(String(c.personaje_id))) throw new ErrorAdmin("parametros", "Ese personaje no existe.", 404);
    const { data: ya } = await sb.from("se_personajes").select("nombre").eq("id", c.personaje_id).maybeSingle();
    if (!ya) throw new ErrorAdmin("parametros", "Ese personaje no existe.", 404);
    if (cambios.nombre && cambios.nombre !== ya.nombre) cambios.manual = true; // TMDB o IGDB ya no lo renombran
    const { error } = await sb.from("se_personajes").update(cambios).eq("id", c.personaje_id);
    if (error) throw new ErrorAdmin("bd", error.message, 500);
    return { ok: true, id: String(c.personaje_id) };
  }
  if (!cambios.nombre) throw new ErrorAdmin("nombre", "Escribe un nombre.");
  const { data, error } = await sb.from("se_personajes")
    .insert({ ...cambios, alias: [String(cambios.nombre).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim()], grupo: String(c.grupo ?? ""), manual: true, foto_mirada: true, orden: 5000 }).select("id").single();
  if (error) throw new ErrorAdmin("bd", "No se ha podido crear: " + error.message, 500);
  return { ok: true, id: data.id };
}
const esUuid = (v: unknown) => UUID.test(String(v ?? ""));
async function seGestion(c: Record<string, unknown>) {
  const llamar = async (f: string, p: Record<string, unknown>) => {
    const { data, error } = await sb.rpc(f, p);
    if (error) throw new ErrorAdmin("bd", error.message, 400);
    return data;
  };
  if (c.accion === "se_eliminar") {
    if (!esUuid(c.personaje_id)) throw new ErrorAdmin("parametros", "Ese personaje no existe.", 404);
    await llamar("se_eliminar_personaje", { p_admin: c.admin_id, p_personaje: c.personaje_id });
  } else if (c.accion === "se_fusionar") {
    if (!esUuid(c.queda) || !esUuid(c.sobra)) throw new ErrorAdmin("parametros", "Elige dos personajes.");
    await llamar("se_fusionar_personajes", { p_admin: c.admin_id, p_queda: c.queda, p_sobra: c.sobra, p_foto_de: esUuid(c.foto_de) ? c.foto_de : c.queda });
  } else if (c.accion === "se_deshacer_foto") {
    if (!esUuid(c.cambio_id)) throw new ErrorAdmin("parametros", "Ese cambio no existe.", 404);
    await llamar("se_deshacer_foto", { p_cambio: c.cambio_id });
  } else if (c.accion === "se_recuperar") {
    return { ok: true, n: await llamar("se_recuperar_ocultos", { p_grupo: String(c.grupo ?? "") }) };
  } else if (c.accion === "se_wiki") {
    const grupo = String(c.grupo ?? "");
    if (!/^[gj]/.test(grupo)) throw new ErrorAdmin("parametros", "Solo en sagas de juegos.");
    const texto = String(c.direccion ?? "").trim().slice(0, 300);
    const host = texto ? await wikiDeDireccion(texto) : null;
    if (texto && !host) throw new ErrorAdmin("wiki", "No encuentro esa wiki. Pega su dirección, como monster-prom.fandom.com.");
    const { data, error } = await sb.from("se_grupos").update({ wikis: host ? [host] : null, wikis_en: host ? new Date().toISOString() : null, wiki_manual: !!host }).eq("id", grupo).select("id");
    if (error) throw new ErrorAdmin("bd", error.message, 500);
    if (!data?.length) throw new ErrorAdmin("parametros", "Esa saga no existe.", 404);
    return { ok: true, wiki: host };
  } else {
    // "No son el mismo": no se vuelve a sugerir.
    const pareja = String(c.pareja ?? "");
    if (!/^[0-9a-f-]{36}\|[0-9a-f-]{36}$/.test(pareja)) throw new ErrorAdmin("parametros", "Pareja no válida.");
    const { data: g } = await sb.from("se_grupos").select("distintos").eq("id", String(c.grupo ?? "")).maybeSingle();
    if (!g) throw new ErrorAdmin("parametros", "Esa saga no existe.", 404);
    const { error } = await sb.from("se_grupos").update({ distintos: [...new Set([...(g.distintos ?? []), pareja])].slice(-500) }).eq("id", c.grupo);
    if (error) throw new ErrorAdmin("bd", error.message, 500);
  }
  return { ok: true };
}
/** Lo que ya tiene, lo conserva. */
async function sePermisoQuitar(c: Record<string, unknown>) {
  if (!esUuid(c.usuario_id)) throw new ErrorAdmin("parametros", "Esa persona no existe.", 404);
  const { error } = await sb.from("se_permisos").delete().eq("usuario_id", c.usuario_id).eq("grupo", String(c.grupo ?? ""));
  if (error) throw new ErrorAdmin("bd", error.message, 500);
  return { ok: true };
}
async function seSolicitud(c: Record<string, unknown>) {
  if (!UUID.test(String(c.solicitud_id ?? ""))) throw new ErrorAdmin("parametros", "Esa solicitud no existe.", 404);
  const { data: s } = await sb.from("se_solicitudes").select("*").eq("id", c.solicitud_id).maybeSingle();
  if (!s || s.estado !== "pendiente") throw new ErrorAdmin("resuelta", "Esa solicitud ya está resuelta.");
  if (c.aprobar === true && s.tipo !== "segundo") {
    await sePersonaje({ personaje_id: s.tipo === "foto" ? s.personaje_id : undefined, grupo: s.grupo, nombre: c.nombre ?? (s.tipo === "crear" ? s.nombre : undefined), foto: c.foto, encuadre: c.encuadre });
  }
  const { data, error } = await sb.rpc("se_resolver_solicitud", {
    p_admin: c.admin_id, p_id: s.id, p_aprueba: c.aprobar === true,
    p_personajes: Array.isArray(c.personajes) ? c.personajes.filter((x) => UUID.test(String(x))) : null, p_permiso: c.permiso === true,
  });
  if (error) throw new ErrorAdmin("bd", error.message, 400);
  return { ...(data ?? {}), ok: true };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ ok: false, codigo: "parametros", error: "Usa POST" }, 405);
  let c: Record<string, unknown> = {};
  try { c = await req.json(); } catch { return json({ ok: false, codigo: "parametros", error: "El cuerpo debe ser JSON" }, 400); }
  try {
    await comprobarAdmin(c.admin_id);
    switch (c.accion) {
      case "crear": return json(await crear(c));
      case "nuevo_codigo": return json(await nuevoCodigo(c));
      case "editar": return json(await editar(c));
      // Versiones de antes de la app: desactivar = expulsar sin causa; reactivar = readmitir.
      case "activo": return json(await vida(c.activo === false ? "expulsar" : "readmitir", c));
      case "expulsar": case "exorcizar": case "levantar": case "readmitir": case "vetar": case "permitir":
        return json(await vida(String(c.accion), c));
      case "aparcar": case "reabrir": case "rechazar":
        return json(await propuesta(String(c.accion), c));
      case "apelaciones": return json(await apelaciones());
      case "apelacion_aceptar": return json(await apelacion("aceptar", c));
      case "apelacion_rechazar": return json(await apelacion("rechazar", c));
      case "se_personaje": return json(await sePersonaje(c));
      case "se_eliminar": case "se_fusionar": case "se_recuperar": case "se_distintos": case "se_deshacer_foto": case "se_wiki": return json(await seGestion(c));
      case "se_solicitud": return json(await seSolicitud(c));
      case "se_permiso_quitar": return json(await sePermisoQuitar(c));
      case "whatsapp": return json(await whatsapp(c));
      default: return json({ ok: false, codigo: "parametros", error: "Acción desconocida" }, 400);
    }
  } catch (e) {
    if (e instanceof ErrorAdmin) {
      if (e.estado >= 500) console.error(`admin ${c.accion}: ${e.message}`);
      return json({ ok: false, codigo: e.codigo, error: e.message }, e.estado);
    }
    console.error(e);
    return json({ ok: false, codigo: "interno", error: "Error interno de la función admin" }, 500);
  }
});
