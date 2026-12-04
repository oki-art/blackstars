-- 046 · Cuotas profesoras: acceso directo en el Inicio con el precio por hora según las alumnas de la clase.
-- Los tramos van escritos en la app (no hay tabla nueva). Solo se añade el permiso "cuotas" a la lista de módulos.
-- Raúl (administración) siempre lo ve. A cada persona se le da o quita en Equipo y permisos (ojo de "Cuotas profesoras").
-- De partida se da a Silvia, Ana y Conchy (las que tienen usuario). Adela no: se lo da Raúl.
-- No toca ni borra datos. Se puede pegar más de una vez.

alter table public.permisos drop constraint if exists permisos_modulo_check;
alter table public.permisos add constraint permisos_modulo_check check (modulo in (
  'alumnas','profesoras','clases','inscripciones','incidencias','normas','caja',
  'eventos','formularios','escuelas_amigas','logros','iniciativas','documentos','pilates','contabilidad','limpieza','limpieza_informe','agenda',
  'sorteos','sorteos_sortear','cuotas'));

-- Silvia Cáceres (Comercial), Ana Lobato y Conchy Mendo: ver cuotas (por su ficha de profesora o por el nombre de su usuario).
insert into public.permisos (perfil_id, modulo, puede_ver, puede_escribir, solo_propias)
select distinct x.id, 'cuotas', true, false, true
from (
  select pr.perfil_id as id, pr.nombre from public.profesoras pr where pr.perfil_id is not null
  union all
  select pe.id, pe.nombre from public.perfiles pe where pe.rol <> 'admin' and pe.borrado_en is null
) x
where x.nombre ilike '%silvia%' or x.nombre ilike '%lobato%' or x.nombre ~* '^ana( |$)' or x.nombre ilike '%conchy%' or x.nombre ilike '%conchi%' or x.nombre ilike '%mendo%'
on conflict (perfil_id, modulo) do update set puede_ver = true;

notify pgrst, 'reload schema';

-- Para comprobar a quién se ha dado (opcional):
-- select pe.nombre from public.permisos p join public.perfiles pe on pe.id = p.perfil_id where p.modulo = 'cuotas';
