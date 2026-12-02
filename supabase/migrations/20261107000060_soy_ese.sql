-- =============================================================================
-- "Soy ese": personajes de sagas asignados entre amigos, con pactos. La misma mecánica en
-- CVJ (ambito 'cvj': grupos g{saga} y j{juego}) y CP ('cp': c{colección}, s{serie}, p{película}).
--  · se_grupos y se_personajes: los llenan las funciones igdb y tmdb.
--  · se_asignaciones: quién quiere ser quién (una por persona y grupo). Un personaje con una
--    sola fila es suyo; con dos o más, está EN DISPUTA.
--  · se_propuestas: "Marcos te propone ser Apollo". Aceptada = pacto sellado.
-- La app solo lee; se escribe con las funciones se_*().
-- =============================================================================
create table if not exists public.se_grupos (
  id             text primary key check (id ~ '^[gjcsp][0-9a-f-]+$'),
  ambito         text not null check (ambito in ('cvj', 'cp')),
  nombre         text not null,
  personajes_en  timestamptz
);
create table if not exists public.se_personajes (
  id         uuid primary key default gen_random_uuid(),
  grupo      text not null references public.se_grupos(id) on delete cascade,
  nombre     text not null check (length(trim(nombre)) between 1 and 80),
  alias      text[] not null default '{}',   -- para reconocerlo al actualizar
  actor      text,
  persona_id bigint,                         -- TMDB
  obras      jsonb not null default '[]',    -- ids de TMDB donde sale
  orden      integer not null default 0,
  foto_auto  text,                           -- 'tmdb:/ruta.jpg' o 'igdb:id'
  foto_tipo  text check (foto_tipo in ('fotograma', 'actor', 'igdb')),
  foto_mirada boolean not null default false,
  foto       jsonb,                          -- la que pone el admin { url, x, y, zoom }
  manual     boolean not null default false,
  creado_en  timestamptz not null default now()
);
create index if not exists se_personajes_grupo on public.se_personajes (grupo, orden);

create table if not exists public.se_asignaciones (
  id           uuid primary key default gen_random_uuid(),
  ambito       text not null,
  grupo        text not null references public.se_grupos(id) on delete cascade,
  personaje_id uuid not null references public.se_personajes(id) on delete cascade,
  usuario_id   uuid not null references public.usuarios(id) on delete cascade,
  creado_en    timestamptz not null default now(),
  unique (grupo, usuario_id)
);
create index if not exists se_asignaciones_personaje on public.se_asignaciones (personaje_id);
create table if not exists public.se_propuestas (
  id           uuid primary key default gen_random_uuid(),
  ambito       text not null,
  grupo        text not null references public.se_grupos(id) on delete cascade,
  personaje_id uuid not null references public.se_personajes(id) on delete cascade,
  de           uuid not null references public.usuarios(id) on delete cascade,
  para         uuid not null references public.usuarios(id) on delete cascade,
  de_personaje uuid references public.se_personajes(id) on delete set null, -- quién era él al sellarlo
  estado       text not null default 'pendiente' check (estado in ('pendiente', 'aceptada', 'rechazada', 'retirada')),
  creado_en    timestamptz not null default now(),
  respondida_en timestamptz,
  check (de <> para)
);
create unique index if not exists se_propuestas_una on public.se_propuestas (grupo, de, para) where estado = 'pendiente';

do $$
declare t text;
begin
  foreach t in array array['se_grupos', 'se_personajes', 'se_asignaciones', 'se_propuestas'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "publico_leer" on public.%I', t);
    execute format('create policy "publico_leer" on public.%I for select to anon, authenticated using (true)', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to anon, authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;

create or replace function public.se_avisar(p_usuario uuid, p_tipo text, p_clave text, p_actor uuid, p_ambito text, p_grupo text, p_datos jsonb, p_destino text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_ambito = 'cp' then
    perform cp_avisar(p_usuario, p_tipo, 'mi', p_clave, p_actor, null, p_datos || jsonb_build_object('destino', '#cp/' || p_destino));
  else
    perform notificar(p_usuario, p_tipo, 'mi', p_clave, p_actor, p_datos, '#' || p_destino, case when p_tipo = 'se_propuesta' then 80 else 62 end);
  end if;
end $$;
revoke all on function public.se_avisar(uuid, text, text, uuid, text, text, jsonb, text) from public, anon, authenticated;

create or replace function public.se_puede(p_usuario uuid, p_ambito text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from usuarios where id = p_usuario and activo and (p_ambito <> 'cp' or cp_activo))
$$;

-- Nombre del personaje y del grupo, para los avisos.
create or replace function public.se_datos(p_personaje uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('personaje_id', p.id, 'personaje', p.nombre, 'grupo', g.id, 'saga', g.nombre)
  from se_personajes p join se_grupos g on g.id = p.grupo where p.id = p_personaje
$$;

-- Quitar lo que alguien es en un grupo; avisa a los implicados.
create or replace function public.se_soltar(p_usuario uuid, p_grupo text) returns void
language plpgsql security definer set search_path = public as $$
declare a record; u uuid; d jsonb; resto uuid[]; avisados uuid[] := '{}';
begin
  select * into a from se_asignaciones where grupo = p_grupo and usuario_id = p_usuario;
  if a.id is null then return; end if;
  delete from se_asignaciones where id = a.id;
  d := se_datos(a.personaje_id);
  select coalesce(array_agg(usuario_id), '{}') into resto from se_asignaciones where personaje_id = a.personaje_id;
  if cardinality(resto) = 1 then
    perform se_avisar(resto[1], 'se_resuelta', 'se_resuelta:' || a.personaje_id, p_usuario, a.ambito, p_grupo, d, 'soyese/grupo/' || p_grupo);
    avisados := resto;
  elsif cardinality(resto) > 1 then
    foreach u in array resto loop
      perform se_avisar(u, 'se_renuncia', 'se_renuncia:' || a.personaje_id, p_usuario, a.ambito, p_grupo, d, 'soyese/grupo/' || p_grupo);
    end loop;
    avisados := resto;
  end if;
  -- Y a los que tienen un pacto con él en este grupo.
  for u in select distinct case when de = p_usuario then para else de end from se_propuestas
    where grupo = p_grupo and estado = 'aceptada' and p_usuario in (de, para) loop
    if not (u = any(avisados)) then
      perform se_avisar(u, 'se_renuncia', 'se_renuncia:' || a.personaje_id, p_usuario, a.ambito, p_grupo, d, 'soyese/grupo/' || p_grupo);
    end if;
  end loop;
end $$;
revoke all on function public.se_soltar(uuid, text) from public, anon, authenticated;

-- Poner a alguien un personaje (si ya es de otro, en disputa).
create or replace function public.se_poner(p_usuario uuid, p_personaje uuid) returns void
language plpgsql security definer set search_path = public as $$
declare g record; u uuid;
begin
  select p.grupo, x.ambito into g from se_personajes p join se_grupos x on x.id = p.grupo where p.id = p_personaje;
  if g.grupo is null then raise exception 'Ese personaje no existe'; end if;
  perform pg_advisory_xact_lock(hashtext('se:' || g.grupo));
  if exists (select 1 from se_asignaciones where usuario_id = p_usuario and personaje_id = p_personaje) then return; end if;
  perform se_soltar(p_usuario, g.grupo);
  insert into se_asignaciones (ambito, grupo, personaje_id, usuario_id) values (g.ambito, g.grupo, p_personaje, p_usuario);
  for u in select usuario_id from se_asignaciones where personaje_id = p_personaje and usuario_id <> p_usuario loop
    perform se_avisar(u, 'se_disputa', 'se_disputa:' || p_personaje, p_usuario, g.ambito, g.grupo, se_datos(p_personaje), 'soyese/grupo/' || g.grupo);
  end loop;
end $$;
revoke all on function public.se_poner(uuid, uuid) from public, anon, authenticated;

create or replace function public.se_reclamar(p_usuario uuid, p_personaje uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not se_puede(p_usuario, (select g.ambito from se_personajes p join se_grupos g on g.id = p.grupo where p.id = p_personaje)) then raise exception 'No puedes'; end if;
  perform se_poner(p_usuario, p_personaje);
end $$;

create or replace function public.se_renunciar(p_usuario uuid, p_grupo text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform pg_advisory_xact_lock(hashtext('se:' || p_grupo));
  perform se_soltar(p_usuario, p_grupo);
end $$;

create or replace function public.se_proponer(p_de uuid, p_para uuid, p_personaje uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare g record; nueva uuid;
begin
  select p.grupo, x.ambito into g from se_personajes p join se_grupos x on x.id = p.grupo where p.id = p_personaje;
  if g.grupo is null or p_de = p_para or not se_puede(p_de, g.ambito) or not se_puede(p_para, g.ambito) then raise exception 'No puedes proponérselo'; end if;
  if exists (select 1 from se_asignaciones where usuario_id = p_para and personaje_id = p_personaje) then raise exception 'Ya es ese personaje'; end if;
  update se_propuestas set estado = 'retirada', respondida_en = now() where grupo = g.grupo and de = p_de and para = p_para and estado = 'pendiente';
  insert into se_propuestas (ambito, grupo, personaje_id, de, para) values (g.ambito, g.grupo, p_personaje, p_de, p_para) returning id into nueva;
  perform se_avisar(p_para, 'se_propuesta', 'se_propuesta:' || nueva, p_de, g.ambito, g.grupo, se_datos(p_personaje) || jsonb_build_object('propuesta_id', nueva), 'soyese/pacto/' || nueva);
  return nueva;
end $$;

create or replace function public.se_responder(p_usuario uuid, p_propuesta uuid, p_acepta boolean) returns void
language plpgsql security definer set search_path = public as $$
declare x record;
begin
  select * into x from se_propuestas where id = p_propuesta and para = p_usuario and estado = 'pendiente' for update;
  if x.id is null then raise exception 'Esa propuesta ya no está pendiente'; end if;
  if p_acepta then
    if not se_puede(p_usuario, x.ambito) then raise exception 'No puedes'; end if;
    perform se_poner(p_usuario, x.personaje_id);
    update se_propuestas set estado = 'aceptada', respondida_en = now(),
      de_personaje = (select personaje_id from se_asignaciones where grupo = x.grupo and usuario_id = x.de) where id = x.id;
  else
    update se_propuestas set estado = 'rechazada', respondida_en = now() where id = x.id;
  end if;
  perform se_avisar(x.de, case when p_acepta then 'se_aceptada' else 'se_rechazada' end, 'se_respuesta:' || x.id, p_usuario, x.ambito, x.grupo,
    se_datos(x.personaje_id) || jsonb_build_object('propuesta_id', x.id), 'soyese/grupo/' || x.grupo);
end $$;

create or replace function public.se_retirar(p_usuario uuid, p_propuesta uuid) returns void
language sql security definer set search_path = public as $$
  update se_propuestas set estado = 'retirada', respondida_en = now() where id = p_propuesta and de = p_usuario and estado = 'pendiente';
$$;

do $$
declare f text;
begin
  foreach f in array array['se_reclamar(uuid, uuid)', 'se_renunciar(uuid, text)', 'se_proponer(uuid, uuid, uuid)', 'se_responder(uuid, uuid, boolean)', 'se_retirar(uuid, uuid)'] loop
    execute format('revoke all on function public.%s from public', f);
    execute format('grant execute on function public.%s to anon, authenticated, service_role', f);
  end loop;
end $$;
