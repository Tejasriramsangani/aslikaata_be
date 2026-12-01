# SE-5 acceptance evidence register

The continuation brief refers to 40 earlier numbered scenarios but does not include their IDs or full text. This register records only scenarios and acceptance statements actually present in the available brief. It does not claim to replace the absent numbered inventory.

| Scenario group | Development evidence | Connected status | Current result / blocker |
| --- | --- | --- | --- |
| Admin reporting: >100 rows, later pages, role scope, employee and capture filters (including failed-only attempts), date/status/search/sort, summary metrics and stable paging | Mingo aggregation tests over 10,000 synthetic rows; employee breakdown paging tested across 60 groups; latest Admin aggregation suite 11 passed | MongoDB query plans and authenticated Admin UI not run | Development behavior tested; Mongo query plan and UI remain unverified |
| Admin CSV: filtered data consistency and bounded processing | Cursor-based export implementation and unit/behavioral coverage | Actual large export against Mongo and browser download not run | Source implementation present; connected behavior pending |
| Mandatory employee evidence: exact pickup/line/employee association, no URL trust, duplicate/cross-line rejection, verification state | Focused ownership, authorization, decoder, finalization and valuation suites | Cloudinary + persisted finalization not run | Development-tested; provider and transaction acceptance pending |
| Omitted-line bypass | New test rejects an otherwise valid subset while another server-owned line remains active; removed lines excluded | Persisted pickup finalization not run | Fixed and behaviorally tested in current change |
| Customer photo workflow: booking without photos, camera/gallery selection where supported, preview, cancellation, retry/removal/replacement, refresh/session restoration | Existing Customer cancellation test (2 passed), TypeScript/lint/build from prior continuation | Authenticated browser, provider, restart and sign-out/in not run | Partial development evidence; remaining lifecycle acceptance pending |
| Employee per-line photo workflow: independent lines, required capture, retry, preservation of weights/rates and finalization gate | Employee evidence/API tests (9 passed), APK build recorded in prior continuation | Native camera, authenticated upload and finalization not run | Browser/device completion pending |
| Admin monitoring: coverage, employee summary, gallery/viewer, timeline, exceptions and export | Admin TypeScript/lint/build and source checks recorded in prior continuation | Rendered authenticated screens/screenshots not run | Build-level only; UI acceptance pending |
| Access and tenant isolation: customer, pickup, employee, role, service location/division, media and export | Focused mocked authorization/ownership tests | Cross-role persisted requests not run | Development tests only |
| Concurrency/idempotency: duplicate upload/verification/finalization, remove/replace races, cancellation/reassignment and rollback | Conditional writes, versioning/leases and source tests | MongoDB replica-set race/rollback tests not run | Source/behavior tests partial; database prerequisite missing |
| Cleanup and retention: stale authorizations, abandoned/failed/removed assets, finalized protection | Bounded cleanup implementation and focused tests | Cloudinary asset lifecycle not run | Provider verification pending; no operational asset deletion performed |
| Financial isolation | No financial execution code changed in this continuation; backend regression tests | Before/after persisted financial assertions not run | Database proof pending; no payouts or business records changed |
| Android: camera/permissions/upload/retry/restore | Customer and Employee debug APK compilation recorded | No authorized device during this execution | Native acceptance not run |

## Original 40 scenarios

Status: **Not individually traceable**. The provided continuation does not contain the original list. Attach that inventory to map each original scenario ID and preserve its exact acceptance condition; do not infer that grouped tests satisfy every scenario.
