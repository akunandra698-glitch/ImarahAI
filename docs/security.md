# Security & Integrity Documentation

## Overview
MajraAI provides robust security controls for reports and system access.

## Evidence Security & Integrity
- **MIME Validation & File Restrictions:** Limits on file size, magic-byte validation where possible, and strict accepted extensions (JPG, PNG, WEBP, MP4).
- **Private Object Storage:** Safe filenames, signed URLs (where applicable), access control.
- **Hash Checks:** Cryptographic hashes for duplicate detection and perceptual hashes for near-duplicate image detection.
- **Untrusted Metadata:** EXIF metadata (GPS, Timestamp) is treated as untrusted user input and acts as supplementary info, not absolute proof.

## AI Security
- Output Schema Validation for AI responses.
- AI output is sanitized; prompt injection defenses should be applied.
- Track AI detector model versions.
- Least Privilege: AI cannot modify core configurations.

## Fraud & Abuse Protection
- **No Automatic Accusation:** Suspicious reports are flagged `REVIEW_REQUIRED`, not `FRAUD`.
- Duplicate detection and suspicious patterns.
- Comprehensive Audit Logging for Incident and Report status changes.
- Account / IP / Device signals are utilized carefully.
