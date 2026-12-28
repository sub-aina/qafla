// The app's only door to data. Everything goes to Supabase, except the roll call roster and the
// queue of unsynced scans, which stay on the phone so roll call works with no internet.
// The rules live in Postgres (supabase/migrations); src/server.ts is the spec they follow.

import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient, type RealtimeChannel } from '@supabase/supabase-js';
import { AppState, Platform } from 'react-native';
import type { Action, Status } from './booking';
import type { Scan } from './rollcall';
import * as S from './server';

const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const key = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
if (!url || !key) throw new Error('Set EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY in .env');

// With web.output "server", this file also runs on the server to render HTML. There is no storage or session there.
const onServer = Platform.OS === 'web' && typeof window === 'undefined';

export const supabase = createClient(url, key, {
  auth: onServer
    ? { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
    : { storage: AsyncStorage, autoRefreshToken: true, persistSession: true, detectSessionInUrl: false },
});

// Accounts used to live on the device, with hashed passwords. Remove anything left from that version.
if (!onServer) void AsyncStorage.multiRemove(['qafla.db.v1', 'qafla.session.v1']);

// ---------- change notifications: our own writes, realtime and coming back to the app ----------

const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
export function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

if (!onServer) {
  AppState.addEventListener('change', (state) => {
    if (Platform.OS !== 'web') {
      if (state === 'active') supabase.auth.startAutoRefresh();
      else supabase.auth.stopAutoRefresh();
    }
    if (state === 'active') emit();
  });
}

let liveFor: string | null = null;
let channel: RealtimeChannel | null = null;
/** One channel per signed-in user. Row level security decides which booking changes reach them. */
function goLive(userId: string | null) {
  if (userId === liveFor) return;
  liveFor = userId;
  if (channel) void supabase.removeChannel(channel);
  channel = null;
  if (!userId) return;
  channel = supabase
    .channel(`qafla-${userId}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'bookings' }, emit)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'event_captains' }, emit)
    // Changes made while the channel was (re)connecting are not replayed, so refetch every time it is ready.
    .subscribe((status) => {
      if (status === 'SUBSCRIBED') emit();
    });
}

if (!onServer) {
  supabase.auth.onAuthStateChange((_event, session) => {
    goLive(session?.user.id ?? null);
    // Let screens react after the auth call that triggered this has finished.
    setTimeout(emit, 0);
  });
}

// ---------- errors: show people plain messages, never raw database errors ----------

type DbError = { code?: string; message: string };

function toAppError(e: DbError): Error {
  if (__DEV__) console.warn('[supabase]', e.code, e.message);
  if (e.code === 'QF001') return new S.AppError(e.message); // raised on purpose by our functions
  if (e.code === '23505') return new S.AppError('That already exists.');
  if (e.code === '23514' || e.code === '22P02') return new S.AppError('Some details are not valid. Check them and try again.');
  if (e.code === '42501') return new S.AppError('You are not allowed to do that.');
  if (e.code === 'PGRST301' || e.code === 'PGRST303') return new S.AppError('Please log in again.');
  if (/fetch|network|timed? ?out/i.test(e.message)) return new S.AppError('No internet connection. Try again.');
  return new Error(e.message);
}
function ok<T>(res: { data: T; error: DbError | null }): T {
  if (res.error) throw toAppError(res.error);
  return res.data;
}

function authError(e: { code?: string; message: string; status?: number }): Error {
  if (__DEV__) console.warn('[auth]', e.code, e.message);
  switch (e.code) {
    case 'invalid_credentials':
      return new S.AppError('Email or password is wrong.');
    case 'user_already_exists':
    case 'email_exists':
      return new S.AppError('An account with this email already exists. Log in instead.');
    case 'email_not_confirmed':
      return new S.AppError('Confirm your email first. Open the link we sent you, then log in.');
    case 'weak_password':
      return new S.AppError('Pick a stronger password, at least 8 characters.');
    case 'email_address_invalid':
      return new S.AppError('Enter a real email address.');
    case 'over_email_send_rate_limit':
    case 'over_request_rate_limit':
      return new S.AppError('Too many tries. Wait a minute and try again.');
  }
  if (!e.status || /fetch|network/i.test(e.message)) return new S.AppError('No internet connection. Try again.');
  return new Error(e.message);
}

/** Message to show for any error. */
export const errorText = (e: unknown) => (e instanceof S.AppError ? e.message : 'Something went wrong. Try again.');

// ---------- auth ----------

export const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function getSession() {
  return (await supabase.auth.getSession()).data.session?.user.id ?? null;
}
async function me() {
  const id = await getSession();
  if (!id) throw new S.AppError('Please log in again.');
  return id;
}

/** Returns true when the project asks people to confirm their email before they can log in. */
export async function signUp(email: string, password: string) {
  const { data, error } = await supabase.auth.signUp({ email: email.trim().toLowerCase(), password });
  if (error) throw authError(error);
  // With email confirmation on, an existing address comes back as a user with no identities.
  if (data.user && data.user.identities?.length === 0) throw new S.AppError('An account with this email already exists. Log in instead.');
  return !data.session;
}
export async function logIn(email: string, password: string) {
  const { error } = await supabase.auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
  if (error) throw authError(error);
}
/** Clears the saved rosters and unsynced scans on this phone, then logs out. */
export async function logOut() {
  const keys = (await AsyncStorage.getAllKeys()).filter((k) => k.startsWith(ROLL_PREFIX));
  await AsyncStorage.multiRemove(keys);
  const { error } = await supabase.auth.signOut({ scope: 'local' });
  if (error) throw authError(error);
}
export const myEmail = async () => (await supabase.auth.getSession()).data.session?.user.email ?? '';

// ---------- profile ----------

type ProfileDb = { id: string; name: string; phone: string; city: string; emergency_name: string; emergency_phone: string };
const PROFILE_COLS = 'id, name, phone, city, emergency_name, emergency_phone';
const toProfile = (r: ProfileDb): S.Profile => ({
  id: r.id, name: r.name, phone: r.phone, city: r.city, emergencyName: r.emergency_name, emergencyPhone: r.emergency_phone,
});

export async function getProfile() {
  const r = ok(await supabase.from('profiles').select(PROFILE_COLS).eq('id', await me()).maybeSingle());
  return r ? toProfile(r as ProfileDb) : null;
}
export async function saveProfile(p: S.ProfileInput) {
  const errors = S.validateProfile(p);
  if (Object.keys(errors).length) throw new S.AppError(Object.values(errors)[0]!);
  const row = {
    name: p.name.trim(), phone: p.phone.trim(), city: p.city.trim(),
    emergency_name: p.emergencyName.trim(), emergency_phone: p.emergencyPhone.trim(),
  };
  const r = ok(await supabase.from('profiles').update(row).eq('id', await me()).select(PROFILE_COLS).single());
  emit();
  return toProfile(r as ProfileDb);
}

// ---------- events ----------

type EventDb = {
  id: string; organizer_id: string; title: string; category: S.Category; description: string; starts_at: string;
  place: string; fee: number; capacity: number; schedule: string; included: string; seats_left: number; organizer_name: string; is_demo: boolean;
};
const toEvent = (r: EventDb): S.PublicEvent => ({
  id: r.id, organizerId: r.organizer_id, title: r.title, category: r.category, description: r.description,
  startsAt: Date.parse(r.starts_at), place: r.place, fee: r.fee, capacity: r.capacity, schedule: r.schedule,
  included: r.included, seatsLeft: r.seats_left, organizerName: r.organizer_name, isDemo: r.is_demo,
});
const toEventDb = (e: S.EventInput) => ({
  title: e.title, category: e.category, description: e.description, starts_at: new Date(e.startsAt).toISOString(),
  place: e.place, fee: e.fee, capacity: e.capacity, schedule: e.schedule, included: e.included,
});
const events = () => supabase.rpc('event_list');

export async function listEvents(q: string, category?: S.Category) {
  let req = events().gt('starts_at', new Date().toISOString()).order('starts_at');
  if (category) req = req.eq('category', category);
  // Characters that mean something in a PostgREST filter are dropped from the search text.
  const needle = q.replace(/[,()*%"\\:.]/g, ' ').trim();
  if (needle) req = req.or(`title.ilike."*${needle}*",place.ilike."*${needle}*"`);
  return (ok(await req) as EventDb[]).map(toEvent);
}
export async function getEvent(id: string) {
  const r = ok(await events().eq('id', id).maybeSingle());
  if (!r) throw new S.AppError('Event not found.');
  return toEvent(r as EventDb);
}
export async function myEvents() {
  return (ok(await events().eq('organizer_id', await me()).order('starts_at', { ascending: false })) as EventDb[]).map(toEvent);
}
export async function saveEvent(input: S.EventInput, id?: string) {
  const req = id
    ? supabase.from('events').update(toEventDb(input)).eq('id', id).select('id').single()
    : supabase.from('events').insert(toEventDb(input)).select('id').single();
  const r = ok(await req) as { id: string };
  emit();
  return r;
}
/** A practice event with six sample members, one per person. Calling it again returns the same event. */
export async function createDemoEvent() {
  const id = ok(await supabase.rpc('create_demo_event')) as string;
  emit();
  return id;
}

// ---------- bookings ----------

type MyBookingDb = { id: string; event_id: string; code: string; stage: Status; reached_at: S.BookingRow['reachedAt']; pass_token: string; member_name: string; event: EventDb };
const toMyBooking = (r: MyBookingDb, userId: string): S.MyBooking => ({
  id: r.id, eventId: r.event_id, userId, code: r.code, stage: r.stage, reachedAt: r.reached_at,
  passToken: r.pass_token, memberName: r.member_name, event: toEvent(r.event),
});
const bookings = () => supabase.rpc('my_bookings');

export async function myBookings() {
  const uid = await me();
  return (ok(await bookings()) as MyBookingDb[]).map((r) => toMyBooking(r, uid)).sort((a, b) => a.event.startsAt - b.event.startsAt);
}
export async function getBooking(id: string) {
  const uid = await me();
  const r = ok(await bookings().eq('id', id).maybeSingle());
  if (!r) throw new S.AppError('Booking not found.');
  return toMyBooking(r as MyBookingDb, uid);
}
/** My active (or latest) booking for one event, for the event page's main button. */
export async function myBookingFor(eventId: string) {
  const uid = await me();
  const mine = (ok(await bookings().eq('event_id', eventId)) as MyBookingDb[]).map((r) => toMyBooking(r, uid));
  return mine.find((b) => b.stage !== 'declined' && b.stage !== 'cancelled') ?? mine.at(-1) ?? null;
}
export async function applyTo(eventId: string) {
  const id = ok(await supabase.rpc('apply_to_event', { p_event: eventId })) as string;
  emit();
  return { id };
}
/** Sample events only: plays the other side of the booking, one stage, at least 3 seconds after the last. */
export async function demoAdvance(bookingId: string) {
  const stage = ok(await supabase.rpc('demo_advance', { p_booking: bookingId })) as Status;
  emit();
  return stage;
}
export async function act(bookingId: string, action: Action) {
  const stage = ok(await supabase.rpc('booking_act', { p_booking: bookingId, p_action: action })) as Status;
  emit();
  return stage;
}

// ---------- organizer board ----------

type ApplicantDb = {
  id: string; event_id: string; user_id: string; code: string; stage: Status; reached_at: S.BookingRow['reachedAt'];
  name: string; phone: string; city: string; emergency_name: string; emergency_phone: string; email: string; is_captain: boolean; is_demo: boolean;
};
export async function eventBookings(eventId: string): Promise<S.Applicant[]> {
  return (ok(await supabase.rpc('event_bookings', { p_event: eventId })) as ApplicantDb[]).map((r) => ({
    booking: { id: r.id, eventId: r.event_id, userId: r.user_id, code: r.code, stage: r.stage, reachedAt: r.reached_at },
    profile: { id: r.user_id, name: r.name, phone: r.phone, city: r.city, emergencyName: r.emergency_name, emergencyPhone: r.emergency_phone },
    email: r.email,
    isCaptain: r.is_captain,
    isDemo: r.is_demo,
  }));
}
export async function setCaptain(eventId: string, userId: string, on: boolean) {
  ok(await supabase.rpc('set_captain', { p_event: eventId, p_user: userId, p_on: on }));
  emit();
}

// ---------- roll call and checkpoints ----------

/** Events where I can run roll call: the ones I organize and the ones I captain. */
export async function rollCallEvents() {
  const uid = await me();
  const captainOf = (ok(await supabase.from('event_captains').select('event_id').eq('user_id', uid)) as { event_id: string }[]).map((c) => c.event_id);
  const list = (ok(await events().or(`organizer_id.eq.${uid}${captainOf.length ? `,id.in.(${captainOf.join(',')})` : ''}`).order('starts_at')) as EventDb[]).map(toEvent);
  return list.map((e) => ({ ...e, role: e.organizerId === uid ? 'organizer' : 'captain' }));
}
type RosterDb = { booking_id: string; name: string; code: string; pass_token: string; checked_in: boolean };
export async function roster(eventId: string): Promise<S.RosterEntry[]> {
  return (ok(await supabase.rpc('roster', { p_event: eventId })) as RosterDb[]).map((r) => ({
    bookingId: r.booking_id, name: r.name, code: r.code, passToken: r.pass_token, checkedIn: r.checked_in,
  }));
}
/** Safe to send twice: the database keeps one check-in per booking. */
export async function checkIn(eventId: string, items: Scan[]) {
  return ok(await supabase.rpc('check_in', { p_event: eventId, p_items: items })) as number;
}
export async function checkpoints(eventId: string) {
  type Row = { id: string; label: string; safe: boolean; created_at: string };
  return (ok(await supabase.rpc('list_checkpoints', { p_event: eventId })) as Row[]).map((r) => ({
    id: r.id, label: r.label, safe: r.safe, at: Date.parse(r.created_at),
  }));
}
export async function postCheckpoint(eventId: string, label: string, safe: boolean) {
  ok(await supabase.rpc('post_checkpoint', { p_event: eventId, p_label: label, p_safe: safe }));
  emit();
}

// ---------- family link ----------

export async function getFamilyLink(bookingId: string) {
  const r = ok(await supabase.from('family_links').select('token, active').eq('booking_id', bookingId).maybeSingle()) as { token: string; active: boolean } | null;
  return r ? { bookingId, ...r } : null;
}
export async function setFamilyLink(bookingId: string, active: boolean) {
  const r = ok(await supabase.rpc('set_family_link', { p_booking: bookingId, p_active: active }).single()) as { token: string; active: boolean };
  emit();
  return { bookingId, ...r };
}
/** Public: works without logging in. */
export async function familyPage(token: string): Promise<S.FamilyPage | null> {
  if (!/^[a-f0-9]{64}$/.test(token)) return null;
  type Row = { event_title: string; first_name: string; checkpoint_label: string | null; checkpoint_at: string | null; reached_safely: boolean };
  const r = ok(await supabase.rpc('family_page', { p_token: token }).maybeSingle()) as Row | null;
  if (!r) return null;
  return {
    eventTitle: r.event_title,
    firstName: r.first_name,
    checkpoint: r.checkpoint_label && r.checkpoint_at ? { label: r.checkpoint_label, at: Date.parse(r.checkpoint_at) } : null,
    reachedSafely: r.reached_safely,
  };
}

// ---------- offline roll call: kept on this phone ----------

export type SavedRollCall = { roster: S.RosterEntry[]; queue: Scan[]; savedAt: number };
const ROLL_PREFIX = 'qafla.rollcall.v1.';
const rollKey = (eventId: string) => ROLL_PREFIX + eventId;
export const loadRollCall = async (eventId: string) =>
  JSON.parse((await AsyncStorage.getItem(rollKey(eventId))) ?? 'null') as SavedRollCall | null;
export const storeRollCall = (eventId: string, saved: SavedRollCall) => AsyncStorage.setItem(rollKey(eventId), JSON.stringify(saved));
/** How many scans on this phone have not reached the server yet. */
export async function unsyncedScans() {
  const keys = (await AsyncStorage.getAllKeys()).filter((k) => k.startsWith(ROLL_PREFIX));
  const saved = await AsyncStorage.multiGet(keys);
  return saved.reduce((n, [, v]) => n + ((JSON.parse(v ?? 'null') as SavedRollCall | null)?.queue.length ?? 0), 0);
}
