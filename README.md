# Qafla

**Live demo: [qafla-app.expo.app](https://qafla-app.expo.app)**

Qafla (قافلہ, "caravan") is a group event app for uni trips, camps, workshops and hangouts, where each booking is a live pass that the organizer moves from applied to confirmed.

> **Payments are simulated.** The Pay button moves the booking to "paid" and nothing else. No payment provider is connected, and no money moves.

![Qafla on a computer: the app runs inside a phone frame next to a short intro](docs/screenshots/desktop.jpg)

| Live pass | Organizer board | Family page |
|---|---|---|
| ![Confirmed pass](docs/screenshots/pass-confirmed.png) | ![Organizer board](docs/screenshots/board.png) | ![Family page](docs/screenshots/family.png) |

Screenshots use sample events and made-up test accounts.

## Try it yourself

One person and one browser window is enough. On a computer the app opens inside a phone frame; on a phone it fills the screen.

**As a member**

1. Open the [live demo](https://qafla-app.expo.app) and create an account. Made-up details are fine. Fill in your profile when asked.
2. In **Explore**, open any event marked **Sample** and tap **Apply**. Stay on your pass: about 4 seconds later it moves to "Verified" by itself.
3. Tap **Pay (demo)**. This is simulated. About 4 seconds later the pass turns green and shows your QR code.
4. Optional: tap **Create family link**, then **Share link**, and open the link in a private window. That's what your family sees.

**As an organizer**

5. Go to **Organize** and tap **Try the organizer side**. You get a practice event with six sample members at different stages.
6. Tap a member marked **Needs review**, then **Verify member**. A few seconds later they pay by themselves. Tap **Confirm payment**.
7. Back on the board, open **Roll call** and tap **Download roster**. Check people in with **Check in**, or scan their passes on a phone. Then post **Reached safely**.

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
