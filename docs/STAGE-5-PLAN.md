# Stage 5: confusing screens (IMSA items by Jan 18)

Details the Stage 5 table in `AUDIT-FIX-PLAN.md`. Branch `race-features`. Wording and layout only,
apart from the replay play button and two small server fields. No new dependency, no new screen.

Build order: A first (server and web, small), then B (iPhone) on top of it, one builder at a time.
Sonnet 5.6 builds, Haiku 5.5 runs tests, Opus 5.6 reviews.

## A: server and web

| Item | What you see today | Change | Done when |
| --- | --- | --- | --- |
| Chase after season | "Chase standings" and "Leader" after the last race | When the season has no race left: title "{year} final standings", leader reads "Champion"; standings answer gains `final` (web and server) | Test with a finished and an unfinished schedule |
| Car page data | NASCAR drivers have no team | `/drivers/follow` sends the team named in the driver's last official result | Test; no team stays empty |
| Timing results header | "Pts" (web), "POINTS" (phone) | "Race pts" | Screen check |
| Replay (web) | Opens before lap 1, no play button | Opens at lap 1; play and pause, stops at the end | Test of the first frame; browser check |
| My drivers note (web) | A long source list | One plain line that also says Follow and Pin differ | Screen check |

## B: iPhone

| Item | What you see today | Change | Done when |
| --- | --- | --- | --- |
| Timing buttons (D2) | Eight buttons, cut off, some open "Nothing on track" | With no session running and no saved finished race: hide them. They wrap instead of scrolling. Page headings match buttons and each page is titled by its button | Test of when they show; Simulator, folded and unfolded |
| Drivers tab car page | Number, name and pin only | Add last result, season points and place, team and next race | Simulator |
| Past sessions | "FINAL", looks tappable | "Finished", not dimmed like a button (the server may hold a recording, so it does not claim there is none) | Simulator |
| Venue map | "No map on this phone… data folder"; button always there | "No map for this track yet"; hide the button when the server has none and none is saved | Test of the rule; Simulator |
| Settings | Widget line gives no advice; vague connection line | Say what to do about widgets; say which server is connected; credit IMSA and NASCAR | Simulator |
| Catch me up, pinned car off-season | "Nothing to compare yet"; dashes | Show the next date (and last race when known); team name; hide empty timing columns | Simulator |
| Chase after season | "Chase", "Leader" | Use the server's title and `final` ("Champion"), also in Schedule | Test decoding old and new answers |
| IMSA schedule list | "22 WINDOW"; no years | "22–24"; year headings | Test of the range text; Simulator |
| My drivers note | Long source list | Same line as web | Simulator |
| Sport menu | NASCAR loses its checkmark; Automatic not shown | Keep the checkmark; show "Automatic" when it is | Simulator |
| Replay | Opens at lap 0; no play | Opens at lap 1; play and pause, stops at the end and off screen | Test of the first frame and the stop |
| IMSA Radio | Nothing shown while playing | "Live commentary" when a session is on; "No session on now" otherwise | Test of the wording |
| Subscribe in Calendar | A failure does nothing | Say it couldn't open Calendar | Owner tries on the phone |

## Not done, and why

- **2027 preview entry counts:** does not reproduce. They are IMSA's pre-event list for 2027, and
  the page already says so. No change.
- **"Nothing on air" from the stream itself:** the app can't tell silence from commentary. It says
  whether a session is on instead.

## Finish

1. `npm test`, `npm run build`, iOS tests once.
2. Simulator walk folded and unfolded; browser check of the web changes.
3. Opus review, fix, update `AUDIT.md`, `AUDIT-FIX-PLAN.md`, `DESIGN.md`.
4. Owner: install on the phone, look, try Subscribe; approve any push.
