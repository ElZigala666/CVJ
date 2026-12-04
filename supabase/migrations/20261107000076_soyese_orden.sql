-- Soy ese: el orden de mis personajes y de mis sagas en el perfil (modo "Ordenar"); la vitrina de
-- CVJ y la de CP los enseñan así a todos.
--  · usuarios.se_orden: { "g": [grupo, ...], "p": [personaje_id, ...] }. Lo que no está va detrás,
--    en el orden de siempre.
--  · Columna nueva en usuarios: su permiso de leer y de cambiar (migración 043).
alter table public.usuarios add column if not exists se_orden jsonb;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'usuarios_se_orden_check') then
    alter table public.usuarios add constraint usuarios_se_orden_check check (se_orden is null or (jsonb_typeof(se_orden) = 'object' and length(se_orden::text) <= 20000));
  end if;
end $$;
grant select (se_orden) on public.usuarios to anon, authenticated;
grant update (se_orden) on public.usuarios to anon, authenticated;
