// The spec for everything the backend enforces: who may do what, booking stages, capacity and what each person may read.
// Pure functions over a Db object, tested with tsx. supabase/migrations implements the same rules in Postgres,
// and the app talks only to Supabase (src/api.ts). The shared validation (validateProfile, parseEvent) is used by forms.

import { apply, holdsSeat, isActive, type Action, type Status } from './booking';

export const CATEGORIES = ['trip', 'camp', 'workshop', 'hangout'] as const;
export type Category = (typeof CATEGORIES)[number];

export type User = { id: string; email: string };
export type Profile = { id: string; name: string; phone: string; city: string; emergencyName: string; emergencyPhone: string };
export type EventRow = {
  id: string;
  organizerId: string;
  title: string;
  category: Category;
  description: string;
  startsAt: number;
  place: string;
  fee: number;
  capacity: number;
  schedule: string;
  included: string;
};
export type BookingRow = {
  id: string;
  eventId: string;
  userId: string;
  code: string;
  stage: Status;
  reachedAt: Partial<Record<Status, number>>;
  passToken: string;
};
export type Checkin = { bookingId: string; eventId: string; at: number; by: string };
export type Checkpoint = { id: string; eventId: string; label: string; safe: boolean; at: number; by: string };
export type FamilyLink = { bookingId: string; token: string; active: boolean };

export type Db = {
  users: User[];
  profiles: Profile[];
  events: EventRow[];
  bookings: BookingRow[];
  captains: { eventId: string; userId: string }[];
  checkins: Checkin[];
  checkpoints: Checkpoint[];
  familyLinks: FamilyLink[];
};
export const emptyDb = (): Db => ({
  users: [], profiles: [], events: [], bookings: [], captains: [], checkins: [], checkpoints: [], familyLinks: [],
});

export type Ctx = { now: number; id: () => string; token: () => string };

export class AppError extends Error {}
const fail = (message: string): never => {
  throw new AppError(message);
};

// ---------- validation (shared with forms, so errors show next to the field) ----------

export type Errors<K extends string> = Partial<Record<K, string>>;
export type ProfileInput = Omit<Profile, 'id'>;
const PHONE = /^\+?[0-9 -]{10,16}$/;

export function validateProfile(p: ProfileInput): Errors<keyof ProfileInput> {
  const e: Errors<keyof ProfileInput> = {};
  if (p.name.trim().length < 2) e.name = 'Enter your full name.';
  if (!PHONE.test(p.phone.trim())) e.phone = 'Enter a phone number, like 0300 1234567.';
  if (!p.city.trim()) e.city = 'Enter your city.';
  if (p.emergencyName.trim().length < 2) e.emergencyName = 'Enter a name.';
  if (!PHONE.test(p.emergencyPhone.trim())) e.emergencyPhone = 'Enter a phone number.';
  else if (p.emergencyPhone.replace(/\D/g, '') === p.phone.replace(/\D/g, '')) e.emergencyPhone = 'Use someone else’s number.';
  return e;
}

export type EventForm = Record<'title' | 'category' | 'description' | 'date' | 'time' | 'place' | 'fee' | 'capacity' | 'schedule' | 'included', string>;
export type EventInput = Omit<EventRow, 'id' | 'organizerId'>;

/** Date is YYYY-MM-DD and time is HH:MM, in the phone's local time. */
export function parseEvent(f: EventForm, now: number): { value?: EventInput; errors: Errors<keyof EventForm> } {
  const e: Errors<keyof EventForm> = {};
  if (f.title.trim().length < 3) e.title = 'Enter a title of at least 3 letters.';
  if (!(CATEGORIES as readonly string[]).includes(f.category)) e.category = 'Pick a category.';
  if (f.description.trim().length < 10) e.description = 'Say a little more about the event.';
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(f.date.trim());
  const tm = /^(\d{1,2}):(\d{2})$/.exec(f.time.trim());
  const t = tm && +tm[1] < 24 && +tm[2] < 60 ? tm : null;
  let startsAt = NaN;
  if (!d) e.date = 'Use the format 2027-01-16.';
  else if (new Date(+d[1], +d[2] - 1, +d[3]).getMonth() !== +d[2] - 1) e.date = 'This date does not exist.';
  if (!t) e.time = 'Use the 24-hour format, like 16:00.';
  if (d && t && !e.date) {
    startsAt = new Date(+d[1], +d[2] - 1, +d[3], +t[1], +t[2]).getTime();
    if (startsAt <= now) e.date = 'Pick a date in the future.';
  }
  if (!f.place.trim()) e.place = 'Enter where it happens.';
  const fee = Number(f.fee.replace(/,/g, ''));
  if (!/^\d[\d,]*$/.test(f.fee.trim()) || fee > 1_000_000) e.fee = 'Enter the fee in rupees, or 0 if free.';
  const capacity = Number(f.capacity);
  if (!/^\d+$/.test(f.capacity.trim()) || capacity < 1 || capacity > 1000) e.capacity = 'Enter a number from 1 to 1000.';
  if (Object.keys(e).length) return { errors: e };
  return {
    errors: e,
    value: {
      title: f.title.trim(), category: f.category as Category, description: f.description.trim(), startsAt,
      place: f.place.trim(), fee, capacity, schedule: f.schedule.trim(), included: f.included.trim(),
    },
  };
}

// ---------- helpers ----------

const profileOf = (db: Db, userId: string) => db.profiles.find((p) => p.id === userId);
export const profileComplete = (p?: Profile) => !!p && Object.keys(validateProfile(p)).length === 0;
const eventOf = (db: Db, id: string) => db.events.find((e) => e.id === id) ?? fail('Event not found.');
export const taken = (db: Db, eventId: string) => db.bookings.filter((b) => b.eventId === eventId && holdsSeat(b.stage)).length;
const isOrganizer = (db: Db, caller: string, eventId: string) => eventOf(db, eventId).organizerId === caller;
const isCaptain = (db: Db, caller: string, eventId: string) => db.captains.some((c) => c.eventId === eventId && c.userId === caller);
const canRunRollCall = (db: Db, caller: string, eventId: string) => isOrganizer(db, caller, eventId) || isCaptain(db, caller, eventId);
const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? '';

/** Public event fields plus seats left and organizer name. Nothing about members. */
export type PublicEvent = EventRow & { seatsLeft: number; organizerName: string; isDemo?: boolean };
const publicEvent = (db: Db, e: EventRow): PublicEvent => ({
  ...e,
  seatsLeft: Math.max(0, e.capacity - taken(db, e.id)),
  organizerName: profileOf(db, e.organizerId)?.name ?? 'Organizer',
});

// ---------- profile ----------

export const getProfile = (db: Db, caller: string) => profileOf(db, caller) ?? null;

export function saveProfile(db: Db, caller: string, input: ProfileInput): Profile {
  const errors = validateProfile(input);
  if (Object.keys(errors).length) fail(Object.values(errors)[0]!);
  const p: Profile = {
    id: caller, name: input.name.trim(), phone: input.phone.trim(), city: input.city.trim(),
    emergencyName: input.emergencyName.trim(), emergencyPhone: input.emergencyPhone.trim(),
  };
  db.profiles = [...db.profiles.filter((x) => x.id !== caller), p];
  return p;
}

// ---------- events ----------

export function listEvents(db: Db, now: number, q = '', category?: Category): PublicEvent[] {
  const needle = q.trim().toLowerCase();
  return db.events
    .filter((e) => e.startsAt > now)
    .filter((e) => !category || e.category === category)
    .filter((e) => !needle || e.title.toLowerCase().includes(needle) || e.place.toLowerCase().includes(needle))
    .sort((a, b) => a.startsAt - b.startsAt)
    .map((e) => publicEvent(db, e));
}

export const getEvent = (db: Db, id: string) => publicEvent(db, eventOf(db, id));

export const myEvents = (db: Db, caller: string) =>
  db.events.filter((e) => e.organizerId === caller).sort((a, b) => b.startsAt - a.startsAt).map((e) => publicEvent(db, e));

export function saveEvent(db: Db, ctx: Ctx, caller: string, input: EventInput, id?: string): EventRow {
  if (!profileComplete(profileOf(db, caller))) fail('Finish your profile before creating an event.');
  if (input.startsAt <= ctx.now) fail('Pick a date in the future.');
  if (!id) {
    const row = { ...input, id: ctx.id(), organizerId: caller };
    db.events.push(row);
    return row;
  }
  const old = eventOf(db, id);
  if (old.organizerId !== caller) fail('Only the organizer can edit this event.');
  if (input.capacity < taken(db, id)) fail(`${taken(db, id)} seats are already paid for. Capacity cannot go below that.`);
  Object.assign(old, input);
  return old;
}

// ---------- bookings ----------

export type MyBooking = BookingRow & { event: PublicEvent; memberName: string };

/** The member's own view. The pass token is hidden until the seat is confirmed. */
const ownView = (db: Db, b: BookingRow): MyBooking => ({
  ...b,
  passToken: b.stage === 'confirmed' ? b.passToken : '',
  event: getEvent(db, b.eventId),
  memberName: profileOf(db, b.userId)?.name ?? '',
});

export function applyTo(db: Db, ctx: Ctx, caller: string, eventId: string): BookingRow {
  const event = eventOf(db, eventId);
  if (!profileComplete(profileOf(db, caller))) fail('Finish your profile before booking.');
  if (event.organizerId === caller) fail('You organize this event.');
  if (event.startsAt <= ctx.now) fail('This event has already started.');
  if (db.bookings.some((b) => b.eventId === eventId && b.userId === caller && isActive(b.stage))) fail('You already have a booking for this event.');
  const initials = event.title.split(/\s+/).map((w) => w[0]).join('').replace(/[^A-Za-z]/g, '').slice(0, 3).toUpperCase() || 'QAF';
  const n = db.bookings.filter((b) => b.eventId === eventId).length + 1;
  const row: BookingRow = {
    id: ctx.id(), eventId, userId: caller, code: `${initials}-${String(n).padStart(3, '0')}`,
    stage: 'applied', reachedAt: { applied: ctx.now }, passToken: ctx.token(),
  };
  db.bookings.push(row);
  return row;
}

export const myBookings = (db: Db, caller: string) =>
  db.bookings.filter((b) => b.userId === caller).map((b) => ownView(db, b)).sort((a, b) => a.event.startsAt - b.event.startsAt);

export function getBooking(db: Db, caller: string, id: string): MyBooking {
  const b = db.bookings.find((x) => x.id === id && x.userId === caller);
  return b ? ownView(db, b) : fail('Booking not found.');
}

/** The only way a stage changes. Checks the caller, the current stage and capacity in one step. */
export function act(db: Db, ctx: Ctx, caller: string, bookingId: string, action: Action): BookingRow {
  const b = db.bookings.find((x) => x.id === bookingId) ?? fail('Booking not found.');
  const event = eventOf(db, b.eventId);
  const actor = event.organizerId === caller ? 'organizer' : b.userId === caller ? 'member' : fail('Booking not found.');
  let next: BookingRow;
  try {
    next = apply(b, action, actor, ctx.now);
  } catch (e) {
    return fail((e as Error).message);
  }
  if (action === 'cancel' && event.startsAt <= ctx.now) fail('The event has started. It can no longer be cancelled.');
  // In Postgres this runs after `select ... for update` on the event row, so two payments cannot both see the last seat.
  if (action === 'pay' && taken(db, event.id) >= event.capacity) fail('Sorry, the last seat was just taken.');
  Object.assign(b, next);
  if (action === 'cancel' || action === 'decline') db.captains = db.captains.filter((c) => !(c.eventId === b.eventId && c.userId === b.userId));
  return b;
}

// ---------- organizer board ----------

export type Applicant = { booking: Omit<BookingRow, 'passToken'>; profile: Profile; email: string; isCaptain: boolean; isDemo?: boolean };

export function eventBookings(db: Db, caller: string, eventId: string): Applicant[] {
  if (!isOrganizer(db, caller, eventId)) fail('Only the organizer can see applicants.');
  return db.bookings
    .filter((b) => b.eventId === eventId)
    .map(({ passToken: _hidden, ...booking }) => ({
      booking,
      profile: profileOf(db, booking.userId)!,
      email: db.users.find((u) => u.id === booking.userId)?.email ?? '',
      isCaptain: isCaptain(db, booking.userId, eventId),
    }));
}

export function setCaptain(db: Db, caller: string, eventId: string, userId: string, on: boolean) {
  if (!isOrganizer(db, caller, eventId)) fail('Only the organizer can choose captains.');
  db.captains = db.captains.filter((c) => !(c.eventId === eventId && c.userId === userId));
  if (!on) return;
  if (!db.bookings.some((b) => b.eventId === eventId && b.userId === userId && b.stage === 'confirmed')) fail('Only confirmed members can be captains.');
  db.captains.push({ eventId, userId });
}

// ---------- roll call ----------

export type RosterEntry = { bookingId: string; name: string; code: string; passToken: string; checkedIn: boolean };

/** Events where the caller can run roll call: organizing or captaining. */
export const rollCallEvents = (db: Db, caller: string) =>
  db.events.filter((e) => canRunRollCall(db, caller, e.id)).map((e) => ({ ...publicEvent(db, e), role: isOrganizer(db, caller, e.id) ? 'organizer' : 'captain' }));

export function roster(db: Db, caller: string, eventId: string): RosterEntry[] {
  if (!canRunRollCall(db, caller, eventId)) fail('Only captains and the organizer can run roll call.');
  return db.bookings
    .filter((b) => b.eventId === eventId && b.stage === 'confirmed')
    .map((b) => ({
      bookingId: b.id, name: profileOf(db, b.userId)?.name ?? '', code: b.code, passToken: b.passToken,
      checkedIn: db.checkins.some((c) => c.bookingId === b.id),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Idempotent: a booking is checked in once, however many times it is sent. Keeps the earliest time. */
export function checkIn(db: Db, caller: string, eventId: string, items: { bookingId: string; at: number }[]) {
  if (!canRunRollCall(db, caller, eventId)) fail('Only captains and the organizer can check people in.');
  for (const { bookingId, at } of items) {
    const b = db.bookings.find((x) => x.id === bookingId && x.eventId === eventId && x.stage === 'confirmed');
    if (!b) continue;
    const existing = db.checkins.find((c) => c.bookingId === bookingId);
    if (existing) existing.at = Math.min(existing.at, at);
    else db.checkins.push({ bookingId, eventId, at, by: caller });
  }
}

// ---------- checkpoints and family link ----------

export function postCheckpoint(db: Db, ctx: Ctx, caller: string, eventId: string, label: string, safe: boolean): Checkpoint {
  if (!canRunRollCall(db, caller, eventId)) fail('Only captains and the organizer can post checkpoints.');
  const clean = label.trim();
  if (!clean) fail('Write where the group is.');
  if (clean.length > 80) fail('Keep it under 80 letters.');
  const cp = { id: ctx.id(), eventId, label: clean, safe, at: ctx.now, by: caller };
  db.checkpoints.push(cp);
  return cp;
}

export function checkpoints(db: Db, caller: string, eventId: string) {
  if (!canRunRollCall(db, caller, eventId)) fail('Only captains and the organizer can see checkpoints.');
  return db.checkpoints.filter((c) => c.eventId === eventId).sort((a, b) => b.at - a.at);
}

export function getFamilyLink(db: Db, caller: string, bookingId: string) {
  getBooking(db, caller, bookingId); // throws unless it is the caller's own booking
  return db.familyLinks.find((l) => l.bookingId === bookingId) ?? null;
}

export function setFamilyLink(db: Db, ctx: Ctx, caller: string, bookingId: string, active: boolean): FamilyLink {
  const b = getBooking(db, caller, bookingId);
  if (active && b.stage !== 'confirmed') fail('You can share a family link once your seat is confirmed.');
  let link = db.familyLinks.find((l) => l.bookingId === bookingId);
  if (!link) db.familyLinks.push((link = { bookingId, token: ctx.token(), active }));
  // Turning it back on makes a new link, so an old one that was shared stays dead.
  else if (active && !link.active) Object.assign(link, { token: ctx.token(), active: true });
  else link.active = active;
  return link;
}

export type FamilyPage = { eventTitle: string; firstName: string; checkpoint: { label: string; at: number } | null; reachedSafely: boolean };

/** Public. Returns only these fields, and nothing for a link that was turned off. */
export function familyPage(db: Db, token: string): FamilyPage | null {
  const link = db.familyLinks.find((l) => l.token === token && l.active);
  const b = link && db.bookings.find((x) => x.id === link.bookingId && x.stage === 'confirmed');
  if (!b) return null;
  const last = db.checkpoints.filter((c) => c.eventId === b.eventId).sort((x, y) => y.at - x.at)[0];
  return {
    eventTitle: eventOf(db, b.eventId).title,
    firstName: firstName(profileOf(db, b.userId)?.name ?? ''),
    checkpoint: last ? { label: last.label, at: last.at } : null,
    reachedSafely: !!last?.safe,
  };
}
