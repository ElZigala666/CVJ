-- =============================================================================
-- "Soy ese": segundo personaje con permiso del admin, propuestas que se resuelven solas y
-- gestión de personajes (eliminar, fusionar, reimportar).
--  · se_asignaciones: ya puede haber dos del mismo usuario en un grupo (si el admin lo aprueba).
--  · se_solicitudes.tipo 'segundo': pide ser también ese personaje.
--  · se_personajes.oculto: importado que el admin ha eliminado (no vuelve a salir solo).
--  · se_grupos.distintos: parejas "id|id" que el admin ha dicho que no son el mismo.
--  · se_resolver(grupo): tras cada cambio, acepta las propuestas que ya se han cumplido y retira
--    las que no tienen sentido.
-- =============================================================================
alter table public.se_asignaciones drop constraint if exists se_asignaciones_grupo_usuario_id_key;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'se_asignaciones_personaje_usuario') then
    alter table public.se_asignaciones add constraint se_asignaciones_personaje_usuario unique (personaje_id, usuario_id);
  end if;
end $$;
create index if not exists se_asignaciones_grupo on public.se_asignaciones (grupo, usuario_id);
alter table public.se_personajes add column if not exists oculto boolean not null default false;
alter table public.se_grupos add column if not exists distintos jsonb not null default '[]';
alter table public.se_solicitudes drop constraint if exists se_solicitudes_tipo_check;
alter table public.se_solicitudes drop constraint if exists se_solicitudes_check;
alter table public.se_solicitudes add constraint se_solicitudes_tipo_check check (tipo in ('crear', 'foto', 'segundo'));
alter table public.se_solicitudes add constraint se_solicitudes_check check ((tipo = 'crear' and nombre is not null) or (tipo in ('foto', 'segundo') and personaje_id is not null));

-- ¿Viene de IGDB o de TMDB? (aunque el admin le haya cambiado el nombre)
create or replace function public.se_importado(p public.se_personajes) returns boolean
language sql immutable as $$
  select p.persona_id is not null or exists (select 1 from unnest(p.alias) a where a like 'igdb:%')
$$;

-- El (primer) personaje de alguien en un grupo.
create or replace function public.se_suyo(p_usuario uuid, p_grupo text) returns uuid
language sql stable security definer set search_path = public as $$
  select personaje_id from se_asignaciones where grupo = p_grupo and usuario_id = p_usuario order by creado_en, id limit 1
$$;

-- -----------------------------------------------------------------------------
-- Dejar de ser un personaje
-- -----------------------------------------------------------------------------
drop function if exists public.se_soltar(uuid, text);
create or replace function public.se_soltar(p_usuario uuid, p_grupo text, p_personaje uuid) returns void
language plpgsql security definer set search_path = public as $$
declare a record; u uuid; d jsonb; resto uuid[]; avisados uuid[] := '{}';
begin
  select * into a from se_asignaciones where grupo = p_grupo and usuario_id = p_usuario and personaje_id = p_personaje;
  if a.id is null then return; end if;
  delete from se_asignaciones where id = a.id;
  d := se_datos(a.personaje_id);
  select coalesce(array_agg(usuario_id), '{}') into resto from se_asignaciones where personaje_id = a.personaje_id;
  if cardinality(resto) = 1 then
    perform se_avisar(resto[1], 'se_resuelta', 'se_resuelta:' || a.personaje_id, p_usuario, a.ambito, p_grupo, d, 'soyese/grupo/' || p_grupo);
    avisados := resto;
  elsif cardinality(resto) > 1 then
    foreach u in array resto loop
      perform se_avisar(u, 'se_renuncia', 'se_renuncia:' || a.personaje_id, p_usuario, a.ambito, p_grupo, d, 'soyese/grupo/' || p_grupo);
    end loop;
    avisados := resto;
  end if;
  for u in select distinct case when de = p_usuario then para else de end from se_propuestas
    where grupo = p_grupo and estado = 'aceptada' and ((para = p_usuario and personaje_id = p_personaje) or (de = p_usuario and de_personaje = p_personaje)) loop
    if not (u = any(avisados)) then
      perform se_avisar(u, 'se_renuncia', 'se_renuncia:' || a.personaje_id, p_usuario, a.ambito, p_grupo, d, 'soyese/grupo/' || p_grupo);
    end if;
  end loop;
end $$;
revoke all on function public.se_soltar(uuid, text, uuid) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- Que todo cuadre: se llama tras cada cambio
-- -----------------------------------------------------------------------------
create or replace function public.se_resolver(p_grupo text) returns void
language plpgsql security definer set search_path = public as $$
declare x record; amb text := (select ambito from se_grupos where id = p_grupo);
begin
  -- Peticiones de "segundo" de quien ya no es ninguno: pasa a ser la primera, sin más permiso.
  for x in select distinct on (s.de) s.* from se_solicitudes s join se_personajes p on p.id = s.personaje_id
    where s.grupo = p_grupo and s.tipo = 'segundo' and s.estado = 'pendiente' and not p.oculto
      and not exists (select 1 from se_asignaciones a where a.grupo = p_grupo and a.usuario_id = s.de) order by s.de, s.creado_en loop
    update se_solicitudes set estado = 'aprobada', respondida_en = now() where id = x.id;
    insert into se_asignaciones (ambito, grupo, personaje_id, usuario_id) values (amb, p_grupo, x.personaje_id, x.de) on conflict do nothing;
    perform se_avisar(a.usuario_id, 'se_disputa', 'se_disputa:' || x.personaje_id, x.de, amb, p_grupo, se_datos(x.personaje_id), 'soyese/grupo/' || p_grupo)
      from se_asignaciones a where a.personaje_id = x.personaje_id and a.usuario_id <> x.de;
  end loop;
  -- Ya lo es: la petición sobra.
  update se_solicitudes s set estado = 'aprobada', respondida_en = now()
    where s.grupo = p_grupo and s.tipo = 'segundo' and s.estado = 'pendiente'
      and exists (select 1 from se_asignaciones a where a.personaje_id = s.personaje_id and a.usuario_id = s.de);
  -- Propuesta que ya se ha cumplido: pacto aceptado.
  for x in select pr.* from se_propuestas pr where pr.grupo = p_grupo and pr.estado = 'pendiente'
      and exists (select 1 from se_asignaciones a where a.personaje_id = pr.personaje_id and a.usuario_id = pr.para) loop
    update se_propuestas set estado = 'aceptada', respondida_en = now(), de_personaje = se_suyo(x.de, p_grupo) where id = x.id;
    delete from notificaciones where tipo in ('cp_invita', 'se_propuesta') and usuario_id = x.para and clave in ('cp_invita:' || x.id, 'se_propuesta:' || x.id);
    delete from cp_avisos where tipo = 'se_propuesta' and usuario_id = x.para and clave = 'se_propuesta:' || x.id;
    perform se_avisar(x.de, 'se_aceptada', 'se_respuesta:' || x.id, x.para, amb, p_grupo,
      se_datos(x.personaje_id) || jsonb_build_object('propuesta_id', x.id), 'soyese/grupo/' || p_grupo);
  end loop;
  -- Sin sentido: el que lo propuso se lo ha quedado, o alguno ya no está, o el personaje se quitó.
  for x in select pr.id, pr.para from se_propuestas pr where pr.grupo = p_grupo and pr.estado = 'pendiente' and (
      exists (select 1 from se_asignaciones a where a.personaje_id = pr.personaje_id and a.usuario_id = pr.de)
      or not exists (select 1 from usuarios where id = pr.de and activo) or not exists (select 1 from usuarios where id = pr.para and activo)
      or exists (select 1 from se_personajes p where p.id = pr.personaje_id and p.oculto)) loop
    update se_propuestas set estado = 'retirada', respondida_en = now() where id = x.id;
    delete from notificaciones where tipo in ('cp_invita', 'se_propuesta') and usuario_id = x.para and clave in ('cp_invita:' || x.id, 'se_propuesta:' || x.id);
    delete from cp_avisos where tipo = 'se_propuesta' and usuario_id = x.para and clave = 'se_propuesta:' || x.id;
  end loop;
end $$;
revoke all on function public.se_resolver(text) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- Poner un personaje. modo: 'cambiar' (deja el que tenía) | 'otro' (se queda con los dos)
-- -----------------------------------------------------------------------------
drop function if exists public.se_poner(uuid, uuid);
create or replace function public.se_poner(p_usuario uuid, p_personaje uuid, p_modo text) returns void
language plpgsql security definer set search_path = public as $$
declare g record; u uuid; n integer;
begin
  select p.grupo, x.ambito into g from se_personajes p join se_grupos x on x.id = p.grupo where p.id = p_personaje and not p.oculto;
  if g.grupo is null then raise exception 'Ese personaje no existe'; end if;
  perform pg_advisory_xact_lock(hashtext('se:' || g.grupo));
  if exists (select 1 from se_asignaciones where usuario_id = p_usuario and personaje_id = p_personaje) then return; end if;
  if p_modo <> 'otro' then
    select count(*) into n from se_asignaciones where grupo = g.grupo and usuario_id = p_usuario;
    if n > 1 then raise exception 'Tienes varios personajes: renuncia antes al que quieras dejar'; end if;
    perform se_soltar(p_usuario, g.grupo, se_suyo(p_usuario, g.grupo));
  end if;
  insert into se_asignaciones (ambito, grupo, personaje_id, usuario_id) values (g.ambito, g.grupo, p_personaje, p_usuario);
  for u in select usuario_id from se_asignaciones where personaje_id = p_personaje and usuario_id <> p_usuario loop
    perform se_avisar(u, 'se_disputa', 'se_disputa:' || p_personaje, p_usuario, g.ambito, g.grupo, se_datos(p_personaje), 'soyese/grupo/' || g.grupo);
  end loop;
  perform se_resolver(g.grupo);
end $$;
revoke all on function public.se_poner(uuid, uuid, text) from public, anon, authenticated;

-- Pedir ser también ese personaje (aviso a los admin). true = pedido; false = no hace falta pedirlo.
create or replace function public.se_pedir_segundo(p_usuario uuid, p_personaje uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare g record; u uuid; nueva uuid;
begin
  select p.grupo, x.ambito, x.nombre as saga into g from se_personajes p join se_grupos x on x.id = p.grupo where p.id = p_personaje and not p.oculto;
  if g.grupo is null then raise exception 'Ese personaje no existe'; end if;
  if se_suyo(p_usuario, g.grupo) is null or (select es_admin from usuarios where id = p_usuario) then return false; end if;
  if exists (select 1 from se_solicitudes where de = p_usuario and tipo = 'segundo' and personaje_id = p_personaje and estado = 'pendiente') then return true; end if;
  insert into se_solicitudes (ambito, grupo, tipo, personaje_id, de) values (g.ambito, g.grupo, 'segundo', p_personaje, p_usuario) returning id into nueva;
  for u in select id from usuarios where activo and es_admin loop
    perform se_avisar(u, 'se_solicitud', 'se_solicitud:' || nueva, p_usuario, g.ambito, g.grupo,
      se_datos(p_personaje) || jsonb_build_object('solicitud', 'segundo', 'ya', (select string_agg(p.nombre, ' y ' order by a.creado_en) from se_asignaciones a join se_personajes p on p.id = a.personaje_id where a.grupo = g.grupo and a.usuario_id = p_usuario)),
      'soyese/solicitudes');
  end loop;
  return true;
end $$;
revoke all on function public.se_pedir_segundo(uuid, uuid) from public, anon, authenticated;

-- → 'puesto' | 'pedido'
drop function if exists public.se_reclamar(uuid, uuid);
create or replace function public.se_reclamar(p_usuario uuid, p_personaje uuid, p_modo text default 'cambiar') returns text
language plpgsql security definer set search_path = public as $$
begin
  if not se_puede(p_usuario, (select g.ambito from se_personajes p join se_grupos g on g.id = p.grupo where p.id = p_personaje)) then raise exception 'No puedes'; end if;
  if p_modo = 'otro' and se_pedir_segundo(p_usuario, p_personaje) then return 'pedido'; end if;
  perform se_poner(p_usuario, p_personaje, p_modo);
  return 'puesto';
end $$;

drop function if exists public.se_renunciar(uuid, text);
create or replace function public.se_renunciar(p_usuario uuid, p_grupo text, p_personaje uuid default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform pg_advisory_xact_lock(hashtext('se:' || p_grupo));
  perform se_soltar(p_usuario, p_grupo, coalesce(p_personaje, se_suyo(p_usuario, p_grupo)));
  perform se_resolver(p_grupo);
end $$;

drop function if exists public.se_responder(uuid, uuid, boolean);
create or replace function public.se_responder(p_usuario uuid, p_propuesta uuid, p_acepta boolean, p_modo text default 'cambiar') returns text
language plpgsql security definer set search_path = public as $$
declare x record;
begin
  select * into x from se_propuestas where id = p_propuesta and para = p_usuario and estado = 'pendiente' for update;
  if x.id is null then raise exception 'Esa propuesta ya no está pendiente'; end if;
  if p_acepta then
    if not se_puede(p_usuario, x.ambito) then raise exception 'No puedes'; end if;
    -- Con los dos: lo decide el admin; el pacto se sella cuando lo apruebe.
    if p_modo = 'otro' and se_pedir_segundo(p_usuario, x.personaje_id) then return 'pedido'; end if;
    perform se_poner(p_usuario, x.personaje_id, p_modo); -- se_resolver() sella este pacto y avisa
    return 'puesto';
  end if;
  update se_propuestas set estado = 'rechazada', respondida_en = now() where id = x.id;
  perform se_avisar(x.de, 'se_rechazada', 'se_respuesta:' || x.id, p_usuario, x.ambito, x.grupo,
    se_datos(x.personaje_id) || jsonb_build_object('propuesta_id', x.id), 'soyese/grupo/' || x.grupo);
  return 'rechazada';
end $$;

create or replace function public.se_proponer(p_de uuid, p_para uuid, p_personaje uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare g record; nueva uuid; d jsonb;
begin
  select p.grupo, x.ambito into g from se_personajes p join se_grupos x on x.id = p.grupo where p.id = p_personaje and not p.oculto;
  if g.grupo is null or p_de = p_para or not se_puede(p_de, g.ambito)
    or not exists (select 1 from usuarios where id = p_para and activo) then raise exception 'No puedes proponérselo'; end if;
  if exists (select 1 from se_asignaciones where usuario_id = p_para and personaje_id = p_personaje) then raise exception 'Ya es ese personaje'; end if;
  if exists (select 1 from se_asignaciones where usuario_id = p_de and personaje_id = p_personaje) then raise exception 'Ese personaje eres tú: renuncia antes'; end if;
  delete from notificaciones where tipo = 'cp_invita' and usuario_id = p_para and clave in
    (select 'cp_invita:' || id from se_propuestas where grupo = g.grupo and de = p_de and para = p_para and estado = 'pendiente');
  update se_propuestas set estado = 'retirada', respondida_en = now() where grupo = g.grupo and de = p_de and para = p_para and estado = 'pendiente';
  insert into se_propuestas (ambito, grupo, personaje_id, de, para) values (g.ambito, g.grupo, p_personaje, p_de, p_para) returning id into nueva;
  d := se_datos(p_personaje) || jsonb_build_object('propuesta_id', nueva);
  if se_puede(p_para, g.ambito) then
    perform se_avisar(p_para, 'se_propuesta', 'se_propuesta:' || nueva, p_de, g.ambito, g.grupo, d, 'soyese/pacto/' || nueva);
  else
    perform cp_invitar(p_para, p_de, nueva::text, d || '{"que": "pacto"}', '#cp/soyese/pacto/' || nueva);
  end if;
  return nueva;
end $$;

-- Al aprobar un "segundo", queda con los dos.
create or replace function public.se_resolver_solicitud(p_admin uuid, p_id uuid, p_aprueba boolean) returns void
language plpgsql security definer set search_path = public as $$
declare s record;
begin
  update se_solicitudes set estado = case when p_aprueba then 'aprobada' else 'rechazada' end, respondida_en = now()
    where id = p_id and estado = 'pendiente' returning * into s;
  if s.id is null then raise exception 'Esa solicitud ya está resuelta'; end if;
  perform se_avisar(s.de, case when p_aprueba then 'se_solicitud_si' else 'se_solicitud_no' end, 'se_solicitud:' || s.id, p_admin, s.ambito, s.grupo,
    jsonb_build_object('solicitud', s.tipo, 'personaje', coalesce((select nombre from se_personajes where id = s.personaje_id), s.nombre),
      'saga', (select nombre from se_grupos where id = s.grupo)), 'soyese/grupo/' || s.grupo);
  if p_aprueba and s.tipo = 'segundo' then perform se_poner(s.de, s.personaje_id, 'otro'); end if;
end $$;

do $$
declare f text;
begin
  foreach f in array array['se_reclamar(uuid, uuid, text)', 'se_renunciar(uuid, text, uuid)', 'se_responder(uuid, uuid, boolean, text)'] loop
    execute format('revoke all on function public.%s from public', f);
    execute format('grant execute on function public.%s to anon, authenticated, service_role', f);
  end loop;
end $$;

-- -----------------------------------------------------------------------------
-- Gestión (las llama la función admin, que ya ha comprobado quién es)
-- -----------------------------------------------------------------------------
create or replace function public.se_eliminar_personaje(p_admin uuid, p_personaje uuid) returns void
language plpgsql security definer set search_path = public as $$
declare p se_personajes; amb text; d jsonb; u uuid; afectados uuid[]; x record;
begin
  select * into p from se_personajes where id = p_personaje;
  if p.id is null then raise exception 'Ese personaje no existe'; end if;
  perform pg_advisory_xact_lock(hashtext('se:' || p.grupo));
  amb := (select ambito from se_grupos where id = p.grupo);
  d := se_datos(p.id);
  select coalesce(array_agg(distinct q.uid), '{}') into afectados from (
    select usuario_id as uid from se_asignaciones where personaje_id = p.id
    union select unnest(array[de, para]) from se_propuestas where personaje_id = p.id and estado = 'pendiente'
    union select de from se_solicitudes where personaje_id = p.id and estado = 'pendiente') q;
  for x in select id, para from se_propuestas where personaje_id = p.id and estado = 'pendiente' loop
    delete from notificaciones where tipo in ('cp_invita', 'se_propuesta') and usuario_id = x.para and clave in ('cp_invita:' || x.id, 'se_propuesta:' || x.id);
    delete from cp_avisos where tipo = 'se_propuesta' and usuario_id = x.para and clave = 'se_propuesta:' || x.id;
  end loop;
  update se_propuestas set estado = 'retirada', respondida_en = now() where personaje_id = p.id and estado = 'pendiente';
  update se_solicitudes set estado = 'rechazada', respondida_en = now() where personaje_id = p.id and estado = 'pendiente';
  delete from se_asignaciones where personaje_id = p.id;
  foreach u in array afectados loop
    -- Quien no tiene CP no se entera de lo de CP.
    if se_puede(u, amb) then perform se_avisar(u, 'se_eliminado', 'se_eliminado:' || p.id, p_admin, amb, p.grupo, d, 'soyese/grupo/' || p.grupo); end if;
  end loop;
  -- Importado (o con pactos ya sellados que contar): oculto. Creado a mano: fuera.
  if se_importado(p) or exists (select 1 from se_propuestas where p.id in (personaje_id, de_personaje)) then
    update se_personajes set oculto = true where id = p.id;
  else
    delete from se_personajes where id = p.id;
  end if;
  perform se_resolver(p.grupo);
end $$;

create or replace function public.se_fusionar_personajes(p_admin uuid, p_queda uuid, p_sobra uuid, p_foto_de uuid) returns void
language plpgsql security definer set search_path = public as $$
declare a se_personajes; b se_personajes; f se_personajes; amb text; u uuid; antes uuid[];
begin
  select * into a from se_personajes where id = p_queda;
  select * into b from se_personajes where id = p_sobra;
  if a.id is null or b.id is null or a.id = b.id or a.grupo <> b.grupo then raise exception 'No se pueden fusionar'; end if;
  perform pg_advisory_xact_lock(hashtext('se:' || a.grupo));
  amb := (select ambito from se_grupos where id = a.grupo);
  f := case when p_foto_de = b.id then b else a end;
  select coalesce(array_agg(usuario_id), '{}') into antes from se_asignaciones where personaje_id = a.id;
  -- Quien tuviera los dos se queda con uno.
  delete from se_asignaciones x where x.personaje_id = b.id and x.usuario_id = any(antes);
  update se_asignaciones set personaje_id = a.id where personaje_id = b.id;
  update se_propuestas set personaje_id = a.id where personaje_id = b.id;
  update se_propuestas set de_personaje = a.id where de_personaje = b.id;
  update se_solicitudes set personaje_id = a.id where personaje_id = b.id;
  update se_personajes set
    alias = (select array_agg(distinct x) from unnest(a.alias || b.alias || array[trim(regexp_replace(lower(b.nombre), '[^a-z0-9]+', ' ', 'g'))]) x where x <> ''),
    obras = (select coalesce(jsonb_agg(distinct x), '[]') from jsonb_array_elements(a.obras || b.obras) x),
    juegos = (select coalesce(jsonb_agg(distinct x), '[]') from jsonb_array_elements(a.juegos || b.juegos) x),
    actor = coalesce(a.actor, b.actor), persona_id = coalesce(a.persona_id, b.persona_id),
    descripcion = coalesce(a.descripcion, b.descripcion), wiki = coalesce(a.wiki, b.wiki),
    protagonista = a.protagonista or b.protagonista, orden = least(a.orden, b.orden),
    foto = f.foto, foto_auto = f.foto_auto, foto_tipo = f.foto_tipo, encuadre = f.encuadre,
    manual = true -- su nombre ya no lo cambia la importación
    where id = a.id;
  delete from se_personajes where id = b.id;
  -- Si cada uno lo tenía una persona, ahora está en disputa.
  if cardinality(antes) > 0 then
    for u in select usuario_id from se_asignaciones where personaje_id = a.id loop
      if exists (select 1 from se_asignaciones where personaje_id = a.id and usuario_id <> u and not (usuario_id = any(antes) and u = any(antes))) then
        perform se_avisar(u, 'se_disputa', 'se_disputa:' || a.id, (select usuario_id from se_asignaciones where personaje_id = a.id and usuario_id <> u order by creado_en desc limit 1), amb, a.grupo, se_datos(a.id), 'soyese/grupo/' || a.grupo);
      end if;
    end loop;
  end if;
  perform se_resolver(a.grupo);
end $$;

-- Volver a enseñar los importados que se ocultaron (al reimportar).
create or replace function public.se_recuperar_ocultos(p_grupo text) returns integer
language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  update se_personajes p set oculto = false where p.grupo = p_grupo and p.oculto and se_importado(p);
  get diagnostics n = row_count;
  return n;
end $$;

do $$
declare f text;
begin
  foreach f in array array['se_eliminar_personaje(uuid, uuid)', 'se_fusionar_personajes(uuid, uuid, uuid, uuid)', 'se_recuperar_ocultos(text)', 'se_resolver_solicitud(uuid, uuid, boolean)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end $$;

-- Los casos que ya hubiera.
do $$
declare g record;
begin
  for g in select distinct grupo from se_propuestas where estado = 'pendiente' union select distinct grupo from se_solicitudes where estado = 'pendiente' loop
    perform se_resolver(g.grupo);
  end loop;
end $$;
