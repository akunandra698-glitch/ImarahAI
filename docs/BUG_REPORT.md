# BUG_REPORT.md

Template for logging discovered bugs.

## BUG ID: BUG-001

**TITLE:** Missing Input Validation on `POST /api/reports` causes Server Error (500)

**SEVERITY:** HIGH

**FEATURE:** Report Submission (API)

**ENVIRONMENT:** QA / Local

**PRECONDITION:** User can send API request to create report without mandatory location fields or with invalid datatypes.

**STEPS TO REPRODUCE:**
1. Send `POST /api/reports` with empty `description` and invalid `latitude` (e.g. string 'abc').
2. Do not include `longitude`.
3. Check the API response.

**EXPECTED:** 
The API should validate inputs and return `400 Bad Request` with a clear validation error message.

**ACTUAL:**
The server attempts to parse `latitude` using `parseFloat`, resulting in `NaN`, which fails the database insert or throws an unhandled error, returning a `500 Server Error`.

**EVIDENCE:**
- API response status is `500`.
- Vitest API test failed.

**ROOT CAUSE:**
`reportController.ts` does not validate `latitude`, `longitude`, or `description` before processing.

**AFFECTED FILES:**
- `backend/src/controllers/reportController.ts`

**STATUS:** OPEN

**REGRESSION TEST:**
- `tests/api/report.test.ts`

---

## BUG ID: BUG-002

**TITLE:** Unrestricted File Upload (Malicious Files allowed)

**SEVERITY:** CRITICAL

**FEATURE:** Evidence Upload (`POST /api/reports`)

**ENVIRONMENT:** QA / Local

**PRECONDITION:** User uploads a file with `.sh`, `.exe`, `.html`, or `.php` extension.

**STEPS TO REPRODUCE:**
1. Send `POST /api/reports` with a file payload using a malicious extension (e.g. `malicious.sh`).
2. Observe the API response.

**EXPECTED:**
API should reject non-media file uploads (400/415).

**ACTUAL:**
API accepts all file types and saves them to the server, returning `201 Created`.

**EVIDENCE:**
- Multer configuration in `reportRoutes.ts` does not use `fileFilter`.
- `upload.test.ts` security test demonstrates successful upload of `.sh` script.

**ROOT CAUSE:**
Missing file extension and mime-type validation in `multer` storage config.

**AFFECTED FILES:**
- `backend/src/routes/reportRoutes.ts`

**STATUS:** FIXED (Pending server restart)

**REGRESSION TEST:**
- `backend/tests/security/upload.test.ts`

---

## BUG ID: BUG-003

**TITLE:** IDOR (Insecure Direct Object Reference) on Report Access

**SEVERITY:** HIGH

**FEATURE:** Government Dashboard (`GET /api/reports/:id`)

**ENVIRONMENT:** QA / Local

**PRECONDITION:** A Government Officer (GOV_AGENCY) is authenticated.

**STEPS TO REPRODUCE:**
1. Login as Government Officer from Agency A.
2. Request `GET /api/reports/:id` for a report belonging to Agency B.
3. Observe the response.

**EXPECTED:**
API should return `403 Forbidden` because the report is outside the officer's jurisdiction.

**ACTUAL:**
API returns `200 OK` and exposes the report details.

**EVIDENCE:**
- The `getReportById` controller in `reportController.ts` only relies on the route middleware `authorize(['ADMIN', 'GOV_AGENCY'])` which checks role but not ownership/jurisdiction.

**ROOT CAUSE:**
Lack of tenant/jurisdiction verification query in `prisma.report.findUnique`.

**AFFECTED FILES:**
- `backend/src/controllers/reportController.ts`
- `backend/src/routes/reportRoutes.ts`

**STATUS:** OPEN

