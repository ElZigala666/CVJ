-- =============================================================================
-- CVJ · CP: series largas (más de 100 episodios) = "A ratos" por defecto
--
--  · Las ya vistas con el matiz "Entera" pasan a "A ratos". A cada afectado, un aviso
--    'cp_ratos' (notificaciones: sale una vez a pantalla completa, lo apunta preferencias.vistos;
--    no va en "Mientras no estabas")
--    y otro 'ratos' en los avisos de CP, con la lista en datos.series.
--  · cp_importar: las series largas vistas entran como "A ratos".
-- =============================================================================
do $$
declare x record;
begin
  perform set_config('cp.importando', '1', true); -- sin avisos a los demás
  for x in
    select v.usuario_id, jsonb_agg(jsonb_build_object('id', m.id, 'titulo', m.titulo, 'poster', m.poster) order by m.titulo) as series, array_agg(v.id) as ids
    from cp_valoraciones v join medios m on m.id = v.medio_id
    where m.tipo = 'serie' and m.episodios > 100 and v.estado = 'vista' and v.matiz is null
      and not exists (select 1 from notificaciones n where n.usuario_id = v.usuario_id and n.clave = 'cp_ratos')
    group by v.usuario_id
  loop
    -- Sin nota, "a ratos" no cuenta en la tier list (cuentaPorDefecto).
    update cp_valoraciones set matiz = 'ratos', cuenta_ranking = cuenta_ranking and nota is not null where id = any (x.ids);
    insert into notificaciones (usuario_id, tipo, categoria, clave, actores, datos, destino, prioridad, en_resumen)
    values (x.usuario_id, 'cp_ratos', 'mi', 'cp_ratos', '{}', jsonb_build_object('series', x.series), '#cp/avisos', 95, true);
    insert into cp_avisos (usuario_id, tipo, categoria, clave, actores, medio_id, datos)
    values (x.usuario_id, 'ratos', 'mi', 'ratos', '{}', null, jsonb_build_object('series', x.series));
  end loop;
  perform set_config('cp.importando', '', true);
end $$;

create or replace function public.cp_importar(p_usuario uuid, p_filas jsonb)
returns integer language plpgsql security definer set search_path = public as $$
declare k integer;
begin
  if not exists (select 1 from usuarios where id = p_usuario and activo and cp_activo) then
    raise exception 'Sin CP activado';
  end if;
  perform set_config('cp.importando', '1', true);
  insert into cp_valoraciones (usuario_id, medio_id, estado, nota, matiz, cuenta_ranking, estado_en, creado_en, actualizado_en)
  select p_usuario, f->>'medio_id', f->>'estado',
         case when f->>'nota' is null then null else least(10, greatest(0, round((f->>'nota')::numeric, 1))) end,
         case when larga then 'ratos' end,
         not (larga and f->>'nota' is null),
         coalesce((f->>'estado_en')::timestamptz, now()), now(), now()
  from (
    select f, f->>'estado' = 'vista' and m.tipo = 'serie' and coalesce(m.episodios, 0) > 100 as larga
    from jsonb_array_elements(p_filas) f join medios m on m.id = f->>'medio_id'
    where f->>'estado' in ('vista', 'quiero', 'viendo', 'dejada')
  ) t
  on conflict (usuario_id, medio_id) do nothing;
  get diagnostics k = row_count;
  perform set_config('cp.importando', '', true);
  return k;
end $$;
revoke all on function public.cp_importar(uuid, jsonb) from public;
grant execute on function public.cp_importar(uuid, jsonb) to anon, authenticated, service_role;
