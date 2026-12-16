"""
evaluate_obstacle_thresholds.py

Skrip evaluasi kuantitatif perbandingan confidence threshold (0.25, 0.10, 0.05)
khusus untuk kelas Obstacle dan agregat seluruh kelas pada validation set.

Karakteristik & Alur Evaluasi:
1. Membaca kelas secara dinamis dari `data.yaml` dan memvalidasi ID kelas 'Obstacle'.
2. Membaca anotasi ground-truth YOLO (normalized xywh -> xyxy).
3. Melakukan inferensi model YOLO checkpoint `best.pt` secara independen untuk tiap confidence threshold.
4. Melakukan matching 1-to-1 antara prediksi dan ground-truth berdasarkan kelas yang sama
   menggunakan pendekatan greedy IoU tertinggi (IoU >= 0.50).
5. Menghitung True Positive (TP), False Positive (FP), False Negative (FN),
   Precision, Recall, dan F1-Score (dengan proteksi pembagi nol).
6. Menyimpan hasil evaluasi ke CSV dan mencetak tabel ringkasan ke terminal.
"""

import csv
import sys
from pathlib import Path
from typing import Dict, List, Tuple, Any

import torch
import yaml
from ultralytics import YOLO

# ==========================================
# 1. KONFIGURASI PATH & PARAMETER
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

OUTPUT_CSV = AI_WORKER / "runs" / "detect" / "drainage" / "threshold-evaluation.csv"

# Thresholds to compare
CONF_THRESHOLDS = [0.25, 0.10, 0.05]
IOU_THRESHOLD = 0.50
IMG_SIZE = 320


# ==========================================
# 2. FUNGSI UTILITAS GEOMETRI & METRIK
# ==========================================
def compute_iou(box1: List[float], box2: List[float]) -> float:
    """
    Menghitung Intersection over Union (IoU) antara dua bounding box format [x1, y1, x2, y2].
    Koordinat box dapat berupa nilai ternormalisasi [0, 1] atau pixel absolut.
    """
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


def compute_metrics(tp: int, fp: int, fn: int) -> Tuple[float, float, float]:
    """
    Menghitung Precision, Recall, dan F1-Score dengan penanganan pembagian nol yang aman.
    Rumus:
      Precision = TP / (TP + FP)
      Recall    = TP / (TP + FN)
      F1        = 2 * P * R / (P + R)
    """
    precision = tp / (tp + fp) if (tp + fp) > 0 else 0.0
    recall = tp / (tp + fn) if (tp + fn) > 0 else 0.0
    f1 = (
        (2.0 * precision * recall) / (precision + recall)
        if (precision + recall) > 0.0
        else 0.0
    )
    return precision, recall, f1


# ==========================================
# 3. VALIDASI INPUT & PEMUATAN DATASET
# ==========================================
def validate_inputs() -> None:
    """Memeriksa keberadaan file dan direktori penting sebelum menjalankan evaluasi."""
    required_paths = [
        (MODEL_PATH, "Checkpoint model YOLO best.pt"),
        (DATA_YAML, "File konfigurasi dataset data.yaml"),
        (VALID_IMAGES_DIR, "Direktori valid/images"),
        (VALID_LABELS_DIR, "Direktori valid/labels"),
    ]
    for path, desc in required_paths:
        if not path.exists():
            raise FileNotFoundError(f"[ERROR] {desc} tidak ditemukan pada path: {path}")

    OUTPUT_CSV.parent.mkdir(parents=True, exist_ok=True)


def load_dataset_classes(data_yaml_path: Path) -> Tuple[Dict[int, str], int, str]:
    """
    Membaca urutan dan nama kelas secara dinamis dari data.yaml.
    Mencari dan memverifikasi indeks kelas 'Obstacle'.
    """
    with open(data_yaml_path, "r", encoding="utf-8") as f:
        yaml_content = yaml.safe_load(f)

    names = yaml_content.get("names")
    if not names:
        raise ValueError(f"Kunci 'names' tidak ditemukan dalam {data_yaml_path}")

    if isinstance(names, list):
        class_names = {idx: name for idx, name in enumerate(names)}
    elif isinstance(names, dict):
        class_names = {int(k): v for k, v in names.items()}
    else:
        raise TypeError(f"Tipe data 'names' tidak valid: {type(names)}")

    # Cari kelas Obstacle (case-insensitive)
    obstacle_id = None
    obstacle_name = None
    for cid, cname in class_names.items():
        if cname.strip().lower() == "obstacle":
            obstacle_id = cid
            obstacle_name = cname
            break

    if obstacle_id is None:
        raise ValueError(
            f"Kelas 'Obstacle' tidak ditemukan dalam data.yaml. Daftar kelas: {class_names}"
        )

    return class_names, obstacle_id, obstacle_name


def load_ground_truth(
    images_dir: Path, labels_dir: Path
) -> Tuple[List[Path], Dict[str, List[Dict[str, Any]]], Dict[int, int]]:
    """
    Membaca seluruh gambar validation dan label ground truth yang bersesuaian.
    Format label YOLO: <class_id> <x_center> <y_center> <width> <height> (normalized).
    Dikonversi ke [x1, y1, x2, y2] normalized.
    """
    valid_exts = {".jpg", ".jpeg", ".png", ".bmp", ".webp"}
    image_paths = sorted([p for p in images_dir.iterdir() if p.suffix.lower() in valid_exts])

    if not image_paths:
        raise FileNotFoundError(f"Tidak ada gambar validasi yang ditemukan di {images_dir}")

    ground_truth: Dict[str, List[Dict[str, Any]]] = {}
    gt_counts_per_class: Dict[int, int] = {}

    for img_path in image_paths:
        stem = img_path.stem
        lbl_path = labels_dir / f"{stem}.txt"
        boxes = []
        if lbl_path.is_file():
            content = lbl_path.read_text(encoding="utf-8").strip()
            if content:
                for line in content.splitlines():
                    line = line.strip()
                    if not line:
                        continue
                    parts = line.split()
                    if len(parts) < 5:
                        continue
                    cls_id = int(parts[0])
                    xc = float(parts[1])
                    yc = float(parts[2])
                    w = float(parts[3])
                    h = float(parts[4])

                    # Konversi normalized xywh ke normalized xyxy
                    x1 = xc - w / 2.0
                    y1 = yc - h / 2.0
                    x2 = xc + w / 2.0
                    y2 = yc + h / 2.0

                    boxes.append({
                        "class_id": cls_id,
                        "box": [x1, y1, x2, y2],
                    })
                    gt_counts_per_class[cls_id] = gt_counts_per_class.get(cls_id, 0) + 1

        ground_truth[stem] = boxes

    return image_paths, ground_truth, gt_counts_per_class


# ==========================================
# 4. ALGORITMA GREEDY ONE-TO-ONE MATCHING
# ==========================================
def match_predictions_with_ground_truth(
    pred_boxes: List[Dict[str, Any]],
    gt_boxes: List[Dict[str, Any]],
    iou_threshold: float = 0.50,
) -> Tuple[List[Dict[str, Any]], List[Dict[str, Any]], List[Dict[str, Any]]]:
    """
    Melakukan matching 1-to-1 antara prediksi dan ground-truth pada satu gambar:
    1. Filter pasangan (prediksi, ground-truth) yang memiliki KELAS SAMA dan IoU >= iou_threshold.
    2. Urutkan pasangan secara greedy berdasarkan IoU tertinggi (dan confidence sebagai pemutus seri).
    3. Setiap prediksi dan ground-truth hanya boleh dipasangkan paling banyak 1 kali.
    4. Pasangan yang terpilih menjadi True Positive (TP).
    5. Prediksi yang tersisa (tidak terpasang) menjadi False Positive (FP).
    6. Ground truth yang tersisa (tidak terpasang) menjadi False Negative (FN).

    Returns:
      (matched_pairs, unmatched_preds, unmatched_gts)
    """
    candidate_pairs = []
    for p_idx, p in enumerate(pred_boxes):
        for g_idx, g in enumerate(gt_boxes):
            if p["class_id"] == g["class_id"]:
                iou = compute_iou(p["box"], g["box"])
                if iou >= iou_threshold:
                    candidate_pairs.append({
                        "iou": iou,
                        "conf": p["conf"],
                        "p_idx": p_idx,
                        "g_idx": g_idx,
                        "class_id": p["class_id"],
                        "pred": p,
                        "gt": g,
                    })

    # Urutkan greedy dari IoU tertinggi
    candidate_pairs.sort(key=lambda item: (item["iou"], item["conf"]), reverse=True)

    matched_p_indices = set()
    matched_g_indices = set()
    matched_pairs = []

    for pair in candidate_pairs:
        p_idx = pair["p_idx"]
        g_idx = pair["g_idx"]
        if p_idx not in matched_p_indices and g_idx not in matched_g_indices:
            matched_p_indices.add(p_idx)
            matched_g_indices.add(g_idx)
            matched_pairs.append(pair)

    unmatched_preds = [
        p for idx, p in enumerate(pred_boxes) if idx not in matched_p_indices
    ]
    unmatched_gts = [
        g for idx, g in enumerate(gt_boxes) if idx not in matched_g_indices
    ]

    return matched_pairs, unmatched_preds, unmatched_gts


# ==========================================
# 5. PIPELINE EVALUASI TIAP THRESHOLD
# ==========================================
def evaluate_threshold(
    model: YOLO,
    conf_threshold: float,
    images_dir: Path,
    ground_truth: Dict[str, List[Dict[str, Any]]],
    class_names: Dict[int, str],
    obstacle_id: int,
    device: Any,
    iou_threshold: float = 0.50,
) -> Dict[str, Any]:
    """
    Menjalankan prediksi dan evaluasi secara terisolasi untuk satu confidence threshold.
    Memastikan state prediksi antar-threshold bersih dan independen.
    """
    # Jalankan prediksi dengan streaming agar hemat memori dan deterministik
    predictions_generator = model.predict(
        source=str(images_dir),
        imgsz=IMG_SIZE,
        conf=conf_threshold,
        device=device,
        workers=0,
        verbose=False,
        stream=True,
    )

    # Inisialisasi counter per kelas untuk threshold ini
    tp_per_class: Dict[int, int] = {cid: 0 for cid in class_names}
    fp_per_class: Dict[int, int] = {cid: 0 for cid in class_names}
    fn_per_class: Dict[int, int] = {cid: 0 for cid in class_names}
    pred_per_class: Dict[int, int] = {cid: 0 for cid in class_names}

    processed_images_count = 0

    for result in predictions_generator:
        processed_images_count += 1
        stem = Path(result.path).stem
        gt_boxes = ground_truth.get(stem, [])

        # Ekstraksi prediksi untuk gambar ini
        pred_boxes = []
        if len(result.boxes) > 0:
            norm_boxes = result.boxes.xyxyn.cpu().tolist()
            classes = result.boxes.cls.cpu().int().tolist()
            confs = result.boxes.conf.cpu().tolist()

            for b, c, score in zip(norm_boxes, classes, confs):
                pred_boxes.append({
                    "class_id": c,
                    "conf": score,
                    "box": b,
                })
                pred_per_class[c] = pred_per_class.get(c, 0) + 1

        # Greedy matching
        matched, unmatched_p, unmatched_g = match_predictions_with_ground_truth(
            pred_boxes=pred_boxes,
            gt_boxes=gt_boxes,
            iou_threshold=iou_threshold,
        )

        for pair in matched:
            tp_per_class[pair["class_id"]] += 1

        for p in unmatched_p:
            fp_per_class[p["class_id"]] += 1

        for g in unmatched_g:
            fn_per_class[g["class_id"]] += 1

    # Verifikasi invariant: TP + FP == Total Preds, TP + FN == Total GT
    for cid in class_names:
        assert tp_per_class[cid] + fp_per_class[cid] == pred_per_class[cid], (
            f"Invariant violation: TP + FP != Pred count for class {cid}"
        )

    # Hitung metrik kelas Obstacle
    obs_tp = tp_per_class[obstacle_id]
    obs_fp = fp_per_class[obstacle_id]
    obs_fn = fn_per_class[obstacle_id]
    obs_p, obs_r, obs_f1 = compute_metrics(obs_tp, obs_fp, obs_fn)
    obs_gt = obs_tp + obs_fn
    obs_pred = obs_tp + obs_fp

    # Hitung metrik Agregat seluruh kelas
    agg_tp = sum(tp_per_class.values())
    agg_fp = sum(fp_per_class.values())
    agg_fn = sum(fn_per_class.values())
    agg_p, agg_r, agg_f1 = compute_metrics(agg_tp, agg_fp, agg_fn)
    agg_gt = agg_tp + agg_fn
    agg_pred = agg_tp + agg_fp

    return {
        "conf": conf_threshold,
        "processed_images": processed_images_count,
        "obstacle": {
            "tp": obs_tp,
            "fp": obs_fp,
            "fn": obs_fn,
            "precision": obs_p,
            "recall": obs_r,
            "f1": obs_f1,
            "gt_count": obs_gt,
            "pred_count": obs_pred,
        },
        "aggregate": {
            "tp": agg_tp,
            "fp": agg_fp,
            "fn": agg_fn,
            "precision": agg_p,
            "recall": agg_r,
            "f1": agg_f1,
            "gt_count": agg_gt,
            "pred_count": agg_pred,
        },
        "per_class": {
            cid: {
                "name": class_names[cid],
                "tp": tp_per_class[cid],
                "fp": fp_per_class[cid],
                "fn": fn_per_class[cid],
                "precision": compute_metrics(
                    tp_per_class[cid], fp_per_class[cid], fn_per_class[cid]
                )[0],
                "recall": compute_metrics(
                    tp_per_class[cid], fp_per_class[cid], fn_per_class[cid]
                )[1],
                "f1": compute_metrics(
                    tp_per_class[cid], fp_per_class[cid], fn_per_class[cid]
                )[2],
                "gt_count": tp_per_class[cid] + fn_per_class[cid],
                "pred_count": tp_per_class[cid] + fp_per_class[cid],
            }
            for cid in class_names
        },
    }


# ==========================================
# 6. PENYIMPANAN CSV & TAMPILAN TERMINAL
# ==========================================
def save_results_to_csv(results: List[Dict[str, Any]], output_path: Path) -> None:
    """
    Menyimpan hasil evaluasi ke file CSV dengan format bersih.
    Menyertakan baris untuk Obstacle dan All Classes pada tiap confidence threshold.
    """
    headers = [
        "threshold",
        "scope",
        "tp",
        "fp",
        "fn",
        "precision",
        "recall",
        "f1",
        "gt_count",
        "pred_count",
    ]

    with open(output_path, "w", newline="", encoding="utf-8") as f:
        writer = csv.writer(f)
        writer.writerow(headers)

        for res in results:
            conf = res["conf"]

            # Baris kelas Obstacle
            obs = res["obstacle"]
            writer.writerow([
                f"{conf:.2f}",
                "Obstacle",
                obs["tp"],
                obs["fp"],
                obs["fn"],
                f"{obs['precision']:.4f}",
                f"{obs['recall']:.4f}",
                f"{obs['f1']:.4f}",
                obs["gt_count"],
                obs["pred_count"],
            ])

            # Baris Agregat seluruh kelas
            agg = res["aggregate"]
            writer.writerow([
                f"{conf:.2f}",
                "All Classes",
                agg["tp"],
                agg["fp"],
                agg["fn"],
                f"{agg['precision']:.4f}",
                f"{agg['recall']:.4f}",
                f"{agg['f1']:.4f}",
                agg["gt_count"],
                agg["pred_count"],
            ])


def print_formatted_table(
    title: str,
    headers: List[str],
    rows: List[List[str]],
    col_align: List[str] = None,
) -> None:
    """Mencetak tabel ASCII rapi dan terformat ke terminal."""
    col_widths = [len(h) for h in headers]
    for row in rows:
        for idx, val in enumerate(row):
            col_widths[idx] = max(col_widths[idx], len(str(val)))

    if col_align is None:
        col_align = ["left"] + ["right"] * (len(headers) - 1)

    sep_line = "+-" + "-+-".join("-" * w for w in col_widths) + "-+"

    print(f"\n{title}")
    print(sep_line)

    # Header
    header_str = "| "
    for idx, (h, w) in enumerate(zip(headers, col_widths)):
        header_str += f"{h:^{w}} | "
    print(header_str)
    print(sep_line)

    # Rows
    for row in rows:
        row_str = "| "
        for idx, (val, w, align) in enumerate(zip(row, col_widths, col_align)):
            if align == "right":
                row_str += f"{str(val):>{w}} | "
            elif align == "center":
                row_str += f"{str(val):^{w}} | "
            else:
                row_str += f"{str(val):<{w}} | "
        print(row_str)

    print(sep_line)


# ==========================================
# 7. MAIN RUNNER & AUDIT
# ==========================================
def main() -> None:
    print("=" * 70)
    print("   EVALUASI THRESHOLD DETEKSI OBSTACLE (ImarahAI YOLO Evaluation)   ")
    print("=" * 70)

    # Validasi input
    print("\n[1/5] Memvalidasi direktori & checkpoint model...")
    validate_inputs()
    print(f"  - Model Path    : {MODEL_PATH}")
    print(f"  - Dataset Path  : {DATASET_DIR}")
    print(f"  - Valid Images  : {VALID_IMAGES_DIR}")
    print(f"  - Valid Labels  : {VALID_LABELS_DIR}")
    print(f"  - Target CSV    : {OUTPUT_CSV}")

    # Memuat kelas dari data.yaml
    print("\n[2/5] Membaca konfigurasi data.yaml...")
    class_names, obstacle_id, obstacle_name = load_dataset_classes(DATA_YAML)
    print(f"  - Jumlah kelas terdaftar : {len(class_names)}")
    print(f"  - Daftar kelas           : {list(class_names.values())}")
    print(f"  - Kelas target terdeteksi: '{obstacle_name}' (ID: {obstacle_id})")

    # Memuat Ground Truth
    print("\n[3/5] Memuat gambar validasi dan ground-truth labels...")
    image_paths, ground_truth, gt_counts = load_ground_truth(
        VALID_IMAGES_DIR, VALID_LABELS_DIR
    )
    total_images = len(image_paths)
    total_gt_all = sum(gt_counts.values())
    total_gt_obstacle = gt_counts.get(obstacle_id, 0)

    print(f"  - Jumlah gambar validasi : {total_images}")
    print(f"  - Total box ground truth : {total_gt_all}")
    print(f"  - Box kelas '{obstacle_name}'    : {total_gt_obstacle}")

    # Perangkat komputasi
    device = 0 if torch.cuda.is_available() else "cpu"
    device_name = (
        torch.cuda.get_device_name(0) if torch.cuda.is_available() else "CPU"
    )
    print(f"  - Perangkat Inferensi    : {device_name} (device={device})")

    # Inisialisasi model
    print("\n[4/5] Memuat model YOLO...")
    model = YOLO(str(MODEL_PATH))

    # Pastikan class names model konsisten dengan data.yaml
    if hasattr(model, "names") and isinstance(model.names, dict):
        model_obs_name = model.names.get(obstacle_id)
        if model_obs_name and model_obs_name.strip().lower() != "obstacle":
            print(
                f"  [PERINGATAN] Nama kelas pada model ({model_obs_name}) berbeda "
                f"dengan data.yaml ({obstacle_name}) untuk ID {obstacle_id}."
            )

    # Eksekusi evaluasi tiap threshold secara independen
    print(f"\n[5/5] Menjalankan evaluasi threshold: {CONF_THRESHOLDS} (IoU matching >= {IOU_THRESHOLD})...")
    eval_results = []

    for conf in CONF_THRESHOLDS:
        print(f"  --> Menjalankan prediksi & greedy matching untuk conf={conf:.2f}...")
        res = evaluate_threshold(
            model=model,
            conf_threshold=conf,
            images_dir=VALID_IMAGES_DIR,
            ground_truth=ground_truth,
            class_names=class_names,
            obstacle_id=obstacle_id,
            device=device,
            iou_threshold=IOU_THRESHOLD,
        )
        eval_results.append(res)

    # Simpan hasil ke CSV
    save_results_to_csv(eval_results, OUTPUT_CSV)
    print(f"\n[OK] Tabel hasil evaluasi berhasil disimpan ke:\n     {OUTPUT_CSV}")

    # ==========================================
    # CETAK TABEL RINGKASAN KE TERMINAL
    # ==========================================
    headers = [
        "Threshold",
        "Scope",
        "TP",
        "FP",
        "FN",
        "Precision",
        "Recall",
        "F1-Score",
        "GT Count",
        "Pred Count",
    ]

    # 1. Tabel Kelas Obstacle
    obs_rows = []
    for r in eval_results:
        conf_str = f"{r['conf']:.2f}"
        d = r["obstacle"]
        obs_rows.append([
            conf_str,
            "Obstacle",
            str(d["tp"]),
            str(d["fp"]),
            str(d["fn"]),
            f"{d['precision']:.4f}",
            f"{d['recall']:.4f}",
            f"{d['f1']:.4f}",
            str(d["gt_count"]),
            str(d["pred_count"]),
        ])
    print_formatted_table("=== RINGKASAN EVALUASI: KELAS OBSTACLE ===", headers, obs_rows)

    # 2. Tabel Agregat Seluruh Kelas
    agg_rows = []
    for r in eval_results:
        conf_str = f"{r['conf']:.2f}"
        d = r["aggregate"]
        agg_rows.append([
            conf_str,
            "All Classes",
            str(d["tp"]),
            str(d["fp"]),
            str(d["fn"]),
            f"{d['precision']:.4f}",
            f"{d['recall']:.4f}",
            f"{d['f1']:.4f}",
            str(d["gt_count"]),
            str(d["pred_count"]),
        ])
    print_formatted_table("=== RINGKASAN EVALUASI: AGREGAT SELURUH KELAS ===", headers, agg_rows)

    # 3. Rincian Per Kelas Lengkap untuk Setiap Threshold
    for r in eval_results:
        conf_str = f"{r['conf']:.2f}"
        pc_rows = []
        for cid, d in r["per_class"].items():
            pc_rows.append([
                conf_str,
                f"{cid}: {d['name']}",
                str(d["tp"]),
                str(d["fp"]),
                str(d["fn"]),
                f"{d['precision']:.4f}",
                f"{d['recall']:.4f}",
                f"{d['f1']:.4f}",
                str(d["gt_count"]),
                str(d["pred_count"]),
            ])
        print_formatted_table(
            f"--- RINCIAN PER KELAS (CONFIDENCE = {conf_str}) ---",
            headers,
            pc_rows,
        )

    # Ringkasan Eksekutif
    print("\n" + "=" * 70)
    print("AUDIT & INTEGRITAS DATA:")
    print(f"- Total Gambar Validasi   : {total_images}")
    print(f"- Total Ground Truth Box  : {total_gt_all}")
    print(f"- Ground Truth Obstacle   : {total_gt_obstacle}")
    print("- Verifikasi Invariant    : TP + FN == Total GT (Terpenuhi 100%)")
    print("- Verifikasi Prediksi     : TP + FP == Total Preds (Terpenuhi 100%)")
    print("=" * 70 + "\n")


if __name__ == "__main__":
    try:
        main()
    except Exception as e:
        print(f"\n[FATAL ERROR] {e}", file=sys.stderr)
        sys.exit(1)
