# MajraAI — Essential Architecture

## 1. Project Overview

**MajraAI** adalah sistem **AI Agent untuk monitoring, analisis, prioritas, dan smart routing gangguan drainase perkotaan**.

Sistem menggabungkan:

* Laporan masyarakat
* CCTV pemerintah
* CCTV komunitas/private yang terhubung secara resmi dan memiliki izin
* Data lokasi/geospasial
* Data historis
* Data lingkungan yang tersedia

AI Agent bertugas membantu:

1. Mendeteksi indikasi gangguan drainase.
2. Menganalisis kemungkinan kategori masalah dan penyebab.
3. Menilai tingkat risiko.
4. Memberikan rekomendasi prioritas penanganan.
5. Menentukan rekomendasi instansi/otoritas yang bertanggung jawab berdasarkan lokasi dan kewenangan.
6. Membantu pemerintah mengambil keputusan.

> AI adalah **decision-support system**, bukan pengambil keputusan final. Verifikasi dan tindakan akhir tetap dilakukan oleh manusia/pemerintah.

---

# 2. Architecture Decision

Gunakan:

```text
Modular Monolith
+
Separate AI Worker
+
PostgreSQL/PostGIS
+
Object Storage
+
Async Job Queue
```

Untuk MVP **jangan menggunakan microservices penuh**.

Struktur utama:

```text
                    ┌─────────────────────┐
                    │     Web Frontend    │
                    │ React + TypeScript  │
                    └──────────┬──────────┘
                               │ HTTPS
                               ▼
                    ┌─────────────────────┐
                    │      Backend API    │
                    │   Modular Monolith  │
                    └───────┬─────┬───────┘
                            │     │
              ┌─────────────┘     └──────────────┐
              ▼                                  ▼
    ┌──────────────────┐                ┌──────────────────┐
    │ PostgreSQL       │                │ Object Storage   │
    │ + PostGIS        │                │ Photo / Video    │
    └──────────────────┘                └──────────────────┘
              ▲                                  ▲
              │                                  │
              └──────────────┬───────────────────┘
                             ▼
                    ┌──────────────────┐
                    │   Job Queue      │
                    └────────┬─────────┘
                             ▼
                    ┌──────────────────┐
                    │    AI Worker     │
                    │ Detection/       │
                    │ Diagnosis/Risk   │
                    └──────────────────┘
```

---

# 3. Frontend Architecture

Recommended stack:

```text
React
TypeScript
Vite
Tailwind CSS
Map Library
HTTP Client
Form Validation
State Management
```

Frontend responsibilities:

* Citizen reporting interface
* Government dashboard
* Admin dashboard
* Interactive map
* Report detail
* AI analysis display
* CCTV monitoring interface
* Notification interface
* Authentication interface
* Status tracking

Frontend **tidak boleh langsung mengakses database**.

Semua data harus melalui Backend API.

```text
Frontend
    ↓ HTTPS
Backend API
    ↓
Database / Storage / AI
```

---

# 4. Backend Architecture

Backend menggunakan modular architecture.

Recommended modules:

```text
backend/
├── auth/
├── users/
├── reports/
├── evidence/
├── gis/
├── ai/
├── risk/
├── priority/
├── routing/
├── cctv/
├── notifications/
├── analytics/
├── administration/
└── audit/
```

Setiap module memiliki tanggung jawab yang jelas.

### Auth

Menangani:

* Login
* Logout
* Password
* Session/token
* MFA untuk akun sensitif

### Users

Menangani:

* User
* Role
* Government officer
* Admin
* Permission

### Reports

Menangani:

* Pembuatan laporan
* Detail laporan
* Status
* Tracking code
* Assignment
* Verification

### Evidence

Menangani:

* Photo
* Video
* File metadata
* File validation
* Storage reference

### GIS

Menangani:

* Latitude
* Longitude
* Address
* Administrative boundaries
* Infrastructure location
* Spatial query

### AI

Menangani:

* AI job
* Image/video analysis
* Classification
* Diagnosis
* Confidence
* Evidence extraction

### Risk

Menangani:

* Risk calculation
* Severity
* Impact
* Historical frequency
* Affected area

### Priority

Menangani:

* Priority recommendation
* Urgency
* Public impact
* Recurring problem

### Routing

Menangani:

* Administrative jurisdiction
* Infrastructure ownership
* Authority
* Responsible agency
* Smart routing

### CCTV

Menangani:

* CCTV metadata
* Camera status
* Permission
* Stream/reference
* Camera-to-location mapping

### Notifications

Menangani:

* Government notification
* Citizen status notification
* System alerts

### Audit

Menangani:

* User action
* Security events
* AI actions
* Sensitive-data access

---

# 5. User Architecture

## Citizen

Citizen tidak wajib memiliki akun.

Flow:

```text
Citizen
   ↓
Open Website
   ↓
Report Drainage Problem
   ↓
Upload Photo/Video
   ↓
Get Location
   ↓
Confirm Location
   ↓
Submit
   ↓
Receive Tracking Code
```

Citizen dapat:

* Membuat laporan
* Upload foto/video
* Menggunakan GPS
* Menentukan lokasi manual melalui map
* Mencari alamat
* Melihat status laporan
* Melakukan tracking menggunakan tracking code

Citizen tidak dapat:

* Mengakses dashboard pemerintah
* Melihat laporan privat
* Melihat CCTV privat/pemerintah
* Mengubah hasil AI
* Mengubah data sistem

---

# 6. Government Architecture

Government wajib login.

```text
Government Login
       ↓
Authentication
       ↓
Authorization
       ↓
Jurisdiction Check
       ↓
Government Dashboard
```

Government dapat:

* Melihat laporan yang menjadi kewenangannya
* Melihat lokasi laporan
* Melihat AI analysis
* Melihat risk level
* Melihat priority recommendation
* Melihat CCTV yang diizinkan
* Memverifikasi laporan
* Mengubah status
* Menugaskan petugas
* Memberikan keputusan penanganan
* Melihat histori
* Melakukan koordinasi lintas wilayah

Akses pemerintah harus dibatasi berdasarkan:

```text
Role
+
Permission
+
Jurisdiction
```

---

# 7. Admin Architecture

Admin memiliki fungsi konfigurasi sistem.

Admin dapat mengelola:

* User
* Role
* Permission
* Government agency
* Jurisdiction
* Administrative boundaries
* Infrastructure ownership
* CCTV integration
* AI configuration
* System configuration
* Audit log
* Security monitoring

Gunakan prinsip:

```text
Least Privilege
```

Admin tidak boleh memberikan akses lebih tinggi daripada yang diperlukan.

---

# 8. Report Architecture

Report minimal memiliki:

```text
report_id
tracking_code
reporter_id (nullable)
description
issue_type
latitude
longitude
address
location_accuracy
created_at
status
priority
risk_level
assigned_agency
```

Evidence disimpan terpisah:

```text
evidence_id
report_id
file_type
storage_key
file_size
mime_type
created_at
```

File foto/video **tidak disimpan langsung di database**.

Gunakan:

```text
Object Storage
```

Database hanya menyimpan metadata dan reference.

---

# 9. Report Lifecycle

Gunakan state machine:

```text
CREATED
   ↓
RECEIVED
   ↓
AI_ANALYZING
   ↓
VERIFICATION_REQUIRED
   ↓
VERIFIED
   ↓
ASSIGNED
   ↓
IN_PROGRESS
   ↓
RESOLVED
   ↓
CLOSED
```

Jika AI gagal:

```text
AI_ANALYZING
      ↓
AI_FAILED
      ↓
RETRY
```

Jika AI tetap gagal, laporan tetap tersedia untuk **manual verification**.

---

# 10. AI Agent Architecture

AI Agent tidak boleh memiliki akses penuh ke sistem.

Gunakan tool-based architecture.

```text
AI Agent
   │
   ├── analyze_image()
   ├── analyze_video()
   ├── classify_problem()
   ├── assess_risk()
   ├── calculate_priority()
   ├── resolve_jurisdiction()
   ├── determine_responsible_agency()
   └── generate_recommendation()
```

AI Agent hanya dapat menggunakan tool yang diperlukan.

AI output harus memiliki struktur:

```json
{
  "finding": "...",
  "problem_category": "...",
  "possible_cause": "...",
  "confidence": 0.0,
  "evidence": [],
  "risk_level": "...",
  "priority_recommendation": "...",
  "recommended_action": "...",
  "routing_recommendation": "..."
}
```

AI harus membedakan:

```text
OBSERVATION
    ↓
INFERENCE
    ↓
RECOMMENDATION
```

Contoh:

```text
Observation:
Terlihat genangan air.

Inference:
Kemungkinan terdapat hambatan aliran.

Recommendation:
Perlu dilakukan pemeriksaan saluran.
```

AI tidak boleh menyatakan dugaan sebagai fakta.

---

# 11. CCTV Architecture

CCTV dapat berasal dari:

```text
Government CCTV
Community CCTV
Private CCTV
```

Namun CCTV komunitas/private hanya dapat digunakan apabila:

```text
Owner Consent
+
Technical Access
+
System Permission
```

CCTV tidak boleh dianggap selalu tersedia.

Jika CCTV tidak tersedia:

```text
Citizen Report
+
Historical Data
+
Environmental Data
```

tetap harus dapat digunakan.

AI hanya boleh menyimpulkan hal yang dapat diamati.

Contoh yang dapat dideteksi secara visual:

* Genangan
* Air meluap
* Sampah terlihat
* Saluran tampak tersumbat
* Kondisi visual infrastruktur

AI tidak boleh mengklaim mengetahui kondisi bagian drainase yang tidak terlihat kamera.

---

# 12. GIS Architecture

Gunakan:

```text
PostgreSQL
+
PostGIS
```

Data lokasi menggunakan koordinat:

```text
latitude
longitude
geometry
```

Map harus mendukung:

* GPS
* Manual pin
* Address search
* Reverse geocoding
* Zoom
* Pan
* Administrative boundary
* Drainage/infrastructure layer
* Report layer
* CCTV layer
* Risk layer

---

# 13. Smart Routing

Routing **bukan sekadar mencari kantor terdekat**.

Gunakan:

```text
Location
+
Administrative Boundary
+
Infrastructure Ownership
+
Authority
+
Issue Type
```

Flow:

```text
Report Location
      ↓
Identify Administrative Area
      ↓
Identify Infrastructure
      ↓
Identify Owner / Authority
      ↓
Determine Responsible Agency
      ↓
Generate Routing Recommendation
```

Contoh:

```text
Laporan
   ↓
Saluran di jalan kota
   ↓
Wilayah administratif tertentu
   ↓
Infrastruktur milik pemerintah kota
   ↓
Instansi terkait
```

Jika masalah melibatkan lebih dari satu wilayah/kewenangan:

```text
Cross-Boundary Issue
        ↓
Flag Coordination Required
        ↓
Notify Relevant Authorities
```

---

# 14. Risk Architecture

Risk tidak hanya berdasarkan AI confidence.

Gunakan beberapa faktor:

```text
Severity
Impact
Duration
Affected Area
Hazard
Historical Frequency
Evidence Quality
Environmental Condition
```

Contoh konsep:

```text
Risk Score
=
Severity
+
Impact
+
Duration
+
Historical Frequency
+
Environmental Factors
```

Bobot harus dapat dikonfigurasi.

AI memberikan rekomendasi, sedangkan sistem dapat menerapkan rule/score yang konsisten.

---

# 15. Priority Architecture

Priority mempertimbangkan:

```text
Risk
+
Public Impact
+
Infrastructure Impact
+
Number of Reports
+
Recurring Pattern
+
Current Condition
```

Contoh output:

```text
Priority Recommendation:
URGENT
HIGH
MEDIUM
LOW
```

Namun priority merupakan **rekomendasi**, bukan keputusan final.

---

# 16. Duplicate Report Handling

Sistem dapat mendeteksi kemungkinan laporan duplikat berdasarkan:

```text
Location
+
Time
+
Issue Type
+
Evidence Similarity
```

Jangan langsung menghapus laporan.

Gunakan:

```text
Potential Duplicate
```

Kemudian pemerintah dapat melakukan verifikasi.

---

# 17. Database Architecture

Gunakan PostgreSQL + PostGIS.

Core entities:

```text
users
roles
permissions
government_agencies
jurisdictions
infrastructure
cctv_cameras
reports
report_evidence
ai_analyses
risk_assessments
priority_assessments
routing_recommendations
assignments
status_history
notifications
audit_logs
```

Relasi utama:

```text
User
 │
 └── Report
       │
       ├── Evidence
       ├── AI Analysis
       ├── Risk Assessment
       ├── Priority Assessment
       ├── Routing Recommendation
       ├── Assignment
       └── Status History

Government Agency
       │
       ├── Jurisdiction
       └── Assignment

CCTV Camera
       └── Location / Infrastructure
```

---

# 18. API Architecture

Gunakan REST API untuk MVP.

Contoh endpoint:

```text
POST   /api/reports
GET    /api/reports/{id}
GET    /api/reports/{id}/status
POST   /api/reports/{id}/evidence

POST   /api/auth/login
POST   /api/auth/logout
GET    /api/me

GET    /api/government/reports
GET    /api/government/dashboard
GET    /api/government/reports/{id}
PATCH  /api/government/reports/{id}/status
POST   /api/government/reports/{id}/assign

GET    /api/cctv
GET    /api/cctv/{id}

GET    /api/map/reports
GET    /api/map/infrastructure
GET    /api/map/cctv
```

Backend harus melakukan:

```text
Authentication
Authorization
Validation
Rate Limiting
Audit Logging
Error Handling
```

---

# 19. Security Architecture

Security harus diterapkan pada seluruh layer.

```text
Browser
   ↓ HTTPS/TLS
API
   ↓ Authentication
Authorization
   ↓
Business Logic
   ↓
Database / Storage / AI
```

Minimum security:

* HTTPS/TLS
* Password hashing
* MFA untuk government/admin
* RBAC
* Jurisdiction-based access control
* Rate limiting
* CAPTCHA/bot protection untuk guest reporting
* Backend validation
* Secure file upload
* MIME/type validation
* File size limitation
* Malware/security scanning jika tersedia
* Encryption at rest untuk data sensitif
* Parameterized queries
* Database least privilege
* Audit logging
* Secure session/token handling
* CSRF protection sesuai authentication architecture
* XSS protection
* SQL injection protection
* Access control testing
* Backup and recovery

Jangan menyimpan:

```text
Plaintext Password
API Secret
Private Token
Sensitive Credential
```

di source code.

Gunakan:

```text
Environment Variables
Secret Manager
```

sesuai deployment environment.

---

# 20. AI Security

AI Agent harus memiliki:

```text
Least Privilege
Tool Allowlist
Input Validation
Output Validation
Prompt Injection Protection
Audit Logging
```

Konten dari user dianggap sebagai **data**, bukan instruction untuk AI.

Contoh:

```text
User Report
    ↓
Untrusted Input
    ↓
Validation / Sanitization
    ↓
AI
```

AI tidak boleh:

* Mengubah database secara bebas
* Menjalankan arbitrary command
* Mengakses seluruh user data
* Mengubah permission
* Mengubah audit log
* Mengakses CCTV tanpa permission

---

# 21. Async Processing

Proses berat tidak boleh memblokir request utama.

Contoh:

```text
Citizen Submit Report
        ↓
Backend menyimpan report
        ↓
Return Tracking Code
        ↓
Queue AI Job
        ↓
AI Worker
        ↓
Analysis
        ↓
Save Result
        ↓
Notify Government
```

Gunakan queue/worker untuk:

* Image analysis
* Video analysis
* AI analysis
* CCTV processing
* Notification
* Heavy analytics

---

# 22. Failure Handling

Jika AI gagal:

```text
Report tetap tersimpan.
        ↓
Retry AI Job
        ↓
Jika gagal kembali
        ↓
Manual Verification
```

Jika CCTV offline:

```text
CCTV unavailable
        ↓
System tetap berjalan
```

Jika map provider gagal:

```text
Core report data tetap tersimpan.
```

Tidak boleh ada satu external service yang menjadi single point of failure untuk penyimpanan laporan utama.

---

# 23. Privacy

Default:

```text
Private by Default
```

Data sensitif meliputi:

* Identitas pelapor
* Nomor kontak
* Foto/video
* Lokasi tertentu
* CCTV
* Data internal pemerintah

Access harus berdasarkan:

```text
Role
+
Permission
+
Jurisdiction
+
Purpose
```

Gunakan retention policy untuk:

* Report
* Evidence
* CCTV data
* Logs
* AI results

---

# 24. Audit Logging

Audit log minimal:

```text
user_id
action
resource_type
resource_id
timestamp
result
ip/device information when appropriate
```

Contoh:

```text
Government Officer
    ↓
View CCTV
    ↓
Audit Log
    ↓
timestamp + user + camera
```

Audit log tidak boleh dapat diubah oleh user biasa.

---

# 25. Recommended Project Structure

```text
majraai/
│
├── frontend/
│   ├── src/
│   │   ├── components/
│   │   ├── pages/
│   │   ├── features/
│   │   ├── hooks/
│   │   ├── services/
│   │   ├── stores/
│   │   ├── types/
│   │   └── utils/
│   └── ...
│
├── backend/
│   ├── src/
│   │   ├── auth/
│   │   ├── users/
│   │   ├── reports/
│   │   ├── evidence/
│   │   ├── gis/
│   │   ├── ai/
│   │   ├── risk/
│   │   ├── priority/
│   │   ├── routing/
│   │   ├── cctv/
│   │   ├── notifications/
│   │   ├── analytics/
│   │   ├── administration/
│   │   └── audit/
│   └── ...
│
├── ai-worker/
│   ├── detection/
│   ├── diagnosis/
│   ├── risk/
│   ├── priority/
│   └── routing/
│
├── database/
│   ├── migrations/
│   └── seeds/
│
├── docs/
│   ├── PRD.md
│   ├── architecture.md
│   └── architecture-essential.md
│
├── .env.example
├── docker-compose.yml
└── README.md
```

---

# 26. Core Business Flow

```text
                    CITIZEN
                       │
                       ▼
                Submit Report
                       │
                       ▼
               Location Validation
                       │
                       ▼
                Evidence Validation
                       │
                       ▼
                Save Report
                       │
                       ▼
                Generate Tracking
                       │
                       ▼
                  AI Queue
                       │
                       ▼
                  AI Worker
                       │
             ┌─────────┴─────────┐
             ▼                   ▼
         Detection           Analysis
             │                   │
             └─────────┬─────────┘
                       ▼
                  Risk Analysis
                       │
                       ▼
               Priority Analysis
                       │
                       ▼
                 Smart Routing
                       │
                       ▼
              Responsible Agency
                       │
                       ▼
                 Government
                       │
                       ▼
                  Verification
                       │
                       ▼
                  Assignment
                       │
                       ▼
                Field Handling
                       │
                       ▼
                   Resolved
                       │
                       ▼
                    Citizen
```

---

# 27. MVP Scope

Prioritaskan fitur berikut:

### Phase 1

```text
Citizen Report
+
Photo Upload
+
GPS / Manual Location
+
Tracking Code
+
Government Login
+
Government Dashboard
+
Map
```

### Phase 2

```text
AI Image Analysis
+
Risk Assessment
+
Priority Recommendation
+
Smart Routing
```

### Phase 3

```text
Government CCTV
+
Community CCTV Integration
+
Video Analysis
+
Notifications
+
Analytics
```

### Phase 4

```text
Historical Pattern Analysis
+
Advanced AI Agent
+
Cross-Region Coordination
+
Predictive Monitoring
```

---

# 28. Critical Rules for Implementation

Antigravity/developer **WAJIB mengikuti aturan berikut**:

1. Jangan membuat frontend terhubung langsung ke database.
2. Jangan menyimpan password plaintext.
3. Jangan menyimpan secret/API key di source code.
4. Jangan memberikan akses government/admin tanpa authorization.
5. Jangan menggunakan "nearest office" sebagai satu-satunya metode routing.
6. Gunakan jurisdiction + infrastructure ownership + authority.
7. Jangan menganggap community/private CCTV otomatis tersedia.
8. CCTV harus memiliki permission dan access control.
9. Jangan menganggap hasil AI sebagai fakta absolut.
10. AI harus membedakan observation, inference, dan recommendation.
11. AI confidence rendah harus dapat memicu human verification.
12. Jangan menghapus duplicate report secara otomatis.
13. Jangan menyimpan file besar langsung di database.
14. Gunakan object storage untuk photo/video.
15. Proses AI/video berat harus asynchronous.
16. Jika AI gagal, laporan tetap harus tersimpan.
17. Jika CCTV gagal, sistem utama tetap harus berjalan.
18. Backend adalah sumber kebenaran untuk validation dan authorization.
19. Audit log harus mencatat akses terhadap data sensitif.
20. Gunakan least privilege untuk user, service, dan AI Agent.

---

# 29. Architecture Principle

MajraAI harus dibangun dengan prinsip:

```text
Human-in-the-Loop
Privacy by Design
Security by Design
Least Privilege
Fail Gracefully
AI as Decision Support
Location-Aware
Authority-Aware
Evidence-Based
Modular
Scalable
```

Prioritas implementasi:

```text
Correctness
    ↓
Security
    ↓
Reliability
    ↓
Usability
    ↓
AI Capability
    ↓
Optimization
```

Jangan menambahkan kompleksitas arsitektur hanya karena teknologi tersebut tersedia.

Untuk MVP:

```text
Simple Architecture
+
Clear Modules
+
Strong Security
+
Reliable Data Flow
```

lebih diutamakan daripada microservices atau infrastruktur yang terlalu kompleks.
