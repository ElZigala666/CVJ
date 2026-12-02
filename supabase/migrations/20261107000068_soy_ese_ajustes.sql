-- =============================================================================
-- "Soy ese": se puede proponer a quien no ha jugado o visto la saga (para aceptar tiene que
-- marcarlo antes); orden por importancia; y cualquiera puede cambiar la foto de un personaje
-- entre las imágenes que ofrece la app (el admin recibe un aviso y puede deshacerlo).
-- =============================================================================
create or replace function public.se_proponer(p_de uuid, p_para uuid, p_personaje uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare g record; nueva uuid; d jsonb;
begin
  select p.grupo, x.ambito into g from se_personajes p join se_grupos x on x.id = p.grupo where p.id = p_personaje and not p.oculto;
  if g.grupo is null or p_de = p_para or not se_puede(p_de, g.ambito)
    or not exists (select 1 from usuarios where id = p_para and activo) then raise exception 'No puedes proponérselo'; end if;
  perform pg_advisory_xact_lock(hashtext('se:' || g.grupo));
  if exists (select 1 from se_asignaciones where usuario_id = p_de and personaje_id = p_personaje) then raise exception 'Ese personaje eres tú: renuncia antes'; end if;
  if se_suyo(p_para, g.grupo) is not null then raise exception 'Ya tiene un personaje en esta saga'; end if;
  if exists (select 1 from se_propuestas where grupo = g.grupo and para = p_para and estado = 'pendiente') then raise exception 'Ya tiene una propuesta pendiente en esta saga'; end if;
  insert into se_propuestas (ambito, grupo, personaje_id, de, para) values (g.ambito, g.grupo, p_personaje, p_de, p_para) returning id into nueva;
  d := se_datos(p_personaje) || jsonb_build_object('propuesta_id', nueva);
  if se_puede(p_para, g.ambito) then
    perform se_avisar(p_para, 'se_propuesta', 'se_propuesta:' || nueva, p_de, g.ambito, g.grupo, d, 'soyese/pacto/' || nueva);
  else
    perform cp_invitar(p_para, p_de, nueva::text, d || '{"que": "pacto"}', '#cp/soyese/pacto/' || nueva);
  end if;
  return nueva;
end $$;

-- Como antes, pero sin retirar la propuesta a quien aún no ha jugado o visto la saga.
do $$
declare def text := pg_get_functiondef('public.se_resolver(text)'::regprocedure);
begin
  def := regexp_replace(def, '\s+or not se_cumple\(pr\.para, p_grupo\)', '');
  execute def;
end $$;

-- Los creados a mano y los añadidos, tras los importantes (al reimportar cogen su sitio si se conocen).
update public.se_personajes set orden = 5000 where orden < 0 or (anadido_por is not null and orden = 0);

-- -----------------------------------------------------------------------------
-- Cambiar la foto (cualquiera)
-- -----------------------------------------------------------------------------
create table if not exists public.se_fotos_cambios (
  id           uuid primary key default gen_random_uuid(),
  personaje_id uuid not null references public.se_personajes(id) on delete cascade,
  usuario_id   uuid not null references public.usuarios(id) on delete cascade,
  antes        jsonb not null,
  despues      jsonb not null,
  deshecho     boolean not null default false,
  creado_en    timestamptz not null default now()
);
alter table public.se_fotos_cambios enable row level security;
revoke all on public.se_fotos_cambios from anon, authenticated;
grant all on public.se_fotos_cambios to service_role;

create or replace function public.se_foto_de(p public.se_personajes) returns jsonb
language sql immutable as $$
  select jsonb_build_object('foto', p.foto, 'foto_auto', p.foto_auto, 'foto_tipo', p.foto_tipo, 'encuadre', p.encuadre)
$$;

-- p_foto null = solo reencuadrar. Solo imágenes de las fuentes de la app (nada subido).
create or replace function public.se_cambiar_foto(p_usuario uuid, p_personaje uuid, p_foto text, p_encuadre jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare p se_personajes; amb text; antes jsonb; despues jsonb; e jsonb; nuevo uuid; u uuid;
begin
  select * into p from se_personajes where id = p_personaje and not oculto for update;
  amb := (select ambito from se_grupos where id = p.grupo);
  if p.id is null or not se_puede(p_usuario, amb) then raise exception 'No puedes cambiarla'; end if;
  if p_foto is not null and (length(p_foto) > 480 or p_foto !~ '^https://(image\.tmdb\.org/t/p/|images\.igdb\.com/igdb/image/upload/|static\.wikia\.nocookie\.net/)[^\s"''<>]+$') then
    raise exception 'Elige una de las imágenes que salen en la lista';
  end if;
  if p_foto is null and p.foto is null and p.foto_auto is null then raise exception 'Aún no tiene foto'; end if;
  e := case when jsonb_typeof(p_encuadre) = 'object' then jsonb_build_object(
    'x', least(100, greatest(0, coalesce((p_encuadre ->> 'x')::numeric, 50))),
    'y', least(100, greatest(0, coalesce((p_encuadre ->> 'y')::numeric, 18))),
    'zoom', least(8, greatest(1, coalesce((p_encuadre ->> 'zoom')::numeric, 1)))) end;
  antes := se_foto_de(p);
  update se_personajes set foto = case when p_foto is null then foto else jsonb_build_object('url', p_foto) end, encuadre = e where id = p.id returning * into p;
  despues := se_foto_de(p);
  if antes = despues then return; end if;
  insert into se_fotos_cambios (personaje_id, usuario_id, antes, despues) values (p.id, p_usuario, antes, despues) returning id into nuevo;
  for u in select id from usuarios where activo and es_admin and id <> p_usuario loop
    perform notificar(u, 'se_foto', 'mi', 'se_foto:' || nuevo, p_usuario,
      se_datos(p.id) || jsonb_build_object('cambio_id', nuevo, 'antes', antes, 'despues', despues, 'reencuadre', p_foto is null), '#soyese/grupo/' || p.grupo, 25);
    update notificaciones set en_resumen = true where usuario_id = u and clave = 'se_foto:' || nuevo; -- sin capas al entrar
  end loop;
end $$;
revoke all on function public.se_cambiar_foto(uuid, uuid, text, jsonb) from public;
grant execute on function public.se_cambiar_foto(uuid, uuid, text, jsonb) to anon, authenticated, service_role;

-- "Deshacer" (la llama la función admin). Vuelve a la foto de antes de ese cambio.
create or replace function public.se_deshacer_foto(p_cambio uuid) returns void
language plpgsql security definer set search_path = public as $$
declare c record;
begin
  update se_fotos_cambios set deshecho = true where id = p_cambio and not deshecho returning * into c;
  if c.id is null then raise exception 'Ese cambio ya está deshecho'; end if;
  update se_personajes set foto = nullif(c.antes -> 'foto', 'null'), foto_auto = c.antes ->> 'foto_auto', foto_tipo = c.antes ->> 'foto_tipo', encuadre = nullif(c.antes -> 'encuadre', 'null') where id = c.personaje_id;
  update notificaciones set datos = datos || '{"deshecho": true}', leida = true where tipo = 'se_foto' and clave = 'se_foto:' || p_cambio;
end $$;
revoke all on function public.se_deshacer_foto(uuid) from public, anon, authenticated;
grant execute on function public.se_deshacer_foto(uuid) to service_role;
