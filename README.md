# ImarahAI

Platform pemantauan, analisis, verifikasi keaslian, dan *smart routing* laporan kerusakan infrastruktur perkotaan berbasis AI (berevolusi dari prototipe awal **MajraAI** yang berfokus pada drainase menjadi platform infrastruktur multi-kategori: jalan, drainase/banjir, penerangan jalan umum, trotoar, rambu lalu lintas, dan fasilitas publik).

---

## Fitur Utama & Pipeline Verifikasi

ImarahAI menerapkan *pipeline* verifikasi berlapis untuk menyaring laporan warga sebelum dipromosikan menjadi tiket insiden aktif atau diarahkan ke instansi terkait:

1. **Deteksi Visual Berbasis YOLOv11 (`AI/models/yolo_inference.py` & `ai-worker/`):**
   - Mendukung model multi-kategori untuk jalan (`Pothole`, `Crack`, `Surface Damage`), drainase/banjir, penerangan jalan (PJU), trotoar, rambu lalu lintas, dan fasilitas publik.
   - Menerapkan ambang batas minimum klaim kerusakan otomatis **`>= 0.60`** (`DAMAGE_CLAIM_MIN_CONF`, dapat dioverride via environment variable), sementara deteksi berkeyakinan rendah (`0.35–0.59`) dipisahkan ke `weak_detections` sebagai catatan diagnostik tanpa mengklaim kerusakan secara otomatis.
2. **Filter Konteks Non-Infrastruktur & Keaslian Citra:**
   - **Negative Context Filter (`OUT_OF_CONTEXT`):** Menggunakan model COCO (`yolo11n.pt`) serta analisis komposisi langit/vegetasi untuk mendeteksi foto di luar konteks infrastruktur (potret/selfie close-up, objek dalam ruangan/hewan/makanan, atau pemandangan alam tanpa bukti kerusakan kuat) dan menekan deteksi *false positive*.
   - **AI Image Authenticity & EXIF/C2PA Forensics:** Memeriksa metadata kamera asli (`Make`, `Model`, `DateTimeOriginal`, `ExposureTime`, `FNumber`), jejak generator AI/C2PA (`AI_METADATA_DETECTED`), klasifikasi citra AI-vs-Real (Hugging Face `umm-maybe/AI-image-detector` dengan *fallback* `v2-ai-vs-real-gpu`), deteksi manipulasi/editan (`v4-casia-infra-ft-gpu`, zona review `0.78–0.84` dan ambang kritis `>= 0.85`), serta lokalisasi area anomali kompresi *Error Level Analysis* (ELA grid 8×8).
   - File foto `<= 5 MB` dikirim utuh dari browser tanpa kompresi `<canvas>` otomatis agar metadata EXIF/C2PA asli tetap terjaga; foto tanpa EXIF ditandai `MISSING_CAMERA_EXIF` (*Unverified Source*).
   - **Pratinjau Bukti Visual 3 Mode (Detail Laporan & Verifikasi):** Pada halaman detail laporan (`frontend/src/pages/ReportDetail.tsx`), pratinjau bukti visual menyediakan 3 mode tampilan: **"Gambar Asli"** (foto bersih tanpa overlay), **"Penanda Analisis AI"** (overlay forensik AI/ELA/EXIF), dan **"Deteksi Kerusakan"** (kotak pembatas/*bounding box* deteksi YOLO).
3. **Validasi Kualitas Teks & Gate Penahanan/Penolakan Otomatis (`backend/src/services/contentValidation.ts` & `ai-worker/src/validation/contentValidator.ts`):**
   - Mengevaluasi kualitas deskripsi laporan untuk menyaring teks terlalu pendek, placeholder uji coba, teks acak/*gibberish*, maupun topik di luar konteks infrastruktur (`LOW_QUALITY` / `SEMANTIC_MISMATCH`).
   - **Auto-Reject Gate (`REJECTED`):** Menolak otomatis laporan dengan bukti visual `OUT_OF_CONTEXT`, teks tidak bermakna disertai deteksi `< 60%`, atau `Unverified Source` (tanpa EXIF) disertai deteksi rendah dan konsistensi konten buruk — tanpa promosi risiko `MEDIUM`/`HIGH`, tanpa pembuatan insiden aktif, dan tanpa *smart routing*.
   - **Auto-Hold Gate (`NEEDS_REVIEW` / `REVIEW_REQUIRED`):** Menahan laporan tanpa EXIF terverifikasi dengan confidence deteksi `< 60%` atau konsistensi konten bermasalah pada risiko maksimal `LOW` tanpa rekomendasi/routing penanganan otomatis hingga ditinjau petugas.
4. **Keamanan, Keandalan, & Incident Intelligence:**
   - **Layered Rate Limiting (`backend/src/middlewares/rateLimiters.ts`):** Pembatasan terpisah untuk API global/read (`1.500 req / 15 mnt`), autentikasi (`15 req / 15 mnt`), pengiriman laporan publik `POST /api/reports` (`8 req / 15 mnt` sebelum Multer disk I/O + *2-minute burst deduplication*), dan mutasi admin (`120 req / 15 mnt`).
   - **Keamanan API & File:** Autentikasi JWT, RBAC (`ADMIN`, `GOV_AGENCY`, `CITIZEN`), validasi yurisdiksi agensi (mitigasi IDOR), `trust proxy`, *whitelist* `CORS` berbasis env (`ALLOWED_ORIGINS` / `FRONTEND_URL`), validasi ukuran unggahan (foto maks. `5 MB`, video MP4 maks. `10 MB`), penamaan file acak, dan pengecekan *magic bytes*.
   - **Incident Clustering Spasial:** Mengelompokkan laporan terverifikasi yang berdekatan (`< 1 km` dalam jendela 24 jam dengan kategori selaras) ke dalam satu tiket `Incident` beserta rekomendasi instansi (*Smart Routing*).

---

## Tech Stack

- **Frontend:** React 19, TypeScript, Vite 8, Tailwind CSS v4, React Router, Leaflet (`react-leaflet`), Axios, Lucide React
- **Backend:** Node.js, Express 5, TypeScript, Prisma ORM, Helmet, CORS, `express-rate-limit`, Multer, ExifReader, `imghash`, JWT (`jsonwebtoken`), `bcryptjs`
- **Database:** PostgreSQL + PostGIS (konfigurasi kontainer di `SYSTEM/configuration/docker-compose.yml`) serta SQLite (`backend/prisma/dev.db` dengan mode WAL untuk pengembangan lokal cepat sesuai `backend/prisma/schema.prisma`)
- **AI Worker & Computer Vision:** TypeScript Worker (`ai-worker`, `tsx`) + Python (`ultralytics` YOLOv11, `torch>=2.9.0`, `torchvision`, `opencv-python`, Pillow, NumPy, serta opsional Hugging Face `transformers`)
- **Testing:** Vitest (`@testing-library/react`, `jsdom`), `tsx` test runner (`yoloAdapter.test.ts`), dan Playwright E2E

---

## Arsitektur

ImarahAI menggunakan arsitektur **Modular Monolith** untuk layanan web & API (`frontend/` + `backend/`) yang dipasangkan dengan **AI Worker terpisah** (`ai-worker/` + `AI/models/yolo_inference.py`):

1. Warga mengirim laporan beserta foto/video bukti dan titik GPS melalui aplikasi `frontend/`.
2. `backend/` menyimpan laporan, memvalidasi file/EXIF/duplikasi secara asinkron (`verificationEngine.ts`), dan menyediakan antrean internal terproteksi `x-internal-key`.
3. `ai-worker/` memproses laporan baru dengan menjalankan inferensi Python YOLOv11, filter konteks negatif COCO, pemeriksaan keaslian gambar, penilaian risiko, dan *smart routing*, lalu mengirim hasilnya kembali ke `backend/` untuk dievaluasi oleh *Auto-Hold/Auto-Reject Gate* dan *spatial clustering*.

Dokumentasi arsitektur, desain, pengujian, dan laporan akademik lengkap tersedia pada direktori:
- `docs/` — Dokumen teknis, PRD, arsitektur, dan rencana/laporan uji.
- `DOCUMENTATION/` — Indeks proyek (`PROJECT_INDEX.md`), panduan desain, keamanan, dan changelog.
- `FINAL_PROJECT_DOCUMENTATION/` — Bundel dokumentasi akhir proyek lengkap (bagian `01` s/d `20`).

---

## Getting Started

### Prasyarat
- **Node.js** `>= 20` dan **npm**
- **Python** `>= 3.10` (disarankan memakai virtual environment dengan dukungan CUDA/GPU atau CPU)
- **Docker** (opsional, jika menggunakan database PostgreSQL + PostGIS)

### 1. Konfigurasi Database & Environment
Salin template `.env.example` dan buat file environment pada `backend/.env` serta `ai-worker/.env`:

- **`backend/.env`** (minimal):
  ```env
  PORT=3000
  JWT_SECRET=ganti_dengan_secret_panjang_dan_acak
  INTERNAL_API_KEY=ganti_dengan_kunci_internal_worker
  ALLOWED_ORIGINS=http://localhost:5173
  ```
- **`ai-worker/.env`** (minimal):
  ```env
  INTERNAL_API_KEY=ganti_dengan_kunci_internal_worker
  ```
- *(Opsional — Layanan Docker Compose Stack `imarahai`: PostgreSQL/PostGIS & MinIO)*:
  Gunakan file `SYSTEM\configuration\docker-compose.yml` dengan flag `-p imarahai` untuk menjalankan atau menghentikan stack `imarahai` (PostgreSQL/PostGIS dan MinIO):
  ```bash
  # Menjalankan layanan stack imarahai
  docker compose -p imarahai -f SYSTEM\configuration\docker-compose.yml up -d

  # Menghentikan layanan stack imarahai
  docker compose -p imarahai -f SYSTEM\configuration\docker-compose.yml down
  ```
  *(Secara default pengembangan lokal di `backend/prisma/schema.prisma` menggunakan SQLite `file:./dev.db`. Apabila memakai PostgreSQL, sesuaikan `provider` dan `DATABASE_URL` pada `backend/prisma/schema.prisma` serta `backend/.env`.)*

> **Catatan Aset yang Dikecualikan dari Git (`.gitignore`):**
> File rahasia (`.env`, `.env.*`), database lokal (`*.db`, `*.sqlite*`), bukti unggahan warga (`backend/uploads/*`), virtual environment Python (`.venv*`), folder dataset (`AI/datasets/`, `ai-worker/datasets/`), serta bobot/output training model (`*.pt`, `weights/`, `runs/`) sengaja dikecualikan melalui `.gitignore` agar repositori tetap ringan dan aman. Siapkan bobot model `.pt` secara lokal sebelum menjalankan inferensi penuh.

### 2. Instalasi & Menjalankan Backend
```bash
cd backend
npm install
npx prisma generate
npx prisma db push
npx tsx src/scripts/seedCategories.ts
npm run demo:reset
npm run dev
```
Backend berjalan di `http://localhost:3000` (endpoint health check: `GET /api/health`).

### 3. Instalasi & Menjalankan Frontend
```bash
cd frontend
npm install
npm run dev
```
Frontend berjalan di `http://localhost:5173`.

### 4. Instalasi & Menjalankan AI Worker
Siapkan environment Python di `ai-worker/.venv-yolo-gpu` (atau `ai-worker/.venv`), pasang dependensi Python, lalu jalankan worker TypeScript:
```bash
cd ai-worker
python -m venv .venv
# Windows PowerShell: .\.venv\Scripts\Activate.ps1
# Linux/macOS: source .venv/bin/activate
pip install -r requirements.txt
# Opsional untuk detektor AI-vs-Real Hugging Face:
# pip install transformers pillow numpy

npm install
npm start
```

---

## Build & Pengujian (Testing)

### Build Produksi
```bash
# Backend (TypeScript compile)
cd backend && npm run build

# Frontend (TypeScript check + Vite production bundle)
cd frontend && npm run build
```

### Unit & Integration Test
```bash
# Backend unit, clustering integration, & IDOR security tests (offline)
cd backend && npx vitest run tests/unit/contentValidation.test.ts tests/integration/clustering.test.ts tests/security/idor.test.ts

# Backend seluruh test termasuk API & upload test (membutuhkan backend aktif di port 3000)
cd backend && npx vitest run

# Frontend unit test (Vitest + Testing Library)
cd frontend && npx vitest run src

# AI Worker unit & YOLO/Authenticity integration test
cd ai-worker && npx tsx src/detection/yoloAdapter.test.ts
```

### End-to-End (E2E) Test dengan Playwright
Pastikan `backend` (`:3000`) dan `frontend` (`:5173`) sedang berjalan, lalu jalankan:
```bash
# Suite E2E root (tests/e2e)
npx playwright test

# Suite E2E frontend (frontend/E2E)
cd frontend && npx playwright test
```

---

## Project Structure

```text
ImarahAI/
├── frontend/                     # Aplikasi web React + TypeScript + Vite (src/, E2E/)
├── backend/                      # Express + Prisma REST API, verification engine, & tests/
├── ai-worker/                    # Autonomous AI Worker (TypeScript) & adapter YOLO
├── AI/                           # Skrip inferensi YOLOv11 & authenticity (AI/models/)
├── SYSTEM/                       # Konfigurasi Docker (docker-compose.yml) & skrip utilitas
├── TESTING/                      # Laporan QA, regresi, & keamanan (TESTING/reports/)
├── tests/                        # Suite Playwright E2E root & fixtures
├── DOCUMENTATION/                # Indeks proyek (PROJECT_INDEX.md), desain, & keamanan
├── docs/                         # Dokumentasi teknis, PRD, arsitektur, & demo script
├── FINAL_REPORT/                 # Laporan organisasi repositori
├── FINAL_PROJECT_DOCUMENTATION/  # Bundel dokumentasi akhir akademik lengkap
├── .env.example                  # Template variabel lingkungan
└── playwright.config.ts          # Konfigurasi Playwright E2E root
```
