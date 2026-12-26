# Next features (stages 8 to 11)

Drafted December 26, 2026. **Not approved and not started.** It covers what is left of
`RACE-FEATURES-PLAN.md` Phase 4 after stages 1 to 7. Sonnet builds, Haiku runs tests, Opus reviews.
No new dependency without asking. No invented data: a feature with no reliable source is dropped.

Already done: the car-screen radio controls (the standard play and stop controls; a full CarPlay app
needs a permission this signing can't get).

## Order

| Stage | Feature | When | Model | Waiting on |
| --- | --- | --- | --- | --- |
| 8 | Ask Siri where a car is | Can start now; in before Jan 18 or after the Rolex 24 | Sonnet | Owner: yes or no |
| 9 | Race log, share cards, photo helper | After the Rolex 24 | Sonnet | Owner: the three answers below |
| 10 | Track map and "coming around" timer | After the Roar (first recording to check against) | Opus for the estimate, Sonnet for screens | A recorded session |
| 11 | IndyCar | 2027 season, or dropped | Sonnet | A dependable feed |

## Stage 8: "Where's car 10?"

- A Siri and Shortcuts action on the iPhone: car number in, spoken answer out: position (in class
  for IMSA), gap ahead, last lap, and how old the data is.
- Works from the last answer the app has; says so when that is old or there is no session.
- **Unchecked:** whether Siri phrases work with the FlareStore re-signing. First step is a tiny test
  on the phone; if it fails, the action stays usable from the Shortcuts app or is dropped.

## Stage 9: race log, share cards, photo helper

| Part | Proposed default | Question |
| --- | --- | --- |
| Race log | Your own notes on the phone, each stamped with the time, lap and flag | Is that what you want, or an automatic record of the race? |
| Share card | One 4:5 picture of a pinned car: position, gap, stint, lap and time, no team art or logos (rules in `DESIGN.md`, "Cards") | What should the card show? |
| Photo helper | Unclear from the old plan. Guess: tells you when a pinned car is about to come past | What did you want it to do? |

"About to come past" needs stage 10's position estimate, so that version of the photo helper would
follow it.

## Stage 10: track map and timer

- The feeds give timing, not car positions. Positions would be estimated from when each car last
  crossed the line and its recent lap times, and labelled as estimates.
- Steps: record the Roar; check the estimate against those recordings; build only if it is close
  enough to be useful (agreed with the owner from a sample); then web and phone screens.
- Cars in the pits or under caution are the hard cases; they are shown without a position.

## Stage 11: IndyCar

Only an unofficial, undocumented feed exists. Recommendation: drop it unless you follow IndyCar.

## Smaller, after the Rolex 24

- Choose the NASCAR series on the web dashboard (the phone already can).
- Scroll position on the phone (`FOLLOW-UP-PLAN.md` stage 5; may be dropped).
- The second set of tidy-ups in `FOLLOW-UP-PLAN.md` stage 4; recheck which still apply.
