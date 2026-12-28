# Qafla

Qafla (قافلہ, "caravan") is a group event app for uni trips, camps, workshops and hangouts.

- **Members** browse events and apply. Their booking is a live pass that moves through applied, verified, paid and confirmed as the organizer acts.
- **Organizers** create events and run a board of members grouped by stage. They verify, confirm or decline members and pick captains.
- **Captains** take roll call on the day by scanning passes. Scanning works without internet.
- **Families** get a link from the member that shows the group's last checkpoint, such as "Reached safely". They don't need an account.

Built with Expo SDK 58, Expo Router and TypeScript, with Supabase (Postgres, Auth, Realtime) as the backend. It runs on iOS, Android and web.

> **Payments are simulated.** The Pay button moves the booking to "paid" and nothing else. No payment provider is connected, and no money moves.

## Screenshots

| Explore | Event | Pass (applied) | Pass (confirmed) |
|---|---|---|---|
| ![Explore](docs/screenshots/explore.png) | ![Event](docs/screenshots/event.png) | ![Applied pass](docs/screenshots/pass-applied.png) | ![Confirmed pass](docs/screenshots/pass-confirmed.png) |

| Organizer board | Roll call | Family page |
|---|---|---|
| ![Board](docs/screenshots/board.png) | ![Roll call](docs/screenshots/rollcall.png) | ![Family page](docs/screenshots/family.png) |

## How it works

### Booking stages

```
applied → verified → paid → confirmed
   ↘ declined (organizer, from applied or verified)
   ↘ cancelled (member, from any active stage, before the event starts)
```

The client never writes a stage. Every change goes through one function, `booking_act(booking, action)`. It checks:

- that the caller is the right person (organizer or member) for the action;
- that the booking is in a stage the action is allowed from;
- that the event hasn't started (for a cancel);
- that a seat is free (for a pay).

`src/booking.ts` holds the same rules for the UI, and `src/server.ts` is a pure copy of the SQL rules that the tests run against.

### Seat locking

A seat is taken once a booking is **paid** or **confirmed**. To stop two people from paying for the last seat at the same moment:

1. `booking_act` locks the **event row** with `select … for update` before it reads the booking.
2. Every payment for that event waits on that lock, so they run one at a time.
3. Under the lock it counts the taken seats against capacity. If the event is full, it fails with "Sorry, the last seat was just taken."

On top of that, a partial unique index (`bookings_one_active_idx`) allows only one active booking per member per event.

### Row level security

- **RLS is on for every table.** The policies:
  - Members can read only their own profile and bookings.
  - Organizers can also read the bookings for events they organize, and see applicants' details through `event_bookings()`.
  - Anyone logged in can read events, but people edit only their own.
- **Writes that need rules are security definer functions**, not table grants: applying, stage changes, captains, roster, check-in, checkpoints and family links.
  - Each function runs with `search_path = ''` and checks `auth.uid()` itself.
  - `execute` is revoked from public and granted only to the roles that need it.
  - Errors meant for people use the custom SQLSTATE `QF001`, and the app shows that message as written.
- **Pass tokens** (the value inside the QR code) are kept in a separate `pass_tokens` table with no grants at all. A member gets their own token through `my_bookings()`, and only once the seat is confirmed. A captain gets the tokens for their event only through the roster. Nobody can read another member's token from the API.
- **The family page** is the one thing `anon` can call: `family_page(token)`. It returns the event name, the member's first name and the last checkpoint, nothing else.

### Offline roll call

1. Before the trip, the captain taps **Download roster**. The names, codes and pass tokens are saved on the phone in AsyncStorage.
2. On the day, scanning matches the QR code against the saved roster, so it works with no signal. Each scan goes into a saved queue and shows as present right away.
3. When the phone is back online, the queue is sent to `check_in`. It is idempotent (an upsert on event and booking), so sending a scan twice is harmless. Scanning the same pass twice shows "Already checked in".
4. **Log out** clears the saved roster and queue. If some scans haven't synced yet, the app warns first and says how many will be lost.

### Live updates

The app keeps one Realtime channel on `bookings` and `event_captains`.

- Any change on them makes the open screen refetch through RLS-checked functions. The realtime payload itself is never trusted.
- It also refetches each time the channel reaches `SUBSCRIBED`, including after a reconnect, so a change made while the channel was down is not missed.
- Pull to refresh on the pass and the board does the same by hand.

## Project layout

```
src/app/          routes (Expo Router): tabs, event, booking pass, board, roll call, family page
src/api.ts        Supabase client, realtime, error mapping, RPC calls
src/booking.ts    stage rules and QR payload
src/rollcall.ts   offline roll call queue logic
src/server.ts     pure spec of the SQL rules, used by the tests and forms
src/theme.ts      colours and fonts (components never hardcode colours)
supabase/migrations/  the three SQL files above
```
