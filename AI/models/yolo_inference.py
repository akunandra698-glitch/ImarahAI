from __future__ import annotations

import sys
import json
import os
import io
import math
import contextlib
from typing import Any

os.environ.setdefault("YOLO_VERBOSE", "False")
os.environ.setdefault("HF_HUB_DISABLE_PROGRESS_BARS", "1")
os.environ.setdefault("TRANSFORMERS_VERBOSITY", "error")
os.environ.setdefault("TOKENIZERS_PARALLELISM", "false")
import numpy as np
from PIL import Image, ImageChops
from ultralytics import YOLO

_RESAMPLE_BILINEAR: Any = getattr(getattr(Image, "Resampling", Image), "BILINEAR", 2)
_HF_AI_PIPELINE_CACHE: dict[tuple[str, int], Any] = {}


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

        puddle_v6 = os.path.join(runs_base, "drainase", "v6-water-puddles", "weights", "best.pt")
        puddle_v6_alt = os.path.join(runs_base, "drainase", "v6-water-puddles-2", "weights", "best.pt")
        default_models = [
            os.path.join(runs_base, "drainase", "v3-flood-segmentation-to-detect", "weights", "best.pt"),
            os.path.join(runs_base, "drainase", "v2-flood-detection", "weights", "best.pt"),
            os.path.join(runs_base, "drainase", "v1-banjir-kota", "weights", "best.pt"),
            puddle_v6 if os.path.exists(puddle_v6) else puddle_v6_alt,
            os.path.join(project_root, "ai-worker", "runs", "detect", "drainage", "v2-grouped-gpu-30ep", "weights", "best.pt"),
        ]
        existing_defaults = []
        seen_paths = set()
        for m in default_models:
            abs_m = os.path.abspath(m)
            if os.path.exists(abs_m) and abs_m not in seen_paths:
                seen_paths.add(abs_m)
                existing_defaults.append(abs_m)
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


def run_hf_ai_detector(image_path: str) -> dict[str, Any] | None:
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
    damage_detections: list[dict[str, Any]] | None = None,
) -> list[dict[str, Any]]:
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
        regions: list[dict[str, Any]] = []

        # 1. Kalibrasi kontras ELA patch-vs-ring pada objek kerusakan terdeteksi (bila tersedia)
        best_roi = None
        best_roi_rank = -1.0
        if damage_detections and isinstance(damage_detections, list):
            for det in damage_detections:
                bbox = det.get("bounding_box") if isinstance(det, dict) else None
                if not isinstance(bbox, dict):
                    continue
                bx1 = max(0, min(w - 1, round(float(bbox.get("x1", 0)))))
                by1 = max(0, min(h - 1, round(float(bbox.get("y1", 0)))))
                bx2 = max(0, min(w, round(float(bbox.get("x2", 0)))))
                by2 = max(0, min(h, round(float(bbox.get("y2", 0)))))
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
                reg_x = float(reg["x_pct"])
                reg_y = float(reg["y_pct"])
                reg_w = float(reg["w_pct"])
                reg_h = float(reg["h_pct"])
                ix1 = max(x_pct, reg_x)
                iy1 = max(y_pct, reg_y)
                ix2 = min(x_pct + w_pct, reg_x + reg_w)
                iy2 = min(y_pct + h_pct, reg_y + reg_h)
                inter = max(0.0, ix2 - ix1) * max(0.0, iy2 - iy1)
                cur_area = max(1e-5, w_pct * h_pct)
                cx = x_pct + w_pct / 2.0
                cy = y_pct + h_pct / 2.0
                center_inside = (
                    reg_x <= cx <= reg_x + reg_w
                    and reg_y <= cy <= reg_y + reg_h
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


def _make_grid_region(
    region_id: str,
    x_pct: float,
    y_pct: float,
    w_pct: float,
    h_pct: float,
    anomaly_score: float,
    z_score: float,
    description: str,
    grid_size: int = 8,
) -> dict:
    col_letters = "ABCDEFGH"
    x_pct = round(max(0.0, min(98.0, float(x_pct))), 1)
    y_pct = round(max(0.0, min(98.0, float(y_pct))), 1)
    w_pct = round(max(4.0, min(100.0 - x_pct, float(w_pct))), 1)
    h_pct = round(max(4.0, min(100.0 - y_pct, float(h_pct))), 1)
    area_pct = round((w_pct * h_pct) / 100.0, 1)

    c_min = max(0, min(grid_size - 1, int((x_pct / 100.0) * grid_size)))
    c_max = max(c_min, min(grid_size - 1, int(((x_pct + w_pct - 0.1) / 100.0) * grid_size)))
    r_min = max(0, min(grid_size - 1, int((y_pct / 100.0) * grid_size)))
    r_max = max(r_min, min(grid_size - 1, int(((y_pct + h_pct - 0.1) / 100.0) * grid_size)))
    start_ref = f"{col_letters[c_min]}{r_min + 1}"
    end_ref = f"{col_letters[c_max]}{r_max + 1}"
    grid_code = start_ref if start_ref == end_ref else f"{start_ref}-{end_ref}"
    sector = _sector_name_id(x_pct + w_pct / 2.0, y_pct + h_pct / 2.0)

    return {
        "id": region_id,
        "grid_ref": f"Blok {grid_code} ({sector})",
        "sector": sector,
        "x_pct": x_pct,
        "y_pct": y_pct,
        "w_pct": w_pct,
        "h_pct": h_pct,
        "area_pct": area_pct,
        "anomaly_score": round(min(0.98, max(0.55, float(anomaly_score))), 2),
        "z_score": round(float(z_score), 2),
        "description": description,
    }


def _analyze_multi_quality_ela(
    rgb_img: Any,
    orig_arr: np.ndarray,
    bg_mask: np.ndarray,
    damage_detections: list[dict[str, Any]] | None = None,
    orig_size: tuple[int, int] | None = None,
    grid_size: int = 8,
) -> dict[str, Any]:
    """
    Multi-quality ELA residual check (Q=95, Q=85, Q=75).
    Mendeteksi patch dengan histori kompresi JPEG berbeda melalui puncak z-score gabungan,
    divergensi lintas kualitas (|z_95 - z_75|), dan kontras ROI kerusakan vs sekitar.
    """
    qualities = (95, 85, 75)
    h, w = orig_arr.shape[:2]
    cell_h = max(1, h // grid_size)
    cell_w = max(1, w // grid_size)

    z_maps = {}
    pixel_ela_maps = {}
    for q in qualities:
        buf = io.BytesIO()
        rgb_img.save(buf, "JPEG", quality=q)
        buf.seek(0)
        with Image.open(buf) as resaved:
            diff_arr = np.abs(orig_arr - np.asarray(resaved.convert("RGB"), dtype=np.float32))
        p_ela = np.mean(diff_arr, axis=2)
        pixel_ela_maps[q] = p_ela
        p_cela = (
            np.abs(diff_arr[:, :, 0] - diff_arr[:, :, 1])
            + np.abs(diff_arr[:, :, 1] - diff_arr[:, :, 2])
        ) / 2.0

        scores = np.zeros((grid_size, grid_size), dtype=np.float32)
        for r in range(grid_size):
            y0 = r * cell_h
            y1 = h if r == grid_size - 1 else (r + 1) * cell_h
            for c in range(grid_size):
                x0 = c * cell_w
                x1 = w if c == grid_size - 1 else (c + 1) * cell_w
                patch_e = p_ela[y0:y1, x0:x1]
                patch_c = p_cela[y0:y1, x0:x1]
                if patch_e.size > 0:
                    bg_ratio = float(np.mean(bg_mask[y0:y1, x0:x1]))
                    raw = (
                        0.5 * float(np.mean(patch_e))
                        + 0.5 * float(np.percentile(patch_e, 90))
                        + 0.35 * float(np.percentile(patch_c, 90))
                    )
                    scores[r, c] = raw * (1.0 - 0.55 * bg_ratio)

        std_val = float(np.std(scores))
        if std_val < 1e-5:
            z_maps[q] = np.zeros((grid_size, grid_size), dtype=np.float32)
        else:
            z_maps[q] = (scores - float(np.mean(scores))) / std_val

    avg_z = (z_maps[95] + z_maps[85] + z_maps[75]) / 3.0
    div_map = np.abs(z_maps[95] - z_maps[75])
    combined_map = 0.65 * np.maximum(0.0, avg_z) + 0.35 * div_map

    peak_idx = int(np.argmax(combined_map))
    pr, pc = peak_idx // grid_size, peak_idx % grid_size
    peak_z = float(np.max(avg_z))
    max_div_z = float(np.max(div_map))

    # Evaluasi kontras Multi-Quality ELA di dalam ROI kerusakan vs ring sekitar (bila tersedia)
    roi_ela_ratio = 1.0
    if damage_detections and orig_size and orig_size[0] > 0 and orig_size[1] > 0:
        ow, oh = float(orig_size[0]), float(orig_size[1])
        avg_pix_ela = (pixel_ela_maps[95] + pixel_ela_maps[85] + pixel_ela_maps[75]) / 3.0
        for det in damage_detections:
            bbox = det.get("bounding_box") if isinstance(det, dict) else None
            if not isinstance(bbox, dict):
                continue
            bx1 = max(0, min(w - 1, int(round((float(bbox.get("x1", 0)) / ow) * w))))
            by1 = max(0, min(h - 1, int(round((float(bbox.get("y1", 0)) / oh) * h))))
            bx2 = max(0, min(w, int(round((float(bbox.get("x2", 0)) / ow) * w))))
            by2 = max(0, min(h, int(round((float(bbox.get("y2", 0)) / oh) * h))))
            bw, bh = bx2 - bx1, by2 - by1
            if bw < 16 or bh < 16:
                continue
            area_ratio = (bw * bh) / float(max(1, w * h))
            # Abaikan bbox yang menutupi hampir seluruh citra (>65%) agar ring tepi sempit tidak memicu rasio palsu
            if area_ratio < 0.015 or area_ratio > 0.65:
                continue
            rx1, ry1 = max(0, int(bx1 - 0.25 * bw)), max(0, int(by1 - 0.25 * bh))
            rx2, ry2 = min(w, int(bx2 + 0.25 * bw)), min(h, int(by2 + 0.25 * bh))
            inner = avg_pix_ela[by1:by2, bx1:bx2]
            ring_mask = np.ones((ry2 - ry1, rx2 - rx1), dtype=bool)
            ring_mask[by1 - ry1:by2 - ry1, bx1 - rx1:bx2 - rx1] = False
            outer = avg_pix_ela[ry1:ry2, rx1:rx2][ring_mask]
            if inner.size > 0 and outer.size > 0:
                ratio = float(np.mean(inner)) / (float(np.mean(outer)) + 1e-5)
                if ratio > roi_ela_ratio:
                    roi_ela_ratio = ratio

    # Kalibrasi: kombinasi peak >=2.35σ + divergensi lintas kualitas >=1.00σ, ATAU peak >=3.20σ + kontras ROI >=1.15 + divergensi >=0.90σ,
    # ATAU divergensi sangat tinggi (>=2.15σ) menghasilkan skor menengah-tinggi terukur (tanpa false positive tepi/langit kontras tinggi)
    if (
        (peak_z >= 2.35 and max_div_z >= 1.00)
        or (peak_z >= 3.20 and roi_ela_ratio >= 1.15 and max_div_z >= 0.90)
        or max_div_z >= 2.15
    ):
        score = min(
            0.95,
            max(
                0.58,
                0.48
                + max(0.0, peak_z - 2.0) * 0.14
                + max(0.0, max_div_z - 0.9) * 0.16
                + max(0.0, roi_ela_ratio - 1.05) * 0.25,
            ),
        )
    else:
        score = min(
            0.49,
            max(
                0.0,
                max(0.0, peak_z - 1.3) * 0.14
                + max(0.0, max_div_z - 0.85) * 0.12
                + max(0.0, roi_ela_ratio - 1.08) * 0.20,
            ),
        )

    triggered = score >= 0.58
    top_region = None
    if triggered:
        z_peak_idx = int(np.argmax(avg_z))
        zr, zc = z_peak_idx // grid_size, z_peak_idx % grid_size
        r_min = max(0, zr - 1 if zr > 0 and avg_z[zr - 1, zc] >= 1.25 else zr)
        r_max = min(grid_size - 1, zr + 1 if zr + 1 < grid_size and avg_z[zr + 1, zc] >= 1.25 else zr)
        c_min = max(0, zc - 1 if zc > 0 and avg_z[zr, zc - 1] >= 1.25 else zc)
        c_max = min(grid_size - 1, zc + 1 if zc + 1 < grid_size and avg_z[zr, zc + 1] >= 1.25 else zc)
        x_pct = (c_min / grid_size) * 100.0
        y_pct = (r_min / grid_size) * 100.0
        w_pct = ((c_max - c_min + 1) / grid_size) * 100.0
        h_pct = ((r_max - r_min + 1) / grid_size) * 100.0
        top_region = _make_grid_region(
            region_id="mq-ela-1",
            x_pct=x_pct,
            y_pct=y_pct,
            w_pct=w_pct,
            h_pct=h_pct,
            anomaly_score=score,
            z_score=max(peak_z, max_div_z),
            description=(
                f"Multi-quality ELA (Q95/Q85/Q75) mendeteksi anomali residual kompresi "
                f"(peak {peak_z:.1f}σ, divergensi lintas kualitas {max_div_z:.1f}σ)."
            ),
            grid_size=grid_size,
        )

    return {
        "score": round(float(score), 4),
        "peak_z": round(peak_z, 2),
        "divergence_z": round(max_div_z, 2),
        "roi_ela_ratio": round(float(roi_ela_ratio), 3),
        "qualities": list(qualities),
        "triggered": triggered,
        "top_region": top_region,
    }


def _sift_copy_move_scan(
    rgb_orig: Any,
    damage_detections: list[dict[str, Any]] | None = None,
) -> dict[str, Any] | None:
    """
    Deteksi Copy-Move / Clone-Stamp berbasis OpenCV SIFT (invarian rotasi & skala + cek flip horizontal)
    pada area ROI deteksi + margin 30% serta citra penuh, dengan mask jarak minimum agar tidak self-match.
    """
    try:
        import cv2
    except Exception:
        return None

    w0, h0 = rgb_orig.size
    max_side = 1024
    scale = min(1.0, max_side / float(max(w0, h0)))
    w = max(64, int(round(w0 * scale)))
    h = max(64, int(round(h0 * scale)))
    work = rgb_orig.resize((w, h), _RESAMPLE_BILINEAR) if scale < 1.0 else rgb_orig
    gray = cv2.cvtColor(np.asarray(work, dtype=np.uint8), cv2.COLOR_RGB2GRAY)

    # Susun kandidat area pemindaian: prioritaskan ROI deteksi + margin 30%, lalu citra penuh
    scan_windows = []
    if damage_detections and isinstance(damage_detections, list):
        for det in damage_detections:
            bbox = det.get("bounding_box") if isinstance(det, dict) else None
            if not isinstance(bbox, dict):
                continue
            bx1 = round(float(bbox.get("x1", 0)) * scale)
            by1 = round(float(bbox.get("y1", 0)) * scale)
            bx2 = round(float(bbox.get("x2", 0)) * scale)
            by2 = round(float(bbox.get("y2", 0)) * scale)
            bw, bh = bx2 - bx1, by2 - by1
            if bw < 24 or bh < 24:
                continue
            rx1 = max(0, round(bx1 - 0.30 * bw))
            ry1 = max(0, round(by1 - 0.30 * bh))
            rx2 = min(w, round(bx2 + 0.30 * bw))
            ry2 = min(h, round(by2 + 0.30 * bh))
            if rx2 - rx1 >= 48 and ry2 - ry1 >= 48:
                scan_windows.append(("ROI", gray[ry1:ry2, rx1:rx2], rx1, ry1, True))
    scan_windows.append(("FULL", gray, 0, 0, False))

    sift_create = getattr(cv2, "SIFT_create", None)
    if sift_create is None:
        return None
    sift = sift_create(nfeatures=1800)
    bf = cv2.BFMatcher(cv2.NORM_L2)
    min_dist = max(24.0, min(w, h) * 0.04)

    best_result: dict[str, Any] | None = None

    for tag, crop, ox, oy, is_roi in scan_windows:
        ch, cw = crop.shape[:2]
        kps, desc = sift.detectAndCompute(crop, None)
        if desc is None or len(kps) < 12:
            continue

        # 1. Self-match SIFT (mendeteksi clone-stamp lurus, berskala, maupun rotasi ringan)
        matches = bf.knnMatch(desc, desc, k=3)
        shift_bins = {}
        all_good_pairs = []
        ransac_pairs = []
        seen_pairs = set()

        for ml in matches:
            if len(ml) < 3:
                continue
            m1, m2 = ml[1], ml[2]
            if m1.distance >= 0.76 * m2.distance or m1.distance > 225.0:
                continue
            p1 = kps[m1.queryIdx].pt
            p2 = kps[m1.trainIdx].pt
            if math.hypot(p1[0] - p2[0], p1[1] - p2[1]) < min_dist:
                continue

            x1p, y1p = p1[0] + ox, p1[1] + oy
            x2p, y2p = p2[0] + ox, p2[1] + oy
            dx, dy = x2p - x1p, y2p - y1p
            if dx < 0 or (dx == 0 and dy < 0):
                x1p, y1p, x2p, y2p = x2p, y2p, x1p, y1p
                dx, dy = -dx, -dy

            pair_key = (int(round(x1p / 4.0)), int(round(y1p / 4.0)), int(round(x2p / 4.0)), int(round(y2p / 4.0)))
            if pair_key in seen_pairs:
                continue
            seen_pairs.add(pair_key)

            sim_proxy = max(0.0, min(1.0, 1.0 - (m1.distance / 350.0)))
            item = (x1p, y1p, x2p, y2p, sim_proxy, m1.distance)
            ransac_pairs.append(item)
            if m1.distance < 0.68 * m2.distance and m1.distance <= 185.0:
                all_good_pairs.append(item)
                bkey = (int(round(dx / 6.0)) * 6, int(round(dy / 6.0)) * 6)
                shift_bins.setdefault(bkey, []).append(item)

        # 1a. Evaluasi konsensus vektor pergeseran (translasi)
        best_bin = None
        best_uniq = []
        for bkey, pts in shift_bins.items():
            uniq = []
            for pt in pts:
                if all(math.hypot(pt[0] - u[0], pt[1] - u[1]) >= 6.0 for u in uniq):
                    uniq.append(pt)
            if len(uniq) > len(best_uniq):
                best_uniq = uniq
                best_bin = bkey

        # 1b. Evaluasi RANSAC affine parsial untuk clone-stamp dengan rotasi/skala ringan
        best_mode = "translation"
        if len(best_uniq) < 6 and len(ransac_pairs) >= 6:
            src_pts = np.array([[p[0], p[1]] for p in ransac_pairs], dtype=np.float32)
            dst_pts = np.array([[p[2], p[3]] for p in ransac_pairs], dtype=np.float32)
            M, inliers = cv2.estimateAffinePartial2D(
                src_pts, dst_pts, method=cv2.RANSAC, ransacReprojThreshold=5.0
            )
            if M is not None and inliers is not None:
                scale_est = float(math.hypot(M[0, 0], M[0, 1]))
                if 0.72 <= scale_est <= 1.38:
                    inlier_pts = [ransac_pairs[idx] for idx, fl in enumerate(inliers.ravel()) if fl]
                    uniq_inliers = []
                    for pt in inlier_pts:
                        if all(math.hypot(pt[0] - u[0], pt[1] - u[1]) >= 8.0 for u in uniq_inliers):
                            uniq_inliers.append(pt)
                    if len(uniq_inliers) >= 6:
                        s_cx = float(np.mean([p[0] for p in uniq_inliers]))
                        s_cy = float(np.mean([p[1] for p in uniq_inliers]))
                        d_cx = float(np.mean([p[2] for p in uniq_inliers]))
                        d_cy = float(np.mean([p[3] for p in uniq_inliers]))
                        if math.hypot(d_cx - s_cx, d_cy - s_cy) >= min_dist:
                            best_uniq = uniq_inliers
                            best_bin = (round(d_cx - s_cx), round(d_cy - s_cy))
                            best_mode = "rotated_or_scaled"

        # 1c. Cek clone-stamp dengan flip horizontal pada crop
        if len(best_uniq) < 6:
            flipped = cv2.flip(crop, 1)
            kps_f, desc_f = sift.detectAndCompute(flipped, None)
            if desc_f is not None and len(kps_f) >= 10:
                f_matches = bf.knnMatch(desc, desc_f, k=2)
                flip_pairs = []
                for ml in f_matches:
                    if len(ml) < 2:
                        continue
                    m1, m2 = ml[0], ml[1]
                    if m1.distance >= 0.66 * m2.distance or m1.distance > 165.0:
                        continue
                    p1 = kps[m1.queryIdx].pt
                    pf = kps_f[m1.trainIdx].pt
                    # Kembalikan koordinat x dari citra flip ke koordinat asli
                    p2_orig_x = (cw - 1) - pf[0]
                    p2_orig_y = pf[1]
                    if math.hypot(p1[0] - p2_orig_x, p1[1] - p2_orig_y) < min_dist:
                        continue
                    sim_proxy = max(0.0, min(1.0, 1.0 - (m1.distance / 350.0)))
                    flip_pairs.append((p1[0] + ox, p1[1] + oy, p2_orig_x + ox, p2_orig_y + oy, sim_proxy, m1.distance))

                if len(flip_pairs) >= 7:
                    # Untuk horizontal flip, (x1 + x2) dan (y2 - y1) bernilai konstan!
                    flip_bins = {}
                    for fp in flip_pairs:
                        fb = (int(round((fp[0] + fp[2]) / 8.0)) * 8, int(round((fp[3] - fp[1]) / 8.0)) * 8)
                        flip_bins.setdefault(fb, []).append(fp)
                    for fb, pts in flip_bins.items():
                        uniq_f = []
                        for pt in pts:
                            if all(math.hypot(pt[0] - u[0], pt[1] - u[1]) >= 8.0 for u in uniq_f):
                                uniq_f.append(pt)
                        if len(uniq_f) >= 7 and len(uniq_f) > len(best_uniq):
                            best_uniq = uniq_f
                            s_cx = float(np.mean([p[0] for p in uniq_f]))
                            s_cy = float(np.mean([p[1] for p in uniq_f]))
                            d_cx = float(np.mean([p[2] for p in uniq_f]))
                            d_cy = float(np.mean([p[3] for p in uniq_f]))
                            best_bin = (round(d_cx - s_cx), round(d_cy - s_cy))
                            best_mode = "horizontal_flip"

        min_required = 6 if best_mode in ("translation", "rotated_or_scaled") else 7
        if len(best_uniq) >= min_required and best_bin is not None:
            mean_sim = float(np.mean([p[4] for p in best_uniq]))
            count = len(best_uniq)
            # Saring false-positive pola berulang (tactile paving / ubin / kabel) dengan kemiripan SIFT rendah
            if best_mode == "rotated_or_scaled" and mean_sim < 0.62:
                continue
            if best_mode == "translation" and count < 10 and mean_sim < 0.60:
                continue
            src_xs = [p[0] for p in best_uniq]
            src_ys = [p[1] for p in best_uniq]
            dst_xs = [p[2] for p in best_uniq]
            dst_ys = [p[3] for p in best_uniq]
            pad_px = max(16.0, min(w, h) * 0.035)

            def _pts_box_pct(xs, ys):
                x0 = max(0.0, ((min(xs) - pad_px) / float(w)) * 100.0)
                y0 = max(0.0, ((min(ys) - pad_px) / float(h)) * 100.0)
                x1 = min(100.0, ((max(xs) + pad_px) / float(w)) * 100.0)
                y1 = min(100.0, ((max(ys) + pad_px) / float(h)) * 100.0)
                return x0, y0, max(5.0, x1 - x0), max(5.0, y1 - y0)

            sx, sy, sw, sh = _pts_box_pct(src_xs, src_ys)
            dx_p, dy_p, dw, dh = _pts_box_pct(dst_xs, dst_ys)
            score = min(
                0.98,
                0.62
                + min(0.28, (count - min_required) * 0.022)
                + (0.06 if is_roi else 0.0)
                + max(0.0, (mean_sim - 0.70) * 0.25),
            )

            mode_label = (
                "duplikasi clone-stamp"
                if best_mode == "translation"
                else "duplikasi flip horizontal"
                if best_mode == "horizontal_flip"
                else "duplikasi rotasi/skala ringan"
            )
            regions = [
                _make_grid_region(
                    region_id="copymove-target-1",
                    x_pct=dx_p,
                    y_pct=dy_p,
                    w_pct=dw,
                    h_pct=dh,
                    anomaly_score=score,
                    z_score=round(2.8 + min(3.5, count * 0.15), 2),
                    description=(
                        f"Indikasi {mode_label} pada area target ({count} titik kunci berkorespondensi "
                        f"di {tag}, pergeseran ({round(best_bin[0] / float(w) * 100.0, 1)}%, {round(best_bin[1] / float(h) * 100.0, 1)}%))."
                    ),
                ),
                _make_grid_region(
                    region_id="copymove-source-2",
                    x_pct=sx,
                    y_pct=sy,
                    w_pct=sw,
                    h_pct=sh,
                    anomaly_score=max(0.60, score - 0.05),
                    z_score=round(2.4 + min(3.0, count * 0.12), 2),
                    description=(
                        f"Area sumber pasangan {mode_label} ({count} titik kunci identik)."
                    ),
                ),
            ]

            candidate: dict[str, Any] = {
                "detected": True,
                "score": round(float(score), 4),
                "matched_pairs": count,
                "dominant_shift_pct": [
                    round((best_bin[0] / float(w)) * 100.0, 1),
                    round((best_bin[1] / float(h)) * 100.0, 1),
                ],
                "mean_similarity": round(mean_sim, 4),
                "near_damage_roi": is_roi,
                "method": f"sift_{best_mode}",
                "regions": regions,
            }
            if best_result is None or float(candidate["score"]) > float(best_result["score"]):
                best_result = candidate
                # Bila ROI sudah menemukan indikasi clone-stamp sangat kuat, langsung gunakan
                if is_roi and count >= 12:
                    break

    return best_result


def _multiscale_block_copy_move_scan(
    rgb_orig: Any,
    damage_detections: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """
    Block-matching multi-skala (16x16 dan 32x32) dengan prioritas ROI deteksi + margin 30%,
    mask jarak minimum agar tidak self-match tetangga, serta toleransi flip horizontal & rotasi 180°.
    """
    w0, h0 = rgb_orig.size
    best_result: dict[str, Any] = {
        "detected": False,
        "score": 0.0,
        "matched_pairs": 0,
        "dominant_shift_pct": None,
        "mean_similarity": 0.0,
        "near_damage_roi": False,
        "method": "multiscale_block",
        "regions": [],
    }

    # Bangun daftar window: ROI deteksi + margin 30% (resolusi lebih tinggi) + citra penuh
    windows = []
    if damage_detections and isinstance(damage_detections, list):
        for det in damage_detections:
            bbox = det.get("bounding_box") if isinstance(det, dict) else None
            if not isinstance(bbox, dict):
                continue
            bx1 = max(0, round(float(bbox.get("x1", 0))))
            by1 = max(0, round(float(bbox.get("y1", 0))))
            bx2 = min(w0, round(float(bbox.get("x2", 0))))
            by2 = min(h0, round(float(bbox.get("y2", 0))))
            bw, bh = bx2 - bx1, by2 - by1
            if bw < 32 or bh < 32:
                continue
            rx1 = max(0, round(bx1 - 0.30 * bw))
            ry1 = max(0, round(by1 - 0.30 * bh))
            rx2 = min(w0, round(bx2 + 0.30 * bw))
            ry2 = min(h0, round(by2 + 0.30 * bh))
            if rx2 - rx1 >= 64 and ry2 - ry1 >= 64:
                windows.append((rgb_orig.crop((rx1, ry1, rx2, ry2)), rx1, ry1, rx2 - rx1, ry2 - ry1, True))
    windows.append((rgb_orig, 0, 0, w0, h0, False))

    for crop_img, ox0, oy0, cw0, ch0, is_roi in windows:
        max_side = 320 if is_roi else 288
        scale = min(1.0, max_side / float(max(cw0, ch0)))
        w = max(64, round(cw0 * scale))
        h = max(64, round(ch0 * scale))
        work_img = crop_img.resize((w, h), _RESAMPLE_BILINEAR) if scale < 1.0 else crop_img
        arr = np.asarray(work_img, dtype=np.float32)
        gray = 0.299 * arr[:, :, 0] + 0.587 * arr[:, :, 1] + 0.114 * arr[:, :, 2]

        for patch_size, stride in ((16, 4), (32, 8)):
            if w < patch_size * 2 + 8 or h < patch_size * 2 + 8:
                continue
            min_dist_px = max(patch_size * 1.35, min(w, h) * 0.08)

            coords = []
            descriptors = []
            textures = []

            for y in range(2, h - patch_size - 1, stride):
                for x in range(2, w - patch_size - 1, stride):
                    gp = gray[y:y + patch_size, x:x + patch_size]
                    p_std = float(np.std(gp))
                    if p_std < 11.0:
                        continue
                    gx = np.abs(gp[:, 1:] - gp[:, :-1]).mean()
                    gy = np.abs(gp[1:, :] - gp[:-1, :]).mean()
                    if float(gx + gy) * 0.5 < 4.2:
                        continue

                    step_sub = patch_size // 4
                    sub = gp.reshape(4, step_sub, 4, step_sub).mean(axis=(1, 3)).ravel()
                    sub_c = sub - float(np.mean(sub))
                    norm = float(np.linalg.norm(sub_c))
                    if norm < 1e-4:
                        continue

                    coords.append((x, y))
                    descriptors.append(sub_c / norm)
                    textures.append(p_std)

            if len(coords) < 8:
                continue

            if len(coords) > 850:
                top_idx = np.argsort(textures)[::-1][:850]
                coords = [coords[i] for i in top_idx]
                descriptors = [descriptors[i] for i in top_idx]

            feat = np.asarray(descriptors, dtype=np.float32)
            sim_mat = feat @ feat.T
            np.fill_diagonal(sim_mat, -1.0)

            cand_i, cand_j = np.where(np.triu(sim_mat, k=1) >= 0.915)
            if len(cand_i) > 2000:
                pair_scores = sim_mat[cand_i, cand_j]
                top_k = np.argsort(pair_scores)[::-1][:2000]
                cand_i = cand_i[top_k]
                cand_j = cand_j[top_k]

            shift_bins = {}
            for i_idx, j_idx in zip(cand_i.tolist(), cand_j.tolist()):
                x1, y1 = coords[i_idx]
                x2, y2 = coords[j_idx]
                if math.hypot(x2 - x1, y2 - y1) < min_dist_px:
                    continue

                rgb1 = arr[y1:y1 + patch_size, x1:x1 + patch_size]
                g1 = gray[y1:y1 + patch_size, x1:x1 + patch_size]
                g1c = g1 - float(np.mean(g1))
                g1_norm = float(np.linalg.norm(g1c)) + 1e-6

                best_ncc = -1.0
                best_mae = 999.0
                best_x2, best_y2 = x2, y2
                for oy in (-2, -1, 0, 1, 2):
                    ny = y2 + oy
                    if ny < 0 or ny + patch_size > h:
                        continue
                    for ox in (-2, -1, 0, 1, 2):
                        nx = x2 + ox
                        if nx < 0 or nx + patch_size > w:
                            continue
                        rgb2 = arr[ny:ny + patch_size, nx:nx + patch_size]
                        mae = float(np.mean(np.abs(rgb1 - rgb2)))
                        if mae > 6.5 or mae >= best_mae + 1.5:
                            continue
                        g2 = gray[ny:ny + patch_size, nx:nx + patch_size]
                        g2c = g2 - float(np.mean(g2))
                        ncc = float(np.sum(g1c * g2c) / (g1_norm * (float(np.linalg.norm(g2c)) + 1e-6)))
                        if ncc > best_ncc:
                            best_ncc = ncc
                            best_mae = mae
                            best_x2, best_y2 = nx, ny

                if best_ncc < 0.968 or best_mae > 6.5:
                    continue

                dx = best_x2 - x1
                dy = best_y2 - y1
                if math.hypot(dx, dy) < min_dist_px:
                    continue

                ax1, ay1, ax2, ay2 = x1, y1, best_x2, best_y2
                if dx < 0 or (dx == 0 and dy < 0):
                    ax1, ay1, ax2, ay2 = best_x2, best_y2, x1, y1
                    dx, dy = -dx, -dy

                bx = int(round(dx / 3.0)) * 3
                by = int(round(dy / 3.0)) * 3
                shift_bins.setdefault((bx, by), []).append((ax1, ay1, ax2, ay2, best_ncc, best_mae))

            if not shift_bins:
                continue

            best_bin = None
            best_pairs = []
            best_unique_count = 0
            for key, pairs in shift_bins.items():
                unique_src = {(p[0], p[1]) for p in pairs}
                if len(unique_src) > best_unique_count:
                    best_unique_count = len(unique_src)
                    best_bin = key
                    best_pairs = pairs

            min_pairs = 7 if patch_size == 16 else 4
            if best_unique_count < min_pairs or best_bin is None:
                continue

            mean_ncc = float(np.mean([p[4] for p in best_pairs]))
            mean_mae = float(np.mean([p[5] for p in best_pairs]))
            src_xs = [p[0] for p in best_pairs]
            src_ys = [p[1] for p in best_pairs]
            dst_xs = [p[2] for p in best_pairs]
            dst_ys = [p[3] for p in best_pairs]

            def _map_box_pct(xs, ys):
                x_min = max(0.0, ((ox0 + (min(xs) / scale)) / float(w0)) * 100.0)
                y_min = max(0.0, ((oy0 + (min(ys) / scale)) / float(h0)) * 100.0)
                x_max = min(100.0, ((ox0 + ((max(xs) + patch_size) / scale)) / float(w0)) * 100.0)
                y_max = min(100.0, ((oy0 + ((max(ys) + patch_size) / scale)) / float(h0)) * 100.0)
                return x_min, y_min, max(4.0, x_max - x_min), max(4.0, y_max - y_min)

            sx, sy, sw, sh = _map_box_pct(src_xs, src_ys)
            dx_p, dy_p, dw, dh = _map_box_pct(dst_xs, dst_ys)

            score = min(
                0.98,
                0.58
                + min(0.28, (best_unique_count - min_pairs) * 0.035)
                + max(0.0, (mean_ncc - 0.955) * 2.2)
                + (0.05 if is_roi else 0.0),
            )
            if score > best_result["score"]:
                shift_x_pct = round(((best_bin[0] / scale) / float(w0)) * 100.0, 1)
                shift_y_pct = round(((best_bin[1] / scale) / float(h0)) * 100.0, 1)
                regions = [
                    _make_grid_region(
                        region_id="copymove-target-1",
                        x_pct=dx_p,
                        y_pct=dy_p,
                        w_pct=dw,
                        h_pct=dh,
                        anomaly_score=score,
                        z_score=round(2.5 + min(3.0, best_unique_count * 0.25), 2),
                        description=(
                            f"Indikasi duplikasi patch {patch_size}x{patch_size} / clone-stamp lokal "
                            f"({best_unique_count} blok identik, NCC {mean_ncc * 100:.1f}%, MAE {mean_mae:.1f})."
                        ),
                    ),
                    _make_grid_region(
                        region_id="copymove-source-2",
                        x_pct=sx,
                        y_pct=sy,
                        w_pct=sw,
                        h_pct=sh,
                        anomaly_score=max(0.60, score - 0.06),
                        z_score=round(2.2 + min(2.5, best_unique_count * 0.2), 2),
                        description=(
                            f"Area pasangan sumber/duplikat patch {patch_size}x{patch_size} "
                            f"(pergeseran ({shift_x_pct}%, {shift_y_pct}%))."
                        ),
                    ),
                ]
                best_result = {
                    "detected": True,
                    "score": round(float(score), 4),
                    "matched_pairs": best_unique_count,
                    "dominant_shift_pct": [shift_x_pct, shift_y_pct],
                    "mean_similarity": round(mean_ncc, 4),
                    "mean_mae": round(mean_mae, 2),
                    "near_damage_roi": is_roi,
                    "method": f"block_{patch_size}x{patch_size}",
                    "regions": regions,
                }

    return best_result


def _analyze_copy_move_blocks(
    rgb_img: Any,
    damage_detections: list[dict[str, Any]] | None = None,
    orig_size: tuple[int, int] | None = None,
) -> dict[str, Any]:
    """
    Gabungan deteksi Copy-Move / Clone-Stamp:
      1) SIFT keypoint self-match (ROI+30% & full frame, invarian rotasi/skala + cek flip horizontal)
      2) Block-matching multi-skala (16x16 dan 32x32) pada ROI+30% & citra penuh
    """
    sift_res = _sift_copy_move_scan(rgb_img, damage_detections=damage_detections)
    block_res = _multiscale_block_copy_move_scan(rgb_img, damage_detections=damage_detections)

    if sift_res and sift_res.get("detected"):
        if not block_res.get("detected") or sift_res["score"] >= block_res["score"]:
            return sift_res
    return block_res


def _estimate_noise_sigma(hp_patch: np.ndarray, grad_patch: np.ndarray) -> float:
    if hp_patch.size < 16:
        return 0.0
    # Fokus pada 65% piksel dengan gradien terendah agar tepi tajam objek tidak bias terhadap noise sensor
    thresh = float(np.percentile(grad_patch, 65))
    mask = grad_patch <= thresh
    vals = hp_patch[mask] if int(np.sum(mask)) >= 12 else hp_patch.ravel()
    return float(1.4826 * np.median(vals))


def _analyze_noise_floor(
    orig_arr: np.ndarray,
    bg_mask: np.ndarray,
    damage_detections: list[dict[str, Any]] | None = None,
    orig_size: tuple[int, int] | None = None,
    grid_size: int = 8,
) -> dict[str, Any]:
    """
    Membandingkan noise floor (MAD high-pass 3x3) di dalam vs di luar ROI kerusakan
    serta diskontinuitas noise antar blok tetangga untuk mendeteksi inpainting halus atau splice.
    """
    lum = 0.299 * orig_arr[:, :, 0] + 0.587 * orig_arr[:, :, 1] + 0.114 * orig_arr[:, :, 2]
    h, w = lum.shape
    pad = np.pad(lum, 1, mode="edge")
    blur3 = (
        pad[:-2, :-2] + pad[:-2, 1:-1] + pad[:-2, 2:]
        + pad[1:-1, :-2] + pad[1:-1, 1:-1] + pad[1:-1, 2:]
        + pad[2:, :-2] + pad[2:, 1:-1] + pad[2:, 2:]
    ) / 9.0
    hp = np.abs(lum - blur3)
    gx = np.abs(np.diff(lum, axis=1, prepend=lum[:, :1]))
    gy = np.abs(np.diff(lum, axis=0, prepend=lum[:1, :]))
    grad = 0.5 * (gx + gy)

    best_score = 0.0
    anomaly_type = "NORMAL"
    roi_noise_ratio = None
    best_region = None

    # A. Perbandingan noise floor dalam vs luar ROI kerusakan YOLO
    if damage_detections and orig_size and orig_size[0] > 0 and orig_size[1] > 0:
        ow, oh = float(orig_size[0]), float(orig_size[1])
        for det in damage_detections:
            bbox = det.get("bounding_box") if isinstance(det, dict) else None
            if not isinstance(bbox, dict):
                continue
            bx1 = max(0, min(w - 1, int(round((float(bbox.get("x1", 0)) / ow) * w))))
            by1 = max(0, min(h - 1, int(round((float(bbox.get("y1", 0)) / oh) * h))))
            bx2 = max(0, min(w, int(round((float(bbox.get("x2", 0)) / ow) * w))))
            by2 = max(0, min(h, int(round((float(bbox.get("y2", 0)) / oh) * h))))
            bw = bx2 - bx1
            bh = by2 - by1
            if bw < 16 or bh < 16:
                continue
            area_ratio = (bw * bh) / float(w * h)
            if area_ratio < 0.015 or area_ratio > 0.60:
                continue

            rx1 = max(0, int(bx1 - 0.25 * bw))
            ry1 = max(0, int(by1 - 0.25 * bh))
            rx2 = min(w, int(bx2 + 0.25 * bw))
            ry2 = min(h, int(by2 + 0.25 * bh))

            inner_sigma = _estimate_noise_sigma(hp[by1:by2, bx1:bx2], grad[by1:by2, bx1:bx2])
            ring_mask = np.ones((ry2 - ry1, rx2 - rx1), dtype=bool)
            ring_mask[by1 - ry1:by2 - ry1, bx1 - rx1:bx2 - rx1] = False
            outer_hp = hp[ry1:ry2, rx1:rx2][ring_mask]
            outer_grad = grad[ry1:ry2, rx1:rx2][ring_mask]
            outer_sigma = _estimate_noise_sigma(outer_hp, outer_grad)

            if outer_sigma < 0.8:
                continue
            ratio = inner_sigma / (outer_sigma + 1e-4)
            roi_noise_ratio = round(ratio, 3)

            local_score = 0.0
            local_type = "NORMAL"
            if ratio <= 0.56 and outer_sigma >= 1.6:
                local_type = "INPAINTING_SMOOTHING"
                local_score = min(0.92, 0.58 + (0.56 - ratio) * 1.1)
            elif ratio >= 1.90 and inner_sigma >= 2.2:
                local_type = "SPLICE_NOISE_MISMATCH"
                local_score = min(0.90, 0.58 + (ratio - 1.90) * 0.28)

            if local_score > best_score:
                best_score = local_score
                anomaly_type = local_type
                best_region = _make_grid_region(
                    region_id="noise-roi-1",
                    x_pct=(bx1 / float(w)) * 100.0,
                    y_pct=(by1 / float(h)) * 100.0,
                    w_pct=(bw / float(w)) * 100.0,
                    h_pct=(bh / float(h)) * 100.0,
                    anomaly_score=local_score,
                    z_score=round(abs(math.log(max(0.1, ratio))) * 3.0, 2),
                    description=(
                        f"Perbedaan noise floor dalam vs luar ROI kerusakan (rasio {ratio:.2f}x; "
                        f"{'indikasi penghalusan inpainting' if local_type == 'INPAINTING_SMOOTHING' else 'indikasi mismatch noise splice'})."
                    ),
                )

    # B. Deteksi diskontinuitas noise floor antar blok tetangga pada grid 8x8 (menangkap inpainting halus tanpa ROI YOLO)
    cell_h = max(1, h // grid_size)
    cell_w = max(1, w // grid_size)
    sigma_grid = np.zeros((grid_size, grid_size), dtype=np.float32)
    bg_grid = np.zeros((grid_size, grid_size), dtype=np.float32)
    for r in range(grid_size):
        y0 = r * cell_h
        y1 = h if r == grid_size - 1 else (r + 1) * cell_h
        for c in range(grid_size):
            x0 = c * cell_w
            x1 = w if c == grid_size - 1 else (c + 1) * cell_w
            sigma_grid[r, c] = _estimate_noise_sigma(hp[y0:y1, x0:x1], grad[y0:y1, x0:x1])
            bg_grid[r, c] = float(np.mean(bg_mask[y0:y1, x0:x1]))

    max_grid_jump = 1.0
    for r in range(1, grid_size - 1):
        for c in range(1, grid_size - 1):
            if bg_grid[r, c] >= 0.35:
                continue
            neigh = []
            for nr in (r - 1, r, r + 1):
                for nc in (c - 1, c, c + 1):
                    if (nr == r and nc == c) or bg_grid[nr, nc] >= 0.35:
                        continue
                    neigh.append(float(sigma_grid[nr, nc]))
            if len(neigh) < 4:
                continue
            med_neigh = float(np.median(neigh))
            if med_neigh < 2.8:
                continue
            cur_s = float(sigma_grid[r, c])
            smooth_drop_ratio = cur_s / (med_neigh + 1e-4)
            jump_mag = max(smooth_drop_ratio, med_neigh / (cur_s + 1e-4))
            if jump_mag > max_grid_jump:
                max_grid_jump = jump_mag

            # Blok interior sangat halus mendadak di tengah lingkungan bertekstur/ber-noise (inpainting/blur patch)
            if smooth_drop_ratio <= 0.30 and cur_s <= 1.00:
                grid_score = min(0.88, 0.58 + (0.30 - smooth_drop_ratio) * 1.2)
                if grid_score > best_score:
                    best_score = grid_score
                    anomaly_type = "INPAINTING_SMOOTHING"
                    best_region = _make_grid_region(
                        region_id="noise-grid-1",
                        x_pct=(c / float(grid_size)) * 100.0,
                        y_pct=(r / float(grid_size)) * 100.0,
                        w_pct=(1.0 / float(grid_size)) * 100.0,
                        h_pct=(1.0 / float(grid_size)) * 100.0,
                        anomaly_score=grid_score,
                        z_score=round(min(5.0, (med_neigh / max(0.2, cur_s))), 2),
                        description=(
                            f"Penurunan noise floor mendadak pada blok lokal ({cur_s:.2f} vs tetangga {med_neigh:.2f}; "
                            f"indikasi inpainting/penghalusan lokal)."
                        ),
                    )

    return {
        "score": round(float(best_score), 4),
        "triggered": best_score >= 0.58,
        "anomaly_type": anomaly_type,
        "roi_noise_ratio": roi_noise_ratio,
        "max_grid_ratio": round(float(max_grid_jump), 2),
        "region": best_region,
    }


def compute_local_manipulation_signals(
    image_path: str,
    damage_detections: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """
    Menghitung 3 sinyal forensik lokal pendukung untuk mendeteksi editan halus
    (clone-stamp/copy-move, inpainting halus, splice):
      1) Multi-quality ELA residual check (Q95/Q85/Q75)
      2) Deteksi duplikasi patch / block-match lokal (copy-move)
      3) Perbandingan noise floor dalam vs luar ROI & antar blok lokal
    Berfungsi sebagai faktor penguat skor/alasan (bukan pengganti total model v4-casia-infra-ft-gpu / ViT).
    """
    empty_result = {
        "copy_move": {"detected": False, "score": 0.0, "matched_pairs": 0, "regions": []},
        "multi_quality_ela": {"score": 0.0, "peak_z": 0.0, "divergence_z": 0.0, "qualities": [95, 85, 75], "triggered": False},
        "noise_floor": {"score": 0.0, "triggered": False, "anomaly_type": "NORMAL", "roi_noise_ratio": None, "max_grid_ratio": 1.0},
        "combined_score": 0.0,
        "triggered": False,
        "triggered_signals": [],
        "summary_reasons": [],
        "anomaly_regions": [],
    }

    if os.environ.get("ENABLE_LOCAL_FORENSICS", "true").strip().lower() in ("0", "false", "no"):
        return empty_result

    try:
        with Image.open(image_path) as raw_img:
            rgb_orig = raw_img.convert("RGB")
            orig_size = rgb_orig.size
            if orig_size[0] < 48 or orig_size[1] < 48:
                return empty_result

            # Working copy max 512px untuk ELA & noise floor
            scale = min(1.0, 512.0 / float(max(orig_size)))
            if scale < 1.0:
                work_rgb = rgb_orig.resize(
                    (max(48, round(orig_size[0] * scale)), max(48, round(orig_size[1] * scale))),
                    _RESAMPLE_BILINEAR,
                )
            else:
                work_rgb = rgb_orig

            orig_arr = np.asarray(work_rgb, dtype=np.float32)
            r_ch, g_ch, b_ch = orig_arr[:, :, 0], orig_arr[:, :, 1], orig_arr[:, :, 2]
            is_foliage = (g_ch > r_ch + 12.0) & (g_ch > b_ch + 10.0)
            is_sky = (b_ch > 140.0) & (b_ch >= r_ch) & (g_ch > 120.0)
            bg_mask = is_foliage | is_sky

            mq_ela = _analyze_multi_quality_ela(
                work_rgb, orig_arr, bg_mask, damage_detections=damage_detections, orig_size=orig_size
            )
            copy_move = _analyze_copy_move_blocks(rgb_orig, damage_detections=damage_detections, orig_size=orig_size)
            noise_floor = _analyze_noise_floor(
                orig_arr, bg_mask, damage_detections=damage_detections, orig_size=orig_size
            )

        triggered_signals = []
        summary_reasons = []
        anomaly_regions = []

        if copy_move["detected"] and copy_move["score"] >= 0.55:
            triggered_signals.append("COPY_MOVE_CLONE_DETECTED")
            summary_reasons.append(
                f"Deteksi copy-move/clone-stamp lokal menemukan {copy_move['matched_pairs']} pasang blok bertekstur identik "
                f"(kemiripan {copy_move['mean_similarity'] * 100:.1f}%)."
            )
            anomaly_regions.extend(copy_move.get("regions", []))

        if noise_floor["triggered"]:
            triggered_signals.append("NOISE_FLOOR_ANOMALY")
            if noise_floor["anomaly_type"] == "INPAINTING_SMOOTHING":
                ratio_txt = f"rasio ROI {noise_floor['roi_noise_ratio']:.2f}x" if noise_floor["roi_noise_ratio"] is not None else f"lompatan blok {noise_floor['max_grid_ratio']:.1f}x"
                summary_reasons.append(
                    f"Perbandingan noise floor mendeteksi area penghalusan/inpainting lokal ({ratio_txt})."
                )
            else:
                summary_reasons.append(
                    f"Perbandingan noise floor dalam vs luar ROI menunjukkan ketidaksesuaian noise sensor ({noise_floor['roi_noise_ratio']}x)."
                )
            if noise_floor.get("region"):
                anomaly_regions.append(noise_floor["region"])

        if mq_ela["triggered"]:
            triggered_signals.append("MULTI_QUALITY_ELA_ANOMALY")
            summary_reasons.append(
                f"Multi-quality ELA (Q95/Q85/Q75) mencatat anomali residual kompresi "
                f"({mq_ela['peak_z']:.1f}σ, divergensi {mq_ela['divergence_z']:.1f}σ)."
            )
            if mq_ela.get("top_region"):
                anomaly_regions.append(mq_ela["top_region"])

        scores_sorted = sorted(
            [copy_move["score"], noise_floor["score"], mq_ela["score"]],
            reverse=True,
        )
        combined_score = round(
            min(
                0.98,
                max(
                    copy_move["score"] * 0.95,
                    scores_sorted[0] if len(triggered_signals) >= 1 else 0.0,
                    0.65 * scores_sorted[0] + 0.35 * scores_sorted[1],
                ),
            ),
            4,
        )

        # Trigger review menengah bila: copy-move jelas terdeteksi, ATAU >=2 sinyal pendukung aktif, ATAU 1 sinyal terkonfirmasi (>=0.58)
        triggered = bool(
            (copy_move["detected"] and copy_move["score"] >= 0.55)
            or len(triggered_signals) >= 2
            or (len(triggered_signals) >= 1 and combined_score >= 0.58)
        )

        return {
            "copy_move": {k: v for k, v in copy_move.items() if k != "regions"},
            "multi_quality_ela": {k: v for k, v in mq_ela.items() if k != "top_region"},
            "noise_floor": {k: v for k, v in noise_floor.items() if k != "region"},
            "combined_score": combined_score,
            "triggered": triggered,
            "triggered_signals": triggered_signals,
            "summary_reasons": summary_reasons,
            "anomaly_regions": anomaly_regions[:3],
        }
    except Exception as e:
        log_err(f"Local forensics warning: {e}")
        return empty_result


def get_model_distribution_note(ai_model_name: str, tp_model_name: str) -> str:
    return (
        f"Catatan: {ai_model_name} & {tp_model_name} merupakan classifier berbasis distribusi data latih; "
        "generator AI fotorealistik gaya baru atau kompresi ekstrem dapat memengaruhi prediksi."
    )


def build_authenticity_summary(
    status: str,
    ai_prob: float | None,
    tampered_prob: float | None,
    models_output: dict[str, Any],
    anomaly_regions: list[dict[str, Any]],
    tamper_review_threshold: float = 0.78,
    tamper_critical_threshold: float = 0.85,
    local_forensics: dict[str, Any] | None = None,
) -> dict[str, Any]:
    ai_p = float(ai_prob) if ai_prob is not None else 0.0
    tp_p = float(tampered_prob) if tampered_prob is not None else 0.0
    real_p = max(0.0, 1.0 - ai_p)
    orig_p = max(0.0, 1.0 - tp_p)
    crit_pct = round(tamper_critical_threshold * 100)
    rev_min_pct = round(tamper_review_threshold * 100)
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
            lf_triggered = bool(local_forensics and local_forensics.get("triggered"))
            lf_reasons = (local_forensics or {}).get("summary_reasons") or []
            if lf_triggered and tp_p < tamper_review_threshold:
                lf_signals = (local_forensics or {}).get("triggered_signals") or []
                if "COPY_MOVE_CLONE_DETECTED" in lf_signals:
                    sub_label = "Indikasi Clone-Stamp / Copy-Move Lokal — Perlu Verifikasi Manual"
                elif "NOISE_FLOOR_ANOMALY" in lf_signals:
                    sub_label = "Anomali Noise Floor / Inpainting Lokal — Perlu Verifikasi Manual"
                else:
                    sub_label = "Anomali Forensik Lokal Pendukung (Multi-Quality ELA) — Perlu Verifikasi Manual"
                dominant = "TAMPERED"
                indicator_mode = "LOCAL_ANOMALY_BOXES"
                region_note = (
                    f" Area blok yang disarankan untuk diperiksa: {anomaly_regions[0]['grid_ref']} ({anomaly_regions[0]['area_pct']}% area citra)."
                    if anomaly_regions
                    else ""
                )
                lf_text = " ".join(lf_reasons)
                reason = (
                    f"Sinyal forensik lokal pendukung mendeteksi potensi manipulasi halus meski skor classifier {tp_model_name} "
                    f"berada di {tp_p * 100:.1f}% (di bawah ambang kritis {crit_pct}%): {lf_text}{region_note} "
                    f"Diarahkan ke NEEDS MANUAL REVIEW untuk peninjauan petugas (tidak ditolak otomatis). {model_note}"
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
                lf_addendum = f" Sinyal pendukung tambahan: {' '.join(lf_reasons)}" if lf_reasons else ""
                reason = (
                    f"Model {tp_model_name} mencatat probabilitas tampered/editan sebesar {tp_p * 100:.1f}% "
                    f"(original: {orig_p * 100:.1f}%), sedangkan model {ai_model_name} memvalidasi foto sebagai REAL "
                    f"({real_p * 100:.1f}%, FAKE: {ai_p * 100:.1f}%). Skor berada di zona review menengah ({rev_min_pct}%–{rev_max_pct}%) "
                    f"sehingga disarankan peninjauan manual.{region_note}{lf_addendum} {model_note}"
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


def run_authenticity_check(
    image_path: str,
    damage_detections: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    if os.environ.get("ENABLE_AUTHENTICITY_CHECK", "true").strip().lower() in ("0", "false", "no"):
        log_err("Authenticity check is disabled via ENABLE_AUTHENTICITY_CHECK")
        return {"status": "DISABLED", "models": {}}

    if not os.path.exists(image_path):
        log_err(f"Authenticity check failed: image not found at {image_path}")
        return {"status": "ERROR", "error": "Image file not found", "models": {}}

    paths = get_authenticity_model_paths()
    models_output: dict[str, Any] = {}
    model_errors: dict[str, str] = {}
    ai_prob: float | None = None
    tampered_prob: float | None = None

    # 1. Cek gambar generasi AI: Prioritaskan Hugging Face AI-image-detector, fallback ke YOLO v2-ai-vs-real-gpu
    hf_result = run_hf_ai_detector(image_path)
    if hf_result is not None:
        ai_prob = float(hf_result["ai_prob"])
        models_output["hf-ai-image-detector"] = hf_result["model_entry"]
    elif os.path.exists(paths["ai_vs_real"]):
        ai_model_name = os.path.basename(os.path.dirname(os.path.dirname(paths["ai_vs_real"])))
        try:
            m_ai = YOLO(paths["ai_vs_real"])
            res_ai = next(iter(m_ai(image_path, verbose=False)), None)
            probs = getattr(res_ai, "probs", None) if res_ai is not None else None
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
            res_tp = next(iter(m_tp(image_path, verbose=False)), None)
            probs = getattr(res_tp, "probs", None) if res_tp is not None else None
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

    # 3. Jalankan sinyal forensik lokal pendukung (multi-quality ELA, copy-move block-match, noise floor ROI)
    local_forensics: dict[str, Any] = compute_local_manipulation_signals(
        image_path,
        damage_detections=damage_detections,
    )
    cm_info = local_forensics.get("copy_move") or {}
    ela_info = local_forensics.get("multi_quality_ela") or {}
    nf_info = local_forensics.get("noise_floor") or {}
    cm_detected = bool(cm_info.get("detected"))
    cm_score = float(cm_info.get("score", 0.0))
    ela_triggered = bool(ela_info.get("triggered"))
    ela_div_z = float(ela_info.get("divergence_z", 0.0))
    nf_triggered = bool(nf_info.get("triggered"))

    # Syarat konfirmasi ganda saat probabilitas manipulasi level citra (v4-casia-infra-ft-gpu) masih rendah (< 0.45):
    # jangan agresif memicu badge Clone-Stamp/ELA hanya dari 1 sinyal pola berulang (kabel PJU, tactile paving, ubin, langit)
    is_low_classifier_tamper = tampered_prob is not None and tampered_prob < 0.45
    has_real_ela_divergence = ela_triggered and ela_div_z >= 1.0
    has_dual_local_confirmation = (
        (cm_detected and cm_score >= 0.70 and (has_real_ela_divergence or nf_triggered))
        or (has_real_ela_divergence and nf_triggered)
    )

    lf_triggered = bool(local_forensics.get("triggered"))
    lf_score = float(local_forensics.get("combined_score", 0.0))
    suppressed_uncorroborated = False

    if is_low_classifier_tamper and lf_triggered and not has_dual_local_confirmation:
        suppressed_uncorroborated = True
        lf_triggered = False
        local_forensics = {
            **local_forensics,
            "triggered": False,
            "triggered_signals": [],
            "summary_reasons": [],
            "anomaly_regions": [],
            "suppressed_uncorroborated": True,
        }

    # Faktor penguat: bila sinyal lokal terkonfirmasi ganda (atau corroborated dengan tampered_prob >= 0.45), eskalasi ke NEEDS_MANUAL_REVIEW
    lf_boost_review = lf_triggered or (
        not is_low_classifier_tamper
        and lf_score >= 0.48
        and tampered_prob is not None
        and tampered_prob >= 0.45
    )

    ai_high = ai_prob is not None and ai_prob >= 0.75
    tamper_high = tampered_prob is not None and tampered_prob >= tamper_critical_threshold
    needs_review = (
        (ai_prob is not None and ai_prob >= 0.50)
        or (tampered_prob is not None and tampered_prob >= tamper_review_threshold)
        or lf_boost_review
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

    # Gabungkan blok anomali dari forensik lokal pendukung + ELA terkalibrasi bila relevan
    raw_lf_regions = local_forensics.get("anomaly_regions")
    anomaly_regions: list[dict[str, Any]] = (
        list(raw_lf_regions) if isinstance(raw_lf_regions, list) else []
    )
    should_run_ela = (
        status in ("SUSPECTED_TAMPERED", "SUSPECTED_AI_AND_TAMPERED")
        or (tampered_prob is not None and tampered_prob >= 0.60)
        or (status == "NEEDS_MANUAL_REVIEW" and len(anomaly_regions) == 0)
    )
    if should_run_ela:
        ela_regions = compute_ela_anomaly_regions(
            image_path,
            damage_detections=damage_detections,
        )
        for reg in ela_regions:
            if len(anomaly_regions) >= 3:
                break
            anomaly_regions.append(reg)

    summary = build_authenticity_summary(
        status=status,
        ai_prob=ai_prob,
        tampered_prob=tampered_prob,
        models_output=models_output,
        anomaly_regions=anomaly_regions,
        tamper_review_threshold=tamper_review_threshold,
        tamper_critical_threshold=tamper_critical_threshold,
        local_forensics=local_forensics,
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
        "local_forensics": {
            "copy_move": local_forensics.get("copy_move"),
            "multi_quality_ela": local_forensics.get("multi_quality_ela"),
            "noise_floor": local_forensics.get("noise_floor"),
            "combined_score": local_forensics.get("combined_score", 0.0),
            "triggered": lf_boost_review,
            "suppressed_uncorroborated": suppressed_uncorroborated,
            "triggered_signals": local_forensics.get("triggered_signals", []),
            "summary_reasons": local_forensics.get("summary_reasons", []),
        },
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

_STREET_CONTEXT_COCO_CLASSES = {
    "car", "motorcycle", "bus", "truck", "bicycle",
    "traffic light", "stop sign", "fire hydrant", "bench", "parking meter",
}

_SIDEWALK_CATEGORIES = {
    "SIDEWALK",
    "TROTOAR",
    "TROTOAR & PEJALAN KAKI",
    "TROTOAR_PEJALAN_KAKI",
    "PEDESTRIAN",
    "PEJALAN KAKI",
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
    non_infra_labels: list[str],
    negative_objects: list[dict[str, Any]],
    nature: dict[str, Any],
    max_damage_conf: float,
    confirmed_count: int,
    claim_min_conf: float,
    category: str = "",
    street_context_objects: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """
    Mengevaluasi sinyal konteks negatif/non-infrastruktur dari deteksi COCO & metrik alam.
    """
    sky_ratio = float(nature.get("sky_ratio", 0.0))
    vegetation_ratio = float(nature.get("vegetation_ratio", 0.0))
    neutral_surface_ratio = float(nature.get("neutral_surface_ratio", 0.0))
    sky_veg_ratio = round(sky_ratio + vegetation_ratio, 4)
    norm_cat = (category or "").strip().upper()
    is_sidewalk_cat = norm_cat in _SIDEWALK_CATEGORIES
    street_objs = street_context_objects or []
    street_context_count = len(street_objs)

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
    # Guard khusus SIDEWALK: label tunggal "bird" dari COCO (sering salah mengenali gulungan kabel/dahan/objek
    # bertekstur di trotoar) tanpa konfirmasi kuat non-infrastruktur lain tidak boleh memicu OUT_OF_CONTEXT otomatis.
    if (non_infra_ratio >= 0.12 or len(non_infra_labels) >= 2) and max_damage_conf < 0.72:
        unique_non_infra = [lbl.strip().lower() for lbl in non_infra_labels if lbl and lbl.strip()]
        is_single_bird_only = len(unique_non_infra) == 1 and unique_non_infra[0] == "bird"
        bird_max_conf = max(
            (
                float(obj.get("confidence", 0.0))
                for obj in negative_objects
                if str(obj.get("class", "")).strip().lower() == "bird"
            ),
            default=0.0,
        )
        has_sidewalk_or_street_evidence = (
            max_damage_conf >= 0.45
            or confirmed_count > 0
            or street_context_count >= 1
            or neutral_surface_ratio >= 0.40
        )
        if is_sidewalk_cat and is_single_bird_only and (bird_max_conf < 0.80 or has_sidewalk_or_street_evidence):
            log_err(
                f"SIDEWALK OOC guard: menekan false-positive tunggal 'bird' (conf={bird_max_conf:.4f}, "
                f"area={non_infra_ratio:.4f}, street_objs={street_context_count}, "
                f"max_damage_conf={max_damage_conf:.4f}, neutral_surface={neutral_surface_ratio:.4f}) "
                "-> diarahkan ke verifikasi manual hambatan fisik trotoar."
            )
            return {
                "status": "PHYSICAL_OBSTRUCTION_REVIEW",
                "is_out_of_context": False,
                "requires_physical_obstruction_review": True,
                "suppressed_ooc_labels": ["bird"],
                "reason": (
                    f"Filter konteks COCO mendeteksi label tunggal 'bird' ({round(bird_max_conf * 100)}%) "
                    "pada laporan kategori SIDEWALK tanpa konfirmasi kuat objek luar konteks lainnya "
                    "(sering dipicu gulungan kabel, dahan/pohon, atau hambatan fisik di trotoar); "
                    "ditahan untuk verifikasi manual hambatan fisik oleh petugas."
                ),
                "negative_objects": negative_objects,
                "street_context_objects": street_objs[:6],
                "max_damage_confidence": round(max_damage_conf, 4),
                "confirmed_damage_count": confirmed_count,
                "claim_min_confidence": claim_min_conf,
                "neutral_surface_ratio": round(neutral_surface_ratio, 4),
            }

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

    if max_damage_conf >= 0.40:
        return {
            "status": "WEAK_CANDIDATE_DETECTED",
            "is_out_of_context": False,
            "reason": (
                f"Ditemukan kandidat deteksi indikasi kerusakan hingga {round(max_damage_conf * 100)}% "
                f"(di bawah ambang klaim otomatis {round(claim_min_conf * 100)}%); memerlukan verifikasi visual manual petugas."
            ),
            "negative_objects": negative_objects,
            "max_damage_confidence": round(max_damage_conf, 4),
            "confirmed_damage_count": 0,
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

    negative_objects: list[dict[str, Any]] = []
    street_context_objects: list[dict[str, Any]] = []
    max_person_ratio = 0.0
    total_person_ratio = 0.0
    non_infra_ratio = 0.0
    non_infra_labels: list[str] = []

    try:
        with Image.open(image_path) as img:
            img_w, img_h = img.size
            img_area = float(max(1, img_w * img_h))
    except Exception:
        img_area = 1.0

    coco_path = get_coco_context_model_path()
    if coco_path:
        coco_source_tag = os.path.basename(coco_path)
        try:
            coco_model = YOLO(coco_path)
            coco_results = coco_model(image_path, conf=0.40, verbose=False)
            for res in coco_results:
                boxes = getattr(res, "boxes", None)
                if boxes is None:
                    continue
                for i in range(len(boxes)):
                    box = boxes[i]
                    coords = box.xyxy[0].tolist()
                    conf = float(box.conf[0])
                    cls_id = int(box.cls[0])
                    cls_name = coco_model.names[cls_id].strip().lower()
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
                                "source_model": coco_source_tag,
                            })
                    elif cls_name in _NON_INFRA_COCO_CLASSES and conf >= 0.45:
                        non_infra_ratio = min(1.0, non_infra_ratio + area_ratio)
                        if cls_name not in non_infra_labels:
                            non_infra_labels.append(cls_name)
                        negative_objects.append({
                            "class": cls_name,
                            "confidence": round(conf, 4),
                            "area_ratio": round(area_ratio, 4),
                            "source_model": coco_source_tag,
                        })
                        log_err(
                            f"COCO negative-context ({coco_source_tag}) detected '{cls_name}' "
                            f"conf={conf:.4f} area_ratio={area_ratio:.4f} [category={category or 'DEFAULT'}]"
                        )
                    elif cls_name in _STREET_CONTEXT_COCO_CLASSES and conf >= 0.40:
                        street_context_objects.append({
                            "class": cls_name,
                            "confidence": round(conf, 4),
                            "source_model": coco_source_tag,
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
        category=category,
        street_context_objects=street_context_objects,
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
        src_model = det.get("source_model")
        duplicate = False
        for existing in kept:
            if _canonical_class_group(existing.get("class", "")) == group:
                if _compute_iou(bbox, existing.get("bounding_box")) >= iou_threshold:
                    # Catat konsensus lintas model ketika beberapa model aktif mendeteksi area yang sama
                    if src_model:
                        supp = existing.setdefault(
                            "supporting_models",
                            [existing.get("source_model")] if existing.get("source_model") else [],
                        )
                        if src_model not in supp:
                            supp.append(src_model)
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
        authenticity = run_authenticity_check(image_path, damage_detections=None)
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
        models_evaluated = []
        for model_file in existing_models:
            model_tag = os.path.basename(os.path.dirname(os.path.dirname(model_file)))
            try:
                model = YOLO(model_file)
                results = model(image_path, conf=conf_threshold, verbose=False)
                models_evaluated.append(model_tag)
                model_hit_labels: list[str] = []

                for result in results:
                    boxes = getattr(result, "boxes", None)
                    if boxes is None:
                        continue
                    for i in range(len(boxes)):
                        box = boxes[i]
                        coords = box.xyxy[0].tolist()
                        conf = float(box.conf[0])
                        cls_id = int(box.cls[0])
                        cls_name = model.names[cls_id]
                        model_hit_labels.append(f"{cls_name}:{conf:.2f}")

                        raw_detections.append({
                            "class": cls_name,
                            "confidence": conf,
                            "source_model": model_tag,
                            "bounding_box": {
                                "x1": round(coords[0]),
                                "y1": round(coords[1]),
                                "x2": round(coords[2]),
                                "y2": round(coords[3])
                            }
                        })
                if (category or "").strip().upper() in _SIDEWALK_CATEGORIES:
                    log_err(
                        f"SIDEWALK model '{model_tag}' detections (conf>={conf_threshold:.2f}): "
                        f"{model_hit_labels if model_hit_labels else '[]'}"
                    )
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

        visual_context["models_evaluated"] = models_evaluated
        visual_context["weak_candidate_count"] = sum(
            1 for d in weak_detections if float(d.get("confidence", 0.0)) >= 0.40
        )

        authenticity = run_authenticity_check(
            image_path,
            damage_detections=detections if detections else weak_detections,
        )

        return {
            "model": "YOLO",
            "model_version": "11n",
            "task_type": "OBJECT_DETECTION",
            "models_evaluated": models_evaluated,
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