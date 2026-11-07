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
