-- =============================================================================
-- Avisos que se responden (pactos, solicitudes, recomendaciones, reanimaciones, apelaciones,
-- propuestas): al resolverse, en cualquier sitio, el aviso lo dice (datos.resuelto) y se da por
-- leído si ya no hay nada que hacer. Y una limpieza diaria de avisos de cosas que ya no existen.
-- =============================================================================
create or replace function public.resolver_avisos(p_campo text, p_id uuid, p_estado text, p_tipos text[], p_leer boolean default true) returns void
language plpgsql security definer set search_path = public as $$
begin
  update notificaciones set datos = datos || jsonb_build_object('resuelto', p_estado), leida = leida or p_leer, en_resumen = true
    where tipo = any (p_tipos) and datos ->> p_campo = p_id::text;
  update cp_avisos set datos = datos || jsonb_build_object('resuelto', p_estado), leida = leida or p_leer
    where tipo = any (p_tipos) and datos ->> p_campo = p_id::text;
  -- "Novedades en CP": si ya no queda ninguna sin leer.
  if found then
    update notificaciones n set leida = true, en_resumen = true where n.tipo = 'cp' and not n.leida
      and not exists (select 1 from cp_avisos a where a.usuario_id = n.usuario_id and not a.leida);
  end if;
end $$;
revoke all on function public.resolver_avisos(text, uuid, text, text[], boolean) from public, anon, authenticated;

create or replace function public.avisos_al_resolver() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_table_name = 'se_propuestas' then
    if new.estado = 'retirada' then
      delete from notificaciones where tipo in ('cp_invita', 'se_propuesta') and datos ->> 'propuesta_id' = new.id::text;
      delete from cp_avisos where tipo = 'se_propuesta' and datos ->> 'propuesta_id' = new.id::text;
      update notificaciones n set leida = true, en_resumen = true where n.tipo = 'cp' and not n.leida
        and not exists (select 1 from cp_avisos a where a.usuario_id = n.usuario_id and not a.leida);
    elsif new.estado <> 'pendiente' then
      perform resolver_avisos('propuesta_id', new.id, new.estado, array['se_propuesta', 'cp_invita']);
    end if;
  elsif tg_table_name = 'se_solicitudes' then
    if new.estado <> 'pendiente' then
      update notificaciones set datos = datos || jsonb_build_object('resuelto', new.estado), leida = true, en_resumen = true where tipo = 'se_solicitud' and clave = 'se_solicitud:' || new.id;
      update cp_avisos set datos = datos || jsonb_build_object('resuelto', new.estado), leida = true where tipo = 'se_solicitud' and clave = 'se_solicitud:' || new.id;
    end if;
  elsif tg_table_name in ('recomendaciones', 'cp_recomendaciones') then
    if new.respuesta is not null then perform resolver_avisos('rec_id', new.id, new.respuesta, array['rec', 'cp_invita']);
    elsif new.hecha_en is not null then perform resolver_avisos('rec_id', new.id, 'hecha', array['rec', 'cp_invita']); end if;
  elsif tg_table_name = 'reanimaciones' then
    if new.estado in ('completada', 'vetada', 'anulada', 'caducada') then
      perform resolver_avisos('reanimacion_id', new.id, new.estado, array['reanimacion_sin_codigo', 'reanimacion_pronto']);
      perform resolver_avisos('reanimacion_id', new.id, new.estado, array['reanimacion', 'reanimacion_respondida'], false);
    end if;
  elsif tg_table_name = 'apelaciones' then
    if new.estado <> 'pendiente' then perform resolver_avisos('apelacion_id', new.id, new.estado, array['apelacion']); end if;
  elsif tg_table_name = 'propuestas' then
    if new.estado in ('aceptada', 'rechazada', 'caducada') then perform resolver_avisos('propuesta_id', new.id, new.estado, array['propuesta', 'propuesta_apoyo']); end if;
  end if;
  return new;
end $$;
do $$
declare t text;
begin
  foreach t in array array['se_propuestas', 'se_solicitudes', 'recomendaciones', 'cp_recomendaciones', 'reanimaciones', 'apelaciones', 'propuestas'] loop
    execute format('drop trigger if exists zz_avisos_al_resolver on public.%I', t);
    execute format('create trigger zz_avisos_al_resolver after update on public.%I for each row execute function public.avisos_al_resolver()', t);
  end loop;
end $$;

-- Aceptar un pacto borraba su aviso (y rechazarlo no): ahora los dos se quedan, con su respuesta.
do $$
declare def text := pg_get_functiondef('public.se_resolver(text)'::regprocedure);
begin
  def := regexp_replace(def, '\s+delete from notificaciones where tipo in \(''cp_invita'', ''se_propuesta''\) and usuario_id = x\.para[^;]*;', '');
  def := regexp_replace(def, '\s+delete from cp_avisos where tipo = ''se_propuesta'' and usuario_id = x\.para[^;]*;', '');
  execute def;
end $$;

-- Al expulsar a alguien: fuera sus propuestas de pacto y solicitudes sin responder.
create or replace function public.se_al_expulsar() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.activo and not new.activo then
    perform se_quitar_propuesta(id) from se_propuestas where estado = 'pendiente' and new.id in (de, para);
    update se_solicitudes set estado = 'rechazada', respondida_en = now() where de = new.id and estado = 'pendiente';
  end if;
  return new;
end $$;
drop trigger if exists se_al_expulsar on public.usuarios;
create trigger se_al_expulsar after update of activo on public.usuarios for each row execute function public.se_al_expulsar();

-- Limpieza: avisos de cosas o personas que ya no existen.
create or replace function public.limpiar_huerfanos() returns integer
language plpgsql security definer set search_path = public as $$
declare total integer := 0; k integer;
begin
  delete from notificaciones n where
    (n.datos ->> 'sujeto' is not null and not exists (select 1 from usuarios u where u.id::text = n.datos ->> 'sujeto'))
    or (cardinality(n.actores) > 0 and not exists (select 1 from usuarios u where u.id = any (n.actores)))
    or (n.datos ->> 'entrada_id' is not null and not exists (select 1 from entradas e where e.id::text = n.datos ->> 'entrada_id'))
    or (n.datos ->> 'juego_id' is not null and not exists (select 1 from juegos j where j.igdb_id::text = n.datos ->> 'juego_id'))
    or (n.datos ->> 'evento_id' is not null and not exists (select 1 from eventos e where e.id::text = n.datos ->> 'evento_id'))
    or (n.datos ->> 'reanimacion_id' is not null and not exists (select 1 from reanimaciones r where r.id::text = n.datos ->> 'reanimacion_id'))
    or (n.datos ->> 'apelacion_id' is not null and not exists (select 1 from apelaciones a where a.id::text = n.datos ->> 'apelacion_id'))
    or (n.tipo like 'propuesta%' and not exists (select 1 from propuestas p where p.id::text = n.datos ->> 'propuesta_id'))
    or (n.tipo in ('se_propuesta', 'se_aceptada', 'se_rechazada') and not exists (select 1 from se_propuestas p where p.id::text = n.datos ->> 'propuesta_id'))
    or (n.tipo = 'cp_invita' and n.datos ->> 'propuesta_id' is not null and not exists (select 1 from se_propuestas p where p.id::text = n.datos ->> 'propuesta_id'))
    or (n.datos ->> 'rec_id' is not null and not exists (select 1 from recomendaciones r where r.id::text = n.datos ->> 'rec_id') and not exists (select 1 from cp_recomendaciones r where r.id::text = n.datos ->> 'rec_id'))
    or (n.tipo = 'se_foto' and not exists (select 1 from se_fotos_cambios f where f.id::text = n.datos ->> 'cambio_id'))
    or (n.tipo = 'respuesta' and n.n = 1 and not exists (select 1 from comentarios c where c.id::text = n.datos ->> 'comentario_id'))
    or (n.tipo in ('reaccion', 'respuesta') and not exists (select 1 from valoraciones v where v.id::text = n.datos ->> 'objetivo_id')
      and not exists (select 1 from valoraciones_coleccion v where v.id::text = n.datos ->> 'objetivo_id') and not exists (select 1 from entradas e where e.id::text = n.datos ->> 'objetivo_id'));
  get diagnostics k = row_count; total := total + k;
  delete from cp_avisos n where
    (cardinality(n.actores) > 0 and not exists (select 1 from usuarios u where u.id = any (n.actores)))
    or (n.tipo in ('resena', 'reaccion') and not exists (select 1 from cp_valoraciones v where v.id::text = n.datos ->> 'valoracion_id'))
    or (n.tipo in ('se_propuesta', 'se_aceptada', 'se_rechazada') and not exists (select 1 from se_propuestas p where p.id::text = n.datos ->> 'propuesta_id'))
    or (n.datos ->> 'rec_id' is not null and not exists (select 1 from cp_recomendaciones r where r.id::text = n.datos ->> 'rec_id'));
  get diagnostics k = row_count; total := total + k;
  perform se_quitar_propuesta(p.id) from se_propuestas p where p.estado = 'pendiente'
    and exists (select 1 from usuarios u where u.id in (p.de, p.para) and not u.activo);
  update se_solicitudes s set estado = 'rechazada', respondida_en = now() where s.estado = 'pendiente' and exists (select 1 from usuarios u where u.id = s.de and not u.activo);
  update notificaciones n set leida = true, en_resumen = true where n.tipo = 'cp' and not n.leida
    and not exists (select 1 from cp_avisos a where a.usuario_id = n.usuario_id and not a.leida);
  return total;
end $$;
revoke all on function public.limpiar_huerfanos() from public, anon, authenticated;

-- Lo ya resuelto antes de esta migración.
do $$
begin
  perform resolver_avisos('propuesta_id', id, estado, array['se_propuesta', 'cp_invita']) from se_propuestas where estado in ('aceptada', 'rechazada');
  delete from notificaciones n using se_propuestas p where p.estado = 'retirada' and n.tipo in ('se_propuesta', 'cp_invita') and n.datos ->> 'propuesta_id' = p.id::text;
  delete from cp_avisos n using se_propuestas p where p.estado = 'retirada' and n.tipo = 'se_propuesta' and n.datos ->> 'propuesta_id' = p.id::text;
  perform resolver_avisos('rec_id', id, coalesce(respuesta, 'hecha'), array['rec', 'cp_invita']) from recomendaciones where respuesta is not null or hecha_en is not null;
  perform resolver_avisos('rec_id', id, coalesce(respuesta, 'hecha'), array['rec', 'cp_invita']) from cp_recomendaciones where respuesta is not null or hecha_en is not null;
  perform resolver_avisos('reanimacion_id', id, estado, array['reanimacion_sin_codigo', 'reanimacion_pronto']) from reanimaciones where estado in ('completada', 'vetada', 'anulada', 'caducada');
  perform resolver_avisos('reanimacion_id', id, estado, array['reanimacion', 'reanimacion_respondida'], false) from reanimaciones where estado in ('completada', 'vetada', 'anulada', 'caducada');
  perform resolver_avisos('apelacion_id', id, estado, array['apelacion']) from apelaciones where estado <> 'pendiente';
  perform resolver_avisos('propuesta_id', id, estado, array['propuesta', 'propuesta_apoyo']) from propuestas where estado in ('aceptada', 'rechazada', 'caducada');
  update notificaciones n set datos = n.datos || jsonb_build_object('resuelto', s.estado), leida = true, en_resumen = true from se_solicitudes s where s.estado <> 'pendiente' and n.clave = 'se_solicitud:' || s.id and n.tipo = 'se_solicitud';
  update cp_avisos n set datos = n.datos || jsonb_build_object('resuelto', s.estado), leida = true from se_solicitudes s where s.estado <> 'pendiente' and n.clave = 'se_solicitud:' || s.id and n.tipo = 'se_solicitud';
  perform limpiar_huerfanos();
end $$;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'cvj-limpieza';
    perform cron.schedule('cvj-limpieza', '7 4 * * *', 'select public.limpiar_huerfanos()');
  end if;
end $$;
