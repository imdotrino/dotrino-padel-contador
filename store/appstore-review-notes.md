# Notas para App Review — Dotrino Padel (iOS)

Texto del campo **Notes** de «App Review Information» en App Store Connect. Todavía no hay vídeo:
el repo no tiene `ReviewRecordingUITests`.

```
1. PURPOSE AND AUDIENCE
Dotrino Padel is a scoreboard and tournament organizer for padel players and clubs: tennis-style
scoring on the phone, and round-robin tournaments with courts, rounds and a table. Part of Dotrino,
open-source (MIT) apps built around the privacy of the user's data.

2. HOW TO ACCESS THE MAIN FEATURES
No sign-in is needed.
- "Score" tab: tap a team's half to add a point. "Undo", "Serve", "+ New", "Save". "Results" lists
  saved matches. "Options": "Match sets" and "Scoring mode" (Advantage, Double advantage, Golden
  point).
- "Tournament" tab: "+ New tournament", add players, pick partners, matchups, courts and length.
  "Matches" shows the rounds, "Table" the standings, "Rules" the scoring rules. A tournament match
  can be played on the scoreboard and its result goes back to the tournament.
- "Share live" (in a tournament) creates a read-only link for others to follow the matches and
  table. It needs a Dotrino profile (a key pair made on the phone; no email, no password).
- The button with two speech bubbles in the top bar opens "Share and feedback": our Discord, report
  a bug, share the app.

3. EXTERNAL SERVICES
- proxy.dotrino.com, our own open-source relay, only for "Share live". Each update is encrypted for
  each watcher and signed by the organizer.
- profile.dotrino.com, vault.dotrino.com and id.dotrino.com: our own profile pages.
Scores and tournaments stay on the phone. No third-party analytics, advertising, payment or AI
services. No tracking.

4. PAYMENTS
None. No in-app purchases, no subscriptions, no donations, and no links to any. The app only opens
our own profile pages inside it, and they show no payment options inside the app.

5. PERMISSIONS
- Camera: to scan the pairing QR code of the user's vault, from the profile menu.

6. REGIONAL DIFFERENCES
None. Same in every region, in Spanish and English.

7. REGULATED INDUSTRY / THIRD-PARTY MATERIAL
Not applicable. Not affiliated with any padel federation. All code is our own (MIT).
```
