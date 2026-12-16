
from pathlib import Path
from ultralytics import YOLO

# Lokasi proyek
ROOT = Path(__file__).resolve().parent
AI_WORKER = ROOT / "ai-worker"

# Gunakan model hasil training grouped, bukan model lama
MODEL_PATH = (
    AI_WORKER
    / "runs" / "detect" / "drainage"
    / "v2-grouped-gpu-30ep"
    / "weights" / "best.pt"
)

DATA_YAML = (
    AI_WORKER / "datasets"
    / "sewer_grouped_v1" / "data.yaml"
)

VALID_IMAGES = (
    AI_WORKER / "datasets"
    / "sewer_grouped_v1" / "valid" / "images"
)

OUTPUT_DIR = AI_WORKER / "runs" / "detect" / "drainage"

# Periksa file sebelum memulai
for path in [MODEL_PATH, DATA_YAML, VALID_IMAGES]:
    if not path.exists():
        raise FileNotFoundError(f"File atau folder tidak ditemukan: {path}")

print("Memuat model:", MODEL_PATH)
model = YOLO(str(MODEL_PATH))

# 1. Evaluasi pada validation set dan simpan grafik
print("\n=== AUDIT VALIDATION METRICS ===")

metrics = model.val(
    data=str(DATA_YAML),
    split="val",
    imgsz=320,
    batch=2,
    device=0,
    workers=0,
    amp=False,
    plots=True,
    project=str(OUTPUT_DIR),
    name="v2-validation-audit",
    exist_ok=True,
)

print("\n=== HASIL VALIDASI ===")
print(f"Precision : {metrics.box.mp:.4f}")
print(f"Recall    : {metrics.box.mr:.4f}")
print(f"mAP50     : {metrics.box.map50:.4f}")
print(f"mAP50-95  : {metrics.box.map:.4f}")

print("\n=== METRIK PER KELAS ===")
for i, name in model.names.items():
    values = metrics.box.class_result(i)
    p, r, map50, map5095 = values
    print(
        f"{i} | {name}: "
        f"P={p:.3f}, R={r:.3f}, "
        f"mAP50={map50:.3f}, mAP50-95={map5095:.3f}"
    )

# 2. Simpan contoh prediksi pada validation set
print("\n=== MENYIMPAN GAMBAR PREDIKSI ===")

model.predict(
    source=str(VALID_IMAGES),
    imgsz=320,
    batch=2,
    device=0,
    workers=0,
    amp=False,
    conf=0.25,
    iou=0.50,
    save=True,
    save_txt=True,
    project=str(OUTPUT_DIR),
    name="v2-validation-predictions",
    exist_ok=True,
)

print("\nAUDIT SELESAI.")
print("Periksa folder:")
print(OUTPUT_DIR / "v2-validation-audit")
print(OUTPUT_DIR / "v2-validation-predictions")
