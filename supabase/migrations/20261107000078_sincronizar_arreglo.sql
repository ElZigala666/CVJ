-- Arreglo de exigir_sincronizar() (migración 077): cada tabla tiene su columna de autor y el CASE con
-- new.de / new.autor_id fallaba en las que no la tienen. Se lee de la fila como JSON.
create or replace function public.exigir_sincronizar() returns trigger
language plpgsql security definer set search_path = public as $$
declare f jsonb := to_jsonb(new); uid uuid; n integer;
begin
  uid := (case tg_table_name
    when 'recomendaciones' then f ->> 'de' when 'cp_recomendaciones' then f ->> 'de'
    when 'reanimaciones' then f ->> 'autor_id' when 'propuestas' then f ->> 'autor_id'
    when 'se_asignaciones' then f ->> 'usuario_id' when 'usuarios' then f ->> 'id' end)::uuid;
  if uid is null or sincroniza(uid) then return new; end if;
  if tg_table_name = 'se_asignaciones' then
    select count(*) into n from se_asignaciones where usuario_id = uid;
    if n < 3 then return new; end if;
    raise exception 'Sin una plataforma conectada, como mucho 3 personajes. Conecta una para desbloquearlo.';
  end if;
  if tg_table_name = 'usuarios' then
    if (f -> 'preferencias' -> 'icono') is not distinct from (to_jsonb(old) -> 'preferencias' -> 'icono') then return new; end if;
    raise exception 'Conecta una plataforma para cambiar el icono de la app.';
  end if;
  raise exception 'Conecta una plataforma (PlayStation, Xbox o Steam) para desbloquearlo.';
end $$;
