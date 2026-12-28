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

## Setup

1. **Create a Supabase project.** The free tier is enough.
2. **Run the migrations in order.** Paste each file into the SQL editor:
   1. `supabase/migrations/20261228000001_tables.sql`
   2. `supabase/migrations/20261228000002_functions.sql`
   3. `supabase/migrations/20261228000003_realtime.sql`
3. **Choose an email setting.** In Authentication > Sign In / Providers > Email:
   - Turn **Confirm email** off for a quick demo, so sign-up logs you straight in.
   - Leave it on to require confirmation. The app then shows "We sent a link…" after sign-up.
4. **Add your keys.**
   ```
   cp .env.example .env
   ```
   Fill in `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` from Project Settings > API.
   - Both values are public and ship inside the app.
   - Never put a secret key, service role key or database password in `.env`.
5. **Run the app.**
   ```
   npm install
   npx expo start
   ```
   Scan the QR code with Expo Go, or press `w` for the browser.
6. **Add sample events (optional).** As an organizer, open Organize and tap **Add 6 sample events**. It only adds them once.

### Checks

```
npm run typecheck
npm run lint
npm test        # booking rules and server rule spec (node:test)
```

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

## Deploying the web version (EAS Hosting)

`app.json` uses `"web": { "output": "server" }`, so every route, including `/family/<token>`, renders when it is opened directly. No SPA fallback is needed.

```
npx eas-cli@latest login
npx eas-cli@latest init                 # first time only, links the project
npx expo export --platform web
npx eas-cli@latest deploy               # preview URL; pick a subdomain the first time
npx eas-cli@latest deploy --prod        # production URL, e.g. https://<name>.expo.app
```

`EXPO_PUBLIC_*` values are inlined when you run `npx expo export`, not when you deploy. This affects two things:

- The Supabase URL and key must be in `.env` (or `.env.local`) on the machine that runs the export.
- `EXPO_PUBLIC_WEB_URL` is the base for family links shared from a phone. Set it to your production URL (for example `https://<name>.expo.app`) in `.env` or `.env.local`. For EAS builds, set it as a plain text EAS environment variable instead. After you change it, export and deploy again.
- On web, the app falls back to the page's own address when it isn't set.

## Known limits

- **Payments are simulated.** No payment provider, no refunds, and no money moves.
- **The family page does not update live.** It says to refresh for the latest checkpoint.
- **Not tested on a real phone yet:** the camera scanner and true offline roll call (airplane mode). The offline logic is tested in code and in the browser.
- **Events can't be deleted or archived**, only edited.
- **Web quirks:** pull to refresh has no effect in a desktop browser (use the browser's reload), and the web header's back button is small.
- **Realtime:** in testing, one change was missed on a first connect, before the channel was fully subscribed. The refetch on `SUBSCRIBED` now covers that case, but it has not been re-measured at scale.
- One captain list per event and no chat, notifications or waitlist.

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
