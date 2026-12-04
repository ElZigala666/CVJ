-- Banda sonora de una entrada de columna (opcional): el autor pega un enlace de Spotify (canción,
-- disco o lista) o de YouTube con un texto ("Para leer esto: jazz de fondo"). Se guarda lo que hace
-- falta para pintar la tarjeta sin pedir nada al leer:
--   { tipo: 'spotify'|'youtube', clase: 'track'|'album'|'playlist'|'video'|..., id, texto,
--     titulo, artista, portada }
alter table public.entradas add column if not exists banda_sonora jsonb;
