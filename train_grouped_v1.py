
from pathlib import Path
import yaml
import torch
from ultralytics import YOLO

PROJECT = Path(
    r"D:\1.Pribadi\6.Kuliah\1.Matkul\3. Semester 3\4. AI\1. AOL(JGN DISENTUH)\ImarahAI"
)
AI_WORKER = PROJECT / "ai-worker"
DATASET = AI_WORKER / "datasets" / "sewer_grouped_v1"
DATA_YAML = DATASET / "data.yaml"
BASE_MODEL = AI_WORKER / "yolo11n.pt"

# Direktori baru agar eksperimen lama tidak tertimpa.
RUNS_DIR = AI_WORKER / "runs" / "detect" / "drainage"
RUN_NAME = "v2-grouped-gpu-30ep"
OUTPUT = RUNS_DIR / RUN_NAME

if OUTPUT.exists():
    raise FileExistsError(
        f"Direktori eksperimen sudah ada: {OUTPUT}\n"
        "Ganti RUN_NAME dengan nama baru agar hasil lama tidak tertimpa."
    )

if not DATA_YAML.is_file():
    raise FileNotFoundError(DATA_YAML)

if not BASE_MODEL.is_file():
    raise FileNotFoundError(BASE_MODEL)

if not torch.cuda.is_available():
    raise RuntimeError(
        "CUDA tidak tersedia. Training dibatalkan agar tidak berjalan di CPU."
    )

print("GPU:", torch.cuda.get_device_name(0))
print("PyTorch:", torch.__version__)
print("Dataset:", DATA_YAML)
print("Model awal:", BASE_MODEL)
print("Output:", OUTPUT)

config = yaml.safe_load(DATA_YAML.read_text(encoding="utf-8"))
if config.get("nc") not in (None, 7):
    raise ValueError("Jumlah kelas dalam konfigurasi tidak sesuai.")

model = YOLO(str(BASE_MODEL))

results = model.train(
    data=str(DATA_YAML),
    epochs=30,
    imgsz=320,
    batch=2,
    device=0,
    workers=0,
    amp=False,
    pretrained=True,
    patience=10,
    seed=42,
    deterministic=True,
    close_mosaic=10,
    cache=False,
    project=str(RUNS_DIR),
    name=RUN_NAME,
    exist_ok=False,
    plots=True,
    save=True,
    verbose=True,
)

print("\n=== TRAINING SELESAI ===")
print("Direktori hasil:", OUTPUT)
print("Best checkpoint:", OUTPUT / "weights" / "best.pt")
print("Last checkpoint:", OUTPUT / "weights" / "last.pt")
