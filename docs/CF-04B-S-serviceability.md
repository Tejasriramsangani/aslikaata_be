# CF-04B-S - Vijayawada city serviceability

## Current rule

Normal customer access has no serviceability gate. The new pickup request endpoint alone requires a fresh device fix, a customer-owned saved address and Google reverse geocoding of both coordinate sets. The server compares the structured `city`, `state` and `country` values after Unicode, capitalization and whitespace normalization. Only exact `Vijayawada` / `Andhra Pradesh` / `India` matches are accepted. Free text city labels, formatted address substrings, PIN codes and polygons do not authorize a booking. Google geocoding is an existing integration; no new provider was added.

The customer app checks the current GPS fix through the existing Google endpoint when submitting and the backend repeats geocoding at the authoritative submission. The existing location helper reuses only a permitted fix younger than 30 seconds and does not track in the background. If location verification fails, the booking flow requests another check while normal browsing remains open. The existing canonical `VJA_C` division remains the operational owner for successful pickups. Admin on-behalf booking remains rejected; other Super Admin functions are unchanged.

The customer sheet uses the heading **We're not in your city yet!**, the description **Our doorstep scrap collection service is currently available only in Vijayawada, Andhra Pradesh.**, and **Continue Browsing** / **Check Location Again** actions. When location is unavailable it requests location verification with the same actions.

## Automated acceptance, 2026-12-08

| Scenario | Result |
|---|---|
| Current and address in Vijayawada | PASS - authenticated HTTP 201, real isolated MongoDB pickup created. |
| Current in Vijayawada, address in Guntur | PASS - HTTP 400, zero operational collection delta. |
| Current in Guntur, address in Vijayawada | PASS - HTTP 400, zero delta. |
| Both in Guntur | PASS - HTTP 400, zero delta. |
| Missing, stale or inaccurate device fix | PASS - HTTP 400 and verification requested; zero delta. |
| Another customer's address or direct API city spoof | PASS - rejected before booking writes. |
| No polygon or approval metadata on VJA_C | PASS - eligible HTTP booking created. |
| Admin on-behalf request | PASS - rejected with zero booking writes. |
| Catalog browsing, OTP login/registration route and authenticated profile with outside location | PASS - HTTP 200 in controller suite. |
| Existing pickup list, detail and eligible cancellation | PASS - authenticated HTTP access in isolated MongoDB suite. |
| Employee and vehicle operations | PASS - authenticated directory and fleet checks with real isolated MongoDB records. |

The connected run used a fresh test-only replica set under `D:\ASLI-KAATA-TestInfrastructure`, actual NestJS HTTP controllers and real Mongoose collections. Google responses were controlled test fixtures; live Google API calls were not made. Each rejected request asserted identical before/after counts for pickups, outbox events, pickup events, settlements, payment instructions, notifications and assignments. Final counts after **two successful bookings**, one eligible cancellation and operational fixtures: pickups **2**, outbox events **2**, pickup events **0**, settlements **0**, payment instructions **0**, notifications **0**, assignments **0**, employee profiles **3**, vehicles **2**. The two outbox events belong to successful bookings. No production database was used.

Regression checks: **10 files / 91 tests passed**. Backend build and customer frontend production build passed. Customer frontend `tsc --noEmit` passed. The full backend test-source TypeScript check remains at **304 pre-existing errors**, with zero diagnostics in the CF-04B-S serviceability tests; see REG-01 in the master issue register.

## Files changed for CF-04B-S

- Backend: `src/modules/routing/services/serviceability.service.ts`, `src/modules/routing/schemas/division.schema.ts`, `src/modules/routing/services/division.service.ts`, `src/modules/geo/google-geo.service.ts`, `src/modules/geo/geo.module.ts`, `src/modules/pickups/pickups.service.ts`, `src/modules/pickups/pickups.module.ts`, `src/common/filters/global-exception.filter.ts`.
- Customer app: `src/lib/pickup-serviceability.ts`, `src/components/ServiceUnavailableSheet.tsx`, `src/components/booking/RequestPickupScreen.tsx`, `src/components/booking/ReviewRequestStep.tsx`.
- Acceptance fixtures: `test/serviceability.spec.ts`, `test/loc02-pickup-serviceability.spec.ts`, `test/pickup-serviceability-http.spec.ts`, `test/pickup-serviceability-mongo-connected.spec.ts`, `test/dashboard-remaining.spec.ts`, `test/quick-scrap-types.spec.ts`.
- Documentation: this report, `docs/CF-04C-boundary-review.md`, `docs/CF-04C-connected-acceptance.md` (marked historical).
- Removed obsolete CF-04C scripts: `scripts/configure-vijayawada-boundary.mjs`, `scripts/prepare-vijayawada-boundary-candidate.mjs`.

The pre-existing division boundary field and old geographic research assets are retained for historical/admin use. Neither participates in customer booking. No local commit, push or deployment was performed.
