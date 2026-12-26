# Stage 4: phone behavior and battery (by Jan 18)

Details the Stage 4 table in `AUDIT-FIX-PLAN.md` (approved December 25, 2026). Bug detail is in
`BUG-HUNT.md` and `AUDIT.md`. iPhone only (`ios/`), no new dependency, no new screen.

One builder (Sonnet 5.6 Medium) in its own worktree, using the one Simulator. Each item is
reproduced first (a failing test, or the same taps), then fixed and committed by group.

| Group | Item | What you'd see today | Plan | Done when |
| --- | --- | --- | --- | --- |
| Switching | NASCAR > Automatic | Does nothing with a car open in the second pane | Choosing it clears the open paths; a second-pane selection doesn't block following (`showHome`) | Works unfolded with a car open |
| Switching | `/home` | The phone asks which series to show even after you picked one | Don't ask while a series is picked | No request |
| Switching | D1 | Looking at NASCAR stops IMSA Radio | It keeps playing until you stop it, with a stop control always reachable | Switch both ways, still playing |
| Catch me up | P14 | Lock, then Control Center, loses the comparison; "Start over" can bring back old lines | Clear `left` and `leftAt` after a return; save a look for each series with timing; "Start over" clears old lines; correct the test that expected otherwise | Lock then Control Center keeps the comparison |
| Battery | Retries | Battles and widgets ask every 10 s with no signal or no session | `Battles.swift` backs off on failure; `Surfaces.swift` uses the store's live wait | No 10 s loop offline or between sessions |
| Battery | Old server address | A retired address is tried every 20 s for good | Try it every 5 minutes, and on return to the app. It is not given up on | One try per 5 minutes |
| Battery | P13 | Radar and polling keep working on a locked phone with the radio on; image caches grow | Loops stop when not on screen; cap the caches | Locked with radio: only radio and activity traffic |
| Radio | P9 | On a locked phone the radio may not come back after a signal gap | Background time from the first stall; Play and return to the app retry at once while stalled | Tests here; you confirm on the phone |
| Layout | P15 | Driver names squeezed out in a narrow pane | Stacked row chosen by available width | Names readable unfolded in half pane |
| Small | Saved data | Car pictures and the entry list are re-read often; finished venue maps re-download; saved NASCAR results aren't marked | Cache them; skip finished map files; mark saved results as saved | Tests or taps |

## Order

1. Build and test, group by group.
2. `npm test` if anything outside `ios/` changed; the full iOS tests once.
3. Simulator check of the screens that changed, folded and unfolded where it matters.
4. Opus review of this stage, plus the three fixes made after the Stage 3 review.
5. Update `BUG-HUNT.md`, `AUDIT.md`, `AUDIT-FIX-PLAN.md` and `DESIGN.md`.
6. Owner: install on the phone; check the radio after Airplane Mode while locked, and battery.
