import os
import zipfile
import glob
from pathlib import Path

zip_path = r"d:\1.Pribadi\6.Kuliah\1.Matkul\3. Semester 3\4. AI\1. AOL(JGN DISENTUH)\MajraAI - Copy\ai-worker\datasets\infrastructure\A Curated RGB Dataset for Real-Time Road Damage De\A Curated RGB Dataset for Real-Time Road Damage De\Road Damage Annotated Data.zip"
extract_dir = r"d:\1.Pribadi\6.Kuliah\1.Matkul\3. Semester 3\4. AI\1. AOL(JGN DISENTUH)\MajraAI - Copy\ai-worker\datasets\infrastructure\extracted"

if not os.path.exists(extract_dir):
    os.makedirs(extract_dir)

print(f"Extracting {zip_path}...")
try:
    with zipfile.ZipFile(zip_path, 'r') as zip_ref:
        zip_ref.extractall(extract_dir)
    print("Extraction complete.")
except Exception as e:
    print(f"Failed to extract: {e}")

# Walk through the extracted directory
for root, dirs, files in os.walk(extract_dir):
    # Only print first level or two to avoid spam
    level = root.replace(extract_dir, '').count(os.sep)
    if level < 3:
        print(f"{'  ' * level}{os.path.basename(root)}/ ({len(files)} files, {len(dirs)} dirs)")
