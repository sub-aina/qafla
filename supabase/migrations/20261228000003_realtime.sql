-- Qafla 3 of 3: live updates. Run after 2.
-- Realtime respects row level security, so members get changes to their own bookings
-- and organizers get changes to their events' bookings. Pass tokens are in another table and never sent.
alter publication supabase_realtime add table public.bookings, public.event_captains;
