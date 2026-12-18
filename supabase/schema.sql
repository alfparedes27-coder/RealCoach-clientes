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
--  VERSIÓN 10 — conector de Claude: solo crea borradores e invitados
-- =====================================================================
-- Un conector propio (supabase/functions/realcoach-claude) deja que Claude
-- arme rutinas que tú le dictas, sin pedirte permiso cada vez. Lo que puede
-- hacer está limitado AQUÍ, en la base, no en lo que Claude decida:
--   * Solo AGREGA. No borra, no edita y no publica nada.
--   * Todo entrenamiento que crea queda en BORRADOR. Tú publicas con
--     "Publicar semana".
--   * Fechas desde ayer hasta 8 semanas adelante (hora de Ecuador).
--   * Hasta 20 entrenamientos por pedido, 30 ejercicios por entrenamiento,
--     150 entrenamientos y 10 invitados cada 24 horas.
--   * Invitados: enlace de hasta 31 días.
--   * El video sale siempre de tu biblioteca, nunca de lo que escriba Claude.
--   * Cada pedido queda en el historial claude_log, y cada entrenamiento
--     lleva source_ref 'claude:...' para saber que lo armó Claude.
-- El conector entra con el rol realcoach_claude, que solo puede ejecutar
-- estas funciones: no puede leer ni escribir ninguna tabla directamente.

-- Historial (sin clave foránea a profiles, para no frenar give_client_access).
create table if not exists public.claude_log (
  id         bigint generated always as identity primary key,
  at         timestamptz not null default now(),
  tool       text not null,
  client_id  uuid,
  detail     jsonb not null default '{}'::jsonb
);
create index if not exists claude_log_at on public.claude_log (at);
alter table public.claude_log enable row level security;
drop policy if exists claude_log_read on public.claude_log;
create policy claude_log_read on public.claude_log for select to authenticated
  using (public.is_coach());
revoke all on public.claude_log from anon, authenticated, service_role;
grant select on public.claude_log to authenticated;

-- Rol del conector: no entra solo (nologin); la función del conector se
-- conecta como postgres y se cambia a este rol en cada pedido.
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'realcoach_claude') then
    create role realcoach_claude nologin;
  end if;
end $$;
grant realcoach_claude to postgres with inherit false, set true;
grant usage on schema public to realcoach_claude;

-- Fecha de hoy en Ecuador.
create or replace function public.claude_today()
returns date
language sql stable
set search_path = public
as $$ select (now() at time zone 'America/Guayaquil')::date $$;

-- Cliente válido para el conector: cliente (no entrenador), activo o invitado.
create or replace function public.claude_client_ok(p_client uuid)
returns public.profiles
language plpgsql stable security definer
set search_path = public
as $$
declare
  p public.profiles;
begin
  select * into p from public.profiles where id = p_client and role = 'client';
  if p.id is null then
    raise exception 'Ese cliente no existe.';
  end if;
  if not p.active and coalesce(p.source, '') <> 'guest' then
    raise exception 'Ese cliente está archivado. Actívalo en Real Coach si quieres programarle.';
  end if;
  return p;
end;
$$;

-- 1) Lista de clientes (solo nombre y estado).
create or replace function public.claude_clients()
returns jsonb
language sql stable security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', p.id,
           'nombre', p.full_name,
           'activo', p.active,
           'invitado', coalesce(p.source, '') = 'guest',
           'tiene_cuenta', p.has_access,
           'enlace_hasta', (select max(g.end_date) from public.guest_links g
                             where g.client_id = p.id and g.revoked_at is null
                               and g.end_date >= public.claude_today()))
         order by p.active desc, p.full_name), '[]'::jsonb)
    from public.profiles p
   where p.role = 'client';
$$;

-- 2) Buscar ejercicios en la biblioteca: exacto primero, si no, parecidos.
create or replace function public.claude_find_exercises(p_names text[])
returns jsonb
language plpgsql stable security definer
set search_path = public
as $$
declare
  n text;
  out jsonb := '[]'::jsonb;
  exact jsonb;
  sim jsonb;
begin
  if p_names is null or cardinality(p_names) = 0 then
    return out;
  end if;
  if cardinality(p_names) > 40 then
    raise exception 'Máximo 40 nombres por búsqueda.';
  end if;
  foreach n in array p_names loop
    n := left(trim(coalesce(n, '')), 200);
    continue when n = '';
    select jsonb_build_object('nombre', e.name, 'video', coalesce(e.video_url, '') <> '')
      into exact
      from public.exercises e where lower(trim(e.name)) = lower(n) limit 1;
    select coalesce(jsonb_agg(jsonb_build_object('nombre', s.name, 'video', s.v)), '[]'::jsonb)
      into sim
      from (select e.name, coalesce(e.video_url, '') <> '' as v
              from public.exercises e
             where exact is null
               and (e.name ilike '%' || replace(replace(n, '%', ''), '_', '') || '%'
                    or (select bool_and(e.name ilike '%' || w || '%')
                          from unnest(string_to_array(lower(n), ' ')) w where length(w) >= 3))
             order by length(e.name) limit 5) s;
    out := out || jsonb_build_array(jsonb_build_object('buscado', n, 'exacto', exact, 'parecidos', sim));
  end loop;
  return out;
end;
$$;

-- 3) Ver lo que un cliente ya tiene en unas fechas (máximo 31 días).
create or replace function public.claude_week(p_client uuid, p_from date, p_to date)
returns jsonb
language plpgsql stable security definer
set search_path = public
as $$
declare
  p public.profiles;
begin
  select * into p from public.profiles where id = p_client and role = 'client';
  if p.id is null then raise exception 'Ese cliente no existe.'; end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 30 then
    raise exception 'Rango de fechas inválido (máximo 31 días).';
  end if;
  return jsonb_build_object(
    'cliente', p.full_name,
    'entrenamientos', coalesce((
      select jsonb_agg(jsonb_build_object(
               'fecha', w.date, 'posicion', w.position, 'tipo', w.kind,
               'titulo', w.title, 'borrador', w.draft,
               'hecho', w.completed_at is not null, 'fallado', w.missed_at is not null,
               'por_claude', coalesce(w.source_ref, '') like 'claude:%',
               'ejercicios', (select coalesce(jsonb_agg(jsonb_build_object(
                                  'nombre', it->>'name', 'prescripcion', it->>'rx',
                                  'superserie_con_siguiente', coalesce((it->>'linked')::boolean, false))), '[]'::jsonb)
                                from jsonb_array_elements(w.items) it))
             order by w.date, w.position)
        from public.workouts w
       where w.client_id = p.id and w.date between p_from and p_to), '[]'::jsonb));
end;
$$;

-- 4) Crear entrenamientos en BORRADOR. Solo agrega; nunca cambia lo que hay.
create or replace function public.claude_create_drafts(p_client uuid, p_workouts jsonb)
returns jsonb
language plpgsql volatile security definer
set search_path = public
as $$
declare
  p public.profiles;
  today date := public.claude_today();
  w jsonb;
  it jsonb;
  d date;
  k text;
  items jsonb;
  item jsonb;
  nm text;
  ik text;
  vid text;
  pos int;
  i int;
  n_items int;
  new_id uuid;
  created jsonb := '[]'::jsonb;
  missing text[] := '{}';
  recent int;
begin
  p := public.claude_client_ok(p_client);
  if p_workouts is null or jsonb_typeof(p_workouts) <> 'array'
     or jsonb_array_length(p_workouts) = 0 then
    raise exception 'Manda al menos un entrenamiento.';
  end if;
  if jsonb_array_length(p_workouts) > 20 then
    raise exception 'Máximo 20 entrenamientos por pedido.';
  end if;
  select count(*) into recent from public.workouts
   where source_ref like 'claude:%' and created_at > now() - interval '24 hours';
  if recent + jsonb_array_length(p_workouts) > 150 then
    raise exception 'Límite de 150 entrenamientos creados por Claude en 24 horas.';
  end if;

  for w in select value from jsonb_array_elements(p_workouts) loop
    if jsonb_typeof(w) <> 'object' then raise exception 'Formato de entrenamiento inválido.'; end if;
    begin
      d := (w->>'date')::date;
    exception when others then
      raise exception 'Fecha inválida: %', w->>'date';
    end;
    if d is null or d < today - 1 or d > today + 56 then
      raise exception 'La fecha % está fuera del rango permitido (desde ayer hasta 8 semanas adelante).', d;
    end if;
    k := coalesce(nullif(w->>'kind', ''), 'workout');
    if k not in ('workout', 'rest') then raise exception 'Tipo inválido: %', k; end if;
    if length(coalesce(w->>'title', '')) > 200
       or length(coalesce(w->>'notes', '')) > 4000
       or length(coalesce(w->>'warmup', '')) > 4000
       or length(coalesce(w->>'cooldown', '')) > 4000 then
      raise exception 'Texto demasiado largo en el entrenamiento del %.', d;
    end if;

    items := '[]'::jsonb;
    if k = 'workout' then
      if jsonb_typeof(coalesce(w->'items', '[]'::jsonb)) <> 'array' then
        raise exception 'Los ejercicios del % no tienen el formato correcto.', d;
      end if;
      n_items := jsonb_array_length(coalesce(w->'items', '[]'::jsonb));
      if n_items = 0 then raise exception 'El entrenamiento del % no tiene ejercicios.', d; end if;
      if n_items > 30 then raise exception 'Máximo 30 ejercicios por entrenamiento (% el %).', n_items, d; end if;
      i := 0;
      for it in select value from jsonb_array_elements(w->'items') loop
        i := i + 1;
        nm := left(trim(coalesce(it->>'name', '')), 200);
        if nm = '' then raise exception 'Falta el nombre de un ejercicio el %.', d; end if;
        ik := coalesce(nullif(it->>'kind', ''), 'exercise');
        if ik not in ('exercise', 'circuit') then raise exception 'Tipo de ejercicio inválido: %', ik; end if;
        if length(coalesce(it->>'rx', '')) > 2000 then raise exception 'Prescripción demasiado larga en %.', nm; end if;
        vid := '';
        if ik = 'exercise' then
          select coalesce(e.video_url, '') into vid from public.exercises e
           where lower(trim(e.name)) = lower(nm) limit 1;
          if not found then
            vid := '';
            if not nm = any(missing) then missing := missing || nm; end if;
          end if;
        end if;
        item := jsonb_build_object(
          'id', gen_random_uuid()::text,
          'kind', ik,
          'name', nm,
          'video_url', coalesce(vid, ''),
          'rx', coalesce(it->>'rx', ''),
          -- linked = superserie con el siguiente; el último nunca va enlazado.
          'linked', (i < n_items and coalesce((it->>'linked')::boolean, false)));
        items := items || jsonb_build_array(item);
      end loop;
    elsif jsonb_array_length(coalesce(w->'items', '[]'::jsonb)) > 0 then
      raise exception 'Un día de descanso no lleva ejercicios (%).', d;
    end if;

    select coalesce(max(position) + 1, 0) into pos
      from public.workouts where client_id = p.id and date = d;

    insert into public.workouts (client_id, date, position, kind, title, notes, warmup, cooldown,
                                 items, draft, source_ref)
    values (p.id, d, pos, k, nullif(trim(coalesce(w->>'title', '')), ''),
            nullif(w->>'notes', ''), nullif(w->>'warmup', ''), nullif(w->>'cooldown', ''),
            items, true, 'claude:' || gen_random_uuid()::text)
    returning id into new_id;

    created := created || jsonb_build_array(jsonb_build_object(
      'id', new_id, 'fecha', d, 'posicion', pos, 'tipo', k,
      'titulo', w->>'title', 'ejercicios', jsonb_array_length(items)));
  end loop;

  insert into public.claude_log (tool, client_id, detail)
  values ('crear_borradores', p.id, jsonb_build_object(
    'creados', created, 'no_en_biblioteca', to_jsonb(missing)));

  return jsonb_build_object(
    'ok', true, 'cliente', p.full_name, 'creados', created,
    'no_en_biblioteca', to_jsonb(missing),
    'aviso', 'Quedaron en borrador. El cliente no los ve hasta que publiques la semana en Real Coach.');
end;
$$;

-- 5) Crear un invitado (o un enlace para un cliente que ya existe).
create or replace function public.claude_create_guest(
  p_name text, p_email text, p_start date, p_end date, p_client uuid default null)
returns jsonb
language plpgsql volatile security definer
set search_path = public
as $$
declare
  today date := public.claude_today();
  p public.profiles;
  l public.guest_links;
  recent int;
  nm text := left(trim(coalesce(p_name, '')), 120);
  em text := nullif(lower(trim(coalesce(p_email, ''))), '');
begin
  if p_start is null or p_end is null or p_end < p_start then
    raise exception 'Fechas inválidas.';
  end if;
  if p_end - p_start > 30 then
    raise exception 'Un invitado puede durar como máximo 31 días.';
  end if;
  if p_start < today - 1 or p_start > today + 56 then
    raise exception 'La fecha de inicio debe estar entre ayer y 8 semanas adelante.';
  end if;
  select count(*) into recent from public.claude_log
   where tool = 'crear_invitado' and at > now() - interval '24 hours';
  if recent >= 10 then
    raise exception 'Límite de 10 invitados creados por Claude en 24 horas.';
  end if;

  if p_client is not null then
    p := public.claude_client_ok(p_client);
  else
    if nm = '' then raise exception 'Falta el nombre del invitado.'; end if;
    if em is not null and em !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
      raise exception 'El correo no parece válido.';
    end if;
    insert into public.profiles (full_name, email, role, has_access, active, source)
    values (nm, em, 'client', false, true, 'guest')
    returning * into p;
  end if;

  insert into public.guest_links (client_id, start_date, end_date)
  values (p.id, p_start, p_end)
  returning * into l;

  insert into public.claude_log (tool, client_id, detail)
  values ('crear_invitado', p.id, jsonb_build_object(
    'nuevo_perfil', p_client is null, 'desde', p_start, 'hasta', p_end));

  return jsonb_build_object(
    'ok', true, 'cliente_id', p.id, 'nombre', p.full_name,
    'desde', p_start, 'hasta', p_end, 'token', l.token,
    'aviso', 'El invitado solo ve entrenamientos publicados. Prográmalo en borrador y publica la semana en Real Coach.');
end;
$$;

-- Nadie más que el conector puede llamar estas funciones.
revoke all on function public.claude_today() from public, anon, authenticated, service_role;
revoke all on function public.claude_client_ok(uuid) from public, anon, authenticated, service_role;
revoke all on function public.claude_clients() from public, anon, authenticated, service_role;
revoke all on function public.claude_find_exercises(text[]) from public, anon, authenticated, service_role;
revoke all on function public.claude_week(uuid, date, date) from public, anon, authenticated, service_role;
revoke all on function public.claude_create_drafts(uuid, jsonb) from public, anon, authenticated, service_role;
revoke all on function public.claude_create_guest(text, text, date, date, uuid) from public, anon, authenticated, service_role;
grant execute on function public.claude_today() to realcoach_claude;
grant execute on function public.claude_clients() to realcoach_claude;
grant execute on function public.claude_find_exercises(text[]) to realcoach_claude;
grant execute on function public.claude_week(uuid, date, date) to realcoach_claude;
grant execute on function public.claude_create_drafts(uuid, jsonb) to realcoach_claude;
grant execute on function public.claude_create_guest(text, text, date, date, uuid) to realcoach_claude;
