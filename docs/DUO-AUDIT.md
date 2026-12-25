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

## Results

Filled in after the fixes; see the matrix below.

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

Split View (S): one column on both sides, no problems found.

Kept across changes before any fix: tab, series, search text, class filter, order choice,
selection, pushed detail, open Settings and PDF sheets.
