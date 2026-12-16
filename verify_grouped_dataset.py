
from pathlib import Path
from collections import Counter
import yaml

ROOT = Path(
    r"D:\1.Pribadi\6.Kuliah\1.Matkul\3. Semester 3\4. AI\1. AOL(JGN DISENTUH)\ImarahAI\ai-worker\datasets\sewer_grouped_v1"
)

config_path = ROOT / "data.yaml"
if not config_path.is_file():
    raise FileNotFoundError(config_path)

config = yaml.safe_load(config_path.read_text(encoding="utf-8"))
names = config["names"]

if isinstance(names, dict):
    names = [names[k] for k in sorted(names, key=lambda x: int(x))]

print("=== KONFIGURASI DATASET ===")
print("Path:", config.get("path"))
print("Nama kelas:", names)
print("Jumlah kelas:", len(names))

expected_names = [
    "Buckling", "Crack", "Debris", "Hole",
    "Joint offset", "Obstacle", "Utility intrusion"
]

if names != expected_names:
    raise ValueError(
        "Urutan/nama kelas tidak sesuai dengan model sebelumnya.\n"
        f"Diharapkan: {expected_names}\nDitemukan: {names}"
    )

extensions = {".jpg", ".jpeg", ".png", ".bmp", ".webp"}
total_images = 0
all_errors = []

for split in ("train", "valid", "test"):
    image_dir = ROOT / split / "images"
    label_dir = ROOT / split / "labels"
    images = [
        p for p in image_dir.iterdir()
        if p.suffix.lower() in extensions
    ]

    counts = Counter()
    empty_labels = 0

    for image in images:
        label = label_dir / (image.stem + ".txt")

        if not label.is_file():
            all_errors.append(f"Label hilang: {label}")
            continue

        lines = label.read_text(encoding="utf-8").splitlines()
        if not lines:
            empty_labels += 1

        for line_no, line in enumerate(lines, 1):
            parts = line.split()
            try:
                if len(parts) != 5:
                    raise ValueError("harus 5 kolom")

                cls = int(parts[0])
                coords = [float(v) for v in parts[1:]]

                if not 0 <= cls < len(names):
                    raise ValueError(f"class ID {cls} tidak valid")

                if not all(0 <= v <= 1 for v in coords):
                    raise ValueError("koordinat di luar rentang 0–1")

                counts[cls] += 1

            except ValueError as error:
                all_errors.append(
                    f"{label.name}, baris {line_no}: {error}"
                )

    total_images += len(images)
    print(f"\n{split}: {len(images)} gambar")
    print("Objek per kelas:", {
        names[c]: counts[c] for c in range(len(names))
    })
    print("Label kosong:", empty_labels)

print("\nTotal gambar:", total_images)

if all_errors:
    print(f"\nGAGAL: ditemukan {len(all_errors)} masalah.")
    for error in all_errors[:20]:
        print("-", error)
    raise SystemExit("Jangan mulai training sebelum masalah diperbaiki.")

if total_images != 978:
    raise SystemExit("Jumlah gambar tidak sesuai dengan 978.")

print("\nLULUS: urutan kelas, label, dan koordinat valid.")
print("Training belum dijalankan.")
