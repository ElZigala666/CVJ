-- =============================================================================
-- CVJ · CP: ajustes propios del portal, independientes de los de CVJ
--
--  · usuarios.cp_preferencias: { acento: '#RRGGBB' | null (el de CVJ), sala: 'clasica' |
--    'noir' | 'autocine' | 'deco', cabecera: { tipo: 'telon' | 'arte' | 'liso', medio },
--    barra: { pestanas, inicio }, cartelera: [ids de sección en su orden] }.
--  · Columna nueva en usuarios: su permiso de leer y de cambiar (migración 043).
-- =============================================================================

alter table public.usuarios add column if not exists cp_preferencias jsonb;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'usuarios_cp_preferencias_check') then
    alter table public.usuarios add constraint usuarios_cp_preferencias_check check (cp_preferencias is null or (jsonb_typeof(cp_preferencias) = 'object' and length(cp_preferencias::text) <= 4000));
  end if;
end $$;
grant select (cp_preferencias) on public.usuarios to anon, authenticated;
grant update (cp_preferencias) on public.usuarios to anon, authenticated;
