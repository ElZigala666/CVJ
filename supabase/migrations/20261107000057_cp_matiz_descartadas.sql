-- =============================================================================
-- CVJ · CP: cómo se vio cada cosa, descartadas de "Ponerse al día" e idioma y origen
--
--  · cp_valoraciones.matiz (solo con estado 'vista'): null = entera, 'ratos' = a ratos,
--    'hace' = hace mucho. Estas dos, por defecto, con cuenta_ranking = false.
--  · cp_descartadas: lo que cada uno ha pasado como "no la he visto" (medio_id sin clave
--    foránea: lo descartado no se guarda en medios).
--  · medios.idioma y medios.paises: para recomendar según lo que se ve.
-- =============================================================================

alter table public.cp_valoraciones add column if not exists matiz text check (matiz in ('ratos', 'hace'));
alter table public.medios add column if not exists idioma text;
alter table public.medios add column if not exists paises jsonb;

create table if not exists public.cp_descartadas (
  usuario_id  uuid not null references public.usuarios(id) on delete cascade,
  medio_id    text not null check (medio_id ~ '^[ps][0-9]{1,9}$'),
  creado_en   timestamptz not null default now(),
  primary key (usuario_id, medio_id)
);
alter table public.cp_descartadas enable row level security;
drop policy if exists "publico_leer" on public.cp_descartadas;
drop policy if exists "publico_crear" on public.cp_descartadas;
drop policy if exists "publico_editar" on public.cp_descartadas;
drop policy if exists "publico_borrar" on public.cp_descartadas;
create policy "publico_leer" on public.cp_descartadas for select to anon, authenticated using (true);
create policy "publico_crear" on public.cp_descartadas for insert to anon, authenticated with check (true);
create policy "publico_editar" on public.cp_descartadas for update to anon, authenticated using (true) with check (true);
create policy "publico_borrar" on public.cp_descartadas for delete to anon, authenticated using (true);
grant select, insert, update, delete on public.cp_descartadas to anon, authenticated, service_role;
