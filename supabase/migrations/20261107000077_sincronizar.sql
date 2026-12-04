-- Sincronizar al menos una plataforma (PlayStation, Xbox o Steam). Quien no tiene ninguna cuenta en
-- cuentas_plataforma (ni está eximido por el admin) tiene algunas cosas cerradas hasta que conecte una:
--  · no envía recomendaciones (sí las recibe y responde);
--  · no pide reanimaciones ni propone nuevos miembros;
--  · en Soy ese, como mucho 3 personajes en total (los que ya tenga los conserva);
--  · no cambia el icono de la app (usuarios.preferencias.icono).
-- Ver estadísticas y exportar tier lists se cierran en la app (no son escrituras).
-- usuarios.exento_sincronizar: "Eximir de sincronizar" (lo pone el admin con la función admin).

alter table public.usuarios add column if not exists exento_sincronizar boolean not null default false;
grant select (exento_sincronizar) on public.usuarios to anon, authenticated;

create or replace function public.sincroniza(p_usuario uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select exento_sincronizar from usuarios where id = p_usuario), false)
    or exists (select 1 from cuentas_plataforma where usuario_id = p_usuario)
$$;
grant execute on function public.sincroniza(uuid) to anon, authenticated;

create or replace function public.exigir_sincronizar() returns trigger
language plpgsql security definer set search_path = public as $$
declare uid uuid; n integer;
begin
  uid := case tg_table_name
    when 'recomendaciones' then new.de when 'cp_recomendaciones' then new.de
    when 'reanimaciones' then new.autor_id when 'propuestas' then new.autor_id
    when 'se_asignaciones' then new.usuario_id when 'usuarios' then new.id end;
  if uid is null or sincroniza(uid) then return new; end if;
  if tg_table_name = 'se_asignaciones' then
    select count(*) into n from se_asignaciones where usuario_id = uid;
    if n < 3 then return new; end if;
    raise exception 'Sin una plataforma conectada, como mucho 3 personajes. Conecta una para desbloquearlo.';
  end if;
  if tg_table_name = 'usuarios' then
    if (new.preferencias -> 'icono') is not distinct from (old.preferencias -> 'icono') then return new; end if;
    raise exception 'Conecta una plataforma para cambiar el icono de la app.';
  end if;
  raise exception 'Conecta una plataforma (PlayStation, Xbox o Steam) para desbloquearlo.';
end $$;

drop trigger if exists exigir_sincronizar on public.recomendaciones;
create trigger exigir_sincronizar before insert on public.recomendaciones for each row execute function public.exigir_sincronizar();
drop trigger if exists exigir_sincronizar on public.cp_recomendaciones;
create trigger exigir_sincronizar before insert on public.cp_recomendaciones for each row execute function public.exigir_sincronizar();
drop trigger if exists exigir_sincronizar on public.reanimaciones;
create trigger exigir_sincronizar before insert on public.reanimaciones for each row execute function public.exigir_sincronizar();
drop trigger if exists exigir_sincronizar on public.propuestas;
create trigger exigir_sincronizar before insert on public.propuestas for each row execute function public.exigir_sincronizar();
drop trigger if exists exigir_sincronizar on public.se_asignaciones;
create trigger exigir_sincronizar before insert on public.se_asignaciones for each row execute function public.exigir_sincronizar();
drop trigger if exists exigir_sincronizar on public.usuarios;
create trigger exigir_sincronizar before update of preferencias on public.usuarios for each row execute function public.exigir_sincronizar();
