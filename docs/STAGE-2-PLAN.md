# Stage 2: server ready for Unraid (by Jan 8)

Details the Stage 2 table in `AUDIT-FIX-PLAN.md` (approved December 25, 2026). Server only: no
iPhone or web change, no new dependency.

## What gets built

| Item | What could happen today | Fix | Done when |
| --- | --- | --- | --- |
| S19 | A data folder the server can't write to still reports healthy, so recordings and alert settings are lost without a sign | `server/dataDir.ts` writes a probe file in `/data` and its `live`, `nascar` and `imsa` folders. `/api/v1/health` answers 503 and Unraid shows the container unhealthy; the log says why at start | A folder that can't be written reports degraded, then healthy once fixed |
| S18 | Half a NASCAR download replaces the good saved copy | `nascarReplay.ts` reads the answer before saving it, keeps the old copy if it is cut off, and writes through a temporary file (also for number badges) | A cut-off answer serves and keeps the old copy |
| S16 | Anyone on the home network can send endless test alerts (using up ntfy's daily free messages, which red flags need) or huge requests | Test alerts: one per 10 seconds, 20 a day. Settings requests: 16 KB at most. No password (decision D3) | Tests for both limits |
| N2 | A new Unraid install has no guides, car pictures, venue maps or ntfy topic | Copy steps in `README.md`, the Unraid template and compose file say the same about ownership | Steps followed on Unraid; phone loads a guide and a map and gets one test alert |

## Order

1. A failing test for S19, S18 and S16.
2. The fixes, then `npm test` and `npm run build`.
3. Docker image build and a run with a folder it can't write to.
4. Opus review of this stage, plus the last three Stage 1 fixes, which were not re-reviewed.
5. Owner: approve the push and the merge to `main` (outside any race session), then follow the
   Unraid steps in `README.md`.
