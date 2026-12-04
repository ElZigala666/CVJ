-- Recomendaciones: una respuesta más, 'ya' ("Ya la había visto" / "Ya lo había jugado").
--  · No cuenta como recomendación acertada: la nota que le ponga no llega a quien la mandó como
--    "lo jugó / la vio por fin" (sin hecha_en ni aviso rec_hecha).
--  · A quien la mandó le llega un aviso rec_ya ("Nico ya la había visto").

do $$
declare t text;
begin
  foreach t in array array['recomendaciones', 'cp_recomendaciones'] loop
    execute format('alter table public.%I drop constraint if exists %I', t, t || '_respuesta_check');
    execute format('alter table public.%I add constraint %I check (respuesta in (''si'', ''no'', ''ya''))', t, t || '_respuesta_check');
  end loop;
end $$;

create or replace function public.recomendacion_aviso() returns trigger language plpgsql security definer set search_path = public as $$
declare d jsonb; m record;
begin
  if tg_table_name = 'recomendaciones' then
    d := jsonb_build_object('juego_id', new.juego_id, 'rec_id', new.id, 'texto', new.mensaje);
    if tg_op = 'INSERT' then
      perform notificar(new.para, 'rec', 'mi', 'rec:' || new.id, new.de, d, '#juego/' || new.juego_id, 75);
    elsif new.respuesta = 'no' and old.respuesta is distinct from 'no' then
      perform notificar(new.de, 'rec_no', 'mi', 'rec_no:' || new.id, new.para, d - 'texto', '#juego/' || new.juego_id, 65, true);
    elsif new.respuesta = 'ya' and old.respuesta is distinct from 'ya' then
      perform notificar(new.de, 'rec_ya', 'mi', 'rec_ya:' || new.id, new.para, d - 'texto', '#juego/' || new.juego_id, 60, true);
    end if;
  else
    d := jsonb_build_object('rec_id', new.id, 'texto', new.mensaje);
    if tg_op = 'INSERT' then
      if se_puede(new.para, 'cp') then
        perform cp_avisar(new.para, 'rec', 'mi', 'rec:' || new.id, new.de, new.medio_id, d);
      else
        select tipo, titulo, tmdb_id into m from medios where id = new.medio_id;
        perform cp_invitar(new.para, new.de, new.id::text, d || jsonb_build_object('que', 'rec', 'medio', m.tipo, 'titulo', m.titulo),
          '#cp/' || m.tipo || '/' || m.tmdb_id);
      end if;
    elsif new.respuesta = 'no' and old.respuesta is distinct from 'no'
      and not exists (select 1 from cp_avisos where usuario_id = new.de and clave = 'rec_no:' || new.id) then
      perform cp_avisar(new.de, 'rec_no', 'mi', 'rec_no:' || new.id, new.para, new.medio_id, d - 'texto');
    elsif new.respuesta = 'ya' and old.respuesta is distinct from 'ya'
      and not exists (select 1 from cp_avisos where usuario_id = new.de and clave = 'rec_ya:' || new.id) then
      perform cp_avisar(new.de, 'rec_ya', 'mi', 'rec_ya:' || new.id, new.para, new.medio_id, d - 'texto');
    end if;
  end if;
  return new;
end $$;

-- Lo jugó y le puso nota: una vez, al que lo recomendó (salvo que ya lo hubiera jugado: 'ya').
create or replace function public.recomendacion_jugada() returns trigger language plpgsql security definer set search_path = public as $$
declare r record;
begin
  if new.nota is null or new.estado = 'pendiente' then return new; end if;
  for r in select * from recomendaciones x where x.para = new.usuario_id and x.respuesta is distinct from 'ya' and (
      (tg_table_name = 'valoraciones' and juego_canonico(x.juego_id) = juego_canonico((to_jsonb(new) ->> 'juego_id')::bigint))
      or (tg_table_name = 'valoraciones_coleccion' and exists (select 1 from colecciones_juegos c
        where c.coleccion_id = (to_jsonb(new) ->> 'coleccion_id')::uuid and juego_canonico(c.juego_id) = juego_canonico(x.juego_id)))) loop
    update recomendaciones set nota = new.nota, hecha_en = coalesce(hecha_en, now()) where id = r.id;
    if r.hecha_en is null then
      perform notificar(r.de, 'rec_hecha', 'mi', 'rec_hecha:' || r.id, r.para,
        jsonb_build_object('juego_id', r.juego_id, 'rec_id', r.id, 'nota', new.nota), '#juego/' || r.juego_id, 70, true);
    end if;
  end loop;
  return new;
end $$;

create or replace function public.recomendacion_vista() returns trigger language plpgsql security definer set search_path = public as $$
declare r record;
begin
  if new.nota is null or new.estado is null or new.estado not in ('vista', 'dejada') then return new; end if;
  for r in select * from cp_recomendaciones where para = new.usuario_id and medio_id = new.medio_id and respuesta is distinct from 'ya' loop
    update cp_recomendaciones set nota = new.nota, hecha_en = coalesce(hecha_en, now()) where id = r.id;
    if r.hecha_en is null then
      perform cp_avisar(r.de, 'rec_hecha', 'mi', 'rec_hecha:' || r.id, r.para, r.medio_id, jsonb_build_object('rec_id', r.id, 'nota', new.nota));
    end if;
  end loop;
  return new;
end $$;
