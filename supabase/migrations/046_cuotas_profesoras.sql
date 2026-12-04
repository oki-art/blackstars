-- 046 · Cuotas profesoras: acceso directo en el Inicio con el precio por hora según las alumnas de la clase.
-- Los tramos van escritos en la app (no hay tabla nueva). Solo se añade el permiso "cuotas" a la lista de módulos.
-- Raúl (administración) siempre lo ve. A cada persona se le da o quita en Equipo y permisos (ojo de "Cuotas profesoras").
-- De partida se da a las profesoras CON usuario que llevan las clases Comercial, Stardance/Stardan y Midan. Adela no: se lo da Raúl.
-- No toca ni borra datos. Se puede pegar más de una vez.

alter table public.permisos drop constraint if exists permisos_modulo_check;
alter table public.permisos add constraint permisos_modulo_check check (modulo in (
  'alumnas','profesoras','clases','inscripciones','incidencias','normas','caja',
  'eventos','formularios','escuelas_amigas','logros','iniciativas','documentos','pilates','contabilidad','limpieza','limpieza_informe','agenda',
  'sorteos','sorteos_sortear','cuotas'));

-- Profesoras de Comercial, Stardance y Midan (las que ya tienen usuario): ver cuotas.
insert into public.permisos (perfil_id, modulo, puede_ver, puede_escribir, solo_propias)
select distinct pr.perfil_id, 'cuotas', true, false, true
from public.clases c
join public.profesoras pr on pr.id = c.profesora_id
where pr.perfil_id is not null
  and c.activa is distinct from false
  and (c.nombre ilike '%comercial%' or c.nombre ilike '%stard%' or c.nombre ilike '%midan%')
on conflict (perfil_id, modulo) do update set puede_ver = true;

notify pgrst, 'reload schema';

-- Para comprobar a quién se ha dado (opcional):
-- select pe.nombre from public.permisos p join public.perfiles pe on pe.id = p.perfil_id where p.modulo = 'cuotas';
