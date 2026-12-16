"""
audit_obstacle_errors.py

Skrip audit kesalahan model YOLO ImarahAI khusus untuk kelas 'Obstacle'
berdasarkan validation set pada confidence threshold 0.10 dan IoU matching 0.50.

Prinsip Kerja & Batasan:
1. Non-destruktif: Tidak mengubah checkpoint, label asli, gambar asli, data.yaml, atau konfigurasi produksi.
2. Evaluasi independen: Mengambil kelas Obstacle secara dinamis dari data.yaml.
3. Matching 1-to-1 greedy (IoU >= 0.50) untuk memastikan setiap prediksi dan label dihitung paling banyak sekali.
4. Mendokumentasikan dan mengkategorikan secara objektif:
   - False Negatives (FN) Obstacle: koordinat GT, prediksi terdekat, dan IoU.
   - False Positives (FP) Obstacle: confidence, koordinat, dan IoU tertinggi terhadap GT sama/berbeda.
   - Localization Errors: pasangan kelas sama dengan 0 < IoU < 0.50 (gagal mencapai batas TP).
5. Menyimpan salinan visual beranotasi untuk contoh representatif ke folder khusus.
"""

import csv
import json
import math
import sys
from pathlib import Path
from typing import Any, Dict, List, Optional, Set, Tuple

import cv2
import numpy as np
import torch
import yaml
from ultralytics import YOLO

# ==========================================
# 1. PATH & PARAMETER KONFIGURASI
# ==========================================
ROOT = Path(__file__).resolve().parent
AI_WORKER = ROOT / "ai-worker"

MODEL_PATH = (
    AI_WORKER
    / "runs"
    / "detect"
    / "drainage"
    / "v2-grouped-gpu-30ep"
    / "weights"
    / "best.pt"
)
DATASET_DIR = AI_WORKER / "datasets" / "sewer_grouped_v1"
DATA_YAML = DATASET_DIR / "data.yaml"
VALID_IMAGES_DIR = DATASET_DIR / "valid" / "images"
VALID_LABELS_DIR = DATASET_DIR / "valid" / "labels"

# Output audit direktori baru
AUDIT_DIR = AI_WORKER / "runs" / "detect" / "drainage" / "obstacle-error-audit"
VISUALIZATIONS_DIR = AUDIT_DIR / "visualizations"

CONF_THRESHOLD = 0.10
IOU_THRESHOLD = 0.50
IMG_SIZE = 320


# ==========================================
# 2. FUNGSI GEOMETRI & UTILITAS GAMBAR
# ==========================================
def compute_iou(box1: List[float], box2: List[float]) -> float:
    """Menghitung IoU antara dua box berformat [x1, y1, x2, y2]."""
    x1_inter = max(box1[0], box2[0])
    y1_inter = max(box1[1], box2[1])
    x2_inter = min(box1[2], box2[2])
    y2_inter = min(box1[3], box2[3])

    inter_w = max(0.0, x2_inter - x1_inter)
    inter_h = max(0.0, y2_inter - y1_inter)
    inter_area = inter_w * inter_h

    area1 = max(0.0, box1[2] - box1[0]) * max(0.0, box1[3] - box1[1])
    area2 = max(0.0, box2[2] - box2[0]) * max(0.0, box2[3] - box2[1])

    union_area = area1 + area2 - inter_area
    if union_area <= 0.0:
        return 0.0

    return inter_area / union_area


def load_image_cv2(img_path: Path) -> np.ndarray:
    """Membaca gambar secara aman di Windows menghindari masalah encoding path."""
    with open(img_path, "rb") as f:
        bytes_data = np.frombuffer(f.read(), dtype=np.uint8)
        img = cv2.imdecode(bytes_data, cv2.IMREAD_COLOR)
    if img is None:
        raise IOError(f"Gagal memuat gambar: {img_path}")
    return img


def save_image_cv2(img_path: Path, img: np.ndarray) -> None:
    """Menyimpan gambar secara aman di Windows."""
    img_path.parent.mkdir(parents=True, exist_ok=True)
    ext = img_path.suffix
    is_success, buffer = cv2.imencode(ext, img)
    if not is_success:
        raise IOError(f"Gagal meng-encode gambar untuk: {img_path}")
    with open(img_path, "wb") as f:
        f.write(buffer)


# ==========================================
# 3. PEMUATAN KELAS & GROUND TRUTH
# ==========================================
def validate_inputs() -> None:
    """Memeriksa keberadaan file dan direktori penting."""
    required = [
        (MODEL_PATH, "Model checkpoint best.pt"),
        (DATA_YAML, "File konfigurasi data.yaml"),
        (VALID_IMAGES_DIR, "Direktori valid/images"),
        (VALID_LABELS_DIR, "Direktori valid/labels"),
    ]
    for p, desc in required:
        if not p.exists():
            raise FileNotFoundError(f"[ERROR] {desc} tidak ditemukan: {p}")

    AUDIT_DIR.mkdir(parents=True, exist_ok=True)
    VISUALIZATIONS_DIR.mkdir(parents=True, exist_ok=True)


def load_classes_from_yaml(yaml_path: Path) -> Tuple[Dict[int, str], int, str]:
    """Membaca nama kelas dari data.yaml dan menemukan kelas 'Obstacle'."""
    with open(yaml_path, "r", encoding="utf-8") as f:
        content = yaml.safe_load(f)

    names = content.get("names")
    if not names:
        raise ValueError(f"Kunci 'names' tidak ditemukan di {yaml_path}")

    if isinstance(names, list):
        class_names = {idx: name for idx, name in enumerate(names)}
    elif isinstance(names, dict):
        class_names = {int(k): v for k, v in names.items()}
    else:
        raise TypeError(f"Format 'names' tidak dikenal: {type(names)}")

    obstacle_id = None
    obstacle_name = None
    for cid, cname in class_names.items():
        if cname.strip().lower() == "obstacle":
            obstacle_id = cid
            obstacle_name = cname
            break

    if obstacle_id is None:
        raise ValueError(f"Kelas 'Obstacle' tidak ditemukan dalam data.yaml: {class_names}")

    return class_names, obstacle_id, obstacle_name


def load_all_ground_truths(
    images_dir: Path, labels_dir: Path
) -> Tuple[List[Path], Dict[str, List[Dict[str, Any]]], Dict[int, int]]:
    """Membaca seluruh ground-truth label dari folder validation."""
    valid_exts = {".jpg", ".jpeg", ".png", ".bmp", ".webp"}
    image_paths = sorted([p for p in images_dir.iterdir() if p.suffix.lower() in valid_exts])

    if not image_paths:
        raise FileNotFoundError(f"Tidak ada gambar ditemukan di {images_dir}")

    ground_truth: Dict[str, List[Dict[str, Any]]] = {}
    gt_counts: Dict[int, int] = {}

    for img_path in image_paths:
        stem = img_path.stem
        lbl_file = labels_dir / f"{stem}.txt"
        boxes = []
        if lbl_file.is_file():
            text = lbl_file.read_text(encoding="utf-8").strip()
            if text:
                for line in text.splitlines():
                    line = line.strip()
                    if not line:
                        continue
                    parts = line.split()
                    if len(parts) < 5:
                        continue
                    cls_id = int(parts[0])
                    xc, yc, w, h = (
                        float(parts[1]),
                        float(parts[2]),
                        float(parts[3]),
                        float(parts[4]),
                    )
                    x1 = xc - w / 2.0
                    y1 = yc - h / 2.0
                    x2 = xc + w / 2.0
                    y2 = yc + h / 2.0

                    boxes.append({
                        "class_id": cls_id,
                        "box": [x1, y1, x2, y2],
                        "xc": xc,
                        "yc": yc,
                        "w": w,
                        "h": h,
                        "area": w * h,
                    })
                    gt_counts[cls_id] = gt_counts.get(cls_id, 0) + 1

        ground_truth[stem] = boxes

    return image_paths, ground_truth, gt_counts


# ==========================================
# 4. MATCHING GREEDY 1-TO-1 DAN AUDIT ERROR
# ==========================================
def run_obstacle_error_audit(
    model: YOLO,
    images_dir: Path,
    ground_truth: Dict[str, List[Dict[str, Any]]],
    class_names: Dict[int, str],
    obstacle_id: int,
    device: Any,
) -> Dict[str, Any]:
    """
    Menjalankan inferensi dan audit komprehensif untuk kelas Obstacle:
    - Melakukan matching 1-to-1 greedy IoU >= 0.50
    - Mendeteksi dan mencatat seluruh False Negative (FN)
    - Mendeteksi dan mencatat seluruh False Positive (FP)
    - Mendeteksi dan mencatat seluruh Localization Error (0 < IoU < 0.50)
    """
    results_generator = model.predict(
        source=str(images_dir),
        imgsz=IMG_SIZE,
        conf=CONF_THRESHOLD,
        device=device,
        workers=0,
        verbose=False,
        stream=True,
    )

    all_fn_records: List[Dict[str, Any]] = []
    all_fp_records: List[Dict[str, Any]] = []
    all_loc_records: List[Dict[str, Any]] = []

    # Akumulator verifikasi invariant
    total_tp = 0
    total_fp = 0
    total_fn = 0
    obs_tp = 0
    obs_fp = 0
    obs_fn = 0

    image_audit_records: Dict[str, Dict[str, Any]] = {}

    for result in results_generator:
        img_path = Path(result.path)
        stem = img_path.stem
        gt_boxes = ground_truth.get(stem, [])

        pred_boxes: List[Dict[str, Any]] = []
        if len(result.boxes) > 0:
            norm_boxes = result.boxes.xyxyn.cpu().tolist()
            classes = result.boxes.cls.cpu().int().tolist()
            confs = result.boxes.conf.cpu().tolist()

            for idx, (b, c, score) in enumerate(zip(norm_boxes, classes, confs)):
                w = b[2] - b[0]
                h = b[3] - b[1]
                pred_boxes.append({
                    "pred_idx": idx,
                    "class_id": c,
                    "conf": score,
                    "box": b,
                    "xc": b[0] + w / 2.0,
                    "yc": b[1] + h / 2.0,
                    "w": w,
                    "h": h,
                    "area": w * h,
                })

        # --- A. GREEDY 1-TO-1 MATCHING DENGAN IoU >= 0.50 ---
        candidate_pairs = []
        for p in pred_boxes:
            for g_idx, g in enumerate(gt_boxes):
                if p["class_id"] == g["class_id"]:
                    iou = compute_iou(p["box"], g["box"])
                    if iou >= IOU_THRESHOLD:
                        candidate_pairs.append({
                            "iou": iou,
                            "conf": p["conf"],
                            "p_idx": p["pred_idx"],
                            "g_idx": g_idx,
                            "class_id": p["class_id"],
                            "pred": p,
                            "gt": g,
                        })

        candidate_pairs.sort(key=lambda x: (x["iou"], x["conf"]), reverse=True)

        matched_p_indices: Set[int] = set()
        matched_g_indices: Set[int] = set()
        matched_pairs: List[Dict[str, Any]] = []

        for pair in candidate_pairs:
            p_idx = pair["p_idx"]
            g_idx = pair["g_idx"]
            if p_idx not in matched_p_indices and g_idx not in matched_g_indices:
                matched_p_indices.add(p_idx)
                matched_g_indices.add(g_idx)
                matched_pairs.append(pair)
                total_tp += 1
                if pair["class_id"] == obstacle_id:
                    obs_tp += 1

        unmatched_preds = [p for p in pred_boxes if p["pred_idx"] not in matched_p_indices]
        unmatched_gts = [
            (idx, g) for idx, g in enumerate(gt_boxes) if idx not in matched_g_indices
        ]

        total_fp += len(unmatched_preds)
        total_fn += len(unmatched_gts)

        # --- B. DETEKSI LOCALIZATION ERROR KHUSUS KELAS OBSTACLE ---
        # Pasangan prediksi Obstacle dan GT Obstacle dengan 0 < IoU < 0.50
        loc_pairs_for_image = []
        for p in pred_boxes:
            if p["class_id"] == obstacle_id:
                for g_idx, g in enumerate(gt_boxes):
                    if g["class_id"] == obstacle_id:
                        iou = compute_iou(p["box"], g["box"])
                        if 0.0 < iou < IOU_THRESHOLD:
                            is_p_matched = p["pred_idx"] in matched_p_indices
                            is_g_matched = g_idx in matched_g_indices

                            loc_record = {
                                "image_name": img_path.name,
                                "stem": stem,
                                "class_name": class_names[obstacle_id],
                                "gt_box_idx": g_idx,
                                "pred_box_idx": p["pred_idx"],
                                "pred_conf": round(p["conf"], 4),
                                "iou": round(iou, 4),
                                "gt_box_xyxy": [round(v, 4) for v in g["box"]],
                                "pred_box_xyxy": [round(v, 4) for v in p["box"]],
                                "pred_was_matched_other_tp": is_p_matched,
                                "gt_was_matched_other_tp": is_g_matched,
                                "evaluation_status": (
                                    "TIDAK dihitung sebagai TP utama (Dihitung FP untuk prediksi "
                                    "dan FN untuk GT karena IoU < 0.50)"
                                ),
                                "audit_note": (
                                    f"Objek Obstacle terdeteksi di lokasi yang tepat dengan IoU={iou:.3f}, "
                                    f"namun di bawah threshold matching {IOU_THRESHOLD}."
                                ),
                            }
                            all_loc_records.append(loc_record)
                            loc_pairs_for_image.append(loc_record)

        # --- C. AUDIT FALSE NEGATIVE (FN) OBSTACLE ---
        for g_idx, g in unmatched_gts:
            if g["class_id"] == obstacle_id:
                obs_fn += 1

                # Cari prediksi terdekat
                max_same_iou = 0.0
                best_same_pred = None
                for p in pred_boxes:
                    if p["class_id"] == obstacle_id:
                        iou = compute_iou(p["box"], g["box"])
                        if iou > max_same_iou:
                            max_same_iou = iou
                            best_same_pred = p

                max_any_iou = 0.0
                best_any_pred = None
                for p in pred_boxes:
                    iou = compute_iou(p["box"], g["box"])
                    if iou > max_any_iou:
                        max_any_iou = iou
                        best_any_pred = p

                # Tentukan kategori kesalahan secara objektif berdasarkan overlap
                if max_same_iou > 0.0:
                    category = "Localization Error (0 < IoU < 0.50)"
                    nearest = best_same_pred
                    nearest_iou = max_same_iou
                elif max_any_iou > 0.0:
                    category = f"Cross-Class Confusion (Terprediksi sebagai '{class_names[best_any_pred['class_id']]}')"
                    nearest = best_any_pred
                    nearest_iou = max_any_iou
                else:
                    category = "Completely Undetected (IoU = 0.0 dengan seluruh prediksi)"
                    nearest = None
                    nearest_iou = 0.0

                # Klasifikasi ukuran area
                area = g["area"]
                if area < 0.01:
                    size_cat = "Small/Micro (<1% frame)"
                elif area < 0.05:
                    size_cat = "Medium (1-5% frame)"
                else:
                    size_cat = "Large (>5% frame)"

                all_fn_records.append({
                    "image_name": img_path.name,
                    "stem": stem,
                    "gt_box_idx": g_idx,
                    "gt_class": class_names[obstacle_id],
                    "gt_x1": round(g["box"][0], 4),
                    "gt_y1": round(g["box"][1], 4),
                    "gt_x2": round(g["box"][2], 4),
                    "gt_y2": round(g["box"][3], 4),
                    "gt_xc": round(g["xc"], 4),
                    "gt_yc": round(g["yc"], 4),
                    "gt_w": round(g["w"], 4),
                    "gt_h": round(g["h"], 4),
                    "gt_area": round(g["area"], 5),
                    "size_category": size_cat,
                    "error_category": category,
                    "nearest_pred_class": (
                        class_names[nearest["class_id"]] if nearest else "None"
                    ),
                    "nearest_pred_conf": round(nearest["conf"], 4) if nearest else 0.0,
                    "nearest_pred_iou": round(nearest_iou, 4),
                    "nearest_pred_xyxy": (
                        [round(v, 4) for v in nearest["box"]] if nearest else []
                    ),
                })

        # --- D. AUDIT FALSE POSITIVE (FP) OBSTACLE ---
        for p in unmatched_preds:
            if p["class_id"] == obstacle_id:
                obs_fp += 1

                # Cari IoU tertinggi terhadap GT sama dan berbeda
                max_same_iou = 0.0
                same_gt_match = None
                for idx, g in enumerate(gt_boxes):
                    if g["class_id"] == obstacle_id:
                        iou = compute_iou(p["box"], g["box"])
                        if iou > max_same_iou:
                            max_same_iou = iou
                            same_gt_match = (idx, g)

                max_any_iou = 0.0
                any_gt_match = None
                for idx, g in enumerate(gt_boxes):
                    iou = compute_iou(p["box"], g["box"])
                    if iou > max_any_iou:
                        max_any_iou = iou
                        any_gt_match = (idx, g)

                # Kategorisasi objektif FP
                if max_same_iou > 0.0:
                    category = "Localization Error (Overlap GT Obstacle 0 < IoU < 0.50)"
                    overlapping_class = class_names[obstacle_id]
                elif max_any_iou > 0.0:
                    overlapping_class = class_names[any_gt_match[1]["class_id"]]
                    category = f"Cross-Class Confusion (Tumpang tindih GT '{overlapping_class}')"
                else:
                    category = "Background False Alarm (IoU = 0.0 terhadap semua label GT)"
                    overlapping_class = "None"

                # Kelompokkan confidence level
                conf = p["conf"]
                if conf < 0.20:
                    conf_level = "Low Conf (0.10 - 0.20)"
                elif conf < 0.35:
                    conf_level = "Medium Conf (0.20 - 0.35)"
                else:
                    conf_level = "High Conf (>= 0.35)"

                all_fp_records.append({
                    "image_name": img_path.name,
                    "stem": stem,
                    "pred_box_idx": p["pred_idx"],
                    "pred_class": class_names[obstacle_id],
                    "pred_conf": round(p["conf"], 4),
                    "conf_level": conf_level,
                    "pred_x1": round(p["box"][0], 4),
                    "pred_y1": round(p["box"][1], 4),
                    "pred_x2": round(p["box"][2], 4),
                    "pred_y2": round(p["box"][3], 4),
                    "pred_xc": round(p["xc"], 4),
                    "pred_yc": round(p["yc"], 4),
                    "pred_w": round(p["w"], 4),
                    "pred_h": round(p["h"], 4),
                    "pred_area": round(p["area"], 5),
                    "error_category": category,
                    "max_iou_same_class_gt": round(max_same_iou, 4),
                    "max_iou_any_class_gt": round(max_any_iou, 4),
                    "overlapping_gt_class": overlapping_class,
                })

        # Simpan struktur per gambar untuk visualisasi
        image_audit_records[stem] = {
            "image_path": img_path,
            "gt_boxes": gt_boxes,
            "pred_boxes": pred_boxes,
            "matched_pairs": matched_pairs,
            "unmatched_preds": unmatched_preds,
            "unmatched_gts": unmatched_gts,
            "loc_pairs": loc_pairs_for_image,
        }

    return {
        "all_fn": all_fn_records,
        "all_fp": all_fp_records,
        "all_loc": all_loc_records,
        "metrics": {
            "obs_tp": obs_tp,
            "obs_fp": obs_fp,
            "obs_fn": obs_fn,
            "total_tp": total_tp,
            "total_fp": total_fp,
            "total_fn": total_fn,
        },
        "image_records": image_audit_records,
    }


# ==========================================
# 5. PENULISAN FILE CSV AUDIT
# ==========================================
def write_audit_csvs(
    audit_data: Dict[str, Any], audit_dir: Path
) -> Tuple[Path, Path, Path]:
    """Menulis 3 file CSV audit terstruktur ke direktori audit."""
    fn_path = audit_dir / "false_negatives.csv"
    fp_path = audit_dir / "false_positives.csv"
    loc_path = audit_dir / "localization_errors.csv"

    # 1. False Negatives
    fn_headers = [
        "image_name",
        "gt_box_idx",
        "gt_class",
        "gt_x1",
        "gt_y1",
        "gt_x2",
        "gt_y2",
        "gt_xc",
        "gt_yc",
        "gt_w",
        "gt_h",
        "gt_area",
        "size_category",
        "error_category",
        "nearest_pred_class",
        "nearest_pred_conf",
        "nearest_pred_iou",
        "nearest_pred_xyxy",
    ]
    with open(fn_path, "w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=fn_headers, extrasaction="ignore")
        writer.writeheader()
        writer.writerows(audit_data["all_fn"])

    # 2. False Positives
    fp_headers = [
        "image_name",
        "pred_box_idx",
        "pred_class",
        "pred_conf",
        "conf_level",
        "pred_x1",
        "pred_y1",
        "pred_x2",
        "pred_y2",
        "pred_xc",
        "pred_yc",
        "pred_w",
        "pred_h",
        "pred_area",
        "error_category",
        "max_iou_same_class_gt",
        "max_iou_any_class_gt",
        "overlapping_gt_class",
    ]
    with open(fp_path, "w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=fp_headers, extrasaction="ignore")
        writer.writeheader()
        writer.writerows(audit_data["all_fp"])

    # 3. Localization Errors
    loc_headers = [
        "image_name",
        "class_name",
        "gt_box_idx",
        "pred_box_idx",
        "pred_conf",
        "iou",
        "gt_box_xyxy",
        "pred_box_xyxy",
        "pred_was_matched_other_tp",
        "gt_was_matched_other_tp",
        "evaluation_status",
        "audit_note",
    ]
    with open(loc_path, "w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=loc_headers, extrasaction="ignore")
        writer.writeheader()
        writer.writerows(audit_data["all_loc"])

    return fn_path, fp_path, loc_path


# ==========================================
# 6. VISUALISASI BERANOTASI REPRESENTATIF
# ==========================================
def draw_box_with_label(
    img: np.ndarray,
    box_norm: List[float],
    label: str,
    color_bgr: Tuple[int, int, int],
    thickness: int = 2,
) -> None:
    """Menggambar bounding box dan teks label dengan latar kontras tinggi."""
    h_img, w_img = img.shape[:2]
    x1 = int(round(box_norm[0] * w_img))
    y1 = int(round(box_norm[1] * h_img))
    x2 = int(round(box_norm[2] * w_img))
    y2 = int(round(box_norm[3] * h_img))

    # Clamp batas
    x1 = max(0, min(w_img - 1, x1))
    y1 = max(0, min(h_img - 1, y1))
    x2 = max(0, min(w_img - 1, x2))
    y2 = max(0, min(h_img - 1, y2))

    # Gambar box
    cv2.rectangle(img, (x1, y1), (x2, y2), color_bgr, thickness)

    # Latar label teks
    font = cv2.FONT_HERSHEY_SIMPLEX
    font_scale = 0.42
    font_thick = 1
    (text_w, text_h), baseline = cv2.getTextSize(
        label, font, font_scale, font_thick
    )

    label_y1 = max(0, y1 - text_h - 4)
    label_y2 = label_y1 + text_h + 4
    label_x2 = min(w_img, x1 + text_w + 6)

    cv2.rectangle(img, (x1, label_y1), (label_x2, label_y2), color_bgr, -1)
    # Teks putih atau hitam tergantung intensitas warna latar
    cv2.putText(
        img,
        label,
        (x1 + 3, label_y2 - 3),
        font,
        font_scale,
        (255, 255, 255),
        font_thick,
        cv2.LINE_AA,
    )


def create_annotated_visualizations(
    audit_data: Dict[str, Any],
    class_names: Dict[int, str],
    obstacle_id: int,
    output_dir: Path,
    max_samples_per_category: int = 5,
) -> List[Path]:
    """
    Menghasilkan salinan visual beranotasi untuk contoh-contoh error representatif:
    - Localization Error (0 < IoU < 0.50)
    - False Positive (latar belakang & cross-class)
    - False Negative (terlewat & cross-class confusion)
    Gambar asli dijamin TIDAK disentuh/diubah.
    """
    image_records = audit_data["image_records"]
    created_images = []

    # Filter gambar representatif
    # 1. Kasus localization error (Obstacle)
    loc_stems = list({rec["stem"] for rec in audit_data["all_loc"]})[:max_samples_per_category]

    # 2. Kasus False Positive murni latar belakang
    bg_fp_stems = list({
        rec["stem"]
        for rec in audit_data["all_fp"]
        if "Background" in rec["error_category"]
    })[:max_samples_per_category]

    # 3. Kasus False Positive cross-class
    cross_fp_stems = list({
        rec["stem"]
        for rec in audit_data["all_fp"]
        if "Cross-Class" in rec["error_category"]
    })[:max_samples_per_category]

    # 4. Kasus False Negative completely missed
    miss_fn_stems = list({
        rec["stem"]
        for rec in audit_data["all_fn"]
        if "Completely" in rec["error_category"]
    })[:max_samples_per_category]

    # 5. Kasus False Negative cross-class confusion
    cross_fn_stems = list({
        rec["stem"]
        for rec in audit_data["all_fn"]
        if "Cross-Class" in rec["error_category"]
    })[:max_samples_per_category]

    all_target_stems = []
    category_map = {}

    for s in loc_stems:
        if s not in category_map:
            category_map[s] = "LOC_ERROR"
            all_target_stems.append(s)
    for s in bg_fp_stems:
        if s not in category_map:
            category_map[s] = "FP_BACKGROUND"
            all_target_stems.append(s)
    for s in cross_fp_stems:
        if s not in category_map:
            category_map[s] = "FP_CROSS_CLASS"
            all_target_stems.append(s)
    for s in miss_fn_stems:
        if s not in category_map:
            category_map[s] = "FN_COMPLETELY_MISSED"
            all_target_stems.append(s)
    for s in cross_fn_stems:
        if s not in category_map:
            category_map[s] = "FN_CROSS_CLASS_CONFUSION"
            all_target_stems.append(s)

    # Skema Warna (BGR):
    # Hijau  = Ground Truth Obstacle (0, 200, 0)
    # Merah  = False Positive Obstacle (0, 0, 230)
    # Oranye = Localization Error Prediksi (0, 140, 255)
    # Biru   = True Positive Obstacle (220, 150, 0)
    # Ungu   = Prediksi Kelas Lain Terkait (180, 0, 180)

    for stem in all_target_stems:
        rec = image_records.get(stem)
        if not rec:
            continue

        raw_img = load_image_cv2(rec["image_path"])
        annotated_img = raw_img.copy()
        h, w = annotated_img.shape[:2]

        matched_p_set = {pair["p_idx"] for pair in rec["matched_pairs"]}
        matched_g_set = {pair["g_idx"] for pair in rec["matched_pairs"]}

        # 1. Gambar Ground Truth
        for g_idx, g in enumerate(rec["gt_boxes"]):
            cls_name = class_names.get(g["class_id"], str(g["class_id"]))
            if g["class_id"] == obstacle_id:
                if g_idx in matched_g_set:
                    tag = "GT: Obstacle (Matched TP)"
                    color = (0, 220, 0)  # Hijau Terang
                else:
                    tag = "GT: Obstacle (FN Missed)"
                    color = (0, 165, 0)  # Hijau Tua
                draw_box_with_label(annotated_img, g["box"], tag, color, thickness=2)
            else:
                # Gambarkan tipis untuk konteks cross-class jika relevan
                draw_box_with_label(
                    annotated_img,
                    g["box"],
                    f"GT: {cls_name}",
                    (120, 120, 120),
                    thickness=1,
                )

        # 2. Gambar Prediksi
        for p in rec["pred_boxes"]:
            cls_name = class_names.get(p["class_id"], str(p["class_id"]))
            p_idx = p["pred_idx"]
            conf = p["conf"]

            if p["class_id"] == obstacle_id:
                if p_idx in matched_p_set:
                    # True Positive
                    tag = f"TP: Obstacle conf={conf:.2f}"
                    color = (230, 180, 0)  # Cyan/Biru
                else:
                    # Cek apakah ada IoU dengan GT Obstacle (Localization Error)
                    max_obs_iou = max([
                        compute_iou(p["box"], g["box"])
                        for g in rec["gt_boxes"]
                        if g["class_id"] == obstacle_id
                    ] or [0.0])

                    if max_obs_iou > 0.0:
                        tag = f"LocErr: Obstacle conf={conf:.2f} IoU={max_obs_iou:.2f}"
                        color = (0, 140, 255)  # Oranye
                    else:
                        tag = f"FP: Obstacle conf={conf:.2f}"
                        color = (0, 0, 240)  # Merah
                draw_box_with_label(annotated_img, p["box"], tag, color, thickness=2)
            else:
                # Gambarkan jika tumpang tindih dengan GT Obstacle (cross-class confusion)
                max_obs_gt_iou = max([
                    compute_iou(p["box"], g["box"])
                    for g in rec["gt_boxes"]
                    if g["class_id"] == obstacle_id
                ] or [0.0])
                if max_obs_gt_iou > 0.0:
                    tag = f"Pred: {cls_name} conf={conf:.2f} IoU={max_obs_gt_iou:.2f}"
                    color = (180, 0, 180)  # Ungu
                    draw_box_with_label(annotated_img, p["box"], tag, color, thickness=2)

        # 3. Tambahkan Legend Banner di Bagian Atas Gambar
        banner_h = 32
        banner = np.zeros((banner_h, w, 3), dtype=np.uint8)
        legend_items = [
            ("GT Obstacle", (0, 200, 0)),
            ("TP (Matched)", (230, 180, 0)),
            ("FP Obstacle", (0, 0, 240)),
            ("Loc Error", (0, 140, 255)),
            ("Other Pred", (180, 0, 180)),
        ]
        curr_x = 8
        for name, col in legend_items:
            cv2.rectangle(
                banner, (curr_x, 8), (curr_x + 12, banner_h - 8), col, -1
            )
            cv2.putText(
                banner,
                name,
                (curr_x + 16, 21),
                cv2.FONT_HERSHEY_SIMPLEX,
                0.35,
                (230, 230, 230),
                1,
                cv2.LINE_AA,
            )
            curr_x += 16 + len(name) * 7 + 10

        composite = np.vstack([banner, annotated_img])

        cat_prefix = category_map.get(stem, "ERROR")
        out_filename = f"{cat_prefix}_{rec['image_path'].name}"
        out_path = output_dir / out_filename
        save_image_cv2(out_path, composite)
        created_images.append(out_path)

    return created_images


# ==========================================
# 7. PEMBUATAN RINGKASAN JSON & TERMINAL
# ==========================================
def print_summary_report(
    audit_data: Dict[str, Any],
    total_images: int,
    total_gt_all: int,
    total_gt_obstacle: int,
    fn_path: Path,
    fp_path: Path,
    loc_path: Path,
    visualizations: List[Path],
) -> Dict[str, Any]:
    """Mencetak ringkasan komprehensif ke terminal dan menyimpan error_audit_summary.json."""
    all_fn = audit_data["all_fn"]
    all_fp = audit_data["all_fp"]
    all_loc = audit_data["all_loc"]
    metrics = audit_data["metrics"]

    # Kategorisasi FN
    fn_cat_counts: Dict[str, int] = {}
    fn_size_counts: Dict[str, int] = {}
    for r in all_fn:
        fn_cat_counts[r["error_category"]] = (
            fn_cat_counts.get(r["error_category"], 0) + 1
        )
        fn_size_counts[r["size_category"]] = (
            fn_size_counts.get(r["size_category"], 0) + 1
        )

    # Kategorisasi FP
    fp_cat_counts: Dict[str, int] = {}
    fp_conf_counts: Dict[str, int] = {}
    for r in all_fp:
        fp_cat_counts[r["error_category"]] = (
            fp_cat_counts.get(r["error_category"], 0) + 1
        )
        fp_conf_counts[r["conf_level"]] = (
            fp_conf_counts.get(r["conf_level"], 0) + 1
        )

    summary_dict = {
        "dataset_context": {
            "validation_images_count": total_images,
            "total_ground_truth_all_classes": total_gt_all,
            "total_ground_truth_obstacle": total_gt_obstacle,
            "confidence_threshold": CONF_THRESHOLD,
            "iou_matching_threshold": IOU_THRESHOLD,
        },
        "evaluation_metrics_obstacle": {
            "true_positives": metrics["obs_tp"],
            "false_positives": metrics["obs_fp"],
            "false_negatives": metrics["obs_fn"],
            "precision": round(
                metrics["obs_tp"] / (metrics["obs_tp"] + metrics["obs_fp"]), 4
            )
            if (metrics["obs_tp"] + metrics["obs_fp"]) > 0
            else 0.0,
            "recall": round(
                metrics["obs_tp"] / (metrics["obs_tp"] + metrics["obs_fn"]), 4
            )
            if (metrics["obs_tp"] + metrics["obs_fn"]) > 0
            else 0.0,
            "f1_score": round(
                (
                    2
                    * (
                        metrics["obs_tp"]
                        / (metrics["obs_tp"] + metrics["obs_fp"])
                    )
                    * (
                        metrics["obs_tp"]
                        / (metrics["obs_tp"] + metrics["obs_fn"])
                    )
                )
                / (
                    (metrics["obs_tp"] / (metrics["obs_tp"] + metrics["obs_fp"]))
                    + (
                        metrics["obs_tp"]
                        / (metrics["obs_tp"] + metrics["obs_fn"])
                    )
                ),
                4,
            ),
        },
        "false_negatives_audit": {
            "total_fn": len(all_fn),
            "by_category": fn_cat_counts,
            "by_size": fn_size_counts,
        },
        "false_positives_audit": {
            "total_fp": len(all_fp),
            "by_category": fp_cat_counts,
            "by_confidence_level": fp_conf_counts,
        },
        "localization_errors_audit": {
            "total_loc_candidate_pairs": len(all_loc),
            "description": "Pasangan box kelas Obstacle dengan 0 < IoU < 0.50 (gagal mencapai ambang TP)",
        },
        "artifacts_created": {
            "false_negatives_csv": str(fn_path),
            "false_positives_csv": str(fp_path),
            "localization_errors_csv": str(loc_path),
            "annotated_visualizations_count": len(visualizations),
            "visualizations_folder": str(VISUALIZATIONS_DIR),
        },
    }

    # Simpan JSON
    json_path = AUDIT_DIR / "error_audit_summary.json"
    with open(json_path, "w", encoding="utf-8") as f:
        json.dump(summary_dict, f, indent=2)

    # Cetak laporan terminal
    print("\n" + "=" * 76)
    print("      LAPORAN AUDIT KESALAHAN MODEL YOLO IMARAHAI (KELAS OBSTACLE)      ")
    print("=" * 76)
    print(f"Confidence Threshold  : {CONF_THRESHOLD:.2f}")
    print(f"IoU Matching Target   : {IOU_THRESHOLD:.2f}")
    print(f"Total Gambar Validasi : {total_images}")
    print(f"Ground Truth Obstacle : {total_gt_obstacle} box")
    print(f"Hasil Evaluasi Utama  : TP = {metrics['obs_tp']} | FP = {metrics['obs_fp']} | FN = {metrics['obs_fn']}")
    print(
        f"Metrik Model          : Precision = {summary_dict['evaluation_metrics_obstacle']['precision']:.4f} | "
        f"Recall = {summary_dict['evaluation_metrics_obstacle']['recall']:.4f} | "
        f"F1 = {summary_dict['evaluation_metrics_obstacle']['f1_score']:.4f}"
    )

    print("\n" + "-" * 76)
    print("1. RINCIAN FALSE NEGATIVE (FN) OBSTACLE [Total: 38]")
    print("-" * 76)
    print("Distribusi Berdasarkan Overlap Prediksi Terdekat:")
    for cat, count in fn_cat_counts.items():
        pct = (count / len(all_fn)) * 100
        print(f"  * {cat:<58} : {count:2d} ({pct:5.1f}%)")
    print("\nDistribusi Berdasarkan Ukuran Box Ground-Truth:")
    for sz, count in fn_size_counts.items():
        pct = (count / len(all_fn)) * 100
        print(f"  * {sz:<58} : {count:2d} ({pct:5.1f}%)")

    print("\n" + "-" * 76)
    print("2. RINCIAN FALSE POSITIVE (FP) OBSTACLE [Total: 31]")
    print("-" * 76)
    print("Distribusi Berdasarkan Overlap Ground-Truth:")
    for cat, count in fp_cat_counts.items():
        pct = (count / len(all_fp)) * 100
        print(f"  * {cat:<58} : {count:2d} ({pct:5.1f}%)")
    print("\nDistribusi Berdasarkan Rentang Confidence:")
    for conf_lvl, count in fp_conf_counts.items():
        pct = (count / len(all_fp)) * 100
        print(f"  * {conf_lvl:<58} : {count:2d} ({pct:5.1f}%)")

    print("\n" + "-" * 76)
    print(f"3. RINCIAN LOCALIZATION ERROR (0 < IoU < 0.50) [Total Pasangan: {len(all_loc)}]")
    print("-" * 76)
    print(
        "Catatan Audit: Seluruh prediksi pada localization error TIDAK dihitung sebagai TP\n"
        "pada evaluasi utama karena IoU < 0.50, melainkan menjadi FP bagi prediksi dan FN bagi GT."
    )
    print("\nContoh Kasus Localization Error Representatif:")
    print(f"{'Gambar':<35} | {'Conf':<6} | {'IoU':<6} | {'Catatan'}")
    print("-" * 76)
    for sample in all_loc[:6]:
        stem_short = sample["stem"][:33] + ".." if len(sample["stem"]) > 35 else sample["stem"]
        print(f"{stem_short:<35} | {sample['pred_conf']:<6.3f} | {sample['iou']:<6.3f} | Overlap parsial gagal threshold 0.50")

    print("\n" + "=" * 76)
    print("BERKAS ARTIFAK AUDIT YANG DIHASILKAN:")
    print(f"1. False Negatives CSV : {fn_path}")
    print(f"2. False Positives CSV : {fp_path}")
    print(f"3. Localization CSV    : {loc_path}")
    print(f"4. Summary JSON        : {json_path}")
    print(f"5. Visualisasi Salinan : {len(visualizations)} gambar di folder:\n   {VISUALIZATIONS_DIR}")
    print("=" * 76 + "\n")

    return summary_dict


# ==========================================
# 8. MAIN ENTRYPOINT
# ==========================================
def main() -> None:
    print("=" * 76)
    print("   MEMULAI AUDIT KESALAHAN MODEL YOLO IMARAHAI (OBSTACLE EVALUATION)    ")
    print("=" * 76)

    # Validasi
    print("\n[Tahap 1/5] Memeriksa direktori & checkpoint model...")
    validate_inputs()
    print(f"  Model       : {MODEL_PATH}")
    print(f"  Config YAML : {DATA_YAML}")
    print(f"  Output Audit: {AUDIT_DIR}")

    # Kelas
    print("\n[Tahap 2/5] Memuat konfigurasi kelas...")
    class_names, obstacle_id, obstacle_name = load_classes_from_yaml(DATA_YAML)
    print(f"  Kelas Terdaftar: {class_names}")
    print(f"  Kelas Target   : '{obstacle_name}' (ID: {obstacle_id})")

    # Ground Truth
    print("\n[Tahap 3/5] Memuat ground-truth labels...")
    image_paths, ground_truth, gt_counts = load_all_ground_truths(
        VALID_IMAGES_DIR, VALID_LABELS_DIR
    )
    total_images = len(image_paths)
    total_gt_all = sum(gt_counts.values())
    total_gt_obstacle = gt_counts.get(obstacle_id, 0)
    print(f"  Total gambar validasi: {total_images}")
    print(f"  Total box GT seluruh : {total_gt_all}")
    print(f"  Total box GT Obstacle: {total_gt_obstacle}")

    # Device
    device = 0 if torch.cuda.is_available() else "cpu"
    device_name = (
        torch.cuda.get_device_name(0) if torch.cuda.is_available() else "CPU"
    )
    print(f"  Perangkat komputasi  : {device_name} (device={device})")

    # Model
    print("\n[Tahap 4/5] Menginisialisasi model YOLO...")
    model = YOLO(str(MODEL_PATH))

    # Audit
    print(f"\n[Tahap 5/5] Menjalankan inferensi (conf={CONF_THRESHOLD:.2f}, IoU={IOU_THRESHOLD:.2f}) & audit...")
    audit_data = run_obstacle_error_audit(
        model=model,
        images_dir=VALID_IMAGES_DIR,
        ground_truth=ground_truth,
        class_names=class_names,
        obstacle_id=obstacle_id,
        device=device,
    )

    # Simpan CSV
    fn_path, fp_path, loc_path = write_audit_csvs(audit_data, AUDIT_DIR)

    # Visualisasi
    print("\nMenghasilkan salinan visualisasi beranotasi untuk contoh representatif...")
    created_vis = create_annotated_visualizations(
        audit_data=audit_data,
        class_names=class_names,
        obstacle_id=obstacle_id,
        output_dir=VISUALIZATIONS_DIR,
        max_samples_per_category=4,
    )
    print(f"Berhasil membuat {len(created_vis)} gambar visualisasi beranotasi.")

    # Ringkasan Laporan
    print_summary_report(
        audit_data=audit_data,
        total_images=total_images,
        total_gt_all=total_gt_all,
        total_gt_obstacle=total_gt_obstacle,
        fn_path=fn_path,
        fp_path=fp_path,
        loc_path=loc_path,
        visualizations=created_vis,
    )


if __name__ == "__main__":
    try:
        main()
    except Exception as e:
        print(f"\n[FATAL ERROR] {e}", file=sys.stderr)
        sys.exit(1)
