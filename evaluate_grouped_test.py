
from pathlib import Path
from ultralytics import YOLO

PROJECT = Path(
    r"D:\1.Pribadi\6.Kuliah\1.Matkul\3. Semester 3\4. AI\1. AOL(JGN DISENTUH)\ImarahAI"
)

AI_WORKER = PROJECT / "ai-worker"
RUNS_DIR = AI_WORKER / "runs" / "detect" / "drainage"

MODEL_PATH = (
    RUNS_DIR
    / "v2-grouped-gpu-30ep"
    / "weights"
    / "best.pt"
)

DATA_YAML = (
    AI_WORKER
    / "datasets"
    / "sewer_grouped_v1"
    / "data.yaml"
)

if not MODEL_PATH.is_file():
    raise FileNotFoundError(MODEL_PATH)

if not DATA_YAML.is_file():
    raise FileNotFoundError(DATA_YAML)

model = YOLO(str(MODEL_PATH))

print("Model:", MODEL_PATH)
print("Split evaluasi: test")
print("Jumlah gambar test yang direncanakan: 120")

metrics = model.val(
    data=str(DATA_YAML),
    split="test",
    imgsz=320,
    batch=2,
    device=0,
    workers=0,
    amp=False,
    plots=True,
    project=str(RUNS_DIR),
    name="v2-grouped-gpu-test",
    exist_ok=False,
)

print("\n=== HASIL EVALUASI TEST ===")
print("Precision:", round(metrics.box.mp, 4))
print("Recall:", round(metrics.box.mr, 4))
print("mAP50:", round(metrics.box.map50, 4))
print("mAP50-95:", round(metrics.box.map, 4))

print("\nDirektori hasil:")
print(RUNS_DIR / "v2-grouped-gpu-test")
