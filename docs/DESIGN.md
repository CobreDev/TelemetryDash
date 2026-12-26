# TelemetryDash design

How TelemetryDash looks and behaves, and what every number on it means. When a decision changes,
change it here in the same commit.

## Scope

A live race dashboard for NASCAR (Cup, O'Reilly Auto Parts, Craftsman Truck) and IMSA WeatherTech,
self-hosted as one Docker container and used on desktop and phone. Its versioned JSON API
(`/api/v1`) also feeds the iPhone app.

- Series differ only by their **series profile** (`src/series/profiles.ts`); views never branch on a
  series id. IMSA's multi-class views are separate; IndyCar would need a profile.
- Shareable image cards were the original second output. They aren't built; see
  [Cards](#cards-not-built).

## Principles

1. **Numbers first.** Times, gaps and positions are the most legible things on screen.
2. **Always say when and from where.** Every view shows where the race is (stage, laps to go) and
   the state (Live, Upcoming, Final).
3. **Explain modeled numbers once.** Pace, estimated fuel, projected finish, points as they
   run and inferred penalties each carry one short footnote. Nothing else gets a footnote.
4. **Live data only, never invented.** Views show NASCAR's data or say there is none.
5. **No look-ahead.** Calculations use only what was known at the current lap, so a finished race
   reads the same as it did live.
6. **Same structure everywhere.** The top bar, tabs and card layout don't move between series.
7. **Works on a phone.** Checked at 375 px: the page never scrolls sideways; wide tables scroll in
   their card.

## Visual system

The interface follows the **Hairline** design system (https://claude.ai/artifact/8Vx2vTRG3Na2EPrMnW6sX9):
ink on warm paper, sections separated by a single rule instead of boxes, sentence case, tabular
figures, one system font, light and dark following the system setting. Color beyond ink and paper
is this product's identity and status colors below, which Hairline leaves to the product.

Timing views take a **pit wall** direction on top of it: a broadcast timing tower with one strong
race header, very large numerals, class color as structure, and little boxing. The web dashboard
carries that look to every screen. See [Pit wall](#pit-wall-timing-views). Navigation and controls
stay as they are.

### Color

Hairline tokens (`src/tokens/tokens.ts`, checked by `tokens.test.ts`):

| Token | Light | Dark | Use |
| --- | --- | --- | --- |
| `bg` | #f6f5f1 | #0f0f0e | The page; sections sit directly on it |
| `surface-1` | #ffffff | #181817 | Controls, chips, tooltips |
| `surface-2` | #efeee9 | #222220 | Hover and picked rows, bar tracks |
| `border` | #dcdad2 | #2f2e2b | Section rules, header rules, control borders |
| `grid` | #e9e7e0 | #262624 | Row rules, chart gridlines |
| `text-primary` / `text-secondary` / `text-muted` | #161614 / #55534d / #6d6b64 | #ecebe6 / #bdbbb2 / #8f8d85 | Ink in three strengths (all 4.5:1 on every surface) |
| `good` / `danger` | #17773a / #b8322a | #4cbf6b / #e66767 | Gains and best values / losses, errors, short on fuel |
| `focus` | #2a78d6 | #5598e7 | Keyboard focus only |

Product colors, the same in both themes:

- **Series branding:** the top bar takes the series color (`brand.dashboard`), with three
  stripes under it; the stripe in the bar's hue uses the exact bar color, and bar text meets 4.5:1.
  The series color (`--series`, `accent.light` or `accent.dark` by theme) fills the Chase grid's
  win chips, the next-up panel's band and a winner's edge, and is never the color of a number.
- **Flags** (header icon, lap bar, race control dots): green #2BB34B, yellow #FFD100, red #E4002B,
  white, and checkered as a pattern; stage ends use NASCAR's stage flags. The live dot and the
  Strategy current-lap line use the flag red.
- **Chase drivers:** a faint yellow row tint, `rgba(255, 209, 0, 0.09)`.
- **Stint bars (NASCAR):** start #4A5160, four tires #2F7FE0, two tires #D07A1A, fuel only #8A5CF0.
  The same swatch marks each pit stop's service.
- **Driver colors (IMSA stint timeline):** #1A6BBF, #AD5C0A, #7345BF, #08786E, #B32973, #6B543D, the
  same in both themes and each 4.5:1 under white; an unnamed driver is #616161.
- **Chart lines** (Compare, Chase), one per driver in slot order, from the light or dark set in
  `tokens.ts`. A driver keeps its slot while selected.

### Type

One family, Stainless (purchased and licensed, in `public/fonts`), falling back to the system UI
face. Hierarchy comes from size and weight: Hairline's weights map onto the three files (up to 549
Regular, 550–849 Bold, 850 and up Black), so nothing is synthesized. The fonts are preloaded with
`font-display: block`, so text never swaps faces.

| Role | Size / weight |
| --- | --- |
| Section titles | 22 / 900, Stainless (IMSA 20) |
| Race name in the bar | 19 / 700 |
| Headline figures (Chase summary) | 30 / 900, tabular (26 on phones) |
| Countdown | 60–96 / 900, tabular |
| Body, table cells | 15, tables 14 |
| Driver name (outside the timing tower) | first name in `text-secondary`, last name 600 |
| Scoreboard: time or laps left | 56–96 (IMSA), 54 (NASCAR) / 900, tabular |
| Tower: position, gap | 24 / 900, 18 / 700, tabular |
| Labels, notes | 13 / 500 |
| Table headers, chart axes, legends | 12 / 500, `text-muted` |

- The timing tower and scoreboards are set in Stainless on every view, IMSA's included (the rest of
  the IMSA view keeps its webfont).
- Sentence case everywhere, including table headers and names. No uppercase labels, no italics.
- Every number that lines up with another uses tabular numerals.

### Shape

Radii 3 px (tags, swatches), 6 px (controls, chips, tooltips); no pills, no rounded cards. The only
shadow is on tooltips.

### Cards and tables

- **Sections:** every card is a section: a heavy rule, a Stainless title (with an optional note on
  the right), then content on the page. No background, border box or shadow.
- **Columns:** `Pos`, not `#`. Pos, Car and numbers shrink to fit; Driver takes the rest. Headers
  wrap only in a narrow card (container query at 480 px).
- **Names:** first name over the last name, always two lines. Narrow cards (Chase, crew averages)
  show last names only.
- **Gap bars:** under a Chase driver's name (points behind the leader) and under Pace's gap to the
  best, longer meaning further back, always beside the number.
- **Position change:** the row is highlighted for 2 s (running order, live Chase standings, IMSA
  timing). Off with Reduce Motion.
- **Car numbers:** each team's number art (NASCAR's badge images, proxied and cached weekly), 30 px
  tall with a thin halo (dark in light mode, light in dark mode) so artwork in the page's color reads. The manufacturer logo (public-domain files in
  `public/makes`) sits beside the first name on the running order; Ram, which has no public-domain
  mark that fits, shows its name.
- **Rows:** a single header rule and light row rules, no zebra stripes; Chase drivers get the
  tint; hover and picked rows use `surface-2`; out or unranked cars sit at the bottom at 55% opacity.
- **Markers:** (R) rookie and (i) points-ineligible print after the last name and are explained in
  the card's footnote. Chase is the row tint, not "(C)".
- **Long lists** (stops, penalties, slim last race, race control) scroll inside their card with
  the header pinned.

### Loading

Series profiles ship in the bundle, so the bar has its colors on the first paint. The header holds
96 px (158 px on phones), the track logo has a fixed slot, car badges reserve their box, and images fade in over 0.25 s (off with reduced motion).

## Layout

### Top bar

The only choice is the sport (NASCAR or IMSA). Which NASCAR series shows is the server's pick: the
live race's; Friday to Sunday the next race's; else Cup.
On the iPhone, NASCAR in that menu opens Automatic (the server's pick), Cup, O'Reilly and Truck; a
series picked there stays until changed.

```
CUP SERIES                                                       [ NASCAR ▾ ]
[track logo]  BANK OF AMERICA 400   [ Green flag      Stage 2 · 54|85 ]  [usa]
              Concord, NC             133 laps to go      Lap 134|267    (● Live)
                                                                        Updated 4s ago
▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬ lap bar ▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬
Overview  Pace  Pit road  Strategy  Fuel  Compare  Rankings  Standings  Chase  Calendar
════════ series stripes ════════
```

On phones the scoreboard takes its own row under the race name. On very wide screens the bar's
contents line up with the centered page under it.

| Situation | Band | Large number |
| --- | --- | --- |
| Running | flag · **Stage N** · lap in stage \| stage length | laps to go, with lap \| total |
| Under 10 laps left in the stage | flag · **Stage N** · *X* To Go | laps to go |
| Stage just ended | flag · **Stage N** · Complete | laps to go |
| Last lap done | Checkered flag | laps run |
| Finished | **Final** | none |
| Practice / qualifying | flag · session | laps run |
| Out of date | **Out of date** · last flag, amber hatching | as last known |
| Upcoming | no band: **Day, Mon D** · time ET (or **Time TBA**), then *N* laps · *M* mi and stage lengths | |

- **Flag band:** filled with the current flag's color (not the last completed lap's) and always
  naming the flag; checkered strips at the ends for checkered and stage-end flags.
- **Lap bar:** completed laps in their flag color, notches at stage ends; hidden for practice and
  upcoming races.
- **TV network** logo on a white tile (public-domain logos from Wikimedia Commons; unknown
  networks fall back to text).
- **Badge:** Live (pulsing dot; amber **Out of date** if the server hasn't reached NASCAR for 30 s,
  the browser can't reach the server, or a timing view hasn't refreshed for 75 s), Final, or Upcoming.
  Under Live: how long since anything shown last changed.
- **Current flag:** while the session runs, the band follows the session's flag without waiting for
  the rest of the header. A red flag or the checkered replaces a stage's end flag. If the server has
  moved to another session than the scoreboard shows, the header reads **Out of date** until the
  scoreboard catches up.
- **Weak signal:** a repeated request is given up after 10 s (30 s until it has first answered), a late answer never replaces a newer
  one, and time on the way counts in the age.
- **Times** are US Eastern, labelled "ET", in the browser's 12- or 24-hour style. A date in another
  year shows the year. A start published as midnight means no time yet: **Time TBA**, and the
  countdown counts days.
- **Footer:** "Timing data from public NASCAR feeds; unofficial."

### Between seasons and nothing on track

- **Next-up panel:** a dark panel with a series-color band: the event, where and when, and a large
  countdown (minutes in the last hour, hours inside two days, then days at the track). NASCAR's next
  race falls back to next season's schedule once this one is over.
- **Last winner** sits under it when the result is real: NASCAR's official result; for IMSA, the
  class winners from this server's recording, only if it saw the checkered flag. Otherwise the page
  says plainly that there is none.

### Overview

- **During a race:** Running order on the left; on the right, a 420 px column with Race control,
  Penalties and Live Chase standings. The column sits in the same spot live and off-week, and the
  cards are centered.
- **Running order:** a [timing tower](#pit-wall-timing-views): a ☆ to [pin](#pinned-cars), Pos, Car, Driver (make and first
  name over the last name), To leader, To next, Last lap, Since pit, Est. fuel, 10-lap avg. Gap
  sits beside the driver so a phone shows it without scrolling; the rest scroll in the card. Live tags: **Pit** on pit road, **DVP** (red) on the damaged vehicle clock. In
  practice and qualifying it becomes **Practice timing**, ranked by best lap. A finished race's is
  titled **Results**.
- **Race control:** NASCAR's lap notes plus flag changes, newest first, car numbers in bold. The
  header shows cautions and caution laps (NASCAR's counts live, counted from the lap flags
  otherwise).
  - Flags are labelled by laps completed when they came out (white at 133 in a 134-lap race; the
    opening green is "Start").
  - A red flag stays in the history: Caution → Red flag → Red flag lifted: caution → Green flag:
    restart. A red NASCAR noted but the lap flags missed is added from the note.
  - A caution NASCAR's notes call a competition caution reads **Competition Caution**.
  - Each finished stage gets a **Stage N winner** entry listing every point scorer.
  - The **Checkered flag** goes on the last lap.
  - No entry is made for a flag change right after a recording gap.
- **IMSA flag history gaps:** a period before a gap of 5 minutes or more ends when the feed was last
  heard. Both apps say the time after that wasn't seen.
- **IMSA flag history** follows the flag the board shows: after the checkered flag nothing more is
  listed, unless the finish is taken back as the feed's mistake (see **IMSA finish**).
- **Penalties:** Car, Driver, Penalty, Punishment, newest first (the lap on hover); see
  [Penalties](#penalties).
- **Live Chase standings:** Pos, ±, Car, Driver, Pts, Gap, Gain, ordered as they run. ± is the move
  from where they entered the race; hovering shows the entering position and points. Off-week the
  card is **Chase standings** after the last race, with a Finish column. Once the season has no race
  left and the finale's official results are posted, it is **{year} final standings** and the leader
  is the champion.
- **Projected finish** (above Race control, late in a race only): see
  [Projected finish](#projected-finish).
- **Between races:** Next race (titled **Weekend schedule** once the first session has started:
  TV and radio, then sessions in ET with where to watch each, done ones muted, **Cancelled** when a session never ran), Track weather, Last
  race results, and Chase standings. Wide screens show the three side by side; phones show one
  column with Chase last. From the day after a series' race, the Next race card also sits above
  that race's results.
- **Qualifying mode** (nothing racing; qualifying for the next race is live, done, or replaced by a
  rulebook lineup): the main card is **Qualifying** (Time, MPH, Gap to the pole) or **Starting
  lineup**, and Last race moves to a slim scrolling card under Chase.

### Other tabs

| Tab | Contents |
| --- | --- |
| **Pace** | Pace rankings for the full field (excluded cars unranked at the bottom), and **Fastest driver**: each car's best lap, its average mph and the lap it ran it. |
| **Pit road** | **Latest stops** (every stop, newest first: lap with green/caution dot, service with its stint color, box, lane, ±) beside **Live pit stops** (cars on pit road now: position now, on entry, ±, most gained first), then four-tire and two-tire crew averages. |
| **Strategy** | **Who benefits from this caution** once there's been one (the latest, with earlier ones to pick; see [Cautions](#cautions)), then one stint bar per car in running order, colored by the stop that started it, with stage notches and one red line down the column at the current lap, and the laps in each stint on its bar. Stops and total lane time. |
| **Fuel** | Est. fuel gauge, laps left, and whether each car reaches the finish or stage end, or is short. |
| **Compare** | Lap times for up to six drivers (top three by default), last 20, last 50 or all laps, and a summary table. Green-flag laps only; cautions shaded; faster plots lower. |
| **Rankings** | **Restart rankings** (average positions gained per restart), for the race on screen. See [Restart rankings](#restart-rankings). |
| **Standings** | The whole championship table, as it runs during a points race. IMSA has it too, as a view. See [Championship standings](#championship-standings). |
| **Calendar** | The season's published races for one series or all four, with add-to-calendar. See [Season calendar](#season-calendar). |
| **Chase** | The whole Chase for the series, from the schedule's playoff races (Cup 10, O'Reilly 9, Trucks 7), live and off-week: summary tiles, full standings (gap to the leader and to the next driver, Chase and season stats; click a row to chart it), points after each race, and each driver's finish in every race (the live race shows the running position). |

## Pit wall timing views

The NASCAR running order and IMSA's Timing view. Both stay real tables: column headers, the driver
or car as the row header.

- **Rows:** two lines, with a large position and gap.
- **Number plates:** one size in one slot. IMSA: the number in white on the class color. NASCAR:
  the team's number art.
- **IMSA header:** a scoreboard, dark in both themes like the iPhone's: a flag band (Live, Out of
  date or Final, and the flag's name), then in the panel the race name, the time left very large,
  and the track, session, elapsed time and data age (beside the clock; under it on phones).
  Final shows the time run. Out of date is an amber hatched band, with the clock muted and "left
  at last update".
  The flag and the table age apart. The band and clock follow when IMSA last answered for the flag;
  the table follows its own last change. The flag only counts for an older table under a red, or
  while something in the feed changed in the last 2 minutes, so a dead feed that still answers reads
  Out of date. With a current flag over a table more than a minute old
  (likely under a red), the band stays on that flag and adds "Positions from 2:02 PM ET".
- **IMSA class color:** an edge down the left of every row, with the class also named in text.
- **IMSA "All":** a section per class, in class order (GTP, LMP2, GTD PRO, GTD), headed by the class
  name and its leader. Overall position stays in its column (on phones, "P7 overall" under the
  driver). A class filter shows one list with no section header.
- **Order toggle (IMSA "All"):** **Class order** (default) or **Overall order**, remembered in the
  browser. Overall is one list by overall position, with the class edge and plate, overall position
  in the large column and class position beside it (on phones, "GTP P2" under the driver). The feed
  has no overall gap, so the gap stays the **Class gap**, and ahead and behind are labelled as
  class figures. A class filter is always that class's order, with no toggle.
- **Pinned (IMSA):** lifted above the sections on their own surface, ruled above and below.
- **Phones (IMSA):** star, position, plate and driver, and the gap over the last lap. The other
  columns are in the car's details; pinned cars also show ahead, behind and time in car.
- **Wide screens (IMSA, 1500 px and up):** track weather sits beside the timing table.
- **Radio bar:** fixed at the foot: play, the IMSA Radio link and the frequency at the track.

## Pinned cars

☆ on a row of the NASCAR running order (and its practice and results forms) or IMSA's timing pins
the car in this browser; NASCAR pins are kept per series. Pinned cars come first under a **★
Pinned** heading, in running order. Big screen keeps the order and marks them ★ with an outline; a
pinned car below the cut takes the last place that isn't pinned. Phone alerts keep their own pins.

## Catch me up (web)

A card above the NASCAR tabs and IMSA views, shown after this browser hasn't been looking for over
2 minutes (page closed or hidden, or the server unreachable). It compares the session as last seen
with now and stays until **Got it**. Watching on the big screen counts as looking. **Last looked**
is how long ago the older of the two was seen.

- **Pinned cars** first, by position now: position (in class for IMSA) and the change, pit stops,
  in the pits or out, and driver changes.
- **Flags:** NASCAR lists the race control flag and stage entries added since (the last 8). IMSA
  lists the server's flag periods (`/series/weathertech/flags`) running or begun since the last look
  (the last 8), with their ET times, on the browser's clock. **Was already out:** it began before
  the look. **May have begun earlier:** the server saw nothing for 5 minutes or more before it, so
  flags may have been missed. **Flags weren't seen before…:** the history starts after the look.
  Without a history for this session, only the flag then and now.
- **Lead:** each class leader (NASCAR: the leader) that differs from then. Changes that reverted
  aren't known.
- **Field:** pit stops and IMSA driver changes by the unpinned cars.
- **Pit stops:** NASCAR: its stops since the lap last seen, with their laps. IMSA: how far its stop
  count rose, and the total.
- **Driver changes (IMSA):** the rise in the server's [count](#imsa-stints-and-battles), "At least"
  when stints went unseen, and who is in now. A count that fell is never reported.
- **A different session** (or IMSA's same name over 36 hours apart) says so and compares nothing.
  With no timing there's no card.
- **Practice and qualifying:** positions in the best-lap order only.

## Battle finder

The closest fights on track now, on the NASCAR Overview (above Race control) and IMSA's Timing view
(above the table, following the class filter). `GET /battles` gives both sports' boards. Races only,
and hidden when there's none.

- **Gap:** seconds between two cars running one place apart. NASCAR: the difference of NASCAR's two
  gaps to the leader, both cars on the lead lap. IMSA: the feed's gap to the car ahead in class.
  Never worked out from lap times.
- **Listed:** 1.0 s or less, closest first: up to 5 in NASCAR, 2 per class in IMSA. Cars in the
  pits, out or laps apart are left out.
- **Under green (and white) only:** a caution's bunched field isn't a fight.
- **Out of date:** nothing is listed if NASCAR hasn't answered for 30 s or its feed hasn't changed
  for 2 minutes, or IMSA's timing or flag is over 60 s old. The web card disappears if the server
  can't be reached.

**iPhone:** a panel above the running order (NASCAR, races only) and above IMSA's timing,
following its class filter. It shows the closest fight, with the rest on a tap. Asked every 10 s
while Timing is on screen; an answer over 25 s old is dropped, and none is kept on the phone.

## My drivers

Drivers followed across the three NASCAR series and IMSA: a **My drivers** tab on NASCAR and view
on IMSA, the same list in both, kept in the browser. `GET /drivers` lists who can be followed
(`id`, `name`, series and car numbers); `GET /drivers/follow?ids=a,b` (up to 30) gives each one's
figures per series. The server keeps no list, so the iPhone can keep its own.

- **Who's one driver:** the name with markers, accents and full stops removed, so "A.J." and "AJ"
  join. Two people with one name would join too.
- **Who's listed:** NASCAR drivers in a series' last six finished races or with points in its file;
  IMSA drivers on a published entry list or in the 2026 Rolex 24 results.
- **Standing:** NASCAR's points position and points from the series' last points race, named and
  dated (before the opener, last season's final standings). Only for eligible drivers with points
  (NASCAR's file also numbers ineligible ones, at zero). Not filled in for IMSA yet; its tables
  are on [Standings](#championship-standings).
- **Last finish:** NASCAR: the newest official result with the driver in it, up to six races back.
  IMSA: class position in the newest race known, from a recording that saw the finish
  (**Unofficial**) or the imported 2026 Rolex 24 results. It's the car the driver was entered in;
  without a lineup, the car they were driving at the finish.
- **Next race:** NASCAR: the series' next race, not a promise the driver is in it (no entry list is
  published ahead). IMSA: the next race (not the Roar), saying whether the driver is on its entry
  list, or nothing about that when there's no list.
- **Refreshing:** NASCAR's figures are re-read at most every 5 minutes. A series that can't be read
  is named as unavailable.

**iPhone:** **My drivers** is a row on NASCAR's Drivers and IMSA's Cars. The list is kept on the
phone, as are the last figures, each card with its age. A series the server can't read keeps its
earlier block and that block's date.

## Projected finish

An estimate of where each running car finishes, NASCAR only. `GET /series/{id}/projection` gives
`rows` (projected and current position, change, likely range), `averageMiss`, and when there are no
rows, `unavailable` and `reason`. The card is hidden then.

- **How:** the running order, blended with green-flag pace and average running position over the
  last tenth of the race. The blend counts for 75% of it with a quarter of the race left and fades
  to nothing at the finish. Laps down count against a car. Cars out are left out.
- **When:** from 75% of the scheduled distance. Never in exhibitions, at restrictor-plate tracks
  (about 7.5 places off at 75%, no better than the running order), or when under half the running
  cars have a pace.
- **How far off:** average places missed, on the 77 non-plate points races of 2025 (three series),
  which weren't used to set it. Each point is judged as the server would have it then: the scheduled
  distance, not how far the race went, and nothing once a race was over.

  | Distance run | Projected | Running order as it stood | Winner right |
  | --- | --- | --- | --- |
  | 75% | 5.11 | 5.55 | 29% |
  | 80% | 4.73 | 5.00 | 32% |
  | 85% | 4.34 | 4.44 | 30% |
  | 90% | 3.54 | 3.61 | 43% |
  | 95% | 2.60 | 2.60 | 48% |

  Only slightly better than the running order (0.18 of a place on average); the range is the main
  thing it adds. The card shows the miss for the current distance.
- **Likely:** the range the middle 80% of cars finished in from that place and distance in 2026. In
  2025, 78% finished inside it.
- **Checking it again:** `DATA_DIR=<spare folder> npx tsx scripts/check-projection.mts 2025`.
  Three races a season are skipped, as their red-flag laps have no times.
- **Not known:** a race cut short by rain is treated as going the full distance.
- **None for IMSA:** the 2026 Rolex 24 is the only full race here, too little to check an estimate.

## Championship standings

A **Standings** tab on NASCAR and view on IMSA. `GET /series/{id}/standings`, for `weathertech` too,
in one shape: `groups` of rows, `mode` (`live` or `after-race`), `status` and `date`. **Gap** is points
behind the leader, **Next** behind the place ahead, and bars show the gap to the leader.

- **NASCAR:** NASCAR's own points file; no points are worked out here. During a points race it's as
  they run, with ± from where they entered it, **This race** (points so far) and **Running**;
  otherwise it's after the last points race. Chase drivers come first, highlighted. No cutoff line:
  the 2027 Chase sizes aren't confirmed. A driver who came in level on points with another has no ±:
  NASCAR doesn't publish how that tie stood.
- **NASCAR when live:** only while the session is running and both the feed and its points were read
  in the last 3 minutes. If NASCAR stops answering, the last race's standings show, saying the
  running race's can't be read. After the finish only points read since it count, shown at once
  and remembered if another series takes the feed; until then the page says they aren't in.
- **IMSA:** the points files IMSA publishes with its results (imsa.results.alkamelcloud.com): drivers,
  teams and manufacturers for each class (LMP2 has no manufacturers' table). Official files are used
  over provisional and unofficial ones, and the page names the round, status and issue date. Each
  table comes from the newest event that published it, so a class that skips a round keeps its
  standings. Equal places are IMSA's (co-drivers share one). Before a season's first points, last
  season's final standings show.
- **IMSA as they run: not shown.** Its rules pages refuse automated reading, so the points for each
  place couldn't be confirmed from an official page.
- **Refreshing:** IMSA's files are looked for every 6 hours (10 minutes after a failure); the last
  good copy is kept in `/data/imsa/standings.json`.

## Race replay

A finished race, lap by lap: a **Replay** tab on NASCAR and view on IMSA, with a race list, a lap
slider and the order on that lap. `GET /series/{id}/replays` lists the races;
`/replays/{raceId}` gives one whole (`cars`, then a `frame` per lap), so scrubbing asks the server
nothing more. `weathertech` too.

- **NASCAR:** this season's finished races (and last season's early in the year, up to 45), from
  NASCAR's lap, pit and results files. Each car's **position**, lap time and stops are as it
  completed that lap (for a lapped car that's a little later than the leader). A car with no such
  lap (laps down at the end, or out) is listed below, dimmed, with its laps. **Pit:** it pitted on
  that lap. Stops at the finish aren't counted. No gaps: lap times drift, so none are worked out.
- **The last lap** is the official result once posted, with the status of cars not running; until
  then it's what the lap file says, and labelled so.
- **IMSA:** only races this server recorded to the checkered flag. Each lap is the board as first
  seen when the leader started counting it, the last as last seen: overall and class position,
  class gap, driver, last lap, laps, stops and pit road, as the feed gave them. Laps never
  recorded have no step, and the note says how many. Always unofficial.
- **Flag:** the one the lap ran under (NASCAR), or showing at that moment (IMSA).
- **IMSA finish:** once the checkered flag has been seen, that session stays finished through a
  blank flag or one left flying: live, after a restart, in recaps and in replay. It is taken back,
  as the feed's mistake, if a green, yellow, red or white arrives with time left and a clock that
  has moved since. A flag that
  changes while IMSA's leaderboard is empty is recorded with the last board, so a restart keeps it.
- **Server load:** a replay is built once, one at a time, and the last four are kept gzipped in
  memory (NASCAR's for 10 minutes, as its files can change).

A replay opens at lap 1 (lap 0 is one step back). Play steps a lap a second and stops at the end;
from the end it starts again.

**iPhone:** **Replay** on either sport's Schedule. The slider stays above the scrolling order, and
play stops when the screen or app is left. The
last four replays opened per series stay on the phone and play with no signal, with their date.

## Race preview and recap

**Next race** and **Recap** tabs on NASCAR, **Preview** and **Recap** on IMSA; one screen each
(phones scroll). `GET /series/{id}/preview` and `/recap`, for `weathertech` too, in one shape:
facts, lists of rows, and notes. A fact with no source is left out.

- **Preview, NASCAR:** the next race's date and start (**Time TBA** until published), laps, miles,
  stages, TV, radio and on-track times once published. **Last winners here:** the last three points
  races at this track, from the last four seasons' schedules and official results, each with the
  race's name. **Points after…:** the top 10 in the points file of the series' last race, named and
  dated, so before the opener it's last season's final standings.
- **Preview, IMSA:** the next race (not the Roar): start, length from the published start and finish,
  TV, at-track radio, session times and where to watch, entries by class from IMSA's pre-event list
  with its date. Class winners only for the Rolex 24, from the imported 2026 official results.
  Points are on [Standings](#championship-standings).
- **Recap, NASCAR:** the last finished race. **Official results** need NASCAR's posted ones: margin,
  cautions and caution laps, lead changes, stage winners, most laps led, most places gained (start
  less finish), who started first, cars not running at the end, the top 10 and the points top 5.
  Until then it's **Unofficial**: each car's running position on its last lap and nothing else.
- **Recap, IMSA:** the newest recorded race, only if the recording saw the checkered flag: laps,
  cars, and each class's top three. Always **Unofficial**.

**iPhone:** **Preview** and **Recap** share one line with Replay on either sport's Schedule. A
saved copy, a failed read or one over 10 minutes old is headed **Out of date**.

## Big-screen mode (web)

One screen for a TV or iPad across the room: no scrolling and no tabs, dark in both themes like
the scoreboards. **Big screen** in the top bar turns it on (hidden under 700 px); **Exit big
screen** or Escape leaves. It's kept in the address, so `?big&body=imsa` or `?big&body=nascar` can
be bookmarked; which NASCAR series shows stays the server's pick. The radio bar isn't on it, so
radio stops.

It is drawn on a stage at least 1180 by 660 and scaled to fill the screen, so a 1080p and a 4K TV
look the same. A row is never shorter than 29 stage pixels; cars that don't fit are counted as
"+N more cars", not shrunk or scrolled.

- **NASCAR, on track:** the header scoreboard (flag, stage, laps to go, lap bar, data age), then
  the order in three columns read downwards: position, number art, surname, gap to the leader (in
  practice, to the fastest), with the Pit and DVP tags, Chase tint and out rows of the tower.
- **IMSA, on track:** the scoreboard (flag, time left, elapsed, data age), then a column per
  class: class position, number plate, surname (every word after the first name), **class gap** and
  Pit. With one or two classes, a long class takes a second column. A pinned car (★) below the cut
  takes the last place that isn't pinned.
- **Between races:** the next-up countdown. NASCAR adds qualifying or the starting lineup (time),
  else the last race (how a car finished if it wasn't running at the end). IMSA adds the last
  recorded class winners.

## Widgets and Lock Screen activity (iPhone)

Home Screen (small, medium) and Lock Screen (rectangular, inline) widgets, and a Lock Screen
activity switched on in Settings. All show what the app last saved for the sport on screen: flag,
time or laps left, up to three pinned cars, and the clock time of the data.

- A visit to another sport doesn't take over a running race with old results or an empty series: the
  widgets and the activity keep the race until the screen has a live one, it finishes, or nothing
  has been heard of it for 3 hours. Only a race's own finish ends its activity. A practice or
  qualifying activity also ends when the same series on the same server shows newer results, such
  as last week's race once the practice is over; it goes at once, without showing them.
- With nothing to show (a series with no timing, or another server set), the widgets are cleared.
  A restarted server holds its live IMSA answer until it has read back its recording, or looked at
  IMSA once if there is none, so it doesn't send an empty one first.
- Changing the server ends an activity from the old one at once.
- They change only while the app is open or IMSA Radio is playing. Widgets don't fetch.
- Data 90 seconds old reads **Last seen** with its time, and the flag turns gray. A finished race
  reads **Final** and doesn't age.
- Under a red flag IMSA's car table can stand still while the flag and clock keep coming. The data
  is then aged by when the flag was last heard, and reads **positions from** the table's time.
  Under other flags this holds only while something in the feed changed in the last 2 minutes.
  Once old it reads both, **Last seen 2:40 PM · positions 2:02 PM**; the inline widget, with room
  for one time, gives the places'.
- The IMSA header does the same: while the flag has been heard in the last minute it keeps its band,
  as **Red flag, positions from 14:02**, with the rows marked old. After that it reads
  **Last seen: Red flag**. The app keeps asking every 10 seconds while anything in the feed changes,
  and for as long as the flag is red. Locked with the radio on, a minute without signal slows that to
  every 30 seconds.
- **Time left** is a fixed figure as of that time, not a running countdown.
- iOS starts an activity only from the open app and ends it after 8 hours; opening the app starts
  another. Swiping it away switches it off.
- The app and widgets share an app group read from the signing profile, so a re-signed copy works
  with whatever group its signer allows (`Shared/AppGroup.swift`).

## Trackside (iPhone)

Each has its own toolbar button. NASCAR has Catch me up only.

### Catch me up

What changed since the last look: pinned cars first, then the flags, then the class leaders.

- **Last look:** the standings as they were when the app was left. An
  absence under 5 minutes doesn't replace it, so a glance doesn't lose what happened over a long break. **Start over
  from now** replaces it. A new session is said, not compared. NASCAR: races only.
- **Pinned cars:** position then and now (in class for IMSA), pit stops made, "In the pits now",
  and an IMSA driver change ("at least" when stints were missed). IMSA stops are the difference of
  the two stop counts; a count that fell says nothing. NASCAR gives only laps since the last stop.
- **Leaders:** compares the two moments only; the lead may also have changed in between.
- **IMSA flags:** built by the server from each look at the feed and, after a restart, its
  recordings (`/series/weathertech/flags`). "May have begun earlier" means nothing was seen for 5
  minutes before. No penalties or race control: IMSA publishes neither.
- **NASCAR flags:** race control's flag changes, labelled by lap.

A departure is compared once: returning uses it, and Control Center doesn't replace the comparison.
Every series that was on screen is remembered, never one only polled in the background, and Start
over drops the earlier one.

### Venue map

The venue's own PDFs, never in git or the image. Put them in
`DATA_DIR/imsa/maps/<track>-<year>/<name>.pdf` (e.g. `daytona-2026/facility.pdf`), where the year
is the map's. On the iPhone, Save weekend keeps the newest one for that weekend's track, and the
screen says which year's map it is, and that dates printed on it are that year's. On the web they're
links under **Venue maps** on IMSA's Schedule, each with its year; with none, there's no heading.

- **Contents:** the pages whose text has a line starting with "»", by page number, read from the PDF
  itself. Titles in capitals become sentence case, keeping names (`MapPage.names`). Pages with no
  title aren't listed, and a PDF with none has no list.
- **Reading a map:** one page at a time, fitted to the screen and again after a rotation; swipe
  sideways for the next, pinch to zoom. Each page of IMSA's team maps is an 11-megapixel photo
  (about 40 MB in memory), so pages aren't stacked in one long scroll.

## IMSA car pages

Live, entry-list and archive cars share one layout. From 1060 px it is two columns: the
car on the left (with its drivers), the class battle and stints or the race report on the right.

- **One status banner** at the top whenever there's timing: **Live** or **Out of date** or **Final**
  with "Updated … ago". Headings below don't repeat it.
- **Hero:** number plate, team, class and car, then the livery large, on the class color (white
  text). Class position, class gap, last lap and pit stops are big figures in a dark strip under it,
  when there's timing.
- **Class battle:** Ahead, This car, Behind, side by side (stacked on phones).
- **Stints:** large figures, a timeline bar colored by driver with a key, then the history table,
  each row edged in its driver's color. The bar draws to scale only times that are known: a stint is
  solid when its start and length both are, numbered where the number fits. A short blank break is between two stints in a row. Stretches
  nobody saw are hatched; where the length isn't known either (missed earlier stints, a current
  stint with no start), a fixed-size hatched piece stands in. The running stint has a dark end and
  "running now" or "running at last update". The bar's text equivalent lists every stint, and the
  table stays.
- **Archive race report:** the same bar and driver colors from the published stint times; breaks
  over 5 minutes are hatched. It is shown open.
- **Cars grid:** cards on the class color with the car's picture, or its number where there's none.

## NASCAR driver page (iPhone)

- **Hero:** on the series color. The position is a large figure ("P1", captioned Position or
  Finished), beside the team's number art, which sits directly on the color with a thin white halo
  so art in any color reads. The name and pin follow; the number isn't repeated in text. The
  Drivers tab has no position. Old timing mutes the figure and captions it "last seen".
- **Figures:** the timing or result figures as big numbers under it.

## Numbers

### Formats

| Value | Format | Example |
| --- | --- | --- |
| Lap time | 3 decimals; minutes above 99.999 s | 31.340s, 1:58.219 |
| Pit time | 2 decimals | 8.30s |
| Gap | Signed, 3 decimals; laps down as "+1 Lap" | +0.212s |
| Gap to best | 2 decimals | 0.69% |
| Position or points change | Signed; zero is an en dash | +3, −1, – |
| Points behind | Minus sign; none is an en dash | −74 |
| Fuel (modeled) | % of a full tank | 64% |
| Speed | mph, 3 decimals | 182.605 |

Ties share a rank and order by car number. (NASCAR's Chase tie-break, starting with wins, isn't
applied yet.)

### Definitions

- **Running order and gaps:** live, they're NASCAR's as given: the feed's running position, its
  gap to the leader (`delta`: seconds, or minus the laps down) and its out status (status 3 and
  up; 2 is seen briefly on pit road). The interval to the car ahead is the difference between two
  of NASCAR's gaps. A finished race uses NASCAR's official results: finishing position, laps,
  status and time behind the winner, with a dash where NASCAR gives no time. Until they're posted
  it's laps completed, then NASCAR's running position on each car's last lap, with no gaps; a car
  whose last lap ended four laps' time before the finish is out. The race's length is the winner's
  laps, as the lap file can stop short or include the lap back to the pits. Summed lap times never
  set the order: they drift from the race clock by seconds per car, and laps can be missing.
  Before the green, the order is the starting lineup.
- **Pace score:** each car's mean clean green-flag lap with tire falloff removed (its expected lap
  on fresh tires). Clean means green, not a restart or pit lap, and within 7% of the car's median.
  Cars need max(10, half the typical clean-lap count) clean laps to be ranked.
- **10-lap avg:** mean of the car's last 10 laps, including caution and pit laps.
- **Est. fuel:** modeled, as NASCAR publishes no fuel data. Every stop fills the tank, a caution
  lap burns 35% of a green lap, and a tank lasts as long as the field's longest run so far.
- **Crew averages:** box times, leaving out stops over 1.5× the field median (repairs, penalties).
- **Points as they run:** live, NASCAR's live points file as is, which counts finished stages but
  not the stage in progress (so it can differ from TV). A finished race rebuilds it from the
  race's actual payout. Fastest-lap and bonus points come at the finish.
- **Chase drivers are matched by driver, not car number.** A driver sitting a race out (a
  suspension) stays in the Chase with no car number while a substitute races his car; the Chase
  tab keeps his stats and shows his last car number, and the live card shows a dash.
- **Markers:** NASCAR's name tokens `#` (rookie, shown as "(R)") and `(i)`. Its `(C)` token
  over-marks, so the Chase field comes from the `is_in_chase` flag.
- **Estimated laps:** laps the server missed are split evenly and marked. They never count toward
  pace, best laps or charts, and are replaced by NASCAR's official lap times (races) or each car's
  feed-reported best lap.

### Penalties

NASCAR publishes no penalty data (the results file's `infractions` is always empty), so penalties
are read from the race notes: speeding, uncontrolled tire, commitment line, vehicle interference,
crew over the wall, removing equipment, pitting outside the box, blend line, restart violations
and safety violations. Every car named before the infraction counts ("#42, #66 and #3
speeding"); mentions of one already served are skipped. The punishment is the note's when it
gives one; otherwise it's the standard: pass-through under green, tail of the field under
caution.

## Cautions

"Who benefits from this caution": the cars each caution helped and caught out, live or finished.
A car is listed only for a reason below; with none, the card says no car clearly gained or lost.
Each caution uses only what was known by its restart, so earlier ones never change.

- **Before / Restart:** running position at the end of the last lap before the caution, and at the
  end of the last pace lap. While the caution is out it's **Now**, NASCAR's live position. **±** is
  the difference.
- **Tires:** what was changed under this caution, else laps since any tire was last changed.
- **Laps down:** worked out from summed lap times against the car NASCAR has first. They drift by a
  second or two, so a car within a tenth of a lap of the line isn't called either way.
- **Stops:** the counts are of cars on the lead lap before the caution.
- **Out:** a car that hasn't crossed the line for four of the leader's usual laps isn't listed or
  counted, unless the notes give it a lap back.

Helped:

- **Free pass, wave-around:** only as NASCAR's race notes name them. One the notes say won't be
  awarded isn't listed. The notes don't always list every car.
- **Back on the lead lap:** a lap or more down before the caution, on the lead lap at the restart,
  and not in the notes. How it got the lap back isn't known, so it isn't called a wave-around.
- **Stopped under green, so no need to pit:** green-flag stops were under way (at least a quarter of
  the running cars had stopped since the last restart, and a quarter hadn't), this one had stopped,
  was still on the lead lap, didn't pit again and lost no positions.
- **Hadn't made its green-flag stop yet:** stops were under way and had put at least half of those
  who stopped a lap down, while this lead-lap car could stop under caution instead.
- **Stayed out, passing N that pitted:** a lead-lap car that didn't pit and gained positions. N is
  the cars that were ahead before, pitted under the caution, and are now behind.

Caught out:

- **Put N laps down by its stop:** on the lead lap before its green-flag stop, a lap or more down
  within three laps of it, and the leader hadn't stopped yet. If it then gets the lap back it's
  listed under Helped, with both reasons.
- **Still had to pit:** it hadn't stopped under green, pitted under the caution, and N cars that had
  already stopped got by. This is the usual result on a road course, where a stop costs no lap.

- **Est. fuel** (estimate): shown when a full tank, as estimated on the Fuel tab, covers the laps left.
- **Left out:** drive-throughs, repairs and other long stops don't count as stops made. Cars named
  in the caution's own note aren't credited for where they were in the stops.
- **Red flags:** the lap a red flag stops usually has a time that includes the wait (often around
  1,000 s), so laps down still work out. In a few races (3 of 98 checked in 2026) NASCAR has
  9999.999 instead, meaning no time: from then on laps down are unknown and only the notes' free
  passes and wave-arounds are listed.

## Restart rankings

Per race, live or finished (until the weekend ends). No season-long rankings.

- **Restart:** the first racing lap after a caution or red flag, stage ends and overtime included.
  A restart the next caution cuts short within that lap isn't counted. NASCAR's files flag the
  last pace lap green, so a "green" lap over 1.25× the normal one is skipped as pace. Restart laps
  matched NASCAR's race notes on the 2026 races checked.
- **Positions gained:** running position at the line ending the last pace lap, less the position
  one lap later. **Avg ±** is the mean per restart, **Total** the sum, **From** the mean position
  lining up (the front has less to gain).
- **Counted:** cars on the lead lap (within 0.75 of a pace lap of the leader, by summed lap
  times) that completed the lap and didn't pit on either of those laps. A car wrecked before the
  line isn't counted. Restart lane isn't published as data.
- **Ranked:** with at least half the race's restarts; others are unranked at the bottom.

## Season calendar

- **Season:** this year's while the series has a race today or later, else next year's once
  published. NASCAR: every race in the schedule feed, exhibitions included. IMSA: one entry per
  WeatherTech weekend.
- **Times** are never guessed. A NASCAR start published as midnight, or an IMSA race without a
  published time, is **Time TBA** and goes into the calendar file as all day. An IMSA weekend with
  no race day published (and the Roar) spans the weekend.
- **File:** an entry has an end only where one is published (IMSA timed races). Entry ids are
  stable, so importing again updates rather than duplicates where the calendar app supports it.
- **iPhone:** reached from either sport's Schedule. One race opens the system's new-event sheet
  (no permission, works from the kept copy, same title, all-day and end rules as the file);
  "Subscribe in Calendar" opens the server's file as a `webcal://` address, which Calendar adds as a
  subscription (over plain http it may ask to continue without SSL). A series the server couldn't
  read keeps its races, shown with when they were last read.

## Radio, screens and battery (iPhone)

- **IMSA Radio while playing** says Live commentary or No session on now, and nothing when the
  phone hasn't heard from the server lately. It can't tell silence on the stream from commentary.
- **IMSA Radio** keeps playing when you switch to NASCAR; NASCAR screens, pages and sheets show a
  Stop IMSA Radio button while it plays, and Resume after a pause, a call or pulled headphones.
  Play or return leaves a connection that is under 10 seconds old to finish. Background time is held from the first silent second, and Play or return
  to the app retries at once.
- **Locked with the radio on,** IMSA is polled and shown on the Lock Screen and widgets whichever
  sport was left open.
- **NASCAR > Automatic** closes open pages and follows the server; a car beside the list doesn't
  stop it following.
- **Battery:** battles back off to once a minute when nothing answers. Radar and flag reads run only
  while on screen, and image caches are capped.
- **A server you've left** is told to stop alerting every 5 minutes and on return to the app, until
  it hears.
- **Narrow panes:** timing rows put the gap or points under the name.
- **Saved NASCAR results** read back from the phone say "Saved copy".

## Race data (iPhone)

Race control, penalties, pace, pit stops, strategy (cautions and stints), fuel, head to head and
rankings are buttons under the NASCAR Timing header, not tabs, wrapping onto more lines. They are
hidden only when the server has just said it has no session or finished race; each page is titled
by its button. They show the server's
views as sent; the one rule worked out on the phone is head to head's clean lap (as the web's
Compare). Each view keeps its last copy per server with its age; practice, qualifying and no
session say so instead.

**Save weekend:** its schedule and forecast requests have no total time limit, and a save never
replaces anything the screens read more recently. A guide update that has lost its pictures, PDF or
entry list, or holds a file that won't open, is refused and the saved copy stays. The server doesn't
list a guide with an empty or unreadable file or a half-copied PDF, and sends a revision that changes with any file.
Rosters update as soon as a guide is saved or removed, and a running car is listed in the class the
live feed gives.

**Alert choices:** changing the server turns alerts off on the old one; if it can't be reached, the
app keeps trying while it is open.

- **Which session:** every view carries `session` (race name, practice or qualifying's name, state,
  and the figures' age). `stopped` (a race whose feed isn't moving) marks header and rows old;
  figures are dated by the feed, not by when the server answered.
- **Stints and fuel are for races:** in practice and qualifying they say so.

## Phone alerts

The server watches the session and sends through ntfy: red, green after a yellow or red, and for
pinned cars pit stops and class lead changes. The choice is kept in `DATA_DIR/alerts.json`.

- **Flags don't queue behind car alerts.** A car alert still waiting after 2 minutes is dropped.
- **Settings are checked again just before each send,** so nothing still waiting goes out after
  alerts are turned off. Changes are saved one at a time; one that can't be saved doesn't apply.
- **A red that didn't get through** is tried again each minute while it stands. It is kept through
  another flag lasting 90 seconds or less, with nothing sent meanwhile, and dropped after that.
- **Limits:** one test alert per 10 seconds and 20 a day (they use ntfy's free daily messages),
  and settings requests of 16 KB at most.
- **A send that timed out may have arrived,** so after 3 timeouts a red slows to one try every 5
  minutes, whatever the later failures are. Before that, refused and failed requests retry each
  minute.
- **Restarts:** `DATA_DIR/alerts-sent.json` keeps the day's car alert count (150 at most) and the
  red standing, so it doesn't ring twice. A delivered red not seen standing for 10 minutes counts
  as new; one not yet delivered is kept until another session is seen or another flag stands.

## Live data

- **Polling:** NASCAR's CDN refreshes the live feed every 30 s. During a session the server times
  each poll from the `Age` header to land just after a new copy (retrying every 2 s); idle, once a
  minute. Pit detail, points and notes refresh every 15 s. Rates stay at or below nascar.com's own.
- **What counts as live:** the feed changed in the last 10 minutes, or an unfinished race is within
  90 minutes before to 6 hours after its scheduled start (pre-race and delays leave the feed
  unchanged). Laps to go come from the feed.
- **Refreshing the page:** `/live` reports `dataAt`, the last change to anything shown. The browser
  checks it every 2 s during a session and refreshes the live series when it moves (30 s fallback).
  Other series refresh once a minute; with nothing live it checks every 15 s. A failed refresh
  keeps the last data on screen.
- **Restarts:** the session is saved to `/data/live/current.json` after every poll and reloads on
  start. Missed laps are estimated, then replaced as above; pits, points and notes are re-fetched
  whole. It's deleted when the race weekend ends.
- **Race files** (results, points, lap times, notes) are cached in `/data`. NASCAR publishes
  provisional files during a race and settles penalties early in the week, so a copy only counts
  as final if it was saved after Thursday 00:00 ET following the race weekend; an earlier copy is
  re-checked every 10 minutes.
- **NASCAR unreachable:** cached files fall back to the last copy on disk, and a failed fetch is
  remembered for 2 minutes rather than retried every request. Requests give up after 15 seconds,
  and a car number with no badge is asked for again after a day.
- **Saved copies are replaced whole:** a download that is cut off keeps the old copy.
- **IMSA timing on the phone** is aged from when the phone asked for it, and an answer more than
  20 seconds on the way is dropped. A chequered flag carried over from an earlier answer is kept
  with the saved timing.
- **No Last-Modified date:** an IMSA answer counts as new only when its contents change.
- **Data folder:** if it can't be written to, `/api/v1/health` answers 503. The log says why if that is so at start.
- **Finished races** stay on screen (Final) until Monday 00:00 ET, built from the official files,
  then the series shows Upcoming. Until the files are posted, the recorded finish shows as Final. A
  race counts as finished at its full distance, or after the checkered flag and 10 quiet minutes
  (ended early); its saved session is kept until NASCAR posts results.
- **Opening series** (once per load, US Eastern days): the live race's; Friday–Sunday the next
  race's; Monday–Thursday Cup. The page waits up to 1 s for the server's choice.
- **Nothing live:** timing tabs say so and name what is live and the next race; the API answers
  `409 { error: "no-live-session", live, next }`.
- **Feed quirks:** `race_date` is Eastern wall-clock time with no offset; `actual_laps` is pre-filled
  for future races; per-car status codes are undocumented (1 running, 2 briefly on pit road, 3 and
  6 out; the server logs new ones);
  `is_on_track: false` means on pit road. No GPS or timing-loop data is public.

## IMSA stints and battles

Built by the server from the leaderboard, which gives each car's current driver, pit stop count
and pit road flag. A restarted server rebuilds them from that session's recordings. Times are
epoch ms and run to when IMSA last changed the leaderboard, not the clock on the wall or the
session clock file, so a stalled leaderboard counts as a gap.

`/live` leaves stint history out (its `history` is an empty list), as it grows all race and is
polled every few seconds. A car's details ask `/live/cars/{number}` for it, again every 30 s, and
keep the last answer on the device for when the server can't be reached. API replies are gzipped.

- **Flag and clock:** if their file can't be fetched for 60 seconds while the leaderboard still
  updates, both are reported as unknown. A chequered flag is kept.
- **Restart:** the last recorded update is shown (if under 3 hours old), at its real age, before
  IMSA answers. While the session isn't finished, the server asks every 10 seconds, even when polls
  fail or IMSA's files stand still. Every request for live IMSA state waits for that read.
- **Empty leaderboard:** it doesn't replace the same session's cars; they stay, marked by their age.

The feed is unofficial and any field can be wrong for a while. A time is only given as certain
when the pit flag was seen going on or off; where the stop count, flag and name disagree, the time
is unknown. A stint is only dropped when nothing but a since-corrected count or name said it began.

- **Pit stops:** every count shown is this checked one: IMSA's own, used once two updates agree. A visit to pit road that doesn't
  raise it (a drive-through, a flickering flag) isn't a stop. A lower count is believed only if it
  takes back just the latest stop and holds 3 minutes; a bigger drop is a feed fault, and stops
  counted afterwards from the lower number add to the old total. Of the stops made before a car was first
  seen, only the latest can be taken back, unless the first count lasted under 3 minutes.
- **Stop taken back:** its stint goes if only the count said it began. Otherwise it stays: with
  its times if a different driver got in, without them if not.
- **Stint:** from pit exit to the next pit entry, within one 10-second poll. The first stint
  starts when the race did (once two race clock readings agree), if the car had no stops when
  first seen within an hour of the start.
- **Matching a count to a pit visit:** a count belongs to a visit in progress, one that ended in
  the last 3 minutes, or one starting within 90 seconds. With none, the stint's start and the last
  one's end are unknown. If the count could be for a stop already recorded, no stint is added, but
  the current one's start becomes unknown. The start shows "+" while waiting for the visit.
- **In car:** time since the current driver got in, running over stints where they stayed aboard.
- **Start not seen:** if the server joined late, the car's updates stopped for over 60 seconds
  around a stop, a pit visit of a minute or more is never counted, or the pit flag stuck on while
  the car kept lapping. It reads "12m+" (at least that long) and the history says "Not seen".
  Stints missed entirely are counted and noted.
- **Driver changes:** times the named driver differs from the last one named. "At least" when any
  stint went unseen or is in doubt, or "Not known" if none were seen then. A blank name changes
  nothing; a name must hold 15 seconds. In the first 3 minutes of a stint a new name corrects who got in. Later it starts a new stint, at
  the last pit exit if that visit took a minute or more, otherwise with its start unseen. With no
  recent pit visit or gap it must hold 3 minutes, and the time in car is left out meanwhile.
- **Next stop (estimate):** this stint's start plus the median of the car's last five full stints
  of 10 minutes or more. Needs two; races only; none while the car is in the pits. It doesn't
  allow for cautions, damage or drive-time rules.
- **Old timing:** the car page's status banner says **Out of date** and how old; the next stop is a
  clock time, and a running stint reads "running at last update".
- **Ahead / Behind:** the cars next to it in class, in races only. The feed's time while they're
  on the same lap; "2 laps" when the lap counts differ by two or more, or what the feed says
  when it reports laps. A one-lap difference with a time is the car ahead having crossed the
  line first. No value means the feed doesn't settle it.
- **Part board:** a class heading names a leader only when the class's positions run unbroken from
  P1. Battles pair only neighbouring positions, and a missing neighbour reads "Not known". A lap
  count the feed leaves out is unknown, never 0, and no gap is worked out from it. A replay carries
  each car's last count forward, and an update without the leader's count removes no laps.

## Track weather

For the track of the series' next (or current) event, from Open-Meteo (free for non-commercial
use, credit required), fetched only by the server and kept 10 minutes. Times are the track's.
If Open-Meteo stops answering, the last forecast stays up with its age, marked out of date after
30 minutes, with the age counted on the device so it keeps moving when the server can't be
reached. A forecast missing its current figures or a day of hours is refused in the same way, and
"No rain expected" is said only when all 48 hours are covered. Events more than two days off are labelled "Not a race weekend forecast." With no race to
forecast, it says "No track weather yet." The card leads with the temperature, then rain, overnight
low and an hourly strip with rain-chance bars and sunset marked in it.

- **Now:** temperature (°F), sky, wind and gusts (mph).
- **Hourly:** temperature and chance of rain for the next 24 hours. Open-Meteo dates rain figures
  at the end of their hour, so each hour shows the next entry's rain.
- **Rain:** "Raining now", or the first hour in the next 48 with a 50% chance or 0.02 in. In the hour under way it reads "Rain likely within the hour".
- **Sunset:** the next one. **Overnight low:** the lowest hour of the next (or current) night.
- **Radar:** a link to RainViewer's map centred on the track. No track temperature: there's no
  source for it.

On iPhone the radar is in the app (MapKit with RainViewer tiles). RainViewer's free tiles stop at
zoom 7, so closer views are those tiles scaled up. The map zooms but doesn't pan with one finger, so
the page still scrolls. A forecast is marked out of date after 30 minutes or a failed fetch.

## Schedule (IMSA web)

The next event and its countdown on top, then the season as a timeline with the next event open and
its sessions grouped by day at the track.

## Where to watch

- **IMSA:** from the 2027 coverage announcement of December 3, 2026, using NBC Sports' copy.
  Races and qualifying have a platform; practice and the Roar weren't mentioned and read
  **Not announced**. An encore isn't counted as live coverage. The announcement's Detroit date
  (May 30) conflicts with IMSA's calendar, so no date is shown for that window.
- **NASCAR:** the race's network from the schedule feed. The feed names none for practice and
  qualifying, which read **Not listed**.

## Branding and legal

- Personal use on your own server, so team number art, track logos and manufacturer logos appear
  in the data. Track logos load in the browser (NASCAR blocks server fetches). Series identity
  comes from bar color and stripes; no series or sponsor logos in the chrome.
- Unofficial use of NASCAR's public feeds. Keep request rates low and credit "Timing data from
  public NASCAR feeds; unofficial" wherever it's published.
- **App icon** (`public/icon.svg`, `icon.png`, `apple-touch-icon.png`): an original speedometer
  drawing in the Cup stripe colors, used as favicon, home-screen and Unraid icon. Don't use SF
  Symbols or look-alikes; Apple's license forbids it.

## Accessibility

- Text meets 4.5:1 on every surface in both themes; large numbers and indicators 3:1 (tests
  enforce the text tokens, good and danger, series colors and bar text).
- Color never carries meaning alone: perf colors sit beside signed numbers, flags have outlines
  and tooltips, chart lines have labels and a legend, and the Chase tint is explained.
- Motion respects `prefers-reduced-motion`. Controls are real buttons and selects with labels.

## Cards (not built)

Image export was removed; these rules apply if it returns. Light theme, one finding per card, the
same header/body/footer on every card, 8 px grid with 56 px margins, readable at 375 px, PNG at 2×.
Formats: 1080×1350 (rankings), 1600×900 (charts), 1080×1080 (one driver), 1080×1920. No team art or
series logos on posted cards; credit your own handle.

## Backlog

- Track map with positions estimated between line crossings.
- Chase tie-break (wins first).
- Pace by stage, lap-time distribution, a median-lap pace option.
- Gray out pace views under caution.
- Pin Pos/Car/Driver when wide tables scroll on phones.
- IndyCar profile.
