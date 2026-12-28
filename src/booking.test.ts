import assert from 'node:assert/strict';
import test from 'node:test';
import { apply, nextStep, qrPayload, tokenFromQr, type Booking } from './booking';

const fresh: Booking = { id: 'b1', code: 'ABC', memberName: 'Test', stage: 'applied', reachedAt: { applied: 1 } };
const token = 'a'.repeat(64);

test('moves through every stage and records times', () => {
  let b = apply(fresh, 'verify', 'organizer', 2);
  b = apply(b, 'pay', 'member', 3);
  b = apply(b, 'confirm', 'organizer', 4);
  assert.equal(b.stage, 'confirmed');
  assert.deepEqual(b.reachedAt, { applied: 1, verified: 2, paid: 3, confirmed: 4 });
});
test('cannot pay before being verified', () => {
  assert.throws(() => apply(fresh, 'pay', 'member', 2), /Cannot pay/);
});
test('a member cannot verify, decline or confirm themselves', () => {
  assert.throws(() => apply(fresh, 'verify', 'member', 2), /Only the organizer/);
  assert.throws(() => apply(fresh, 'decline', 'member', 2), /Only the organizer/);
  assert.throws(() => apply({ ...fresh, stage: 'paid' }, 'confirm', 'member', 2), /Only the organizer/);
});
test('the organizer cannot pay or cancel for the member', () => {
  assert.throws(() => apply({ ...fresh, stage: 'verified' }, 'pay', 'organizer', 2), /Only the member/);
  assert.throws(() => apply(fresh, 'cancel', 'organizer', 2), /Only the member/);
});
test('cannot pay twice, and end states are final', () => {
  assert.throws(() => apply({ ...fresh, stage: 'paid' }, 'pay', 'member', 2), /Cannot pay/);
  assert.throws(() => apply({ ...fresh, stage: 'declined' }, 'cancel', 'member', 2), /Cannot cancel/);
  assert.throws(() => apply({ ...fresh, stage: 'cancelled' }, 'verify', 'organizer', 2), /Cannot verify/);
  assert.throws(() => apply({ ...fresh, stage: 'paid' }, 'decline', 'organizer', 2), /Cannot decline/);
});
test('QR exists only once confirmed, and round-trips', () => {
  for (const stage of ['applied', 'verified', 'paid'] as const) assert.equal(qrPayload({ stage, passToken: token }), null);
  assert.equal(qrPayload({ stage: 'confirmed', passToken: '' }), null);
  assert.equal(tokenFromQr(qrPayload({ stage: 'confirmed', passToken: token })!), token);
  assert.equal(tokenFromQr('qafla:1:b1:ABC'), null);
});
test('nextStep says whose turn it is', () => {
  assert.equal(nextStep('applied')?.actor, 'organizer');
  assert.equal(nextStep('verified')?.actor, 'member');
  assert.equal(nextStep('confirmed'), null);
  assert.equal(nextStep('declined'), null);
});
