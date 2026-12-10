# CF-04C connected acceptance - 2026-12-08

**Historical result, superseded by CF-04B-S.** The polygon acceptance described below is no longer the booking policy.

## Execution scope

The opt-in suite `test/pickup-serviceability-mongo-connected.spec.ts` ran through actual authenticated NestJS HTTP controllers and real Mongoose models against an isolated loopback MongoDB replica set. The replica set used the existing `D:\ASLI-KAATA-TestInfrastructure` binary and a newly created test-only data directory. The sole VJA_C division used a **synthetic approved rectangular polygon within this isolated database only**. Unrelated catalogue, slot, financial-readiness and notification dependencies were controlled test doubles; pickup, address, division, employee, user, vehicle and side-effect collections were real MongoDB collections. This is not an operational approval of the DataMeet candidate.

The single-process runner `node scripts/run-cf04c-connected-direct.mjs` was used because Vitest's worker process exited before executing cases under the host's limited free virtual memory. It transpiles the same test source and runs its assertions without Vitest workers. The final run reported **7 groups passed, 0 failed**.

| Case | Connected result | Evidence |
|---|---|---|
| A | PASS | Inside physical and address coordinates created one pickup (HTTP 201). |
| B | PASS | Outside physical coordinate rejected (HTTP 400). |
| C | PASS | Outside address coordinate rejected (HTTP 400). |
| D | PASS | Both outside rejected (HTTP 400). |
| E | PASS | Missing, stale and inaccurate GPS each rejected (HTTP 400). |
| F | PASS | Another customer's address rejected (HTTP 400). |
| G | PASS | Missing and self-intersecting boundary each failed closed (HTTP 503). |
| H | PASS | Admin on-behalf request rejected (HTTP 503). |
| I | PASS | Saved successful pickup references the canonical VJA_C division ID. |
| J | PASS | Pickup count unchanged for each of the ten rejected requests. |
| K | PASS | Outbox count unchanged for each rejected request. |
| L | PASS | Assignment, event, settlement, payment instruction and notification counts unchanged for each rejected request. |
| M | PASS | Existing pickup list and detail GET endpoints returned HTTP 200. |
| N | PASS | Eligible existing pickup cancellation returned HTTP 201. |
| O | PASS | Authenticated admin directory returned three persisted profiles: one active approved on duty, one active approved off duty, one suspended. Its operational summary counted one on duty and one off duty. Authenticated fleet summary returned two persisted vehicles; ACTIVE was available and MAINTENANCE was unavailable. |

All collection counts began at zero in the fresh isolated database. Every rejected request captured the same before and after counts for `pickups`, `outboxevents`, `pickupevents`, `settlements`, `paymentinstructions`, `notifications` and pickup assignments. Thus the measured delta for each of those collections was **0** across ten rejected requests. After the successful booking, eligible cancellation and case O fixtures, the final counts were: pickups **1**, outbox events **1**, pickup events **0**, settlements **0**, payment instructions **0**, notifications **0**, assignments **0**, employee profiles **3**, vehicles **2**. The single outbox event belongs to the successful booking.

## Regression and build checks

- Focused serviceability, canonical location, HTTP, dispatch vehicle and employee default-location tests: **7 files, 48 tests passed**.
- Backend production build (`npm.cmd run build`): **passed**.
- Customer frontend and employee frontend (`tsc.cmd --noEmit`): **both passed**, run sequentially.
- Full backend TypeScript check including test sources: **304 errors**, matching CF-04B; **0 errors in this connected test**. Tracked as REG-01 in `../../docs/stabilization/MASTER-ISSUE-REGISTER.md`.

## Remaining activation gate

The geographic candidate is **UNAPPROVED**. The 2018 DataMeet file's 77 historical wards disagree with a 2024 64-ward profile and the 2026 86-ward gazette. Current operational coverage and source reuse terms must be reviewed and explicitly approved before an operational polygon is configured. No staging or production boundary was applied in CF-04C.
