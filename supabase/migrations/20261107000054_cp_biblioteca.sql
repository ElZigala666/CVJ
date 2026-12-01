-- =============================================================================
-- CVJ · CP: biblioteca, contar en la tier list e importar
--
--  · cp_valoraciones.cuenta_ranking: como en CVJ, si cuenta en mi tier list (por defecto, sí).
--  · cp_importar(p_usuario, p_filas): guarda de una vez lo importado de Letterboxd o IMDb
--    (lo que ya estaba marcado no se toca) SIN avisos a nadie (no es actividad nueva).
--    p_filas: [{ medio_id, estado, nota, estado_en }]. Los medios ya tienen que estar en
--    medios (la función tmdb, acción "guardar_medios"). Devuelve cuántas filas ha guardado.
-- =============================================================================

alter table public.cp_valoraciones add column if not exists cuenta_ranking boolean not null default true;

-- El cuerpo de siempre (migración 052), como función normal para poder saltarlo al importar.
create or replace function public.cp_aviso_valoracion_cuerpo(nv cp_valoraciones, ov cp_valoraciones, p_op text)
returns cp_valoraciones language plpgsql security definer set search_path = public as $$
declare
  u record;
  antes text := case when p_op = 'UPDATE' then ov.estado else null end;
  avisados uuid[] := '{}';
  n integer;
  comun integer;
begin
  if not exists (select 1 from usuarios where id = nv.usuario_id and activo and cp_activo) then return nv; end if;

  if nv.estado in ('vista', 'dejada') and antes is distinct from nv.estado then
    for u in select usuario_id from cp_valoraciones where medio_id = nv.medio_id and estado = 'quiero' and usuario_id <> nv.usuario_id loop
      perform cp_avisar(u.usuario_id, 'vista_quiero', 'mi', 'vista_quiero:' || nv.medio_id, nv.usuario_id, nv.medio_id,
        jsonb_build_object('nota', nv.nota, 'estado', nv.estado));
      avisados := array_append(avisados, u.usuario_id);
    end loop;
    if nv.estado = 'vista' then
      for u in select usuario_id from cp_valoraciones where medio_id = nv.medio_id and estado = 'vista' and usuario_id <> nv.usuario_id loop
        select count(*) into comun from cp_valoraciones a join cp_valoraciones b on a.medio_id = b.medio_id
          where a.usuario_id = nv.usuario_id and b.usuario_id = u.usuario_id and a.estado = 'vista' and b.estado = 'vista';
        if comun in (5, 10, 25, 50, 100, 200) then
          perform cp_avisar(u.usuario_id, 'comun', 'grupo', 'comun:' || least(u.usuario_id, nv.usuario_id) || ':' || comun, nv.usuario_id, nv.medio_id, jsonb_build_object('n', comun));
          perform cp_avisar(nv.usuario_id, 'comun', 'grupo', 'comun:' || least(u.usuario_id, nv.usuario_id) || ':' || comun, u.usuario_id, nv.medio_id, jsonb_build_object('n', comun));
        end if;
      end loop;
    end if;
  end if;

  if coalesce(trim(nv.resena), '') <> '' and (p_op = 'INSERT' or coalesce(ov.resena, '') is distinct from nv.resena) then
    for u in select id from usuarios where activo and cp_activo and id <> nv.usuario_id and not (id = any(avisados)) loop
      perform cp_avisar(u.id, 'resena', 'grupo', 'resena:' || nv.id, nv.usuario_id, nv.medio_id,
        jsonb_build_object('nota', nv.nota, 'valoracion_id', nv.id));
    end loop;
  end if;

  if nv.estado = 'quiero' and antes is distinct from 'quiero' then
    select count(*) into n from cp_valoraciones where medio_id = nv.medio_id and estado = 'quiero';
    for u in select usuario_id from cp_valoraciones where medio_id = nv.medio_id and estado = 'quiero' and usuario_id <> nv.usuario_id loop
      perform cp_avisar(u.usuario_id, 'quiero_tambien', 'mi', 'quiero_tambien:' || nv.medio_id, nv.usuario_id, nv.medio_id, jsonb_build_object('total', n));
    end loop;
  end if;

  if nv.favorita and (p_op = 'INSERT' or not ov.favorita) then
    for u in select usuario_id from cp_valoraciones where medio_id = nv.medio_id and usuario_id <> nv.usuario_id and not (usuario_id = any(avisados)) loop
      perform cp_avisar(u.usuario_id, 'favorita', 'mi', 'favorita:' || nv.medio_id, nv.usuario_id, nv.medio_id, '{}'::jsonb);
    end loop;
  end if;
  return nv;
end $$;

-- Los avisos de CP no salen mientras se importa.
create or replace function public.cp_aviso_valoracion_si() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if coalesce(current_setting('cp.importando', true), '') = '1' then return new; end if;
  return cp_aviso_valoracion_cuerpo(new, case when tg_op = 'UPDATE' then old else null end, tg_op);
end $$;

drop trigger if exists cp_avisos_valoraciones on public.cp_valoraciones;
create trigger cp_avisos_valoraciones after insert or update on public.cp_valoraciones for each row execute function public.cp_aviso_valoracion_si();

create or replace function public.cp_importar(p_usuario uuid, p_filas jsonb)
returns integer language plpgsql security definer set search_path = public as $$
declare k integer;
begin
  if not exists (select 1 from usuarios where id = p_usuario and activo and cp_activo) then
    raise exception 'Sin CP activado';
  end if;
  perform set_config('cp.importando', '1', true);
  insert into cp_valoraciones (usuario_id, medio_id, estado, nota, estado_en, creado_en, actualizado_en)
  select p_usuario, f->>'medio_id', f->>'estado',
         case when f->>'nota' is null then null else least(10, greatest(0, round((f->>'nota')::numeric, 1))) end,
         coalesce((f->>'estado_en')::timestamptz, now()), now(), now()
  from jsonb_array_elements(p_filas) f
  where f->>'estado' in ('vista', 'quiero', 'viendo', 'dejada')
    and exists (select 1 from medios m where m.id = f->>'medio_id')
  on conflict (usuario_id, medio_id) do nothing;
  get diagnostics k = row_count;
  perform set_config('cp.importando', '', true);
  return k;
end $$;
revoke all on function public.cp_importar(uuid, jsonb) from public;
grant execute on function public.cp_importar(uuid, jsonb) to anon, authenticated, service_role;
