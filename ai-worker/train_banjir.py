import os
import glob
from ultralytics import YOLO

def check_splits(data_yaml):
    import yaml
    with open(data_yaml, 'r', encoding='utf-8') as f:
        data = yaml.safe_load(f)
    
    base_path = data.get('path', '')
    train_dir = os.path.join(base_path, data.get('train', ''))
    val_dir = os.path.join(base_path, data.get('val', ''))
    
    train_imgs = set([os.path.basename(f) for f in glob.glob(os.path.join(train_dir, '*.*'))])
    val_imgs = set([os.path.basename(f) for f in glob.glob(os.path.join(val_dir, '*.*'))])
    
    if len(train_imgs) == 0 or len(val_imgs) == 0:
        raise ValueError("Train or validation split is empty.")
        
    print(f"✅ Split check passed. Train: {len(train_imgs)}, Val: {len(val_imgs)}.")

def main():
    print("--- ImarahAI: Training Flood Detection ---")
    
    data_yaml = 'AI/datasets/drainase/Flood Detection.v1i.yolov11/data.yaml'
    base_model = 'ai-worker/yolo11n.pt'
    
    if not os.path.exists(data_yaml):
        print(f"❌ ERROR: Config not found at {data_yaml}")
        return
        
    try:
        check_splits(data_yaml)
    except Exception as e:
        print(f"❌ PREFLIGHT ERROR: {e}")
        return

    print(f"✅ Loading base model: {base_model}")
    model = YOLO(base_model)
    
    # --- TRAINING CONFIGURATION ---
    epochs = 25
    imgsz = 640
    batch = 8
    
    print(f"✅ Configuration: Epochs={epochs}, ImageSize={imgsz}, Batch={batch}, Device=GPU (0)")
    print("🚀 Starting training job for Flood Detection...")
    
    results = model.train(
        data=data_yaml,
        epochs=epochs,
        imgsz=imgsz,
        batch=batch,
        device=0,
        cache=False,
        project='runs/drainase',
        name='v1-flood-detection',
        exist_ok=False
    )
    print("✅ Training completed successfully!")

if __name__ == "__main__":
    main()