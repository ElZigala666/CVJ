-- =============================================================================
-- CVJ · CP: sagas de películas (la colección oficial de TMDB)
--
--  · medios.saga: la colección de TMDB de una película: { id, nombre } o { id: null } (no
--    tiene). null = aún sin mirar (se rellena al pedir la ficha).
--  · cp_sagas: caché de cada colección: nombre, póster, fondo y sus películas en orden de
--    estreno [{ id: 'p…', titulo, anio, fecha, poster }]. La escribe la función tmdb.
-- =============================================================================

alter table public.medios add column if not exists saga jsonb;

create table if not exists public.cp_sagas (
  id              integer primary key,
  nombre          text not null,
  poster          text,
  fondo           text,
  partes          jsonb not null default '[]',
  actualizado_en  timestamptz not null default now()
);
alter table public.cp_sagas enable row level security;
drop policy if exists "publico_leer" on public.cp_sagas;
create policy "publico_leer" on public.cp_sagas for select to anon, authenticated using (true);
grant select on public.cp_sagas to anon, authenticated;
grant all on public.cp_sagas to service_role;
