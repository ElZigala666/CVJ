-- "Soy ese": pedir varios personajes más de una saga en UNA solicitud (el admin aprueba todos, algunos o
-- ninguno) y permisos abiertos: quien lo tiene coge más personajes libres de esa saga sin pedirlo.
-- Ser uno más es siempre con personajes LIBRES: un extra nunca abre una disputa.

alter table public.se_solicitudes add column if not exists personajes uuid[];
alter table public.se_solicitudes add column if not exists aprobados uuid[];
update public.se_solicitudes set personajes = array[personaje_id] where tipo = 'segundo' and personajes is null;

create table if not exists public.se_permisos (
  grupo text not null references public.se_grupos(id) on delete cascade,
  usuario_id uuid not null references public.usuarios(id) on delete cascade,
  dado_por uuid references public.usuarios(id) on delete set null,
  creado_en timestamptz not null default now(),
  primary key (grupo, usuario_id)
);
alter table public.se_permisos enable row level security;
drop policy if exists "publico_leer" on public.se_permisos;
create policy "publico_leer" on public.se_permisos for select to anon, authenticated using (true);
revoke all on public.se_permisos from anon, authenticated;
grant select on public.se_permisos to anon, authenticated;
grant all on public.se_permisos to service_role;
do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'se_permisos') then
    alter publication supabase_realtime add table public.se_permisos;
  end if;
end $$;

create or replace function public.se_libre(p_personaje uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from se_personajes where id = p_personaje and not oculto)
    and not exists (select 1 from se_asignaciones where personaje_id = p_personaje)
$$;

-- "Mira, Bobby y Jinu", en el orden de la lista.
create or replace function public.se_lista(p_ids uuid[]) returns text
language sql stable security definer set search_path = public as $$
  select case when cardinality(l) < 2 then l[1] else array_to_string(l[1:cardinality(l) - 1], ', ') || ' y ' || l[cardinality(l)] end
  from (select array_agg(p.nombre order by q.n) l from unnest(p_ids) with ordinality q(pid, n) join se_personajes p on p.id = q.pid) t
$$;

-- → 'pedido' (una solicitud con todos) | 'puesto' (con permiso abierto, o el admin: ya son suyos).
create or replace function public.se_pedir_varios(p_usuario uuid, p_grupo text, p_personajes uuid[]) returns text
language plpgsql security definer set search_path = public as $$
declare g se_grupos; ids uuid[]; pid uuid; u uuid; nueva uuid;
begin
  select * into g from se_grupos where id = p_grupo;
  if g.id is null or not se_puede(p_usuario, g.ambito) then raise exception 'No puedes'; end if;
  if not se_cumple(p_usuario, p_grupo) then raise exception 'Aún no has % esta saga', se_falta(p_grupo); end if;
  perform pg_advisory_xact_lock(hashtext('se:' || p_grupo));
  if se_suyo(p_usuario, p_grupo) is null then raise exception 'Elige primero tu personaje en esta saga'; end if;
  -- Sin repetir y sin los que ya había pedido.
  select array_agg(t.pid order by t.n) into ids from (select q.pid, min(q.n) n from unnest(p_personajes) with ordinality q(pid, n) group by q.pid) t
    where not exists (select 1 from se_solicitudes s where s.de = p_usuario and s.tipo = 'segundo' and s.estado = 'pendiente' and t.pid = any(s.personajes));
  if ids is null then
    if cardinality(p_personajes) > 0 then return 'pedido'; end if;
    raise exception 'Elige al menos un personaje';
  end if;
  if cardinality(ids) > 30 then raise exception 'Como mucho, 30 a la vez'; end if;
  foreach pid in array ids loop
    if not exists (select 1 from se_personajes where id = pid and grupo = p_grupo and not oculto) then raise exception 'Ese personaje no existe'; end if;
    if not se_libre(pid) then raise exception '% ya no está libre', (select nombre from se_personajes where id = pid); end if;
  end loop;
  if not sincroniza(p_usuario) and (select count(*) from se_asignaciones where usuario_id = p_usuario) + cardinality(ids) > 3 then
    raise exception 'Sin una plataforma conectada, como mucho 3 personajes. Conecta una para desbloquearlo.';
  end if;
  if (select es_admin from usuarios where id = p_usuario) or exists (select 1 from se_permisos where grupo = p_grupo and usuario_id = p_usuario) then
    foreach pid in array ids loop perform se_poner(p_usuario, pid, 'otro'); end loop;
    return 'puesto';
  end if;
  if (select count(*) from se_solicitudes where de = p_usuario and estado = 'pendiente') >= 10 then raise exception 'Ya tienes 10 solicitudes sin responder'; end if;
  insert into se_solicitudes (ambito, grupo, tipo, personaje_id, personajes, de) values (g.ambito, p_grupo, 'segundo', ids[1], ids, p_usuario) returning id into nueva;
  for u in select id from usuarios where activo and es_admin loop
    perform se_avisar(u, 'se_solicitud', 'se_solicitud:' || nueva, p_usuario, g.ambito, p_grupo,
      jsonb_build_object('solicitud', 'segundo', 'grupo', p_grupo, 'saga', g.nombre, 'personaje_id', ids[1], 'personaje', se_lista(ids), 'n', cardinality(ids),
        'ya', (select se_lista(array_agg(personaje_id order by creado_en, id)) from se_asignaciones where grupo = p_grupo and usuario_id = p_usuario)),
      'soyese/solicitudes');
  end loop;
  return 'pedido';
end $$;

create or replace function public.se_reclamar(p_usuario uuid, p_personaje uuid, p_modo text default 'cambiar') returns text
language plpgsql security definer set search_path = public as $$
declare g record;
begin
  select x.id, x.ambito into g from se_personajes p join se_grupos x on x.id = p.grupo where p.id = p_personaje;
  if g.id is null or not se_puede(p_usuario, g.ambito) then raise exception 'No puedes'; end if;
  if not se_cumple(p_usuario, g.id) then raise exception 'Aún no has % esta saga', se_falta(g.id); end if;
  if p_modo = 'otro' and se_suyo(p_usuario, g.id) is not null then return se_pedir_varios(p_usuario, g.id, array[p_personaje]); end if;
  perform se_poner(p_usuario, p_personaje, p_modo);
  return 'puesto';
end $$;
drop function if exists public.se_pedir_segundo(uuid, uuid);

-- p_personajes: los aprobados (null = todos). p_permiso: además, podrá coger más de esa saga sin pedirlo.
-- Los que ya no estén libres (o no le quepan sin plataforma) se quedan fuera.
drop function if exists public.se_resolver_solicitud(uuid, uuid, boolean);
create or replace function public.se_resolver_solicitud(p_admin uuid, p_id uuid, p_aprueba boolean, p_personajes uuid[] default null, p_permiso boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s se_solicitudes; saga text; pid uuid; si uuid[] := '{}'; fuera uuid[] := '{}'; no uuid[]; permiso boolean := false;
begin
  select * into s from se_solicitudes where id = p_id;
  if s.id is null then raise exception 'Esa solicitud ya está resuelta'; end if;
  perform pg_advisory_xact_lock(hashtext('se:' || s.grupo));
  update se_solicitudes set estado = case when p_aprueba then 'aprobada' else 'rechazada' end, respondida_en = now()
    where id = p_id and estado = 'pendiente' returning * into s;
  if s.id is null then raise exception 'Esa solicitud ya está resuelta'; end if;
  saga := (select nombre from se_grupos where id = s.grupo);
  if s.tipo <> 'segundo' then
    perform se_avisar(s.de, case when p_aprueba then 'se_solicitud_si' else 'se_solicitud_no' end, 'se_solicitud:' || s.id, p_admin, s.ambito, s.grupo,
      jsonb_build_object('solicitud', s.tipo, 'personaje', coalesce((select nombre from se_personajes where id = s.personaje_id), s.nombre), 'saga', saga), 'soyese/grupo/' || s.grupo);
    return '{}';
  end if;
  if p_aprueba then
    foreach pid in array s.personajes loop
      continue when p_personajes is not null and not (pid = any(p_personajes));
      if se_libre(pid) and (sincroniza(s.de) or (select count(*) from se_asignaciones where usuario_id = s.de) < 3) then
        perform se_poner(s.de, pid, 'otro');
        si := si || pid;
      else fuera := fuera || pid; end if;
    end loop;
    if cardinality(si) = 0 then
      raise exception '%', case when cardinality(fuera) = 0 then 'Marca al menos uno' else 'No se le puede dar ninguno: ya son de alguien o, sin plataforma conectada, no le caben más' end;
    end if;
    if p_permiso then
      insert into se_permisos (grupo, usuario_id, dado_por) values (s.grupo, s.de, p_admin) on conflict do nothing;
      permiso := true;
    end if;
  end if;
  no := array(select q.pid from unnest(s.personajes) with ordinality q(pid, n) where not (q.pid = any(si)) order by q.n);
  update se_solicitudes set aprobados = si where id = s.id;
  if p_aprueba and cardinality(no) > 0 then -- en el aviso del admin, "Aprobada en parte"
    update notificaciones set datos = datos || '{"resuelto": "parcial"}' where tipo = 'se_solicitud' and clave = 'se_solicitud:' || s.id;
    update cp_avisos set datos = datos || '{"resuelto": "parcial"}' where tipo = 'se_solicitud' and clave = 'se_solicitud:' || s.id;
  end if;
  perform se_avisar(s.de, case when p_aprueba then 'se_solicitud_si' else 'se_solicitud_no' end, 'se_solicitud:' || s.id, p_admin, s.ambito, s.grupo,
    jsonb_build_object('solicitud', 'segundo', 'saga', saga, 'grupo', s.grupo, 'personaje', se_lista(case when p_aprueba then si else no end),
      'negados', case when p_aprueba and cardinality(no) > 0 then se_lista(no) end, 'n_negados', cardinality(no), 'permiso', permiso), 'soyese/grupo/' || s.grupo);
  return jsonb_build_object('puestos', se_lista(si), 'fuera', se_lista(fuera), 'permiso', permiso);
end $$;

-- Solo cambia lo de las solicitudes (ahora pueden llevar varios personajes).
create or replace function public.se_resolver(p_grupo text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare x record; amb text := (select ambito from se_grupos where id = p_grupo);
begin
  -- Lo que pedía y ya es, sobra.
  for x in select s.id, array(select q.pid from unnest(s.personajes) with ordinality q(pid, n)
        where not exists (select 1 from se_asignaciones a where a.personaje_id = q.pid and a.usuario_id = s.de) order by q.n) as quedan
      from se_solicitudes s where s.grupo = p_grupo and s.tipo = 'segundo' and s.estado = 'pendiente'
        and exists (select 1 from se_asignaciones a where a.personaje_id = any(s.personajes) and a.usuario_id = s.de) loop
    if cardinality(x.quedan) = 0 then update se_solicitudes set estado = 'aprobada', respondida_en = now() where id = x.id;
    else update se_solicitudes set personajes = x.quedan, personaje_id = x.quedan[1] where id = x.id; end if;
  end loop;
  -- Pedía ser alguien más y ya no es ninguno: el primero libre de los que pedía pasa a ser el suyo, sin
  -- más permiso; los demás siguen esperando.
  for x in select distinct on (s.de) s.*, q.pid from se_solicitudes s, unnest(s.personajes) with ordinality q(pid, n)
    where s.grupo = p_grupo and s.tipo = 'segundo' and s.estado = 'pendiente' and se_libre(q.pid)
      and not exists (select 1 from se_asignaciones a where a.grupo = p_grupo and a.usuario_id = s.de) order by s.de, s.creado_en, q.n loop
    if not se_cumple(x.de, p_grupo) then
      update se_solicitudes set estado = 'rechazada', respondida_en = now() where id = x.id;
      continue;
    end if;
    if cardinality(x.personajes) = 1 then update se_solicitudes set estado = 'aprobada', respondida_en = now() where id = x.id;
    else update se_solicitudes set personajes = array_remove(personajes, x.pid), personaje_id = (array_remove(personajes, x.pid))[1] where id = x.id; end if;
    insert into se_asignaciones (ambito, grupo, personaje_id, usuario_id) values (amb, p_grupo, x.pid, x.de) on conflict do nothing;
  end loop;
  -- Propuesta que ya se ha cumplido: pacto aceptado.
  for x in select pr.* from se_propuestas pr where pr.grupo = p_grupo and pr.estado = 'pendiente'
      and exists (select 1 from se_asignaciones a where a.personaje_id = pr.personaje_id and a.usuario_id = pr.para) loop
    update se_propuestas set estado = 'aceptada', respondida_en = now(), de_personaje = se_suyo(x.de, p_grupo) where id = x.id;
    perform se_avisar(x.de, 'se_aceptada', 'se_respuesta:' || x.id, x.para, amb, p_grupo,
      se_datos(x.personaje_id) || jsonb_build_object('propuesta_id', x.id), 'soyese/grupo/' || p_grupo);
  end loop;
  -- Sin sentido: quien lo propuso se lo ha quedado, a quien se le propuso ya tiene otro (o no cumple el
  -- requisito), alguno ya no está, o el personaje se quitó.
  perform se_quitar_propuesta(pr.id) from se_propuestas pr where pr.grupo = p_grupo and pr.estado = 'pendiente' and (
      exists (select 1 from se_asignaciones a where a.personaje_id = pr.personaje_id and a.usuario_id = pr.de)
      or exists (select 1 from se_asignaciones a where a.grupo = p_grupo and a.usuario_id = pr.para)
      or not exists (select 1 from usuarios where id = pr.de and activo) or not exists (select 1 from usuarios where id = pr.para and activo)
      or exists (select 1 from se_personajes p where p.id = pr.personaje_id and p.oculto));
end $function$;

create or replace function public.se_eliminar_personaje(p_admin uuid, p_personaje uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
    union select de from se_solicitudes where (personaje_id = p.id or p.id = any(personajes)) and estado = 'pendiente') q;
  for x in select id, para from se_propuestas where personaje_id = p.id and estado = 'pendiente' loop
    delete from notificaciones where tipo in ('cp_invita', 'se_propuesta') and usuario_id = x.para and clave in ('cp_invita:' || x.id, 'se_propuesta:' || x.id);
    delete from cp_avisos where tipo = 'se_propuesta' and usuario_id = x.para and clave = 'se_propuesta:' || x.id;
  end loop;
  update se_propuestas set estado = 'retirada', respondida_en = now() where personaje_id = p.id and estado = 'pendiente';
  -- Si pedía varios, se queda con los demás.
  update se_solicitudes set personajes = array_remove(personajes, p.id), personaje_id = (array_remove(personajes, p.id))[1]
    where estado = 'pendiente' and p.id = any(personajes) and cardinality(personajes) > 1;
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
end $function$;

create or replace function public.se_fusionar_personajes(p_admin uuid, p_queda uuid, p_sobra uuid, p_foto_de uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
  update se_solicitudes set personajes = case when a.id = any(personajes) then array_remove(personajes, b.id) else array_replace(personajes, b.id, a.id) end
    where b.id = any(personajes);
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
end $function$;

revoke all on function public.se_libre(uuid), public.se_lista(uuid[]), public.se_resolver_solicitud(uuid, uuid, boolean, uuid[], boolean) from public, anon, authenticated;
revoke all on function public.se_pedir_varios(uuid, text, uuid[]) from public;
grant execute on function public.se_pedir_varios(uuid, text, uuid[]) to anon, authenticated, service_role;
grant execute on function public.se_libre(uuid), public.se_lista(uuid[]), public.se_resolver_solicitud(uuid, uuid, boolean, uuid[], boolean) to service_role;
