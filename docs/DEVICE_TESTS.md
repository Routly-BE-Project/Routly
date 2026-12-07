# Routly — on-device tests

Run on a real Android phone with the current dev build, signed in, location on, in Pune
(or with a mock location in Pune) unless a step says otherwise. "Close mode" = long-press
the power button with Routly set as the default digital assistant. "Locked" = screen off,
then on, lock screen showing.

Each step: **action → expected result**, then tick the box.

---

## Phase 1 — Close mode uses in-app AI Mode

### Voice cases (close mode, phone locked)

Tap the mic and say the phrase.

- [ ] "Hinjewadi jaana hai sabse sasta" → "Understanding your request…", then "To Hinjewadi" with up to 3 routes ranked **cheapest** first.
- [ ] "मुझे स्वारगेट जाना है" → "To Swargate" with routes (no "No place found").
- [ ] "fastest to Pimpri Colony" → "To Pimpri Colony", routes ranked **fastest** first.
- [ ] "Shivajinagar metro station" → goes straight to the metro station (no chips).
- [ ] "hinjawadi" (misspelt) → either goes to Hinjewadi or shows up to 3 tap chips ("Which one?"); tapping a chip shows its routes. Never a wrong place silently.
- [ ] Tap a route card while locked → the phone asks to unlock; after unlocking Routly opens on that route in Routes.
- [ ] Cancel the unlock prompt → stays on the overlay.

### Origin notice

- [ ] Say "Kothrud to Swargate" → routes to Swargate, and the line "Starting from your current location" appears above the results.
- [ ] Say "Swargate" → no "Starting from your current location" line.

### Saved-place words (close mode)

- [ ] Say "take me home" → "Unlock to use your saved places" + **Open Routly**; no place search or chips.
- [ ] Say "mujhe ghar jaana hai" → same message.
- [ ] Say "मुझे घर जाना है" → same message.
- [ ] Say "office jaana hai" → same message.
- [ ] Say "Passport Office" → **not** the saved-place message: searches and shows Passport Office (or chips).
- [ ] On the saved-place message tap **Open Routly** (locked) → unlock prompt; after unlocking, Home opens with the AI Mode box prefilled with what you said, sheet expanded.

### Offline and signed out

- [ ] Airplane mode on, open close mode → "No internet connection. Routly needs it to find routes." + **Open Routly** (no endless spinner).
- [ ] Airplane mode on, type "Swargate" and submit → same message.
- [ ] Sign out of Routly, lock the phone, open close mode → only "Routly", "Sign in to Routly to ask for routes." and **Open Routly**; no text box, no mic, no routes or place names.
- [ ] Tap **Open Routly** there → unlock prompt, then the sign-in screen.

### Hindi offline speech tip (in the app, not close mode)

- [ ] On Android 13+ with Google's on-device English (India) speech installed and Hindi **not** installed: open Home → tip "Install Hindi offline speech for better Hindi recognition" above AI Mode.
- [ ] Tap **Open speech settings** → Android's Hindi download dialog (or voice input settings); the tip is gone.
- [ ] Restart the app → the tip does not come back.
- [ ] Fresh install, tap ✕ on the tip, restart → it does not come back.
- [ ] Phone with Hindi offline speech installed (or Android 12 and older) → no tip.
- [ ] Close mode never shows the tip.

### Close-mode timeouts

- [ ] Slow network (Developer options → network throttling, or a weak signal) and ask "Swargate": the overlay never spins forever. Within ~7 s it answers from the keyword parser or the AI; a stuck Places search shows "Couldn't find that place." + **Open Routly** within ~5 s more.
- [ ] Place details slow (same throttle, tap a chip) → within ~5 s "Couldn't load that place." + **Open Routly**; Open Routly unlocks and opens Home with that place name in AI Mode.
- [ ] Routes slow (throttle after picking a place) → within ~12 s "Routes are taking too long." + **Open Routly**; no routes appear afterwards in the overlay. Open Routly unlocks and opens Routes for that destination, recalculating.
- [ ] Close the overlay (swipe down) while it is loading → it closes at once; reopening starts clean.

---

## Phase 2 — About this place

### Entry points

- [ ] Home → type "Vaishali" in To → each suggestion row has an ⓘ button on the right; tapping the row (not ⓘ) still picks the place as before.
- [ ] Tap ⓘ on a suggestion → the keyboard closes and the "About this place" sheet slides up for that place.
- [ ] Pick a destination → on Routes, "ⓘ About <name>" shows under the search card → tap → sheet for that place.
- [ ] In-app AI Mode: "sabse sasta Swargate" → Routes opens → "About Swargate" link → sheet.
- [ ] On Routes, tap a route card to expand it → "About <destination>" above **Start** → sheet.
- [ ] Destination set from a dropped pin / saved place with no Google id → no About link (nothing broken).
- [ ] Close mode, **locked**: ask for "Swargate" → results header shows **About** next to **Change** → tap → unlock prompt; **no sheet appears on the lock screen**.
- [ ] After unlocking → Routly opens on Routes and the sheet opens for Swargate.
- [ ] Cancel the unlock prompt → stays on the overlay, no sheet.
- [ ] Close mode, unlocked: **About** → no unlock prompt, the overlay closes, Routes + sheet open.

### Sheet content

- [ ] Shows the name, address, rating with count ("4.1 ★ (12,345)"), "Open now / Closed now · <today's hours>", phone, website.
- [ ] Tap the hours line ("All week") → all 7 days appear; tap again ("Less") → they hide.
- [ ] Tap the phone number → the dialer opens with the number filled in.
- [ ] Tap the website → the browser opens the site.
- [ ] Up to 2 photos appear a moment **after** the sheet has slid in (grey boxes first); each has "Photo: <author>" underneath; tapping the author opens their Google Maps profile.
- [ ] "Google Maps" attribution text is visible at the bottom of the sheet.
- [ ] A place with no phone / website / hours (e.g. a bus stop or road) → those rows are simply absent; no "N/A" or blank labels.
- [ ] **Open in Google Maps** → the Google Maps app opens on that exact place.
- [ ] Uninstall/disable Google Maps, tap **Open in Google Maps** → opens in the browser or another maps app (geo: pin with the name).
- [ ] **Search on Google** → browser Google search for "<name> <address>".
- [ ] Close by ✕, by tapping the dimmed area, and by the Back button → each closes the sheet.

### Loading, errors, cost

- [ ] On a slow network → a grey skeleton shows while details load.
- [ ] Airplane mode, open a sheet for a new place → "You're offline. Connect to the internet…" + **Retry**; turn airplane mode off, tap **Retry** → details load.
- [ ] Open the same place's sheet twice in one session → the second open is instant (no skeleton).
- [ ] Kill and restart the app, open the same place → it loads again (skeleton briefly): nothing was kept between sessions.
- [ ] Scroll a long suggestion list without opening any sheet → no Place Details calls (check Google Cloud console → Places API metrics, or the dev log).

---

## Phase 3 — Multiple stops

Before testing: deploy the updated `parse-trip` function (AI Mode stops) and apply the
`route_requests.stops` migration. Both are optional for the planner itself, which works without them.

### Planner

- [ ] Routes → under the search card tap **+ Add stop** → a "Stop 1" field appears between From and To with ↑ ↓ ✕, and the cursor is ready to search.
- [ ] With Stop 1 empty → red "Pick a place for stop 1 to find routes." and **no** routes load (the list doesn't refresh).
- [ ] Type "Deccan" in Stop 1 → the same suggestions as To (with ⓘ); pick one → the message disappears and routes load.
- [ ] Add Stop 2 and Stop 3 → **+ Add stop** disappears after 3 stops.
- [ ] Leave Stop 2 empty with Stops 1 and 3 picked → "Pick a place for stop 2 to find routes."
- [ ] Tap ↓ on Stop 1 → it swaps with Stop 2 and routes reload; ↑ is greyed out on the first stop and ↓ on the last.
- [ ] Tap ✕ on a stop → it's removed, the others renumber, and routes reload.
- [ ] Saved places (Home / Work) can be picked for a stop from the saved list.
- [ ] Swap (⇅) with stops → From and To swap and the stops reverse order.

### Results

- [ ] 1 stop (e.g. Kothrud → Deccan → Swargate) → up to 10 options: direct **Auto / Cab / (your car or scooty) / Walk** through the stop, plus combinations like "Metro → Auto", "Bus → Bus".
- [ ] No "Cab → Cab" card when a direct "Cab" through the stop is shown.
- [ ] Combinations don't include your own car / scooty for just one part.
- [ ] Expand a combined route → the steps show a highlighted "Stop 1 · Deccan — Arrive 10:42 AM" row between the segments; if the next bus/metro leaves later, "· wait N min".
- [ ] Expand a direct Cab route with 2 stops → 3 legs, with "Stop 1" and "Stop 2" rows between them, each with an arrival time.
- [ ] The map shows numbered stop pins (1, 2, 3) with their names, plus the destination pin; the camera frames all of them.
- [ ] Change priority (Fastest / Cheapest / …) → the list re-ranks without reloading.
- [ ] Pick a stop far outside Pune transit (or late at night) where a segment has no bus/metro/auto → either the direct options show with the banner "No route found from <A> to <B> by bus, metro or auto…", or, if nothing at all is found, "No route found from <A> to <B>" with Retry (no empty list).
- [ ] **Start** on a multi-stop route → navigation follows all legs in order.
- [ ] Dev build, Metro log: each stops search prints `[routing] stops search (N stops): X Google calls, Y trips`.

### AI Mode (after deploying parse-trip)

- [ ] "Swargate via Deccan" → Routes with Stop 1 = Deccan, To = Swargate.
- [ ] "FC Road then Deccan then Swargate" → Stops: FC Road, Deccan; To: Swargate.
- [ ] "Shivajinagar hote hue Hinjewadi jaana hai" → Stop: Shivajinagar; To: Hinjewadi.
- [ ] "pehle Kothrud phir Baner" → Stop: Kothrud; To: Baner.
- [ ] "स्वारगेट से होते हुए हडपसर" → Stop: Swargate; To: Hadapsar.
- [ ] **Before deploying** (old function): "Swargate via Deccan" still plans to Swargate (without the stop), no error.
- [ ] Airplane mode, then off with the AI unreachable (keyword fallback): "to Swargate via Deccan" → Stop Deccan, To Swargate.

### Close mode

- [ ] Locked, say "Deccan then Swargate" → "To Swargate via Deccan" with routes; the expanded route shows the stop with an arrival time.
- [ ] Say "via Phoenix to Swargate" (ambiguous stop) → "Which one for stop 1?" chips; tap one → then Swargate resolves and routes show.
- [ ] Say "pehle ghar phir Swargate" → "Unlock to use your saved places" + **Open Routly** (no search).
- [ ] Say "Swargate via office" → same saved-places message.

### Logging (after applying the migration)

- [ ] Do a search with 2 stops, then in Supabase → `route_requests` → the newest row has `stops` = `[{name, place_id, lat, lng, order: 1}, {…, order: 2}]`.
- [ ] A search without stops → `stops` = `[]`.
- [ ] **Before applying the migration**: searches still log rows (without stops); nothing is lost.

---

## Phase 4 — Fuel and EV stations (Home map)

Needs a build from this branch (the preview build from 22 Oct predates it).

### Chips and markers

- [ ] Home → tap **Fuel** → chips Petrol / Diesel / CNG / EV appear under the top bar; the one(s) for your saved vehicle are preselected (electric → EV, otherwise Petrol).
- [ ] Markers appear within ~1 s; the note reads "N stations nearby". Petrol orange, Diesel grey, CNG green, EV blue.
- [ ] Markers with a **dashed** border are from the text-search fallback ("unverified").
- [ ] Toggle chips on and off quickly (5–6 taps) → markers update, no duplicate or stuck markers, no red error screen.
- [ ] Pan the map less than 500 m → no new search; pan ~1 km and wait → markers refresh after ~1 s.
- [ ] Turn **Fuel** off → all station markers disappear.

### About sheet

- [ ] Tap a Petrol marker → About sheet: name, address, the fuel types; unverified stations say so.
- [ ] Tap an EV marker → connector types and count, or "Charger types not listed by Google."
- [ ] **Navigate here** → Routes screen with that station as the destination. **Open in Google Maps** opens Maps.

## Phase 5 — AI ride booking assistant

Assisted, not automated: Routly never books or reads prices from other apps. Never tap
Confirm / Book in Uber, Ola or Rapido during tests.

### Asking

- [ ] AI Mode: "book rickshaw cheapest to Talegaon" → the sheet "Book an auto to Talegaon Dabhade" opens, with the yellow **Demo** note "Fares are estimates; final price shown in the booking app."
- [ ] Rows show "Estimated ₹X–₹Y" for Uber, Ola and Rapido; the Recommended card has a one-line reason; "From your location · N km · about M min ride".
- [ ] Switch **Auto / Bike taxi / Cab** → estimates recalculate. Switch **Cheapest / Fastest pickup** → the order changes; the Fastest reason says "typical, not live".
- [ ] "bike taxi bulao to Wakad" → Bike taxi preselected. "cheapest auto route to Baner" (no booking word) → normal Routes screen, not the ride sheet.
- [ ] Gibberish destination ("book cab to qwxz") → "Couldn’t find …" message, no crash.

### Hand-off (apps installed and signed in)

- [ ] **Open Uber** → Uber opens with the drop already filled in (pickup = your location).
- [ ] **Open Ola** → toast "Destination copied — paste in Ola"; Ola opens at "Enter destination"; long-press → Paste works.
- [ ] **Open Rapido** → toast "Destination copied — paste in Rapido"; Rapido opens on its home; tap "Where do you want to go?" → Paste works.
- [ ] Uninstall (or on a phone without) Rapido → **Open Rapido** opens its Play Store page, destination still copied.

### Close mode

- [ ] Locked, say "book an auto to Talegaon" → "Unlock to compare Uber, Ola and Rapido to Talegaon" + **Open Routly** (nothing is searched on the lock screen).
- [ ] Tap **Open Routly** and unlock → Home opens with the ride sheet for Talegaon.

### Logging

- [ ] After an **Open …** tap, Supabase → `ride_handoffs` → newest row: provider, method (`app_link` / `web_link` / `store_copy`), ride_class, priority, distance_km, the estimates shown and the recommended provider.
- [ ] With "Learn from my trips" off → the row's `request.text` is null.
