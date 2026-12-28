import assert from 'node:assert/strict';
import test from 'node:test';
import { record, afterSync } from './rollcall';
import * as S from './server';

const DAY = 86_400_000;
function setup(capacity = 2) {
  const db = S.emptyDb();
  let n = 0;
  const ctx: S.Ctx = { now: 1_000, id: () => `id${++n}`, token: () => (++n).toString(16).padStart(64, '0') };
  const people = ['org', 'ali', 'sara', 'zain'];
  for (const id of people) {
    db.users.push({ id, email: `${id}@x.pk` });
    S.saveProfile(db, id, { name: `${id} Khan`, phone: `0300 000000${people.indexOf(id)}`, city: 'Lahore', emergencyName: 'Ammi', emergencyPhone: '0311 1111111' });
  }
  const ev = S.saveEvent(db, ctx, 'org', {
    title: 'Night Sky Camp', category: 'camp', description: 'Stars by the lake.', startsAt: ctx.now + DAY,
    place: 'Khanpur', fee: 4500, capacity, schedule: '', included: '',
  });
  const book = (who: string) => S.applyTo(db, ctx, who, ev.id);
  const confirm = (who: string) => {
    const b = book(who);
    S.act(db, ctx, 'org', b.id, 'verify');
    S.act(db, ctx, who, b.id, 'pay');
    S.act(db, ctx, 'org', b.id, 'confirm');
    return b;
  };
  return { db, ctx, ev, book, confirm };
}

test('a member cannot verify or confirm their own booking', () => {
  const { db, ctx, book } = setup();
  const b = book('ali');
  assert.throws(() => S.act(db, ctx, 'ali', b.id, 'verify'), /Only the organizer/);
  S.act(db, ctx, 'org', b.id, 'verify');
  S.act(db, ctx, 'ali', b.id, 'pay');
  assert.throws(() => S.act(db, ctx, 'ali', b.id, 'confirm'), /Only the organizer/);
  assert.throws(() => S.act(db, ctx, 'sara', b.id, 'confirm'), /not found/);
});

test('two people paying for the last seat: only one gets it', () => {
  const { db, ctx, ev, book } = setup(1);
  const a = book('ali');
  const s = book('sara');
  S.act(db, ctx, 'org', a.id, 'verify');
  S.act(db, ctx, 'org', s.id, 'verify');
  S.act(db, ctx, 'ali', a.id, 'pay');
  assert.throws(() => S.act(db, ctx, 'sara', s.id, 'pay'), /last seat/);
  assert.equal(S.getEvent(db, ev.id).seatsLeft, 0);
  assert.equal(S.getBooking(db, 'sara', s.id).stage, 'verified');
});

test('seats free up when a paid member cancels', () => {
  const { db, ctx, ev, book } = setup(1);
  const a = book('ali');
  S.act(db, ctx, 'org', a.id, 'verify');
  S.act(db, ctx, 'ali', a.id, 'pay');
  S.act(db, ctx, 'ali', a.id, 'cancel');
  assert.equal(S.getEvent(db, ev.id).seatsLeft, 1);
});

test('applying twice is refused, applying again after cancelling is fine', () => {
  const { db, ctx, book } = setup();
  const b = book('ali');
  assert.throws(() => book('ali'), /already have a booking/);
  S.act(db, ctx, 'ali', b.id, 'cancel');
  assert.equal(book('ali').stage, 'applied');
});

test('nobody can read someone else’s booking or the applicant list', () => {
  const { db, ev, book } = setup();
  const b = book('ali');
  assert.throws(() => S.getBooking(db, 'sara', b.id), /not found/);
  assert.equal(S.myBookings(db, 'sara').length, 0);
  assert.throws(() => S.eventBookings(db, 'sara', ev.id), /Only the organizer/);
  assert.equal(S.eventBookings(db, 'org', ev.id).length, 1);
});

test('the pass token is hidden until confirmed', () => {
  const { db, ctx, book } = setup();
  const b = book('ali');
  assert.equal(S.getBooking(db, 'ali', b.id).passToken, '');
  S.act(db, ctx, 'org', b.id, 'verify');
  S.act(db, ctx, 'ali', b.id, 'pay');
  S.act(db, ctx, 'org', b.id, 'confirm');
  assert.equal(S.getBooking(db, 'ali', b.id).passToken.length, 64);
});

test('cannot cancel after the event starts', () => {
  const { db, ctx, book } = setup();
  const b = book('ali');
  assert.throws(() => S.act(db, { ...ctx, now: ctx.now + 2 * DAY }, 'ali', b.id, 'cancel'), /started/);
});

test('captains must be confirmed and see only the roster', () => {
  const { db, ev, book, confirm } = setup(3);
  const a = confirm('ali');
  book('sara');
  assert.throws(() => S.setCaptain(db, 'org', ev.id, 'sara', true), /confirmed/);
  assert.throws(() => S.roster(db, 'ali', ev.id), /Only captains/);
  S.setCaptain(db, 'org', ev.id, 'ali', true);
  const r = S.roster(db, 'ali', ev.id);
  assert.deepEqual(Object.keys(r[0]).sort(), ['bookingId', 'checkedIn', 'code', 'name', 'passToken']);
  assert.equal(r.length, 1);
  assert.throws(() => S.eventBookings(db, 'ali', ev.id), /Only the organizer/);
  assert.equal(r[0].bookingId, a.id);
});

test('scanning the same pass twice offline counts once and syncs once', () => {
  const { db, ctx, ev, confirm } = setup();
  confirm('ali');
  let roster = S.roster(db, 'org', ev.id);
  const qr = `qafla:2:${roster[0].passToken}`;
  let queue: { bookingId: string; at: number }[] = [];
  let r = record(roster, queue, { qr }, 10);
  assert.equal(r.result.kind, 'in');
  queue = r.queue;
  r = record(roster, queue, { qr }, 20);
  assert.equal(r.result.kind, 'again');
  assert.equal(r.queue.length, 1);
  assert.equal(record(roster, queue, { qr: 'qafla:2:' + 'f'.repeat(64) }, 30).result.kind, 'unknown');
  // Sync twice (e.g. a retry after a dropped connection): still one check-in.
  S.checkIn(db, 'org', ev.id, queue);
  S.checkIn(db, 'org', ev.id, queue);
  assert.equal(db.checkins.length, 1);
  ({ roster, queue } = afterSync(roster, queue, queue));
  assert.equal(queue.length, 0);
  assert.equal(record(roster, queue, { qr }, 40).result.kind, 'again');
  void ctx;
});

test('family page shows only public fields, and nothing once turned off', () => {
  const { db, ctx, ev, confirm } = setup();
  const b = confirm('ali');
  const link = { ...S.setFamilyLink(db, ctx, 'ali', b.id, true) };
  S.postCheckpoint(db, ctx, 'org', ev.id, 'Reached Khanpur', true);
  const page = S.familyPage(db, link.token)!;
  assert.deepEqual(Object.keys(page).sort(), ['checkpoint', 'eventTitle', 'firstName', 'reachedSafely']);
  assert.equal(page.firstName, 'ali');
  assert.equal(page.reachedSafely, true);
  assert.ok(!JSON.stringify(page).includes('0300'));
  S.setFamilyLink(db, ctx, 'ali', b.id, false);
  assert.equal(S.familyPage(db, link.token), null);
  const again = S.setFamilyLink(db, ctx, 'ali', b.id, true);
  assert.notEqual(again.token, link.token);
  assert.equal(S.familyPage(db, link.token), null);
  assert.throws(() => S.setFamilyLink(db, ctx, 'sara', b.id, true), /not found/);
  assert.throws(() => S.postCheckpoint(db, ctx, 'sara', ev.id, 'x', false), /Only captains/);
});

test('event form validation', () => {
  const f = { title: 'Hunza', category: 'trip', description: 'Five days up north.', date: '2027-02-30', time: '25:00', place: '', fee: 'abc', capacity: '0', schedule: '', included: '' };
  const { errors } = S.parseEvent(f, 0);
  assert.deepEqual(Object.keys(errors).sort(), ['capacity', 'date', 'fee', 'place', 'time']);
  const ok = S.parseEvent({ ...f, date: '2027-02-10', time: '06:30', place: 'Hunza', fee: '25,000', capacity: '20' }, 0);
  assert.equal(ok.value?.fee, 25000);
});
