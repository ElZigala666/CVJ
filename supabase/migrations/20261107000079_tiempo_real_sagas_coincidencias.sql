-- 079 · Tiempo real, sagas de CP solo manuales y "Queréis ver lo mismo".

-- 1. Tiempo real (Supabase Realtime): avisos, Soy ese, propuestas, recomendaciones y CP. La app solo
--    usa el aviso de "esto ha cambiado" y vuelve a pedirlo (js/tiempo-real.js).
do $$
declare t text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then create publication supabase_realtime; end if;
  foreach t in array array['notificaciones', 'recomendaciones', 'propuestas', 'propuestas_votos', 'reanimaciones', 'apelaciones', 'eventos',
    'se_asignaciones', 'se_propuestas', 'se_solicitudes', 'se_apoyos', 'cp_avisos', 'cp_recomendaciones', 'cp_valoraciones', 'cp_reacciones'] loop
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

-- 2. Sagas de CP: ya no se sigue ninguna por haber visto algo. Las que se seguían solas y de las que
--    hay 2 películas vistas o más pasan a seguidas a mano; las de una sola, fuera. Las elegidas a mano
--    (cp_preferencias.sagas.si) no se tocan. Solo una vez (marca 'v').
with vistas as (
  select v.usuario_id, (m.saga->>'id')::bigint saga
  from cp_valoraciones v join medios m on m.id = v.medio_id
  where v.estado in ('vista', 'viendo', 'dejada') and m.saga->>'id' is not null
  group by 1, 2 having count(*) >= 2
), nuevas as (
  select u.id,
    coalesce((select jsonb_agg(distinct x.s) from (
      select (e.value #>> '{}')::bigint s from jsonb_array_elements(coalesce(u.cp_preferencias->'sagas'->'si', '[]')) e
      union
      select v.saga from vistas v where v.usuario_id = u.id
        and not coalesce(u.cp_preferencias->'sagas'->'no', '[]') @> to_jsonb(v.saga)
    ) x), '[]') si
  from usuarios u
  where u.cp_activo and coalesce(u.cp_preferencias->'sagas'->>'v', '') <> '2'
)
update usuarios u set cp_preferencias = coalesce(u.cp_preferencias, '{}') || jsonb_build_object('sagas',
  jsonb_build_object('v', 2, 'si', n.si, 'no', coalesce(u.cp_preferencias->'sagas'->'no', '[]')))
from nuevas n where n.id = u.id;

-- 3. "Mateo y tú queréis ver ...": las parejas ya avisadas (a < b). Las que había antes, sin aviso.
create table if not exists public.cp_coincidencias (
  a uuid not null references public.usuarios(id) on delete cascade,
  b uuid not null references public.usuarios(id) on delete cascade,
  medio_id text not null references public.medios(id) on delete cascade,
  creado_en timestamptz not null default now(),
  primary key (a, b, medio_id)
);
alter table public.cp_coincidencias enable row level security; -- sin políticas: privada
revoke all on public.cp_coincidencias from anon, authenticated;
insert into public.cp_coincidencias (a, b, medio_id)
  select x.usuario_id, y.usuario_id, x.medio_id from cp_valoraciones x join cp_valoraciones y
    on x.medio_id = y.medio_id and x.usuario_id < y.usuario_id and x.estado = 'quiero' and y.estado = 'quiero'
  on conflict do nothing;

CREATE OR REPLACE FUNCTION public.cp_aviso_valoracion_cuerpo(nv cp_valoraciones, ov cp_valoraciones, p_op text)
 RETURNS cp_valoraciones
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  u record;
  antes text := case when p_op = 'UPDATE' then ov.estado else null end;
  avisados uuid[] := '{}';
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

  -- Coincidencia nueva en Quiero ver: a los dos, una sola vez por pareja y título.
  if nv.estado = 'quiero' and antes is distinct from 'quiero' then
    for u in select v.usuario_id from cp_valoraciones v join usuarios x on x.id = v.usuario_id and x.activo and x.cp_activo
        where v.medio_id = nv.medio_id and v.estado = 'quiero' and v.usuario_id <> nv.usuario_id loop
      insert into cp_coincidencias (a, b, medio_id) values (least(u.usuario_id, nv.usuario_id), greatest(u.usuario_id, nv.usuario_id), nv.medio_id)
        on conflict do nothing;
      if found then
        perform cp_avisar(u.usuario_id, 'coinciden', 'mi', 'coinciden:' || nv.medio_id, nv.usuario_id, nv.medio_id, '{}'::jsonb);
        perform cp_avisar(nv.usuario_id, 'coinciden', 'mi', 'coinciden:' || nv.medio_id, u.usuario_id, nv.medio_id, '{}'::jsonb);
      end if;
    end loop;
  end if;

  if nv.favorita and (p_op = 'INSERT' or not ov.favorita) then
    for u in select usuario_id from cp_valoraciones where medio_id = nv.medio_id and usuario_id <> nv.usuario_id and not (usuario_id = any(avisados)) loop
      perform cp_avisar(u.usuario_id, 'favorita', 'mi', 'favorita:' || nv.medio_id, nv.usuario_id, nv.medio_id, '{}'::jsonb);
    end loop;
  end if;
  return nv;
end $function$;
