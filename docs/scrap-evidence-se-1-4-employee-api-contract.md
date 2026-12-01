# Scrap purchase evidence API contract (SE-1.4)

Base path: `/api/v1`. All routes below require a valid authenticated `EMPLOYEE` bearer session. The caller must be the employee assigned to the pickup; line/evidence operations additionally require employee ownership of the server-created line. Do not send photo URLs, Cloudinary asset IDs, client timestamps, file sizes, or success flags as proof.

## Purchase lines

### List current server-owned lines

`GET /employee/pickups/{pickupId}/purchase-lines`

During `IN_PROGRESS`, the server idempotently materializes active customer-requested products as draft lines. The response is an array with `lineItemId`, `productId`, `idempotencyKey`, `customerRequested`, `createdAt`, and `removedAt`. Treat `lineItemId` as the durable identity. A removed line is not a purchase.

### Add an employee-selected line

`POST /employee/pickups/{pickupId}/purchase-lines`

```json
{ "productId": "<Mongo ObjectId>", "idempotencyKey": "<client retry key>" }
```

The response contains `lineItemId`, `productId`, `customerRequested`, and `createdAt`. Repeating the same key and product returns the same active line. Reusing the key for a different product or after removal conflicts.

### Remove an unwanted draft line

`DELETE /employee/pickups/{pickupId}/purchase-lines/{lineItemId}`

Returns `{ "lineItemId": "...", "removedAt": "..." }`. Only active collection permits removal. A removed line cannot be measured or used to authorize/verify evidence.

## Evidence upload and lifecycle

### Authorize upload

`POST /employee/pickups/{pickupId}/purchase-lines/{lineItemId}/evidence/upload-authorization`

```json
{ "productId": "<Mongo ObjectId>", "idempotencyKey": "<unique capture/retry key>" }
```

The response is the server-issued Cloudinary upload capability: `evidenceId`, `assetId`, `uploadUrl`, `apiKey`, `timestamp`, `folder`, `publicId`, `allowedFormats`, `maxMb`, `maxBytes`, `signature`, `resourceType`, `deliveryType`, `overwrite`, and `authorizationExpiresAt`. It contains no API secret. Upload directly to this URL using multipart image bytes and exactly the signed provider fields; do not alter the public ID, folder, delivery type, overwrite setting, or authorization parameters. The provider response is not authoritative evidence and must not be copied into measurement data.

### Complete upload / ask server to verify

`POST /employee/pickups/{pickupId}/purchase-lines/{lineItemId}/evidence/{evidenceId}/complete`

No request body is accepted or required. The server obtains the asset through authenticated Cloudinary Admin API credentials, checks server-owned identity/association, authorization time, status, format, size, dimensions, restricted delivery, and fetched image bytes. A normal response includes `evidenceId`, `status`, `bytes`, `format`, `width`, `height`, `uploadedAt`, and `verifiedAt`. Concurrent verification may return `VERIFYING` or `PENDING` with `retryAfterSeconds`; retry this same endpoint. Repeated successful calls return the existing verified/finalized state.

### Restore per-line evidence state after reconnect/restart

`GET /employee/pickups/{pickupId}/purchase-lines/{lineItemId}/evidence`

Returns chronological evidence lifecycle summaries for the assigned employee's exact line: `evidenceId`, `status`, server `createdAt`, `uploadedAt`, `verifiedAt`, `finalizedAt`, `removedAt`, `supersedesEvidenceId`, `cleanupStatus`, and `failureCode`. It does not return Cloudinary asset IDs, URLs, signatures, or credentials. An empty array means no server evidence records exist for that line.

### Recover an exhausted/failed upload

`POST /employee/pickups/{pickupId}/purchase-lines/{lineItemId}/evidence/{evidenceId}/recovery-authorization`

No body. This is bounded and only succeeds for a failed or expired/exhausted upload. It creates/returns a server-owned successor evidence identity and a fresh upload authorization. Keep the returned new `evidenceId` for the line. Recovery is capped; it is not an unlimited retry path.

### Remove/retake before finalization

`POST /employee/pickups/{pickupId}/purchase-lines/{lineItemId}/evidence/{evidenceId}/remove`

No body. Returns `evidenceId`, `status: REMOVED`, and cleanup status. Pending/uploaded/verified/failed evidence may be removed before purchase finalization. The conditional status transition races safely with finalization; finalized evidence is immutable and removal after successful purchase finalization is rejected. For a retake, remove the prior evidence and obtain a new upload authorization using a new idempotency key.

### Retrieve verified evidence for assigned employee

`GET /employee/pickups/{pickupId}/purchase-lines/{lineItemId}/evidence/{evidenceId}/media`

Returns image bytes with the verified content type and `Cache-Control: private, no-store`. Access is limited to the currently assigned employee and the exact employee-owned line. No unrestricted Cloudinary URL is returned.

## Measurement finalization

`POST /employee/pickups/{pickupId}/items`

```json
{
  "items": [{
    "lineItemId": "<server-issued line ID>",
    "productId": "<Mongo ObjectId matching that line>",
    "grossWeightGrams": 12500,
    "wastageGrams": 0,
    "evidenceIds": ["<server-issued UUID v4>"]
  }]
}
```

For each submitted purchase, include exactly one active server-owned line ID, its matching product, and one to five distinct IDs whose server record is `VERIFIED` and bound to this pickup, employee, product, and line. KG fields are integer grams; the server computes the published-rate valuation. Piece fields and range evaluation remain behind the existing operational rollout gate. Client `evidenceUrls` are rejected. Omit genuinely unpurchased lines; do not invent a purchase solely to satisfy completeness. Removed lines cannot be included.

Measurement, pickup summary transition and `VERIFIED` → `FINALIZED` evidence changes execute in the same MongoDB transaction. Each persisted item contains the authoritative product/weight/rate/amount snapshot and `purchaseEvidence[]` snapshots (`evidenceId`, `uploadedBy`, `uploadedAt`, `verifiedAt`, `finalizedAt`, `verificationStatus: FINALIZED`). Identical retries return the persisted finalized purchase; conflicting retries fail. Settlement checks this snapshot before financial side effects for line-based purchases. Historical items without server-owned line IDs remain compatible and are not assigned invented evidence.

## Errors and client recovery

- `400`: malformed measurement, invalid line/product association, client URLs, or invalid valuation.
- `401`: missing/expired authentication.
- `403`: wrong role, pickup assignment, or line ownership.
- `404`: pickup, active line, evidence, or authorized media not found.
- `409`: stale lifecycle, removed/changed evidence, duplicate use, exhausted retry, or conflicting finalization. Refresh line/evidence state before taking a new action.
- `503`: transaction storage or Cloudinary verification/media dependency unavailable. Preserve the draft and retry the same idempotency operation after service recovery.

There is no aggregate evidence-completeness endpoint. The per-line evidence listing supports state restoration; the client should still maintain line-to-evidence associations for the current collection UI. The measurement/finalization endpoint is authoritative and independently validates every submitted purchase line. Do not treat the local checklist as server acceptance.

## Release boundary

These contracts document the current server APIs; they do not constitute Employee App implementation or connected MongoDB/Cloudinary acceptance. SE-2 remains separate and requires explicit authorization. Production deployment is not authorized by this contract.
