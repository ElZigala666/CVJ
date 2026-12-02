-- =============================================================================
-- CVJ · CP: temporadas de las series
--
--  · medios.temporadas_info: [{ n, nombre, anio, episodios, poster }] (las emitidas, sin la 0).
--    null = aún sin mirar (se rellena al pedir la ficha).
--  · cp_temporadas: la nota de cada persona a cada temporada (opcional). Solo sale en la ficha
--    de la serie: no cuenta en la tier list ni avisa a nadie.
-- =============================================================================

alter table public.medios add column if not exists temporadas_info jsonb;

create table if not exists public.cp_temporadas (
  usuario_id      uuid not null references public.usuarios(id) on delete cascade,
  medio_id        text not null references public.medios(id) on delete cascade,
  temporada       smallint not null check (temporada between 1 and 200),
  nota            numeric(3,1) not null check (nota >= 0 and nota <= 10),
  actualizado_en  timestamptz not null default now(),
  primary key (usuario_id, medio_id, temporada)
);
alter table public.cp_temporadas enable row level security;
drop policy if exists "publico_leer" on public.cp_temporadas;
drop policy if exists "publico_crear" on public.cp_temporadas;
drop policy if exists "publico_editar" on public.cp_temporadas;
drop policy if exists "publico_borrar" on public.cp_temporadas;
create policy "publico_leer" on public.cp_temporadas for select to anon, authenticated using (true);
create policy "publico_crear" on public.cp_temporadas for insert to anon, authenticated with check (true);
create policy "publico_editar" on public.cp_temporadas for update to anon, authenticated using (true) with check (true);
create policy "publico_borrar" on public.cp_temporadas for delete to anon, authenticated using (true);
grant select, insert, update, delete on public.cp_temporadas to anon, authenticated, service_role;
