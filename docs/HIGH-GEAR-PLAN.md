# High-gear plan: your files, the rest of the features, then hardening

Removed since: overnight mode with its wake-me alarm, and the scanner frequencies (December 25, 2026).

Written December 25, 2026, from the request to work at full strength until **Saturday December 26,
04:00 Eastern**. It adds to `BUILD-PLAN.md`; that file's rules still hold except the model choices
below, which apply until the window closes.

## Who does the work until Saturday 04:00

The extra spending goes on the **personal Claude account**. Codex is used sparingly, to protect
its limits.

| Job | Model | Effort |
| --- | --- | --- |
| Building (one iPhone builder, one web and server builder) | Claude Opus 5.6 | Extra high |
| Bug hunts, extra reviews, research and wave designs (several at once, read-only) | Claude Opus 5.6 | Extra high |
| Required outside review only, one per finished chunk | Codex Sol (GPT-6.2) | Medium |
| Test and build runs, merging | the main thread | |

After 04:00 the normal routing in `AGENTS.md` returns. Nothing is pushed or merged without a yes.

**Slowed down December 25, 18:06:** usage was going faster than expected. All extra helpers were
stopped. Work goes one builder at a time, with no extra hunts or designs, on the normal models.

## Order of work

### A. Close wave 7
Projected finish, championship standings, and the iPhone screens for battle finder, race preview,
recap, replay and My drivers. Merge, test, outside review, fix.

### B. Your two files

**B1. Scanner list (new feature).** *Built, then removed on Dec 25, 2026 along with the frequencies screen: the owner had no use for it.*
- A **Scanner** tab on the dashboard: your channels by bank; add, edit, remove; priority and
  lockout switches; import and export the CSV that Bearpaw 1.2.0 reads.
- The server keeps one list (`DATA_DIR/scanner/list.json`, never in git). Your CSV is the start.
- Warns about what the BC125AT or Bearpaw would refuse or silently change: a frequency out of
  range, a tag over 16 characters, two priority channels in a bank, a repeated channel number, and
  entered cars with no frequency.
- Says which channels you removed since the last export, because Bearpaw's CSV import adds and
  overwrites but never erases.
- On the iPhone, in the scanner sheet: your list, searchable by car number, saved for offline, and
  marked as yours (the published race control frequencies stay as they are).

Done when: your file imports and re-exports with the same 77 channels, Bearpaw's own import rules
accept every row, and the iPhone finds car 23 in Airplane Mode.

**B2. Venue map.**
- Your PDF is IMSA's **2026 team maps** (team parking, registration, spotter route, care center,
  pit lane), not a fan map. It goes in `DATA_DIR/imsa/maps/daytona-2026/`, never in git.
- The iPhone gets a contents list that jumps to a page, built from the page titles, and says 2026.

Done when: it opens in Airplane Mode after Save weekend and "Spotter route" opens its page.

### C. The rest of the master plan

| Wave | iPhone | Web and server |
| --- | --- | --- |
| 8 | Track map and "coming around" timer | Position estimates behind them |
| 9 | Race log, share cards, photo helper, Siri and car-screen radio controls | IndyCar, NASCAR series switching |
| 10 | Battery, scroll position and tidy-ups | Tidy-ups |

B1 and B2 go in alongside wave 8. IndyCar is dropped if its unofficial feed is not dependable.
Position estimates are always labelled as estimates.

### D. Hardening, with whatever time is left
1. Bug hunt over the whole branch, split into server, web, iPhone, by Claude.
2. A made-up and a recorded race run end to end: alerts, widgets, overnight wake, catch me up.
3. Weak signal and Airplane Mode pass on the saved weekend; server restart in mid-race.
4. Every screen looked at on iPhone and iPhone Duo, with large text.
5. Put the build on the phone, and check the Docker image that Unraid would build.

## Needs you

- **Phone:** connected and unlocked, to install (widgets need it; the current install stops
  opening January 1 at 11:25).
- **Push:** `race-features` has 59 commits that exist only on this Mac.
- **At the track:** try the alarm, widgets and Siri; merge to `main` before January 22.
- **Jan 15:** the 2027 spotter guide, map and fan schedule.

## Choices made here that you can change

- The scanner list is edited on the Mac (where Bearpaw is) and read-only on the iPhone.
- The scanner list lives on whichever server you use. Moving to Unraid is export, then import.
- The team maps are used as given and labelled 2026.
