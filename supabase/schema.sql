-- =====================================================================
--  REAL COACH — Base de datos para Supabase
--  Cómo usarlo: Supabase → SQL Editor → New query → pega TODO este
--  archivo → Run. Se puede volver a ejecutar sin romper nada.
-- =====================================================================

-- ---------- Tablas ----------------------------------------------------

-- Una fila por persona que entra a la app (tú y tus clientes).
create table if not exists public.profiles (
  id          uuid primary key references auth.users(id) on delete cascade,
  email       text,
  full_name   text,
  role        text not null default 'client' check (role in ('coach', 'client')),
  active      boolean not null default true,
  notes       text,
  created_at  timestamptz not null default now()
);

-- Tu biblioteca de ejercicios (nombre + video de YouTube).
create table if not exists public.exercises (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  video_url   text,
  notes       text,
  created_at  timestamptz not null default now()
);
create unique index if not exists exercises_name_unique on public.exercises (lower(name));

-- Cada entrenamiento asignado a un cliente en un día.
--   items   = lista de ejercicios/circuitos (series, reps, video, etc.)
--   results = lo que el cliente anotó en cada ejercicio
create table if not exists public.workouts (
  id              uuid primary key default gen_random_uuid(),
  client_id       uuid not null references public.profiles(id) on delete cascade,
  date            date not null,
  position        int  not null default 0,
  title           text,
  warmup          text,
  cooldown        text,
  items           jsonb not null default '[]'::jsonb,
  results         jsonb not null default '{}'::jsonb,
  client_comment  text,
  completed_at    timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index if not exists workouts_client_date on public.workouts (client_id, date);
create index if not exists workouts_completed on public.workouts (completed_at desc);

-- ---------- Funciones de ayuda -----------------------------------------

-- ¿La persona conectada es el entrenador?
create or replace function public.is_coach()
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles where id = auth.uid() and role = 'coach'
  );
$$;

-- Cuando se crea un usuario nuevo, se le crea su perfil.
-- El PRIMER usuario que exista será el entrenador; los demás, clientes.
create or replace function public.handle_new_user()
returns trigger
language plpgsql security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, full_name, role)
  values (
    new.id,
    new.email,
    coalesce(nullif(new.raw_user_meta_data->>'full_name', ''), split_part(new.email, '@', 1)),
    case when exists (select 1 from public.profiles where role = 'coach')
         then 'client' else 'coach' end
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Si ya habías creado usuarios antes de correr este archivo, se les crea
-- su perfil ahora. El más antiguo queda como entrenador (si no hay uno).
insert into public.profiles (id, email, full_name, role)
select u.id, u.email,
       coalesce(nullif(u.raw_user_meta_data->>'full_name', ''), split_part(u.email, '@', 1)),
       'client'
from auth.users u
where not exists (select 1 from public.profiles p where p.id = u.id)
order by u.created_at;

update public.profiles set role = 'coach'
where id = (
  select p.id from public.profiles p
  join auth.users u on u.id = p.id
  order by u.created_at limit 1
)
and not exists (select 1 from public.profiles where role = 'coach');

-- El cliente guarda sus resultados con esta función. Solo puede tocar
-- resultados, comentario y "terminado"; nunca cambia lo que tú programaste.
create or replace function public.log_workout(
  p_workout_id uuid,
  p_results    jsonb,
  p_comment    text,
  p_completed  boolean
)
returns public.workouts
language plpgsql security definer
set search_path = public
as $$
declare
  w public.workouts;
begin
  update public.workouts
     set results        = coalesce(p_results, '{}'::jsonb),
         client_comment = p_comment,
         completed_at   = case when p_completed then coalesce(completed_at, now()) else null end,
         updated_at     = now()
   where id = p_workout_id
     and (client_id = auth.uid() or public.is_coach())
  returning * into w;

  if w.id is null then
    raise exception 'No autorizado';
  end if;
  return w;
end;
$$;

revoke all on function public.log_workout(uuid, jsonb, text, boolean) from public, anon;
grant execute on function public.log_workout(uuid, jsonb, text, boolean) to authenticated;
revoke all on function public.is_coach() from public, anon;
grant execute on function public.is_coach() to authenticated;

-- ---------- Permisos ---------------------------------------------------

grant usage on schema public to authenticated;
grant select, insert, update, delete on public.profiles, public.exercises, public.workouts to authenticated;
revoke all on public.profiles, public.exercises, public.workouts from anon;

-- ---------- Seguridad: quién ve y quién cambia qué ----------------------

alter table public.profiles  enable row level security;
alter table public.exercises enable row level security;
alter table public.workouts  enable row level security;

-- Perfiles: cada cliente ve solo el suyo; el entrenador ve y edita todos.
drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles
  for select to authenticated
  using (id = auth.uid() or public.is_coach());

drop policy if exists profiles_update on public.profiles;
create policy profiles_update on public.profiles
  for update to authenticated
  using (public.is_coach()) with check (public.is_coach());

drop policy if exists profiles_delete on public.profiles;
create policy profiles_delete on public.profiles
  for delete to authenticated
  using (public.is_coach() and id <> auth.uid());

-- Biblioteca: todos los conectados la leen; solo el entrenador la cambia.
drop policy if exists exercises_select on public.exercises;
create policy exercises_select on public.exercises
  for select to authenticated using (true);

drop policy if exists exercises_write on public.exercises;
create policy exercises_write on public.exercises
  for all to authenticated
  using (public.is_coach()) with check (public.is_coach());

-- Entrenamientos: el cliente ve solo los suyos; el entrenador ve y cambia todo.
drop policy if exists workouts_select on public.workouts;
create policy workouts_select on public.workouts
  for select to authenticated
  using (client_id = auth.uid() or public.is_coach());

drop policy if exists workouts_insert on public.workouts;
create policy workouts_insert on public.workouts
  for insert to authenticated with check (public.is_coach());

drop policy if exists workouts_update on public.workouts;
create policy workouts_update on public.workouts
  for update to authenticated
  using (public.is_coach()) with check (public.is_coach());

drop policy if exists workouts_delete on public.workouts;
create policy workouts_delete on public.workouts
  for delete to authenticated using (public.is_coach());

-- ---------- Biblioteca inicial -----------------------------------------
-- Nombres de ejercicios comunes, sin video. Agrega el enlace de YouTube
-- desde la app (Biblioteca → Editar). Puedes borrar los que no uses.

insert into public.exercises (name, video_url) values
  ('Sentadilla goblet', 'https://www.youtube.com/watch?v=XzQ_qk0axb4'),
  ('Flexiones de pecho', 'https://www.youtube.com/watch?v=6ESbV8JEbBc'),
  ('Sentadilla con barra', null),
  ('Sentadilla búlgara', null),
  ('Zancadas caminando', null),
  ('Peso muerto rumano', null),
  ('Peso muerto convencional', null),
  ('Hip thrust', null),
  ('Puente de glúteo', null),
  ('Prensa de piernas', null),
  ('Extensión de cuádriceps', null),
  ('Curl femoral', null),
  ('Elevación de talones', null),
  ('Press de banca', null),
  ('Press inclinado con mancuernas', null),
  ('Aperturas con mancuernas', null),
  ('Fondos en banco', null),
  ('Remo con mancuerna', null),
  ('Remo con barra', null),
  ('Jalón al pecho', null),
  ('Dominadas', null),
  ('Remo sentado en polea', null),
  ('Face pull', null),
  ('Press militar', null),
  ('Elevaciones laterales', null),
  ('Curl de bíceps', null),
  ('Curl martillo', null),
  ('Extensión de tríceps en polea', null),
  ('Plancha frontal', null),
  ('Plancha lateral', null),
  ('Dead bug', null),
  ('Bird dog', null),
  ('Crunch abdominal', null),
  ('Pallof press', null),
  ('Swing con kettlebell', null),
  ('Burpees', null),
  ('Saltos de tijera', null),
  ('Mountain climbers', null),
  ('Bicicleta estática', null),
  ('Caminata en cinta inclinada', null)
on conflict ((lower(name))) do nothing;

-- =====================================================================
--  VERSIÓN 2 — calendario tipo hoja de cálculo, cumplimiento,
--  comentarios por ejercicio y fotos del equipo del cliente.
--  (Se puede volver a ejecutar sin romper nada.)
-- =====================================================================

-- ---------- Entrenamientos: descanso, introducción y "faltó" ----------
alter table public.workouts add column if not exists kind text not null default 'workout';
alter table public.workouts drop constraint if exists workouts_kind_check;
alter table public.workouts add constraint workouts_kind_check check (kind in ('workout', 'rest'));
alter table public.workouts add column if not exists notes text;           -- texto de introducción
alter table public.workouts add column if not exists missed_at timestamptz; -- marcado como "faltó"
alter table public.workouts add column if not exists missed_reason text;

-- Al terminar, se borra un "faltó" anterior.
create or replace function public.log_workout(
  p_workout_id uuid,
  p_results    jsonb,
  p_comment    text,
  p_completed  boolean
)
returns public.workouts
language plpgsql security definer
set search_path = public
as $$
declare
  w public.workouts;
begin
  update public.workouts
     set results        = coalesce(p_results, '{}'::jsonb),
         client_comment = p_comment,
         completed_at   = case when p_completed then coalesce(completed_at, now()) else null end,
         missed_at      = case when p_completed then null else missed_at end,
         missed_reason  = case when p_completed then null else missed_reason end,
         updated_at     = now()
   where id = p_workout_id
     and (client_id = auth.uid() or public.is_coach())
  returning * into w;
  if w.id is null then
    raise exception 'No autorizado';
  end if;
  return w;
end;
$$;

-- Hecho / faltó / sin registrar. Lo usan el entrenador y el propio cliente.
create or replace function public.set_workout_status(
  p_workout_id uuid,
  p_status     text,
  p_reason     text default null
)
returns public.workouts
language plpgsql security definer
set search_path = public
as $$
declare
  w public.workouts;
begin
  if p_status not in ('done', 'missed', 'clear') then
    raise exception 'Estado no válido';
  end if;
  update public.workouts
     set completed_at  = case when p_status = 'done' then coalesce(completed_at, now()) else null end,
         missed_at     = case when p_status = 'missed' then coalesce(missed_at, now()) else null end,
         missed_reason = case when p_status = 'missed' then nullif(trim(coalesce(p_reason, '')), '') else null end,
         updated_at    = now()
   where id = p_workout_id
     and (client_id = auth.uid() or public.is_coach())
  returning * into w;
  if w.id is null then
    raise exception 'No autorizado';
  end if;
  return w;
end;
$$;
revoke all on function public.set_workout_status(uuid, text, text) from public, anon;
grant execute on function public.set_workout_status(uuid, text, text) to authenticated;

-- ---------- Comentarios (debajo del entrenamiento y de cada ejercicio) ----------
create table if not exists public.comments (
  id          uuid primary key default gen_random_uuid(),
  workout_id  uuid not null references public.workouts(id) on delete cascade,
  item_id     text,                       -- null = comentario del entrenamiento completo
  author_id   uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  author_role text not null default 'client',
  body        text not null check (length(trim(body)) > 0 and length(body) <= 4000),
  created_at  timestamptz not null default now()
);
create index if not exists comments_workout on public.comments (workout_id, created_at);

-- Quién escribe lo decide la base de datos, no la app.
create or replace function public.comments_set_author()
returns trigger
language plpgsql security definer
set search_path = public
as $$
begin
  new.author_id := auth.uid();
  new.author_role := coalesce((select role from public.profiles where id = auth.uid()), 'client');
  new.created_at := now();
  return new;
end;
$$;
drop trigger if exists comments_author on public.comments;
create trigger comments_author before insert on public.comments
  for each row execute function public.comments_set_author();

alter table public.comments enable row level security;
grant select, insert, delete on public.comments to authenticated;
revoke all on public.comments from anon;

drop policy if exists comments_select on public.comments;
create policy comments_select on public.comments
  for select to authenticated
  using (exists (select 1 from public.workouts w
                 where w.id = workout_id and (w.client_id = auth.uid() or public.is_coach())));

drop policy if exists comments_insert on public.comments;
create policy comments_insert on public.comments
  for insert to authenticated
  with check (exists (select 1 from public.workouts w
                      where w.id = workout_id and (w.client_id = auth.uid() or public.is_coach())));

drop policy if exists comments_delete on public.comments;
create policy comments_delete on public.comments
  for delete to authenticated
  using (author_id = auth.uid() or public.is_coach());

-- ---------- Fotos del equipo / gimnasio del cliente ----------
create table if not exists public.client_photos (
  id          uuid primary key default gen_random_uuid(),
  client_id   uuid not null references public.profiles(id) on delete cascade,
  path        text not null,
  caption     text,
  uploaded_by uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  created_at  timestamptz not null default now()
);
create index if not exists client_photos_client on public.client_photos (client_id, created_at desc);

alter table public.client_photos enable row level security;
grant select, insert, update, delete on public.client_photos to authenticated;
revoke all on public.client_photos from anon;

drop policy if exists photos_select on public.client_photos;
create policy photos_select on public.client_photos
  for select to authenticated
  using (client_id = auth.uid() or public.is_coach());

drop policy if exists photos_insert on public.client_photos;
create policy photos_insert on public.client_photos
  for insert to authenticated
  with check ((client_id = auth.uid() or public.is_coach()) and uploaded_by = auth.uid());

drop policy if exists photos_update on public.client_photos;
create policy photos_update on public.client_photos
  for update to authenticated
  using (uploaded_by = auth.uid() or public.is_coach())
  with check (uploaded_by = auth.uid() or public.is_coach());

drop policy if exists photos_delete on public.client_photos;
create policy photos_delete on public.client_photos
  for delete to authenticated
  using (uploaded_by = auth.uid() or public.is_coach());

-- Carpeta privada de archivos: client-photos/<id del cliente>/<archivo>
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('client-photos', 'client-photos', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

drop policy if exists "client photos read" on storage.objects;
create policy "client photos read" on storage.objects
  for select to authenticated
  using (bucket_id = 'client-photos'
         and ((storage.foldername(name))[1] = auth.uid()::text or public.is_coach()));

drop policy if exists "client photos upload" on storage.objects;
create policy "client photos upload" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'client-photos'
              and ((storage.foldername(name))[1] = auth.uid()::text or public.is_coach()));

drop policy if exists "client photos delete" on storage.objects;
create policy "client photos delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'client-photos' and (owner = auth.uid() or public.is_coach()));

-- Las funciones de los disparadores no se pueden llamar desde la app.
revoke all on function public.comments_set_author() from public, anon, authenticated;
revoke all on function public.handle_new_user() from public, anon, authenticated;

-- =====================================================================
--  VERSIÓN 3 — clientes sin acceso e importación desde TrueCoach
-- =====================================================================
alter table public.profiles drop constraint if exists profiles_id_fkey;
alter table public.profiles alter column id set default gen_random_uuid();
alter table public.profiles add column if not exists has_access boolean not null default true;
alter table public.profiles add column if not exists source text;

drop policy if exists profiles_insert on public.profiles;
create policy profiles_insert on public.profiles
  for insert to authenticated
  with check (public.is_coach() and role = 'client' and has_access = false);

alter table public.exercises add column if not exists muscles text[] not null default '{}';

alter table public.workouts add column if not exists source_ref text;
create unique index if not exists workouts_source_ref on public.workouts (source_ref);

create or replace function public.ping()
returns integer language sql stable security invoker set search_path = public as $$ select 1 $$;
grant execute on function public.ping() to anon, authenticated;
-- =====================================================================
--  VERSIÓN 4 — Programas reutilizables (como "Programs" de TrueCoach)
-- =====================================================================

-- Un programa = plantilla de semanas × días.
create table if not exists public.programs (
  id            uuid primary key default gen_random_uuid(),
  name          text not null check (length(trim(name)) between 1 and 200),
  description   text,
  tags          text[] not null default '{}',
  weeks         int  not null default 1 check (weeks between 1 and 104),
  sync_enabled  boolean not null default false,
  source_ref    text unique,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

-- Entrenamientos del programa: "day" es el día 1, 2, 3… del programa.
create table if not exists public.program_workouts (
  id          uuid primary key default gen_random_uuid(),
  program_id  uuid not null references public.programs(id) on delete cascade,
  day         int  not null check (day between 1 and 728),
  position    int  not null default 0,
  kind        text not null default 'workout' check (kind in ('workout', 'rest')),
  title       text,
  notes       text,
  warmup      text,
  cooldown    text,
  items       jsonb not null default '[]'::jsonb,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists program_workouts_program_day on public.program_workouts (program_id, day, position);

-- Cada vez que asignas un programa a un cliente.
create table if not exists public.program_assignments (
  id            uuid primary key default gen_random_uuid(),
  program_id    uuid references public.programs(id) on delete cascade,
  client_id     uuid not null references public.profiles(id) on delete cascade,
  start_date    date not null,
  start_day     int  not null default 1 check (start_day >= 1),
  end_date      date not null,
  created_at    timestamptz not null default now()
);
create index if not exists program_assignments_program on public.program_assignments (program_id);
create index if not exists program_assignments_client on public.program_assignments (client_id);

-- De qué programa salió cada entrenamiento del cliente (para "sincronizar" y "quitar").
alter table public.workouts add column if not exists program_id uuid references public.programs(id) on delete set null;
alter table public.workouts add column if not exists assignment_id uuid references public.program_assignments(id) on delete set null;
alter table public.workouts add column if not exists program_workout_id uuid references public.program_workouts(id) on delete set null;
create index if not exists workouts_program on public.workouts (program_id);
create index if not exists workouts_assignment on public.workouts (assignment_id);
create index if not exists workouts_program_workout on public.workouts (program_workout_id);

-- Solo el entrenador ve y cambia programas.
alter table public.programs enable row level security;
alter table public.program_workouts enable row level security;
alter table public.program_assignments enable row level security;

drop policy if exists programs_all on public.programs;
create policy programs_all on public.programs for all to authenticated
  using (public.is_coach()) with check (public.is_coach());
drop policy if exists program_workouts_all on public.program_workouts;
create policy program_workouts_all on public.program_workouts for all to authenticated
  using (public.is_coach()) with check (public.is_coach());
drop policy if exists program_assignments_all on public.program_assignments;
create policy program_assignments_all on public.program_assignments for all to authenticated
  using (public.is_coach()) with check (public.is_coach());

-- Asignar: copia los días del programa al calendario del cliente.
--   p_start     = fecha en la que cae el "día de inicio"
--   p_start_day = desde qué día del programa empieza (normalmente 1)
create or replace function public.assign_program(p_program uuid, p_client uuid, p_start date, p_start_day int default 1)
returns uuid
language plpgsql security invoker
set search_path = public
as $$
declare
  v_last int;
  v_id uuid;
begin
  if not public.is_coach() then raise exception 'Solo el entrenador puede asignar programas'; end if;
  select greatest(coalesce(max(day), p_start_day), p_start_day) into v_last
    from public.program_workouts where program_id = p_program;
  insert into public.program_assignments (program_id, client_id, start_date, start_day, end_date)
    values (p_program, p_client, p_start, p_start_day, p_start + (v_last - p_start_day))
    returning id into v_id;
  insert into public.workouts (client_id, date, position, title, warmup, cooldown, items, kind, notes,
                               program_id, assignment_id, program_workout_id)
  select p_client, p_start + (pw.day - p_start_day), 100 + pw.position, pw.title, pw.warmup, pw.cooldown,
         pw.items, pw.kind, pw.notes, p_program, v_id, pw.id
    from public.program_workouts pw
   where pw.program_id = p_program and pw.day >= p_start_day;
  return v_id;
end;
$$;
revoke all on function public.assign_program(uuid, uuid, date, int) from public, anon;
grant execute on function public.assign_program(uuid, uuid, date, int) to authenticated;

-- Quitar una asignación: borra lo que aún no pasó y no está registrado.
create or replace function public.unassign_program(p_assignment uuid)
returns int
language plpgsql security invoker
set search_path = public
as $$
declare v_n int;
begin
  if not public.is_coach() then raise exception 'Solo el entrenador puede quitar programas'; end if;
  delete from public.workouts
   where assignment_id = p_assignment and date >= current_date
     and completed_at is null and missed_at is null;
  get diagnostics v_n = row_count;
  delete from public.program_assignments where id = p_assignment;
  return v_n;
end;
$$;
revoke all on function public.unassign_program(uuid) from public, anon;
grant execute on function public.unassign_program(uuid) to authenticated;

-- Permisos de tabla (las políticas de arriba deciden quién ve qué).
grant select, insert, update, delete on public.programs, public.program_workouts, public.program_assignments to authenticated;

-- =====================================================================
--  VERSIÓN 5 — Notas privadas por cliente (como "Notes" de TrueCoach)
-- =====================================================================
create table if not exists public.client_notes (
  id          uuid primary key default gen_random_uuid(),
  client_id   uuid not null references public.profiles(id) on delete cascade,
  due         date not null,
  body        text not null check (length(body) <= 4000),
  color       text not null default 'green' check (color in ('red','orange','yellow','green','blue','purple')),
  source_ref  text unique,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists client_notes_client_due on public.client_notes (client_id, due);
alter table public.client_notes enable row level security;
drop policy if exists client_notes_all on public.client_notes;
create policy client_notes_all on public.client_notes for all to authenticated
  using (public.is_coach()) with check (public.is_coach());
grant select, insert, update, delete on public.client_notes to authenticated;

-- =====================================================================
--  VERSIÓN 6 — dar acceso a un cliente importado sin perder nada
-- =====================================================================
-- La app crea la cuenta del cliente (como en "Agregar cliente") y luego
-- llama a esta función, que pasa todo lo del cliente importado a la cuenta
-- nueva y borra el perfil viejo, todo en un solo paso.
-- Reemplaza a link_client_access (12 de diciembre), que no pasaba las notas
-- privadas (client_notes) ni los programas asignados (program_assignments):
-- al borrar el perfil viejo, la base los borraba con él. Se borra la función
-- vieja y la nueva tiene otro nombre, para que una app sin actualizar no
-- pueda llamar por error a la versión que pierde notas.
drop function if exists public.link_client_access(uuid, uuid);
create or replace function public.give_client_access(p_offline uuid, p_account uuid)
returns public.profiles
language plpgsql security definer
set search_path = public
as $$
declare
  off public.profiles;
  acc public.profiles;
  fk  record;
  left_over boolean;
begin
  if not public.is_coach() then
    raise exception 'Solo el entrenador puede dar acceso.';
  end if;
  if p_offline = p_account then
    raise exception 'La cuenta nueva y el cliente importado son el mismo.';
  end if;

  select * into off from public.profiles where id = p_offline for update;
  if off.id is null or off.role <> 'client' or off.has_access then
    raise exception 'Este cliente no existe o ya tiene acceso a la app.';
  end if;

  select * into acc from public.profiles where id = p_account for update;
  if acc.id is null or acc.role <> 'client' or not acc.has_access
     or not exists (select 1 from auth.users u where u.id = p_account) then
    raise exception 'No encontré la cuenta nueva del cliente.';
  end if;
  -- Solo se une a una cuenta vacía, para no mezclar a dos clientes.
  if exists (select 1 from public.workouts            where client_id = p_account)
     or exists (select 1 from public.client_photos    where client_id = p_account)
     or exists (select 1 from public.client_notes     where client_id = p_account)
     or exists (select 1 from public.program_assignments where client_id = p_account) then
    raise exception 'Ese correo ya pertenece a un cliente con datos en la app. Usa otro correo.';
  end if;

  update public.workouts            set client_id   = p_account where client_id   = p_offline;
  update public.client_photos       set client_id   = p_account where client_id   = p_offline;
  update public.client_photos       set uploaded_by = p_account where uploaded_by = p_offline;
  update public.comments            set author_id   = p_account where author_id   = p_offline;
  update public.client_notes        set client_id   = p_account where client_id   = p_offline;
  update public.program_assignments set client_id   = p_account where client_id   = p_offline;

  -- Red de seguridad: si alguna tabla (también una que se agregue en el
  -- futuro) todavía apunta al perfil viejo, se cancela todo en vez de borrar.
  for fk in
    select c.conrelid::regclass as tbl, a.attname as col
      from pg_constraint c
      join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
     where c.contype = 'f' and c.confrelid = 'public.profiles'::regclass
  loop
    execute format('select exists (select 1 from %s where %I = $1)', fk.tbl, fk.col)
      into left_over using p_offline;
    if left_over then
      raise exception 'Quedan datos del cliente en % (%). No se cambió nada.', fk.tbl, fk.col;
    end if;
  end loop;

  update public.profiles
     set full_name = coalesce(nullif(trim(off.full_name), ''), acc.full_name),
         notes     = coalesce(off.notes, acc.notes),
         source    = off.source,
         active    = true
   where id = p_account
  returning * into acc;

  delete from public.profiles where id = p_offline;
  return acc;
end;
$$;
revoke all on function public.give_client_access(uuid, uuid) from public, anon;
grant execute on function public.give_client_access(uuid, uuid) to authenticated;

-- Las fotos de un cliente importado quedan en la carpeta de su perfil viejo.
-- El cliente puede verlas si la foto está registrada a su nombre.
drop policy if exists "client photos read" on storage.objects;
create policy "client photos read" on storage.objects
  for select to authenticated
  using (bucket_id = 'client-photos'
         and ((storage.foldername(name))[1] = auth.uid()::text
              or public.is_coach()
              or exists (select 1 from public.client_photos p
                         where p.path = storage.objects.name and p.client_id = auth.uid())));

-- =====================================================================
--  VERSIÓN 8 — borradores: la semana se prepara sin que el cliente la vea
-- =====================================================================
-- Un entrenamiento con draft = true solo lo ve el entrenador. El cliente no
-- lo ve, no puede registrarlo ni comentarlo, hasta que el entrenador lo
-- publica (por ejemplo con "Publicar semana"). Todo lo que ya existe queda
-- publicado (draft = false), así que nada cambia para los clientes.
alter table public.workouts add column if not exists draft boolean not null default false;
create index if not exists workouts_drafts on public.workouts (client_id, date) where draft;

drop policy if exists workouts_select on public.workouts;
create policy workouts_select on public.workouts
  for select to authenticated
  using ((client_id = auth.uid() and not draft) or public.is_coach());

drop policy if exists comments_select on public.comments;
create policy comments_select on public.comments
  for select to authenticated
  using (exists (select 1 from public.workouts w
                 where w.id = workout_id
                   and ((w.client_id = auth.uid() and not w.draft) or public.is_coach())));

drop policy if exists comments_insert on public.comments;
create policy comments_insert on public.comments
  for insert to authenticated
  with check (exists (select 1 from public.workouts w
                      where w.id = workout_id
                        and ((w.client_id = auth.uid() and not w.draft) or public.is_coach())));

-- Las mismas funciones de la VERSIÓN 2, pero un cliente no puede tocar un borrador.
create or replace function public.log_workout(
  p_workout_id uuid,
  p_results    jsonb,
  p_comment    text,
  p_completed  boolean
)
returns public.workouts
language plpgsql security definer
set search_path = public
as $$
declare
  w public.workouts;
begin
  update public.workouts
     set results        = coalesce(p_results, '{}'::jsonb),
         client_comment = p_comment,
         completed_at   = case when p_completed then coalesce(completed_at, now()) else null end,
         missed_at      = case when p_completed then null else missed_at end,
         missed_reason  = case when p_completed then null else missed_reason end,
         updated_at     = now()
   where id = p_workout_id
     and ((client_id = auth.uid() and not draft) or public.is_coach())
  returning * into w;
  if w.id is null then
    raise exception 'No autorizado';
  end if;
  return w;
end;
$$;

create or replace function public.set_workout_status(
  p_workout_id uuid,
  p_status     text,
  p_reason     text default null
)
returns public.workouts
language plpgsql security definer
set search_path = public
as $$
declare
  w public.workouts;
begin
  if p_status not in ('done', 'missed', 'clear') then
    raise exception 'Estado no válido';
  end if;
  update public.workouts
     set completed_at  = case when p_status = 'done' then coalesce(completed_at, now()) else null end,
         missed_at     = case when p_status = 'missed' then coalesce(missed_at, now()) else null end,
         missed_reason = case when p_status = 'missed' then nullif(trim(coalesce(p_reason, '')), '') else null end,
         updated_at    = now()
   where id = p_workout_id
     and ((client_id = auth.uid() and not draft) or public.is_coach())
  returning * into w;
  if w.id is null then
    raise exception 'No autorizado';
  end if;
  return w;
end;
$$;
revoke all on function public.set_workout_status(uuid, text, text) from public, anon;
grant execute on function public.set_workout_status(uuid, text, text) to authenticated;

-- "Publicar semana": pasa a publicados los borradores de un cliente entre dos
-- fechas y devuelve cuántos publicó. Solo el entrenador.
create or replace function public.publish_workouts(p_client uuid, p_from date, p_to date)
returns int
language plpgsql security definer
set search_path = public
as $$
declare
  n int;
begin
  if not public.is_coach() then
    raise exception 'Solo el entrenador puede publicar.';
  end if;
  update public.workouts
     set draft = false, updated_at = now()
   where client_id = p_client and draft and date between p_from and p_to;
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke all on function public.publish_workouts(uuid, date, date) from public, anon;
grant execute on function public.publish_workouts(uuid, date, date) to authenticated;

-- =====================================================================
--  VERSIÓN 9 — enlace temporal de invitado (sin usuario ni contraseña)
-- =====================================================================
-- Para clientes que no tienen cuenta (por ejemplo, los que entrenan contigo
-- en persona y se van de viaje): creas un enlace con fecha de inicio y de
-- fin, programas sus entrenamientos en el calendario de siempre y le mandas
-- el enlace. Quien abre el enlace ve SOLO los entrenamientos de ese cliente
-- entre esas fechas, puede anotar lo que hizo y nada más. El enlace deja de
-- funcionar solo al terminar el último día (hora de Ecuador) y lo puedes
-- desactivar antes cuando quieras.
create table if not exists public.guest_links (
  id             uuid primary key default gen_random_uuid(),
  client_id      uuid not null references public.profiles(id) on delete cascade,
  token          text not null unique
                   default translate(encode(extensions.gen_random_bytes(24), 'base64'), '+/', '-_'),
  start_date     date not null,
  end_date       date not null,
  revoked_at     timestamptz,
  opened_count   int not null default 0,
  last_opened_at timestamptz,
  created_at     timestamptz not null default now(),
  constraint guest_links_dates check (end_date >= start_date and end_date - start_date <= 92)
);
create index if not exists guest_links_client on public.guest_links (client_id);

alter table public.guest_links enable row level security;
drop policy if exists guest_links_all on public.guest_links;
create policy guest_links_all on public.guest_links for all to authenticated
  using (public.is_coach()) with check (public.is_coach());
grant select, insert, update, delete on public.guest_links to authenticated;
revoke all on public.guest_links from anon;

-- Enlace válido = existe, no está desactivado y hoy (Ecuador) no pasó del último día.
create or replace function public.guest_link_active(p_token text)
returns public.guest_links
language sql stable security definer
set search_path = public
as $$
  select * from public.guest_links
   where token = p_token
     and length(p_token) >= 24
     and revoked_at is null
     and (now() at time zone 'America/Guayaquil')::date <= end_date
   limit 1;
$$;
revoke all on function public.guest_link_active(text) from public, anon, authenticated;

-- Lo que ve el invitado: su nombre de pila, las fechas y sus entrenamientos
-- de esas fechas (sin borradores, notas privadas ni nada de otros clientes).
create or replace function public.guest_view(p_token text)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  l public.guest_links;
  nm text;
begin
  l := public.guest_link_active(p_token);
  if l.id is null then
    return jsonb_build_object('ok', false);
  end if;
  update public.guest_links set opened_count = opened_count + 1, last_opened_at = now() where id = l.id;
  select split_part(trim(coalesce(full_name, '')), ' ', 1) into nm from public.profiles where id = l.client_id;
  return jsonb_build_object(
    'ok', true,
    'name', nm,
    'start_date', l.start_date,
    'end_date', l.end_date,
    'workouts', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', w.id, 'date', w.date, 'position', w.position, 'kind', w.kind, 'title', w.title,
               'notes', w.notes, 'warmup', w.warmup, 'cooldown', w.cooldown, 'items', w.items,
               'results', w.results, 'client_comment', w.client_comment, 'completed_at', w.completed_at,
               'missed_at', w.missed_at, 'missed_reason', w.missed_reason)
             order by w.date, w.position)
        from public.workouts w
       where w.client_id = l.client_id and not w.draft and w.date between l.start_date and l.end_date), '[]'::jsonb)
  );
end;
$$;

-- El invitado anota lo que hizo (solo resultados, comentario y "terminé").
create or replace function public.guest_log(
  p_token text, p_workout_id uuid, p_results jsonb, p_comment text, p_completed boolean
)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  l public.guest_links;
  w public.workouts;
begin
  l := public.guest_link_active(p_token);
  if l.id is null then raise exception 'Este enlace ya no está activo.'; end if;
  if pg_column_size(p_results) > 60000 or length(coalesce(p_comment, '')) > 4000 then
    raise exception 'El texto es demasiado largo.';
  end if;
  update public.workouts
     set results        = coalesce(p_results, '{}'::jsonb),
         client_comment = nullif(trim(coalesce(p_comment, '')), ''),
         completed_at   = case when p_completed then coalesce(completed_at, now()) else null end,
         missed_at      = case when p_completed then null else missed_at end,
         missed_reason  = case when p_completed then null else missed_reason end,
         updated_at     = now()
   where id = p_workout_id and client_id = l.client_id and kind = 'workout' and not draft
     and date between l.start_date and l.end_date
  returning * into w;
  if w.id is null then raise exception 'No autorizado'; end if;
  return jsonb_build_object('id', w.id, 'results', w.results, 'client_comment', w.client_comment,
    'completed_at', w.completed_at, 'missed_at', w.missed_at, 'missed_reason', w.missed_reason);
end;
$$;

-- "No pude hacerlo" (o quitarlo) desde el enlace.
create or replace function public.guest_set_status(p_token text, p_workout_id uuid, p_status text, p_reason text default null)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  l public.guest_links;
  w public.workouts;
begin
  l := public.guest_link_active(p_token);
  if l.id is null then raise exception 'Este enlace ya no está activo.'; end if;
  if p_status not in ('done', 'missed', 'clear') then raise exception 'Estado no válido'; end if;
  update public.workouts
     set completed_at  = case when p_status = 'done' then coalesce(completed_at, now()) else null end,
         missed_at     = case when p_status = 'missed' then coalesce(missed_at, now()) else null end,
         missed_reason = case when p_status = 'missed' then left(nullif(trim(coalesce(p_reason, '')), ''), 200) else null end,
         updated_at    = now()
   where id = p_workout_id and client_id = l.client_id and kind = 'workout' and not draft
     and date between l.start_date and l.end_date
  returning * into w;
  if w.id is null then raise exception 'No autorizado'; end if;
  return jsonb_build_object('id', w.id, 'results', w.results, 'client_comment', w.client_comment,
    'completed_at', w.completed_at, 'missed_at', w.missed_at, 'missed_reason', w.missed_reason);
end;
$$;

revoke all on function public.guest_view(text) from public;
revoke all on function public.guest_log(text, uuid, jsonb, text, boolean) from public;
revoke all on function public.guest_set_status(text, uuid, text, text) from public;
grant execute on function public.guest_view(text) to anon, authenticated;
grant execute on function public.guest_log(text, uuid, jsonb, text, boolean) to anon, authenticated;
grant execute on function public.guest_set_status(text, uuid, text, text) to anon, authenticated;

-- Si a un invitado luego le das acceso a la app, sus enlaces pasan con él
-- (misma función de la VERSIÓN 6, con una línea más para guest_links).
create or replace function public.give_client_access(p_offline uuid, p_account uuid)
returns public.profiles
language plpgsql security definer
set search_path = public
as $$
declare
  off public.profiles;
  acc public.profiles;
  fk  record;
  left_over boolean;
begin
  if not public.is_coach() then
    raise exception 'Solo el entrenador puede dar acceso.';
  end if;
  if p_offline = p_account then
    raise exception 'La cuenta nueva y el cliente importado son el mismo.';
  end if;

  select * into off from public.profiles where id = p_offline for update;
  if off.id is null or off.role <> 'client' or off.has_access then
    raise exception 'Este cliente no existe o ya tiene acceso a la app.';
  end if;

  select * into acc from public.profiles where id = p_account for update;
  if acc.id is null or acc.role <> 'client' or not acc.has_access
     or not exists (select 1 from auth.users u where u.id = p_account) then
    raise exception 'No encontré la cuenta nueva del cliente.';
  end if;
  -- Solo se une a una cuenta vacía, para no mezclar a dos clientes.
  if exists (select 1 from public.workouts            where client_id = p_account)
     or exists (select 1 from public.client_photos    where client_id = p_account)
     or exists (select 1 from public.client_notes     where client_id = p_account)
     or exists (select 1 from public.program_assignments where client_id = p_account) then
    raise exception 'Ese correo ya pertenece a un cliente con datos en la app. Usa otro correo.';
  end if;

  update public.workouts            set client_id   = p_account where client_id   = p_offline;
  update public.client_photos       set client_id   = p_account where client_id   = p_offline;
  update public.client_photos       set uploaded_by = p_account where uploaded_by = p_offline;
  update public.comments            set author_id   = p_account where author_id   = p_offline;
  update public.client_notes        set client_id   = p_account where client_id   = p_offline;
  update public.program_assignments set client_id   = p_account where client_id   = p_offline;
  update public.guest_links         set client_id   = p_account where client_id   = p_offline;

  -- Red de seguridad: si alguna tabla (también una que se agregue en el
  -- futuro) todavía apunta al perfil viejo, se cancela todo en vez de borrar.
  for fk in
    select c.conrelid::regclass as tbl, a.attname as col
      from pg_constraint c
      join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
     where c.contype = 'f' and c.confrelid = 'public.profiles'::regclass
  loop
    execute format('select exists (select 1 from %s where %I = $1)', fk.tbl, fk.col)
      into left_over using p_offline;
    if left_over then
      raise exception 'Quedan datos del cliente en % (%). No se cambió nada.', fk.tbl, fk.col;
    end if;
  end loop;

  update public.profiles
     set full_name = coalesce(nullif(trim(off.full_name), ''), acc.full_name),
         notes     = coalesce(off.notes, acc.notes),
         source    = off.source,
         active    = true
   where id = p_account
  returning * into acc;

  delete from public.profiles where id = p_offline;
  return acc;
end;
$$;
revoke all on function public.give_client_access(uuid, uuid) from public, anon;
grant execute on function public.give_client_access(uuid, uuid) to authenticated;

-- =====================================================================
--  VERSIÓN 11 · Consultas más rápidas y un arreglo de hora
--  Mismos permisos de siempre. Se puede ejecutar de nuevo sin perder datos.
-- =====================================================================
-- (select …) hace que Postgres pregunte "¿quién eres?" una vez por consulta y no una vez por fila.
alter policy profiles_select on public.profiles using (id = (select auth.uid()) or (select public.is_coach()));
alter policy profiles_insert on public.profiles with check ((select public.is_coach()) and role = 'client' and has_access = false);
alter policy profiles_update on public.profiles using ((select public.is_coach())) with check ((select public.is_coach()));
alter policy profiles_delete on public.profiles using ((select public.is_coach()) and id <> (select auth.uid()));

alter policy workouts_select on public.workouts using ((client_id = (select auth.uid()) and not draft) or (select public.is_coach()));
alter policy workouts_insert on public.workouts with check ((select public.is_coach()));
alter policy workouts_update on public.workouts using ((select public.is_coach())) with check ((select public.is_coach()));
alter policy workouts_delete on public.workouts using ((select public.is_coach()));

alter policy comments_select on public.comments using (exists (select 1 from public.workouts w
  where w.id = comments.workout_id and ((w.client_id = (select auth.uid()) and not w.draft) or (select public.is_coach()))));
alter policy comments_insert on public.comments with check (exists (select 1 from public.workouts w
  where w.id = comments.workout_id and ((w.client_id = (select auth.uid()) and not w.draft) or (select public.is_coach()))));
alter policy comments_delete on public.comments using (author_id = (select auth.uid()) or (select public.is_coach()));

alter policy photos_select on public.client_photos using (client_id = (select auth.uid()) or (select public.is_coach()));
alter policy photos_insert on public.client_photos with check ((client_id = (select auth.uid()) or (select public.is_coach())) and uploaded_by = (select auth.uid()));
alter policy photos_update on public.client_photos using (uploaded_by = (select auth.uid()) or (select public.is_coach()))
  with check (uploaded_by = (select auth.uid()) or (select public.is_coach()));
alter policy photos_delete on public.client_photos using (uploaded_by = (select auth.uid()) or (select public.is_coach()));

alter policy client_notes_all on public.client_notes using ((select public.is_coach())) with check ((select public.is_coach()));
alter policy guest_links_all on public.guest_links using ((select public.is_coach())) with check ((select public.is_coach()));
alter policy programs_all on public.programs using ((select public.is_coach())) with check ((select public.is_coach()));
alter policy program_workouts_all on public.program_workouts using ((select public.is_coach())) with check ((select public.is_coach()));
alter policy program_assignments_all on public.program_assignments using ((select public.is_coach())) with check ((select public.is_coach()));

-- Biblioteca: leer ya lo cubre exercises_select; escribir queda solo para el entrenador.
drop policy if exists exercises_write on public.exercises;
drop policy if exists exercises_insert on public.exercises;
drop policy if exists exercises_update on public.exercises;
drop policy if exists exercises_delete on public.exercises;
create policy exercises_insert on public.exercises for insert to authenticated with check ((select public.is_coach()));
create policy exercises_update on public.exercises for update to authenticated using ((select public.is_coach())) with check ((select public.is_coach()));
create policy exercises_delete on public.exercises for delete to authenticated using ((select public.is_coach()));

create index if not exists comments_author on public.comments (author_id);
create index if not exists client_photos_uploaded_by on public.client_photos (uploaded_by);

-- "Quitar programa" usaba la fecha de Londres: después de las 7 p. m. en Ecuador ya era "mañana"
-- y dejaba sin quitar el entrenamiento de hoy.
create or replace function public.unassign_program(p_assignment uuid)
returns integer language plpgsql set search_path = public as $$
declare v_n int;
begin
  if not public.is_coach() then raise exception 'Solo el entrenador puede quitar programas'; end if;
  delete from public.workouts
   where assignment_id = p_assignment and date >= (now() at time zone 'America/Guayaquil')::date
     and completed_at is null and missed_at is null;
  get diagnostics v_n = row_count;
  delete from public.program_assignments where id = p_assignment;
  return v_n;
end;
$$;

-- =====================================================================
--  VERSIÓN 12 · Entrenamientos detectados, equipo del cliente y pesos en kilos o libras
--  Se puede ejecutar de nuevo sin perder datos.
-- =====================================================================
-- activity: qué abrió el cliente. {opened, last, off, days: {"2026-12-28": {a, z, s: [ejercicios vistos], v: [videos abiertos]}}}
-- completed_auto: la app lo dio por hecho por esa actividad; nadie tocó "Terminé".
alter table public.workouts add column if not exists activity jsonb not null default '{}'::jsonb;
alter table public.workouts add column if not exists completed_auto boolean not null default false;

-- Kilos o libras: en qué anota sus pesos cada cliente (null = todavía no eligió).
alter table public.profiles add column if not exists unit text check (unit in ('kg', 'lb'));

create or replace function public.set_unit(p_unit text)
returns void
language plpgsql security definer
set search_path = public
as $$
begin
  update public.profiles set unit = p_unit where id = auth.uid();
  if not found then raise exception 'No autorizado'; end if;
end;
$$;
revoke all on function public.set_unit(text) from public, anon;
grant execute on function public.set_unit(text) to authenticated;

create or replace function public.guest_set_unit(p_token text, p_unit text)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  l public.guest_links;
begin
  l := public.guest_link_active(p_token);
  if l.id is null then raise exception 'Este enlace ya no está activo.'; end if;
  update public.profiles set unit = p_unit where id = l.client_id;
end;
$$;
revoke all on function public.guest_set_unit(text, text) from public;
grant execute on function public.guest_set_unit(text, text) to anon, authenticated;

-- Solo la usan track_workout y guest_track, que ya comprobaron de quién es el entrenamiento.
-- Se da por hecho si vio al menos la mitad de los ejercicios en un mismo día y además:
--   a) lo usó durante 10 minutos o más (de la primera a la última actividad), o
--   b) abrió los videos (la mitad de los ejercicios, mínimo 2, o todos si hay menos) el día que tocaba o después.
-- También se da por hecho si anotó pesos o resultados en al menos la mitad de los ejercicios.
create or replace function public.record_activity(p_id uuid, p_seen jsonb, p_videos jsonb, p_day date)
returns public.workouts
language plpgsql security definer
set search_path = public
as $$
declare
  w public.workouts;
  utc date := (now() at time zone 'UTC')::date;
  day date := greatest(utc - 1, least(utc + 1, coalesce(p_day, utc)));
  cur jsonb; seen jsonb; vids jsonb;
  n int; total int; need int; logged int; mins numeric; ok boolean;
begin
  select * into w from public.workouts where id = p_id for update;
  if w.kind = 'rest' then return w; end if;
  if jsonb_typeof(p_seen) is distinct from 'array' then p_seen := '[]'; end if;
  if jsonb_typeof(p_videos) is distinct from 'array' then p_videos := '[]'; end if;
  cur := coalesce(w.activity #> array['days', day::text], '{}'::jsonb);

  -- Solo cuentan ejercicios y videos que existen en este entrenamiento.
  select coalesce(jsonb_agg(distinct x), '[]') into seen
    from jsonb_array_elements_text(coalesce(cur->'s', '[]') || p_seen) x
   where x in (select i->>'id' from jsonb_array_elements(w.items) i);
  select coalesce(jsonb_agg(distinct x), '[]') into vids
    from jsonb_array_elements_text(coalesce(cur->'v', '[]') || p_videos) x
   where x in (
     select i->>'id' || ':0' from jsonb_array_elements(w.items) i where coalesce(i->>'video_url', '') <> ''
     union all
     select i->>'id' || ':' || k from jsonb_array_elements(w.items) i,
       generate_series(1, case when jsonb_typeof(i->'videos') = 'array' then jsonb_array_length(i->'videos') else 0 end) k);
  select count(*), coalesce(sum((coalesce(i->>'video_url', '') <> '')::int
           + case when jsonb_typeof(i->'videos') = 'array' then jsonb_array_length(i->'videos') else 0 end), 0)
    into n, total from jsonb_array_elements(w.items) i;

  cur := jsonb_build_object('a', coalesce(cur->>'a', now()::text), 'z', now()::text, 's', seen, 'v', vids);
  need := ceil(n / 2.0);
  mins := extract(epoch from now() - (cur->>'a')::timestamptz) / 60;
  select count(*) into logged from jsonb_each(coalesce(w.results, '{}'::jsonb)) x
   where jsonb_typeof(x.value) = 'object' and (trim(coalesce(x.value->>'text', '')) <> ''
      or jsonb_path_exists(x.value, '$.sets[*].w ? (@ != "")'));
  ok := (n > 0 and logged >= need) or jsonb_array_length(seen) >= need and (mins >= 10
        or (total > 0 and day >= w.date and jsonb_array_length(vids) >= least(total, greatest(2, need))));

  update public.workouts
     set activity = activity
           || jsonb_build_object('opened', coalesce(activity->>'opened', now()::text), 'last', now()::text)
           || jsonb_build_object('days', coalesce(activity->'days', '{}'::jsonb) || jsonb_build_object(day::text, cur)),
         completed_auto = completed_auto or (ok and completed_at is null and missed_at is null and not (activity ? 'off')),
         completed_at   = case when ok and missed_at is null and not (activity ? 'off') then coalesce(completed_at, now()) else completed_at end
   where id = p_id
  returning * into w;
  return w;
end;
$$;
revoke all on function public.record_activity(uuid, jsonb, jsonb, date) from public, anon, authenticated;

-- El entrenador no cuenta: si él abre el entrenamiento, no se registra nada.
create or replace function public.track_workout(p_workout_id uuid, p_seen jsonb, p_videos jsonb, p_day date)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  w public.workouts;
begin
  if not exists (select 1 from public.workouts where id = p_workout_id and client_id = auth.uid() and not draft) then
    raise exception 'No autorizado';
  end if;
  w := public.record_activity(p_workout_id, p_seen, p_videos, p_day);
  return jsonb_build_object('activity', w.activity, 'completed_at', w.completed_at, 'completed_auto', w.completed_auto);
end;
$$;
revoke all on function public.track_workout(uuid, jsonb, jsonb, date) from public, anon;
grant execute on function public.track_workout(uuid, jsonb, jsonb, date) to authenticated;

create or replace function public.guest_track(p_token text, p_workout_id uuid, p_seen jsonb, p_videos jsonb, p_day date)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  l public.guest_links;
  w public.workouts;
begin
  l := public.guest_link_active(p_token);
  if l.id is null then raise exception 'Este enlace ya no está activo.'; end if;
  if not exists (select 1 from public.workouts where id = p_workout_id and client_id = l.client_id and not draft
                   and date between l.start_date and l.end_date) then
    raise exception 'No autorizado';
  end if;
  w := public.record_activity(p_workout_id, p_seen, p_videos, p_day);
  return jsonb_build_object('activity', w.activity, 'completed_at', w.completed_at, 'completed_auto', w.completed_auto);
end;
$$;
revoke all on function public.guest_track(text, uuid, jsonb, jsonb, date) from public;
grant execute on function public.guest_track(text, uuid, jsonb, jsonb, date) to anon, authenticated;

-- Marcar a mano manda sobre lo detectado. Quitar un "hecho" detectado hace que no se vuelva a detectar.
create or replace function public.log_workout(
  p_workout_id uuid,
  p_results    jsonb,
  p_comment    text,
  p_completed  boolean
)
returns public.workouts
language plpgsql security definer
set search_path = public
as $$
declare
  w public.workouts;
begin
  update public.workouts
     set results        = coalesce(p_results, '{}'::jsonb),
         client_comment = p_comment,
         completed_at   = case when p_completed then coalesce(completed_at, now()) when completed_auto then completed_at else null end,
         completed_auto = completed_auto and not coalesce(p_completed, false),
         missed_at      = case when p_completed then null else missed_at end,
         missed_reason  = case when p_completed then null else missed_reason end,
         updated_at     = now()
   where id = p_workout_id
     and ((client_id = auth.uid() and not draft) or public.is_coach())
  returning * into w;
  if w.id is null then
    raise exception 'No autorizado';
  end if;
  return w;
end;
$$;

create or replace function public.set_workout_status(
  p_workout_id uuid,
  p_status     text,
  p_reason     text default null
)
returns public.workouts
language plpgsql security definer
set search_path = public
as $$
declare
  w public.workouts;
begin
  if p_status not in ('done', 'missed', 'clear') then
    raise exception 'Estado no válido';
  end if;
  update public.workouts
     set completed_at  = case when p_status = 'done' then coalesce(completed_at, now()) else null end,
         missed_at     = case when p_status = 'missed' then coalesce(missed_at, now()) else null end,
         missed_reason = case when p_status = 'missed' then nullif(trim(coalesce(p_reason, '')), '') else null end,
         activity      = case when p_status = 'clear' and completed_auto then activity || '{"off": true}'::jsonb else activity end,
         completed_auto = false,
         updated_at    = now()
   where id = p_workout_id
     and ((client_id = auth.uid() and not draft) or public.is_coach())
  returning * into w;
  if w.id is null then
    raise exception 'No autorizado';
  end if;
  return w;
end;
$$;

create or replace function public.guest_log(
  p_token text, p_workout_id uuid, p_results jsonb, p_comment text, p_completed boolean
)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  l public.guest_links;
  w public.workouts;
begin
  l := public.guest_link_active(p_token);
  if l.id is null then raise exception 'Este enlace ya no está activo.'; end if;
  if pg_column_size(p_results) > 60000 or length(coalesce(p_comment, '')) > 4000 then
    raise exception 'El texto es demasiado largo.';
  end if;
  update public.workouts
     set results        = coalesce(p_results, '{}'::jsonb),
         client_comment = nullif(trim(coalesce(p_comment, '')), ''),
         completed_at   = case when p_completed then coalesce(completed_at, now()) when completed_auto then completed_at else null end,
         completed_auto = completed_auto and not coalesce(p_completed, false),
         missed_at      = case when p_completed then null else missed_at end,
         missed_reason  = case when p_completed then null else missed_reason end,
         updated_at     = now()
   where id = p_workout_id and client_id = l.client_id and kind = 'workout' and not draft
     and date between l.start_date and l.end_date
  returning * into w;
  if w.id is null then raise exception 'No autorizado'; end if;
  return jsonb_build_object('id', w.id, 'results', w.results, 'client_comment', w.client_comment,
    'completed_at', w.completed_at, 'completed_auto', w.completed_auto, 'missed_at', w.missed_at, 'missed_reason', w.missed_reason);
end;
$$;

create or replace function public.guest_set_status(p_token text, p_workout_id uuid, p_status text, p_reason text default null)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  l public.guest_links;
  w public.workouts;
begin
  l := public.guest_link_active(p_token);
  if l.id is null then raise exception 'Este enlace ya no está activo.'; end if;
  if p_status not in ('done', 'missed', 'clear') then raise exception 'Estado no válido'; end if;
  update public.workouts
     set completed_at  = case when p_status = 'done' then coalesce(completed_at, now()) else null end,
         missed_at     = case when p_status = 'missed' then coalesce(missed_at, now()) else null end,
         missed_reason = case when p_status = 'missed' then left(nullif(trim(coalesce(p_reason, '')), ''), 200) else null end,
         activity      = case when p_status = 'clear' and completed_auto then activity || '{"off": true}'::jsonb else activity end,
         completed_auto = false,
         updated_at    = now()
   where id = p_workout_id and client_id = l.client_id and kind = 'workout' and not draft
     and date between l.start_date and l.end_date
  returning * into w;
  if w.id is null then raise exception 'No autorizado'; end if;
  return jsonb_build_object('id', w.id, 'results', w.results, 'client_comment', w.client_comment,
    'completed_at', w.completed_at, 'completed_auto', w.completed_auto, 'missed_at', w.missed_at, 'missed_reason', w.missed_reason);
end;
$$;

create or replace function public.guest_view(p_token text)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  l public.guest_links;
  nm text;
begin
  l := public.guest_link_active(p_token);
  if l.id is null then
    return jsonb_build_object('ok', false);
  end if;
  update public.guest_links set opened_count = opened_count + 1, last_opened_at = now() where id = l.id;
  select split_part(trim(coalesce(full_name, '')), ' ', 1) into nm from public.profiles where id = l.client_id;
  return jsonb_build_object(
    'ok', true,
    'name', nm,
    'unit', (select unit from public.profiles where id = l.client_id),
    'start_date', l.start_date,
    'end_date', l.end_date,
    'workouts', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', w.id, 'date', w.date, 'position', w.position, 'kind', w.kind, 'title', w.title,
               'notes', w.notes, 'warmup', w.warmup, 'cooldown', w.cooldown, 'items', w.items,
               'results', w.results, 'client_comment', w.client_comment, 'completed_at', w.completed_at, 'completed_auto', w.completed_auto, 'activity', w.activity,
               'missed_at', w.missed_at, 'missed_reason', w.missed_reason)
             order by w.date, w.position)
        from public.workouts w
       where w.client_id = l.client_id and not w.draft and w.date between l.start_date and l.end_date), '[]'::jsonb)
  );
end;
$$;

-- Equipo de cada cliente: body lo escribe el cliente o el entrenador; detected es la lista reconocida en las fotos.
create table if not exists public.client_equipment (
  client_id   uuid primary key references public.profiles(id) on delete cascade,
  body        text not null default '' check (length(body) <= 6000),
  detected    text not null default '' check (length(detected) <= 6000),
  updated_at  timestamptz not null default now(),
  detected_at timestamptz
);
alter table public.client_equipment enable row level security;
revoke all on public.client_equipment from anon, authenticated;
grant select on public.client_equipment to authenticated;
drop policy if exists equipment_select on public.client_equipment;
create policy equipment_select on public.client_equipment for select to authenticated
  using (client_id = (select auth.uid()) or (select public.is_coach()));

-- p_detected solo lo puede cambiar el entrenador; null = dejarlo como está.
create or replace function public.save_equipment(p_client uuid, p_body text, p_detected text default null)
returns public.client_equipment
language plpgsql security definer
set search_path = public
as $$
declare
  e public.client_equipment;
  coach boolean := public.is_coach();
begin
  if auth.uid() is null or (p_client <> auth.uid() and not coach) then raise exception 'No autorizado'; end if;
  if not coach then p_detected := null; end if;
  insert into public.client_equipment (client_id, body, detected, detected_at)
  values (p_client, trim(coalesce(p_body, '')), trim(coalesce(p_detected, '')), case when p_detected is not null then now() end)
  on conflict (client_id) do update
     set body        = excluded.body,
         detected    = case when p_detected is null then client_equipment.detected else excluded.detected end,
         detected_at = case when p_detected is null or excluded.detected = client_equipment.detected then client_equipment.detected_at else now() end,
         updated_at  = now()
  returning * into e;
  return e;
end;
$$;
revoke all on function public.save_equipment(uuid, text, text) from public, anon;
grant execute on function public.save_equipment(uuid, text, text) to authenticated;

create or replace function public.give_client_access(p_offline uuid, p_account uuid)
returns public.profiles
language plpgsql security definer
set search_path = public
as $$
declare
  off public.profiles;
  acc public.profiles;
  fk  record;
  left_over boolean;
begin
  if not public.is_coach() then
    raise exception 'Solo el entrenador puede dar acceso.';
  end if;
  if p_offline = p_account then
    raise exception 'La cuenta nueva y el cliente importado son el mismo.';
  end if;

  select * into off from public.profiles where id = p_offline for update;
  if off.id is null or off.role <> 'client' or off.has_access then
    raise exception 'Este cliente no existe o ya tiene acceso a la app.';
  end if;

  select * into acc from public.profiles where id = p_account for update;
  if acc.id is null or acc.role <> 'client' or not acc.has_access
     or not exists (select 1 from auth.users u where u.id = p_account) then
    raise exception 'No encontré la cuenta nueva del cliente.';
  end if;
  -- Solo se une a una cuenta vacía, para no mezclar a dos clientes.
  if exists (select 1 from public.workouts            where client_id = p_account)
     or exists (select 1 from public.client_photos    where client_id = p_account)
     or exists (select 1 from public.client_notes     where client_id = p_account)
     or exists (select 1 from public.program_assignments where client_id = p_account) then
    raise exception 'Ese correo ya pertenece a un cliente con datos en la app. Usa otro correo.';
  end if;

  delete from public.client_equipment where client_id = p_account and body = '' and detected = '';
  update public.workouts            set client_id   = p_account where client_id   = p_offline;
  update public.client_photos       set client_id   = p_account where client_id   = p_offline;
  update public.client_photos       set uploaded_by = p_account where uploaded_by = p_offline;
  update public.comments            set author_id   = p_account where author_id   = p_offline;
  update public.client_notes        set client_id   = p_account where client_id   = p_offline;
  update public.program_assignments set client_id   = p_account where client_id   = p_offline;
  update public.guest_links         set client_id   = p_account where client_id   = p_offline;
  update public.client_equipment    set client_id   = p_account where client_id   = p_offline;

  -- Red de seguridad: si alguna tabla (también una que se agregue en el
  -- futuro) todavía apunta al perfil viejo, se cancela todo en vez de borrar.
  for fk in
    select c.conrelid::regclass as tbl, a.attname as col
      from pg_constraint c
      join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
     where c.contype = 'f' and c.confrelid = 'public.profiles'::regclass
  loop
    execute format('select exists (select 1 from %s where %I = $1)', fk.tbl, fk.col)
      into left_over using p_offline;
    if left_over then
      raise exception 'Quedan datos del cliente en % (%). No se cambió nada.', fk.tbl, fk.col;
    end if;
  end loop;

  update public.profiles
     set full_name = coalesce(nullif(trim(off.full_name), ''), acc.full_name),
         notes     = coalesce(off.notes, acc.notes),
         unit      = coalesce(off.unit, acc.unit),
         source    = off.source,
         active    = true
   where id = p_account
  returning * into acc;

  delete from public.profiles where id = p_offline;
  return acc;
end;
$$;
