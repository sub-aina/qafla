-- Qafla 2 of 3: functions and triggers. Run after 1.
-- Every function uses auth.uid() for the caller, never an id sent by the app.
-- Security definer functions set search_path = '' and name every object with its schema.
-- Errors meant for people use SQLSTATE QF001; the app shows their message and hides everything else.

-- ---------- internal helpers (no one can call these directly) ----------

create function public.qf_fail(msg text) returns void
language plpgsql set search_path = '' as $$
begin
  raise exception using errcode = 'QF001', message = msg;
end $$;

create function public.now_ms() returns bigint
language sql stable set search_path = '' as $$
  select (extract(epoch from now()) * 1000)::bigint
$$;

create function public.profile_complete(uid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profiles p
    where p.id = uid
      and char_length(btrim(p.name)) >= 2
      and btrim(p.phone) ~ '^\+?[0-9 -]{10,16}$'
      and btrim(p.city) <> ''
      and char_length(btrim(p.emergency_name)) >= 2
      and btrim(p.emergency_phone) ~ '^\+?[0-9 -]{10,16}$'
      and regexp_replace(p.phone, '\D', '', 'g') <> regexp_replace(p.emergency_phone, '\D', '', 'g')
  )
$$;

create function public.seats_taken(p_event uuid) returns integer
language sql stable security definer set search_path = '' as $$
  select count(*)::int from public.bookings b where b.event_id = p_event and b.stage in ('paid', 'confirmed')
$$;

create function public.can_run_roll_call(p_event uuid, uid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.events e where e.id = p_event and e.organizer_id = uid)
      or exists (select 1 from public.event_captains c where c.event_id = p_event and c.user_id = uid)
$$;

revoke all on function public.qf_fail(text), public.now_ms(), public.profile_complete(uuid),
  public.seats_taken(uuid), public.can_run_roll_call(uuid, uuid) from public, anon, authenticated;

-- ---------- triggers ----------

-- Every new user gets a profile row.
create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id) values (new.id) on conflict (id) do nothing;
  return new;
end $$;
revoke all on function public.handle_new_user() from public, anon, authenticated;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();
insert into public.profiles (id) select id from auth.users on conflict (id) do nothing;

-- Events: the organizer is always the caller, the profile must be complete, dates are in the future,
-- and capacity never drops below seats already paid for.
create function public.events_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  taken integer;
begin
  if tg_op = 'INSERT' then
    new.organizer_id := auth.uid();
    if new.organizer_id is null then perform public.qf_fail('Please log in again.'); end if;
    if not public.profile_complete(new.organizer_id) then
      perform public.qf_fail('Finish your profile before creating an event.');
    end if;
    if new.starts_at <= now() then perform public.qf_fail('Pick a date in the future.'); end if;
    new.created_at := now();
  else
    new.id := old.id;
    new.organizer_id := old.organizer_id;
    new.seed_key := old.seed_key;
    new.created_at := old.created_at;
    if new.starts_at <> old.starts_at and new.starts_at <= now() then
      perform public.qf_fail('Pick a date in the future.');
    end if;
    taken := public.seats_taken(old.id);
    if new.capacity < taken then
      perform public.qf_fail(format('%s seats are already paid for. Capacity cannot go below that.', taken));
    end if;
  end if;
  new.title := btrim(new.title);
  new.description := btrim(new.description);
  new.place := btrim(new.place);
  return new;
end $$;
revoke all on function public.events_guard() from public, anon, authenticated;
create trigger events_guard before insert or update on public.events
  for each row execute function public.events_guard();

-- ---------- events ----------

-- Public event details plus seats left and the organizer's name. Nothing about members.
-- The app filters and sorts the result (upcoming, search, category).
create function public.event_list()
returns table (
  id uuid, organizer_id uuid, title text, category text, description text, starts_at timestamptz,
  place text, fee integer, capacity integer, schedule text, included text, seats_left integer, organizer_name text
)
language sql stable security definer set search_path = '' as $$
  select e.id, e.organizer_id, e.title, e.category, e.description, e.starts_at, e.place, e.fee, e.capacity,
    e.schedule, e.included, greatest(0, e.capacity - public.seats_taken(e.id)),
    coalesce(nullif(btrim(p.name), ''), 'Organizer')
  from public.events e
  join public.profiles p on p.id = e.organizer_id
$$;

-- ---------- bookings ----------

-- The caller's own bookings. The pass token is included only once the seat is confirmed.
create function public.my_bookings()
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
      'organizer_name', coalesce(nullif(btrim(o.name), ''), 'Organizer')
    )
  from public.bookings b
  join public.events e on e.id = b.event_id
  join public.profiles m on m.id = b.user_id
  join public.profiles o on o.id = e.organizer_id
  left join public.pass_tokens t on t.booking_id = b.id
  where b.user_id = (select auth.uid())
$$;

create function public.apply_to_event(p_event uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  e public.events;
  initials text;
  n integer;
  new_id uuid;
begin
  if uid is null then perform public.qf_fail('Please log in again.'); end if;
  -- Lock the event so two applications cannot get the same pass code.
  select * into e from public.events where id = p_event for update;
  if not found then perform public.qf_fail('Event not found.'); end if;
  if not public.profile_complete(uid) then perform public.qf_fail('Finish your profile before booking.'); end if;
  if e.organizer_id = uid then perform public.qf_fail('You organize this event.'); end if;
  if e.starts_at <= now() then perform public.qf_fail('This event has already started.'); end if;
  if exists (
    select 1 from public.bookings b
    where b.event_id = p_event and b.user_id = uid and b.stage in ('applied', 'verified', 'paid', 'confirmed')
  ) then
    perform public.qf_fail('You already have a booking for this event.');
  end if;

  select upper(left(regexp_replace(coalesce(string_agg(left(w, 1), ''), ''), '[^A-Za-z]', '', 'g'), 3))
    into initials from regexp_split_to_table(e.title, '\s+') as t(w);
  if initials = '' then initials := 'QAF'; end if;
  select count(*) + 1 into n from public.bookings b where b.event_id = p_event;

  insert into public.bookings (event_id, user_id, code, reached_at)
  values (p_event, uid, initials || '-' || lpad(n::text, greatest(3, length(n::text)), '0'),
          jsonb_build_object('applied', public.now_ms()))
  returning id into new_id;
  insert into public.pass_tokens (booking_id) values (new_id);
  return new_id;
exception
  when unique_violation then
    perform public.qf_fail('You already have a booking for this event.');
end $$;

-- The only way a stage changes. Checks the caller's role, the current stage, the start time and capacity.
create function public.booking_act(p_booking uuid, p_action text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  b public.bookings;
  e public.events;
  actor text;
  allowed text[];
  next_stage text;
  needs text;
begin
  if uid is null then perform public.qf_fail('Please log in again.'); end if;
  select * into b from public.bookings where id = p_booking;
  if not found then perform public.qf_fail('Booking not found.'); end if;
  -- Lock the event row first, then the booking. Every payment for this event waits here,
  -- so two people can never both see the last seat as free.
  select * into e from public.events where id = b.event_id for update;
  select * into b from public.bookings where id = p_booking for update;

  actor := case when e.organizer_id = uid then 'organizer' when b.user_id = uid then 'member' end;
  if actor is null then perform public.qf_fail('Booking not found.'); end if;

  case p_action
    when 'verify' then allowed := array['applied']; next_stage := 'verified'; needs := 'organizer';
    when 'pay' then allowed := array['verified']; next_stage := 'paid'; needs := 'member';
    when 'confirm' then allowed := array['paid']; next_stage := 'confirmed'; needs := 'organizer';
    when 'decline' then allowed := array['applied', 'verified']; next_stage := 'declined'; needs := 'organizer';
    when 'cancel' then allowed := array['applied', 'verified', 'paid', 'confirmed']; next_stage := 'cancelled'; needs := 'member';
    else perform public.qf_fail('Unknown action.');
  end case;

  if actor <> needs then perform public.qf_fail(format('Only the %s can %s', needs, p_action)); end if;
  if not (b.stage = any (allowed)) then
    perform public.qf_fail(format('Cannot %s a booking that is %s', p_action, b.stage));
  end if;
  if p_action = 'cancel' and e.starts_at <= now() then
    perform public.qf_fail('The event has started. It can no longer be cancelled.');
  end if;
  if p_action = 'pay' and public.seats_taken(e.id) >= e.capacity then
    perform public.qf_fail('Sorry, the last seat was just taken.');
  end if;

  update public.bookings
  set stage = next_stage, reached_at = reached_at || jsonb_build_object(next_stage, public.now_ms())
  where id = b.id;
  if p_action in ('cancel', 'decline') then
    delete from public.event_captains c where c.event_id = e.id and c.user_id = b.user_id;
  end if;
  return next_stage;
end $$;

-- ---------- organizer board ----------

create function public.event_bookings(p_event uuid)
returns table (
  id uuid, event_id uuid, user_id uuid, code text, stage text, reached_at jsonb, name text, phone text,
  city text, emergency_name text, emergency_phone text, email text, is_captain boolean
)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if not exists (select 1 from public.events e where e.id = p_event and e.organizer_id = (select auth.uid())) then
    perform public.qf_fail('Only the organizer can see applicants.');
  end if;
  return query
    select b.id, b.event_id, b.user_id, b.code, b.stage, b.reached_at, p.name, p.phone, p.city,
      p.emergency_name, p.emergency_phone, u.email::text,
      exists (select 1 from public.event_captains c where c.event_id = b.event_id and c.user_id = b.user_id)
    from public.bookings b
    join public.profiles p on p.id = b.user_id
    join auth.users u on u.id = b.user_id
    where b.event_id = p_event
    order by b.created_at;
end $$;

create function public.set_captain(p_event uuid, p_user uuid, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.events e where e.id = p_event and e.organizer_id = (select auth.uid())) then
    perform public.qf_fail('Only the organizer can choose captains.');
  end if;
  delete from public.event_captains c where c.event_id = p_event and c.user_id = p_user;
  if not p_on then return; end if;
  if not exists (
    select 1 from public.bookings b where b.event_id = p_event and b.user_id = p_user and b.stage = 'confirmed'
  ) then
    perform public.qf_fail('Only confirmed members can be captains.');
  end if;
  insert into public.event_captains (event_id, user_id) values (p_event, p_user);
end $$;

-- ---------- roll call ----------

-- Captains and the organizer get name, pass code, pass token (to check scans offline) and check-in status.
-- Never phone numbers or other profile details.
create function public.roster(p_event uuid)
returns table (booking_id uuid, name text, code text, pass_token text, checked_in boolean)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if not public.can_run_roll_call(p_event, (select auth.uid())) then
    perform public.qf_fail('Only captains and the organizer can run roll call.');
  end if;
  return query
    select b.id, p.name, b.code, t.token,
      exists (select 1 from public.checkins k where k.booking_id = b.id)
    from public.bookings b
    join public.profiles p on p.id = b.user_id
    join public.pass_tokens t on t.booking_id = b.id
    where b.event_id = p_event and b.stage = 'confirmed'
    order by p.name;
end $$;

-- Takes [{"bookingId": "...", "at": <ms>}, ...]. Idempotent: keeps one check-in per booking, at the earliest time.
create function public.check_in(p_event uuid, p_items jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  n integer;
begin
  if not public.can_run_roll_call(p_event, uid) then
    perform public.qf_fail('Only captains and the organizer can check people in.');
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 2000 then
    perform public.qf_fail('Could not read the scans.');
  end if;
  insert into public.checkins (booking_id, event_id, checked_at, checked_by)
  select b.id, b.event_id, least(min(to_timestamp((x.item ->> 'at')::double precision / 1000)), now()), uid
  from jsonb_array_elements(p_items) as x(item)
  join public.bookings b on b.id = (x.item ->> 'bookingId')::uuid
  where b.event_id = p_event and b.stage = 'confirmed'
  group by b.id, b.event_id
  on conflict (booking_id) do update set checked_at = least(public.checkins.checked_at, excluded.checked_at);
  get diagnostics n = row_count;
  return n;
end $$;

-- ---------- checkpoints and family link ----------

create function public.post_checkpoint(p_event uuid, p_label text, p_safe boolean) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  new_id uuid;
begin
  if not public.can_run_roll_call(p_event, uid) then
    perform public.qf_fail('Only captains and the organizer can post checkpoints.');
  end if;
  if btrim(coalesce(p_label, '')) = '' then perform public.qf_fail('Write where the group is.'); end if;
  if char_length(btrim(p_label)) > 80 then perform public.qf_fail('Keep it under 80 letters.'); end if;
  insert into public.checkpoints (event_id, label, safe, created_by)
  values (p_event, btrim(p_label), coalesce(p_safe, false), uid)
  returning id into new_id;
  return new_id;
end $$;

create function public.list_checkpoints(p_event uuid)
returns table (id uuid, label text, safe boolean, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if not public.can_run_roll_call(p_event, (select auth.uid())) then
    perform public.qf_fail('Only captains and the organizer can see checkpoints.');
  end if;
  return query
    select k.id, k.label, k.safe, k.created_at from public.checkpoints k
    where k.event_id = p_event order by k.created_at desc limit 50;
end $$;

-- Turning a link back on makes a new token, so a link that was shared and turned off stays dead.
create function public.set_family_link(p_booking uuid, p_active boolean)
returns table (token text, active boolean)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  b public.bookings;
  l public.family_links;
begin
  select * into b from public.bookings where id = p_booking and user_id = (select auth.uid());
  if not found then perform public.qf_fail('Booking not found.'); end if;
  if p_active and b.stage <> 'confirmed' then
    perform public.qf_fail('You can share a family link once your seat is confirmed.');
  end if;
  select * into l from public.family_links where booking_id = p_booking for update;
  if not found then
    insert into public.family_links (booking_id, active) values (p_booking, p_active) returning * into l;
  elsif p_active and not l.active then
    update public.family_links
    set token = encode(extensions.gen_random_bytes(32), 'hex'), active = true
    where booking_id = p_booking returning * into l;
  else
    update public.family_links set active = p_active where booking_id = p_booking returning * into l;
  end if;
  return query select l.token, l.active;
end $$;

-- Public, works without login. Only these five fields, and nothing for a link that is off.
create function public.family_page(p_token text)
returns table (event_title text, first_name text, checkpoint_label text, checkpoint_at timestamptz, reached_safely boolean)
language sql stable security definer set search_path = '' as $$
  select e.title, (regexp_split_to_array(btrim(p.name), '\s+'))[1], c.label, c.created_at, coalesce(c.safe, false)
  from public.family_links l
  join public.bookings b on b.id = l.booking_id and b.stage = 'confirmed'
  join public.events e on e.id = b.event_id
  join public.profiles p on p.id = b.user_id
  left join lateral (
    select k.label, k.created_at, k.safe from public.checkpoints k
    where k.event_id = b.event_id order by k.created_at desc limit 1
  ) c on true
  where l.token = p_token and l.active
$$;

-- ---------- who can call what ----------

revoke all on function
  public.event_list(), public.my_bookings(), public.apply_to_event(uuid), public.booking_act(uuid, text),
  public.event_bookings(uuid), public.set_captain(uuid, uuid, boolean), public.roster(uuid),
  public.check_in(uuid, jsonb), public.post_checkpoint(uuid, text, boolean), public.list_checkpoints(uuid),
  public.set_family_link(uuid, boolean), public.family_page(text)
from public, anon, authenticated;

grant execute on function
  public.event_list(), public.my_bookings(), public.apply_to_event(uuid), public.booking_act(uuid, text),
  public.event_bookings(uuid), public.set_captain(uuid, uuid, boolean), public.roster(uuid),
  public.check_in(uuid, jsonb), public.post_checkpoint(uuid, text, boolean), public.list_checkpoints(uuid),
  public.set_family_link(uuid, boolean)
to authenticated;

grant execute on function public.family_page(text) to anon, authenticated;
