# MajraAI - Functionality Matrix

## Feature Audit

| Feature | UI | Frontend | API | Backend | DB | External/AI | Status | Root Cause / Note |
|---|---|---|---|---|---|---|---|---|
| **CITIZEN** | | | | | | | | |
| Homepage | ✓ | ✓ | - | - | - | - | WORKING | - |
| Laporkan Gangguan | ✓ | ✓ | ✓ | ✓ | ✓ | - | WORKING | - |
| Upload Foto | ✓ | ✓ | ✓ | ✓ | ✓ | - | WORKING | File terunggah ke folder `/uploads` |
| Upload Video | ✗ | ✗ | - | - | - | - | NOT IMPLEMENTED | UI `<input type="file" accept="image/*">` |
| Pilih Lokasi Map (GPS) | ✓ | ✓ | - | - | - | - | WORKING | - |
| Cari Alamat Text Input | ✓ | ✓ | ✗ | ✗ | ✗ | - | UI ONLY | Input field ada, tapi tidak melakukan pencarian ke map. |
| Reverse Geocoding | - | - | - | ✓ | - | ✓ | WORKING | Menggunakan Nominatim API di Backend jika alamat kosong. |
| Review Laporan | ✓ | ✓ | - | - | - | - | WORKING | - |
| Tracking Code Generation | - | - | - | ✓ | ✓ | - | WORKING | - |
| Cek Status (Tracking) | ✓ | ✓ | ✓ | ✓ | ✓ | - | WORKING | - |
| **GOVERNMENT** | | | | | | | | |
| Login | ✓ | ✓ | ✓ | ✓ | ✓ | - | WORKING | - |
| Dashboard (List) | ✓ | ✓ | ✓ | ✓ | ✓ | - | WORKING | - |
| Peta Risiko (Map) | ✓ | ✓ | ✓ | ✓ | ✓ | - | WORKING | - |
| Report Detail | ✓ | ✓ | ✓ | ✓ | ✓ | - | WORKING | - |
| Search Laporan | ✓ | ✓ | - | - | - | - | WORKING | Frontend-side filtering pada tabel Dashboard. |
| Filter Laporan | ✓ | ✓ | - | - | - | - | WORKING | Frontend-side filtering pada Dashboard dan Map. |
| AI Analysis Pipeline | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | WORKING | AI Worker berjalan di latar belakang dan memproses laporan `CREATED`. |
| Risk Assessment | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | WORKING | Dihasilkan oleh AI Worker. |
| Priority Assessment | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | WORKING | Dihasilkan oleh AI Worker. |
| Smart Routing | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | WORKING | Dihasilkan oleh AI Worker. |
| Assignment (Tugaskan Ke) | ✓ | ✓ | ✓ | ✓ | ✓ | - | WORKING | Disimpan ke kolom `assignee` dan `internalNote` pada tabel Report. |
| Status Update | ✓ | ✓ | ✓ | ✓ | ✓ | - | WORKING | - |
| Timeline (History) | ✓ | ✓ | ✓ | ✓ | ✓ | - | WORKING | Dibuat dinamis di frontend berdasarkan `createdAt` dan `updatedAt`. |
| CCTV Dashboard | ✓ | ✗ | ✗ | ✗ | ✗ | - | UI ONLY / MOCK | Link di sidebar di-redirect ke Dashboard. Modul Autonomous CCTV AI baru mensimulasikan data. |
| Notifikasi | ✓ | ✗ | ✗ | ✗ | ✗ | - | UI ONLY | Link sidebar dialihkan kembali ke Dashboard. |
| Analytics (Stats Cards) | ✓ | ✓ | ✓ | ✓ | ✓ | - | WORKING | Data dikalkulasi dari endpoint `/all`. |
| **ADMIN** | | | | | | | | |
| User Management | ✓ | ✓ | ✓ | ✓ | ✓ | - | WORKING | Sudah terhubung ke endpoint `/api/auth/users`. |
| Role & Permission | - | - | - | ✓ | ✓ | - | WORKING | Middleware Express (`authorize`) berjalan baik. |
| Infrastructure Monitoring | ✓ | ✗ | ✗ | ✗ | ✗ | - | UI ONLY / MOCK | Status Database/CCTV/Redis/Storage hanya teks statis. |
| AI Configuration (Toggle) | ✓ | ✗ | ✗ | ✗ | ✗ | - | UI ONLY / MOCK | Tombol "Matikan AI" tidak mengirim instruksi ke proses `ai-worker`. |
| Audit Log | ✓ | ✗ | ✗ | ✗ | ✗ | - | UI ONLY / MOCK | Tabel berisi array statis aktivitas simulasi. |
| **SYSTEM** | | | | | | | | |
| JWT Authentication | - | ✓ | ✓ | ✓ | ✓ | - | WORKING | Token tersimpan dengan baik di context. |
| File Storage | - | - | - | ✓ | ✓ | - | WORKING | Tersimpan lokal di backend (`/uploads`). |
| Rate Limiting & Helmet | - | - | - | ✓ | - | - | WORKING | - |

## Summary of Findings

1. **Core Reporting Workflow (CITIZEN -> GOV)** is fully **WORKING**. Reports are submitted, files are uploaded, Reverse Geocoding works, AI worker picks it up in the background and evaluates it, and Gov agencies can view it, update status, and view the timeline.
2. **Gov Dashboard Sidebars (Prioritas, Penanganan, CCTV, Notifikasi)** are currently **NOT IMPLEMENTED/UI ONLY** placeholders.
3. **Admin Dashboard** is heavily reliant on **MOCK DATA**. The users table, infrastructure cards, system logs, and AI worker toggle controls do not have backend endpoints and are completely hardcoded in the frontend.
4. **Search and Filter functionality** on the Dashboard are purely visual elements (UI ONLY) and are not hooked up to filter the `reports` array.
5. **Assignment (Tugaskan Ke)** on `ReportDetail.tsx` is broken/UI ONLY because the frontend submits the `assignee` but the backend route/controller ignores it (the database schema `Report` doesn't even have an `assigneeId` or `agencyId` field to save it to).
