-- 081 · "Soy ese" en CP: la foto del personaje (AniList en anime, la wiki de Fandom en lo demás) y no la del
-- actor. La busca la función tmdb (acción se_fotos) en los personajes con wiki_mirado null.
alter table public.se_personajes drop constraint if exists se_personajes_foto_tipo_check;
alter table public.se_personajes add constraint se_personajes_foto_tipo_check check (foto_tipo in ('fotograma', 'actor', 'igdb', 'fandom', 'anilist'));

-- Cualquiera puede elegir también una imagen de AniList.
create or replace function public.se_cambiar_foto(p_usuario uuid, p_personaje uuid, p_foto text, p_encuadre jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare p se_personajes; amb text; antes jsonb; despues jsonb; e jsonb; nuevo uuid; u uuid;
begin
  select * into p from se_personajes where id = p_personaje and not oculto for update;
  amb := (select ambito from se_grupos where id = p.grupo);
  if p.id is null or not se_puede(p_usuario, amb) then raise exception 'No puedes cambiarla'; end if;
  if p_foto is not null and (length(p_foto) > 480 or p_foto !~ '^https://(image\.tmdb\.org/t/p/|images\.igdb\.com/igdb/image/upload/|static\.wikia\.nocookie\.net/|s4\.anilist\.co/file/anilistcdn/character/)[^\s"''<>]+$') then
    raise exception 'Elige una de las imágenes que salen en la lista';
  end if;
  if p_foto is null and p.foto is null and p.foto_auto is null then raise exception 'Aún no tiene foto'; end if;
  e := case when jsonb_typeof(p_encuadre) = 'object' then jsonb_build_object(
    'x', least(100, greatest(0, coalesce((p_encuadre ->> 'x')::numeric, 50))),
    'y', least(100, greatest(0, coalesce((p_encuadre ->> 'y')::numeric, 18))),
    'zoom', least(8, greatest(1, coalesce((p_encuadre ->> 'zoom')::numeric, 1)))) end;
  antes := se_foto_de(p);
  update se_personajes set foto = case when p_foto is null then foto else jsonb_build_object('url', p_foto) end, encuadre = e where id = p.id returning * into p;
  despues := se_foto_de(p);
  if antes = despues then return; end if;
  insert into se_fotos_cambios (personaje_id, usuario_id, antes, despues) values (p.id, p_usuario, antes, despues) returning id into nuevo;
  for u in select id from usuarios where activo and es_admin and id <> p_usuario loop
    perform notificar(u, 'se_foto', 'mi', 'se_foto:' || nuevo, p_usuario,
      se_datos(p.id) || jsonb_build_object('cambio_id', nuevo, 'antes', antes, 'despues', despues, 'reencuadre', p_foto is null), '#soyese/grupo/' || p.grupo, 25);
    update notificaciones set en_resumen = true where usuario_id = u and clave = 'se_foto:' || nuevo; -- sin capas al entrar
  end loop;
end $$;

-- Los que ya tienen un fotograma suyo, o un encuadre puesto a mano, se quedan como están.
update public.se_personajes p set wiki_mirado = now()
from public.se_grupos g
where g.id = p.grupo and g.ambito = 'cp' and p.wiki_mirado is null and (p.foto_tipo = 'fotograma' or p.encuadre is not null);

-- Cada hora, los que falten por mirar (no hace nada si no hay).
do $$
begin
  if exists (select 1 from cron.job where jobname = 'cp-fotos') then perform cron.unschedule('cp-fotos'); end if;
end $$;
select cron.schedule('cp-fotos', '17 * * * *', $c$
  select net.http_post(
    url := 'https://pthjktvmiaijhzvsbrnv.supabase.co/functions/v1/tmdb',
    body := '{"accion":"se_fotos"}'::jsonb,
    headers := '{"Content-Type":"application/json"}'::jsonb,
    timeout_milliseconds := 140000
  );
$c$);
