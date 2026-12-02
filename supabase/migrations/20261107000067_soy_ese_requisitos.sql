-- =============================================================================
-- "Soy ese": requisitos, aplicados aquí (no solo en la interfaz).
--  · Solo quien ha jugado o visto algo de la saga puede ser un personaje o recibir una propuesta
--    (se_cumple): un juego que no esté Pendiente o con horas, o una película o serie Vista, Viendo o
--    La dejé.
--  · No se propone a quien ya tiene un personaje en esa saga (ni en disputa) ni una propuesta
--    pendiente. El segundo personaje solo lo pide uno mismo (y lo aprueba el admin).
-- =============================================================================
create or replace function public.se_cumple(p_usuario uuid, p_grupo text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare js bigint[];
begin
  if p_grupo ~ '^[sp]' then
    return exists (select 1 from cp_valoraciones where usuario_id = p_usuario and medio_id = p_grupo and estado in ('vista', 'viendo', 'dejada'));
  elsif p_grupo like 'c%' then
    return exists (select 1 from cp_valoraciones v where v.usuario_id = p_usuario and v.estado in ('vista', 'viendo', 'dejada') and (
      exists (select 1 from cp_sagas s, jsonb_array_elements(s.partes) x where s.id::text = substr(p_grupo, 2) and x ->> 'id' = v.medio_id)
      or exists (select 1 from medios m where m.id = v.medio_id and m.saga ->> 'id' = substr(p_grupo, 2))));
  end if;
  -- Los juegos del grupo y todas sus versiones fusionadas.
  if p_grupo like 'g%' then
    select array_agg(distinct juego_canonico(juego_id)) into js from sagas_juegos where saga_id = substr(p_grupo, 2)::uuid and not excluido;
  else
    js := array[juego_canonico(substr(p_grupo, 2)::bigint)];
  end if;
  if js is null then return false; end if;
  return exists (select 1 from valoraciones v where v.usuario_id = p_usuario and coalesce(v.estado, '') <> 'pendiente' and juego_canonico(v.juego_id) = any(js))
    or exists (select 1 from valoraciones_coleccion v join colecciones_juegos c on c.coleccion_id = v.coleccion_id
      where v.usuario_id = p_usuario and coalesce(v.estado, '') <> 'pendiente' and juego_canonico(c.juego_id) = any(js))
    or exists (select 1 from horas_extra h where h.usuario_id = p_usuario and h.horas > 0 and juego_canonico(h.juego_id) = any(js))
    or exists (select 1 from biblioteca b left join psn_igdb m on m.psn_title_id = b.psn_title_id
      where b.usuario_id = p_usuario and b.horas > 0 and (juego_canonico(coalesce(b.juego_id, m.igdb_id)) = any(js)
        or exists (select 1 from unnest(m.juegos) j where juego_canonico(j::bigint) = any(js))));
end $$;
revoke all on function public.se_cumple(uuid, text) from public, anon, authenticated;

-- Para la interfaz: quién cumple el requisito de un grupo.
create or replace function public.se_aptos(p_grupo text) returns uuid[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(id), '{}') from usuarios where activo and se_cumple(id, p_grupo)
$$;
revoke all on function public.se_aptos(text) from public;
grant execute on function public.se_aptos(text) to anon, authenticated, service_role;

-- "No has jugado esta saga" / "No has visto esta saga".
create or replace function public.se_falta(p_grupo text) returns text language sql immutable as $$
  select case when p_grupo ~ '^[gj]' then 'jugado' else 'visto' end
$$;

create or replace function public.se_reclamar(p_usuario uuid, p_personaje uuid, p_modo text default 'cambiar') returns text
language plpgsql security definer set search_path = public as $$
declare g record;
begin
  select x.id, x.ambito into g from se_personajes p join se_grupos x on x.id = p.grupo where p.id = p_personaje;
  if g.id is null or not se_puede(p_usuario, g.ambito) then raise exception 'No puedes'; end if;
  if not se_cumple(p_usuario, g.id) then raise exception 'Aún no has % esta saga', se_falta(g.id); end if;
  if p_modo = 'otro' and se_pedir_segundo(p_usuario, p_personaje) then return 'pedido'; end if;
  perform se_poner(p_usuario, p_personaje, p_modo);
  return 'puesto';
end $$;

create or replace function public.se_responder(p_usuario uuid, p_propuesta uuid, p_acepta boolean, p_modo text default 'cambiar') returns text
language plpgsql security definer set search_path = public as $$
declare x record;
begin
  select * into x from se_propuestas where id = p_propuesta and para = p_usuario and estado = 'pendiente' for update;
  if x.id is null then raise exception 'Esa propuesta ya no está pendiente'; end if;
  if p_acepta then
    if not se_puede(p_usuario, x.ambito) then raise exception 'No puedes'; end if;
    if not se_cumple(p_usuario, x.grupo) then raise exception 'Aún no has % esta saga', se_falta(x.grupo); end if;
    if se_suyo(p_usuario, x.grupo) is not null then raise exception 'Ya tienes un personaje en esta saga'; end if;
    perform se_poner(p_usuario, x.personaje_id, 'cambiar'); -- se_resolver() sella este pacto y avisa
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
  perform pg_advisory_xact_lock(hashtext('se:' || g.grupo));
  if exists (select 1 from se_asignaciones where usuario_id = p_de and personaje_id = p_personaje) then raise exception 'Ese personaje eres tú: renuncia antes'; end if;
  if not se_cumple(p_para, g.grupo) then raise exception 'No ha % esta saga', se_falta(g.grupo); end if;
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

-- Retirar una propuesta pendiente y su aviso.
create or replace function public.se_quitar_propuesta(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare x record;
begin
  update se_propuestas set estado = 'retirada', respondida_en = now() where id = p_id and estado = 'pendiente' returning * into x;
  if x.id is null then return; end if;
  delete from notificaciones where tipo in ('cp_invita', 'se_propuesta') and usuario_id = x.para and clave in ('cp_invita:' || x.id, 'se_propuesta:' || x.id);
  delete from cp_avisos where tipo = 'se_propuesta' and usuario_id = x.para and clave = 'se_propuesta:' || x.id;
end $$;
revoke all on function public.se_quitar_propuesta(uuid) from public, anon, authenticated;

create or replace function public.se_resolver(p_grupo text) returns void
language plpgsql security definer set search_path = public as $$
declare x record; amb text := (select ambito from se_grupos where id = p_grupo);
begin
  -- Peticiones de "segundo" de quien ya no es ninguno: pasa a ser la primera, sin más permiso.
  for x in select distinct on (s.de) s.* from se_solicitudes s join se_personajes p on p.id = s.personaje_id
    where s.grupo = p_grupo and s.tipo = 'segundo' and s.estado = 'pendiente' and not p.oculto
      and not exists (select 1 from se_asignaciones a where a.grupo = p_grupo and a.usuario_id = s.de) order by s.de, s.creado_en loop
    if not se_cumple(x.de, p_grupo) then
      update se_solicitudes set estado = 'rechazada', respondida_en = now() where id = x.id;
      continue;
    end if;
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
  -- Sin sentido: quien lo propuso se lo ha quedado, a quien se le propuso ya tiene otro (o no cumple el
  -- requisito), alguno ya no está, o el personaje se quitó.
  perform se_quitar_propuesta(pr.id) from se_propuestas pr where pr.grupo = p_grupo and pr.estado = 'pendiente' and (
      exists (select 1 from se_asignaciones a where a.personaje_id = pr.personaje_id and a.usuario_id = pr.de)
      or exists (select 1 from se_asignaciones a where a.grupo = p_grupo and a.usuario_id = pr.para)
      or not se_cumple(pr.para, p_grupo)
      or not exists (select 1 from usuarios where id = pr.de and activo) or not exists (select 1 from usuarios where id = pr.para and activo)
      or exists (select 1 from se_personajes p where p.id = pr.personaje_id and p.oculto));
end $$;
revoke all on function public.se_resolver(text) from public, anon, authenticated;
