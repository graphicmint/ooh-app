import base64
import io
from typing import Any
import cv2
import numpy as np
from PIL import Image


DISTANCE_BLUR_CONFIG = {
    "15m": {"downscale": 0.85, "sigma": 0.8},
    "30m": {"downscale": 0.68, "sigma": 1.5},
    "100m": {"downscale": 0.34, "sigma": 3.6},
    "200m": {"downscale": 0.17, "sigma": 6.4},
}


def _parse_distance_key(viewing_distance: str) -> str:
    for key in ("15m", "30m", "100m", "200m"):
        if viewing_distance.startswith(key):
            return key
    return "100m"


def _normalize_map(arr: np.ndarray) -> np.ndarray:
    arr = arr.astype(np.float32)
    min_v, max_v = float(arr.min()), float(arr.max())
    if max_v - min_v < 1e-6:
        return np.zeros_like(arr, dtype=np.float32)
    return (arr - min_v) / (max_v - min_v)


def encode_image_b64(bgr_img: np.ndarray, fmt: str = "PNG") -> str:
    rgb = cv2.cvtColor(bgr_img, cv2.COLOR_BGR2RGB)
    pil_img = Image.fromarray(rgb)
    buf = io.BytesIO()
    if fmt.upper() == "PNG":
        pil_img.save(buf, format="PNG", compress_level=1)
    else:
        pil_img.save(buf, format=fmt, quality=90)
    b64 = base64.b64encode(buf.getvalue()).decode("ascii")
    mime = "image/png" if fmt.upper() == "PNG" else "image/jpeg"
    return f"data:{mime};base64,{b64}"


def encode_rgba_b64(bgra_img: np.ndarray) -> str:
    rgba = cv2.cvtColor(bgra_img, cv2.COLOR_BGRA2RGBA)
    pil_img = Image.fromarray(rgba, mode="RGBA")
    buf = io.BytesIO()
    pil_img.save(buf, format="PNG", compress_level=1)
    b64 = base64.b64encode(buf.getvalue()).decode("ascii")
    return f"data:image/png;base64,{b64}"


def encode_image_raw_b64(bgr_img: np.ndarray, fmt: str = "JPEG") -> tuple[str, str]:
    rgb = cv2.cvtColor(bgr_img, cv2.COLOR_BGR2RGB)
    pil_img = Image.fromarray(rgb)
    buf = io.BytesIO()
    pil_img.save(buf, format=fmt, quality=90)
    b64 = base64.b64encode(buf.getvalue()).decode("ascii")
    mime = "image/png" if fmt.upper() == "PNG" else "image/jpeg"
    return b64, mime


def _compute_text_contrast_map(gray: np.ndarray) -> np.ndarray:
    """Estimate high-contrast typography and logo edge density."""
    grad_x = cv2.Sobel(gray, cv2.CV_32F, 1, 0, ksize=3)
    grad_y = cv2.Sobel(gray, cv2.CV_32F, 0, 1, ksize=3)
    grad_mag = cv2.magnitude(grad_x, grad_y)

    h, w = gray.shape
    k_w = max(5, int(w * 0.022) | 1)
    k_h = max(3, int(h * 0.012) | 1)
    kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (k_w, k_h))
    closed = cv2.morphologyEx(grad_mag, cv2.MORPH_CLOSE, kernel)

    blur_k = max(5, (int(min(h, w) * 0.038) | 1))
    smoothed = cv2.GaussianBlur(closed, (blur_k, blur_k), 0)
    return _normalize_map(smoothed)


def _compute_face_map(gray: np.ndarray) -> np.ndarray:
    """Detect human faces and create soft Gaussian attention weights."""
    h, w = gray.shape
    face_map = np.zeros((h, w), dtype=np.float32)
    try:
        cascade_path = cv2.data.haarcascades + "haarcascade_frontalface_default.xml"
        face_cascade = cv2.CascadeClassifier(cascade_path)
        if face_cascade.empty():
            return face_map
        faces = face_cascade.detectMultiScale(
            gray, scaleFactor=1.15, minNeighbors=5, minSize=(max(20, w // 35), max(20, h // 35))
        )
        for (fx, fy, fw, fh) in faces:
            cx, cy = fx + fw / 2.0, fy + fh / 2.0
            sigma_x = max(10.0, fw * 0.55)
            sigma_y = max(10.0, fh * 0.55)
            yy, xx = np.ogrid[:h, :w]
            blob = np.exp(-(((xx - cx) ** 2) / (2 * sigma_x**2) + ((yy - cy) ** 2) / (2 * sigma_y**2)))
            face_map = np.maximum(face_map, blob.astype(np.float32))
    except Exception:
        pass
    return _normalize_map(face_map)


def compute_saliency_map(bgr_img: np.ndarray) -> np.ndarray:
    """
    Compute combined visual saliency map in [0, 1] using:
    - OpenCV Spectral Residual Saliency
    - OpenCV Fine-Grained Saliency
    - Text/Edge Contrast Weighting
    - Human Face Weighting
    """
    orig_h, orig_w = bgr_img.shape[:2]
    max_dim = 800
    scale = min(1.0, max_dim / max(orig_h, orig_w))
    work_img = (
        cv2.resize(bgr_img, (int(orig_w * scale), int(orig_h * scale)), interpolation=cv2.INTER_AREA)
        if scale < 1.0
        else bgr_img
    )

    gray = cv2.cvtColor(work_img, cv2.COLOR_BGR2GRAY)

    sr_detector = cv2.saliency.StaticSaliencySpectralResidual_create()
    ok_sr, sr_map = sr_detector.computeSaliency(work_img)
    sr_norm = _normalize_map(sr_map) if ok_sr else np.zeros_like(gray, dtype=np.float32)

    fg_detector = cv2.saliency.StaticSaliencyFineGrained_create()
    ok_fg, fg_map = fg_detector.computeSaliency(work_img)
    fg_norm = _normalize_map(fg_map) if ok_fg else np.zeros_like(gray, dtype=np.float32)

    text_norm = _compute_text_contrast_map(gray)
    face_norm = _compute_face_map(gray)
    has_faces = float(face_norm.max()) > 0.1

    if has_faces:
        combined = 0.34 * sr_norm + 0.30 * fg_norm + 0.18 * text_norm + 0.18 * face_norm
    else:
        combined = 0.42 * sr_norm + 0.36 * fg_norm + 0.22 * text_norm

    wh, ww = work_img.shape[:2]
    blur_k = max(9, (int(min(wh, ww) * 0.042) | 1))
    combined = cv2.GaussianBlur(combined, (blur_k, blur_k), 0)
    combined = _normalize_map(combined)
    combined = np.power(combined, 0.9)
    combined = _normalize_map(combined)

    if scale < 1.0:
        combined = cv2.resize(combined, (orig_w, orig_h), interpolation=cv2.INTER_CUBIC)
        combined = np.clip(combined, 0.0, 1.0)

    return combined.astype(np.float32)


def generate_heatmap_layers(
    bgr_img: np.ndarray, saliency_map: np.ndarray, billboard_mask: np.ndarray, opacity: float = 0.55
) -> tuple[np.ndarray, np.ndarray]:
    """
    Generate thermal heatmap masked strictly to the uploaded artwork region (billboard_mask > 0).
    Returns (blended_55pct_bgr, pure_thermal_lut_bgra_with_alpha_mask).
    """
    # Normalize saliency within the artwork region so hotspots pop cleanly inside the creative
    masked_vals = saliency_map[billboard_mask > 0]
    if masked_vals.size > 0:
        min_v, max_v = float(masked_vals.min()), float(masked_vals.max())
        if max_v - min_v > 1e-6:
            norm_sal = np.clip((saliency_map - min_v) / (max_v - min_v), 0.0, 1.0)
        else:
            norm_sal = saliency_map
    else:
        norm_sal = saliency_map

    sal_u8 = np.clip(norm_sal * 255.0, 0, 255).astype(np.uint8)
    heatmap_bgr = cv2.applyColorMap(sal_u8, cv2.COLORMAP_JET)

    # Blend 55% opacity ONLY inside billboard_mask; keep surroundings 100% untouched
    alpha_mask = (billboard_mask.astype(np.float32) / 255.0)[:, :, None]
    blended_inside = cv2.addWeighted(bgr_img, 1.0 - opacity, heatmap_bgr, opacity, 0).astype(np.float32)
    blended = np.clip(
        blended_inside * alpha_mask + bgr_img.astype(np.float32) * (1.0 - alpha_mask),
        0,
        255,
    ).astype(np.uint8)

    # Pure thermal LUT as BGRA with alpha=0 outside billboard_mask for live opacity slider
    heatmap_bgra = cv2.cvtColor(heatmap_bgr, cv2.COLOR_BGR2BGRA)
    heatmap_bgra[:, :, 3] = billboard_mask

    return blended, heatmap_bgra


def extract_gaze_fixations(
    saliency_map: np.ndarray, billboard_mask: np.ndarray, num_points: int = 5
) -> list[dict[str, Any]]:
    """Extract top N sequential eye-fixation points across the scene using IOR."""
    h, w = saliency_map.shape
    work = saliency_map.copy()
    ior_radius = max(24, int(min(h, w) * 0.13))
    yy, xx = np.ogrid[:h, :w]

    fixations: list[dict[str, Any]] = []
    for idx in range(1, num_points + 1):
        flat_idx = int(np.argmax(work))
        py, px = divmod(flat_idx, w)
        score = float(saliency_map[py, px])
        on_billboard = bool(billboard_mask[py, px] > 0)
        fixations.append(
            {
                "order": idx,
                "x_norm": round(px / w, 4),
                "y_norm": round(py / h, 4),
                "x_px": int(px),
                "y_px": int(py),
                "intensity": round(score * 100.0, 1),
                "on_billboard": on_billboard,
            }
        )
        dist_sq = (xx - px) ** 2 + (yy - py) ** 2
        inhibition = 1.0 - np.exp(-dist_sq / (2.0 * (ior_radius * 0.65) ** 2))
        work = work * inhibition.astype(np.float32)

    return fixations


def generate_gaze_sequence_map(bgr_img: np.ndarray, fixations: list[dict[str, Any]]) -> np.ndarray:
    """Draw numbered circles 1 to 5 showing predicted 3-second fixation path across the scene."""
    dimmed = (bgr_img.astype(np.float32) * 0.78).astype(np.uint8)
    h, w = dimmed.shape[:2]

    min_dim = min(h, w)
    radius = max(14, int(min_dim * 0.028))
    line_thick = max(2, int(min_dim * 0.0045))
    font_scale = max(0.55, radius / 22.0)
    font_thick = max(2, int(radius / 10))

    pts = [(int(f["x_px"]), int(f["y_px"])) for f in fixations]

    for i in range(len(pts) - 1):
        cv2.line(dimmed, pts[i], pts[i + 1], (15, 23, 42), line_thick + 3, lineType=cv2.LINE_AA)
        cv2.line(dimmed, pts[i], pts[i + 1], (56, 189, 248), line_thick, lineType=cv2.LINE_AA)

    for f in reversed(fixations):
        cx, cy = int(f["x_px"]), int(f["y_px"])
        order = int(f["order"])
        fill_color = (36, 118, 255) if order == 1 else (235, 165, 30) if order == 2 else (248, 189, 56)
        cv2.circle(dimmed, (cx + 2, cy + 2), radius + 2, (10, 10, 15), -1, lineType=cv2.LINE_AA)
        cv2.circle(dimmed, (cx, cy), radius + 2, (255, 255, 255), -1, lineType=cv2.LINE_AA)
        cv2.circle(dimmed, (cx, cy), radius - 1, fill_color, -1, lineType=cv2.LINE_AA)

        label = str(order)
        (tw, th), _ = cv2.getTextSize(label, cv2.FONT_HERSHEY_SIMPLEX, font_scale, font_thick)
        cv2.putText(
            dimmed,
            label,
            (cx - tw // 2, cy + th // 2),
            cv2.FONT_HERSHEY_SIMPLEX,
            font_scale,
            (255, 255, 255),
            font_thick,
            lineType=cv2.LINE_AA,
        )

    return dimmed


def generate_distance_simulation(bgr_img: np.ndarray, viewing_distance: str) -> np.ndarray:
    """Simulate viewing distance legibility at 30m, 100m, or 200m."""
    h, w = bgr_img.shape[:2]
    dist_key = _parse_distance_key(viewing_distance)
    cfg = DISTANCE_BLUR_CONFIG.get(dist_key, DISTANCE_BLUR_CONFIG["100m"])

    small_w = max(32, int(w * cfg["downscale"]))
    small_h = max(32, int(h * cfg["downscale"]))
    down = cv2.resize(bgr_img, (small_w, small_h), interpolation=cv2.INTER_AREA)
    up = cv2.resize(down, (w, h), interpolation=cv2.INTER_LINEAR)

    sigma = cfg["sigma"]
    k = max(3, (int(sigma * 3) | 1))
    return cv2.GaussianBlur(up, (k, k), sigmaX=sigma, sigmaY=sigma)


def compute_scene_and_aoi_metrics(
    saliency_map: np.ndarray,
    billboard_mask: np.ndarray,
    transformed_aois: list[dict[str, Any]],
) -> tuple[float, list[dict[str, Any]]]:
    """
    Compute:
    1) Billboard Capture Share (%): % of total scene attention captured by the hoarding vs. surroundings.
    2) AOI Attention Breakdown (%): % of total scene attention (& % within billboard) hitting each AOI polygon.
    """
    h, w = saliency_map.shape
    total_saliency = max(1e-6, float(saliency_map.sum()))
    bb_saliency = float(saliency_map[billboard_mask > 0].sum())
    billboard_capture_share = round((bb_saliency / total_saliency) * 100.0, 1)

    aoi_results: list[dict[str, Any]] = []
    for aoi in transformed_aois:
        poly_norm = aoi.get("poly_norm", [])
        if len(poly_norm) < 3:
            continue
        pts = np.array([[int(p[0] * w), int(p[1] * h)] for p in poly_norm], dtype=np.int32)
        mask = np.zeros((h, w), dtype=np.uint8)
        cv2.fillPoly(mask, [pts], 255)

        region_vals = saliency_map[mask > 0]
        region_sum = float(region_vals.sum()) if region_vals.size > 0 else 0.0
        attention_pct = round((region_sum / total_saliency) * 100.0, 1)
        within_bb_pct = round((region_sum / max(1e-6, bb_saliency)) * 100.0, 1)
        area_pct = round((int((mask > 0).sum()) / (w * h)) * 100.0, 1)
        peak_intensity = round(float(region_vals.max()) * 100.0, 1) if region_vals.size > 0 else 0.0

        aoi_results.append(
            {
                "id": aoi.get("id", ""),
                "label": aoi.get("label", "AOI"),
                "attention_pct": attention_pct,
                "within_billboard_pct": within_bb_pct,
                "area_pct": area_pct,
                "peak_intensity": peak_intensity,
                "poly_norm": poly_norm,
            }
        )

    return billboard_capture_share, aoi_results


def analyze_scene_cv(
    composited_bgr: np.ndarray,
    billboard_mask: np.ndarray,
    transformed_aois: list[dict[str, Any]],
    viewing_distance: str,
) -> dict[str, Any]:
    """Run full contextual CV saliency pipeline on the composited scene."""
    saliency_map = compute_saliency_map(composited_bgr)
    fixations = extract_gaze_fixations(saliency_map, billboard_mask, num_points=5)

    heatmap_blended, heatmap_lut_bgra = generate_heatmap_layers(
        composited_bgr, saliency_map, billboard_mask, opacity=0.55
    )
    gaze_img = generate_gaze_sequence_map(composited_bgr, fixations)
    distance_img = generate_distance_simulation(composited_bgr, viewing_distance)

    billboard_capture_share, aoi_metrics = compute_scene_and_aoi_metrics(
        saliency_map, billboard_mask, transformed_aois
    )

    return {
        "dimensions": {"width": int(composited_bgr.shape[1]), "height": int(composited_bgr.shape[0])},
        "overlays": {
            "mockup": encode_image_b64(composited_bgr, "PNG"),
            "heatmap": encode_image_b64(heatmap_blended, "PNG"),
            "heatmap_lut": encode_rgba_b64(heatmap_lut_bgra),
            "gaze_path": encode_image_b64(gaze_img, "PNG"),
            "distance_blur": encode_image_b64(distance_img, "PNG"),
        },
        "fixations": fixations,
        "billboard_capture_share": billboard_capture_share,
        "aoi_metrics": aoi_metrics,
    }
