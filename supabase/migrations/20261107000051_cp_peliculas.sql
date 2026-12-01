-- =============================================================================
-- CVJ · CP · Críticas de Películas: un portal aparte para valorar películas y series.
-- No se mezcla con nada de CVJ (ni actividad, ni rankings, ni insignias, ni estadísticas).
--
--  · usuarios.cp_activo: quien no lo activa (Ajustes → CP) no ve nada de CP en ningún sitio.
--    usuarios.cp_tiers_orden: el orden manual de su tier list de CP ({"p:603": 0, "s:1396": 1}).
--  · medios: caché de TMDB (la escribe solo la función tmdb). id = 'p603' (película) o
--    's1396' (serie). poster y fondo son rutas de image.tmdb.org (el tamaño lo pone la app).
--  · cp_valoraciones: una por persona y película/serie: estado (películas: vista | quiero;
--    series: viendo | vista | dejada | quiero), favorita, nota 0-10 (escala S-F de CVJ), reseña
--    corta (≤ 280), temporada ("vas por T2") y estado_en (cuándo cambió el estado).
--  · cp_reacciones: las mismas cinco reacciones de CVJ, a las reseñas de CP.
--  · cp_avisos: el centro de avisos de CP (categoria mi | grupo | estreno), agrupados por
--    clave mientras no se leen. Los generan disparadores (solo para quien tiene CP activado).
--    En CVJ, como mucho UN aviso agrupado por persona: notificaciones tipo 'cp' (clave 'cp').
--  · cp_marcar_avisos(): marca leídos los de CP y el agrupado de CVJ.
--  · cp_estreno(): temporada nueva de una serie (lo llama la función tmdb, tarea cp-estrenos).
-- =============================================================================

alter table public.usuarios add column if not exists cp_activo boolean not null default false;
alter table public.usuarios add column if not exists cp_tiers_orden jsonb;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'usuarios_cp_tiers_orden_check') then
    alter table public.usuarios add constraint usuarios_cp_tiers_orden_check check (cp_tiers_orden is null or (jsonb_typeof(cp_tiers_orden) = 'object' and length(cp_tiers_orden::text) <= 60000));
  end if;
end $$;
grant select (cp_activo, cp_tiers_orden) on public.usuarios to anon, authenticated;
grant update (cp_activo, cp_tiers_orden) on public.usuarios to anon, authenticated;

-- -----------------------------------------------------------------------------
-- Tablas
-- -----------------------------------------------------------------------------
create table if not exists public.medios (
  id              text primary key check (id ~ '^[ps][0-9]+$'),
  tipo            text not null check (tipo in ('pelicula', 'serie')),
  tmdb_id         integer not null,
  titulo          text not null,
  titulo_original text,
  anio            smallint,
  poster          text,
  fondo           text,
  duracion        smallint,         -- minutos (películas)
  temporadas      smallint,         -- series
  episodios       smallint,         -- series
  direccion       text,             -- director(es) o creadores
  generos         text[],
  sinopsis        text,
  actualizado_en  timestamptz not null default now()
);

create table if not exists public.cp_valoraciones (
  id          uuid primary key default gen_random_uuid(),
  usuario_id  uuid not null references public.usuarios(id) on delete cascade,
  medio_id    text not null references public.medios(id) on delete cascade,
  estado      text check (estado in ('viendo', 'vista', 'dejada', 'quiero')),
  favorita    boolean not null default false,
  nota        numeric(3,1) check (nota is null or (nota >= 0 and nota <= 10)),
  resena      text check (resena is null or length(resena) <= 280),
  temporada   smallint check (temporada is null or temporada between 1 and 200),
  estado_en   timestamptz not null default now(),
  creado_en   timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  unique (usuario_id, medio_id)
);
create index if not exists cp_valoraciones_medio on public.cp_valoraciones (medio_id);

create table if not exists public.cp_reacciones (
  usuario_id     uuid not null references public.usuarios(id) on delete cascade,
  valoracion_id  uuid not null references public.cp_valoraciones(id) on delete cascade,
  tipo           text not null check (tipo in ('buena', 'mala', 'acuerdo', 'discrepo', 'wtf')),
  creado_en      timestamptz not null default now(),
  primary key (usuario_id, valoracion_id)
);

create table if not exists public.cp_avisos (
  id              uuid primary key default gen_random_uuid(),
  usuario_id      uuid not null references public.usuarios(id) on delete cascade,
  tipo            text not null,
  categoria       text not null default 'grupo' check (categoria in ('mi', 'grupo', 'estreno')),
  clave           text not null,
  actores         uuid[] not null default '{}',
  n               integer not null default 1,
  medio_id        text references public.medios(id) on delete cascade,
  datos           jsonb not null default '{}',
  leida           boolean not null default false,
  creado_en       timestamptz not null default now(),
  actualizado_en  timestamptz not null default now()
);
create index if not exists cp_avisos_usuario on public.cp_avisos (usuario_id, actualizado_en desc);

do $$
declare t text;
begin
  -- medios: se lee desde la app; la escribe la función tmdb (service_role).
  alter table public.medios enable row level security;
  drop policy if exists "publico_leer" on public.medios;
  create policy "publico_leer" on public.medios for select to anon, authenticated using (true);
  grant select on public.medios to anon, authenticated;
  grant all on public.medios to service_role;

  foreach t in array array['cp_valoraciones', 'cp_reacciones'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "publico_leer" on public.%I', t);
    execute format('drop policy if exists "publico_crear" on public.%I', t);
    execute format('drop policy if exists "publico_editar" on public.%I', t);
    execute format('drop policy if exists "publico_borrar" on public.%I', t);
    execute format('create policy "publico_leer" on public.%I for select to anon, authenticated using (true)', t);
    execute format('create policy "publico_crear" on public.%I for insert to anon, authenticated with check (true)', t);
    execute format('create policy "publico_editar" on public.%I for update to anon, authenticated using (true) with check (true)', t);
    execute format('create policy "publico_borrar" on public.%I for delete to anon, authenticated using (true)', t);
    execute format('grant select, insert, update, delete on public.%I to anon, authenticated, service_role', t);
  end loop;

  -- cp_avisos: se crean en el servidor; desde la app, leerlos (y marcarlos con cp_marcar_avisos).
  alter table public.cp_avisos enable row level security;
  drop policy if exists "publico_leer" on public.cp_avisos;
  create policy "publico_leer" on public.cp_avisos for select to anon, authenticated using (true);
  grant select on public.cp_avisos to anon, authenticated;
  grant all on public.cp_avisos to service_role;
end $$;

-- -----------------------------------------------------------------------------
-- Avisos de CP (y el agrupado de CVJ)
-- -----------------------------------------------------------------------------
create or replace function public.cp_avisar(
  p_usuario uuid, p_tipo text, p_categoria text, p_clave text, p_actor uuid, p_medio text, p_datos jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_usuario is null or p_usuario = p_actor then return; end if;
  if not exists (select 1 from usuarios where id = p_usuario and activo and cp_activo) then return; end if;
  update cp_avisos set
    actores = case when p_actor is null or p_actor = any(actores) then actores else array_append(actores, p_actor) end,
    n = n + 1,
    datos = datos || coalesce(p_datos, '{}'),
    actualizado_en = now()
  where usuario_id = p_usuario and clave = p_clave and not leida;
  if not found then
    insert into cp_avisos (usuario_id, tipo, categoria, clave, actores, medio_id, datos)
    values (p_usuario, p_tipo, p_categoria, p_clave, case when p_actor is null then '{}' else array[p_actor] end, p_medio, coalesce(p_datos, '{}'));
  end if;
  -- En CVJ, un solo aviso "Novedades en CP (n)" mientras no se lea.
  perform notificar(p_usuario, 'cp', 'mi', 'cp', p_actor, '{}'::jsonb, '#cp/avisos', 20);
end $$;
revoke all on function public.cp_avisar(uuid, text, text, text, uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.cp_avisar(uuid, text, text, text, uuid, text, jsonb) to service_role;

create or replace function public.cp_marcar_avisos(p_usuario uuid)
returns void language sql security definer set search_path = public as $$
  update cp_avisos set leida = true where usuario_id = p_usuario and not leida;
  update notificaciones set leida = true, en_resumen = true where usuario_id = p_usuario and tipo = 'cp' and not leida;
$$;
revoke all on function public.cp_marcar_avisos(uuid) from public;
grant execute on function public.cp_marcar_avisos(uuid) to anon, authenticated, service_role;

-- Al guardar una valoración: lo que interesa a los demás.
create or replace function public.cp_aviso_valoracion() returns trigger language plpgsql security definer set search_path = public as $$
declare
  u record;
  antes text := case when tg_op = 'UPDATE' then old.estado else null end;
  avisados uuid[] := '{}';
  n integer;
  comun integer;
  m record;
begin
  if not exists (select 1 from usuarios where id = new.usuario_id and activo and cp_activo) then return new; end if;
  select tipo, titulo into m from medios where id = new.medio_id;

  -- La ha visto (o ha terminado / dejado la serie) y otros la tenían en Quiero ver.
  if new.estado in ('vista', 'dejada') and antes is distinct from new.estado then
    for u in select usuario_id from cp_valoraciones where medio_id = new.medio_id and estado = 'quiero' and usuario_id <> new.usuario_id loop
      perform cp_avisar(u.usuario_id, 'vista_quiero', 'mi', 'vista_quiero:' || new.medio_id, new.usuario_id, new.medio_id,
        jsonb_build_object('nota', new.nota, 'estado', new.estado));
      avisados := array_append(avisados, u.usuario_id);
    end loop;
    -- Películas (o series) vistas en común: 5, 10, 25, 50, 100.
    if new.estado = 'vista' then
      for u in select usuario_id from cp_valoraciones where medio_id = new.medio_id and estado = 'vista' and usuario_id <> new.usuario_id loop
        select count(*) into comun from cp_valoraciones a join cp_valoraciones b on a.medio_id = b.medio_id
          where a.usuario_id = new.usuario_id and b.usuario_id = u.usuario_id and a.estado = 'vista' and b.estado = 'vista';
        if comun in (5, 10, 25, 50, 100, 200) then
          perform cp_avisar(u.usuario_id, 'comun', 'grupo', 'comun:' || least(u.usuario_id, new.usuario_id) || ':' || comun, new.usuario_id, new.medio_id, jsonb_build_object('n', comun));
          perform cp_avisar(new.usuario_id, 'comun', 'grupo', 'comun:' || least(u.usuario_id, new.usuario_id) || ':' || comun, u.usuario_id, new.medio_id, jsonb_build_object('n', comun));
        end if;
      end loop;
    end if;
  end if;

  -- Reseña nueva o cambiada: a todos los de CP (menos a los que ya se ha avisado arriba).
  if coalesce(trim(new.resena), '') <> '' and (tg_op = 'INSERT' or coalesce(old.resena, '') is distinct from new.resena) then
    for u in select id from usuarios where activo and cp_activo and id <> new.usuario_id and not (id = any(avisados)) loop
      perform cp_avisar(u.id, 'resena', 'grupo', 'resena:' || new.id, new.usuario_id, new.medio_id,
        jsonb_build_object('nota', new.nota, 'valoracion_id', new.id));
    end loop;
  end if;

  -- También la quiere ver: a los que ya la tenían en Quiero ver.
  if new.estado = 'quiero' and antes is distinct from 'quiero' then
    select count(*) into n from cp_valoraciones where medio_id = new.medio_id and estado = 'quiero';
    for u in select usuario_id from cp_valoraciones where medio_id = new.medio_id and estado = 'quiero' and usuario_id <> new.usuario_id loop
      perform cp_avisar(u.usuario_id, 'quiero_tambien', 'mi', 'quiero_tambien:' || new.medio_id, new.usuario_id, new.medio_id, jsonb_build_object('total', n));
    end loop;
  end if;

  -- Favorita nueva: a los que la tienen en alguna lista.
  if new.favorita and (tg_op = 'INSERT' or not old.favorita) then
    for u in select usuario_id from cp_valoraciones where medio_id = new.medio_id and usuario_id <> new.usuario_id loop
      perform cp_avisar(u.usuario_id, 'favorita', 'mi', 'favorita:' || new.medio_id, new.usuario_id, new.medio_id, '{}'::jsonb);
    end loop;
  end if;
  return new;
end $$;
drop trigger if exists cp_avisos_valoraciones on public.cp_valoraciones;
create trigger cp_avisos_valoraciones after insert or update on public.cp_valoraciones for each row execute function public.cp_aviso_valoracion();

create or replace function public.cp_aviso_reaccion() returns trigger language plpgsql security definer set search_path = public as $$
declare v record;
begin
  select usuario_id, medio_id into v from cp_valoraciones where id = new.valoracion_id;
  if v.usuario_id is null then return new; end if;
  perform cp_avisar(v.usuario_id, 'reaccion', 'mi', 'reaccion:' || new.valoracion_id, new.usuario_id, v.medio_id,
    jsonb_build_object('ultima', new.tipo, 'valoracion_id', new.valoracion_id));
  return new;
end $$;
drop trigger if exists cp_avisos_reacciones on public.cp_reacciones;
create trigger cp_avisos_reacciones after insert or update of tipo on public.cp_reacciones for each row execute function public.cp_aviso_reaccion();

-- Temporada nueva de una serie: a quien la está viendo, la vio o la quiere ver.
create or replace function public.cp_estreno(p_medio text, p_temporada integer)
returns integer language plpgsql security definer set search_path = public as $$
declare u record; k integer := 0; viendo uuid[];
begin
  select coalesce(array_agg(usuario_id), '{}') into viendo from cp_valoraciones where medio_id = p_medio and estado = 'viendo';
  for u in select usuario_id from cp_valoraciones where medio_id = p_medio and estado in ('viendo', 'vista', 'quiero') loop
    perform cp_avisar(u.usuario_id, 'temporada', 'estreno', 'temporada:' || p_medio || ':' || p_temporada, null, p_medio,
      jsonb_build_object('temporada', p_temporada, 'viendo', to_jsonb(viendo)));
    k := k + 1;
  end loop;
  return k;
end $$;
revoke all on function public.cp_estreno(text, integer) from public, anon, authenticated;
grant execute on function public.cp_estreno(text, integer) to service_role;

-- Cada día: series con temporada nueva (la función tmdb compara con lo guardado).
do $$
begin
  if exists (select 1 from cron.job where jobname = 'cp-estrenos') then
    perform cron.unschedule('cp-estrenos');
  end if;
end $$;
select cron.schedule(
  'cp-estrenos',
  '23 8 * * *',
  $c$
  select net.http_post(
    url := 'https://pthjktvmiaijhzvsbrnv.supabase.co/functions/v1/tmdb',
    body := '{"accion":"estrenos"}'::jsonb,
    headers := '{"Content-Type":"application/json"}'::jsonb,
    timeout_milliseconds := 120000
  );
  $c$
);
