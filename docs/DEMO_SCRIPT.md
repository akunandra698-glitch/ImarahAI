# MajraAI - Demo Presentation Script

**Tujuan Demo:** Membuktikan bahwa MajraAI mampu mengubah ribuan laporan warga yang berserakan menjadi *Incident Intelligence* yang terstruktur dan siap ditindaklanjuti oleh Pemerintah.

---

## 🕒 5-Minute Pitch (Elevator Pitch)
1. **Problem (1 min):** "Setiap hujan deras, pemerintah menerima ratusan laporan banjir dari berbagai kanal. Akibatnya petugas kewalahan, banyak laporan ganda (duplikat), dan penanganan menjadi lambat."
2. **Solution & Citizen Flow (1.5 min):** Tampilkan portal Warga. "Warga melapor melalui UI MajraAI. Laporan masuk lengkap dengan geolokasi dan foto." *(Submit 1 laporan)*
3. **AI Clustering (1 min):** "Sistem AI kami langsung mengelompokkan laporan ini dengan laporan warga lain di radius 1KM yang memiliki kategori sama."
4. **Gov Dashboard (1 min):** Login sebagai `officer.demo@example.test`. Tunjukkan bahwa 5 laporan tergabung jadi 1 Insiden. "Petugas tidak perlu membaca 5 laporan; cukup 1 insiden dengan Prioritas (P1) yang direkomendasikan AI."
5. **Impact (30 sec):** "Dengan MajraAI, respon pemerintah 10x lebih cepat dan tepat sasaran."

---

## 🕒 10-Minute Showcase (Standard Presentation)
1. **Pendahuluan & Konteks (2 min):** Penjelasan problem banjir perkotaan dan batas birokrasi/yurisdiksi. 
2. **Simulasi Warga (2 min):** Demo *live* pengisian form warga. Tekankan bahwa validasi keamanan bekerja (file `.exe` ditolak, hanya gambar/video).
3. **Insiden Otomatis (2 min):** Pindah ke Backend/API log atau jelaskan konsep clustering. "5 laporan warga tentang jalan sudirman = 1 Insiden."
4. **Triage Pemerintah (2 min):** Login ke Dashboard. Tunjukkan fitur *AI Analysis*. Jelaskan bahwa AI hanya memberi observasi, inferensi, dan rekomendasi. Manusia tetap menekan tombol **Verifikasi**.
5. **Smart Routing (1 min):** "Insiden ini secara otomatis diteruskan ke Dinas SDA sesuai titik koordinat, bukan sekadar ke kantor terdekat."
6. **Kesimpulan (1 min):** "MajraAI tidak menggantikan keputusan pemerintah, melainkan menyusun data mentah menjadi *Actionable Intelligence*."

---

## 🕒 15-Minute Deep Dive (Academic / Technical Evaluation)
1. **Pendahuluan (2 min):** Sama seperti di atas.
2. **Citizen Portal & Security (3 min):** Demo pengisian. Jelaskan keamanan (Input validation, Rate Limiting, File mime-type check).
3. **AI Worker & Clustering Logic (3 min):** Jelaskan alur `submitAIResult`. Tunjukkan bagaimana perhitungan *Haversine distance* (< 1KM) dan *Category Matching* bekerja untuk menghindari laporan yang salah gabung (Bug-004 fixed).
4. **Government Dashboard & IDOR Fix (3 min):** Login sebagai Officer A. Tunjukkan Insiden. Lalu jelaskan bahwa *Officer B* tidak bisa mengutak-atik insiden Officer A (Demo perbaikan IDOR BUG-003).
5. **Resolusi & Citizen Tracking (2 min):** Ubah status insiden menjadi "RESOLVED". Kembali ke layar Warga dan cek *Tracking Code*.
6. **Tanya Jawab & Q&A (2 min)**

---

## 🛠 Panduan Teknis (Sebelum Naik Panggung)
1. Buka Terminal di folder `backend`.
2. Jalankan `npm run demo:reset` (Akan menghapus data lama dan menanamkan data sintetik demo).
3. Buka Terminal `backend` -> `npm run dev`.
4. Buka Terminal `frontend` -> `npm run dev`.
5. Siapkan 2 Browser Window (1 untuk Warga, 1 untuk Pemerintah).
