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
--  VERSIÓN 4 — dar acceso a un cliente importado sin perder su historial
-- =====================================================================
-- La app crea la cuenta del cliente (como en "Agregar cliente") y luego
-- llama a esta función, que pasa todo lo del cliente importado a la cuenta
-- nueva y borra el perfil viejo, todo en un solo paso.
create or replace function public.link_client_access(p_offline uuid, p_account uuid)
returns public.profiles
language plpgsql security definer
set search_path = public
as $$
declare
  off public.profiles;
  acc public.profiles;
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
  if exists (select 1 from public.workouts where client_id = p_account)
     or exists (select 1 from public.client_photos where client_id = p_account) then
    raise exception 'Ese correo ya pertenece a un cliente con entrenamientos o fotos. Usa otro correo.';
  end if;

  update public.workouts      set client_id   = p_account where client_id   = p_offline;
  update public.client_photos set client_id   = p_account where client_id   = p_offline;
  update public.client_photos set uploaded_by = p_account where uploaded_by = p_offline;
  update public.comments      set author_id   = p_account where author_id   = p_offline;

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
revoke all on function public.link_client_access(uuid, uuid) from public, anon;
grant execute on function public.link_client_access(uuid, uuid) to authenticated;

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
