# Tokyo, in winter.

A responsive itinerary for 3–7 December 2026. The frontend uses HTML, CSS and JavaScript, with Supabase for shared editing.

## Local preview

Run `npm ci` and `npm run dev`, then open http://localhost:5174/#dec-05. Node.js 20+ is required. With no Supabase configuration, the local editor saves to this browser so you can try it without an account. Set `PORT` to use another port.

To preview the installable version with offline support, run `ITINERARY_PREVIEW=1 npm run build` followed by `npm run preview`. The demo editor only runs on localhost.

Open http://localhost:5174/?demo=35-days#itinerary to try the date grid with 35 days and the hotel overview with five stays. Changes in this demo are saved separately from the regular local preview.

## Content

Use **Add day** to create a new itinerary date, or **Edit day** to change its title, notes, hotel, and activities. New days appear in date order. Use the up and down arrows to move individual activities, or choose **Sort by time** to order the whole day. To move an activity to another date, open it and choose its destination in the **Day** field. Use **Add hotel** in the Hotels section to make a new property available in the day editor's Hotel field. **Edit hotel** updates every day assigned to that property. Changes are shared when Supabase is configured. The local preview starts from `data.js` and stores edits in the browser.

The EDITION property, checkout date, and Roppongi afterparty venue start as unconfirmed. You can supply a Maps search or a direct HTTPS link. The NEEDS Shin-Yokohama wedding venue starts with its verified Google Maps place URL. Day selections can be linked directly, for example `/#dec-05`.

Hotel check-in and check-out use calendar dates, and the editor calculates nights when both are selected. Google Maps searches by hotel name by default. Use **Map search** to search for a different place or address, or paste a direct **Google Maps link**. **Delete hotel** clears its assignments from days. **Delete day** removes its activities. Both actions ask for confirmation.

The hotel overview lists stays by date. Open a hotel to see its notes, Google Maps link, and editing controls.

The calendar above the day's plan starts on Sunday and displays all trip weeks by default. **Show selected week** collapses the grid to the week of the selected day. The browser remembers the last calendar setting. The phone layout uses readable activity text and map/navigation controls at least 44 CSS pixels tall. iPhone safe-area insets are respected, and page zoom stays enabled. Below 600 CSS pixels, the daily hotel card stacks its details and map button with consistent left alignment.

## Phone app and offline use

The site is a PWA with a standalone manifest, Home Screen icons, Apple touch icon, and a service worker. On iPhone, open the production URL in Safari, then Share → Add to Home Screen → Add. Keep “Open as Web App” enabled if offered. The footer also provides installation help.

The shared app uses an internet connection to load the itinerary and verify editing access. The installable app caches its interface for offline launch. The localhost demo can also open its saved itinerary offline after “Saved for offline use” appears.

`npm run build` fingerprints the full app and generates a versioned `dist/sw.js`. A complete new cache replaces the previous one atomically; already-open pages reload once after an update. Normal `npm run dev` leaves offline caching off to avoid stale development previews. To test the demo PWA locally, run `ITINERARY_PREVIEW=1 npm run build` and `npm run preview`.

The build also preserves legacy icon paths and standard root Apple touch icon paths. These aliases all serve the approved tower PNG, so cached page metadata cannot point to a missing icon and cause an iOS monogram fallback.

## Build and future deployment

Run `npm run build` to create `dist/`. Run `npm run preview` to serve that output locally. Vercel uses framework “Other”, build command `npm run build`, and output directory `dist`. Anyone can view the itinerary from Supabase. Use **Sign in to edit** in the footer with an approved Google account to make changes.

### Connect a Supabase database

1. Apply the migrations to create and seed the itinerary. For local integration, use `supabase start` with Docker and Supabase CLI v3.
2. Add each approved Google email in the SQL editor. Keep the real addresses in the database:

   ```sql
   insert into private.itinerary_editors (trip_id, email)
   values ('tokyo-winter-2026', lower('<approved Google email>'))
   on conflict do nothing;
   ```

3. Configure Google as an OAuth provider in Supabase with the Google Web application client ID and secret. Register the Supabase callback URL in Google Cloud. Add the website root URL, including its trailing slash, to the Supabase redirect allowlist. For invite-only Google registration, configure the Supabase Before User Created hook to call `private.restrict_itinerary_google_signup`. First-time Google users need account creation enabled so the hook can approve them.
4. Export `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` and run `npm run dev` for local integration. Add the same variables to Vercel's build environment for deployment. The Google OAuth secret belongs in Supabase Auth.

The migrations enable public viewing of the shared trip. Supabase validates an approved, verified Google account for every change. The hosted Japan-2026 project uses `itinerary_private` for its itinerary permission list and helper functions. If another session saves while an editor is open, reopening the editor loads the latest plan.

Production: https://tr-japan-travel-plan.vercel.app

Vercel project: `tr-japan-travel-plan` in `js-studio3` (`prj_yxyXmovyXiOV90Gv2RdM5xPSLVem`). The local checkout is linked through the ignored `.vercel/project.json`. The first production deployment, `dpl_ACaozVxefCkDmQdDJmREVz7mk5d5`, was published from the reviewed local source using the Vercel connector on 13 November 2026. Git auto-deployment is not configured; future local edits require another deployment.

## Visual direction

Inspired by the full-width photography, simple typography and generous spacing of https://www.shapearchitects.co.nz/. The Tokyo winter hero is AI-generated editorial imagery, rather than a documentary photograph. See `docs/hero-prompt.md` for the generation prompt. DM Sans is bundled locally from Google Fonts under the SIL Open Font License (included in `assets/fonts/OFL-DM-Sans.txt`). Home Screen icons use the approved simplified Tokyo Tower artwork from `docs/icon-preview/tokyo-tower-v3.png`, preserving the charcoal background and off-white lines. New icon filenames refresh the manifest and Apple touch icon references.
