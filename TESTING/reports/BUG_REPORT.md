# BUG REPORT

## BUG-001: Category Search Fallback Error
- **Title:** Category search using `.code` fails due to frontend transformation mapping `code` to `id`.
- **Severity:** HIGH
- **Priority:** HIGH
- **Module:** API (`/report-categories`)
- **Environment:** Local Testing
- **Steps to Reproduce:** Access `categories.find(c => c.code === 'DRAINAGE')` in the API response.
- **Expected:** Returns the DRAINAGE category object.
- **Actual:** Returns undefined because the API maps `code` to `id`.
- **Root Cause:** In `categoryRoutes.ts`, `categories.map(c => ({ id: c.code, ... }))`.
- **Fix:** Update frontend consumers and integration tests to correctly search using `c.id` instead of `c.code`.
- **Regression Test:** `node test_suite.js` (Multi-Infrastructure Test).
- **Status:** FIXED

## BUG-002: Seed Data Password Hash Mismatch
- **Title:** Seed data contains unmatching bcrypt hash for admin login.
- **Severity:** HIGH
- **Priority:** HIGH
- **Module:** Authentication
- **Environment:** Local Testing
- **Steps to Reproduce:** Login with `admin.demo@example.test` and `password`.
- **Expected:** Login successful.
- **Actual:** Invalid credentials.
- **Root Cause:** Seed data generated with unknown password string.
- **Fix:** Reset password hash in the database to match 'password' for testing environments.
- **Regression Test:** `node test_suite.js` (Auth Test).
- **Status:** FIXED
