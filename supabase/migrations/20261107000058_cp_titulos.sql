-- =============================================================================
-- CVJ · CP: "Quizá buscas" (buscar tolerando errores de escritura)
--
--  · cp_titulos: catálogo de los títulos más votados y populares de TMDB (solo lo justo para
--    enseñarlos). Lo escribe la función tmdb (acción "catalogo", tarea cp-catalogo, cada día un
--    trozo). busca / busca_original: sin acentos, signos ni artículo inicial.
--  · cp_parecidos(q): los candidatos que más se parecen; el orden final lo pone la app.
--    Sin índice de trigramas a propósito: son pocas filas y así la copia no depende de él.
-- =============================================================================

create extension if not exists pg_trgm with schema extensions;
create extension if not exists fuzzystrmatch with schema extensions;

create table if not exists public.cp_titulos (
  id              text primary key check (id ~ '^[ps][0-9]{1,9}$'),
  tipo            text not null check (tipo in ('pelicula', 'serie')),
  titulo          text not null,
  titulo_original text,
  anio            integer,
  poster          text,
  busca           text not null,
  busca_original  text not null default '',
  votos           integer not null default 0,
  popularidad     real not null default 0,
  actualizado_en  timestamptz not null default now()
);
alter table public.cp_titulos enable row level security;
drop policy if exists "publico_leer" on public.cp_titulos;
create policy "publico_leer" on public.cp_titulos for select to anon, authenticated using (true);
grant select on public.cp_titulos to anon, authenticated;
grant all on public.cp_titulos to service_role;

create or replace function public.cp_parecidos(q text)
returns setof public.cp_titulos language sql stable set search_path = public, extensions as $$
  with p as (select left(lower(trim(q)), 60) as q)
  select t.* from cp_titulos t, p
  where length(p.q) >= 3
  order by
    greatest(
      similarity(t.busca, p.q), similarity(t.busca_original, p.q),
      word_similarity(p.q, t.busca) * 0.95, word_similarity(p.q, t.busca_original) * 0.95,
      1 - levenshtein(left(t.busca, length(p.q) + 1), p.q)::real / length(p.q),
      1 - levenshtein(left(t.busca_original, length(p.q) + 1), p.q)::real / length(p.q),
      1 - levenshtein(left(t.busca, length(p.q)), p.q)::real / length(p.q)
    ) + 0.25 * ln(t.votos + 1) / ln(40000) desc
  limit 60;
$$;
grant execute on function public.cp_parecidos(text) to anon, authenticated, service_role;

do $$
begin
  if exists (select 1 from cron.job where jobname = 'cp-catalogo') then
    perform cron.unschedule('cp-catalogo');
  end if;
end $$;
select cron.schedule(
  'cp-catalogo',
  '41 5 * * *',
  $c$
  select net.http_post(
    url := 'https://pthjktvmiaijhzvsbrnv.supabase.co/functions/v1/tmdb',
    body := '{"accion":"catalogo"}'::jsonb,
    headers := '{"Content-Type":"application/json"}'::jsonb,
    timeout_milliseconds := 120000
  );
  $c$
);
