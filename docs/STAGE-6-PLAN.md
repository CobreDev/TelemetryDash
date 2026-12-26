# Stage 6: NASCAR problems (by mid-February)

Details the Stage 6 table in `AUDIT-FIX-PLAN.md`. Branch `race-features`. Started December 26, 2026
at the owner's request, ahead of its "after the Rolex 24" slot. No new dependency, no new screen.
Each bug is reproduced with a failing test first. One builder, in order; an Opus review at the end.

NASCAR is off until February, so nothing here can be checked against a live session before then.

| Order | Item | What you could see today | Change | Done when |
| --- | --- | --- | --- | --- |
| 1 | Stage break | A red flag during a stage break reads "End of stage" | Red wins (`paceRankings.model.ts`); web, phone and widgets all follow | Test |
| 2 | P11 | A finished race says Live, 0 laps to go, until NASCAR posts results | The server marks a race that has run its distance as final; web and phone read it | Server test (the phone already shows the server's final) |
| 3 | N4 (?) | A rain-shortened race never says Final | A checkered flag, at least one lap run, then 10 quiet minutes is the finish | Test with a fake clock |
| 4 | S13 | A half-written lap file lists the runner-up as the winner | Order the finish from every classified result, including cars the lap file lacks | Test with a partial file |
| 5 | S12 | The header keeps an old green under a fresh "Live" | Header follows the session's current flag; a view that stops refreshing is called out of date on its own | Tests |
| 6 | N3 | On weak signal a late answer replaces a newer one and looks fresh | 10 s limit, late answers dropped, time on the way counted in the age | Tests |
| 7 | S22 | Times are an hour off right around a clock change | Take the Eastern offset at the converted moment | Test on both change dates |
| 8 | S21 | A resumed guide download can splice two versions | Resume only when the file's ETag matches | Test |

(?) NASCAR's checkered code (9) has not been seen in a recorded session, so N4 stays unconfirmed
until a February race.

## Finish

1. `npm test`, `npm run build`. The phone app is unchanged, so no iOS build.
2. Opus review, fix, then update `BUG-HUNT.md`, `AUDIT.md`, `AUDIT-FIX-PLAN.md` and `DESIGN.md`.
3. To watch in February: whether NASCAR raises the lap count for overtime before the leader reaches
   the old one. If not, a race could read Final for a moment.
4. Owner: install on the phone and approve any push. In February, watch a practice and a race: the
   header flag, a stage break, the finish.

## After stage 6 (not started, not planned in detail)

| What | Notes before planning it |
| --- | --- |
| Stage 7: tidy-ups | Listed in `AUDIT-FIX-PLAN.md`. Nothing visible; after the Rolex 24 |
| Track map and "coming around" timer | Needs a position source checked against a recorded race |
| Race log, share cards, photo helper | Needs the owner's say on what a share card shows |
| Siri and car-screen radio controls | Car-screen support needs Apple's permission for the app; check first |
| IndyCar | Only an unofficial feed; may be dropped |
