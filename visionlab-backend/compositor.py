from typing import Any
import cv2
import numpy as np

from scenes import ENVIRONMENT_PRESETS, load_scene_image


def _apply_environmental_lighting(
    warped_creative: np.ndarray,
    mask_u8: np.ndarray,
    bg_img: np.ndarray,
    quad_pts: np.ndarray,
    lighting_mode: str,
) -> np.ndarray:
    """Apply realistic ambient lighting, bezel shadow, and optional LED glow."""
    h, w = bg_img.shape[:2]
    result = bg_img.copy()

    # 1. Night/Dusk LED illumination halo on background around the hoarding
    if lighting_mode == "dusk_led":
        glow_mask = cv2.GaussianBlur(mask_u8.astype(np.float32) / 255.0, (91, 91), 0)
        mean_col = cv2.mean(warped_creative, mask=mask_u8)[:3]
        glow_layer = np.zeros_like(result, dtype=np.float32)
        glow_layer[:, :] = np.array(mean_col, dtype=np.float32)
        result = np.clip(
            result.astype(np.float32) + glow_layer * (glow_mask[:, :, None] * 0.28),
            0,
            255,
        ).astype(np.uint8)

    # 2. Inner bezel/frame shadow on the warped creative edges
    dist = cv2.distanceTransform(mask_u8, cv2.DIST_L2, 5)
    bezel = np.clip(dist / 8.0, 0.55, 1.0)[:, :, None]
    lit_creative = warped_creative.astype(np.float32) * bezel

    # 3. Mode-specific environmental contrast/reflection matching
    if lighting_mode == "daylight_glare":
        # Subtle warm daylight haze across upper-left of billboard
        yy, xx = np.ogrid[:h, :w]
        glare = np.exp(-(((xx - quad_pts[0][0]) ** 2 + (yy - quad_pts[0][1]) ** 2) / (2.0 * 260**2)))
        lit_creative = lit_creative * 0.96 + glare[:, :, None] * np.array([22, 26, 30], dtype=np.float32)
    elif lighting_mode == "indoor_glass":
        # Diagonal subtle glass/skylight sheen
        yy, xx = np.ogrid[:h, :w]
        sheen = np.clip(1.0 - np.abs((xx - quad_pts[0][0]) * 0.6 - (yy - quad_pts[0][1])) / 220.0, 0.0, 1.0)
        lit_creative = lit_creative * 0.95 + sheen[:, :, None] * np.array([16, 18, 20], dtype=np.float32)
    elif lighting_mode == "dusk_led":
        # Slight LED vibrancy boost
        lit_creative = np.clip((lit_creative - 128.0) * 1.06 + 132.0, 0, 255)

    lit_creative = np.clip(lit_creative, 0, 255).astype(np.uint8)

    # Composite warped creative into scene using anti-aliased mask
    alpha = cv2.GaussianBlur(mask_u8.astype(np.float32) / 255.0, (3, 3), 0)[:, :, None]
    composited = np.clip(
        lit_creative.astype(np.float32) * alpha + result.astype(np.float32) * (1.0 - alpha),
        0,
        255,
    ).astype(np.uint8)
    return composited


def composite_creative_into_environment(
    creative_bgr: np.ndarray,
    env_key: str,
    aois: list[dict[str, Any]],
    custom_bg_bgr: np.ndarray | None = None,
    custom_quad_norm: list[list[float]] | None = None,
) -> dict[str, Any]:
    """
    Composite creative into selected environment (or return studio canvas),
    and transform AOI bounding boxes via the exact homography matrix.
    """
    ch, cw = creative_bgr.shape[:2]
    preset = ENVIRONMENT_PRESETS.get(env_key, ENVIRONMENT_PRESETS["Clean Canvas (Studio Mode)"])

    # Studio Mode or no custom background when Studio selected
    if preset["is_studio"] and custom_bg_bgr is None:
        max_out = 1280
        scale = min(1.0, max_out / max(ch, cw))
        studio_img = (
            cv2.resize(creative_bgr, (int(cw * scale), int(ch * scale)), interpolation=cv2.INTER_AREA)
            if scale < 1.0
            else creative_bgr.copy()
        )
        sh, sw = studio_img.shape[:2]
        billboard_mask = np.full((sh, sw), 255, dtype=np.uint8)
        transformed_aois = []
        for aoi in aois:
            x, y = float(aoi["x"]), float(aoi["y"])
            w, h = float(aoi["width"]), float(aoi["height"])
            poly_norm = [[x, y], [x + w, y], [x + w, y + h], [x, y + h]]
            transformed_aois.append({**aoi, "poly_norm": poly_norm})

        return {
            "is_studio": True,
            "composited_bgr": studio_img,
            "billboard_mask": billboard_mask,
            "billboard_quad_norm": [[0.0, 0.0], [1.0, 0.0], [1.0, 1.0], [0.0, 1.0]],
            "transformed_aois": transformed_aois,
        }

    # Environmental Mode (Preset or Custom Background)
    if custom_bg_bgr is not None:
        bg_h, bg_w = custom_bg_bgr.shape[:2]
        max_bg = 1440
        bg_scale = min(1.0, max_bg / max(bg_h, bg_w))
        bg_img = (
            cv2.resize(custom_bg_bgr, (int(bg_w * bg_scale), int(bg_h * bg_scale)), interpolation=cv2.INTER_AREA)
            if bg_scale < 1.0
            else custom_bg_bgr.copy()
        )
        bh, bw = bg_img.shape[:2]
        if custom_quad_norm and len(custom_quad_norm) == 4:
            quad_pts = np.array([[p[0] * bw, p[1] * bh] for p in custom_quad_norm], dtype=np.float32)
        else:
            quad_pts = np.array([[0.25 * bw, 0.18 * bh], [0.75 * bw, 0.18 * bh], [0.75 * bw, 0.58 * bh], [0.25 * bw, 0.58 * bh]], dtype=np.float32)
        lighting_mode = "neutral"
    else:
        bg_img, preset_meta = load_scene_image(env_key)
        bh, bw = bg_img.shape[:2]
        quad_pts = np.array(preset_meta["quad"], dtype=np.float32)
        lighting_mode = preset_meta["lighting"]

    src_pts = np.array([[0, 0], [cw, 0], [cw, ch], [0, ch]], dtype=np.float32)
    homography = cv2.getPerspectiveTransform(src_pts, quad_pts)

    warped_creative = cv2.warpPerspective(
        creative_bgr, homography, (bw, bh), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_CONSTANT
    )

    billboard_mask = np.zeros((bh, bw), dtype=np.uint8)
    cv2.fillPoly(billboard_mask, [quad_pts.astype(np.int32)], 255, lineType=cv2.LINE_AA)

    composited_bgr = _apply_environmental_lighting(
        warped_creative, billboard_mask, bg_img, quad_pts, lighting_mode
    )

    # Transform AOI bounding boxes with exact same homography
    transformed_aois = []
    for aoi in aois:
        ax = float(aoi["x"]) * cw
        ay = float(aoi["y"]) * ch
        aw = float(aoi["width"]) * cw
        ah = float(aoi["height"]) * ch
        box_pts = np.array([[[ax, ay], [ax + aw, ay], [ax + aw, ay + ah], [ax, ay + ah]]], dtype=np.float32)
        warped_pts = cv2.perspectiveTransform(box_pts, homography)[0]
        poly_norm = [[round(float(pt[0] / bw), 4), round(float(pt[1] / bh), 4)] for pt in warped_pts]
        transformed_aois.append({**aoi, "poly_norm": poly_norm})

    quad_norm = [[round(float(pt[0] / bw), 4), round(float(pt[1] / bh), 4)] for pt in quad_pts]

    return {
        "is_studio": False,
        "composited_bgr": composited_bgr,
        "billboard_mask": billboard_mask,
        "billboard_quad_norm": quad_norm,
        "transformed_aois": transformed_aois,
    }
