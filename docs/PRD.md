# MajraAI Product Requirements Document

## 1. Product Vision
MajraAI is a Multi-Infrastructure Urban Problem Reporting Platform based on AI Agents. It helps monitor, analyze, classify, assess risks, prioritize, and route reports of various urban infrastructure issues to the correct government agencies, while providing robust evidence verification to prevent fraudulent reports.

## 2. Target Users
- **Citizen (Pelapor):** Submits reports easily without needing to understand the technical AI background.
- **Government (Instansi):** Manages reports, verifies evidence, handles incidents according to their jurisdiction.
- **Admin:** Manages platform, users, and overall system configuration.

## 3. Infrastructure Categories
MajraAI supports the following main categories and their respective subcategories:
- **Drainage:** Clogged, Damaged, Flooding, Other.
- **Road:** Pothole, Cracked, Uneven, Damaged.
- **Street Lighting:** Light Off, Pole Damaged, Fixture Broken, Other.
- **Sidewalk:** Damaged, Blocked, Unsafe, Other.
- **Public Facilities:** Bench Damaged, Trash Bin Damaged, Park Facility Damaged, Other.
- **Traffic:** Sign Damaged, Sign Missing, Light Broken, Other.
- **Other:** Other infrastructure problems.

## 4. Workflows
- **Citizen Workflow:** Submit Report (Category, Description, Location, Evidence) -> Basic Validation -> Tracking Code -> Status Updates.
- **Government Workflow:** Dashboard -> Verification Queue -> Evidence Verification (Human Review guided by AI) -> Verification Status -> Incident Management.
- **Admin Workflow:** System Overview -> User Management -> Agency Configuration.

## 5. Report Verification System
The system includes a verification pipeline:
- AI Evidence Validation (Screening)
- Location Verification (Consistency Check)
- Duplicate Check
- Content / Image Integrity Check
- Verification Score / Flags
- Human Verification (Final decision remains with the reviewer)

## 6. AI Analysis & Incident Intelligence
- AI classifies reports, determines risk levels, sets priority (P1/P2/P3), and recommends routing.
- Incident Intelligence clusters related reports within a 1km radius and same category.

## 7. Security & Limitations
- **Security:** Private object storage for evidence, RBAC (Role-Based Access Control), Jurisdiction Enforcement, File Validation (MIME).
- **Limitations:** AI is probabilistic and cannot guarantee absolute authenticity of images. Verification tools assist humans but do not make final absolute judgments. Exif metadata is untrusted input.
