import csv
import statistics
from datetime import datetime
from pathlib import Path

ROOT = Path.cwd()
RUNS_BASE = ROOT / "runs" / "detect" / "runs"

CATEGORIES = [
    ("Sistem Drainase", [
        ("drainase", "v3-flood-segmentation-to-detect"),
        ("drainase", "v2-flood-detection"),
        ("drainase", "v6-water-puddles"),
    ]),
    ("Rambu & Lalu Lintas", [
        ("lalu_lintas", "v1-lalu-lintas-gpu"),
        ("lalu_lintas", "v2-lalu-lintas-gpu"),
        ("lalu_lintas", "v3-lalu-lintas-gpu"),
    ]),
    ("Trotoar & Pejalan Kaki", [
        ("trotoar", "v1-trotoar-sidewalk-gpu-2"),
        ("trotoar", "v2-trotoar-sidewalk-gpu"),
        ("trotoar", "v3-trotoar-sidewalk-gpu"),
    ]),
    ("Penerangan Jalan", [
        ("penerangan_jalan", "v1-pju-pole-gpu"),
        ("penerangan_jalan", "v2-pju-street-light-gpu"),
        ("penerangan_jalan", "v3-pju-light-off-gpu"),
    ]),
    ("Fasilitas Publik", [
        ("fasilitas_publik", "v3-cos40007-gpu"),
        ("fasilitas_publik", "v4-obstacle-gpu"),
    ]),
    ("Infrastruktur Jalan", [
        ("infrastructure", "v2-pothole-gpu"),
        ("infrastructure", "v3-road-crack-gpu"),
        ("infrastructure", "v4-surface-damage-gpu"),
    ]),
]

def find_results_csv(sub, name):
    direct = RUNS_BASE / sub / name / "results.csv"
    if direct.exists():
        return direct
    runs_dir = ROOT / "runs"
    if runs_dir.exists():
        for p in runs_dir.rglob("results.csv"):
            if p.parent.name == name:
                return p
    return None

def get_col(row, candidates):
    for c in candidates:
        if c in row:
            return float(row[c])
    for k, v in row.items():
        kl = k.lower()
        for c in candidates:
            if c.lower() in kl:
                return float(v)
    raise KeyError(f"Kolom {candidates} tidak ditemukan di {list(row.keys())}")

def parse_best_epoch(csv_path):
    best = None
    best_fitness = -1.0
    total_epochs = 0
    with open(csv_path, "r", encoding="utf-8-sig", newline="") as f:
        reader = csv.DictReader(f)
        for raw_row in reader:
            row = {k.strip(): v.strip() for k, v in raw_row.items() if k is not None}
            if not row:
                continue
            total_epochs += 1
            ep = int(float(get_col(row, ["epoch"])))
            p = get_col(row, ["metrics/precision(B)", "precision"])
            r = get_col(row, ["metrics/recall(B)", "recall"])
            m50 = get_col(row, ["metrics/mAP50(B)", "mAP50(B)", "mAP50"])
            m95 = get_col(row, ["metrics/mAP50-95(B)", "mAP50-95(B)", "mAP50-95"])
            fitness = 0.1 * m50 + 0.9 * m95
            if fitness > best_fitness:
                best_fitness = fitness
                best = (ep, p, r, m50, m95)
    mtime = datetime.fromtimestamp(csv_path.stat().st_mtime).strftime("%Y-%m-%d %H:%M")
    weight_file = csv_path.parent / "weights" / "best.pt"
    weight_mb = round(weight_file.stat().st_size / (1024 * 1024), 2) if weight_file.exists() else 0.0
    return {
        "best_epoch": best[0],
        "total_epochs": total_epochs,
        "precision": best[1],
        "recall": best[2],
        "map50": best[3],
        "map50_95": best[4],
        "mtime": mtime,
        "weight_mb": weight_mb,
        "rel_path": str(csv_path.relative_to(ROOT)),
    }

lines = []
csv_rows = []
cat_summaries = []

lines.append("=" * 108)
lines.append("AUDIT VERIFIKASI METRIK 17 MODEL AKTIF YOLOv11n - IMARAHAI (SUMBER: FILE results.csv LOKAL)")
lines.append(f"Waktu Audit : {datetime.now().strftime('%Y-%m-%d %H:%M:%S')}")
lines.append(f"Direktori   : {ROOT}")
lines.append("Kriteria    : Epoch terbaik via Ultralytics fitness = 0.1*mAP50 + 0.9*mAP50-95")
lines.append("=" * 108)
lines.append("")
lines.append("[1] RINCIAN 17 MODEL DETEKSI AKTIF (PER MODEL)")
lines.append("-" * 108)
lines.append(f"{'Kategori':<22} {'Model':<32} {'Ep':<6} {'Prec':>6} {'Rec':>6} {'mAP50':>7} {'mAP95':>7} {'best.pt':>8} {'Log Date':>16}")
lines.append("-" * 108)

found_count = 0
for cat_name, models in CATEGORIES:
    cat_items = []
    for sub, model_name in models:
        cpath = find_results_csv(sub, model_name)
        if not cpath:
            lines.append(f"{cat_name:<22} {model_name:<32} {'MISSING':<6}")
            continue
        m = parse_best_epoch(cpath)
        found_count += 1
        cat_items.append(m)
        f1 = (2 * m["precision"] * m["recall"] / (m["precision"] + m["recall"])) if (m["precision"] + m["recall"]) > 0 else 0.0
        lines.append(
            f"{cat_name:<22} {model_name:<32} "
            f"{m['best_epoch']:>2}/{m['total_epochs']:<3} "
            f"{m['precision']:>6.3f} {m['recall']:>6.3f} {m['map50']:>7.3f} {m['map50_95']:>7.3f} "
            f"{m['weight_mb']:>5.1f} MB {m['mtime']:>16}"
        )
        csv_rows.append({
            "Kategori": cat_name,
            "Model": model_name,
            "Best_Epoch": f"{m['best_epoch']}/{m['total_epochs']}",
            "Precision": f"{m['precision']:.4f}",
            "Recall": f"{m['recall']:.4f}",
            "F1_Score": f"{f1:.4f}",
            "mAP50": f"{m['map50']:.4f}",
            "mAP50_95": f"{m['map50_95']:.4f}",
            "Weight_MB": f"{m['weight_mb']:.2f}",
            "Log_Modified": m["mtime"],
            "Source_CSV": m["rel_path"],
        })
    if cat_items:
        mp = statistics.mean(x["precision"] for x in cat_items)
        mr = statistics.mean(x["recall"] for x in cat_items)
        mf1 = (2 * mp * mr / (mp + mr)) if (mp + mr) > 0 else 0.0
        m50 = statistics.mean(x["map50"] for x in cat_items)
        m95 = statistics.mean(x["map50_95"] for x in cat_items)
        cat_summaries.append((cat_name, len(cat_items), mp, mr, mf1, m50, m95))

lines.append("-" * 108)
lines.append(f"Total model terverifikasi dari disk: {found_count}/17 model aktif")
lines.append("")
lines.append("[2] REKAPITULASI RATA-RATA PER KATEGORI (SESUAI SLIDE & TABEL 8 PKM-AI)")
lines.append("-" * 108)
lines.append(f"{'Kategori':<26} {'Jml':>3} {'Precision':>10} {'Recall':>10} {'F1-Score':>10} {'mAP50':>10} {'mAP50-95':>10}   {'Status'}")
lines.append("-" * 108)

for cat_name, cnt, mp, mr, mf1, m50, m95 in cat_summaries:
    status = "Siap Produksi" if m50 >= 0.80 else ("Kompleks" if cat_name == "Fasilitas Publik" else "Multi-Model")
    lines.append(f"{cat_name:<26} {cnt:>3} {mp:>10.3f} {mr:>10.3f} {mf1:>10.3f} {m50:>10.3f} {m95:>10.3f}   {status}")

if len(cat_summaries) >= 2:
    lines.append("-" * 108)
    gp = statistics.mean(x[2] for x in cat_summaries)
    sp = statistics.stdev(x[2] for x in cat_summaries)
    gr = statistics.mean(x[3] for x in cat_summaries)
    sr = statistics.stdev(x[3] for x in cat_summaries)
    gf = statistics.mean(x[4] for x in cat_summaries)
    sf = statistics.stdev(x[4] for x in cat_summaries)
    g50 = statistics.mean(x[5] for x in cat_summaries)
    s50 = statistics.stdev(x[5] for x in cat_summaries)
    g95 = statistics.mean(x[6] for x in cat_summaries)
    s95 = statistics.stdev(x[6] for x in cat_summaries)
    lines.append(f"{'RATA-RATA (6 KATEGORI)':<26} {found_count:>3} {gp:>10.3f} {gr:>10.3f} {gf:>10.3f} {g50:>10.3f} {g95:>10.3f}")
    lines.append(f"{'STANDAR DEVIASI (SD)':<26} {'':>3} {sp:>10.3f} {sr:>10.3f} {sf:>10.3f} {s50:>10.3f} {s95:>10.3f}")
lines.append("=" * 108)

report_text = "\n".join(lines)
print(report_text)

txt_out = ROOT / "bukti_evaluasi_model.txt"
csv_out = ROOT / "bukti_evaluasi_model.csv"
txt_out.write_text(report_text, encoding="utf-8")
if csv_rows:
    with open(csv_out, "w", encoding="utf-8-sig", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=list(csv_rows[0].keys()))
        writer.writeheader()
        writer.writerows(csv_rows)

print(f"\n[OK] Bukti tersimpan ke:\n  - {txt_out}\n  - {csv_out}")
