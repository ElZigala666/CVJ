-- CP: más títulos de cada película o serie, para buscarla por cualquiera de ellos y para el ajuste
-- "Títulos en: español / original / inglés".
--  · titulo_en: el título en inglés (null = sin mirar o sin traducción inglesa).
--  · titulos_alt: los títulos alternativos de TMDB (otros países, romanizaciones: "Kimi no na wa").
-- Los escribe la función tmdb al guardar la ficha.
alter table public.medios add column if not exists titulo_en text;
alter table public.medios add column if not exists titulos_alt text[];
