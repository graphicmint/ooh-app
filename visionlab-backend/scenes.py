from pathlib import Path
import cv2
import numpy as np

SCENES_DIR = Path(__file__).resolve().parent / "scenes_cache"
SCENE_W, SCENE_H = 1440, 810

ENVIRONMENT_PRESETS = {
    "Clean Canvas (Studio Mode)": {
        "id": "studio",
        "label": "Clean Canvas (Studio Mode)",
        "short_desc": "Isolated artwork evaluation without environmental clutter",
        "is_studio": True,
        "quad": None,
        "lighting": "neutral",
    },
    "Indian Highway Unipole (Daylight)": {
        "id": "highway_unipole",
        "label": "Indian Highway Unipole (Daylight)",
        "short_desc": "Multi-lane expressway with vehicles, sky glare, and roadside poles",
        "is_studio": False,
        # [top-left, top-right, bottom-right, bottom-left] in 1440x810
        "quad": [[430, 125], [1075, 165], [1075, 475], [430, 455]],
        "lighting": "daylight_glare",
    },
    "International Airport Gantry": {
        "id": "airport_gantry",
        "label": "International Airport Gantry",
        "short_desc": "High-footfall indoor terminal concourse with directional signage & reflections",
        "is_studio": False,
        "quad": [[355, 118], [1085, 118], [1065, 398], [375, 398]],
        "lighting": "indoor_glass",
    },
    "Premium Mall Facade (Dusk/Night)": {
        "id": "mall_facade",
        "label": "Premium Mall Facade (Dusk/Night)",
        "short_desc": "Exterior retail atrium LED hoarding with warm ambient lighting & crowd",
        "is_studio": False,
        "quad": [[380, 130], [1030, 160], [1030, 470], [380, 485]],
        "lighting": "dusk_led",
    },
}


def _gradient_rect(img: np.ndarray, y1: int, y2: int, c_top: tuple, c_bot: tuple) -> None:
    h = max(1, y2 - y1)
    t = np.linspace(0.0, 1.0, h, dtype=np.float32)[:, None, None]
    top = np.array(c_top, dtype=np.float32)[None, None, :]
    bot = np.array(c_bot, dtype=np.float32)[None, None, :]
    img[y1:y2, :] = np.clip((1.0 - t) * top + t * bot, 0, 255).astype(np.uint8)


def _draw_car(img: np.ndarray, cx: int, cy: int, scale: float, body_color: tuple, tail_lights: bool = True) -> None:
    w = int(110 * scale)
    h = int(42 * scale)
    x1, y1 = cx - w // 2, cy - h // 2
    x2, y2 = cx + w // 2, cy + h // 2
    # Shadow
    cv2.ellipse(img, (cx, y2 + int(4 * scale)), (int(w * 0.56), int(8 * scale)), 0, 0, 360, (25, 25, 28), -1)
    # Body
    cv2.rectangle(img, (x1, y1 + int(h * 0.35)), (x2, y2), body_color, -1, cv2.LINE_AA)
    # Cabin
    pts = np.array([
        [x1 + int(w * 0.16), y1 + int(h * 0.38)],
        [x1 + int(w * 0.28), y1],
        [x2 - int(w * 0.22), y1],
        [x2 - int(w * 0.12), y1 + int(h * 0.38)],
    ], np.int32)
    cv2.fillPoly(img, [pts], (45, 52, 62), lineType=cv2.LINE_AA)
    if tail_lights:
        lw = max(3, int(12 * scale))
        lh = max(2, int(6 * scale))
        cv2.rectangle(img, (x1 + 3, y1 + int(h * 0.5)), (x1 + 3 + lw, y1 + int(h * 0.5) + lh), (50, 60, 240), -1)
        cv2.rectangle(img, (x2 - 3 - lw, y1 + int(h * 0.5)), (x2 - 3, y1 + int(h * 0.5) + lh), (50, 60, 240), -1)


def _build_highway_unipole() -> np.ndarray:
    img = np.zeros((SCENE_H, SCENE_W, 3), dtype=np.uint8)
    # Bright Indian daylight sky with warm horizon haze
    _gradient_rect(img, 0, 480, (220, 165, 105), (242, 232, 215))

    # Sun glare in upper-left sky
    yy, xx = np.ogrid[:SCENE_H, :SCENE_W]
    glare = np.exp(-(((xx - 230) ** 2 + (yy - 110) ** 2) / (2.0 * 190**2)))
    img = np.clip(img.astype(np.float32) + glare[:, :, None] * np.array([45, 55, 65]), 0, 255).astype(np.uint8)

    # Distant cityscape / tree line
    rng = np.random.default_rng(42)
    for bx in range(0, SCENE_W, 38):
        bh = int(rng.integers(25, 85))
        bw = int(rng.integers(28, 52))
        col = int(rng.integers(145, 180))
        cv2.rectangle(img, (bx, 480 - bh), (bx + bw, 480), (col + 10, col + 5, col), -1)
    # Foliage band
    cv2.rectangle(img, (0, 455), (SCENE_W, 495), (62, 92, 65), -1)

    # Multi-lane expressway asphalt
    _gradient_rect(img, 495, SCENE_H, (72, 74, 78), (44, 46, 50))
    # Median barrier
    cv2.rectangle(img, (0, 500), (SCENE_W, 514), (165, 168, 172), -1)

    # Perspective lane markings
    vanishing = (660, 495)
    for lx in [120, 420, 740, 1080, 1380]:
        for seg in range(6):
            t1 = seg / 6.0
            t2 = (seg + 0.55) / 6.0
            p1 = (int(vanishing[0] + (lx - vanishing[0]) * t1), int(vanishing[1] + (SCENE_H - vanishing[1]) * t1))
            p2 = (int(vanishing[0] + (lx - vanishing[0]) * t2), int(vanishing[1] + (SCENE_H - vanishing[1]) * t2))
            cv2.line(img, p1, p2, (225, 225, 220), max(2, int(2 + t2 * 5)), cv2.LINE_AA)

    # Roadside street poles on left & right
    for px, top_y in [(135, 220), (260, 310), (1290, 240)]:
        cv2.line(img, (px, top_y), (px, 515), (90, 95, 102), 6, cv2.LINE_AA)
        cv2.line(img, (px, top_y), (px + (45 if px < 700 else -45), top_y - 10), (110, 115, 120), 4, cv2.LINE_AA)

    # Vehicles on expressway (visual clutter)
    _draw_car(img, 240, 680, 1.35, (215, 215, 220))
    _draw_car(img, 540, 600, 0.85, (55, 85, 155))
    _draw_car(img, 860, 640, 1.05, (40, 42, 48))
    _draw_car(img, 1160, 700, 1.45, (185, 190, 195))
    _draw_car(img, 700, 545, 0.55, (160, 65, 55))

    # Unipole steel column & frame backing
    cv2.rectangle(img, (725, 455), (785, 520), (55, 58, 64), -1)
    cv2.rectangle(img, (733, 455), (750, 520), (88, 92, 98), -1)
    # Billboard outer steel frame (slightly larger than quad [[430,125],[1075,165],[1075,475],[430,455]])
    frame_pts = np.array([[414, 112], [1091, 154], [1091, 490], [414, 468]], np.int32)
    cv2.fillPoly(img, [frame_pts], (32, 34, 38), lineType=cv2.LINE_AA)
    # Catwalk & floodlight brackets
    cv2.line(img, (414, 482), (1091, 504), (45, 48, 52), 5, cv2.LINE_AA)
    for fx in [480, 660, 840, 1010]:
        cv2.line(img, (fx, 476), (fx, 505), (60, 64, 70), 3)
        cv2.circle(img, (fx, 507), 5, (210, 215, 220), -1)

    return img


def _build_airport_gantry() -> np.ndarray:
    img = np.zeros((SCENE_H, SCENE_W, 3), dtype=np.uint8)
    # Modern terminal ceiling & glass concourse
    _gradient_rect(img, 0, 320, (38, 44, 54), (78, 88, 102))
    _gradient_rect(img, 320, 560, (135, 148, 162), (165, 175, 185))
    _gradient_rect(img, 560, SCENE_H, (115, 120, 126), (72, 76, 82))

    # Architectural skylight ribs & recessed LED strips
    for rx in range(80, SCENE_W, 180):
        cv2.line(img, (rx, 0), (720 + (rx - 720) // 3, 320), (55, 62, 74), 5, cv2.LINE_AA)
    for ly in [45, 95]:
        cv2.line(img, (120, ly), (1320, ly), (225, 238, 248), 3, cv2.LINE_AA)

    # Glass curtain wall mullions in background
    for gx in range(60, SCENE_W, 120):
        cv2.line(img, (gx, 180), (gx, 560), (95, 106, 118), 3)

    # Terminal directional signage on left & right (competing clutter)
    cv2.rectangle(img, (55, 220), (265, 285), (24, 58, 112), -1)
    cv2.putText(img, "GATES A1-A18", (72, 260), cv2.FONT_HERSHEY_SIMPLEX, 0.7, (240, 220, 90), 2, cv2.LINE_AA)
    cv2.rectangle(img, (1175, 220), (1385, 285), (24, 58, 112), -1)
    cv2.putText(img, "BAGGAGE CLAIM", (1190, 260), cv2.FONT_HERSHEY_SIMPLEX, 0.65, (235, 240, 245), 2, cv2.LINE_AA)

    # Traveler silhouettes on concourse floor
    rng = np.random.default_rng(7)
    for tx in [190, 330, 510, 680, 890, 1080, 1240]:
        ty = int(rng.integers(595, 725))
        th = int(75 + (ty - 580) * 0.45)
        cv2.ellipse(img, (tx, ty + th // 2), (18, 6), 0, 0, 360, (45, 48, 54), -1)
        cv2.rectangle(img, (tx - 10, ty - th // 3), (tx + 10, ty + th // 2), (38, 42, 50), -1)
        cv2.circle(img, (tx, ty - th // 3 - 10), 9, (42, 46, 54), -1)

    # Overhead suspension rods & gantry bezel (quad [[355,118],[1085,118],[1065,398],[375,398]])
    for sx in [410, 720, 1030]:
        cv2.line(img, (sx, 0), (sx, 118), (65, 70, 78), 6)
    gantry_outer = np.array([[340, 104], [1100, 104], [1078, 412], [362, 412]], np.int32)
    cv2.fillPoly(img, [gantry_outer], (22, 25, 30), lineType=cv2.LINE_AA)
    cv2.polylines(img, [gantry_outer], True, (130, 140, 155), 2, cv2.LINE_AA)

    return img


def _build_mall_facade() -> np.ndarray:
    img = np.zeros((SCENE_H, SCENE_W, 3), dtype=np.uint8)
    # Deep dusk/night gradient sky
    _gradient_rect(img, 0, 440, (24, 18, 36), (62, 42, 58))
    # Modern stone & glass mall facade
    _gradient_rect(img, 440, 650, (36, 38, 46), (26, 28, 34))
    # Plaza pavement
    _gradient_rect(img, 650, SCENE_H, (42, 40, 44), (24, 24, 28))

    # Warm illuminated retail atrium windows below hoarding
    for wx in range(110, 1330, 155):
        cv2.rectangle(img, (wx, 515), (wx + 115, 645), (120, 175, 225), -1)
        cv2.rectangle(img, (wx + 6, 521), (wx + 109, 639), (145, 200, 245), -1)

    # Warm architectural accent lights & plaza bollards
    for bx in [180, 420, 720, 1020, 1260]:
        cv2.rectangle(img, (bx - 4, 645), (bx + 4, 685), (30, 32, 36), -1)
        cv2.circle(img, (bx, 646), 7, (110, 200, 255), -1)

    # Evening crowd silhouettes
    rng = np.random.default_rng(19)
    for px in [160, 290, 470, 610, 810, 960, 1140, 1290]:
        py = int(rng.integers(685, 765))
        cv2.ellipse(img, (px, py + 32), (16, 5), 0, 0, 360, (14, 14, 18), -1)
        cv2.rectangle(img, (px - 9, py - 22), (px + 9, py + 32), (20, 22, 28), -1)
        cv2.circle(img, (px, py - 31), 8, (22, 24, 30), -1)

    # Facade LED hoarding mounting frame (quad [[380,130],[1030,160],[1030,470],[380,485]])
    outer = np.array([[366, 116], [1044, 148], [1044, 484], [366, 499]], np.int32)
    cv2.fillPoly(img, [outer], (16, 18, 22), lineType=cv2.LINE_AA)
    cv2.polylines(img, [outer], True, (80, 88, 102), 2, cv2.LINE_AA)

    return img


def ensure_scenes_generated() -> None:
    SCENES_DIR.mkdir(parents=True, exist_ok=True)
    builders = {
        "highway_unipole": _build_highway_unipole,
        "airport_gantry": _build_airport_gantry,
        "mall_facade": _build_mall_facade,
    }
    for key, builder in builders.items():
        path = SCENES_DIR / f"{key}.png"
        if not path.exists():
            img = builder()
            cv2.imwrite(str(path), img)


def load_scene_image(env_key: str) -> tuple[np.ndarray, dict]:
    ensure_scenes_generated()
    preset = ENVIRONMENT_PRESETS.get(env_key, ENVIRONMENT_PRESETS["Clean Canvas (Studio Mode)"])
    if preset["is_studio"]:
        raise ValueError("Studio mode does not use an environmental background scene.")
    path = SCENES_DIR / f"{preset['id']}.png"
    img = cv2.imread(str(path), cv2.IMREAD_COLOR)
    if img is None:
        raise RuntimeError(f"Failed to load scene image: {path}")
    return img, preset
