# MajraAI Changelog

## [Phase 2] - Multi-Infrastructure & Verification Update (Current)

### Added
- **Multi-Infrastructure Extension:** Added support for various infrastructure categories beyond just drainage (Road, Street Lighting, Sidewalk, Public Facilities, Traffic, Other).
- **Report Category API:** Added static API endpoints for dynamic category and subcategory selection (`/api/report-categories`).
- **Report Verification System:** Introduced a new verification layer for incoming citizen reports, adding verification statuses and flags.
- **Verification Queue UI / API:** Added dedicated verification endpoints for government dashboards (`getVerificationQueue`, `verifyReport`, `rejectReport`, `requestEvidence`).
- **Evidence Integrity Checks:** Added schema definitions for perceptual hashing, duplicate detection, and AI-generation assessment for images.

### Changed
- **Database Schema:** Extended `Report` with `subcategory`, `verificationStatus`, and other verification tracking fields. Added `ReportVerification` and `EvidenceVerification` entities.
- **Incident Intelligence:** Adjusted clustering logic to consider report category so that unrelated infrastructures (e.g. road damage vs street lighting) don't get wrongly clustered just because of proximity.
- **Documentation:** Updated PRD, Architecture, AI, Security, and Database documentations.

### Preserved
- Existing Citizen Reporting.
- Existing Government Dashboard and Admin Dashboard.
- AI clustering, Risk, Priority, and Smart Routing.
- RBAC and Incident Handling APIs.
- Backward compatibility with existing reports (legacy strings retained).
