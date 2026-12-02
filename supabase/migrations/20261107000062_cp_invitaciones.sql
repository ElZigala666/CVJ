-- =============================================================================
-- Pactos de "Soy ese" y recomendaciones de CP a quien no tiene CP activado: UN aviso en CVJ
-- por cada uno (tipo 'cp_invita'), con "Activar CP y ver"; se puede descartar y no hay más.
-- =============================================================================
create or replace function public.cp_invitar(p_para uuid, p_de uuid, p_clave text, p_datos jsonb, p_destino text)
returns void language sql security definer set search_path = public as $$
  select notificar(p_para, 'cp_invita', 'mi', 'cp_invita:' || p_clave, p_de, p_datos, p_destino, 78, true);
$$;
revoke all on function public.cp_invitar(uuid, uuid, text, jsonb, text) from public, anon, authenticated;

-- "No me interesa": ese aviso desaparece (lo propuesto sigue pendiente).
create or replace function public.cp_descartar_invitacion(p_usuario uuid, p_id uuid)
returns void language sql security definer set search_path = public as $$
  update notificaciones set leida = true, en_resumen = true, datos = datos || '{"descartada": true}'
  where id = p_id and usuario_id = p_usuario and tipo = 'cp_invita';
$$;
revoke all on function public.cp_descartar_invitacion(uuid, uuid) from public;
grant execute on function public.cp_descartar_invitacion(uuid, uuid) to anon, authenticated, service_role;

create or replace function public.se_proponer(p_de uuid, p_para uuid, p_personaje uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare g record; nueva uuid; d jsonb;
begin
  select p.grupo, x.ambito into g from se_personajes p join se_grupos x on x.id = p.grupo where p.id = p_personaje;
  if g.grupo is null or p_de = p_para or not se_puede(p_de, g.ambito)
    or not exists (select 1 from usuarios where id = p_para and activo) then raise exception 'No puedes proponérselo'; end if;
  if exists (select 1 from se_asignaciones where usuario_id = p_para and personaje_id = p_personaje) then raise exception 'Ya es ese personaje'; end if;
  delete from notificaciones where tipo = 'cp_invita' and usuario_id = p_para and clave in
    (select 'cp_invita:' || id from se_propuestas where grupo = g.grupo and de = p_de and para = p_para and estado = 'pendiente');
  update se_propuestas set estado = 'retirada', respondida_en = now() where grupo = g.grupo and de = p_de and para = p_para and estado = 'pendiente';
  insert into se_propuestas (ambito, grupo, personaje_id, de, para) values (g.ambito, g.grupo, p_personaje, p_de, p_para) returning id into nueva;
  d := se_datos(p_personaje) || jsonb_build_object('propuesta_id', nueva);
  if se_puede(p_para, g.ambito) then
    perform se_avisar(p_para, 'se_propuesta', 'se_propuesta:' || nueva, p_de, g.ambito, g.grupo, d, 'soyese/pacto/' || nueva);
  else
    perform cp_invitar(p_para, p_de, nueva::text, d || '{"que": "pacto"}', '#cp/soyese/pacto/' || nueva);
  end if;
  return nueva;
end $$;

create or replace function public.se_retirar(p_usuario uuid, p_propuesta uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update se_propuestas set estado = 'retirada', respondida_en = now() where id = p_propuesta and de = p_usuario and estado = 'pendiente';
  if found then delete from notificaciones where tipo = 'cp_invita' and clave = 'cp_invita:' || p_propuesta; end if;
end $$;

create or replace function public.recomendacion_antes() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' then
    if new.respuesta is distinct from old.respuesta then new.respondida_en := now(); end if;
    return new;
  end if;
  if not exists (select 1 from usuarios where id = new.para and activo) then return null; end if;
  if tg_table_name = 'recomendaciones' then
    new.juego_id := juego_canonico(new.juego_id);
    if exists (select 1 from valoraciones v where v.usuario_id = new.para and v.estado <> 'pendiente' and juego_canonico(v.juego_id) = new.juego_id)
      or exists (select 1 from valoraciones_coleccion v join colecciones_juegos c on c.coleccion_id = v.coleccion_id
        where v.usuario_id = new.para and v.estado <> 'pendiente' and juego_canonico(c.juego_id) = new.juego_id) then return null; end if;
  elsif exists (select 1 from cp_valoraciones v where v.usuario_id = new.para and v.medio_id = new.medio_id and v.estado in ('vista', 'viendo', 'dejada')) then
    return null;
  end if;
  return new;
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
    end if;
  end if;
  return new;
end $$;
