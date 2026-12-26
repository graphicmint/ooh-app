import base64
import os
from typing import Any
from pydantic import BaseModel, Field

from saliency import encode_image_raw_b64


class OOHReadinessAuditSchema(BaseModel):
    overall_score: int = Field(ge=0, le=100, description="Overall OOH media readiness score 0-100")
    environmental_cut_through_score: int = Field(ge=0, le=100, description="Environmental cut-through score 0-100")
    environmental_cut_through_verdict: str = Field(
        description="Assessment of whether the creative stands out against the highway/airport/mall backdrop"
    )
    glance_comprehension_score: int = Field(ge=0, le=100, description="3-second glance comprehension score 0-100")
    glance_comprehension_verdict: str = Field(description="Concise assessment of 3-second glance comprehension")
    estimated_word_count: int = Field(ge=0, description="Estimated number of visible words in the creative")
    copy_brevity_flagged: bool = Field(description="True if estimated word count exceeds 7 words")
    copy_brevity_verdict: str = Field(description="Assessment of copy brevity and typography legibility at distance")
    contrast_resilience_score: int = Field(ge=0, le=100, description="Contrast & night/glare resilience score 0-100")
    contrast_resilience_verdict: str = Field(
        description="Identify colors that wash out against sky glare, glass reflections, or warm mall lighting"
    )
    recommendations: list[str] = Field(
        description="3 to 5 concrete layout, scale, and color adjustments for the design team"
    )
    executive_summary: str = Field(description="2-sentence creative director summary for the client pitch report")


def _build_prompt(
    environment_preset: str,
    viewing_distance: str,
    billboard_capture_share: float,
    aoi_metrics: list[dict[str, Any]],
    fixations: list[dict[str, Any]],
    is_studio: bool,
) -> str:
    aoi_lines = (
        "\n".join(
            f"- {m['label']}: {m['attention_pct']}% of total scene attention "
            f"({m.get('within_billboard_pct', m['attention_pct'])}% of billboard attention, peak {m['peak_intensity']}/100)"
            for m in aoi_metrics
        )
        if aoi_metrics
        else "- No custom AOI bounding boxes drawn by user."
    )
    fixation_lines = "\n".join(
        f"- Fixation #{f['order']}: ({f['x_norm']:.2f}, {f['y_norm']:.2f}), "
        f"intensity {f['intensity']}/100, {'ON BILLBOARD' if f.get('on_billboard') else 'BACKGROUND CLUTTER'}"
        for f in fixations
    )
    env_note = (
        "Image 1 is the isolated creative (Studio Mode)."
        if is_studio
        else "Image 1 is the isolated creative. Image 2 is the in-situ composited environmental scene."
    )
    return f"""You are a senior Out-of-Home (OOH) Creative Director and Visual Attention Specialist.
{env_note}

Placement Context:
- Environment: {environment_preset}
- Viewing Distance: {viewing_distance}
- Billboard Capture Share: {billboard_capture_share:.1f}% of total scene visual attention

AOI Attention Breakdown:
{aoi_lines}

Top 5 Predicted 3-Second Fixation Sequence:
{fixation_lines}

Evaluate the creative rigorously on:
1. Overall OOH Media Readiness Score (0-100)
2. Environmental Cut-Through (0-100): Does the creative stand out against the {environment_preset} backdrop, or does surrounding traffic/sky/architecture steal attention?
3. 3-Second Glance & Word Count: Count visible words; set copy_brevity_flagged=true if > 7 words, and flag thin typography that vanishes at {viewing_distance}.
4. Contrast & Night/Glare Resilience (0-100): Identify colors or low-contrast elements that wash out against bright sky glare, glass reflections, or warm mall lighting.
5. Actionable Design Fixes: 3 to 5 concrete layout, scale, and color adjustments for the design team.

Return ONLY valid JSON matching the requested schema."""


def _heuristic_fallback(
    environment_preset: str,
    viewing_distance: str,
    billboard_capture_share: float,
    aoi_metrics: list[dict[str, Any]],
    reason: str,
) -> dict[str, Any]:
    total_aoi = sum(m["attention_pct"] for m in aoi_metrics)
    cut_through = min(94, max(42, int(billboard_capture_share * 1.15))) if billboard_capture_share < 99 else 78
    base_score = min(94, max(48, int(0.6 * cut_through + 0.4 * (60 + total_aoi * 0.5))))

    recs = [
        f"Maximize figure-ground separation for {environment_preset} so the hoarding captures >55% of scene attention.",
        f"Verify primary headline stroke weight and luminance contrast remain legible at {viewing_distance}.",
        "Keep primary OOH copy at 7 words or fewer with a clear Brand Logo + Product/CTA hierarchy.",
    ]

    return {
        "source": "heuristic_fallback",
        "model": "cv-heuristic-fallback",
        "note": reason,
        "overall_score": base_score,
        "environmental_cut_through_score": cut_through,
        "environmental_cut_through_verdict": (
            f"Hoarding captures {billboard_capture_share:.1f}% of total scene attention in {environment_preset}. "
            "Configure GEMINI_API_KEY for full multimodal Gemini Vision environmental critique."
        ),
        "glance_comprehension_score": max(45, base_score - 2),
        "glance_comprehension_verdict": (
            f"{len(aoi_metrics)} tracked AOIs capture {total_aoi:.1f}% of scene attention at {viewing_distance}."
        ),
        "estimated_word_count": 0,
        "copy_brevity_flagged": False,
        "copy_brevity_verdict": "Automated word-count auditing requires Gemini Vision (set GEMINI_API_KEY in backend/.env).",
        "contrast_resilience_score": min(90, max(52, base_score + 1)),
        "contrast_resilience_verdict": (
            f"Inspect the Distance Blur and Environmental Mockup tabs to confirm highlights do not wash out under {environment_preset}."
        ),
        "recommendations": recs,
        "executive_summary": (
            f"Contextual CV saliency audit completed for {environment_preset} at {viewing_distance} "
            f"({billboard_capture_share:.1f}% billboard capture share)."
        ),
    }


def run_gemini_audit(
    creative_bytes: bytes,
    creative_mime: str,
    composited_bgr: Any,
    is_studio: bool,
    environment_preset: str,
    viewing_distance: str,
    billboard_capture_share: float,
    aoi_metrics: list[dict[str, Any]],
    fixations: list[dict[str, Any]],
) -> dict[str, Any]:
    api_key = os.getenv("GEMINI_API_KEY", "").strip()
    if not api_key:
        return _heuristic_fallback(
            environment_preset,
            viewing_distance,
            billboard_capture_share,
            aoi_metrics,
            "GEMINI_API_KEY is not set; showing CV-derived heuristic metrics.",
        )

    try:
        from concurrent.futures import ThreadPoolExecutor
        from google import genai
        import cv2
        import numpy as np

        client = genai.Client(api_key=api_key)
        # Resize creative to max 1024px JPEG for fast multimodal upload
        arr = np.frombuffer(creative_bytes, np.uint8)
        cr_bgr = cv2.imdecode(arr, cv2.IMREAD_COLOR)
        if cr_bgr is not None:
            ch, cw = cr_bgr.shape[:2]
            sc = min(1.0, 1024 / max(ch, cw))
            if sc < 1.0:
                cr_bgr = cv2.resize(cr_bgr, (int(cw * sc), int(ch * sc)), interpolation=cv2.INTER_AREA)
            creative_b64, creative_mime = encode_image_raw_b64(cr_bgr, fmt="JPEG")
        else:
            creative_b64 = base64.b64encode(creative_bytes).decode("ascii")

        prompt = _build_prompt(
            environment_preset=environment_preset,
            viewing_distance=viewing_distance,
            billboard_capture_share=billboard_capture_share,
            aoi_metrics=aoi_metrics,
            fixations=fixations,
            is_studio=is_studio,
        )

        input_parts: list[dict[str, Any]] = [
            {"type": "text", "text": prompt},
            {"type": "image", "data": creative_b64, "mime_type": creative_mime or "image/jpeg"},
        ]
        if not is_studio:
            cb_h, cb_w = composited_bgr.shape[:2]
            cb_sc = min(1.0, 1024 / max(cb_h, cb_w))
            cb_send = (
                cv2.resize(composited_bgr, (int(cb_w * cb_sc), int(cb_h * cb_sc)), interpolation=cv2.INTER_AREA)
                if cb_sc < 1.0
                else composited_bgr
            )
            comp_b64, comp_mime = encode_image_raw_b64(cb_send, fmt="JPEG")
            input_parts.append({"type": "image", "data": comp_b64, "mime_type": comp_mime})

        def _call_gemini():
            return client.interactions.create(
                model="gemini-4-hydrogen",
                input=input_parts,
                response_format=OOHReadinessAuditSchema.model_json_schema(),
                store=False,
            )

        pool = ThreadPoolExecutor(max_workers=1)
        try:
            interaction = pool.submit(_call_gemini).result(timeout=45.0)
        finally:
            pool.shutdown(wait=False, cancel_futures=True)

        raw_text = interaction.output_text or ""
        parsed = OOHReadinessAuditSchema.model_validate_json(raw_text)
        result = parsed.model_dump()
        result["source"] = "gemini"
        result["model"] = "gemini-4-hydrogen"
        result["note"] = "Analyzed with Gemini 4 Hydrogen Vision"
        return result
    except Exception as exc:
        return _heuristic_fallback(
            environment_preset,
            viewing_distance,
            billboard_capture_share,
            aoi_metrics,
            f"Gemini Vision unavailable ({type(exc).__name__}: {str(exc)[:120]}); showing CV-derived heuristic metrics.",
        )
