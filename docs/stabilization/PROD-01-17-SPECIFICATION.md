# PROD-01 to PROD-20 specification

Authoritative working baseline: 2026-12-06. The latest user instructions in this conversation supersede conflicting earlier PROD prompts. This file records only requirements whose wording is available; missing wording must be supplied before acceptance. The existing UX-01–21 register and earlier stabilization documents remain historical evidence.

## Known requirements

### PROD-20 — Complete piece-based scrap collection
- **Repositories:** `aslikaata_be`, `aslikaata_admin_fe`, `customerApp_fe`, `employee_fe`.
- **Catalogue/Admin:** Determine active PIECE products dynamically by pricing model, preserve product identity/catalogue data and KG products, and expose KG, fixed-per-piece and range-per-piece price configuration/history. A product is collectible when active, mapped to a customer-selectable scrap type, and has a valid published rate. Newly configured piece products must enter category-based mappings automatically. Products without a published rate may remain configured but must be blocked at financial measurement/finalization. Do not add a manual piece-collection activation switch.
- **Customer:** Display rates with their correct unit; allow mapped piece products and pickups mixing KG and PIECE. A pickup mapped only to piece products must not require estimated weight, and must accept a positive whole-number estimated piece count. KG or mixed mappings continue to require the existing weight range. Keep payment choices, booking confirmation, summary and invoice unit-aware.
- **Employee:** Preserve weighing for KG lines. PIECE lines use positive whole-number quantity, increment/decrement and direct entry, show the published per-piece rate and calculated estimate, and support add/edit/remove before finalization. Require server-owned photo evidence for every purchase line. Allow KG and PIECE lines in one pickup.
- **Backend/financial integrity:** Resolve unit from the current server catalog and published rate, never from client totals. Calculate KG as net measured grams × applicable per-KG rate with the existing paise rounding, and PIECE as positive integer quantity × applicable per-piece rate. Reject wrong-unit fields, invalid/fractional/negative quantity, missing or invalid rate, missing evidence, unauthorized employee, stale pricing model/rate and missing required range valuation reason. Snapshot unit, piece count or measured weight, applied rate and amount. Persist separate net weight and piece totals; expose them in summaries, invoice lines/totals, Cash/UPI settlement records and Admin reports. Do not treat a piece as a kilogram. Preserve vehicle ownership/authorization/compliance, OTP confirmation, settlement controls and finalized/historical snapshots.
- **Regression:** No KG product reclassification; no historical transaction rewrite. No client financial total becomes authoritative. Existing KG intake, unit pricing, rate revisions, line evidence, purchase-line ownership, authorization, Cash/UPI settlement and inventory receipt behavior remain enforced. Do not apply bulk changes to a shared or unverified Atlas database.
- **Migration:** Provide only an idempotent report/dry-run plan that enumerates active piece products, valid published rates and active scrap-type/category mappings. No production apply path until environment separation is verified and separately authorized.
- **Superseded:** Deliberate rejection of PIECE collection in otherwise valid collection requests; “Price only” / “Piece collection is not enabled yet” behavior for eligible mapped products; any kilogram-only assumption in collection summaries/invoices.
- **Acceptance evidence:** Dynamic catalog inspection; Admin→Customer→Employee mapped product/rate synchronization; KG-only, piece-only and mixed request/measurement; quantity edit/remove; bad quantity, missing rate/evidence rejection; server amount recomputation; Customer summary and OTP; Cash and UPI settlement; invoice and Admin report; historical record equality. Use an isolated integration database and actual HTTP/API/UI paths; synthetic previews and TypeScript checks alone do not establish connected acceptance.

### PROD-04 — Customer bottom navigation
- **Repositories:** `customerApp_fe`.
- **Latest approved requirements:** Five equal items in order Home, Rates, Schedule, My Pickups, Profile. House, rupee, simple plus, package, user icons retain matching geometry at 24 px between active and inactive states. Active filled green #1B5E3A icon has only a 48 × 32 px rgba(27,94,58,.12) rounded icon background; green 600 label sits below; no underline. Inactive outline icons and 500 labels are #6B756F. White flat bar, safe areas, 44 px targets, 150 ms transitions, no movement. Route including nested and back navigation controls active state.
- **Acceptance:** All five route states and 320, 360, 390, 412, 430 px widths render without clipping, shifting, overlap or overflow; taps keep original routes.
- **Regression:** Preserve native safe area and route behavior.
- **Superseded:** Earlier full-item green capsule, underline, floating container, heavy shadow and calendar plus Schedule icon designs.
- **Evidence:** Source, browser screenshots for every state/width, route/back checks, physical native check when available.

### PROD-06 — Popular Rates
- **Repositories:** `customerApp_fe`; Backend catalogue as data source.
- **Latest approved requirements:** Two columns, three rows, six unique active catalogue products per swipeable page, three pages maximum and eighteen distinct products maximum. Preserve card art, names, live prices and badges. Pages fit without clipping or adjacent exposure; smooth snapping and synchronized green/grey indicators; no autoplay or fabricated fillers. Product taps retain Rates navigation, category selection, scroll and highlight.
- **Acceptance:** All three pages render at five specified mobile widths when 18 products exist; fewer products render gracefully; no duplicates or overflow; product tap behavior works.
- **Regression:** Do not change catalogue pricing or card design.
- **Superseded:** Previous 2 × 2 layout.
- **Evidence:** Catalogue data inspection, browser pages/screenshots and interaction checks.

### PROD-07 — Schedule Pickup
- **Repositories:** `customerApp_fe`, `aslikaata_be`, `aslikaata_admin_fe` for creation interfaces; `employee_fe` only where historical settlement is displayed.
- **Latest approved requirements:** Preserve existing sections, order, card visuals and booking validation. Fixed edge-to-edge white header with centered matching page title and a 44 px back-arrow target that navigates directly Home. White page background. Two image-left/text-right vehicle cards use supplied recognizable transparent Bike/Scooty and Auto illustrations; enlarge their display area about 25–30% without increasing card height, preserving aspect ratio and optimized assets. Scrap Rates is green underlined text on a transparent background. Cash and UPI remain equal-width cards with the user-supplied `cash-icon.svg` and `upi-payment-icon.svg` illustrations centered beside their labels. Preserve each SVG's visual representation in both selected and unselected states; do not recolor or invert the artwork. A compact white backing may be used on the selected green card to keep the supplied artwork legible. Cash defaults; selecting UPI preserves auto-scroll behavior. Scrap chips follow the same hierarchical order as the admin catalogue. Each content-sized card and its product name stay on one line; when a card does not fit, the whole card moves to the next row. Keep 6–8 px gaps, illustration-left/text-right styling, no check icons and no horizontal overflow. Use current active Backend scrap types and stable IDs only. Retain Estimated Weight, Address/Change, date strip, time grid and Cash/UPI payment cards. Selecting UPI reveals its field and smoothly scrolls it fully above the fixed CTA after render, without focusing the keyboard; preserve entered UPI ID and validation. Remove Donation from all new pickup choices and reject it through APIs; preserve historical and active Donation records. Selected addresses use a light green surface, green icon treatment and compact light-green SELECTED badge across address and location selection interfaces; unselected cards stay white. Hide global bottom nav on request page only. Fixed green Confirm Pickup button with 16 px side margins and safe-area clearance, with no content obstruction. Native back remains functional.
- **Acceptance:** Actual Cash and valid UPI requests persist in isolated database; invalid/missing UPI and new Donation requests fail through customer and direct admin/API paths; historical Donation remains readable/unchanged. Rendered header, back action, vehicle assets, content-sized chips, UPI reveal/scroll, footer and all other-screen nav behavior pass at 320/360/390/412/430 px; native device check when available.
- **Regression:** Preserve Cash/UPI settlement, historical Donation reads, all existing selection and booking flows.
- **Superseded:** Prior Schedule redesign proposals, the no-back-button instruction, generic vehicle SVGs, rigid two-column scrap-chip grid and historical UX entries permitting new Donation bookings.
- **Evidence:** Isolated Backend/MongoDB integration test, focused unit tests, five-width mobile browser screenshots/metrics, original/optimized vehicle asset byte sizes, native device test.

### PROD-10 — Home location icon
- **Repositories:** `customerApp_fe`.
- **Latest approved requirements:** Existing filled pin geometry, size, alignment, interaction and header remain; pin returns to #1B5E3A.
- **Acceptance:** Mobile Home render confirms green pin and unchanged behavior.
- **Regression:** No other header redesign.
- **Superseded:** Yellow pin.
- **Evidence:** Source and rendered Home screenshot.

### PROD-11 — Section headings
- **Repositories:** `customerApp_fe`.
- **Latest approved requirements:** Use actual rendered How It Works heading typography as the shared section-heading token: font family, size, weight, line height and letter spacing. Apply to equivalent Home, Popular Rates, How It Works, Scrap Rates and category headings in brand green #1B5E3A. Preserve title/product/supporting text hierarchy.
- **Acceptance:** Computed typography matches at equivalent mobile hierarchy and headings render consistently.
- **Regression:** Preserve other text scales.
- **Superseded:** Arbitrary heading enlargement or inconsistent weights.
- **Evidence:** CSS token, computed browser styles and screenshots.

### PROD-12 — Schedule Pickup Scrap Rates sheet
- **Repositories:** `customerApp_fe`.
- **Latest approved requirements:** Keep title, description, close action, search and horizontal category chips fixed in a continuous white header; scroll only the product catalogue vertically and keep category chips horizontally scrollable. Remove the divider after the title. Tapping a category selects it immediately, scrolls its authoritative category-ID section to the top of the catalogue viewport and reveals its chip. Manual catalogue scrolling updates the active chip and reveals it as needed. All returns to catalogue start. The catalogue background spans the full sheet width and height in #F4F6F5, including behind cards and inter-card gaps. Close control has a brand-green accessible focus state. Preserve search, backend ordering, three-column cards, rates and data; reset invalid category selection when filtering. Avoid scroll feedback loops; hide scrollbars without disabling scrolling and prevent the underlying booking page from scrolling while the sheet is open.
- **Acceptance:** Test All plus first, middle and last category selection and manual reverse synchronization; verify fixed header/search/chips and independent scroll containers at 320/360/390/412/430 px.
- **Regression:** Do not change catalogue mappings, rates, category/product order or product records.
- **Superseded:** Previous embedded mode where the entire rates sheet scrolled as one surface.
- **Evidence:** Browser interaction metrics/screenshots; connected catalogue tests if using live backend data.

### PROD-18 — Additional Details after booking
- **Repositories:** `customerApp_fe`, Backend preparation and photo APIs.
- **Latest approved requirements:** Show a compact green success banner. Keep scrap photos optional and label the section Add Scrap Photos; preserve camera/gallery upload, five-photo maximum, previews, individual removal, compression, progress, retry and failure behavior. Show only supported Cutting Tools and Ladder requirements in compact two-column cards with recognizable marks, clear selected state and full labels. Remarks are optional, multiline, limited to 300 characters, counted and focused accessibly. Update Details is primary green and Skip is outlined green; both full width with consistent sizing. Preserve submission deduplication and entered values after failure. The full page uses one bounded vertical scroller, safe-area padding and keyboard-aware remarks positioning; all sections/actions stay reachable on small screens and with five photo previews.
- **Acceptance:** Verify five target mobile widths, touch scroll position, tool selection, remarks typing/limit/keyboard visibility, photo add/preview/removal and Skip/update behavior. Verify saved preparation persists through the Backend and read APIs.
- **Regression:** Preserve existing upload lifecycle, preparation API contract, ownership validation and pickup navigation.
- **Superseded:** Existing truncated tool labels, static content clipped by parent layout, and unbounded nested scroll behavior.
- **Evidence:** Rendered screenshots and browser interaction results; Backend preparation regression and connected persistence evidence; native keyboard/device evidence where available.

### PROD-19 — Customer UPI ID persistence and synchronization
- **Repositories:** `customerApp_fe`, `aslikaata_be`, `employee_fe`, `aslikaata_admin_fe`.
- **Latest approved requirements:** Trace and preserve the Customer-entered UPI ID through request/update DTO validation, pickup persistence, and authorized pickup read APIs. Customer booking retains the entered ID while switching payment choices; Cash updates clear the active UPI instruction. Keep historical settlement data intact and never infer payment completion from the presence of a UPI ID. Permit payment-detail changes only before the applicable settlement lock, invalidate stale completion OTP challenges when the payment details change, and revalidate the latest method and ID before employee completion.
- **Customer acceptance:** Include a contract-valid UPI ID on UPI booking; display the saved method and ID in My Pickups and Pickup Details; allow an eligible update before confirmation; never show or submit stale UPI instructions for Cash.
- **Backend acceptance:** Persist the ID on the correct pickup. Authorized Admin and assigned Employee detail responses include requested method and customer UPI ID; Cash response returns no active UPI ID. Reject malformed/missing UPI, unauthorized reads and changes after settlement begins. Emit a durable payment-details event to existing authorized socket rooms using only the pickup identifier, then have clients refetch role-scoped details. UPI ID presence must not change settlement/payout status or financial records.
- **Employee UI acceptance:** The Review Pickup Details payment section shows requested method and the actual saved Customer UPI ID with a working copy action and brief confirmation. Cash hides the UPI block. Missing/invalid UPI displays an actionable message and blocks a workflow that requires UPI. Fetch the latest payment details and verify readiness before continuing.
- **Admin UI acceptance:** Payment and Settlement independently show requested method and saved UPI ID with copy action, actual payment status, settlement and invoice data. UPI remains visible before a settlement exists; financial status remains sourced from settlement records.
- **Regression protection:** Preserve Cash and UPI settlement behavior, object-level authorization, OTP and settlement locks, and historical donation/payment/settlement records. No real financial transactions in acceptance tests.
- **Superseded:** Any mapper/projection that drops `customerUpiId`; beneficiary-only UI used in place of the pickup's saved UPI details; assumptions that requested payment method indicates actual settlement.
- **Verification evidence:** Isolated connected API/database test for Cash/UPI create and update, Admin and assigned Employee authorized reads, Cash clearing, invalid/missing details, access rejection, settlement-lock rejection and unchanged historical records; socket refresh verification; rendered Admin/Employee/customer screens and clipboard action; application restart/login persistence; settlement regression; native/device evidence if applicable.

### Additional unnumbered Scrap Rates refinement
- **Repositories:** `customerApp_fe`.
- **Requirements:** Entire fixed heading/search/category top surface is #FEFEFE, catalogue is #F4F6F5, 12 px between each category heading and first product row; retain search, category synchronization, 3-column cards and data.
- **Evidence:** Five-width browser metrics and screenshots.

## PROD-21 to PROD-24 collection architecture correction (2026-12-07)

The editable boundary is successful customer confirmation. An assigned employee may reopen `MEASURED` or `SUMMARY_READY` into `IN_PROGRESS` through a persisted status/version compare-and-swap. Reopening stores the previous review snapshot, increments the collection revision, clears its confirmation hash and review start credentials, and emits a pickup status event in the same MongoDB transaction. Single and batch purchase-line creation and removal use the same reopen mechanism. Existing verified/finalized evidence can be reused in a later review; previously saved rate snapshots remain the valuation basis for unchanged lines. The Employee editor keeps server line identities and saved values when returning through product selection, and its edit action checks the actual reopen API result.

The isolated connected test covers repeated mixed KG/PIECE reviews and customer confirmation protection. The live Edge browser sequence additionally completed the refrigerator/AC/Cardboard/Geyser flow through three checkouts; the final saved summary had five lines and ₹3,484. Customer and Admin screens loaded that same latest amount and item list. Admin also renders earlier review snapshots 1–3 with their saved item lists and amounts. The test used a fake camera and the isolated media adapter. The fixture now includes an active local Service Location so Admin can display the pickup. Existing requested draft lines with older idempotency keys no longer cause duplicate lines. A catalog refresh now preserves PIECE quantities and recalculates PIECE values by the correct rate.

This does not establish final acceptance. Targeted replacement of a finalized photo and removal/recapture now pass isolated API and simulated browser checks. Before PROD-21 through PROD-24 can be accepted, implement and persist server-owned piece IDs and per-piece evidence associations, robust upload/restart recovery, a concurrent confirmation/edit race test, and isolated settlement/invoice acceptance. Test physical camera behavior on a current installed APK. Do not treat the existing count-based PIECE evidence coverage or compiled frontend as accepted behavior.

The local acceptance stack uses only `aslikaata_e2e` on loopback MongoDB and the cached binary. The default Backend `.env` points to remote Atlas and must not be used for these tests. The latest local production builds run at ports 3000 (Customer), 3001 (Admin), 3002 (Employee), with isolated Backend port 4000. These ports and fixture data are for local acceptance only.

## PROD IDs with unavailable approved wording

The conversation and four repositories contain no confirmed latest acceptance text for the following IDs. This register deliberately does not infer them from similar UX IDs. For each, applicable repositories, functional/UI criteria, regression rules, superseded text and required evidence remain **unconfirmed**; obtain the original approved PROD prompt or an explicit replacement before implementation or acceptance.

| ID | Title | Applicable repositories | Acceptance and regression criteria | Superseded requirements | Verification evidence |
| --- | --- | --- | --- | --- | --- |
| PROD-01 | Unconfirmed | Unconfirmed | Unconfirmed | Unconfirmed | Original criteria required |
| PROD-02 | Unconfirmed | Unconfirmed | Unconfirmed | Unconfirmed | Original criteria required |
| PROD-03 | Unconfirmed | Unconfirmed | Unconfirmed | Unconfirmed | Original criteria required |
| PROD-05 | Unconfirmed | Unconfirmed | Unconfirmed | Unconfirmed | Original criteria required |
| PROD-08 | Unconfirmed | Unconfirmed | Unconfirmed | Unconfirmed | Original criteria required |
| PROD-09 | Unconfirmed | Unconfirmed | Unconfirmed | Unconfirmed | Original criteria required |
| PROD-13 | Unconfirmed | Unconfirmed | Unconfirmed | Unconfirmed | Original criteria required |
| PROD-14 | Unconfirmed | Unconfirmed | Unconfirmed | Unconfirmed | Original criteria required |
| PROD-15 | Unconfirmed | Unconfirmed | Unconfirmed | Unconfirmed | Original criteria required |
| PROD-16 | Unconfirmed | Unconfirmed | Unconfirmed | Unconfirmed | Original criteria required |
| PROD-17 | Unconfirmed | Unconfirmed | Unconfirmed | Unconfirmed | Original criteria required |
