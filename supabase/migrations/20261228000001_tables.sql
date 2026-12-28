-- Qafla 1 of 3: tables, constraints, row level security and grants.
-- Run first. Safe to read top to bottom: every table is private unless a policy below says otherwise.

create extension if not exists pgcrypto with schema extensions;

-- ---------- tables ----------

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  name text not null default '' check (char_length(name) <= 100),
  phone text not null default '' check (char_length(phone) <= 20),
  city text not null default '' check (char_length(city) <= 80),
  emergency_name text not null default '' check (char_length(emergency_name) <= 100),
  emergency_phone text not null default '' check (char_length(emergency_phone) <= 20),
  created_at timestamptz not null default now()
);

create table public.events (
  id uuid primary key default gen_random_uuid(),
  -- Always set by the events_guard trigger to auth.uid(), never taken from the app.
  organizer_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 3 and 120),
  category text not null check (category in ('trip', 'camp', 'workshop', 'hangout')),
  description text not null check (char_length(btrim(description)) between 10 and 4000),
  starts_at timestamptz not null,
  place text not null check (char_length(btrim(place)) between 1 and 200),
  fee integer not null check (fee between 0 and 1000000),
  capacity integer not null check (capacity between 1 and 1000),
  schedule text not null default '' check (char_length(schedule) <= 4000),
  included text not null default '' check (char_length(included) <= 4000),
  -- Set only for the sample events, so adding them twice does nothing.
  seed_key text check (char_length(seed_key) <= 40),
  created_at timestamptz not null default now(),
  unique (organizer_id, seed_key)
);
create index events_starts_at_idx on public.events (starts_at);
create index events_organizer_idx on public.events (organizer_id);

create table public.bookings (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  code text not null,
  stage text not null default 'applied'
    check (stage in ('applied', 'verified', 'paid', 'confirmed', 'declined', 'cancelled')),
  -- When each stage was reached, in ms since 1970, e.g. {"applied": 1767000000000}.
  reached_at jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (event_id, code)
);
-- One active booking per person per event. Declined and cancelled ones do not count.
create unique index bookings_one_active_idx on public.bookings (event_id, user_id)
  where stage in ('applied', 'verified', 'paid', 'confirmed');
create index bookings_user_idx on public.bookings (user_id);

-- Pass tokens live apart from bookings so no select, view or realtime message on bookings can ever include them.
-- Nobody gets a grant on this table. Only the my_bookings() and roster() functions read it.
create table public.pass_tokens (
  booking_id uuid primary key references public.bookings (id) on delete cascade,
  token text not null unique default encode(extensions.gen_random_bytes(32), 'hex')
);

create table public.event_captains (
  event_id uuid not null references public.events (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  primary key (event_id, user_id)
);
create index event_captains_user_idx on public.event_captains (user_id);

-- The primary key makes a check-in unique per booking, so syncing the same scan twice is harmless.
create table public.checkins (
  booking_id uuid primary key references public.bookings (id) on delete cascade,
  event_id uuid not null references public.events (id) on delete cascade,
  checked_at timestamptz not null,
  checked_by uuid not null references public.profiles (id) on delete cascade
);
create index checkins_event_idx on public.checkins (event_id);

create table public.checkpoints (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events (id) on delete cascade,
  label text not null check (char_length(btrim(label)) between 1 and 80),
  safe boolean not null default false,
  created_at timestamptz not null default now(),
  created_by uuid not null references public.profiles (id) on delete cascade
);
create index checkpoints_event_idx on public.checkpoints (event_id, created_at desc);

create table public.family_links (
  booking_id uuid primary key references public.bookings (id) on delete cascade,
  token text not null unique default encode(extensions.gen_random_bytes(32), 'hex'),
  active boolean not null default true
);

-- ---------- row level security: on everywhere, then grant only what the app needs ----------

alter table public.profiles enable row level security;
alter table public.events enable row level security;
alter table public.bookings enable row level security;
alter table public.pass_tokens enable row level security;
alter table public.event_captains enable row level security;
alter table public.checkins enable row level security;
alter table public.checkpoints enable row level security;
alter table public.family_links enable row level security;

revoke all on public.profiles, public.events, public.bookings, public.pass_tokens, public.event_captains,
  public.checkins, public.checkpoints, public.family_links from public, anon, authenticated;

-- Profiles: you read and edit only your own. Organizers see applicants through event_bookings().
grant select on public.profiles to authenticated;
grant update (name, phone, city, emergency_name, emergency_phone) on public.profiles to authenticated;
create policy "read own profile" on public.profiles for select to authenticated
  using (id = (select auth.uid()));
create policy "edit own profile" on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- Events: public details. You create and edit only your own. No deletes.
grant select on public.events to authenticated;
grant insert (title, category, description, starts_at, place, fee, capacity, schedule, included, seed_key)
  on public.events to authenticated;
grant update (title, category, description, starts_at, place, fee, capacity, schedule, included)
  on public.events to authenticated;
create policy "read events" on public.events for select to authenticated using (true);
create policy "create own events" on public.events for insert to authenticated
  with check (organizer_id = (select auth.uid()));
create policy "edit own events" on public.events for update to authenticated
  using (organizer_id = (select auth.uid())) with check (organizer_id = (select auth.uid()));

-- Bookings: read-only for clients (members their own, organizers their event's). Changes go through functions.
grant select on public.bookings to authenticated;
create policy "read own or organized bookings" on public.bookings for select to authenticated
  using (
    user_id = (select auth.uid())
    or exists (select 1 from public.events e where e.id = event_id and e.organizer_id = (select auth.uid()))
  );

-- Captains: you see the captain rows for yourself, and organizers see their event's.
grant select on public.event_captains to authenticated;
create policy "read own or organized captains" on public.event_captains for select to authenticated
  using (
    user_id = (select auth.uid())
    or exists (select 1 from public.events e where e.id = event_id and e.organizer_id = (select auth.uid()))
  );

-- Family links: the member reads their own. Changes go through set_family_link().
grant select on public.family_links to authenticated;
create policy "read own family link" on public.family_links for select to authenticated
  using (exists (select 1 from public.bookings b where b.id = booking_id and b.user_id = (select auth.uid())));

-- pass_tokens, checkins and checkpoints: no grants and no policies. Functions only.
