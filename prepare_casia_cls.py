import os, random, shutil
from pathlib import Path

random.seed(42)
src_root = Path(r"D:\1.Pribadi\6.Kuliah\1.Matkul\3. Semester 3\4. AI\1. AOL(JGN DISENTUH)\2. AI Project\ImarahAI\AI\datasets\Authenticity\CASIA2")
dst_root = Path(r"D:\1.Pribadi\6.Kuliah\1.Matkul\3. Semester 3\4. AI\1. AOL(JGN DISENTUH)\2. AI Project\ImarahAI\AI\datasets\Authenticity\CASIA2_cls")

valid_exts = {".jpg", ".jpeg", ".bmp", ".tif", ".tiff", ".png"}
class_map = {"Au": "original", "Tp": "tampered"}

for src_name, cls_name in class_map.items():
    src_dir = src_root / src_name
    imgs = [p for p in src_dir.iterdir() if p.is_file() and p.suffix.lower() in valid_exts]
    random.shuffle(imgs)

    n = len(imgs)
    n_train = int(n * 0.80)
    n_val = int(n * 0.10)

    splits = {
        "train": imgs[:n_train],
        "val": imgs[n_train:n_train + n_val],
        "test": imgs[n_train + n_val:],
    }

    for sp, items in splits.items():
        out_dir = dst_root / sp / cls_name
        out_dir.mkdir(parents=True, exist_ok=True)
        for p in items:
            shutil.copy2(p, out_dir / p.name)
    print(f"{cls_name} ({src_name}): total={n}, train={len(splits['train'])}, val={len(splits['val'])}, test={len(splits['test'])}")
