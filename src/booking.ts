// Booking rules. No React or network code in here, so the server can reuse it.

export const STAGES = ['applied', 'verified', 'paid', 'confirmed'] as const;
export type Stage = (typeof STAGES)[number];
export type EndState = 'declined' | 'cancelled';
export type Status = Stage | EndState;
export type Actor = 'member' | 'organizer';
export type Action = 'verify' | 'pay' | 'confirm' | 'decline' | 'cancel';

export type Booking = {
  id: string;
  code: string;
  memberName: string;
  stage: Status;
  /** When each stage was reached, in ms. */
  reachedAt: Partial<Record<Status, number>>;
  /** Only present once confirmed. */
  passToken?: string;
};

const RULES: Record<Action, { from: readonly Stage[]; to: Status; actor: Actor }> = {
  verify: { from: ['applied'], to: 'verified', actor: 'organizer' },
  pay: { from: ['verified'], to: 'paid', actor: 'member' },
  confirm: { from: ['paid'], to: 'confirmed', actor: 'organizer' },
  decline: { from: ['applied', 'verified'], to: 'declined', actor: 'organizer' },
  cancel: { from: STAGES, to: 'cancelled', actor: 'member' },
};

export const isActive = (stage: Status): stage is Stage => (STAGES as readonly string[]).includes(stage);
/** Paid and confirmed bookings hold a seat. */
export const holdsSeat = (stage: Status) => stage === 'paid' || stage === 'confirmed';

export function apply<B extends Pick<Booking, 'stage' | 'reachedAt'>>(booking: B, action: Action, actor: Actor, now: number): B {
  const rule = RULES[action];
  if (rule.actor !== actor) throw new Error(`Only the ${rule.actor} can ${action}`);
  if (!(rule.from as readonly string[]).includes(booking.stage)) throw new Error(`Cannot ${action} a booking that is ${booking.stage}`);
  return { ...booking, stage: rule.to, reachedAt: { ...booking.reachedAt, [rule.to]: now } };
}

/** The one thing that has to happen next on the happy path, and who has to do it. */
export function nextStep(stage: Status): { action: Action; actor: Actor } | null {
  for (const action of ['verify', 'pay', 'confirm'] as const) {
    if (RULES[action].from.includes(stage as Stage)) return { action, actor: RULES[action].actor };
  }
  return null;
}

/** Entry QR. Null until the seat is confirmed and the token is readable. */
export function qrPayload(booking: Pick<Booking, 'stage' | 'passToken'>): string | null {
  return booking.stage === 'confirmed' && booking.passToken ? `qafla:2:${booking.passToken}` : null;
}

export function tokenFromQr(data: string): string | null {
  const m = /^qafla:2:([a-f0-9]{64})$/.exec(data.trim());
  return m ? m[1] : null;
}
