import csv
import glob
import os
import numpy as np
import matplotlib.pyplot as plt

runs_root = r"D:\1.Pribadi\6.Kuliah\1.Matkul\3. Semester 3\4. AI\1. AOL(JGN DISENTUH)\2. AI Project\ImarahAI\runs\detect\runs"

category_map = {
    "drainase": "Sistem Drainase",
    "infrastructure": "Infrastruktur Jalan",
    "penerangan_jalan": "Penerangan Jalan",
    "trotoar": "Trotoar & Pejalan Kaki",
    "fasilitas_publik": "Fasilitas Publik",
    "lalu_lintas": "Rambu & Lalu Lintas",
}
category_order = list(category_map.keys())

rows = []
for csv_path in sorted(glob.glob(os.path.join(runs_root, "*", "*", "results.csv"))):
    parts = os.path.normpath(csv_path).split(os.sep)
    cat_key = parts[-3]
    model_name = parts[-2]
    cat_label = category_map.get(cat_key, cat_key)

    best = None
    with open(csv_path, newline="", encoding="utf-8") as f:
        for raw in csv.DictReader(f):
            r = {k.strip(): v.strip() for k, v in raw.items() if k}
            try:
                p = float(r["metrics/precision(B)"])
                rec = float(r["metrics/recall(B)"])
                m50 = float(r["metrics/mAP50(B)"])
                m95 = float(r["metrics/mAP50-95(B)"])
            except (KeyError, ValueError):
                continue
            fitness = 0.1 * m50 + 0.9 * m95
            if best is None or fitness > best["fitness"]:
                best = {
                    "cat_key": cat_key,
                    "category": cat_label,
                    "model": model_name,
                    "precision": p,
                    "recall": rec,
                    "map50": m50,
                    "map50_95": m95,
                    "fitness": fitness,
                }
    if best:
        rows.append(best)

rows.sort(key=lambda x: (category_order.index(x["cat_key"]) if x["cat_key"] in category_order else 99, x["model"]))

if not rows:
    print("Tidak ada file results.csv ditemukan.")
    raise SystemExit(1)

print("| Kategori | Model | Precision | Recall | mAP50 | mAP50-95 |")
print("| :--- | :--- | :---: | :---: | :---: | :---: |")
for r in rows:
    print(f"| {r['category']} | {r['model']} | {r['precision']:.3f} | {r['recall']:.3f} | {r['map50']:.3f} | {r['map50_95']:.3f} |")

# 1. Grouped Horizontal Bar Chart (Per Model)
labels = [f"[{r['category']}] {r['model']}" for r in rows]
y = np.arange(len(rows))
h = 0.20

fig, ax = plt.subplots(figsize=(13, max(6.5, len(rows) * 0.62)))
b1 = ax.barh(y - 1.5 * h, [r["precision"] for r in rows], h, label="Precision", color="#2563EB")
b2 = ax.barh(y - 0.5 * h, [r["recall"] for r in rows], h, label="Recall", color="#10B981")
b3 = ax.barh(y + 0.5 * h, [r["map50"] for r in rows], h, label="mAP50", color="#F59E0B")
b4 = ax.barh(y + 1.5 * h, [r["map50_95"] for r in rows], h, label="mAP50-95", color="#8B5CF6")

for bars in (b1, b2, b3, b4):
    for bar in bars:
        w = bar.get_width()
        ax.text(w + 0.008, bar.get_y() + bar.get_height() / 2, f"{w:.3f}", va="center", fontsize=7.5)

ax.set_yticks(y)
ax.set_yticklabels(labels, fontsize=9)
ax.invert_yaxis()
ax.set_xlim(0, 1.12)
ax.set_xlabel("Skor Metrik Evaluasi (0.0 - 1.0)", fontsize=10, fontweight="bold")
ax.set_title("Evaluasi Performa Model YOLOv11 ImarahAI (Semua Fitur & Dataset)", fontsize=13, fontweight="bold", pad=16)
ax.grid(axis="x", linestyle="--", alpha=0.35)
ax.spines["top"].set_visible(False)
ax.spines["right"].set_visible(False)
ax.legend(loc="upper center", bbox_to_anchor=(0.5, 1.03), ncol=4, frameon=False)
plt.tight_layout()
plt.savefig("evaluasi_per_model.png", dpi=300, bbox_inches="tight")
plt.close()

# 2. Grouped Vertical Bar Chart (Rata-rata per Kategori Fitur)
cats = [c for c in category_order if any(r["cat_key"] == c for r in rows)]
cat_names, avg_p, avg_r, avg_50, avg_95 = [], [], [], [], []
for c in cats:
    sub = [r for r in rows if r["cat_key"] == c]
    cat_names.append(f"{category_map[c]}\n(n={len(sub)})")
    avg_p.append(np.mean([r["precision"] for r in sub]))
    avg_r.append(np.mean([r["recall"] for r in sub]))
    avg_50.append(np.mean([r["map50"] for r in sub]))
    avg_95.append(np.mean([r["map50_95"] for r in sub]))

x = np.arange(len(cats))
w = 0.20
fig, ax = plt.subplots(figsize=(12, 6))
c1 = ax.bar(x - 1.5 * w, avg_p, w, label="Precision", color="#2563EB")
c2 = ax.bar(x - 0.5 * w, avg_r, w, label="Recall", color="#10B981")
c3 = ax.bar(x + 0.5 * w, avg_50, w, label="mAP50", color="#F59E0B")
c4 = ax.bar(x + 1.5 * w, avg_95, w, label="mAP50-95", color="#8B5CF6")

for bars in (c1, c2, c3, c4):
    for bar in bars:
        val = bar.get_height()
        ax.text(bar.get_x() + bar.get_width() / 2, val + 0.015, f"{val:.2f}", ha="center", va="bottom", fontsize=8)

ax.set_xticks(x)
ax.set_xticklabels(cat_names, fontsize=9.5)
ax.set_ylim(0, 1.15)
ax.set_ylabel("Rata-rata Skor Evaluasi", fontsize=10, fontweight="bold")
ax.set_title("Ringkasan Evaluasi Model YOLOv11 per Kategori Fitur ImarahAI", fontsize=13, fontweight="bold", pad=16)
ax.grid(axis="y", linestyle="--", alpha=0.35)
ax.spines["top"].set_visible(False)
ax.spines["right"].set_visible(False)
ax.legend(loc="upper center", bbox_to_anchor=(0.5, 1.05), ncol=4, frameon=False)
plt.tight_layout()
plt.savefig("evaluasi_per_kategori.png", dpi=300, bbox_inches="tight")
plt.close()

print("\nBerhasil disimpan: evaluasi_per_model.png dan evaluasi_per_kategori.png")
