
import argparse
import csv
from pathlib import Path
from collections import Counter

from PIL import Image
import yaml

IMAGE_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp", ".bmp"}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--root", required=True)
    parser.add_argument("--data", required=True)
    parser.add_argument("--output", required=True)
    args = parser.parse_args()

    root = Path(args.root)
    output = Path(args.output)
    output.mkdir(parents=True, exist_ok=True)

    with open(args.data, "r", encoding="utf-8") as f:
        config = yaml.safe_load(f)

    names = config["names"]
    if isinstance(names, list):
        names = dict(enumerate(names))
    else:
        names = {int(k): v for k, v in names.items()}

    detections = []
    summaries = []
    class_counter = Counter()

    total_images = 0

    for split in ("train", "valid"):
        image_root = root / split / "images"
        label_root = root / split / "labels"

        if not image_root.exists() or not label_root.exists():
            print(f"[SKIP] Struktur {split} tidak lengkap")
            continue

        images = sorted(
            p for p in image_root.rglob("*")
            if p.suffix.lower() in IMAGE_EXTENSIONS
        )

        print(f"\nMemeriksa {split}: {len(images)} gambar")
        total_images += len(images)

        for image_path in images:
            relative = image_path.relative_to(image_root)
            label_path = (label_root / relative).with_suffix(".txt")

            with Image.open(image_path) as img:
                width, height = img.size

            counts = Counter()
            classes_found = set()

            if label_path.exists():
                for line_no, line in enumerate(
                    label_path.read_text(encoding="utf-8").splitlines(), 1
                ):
                    parts = line.split()

                    if len(parts) != 5:
                        continue

                    try:
                        class_id = int(float(parts[0]))
                        xc, yc, bw, bh = map(float, parts[1:])
                    except ValueError:
                        continue

                    class_name = names.get(class_id, f"class_{class_id}")
                    counts[class_name] += 1
                    class_counter[class_name] += 1
                    classes_found.add(class_name.lower())

                    issues = []
                    if not all(0 <= v <= 1 for v in (xc, yc, bw, bh)):
                        issues.append("COORDINATE_OUT_OF_RANGE")
                    if bw <= 0 or bh <= 0:
                        issues.append("INVALID_BOX_SIZE")

                    detections.append({
                        "split": split,
                        "image": str(relative),
                        "label_file": str(label_path),
                        "line": line_no,
                        "class_id": class_id,
                        "class_name": class_name,
                        "image_width": width,
                        "image_height": height,
                        "x1_px": round((xc - bw / 2) * width, 2),
                        "y1_px": round((yc - bh / 2) * height, 2),
                        "x2_px": round((xc + bw / 2) * width, 2),
                        "y2_px": round((yc + bh / 2) * height, 2),
                        "issues": ";".join(issues)
                    })

            summaries.append({
                "split": split,
                "image": str(relative),
                "label_exists": label_path.exists(),
                "total_annotations": sum(counts.values()),
                "obstacle_count": counts.get("Obstacle", 0),
                "debris_count": counts.get("Debris", 0),
                "crack_count": counts.get("Crack", 0),
                "has_obstacle_and_debris": (
                    "obstacle" in classes_found
                    and "debris" in classes_found
                )
            })

    def save_csv(filename, rows):
        path = output / filename
        if rows:
            with open(path, "w", newline="", encoding="utf-8-sig") as f:
                writer = csv.DictWriter(f, fieldnames=rows[0].keys())
                writer.writeheader()
                writer.writerows(rows)
        print(f"Disimpan: {path.resolve()}")

    save_csv("audit_detections.csv", detections)
    save_csv("audit_summary.csv", summaries)

    print("\n========== AUDIT SELESAI ==========")
    print(f"Total gambar: {total_images}")
    print(f"Total anotasi: {len(detections)}")

    for name, count in sorted(class_counter.items()):
        print(f"{name}: {count}")

    print("Gambar dengan Obstacle + Debris:",
          sum(r["has_obstacle_and_debris"] for r in summaries))

    print("Dataset asli tidak diubah.")


if __name__ == "__main__":
    main()

import argparse
import csv
from pathlib import Path
from collections import Counter

from PIL import Image
import yaml

IMAGE_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp", ".bmp"}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--root", required=True)
    parser.add_argument("--data", required=True)
    parser.add_argument("--output", required=True)
    args = parser.parse_args()

    root = Path(args.root)
    output = Path(args.output)
    output.mkdir(parents=True, exist_ok=True)

    with open(args.data, "r", encoding="utf-8") as f:
        config = yaml.safe_load(f)

    names = config["names"]
    if isinstance(names, list):
        names = dict(enumerate(names))
    else:
        names = {int(k): v for k, v in names.items()}

    detections = []
    summaries = []
    class_counter = Counter()

    total_images = 0

    for split in ("train", "valid"):
        image_root = root / split / "images"
        label_root = root / split / "labels"

        if not image_root.exists() or not label_root.exists():
            print(f"[SKIP] Struktur {split} tidak lengkap")
            continue

        images = sorted(
            p for p in image_root.rglob("*")
            if p.suffix.lower() in IMAGE_EXTENSIONS
        )

        print(f"\nMemeriksa {split}: {len(images)} gambar")
        total_images += len(images)

        for image_path in images:
            relative = image_path.relative_to(image_root)
            label_path = (label_root / relative).with_suffix(".txt")

            with Image.open(image_path) as img:
                width, height = img.size

            counts = Counter()
            classes_found = set()

            if label_path.exists():
                for line_no, line in enumerate(
                    label_path.read_text(encoding="utf-8").splitlines(), 1
                ):
                    parts = line.split()

                    if len(parts) != 5:
                        continue

                    try:
                        class_id = int(float(parts[0]))
                        xc, yc, bw, bh = map(float, parts[1:])
                    except ValueError:
                        continue

                    class_name = names.get(class_id, f"class_{class_id}")
                    counts[class_name] += 1
                    class_counter[class_name] += 1
                    classes_found.add(class_name.lower())

                    issues = []
                    if not all(0 <= v <= 1 for v in (xc, yc, bw, bh)):
                        issues.append("COORDINATE_OUT_OF_RANGE")
                    if bw <= 0 or bh <= 0:
                        issues.append("INVALID_BOX_SIZE")

                    detections.append({
                        "split": split,
                        "image": str(relative),
                        "label_file": str(label_path),
                        "line": line_no,
                        "class_id": class_id,
                        "class_name": class_name,
                        "image_width": width,
                        "image_height": height,
                        "x1_px": round((xc - bw / 2) * width, 2),
                        "y1_px": round((yc - bh / 2) * height, 2),
                        "x2_px": round((xc + bw / 2) * width, 2),
                        "y2_px": round((yc + bh / 2) * height, 2),
                        "issues": ";".join(issues)
                    })

            summaries.append({
                "split": split,
                "image": str(relative),
                "label_exists": label_path.exists(),
                "total_annotations": sum(counts.values()),
                "obstacle_count": counts.get("Obstacle", 0),
                "debris_count": counts.get("Debris", 0),
                "crack_count": counts.get("Crack", 0),
                "has_obstacle_and_debris": (
                    "obstacle" in classes_found
                    and "debris" in classes_found
                )
            })

    def save_csv(filename, rows):
        path = output / filename
        if rows:
            with open(path, "w", newline="", encoding="utf-8-sig") as f:
                writer = csv.DictWriter(f, fieldnames=rows[0].keys())
                writer.writeheader()
                writer.writerows(rows)
        print(f"Disimpan: {path.resolve()}")

    save_csv("audit_detections.csv", detections)
    save_csv("audit_summary.csv", summaries)

    print("\n========== AUDIT SELESAI ==========")
    print(f"Total gambar: {total_images}")
    print(f"Total anotasi: {len(detections)}")

    for name, count in sorted(class_counter.items()):
        print(f"{name}: {count}")

    print("Gambar dengan Obstacle + Debris:",
          sum(r["has_obstacle_and_debris"] for r in summaries))

    print("Dataset asli tidak diubah.")


if __name__ == "__main__":
    main()
