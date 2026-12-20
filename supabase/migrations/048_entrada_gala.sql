-- 048 · Entrada a la gala: check en la puerta del teatro, butaca a butaca.
-- Tabla nueva sorteo_entradas_puerta (una fila por butaca que ya ha entrado) + permiso nuevo "entrada_gala".
-- Quién marcó y a qué hora lo pone el servidor (no se puede falsificar).
-- Quien tenga el permiso "Entrada a la gala" puede ver la lista del sorteo (solo mirar) y marcar/desmarcar.
-- No toca ni borra datos. Se puede pegar más de una vez.

alter table public.permisos drop constraint if exists permisos_modulo_check;
alter table public.permisos add constraint permisos_modulo_check check (modulo in (
  'alumnas','profesoras','clases','inscripciones','incidencias','normas','caja',
  'eventos','formularios','escuelas_amigas','logros','iniciativas','documentos','pilates','contabilidad','limpieza','limpieza_informe','agenda',
  'sorteos','sorteos_sortear','cuotas','escaleta','entrada_gala'));

create table if not exists public.sorteo_entradas_puerta (
  id             uuid primary key default gen_random_uuid(),
  sorteo_id      uuid not null references public.sorteos(id) on delete cascade,
  participante_id uuid not null references public.sorteo_participantes(id) on delete cascade,
  butaca         int  not null check (butaca > 0),
  entro_en       timestamptz not null default now(),
  entro_por      uuid default auth.uid(),
  entro_nombre   text,
  unique (sorteo_id, butaca)
);
create index if not exists sorteo_entradas_puerta_sorteo on public.sorteo_entradas_puerta(sorteo_id);

-- El servidor pone hora y persona
create or replace function public.entrada_puerta_autor()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.entro_en := now();
  new.entro_por := auth.uid();
  new.entro_nombre := (select nombre from public.perfiles where id = auth.uid());
  return new;
end $$;
drop trigger if exists entrada_puerta_autor on public.sorteo_entradas_puerta;
create trigger entrada_puerta_autor before insert on public.sorteo_entradas_puerta
  for each row execute function public.entrada_puerta_autor();

create or replace function public.puede_puerta()
returns boolean language sql stable security definer set search_path = public as $$
  select public.es_admin() or public.puede_escribir('entrada_gala');
$$;

alter table public.sorteo_entradas_puerta enable row level security;
drop policy if exists puerta_select on public.sorteo_entradas_puerta;
create policy puerta_select on public.sorteo_entradas_puerta for select
  using ((select public.puede_ver('entrada_gala')) or (select public.puede_ver('sorteos')) or (select public.puede_sortear()));
drop policy if exists puerta_insert on public.sorteo_entradas_puerta;
create policy puerta_insert on public.sorteo_entradas_puerta for insert with check ((select public.puede_puerta()));
drop policy if exists puerta_delete on public.sorteo_entradas_puerta;
create policy puerta_delete on public.sorteo_entradas_puerta for delete using ((select public.puede_puerta()));

-- Quien tiene "Entrada a la gala" puede ver el sorteo y su lista (solo mirar)
drop policy if exists sorteos_select_puerta on public.sorteos;
create policy sorteos_select_puerta on public.sorteos for select using ((select public.puede_ver('entrada_gala')));
drop policy if exists sorteo_part_select_puerta on public.sorteo_participantes;
create policy sorteo_part_select_puerta on public.sorteo_participantes for select using ((select public.puede_ver('entrada_gala')));

grant select, insert, delete on public.sorteo_entradas_puerta to authenticated;
grant execute on function public.puede_puerta() to authenticated;

notify pgrst, 'reload schema';
