# Stage 7: tidy-ups (nothing visible changes)

Details the Stage 7 list in `AUDIT-FIX-PLAN.md`. Branch `race-features`. Started December 26, 2026
at the owner's request, ahead of its "after the Rolex 24" slot; it lands before the Jan 18 freeze.
No new dependency. Nothing should look or behave differently.

Every item was checked against the code first. Where the list was wrong, the item is kept.

| Order | Item | Change |
| --- | --- | --- |
| 1 | `daytona-timing.json` | Keep `race-final`, the only snapshot the app reads; remove the 27 others and the `snapshots` list |
| 2 | `imsaTimingUrl`, `alKamelTimingUrl` | Remove; nothing reads them |
| 3 | Flag history `seen` | Remove, with the argument that fed it |
| 4 | Phone: `startSeen`, `observedAt`, `expectedAt`, `liveChecked` | Remove the unread properties |
| 5 | Phone: `StayAwake` | Only one save runs at a time, so one switch is enough |
| 6 | Comments | "Server's pick" where the owner can now pick, and `config.ts`'s `dataDir` |
| 7 | Docs | README (IMSA, iPhone, ntfy, API table), Docker and Unraid descriptions, DESIGN.md's "future" line, removed features in the older plans |

## Kept, against the list

- **Server `startSeen`:** the web dashboard uses it, and an older phone app requires it.
- **Server `observedAt` and `expectedAt`:** the installed phone app requires `observedAt`, so a new
  server without it would blank the phone's weather until reinstalled. Nothing needs `expectedAt`; it
  stays beside `observedAt` because both cost nothing.

## Done when

- `npm test`, `npm run build`, and the iOS build and tests pass.
- Opus review, then commit.
