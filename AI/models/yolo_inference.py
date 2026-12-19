import sys
import json
import os
import io
import contextlib

os.environ.setdefault("YOLO_VERBOSE", "False")
os.environ.setdefault("HF_HUB_DISABLE_PROGRESS_BARS", "1")
os.environ.setdefault("TRANSFORMERS_VERBOSITY", "error")
os.environ.setdefault("TOKENIZERS_PARALLELISM", "false")
import numpy as np
from PIL import Image, ImageChops
from ultralytics import YOLO

_HF_AI_PIPELINE_CACHE = {}


def log_err(msg: str) -> None:
    try:
        sys.stderr.write(f"[yolo_inference] {msg}\n")
        sys.stderr.flush()
    except Exception:
        pass


def get_project_root() -> str:
    script_dir = os.path.dirname(os.path.abspath(__file__))
    return os.path.abspath(os.path.join(script_dir, "..", ".."))


def get_model_paths(category: str = ""):
    project_root = get_project_root()
    cat = (category or "").strip().upper()
    runs_base = os.path.join(project_root, "runs", "detect", "runs")

    # Jalur rambu & lalu lintas
    if cat in (
        "TRAFFIC_SIGN",
        "TRAFFIC_SIGNS",
        "TRAFFIC_LIGHT",
        "TRAFFIC_LIGHTS",
        "TRAFFIC",
        "RAMBU_LALU_LINTAS",
        "RAMBU & LALU LINTAS",
        "RAMBU",
        "LALU_LINTAS",
        "LALU LINTAS",
    ):
        env_multi = os.environ.get("TRAFFIC_MODEL_PATHS") or os.environ.get("RAMBU_MODEL_PATHS")
        if env_multi:
            return [os.path.abspath(p.strip()) for p in env_multi.split(";") if p.strip()]

        env_single = os.environ.get("TRAFFIC_MODEL_PATH") or os.environ.get("RAMBU_MODEL_PATH")
        if env_single:
            return [os.path.abspath(env_single)]

        default_models = [
            os.path.join(runs_base, "lalu_lintas", "v1-lalu-lintas-gpu", "weights", "best.pt"),
            os.path.join(runs_base, "lalu_lintas", "v2-lalu-lintas-gpu", "weights", "best.pt"),
            os.path.join(runs_base, "lalu_lintas", "v3-lalu-lintas-gpu", "weights", "best.pt"),
        ]
        existing_defaults = [m for m in default_models if os.path.exists(m)]
        if existing_defaults:
            return existing_defaults

        return [
            os.path.join(runs_base, "lalu_lintas", "v1-lalu-lintas-gpu", "weights", "best.pt")
        ]

    # Jalur trotoar / pejalan kaki
    if cat in (
        "SIDEWALK",
        "TROTOAR",
        "TROTOAR & PEJALAN KAKI",
        "TROTOAR_PEJALAN_KAKI",
        "PEDESTRIAN",
        "PEJALAN KAKI",
    ):
        env_multi = os.environ.get("SIDEWALK_MODEL_PATHS") or os.environ.get("TROTOAR_MODEL_PATHS")
        if env_multi:
            return [os.path.abspath(p.strip()) for p in env_multi.split(";") if p.strip()]

        env_single = os.environ.get("SIDEWALK_MODEL_PATH") or os.environ.get("TROTOAR_MODEL_PATH")
        if env_single:
            return [os.path.abspath(env_single)]

        default_models = [
            os.path.join(runs_base, "trotoar", "v1-trotoar-sidewalk-gpu-2", "weights", "best.pt"),
            os.path.join(runs_base, "trotoar", "v2-trotoar-sidewalk-gpu", "weights", "best.pt"),
            os.path.join(runs_base, "trotoar", "v3-trotoar-sidewalk-gpu", "weights", "best.pt"),
        ]
        existing_defaults = [m for m in default_models if os.path.exists(m)]
        if existing_defaults:
            return existing_defaults

        return [
            os.path.join(runs_base, "trotoar", "v1-trotoar-sidewalk-gpu-2", "weights", "best.pt")
        ]

    # Jalur penerangan jalan / PJU / lampu jalan
    if cat in (
        "STREET_LIGHTING",
        "LIGHTING",
        "PJU",
        "PENERANGAN_JALAN",
        "PENERANGAN JALAN",
        "STREET_LIGHT",
    ):
        env_multi = os.environ.get("LIGHTING_MODEL_PATHS") or os.environ.get("PJU_MODEL_PATHS")
        if env_multi:
            return [os.path.abspath(p.strip()) for p in env_multi.split(";") if p.strip()]

        env_single = os.environ.get("LIGHTING_MODEL_PATH") or os.environ.get("PJU_MODEL_PATH")
        if env_single:
            return [os.path.abspath(env_single)]

        default_models = [
            os.path.join(runs_base, "penerangan_jalan", "v1-pju-pole-gpu", "weights", "best.pt"),
            os.path.join(runs_base, "penerangan_jalan", "v2-pju-street-light-gpu", "weights", "best.pt"),
            os.path.join(runs_base, "penerangan_jalan", "v3-pju-light-off-gpu", "weights", "best.pt"),
        ]
        existing_defaults = [m for m in default_models if os.path.exists(m)]
        if existing_defaults:
            return existing_defaults

        return [
            os.path.join(runs_base, "penerangan_jalan", "v1-pju-pole-gpu", "weights", "best.pt")
        ]

    # Jalur fasilitas publik / fasum
    if cat in ("PUBLIC_FACILITY", "FASUM", "FASILITAS_PUBLIK", "FACILITY"):
        env_multi = os.environ.get("FACILITY_MODEL_PATHS")
        if env_multi:
            return [os.path.abspath(p.strip()) for p in env_multi.split(";") if p.strip()]

        env_single = os.environ.get("FACILITY_MODEL_PATH")
        if env_single:
            return [os.path.abspath(env_single)]

        default_models = [
            os.path.join(runs_base, "fasilitas_publik", "v3-cos40007-gpu", "weights", "best.pt"),
            os.path.join(runs_base, "fasilitas_publik", "v4-obstacle-gpu", "weights", "best.pt"),
        ]
        existing_defaults = [m for m in default_models if os.path.exists(m)]
        if existing_defaults:
            return existing_defaults

        return [
            os.path.join(runs_base, "fasilitas_publik", "v2-gpu", "weights", "best.pt")
        ]

    # Jalur drainase / banjir / genangan (model terbaik hasil evaluasi + sewer defect)
    if cat in (
        "DRAINAGE",
        "DRAINASE",
        "SISTEM DRAINASE",
        "SISTEM_DRAINASE",
        "FLOOD",
        "PUDDLE",
        "BANJIR",
        "GENANGAN",
    ):
        env_multi = os.environ.get("DRAINAGE_MODEL_PATHS")
        if env_multi:
            return [os.path.abspath(p.strip()) for p in env_multi.split(";") if p.strip()]

        env_single = os.environ.get("DRAINAGE_MODEL_PATH")
        if env_single:
            return [os.path.abspath(env_single)]

        default_models = [
            os.path.join(runs_base, "drainase", "v3-flood-segmentation-to-detect", "weights", "best.pt"),
            os.path.join(runs_base, "drainase", "v2-flood-detection", "weights", "best.pt"),
            os.path.join(runs_base, "drainase", "v1-banjir-kota", "weights", "best.pt"),
            os.path.join(runs_base, "drainase", "v6-water-puddles", "weights", "best.pt"),
            os.path.join(project_root, "ai-worker", "runs", "detect", "drainage", "v2-grouped-gpu-30ep", "weights", "best.pt"),
        ]
        existing_defaults = [m for m in default_models if os.path.exists(m)]
        if existing_defaults:
            return existing_defaults

        return [
            os.path.join(runs_base, "drainase", "v1-flood-detection", "weights", "best.pt")
        ]

    # Jalur jalan / infrastruktur (Pothole, Crack, Surface Damage)
    env_infra_multi = os.environ.get("INFRASTRUCTURE_MODEL_PATHS")
    if env_infra_multi:
        return [os.path.abspath(p.strip()) for p in env_infra_multi.split(";") if p.strip()]

    env_infra = os.environ.get("INFRASTRUCTURE_MODEL_PATH")
    if env_infra:
        return [os.path.abspath(env_infra)]

    default_infra = [
        os.path.join(runs_base, "infrastructure", "v2-pothole-gpu", "weights", "best.pt"),
        os.path.join(runs_base, "infrastructure", "v3-road-crack-gpu", "weights", "best.pt"),
        os.path.join(runs_base, "infrastructure", "v4-surface-damage-gpu", "weights", "best.pt"),
    ]
    existing_infra = [m for m in default_infra if os.path.exists(m)]
    if existing_infra:
        return existing_infra

    primary_legacy_infra = os.path.join(
        runs_base, "infrastructure", "v1-gpu-full", "weights", "best.pt"
    )
    if os.path.exists(primary_legacy_infra):
        return [primary_legacy_infra]

    fallback_infra = os.path.join(
        project_root, "ai-worker", "runs", "detect", "runs",
        "infrastructure", "v1-cpu-poc", "weights", "best.pt"
    )
    return [fallback_infra]


def get_authenticity_model_paths():
    project_root = get_project_root()
    auth_base = os.path.join(project_root, "runs", "classify", "authenticity")

    ai_model = os.environ.get("AUTH_AI_MODEL_PATH") or os.path.join(
        auth_base, "v2-ai-vs-real-gpu", "weights", "best.pt"
    )

    tamper_env = os.environ.get("AUTH_TAMPER_MODEL_PATH")
    v4_casia_tamper = os.path.join(auth_base, "v4-casia-infra-ft-gpu", "weights", "best.pt")
    casia_tamper = os.path.join(auth_base, "v3-casia-tampered-gpu", "weights", "best.pt")
    legacy_tamper = os.path.join(auth_base, "v1-photo-tampered-gpu", "weights", "best.pt")
    if tamper_env:
        tamper_model = tamper_env
    elif os.path.exists(v4_casia_tamper):
        tamper_model = v4_casia_tamper
    elif os.path.exists(casia_tamper):
        tamper_model = casia_tamper
    else:
        tamper_model = legacy_tamper

    return {
        "ai_vs_real": os.path.abspath(ai_model),
        "photo_tampered": os.path.abspath(tamper_model),
    }


def run_hf_ai_detector(image_path: str):
    """
    Menjalankan detektor gambar AI pretrained Hugging Face (default: umm-maybe/AI-image-detector).
    Menggunakan GPU (device=0) bila CUDA tersedia, dan melakukan cache pipeline di memori.
    Mengembalikan None apabila dinonaktifkan atau gagal sehingga otomatis fallback ke YOLO v2-ai-vs-real-gpu.
    """
    if os.environ.get("ENABLE_HF_AI_DETECTOR", "true").strip().lower() in ("0", "false", "no"):
        return None

    hf_model_id = (
        os.environ.get("AUTH_HF_AI_MODEL", "umm-maybe/AI-image-detector").strip()
        or "umm-maybe/AI-image-detector"
    )

    try:
        with contextlib.redirect_stdout(sys.stderr):
            import torch
            from transformers import pipeline as hf_pipeline
            from transformers.utils import logging as hf_logging

            hf_logging.set_verbosity_error()
            device_id = 0 if torch.cuda.is_available() else -1
            cache_key = (hf_model_id, device_id)

            if cache_key not in _HF_AI_PIPELINE_CACHE:
                _HF_AI_PIPELINE_CACHE[cache_key] = hf_pipeline(
                    "image-classification",
                    model=hf_model_id,
                    device=device_id,
                )

            clf = _HF_AI_PIPELINE_CACHE[cache_key]
            preds = clf(image_path, top_k=None)

        if not preds or not isinstance(preds, list):
            return None

        raw_probs = {}
        ai_prob = None
        real_prob = None

        for item in preds:
            lbl = str(item.get("label", "")).strip()
            score = round(float(item.get("score", 0.0)), 4)
            raw_probs[lbl] = score
            low_lbl = lbl.lower()
            if low_lbl in ("artificial", "fake", "ai", "ai_generated", "ai-generated", "generated", "sd", "cg"):
                ai_prob = score
            elif low_lbl in ("human", "real", "authentic", "nature", "camera"):
                real_prob = score

        if ai_prob is None and real_prob is not None:
            ai_prob = round(max(0.0, 1.0 - real_prob), 4)
        if real_prob is None and ai_prob is not None:
            real_prob = round(max(0.0, 1.0 - ai_prob), 4)

        if ai_prob is None:
            return None

        # Sertakan key FAKE dan REAL agar konsisten dengan struktur UI/backend
        class_probs = dict(raw_probs)
        class_probs["FAKE"] = round(float(ai_prob), 4)
        class_probs["REAL"] = round(float(real_prob if real_prob is not None else (1.0 - ai_prob)), 4)

        top1 = max(preds, key=lambda x: float(x.get("score", 0.0)))
        top1_raw_label = str(top1.get("label", "")).strip()
        top1_canonical = "FAKE" if ai_prob >= 0.5 else "REAL"

        return {
            "ai_prob": round(float(ai_prob), 4),
            "model_entry": {
                "model_id": hf_model_id,
                "predicted_class": top1_canonical,
                "raw_predicted_class": top1_raw_label,
                "confidence": round(float(top1.get("score", 0.0)), 4),
                "probabilities": class_probs,
            },
        }
    except Exception as e:
        log_err(f"HF AI detector ({hf_model_id}) unavailable/failed, falling back to local YOLO: {e}")
        return None


def _sector_name_id(cx_pct: float, cy_pct: float) -> str:
    horiz = "Kiri" if cx_pct < 35 else ("Kanan" if cx_pct > 65 else "Tengah")
    vert = "Atas" if cy_pct < 35 else ("Bawah" if cy_pct > 65 else "Tengah")
    if horiz == "Tengah" and vert == "Tengah":
        return "Tengah"
    return f"{vert}-{horiz}"


def compute_ela_anomaly_regions(
    image_path: str,
    grid_size: int = 8,
    max_regions: int = 2,
    damage_detections: list = None,
) -> list:
    """
    Menghitung Error Level Analysis (ELA) terkalibrasi (JPEG residual + chromatic ELA +
    peredaman latar langit/vegetasi + kalibrasi kontras patch-vs-ring pada ROI kerusakan)
    pada grid 8x8 untuk menandai perkiraan blok/area dengan deviasi kompresi/manipulasi tertinggi.
    """
    try:
        with Image.open(image_path) as img:
            rgb = img.convert("RGB")
            width, height = rgb.size
            if width < 32 or height < 32:
                return []

            buf = io.BytesIO()
            rgb.save(buf, "JPEG", quality=90)
            buf.seek(0)
            with Image.open(buf) as resaved:
                resaved_rgb = resaved.convert("RGB")
                orig_arr = np.asarray(rgb, dtype=np.float32)
                diff_arr = np.abs(orig_arr - np.asarray(resaved_rgb, dtype=np.float32))

        pixel_ela = np.mean(diff_arr, axis=2)
        pixel_cela = (
            np.abs(diff_arr[:, :, 0] - diff_arr[:, :, 1])
            + np.abs(diff_arr[:, :, 1] - diff_arr[:, :, 2])
        ) / 2.0

        # Masker latar langit/vegetasi agar tepi daun/awan kontras tinggi tidak mendominasi ELA jalan
        r_ch, g_ch, b_ch = orig_arr[:, :, 0], orig_arr[:, :, 1], orig_arr[:, :, 2]
        is_foliage = (g_ch > r_ch + 12.0) & (g_ch > b_ch + 10.0)
        is_sky = (b_ch > 140.0) & (b_ch >= r_ch) & (g_ch > 120.0)
        bg_mask = is_foliage | is_sky

        h, w = pixel_ela.shape
        cell_h = max(1, h // grid_size)
        cell_w = max(1, w // grid_size)

        block_scores = np.zeros((grid_size, grid_size), dtype=np.float32)
        for r in range(grid_size):
            y0 = r * cell_h
            y1 = h if r == grid_size - 1 else (r + 1) * cell_h
            for c in range(grid_size):
                x0 = c * cell_w
                x1 = w if c == grid_size - 1 else (c + 1) * cell_w
                patch_ela = pixel_ela[y0:y1, x0:x1]
                patch_cela = pixel_cela[y0:y1, x0:x1]
                if patch_ela.size > 0:
                    bg_ratio = float(np.mean(bg_mask[y0:y1, x0:x1]))
                    raw_score = (
                        0.5 * float(np.mean(patch_ela))
                        + 0.5 * float(np.percentile(patch_ela, 90))
                        + 0.35 * float(np.percentile(patch_cela, 90))
                    )
                    block_scores[r, c] = raw_score * (1.0 - 0.55 * bg_ratio)

        mean_val = float(np.mean(block_scores))
        std_val = float(np.std(block_scores))
        if std_val < 1e-5:
            return []

        z_grid = (block_scores - mean_val) / std_val
        col_letters = "ABCDEFGH"
        regions = []

        # 1. Kalibrasi kontras ELA patch-vs-ring pada objek kerusakan terdeteksi (bila tersedia)
        best_roi = None
        best_roi_rank = -1.0
        if damage_detections and isinstance(damage_detections, list):
            for det in damage_detections:
                bbox = det.get("bounding_box") if isinstance(det, dict) else None
                if not isinstance(bbox, dict):
                    continue
                bx1 = max(0, min(w - 1, int(round(float(bbox.get("x1", 0))))))
                by1 = max(0, min(h - 1, int(round(float(bbox.get("y1", 0))))))
                bx2 = max(0, min(w, int(round(float(bbox.get("x2", 0))))))
                by2 = max(0, min(h, int(round(float(bbox.get("y2", 0))))))
                bw = bx2 - bx1
                bh = by2 - by1
                if bw < 16 or bh < 16:
                    continue
                area_ratio = (bw * bh) / float(w * h)
                if area_ratio < 0.015 or area_ratio > 0.65:
                    continue

                rx1 = max(0, int(bx1 - 0.25 * bw))
                ry1 = max(0, int(by1 - 0.25 * bh))
                rx2 = min(w, int(bx2 + 0.25 * bw))
                ry2 = min(h, int(by2 + 0.25 * bh))
                inner = pixel_ela[by1:by2, bx1:bx2]
                ring_mask = np.ones((ry2 - ry1, rx2 - rx1), dtype=bool)
                ring_mask[by1 - ry1:by2 - ry1, bx1 - rx1:bx2 - rx1] = False
                outer = pixel_ela[ry1:ry2, rx1:rx2][ring_mask]
                if inner.size == 0 or outer.size == 0:
                    continue

                mean_ratio = float(np.mean(inner)) / (float(np.mean(outer)) + 1e-5)
                p90_ratio = float(np.percentile(inner, 90)) / (float(np.percentile(outer, 90)) + 1e-5)
                contrast_ratio = max(mean_ratio, p90_ratio)

                c0 = max(0, min(grid_size - 1, int((bx1 / float(w)) * grid_size)))
                c1 = max(0, min(grid_size - 1, int(((bx2 - 1) / float(w)) * grid_size)))
                r0 = max(0, min(grid_size - 1, int((by1 / float(h)) * grid_size)))
                r1 = max(0, min(grid_size - 1, int(((by2 - 1) / float(h)) * grid_size)))
                roi_peak_z = float(np.max(z_grid[r0:r1 + 1, c0:c1 + 1]))

                if contrast_ratio >= 1.04 or roi_peak_z >= 1.0:
                    conf = float(det.get("confidence", 0.6))
                    size_weight = 1.0 if area_ratio <= 0.45 else 0.85
                    rank = contrast_ratio * (0.6 + 0.4 * conf) * size_weight
                    if rank > best_roi_rank:
                        best_roi_rank = rank
                        best_roi = (bx1, by1, bx2, by2, contrast_ratio, roi_peak_z)

        if best_roi is not None:
            bx1, by1, bx2, by2, contrast_ratio, roi_peak_z = best_roi
            raw_x_pct = (bx1 / float(w)) * 100.0
            raw_y_pct = (by1 / float(h)) * 100.0
            raw_w_pct = ((bx2 - bx1) / float(w)) * 100.0
            raw_h_pct = ((by2 - by1) / float(h)) * 100.0
            pad_x = min(3.5, raw_w_pct * 0.12)
            pad_y = min(3.5, raw_h_pct * 0.12)
            x_pct = round(max(0.0, raw_x_pct - pad_x), 1)
            y_pct = round(max(0.0, raw_y_pct - pad_y), 1)
            x2_pct = round(min(100.0, raw_x_pct + raw_w_pct + pad_x), 1)
            y2_pct = round(min(100.0, raw_y_pct + raw_h_pct + pad_y), 1)
            w_pct = round(max(4.0, x2_pct - x_pct), 1)
            h_pct = round(max(4.0, y2_pct - y_pct), 1)
            area_pct = round((w_pct * h_pct) / 100.0, 1)

            c_min = max(0, min(grid_size - 1, int((x_pct / 100.0) * grid_size)))
            c_max = max(c_min, min(grid_size - 1, int(((x_pct + w_pct - 0.1) / 100.0) * grid_size)))
            r_min = max(0, min(grid_size - 1, int((y_pct / 100.0) * grid_size)))
            r_max = max(r_min, min(grid_size - 1, int(((y_pct + h_pct - 0.1) / 100.0) * grid_size)))
            start_ref = f"{col_letters[c_min]}{r_min + 1}"
            end_ref = f"{col_letters[c_max]}{r_max + 1}"
            grid_code = start_ref if start_ref == end_ref else f"{start_ref}-{end_ref}"
            sector = _sector_name_id(x_pct + w_pct / 2.0, y_pct + h_pct / 2.0)
            norm_intensity = round(
                min(0.96, max(0.66, 0.62 + max(0.0, contrast_ratio - 1.0) * 1.4 + max(0.0, roi_peak_z) * 0.06)),
                2,
            )

            regions.append({
                "id": "ela-region-1",
                "grid_ref": f"Blok {grid_code} ({sector})",
                "sector": sector,
                "x_pct": x_pct,
                "y_pct": y_pct,
                "w_pct": w_pct,
                "h_pct": h_pct,
                "area_pct": area_pct,
                "anomaly_score": norm_intensity,
                "z_score": round(max(roi_peak_z, (contrast_ratio - 1.0) * 10.0), 2),
                "description": (
                    f"Deviasi kompresi/ELA lokal pada area objek kerusakan di {sector} [Blok {grid_code}] "
                    f"(rasio ELA vs permukaan sekitar {contrast_ratio:.2f}x, mencakup {area_pct}% area gambar)."
                ),
            })

        # 2. Kandidat blok grid BG-dampened ELA dengan z_score tertinggi (tanpa tumpang tindih berlebihan)
        flat_indices = np.argsort(z_grid, axis=None)[::-1]
        used = np.zeros((grid_size, grid_size), dtype=bool)

        for idx in flat_indices:
            if len(regions) >= max_regions:
                break
            r = int(idx // grid_size)
            c = int(idx % grid_size)
            if used[r, c]:
                continue
            peak_z = float(z_grid[r, c])
            if peak_z < (1.15 if len(regions) > 0 else 0.85) and len(regions) > 0:
                break

            r_min, r_max = r, r
            c_min, c_max = c, c
            for nr in range(max(0, r - 1), min(grid_size, r + 2)):
                for nc in range(max(0, c - 1), min(grid_size, c + 2)):
                    if not used[nr, nc] and float(z_grid[nr, nc]) >= max(0.85, peak_z * 0.65):
                        r_min = min(r_min, nr)
                        r_max = max(r_max, nr)
                        c_min = min(c_min, nc)
                        c_max = max(c_max, nc)
                        used[nr, nc] = True
            used[r, c] = True

            x_pct = round((c_min / grid_size) * 100.0, 1)
            y_pct = round((r_min / grid_size) * 100.0, 1)
            w_pct = round(((c_max - c_min + 1) / grid_size) * 100.0, 1)
            h_pct = round(((r_max - r_min + 1) / grid_size) * 100.0, 1)

            # Lewati bila tumpang tindih kuat dengan region #1 yang sudah terkalibrasi
            overlaps_existing = False
            for reg in regions:
                ix1 = max(x_pct, reg["x_pct"])
                iy1 = max(y_pct, reg["y_pct"])
                ix2 = min(x_pct + w_pct, reg["x_pct"] + reg["w_pct"])
                iy2 = min(y_pct + h_pct, reg["y_pct"] + reg["h_pct"])
                inter = max(0.0, ix2 - ix1) * max(0.0, iy2 - iy1)
                cur_area = max(1e-5, w_pct * h_pct)
                cx = x_pct + w_pct / 2.0
                cy = y_pct + h_pct / 2.0
                center_inside = (
                    reg["x_pct"] <= cx <= reg["x_pct"] + reg["w_pct"]
                    and reg["y_pct"] <= cy <= reg["y_pct"] + reg["h_pct"]
                )
                if center_inside or (inter / cur_area) >= 0.30:
                    overlaps_existing = True
                    break
            if overlaps_existing:
                continue

            area_pct = round((w_pct * h_pct) / 100.0, 1)
            start_ref = f"{col_letters[c_min]}{r_min + 1}"
            end_ref = f"{col_letters[c_max]}{r_max + 1}"
            grid_code = start_ref if start_ref == end_ref else f"{start_ref}-{end_ref}"
            sector = _sector_name_id(x_pct + w_pct / 2.0, y_pct + h_pct / 2.0)
            norm_intensity = round(min(0.98, max(0.55, 0.55 + (peak_z / 4.0) * 0.40)), 2)

            regions.append({
                "id": f"ela-region-{len(regions) + 1}",
                "grid_ref": f"Blok {grid_code} ({sector})",
                "sector": sector,
                "x_pct": x_pct,
                "y_pct": y_pct,
                "w_pct": w_pct,
                "h_pct": h_pct,
                "area_pct": area_pct,
                "anomaly_score": norm_intensity,
                "z_score": round(peak_z, 2),
                "description": (
                    f"Deviasi kompresi/tekstur lokal tertinggi di area {sector} [Blok {grid_code}] "
                    f"({round(peak_z, 1)}σ di atas rata-rata citra, mencakup {area_pct}% area gambar)."
                ),
            })

        return regions
    except Exception as e:
        log_err(f"ELA localization warning: {e}")
        return []


def get_model_distribution_note(ai_model_name: str, tp_model_name: str) -> str:
    return (
        f"Catatan: {ai_model_name} & {tp_model_name} merupakan classifier berbasis distribusi data latih; "
        "generator AI fotorealistik gaya baru atau kompresi ekstrem dapat memengaruhi prediksi."
    )


def build_authenticity_summary(
    status: str,
    ai_prob,
    tampered_prob,
    models_output: dict,
    anomaly_regions: list,
    tamper_review_threshold: float = 0.78,
    tamper_critical_threshold: float = 0.85,
) -> dict:
    ai_p = float(ai_prob) if ai_prob is not None else 0.0
    tp_p = float(tampered_prob) if tampered_prob is not None else 0.0
    real_p = max(0.0, 1.0 - ai_p)
    orig_p = max(0.0, 1.0 - tp_p)
    crit_pct = int(round(tamper_critical_threshold * 100))
    rev_min_pct = int(round(tamper_review_threshold * 100))
    rev_max_pct = crit_pct - 1
    light_max_pct = rev_min_pct - 1

    ai_model_name = next(
        (
            k
            for k in models_output.keys()
            if "hf-ai" in k.lower() or "ai-image-detector" in k.lower() or "ai-vs-real" in k.lower()
        ),
        "hf-ai-image-detector",
    )
    tp_model_name = next(
        (k for k in models_output.keys() if "tampered" in k.lower() or "casia" in k.lower()),
        "v4-casia-infra-ft-gpu",
    )
    model_note = get_model_distribution_note(ai_model_name, tp_model_name)

    if status == "SUSPECTED_AI_AND_TAMPERED":
        label = "AI Image Detected"
        sub_label = "AI-Generated & Edited Image"
        dominant = "BOTH"
        indicator_mode = "FULL_FRAME_AI"
        reason = (
            f"Terdeteksi indikasi ganda: model {ai_model_name} mendeteksi probabilitas generasi AI (FAKE) sebesar "
            f"{ai_p * 100:.1f}% (REAL: {real_p * 100:.1f}%) dan model {tp_model_name} mendeteksi probabilitas manipulasi "
            f"(tampered) sebesar {tp_p * 100:.1f}% (original: {orig_p * 100:.1f}%). Artefak sintetis mencakup seluruh bidang citra. "
            f"{model_note}"
        )
    elif status == "SUSPECTED_AI_GENERATED":
        label = "AI Image Detected"
        sub_label = "High Probability AI-Generated Image"
        dominant = "AI_GENERATED"
        indicator_mode = "FULL_FRAME_AI"
        reason = (
            f"Model {ai_model_name} mendeteksi probabilitas gambar generasi AI (FAKE) sangat tinggi sebesar "
            f"{ai_p * 100:.1f}% (REAL: {real_p * 100:.1f}%), melewati ambang batas kritis 75%. "
            f"Artefak generasi AI bersifat menyeluruh pada seluruh citra (full-frame synthesis). "
            f"{model_note}"
        )
    elif status == "SUSPECTED_TAMPERED":
        label = "Edited Image"
        sub_label = f"Probabilitas Tinggi Manipulasi / Suntingan Digital (>={crit_pct}%)"
        dominant = "TAMPERED"
        indicator_mode = "LOCAL_ANOMALY_BOXES"
        region_note = (
            f" Indikasi deviasi kompresi/tekstur lokal terkuat terdeteksi pada {anomaly_regions[0]['grid_ref']} ({anomaly_regions[0]['area_pct']}% area citra)."
            if anomaly_regions
            else ""
        )
        reason = (
            f"Model {tp_model_name} mendeteksi probabilitas manipulasi/editan (tampered) tinggi sebesar "
            f"{tp_p * 100:.1f}% (original: {orig_p * 100:.1f}%, melewati ambang kritis {crit_pct}%), sementara model {ai_model_name} memprediksi foto kamera "
            f"REAL ({real_p * 100:.1f}%).{region_note} {model_note}"
        )
    elif status == "NEEDS_MANUAL_REVIEW":
        label = "Needs Manual Review"
        if ai_p >= 0.50 and (ai_p >= tp_p or tp_p < tamper_review_threshold):
            sub_label = "Indikasi Menengah Generasi AI (Zona Review 50%–74%)"
            dominant = "AI_GENERATED"
            indicator_mode = "FULL_FRAME_AI"
            reason = (
                f"Model {ai_model_name} mencatat skor FAKE (AI) sebesar {ai_p * 100:.1f}% (REAL: {real_p * 100:.1f}%) "
                f"yang berada pada zona ambang tengah (50%–74%). Perlu verifikasi manual petugas terhadap keaslian seluruh citra. "
                f"{model_note}"
            )
        else:
            sub_label = f"Indikasi Editan Menengah ({rev_min_pct}%–{rev_max_pct}%)"
            dominant = "TAMPERED"
            indicator_mode = "LOCAL_ANOMALY_BOXES"
            region_note = (
                f" Area yang disarankan untuk diperiksa: {anomaly_regions[0]['grid_ref']} ({anomaly_regions[0]['area_pct']}% area citra)."
                if anomaly_regions
                else ""
            )
            reason = (
                f"Model {tp_model_name} mencatat probabilitas tampered/editan sebesar {tp_p * 100:.1f}% "
                f"(original: {orig_p * 100:.1f}%), sedangkan model {ai_model_name} memvalidasi foto sebagai REAL "
                f"({real_p * 100:.1f}%, FAKE: {ai_p * 100:.1f}%). Skor berada di zona review menengah ({rev_min_pct}%–{rev_max_pct}%) "
                f"sehingga disarankan peninjauan manual.{region_note} {model_note}"
            )
    elif status == "LIKELY_AUTHENTIC":
        label = "Original Image / No Manipulation"
        dominant = "NONE"
        indicator_mode = "VERIFIED_CLEAN"
        if tp_p >= 0.50:
            sub_label = f"Kompresi Ulang / Artefak Ringan (50%–{light_max_pct}%)"
            reason = (
                f"Model {ai_model_name} memvalidasi foto sebagai REAL sebesar {real_p * 100:.1f}% (FAKE: {ai_p * 100:.1f}%). "
                f"Skor tampered pada {tp_model_name} sebesar {tp_p * 100:.1f}% (original: {orig_p * 100:.1f}%) berada di zona "
                f"kompresi ringan (50%–{light_max_pct}%, di bawah ambang review {rev_min_pct}%) yang umum terjadi akibat "
                f"kompresi ulang JPEG atau tekstur kompleks, sehingga citra diklasifikasikan asli. {model_note}"
            )
        else:
            sub_label = "Terverifikasi Foto Kamera Asli (Tanpa Indikasi AI / Editan)"
            reason = (
                f"Kedua model memvalidasi keaslian foto: {ai_model_name} memprediksi REAL sebesar {real_p * 100:.1f}% "
                f"(FAKE: {ai_p * 100:.1f}%) dan {tp_model_name} memprediksi original sebesar {orig_p * 100:.1f}% "
                f"(tampered: {tp_p * 100:.1f}%). Tidak ditemukan indikasi generasi AI maupun manipulasi digital. "
                f"{model_note}"
            )
    else:
        label = "Analysis Unavailable"
        sub_label = status
        dominant = "UNKNOWN"
        indicator_mode = "NONE"
        reason = f"Analisis keaslian citra berstatus {status}."

    return {
        "image_analysis_label": label,
        "image_analysis_sublabel": sub_label,
        "dominant_signal": dominant,
        "indicator_mode": indicator_mode,
        "reason": reason,
        "model_limitation_note": model_note,
    }


def run_authenticity_check(image_path: str, damage_detections: list = None):
    if os.environ.get("ENABLE_AUTHENTICITY_CHECK", "true").strip().lower() in ("0", "false", "no"):
        log_err("Authenticity check is disabled via ENABLE_AUTHENTICITY_CHECK")
        return {"status": "DISABLED", "models": {}}

    if not os.path.exists(image_path):
        log_err(f"Authenticity check failed: image not found at {image_path}")
        return {"status": "ERROR", "error": "Image file not found", "models": {}}

    paths = get_authenticity_model_paths()
    models_output = {}
    model_errors = {}
    ai_prob = None
    tampered_prob = None

    # 1. Cek gambar generasi AI: Prioritaskan Hugging Face AI-image-detector, fallback ke YOLO v2-ai-vs-real-gpu
    hf_result = run_hf_ai_detector(image_path)
    if hf_result is not None:
        ai_prob = hf_result["ai_prob"]
        models_output["hf-ai-image-detector"] = hf_result["model_entry"]
    elif os.path.exists(paths["ai_vs_real"]):
        ai_model_name = os.path.basename(os.path.dirname(os.path.dirname(paths["ai_vs_real"])))
        try:
            m_ai = YOLO(paths["ai_vs_real"])
            res_ai = m_ai(image_path, verbose=False)[0]
            probs = res_ai.probs
            if probs is not None:
                class_probs = {
                    m_ai.names[i]: round(float(probs.data[i]), 4)
                    for i in range(len(m_ai.names))
                }
                top1_name = m_ai.names[int(probs.top1)]
                models_output[ai_model_name] = {
                    "predicted_class": top1_name,
                    "confidence": round(float(probs.top1conf), 4),
                    "probabilities": class_probs,
                }
                for k, v in class_probs.items():
                    if k.strip().lower() in ("fake", "ai", "ai_generated", "artificial"):
                        ai_prob = v
                        break
        except Exception as e:
            log_err(f"AI-vs-Real model error ({ai_model_name}): {e}")
            model_errors[ai_model_name] = str(e)
    else:
        log_err(f"AI-vs-Real model weights not found at {paths['ai_vs_real']}")

    # 2. Cek gambar editan / manipulasi (original vs tampered — prioritas v3-casia-tampered-gpu)
    if os.path.exists(paths["photo_tampered"]):
        tp_model_name = os.path.basename(os.path.dirname(os.path.dirname(paths["photo_tampered"])))
        try:
            m_tp = YOLO(paths["photo_tampered"])
            res_tp = m_tp(image_path, verbose=False)[0]
            probs = res_tp.probs
            if probs is not None:
                class_probs = {
                    m_tp.names[i]: round(float(probs.data[i]), 4)
                    for i in range(len(m_tp.names))
                }
                top1_name = m_tp.names[int(probs.top1)]
                models_output[tp_model_name] = {
                    "predicted_class": top1_name,
                    "confidence": round(float(probs.top1conf), 4),
                    "probabilities": class_probs,
                }
                for k, v in class_probs.items():
                    if k.strip().lower() in ("tampered", "edited", "forged"):
                        tampered_prob = v
                        break
        except Exception as e:
            log_err(f"Photo-tampered model error ({tp_model_name}): {e}")
            model_errors[tp_model_name] = str(e)
    else:
        log_err(f"Photo-tampered model weights not found at {paths['photo_tampered']}")

    if not models_output:
        if model_errors:
            return {
                "status": "ERROR",
                "error": "; ".join(f"{k}: {v}" for k, v in model_errors.items()),
                "models": {},
            }
        return {"status": "UNAVAILABLE", "models": {}}

    try:
        tamper_review_threshold = float(os.environ.get("AUTH_TAMPER_REVIEW_THRESHOLD", "0.78"))
    except ValueError:
        tamper_review_threshold = 0.78

    try:
        tamper_critical_threshold = float(os.environ.get("AUTH_TAMPER_CRITICAL_THRESHOLD", "0.85"))
    except ValueError:
        tamper_critical_threshold = 0.85

    ai_high = ai_prob is not None and ai_prob >= 0.75
    tamper_high = tampered_prob is not None and tampered_prob >= tamper_critical_threshold
    needs_review = (
        (ai_prob is not None and ai_prob >= 0.50)
        or (tampered_prob is not None and tampered_prob >= tamper_review_threshold)
    )

    if ai_high and tamper_high:
        status = "SUSPECTED_AI_AND_TAMPERED"
    elif ai_high:
        status = "SUSPECTED_AI_GENERATED"
    elif tamper_high:
        status = "SUSPECTED_TAMPERED"
    elif needs_review:
        status = "NEEDS_MANUAL_REVIEW"
    else:
        status = "LIKELY_AUTHENTIC"

    # Hitung lokalisasi blok anomali ELA apabila ada indikasi manipulasi (>= 0.60, termasuk zona tanpa EXIF)
    anomaly_regions = []
    should_run_ela = (
        status in ("SUSPECTED_TAMPERED", "SUSPECTED_AI_AND_TAMPERED")
        or (tampered_prob is not None and tampered_prob >= 0.60)
    )
    if should_run_ela:
        anomaly_regions = compute_ela_anomaly_regions(
            image_path,
            damage_detections=damage_detections,
        )

    summary = build_authenticity_summary(
        status=status,
        ai_prob=ai_prob,
        tampered_prob=tampered_prob,
        models_output=models_output,
        anomaly_regions=anomaly_regions,
        tamper_review_threshold=tamper_review_threshold,
        tamper_critical_threshold=tamper_critical_threshold,
    )

    output = {
        "status": status,
        "image_analysis_label": summary["image_analysis_label"],
        "image_analysis_sublabel": summary["image_analysis_sublabel"],
        "dominant_signal": summary["dominant_signal"],
        "indicator_mode": summary["indicator_mode"],
        "reason": summary["reason"],
        "ai_generated_prob": ai_prob,
        "tampered_prob": tampered_prob,
        "models": models_output,
        "anomaly_regions": anomaly_regions,
    }
    if model_errors:
        output["warnings"] = model_errors
    return output


def get_confidence_threshold(category: str = "") -> float:
    env_conf = os.environ.get("YOLO_CONF")
    if env_conf:
        try:
            return float(env_conf)
        except ValueError:
            pass

    # Gunakan ambang raw 0.30 saat inferensi agar weak candidates bisa diaudit,
    # sementara klaim kerusakan otomatis diwajibkan >= DAMAGE_CLAIM_MIN_CONF (0.60).
    return 0.30


def get_damage_claim_min_confidence() -> float:
    env_min = os.environ.get("DAMAGE_CLAIM_MIN_CONF")
    if env_min:
        try:
            return max(0.35, min(0.95, float(env_min)))
        except ValueError:
            pass
    return 0.60


_NON_INFRA_COCO_CLASSES = {
    "cat", "dog", "bird", "horse", "sheep", "cow", "elephant", "bear", "zebra", "giraffe",
    "bed", "couch", "dining table", "laptop", "tv", "cell phone", "keyboard", "mouse",
    "remote", "book", "teddy bear", "pizza", "cake", "donut", "sandwich", "hot dog",
    "banana", "apple", "orange", "broccoli", "carrot", "bowl", "cup", "wine glass",
    "fork", "knife", "spoon", "toothbrush", "hair drier", "tie", "refrigerator",
    "microwave", "oven", "toaster", "sink", "vase",
}


def get_coco_context_model_path() -> str | None:
    env_path = os.environ.get("COCO_CONTEXT_MODEL_PATH")
    if env_path and os.path.exists(env_path):
        return os.path.abspath(env_path)
    project_root = get_project_root()
    candidates = [
        os.path.join(project_root, "yolo11n.pt"),
        os.path.join(project_root, "ai-worker", "yolo11n.pt"),
    ]
    for c in candidates:
        if os.path.exists(c):
            return c
    return None


def _compute_nature_scene_metrics(image_path: str) -> dict:
    try:
        with Image.open(image_path) as img:
            rgb = img.convert("RGB").resize((160, 160))
            arr = np.asarray(rgb, dtype=np.float32)
            r = arr[:, :, 0]
            g = arr[:, :, 1]
            b = arr[:, :, 2]

            sky_mask = (b > 115.0) & (b > r + 20.0) & (b > g + 5.0)
            # Deteksi vegetasi hijau alami (hutan, dedaunan, semak, rumput, termasuk area teduh)
            veg_mask = (g > 60.0) & (g > r + 8.0) & (g > b + 8.0)
            cmax = np.maximum(np.maximum(r, g), b)
            cmin = np.minimum(np.minimum(r, g), b)
            cmean = (r + g + b) / 3.0
            # Permukaan aspal/beton netral (buih air terjun terang > 205 tidak ikut dihitung)
            neutral_surface_mask = ((cmax - cmin) < 28.0) & (cmean >= 35.0) & (cmean <= 205.0)

            total = float(arr.shape[0] * arr.shape[1])
            return {
                "sky_ratio": round(float(np.sum(sky_mask)) / total, 4),
                "vegetation_ratio": round(float(np.sum(veg_mask)) / total, 4),
                "neutral_surface_ratio": round(float(np.sum(neutral_surface_mask)) / total, 4),
            }
    except Exception as e:
        log_err(f"Nature scene metric warning: {e}")
        return {"sky_ratio": 0.0, "vegetation_ratio": 0.0, "neutral_surface_ratio": 0.0}


def evaluate_negative_context_signals(
    max_person_ratio: float,
    total_person_ratio: float,
    non_infra_ratio: float,
    non_infra_labels: list,
    negative_objects: list,
    nature: dict,
    max_damage_conf: float,
    confirmed_count: int,
    claim_min_conf: float,
) -> dict:
    """
    Mengevaluasi sinyal konteks negatif/non-infrastruktur dari deteksi COCO & metrik alam.
    """
    sky_ratio = float(nature.get("sky_ratio", 0.0))
    vegetation_ratio = float(nature.get("vegetation_ratio", 0.0))
    neutral_surface_ratio = float(nature.get("neutral_surface_ratio", 0.0))
    sky_veg_ratio = round(sky_ratio + vegetation_ratio, 4)

    # 1. Dominasi orang / potret / selfie tanpa deteksi kerusakan sangat kuat (< 0.72)
    if (max_person_ratio >= 0.14 or total_person_ratio >= 0.20) and max_damage_conf < 0.72:
        pct = round(max(max_person_ratio, total_person_ratio) * 100)
        return {
            "status": "OUT_OF_CONTEXT",
            "is_out_of_context": True,
            "reason": (
                f"Foto didominasi objek orang/potret/selfie ({pct}% area citra) tanpa bukti kerusakan "
                f"infrastruktur yang kuat (confidence kerusakan maks. {round(max_damage_conf * 100)}%)."
            ),
            "negative_objects": negative_objects,
            "max_damage_confidence": round(max_damage_conf, 4),
            "confirmed_damage_count": 0,
            "claim_min_confidence": claim_min_conf,
            "max_person_ratio": round(max_person_ratio, 4),
            "vegetation_ratio": round(vegetation_ratio, 4),
            "sky_vegetation_ratio": sky_veg_ratio,
        }

    # 2. Kombinasi potret orang + latar alam/vegetasi (mis. foto di air terjun/hutan/pegunungan)
    if max_person_ratio >= 0.08 and vegetation_ratio >= 0.35 and max_damage_conf < 0.72:
        return {
            "status": "OUT_OF_CONTEXT",
            "is_out_of_context": True,
            "reason": (
                f"Foto terdeteksi sebagai potret berlatar alam/vegetasi "
                f"(orang {round(max_person_ratio * 100)}%, vegetasi {round(vegetation_ratio * 100)}%) "
                f"tanpa bukti kerusakan infrastruktur yang kuat (maks. {round(max_damage_conf * 100)}%)."
            ),
            "negative_objects": negative_objects,
            "max_damage_confidence": round(max_damage_conf, 4),
            "confirmed_damage_count": 0,
            "claim_min_confidence": claim_min_conf,
            "max_person_ratio": round(max_person_ratio, 4),
            "vegetation_ratio": round(vegetation_ratio, 4),
            "sky_vegetation_ratio": sky_veg_ratio,
        }

    # 3. Dominasi objek non-infrastruktur (indoor, hewan, makanan, layar/elektronik)
    if (non_infra_ratio >= 0.12 or len(non_infra_labels) >= 2) and max_damage_conf < 0.72:
        labels_str = ", ".join(non_infra_labels[:4])
        return {
            "status": "OUT_OF_CONTEXT",
            "is_out_of_context": True,
            "reason": (
                f"Foto didominasi objek non-infrastruktur ({labels_str}) di luar konteks laporan "
                f"fasilitas/jalan (confidence kerusakan maks. {round(max_damage_conf * 100)}%)."
            ),
            "negative_objects": negative_objects,
            "max_damage_confidence": round(max_damage_conf, 4),
            "confirmed_damage_count": 0,
            "claim_min_confidence": claim_min_conf,
        }

    # 4. Pemandangan alam / air terjun / hutan / pegunungan tanpa deteksi >= claim_min_conf
    # Longgarkan ambang neutral_surface_ratio menjadi < 0.35 saat vegetation_ratio >= 0.35
    # agar buih air terjun atau batu basah tidak dianggap permukaan jalan aspal.
    neutral_limit = 0.35 if vegetation_ratio >= 0.35 else 0.18
    if max_damage_conf < claim_min_conf and sky_veg_ratio >= 0.50 and neutral_surface_ratio < neutral_limit:
        return {
            "status": "OUT_OF_CONTEXT",
            "is_out_of_context": True,
            "reason": (
                f"Foto didominasi pemandangan alam/vegetasi/langit ({round(sky_veg_ratio * 100)}% area citra, "
                f"vegetasi {round(vegetation_ratio * 100)}%) tanpa objek kerusakan infrastruktur di atas ambang "
                f"{round(claim_min_conf * 100)}%."
            ),
            "negative_objects": negative_objects,
            "max_damage_confidence": round(max_damage_conf, 4),
            "confirmed_damage_count": 0,
            "claim_min_confidence": claim_min_conf,
            "vegetation_ratio": round(vegetation_ratio, 4),
            "sky_vegetation_ratio": sky_veg_ratio,
        }

    if confirmed_count > 0:
        return {
            "status": "INFRASTRUCTURE_CONFIRMED",
            "is_out_of_context": False,
            "reason": f"Terdeteksi {confirmed_count} objek kerusakan infrastruktur dengan confidence >= {round(claim_min_conf * 100)}%.",
            "negative_objects": negative_objects,
            "max_damage_confidence": round(max_damage_conf, 4),
            "confirmed_damage_count": confirmed_count,
            "claim_min_confidence": claim_min_conf,
        }

    return {
        "status": "LOW_RELEVANCE",
        "is_out_of_context": False,
        "reason": (
            f"Tidak ditemukan deteksi kerusakan infrastruktur yang mencapai ambang minimum {round(claim_min_conf * 100)}% "
            f"(skor tertinggi hanya {round(max_damage_conf * 100)}%)."
        ),
        "negative_objects": negative_objects,
        "max_damage_confidence": round(max_damage_conf, 4),
        "confirmed_damage_count": 0,
        "claim_min_confidence": claim_min_conf,
    }


def run_negative_context_check(image_path: str, raw_detections: list, category: str = "") -> dict:
    """
    Memeriksa apakah citra didominasi konteks negatif / non-infrastruktur
    (seperti foto selfie/potret orang, potret berlatar alam, objek dalam ruangan/hewan/makanan,
    atau pemandangan alam/air terjun/hutan tanpa bukti kerusakan infrastruktur yang kuat).
    """
    claim_min_conf = get_damage_claim_min_confidence()
    max_damage_conf = max((float(d.get("confidence", 0.0)) for d in raw_detections), default=0.0)
    confirmed_count = sum(1 for d in raw_detections if float(d.get("confidence", 0.0)) >= claim_min_conf)

    if os.environ.get("ENABLE_NEGATIVE_CONTEXT_FILTER", "true").strip().lower() in ("0", "false", "no"):
        return {
            "status": "INFRASTRUCTURE_CONFIRMED" if confirmed_count > 0 else "LOW_RELEVANCE",
            "is_out_of_context": False,
            "reason": "",
            "negative_objects": [],
            "max_damage_confidence": round(max_damage_conf, 4),
            "confirmed_damage_count": confirmed_count,
            "claim_min_confidence": claim_min_conf,
        }

    negative_objects = []
    max_person_ratio = 0.0
    total_person_ratio = 0.0
    non_infra_ratio = 0.0
    non_infra_labels = []

    try:
        with Image.open(image_path) as img:
            img_w, img_h = img.size
            img_area = float(max(1, img_w * img_h))
    except Exception:
        img_area = 1.0

    coco_path = get_coco_context_model_path()
    if coco_path:
        try:
            coco_model = YOLO(coco_path)
            coco_results = coco_model(image_path, conf=0.40, verbose=False)
            for res in coco_results:
                boxes = res.boxes
                if boxes is None:
                    continue
                for i in range(len(boxes)):
                    box = boxes[i]
                    coords = box.xyxy[0].tolist()
                    conf = float(box.conf[0])
                    cls_id = int(box.cls[0])
                    cls_name = str(coco_model.names[cls_id]).strip().lower()
                    bw = max(0.0, coords[2] - coords[0])
                    bh = max(0.0, coords[3] - coords[1])
                    area_ratio = min(1.0, (bw * bh) / img_area)

                    if cls_name == "person":
                        max_person_ratio = max(max_person_ratio, area_ratio)
                        total_person_ratio = min(1.0, total_person_ratio + area_ratio)
                        if area_ratio >= 0.08:
                            negative_objects.append({
                                "class": "person",
                                "confidence": round(conf, 4),
                                "area_ratio": round(area_ratio, 4),
                            })
                    elif cls_name in _NON_INFRA_COCO_CLASSES and conf >= 0.45:
                        non_infra_ratio = min(1.0, non_infra_ratio + area_ratio)
                        if cls_name not in non_infra_labels:
                            non_infra_labels.append(cls_name)
                        negative_objects.append({
                            "class": cls_name,
                            "confidence": round(conf, 4),
                            "area_ratio": round(area_ratio, 4),
                        })
        except Exception as e:
            log_err(f"COCO negative context filter warning: {e}")

    nature = _compute_nature_scene_metrics(image_path)
    return evaluate_negative_context_signals(
        max_person_ratio=max_person_ratio,
        total_person_ratio=total_person_ratio,
        non_infra_ratio=non_infra_ratio,
        non_infra_labels=non_infra_labels,
        negative_objects=negative_objects,
        nature=nature,
        max_damage_conf=max_damage_conf,
        confirmed_count=confirmed_count,
        claim_min_conf=claim_min_conf,
    )


def _compute_iou(box_a: dict, box_b: dict) -> float:
    if not box_a or not box_b:
        return 0.0
    x_left = max(box_a.get("x1", 0), box_b.get("x1", 0))
    y_top = max(box_a.get("y1", 0), box_b.get("y1", 0))
    x_right = min(box_a.get("x2", 0), box_b.get("x2", 0))
    y_bottom = min(box_a.get("y2", 0), box_b.get("y2", 0))

    if x_right <= x_left or y_bottom <= y_top:
        return 0.0

    inter_area = float((x_right - x_left) * (y_bottom - y_top))
    area_a = float(max(0, box_a.get("x2", 0) - box_a.get("x1", 0)) * max(0, box_a.get("y2", 0) - box_a.get("y1", 0)))
    area_b = float(max(0, box_b.get("x2", 0) - box_b.get("x1", 0)) * max(0, box_b.get("y2", 0) - box_b.get("y1", 0)))
    union_area = area_a + area_b - inter_area
    if union_area <= 0:
        return 0.0
    return inter_area / union_area


def _canonical_class_group(cls_name: str) -> str:
    c = (cls_name or "").strip().lower()
    if c in ("flood", "banjir"):
        return "flood"
    if c in ("puddle", "water stagnation"):
        return "puddle"
    if c in ("pothole", "pothole on road", "road_issue-pothole"):
        return "pothole"
    if c in ("crack", "fissure", "cracking", "road_issue-crack"):
        return "crack"
    return c


def deduplicate_detections(detections: list, iou_threshold: float = 0.55) -> list:
    if len(detections) <= 1:
        return detections
    sorted_dets = sorted(detections, key=lambda d: float(d.get("confidence", 0.0)), reverse=True)
    kept = []
    for det in sorted_dets:
        group = _canonical_class_group(det.get("class", ""))
        bbox = det.get("bounding_box")
        duplicate = False
        for existing in kept:
            if _canonical_class_group(existing.get("class", "")) == group:
                if _compute_iou(bbox, existing.get("bounding_box")) >= iou_threshold:
                    duplicate = True
                    break
        if not duplicate:
            kept.append(det)
    return kept


def run_inference(image_path, category=""):
    if not os.path.exists(image_path):
        return {
            "error": "Image not found",
            "inference_status": "FAILED",
            "detections": [],
            "authenticity": {"status": "ERROR", "error": "Image not found", "models": {}}
        }

    if (category or "").strip() == "--authenticity-only":
        authenticity = run_authenticity_check(image_path, damage_detections=detections)
        return {
            "model": "YOLO11-Authenticity",
            "model_version": "11n-cls",
            "task_type": "AUTHENTICITY_CHECK",
            "detections": [],
            "authenticity": authenticity,
            "inference_status": "SUCCESS" if authenticity.get("status") not in ("ERROR", "UNAVAILABLE") else authenticity.get("status", "ERROR")
        }

    try:
        model_files = get_model_paths(category)
        existing_models = [m for m in model_files if os.path.exists(m)]
        if not existing_models:
            return {
                "model": "YOLO",
                "model_version": None,
                "task_type": "OBJECT_DETECTION",
                "error": f"Model weights not found: {model_files}",
                "inference_status": "UNAVAILABLE",
                "detections": [],
                "authenticity": {"status": "UNAVAILABLE", "models": {}}
            }

        conf_threshold = get_confidence_threshold(category)
        raw_detections = []
        model_errors = []
        for model_file in existing_models:
            try:
                model = YOLO(model_file)
                results = model(image_path, conf=conf_threshold, verbose=False)

                for result in results:
                    boxes = result.boxes
                    if boxes is None:
                        continue
                    for i in range(len(boxes)):
                        box = boxes[i]
                        coords = box.xyxy[0].tolist()
                        conf = float(box.conf[0])
                        cls_id = int(box.cls[0])
                        cls_name = model.names[cls_id]

                        raw_detections.append({
                            "class": cls_name,
                            "confidence": conf,
                            "source_model": os.path.basename(os.path.dirname(os.path.dirname(model_file))),
                            "bounding_box": {
                                "x1": round(coords[0]),
                                "y1": round(coords[1]),
                                "x2": round(coords[2]),
                                "y2": round(coords[3])
                            }
                        })
            except Exception as model_err:
                log_err(f"Detection model error ({model_file}): {model_err}")
                model_errors.append(str(model_err))

        if not raw_detections and len(model_errors) == len(existing_models):
            return {
                "model": "YOLO",
                "model_version": "unknown",
                "task_type": "OBJECT_DETECTION",
                "error": "; ".join(model_errors),
                "inference_status": "ERROR",
                "detections": [],
                "authenticity": {"status": "ERROR", "error": "; ".join(model_errors), "models": {}}
            }

        deduped = deduplicate_detections(raw_detections)
        visual_context = run_negative_context_check(image_path, deduped, category)
        claim_min_conf = float(visual_context.get("claim_min_confidence", get_damage_claim_min_confidence()))

        if visual_context.get("is_out_of_context"):
            detections = []
            weak_detections = []
            inference_status = "OUT_OF_CONTEXT"
        else:
            detections = [d for d in deduped if float(d.get("confidence", 0.0)) >= claim_min_conf]
            weak_detections = [
                d for d in deduped
                if 0.35 <= float(d.get("confidence", 0.0)) < claim_min_conf
            ]
            inference_status = "SUCCESS" if len(detections) > 0 else "NO_DETECTION"

        authenticity = run_authenticity_check(image_path, damage_detections=detections)

        return {
            "model": "YOLO",
            "model_version": "11n",
            "task_type": "OBJECT_DETECTION",
            "detections": detections,
            "weak_detections": weak_detections,
            "visual_context": visual_context,
            "authenticity": authenticity,
            "inference_status": inference_status
        }
    except Exception as e:
        log_err(f"Fatal inference error: {e}")
        return {
            "model": "YOLO",
            "model_version": "unknown",
            "task_type": "OBJECT_DETECTION",
            "error": str(e),
            "inference_status": "ERROR",
            "detections": [],
            "authenticity": {"status": "ERROR", "error": str(e), "models": {}}
        }


if __name__ == "__main__":
    if len(sys.argv) < 2:
        print(json.dumps({"error": "No image path provided", "inference_status": "FAILED"}))
        sys.exit(1)

    image_path = sys.argv[1]
    category = sys.argv[2] if len(sys.argv) > 2 else ""
    result = run_inference(image_path, category)
    print(json.dumps(result))