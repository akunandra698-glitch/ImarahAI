
from pathlib import Path
from collections import defaultdict, Counter
import random
import re

ROOT = Path(r"D:\Dataset-Drainase\Sewer Defects.v1i.yolov8")
RATIOS = {"train": 0.70, "valid": 0.20, "test": 0.10}
SEED = 42
RESTARTS = 1500
EXTS = {".jpg", ".jpeg", ".png", ".bmp", ".webp"}
SPLITS = list(RATIOS)

# Simpan setiap gambar beserta split asalnya agar labelnya tepat.
groups = defaultdict(list)

for split in SPLITS:
    folder = ROOT / split / "images"
    if not folder.exists():
        raise FileNotFoundError(f"Folder tidak ditemukan: {folder}")

    for image in folder.iterdir():
        if image.suffix.lower() not in EXTS:
            continue

        match = re.match(r"^(.*?)(?:_f\d+)(?:_|$)", image.stem, re.I)
        sequence = match.group(1) if match else image.stem
        groups[sequence].append((image, split))

# Hitung ukuran dan objek per kelas untuk setiap sequence.
sizes = {}
class_counts = {}
all_classes = Counter()

for sequence, entries in groups.items():
    counts = Counter()

    for image, original_split in entries:
        label = ROOT / original_split / "labels" / (image.stem + ".txt")

        if not label.exists():
            continue

        for line in label.read_text(encoding="utf-8").splitlines():
            parts = line.split()
            if len(parts) == 5:
                counts[int(parts[0])] += 1

    sizes[sequence] = len(entries)
    class_counts[sequence] = counts
    all_classes.update(counts)

total_images = sum(sizes.values())
target_images = {
    s: total_images * RATIOS[s] for s in SPLITS
}
target_classes = {
    s: {
        c: all_classes[c] * RATIOS[s]
        for c in all_classes
    }
    for s in SPLITS
}

# Nilai rendah = ukuran split dan distribusi kelas lebih mendekati target.
def objective(assignments):
    image_totals = Counter()
    class_totals = {s: Counter() for s in SPLITS}
    sequence_totals = Counter()

    for seq, split in assignments.items():
        image_totals[split] += sizes[seq]
        sequence_totals[split] += 1
        class_totals[split].update(class_counts[seq])

    score = 0.0

    for s in SPLITS:
        target = target_images[s]
        score += 2.0 * (
            (image_totals[s] - target) / max(target, 1)
        ) ** 2

        # Kelas langka tetap diperhitungkan, tetapi bobotnya dibatasi.
        for c in all_classes:
            target_c = target_classes[s][c]
            scale = max(target_c, 5)
            score += 0.5 * (
                (class_totals[s][c] - target_c) / scale
            ) ** 2

        if sequence_totals[s] == 0:
            score += 1000

    return score

rng = random.Random(SEED)
sequence_ids = list(groups)
best_assignments = None
best_score = float("inf")

# Multi-start greedy: ulangi dengan urutan sequence yang berbeda.
for attempt in range(RESTARTS):
    order = sequence_ids.copy()
    rng.shuffle(order)
    order.sort(
        key=lambda seq: sizes[seq] + rng.random() * 8,
        reverse=True
    )

    assignments = {}
    image_totals = Counter()
    class_totals = {s: Counter() for s in SPLITS}
    sequence_totals = Counter()

    for seq in order:
        candidates = []

        for split in SPLITS:
            # Paksa tiga split terisi pada awal pembagian.
            if len(assignments) < len(SPLITS) and sequence_totals[split] > 0:
                continue

            image_totals[split] += sizes[seq]
            class_totals[split].update(class_counts[seq])
            sequence_totals[split] += 1
            assignments[seq] = split

            score = 0.0
            for s in SPLITS:
                score += 2.0 * (
                    (image_totals[s] - target_images[s])
                    / max(target_images[s], 1)
                ) ** 2

                for c in all_classes:
                    target_c = target_classes[s][c]
                    scale = max(target_c, 5)
                    score += 0.5 * (
                        (class_totals[s][c] - target_c) / scale
                    ) ** 2

            candidates.append((score, split))

            del assignments[seq]
            image_totals[split] -= sizes[seq]
            class_totals[split].subtract(class_counts[seq])
            sequence_totals[split] -= 1

        _, chosen = min(candidates)
        assignments[seq] = chosen
        image_totals[chosen] += sizes[seq]
        class_totals[chosen].update(class_counts[seq])
        sequence_totals[chosen] += 1

    score = objective(assignments)
    if score < best_score:
        best_score = score
        best_assignments = assignments.copy()

print("=== RENCANA GROUP SPLIT YANG DIPERBAIKI ===")
print(f"Jumlah percobaan: {RESTARTS}")
print(f"Total sequence: {len(groups)}")
print(f"Total gambar: {total_images}")
print(f"Skor objektif (lebih rendah lebih baik): {best_score:.4f}")

for split in SPLITS:
    seqs = [
        seq for seq, assigned_split in best_assignments.items()
        if assigned_split == split
    ]
    n_images = sum(sizes[seq] for seq in seqs)
    counts = Counter()

    for seq in seqs:
        counts.update(class_counts[seq])

    print(
        f"\n{split}: {len(seqs)} sequence, {n_images} gambar "
        f"({n_images / max(total_images, 1):.1%}); "
        f"target {RATIOS[split]:.0%}"
    )
    print("Objek per kelas:", dict(sorted(counts.items())))

# Validasi tidak ada sequence yang masuk ke beberapa split.
print("\nSequence unik:", len(best_assignments))
print("Semua sequence ditetapkan sekali:", len(best_assignments) == len(groups))
print(
    "Split terisi semua:",
    all(any(v == s for v in best_assignments.values()) for s in SPLITS)
)
print("\nCatatan: ini baru rencana. Tidak ada file yang dipindahkan atau disalin.")


import csv

# Simpan manifest di folder utama proyek, bukan di dataset asli.
PROJECT = Path(
    r"D:\1.Pribadi\6.Kuliah\1.Matkul\3. Semester 3\4. AI\1. AOL(JGN DISENTUH)\ImarahAI"
)
manifest_path = PROJECT / "split_manifest.csv"

rows = []
missing_labels = []
seen_images = set()
sequence_split_check = defaultdict(set)

for sequence, entries in groups.items():
    assigned_split = best_assignments[sequence]

    for image, original_split in entries:
        image_path = image.resolve()
        label_path = (
            ROOT / original_split / "labels" / (image.stem + ".txt")
        ).resolve()

        if not image_path.is_file():
            raise FileNotFoundError(f"Gambar tidak ditemukan: {image_path}")

        if not label_path.is_file():
            missing_labels.append(str(label_path))

        if str(image_path).lower() in seen_images:
            raise ValueError(f"Gambar terhitung ganda: {image_path}")

        seen_images.add(str(image_path).lower())
        sequence_split_check[sequence].add(assigned_split)

        rows.append({
            "sequence": sequence,
            "split": assigned_split,
            "original_split": original_split,
            "image_path": str(image_path),
            "label_path": str(label_path),
        })

# Jangan menyimpan manifest jika pasangan gambar-label belum lengkap.
if missing_labels:
    print(f"GAGAL: {len(missing_labels)} label tidak ditemukan.")
    for path in missing_labels[:10]:
        print(path)
    raise RuntimeError("Perbaiki pasangan gambar-label sebelum melanjutkan.")

if any(len(splits) != 1 for splits in sequence_split_check.values()):
    raise RuntimeError("Ada sequence yang tersebar ke beberapa split.")

if len(rows) != 978:
    raise RuntimeError(
        f"Jumlah gambar {len(rows)}, berbeda dari perkiraan 978. "
        "Periksa dataset sebelum melanjutkan."
    )

with manifest_path.open("w", newline="", encoding="utf-8-sig") as f:
    writer = csv.DictWriter(f, fieldnames=[
        "sequence", "split", "original_split",
        "image_path", "label_path"
    ])
    writer.writeheader()
    writer.writerows(rows)

print("\n=== MANIFEST TERSIMPAN ===")
print("Lokasi:", manifest_path)
print("Jumlah gambar:", len(rows))
print("Label hilang:", len(missing_labels))
print(
    "Sequence lintas split:",
    sum(len(v) > 1 for v in sequence_split_check.values())
)
print("Dataset asli diubah: tidak")
