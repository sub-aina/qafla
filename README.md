# Qafla

**Live demo: [qafla-app.expo.app](https://qafla-app.expo.app)**

Qafla (قافلہ, "caravan") is a group event app for uni trips, camps, workshops and hangouts, where each booking is a live pass that the organizer moves from applied to confirmed.

> **Payments are simulated.** The Pay button moves the booking to "paid" and nothing else. No payment provider is connected, and no money moves.

| Explore | Live pass | Organizer board | Family page |
|---|---|---|---|
| ![Explore](docs/screenshots/explore.png) | ![Confirmed pass](docs/screenshots/pass-confirmed.png) | ![Organizer board](docs/screenshots/board.png) | ![Family page](docs/screenshots/family.png) |

Screenshots use sample events and made-up test accounts.

## Try it yourself

You need two browser windows so you can be the organizer and a member at the same time.

1. **Window 1 (organizer).** Open the [live demo](https://qafla-app.expo.app) and create an account. Fill in your profile.
2. Go to **Organize** and tap **Create event**, or **Add 6 sample events**.
3. **Window 2 (member).** Open a private window, go to the demo, and create a second account. Fill in its profile.
4. In **Explore**, open your event and tap **Apply**, then **View your pass**. Keep this window visible.
5. **Window 1.** In **Organize**, open the event, then **Open member board**. Tap the member and **Verify member**.
   - Window 2: the pass changes to "Verified" by itself, without a reload.
6. **Window 2.** Tap **Pay (demo)**. This is simulated.
7. **Window 1.** Tap **Confirm payment**.
   - Window 2: the pass turns green and shows the QR code a captain scans at roll call.

Optional: from window 1, open **Roll call**, tap **Download roster** and check the member in. Then post **Reached safely**. In window 2, tap **Create family link** on the pass and open that link while logged out.

## Tech stack

- **App:** Expo SDK 58, React Native, TypeScript, Expo Router, react-native-web
- **Backend:** Supabase (Postgres with row level security, Auth, Realtime)
- **On device:** AsyncStorage (session and offline roster), expo-camera (QR scanning), expo-network
- **Web hosting:** EAS Hosting, with server output so direct links (such as family links) render on first load
- **Tests:** `node:test` with tsx

## How it works

### Seat locking

A booking goes `applied → verified → paid → confirmed`. It can also be declined by the organizer, or cancelled by the member before the event starts. The client never writes a stage: every change goes through one database function, `booking_act(booking, action)`. That function checks who is calling, the current stage, the start time and capacity.

A seat counts as taken once a booking is **paid** or **confirmed**. To stop two people from paying for the last seat at the same moment:

1. `booking_act` locks the **event row** with `select … for update` before it reads the booking.
2. Every payment for that event waits on that lock, so they run one at a time.
3. Under the lock, it counts the taken seats against capacity. If the event is full, it fails with "Sorry, the last seat was just taken."

A partial unique index (`bookings_one_active_idx`) also allows only one active booking per member per event.

### Row level security

- **RLS is on for every table.**
  - Members read only their own profile and bookings.
  - Organizers also read the bookings for their own events.
  - Anyone logged in can read events, but people edit only their own.
- **Writes with rules go through security definer functions**, not table grants: applying, stage changes, captains, roster, check-in, checkpoints and family links.
  - Each function runs with `search_path = ''` and checks `auth.uid()` itself.
  - `execute` is granted only to the roles that need it.
- **Pass tokens** (the value in the QR code) live in a `pass_tokens` table with no grants at all.
  - A member gets their own token only once their seat is confirmed.
  - A captain gets the tokens for their event through the roster.
- **The family page** is the only thing a logged-out visitor can call: `family_page(token)`. It returns the event name, the member's first name and the last checkpoint, nothing else.

### Offline roll call

1. Before the trip, the captain taps **Download roster**. Names, codes and pass tokens are saved on the phone.
2. On the day, a scan is matched against the saved roster, so it works with no signal. Each scan goes into a saved queue and shows as present right away.
3. Back online, the queue is sent to `check_in`. It is an idempotent upsert, so sending a scan twice is harmless.
4. **Log out** clears the saved roster and queue. If any scans haven't synced, the app warns first and says how many.

Live updates use one Realtime channel. On any change, and each time the channel connects or reconnects, the open screen refetches through the same RLS-checked functions. Pull to refresh on the pass and the board does the same by hand.

## Setup

1. Create a Supabase project. The free tier is enough.
2. In the SQL editor, run the migrations in order:
   1. `supabase/migrations/20261228000001_tables.sql`
   2. `supabase/migrations/20261228000002_functions.sql`
   3. `supabase/migrations/20261228000003_realtime.sql`
3. In Authentication > Sign In / Providers > Email, turn **Confirm email** off for a quick demo. If you leave it on, new users must confirm by email first.
4. Copy `.env.example` to `.env`. Fill in `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` from Project Settings > API. Never put a secret or service role key there.
5. Run the app:
   ```
   npm install
   npx expo start            # scan with Expo Go, or press w for web
   npm test                  # rule tests
   npm run typecheck && npm run lint
   ```
6. To deploy the web version:
   1. Set `EXPO_PUBLIC_WEB_URL` in `.env` to your hosting URL. Family links shared from a phone use it.
   2. Run:
      ```
      npx expo export --platform web
      npx eas-cli@latest deploy --prod
      ```
   `EXPO_PUBLIC_*` values are baked in at export time, so export again after you change them.

## Known limits

- **Payments are simulated.** There's no payment provider and there are no refunds.
- **Camera scanning has not been tested on a real phone.** The same goes for true offline roll call in airplane mode. The roll call logic is covered by tests and was checked in the browser.
- **The family page doesn't update live.** It asks the visitor to refresh.
- **Events can be edited but not deleted.**
- **Pull to refresh does nothing in a desktop browser.**
- **The demo runs on free tiers.** Supabase pauses free projects after a week without use, so the first load after a quiet spell may fail until the project is resumed.
- There's no chat, no notifications and no waitlist.
