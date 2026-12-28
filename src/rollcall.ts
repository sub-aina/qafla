// Offline roll call. Scans are checked against the saved roster and queued until they sync.

import { tokenFromQr } from './booking';
import type { RosterEntry } from './server';

export type Scan = { bookingId: string; at: number };
export type ScanResult = { kind: 'in' | 'again' | 'unknown'; name?: string };

export const isPresent = (entry: RosterEntry, queue: Scan[]) => entry.checkedIn || queue.some((s) => s.bookingId === entry.bookingId);

/** Pass either the raw QR text or a booking id (manual check-in). Returns the new queue. */
export function record(roster: RosterEntry[], queue: Scan[], input: { qr: string } | { bookingId: string }, at: number) {
  const entry =
    'qr' in input
      ? roster.find((r) => r.passToken === tokenFromQr(input.qr))
      : roster.find((r) => r.bookingId === input.bookingId);
  if (!entry) return { result: { kind: 'unknown' } as ScanResult, queue };
  if (isPresent(entry, queue)) return { result: { kind: 'again', name: entry.name } as ScanResult, queue };
  return { result: { kind: 'in', name: entry.name } as ScanResult, queue: [...queue, { bookingId: entry.bookingId, at }] };
}

/** After a sync, mark the sent scans as checked in on the saved roster and drop them from the queue. */
export function afterSync(roster: RosterEntry[], sent: Scan[], queue: Scan[]) {
  const ids = new Set(sent.map((s) => s.bookingId));
  return {
    roster: roster.map((r) => (ids.has(r.bookingId) ? { ...r, checkedIn: true } : r)),
    queue: queue.filter((s) => !ids.has(s.bookingId)),
  };
}
