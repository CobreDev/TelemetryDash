# Stage 3: right numbers and weak signal (by Jan 14)

Details the Stage 3 tables in `AUDIT-FIX-PLAN.md` (approved December 25, 2026). Bug detail is in
`BUG-HUNT.md`. No new dependency, no new screen.

## Rules for both builders

- Reproduce each item first with a failing test, then fix it. An item that doesn't reproduce is
  reported as such, not "fixed". Items marked (?) are unconfirmed.
- Smallest change that solves it. Commit per fix group, no AI attribution, no push.
- Server answers only gain optional fields, so an older iPhone app keeps working.
- Don't edit `docs/`. Report the wording `DESIGN.md` needs; it is added when the work is combined.
- Builder A changes `server/` and `src/`, except guide files. Builder B changes `ios/`, plus
  `server/sources/guides.ts`, its route and its test if P5 or P6 need them.

## A: web and server (Sonnet 5.6 Medium)

| Item | What you'd see today | Plan | Done when |
| --- | --- | --- | --- |
| S8 | A partial board invents a class leader and gaps (such as 325 laps) | Class leader only with an explicit P1 and unbroken class positions; a missing lap count stays unknown, never 0 (`data/imsa/live.ts`, `ImsaLive.tsx`, `ImsaStints.tsx`) | A partial board shows no invented leader or gap |
| S9 | One bad "8" in the feed shows as "5 pit stops" | Table, car page and catch-up all use the tracker's checked count (`ImsaLive.tsx`, `ImsaDashboard.tsx`, `catchUp.ts`) | One bad "8" doesn't show anywhere |
| S10 | Opening mid-race, a reset to zero erases seven stops | The reset limit starts at the first count seen; a drop of several stops is rejected (`stints.ts`) | 7 stops stay 7; a genuine new session still starts at 0 |
| S11 | A final board with no lap count leaves a one-frame replay | Keep the last good leader lap; an incomplete update never deletes frames (`replay.ts`) | 50 frames stay 50 |
| S7 (?) | A stuck feed stays "live" for ever and adds driving time | Without cache headers, compare the bodies and keep the time of the last real change (`server/sources/imsaLive.ts`) | Repeated identical answers age; a changed one is live again |
| S20 | Empty forecast data reads "0°F, no rain expected" | Check the answer, keep the last good forecast with its age, otherwise say unavailable (`server/sources/weather.ts`, `data/weather.ts` and its web card) | No "NaN°F" or "0°F" from missing data |

## B: iPhone (Sonnet 5.6 Medium)

| Item | What you'd see today | Plan | Done when |
| --- | --- | --- | --- |
| P2 | On weak signal old IMSA timing looks current and can ring the alarm | Age an answer from when it was asked; drop very late ones | A delayed answer shows its real age |
| P10 | Relaunching offline after the finish loses the checkered flag | Save the merged final result with its flag | Offline relaunch keeps checkered |
| P4 | A slow Save weekend puts older timing over newer and rings twice | Before installing each part, keep whichever is newer | Slow-save test keeps the newer |
| P8 | An unsent "alerts off" goes to whichever server is set next | Keep a pending change with its server; turn the old one off on a change | Server-switch test |
| P5 | Updating the guide while the server can't read it wipes the good one | Refuse an empty list or unreadable files, on the phone and in `guides.ts` | The good guide survives |
| P6 (?) | A resumed guide download mixes two editions | Include the guide revision or ETag in the resume identity | A mixed-edition resume starts over |
| P12 | A guide update leaves old drivers, teams and classes | Rebuild rosters on guide save or removal; group running cars by live class | Names update at once |
| Save weekend (?) | On a trickling connection it gives up before saving the schedule | No 30-second total limit on its first steps | A trickling download still saves the schedule |

## Order

1. A and B build at the same time, each in its own worktree. Only B uses the Simulator.
2. Combine, then `npm test`, `npm run build` and the iOS tests once. Update `BUG-HUNT.md`,
   `AUDIT.md`, `AUDIT-FIX-PLAN.md` and `DESIGN.md`.
3. A browser check and a Simulator check of the changed screens.
4. Opus review of this stage.
5. Owner: install on the phone; approve any push.
