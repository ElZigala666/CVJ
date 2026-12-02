-- =============================================================================
-- Recomendaciones a amigos, por separado: recomendaciones (juegos, CVJ) y
-- cp_recomendaciones (películas y series, CP).
--  · respuesta: null (sin responder) | 'si' (La veré / Lo jugaré) | 'no' (Ni de coña).
--  · hecha_en y nota: cuándo la vio o lo jugó y le puso nota (lo pone el servidor).
--  · No se recomienda lo que esa persona ya ha visto o jugado (se ignora al insertar).
--  · Avisos: al recibirla, al rechazarla y al puntuarla. Los de CP, solo en CP.
-- =============================================================================
create table if not exists public.recomendaciones (
  id            uuid primary key default gen_random_uuid(),
  de            uuid not null references public.usuarios(id) on delete cascade,
  para          uuid not null references public.usuarios(id) on delete cascade,
  juego_id      bigint not null references public.juegos(igdb_id) on delete cascade,
  mensaje       text check (mensaje is null or length(mensaje) <= 200),
  respuesta     text check (respuesta in ('si', 'no')),
  respondida_en timestamptz,
  hecha_en      timestamptz,
  nota          numeric(3,1),
  creado_en     timestamptz not null default now(),
  unique (de, para, juego_id),
  check (de <> para)
);
create table if not exists public.cp_recomendaciones (
  id            uuid primary key default gen_random_uuid(),
  de            uuid not null references public.usuarios(id) on delete cascade,
  para          uuid not null references public.usuarios(id) on delete cascade,
  medio_id      text not null references public.medios(id) on delete cascade,
  mensaje       text check (mensaje is null or length(mensaje) <= 200),
  respuesta     text check (respuesta in ('si', 'no')),
  respondida_en timestamptz,
  hecha_en      timestamptz,
  nota          numeric(3,1),
  creado_en     timestamptz not null default now(),
  unique (de, para, medio_id),
  check (de <> para)
);
create index if not exists recomendaciones_para on public.recomendaciones (para, juego_id);
create index if not exists cp_recomendaciones_para on public.cp_recomendaciones (para, medio_id);

do $$
declare t text; c text;
begin
  foreach t in array array['recomendaciones', 'cp_recomendaciones'] loop
    c := case t when 'recomendaciones' then 'juego_id' else 'medio_id' end;
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "publico_leer" on public.%I', t);
    execute format('drop policy if exists "publico_crear" on public.%I', t);
    execute format('drop policy if exists "publico_editar" on public.%I', t);
    execute format('create policy "publico_leer" on public.%I for select to anon, authenticated using (true)', t);
    execute format('create policy "publico_crear" on public.%I for insert to anon, authenticated with check (true)', t);
    execute format('create policy "publico_editar" on public.%I for update to anon, authenticated using (true) with check (true)', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to anon, authenticated', t);
    execute format('grant insert (id, de, para, %I, mensaje) on public.%I to anon, authenticated', c, t);
    execute format('grant update (respuesta) on public.%I to anon, authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;

create or replace function public.juego_canonico(p bigint) returns bigint
language sql stable security definer set search_path = public as $$
  select coalesce((select principal_id from juegos_alias where alias_id = p limit 1), p)
$$;

-- Lo ya jugado o visto no se recomienda; la fecha de la respuesta la pone el servidor.
create or replace function public.recomendacion_antes() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' then
    if new.respuesta is distinct from old.respuesta then new.respondida_en := now(); end if;
    return new;
  end if;
  if tg_table_name = 'recomendaciones' then
    new.juego_id := juego_canonico(new.juego_id);
    if exists (select 1 from valoraciones v where v.usuario_id = new.para and v.estado <> 'pendiente' and juego_canonico(v.juego_id) = new.juego_id)
      or exists (select 1 from valoraciones_coleccion v join colecciones_juegos c on c.coleccion_id = v.coleccion_id
        where v.usuario_id = new.para and v.estado <> 'pendiente' and juego_canonico(c.juego_id) = new.juego_id) then return null; end if;
  else
    if not exists (select 1 from usuarios where id = new.para and activo and cp_activo) then return null; end if;
    if exists (select 1 from cp_valoraciones v where v.usuario_id = new.para and v.medio_id = new.medio_id and v.estado in ('vista', 'viendo', 'dejada')) then return null; end if;
  end if;
  return new;
end $$;

create or replace function public.recomendacion_aviso() returns trigger language plpgsql security definer set search_path = public as $$
declare d jsonb;
begin
  if tg_table_name = 'recomendaciones' then
    d := jsonb_build_object('juego_id', new.juego_id, 'rec_id', new.id, 'texto', new.mensaje);
    if tg_op = 'INSERT' then
      perform notificar(new.para, 'rec', 'mi', 'rec:' || new.id, new.de, d, '#juego/' || new.juego_id, 75);
    elsif new.respuesta = 'no' and old.respuesta is distinct from 'no' then
      perform notificar(new.de, 'rec_no', 'mi', 'rec_no:' || new.id, new.para, d - 'texto', '#juego/' || new.juego_id, 65, true);
    end if;
  else
    d := jsonb_build_object('rec_id', new.id, 'texto', new.mensaje);
    if tg_op = 'INSERT' then
      perform cp_avisar(new.para, 'rec', 'mi', 'rec:' || new.id, new.de, new.medio_id, d);
    elsif new.respuesta = 'no' and old.respuesta is distinct from 'no'
      and not exists (select 1 from cp_avisos where usuario_id = new.de and clave = 'rec_no:' || new.id) then
      perform cp_avisar(new.de, 'rec_no', 'mi', 'rec_no:' || new.id, new.para, new.medio_id, d - 'texto');
    end if;
  end if;
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array['recomendaciones', 'cp_recomendaciones'] loop
    execute format('drop trigger if exists recomendacion_antes on public.%I', t);
    execute format('drop trigger if exists recomendacion_aviso on public.%I', t);
    execute format('create trigger recomendacion_antes before insert or update on public.%I for each row execute function public.recomendacion_antes()', t);
    execute format('create trigger recomendacion_aviso after insert or update of respuesta on public.%I for each row execute function public.recomendacion_aviso()', t);
  end loop;
end $$;

-- Lo jugó y le puso nota: una vez, al que lo recomendó. Después, la nota se mantiene al día.
create or replace function public.recomendacion_jugada() returns trigger language plpgsql security definer set search_path = public as $$
declare r record;
begin
  if new.nota is null or new.estado = 'pendiente' then return new; end if;
  for r in select * from recomendaciones x where x.para = new.usuario_id and (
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
drop trigger if exists recomendacion_jugada on public.valoraciones;
create trigger recomendacion_jugada after insert or update of nota, estado on public.valoraciones for each row execute function public.recomendacion_jugada();
drop trigger if exists recomendacion_jugada on public.valoraciones_coleccion;
create trigger recomendacion_jugada after insert or update of nota, estado on public.valoraciones_coleccion for each row execute function public.recomendacion_jugada();

create or replace function public.recomendacion_vista() returns trigger language plpgsql security definer set search_path = public as $$
declare r record;
begin
  if new.nota is null or new.estado is null or new.estado not in ('vista', 'dejada') then return new; end if;
  for r in select * from cp_recomendaciones where para = new.usuario_id and medio_id = new.medio_id loop
    update cp_recomendaciones set nota = new.nota, hecha_en = coalesce(hecha_en, now()) where id = r.id;
    if r.hecha_en is null then
      perform cp_avisar(r.de, 'rec_hecha', 'mi', 'rec_hecha:' || r.id, r.para, r.medio_id, jsonb_build_object('rec_id', r.id, 'nota', new.nota));
    end if;
  end loop;
  return new;
end $$;
drop trigger if exists recomendacion_vista on public.cp_valoraciones;
create trigger recomendacion_vista after insert or update of nota, estado on public.cp_valoraciones for each row execute function public.recomendacion_vista();
