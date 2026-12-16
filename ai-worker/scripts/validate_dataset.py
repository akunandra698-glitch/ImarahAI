import os
import glob
from collections import defaultdict

def validate():
    base_dir = r"d:\1.Pribadi\6.Kuliah\1.Matkul\3. Semester 3\4. AI\1. AOL(JGN DISENTUH)\MajraAI - Copy\ai-worker\datasets\infrastructure\A Curated RGB Dataset for Real-Time Road Damage De\A Curated RGB Dataset for Real-Time Road Damage De\Road Damage Annotated Data\Data Y12 Final"
    
    splits = ['train', 'valid'] # Based on directory list
    class_names = ['Crack', 'Pothole', 'Surface Erosion']
    
    total_images = 0
    total_labels = 0
    missing_labels = 0
    class_counts = defaultdict(int)
    invalid_labels = 0

    print("--- Dataset Validation ---")
    
    for split in splits:
        img_dir = os.path.join(base_dir, split, 'images')
        lbl_dir = os.path.join(base_dir, split, 'labels')
        
        images = glob.glob(os.path.join(img_dir, '*.*'))
        total_images += len(images)
        
        for img_path in images:
            basename = os.path.basename(img_path)
            name, _ = os.path.splitext(basename)
            lbl_path = os.path.join(lbl_dir, name + '.txt')
            
            if not os.path.exists(lbl_path):
                missing_labels += 1
            else:
                total_labels += 1
                with open(lbl_path, 'r') as f:
                    lines = f.readlines()
                    for line in lines:
                        parts = line.strip().split()
                        if len(parts) != 5:
                            invalid_labels += 1
                            continue
                        
                        try:
                            cls_id = int(parts[0])
                            if 0 <= cls_id < len(class_names):
                                class_counts[class_names[cls_id]] += 1
                            else:
                                invalid_labels += 1
                        except ValueError:
                            invalid_labels += 1

    print(f"Total Images: {total_images}")
    print(f"Total Labels (Files): {total_labels}")
    print(f"Missing Labels (Images without .txt): {missing_labels}")
    print(f"Invalid Bounding Boxes/Lines: {invalid_labels}")
    
    print("\nClass Counts (Bounding Boxes):")
    for cls_name, count in class_counts.items():
        print(f"  - {cls_name}: {count}")
        
    print("\nValidation Status: " + ("PASS" if missing_labels == 0 and invalid_labels == 0 else "FAIL"))

if __name__ == "__main__":
    validate()
