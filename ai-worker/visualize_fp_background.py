import csv
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent
DATA = ROOT / "datasets" / "sewer_grouped_v1" / "valid"
AUDIT = ROOT / "runs" / "detect" / "drainage" / "obstacle-error-audit"
OUTPUT = AUDIT / "manual-review-background"

CLASS_NAMES = [
    "Buckling", "Crack", "Debris", "Hole",
    "Joint offset", "Obstacle", "Utility intrusion"
]

OUTPUT.mkdir(parents=True, exist_ok=True)

csv_path = AUDIT / "false_positives.csv"

with csv_path.open("r", encoding="utf-8-sig", newline="") as f:
    rows = list(csv.DictReader(f))

rows = [
    r for r in rows
    if r["error_category"].startswith("Background")
]

grouped = {}
for row in rows:
    grouped.setdefault(row["image_name"], []).append(row)

font = ImageFont.load_default()

for image_name, predictions in grouped.items():
    image_path = DATA / "images" / image_name
    label_path = DATA / "labels" / (Path(image_name).stem + ".txt")

    if not image_path.exists():
        print(f"IMAGE TIDAK DITEMUKAN: {image_name}")
        continue

    image = Image.open(image_path).convert("RGB")
    draw = ImageDraw.Draw(image)
    width, height = image.size

    # Ground truth: hijau
    if label_path.exists():
        for line in label_path.read_text().splitlines():
            parts = line.split()
            if len(parts) != 5:
                continue

            cls, xc, yc, bw, bh = parts
            cls = int(cls)
            xc, yc, bw, bh = map(float, (xc, yc, bw, bh))

            x1 = int((xc - bw / 2) * width)
            y1 = int((yc - bh / 2) * height)
            x2 = int((xc + bw / 2) * width)
            y2 = int((yc + bh / 2) * height)

            name = CLASS_NAMES[cls] if cls < len(CLASS_NAMES) else str(cls)
            draw.rectangle((x1, y1, x2, y2), outline="lime", width=3)
            draw.text((x1, max(0, y1 - 12)), f"GT: {name}", fill="lime", font=font)

    # Prediksi Obstacle: merah
    for pred in predictions:
        x1 = int(float(pred["pred_x1"]) * width)
        y1 = int(float(pred["pred_y1"]) * height)
        x2 = int(float(pred["pred_x2"]) * width)
        y2 = int(float(pred["pred_y2"]) * height)
        conf = float(pred["pred_conf"])

        draw.rectangle((x1, y1, x2, y2), outline="red", width=3)
        draw.text(
            (x1, min(height - 12, y2 + 2)),
            f"Obstacle {conf:.1%}",
            fill="red",
            font=font
        )

    output_path = OUTPUT / f"REVIEW_{image_name}"
    image.save(output_path, quality=95)
    print(f"TERSIMPAN: {output_path}")

print(f"\nSelesai. Total gambar: {len(grouped)}")
print(f"Folder hasil: {OUTPUT}")
