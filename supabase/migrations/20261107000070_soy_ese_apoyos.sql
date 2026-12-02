-- =============================================================================
-- "Soy ese": apoyos en las disputas. Quien no está en la disputa apoya a uno de los aspirantes (y
-- puede cambiarlo o quitarlo). No decide nada: la disputa sigue hasta que alguien renuncie.
-- =============================================================================
create table if not exists public.se_apoyos (
  personaje_id uuid not null references public.se_personajes(id) on delete cascade,
  usuario_id   uuid not null references public.usuarios(id) on delete cascade, -- quien apoya
  a            uuid not null references public.usuarios(id) on delete cascade, -- a quién
  creado_en    timestamptz not null default now(),
  primary key (personaje_id, usuario_id)
);
alter table public.se_apoyos enable row level security;
drop policy if exists "publico_leer" on public.se_apoyos;
create policy "publico_leer" on public.se_apoyos for select to anon, authenticated using (true);
revoke all on public.se_apoyos from anon, authenticated;
grant select on public.se_apoyos to anon, authenticated;
grant all on public.se_apoyos to service_role;

-- p_a null = retirar mi apoyo.
create or replace function public.se_apoyar(p_usuario uuid, p_personaje uuid, p_a uuid) returns void
language plpgsql security definer set search_path = public as $$
declare g record;
begin
  select p.grupo, x.ambito into g from se_personajes p join se_grupos x on x.id = p.grupo where p.id = p_personaje and not p.oculto;
  if g.grupo is null or not se_puede(p_usuario, g.ambito) then raise exception 'No puedes apoyar'; end if;
  if p_a is null then delete from se_apoyos where personaje_id = p_personaje and usuario_id = p_usuario; return; end if;
  perform pg_advisory_xact_lock(hashtext('se:' || g.grupo));
  if (select count(*) from se_asignaciones where personaje_id = p_personaje) < 2 then raise exception 'Ya no está en disputa'; end if;
  if exists (select 1 from se_asignaciones where personaje_id = p_personaje and usuario_id = p_usuario) then raise exception 'Estás en la disputa: no puedes apoyar'; end if;
  if not exists (select 1 from se_asignaciones where personaje_id = p_personaje and usuario_id = p_a) then raise exception 'Ya no aspira a ese personaje'; end if;
  insert into se_apoyos (personaje_id, usuario_id, a) values (p_personaje, p_usuario, p_a)
    on conflict (personaje_id, usuario_id) do update set a = excluded.a, creado_en = now();
end $$;
revoke all on function public.se_apoyar(uuid, uuid, uuid) from public;
grant execute on function public.se_apoyar(uuid, uuid, uuid) to anon, authenticated, service_role;

-- Al cambiar quién lo quiere: fuera los apoyos a quien ya no está, los de quien entra en la disputa y,
-- si se ha resuelto, todos.
create or replace function public.se_apoyos_al_dia() returns trigger
language plpgsql security definer set search_path = public as $$
declare p uuid := case when tg_op = 'DELETE' then old.personaje_id else new.personaje_id end;
begin
  delete from se_apoyos x where x.personaje_id = p and (
    (select count(*) from se_asignaciones where personaje_id = p) < 2
    or not exists (select 1 from se_asignaciones s where s.personaje_id = p and s.usuario_id = x.a)
    or exists (select 1 from se_asignaciones s where s.personaje_id = p and s.usuario_id = x.usuario_id));
  if tg_op = 'UPDATE' and old.personaje_id <> new.personaje_id then
    delete from se_apoyos x where x.personaje_id = old.personaje_id and (
      (select count(*) from se_asignaciones where personaje_id = old.personaje_id) < 2
      or not exists (select 1 from se_asignaciones s where s.personaje_id = old.personaje_id and s.usuario_id = x.a));
  end if;
  return null;
end $$;
drop trigger if exists se_apoyos_al_dia on public.se_asignaciones;
create trigger se_apoyos_al_dia after insert or update or delete on public.se_asignaciones for each row execute function public.se_apoyos_al_dia();
