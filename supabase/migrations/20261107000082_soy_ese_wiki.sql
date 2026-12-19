-- =============================================================================
-- "Soy ese": el admin puede elegir la wiki de Fandom de una saga (se_grupos.wikis).
--  · wiki_manual: la puso él; ya no se busca sola.
-- =============================================================================
alter table public.se_grupos add column if not exists wiki_manual boolean not null default false;
