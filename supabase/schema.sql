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
