"""Pillow-based Cyrillic text rendering helpers for OpenCV BGR frames."""

from __future__ import annotations

from functools import lru_cache
from pathlib import Path
from typing import Sequence

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont

_FONT_CANDIDATES: tuple[str, ...] = (
    "/app/.venv/lib/python3.12/site-packages/matplotlib/mpl-data/fonts/ttf/DejaVuSans.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
    "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
    "C:/Windows/Fonts/arial.ttf",
    "C:/Windows/Fonts/segoeui.ttf",
)

_BOLD_FONT_CANDIDATES: tuple[str, ...] = (
    "/app/.venv/lib/python3.12/site-packages/matplotlib/mpl-data/fonts/ttf/DejaVuSans-Bold.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
    "C:/Windows/Fonts/arialbd.ttf",
    "C:/Windows/Fonts/segoeuib.ttf",
)


def _find_font_path(bold: bool = False) -> str | None:
    candidates = _BOLD_FONT_CANDIDATES if bold else _FONT_CANDIDATES
    for candidate in candidates:
        if Path(candidate).exists():
            return candidate
    try:
        import matplotlib

        ttf_dir = Path(matplotlib.__file__).resolve().parent / "mpl-data" / "fonts" / "ttf"
        name = "DejaVuSans-Bold.ttf" if bold else "DejaVuSans.ttf"
        p = ttf_dir / name
        if p.exists():
            return str(p)
    except Exception:
        pass
    return None


@lru_cache(maxsize=32)
def get_pil_font(size: int = 16, bold: bool = False) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    path = _find_font_path(bold=bold)
    if path is not None:
        return ImageFont.truetype(path, size=max(10, int(size)))
    return ImageFont.load_default()


def bgr_to_rgb(bgr: tuple[int, int, int]) -> tuple[int, int, int]:
    return (int(bgr[2]), int(bgr[1]), int(bgr[0]))


def measure_text(text: str, size: int = 16, bold: bool = False) -> tuple[int, int]:
    font = get_pil_font(size, bold=bold)
    bbox = font.getbbox(text)
    return max(0, int(bbox[2] - bbox[0])), max(0, int(bbox[3] - bbox[1]))


def draw_label_badges(
    frame_bgr: np.ndarray,
    badges: Sequence[dict],
) -> np.ndarray:
    """Render all Cyrillic pill labels onto a BGR frame in a single PIL pass.

    Each badge dict supports:
      - text: str
      - x: int
      - y: int
      - bg_bgr: tuple[int, int, int]
      - fg_bgr: tuple[int, int, int] (default white)
      - size: int (default 15)
      - bold: bool (default True)
      - pad_x: int (default 8)
      - pad_y: int (default 4)
      - anchor: "tl" | "bl" | "center" (default "tl")
    """
    if not badges:
        return frame_bgr

    h, w = frame_bgr.shape[:2]
    rgb = cv2.cvtColor(frame_bgr, cv2.COLOR_BGR2RGB)
    img = Image.fromarray(rgb)
    draw = ImageDraw.Draw(img)

    for b in badges:
        text = str(b.get("text", ""))
        if not text:
            continue
        size = int(b.get("size", 15))
        bold = bool(b.get("bold", True))
        pad_x = int(b.get("pad_x", 8))
        pad_y = int(b.get("pad_y", 4))
        font = get_pil_font(size, bold=bold)

        bbox = draw.textbbox((0, 0), text, font=font)
        tw = max(1, int(bbox[2] - bbox[0]))
        th = max(1, int(bbox[3] - bbox[1]))
        box_w = tw + 2 * pad_x
        box_h = th + 2 * pad_y

        anchor = b.get("anchor", "tl")
        raw_x = int(b.get("x", 0))
        raw_y = int(b.get("y", 0))
        if anchor == "center":
            x1 = raw_x - box_w // 2
            y1 = raw_y - box_h // 2
        elif anchor == "bl":
            x1 = raw_x
            y1 = raw_y - box_h
        else:
            x1 = raw_x
            y1 = raw_y

        x1 = max(2, min(w - box_w - 2, x1))
        y1 = max(2, min(h - box_h - 2, y1))
        x2 = x1 + box_w
        y2 = y1 + box_h

        bg_rgb = bgr_to_rgb(b.get("bg_bgr", (32, 33, 37)))
        fg_rgb = bgr_to_rgb(b.get("fg_bgr", (255, 255, 255)))
        draw.rounded_rectangle([x1, y1, x2, y2], radius=5, fill=bg_rgb)
        draw.text((x1 + pad_x - bbox[0], y1 + pad_y - bbox[1]), text, font=font, fill=fg_rgb)

    return cv2.cvtColor(np.asarray(img), cv2.COLOR_RGB2BGR)
