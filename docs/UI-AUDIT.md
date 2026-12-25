# UI audit and redesign

Audited 2026-12-24 from screenshots of the web dashboard and iPhone app (IMSA live from a stand-in
feed, NASCAR from last results and a replayed finale).

## What's wrong now

- **iPhone looks stock.** Lists of stacked grey text. A timing row is five lines of equal weight, so
  only about three cars fit on screen.
- **Nothing leads the eye.** Position, gap and time left are the same size as team names.
- **Classes blur together** in IMSA's "All" view; only the number badge tells them apart.
- **Detail screens are label and value lists**, with the car picture small and stints as text.
- **Off-season and empty screens are blank**, including five NASCAR web tabs.
- **Web is tidy but plain:** one long table, then a narrow weather block with empty space beside it.

## Direction: pit wall

Looks like a broadcast timing tower. Big condensed numerals, class color as structure rather than
decoration, one strong race header, little boxing. Light and dark follow the system. Navigation, tab
bar and system controls stay native. Color still means something: class, series or flag.

## Changes

| # | Change | Where |
| --- | --- | --- |
| 1 | Race header as a scoreboard: flag-colored band, large time or laps left, data age | Both |
| 2 | Timing tower: two-line rows, large position and gap, class edge, pinned cars lifted to the top | Both |
| 3 | Class section headers with each class's leader in "All" | Both |
| 4 | One number plate style everywhere (IMSA class colors, NASCAR number art) | Both |
| 5 | Car page hero: large picture, class color backdrop, key figures as big numbers | Both |
| 6 | Stints as a timeline bar, unknown stretches hatched | Both |
| 7 | Class battle shown as ahead, this car, behind | Both |
| 8 | Weather: large temperature, rain-chance bars, sunset on the timeline | Both |
| 9 | Schedule: next event with countdown on top, season as a timeline, sessions grouped by day | Both |
| 10 | Car and driver browsing as a picture grid | iPhone |
| 11 | Chase standings with points bars and the leader gap | Both |
| 12 | Off-season and empty screens: countdown to the next race and last winner | Both |
| 13 | Web layout: compact header, weather beside the table on wide screens, radio bar restyled | Web |
| 14 | Short highlight when a position changes, off with Reduce Motion | Both |

## Bug found during the audit

Switching the iPhone app from IMSA to Cup during a live race mixed old result rows with live rows,
out of order, until relaunch. Reproduce, then fix.

## Order

1. Timing screen (1 to 4) on iPhone and web, plus the bug. **Stop and get a reaction to the look.**
2. Car pages, stints and battles (5 to 7).
3. Schedule, weather, browsing (8 to 10).
4. Standings, empty states, web layout, motion (11 to 14).

`DESIGN.md` is updated as each step is agreed.

## Status (2026-12-25)

- Steps 1 and 2 are built on iPhone and web, with a Class / Overall order toggle. The bug is fixed.
- Still to tidy on the web car page: stint timeline colors should follow the driver as on iPhone, and
  the page leaves the right side of a wide screen empty.
- Steps 3 and 4 are not started. Nothing has had the independent review needed before a push.
