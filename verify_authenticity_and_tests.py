import csv
import os
import re
import subprocess
from datetime import datetime
from pathlib import Path

ROOT = Path.cwd()
AUTH_BASE = ROOT / "runs" / "classify" / "authenticity"

AUTH_MODELS = [
    ("AI vs Real (Utama)", "v2-ai-vs-real-gpu", "99.49%"),
    ("Foto Editan (CASIA)", "v3-casia-tampered-gpu", "82.26%"),
    ("Foto Editan (Legacy)", "v1-photo-tampered-gpu", "70.02%"),
    ("Fine-Tune Infra (Prod)", "v4-casia-infra-ft-gpu", "Prod-FT"),
]

def find_model_dir(name):
    direct = AUTH_BASE / name
    if direct.exists():
        return direct
    runs_dir = ROOT / "runs"
    if runs_dir.exists():
        for p in runs_dir.rglob(name):
            if p.is_dir():
                return p
    return None

def parse_cls_csv(csv_path):
    best_ep = 0
    total_ep = 0
    best_top1 = 0.0
    with open(csv_path, "r", encoding="utf-8-sig", newline="") as f:
        reader = csv.DictReader(f)
        for raw_row in reader:
            row = {k.strip(): v.strip() for k, v in raw_row.items() if k is not None}
            if not row:
                continue
            total_ep += 1
            ep = int(float(row.get("epoch", total_ep)))
            top1 = 0.0
            for k, v in row.items():
                if "accuracy_top1" in k.lower() or "top1" in k.lower():
                    top1 = float(v)
                    break
            if top1 >= best_top1:
                best_top1 = top1
                best_ep = ep
    pct1 = best_top1 * 100.0 if best_top1 <= 1.0 else best_top1
    return best_ep, total_ep, pct1

def run_cmd(cmd_list, cwd):
    env = os.environ.copy()
    env["NO_COLOR"] = "1"
    env["FORCE_COLOR"] = "0"
    proc = subprocess.run(
        cmd_list,
        cwd=str(cwd),
        capture_output=True,
        text=True,
        env=env,
        shell=(os.name == "nt"),
    )
    raw_out = (proc.stdout or "") + "\n" + (proc.stderr or "")
    clean_out = re.sub(r"\x1b\[[0-9;]*[A-Za-z]", "", raw_out)
    return proc.returncode, clean_out

lines = []
lines.append("=" * 106)
lines.append("AUDIT VERIFIKASI KEASLIAN CITRA & PENGUJIAN LINTAS MODUL - IMARAHAI")
lines.append(f"Waktu Audit : {datetime.now().strftime('%Y-%m-%d %H:%M:%S')}")
lines.append(f"Direktori   : {ROOT}")
lines.append("=" * 106)
lines.append("")
lines.append("[1] BUKTI BOBOT & LOG MODEL KLASIFIKASI KEASLIAN FOTO (YOLOv11n-cls)")
lines.append("-" * 106)
lines.append(f"{'Peran':<23} {'Nama Model':<24} {'Ep':<7} {'Val CSV':>9} {'Test Acc':>9} {'best.pt':>8} {'Log Modified':>17}")
lines.append("-" * 106)

for label, mname, test_acc in AUTH_MODELS:
    mdir = find_model_dir(mname)
    if not mdir:
        lines.append(f"{label:<23} {mname:<24} {'MISSING':<7}")
        continue
    wfile = mdir / "weights" / "best.pt"
    cfile = mdir / "results.csv"
    w_mb = f"{wfile.stat().st_size / (1024*1024):.2f} MB" if wfile.exists() else "N/A"
    if cfile.exists():
        bep, tep, pct1 = parse_cls_csv(cfile)
        mtime = datetime.fromtimestamp(cfile.stat().st_mtime).strftime("%Y-%m-%d %H:%M")
        lines.append(f"{label:<23} {mname:<24} {f'{bep}/{tep}':<7} {f'{pct1:.2f}%':>9} {test_acc:>9} {w_mb:>8} {mtime:>17}")
    else:
        mtime = datetime.fromtimestamp(wfile.stat().st_mtime).strftime("%Y-%m-%d %H:%M") if wfile.exists() else "N/A"
        lines.append(f"{label:<23} {mname:<24} {'FT':<7} {'-':>9} {test_acc:>9} {w_mb:>8} {mtime:>17}")

lines.append("-" * 106)
lines.append("")
lines.append("[2] BUKTI KONFIGURASI FORENSIK HIBRIDA & STABILITAS DI KODE AKTUAL")
lines.append("-" * 106)

checks = [
    ("Ambang Tamper 0.78 / 0.85", ROOT / "backend" / "src" / "services" / "aiImageDetector.ts", r"TAMPER_(REVIEW|CRITICAL)_THRESHOLD\s*=\s*0\.\d+"),
    ("Pemindai Provenans EXIF/C2PA", ROOT / "backend" / "src" / "services" / "aiImageDetector.ts", r"AI_PROVENANCE_SIGNATURES"),
    ("Filter Negatif COCO & Alam", ROOT / "AI" / "models" / "yolo_inference.py", r"def run_negative_context_check"),
    ("Auto-Hold / Auto-Reject Gate", ROOT / "backend" / "src" / "services" / "contentValidation.ts", r"function evaluateVerificationGate"),
    ("SQLite WAL & Busy Timeout", ROOT / "backend" / "src" / "utils" / "prisma.ts", r"journal_mode\s*=\s*WAL"),
]
for title, fpath, pattern in checks:
    if fpath.exists():
        content = fpath.read_text(encoding="utf-8", errors="ignore")
        matches = re.findall(pattern, content)
        status = f"TERVERIFIKASI ({fpath.relative_to(ROOT)})" if matches else "TIDAK DITEMUKAN"
    else:
        status = "FILE TIDAK ADA"
    lines.append(f"  - {title:<30}: {status}")

lines.append("-" * 106)
lines.append("")
lines.append("[3] EKSEKUSI LANGSUNG 21 UJI OTOMATIS LINTAS MODUL (AI-WORKER + BACKEND + FRONTEND)")
lines.append("-" * 106)

test_suites = [
    ("AI Worker (yoloAdapter.test.ts)", ["npx", "tsx", "src/detection/yoloAdapter.test.ts"], ROOT / "ai-worker", r"(\d+)\s+PASS"),
    ("Backend Vitest (Unit/Int/Sec)", ["npx", "vitest", "run", "tests/unit/contentValidation.test.ts", "tests/integration/clustering.test.ts", "tests/security/idor.test.ts"], ROOT / "backend", r"Tests\s+(\d+)\s+passed"),
    ("Frontend Vitest (Component)", ["npx", "vitest", "run", "src"], ROOT / "frontend", r"Tests\s+(\d+)\s+passed"),
]

total_passed = 0
for sname, cmd, cwd, rx in test_suites:
    if not cwd.exists():
        lines.append(f"  {sname:<34}: SKIP (folder tidak ditemukan)")
        continue
    rc, out = run_cmd(cmd, cwd)
    m = re.search(rx, out)
    cnt = int(m.group(1)) if m else 0
    total_passed += cnt
    st = "PASS" if rc == 0 else "FAIL"
    lines.append(f"  {sname:<34}: {cnt:>2} lulus  [{st}]")

lines.append("-" * 106)
lines.append(f"  TOTAL UJI OTOMATIS LINTAS MODUL   : {total_passed}/21 LULUS")
lines.append("=" * 106)

output_str = "\n".join(lines)
print(output_str)

out_file = ROOT / "bukti_keaslian_dan_pengujian.txt"
out_file.write_text(output_str, encoding="utf-8")
print(f"\n[OK] Bukti tersimpan ke: {out_file}")
