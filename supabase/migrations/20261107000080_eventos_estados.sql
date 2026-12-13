-- 080 · Eventos: estado (activo | archivado | borrador) y tipo (anuncio | gala con porra).
alter table public.eventos add column if not exists estado text not null default 'activo';
alter table public.eventos add column if not exists tipo text not null default 'gala';
alter table public.eventos drop constraint if exists eventos_estado_check;
alter table public.eventos add constraint eventos_estado_check check (estado in ('activo', 'archivado', 'borrador'));
alter table public.eventos drop constraint if exists eventos_tipo_check;
alter table public.eventos add constraint eventos_tipo_check check (tipo in ('anuncio', 'gala'));

CREATE OR REPLACE FUNCTION public.avisos_programados()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare x record; n integer := 0;
begin
  -- Eventos: al pasar su fin, se archivan solos (siguen en "Eventos pasados").
  update eventos set estado = 'archivado' where estado = 'activo' and fin <= now();
  -- La votación oficial de un evento cierra en menos de 24 h.
  for x in select id from eventos where estado = 'activo' and votacion_fin > now() and votacion_fin <= now() + interval '24 hours' and resultados_en is null loop
    perform notificar_todos('evento_cierra', 'evento_cierra:' || x.id, null, jsonb_build_object('evento_id', x.id), '#evento/' || x.id, 72, true);
    n := n + 1;
  end loop;
  -- Admin: reanimaciones a punto de completarse (menos de 2 h).
  for x in select r.id, r.difunto_id, r.autor_id, r.termina_en from reanimaciones r where r.estado = 'en_curso' and r.termina_en <= now() + interval '2 hours' loop
    perform notificar_todos('reanimacion_pronto', 'reanimacion_pronto:' || x.id, x.autor_id,
      jsonb_build_object('sujeto', x.difunto_id, 'reanimacion_id', x.id, 'termina_en', x.termina_en, 'destacar', '#lapida-' || x.difunto_id),
      '#cementerio', 88, true, true);
    n := n + 1;
  end loop;
  delete from notificaciones where leida and actualizado_en < now() - interval '90 days';
  return n;
end $function$;
