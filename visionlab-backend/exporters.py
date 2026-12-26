import base64
import io
import textwrap
from typing import Any
from PIL import Image, ImageDraw, ImageFont
from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.util import Inches, Pt


def _b64_to_bytes(data_url: str) -> bytes:
    if "," in data_url:
        data_url = data_url.split(",", 1)[1]
    return base64.b64decode(data_url)


def _add_image_fit(slide, img_bytes: bytes, left: float, top: float, max_w: float, max_h: float) -> None:
    im = Image.open(io.BytesIO(img_bytes))
    iw, ih = im.size
    ratio = min(max_w / max(1, iw), max_h / max(1, ih))
    w_in = iw * ratio
    h_in = ih * ratio
    x_in = left + (max_w - w_in) / 2
    y_in = top + (max_h - h_in) / 2
    slide.shapes.add_picture(io.BytesIO(img_bytes), Inches(x_in), Inches(y_in), width=Inches(w_in), height=Inches(h_in))


def _set_slide_bg(slide, r: int, g: int, b: int) -> None:
    bg = slide.background
    fill = bg.fill
    fill.solid()
    fill.fore_color.rgb = RGBColor(r, g, b)


def generate_pptx_report(payload: dict[str, Any]) -> bytes:
    prs = Presentation()
    prs.slide_width = Inches(13.333)
    prs.slide_height = Inches(7.5)
    blank_layout = prs.slide_layouts[6]

    ctx = payload.get("context", {})
    critique = payload.get("critique", {})
    overlays = payload.get("overlays", {})
    aoi_metrics = payload.get("aoi_metrics", [])
    capture_share = payload.get("billboard_capture_share", 100.0)

    # --- SLIDE 1: Executive Summary & Telemetry ---
    s1 = prs.slides.add_slide(blank_layout)
    _set_slide_bg(s1, 9, 11, 16)

    tb = s1.shapes.add_textbox(Inches(0.6), Inches(0.45), Inches(12.1), Inches(0.9))
    tf = tb.text_frame
    tf.word_wrap = True
    p = tf.paragraphs[0]
    p.text = "OOH VISIONLAB  ·  CLIENT PITCH & PRE-TEST REPORT"
    p.font.size = Pt(12)
    p.font.bold = True
    p.font.color.rgb = RGBColor(245, 158, 11)

    p2 = tf.add_paragraph()
    p2.text = f"{ctx.get('filename', 'Creative')}  —  {ctx.get('ooh_format', 'OOH')}  |  {ctx.get('viewing_distance', '100m')}"
    p2.font.size = Pt(22)
    p2.font.bold = True
    p2.font.color.rgb = RGBColor(244, 244, 245)

    # Score cards
    cards = [
        ("MEDIA READINESS", f"{critique.get('overall_score', 0)} / 100", RGBColor(16, 185, 129)),
        ("CAPTURE SHARE", f"{float(capture_share):.1f}%", RGBColor(245, 158, 11)),
        ("CUT-THROUGH", f"{critique.get('environmental_cut_through_score', 0)} / 100", RGBColor(56, 189, 248)),
        ("3-SEC GLANCE", f"{critique.get('glance_comprehension_score', 0)} / 100", RGBColor(168, 85, 247)),
    ]
    for i, (lbl, val, col) in enumerate(cards):
        box = s1.shapes.add_textbox(Inches(0.6 + i * 3.1), Inches(1.55), Inches(2.85), Inches(1.1))
        btf = box.text_frame
        bp1 = btf.paragraphs[0]
        bp1.text = lbl
        bp1.font.size = Pt(10)
        bp1.font.bold = True
        bp1.font.color.rgb = RGBColor(161, 161, 170)
        bp2 = btf.add_paragraph()
        bp2.text = val
        bp2.font.size = Pt(28)
        bp2.font.bold = True
        bp2.font.color.rgb = col

    # Executive summary
    sum_box = s1.shapes.add_textbox(Inches(0.6), Inches(2.9), Inches(12.1), Inches(1.3))
    stf = sum_box.text_frame
    stf.word_wrap = True
    sp1 = stf.paragraphs[0]
    sp1.text = "CREATIVE DIRECTOR SUMMARY"
    sp1.font.size = Pt(11)
    sp1.font.bold = True
    sp1.font.color.rgb = RGBColor(56, 189, 248)
    sp2 = stf.add_paragraph()
    sp2.text = critique.get("executive_summary", "")
    sp2.font.size = Pt(14)
    sp2.font.color.rgb = RGBColor(228, 228, 231)

    # AOI breakdown
    aoi_box = s1.shapes.add_textbox(Inches(0.6), Inches(4.4), Inches(12.1), Inches(2.5))
    atf = aoi_box.text_frame
    atf.word_wrap = True
    ap0 = atf.paragraphs[0]
    ap0.text = "AOI ATTENTION BREAKDOWN"
    ap0.font.size = Pt(11)
    ap0.font.bold = True
    ap0.font.color.rgb = RGBColor(245, 158, 11)
    if aoi_metrics:
        for m in aoi_metrics:
            ap = atf.add_paragraph()
            ap.text = f"• {m.get('label', 'AOI')}: {m.get('attention_pct', 0)}% scene attention ({m.get('within_billboard_pct', m.get('attention_pct', 0))}% of hoarding)"
            ap.font.size = Pt(13)
            ap.font.color.rgb = RGBColor(228, 228, 231)
    else:
        ap = atf.add_paragraph()
        ap.text = "• No custom AOI boxes tagged."
        ap.font.size = Pt(13)
        ap.font.color.rgb = RGBColor(161, 161, 170)

    # --- SLIDE 2: 2x2 Visual Saliency & Simulation Grid ---
    s2 = prs.slides.add_slide(blank_layout)
    _set_slide_bg(s2, 9, 11, 16)
    t2 = s2.shapes.add_textbox(Inches(0.6), Inches(0.3), Inches(12.1), Inches(0.5))
    tp = t2.text_frame.paragraphs[0]
    tp.text = "VISUAL SALIENCY, GAZE SEQUENCE & DISTANCE LEGIBILITY"
    tp.font.size = Pt(14)
    tp.font.bold = True
    tp.font.color.rgb = RGBColor(245, 158, 11)

    quads = [
        ("In-Situ / Creative View", overlays.get("mockup"), 0.6, 0.9),
        ("VAS Thermal Heatmap", overlays.get("heatmap"), 6.8, 0.9),
        ("Gaze Sequence Path (1-5)", overlays.get("gaze_path"), 0.6, 4.2),
        (f"Distance Legibility ({ctx.get('viewing_distance', '100m')})", overlays.get("distance_blur"), 6.8, 4.2),
    ]
    for title, b64_str, lx, ty in quads:
        cap = s2.shapes.add_textbox(Inches(lx), Inches(ty), Inches(5.9), Inches(0.3))
        cp = cap.text_frame.paragraphs[0]
        cp.text = title
        cp.font.size = Pt(11)
        cp.font.bold = True
        cp.font.color.rgb = RGBColor(212, 212, 216)
        if b64_str:
            _add_image_fit(s2, _b64_to_bytes(b64_str), lx, ty + 0.3, 5.9, 2.8)

    # --- SLIDE 3: Diagnostics & Actionable Fixes ---
    s3 = prs.slides.add_slide(blank_layout)
    _set_slide_bg(s3, 9, 11, 16)
    t3 = s3.shapes.add_textbox(Inches(0.6), Inches(0.35), Inches(12.1), Inches(0.5))
    tp3 = t3.text_frame.paragraphs[0]
    tp3.text = "MEDIA READINESS DIAGNOSTICS & ACTIONABLE DESIGN FIXES"
    tp3.font.size = Pt(14)
    tp3.font.bold = True
    tp3.font.color.rgb = RGBColor(56, 189, 248)

    diag_box = s3.shapes.add_textbox(Inches(0.6), Inches(1.0), Inches(5.8), Inches(5.9))
    dtf = diag_box.text_frame
    dtf.word_wrap = True
    diags = [
        ("Environmental Cut-Through", f"{critique.get('environmental_cut_through_score', 0)}/100", critique.get("environmental_cut_through_verdict", "")),
        ("3-Second Glance & Word Count", f"{critique.get('glance_comprehension_score', 0)}/100 ({critique.get('estimated_word_count', 0)} words)", critique.get("glance_comprehension_verdict", "")),
        ("Contrast & Glare Resilience", f"{critique.get('contrast_resilience_score', 0)}/100", critique.get("contrast_resilience_verdict", "")),
    ]
    for title, score_txt, desc in diags:
        dp1 = dtf.add_paragraph()
        dp1.text = f"{title}: {score_txt}"
        dp1.font.size = Pt(13)
        dp1.font.bold = True
        dp1.font.color.rgb = RGBColor(245, 158, 11)
        dp2 = dtf.add_paragraph()
        dp2.text = desc
        dp2.font.size = Pt(11)
        dp2.font.color.rgb = RGBColor(212, 212, 216)

    rec_box = s3.shapes.add_textbox(Inches(6.7), Inches(1.0), Inches(6.0), Inches(5.9))
    rtf = rec_box.text_frame
    rtf.word_wrap = True
    rp0 = rtf.paragraphs[0]
    rp0.text = "ACTIONABLE DESIGN FIXES"
    rp0.font.size = Pt(13)
    rp0.font.bold = True
    rp0.font.color.rgb = RGBColor(16, 185, 129)
    for idx, rec in enumerate(critique.get("recommendations", []), start=1):
        rp = rtf.add_paragraph()
        rp.text = f"{idx}. {rec}"
        rp.font.size = Pt(12)
        rp.font.color.rgb = RGBColor(228, 228, 231)

    buf = io.BytesIO()
    prs.save(buf)
    return buf.getvalue()


def generate_campaign_pptx_report(campaign_name: str, items: list[dict[str, Any]]) -> bytes:
    """Build a multi-slide PowerPoint deck combining all saved creative & site analyses in a campaign."""
    prs = Presentation()
    prs.slide_width = Inches(13.333)
    prs.slide_height = Inches(7.5)
    blank_layout = prs.slide_layouts[6]

    # --- COVER / CAMPAIGN SUMMARY SLIDE ---
    cover = prs.slides.add_slide(blank_layout)
    _set_slide_bg(cover, 9, 11, 16)

    tb = cover.shapes.add_textbox(Inches(0.7), Inches(0.6), Inches(11.9), Inches(1.4))
    tf = tb.text_frame
    tf.word_wrap = True
    p0 = tf.paragraphs[0]
    p0.text = "OOH VISIONLAB  ·  CAMPAIGN PRE-TEST DECK"
    p0.font.size = Pt(13)
    p0.font.bold = True
    p0.font.color.rgb = RGBColor(245, 158, 11)

    p1 = tf.add_paragraph()
    p1.text = campaign_name or "OOH Campaign Analysis"
    p1.font.size = Pt(32)
    p1.font.bold = True
    p1.font.color.rgb = RGBColor(244, 244, 245)

    p2 = tf.add_paragraph()
    avg_score = round(
        sum(float(it.get("critique", {}).get("overall_score", 0)) for it in items) / max(1, len(items)), 1
    )
    p2.text = f"{len(items)} Creative & Site Analyses  |  Average Media Readiness: {avg_score} / 100"
    p2.font.size = Pt(15)
    p2.font.color.rgb = RGBColor(56, 189, 248)

    # Summary Table / List on Cover
    list_box = cover.shapes.add_textbox(Inches(0.7), Inches(2.2), Inches(11.9), Inches(4.8))
    ltf = list_box.text_frame
    ltf.word_wrap = True
    lp0 = ltf.paragraphs[0]
    lp0.text = "INCLUDED PLACEMENTS & SCORES"
    lp0.font.size = Pt(11)
    lp0.font.bold = True
    lp0.font.color.rgb = RGBColor(161, 161, 170)

    for idx, it in enumerate(items, start=1):
        ctx = it.get("context", {})
        crit = it.get("critique", {})
        cap = float(it.get("billboard_capture_share", 100.0))
        lp = ltf.add_paragraph()
        lp.text = (
            f"{idx}. {ctx.get('filename', 'Creative')}  —  {ctx.get('ooh_format', 'OOH')} "
            f"({ctx.get('viewing_distance', '100m')})  |  Readiness: {crit.get('overall_score', 0)}/100  |  "
            f"Capture Share: {cap:.1f}%"
        )
        lp.font.size = Pt(13)
        lp.font.color.rgb = RGBColor(228, 228, 231)

    # --- PER-ITEM SLIDES (2 slides per campaign item) ---
    for idx, it in enumerate(items, start=1):
        ctx = it.get("context", {})
        crit = it.get("critique", {})
        overlays = it.get("overlays", {})
        aoi_metrics = it.get("aoi_metrics", [])
        cap = float(it.get("billboard_capture_share", 100.0))

        # Visuals + Score Slide
        s_vis = prs.slides.add_slide(blank_layout)
        _set_slide_bg(s_vis, 9, 11, 16)
        hdr = s_vis.shapes.add_textbox(Inches(0.6), Inches(0.3), Inches(12.1), Inches(0.7))
        htf = hdr.text_frame
        hp1 = htf.paragraphs[0]
        hp1.text = f"CREATIVE #{idx}: {ctx.get('filename', 'Creative')}  |  {ctx.get('ooh_format', 'OOH')} · {ctx.get('viewing_distance', '100m')}"
        hp1.font.size = Pt(15)
        hp1.font.bold = True
        hp1.font.color.rgb = RGBColor(245, 158, 11)

        hp2 = htf.add_paragraph()
        hp2.text = f"Media Readiness: {crit.get('overall_score', 0)}/100   |   Capture Share: {cap:.1f}%   |   Cut-Through: {crit.get('environmental_cut_through_score', 0)}/100"
        hp2.font.size = Pt(12)
        hp2.font.color.rgb = RGBColor(56, 189, 248)

        quads = [
            ("VAS Thermal Heatmap", overlays.get("heatmap"), 0.6, 1.1),
            ("Environmental Mockup", overlays.get("mockup"), 6.8, 1.1),
            ("Gaze Sequence Path (1-5)", overlays.get("gaze_path"), 0.6, 4.3),
            (f"Distance Legibility ({ctx.get('viewing_distance', '100m')})", overlays.get("distance_blur"), 6.8, 4.3),
        ]
        for title, b64_str, lx, ty in quads:
            cbox = s_vis.shapes.add_textbox(Inches(lx), Inches(ty), Inches(5.9), Inches(0.28))
            cp = cbox.text_frame.paragraphs[0]
            cp.text = title
            cp.font.size = Pt(10)
            cp.font.bold = True
            cp.font.color.rgb = RGBColor(212, 212, 216)
            if b64_str:
                _add_image_fit(s_vis, _b64_to_bytes(b64_str), lx, ty + 0.28, 5.9, 2.75)

        # Diagnostics & Fixes Slide
        s_diag = prs.slides.add_slide(blank_layout)
        _set_slide_bg(s_diag, 9, 11, 16)
        dh = s_diag.shapes.add_textbox(Inches(0.6), Inches(0.35), Inches(12.1), Inches(0.5))
        dp = dh.text_frame.paragraphs[0]
        dp.text = f"CREATIVE #{idx} AUDIT & RECOMMENDATIONS — {ctx.get('filename', 'Creative')}"
        dp.font.size = Pt(14)
        dp.font.bold = True
        dp.font.color.rgb = RGBColor(56, 189, 248)

        left_box = s_diag.shapes.add_textbox(Inches(0.6), Inches(1.0), Inches(5.8), Inches(5.9))
        lt = left_box.text_frame
        lt.word_wrap = True
        sp = lt.paragraphs[0]
        sp.text = "EXECUTIVE SUMMARY"
        sp.font.size = Pt(11)
        sp.font.bold = True
        sp.font.color.rgb = RGBColor(245, 158, 11)
        sp2 = lt.add_paragraph()
        sp2.text = crit.get("executive_summary", "")
        sp2.font.size = Pt(12)
        sp2.font.color.rgb = RGBColor(228, 228, 231)

        ap0 = lt.add_paragraph()
        ap0.text = "\nAOI ATTENTION BREAKDOWN"
        ap0.font.size = Pt(11)
        ap0.font.bold = True
        ap0.font.color.rgb = RGBColor(245, 158, 11)
        for m in aoi_metrics:
            ap = lt.add_paragraph()
            ap.text = f"• {m.get('label', 'AOI')}: {m.get('attention_pct', 0)}% scene ({m.get('within_billboard_pct', m.get('attention_pct', 0))}% ad)"
            ap.font.size = Pt(11)
            ap.font.color.rgb = RGBColor(212, 212, 216)

        right_box = s_diag.shapes.add_textbox(Inches(6.7), Inches(1.0), Inches(6.0), Inches(5.9))
        rt = right_box.text_frame
        rt.word_wrap = True
        rp0 = rt.paragraphs[0]
        rp0.text = "ACTIONABLE DESIGN FIXES"
        rp0.font.size = Pt(11)
        rp0.font.bold = True
        rp0.font.color.rgb = RGBColor(16, 185, 129)
        for r_i, rec in enumerate(crit.get("recommendations", []), start=1):
            rp = rt.add_paragraph()
            rp.text = f"{r_i}. {rec}"
            rp.font.size = Pt(12)
            rp.font.color.rgb = RGBColor(228, 228, 231)

    buf = io.BytesIO()
    prs.save(buf)
    return buf.getvalue()


def generate_jpg_report(payload: dict[str, Any]) -> bytes:
    W, H = 1600, 1060
    canvas = Image.new("RGB", (W, H), (12, 15, 22))
    draw = ImageDraw.Draw(canvas)
    font_lg = ImageFont.load_default(size=24)
    font_md = ImageFont.load_default(size=16)
    font_sm = ImageFont.load_default(size=13)

    ctx = payload.get("context", {})
    critique = payload.get("critique", {})
    overlays = payload.get("overlays", {})
    capture_share = payload.get("billboard_capture_share", 100.0)

    # Header bar
    draw.rectangle([0, 0, W, 92], fill=(18, 22, 32))
    draw.text((36, 18), "OOH VISIONLAB  ·  CLIENT PITCH & PRE-TEST REPORT", fill=(245, 158, 11), font=font_sm)
    draw.text(
        (36, 44),
        f"{ctx.get('filename', 'Creative')}  |  {ctx.get('ooh_format', 'OOH')}  |  {ctx.get('viewing_distance', '100m')}",
        fill=(244, 244, 245),
        font=font_lg,
    )
    draw.text(
        (W - 360, 26),
        f"Readiness: {critique.get('overall_score', 0)}/100   |   Capture: {float(capture_share):.1f}%",
        fill=(56, 189, 248),
        font=font_md,
    )

    # 2x2 Visual Panels on left 1040px
    panels = [
        ("In-Situ / Creative", overlays.get("mockup"), 36, 112),
        ("VAS Heatmap", overlays.get("heatmap"), 548, 112),
        ("Gaze Path (1-5)", overlays.get("gaze_path"), 36, 520),
        (f"Distance Blur ({ctx.get('viewing_distance', '100m')})", overlays.get("distance_blur"), 548, 520),
    ]
    pw, ph = 488, 355
    for label, b64_str, px, py in panels:
        draw.rectangle([px, py, px + pw, py + ph + 32], fill=(20, 24, 34), outline=(45, 52, 68))
        draw.text((px + 12, py + 8), label, fill=(212, 212, 216), font=font_sm)
        if b64_str:
            im = Image.open(io.BytesIO(_b64_to_bytes(b64_str))).convert("RGB")
            im.thumbnail((pw - 16, ph - 12), Image.Resampling.LANCZOS)
            ix = px + (pw - im.width) // 2
            iy = py + 30 + (ph - im.height) // 2
            canvas.paste(im, (ix, iy))

    # Right sidebar summary & fixes
    rx, ry = 1064, 112
    draw.rectangle([rx, ry, W - 36, H - 36], fill=(20, 24, 34), outline=(45, 52, 68))
    cy = ry + 18
    draw.text((rx + 18, cy), "EXECUTIVE SUMMARY", fill=(56, 189, 248), font=font_md)
    cy += 28
    for line in textwrap.wrap(critique.get("executive_summary", ""), width=54)[:6]:
        draw.text((rx + 18, cy), line, fill=(228, 228, 231), font=font_sm)
        cy += 20

    cy += 18
    draw.text((rx + 18, cy), "DIAGNOSTICS", fill=(245, 158, 11), font=font_md)
    cy += 26
    draw.text((rx + 18, cy), f"• Cut-Through: {critique.get('environmental_cut_through_score', 0)}/100", fill=(228, 228, 231), font=font_sm)
    cy += 22
    draw.text((rx + 18, cy), f"• 3-Sec Glance: {critique.get('glance_comprehension_score', 0)}/100 ({critique.get('estimated_word_count', 0)} words)", fill=(228, 228, 231), font=font_sm)
    cy += 22
    draw.text((rx + 18, cy), f"• Contrast/Glare: {critique.get('contrast_resilience_score', 0)}/100", fill=(228, 228, 231), font=font_sm)
    cy += 32

    draw.text((rx + 18, cy), "ACTIONABLE DESIGN FIXES", fill=(16, 185, 129), font=font_md)
    cy += 26
    for idx, rec in enumerate(critique.get("recommendations", [])[:5], start=1):
        for line in textwrap.wrap(f"{idx}. {rec}", width=54)[:3]:
            if cy > H - 60:
                break
            draw.text((rx + 18, cy), line, fill=(212, 212, 216), font=font_sm)
            cy += 19
        cy += 6

    buf = io.BytesIO()
    canvas.save(buf, format="JPEG", quality=92)
    return buf.getvalue()
