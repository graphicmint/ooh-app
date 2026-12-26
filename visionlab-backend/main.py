import base64
import json
import os
from pathlib import Path
import cv2
import fitz
import numpy as np
from dotenv import load_dotenv
from fastapi import Body, FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, Response
from fastapi.staticfiles import StaticFiles

from ai_critique import run_gemini_audit
from compositor import composite_creative_into_environment
from exporters import generate_campaign_pptx_report, generate_jpg_report, generate_pptx_report
from saliency import analyze_scene_cv, encode_image_b64
from scenes import ENVIRONMENT_PRESETS, SCENES_DIR, ensure_scenes_generated

load_dotenv(Path(__file__).resolve().parent / ".env")
ensure_scenes_generated()

app = FastAPI(title="OOH VisionLab API", version="2.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

ARTWORK_DIR = Path(__file__).resolve().parent.parent / "Artwork"
ALLOWED_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp"}


def _decode_upload(image_bytes: bytes, label: str = "image") -> np.ndarray:
    if not image_bytes:
        raise HTTPException(status_code=400, detail=f"Uploaded {label} is empty.")
    arr = np.frombuffer(image_bytes, np.uint8)
    bgr = cv2.imdecode(arr, cv2.IMREAD_COLOR)
    if bgr is None:
        raise HTTPException(status_code=400, detail=f"Unable to decode uploaded {label}.")
    return bgr


def _parse_json_field(raw: str, default: list, name: str) -> list:
    if not raw:
        return default
    try:
        parsed = json.loads(raw)
        return parsed if isinstance(parsed, list) else default
    except json.JSONDecodeError as exc:
        raise HTTPException(status_code=400, detail=f"Invalid {name} JSON payload.") from exc


@app.get("/api/health")
def health_check():
    return {
        "status": "ok",
        "gemini_configured": bool(os.getenv("GEMINI_API_KEY", "").strip()),
    }


@app.get("/api/environments")
def list_environments():
    ensure_scenes_generated()
    items = []
    for key, meta in ENVIRONMENT_PRESETS.items():
        items.append(
            {
                "key": key,
                "id": meta["id"],
                "label": meta["label"],
                "short_desc": meta["short_desc"],
                "is_studio": meta["is_studio"],
                "preview_url": None if meta["is_studio"] else f"/api/environments/{meta['id']}.png",
            }
        )
    return {"environments": items}


@app.get("/api/environments/{filename}")
def get_environment_scene(filename: str):
    ensure_scenes_generated()
    safe_name = Path(filename).name
    target = SCENES_DIR / safe_name
    if not target.exists() or not target.is_file():
        raise HTTPException(status_code=404, detail="Environment scene not found")
    return FileResponse(target)


@app.get("/api/samples")
def list_samples():
    if not ARTWORK_DIR.exists():
        return {"samples": []}
    samples = []
    for p in sorted(ARTWORK_DIR.iterdir()):
        if p.is_file() and p.suffix.lower() in ALLOWED_EXTENSIONS:
            samples.append({"name": p.name, "url": f"/api/samples/{p.name}"})
    return {"samples": samples}


@app.get("/api/samples/{filename}")
def get_sample(filename: str):
    safe_name = Path(filename).name
    target = ARTWORK_DIR / safe_name
    if not target.exists() or not target.is_file() or target.suffix.lower() not in ALLOWED_EXTENSIONS:
        raise HTTPException(status_code=404, detail="Sample artwork not found")
    return FileResponse(target)


@app.post("/api/composite")
async def composite_creative(
    file: UploadFile = File(...),
    environment_preset: str = Form("Indian Highway Unipole (Daylight)"),
    aois: str = Form("[]"),
    custom_bg: UploadFile | None = File(None),
    custom_quad: str = Form("[]"),
):
    creative_bytes = await file.read()
    creative_bgr = _decode_upload(creative_bytes, "creative")
    parsed_aois = _parse_json_field(aois, [], "aois")
    parsed_quad = _parse_json_field(custom_quad, [], "custom_quad")

    custom_bg_bgr = None
    if custom_bg is not None:
        bg_bytes = await custom_bg.read()
        if bg_bytes:
            custom_bg_bgr = _decode_upload(bg_bytes, "custom background")

    comp = composite_creative_into_environment(
        creative_bgr=creative_bgr,
        env_key=environment_preset,
        aois=parsed_aois,
        custom_bg_bgr=custom_bg_bgr,
        custom_quad_norm=parsed_quad if len(parsed_quad) == 4 else None,
    )

    return {
        "is_studio": comp["is_studio"],
        "mockup": encode_image_b64(comp["composited_bgr"], "PNG"),
        "billboard_quad_norm": comp["billboard_quad_norm"],
        "transformed_aois": comp["transformed_aois"],
    }


@app.post("/api/analyze")
async def analyze_creative(
    file: UploadFile = File(...),
    environment_preset: str = Form("Clean Canvas (Studio Mode)"),
    ooh_format: str = Form("Highway Unipole"),
    viewing_distance: str = Form("100m (Arterial Road)"),
    aois: str = Form("[]"),
    custom_bg: UploadFile | None = File(None),
    custom_quad: str = Form("[]"),
):
    if file.content_type and not file.content_type.startswith("image/"):
        raise HTTPException(status_code=400, detail="Uploaded file must be an image (JPG, PNG, or WEBP).")

    creative_bytes = await file.read()
    creative_bgr = _decode_upload(creative_bytes, "creative")
    parsed_aois = _parse_json_field(aois, [], "aois")
    parsed_quad = _parse_json_field(custom_quad, [], "custom_quad")

    custom_bg_bgr = None
    if custom_bg is not None:
        bg_bytes = await custom_bg.read()
        if bg_bytes:
            custom_bg_bgr = _decode_upload(bg_bytes, "custom background")

    comp = composite_creative_into_environment(
        creative_bgr=creative_bgr,
        env_key=environment_preset,
        aois=parsed_aois,
        custom_bg_bgr=custom_bg_bgr,
        custom_quad_norm=parsed_quad if len(parsed_quad) == 4 else None,
    )

    cv_result = analyze_scene_cv(
        composited_bgr=comp["composited_bgr"],
        billboard_mask=comp["billboard_mask"],
        transformed_aois=comp["transformed_aois"],
        viewing_distance=viewing_distance,
    )

    env_label = "Custom Site Photo" if custom_bg_bgr is not None else "Clean Canvas (Studio Mode)"
    context_label = f"{ooh_format} · {env_label}"
    critique = run_gemini_audit(
        creative_bytes=creative_bytes,
        creative_mime=file.content_type or "image/png",
        composited_bgr=comp["composited_bgr"],
        is_studio=comp["is_studio"],
        environment_preset=context_label,
        viewing_distance=viewing_distance,
        billboard_capture_share=cv_result["billboard_capture_share"],
        aoi_metrics=cv_result["aoi_metrics"],
        fixations=cv_result["fixations"],
    )

    return {
        "context": {
            "filename": file.filename or "creative.png",
            "environment_preset": env_label,
            "ooh_format": ooh_format,
            "viewing_distance": viewing_distance,
            "is_studio": comp["is_studio"],
        },
        "billboard_quad_norm": comp["billboard_quad_norm"],
        **cv_result,
        "critique": critique,
    }


@app.post("/api/extract-creative")
async def extract_creative(files: list[UploadFile] = File(...)):
    """Extract all pages from uploaded PDF(s) or image(s) (JPG, PNG, WEBP)."""
    extracted: list[dict] = []
    for f in files:
        raw = await f.read()
        if not raw:
            continue
        fname = f.filename or "creative"
        is_pdf = fname.lower().endswith(".pdf") or f.content_type == "application/pdf"

        if is_pdf:
            try:
                doc = fitz.open(stream=raw, filetype="pdf")
            except Exception as exc:
                raise HTTPException(status_code=400, detail=f"Unable to open PDF '{fname}': {exc}") from exc

            total_pages = len(doc)
            mat = fitz.Matrix(150 / 72.0, 150 / 72.0)
            for idx in range(total_pages):
                page = doc.load_page(idx)
                pix = page.get_pixmap(matrix=mat, alpha=False)
                png_bytes = pix.tobytes("png")
                b64 = base64.b64encode(png_bytes).decode("ascii")
                extracted.append(
                    {
                        "id": f"{fname}-p{idx + 1}-{len(extracted)}",
                        "name": f"{fname} (Page {idx + 1}/{total_pages})" if total_pages > 1 else fname,
                        "page_num": idx + 1,
                        "total_pages": total_pages,
                        "width": pix.width,
                        "height": pix.height,
                        "data_url": f"data:image/png;base64,{b64}",
                    }
                )
            doc.close()
        else:
            bgr = _decode_upload(raw, fname)
            h, w = bgr.shape[:2]
            extracted.append(
                {
                    "id": f"{fname}-{len(extracted)}",
                    "name": fname,
                    "page_num": 1,
                    "total_pages": 1,
                    "width": int(w),
                    "height": int(h),
                    "data_url": encode_image_b64(bgr, "PNG"),
                }
            )

    if not extracted:
        raise HTTPException(status_code=400, detail="No valid image or PDF pages found.")
    return {"pages": extracted}


@app.post("/api/export/pptx")
def export_pptx(payload: dict = Body(...)):
    pptx_bytes = generate_pptx_report(payload)
    return Response(
        content=pptx_bytes,
        media_type="application/vnd.openxmlformats-officedocument.presentationml.presentation",
        headers={"Content-Disposition": 'attachment; filename="ooh-visionlab-report.pptx"'},
    )


@app.post("/api/export/campaign-pptx")
def export_campaign_pptx(payload: dict = Body(...)):
    campaign_name = str(payload.get("campaign_name", "OOH Campaign"))
    items = payload.get("items", [])
    if not items:
        raise HTTPException(status_code=400, detail="Campaign has no saved analyses to export.")
    pptx_bytes = generate_campaign_pptx_report(campaign_name, items)
    return Response(
        content=pptx_bytes,
        media_type="application/vnd.openxmlformats-officedocument.presentationml.presentation",
        headers={"Content-Disposition": 'attachment; filename="ooh-visionlab-campaign.pptx"'},
    )


@app.post("/api/export/jpg")
def export_jpg(payload: dict = Body(...)):
    jpg_bytes = generate_jpg_report(payload)
    return Response(
        content=jpg_bytes,
        media_type="image/jpeg",
        headers={"Content-Disposition": 'attachment; filename="ooh-visionlab-report.jpg"'},
    )


FRONTEND_DIST_DIR = Path(__file__).resolve().parent.parent / "frontend" / "dist"
if FRONTEND_DIST_DIR.exists():
    assets_dir = FRONTEND_DIST_DIR / "assets"
    if assets_dir.exists():
        app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="frontend-assets")

    @app.get("/{full_path:path}")
    def serve_frontend(full_path: str):
        if full_path.startswith("api/"):
            raise HTTPException(status_code=404, detail="Not found")
        candidate = (FRONTEND_DIST_DIR / full_path).resolve()
        if (
            full_path
            and candidate.is_file()
            and FRONTEND_DIST_DIR.resolve() in candidate.parents
        ):
            return FileResponse(str(candidate))
        return FileResponse(str(FRONTEND_DIST_DIR / "index.html"))
