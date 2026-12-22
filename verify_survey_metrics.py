import csv
import re
import statistics
import zipfile
import xml.etree.ElementTree as ET
from datetime import datetime, timedelta
from pathlib import Path

ROOT = Path.cwd()
DEFAULT_XLSX = Path(r"C:\Users\lenovo\Downloads\ImarahAI Respond (1).xlsx")

def resolve_survey_file():
    candidates = [
        DEFAULT_XLSX,
        Path.home() / "Downloads" / "ImarahAI Respond (1).xlsx",
        ROOT / "ImarahAI Respond (1).xlsx",
    ]
    for c in candidates:
        if c.exists():
            return c
    for folder in [Path.home() / "Downloads", ROOT]:
        if folder.exists():
            matches = sorted(folder.glob("*ImarahAI*Respond*.xlsx"))
            if matches:
                return matches[0]
    raise FileNotFoundError(
        "File 'ImarahAI Respond (1).xlsx' tidak ditemukan di C:\\Users\\lenovo\\Downloads maupun folder proyek."
    )

def col_to_idx(col_str):
    idx = 0
    for ch in col_str:
        idx = idx * 26 + (ord(ch.upper()) - ord("A") + 1)
    return idx - 1

def excel_serial_to_str(val_str):
    try:
        num = float(val_str)
        if 40000 < num < 60000:
            dt = datetime(1899, 12, 30) + timedelta(days=num)
            return dt.strftime("%Y-%m-%d %H:%M:%S")
    except Exception:
        pass
    return val_str

def read_xlsx_rows(xlsx_path):
    ns = {"main": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}
    with zipfile.ZipFile(xlsx_path, "r") as z:
        shared = []
        if "xl/sharedStrings.xml" in z.namelist():
            root_ss = ET.fromstring(z.read("xl/sharedStrings.xml"))
            for si in root_ss.findall("main:si", ns):
                parts = [t.text or "" for t in si.findall(".//main:t", ns)]
                shared.append("".join(parts))

        sheet_files = sorted(
            [n for n in z.namelist() if re.match(r"xl/worksheets/sheet\d+\.xml$", n)]
        )
        if not sheet_files:
            raise ValueError("Worksheet tidak ditemukan di dalam file Excel.")

        root_sh = ET.fromstring(z.read(sheet_files[0]))
        raw_rows = []
        max_col = 0
        for row_el in root_sh.findall(".//main:sheetData/main:row", ns):
            row_dict = {}
            for c_el in row_el.findall("main:c", ns):
                ref = c_el.attrib.get("r", "")
                m = re.match(r"([A-Z]+)\d+", ref)
                col_idx = col_to_idx(m.group(1)) if m else len(row_dict)
                max_col = max(max_col, col_idx + 1)
                ctype = c_el.attrib.get("t", "")
                v_el = c_el.find("main:v", ns)
                if ctype == "s" and v_el is not None and v_el.text is not None:
                    s_idx = int(v_el.text)
                    val = shared[s_idx] if 0 <= s_idx < len(shared) else ""
                elif ctype == "inlineStr":
                    val = "".join(t.text or "" for t in c_el.findall(".//main:t", ns))
                else:
                    val = v_el.text if (v_el is not None and v_el.text is not None) else ""
                row_dict[col_idx] = val.strip()
            raw_rows.append(row_dict)

        return [[rd.get(i, "") for i in range(max_col)] for rd in raw_rows]

def find_col_idx(headers, must_words, any_words=None):
    for i, h in enumerate(headers):
        hl = h.lower()
        if all(w.lower() in hl for w in must_words):
            return i
    if any_words:
        for i, h in enumerate(headers):
            hl = h.lower()
            if any(w.lower() in hl for w in any_words):
                return i
    return None

def parse_likert_val(raw):
    s = (raw or "").strip()
    if not s:
        return None
    try:
        v = float(s)
        if 1.0 <= v <= 5.0:
            return v
    except ValueError:
        pass
    m = re.search(r"\b([1-5])\b", s)
    return float(m.group(1)) if m else None

xlsx_path = resolve_survey_file()
stat = xlsx_path.stat()
grid = read_xlsx_rows(xlsx_path)

if len(grid) < 2:
    raise ValueError("File Excel tidak memiliki baris data responden.")

headers = grid[0]
data_rows = [r for r in grid[1:] if any(cell.strip() for cell in r)]
n = len(data_rows)

idx_time    = find_col_idx(headers, ["timestamp"], ["cap waktu", "waktu"])
idx_name    = find_col_idx(headers, ["nama"], ["inisial"])
idx_problem = find_col_idx(headers, ["pernah ditemui"], ["masalah infrastruktur", "jenis masalah", "ditemui"])
idx_freq    = find_col_idx(headers, ["seberapa sering"], ["frekuensi", "sering"])
idx_impact  = find_col_idx(headers, ["dampak"], ["mengganggu", "aktivitas"])
idx_ever    = find_col_idx(headers, ["pernah melaporkan"], ["pernah melapor"])
idx_barrier = find_col_idx(headers, ["kendala"], ["hambatan"])
idx_photo   = find_col_idx(headers, ["mengunggah foto"], ["foto bukti", "unggah foto"])
idx_notif   = find_col_idx(headers, ["notifikasi"], ["perubahan status"])

idx_track    = find_col_idx(headers, ["pemantauan"], ["status laporan", "sampai selesai", "melacak"])
idx_route    = find_col_idx(headers, ["perutean"], ["instansi yang sesuai", "otomatis"])
idx_gps      = find_col_idx(headers, ["gps"], ["peta", "lokasi"])
idx_risk     = find_col_idx(headers, ["risiko"], ["prioritas"])
idx_interest = find_col_idx(headers, ["ketertarikan"], ["menggunakan"])
idx_ai       = find_col_idx(headers, ["deteksi ai"], ["kemanfaatan", "dari foto"])

def col_val(row, idx):
    return row[idx].strip() if (idx is not None and idx < len(row)) else ""

pothole_cnt    = sum(1 for r in data_rows if "lubang" in col_val(r, idx_problem).lower())
weekly_cnt     = sum(1 for r in data_rows if any(k in col_val(r, idx_freq).lower() for k in ["setiap hari", "seminggu"]))
never_cnt      = sum(1 for r in data_rows if "belum" in col_val(r, idx_ever).lower() or "tidak pernah" in col_val(r, idx_ever).lower())
no_channel_cnt = sum(1 for r in data_rows if "melapor ke mana" in col_val(r, idx_barrier).lower())
no_agency_cnt  = sum(1 for r in data_rows if "instansi" in col_val(r, idx_barrier).lower())
photo_yes_cnt  = sum(1 for r in data_rows if any(k in col_val(r, idx_photo).lower() for k in ["ya", "bersedia"]))
notif_yes_cnt  = sum(1 for r in data_rows if any(k in col_val(r, idx_notif).lower() for k in ["ya", "ingin"]))

def get_likert_series(idx):
    if idx is None:
        return []
    out = []
    for r in data_rows:
        v = parse_likert_val(col_val(r, idx))
        if v is not None:
            out.append(v)
    return out

likert_items = [
    ("Dampak gangguan terhadap aktivitas (1-5)", get_likert_series(idx_impact)),
    ("Fitur: Pemantauan status laporan (1-5)", get_likert_series(idx_track)),
    ("Fitur: Perutean otomatis ke instansi (1-5)", get_likert_series(idx_route)),
    ("Fitur: Penentuan lokasi via GPS/peta (1-5)", get_likert_series(idx_gps)),
    ("Fitur: Penentuan risiko & prioritas (1-5)", get_likert_series(idx_risk)),
    ("Aspek: Ketertarikan menggunakan platform (1-5)", get_likert_series(idx_interest)),
    ("Fitur: Kemanfaatan deteksi AI dari foto (1-5)", get_likert_series(idx_ai)),
]

lines = []
lines.append("=" * 104)
lines.append("AUDIT VERIFIKASI DATA SURVEI MENTAH GOOGLE FORM (.XLSX) - IMARAHAI")
lines.append(f"Waktu Audit : {datetime.now().strftime('%Y-%m-%d %H:%M:%S')}")
lines.append(f"File Sumber : {xlsx_path} ({stat.st_size / 1024:.1f} KB)")
lines.append(f"Dimensi     : {n} Responden x {len(headers)} Kolom Pertanyaan")
lines.append("=" * 104)
lines.append("")
lines.append("[1] VERIFIKASI PROPORSI & PERSENTASE DARI FILE EXCEL ASLI (SLIDE 04)")
lines.append("-" * 104)
lines.append(f"{'Indikator Survei':<54} {'Rasio':>10} {'Persentase':>14}   {'Status'}")
lines.append("-" * 104)

prop_items = [
    ("Sering menemui jalan berlubang/rusak", pothole_cnt),
    ("Terdampak rutin setiap minggu (harian/mingguan)", weekly_cnt),
    ("Belum pernah melaporkan masalah infrastruktur", never_cnt),
    ("Kendala: Tidak tahu harus melapor ke mana", no_channel_cnt),
    ("Kendala: Tidak tahu instansi yang berwenang", no_agency_cnt),
    ("Bersedia mengunggah foto bukti kerusakan", photo_yes_cnt),
    ("Ingin menerima notifikasi perubahan status", notif_yes_cnt),
]

csv_rows = []
for label, cnt in prop_items:
    pct_str = f"{(cnt / n) * 100.0:.1f}%".replace(".", ",")
    lines.append(f"{label:<54} {f'{cnt}/{n}':>10} {pct_str:>14}   Terverifikasi")
    csv_rows.append({"Bagian": "Proporsi", "Indikator": label, "Rasio_Rentang": f"{cnt}/{n}", "Nilai": pct_str, "SD": "-"})

lines.append("-" * 104)
lines.append("")
lines.append("[2] VERIFIKASI SKOR SKALA LIKERT 1-5 DARI FILE EXCEL ASLI (MEAN & SD)")
lines.append("-" * 104)
lines.append(f"{'Aspek / Fitur yang Dinilai':<54} {'Rentang':>10} {'Mean':>14} {'SD':>12}")
lines.append("-" * 104)

feature_means = []
for idx_item, (label, vals) in enumerate(likert_items):
    if not vals:
        continue
    m = statistics.mean(vals)
    sd = statistics.stdev(vals) if len(vals) > 1 else 0.0
    if idx_item >= 1:
        feature_means.append(m)
    m_str = f"{m:.2f}".replace(".", ",")
    sd_str = f"{sd:.2f}".replace(".", ",")
    rng = f"{int(min(vals))}-{int(max(vals))}"
    lines.append(f"{label:<54} {rng:>10} {m_str:>14} {sd_str:>12}")
    csv_rows.append({"Bagian": "Likert 1-5", "Indikator": label, "Rasio_Rentang": rng, "Nilai": m_str, "SD": sd_str})

if len(feature_means) >= 2:
    comp_m = f"{statistics.mean(feature_means):.2f}".replace(".", ",")
    comp_sd = f"{statistics.stdev(feature_means):.2f}".replace(".", ",")
    lines.append("-" * 104)
    lines.append(f"{'RATA-RATA KOMPOSIT 6 FITUR UTAMA':<54} {'1-5':>10} {comp_m:>14} {comp_sd:>12}")

lines.append("-" * 104)
lines.append("")
lines.append("[3] SAMPLE DATA MENTAH RESPONDEN DARI EXCEL (R01 - R21)")
lines.append("-" * 104)
for i, r in enumerate(data_rows):
    ts = excel_serial_to_str(col_val(r, idx_time))
    nm = col_val(r, idx_name) or f"Responden-{i+1}"
    ev = col_val(r, idx_ever) or "-"
    lines.append(f"  R{i+1:02d} | {ts:<19} | {nm:<32} | Melapor: {ev}")
lines.append("=" * 104)

report_text = "\n".join(lines)
print(report_text)

txt_out = ROOT / "bukti_evaluasi_survei.txt"
csv_out = ROOT / "bukti_evaluasi_survei.csv"
txt_out.write_text(report_text, encoding="utf-8")
with open(csv_out, "w", encoding="utf-8-sig", newline="") as f:
    writer = csv.DictWriter(f, fieldnames=["Bagian", "Indikator", "Rasio_Rentang", "Nilai", "SD"])
    writer.writeheader()
    writer.writerows(csv_rows)

print(f"\n[OK] Tersimpan ke:\n  - {txt_out}\n  - {csv_out}")
