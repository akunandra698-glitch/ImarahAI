
import csv
import re
import cv2
import numpy as np
from pathlib import Path

# Lokasi proyek
ROOT = Path(__file__).resolve().parent
AUDIT = ROOT / "runs/detect/drainage/obstacle-error-audit"
CSV_FILE = AUDIT / "false_negatives.csv"
DATASET = ROOT / "datasets/sewer_grouped_v1"

OUTPUT = AUDIT / "obstacle-contact-sheet.jpg"

CLASS_NAMES = {
    0: "Buckling",
    1: "Crack",
    2: "Debris",
    3: "Hole",
    4: "Joint offset",
    5: "Obstacle",
    6: "Utility intrusion",
}

# 1. Ambil nama gambar dari CSV
if not CSV_FILE.exists():
    raise FileNotFoundError(f"CSV tidak ditemukan: {CSV_FILE}")

image_names = set()
extensions = r"\b[\w.-]+\.(?:jpg|jpeg|png|webp)\b"

with CSV_FILE.open("r", encoding="utf-8-sig", newline="") as f:
    reader = csv.reader(f)
    for row in reader:
        for cell in row:
            matches = re.findall(extensions, cell, flags=re.IGNORECASE)
            image_names.update(matches)

# 2. Cari gambar di dataset dan folder visualisasi
search_dirs = [
    DATASET / "valid/images",
    AUDIT / "visualizations",
]

image_index = {}
for folder in search_dirs:
    if folder.exists():
        for p in folder.rglob("*"):
            if p.is_file() and p.suffix.lower() in {
                ".jpg", ".jpeg", ".png", ".webp"
            }:
                image_index[p.name] = p

images = []
for name in sorted(image_names):
    path = image_index.get(name)
    if path:
        images.append(path)

if not images:
    raise RuntimeError(
        "Tidak ditemukan gambar dari nama file di false_negatives.csv. "
        "Periksa isi CSV dan lokasi dataset."
    )

# 3. Buat tile gambar beserta bounding box
TILE_W, TILE_H = 640, 480
IMAGE_W, IMAGE_H = 620, 410
COLS = 4
ROWS = (len(images) + COLS - 1) // COLS

sheet = np.full(
    (ROWS * TILE_H, COLS * TILE_W, 3),
    245,
    dtype=np.uint8
)

for i, image_path in enumerate(images):
    img = cv2.imread(str(image_path))
    if img is None:
        continue

    h, w = img.shape[:2]
    scale = min(IMAGE_W / w, IMAGE_H / h)
    nw, nh = int(w * scale), int(h * scale)
    resized = cv2.resize(img, (nw, nh))

    # Cari label YOLO yang bersesuaian
    label_path = None
    if "images" in image_path.parts:
        parts = list(image_path.parts)
        idx = len(parts) - 1 - parts[::-1].index("images")
        parts[idx] = "labels"
        label_path = Path(*parts).with_suffix(".txt")

    if label_path and label_path.exists():
        with label_path.open("r", encoding="utf-8") as f:
            for line in f:
                values = line.strip().split()
                if len(values) != 5:
                    continue

                cls, xc, yc, bw, bh = map(float, values)
                x1 = int((xc - bw / 2) * nw)
                y1 = int((yc - bh / 2) * nh)
                x2 = int((xc + bw / 2) * nw)
                y2 = int((yc + bh / 2) * nh)

                cv2.rectangle(
                    resized, (x1, y1), (x2, y2), (0, 255, 0), 2
                )

                class_name = CLASS_NAMES.get(int(cls), str(int(cls)))
                cv2.putText(
                    resized, class_name,
                    (max(0, x1), max(18, y1 - 5)),
                    cv2.FONT_HERSHEY_SIMPLEX,
                    0.55, (0, 255, 0), 2
                )

    row, col = divmod(i, COLS)
    x = col * TILE_W
    y = row * TILE_H

    sheet[y:y + nh, x:x + nw] = resized

    filename = image_path.name
    cv2.putText(
        sheet,
        filename[:75],
        (x + 8, y + IMAGE_H + 25),
        cv2.FONT_HERSHEY_SIMPLEX,
        0.42, (20, 20, 20), 1
    )

# 4. Simpan hasil
OUTPUT.parent.mkdir(parents=True, exist_ok=True)
cv2.imwrite(
    str(OUTPUT),
    sheet,
    [cv2.IMWRITE_JPEG_QUALITY, 85]
)

print(f"Jumlah gambar ditemukan: {len(images)}")
print(f"Hasil disimpan di: {OUTPUT}")
