-- "Soy ese": solicitudes al admin (crear un personaje o cambiarle la foto) y fotos elegidas.
-- Los personajes los cambia la función admin (acciones se_personaje y se_solicitud).
create table if not exists public.se_solicitudes (
  id            uuid primary key default gen_random_uuid(),
  ambito        text not null,
  grupo         text not null references public.se_grupos(id) on delete cascade,
  tipo          text not null check (tipo in ('crear', 'foto')),
  personaje_id  uuid references public.se_personajes(id) on delete cascade,
  nombre        text check (nombre is null or length(trim(nombre)) between 1 and 80),
  imagen        text check (imagen is null or (imagen ~ '^https://' and length(imagen) <= 500)),
  de            uuid not null references public.usuarios(id) on delete cascade,
  estado        text not null default 'pendiente' check (estado in ('pendiente', 'aprobada', 'rechazada')),
  creado_en     timestamptz not null default now(),
  respondida_en timestamptz,
  check ((tipo = 'crear' and nombre is not null) or (tipo = 'foto' and personaje_id is not null))
);
alter table public.se_solicitudes enable row level security;
drop policy if exists "publico_leer" on public.se_solicitudes;
create policy "publico_leer" on public.se_solicitudes for select to anon, authenticated using (true);
revoke all on public.se_solicitudes from anon, authenticated;
grant select on public.se_solicitudes to anon, authenticated;
grant all on public.se_solicitudes to service_role;

create or replace function public.se_solicitar(p_usuario uuid, p_tipo text, p_grupo text, p_personaje uuid, p_nombre text, p_imagen text)
returns void language plpgsql security definer set search_path = public as $$
declare g record; u uuid; d jsonb; nueva uuid;
begin
  select * into g from se_grupos where id = p_grupo;
  if g.id is null or not se_puede(p_usuario, g.ambito) then raise exception 'No puedes pedirlo'; end if;
  if p_tipo = 'foto' and not exists (select 1 from se_personajes where id = p_personaje and grupo = p_grupo) then raise exception 'Ese personaje no existe'; end if;
  if (select count(*) from se_solicitudes where de = p_usuario and estado = 'pendiente') >= 10 then raise exception 'Ya tienes 10 solicitudes sin responder'; end if;
  insert into se_solicitudes (ambito, grupo, tipo, personaje_id, nombre, imagen, de)
  values (g.ambito, p_grupo, p_tipo, case when p_tipo = 'foto' then p_personaje end, nullif(trim(p_nombre), ''), nullif(p_imagen, ''), p_usuario) returning id into nueva;
  d := jsonb_build_object('solicitud', p_tipo, 'saga', g.nombre, 'personaje', coalesce((select nombre from se_personajes where id = p_personaje), trim(p_nombre)));
  for u in select id from usuarios where activo and es_admin loop
    perform se_avisar(u, 'se_solicitud', 'se_solicitud:' || nueva, p_usuario, g.ambito, p_grupo, d, 'soyese/solicitudes');
  end loop;
end $$;
revoke all on function public.se_solicitar(uuid, text, text, uuid, text, text) from public;
grant execute on function public.se_solicitar(uuid, text, text, uuid, text, text) to anon, authenticated, service_role;

-- La resuelve la función admin (ya ha comprobado quién es y ha guardado el personaje).
create or replace function public.se_resolver_solicitud(p_admin uuid, p_id uuid, p_aprueba boolean) returns void
language plpgsql security definer set search_path = public as $$
declare s record;
begin
  update se_solicitudes set estado = case when p_aprueba then 'aprobada' else 'rechazada' end, respondida_en = now()
    where id = p_id and estado = 'pendiente' returning * into s;
  if s.id is null then raise exception 'Esa solicitud ya está resuelta'; end if;
  perform se_avisar(s.de, case when p_aprueba then 'se_solicitud_si' else 'se_solicitud_no' end, 'se_solicitud:' || s.id, p_admin, s.ambito, s.grupo,
    jsonb_build_object('solicitud', s.tipo, 'personaje', coalesce((select nombre from se_personajes where id = s.personaje_id), s.nombre),
      'saga', (select nombre from se_grupos where id = s.grupo)), 'soyese/grupo/' || s.grupo);
end $$;
revoke all on function public.se_resolver_solicitud(uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function public.se_resolver_solicitud(uuid, uuid, boolean) to service_role;
