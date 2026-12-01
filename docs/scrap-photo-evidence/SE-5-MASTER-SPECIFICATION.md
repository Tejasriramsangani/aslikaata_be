# ASLI KAATA — SE-5 CONTINUOUS IMPLEMENTATION, PERFORMANCE CORRECTIONS AND CONNECTED ACCEPTANCE

## 1. Current acceptance decision

SE-5 remains OPEN.

The latest implementation corrections are reviewed and conditionally accepted at development level.

Preserve:

- Admin current-page evidence batch retrieval.
- Complete bounded image decoding.
- Corrupted, truncated, oversized and animated image rejection.
- Customer stale response protection.
- Customer object URL cleanup.
- Customer upload cancellation.
- Employee evidence tests: 9/9 passed.
- Admin employee evidence breakdowns.
- Admin summary-card filter corrections.
- Admin export error handling.
- Admin zoomed-photo panning.
- Customer Android APK build.
- All existing security, PCS, OTP and financial safeguards.

Latest backend baseline:

- 1,254 passed.
- 31 skipped.
- Zero failed.

Do not unnecessarily reimplement completed corrections.

## 2. Persist the complete master specification

You reported that the original 30-phase and 40-scenario master specification was unavailable in the accessible attachment.

Resolve this execution-context problem immediately.

Use the complete SE-5 master specification supplied by the user.

Create the following persistent project documentation:

- `docs/scrap-photo-evidence/SE-5-MASTER-SPECIFICATION.md`
- `docs/scrap-photo-evidence/SE-5-REQUIREMENT-TRACEABILITY.md`
- `docs/scrap-photo-evidence/SE-5-ACCEPTANCE-SCENARIOS.md`
- `docs/scrap-photo-evidence/SE-5-EXECUTION-STATUS.md`
- `docs/scrap-photo-evidence/SE-5-FINAL-ACCEPTANCE-REPORT.md`

Preserve the actual complete requirements.

Do not reconstruct missing requirements from assumptions.

Maintain a persistent execution tracker containing:

- Requirement ID.
- Implementation status.
- Source location.
- Behavioral test.
- Connected acceptance status.
- Defects.
- Corrections.
- Remaining blockers.

Update the tracker during implementation.

Documentation must support implementation continuity, not replace implementation.

## 3. Immediate priority — Correct Admin large-volume performance

The latest report confirms that Admin evidence reporting loads all matching records into application memory.

This is a genuine development gap.

Inspect every relevant method in `AdminPickupEvidenceService` and related controllers.

Correct:

- Unbounded matching-record retrieval.
- Application-memory filtering.
- Application-memory sorting.
- Application-memory pagination.
- Unbounded employee-wise reporting.
- Unbounded summary metric calculations.
- Unbounded CSV export preparation.
- Repeated database queries.
- N+1 queries.
- Unnecessary provider requests.

Use appropriate MongoDB aggregation, indexed queries, database-level filtering, database-level sorting, database-level pagination and bounded processing.

Where appropriate, use aggregation stages such as `$match`, `$lookup`, `$group`, `$project`, `$sort`, `$skip`, `$limit` and `$facet`.

Do not introduce unnecessarily expensive aggregation pipelines.

Verify actual query plans and index usage when authorized MongoDB infrastructure is available.

Preserve accurate:

- Customer photo counts.
- Applicable purchase-line counts.
- Verified line counts.
- Pending line counts.
- Failed line counts.
- Missing evidence counts.
- Finalized evidence coverage.
- Employee attribution.
- Legacy classification.
- Not Applicable classification.
- Evidence exception classification.
- Summary metrics.
- Filtered totals.

Preserve role, Service Location and division isolation throughout aggregation.

Authorization restrictions must be applied before unauthorized records can contribute to results.

## 4. Admin performance acceptance

Implement meaningful tests covering:

- More than 100 pickups.
- Multiple pages.
- Large synthetic datasets.
- Later-page retrieval.
- Employee filtering.
- Capturing employee filtering.
- Date-range filtering.
- Evidence status filtering.
- Search.
- Sorting.
- Accurate summary metrics.
- Accurate filtered totals.
- CSV consistency.
- Unauthorized record exclusion.
- Stable pagination.
- Bounded application-memory processing.

Where authorized isolated infrastructure is available, perform controlled synthetic performance testing using increasing record volumes.

Suggested volumes:

- 100 records.
- 1,000 records.
- 10,000 records.

Larger datasets may be tested only where infrastructure capacity and authorization permit.

Record:

- Query duration.
- Response duration.
- Records examined.
- Records returned.
- Index usage.
- Application memory behavior.
- Number of database queries.

Do not perform uncontrolled load testing against operational infrastructure.

Do not invent performance measurements.

## 5. Complete mandatory evidence enforcement audit

Reinspect every SE-1.4 requirement.

Verify:

- Omitted purchase-line bypass prevention.
- Customer evidence bypass prevention.
- Cross-line evidence reuse prevention.
- Cross-pickup evidence reuse prevention.
- Duplicate provider asset rejection.
- Missing evidence rejection.
- Pending evidence rejection.
- Failed evidence rejection.
- Historical exception restrictions.
- Finalized evidence immutability.
- Atomic purchase finalization.
- Identical retry handling.
- Conflicting retry rejection.
- Downstream settlement restrictions.

Implement missing safeguards and behavioral tests.

Do not treat existing source code as sufficient acceptance evidence.

## 6. Complete Customer App behavioral verification

Inspect and verify all remaining Customer App requirements from the master specification.

Include:

- Optional photo upload after booking.
- Booking without photographs.
- Camera.
- Gallery.
- Multiple selection.
- Preview.
- Optimization.
- Orientation correction.
- Metadata protection.
- Actual upload progress.
- Controlled concurrency.
- Cancellation.
- Retry.
- Removal.
- Replacement.
- Failed replacement preserving original.
- Maximum photo limits.
- Browser refresh restoration.
- Application restart restoration.
- Sign-out and subsequent sign-in restoration.
- Lifecycle restrictions.
- Session isolation.

Preserve the latest stale response and object URL corrections.

Implement missing functionality rather than merely documenting it.

## 7. Complete Employee App behavioral verification

Preserve the latest 9/9 evidence test results.

Verify:

- Requested purchase lines.
- Additional purchase lines.
- Duplicate-product lines.
- Server-owned line identities.
- Visible Capture Scrap Photo controls.
- Camera-only native workflow.
- Preview.
- Retake.
- Cancellation.
- Upload.
- Verification.
- Retry.
- Independent evidence states.
- Weight preservation.
- Rate preservation.
- Mandatory continuation restriction.
- Finalized evidence restoration.
- SUMMARY_READY navigation.
- Customer photo visibility.
- Assignment authorization.

Rebuild the Employee Android APK using the latest compatible source and dependency state.

Do not assume the earlier APK includes the latest changes.

## 8. Complete security verification

Execute the remaining security requirements from the master specification.

Include:

- Cross-customer access.
- Cross-pickup access.
- Unassigned employee access.
- Former employee access.
- Cross-line evidence reuse.
- Unauthorized Admin access.
- Service Location isolation.
- Division isolation.
- Private media retrieval.
- Export authorization.
- Review authorization.
- Expired upload authorization.
- Provider identity mismatch.
- Finalized evidence mutation.
- Session expiration.
- Sensitive frontend state cleanup.
- Secret protection.

Complete meaningful behavioral tests.

## 9. Complete concurrency and lifecycle verification

Investigate the 31 skipped backend tests.

Identify every relevant database-backed lifecycle, transaction and concurrency test.

Do not remove skip conditions merely to make tests execute against an unapproved database.

Use the existing authorized isolated MongoDB test harness.

Verify:

- Concurrent photo authorization.
- Maximum photo capacity.
- Duplicate completion.
- Concurrent replacement.
- Concurrent removal.
- Upload during cancellation.
- Upload during purchase processing.
- Employee reassignment during upload.
- Line removal during upload.
- Retake during verification.
- Finalization during verification.
- Concurrent finalization.
- Transaction rollback.
- Stale request rejection.
- Idempotency.

Where actual database execution is unavailable, complete all possible source and isolated behavioral tests and identify the exact missing prerequisite.

## 10. Complete media cleanup and retention

Inspect existing cleanup functions.

Verify:

- Expired authorizations.
- Abandoned uploads.
- Failed verification assets.
- Removed photographs.
- Superseded photographs.
- Orphan assets.
- Namespace restrictions.
- Provider ownership.
- Finalized evidence protection.
- Cleanup concurrency.

Do not invent destructive retention policies.

Do not delete operational assets.

Do not modify finalized evidence.

## 11. Complete actual connected acceptance

All four localhost services responded to HTTP checks.

This establishes service reachability only.

It does not establish authenticated functionality.

Continue using actual running applications and authorized isolated infrastructure.

Verify:

- Actual Customer App authentication.
- Actual Employee App authentication.
- Actual Admin authentication.
- Actual pickup booking.
- Actual customer photo upload.
- Actual Cloudinary upload.
- Actual provider verification.
- Actual MongoDB persistence.
- Actual employee customer-photo visibility.
- Actual employee purchase-line creation.
- Actual employee photo upload.
- Actual mandatory evidence enforcement.
- Actual measurement finalization.
- Actual Admin evidence visibility.
- Actual private media retrieval.
- Actual financial isolation.

Execute all 40 scenarios from the persisted master specification.

Do not substitute seeded records for actual upload acceptance.

Do not substitute mocked provider responses for actual Cloudinary acceptance.

Do not bypass authentication or database isolation.

If approved test sessions or infrastructure are unavailable, identify the exact missing prerequisite and continue unaffected work.

## 12. Complete actual rendered UI/UX

Run the actual Customer, Employee and Admin applications.

Inspect actual rendered screens.

Capture screenshots of:

Customer:

- Booking confirmation.
- Optional photo upload.
- Source selection.
- Preview.
- Upload progress.
- Verification.
- Retry.
- Multiple photographs.
- Photo management.
- Read-only state.

Employee:

- Customer Scrap Photos.
- Weighing screen.
- Capture Scrap Photo.
- Independent purchase lines.
- Photo preview.
- Retake.
- Verified evidence.
- Failed evidence.
- Mandatory continuation.
- Purchase review.

Admin:

- Pickup Management evidence indicators.
- Centralized monitoring.
- Employee-wise tracking.
- Customer gallery.
- Employee evidence.
- Comparison.
- Full-resolution viewer.
- Zoom and pan.
- Timeline.
- Exceptions.
- Review notes.
- Export.

Correct actual UI/UX defects.

Preserve ASLI KAATA branding and existing application architecture.

Label fixture-based screenshots separately from connected screenshots.

## 13. Complete Android readiness and acceptance

Customer Android APK compilation has passed.

Preserve the successful build configuration.

Complete the latest Employee Android APK compilation.

Record both actual APK paths.

Where a physical device is available, verify native camera, gallery where applicable, permissions, upload, verification, retry and restoration.

Do not repeatedly stop unrelated implementation because physical Android access is unavailable.

Do not claim native acceptance from browser testing or successful APK compilation.

## 14. Complete financial regression

Preserve PCS, OTP, settlement, reconciliation and automated online payout safeguards.

Verify photo operations do not independently create:

- Settlements.
- Invoices.
- Receipts.
- Financial journals.
- Payment instructions.
- Payouts.

Use actual before-and-after database verification where authorized.

Preserve `AK-SE2-20261128` unchanged.

Do not enter its customer code.

Do not initiate live payouts.

Do not modify production financial settings.

## 15. Complete all final regressions

After genuine corrections, execute:

Backend:

- Complete evidence-specific tests.
- Relevant database-backed tests where authorized.
- Full regression.
- TypeScript.
- Relevant ESLint.
- Production build.
- Git diff validation.

Customer:

- Complete evidence tests.
- Existing regression.
- TypeScript.
- ESLint.
- Production build.
- Capacitor sync.
- Android build.

Employee:

- Complete SE-2 evidence tests.
- SE-3 integration tests.
- Existing regression.
- TypeScript.
- ESLint.
- Production build.
- Capacitor sync.
- Android build.

Admin:

- Complete evidence tests.
- Performance-related tests.
- Existing regression.
- TypeScript.
- ESLint.
- Production build.
- Git diff validation.

Do not weaken tests or artificially inflate passing test counts.

## 16. Final consolidated acceptance

Complete the persistent traceability matrix for all 30 phases.

Complete the individual acceptance status of all 40 scenarios.

Report:

- Actual implemented functionality.
- Actual corrected defects.
- Actual source changes.
- Actual test results.
- Actual performance results.
- Actual MongoDB results.
- Actual Cloudinary results.
- Actual screenshots.
- Actual Android builds.
- Actual native acceptance.
- Actual security verification.
- Actual financial isolation.
- Exact remaining external blockers.

Clearly distinguish:

- Source implementation.
- Isolated behavioral verification.
- Browser verification.
- Connected database verification.
- Connected provider verification.
- Native Android verification.

## FINAL EXECUTION INSTRUCTION

Continue immediately.

Do not stop after fixing Admin performance.

Do not stop after generating documentation.

Do not stop after successful compilation.

Do not repeatedly return partial reports and wait for approval.

Complete every remaining SE-5 requirement that can be implemented and verified within the available authorized environment.

Use the persisted master specification as the authoritative requirement inventory.

Parallelize independent activities where supported.

Use focused tests during implementation and full regression at meaningful checkpoints.

If an external dependency is unavailable, record the blocker and continue unaffected work.

Do not create SE-6.

Do not deploy to production.

Do not initiate live payouts.

Finish SE-5 comprehensively and provide evidence-backed final acceptance.