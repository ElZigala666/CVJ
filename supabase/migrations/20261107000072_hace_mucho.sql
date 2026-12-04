-- "Hace mucho": lo que se jugó (CVJ) o se vio (CP) hace tanto que no se recuerda bien.
-- Se trata casi como no jugado / no visto: no pide nota, no sale en la valoración rápida ni en
-- "sin nota", y no cuenta en la tier list salvo que se meta a mano.
--  · CVJ: valoraciones.hace_mucho y valoraciones_coleccion.hace_mucho (marca sí/no).
--  · CP: ya existe cp_valoraciones.matiz = 'hace'; ahora tampoco cuenta por defecto con nota.

alter table public.valoraciones add column if not exists hace_mucho boolean not null default false;
alter table public.valoraciones_coleccion add column if not exists hace_mucho boolean not null default false;

-- Lo visto hace mucho en CP deja de contar en la tier list (antes contaba si tenía nota).
update public.cp_valoraciones set cuenta_ranking = false where matiz = 'hace' and cuenta_ranking is distinct from false;
