-- 047 · Escaleta de la gala: nuevo permiso "escaleta" (Eventos › Escaleta gala de Navidad).
-- La escaleta va escrita en la app (no hay tabla nueva). Raúl (administración) siempre la ve.
-- A nadie más se le da de partida: Raúl se lo da a quien quiera en Equipo y permisos (ojo de "Escaleta de la gala").
-- Incluye también "cuotas" (paso 046) por si aún no estaba pegado. No toca ni borra datos. Se puede pegar más de una vez.

alter table public.permisos drop constraint if exists permisos_modulo_check;
alter table public.permisos add constraint permisos_modulo_check check (modulo in (
  'alumnas','profesoras','clases','inscripciones','incidencias','normas','caja',
  'eventos','formularios','escuelas_amigas','logros','iniciativas','documentos','pilates','contabilidad','limpieza','limpieza_informe','agenda',
  'sorteos','sorteos_sortear','cuotas','escaleta'));

notify pgrst, 'reload schema';
