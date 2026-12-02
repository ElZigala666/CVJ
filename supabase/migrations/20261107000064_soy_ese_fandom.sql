-- =============================================================================
-- "Soy ese" en videojuegos: personajes de toda la saga, fotos de las wikis de Fandom y encuadre.
--  · se_grupos.wikis: las wikis de Fandom de la saga (dominios), y cuándo se buscaron.
--  · se_personajes.encuadre { x, y, zoom }: qué trozo de la foto se ve (la foto se guarda entera).
--    protagonista, descripcion, juegos [{id, nombre}] y wiki {host, titulo}: la llena la función igdb.
--    wiki_mirado: cuándo se le buscó foto en Fandom (null = aún no).
-- Tarea cvj-fotos: cada hora, las sagas sin personajes y los personajes sin foto.
-- =============================================================================
alter table public.se_grupos add column if not exists wikis jsonb;
alter table public.se_grupos add column if not exists wikis_en timestamptz;
alter table public.se_personajes add column if not exists encuadre jsonb;
alter table public.se_personajes add column if not exists protagonista boolean not null default false;
alter table public.se_personajes add column if not exists descripcion text;
alter table public.se_personajes add column if not exists juegos jsonb not null default '[]';
alter table public.se_personajes add column if not exists wiki jsonb;
alter table public.se_personajes add column if not exists wiki_mirado timestamptz;
alter table public.se_personajes drop constraint if exists se_personajes_foto_tipo_check;
alter table public.se_personajes add constraint se_personajes_foto_tipo_check check (foto_tipo in ('fotograma', 'actor', 'igdb', 'fandom'));

do $$
begin
  if exists (select 1 from cron.job where jobname = 'cvj-fotos') then perform cron.unschedule('cvj-fotos'); end if;
end $$;
select cron.schedule('cvj-fotos', '41 * * * *', $c$
  select net.http_post(
    url := 'https://pthjktvmiaijhzvsbrnv.supabase.co/functions/v1/igdb',
    body := '{"accion":"se_fotos"}'::jsonb,
    headers := '{"Content-Type":"application/json"}'::jsonb,
    timeout_milliseconds := 140000
  );
$c$);
