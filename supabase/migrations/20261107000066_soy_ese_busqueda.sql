-- "Soy ese" en videojuegos: búsqueda en todas las fuentes e importación más completa.
--  · se_personajes.buscable: sus nombres en español e inglés y alias (Wikidata), para buscar.
--  · se_personajes.anadido_por: lo añadió alguien desde una fuente (no se quita al reimportar).
--  · se_grupos: wikis_es (Fandom en español) y wikidata [{id, en, es, alias}].
alter table public.se_personajes add column if not exists buscable text[] not null default '{}';
alter table public.se_personajes add column if not exists anadido_por uuid references public.usuarios(id) on delete set null;
alter table public.se_grupos add column if not exists wikis_es jsonb;
alter table public.se_grupos add column if not exists wikidata jsonb;
create or replace function public.se_importado(p public.se_personajes) returns boolean
language sql immutable as $$
  select p.persona_id is not null or exists (select 1 from unnest(p.alias) a where a like 'igdb:%' or a like 'fandom:%')
$$;
