import csv
from pathlib import Path
from collections import Counter

ROOT = Path(__file__).resolve().parent.parent

AUDIT_DIR = (
    ROOT / "ai-worker" / "runs" / "detect" /
    "drainage" / "obstacle-error-audit"
)

INPUT_FILE = AUDIT_DIR / "false_positives.csv"
OUTPUT_FILE = AUDIT_DIR / "false_positive_review.csv"

if not INPUT_FILE.exists():
    raise FileNotFoundError(f"File tidak ditemukan: {INPUT_FILE}")

if OUTPUT_FILE.exists():
    raise FileExistsError(
        f"{OUTPUT_FILE.name} sudah ada. "
        "Hentikan proses agar hasil review sebelumnya tidak tertimpa."
    )

with INPUT_FILE.open("r", encoding="utf-8-sig", newline="") as f:
    reader = csv.DictReader(f)
    original_fields = reader.fieldnames
    rows = list(reader)

if not rows:
    raise ValueError("CSV False Positive kosong.")

new_fields = [
    "case_id",
    "review_status",
    "manual_decision",
    "verified_object",
    "confirmed_class",
    "reviewer_notes",
]

for field in new_fields:
    if field in original_fields:
        raise ValueError(f"Kolom {field} sudah tersedia di CSV sumber.")

fields = original_fields + new_fields

for index, row in enumerate(rows, start=1):
    row["case_id"] = f"FP-{index:03d}"
    row["review_status"] = "PENDING"
    row["manual_decision"] = ""
    row["verified_object"] = ""
    row["confirmed_class"] = ""
    row["reviewer_notes"] = ""

with OUTPUT_FILE.open("w", encoding="utf-8-sig", newline="") as f:
    writer = csv.DictWriter(f, fieldnames=fields)
    writer.writeheader()
    writer.writerows(rows)

print("=" * 45)
print("FALSE POSITIVE REVIEW BERHASIL DIBUAT")
print("=" * 45)
print(f"Total kasus       : {len(rows)}")
print(f"File              : {OUTPUT_FILE}")
print("\nJumlah berdasarkan kategori:")

for category, count in Counter(
    row.get("error_category", "Unknown") for row in rows
).items():
    print(f"- {category}: {count}")

print("\nStatus seluruh kasus: PENDING")
print("Dataset dan model tidak diubah.")
