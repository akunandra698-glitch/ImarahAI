import os
import glob
from ultralytics import YOLO

def check_splits(data_yaml):
    import yaml
    with open(data_yaml, 'r') as f:
        data = yaml.safe_load(f)
    
    base_path = data.get('path', '')
    train_dir = os.path.join(base_path, data.get('train', ''))
    val_dir = os.path.join(base_path, data.get('val', ''))
    
    train_imgs = set([os.path.basename(f) for f in glob.glob(os.path.join(train_dir, '*.*'))])
    val_imgs = set([os.path.basename(f) for f in glob.glob(os.path.join(val_dir, '*.*'))])
    
    if len(train_imgs) == 0 or len(val_imgs) == 0:
        raise ValueError("Train or validation split is empty.")
        
    overlap = train_imgs.intersection(val_imgs)
    if len(overlap) > 0:
        raise ValueError(f"Data leakage detected! {len(overlap)} images found in both train and val.")
        
    print(f"✅ Split check passed. Train: {len(train_imgs)}, Val: {len(val_imgs)}. No overlaps.")

def main():
    print("--- ImarahAI: FULL GPU Training ---")
    
    data_yaml = 'AI/datasets/infrastructure/imarah_data.yaml' 
    base_model = 'ai-worker/yolo11n.pt'
    
    if not os.path.exists(data_yaml):
        print(f"❌ ERROR: Config not found at {data_yaml}")
        return
    if not os.path.exists(base_model):
        print(f"❌ ERROR: Base model {base_model} not found.")
        return
        
    try:
        check_splits(data_yaml)
    except Exception as e:
        print(f"❌ PREFLIGHT ERROR: {e}")
        return

    print(f"✅ Loading base model: {base_model}")
    model = YOLO(base_model)
    
    # --- FULL TRAINING CONFIGURATION ---
    epochs = 100       # Dinaikkan dari 5 ke 100 untuk hasil maksimal
    imgsz = 640        # Resolusi standar YOLO agar objek kecil (Crack) terlihat
    batch = 8          # Menggunakan batch 8 (Jika nanti muncul error Out of Memory / CUDA OOM, turunkan ke 4)
    
    print(f"✅ Configuration: Epochs={epochs}, ImageSize={imgsz}, Batch={batch}, Device=GPU (0)")
    print("🚀 Starting FULL training job... (Bisa memakan waktu cukup lama)")
    
    results = model.train(
        data=data_yaml,
        epochs=epochs,
        imgsz=imgsz,
        batch=batch,
        device=0,           
        cache=False,
        project='runs/infrastructure',
        name='v1-gpu-full', # Nama folder output baru
        exist_ok=False      
    )
    print("✅ FULL Training completed successfully!")

if __name__ == "__main__":
    main()