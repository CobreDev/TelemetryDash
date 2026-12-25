# iPhone Duo audit

Audited on the "iPhone Duo" simulator (iOS 27.2, built with Xcode 27.2), dark mode, against
[Preparing your app](https://developer.apple.com/iphone-duo/prepare/),
[Designing for iPhone Duo](https://developer.apple.com/design/human-interface-guidelines/designing-for-iphone-duo)
and the layout rules in [IMSA-IOS-PLAN.md](IMSA-IOS-PLAN.md). Timing and NASCAR data came from
stand-in feeds.

## Configurations

| Key | Configuration | How it was made | App area |
| --- | --- | --- | --- |
| O | Outer display, portrait | fold closed | 466 × 678 |
| OL | Outer display, both landscapes | fold closed, rotate | 678 × 466 |
| IL | Inner display, landscape | fold open | 951 × 669 |
| IP | Inner display, portrait | fold open, rotate | 669 × 951 |
| B | Half-open, vertical hinge (book) | fold half-open, landscape | 951 × 669 |
| T | Half-open, horizontal hinge (tabletop) | fold half-open, portrait | 669 × 951 |
| S | Split View, left and right | unfolded, swipe to a side | about half of IL |

Not produced: **tent** (the simulator has closed, half-open and open poses only), and Split View
with the display in portrait (rotating left Split View).

## Problems found

| # | Where | Problem |
| --- | --- | --- |
| 1 | IP, every list with rows | The list pane was 43% of the width (287 pt), so tower rows broke names letter by letter ("Fe-lipe Nasr"). |
| 2 | B → T, every tab | Rotating while half-open announced a keyboard with no height and never hid it. The app squeezed the top pane to nothing and left the lower half black, until relaunch. |
| 3 | OL, every screen with a race header; car page | The header or car hero filled the screen, leaving one row or none below it. |
| 4 | IP, narrow panes | Header details wrapped into a thin column ("Championship / Race / Updated 0 / sec ago"). |
| 5 | IL, IP, B, T, Schedule | With nothing chosen, half the display said "Choose a weekend". |
| 6 | IL, IP, B, T, NASCAR Schedule | With nothing chosen it said "Qualifying not posted", even with Chase standings to show. |
| 7 | IL, IP, B, T, NASCAR Timing | With no driver chosen, half the display was empty. |
| 8 | IL, IP, B, Cars and Drivers | Same, even with a pinned car. |
| 9 | IL, IP, B, T, IMSA idle | The list pane held only pinned cars, or nothing. |
| 10 | IMSA idle, everywhere | Always said "Last winner: Not known"; the app gets no IMSA results. |
| 11 | Fold, unfold, rotate | List scroll position reset when the layout changed. |
| 12 | Large text | The weather panel's rain line was cut off with "…". |

## Before the fixes

Numbers are the problems above.

| Screen | O | OL | IL | IP | B | T |
| --- | --- | --- | --- | --- | --- | --- |
| Timing, IMSA (class, overall) | OK | 3 | OK | 1, 4 | OK | 2 |
| Timing, IMSA idle | 10 | 3, 10 | 9, 10 | 1, 9, 10 | 9, 10 | 9, 10 |
| Timing, NASCAR (live, old, final) | OK | 3 | 7 | 1, 4, 7 | 7 | 2, 7 |
| Cars / Drivers grids, search | OK | OK | 8 | 8 | 8 | 2, 8 |
| Car and driver pages | OK | 3 | OK | OK | OK | 2 |
| Schedule, IMSA | OK | 3 | 5 | 4, 5 | 5 | 2, 5 |
| Schedule, NASCAR | OK | 3 | 6 | 6 | 6 | 2, 6 |
| Event, weather + radar, where to watch, Chase | OK | 3 | OK | OK | OK | 2 |
| Settings sheet, guide PDF sheet | OK | OK | OK | OK | OK | OK |

## Fixes

| # | Fix |
| --- | --- |
| 1 | The list pane on the flat inner display is at least 360 pt (up to 54% of the width). |
| 2 | A keyboard with no height no longer counts as a keyboard. |
| 3 | On a short display (outer landscape, and the top half in tabletop) the race header is lower, class filters and order share a line, car and driver heroes put the picture or name beside the number, and the Cars heading is one line. |
| 4 | Header details go under the big figure when there is no room beside it. |
| 5 | With nothing chosen, the second pane shows the next weekend. |
| 6 | With nothing chosen, NASCAR Schedule shows qualifying, else Chase standings, else says neither is there. |
| 7 | With nothing chosen, NASCAR Timing shows the leader. |
| 8 | Cars and Drivers show the first pinned one; with no pins they still ask you to choose. |
| 9 | Between IMSA sessions the second pane shows the next weekend (sessions, save, browse cars); pins and radio stay in the list. |
| 10 | The line is gone. |
| 11 | Lists return to the row they were on. |
| 12 | The rain line wraps. |

## After the fixes

| Screen | O | OL | IL | IP | B | T | S |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Timing, IMSA (class) | OK | OK | OK | OK | OK | OK | OK |
| Timing, IMSA idle | OK | OK | OK | OK | OK | OK | - |
| Timing, IMSA old timing | OK | OK | OK | OK | - | OK | - |
| Timing, NASCAR live (old) and final | OK | OK | OK | OK | OK | OK | OK (live) |
| Cars grid and search | OK | OK | OK | OK | OK | OK | OK (grid) |
| Drivers grid | OK | OK | OK | OK | OK | OK | - |
| Car page from Cars and from Timing, stints | OK | OK | OK | OK | OK | OK | - |
| Driver page | OK | OK | OK | OK | OK | OK | - |
| Schedule, IMSA | OK | OK | OK | OK | OK | OK | OK |
| Schedule, NASCAR (off-season, with sessions) | OK | OK | OK | OK | OK | OK | - |
| Event detail | OK | OK | OK | OK | OK | OK | - |
| Weather + radar, where to watch | OK | OK | OK | OK | OK | OK | - |
| Chase standings | OK | OK | OK | OK | OK | OK | - |
| Settings sheet, guide PDF sheet | OK | OK | OK | OK | OK | OK | - |

`-` means not looked at in that configuration.

- **Dark mode** was used throughout; light mode was checked on IMSA Timing.
- **Large text** (accessibility large) on IMSA Timing, IMSA Schedule and NASCAR Timing: nothing
  overlaps or is cut off, and everything scrolls. On the outer display in landscape the race header
  alone fills the screen.
- **Kept across fold, unfold and rotate:** tab, series, search text, selection, pushed detail, open
  Settings and PDF sheets, list position. Class filter and order choice are held outside the layout
  (order is also saved). A detail page scrolled down starts at its top again.

## Not verified

- Tent.
- Split View with the display in portrait, and Split View with large text.
- Keeping state while entering or leaving Split View (each Split View check started from a fresh
  launch).
- Overall order, class filters and the NASCAR qualifying list in every configuration (they use the
  same rows and pane layout as screens that were checked).
- VoiceOver, Reduce Motion, the inner camera's reserved region, Live Activities around the outer
  camera, radio playing across a fold.
- The physical iPhone Duo.
