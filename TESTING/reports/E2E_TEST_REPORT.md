# Laporan Audit End-to-End Sistem ImarahAI

## 1. Masalah: Laporan Tidak Muncul di Dashboard Pemerintah
**Analisis Temuan (Root Cause):**
Dashboard Pemerintah (`Dashboard.tsx`) secara eksplisit melakukan request ke endpoint `/api/incidents` untuk menampilkan daftar laporan.
Pada alur sistem yang dirancang, sebuah `Report` (laporan warga) tidak langsung menjadi `Incident` saat dibuat. `Incident` baru dibuat oleh *AI Worker* (`ai-worker/src/index.ts`) setelah melakukan deteksi, diagnosis, dan clustering laporan secara asinkron (background process). 
Akibatnya:
- Jika *AI Worker* tidak berjalan, lambat, atau gagal memproses laporan (AI unavailable), laporan warga tetap berada di tabel `Report` dengan `incidentId = null`.
- Karena `Dashboard.tsx` hanya mengambil data dari tabel `Incident`, laporan tersebut menjadi "hilang" (ghost report) dari pandangan Pemerintah/Admin.

**Tindakan Perbaikan:**
- Melakukan modifikasi pada controller backend `getIncidents` (`backend/src/controllers/incidentController.ts`).
- Modifikasi query mengambil semua *Incident*, kemudian digabungkan dengan (standalone) *Report* yang belum memiliki `incidentId` (`incidentId: null`).
- *Report* standalone dimapping ke dalam struktur JSON yang menyerupai *Incident*, dilengkapi dengan flag penanda `isUnclusteredReport: true`.
- Modifikasi UI pada `Dashboard.tsx` agar mampu menangani flag `isUnclusteredReport`. Apabila baris yang diklik adalah standalone report, navigasi diarahkan ke halaman detail laporan (`/dashboard/report/:id`), sedangkan jika berbentuk cluster insiden, diarahkan ke detail insiden (`/dashboard/incident/:id`).
- Hasilnya, tidak ada laporan yang luput dari Dashboard terlepas dari status ketersediaan AI Worker.

## 2. Masalah: Status Laporan Tidak Dapat Di-update
**Analisis Temuan (Root Cause):**
Terdapat dua inkonsistensi yang menyebabkan status pelaporan tidak bekerja dari hulu ke hilir:
1. **Asinkronisasi Status antara Incident dan Report:** 
   Saat petugas pemerintah melakukan pembaruan status pada *Incident* (melalui `IncidentDetail.tsx` -> `PATCH /api/incidents/:id`), sistem hanya memperbarui kolom `status` pada tabel `Incident`. Namun, masyarakat (Citizen) menggunakan fitur Tracking (`GET /api/reports/tracking/:trackingCode`) yang membaca data dari tabel `Report`. Karena *Report* yang berada di bawah naungan *Incident* tidak ikut ter-update, Citizen tetap melihat status lama (misal: "Verifikasi Dibutuhkan") meskipun Pemerintah sudah memindahkan status Insiden ke "Sedang Ditangani".
2. **Inkonsistensi Nilai Enum (Bahasa):**
   Form update status di halaman `ReportDetail.tsx` secara *hardcode* mengirimkan string bahasa Indonesia seperti "Baru", "Sedang Ditangani", dan "Selesai" ke backend (`PUT /api/reports/:id/status`). 
   Backend menerima string ini bulat-bulat, tetapi filter status di `Dashboard.tsx` dan struktur sistem yang dirancang (`schema.prisma`) mengekspektasikan standard enum bahasa Inggris (`CREATED`, `VERIFICATION_REQUIRED`, `IN_PROGRESS`, `RESOLVED`, `CLOSED`). Hal ini merusak filtering UI dan tracking sistem.

**Tindakan Perbaikan:**
- Mengubah fungsi `updateIncident` di dalam blok transaksi prisma (`incidentController.ts`). Kini, perubahan status pada sebuah *Incident* juga di-*cascade* ke seluruh *Report* yang terhubung (`tx.report.updateMany`). Ini memastikan halaman Citizen Tracking dan Government Dashboard selalu sinkron secara *real-time*.
- Mengoreksi pengiriman *payload* dari elemen dropdown `<Select>` pada komponen `ReportDetail.tsx` dan `Dashboard.tsx` agar menggunakan key *enum* baku sistem (contoh: value dikembalikan menjadi `IN_PROGRESS` daripada "Sedang Ditangani").
- Memperbarui komponen badge warna (`Badge`) pada tampilan *Report Detail* untuk mendeteksi *enum* standar (`CREATED`, `RESOLVED`, `CLOSED`), sehingga tampilan UI tetap rapi dan tidak bocor atau berwarna salah.

## 3. Kesimpulan Audit End-to-End
Sistem ImarahAI sekarang telah tersambung secara mulus (*seamless*):
`Citizen Submission -> Database Report -> (AI Clustering jika tersedia) -> Government Dashboard (Mencakup Incident & Standalone Report) -> Pembaruan Status -> Cascading Update Database -> Sinkronisasi Citizen Tracking`.
Kasus edge-case (seperti matinya server *AI worker*) telah ditanggulangi melalui mekanisme *graceful fallback* di Dashboard Pemerintah. Seluruh aliran data kini aman, andal, dan konsisten dari end-to-end.
