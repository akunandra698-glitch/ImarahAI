
from pathlib import Path
import csv
import shutil
import yaml

PROJECT = Path(
    r"D:\1.Pribadi\6.Kuliah\1.Matkul\3. Semester 3\4. AI\1. AOL(JGN DISENTUH)\ImarahAI"
)

MANIFEST = PROJECT / "split_manifest.csv"
SOURCE_ROOT = Path(r"D:\Dataset-Drainase\Sewer Defects.v1i.yolov8")
OUTPUT = PROJECT / "ai-worker" / "datasets" / "sewer_grouped_v1"

# Jangan menimpa dataset eksperimen yang sudah ada.
if not MANIFEST.is_file():
    raise FileNotFoundError(f"Manifest tidak ditemukan: {MANIFEST}")

if not (SOURCE_ROOT / "data.yaml").is_file():
    raise FileNotFoundError("data.yaml sumber tidak ditemukan.")

if OUTPUT.exists():
    raise FileExistsError(
        f"Folder tujuan sudah ada: {OUTPUT}\n"
        "Tidak ada file yang diubah. Periksa folder tersebut terlebih dahulu."
    )

with (SOURCE_ROOT / "data.yaml").open(encoding="utf-8") as f:
    config = yaml.safe_load(f)

names = config["names"]
if isinstance(names, dict):
    names = [names[k] for k in sorted(names, key=lambda x: int(x))]
else:
    names = list(names)

with MANIFEST.open(encoding="utf-8-sig", newline="") as f:
    rows = list(csv.DictReader(f))

if len(rows) != 978:
    raise ValueError(f"Manifest berisi {len(rows)} baris, bukan 978.")

# Pastikan satu sequence hanya berada di satu split.
sequence_splits = {}
for row in rows:
    seq, split = row["sequence"], row["split"]

    if split not in {"train", "valid", "test"}:
        raise ValueError(f"Split tidak valid: {split}")

    if seq in sequence_splits and sequence_splits[seq] != split:
        raise ValueError(f"Sequence bocor lintas split: {seq}")

    sequence_splits[seq] = split

# Validasi seluruh sumber terlebih dahulu, sebelum menyalin apa pun.
for row in rows:
    image = Path(row["image_path"])
    label = Path(row["label_path"])

    if not image.is_file():
        raise FileNotFoundError(f"Gambar tidak ditemukan: {image}")
    if not label.is_file():
        raise FileNotFoundError(f"Label tidak ditemukan: {label}")

# Buat dataset terpisah.
try:
    for split in ("train", "valid", "test"):
        (OUTPUT / split / "images").mkdir(parents=True)
        (OUTPUT / split / "labels").mkdir(parents=True)

    seen_names = set()
    class_ids = set(range(len(names)))

    for row in rows:
        image = Path(row["image_path"])
        label = Path(row["label_path"])
        split = row["split"]
        sequence = row["sequence"]

        # Awalan sequence mencegah nama file bertabrakan.
        new_stem = f"{sequence}__{image.stem}"
        key = (split, new_stem.lower())

        if key in seen_names:
            raise ValueError(f"Nama file duplikat: {new_stem}")
        seen_names.add(key)

        target_image = OUTPUT / split / "images" / (
            new_stem + image.suffix.lower()
        )
        target_label = OUTPUT / split / "labels" / (
            new_stem + ".txt"
        )

        # Validasi format label YOLO dan ID kelas.
        for line_no, line in enumerate(
            label.read_text(encoding="utf-8").splitlines(), 1
        ):
            parts = line.split()
            if not parts:
                continue

            if len(parts) != 5:
                raise ValueError(f"Format label salah: {label}:{line_no}")

            cls = int(parts[0])
            values = list(map(float, parts[1:]))

            if cls not in class_ids:
                raise ValueError(f"ID kelas tidak valid: {label}:{line_no}")

            if not all(0 <= v <= 1 for v in values):
                raise ValueError(f"Koordinat di luar rentang: {label}:{line_no}")

        shutil.copy2(image, target_image)
        shutil.copy2(label, target_label)

    # Tulis konfigurasi YOLO untuk dataset baru.
    data_config = {
        "path": str(OUTPUT),
        "train": "train/images",
        "val": "valid/images",
        "test": "test/images",
        "names": names,
    }

    with (OUTPUT / "data.yaml").open("w", encoding="utf-8") as f:
        yaml.safe_dump(
            data_config, f, sort_keys=False, allow_unicode=True
        )

    # Verifikasi jumlah pasangan gambar dan label.
    print("\n=== VERIFIKASI DATASET BARU ===")
    total = 0

    for split in ("train", "valid", "test"):
        image_dir = OUTPUT / split / "images"
        label_dir = OUTPUT / split / "labels"

        images = [
            p for p in image_dir.iterdir()
            if p.suffix.lower() in {".jpg", ".jpeg", ".png", ".bmp", ".webp"}
        ]
        missing = [
            p.name for p in images
            if not (label_dir / (p.stem + ".txt")).is_file()
        ]

        label_count = len(list(label_dir.glob("*.txt")))
        total += len(images)

        print(
            f"{split}: {len(images)} gambar, "
            f"{label_count} label, pasangan hilang: {len(missing)}"
        )

        if missing or len(images) != label_count:
            raise RuntimeError(f"Verifikasi pasangan gagal pada {split}.")

    if total != len(rows):
        raise RuntimeError(f"Jumlah hasil {total}, seharusnya {len(rows)}.")

    print("\nDataset berhasil dibuat:", OUTPUT)
    print("Total gambar:", total)
    print("Sequence:", len(sequence_splits))
    print("Sequence lintas split: 0")
    print("Dataset sumber diubah: tidak")
    print("Training dijalankan: tidak")

except Exception:
    print(
        "\nPembuatan dataset gagal. Folder tujuan mungkin berisi "
        "hasil parsial; jangan gunakan untuk training sebelum diperiksa:"
    )
    print(OUTPUT)
    raise
