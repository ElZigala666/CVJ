-- CP: respuestas de TMDB guardadas unas horas (filas de "Descubrir"). Solo la usa la función tmdb.
create table if not exists public.cp_cache (
  clave  text primary key,
  datos  jsonb not null,
  hasta  timestamptz not null
);
alter table public.cp_cache enable row level security;
revoke all on public.cp_cache from anon, authenticated;
grant all on public.cp_cache to service_role;
