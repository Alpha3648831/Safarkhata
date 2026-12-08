# Safarkhata — group trip planner & expense splitter

Safarkhata is a React + Vite application for planning multi-stop group trips, coordinating members, recording shared expenses, calculating balances, simplifying settlements, and reviewing trip analytics.

## Features in this build

- Create trips with origin, dates, and base currency.
- Invite/join trips with a share code.
- Add, remove, and reorder itinerary stops; choose a transport mode for each leg (car/cab, bus, train, flight, bike/two-wheeler, walking).
- Record arrival/departure dates, stay duration, and notes for stops.
- Add members and mark members inactive; expense eligibility is based on member join/leave dates.
- Record expenses by category, payer, date, and participants.
- Equal splits distribute remainder cents deterministically; exact splits are validated against the total.
- Running net balances and simplified settlement suggestions.
- Category and daily-spend charts plus paid-vs-consumed analysis.
- Local-first operation using browser storage. Optional Supabase cloud sync and cross-device join.
- Responsive layout and light/dark theme.

## Requirements

- Node.js 20.19+ or 22.12+ (recommended current LTS)
- npm

## Run locally

1. Extract the project ZIP.
2. Open the extracted `tripsplit` folder in VS Code.
3. Open the integrated terminal in that folder.
4. Install dependencies:

   ```bash
   npm install
   ```

5. Start the development server:

   ```bash
   npm run dev
   ```

6. Open the local URL printed by Vite (usually `http://localhost:5173`).

The app works locally without Supabase. Trips are stored in the current browser profile. Local browser storage is not shared across devices or browsers.

## Enable shared cloud trips with Supabase

1. Create a Supabase project.
2. In Supabase Authentication settings, enable **Anonymous Sign-Ins**. This starter uses anonymous identities; it does not yet provide email/password or OAuth account recovery.
3. Open the Supabase SQL Editor and run all of `supabase/schema.sql`.
4. Copy `.env.example` to `.env.local`.
5. Fill in `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` from Supabase Project Settings → API.
6. Stop and restart Vite after changing environment variables.

Never put a Supabase `service_role` key in a browser app. Only the public anon/publishable key belongs in `VITE_SUPABASE_ANON_KEY`.

### Cloud sync notes

- Trips created after cloud configuration are saved to Supabase.
- Members can join through the invite code/link; the invite link pre-fills the code.
- The app refreshes a cloud trip periodically and provides a manual refresh action.
- This implementation stores the trip aggregate as JSON in one row. It is suitable for a hackathon prototype, but simultaneous edits can overwrite one another. A production deployment should normalize stops, expenses, shares, and member events into separate tables and use transactional RPCs/version checks.
- Anonymous auth identities are browser/device scoped. Users who clear browser data or switch devices may not recover the same identity.
- The SQL policies allow trip members to update the trip aggregate. For a public production launch, move admin-only operations and authorization-sensitive member changes into database RPCs and add account-based authentication.

## Build for production

```bash
npm run build
npm run preview
```

The production output is written to `dist/`.

## Deploy to Vercel

1. Push this folder to a GitHub repository.
2. Import the repository in Vercel.
3. Set the framework preset to **Vite**.
4. Build command: `npm run build`.
5. Output directory: `dist`.
6. Add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` as Vercel environment variables if cloud sync is enabled.
7. Deploy. `public/_redirects` is included for static hosts that support Netlify-style redirects; in Vercel, add a rewrite if deep links do not resolve:

   ```json
   { "rewrites": [{ "source": "/(.*)", "destination": "/" }] }
   ```

## Important product limitations before a real public launch

- No account recovery or verified identity yet; cloud mode uses anonymous auth.
- No route-distance/geocoding service or interactive map is wired in this build; destinations and modes are manually entered.
- Cloud trip data is an aggregate JSON document, so concurrent edits need a normalized transactional backend before production scale.
- Expense date granularity is one calendar day; intraday join/leave cutoffs are not represented.
- There is no payment processing; settlement suggestions are instructions for people to pay each other outside the app.

These are documented deliberately rather than represented as completed capabilities.
