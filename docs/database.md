# Database Schema

## Overview
MajraAI uses Prisma ORM with SQLite (dev). 

## Existing Tables
- **User:** Manages Citizens, Government Agencies, and Admins.
- **Report:** Core reports submitted by citizens or CCTV.
- **Incident:** Clustered reports forming a verified incident.
- **IncidentAuditLog:** Tracks changes to incidents.
- **ReportEvidence:** Images or videos attached to reports.

## New / Extended Entities
### Report Extension
- `subcategory`: Support for multi-infrastructure subcategories (Drainage, Road, etc).
- `verificationStatus`: (UNVERIFIED, AI_SCREENED, REVIEW_REQUIRED, VERIFIED, REJECTED, etc).
- `verificationScore`: AI verification confidence score.

### ReportVerification
- `evidenceQuality`: HIGH, MEDIUM, LOW, UNKNOWN.
- `locationConsistency`: CONSISTENT, LOCATION_MISMATCH, UNDETERMINED.
- `contentConsistency`: CONTENT_MISMATCH, CONSISTENT, UNDETERMINED.
- `duplicateStatus`: EXACT_DUPLICATE, NEAR_DUPLICATE, POSSIBLY_REUSED, NO_MATCH.
- `aiGenerationAssessment`: LIKELY_ORIGINAL, POTENTIALLY_EDITED, POTENTIALLY_AI_GENERATED, SUSPICIOUS, UNDETERMINED.

### EvidenceVerification
- Tracks hashes (`fileHash`, `perceptualHash`), metadata integrity, mime-types, and AI detectors per evidence file.
