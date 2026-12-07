# Routly Close Mode — Design Spec

Visual reference: `close-mode-preview.html` (open in a browser). Three screens, 390×844 phone frame.
This is a UI rebuild of the existing close-mode overlay. Reuse the existing overlay module,
`parse-trip` edge function, `src/constants/rideFares.ts`, ride hand-off code and `ride_handoffs` logging.

## 1. Trigger

| Action | Behaviour |
|---|---|
| Short press power | Normal Android (screen off/on). Routly does nothing. |
| Hold power (~0.5 s) | Opens the Routly overlay (Routly set as default digital assistant). Works over the lock screen and over any app. |
| Overlay opens | Already listening (mic on, Hindi + English). |
| Close | Tap outside the panel, swipe the panel down, press Back, or say "cancel". |

## 2. What the user can say (examples)

- "Book rickshaw cheapest near me to Talegaon"
- "Fastest way to Swargate"
- "Metro to Hinjewadi via Wakad"
- "Shivajinagar hote hue Hinjewadi jaana hai"
- "Cab to Pune station, least walking"

## 3. Screens

### Screen 1 — Listening
- Background: whatever is on screen (lock screen in the mock), dimmed with a dark scrim (~45%).
- Bottom panel: floating, 10 px side margin, 16 px bottom margin, radius 30, 2 px animated gradient border
  (teal `#3FD3B4` → blue `#4C8DFF` → violet `#A970FF`), slow pulse (2.4 s). Panel fill `rgba(16,20,30,.96)`.
- Header: Routly "R" badge + "Routly", right side green dot + "Listening".
- Title: "Ask Routly — where to?" (26 px, semibold).
- Live transcript under the title, with a teal caret.
- Waveform: 16 bars in the three gradient colours, animated with voice level.
- Suggestion chips: "Cheapest auto to Talegaon", "Metro to Swargate", "Home" (lock icon — saved places need unlock).
- Bottom row: keyboard button (type instead), hint "Tap outside or swipe down to close", big gradient mic button (60 px, glow).

### Screen 2 — Answer card + Best pick
- Same panel. Header shows the user's query in quotes.
- Title: one-line answer, e.g. "Here's your cheapest auto to Talegaon".
- Trip box (radius 20, `#18202D`): FROM (Your location) → TO (place full name), chips: mode, distance, ETA, priority.
- **Best Pick card**: gradient-bordered, "BEST PICK" badge + "Cheapest of 3", provider + mode, estimated fare,
  one-line reason, full-width gradient button "Book with <Provider>". Tapping anywhere on the card = book.
- Two alternatives as rows (provider, pickup ETA, fare). Tapping one makes it the Best Pick.
- Footer: "Fares are estimates" + "Open in Routly" link.
- Ranking follows the spoken priority (cheapest / fastest pickup). Fares come from `rideFares.ts`.

### Screen 3 — Unlock → hand-off
- If locked: top card "Unlock to book — Routly never books from the lock screen." Trigger the system unlock prompt.
- After unlock, panel title "Opening <Provider>…" with a checklist:
  1. ✓ Pickup: your location — sent to the app
  2. ✓ Destination copied — paste in "Where to?" (Ola/Rapido); prefilled for Uber
  3. ○ Pick Auto, confirm and pay — done by the user in the provider app
  4. ✓ Trip logged in Routly
- Note box: "You confirm the ride and pay inside <Provider>. Routly opens the app and fills what it can."
- Buttons: Back, Open <Provider> (gradient). Auto-open after ~1 s is fine.

## 4. Rules
- Booking is a hand-off only: open the provider app with pickup/drop prefilled (Uber deep link) or destination
  copied to clipboard with toast (Ola, Rapido). Never automate taps inside third-party apps (no AccessibilityService).
- Never show saved places (home, office, ghar) or book on the lock screen — require unlock.
- Signed out: panel shows only a sign-in message.
- Timeouts: AI parse 7 s → keyword parser fallback; place search 5 s; place details 5 s; routes 12 s.
  Each shows a clear message + "Open Routly".
- Non-booking queries ("fastest way to Swargate") use Screen 2 with the top 3 routes instead of ride providers;
  Best Pick button = "Start in Routly".

## 5. Tokens
| Token | Value |
|---|---|
| Background | `#0B1220` |
| Panel | `rgba(16,20,30,.96)` |
| Surface | `#18202D`, border `#2A3647` |
| Text | `#F2F5F7`, secondary `#9AA7B6` / `#8794A3` |
| Brand teal | `#0A7468` (badge), accent `#3FD3B4` |
| Gradient | `#3FD3B4` → `#4C8DFF` → `#A970FF` |
| Font | Inter 400/500/600/700 |
| Radii | panel 30, cards 20–22, chips 12–18, buttons 23–30 (pill) |
| Touch targets | ≥ 44 px |
