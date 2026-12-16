import os
import sys
from ultralytics import YOLO

def main():
    print("--- ImarahAI: v2 CPU Training Experiment ---")
    
    # Verify initial weights exist locally
    base_model = 'yolo11n.pt'
    if not os.path.exists(base_model):
        print(f"❌ ERROR: Initial weights '{base_model}' not found locally.")
        print("Stopping script to prevent automatic download.")
        sys.exit(1)
        
    print(f"✅ Found local initial weights: {base_model}")
    
    data_yaml = 'datasets/infrastructure/imarah_data.yaml'
    if not os.path.exists(data_yaml):
        print(f"❌ ERROR: Config not found at {data_yaml}")
        sys.exit(1)

    # Configuration for CPU training
    epochs = 10
    imgsz = 320
    batch = 2
    workers = 0
    cache = False
    patience = 3
    
    print(f"✅ Configuration: Device=cpu, Epochs={epochs}, ImageSize={imgsz}, Batch={batch}, Workers={workers}, Cache={cache}")
    
    model = YOLO(base_model)
    
    # Run training
    results = model.train(
        data=data_yaml,
        epochs=epochs,
        patience=patience,
        imgsz=imgsz,
        batch=batch,
        device='cpu',
        cache=cache,
        workers=workers,
        project='runs/infrastructure',
        name='v2-cpu-experiment',
        exist_ok=False # Protect existing experiments
    )
    
    print("✅ Training completed safely!")

if __name__ == "__main__":
    main()
