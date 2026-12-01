-- =============================================================================
-- CVJ · CP: un solo aviso por acción
--
--  · Ver y marcar favorita a la vez avisaba dos veces a quien la tenía en Quiero ver
--    ("la ha visto" y "la ha puesto entre sus favoritas"): ahora, solo lo primero.
-- =============================================================================

-- Al guardar una valoración: lo que interesa a los demás.
create or replace function public.cp_aviso_valoracion() returns trigger language plpgsql security definer set search_path = public as $$
declare
  u record;
  antes text := case when tg_op = 'UPDATE' then old.estado else null end;
  avisados uuid[] := '{}';
  n integer;
  comun integer;
  m record;
begin
  if not exists (select 1 from usuarios where id = new.usuario_id and activo and cp_activo) then return new; end if;
  select tipo, titulo into m from medios where id = new.medio_id;

  -- La ha visto (o ha terminado / dejado la serie) y otros la tenían en Quiero ver.
  if new.estado in ('vista', 'dejada') and antes is distinct from new.estado then
    for u in select usuario_id from cp_valoraciones where medio_id = new.medio_id and estado = 'quiero' and usuario_id <> new.usuario_id loop
      perform cp_avisar(u.usuario_id, 'vista_quiero', 'mi', 'vista_quiero:' || new.medio_id, new.usuario_id, new.medio_id,
        jsonb_build_object('nota', new.nota, 'estado', new.estado));
      avisados := array_append(avisados, u.usuario_id);
    end loop;
    -- Películas (o series) vistas en común: 5, 10, 25, 50, 100.
    if new.estado = 'vista' then
      for u in select usuario_id from cp_valoraciones where medio_id = new.medio_id and estado = 'vista' and usuario_id <> new.usuario_id loop
        select count(*) into comun from cp_valoraciones a join cp_valoraciones b on a.medio_id = b.medio_id
          where a.usuario_id = new.usuario_id and b.usuario_id = u.usuario_id and a.estado = 'vista' and b.estado = 'vista';
        if comun in (5, 10, 25, 50, 100, 200) then
          perform cp_avisar(u.usuario_id, 'comun', 'grupo', 'comun:' || least(u.usuario_id, new.usuario_id) || ':' || comun, new.usuario_id, new.medio_id, jsonb_build_object('n', comun));
          perform cp_avisar(new.usuario_id, 'comun', 'grupo', 'comun:' || least(u.usuario_id, new.usuario_id) || ':' || comun, u.usuario_id, new.medio_id, jsonb_build_object('n', comun));
        end if;
      end loop;
    end if;
  end if;

  -- Reseña nueva o cambiada: a todos los de CP (menos a los que ya se ha avisado arriba).
  if coalesce(trim(new.resena), '') <> '' and (tg_op = 'INSERT' or coalesce(old.resena, '') is distinct from new.resena) then
    for u in select id from usuarios where activo and cp_activo and id <> new.usuario_id and not (id = any(avisados)) loop
      perform cp_avisar(u.id, 'resena', 'grupo', 'resena:' || new.id, new.usuario_id, new.medio_id,
        jsonb_build_object('nota', new.nota, 'valoracion_id', new.id));
    end loop;
  end if;

  -- También la quiere ver: a los que ya la tenían en Quiero ver.
  if new.estado = 'quiero' and antes is distinct from 'quiero' then
    select count(*) into n from cp_valoraciones where medio_id = new.medio_id and estado = 'quiero';
    for u in select usuario_id from cp_valoraciones where medio_id = new.medio_id and estado = 'quiero' and usuario_id <> new.usuario_id loop
      perform cp_avisar(u.usuario_id, 'quiero_tambien', 'mi', 'quiero_tambien:' || new.medio_id, new.usuario_id, new.medio_id, jsonb_build_object('total', n));
    end loop;
  end if;

  -- Favorita nueva: a los que la tienen en alguna lista.
  if new.favorita and (tg_op = 'INSERT' or not old.favorita) then
    for u in select usuario_id from cp_valoraciones where medio_id = new.medio_id and usuario_id <> new.usuario_id and not (usuario_id = any(avisados)) loop
      perform cp_avisar(u.usuario_id, 'favorita', 'mi', 'favorita:' || new.medio_id, new.usuario_id, new.medio_id, '{}'::jsonb);
    end loop;
  end if;
  return new;
end $$;
