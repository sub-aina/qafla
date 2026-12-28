-- Qafla 4: demo mode, so a visitor can try every part of the app alone. Run after 3.
-- Normal events keep every rule they had. Demo rows are marked is_demo, and only the functions below
-- and the seed (run in the SQL editor) can set it: the app has no insert or update grant on either column.

-- ---------- columns ----------

-- events and profiles have only column-level insert/update grants (migration 1), so these new columns
-- are readable but never writable by the app.
alter table public.events add column is_demo boolean not null default false;
alter table public.profiles add column is_demo boolean not null default false;

-- ---------- events: add is_demo, and keep each visitor's demo event to themselves ----------

drop function public.event_list();
create function public.event_list()
returns table (
  id uuid, organizer_id uuid, title text, category text, description text, starts_at timestamptz,
  place text, fee integer, capacity integer, schedule text, included text, seats_left integer, organizer_name text,
  is_demo boolean
)
language sql stable security definer set search_path = '' as $$
  select e.id, e.organizer_id, e.title, e.category, e.description, e.starts_at, e.place, e.fee, e.capacity,
    e.schedule, e.included, greatest(0, e.capacity - public.seats_taken(e.id)),
    coalesce(nullif(btrim(p.name), ''), 'Organizer'), e.is_demo
  from public.events e
  join public.profiles p on p.id = e.organizer_id
  -- Sample events (run by a sample person) are for everyone. A visitor's own demo event is only for them.
  where not e.is_demo or p.is_demo or e.organizer_id = (select auth.uid())
$$;
revoke all on function public.event_list() from public, anon, authenticated;
grant execute on function public.event_list() to authenticated;

-- Same as before, with is_demo added to the event.
create or replace function public.my_bookings()
returns table (
  id uuid, event_id uuid, code text, stage text, reached_at jsonb, pass_token text, member_name text, event jsonb
)
language sql stable security definer set search_path = '' as $$
  select b.id, b.event_id, b.code, b.stage, b.reached_at,
    case when b.stage = 'confirmed' then coalesce(t.token, '') else '' end,
    m.name,
    jsonb_build_object(
      'id', e.id, 'organizer_id', e.organizer_id, 'title', e.title, 'category', e.category,
      'description', e.description, 'starts_at', e.starts_at, 'place', e.place, 'fee', e.fee,
      'capacity', e.capacity, 'schedule', e.schedule, 'included', e.included,
      'seats_left', greatest(0, e.capacity - public.seats_taken(e.id)),
      'organizer_name', coalesce(nullif(btrim(o.name), ''), 'Organizer'),
      'is_demo', e.is_demo
    )
  from public.bookings b
  join public.events e on e.id = b.event_id
  join public.profiles m on m.id = b.user_id
  join public.profiles o on o.id = e.organizer_id
  left join public.pass_tokens t on t.booking_id = b.id
  where b.user_id = (select auth.uid())
$$;

-- ---------- organizer board: say who is a sample member, and never send their email ----------

drop function public.event_bookings(uuid);
create function public.event_bookings(p_event uuid)
returns table (
  id uuid, event_id uuid, user_id uuid, code text, stage text, reached_at jsonb, name text, phone text,
  city text, emergency_name text, emergency_phone text, email text, is_captain boolean, is_demo boolean
)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if not exists (select 1 from public.events e where e.id = p_event and e.organizer_id = (select auth.uid())) then
    perform public.qf_fail('Only the organizer can see applicants.');
  end if;
  return query
    select b.id, b.event_id, b.user_id, b.code, b.stage, b.reached_at, p.name, p.phone, p.city,
      p.emergency_name, p.emergency_phone,
      case when p.is_demo then '' else u.email::text end,
      exists (select 1 from public.event_captains c where c.event_id = b.event_id and c.user_id = b.user_id),
      p.is_demo
    from public.bookings b
    join public.profiles p on p.id = b.user_id
    join auth.users u on u.id = b.user_id
    where b.event_id = p_event
    order by b.created_at;
end $$;
revoke all on function public.event_bookings(uuid) from public, anon, authenticated;
grant execute on function public.event_bookings(uuid) to authenticated;

-- ---------- demo_advance: the other side of a demo booking, one stage at a time ----------

-- Two cases only, both on is_demo events:
--   1. Your own booking on a sample event (run by a sample person): applied -> verified, paid -> confirmed.
--   2. A sample member's booking on a demo event you organize: verified -> paid.
-- At least 3 seconds after the last stage. Same row locks and capacity check as booking_act.
create function public.demo_advance(p_booking uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  b public.bookings;
  e public.events;
  host_is_demo boolean;
  member_is_demo boolean;
  next_stage text;
begin
  if uid is null then perform public.qf_fail('Please log in again.'); end if;
  select * into b from public.bookings where id = p_booking;
  if not found then perform public.qf_fail('Booking not found.'); end if;
  -- Lock the event row first, then the booking, exactly like booking_act.
  select * into e from public.events where id = b.event_id for update;
  select * into b from public.bookings where id = p_booking for update;
  if b.user_id <> uid and e.organizer_id <> uid then perform public.qf_fail('Booking not found.'); end if;
  if not e.is_demo then perform public.qf_fail('Only sample events move on by themselves.'); end if;

  select p.is_demo into host_is_demo from public.profiles p where p.id = e.organizer_id;
  select p.is_demo into member_is_demo from public.profiles p where p.id = b.user_id;

  if b.user_id = uid and host_is_demo and b.stage = 'applied' then
    next_stage := 'verified';
  elsif b.user_id = uid and host_is_demo and b.stage = 'paid' then
    next_stage := 'confirmed';
  elsif e.organizer_id = uid and member_is_demo and b.stage = 'verified' then
    next_stage := 'paid';
  else
    perform public.qf_fail('This booking does not move on by itself.');
  end if;

  if public.now_ms() - coalesce((b.reached_at ->> b.stage)::bigint, 0) < 3000 then
    perform public.qf_fail('Too soon. Try again in a moment.');
  end if;
  if next_stage = 'paid' and public.seats_taken(e.id) >= e.capacity then
    perform public.qf_fail('Sorry, the last seat was just taken.');
  end if;

  update public.bookings
  set stage = next_stage, reached_at = reached_at || jsonb_build_object(next_stage, public.now_ms())
  where id = b.id;
  return next_stage;
end $$;

-- ---------- create_demo_event: one practice event per visitor, with six sample members ----------

create function public.create_demo_event() returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  ev uuid;
  people uuid[];
  stages text[] := array['applied', 'applied', 'verified', 'paid', 'confirmed', 'confirmed'];
  order_of text[] := array['applied', 'verified', 'paid', 'confirmed'];
  t bigint := public.now_ms();
  reached jsonb;
  new_id uuid;
begin
  if uid is null then perform public.qf_fail('Please log in again.'); end if;
  -- One per person: two taps at once wait here, and the second finds the first one's event.
  perform 1 from public.profiles where id = uid for update;
  select id into ev from public.events where organizer_id = uid and is_demo limit 1;
  if found then return ev; end if;

  select array_agg(s.id) into people
  from (select p.id from public.profiles p where p.is_demo and p.id <> uid order by p.name limit 6) s;
  if coalesce(array_length(people, 1), 0) < 6 then perform public.qf_fail('Sample members are not set up yet.'); end if;

  -- events_guard still runs: the caller becomes the organizer, and their profile must be complete.
  insert into public.events (title, category, description, starts_at, place, fee, capacity, schedule, included, seed_key, is_demo)
  values (
    'Swat Valley Weekend', 'trip',
    'Your practice event. Three days in Swat with a night in Kalam and a day at Malam Jabba. Six sample members have already applied: verify them, confirm payments, pick a captain and run roll call.',
    (date_trunc('day', now() at time zone 'Asia/Karachi') + interval '30 days 5 hours 30 minutes') at time zone 'Asia/Karachi',
    'Swat Valley', 16500, 25,
    E'Day 1  5:30 AM  Leave from Faizabad, Islamabad\nDay 1  2:00 PM  Lunch in Mingora\nDay 2  Kalam and Ushu Forest\nDay 3  Malam Jabba, then back by 11:00 PM',
    E'Coaster transport\nHotel rooms, 3 to a room\nBreakfast and dinner\nChairlift ticket at Malam Jabba',
    'demo', true
  )
  returning id into ev;

  for i in 1..6 loop
    reached := '{}'::jsonb;
    for j in 1..array_position(order_of, stages[i]) loop
      reached := reached || jsonb_build_object(order_of[j], t - (10 - i) * 86400000::bigint + j * 3600000::bigint);
    end loop;
    insert into public.bookings (event_id, user_id, code, stage, reached_at)
    values (ev, people[i], 'SVW-' || lpad(i::text, 3, '0'), stages[i], reached)
    returning id into new_id;
    insert into public.pass_tokens (booking_id) values (new_id);
  end loop;
  return ev;
end $$;

revoke all on function public.demo_advance(uuid), public.create_demo_event() from public, anon, authenticated;
grant execute on function public.demo_advance(uuid), public.create_demo_event() to authenticated;
