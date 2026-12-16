
from pathlib import Path
from ultralytics import YOLO

ROOT = Path(__file__).resolve().parent
AI = ROOT / "ai-worker"

MODEL = AI / "runs" / "detect" / "drainage" / "v2-grouped-gpu-30ep" / "weights" / "best.pt"
IMAGES = AI / "datasets" / "sewer_grouped_v1" / "valid" / "images"
OUTPUT = AI / "runs" / "detect" / "drainage"

model = YOLO(str(MODEL))

for conf in [0.25, 0.10, 0.05]:
    print(f"\n=== CONFIDENCE {conf} ===")

    model.predict(
        source=str(IMAGES),
        imgsz=320,
        device=0,
        workers=0,
        conf=conf,
        save=True,
        project=str(OUTPUT),
        name=f"obstacle-conf-{str(conf).replace('.', '')}",
        exist_ok=True,
        verbose=False,
    )

print("\nSelesai. Bandingkan gambar dari ketiga folder hasil.")
