#!/usr/bin/env python3
"""
AtlasSeal multi-platform icon generator.

Generates:
  1. Desktop icons (apps/desktop/resources/icon.png [256x256 RGBA], icon.ico, and
     Apple HIG macOS icon.icns) from assets-src/app-icon-master.jpg:
       - icon.ico: all 9 RGBA PNG ICO frames [16, 20, 24, 32, 40, 48, 64, 128, 256]
       - icon.icns: deduplicated multi-res PNG chunks [icp4, icp5, ic11, ic12, ic07, ic08, ic09, ic10]
         with Apple HIG ~84% squircle framing, subtle champagne-gold rim, and soft drop shadow
  2. Android adaptive & legacy mipmap icon assets under
     apps/mobile/resources/android-icons/ (synced to android/app/src/main/res/):
       - mipmap-{mdpi,hdpi,xhdpi,xxhdpi,xxxhdpi}/ic_launcher.webp & ic_launcher_round.webp (lossless WebP)
       - drawable-nodpi/ic_launcher_foreground_art.webp (432x432 lossless WebP soft-feathered safe-zone artwork)
       - values/ic_launcher_background.xml (#07101E)
       - drawable/ic_launcher_background.xml (108dp vector)
       - drawable/ic_launcher_foreground.xml (108dp vector within [21, 87] safe zone)
       - drawable/ic_launcher_monochrome.xml (108dp #FFFFFF vector within [21, 87] safe zone)
       - mipmap-anydpi-v26/ic_launcher.xml & ic_launcher_round.xml (referencing @drawable/ic_launcher_foreground_art)

Usage:
  uv run --with pillow python scripts/build-icons.py
"""

from __future__ import annotations

import argparse
import io
import math
import struct
from pathlib import Path
from PIL import Image, ImageDraw, ImageEnhance, ImageFilter

try:
    import oxipng  # type: ignore[import-not-found]
except Exception:
    oxipng = None

REPO_ROOT = Path(__file__).resolve().parent.parent
MASTER_SRC = REPO_ROOT / "assets-src" / "app-icon-master.jpg"
DESKTOP_RES = REPO_ROOT / "apps" / "desktop" / "resources"
ANDROID_RES = REPO_ROOT / "apps" / "mobile" / "resources" / "android-icons"
ANDROID_LIVE_RES = REPO_ROOT / "apps" / "mobile" / "android" / "app" / "src" / "main" / "res"

ICO_SIZES = [16, 20, 24, 32, 40, 48, 64, 128, 256]
# Deduplicated Apple HIG ICNS chunks: includes crisp 16px/32px non-Retina Finder slots (icp4/icp5)
# while macOS IconServices natively serves ic08 (256px) and ic09 (512px) for both 1x and 2x slots,
# avoiding ~465 KiB of byte-identical duplicate PNG chunks (ic13/ic14).
ICNS_ENTRIES = [
    (b"icp4", 16),    # 16x16
    (b"icp5", 32),    # 32x32
    (b"ic11", 32),    # 16x16@2x
    (b"ic12", 64),    # 32x32@2x
    (b"ic07", 128),   # 128x128
    (b"ic08", 256),   # 256x256 (also serves 128x128@2x)
    (b"ic09", 512),   # 512x512 (also serves 256x256@2x)
    (b"ic10", 1024),  # 512x512@2x
]
MIPMAPS = [
    ("mipmap-mdpi", 48),
    ("mipmap-hdpi", 72),
    ("mipmap-xhdpi", 96),
    ("mipmap-xxhdpi", 144),
    ("mipmap-xxxhdpi", 192),
]

BG_HEX = "#07101E"
BG_RGB = (7, 16, 30)


def load_master_square(src: Path, shift_up_ratio: float = 0.0) -> Image.Image:
    """Load source artwork as an RGBA square image, optionally nudging crop slightly upward."""
    img = Image.open(src).convert("RGBA")
    w, h = img.size
    side = min(w, h)
    left = (w - side) // 2
    top = max(0, min(h - side, int((h - side) // 2 - side * shift_up_ratio)))
    if w != h:
        img = img.crop((left, top, left + side, top + side))
    return img


def make_rounded_mask(size: int, radius_ratio: float) -> Image.Image:
    """Create a smooth 4x supersampled rounded-rectangle alpha mask."""
    scale = 4
    big = size * scale
    radius = int(round(big * radius_ratio))
    mask = Image.new("L", (big, big), 0)
    draw = ImageDraw.Draw(mask)
    draw.rounded_rectangle((0, 0, big - 1, big - 1), radius=radius, fill=255)
    return mask.resize((size, size), Image.Resampling.LANCZOS)


def make_circle_mask(size: int) -> Image.Image:
    """Create a smooth 4x supersampled circular alpha mask."""
    scale = 4
    big = size * scale
    mask = Image.new("L", (big, big), 0)
    draw = ImageDraw.Draw(mask)
    draw.ellipse((0, 0, big - 1, big - 1), fill=255)
    return mask.resize((size, size), Image.Resampling.LANCZOS)


def add_subtle_rim(img: Image.Image, circular: bool = False, radius_ratio: float = 0.20) -> Image.Image:
    """Add a refined warm champagne-gold inner hairline rim so dark icons read cleanly on dark bars."""
    size = img.size[0]
    scale = 2
    big = size * scale
    overlay = Image.new("RGBA", (big, big), (0, 0, 0, 0))
    draw = ImageDraw.Draw(overlay)
    stroke = max(2, int(round(big * 0.008)))
    pad = stroke // 2 + 1
    rim_color = (229, 185, 92, 78)  # subtle Nocturne Gold rim
    if circular:
        draw.ellipse((pad, pad, big - 1 - pad, big - 1 - pad), outline=rim_color, width=stroke)
    else:
        radius = int(round(big * radius_ratio))
        draw.rounded_rectangle(
            (pad, pad, big - 1 - pad, big - 1 - pad),
            radius=radius,
            outline=rim_color,
            width=stroke,
        )
    overlay_small = overlay.resize((size, size), Image.Resampling.LANCZOS)
    return Image.alpha_composite(img, overlay_small)


def render_framed_icon(master: Image.Image, size: int, circular: bool = False) -> Image.Image:
    """Render crisp RGBA icon with supersampled rounded/circular mask and subtle rim."""
    if circular:
        # Slight vertical framing adjustment so the traveler and lantern sit comfortably in the circle.
        ms = master.size[0]
        crop_pad = int(ms * 0.03)
        cropped = master.crop((crop_pad, 0, ms - crop_pad, ms - 2 * crop_pad))
        base = cropped.resize((size, size), Image.Resampling.LANCZOS)
    else:
        base = master.resize((size, size), Image.Resampling.LANCZOS)

    if size <= 48:
        # Boost micro-contrast gently so Milky Way arc & lantern spark remain crisp at small taskbar sizes.
        rgb = base.convert("RGB")
        rgb = ImageEnhance.Contrast(rgb).enhance(1.10)
        rgb = ImageEnhance.Color(rgb).enhance(1.08)
        rgb = rgb.filter(ImageFilter.UnsharpMask(radius=0.8, percent=115, threshold=2))
        base = rgb.convert("RGBA")

    framed = add_subtle_rim(base, circular=circular, radius_ratio=0.20)
    mask = make_circle_mask(size) if circular else make_rounded_mask(size, radius_ratio=0.20)
    framed.putalpha(mask)
    return framed


def encode_rgba_png(img: Image.Image) -> bytes:
    """Force 8-bit RGBA PNG (IHDR colorType=6, bitDepth=8) with lossless high compression."""
    rgba = img.convert("RGBA").copy()
    # Zero RGB of fully transparent pixels (alpha == 0) for cleaner lossless PNG deflate compression.
    pixels = rgba.load()
    w, h = rgba.size
    for y in range(h):
        for x in range(w):
            if pixels[x, y][3] == 0:
                pixels[x, y] = (0, 0, 0, 0)
    buf = io.BytesIO()
    rgba.save(buf, format="PNG", optimize=True, compress_level=9)
    raw = buf.getvalue()
    if oxipng is not None:
        try:
            candidate = oxipng.optimize_from_memory(
                raw,
                level=4,
                strip=oxipng.StripChunks.safe(),
                bit_depth_reduction=False,
                color_type_reduction=False,
                palette_reduction=False,
                optimize_alpha=True,
            )
            if (
                len(candidate) < len(raw)
                and candidate[:8] == b"\x89PNG\r\n\x1a\n"
                and candidate[24] == 8
                and candidate[25] == 6
            ):
                raw = candidate
        except Exception:
            pass
    # Sanity check IHDR colorType==6, bitDepth==8
    assert raw[:8] == b"\x89PNG\r\n\x1a\n", "Invalid PNG header"
    assert raw[24] == 8 and raw[25] == 6, f"Expected 8-bit RGBA PNG, got bitDepth={raw[24]} colorType={raw[25]}"
    return raw


def encode_lossless_rgba_webp(img: Image.Image) -> bytes:
    """Encode bit-exact lossless RGBA WebP (supported natively on Android API 18+)."""
    rgba = img.convert("RGBA").copy()
    pixels = rgba.load()
    w, h = rgba.size
    for y in range(h):
        for x in range(w):
            if pixels[x, y][3] == 0:
                pixels[x, y] = (0, 0, 0, 0)
    buf = io.BytesIO()
    rgba.save(buf, format="WEBP", lossless=True, quality=100, method=6)
    raw = buf.getvalue()
    assert raw[:4] == b"RIFF" and raw[8:12] == b"WEBP", "Invalid WebP header"
    return raw


def write_png_ico(frames: list[tuple[int, bytes]], out_path: Path) -> None:
    """Write a multi-size Windows ICO file embedding 8-bit RGBA PNG frames."""
    count = len(frames)
    header = struct.pack("<HHH", 0, 1, count)
    offset = 6 + count * 16
    entries = []
    payloads = []
    for size, png_bytes in frames:
        dim = 0 if size >= 256 else size
        entry = struct.pack(
            "<BBBBHHII",
            dim,            # bWidth (0 means 256)
            dim,            # bHeight (0 means 256)
            0,              # bColorCount
            0,              # bReserved
            1,              # wPlanes
            32,             # wBitCount (32-bit RGBA)
            len(png_bytes), # dwBytesInRes
            offset,         # dwImageOffset
        )
        entries.append(entry)
        payloads.append(png_bytes)
        offset += len(png_bytes)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_bytes(header + b"".join(entries) + b"".join(payloads))


def superellipse_points(
    cx: float,
    cy: float,
    half_size: float,
    exponent: float = 5.4,
    steps: int = 360,
) -> list[tuple[float, float]]:
    """Sample a continuous-curvature Apple HIG squircle (superellipse) perimeter."""
    power = 2.0 / exponent
    pts: list[tuple[float, float]] = []
    for idx in range(steps):
        theta = (2.0 * math.pi * idx) / steps
        c = math.cos(theta)
        s = math.sin(theta)
        x = cx + half_size * math.copysign(abs(c) ** power, c)
        y = cy + half_size * math.copysign(abs(s) ** power, s)
        pts.append((x, y))
    return pts


def make_squircle_mask(size: int, exponent: float = 5.4) -> Image.Image:
    """Create a smooth 4x supersampled Apple HIG squircle alpha mask."""
    scale = 4
    big = size * scale
    mask = Image.new("L", (big, big), 0)
    draw = ImageDraw.Draw(mask)
    center = (big - 1) / 2.0
    pts = superellipse_points(center, center, center, exponent=exponent)
    draw.polygon(pts, fill=255)
    return mask.resize((size, size), Image.Resampling.LANCZOS)


def add_squircle_rim(img: Image.Image, exponent: float = 5.4) -> Image.Image:
    """Add a seamless warm champagne-gold inner hairline rim flush with the macOS squircle edge."""
    size = img.size[0]
    scale = 4
    big = size * scale
    stroke = max(3.0, big * 0.0065)
    center = (big - 1) / 2.0

    # Subtract inner squircle from outer squircle for a seamless, uniform-width inner rim
    rim_mask = Image.new("L", (big, big), 0)
    draw = ImageDraw.Draw(rim_mask)
    outer_pts = superellipse_points(center, center, center, exponent=exponent)
    inner_pts = superellipse_points(center, center, max(1.0, center - stroke), exponent=exponent)
    draw.polygon(outer_pts, fill=92)
    draw.polygon(inner_pts, fill=0)

    rim_alpha = rim_mask.resize((size, size), Image.Resampling.LANCZOS)
    overlay = Image.new("RGBA", (size, size), (229, 185, 92, 255))
    overlay.putalpha(rim_alpha)
    return Image.alpha_composite(img, overlay)


def render_macos_hig_icon(master: Image.Image, size: int) -> Image.Image:
    """
    Render an Apple HIG macOS icon frame:
      - ~84% continuous-curvature squircle body centered on a transparent canvas
      - Subtle champagne-gold hairline rim for dark/light Dock legibility
      - Soft ambient drop shadow safely contained within the outer transparent margin
    """
    body = max(16, int(round(size * 0.84)))
    if (size - body) % 2 != 0 and body > 16:
        body -= 1
    offset = (size - body) // 2

    art = master.resize((body, body), Image.Resampling.LANCZOS)
    if size <= 64:
        rgb = art.convert("RGB")
        rgb = ImageEnhance.Contrast(rgb).enhance(1.10)
        rgb = ImageEnhance.Color(rgb).enhance(1.08)
        rgb = rgb.filter(ImageFilter.UnsharpMask(radius=0.8, percent=115, threshold=2))
        art = rgb.convert("RGBA")

    framed_body = add_squircle_rim(art)
    squircle_mask = make_squircle_mask(body)
    framed_body.putalpha(squircle_mask)

    # Soft drop shadow layer strictly within canvas padding
    shadow_alpha = Image.new("L", (size, size), 0)
    shadow_dy = max(1, int(round(size * 0.014)))
    scaled_mask = squircle_mask.point(lambda a: (a * 96) // 255)
    shadow_alpha.paste(scaled_mask, (offset, min(size - body, offset + shadow_dy)))
    blur_radius = max(0.8, size * 0.018)
    shadow_alpha = shadow_alpha.filter(ImageFilter.GaussianBlur(radius=blur_radius))
    # Snap imperceptible 1/255 blur noise to 0 for cleaner lossless PNG deflate
    shadow_alpha = shadow_alpha.point(lambda a: 0 if a < 2 else a)

    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    shadow_layer = Image.new("RGBA", (size, size), (3, 7, 15, 255))
    shadow_layer.putalpha(shadow_alpha)
    canvas = Image.alpha_composite(canvas, shadow_layer)
    canvas.alpha_composite(framed_body, (offset, offset))
    return canvas


def write_icns(entries: list[tuple[bytes, bytes]], out_path: Path) -> None:
    """Write a standard macOS ICNS container with big-endian magic header and PNG chunks."""
    chunks: list[bytes] = []
    for chunk_type, png_bytes in entries:
        assert len(chunk_type) == 4, f"Invalid ICNS OSType: {chunk_type!r}"
        chunks.append(struct.pack(">4sI", chunk_type, 8 + len(png_bytes)) + png_bytes)
    total_size = 8 + sum(len(c) for c in chunks)
    header = struct.pack(">4sI", b"icns", total_size)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_bytes(header + b"".join(chunks))


def build_desktop_icons(master: Image.Image) -> None:
    DESKTOP_RES.mkdir(parents=True, exist_ok=True)
    # 256x256 8-bit RGBA PNG for Windows BrowserWindow titlebar/Alt-Tab icon (saves ~410 KiB in app.asar;
    # Windows exe icon comes from multi-size icon.ico and macOS Dock icon comes from 1024px icon.icns).
    icon_256 = render_framed_icon(master, 256, circular=False)
    png_256 = encode_rgba_png(icon_256)
    (DESKTOP_RES / "icon.png").write_bytes(png_256)

    ico_frames: list[tuple[int, bytes]] = []
    for sz in ICO_SIZES:
        frame_img = render_framed_icon(master, sz, circular=False)
        ico_frames.append((sz, encode_rgba_png(frame_img)))
    write_png_ico(ico_frames, DESKTOP_RES / "icon.ico")

    icns_png_cache: dict[int, bytes] = {}
    icns_entries: list[tuple[bytes, bytes]] = []
    for chunk_type, sz in ICNS_ENTRIES:
        if sz not in icns_png_cache:
            icns_png_cache[sz] = encode_rgba_png(render_macos_hig_icon(master, sz))
        icns_entries.append((chunk_type, icns_png_cache[sz]))
    icns_path = DESKTOP_RES / "icon.icns"
    write_icns(icns_entries, icns_path)

    print(
        f"[build-icons] Desktop icon.png (256x256, {len(png_256):,} B) + "
        f"icon.ico ({(DESKTOP_RES / 'icon.ico').stat().st_size:,} B, {len(ICO_SIZES)} sizes) + "
        f"icon.icns ({icns_path.stat().st_size:,} B, {len(ICNS_ENTRIES)} chunks)"
    )


def build_android_foreground_webp(master: Image.Image, out_path: Path) -> None:
    """
    Create 432x432 Android adaptive icon foreground lossless WebP:
      - Frames the Milky Way + solitary lantern traveler cleanly inside the central 66% safe zone.
      - Applies a soft radial edge feather so the artwork blends seamlessly into #07101E
        under circular, squircle, rounded-square, and teardrop launcher masks.
    """
    canvas_size = 432
    # Place scaled master artwork at 78% of canvas (336x336) centered slightly higher (-4px)
    # so the Milky Way core and lantern traveler stay solidly inside the 66% safe circle (285px)
    # while starry edges softly feather out to transparent before the outer boundary.
    art_size = 340
    art = master.resize((art_size, art_size), Image.Resampling.LANCZOS)

    # Create radial feather alpha mask for the artwork layer
    mask = Image.new("L", (art_size, art_size), 0)
    cx = (art_size - 1) / 2.0
    cy = (art_size - 1) / 2.0
    r_inner = art_size * 0.39  # 100% opaque throughout the entire safe zone
    r_outer = art_size * 0.50  # smooth cosine feather to 0 at edge
    pixels = mask.load()
    for y in range(art_size):
        dy = y - cy
        for x in range(art_size):
            dx = x - cx
            dist = math.hypot(dx, dy)
            if dist <= r_inner:
                a = 255
            elif dist >= r_outer:
                a = 0
            else:
                t = (dist - r_inner) / (r_outer - r_inner)
                a = int(round(255 * 0.5 * (1.0 + math.cos(math.pi * t))))
            pixels[x, y] = a

    art.putalpha(mask)

    canvas = Image.new("RGBA", (canvas_size, canvas_size), (0, 0, 0, 0))
    offset_x = (canvas_size - art_size) // 2
    offset_y = (canvas_size - art_size) // 2 - 4
    canvas.alpha_composite(art, (offset_x, offset_y))

    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_bytes(encode_lossless_rgba_webp(canvas))


def write_android_xml_resources() -> None:
    # 1. values/ic_launcher_background.xml (#07101E)
    values_dir = ANDROID_RES / "values"
    values_dir.mkdir(parents=True, exist_ok=True)
    (values_dir / "ic_launcher_background.xml").write_text(
        '<?xml version="1.0" encoding="utf-8"?>\n'
        "<resources>\n"
        f'    <color name="ic_launcher_background">{BG_HEX}</color>\n'
        "</resources>\n",
        encoding="utf-8",
    )

    drawable_dir = ANDROID_RES / "drawable"
    drawable_dir.mkdir(parents=True, exist_ok=True)

    # 2. drawable/ic_launcher_background.xml (108dp VectorDrawable matching midnight navy #07101E)
    (drawable_dir / "ic_launcher_background.xml").write_text(
        '<?xml version="1.0" encoding="utf-8"?>\n'
        '<vector xmlns:android="http://schemas.android.com/apk/res/android"\n'
        '    android:width="108dp"\n'
        '    android:height="108dp"\n'
        '    android:viewportWidth="108"\n'
        '    android:viewportHeight="108">\n'
        '    <path\n'
        f'        android:fillColor="{BG_HEX}"\n'
        '        android:pathData="M0,0 L108,0 L108,108 L0,108 Z" />\n'
        '    <path\n'
        '        android:fillColor="#0C1930"\n'
        '        android:pathData="M0,0 L108,0 L108,74 L0,74 Z" />\n'
        '    <path\n'
        '        android:fillColor="#050C17"\n'
        '        android:pathData="M0,74 L108,74 L108,108 L0,108 Z" />\n'
        "</vector>\n",
        encoding="utf-8",
    )

    # 3. drawable/ic_launcher_foreground.xml (108dp vector icon resource strictly inside [21, 87] safe zone;
    #    adaptive icons reference drawable-nodpi/ic_launcher_foreground_art.webp directly for uniform rendering!)
    (drawable_dir / "ic_launcher_foreground.xml").write_text(
        '<?xml version="1.0" encoding="utf-8"?>\n'
        '<vector xmlns:android="http://schemas.android.com/apk/res/android"\n'
        '    android:width="108dp"\n'
        '    android:height="108dp"\n'
        '    android:viewportWidth="108"\n'
        '    android:viewportHeight="108">\n'
        '    <!-- Diagonal Milky Way nebular sweep inside [21, 87] safe zone -->\n'
        '    <path\n'
        '        android:fillColor="#263B5E"\n'
        '        android:pathData="M26,24 C39,31 55,44 76,61 L82,55 C63,39 47,27 32,22 Z" />\n'
        '    <path\n'
        '        android:fillColor="#D9B46A"\n'
        '        android:fillAlpha="0.65"\n'
        '        android:pathData="M31,26 C44,35 58,47 73,60 L77,57 C62,44 48,32 34,24 Z" />\n'
        '    <!-- Four-point starlight glints -->\n'
        '    <path\n'
        '        android:fillColor="#F6D78B"\n'
        '        android:pathData="M65,30 L66.5,33.5 L70,35 L66.5,36.5 L65,40 L63.5,36.5 L60,35 L63.5,33.5 Z" />\n'
        '    <path\n'
        '        android:fillColor="#E9EEF8"\n'
        '        android:pathData="M34,42 L35,44 L37,45 L35,46 L34,48 L33,46 L31,45 L33,44 Z" />\n'
        '    <!-- Calm night ocean horizon shimmer -->\n'
        '    <path\n'
        '        android:fillColor="#182C4A"\n'
        '        android:pathData="M24,66 L84,66 L84,68 L24,68 Z" />\n'
        '    <!-- Coastal dark rocky cliff headland -->\n'
        '    <path\n'
        '        android:fillColor="#0B1322"\n'
        '        android:pathData="M30,84 L38,76 L46,74 L58,74 L67,77 L78,84 Z" />\n'
        '    <!-- Solitary traveler silhouette -->\n'
        '    <path\n'
        '        android:fillColor="#111C2E"\n'
        '        android:pathData="M51,63 L55,63 L55,66 L56,67 L56,74 L54.5,74 L54.5,70 L53.5,70 L53.5,74 L52,74 L52,67 L51,66 Z" />\n'
        '    <!-- Warm glowing lantern -->\n'
        '    <path\n'
        '        android:fillColor="#F6D78B"\n'
        '        android:pathData="M58,69 L60,67 L62,69 L60,71 Z" />\n'
        '    <path\n'
        '        android:fillColor="#FFF4CC"\n'
        '        android:pathData="M59,69 L60,68 L61,69 L60,70 Z" />\n'
        "</vector>\n",
        encoding="utf-8",
    )

    # 4. drawable/ic_launcher_monochrome.xml (Android 13+ Material You themed icon silhouette,
    #    strictly #FFFFFF and strictly within [21, 87] safe zone)
    (drawable_dir / "ic_launcher_monochrome.xml").write_text(
        '<?xml version="1.0" encoding="utf-8"?>\n'
        '<vector xmlns:android="http://schemas.android.com/apk/res/android"\n'
        '    android:width="108dp"\n'
        '    android:height="108dp"\n'
        '    android:viewportWidth="108"\n'
        '    android:viewportHeight="108">\n'
        '    <!-- Diagonal Milky Way star arc -->\n'
        '    <path\n'
        '        android:fillColor="#FFFFFF"\n'
        '        android:pathData="M27,25 C40,32 56,45 75,60 L79,56 C61,41 46,29 31,23 Z" />\n'
        '    <!-- Starlight diamonds flanking the Milky Way -->\n'
        '    <path\n'
        '        android:fillColor="#FFFFFF"\n'
        '        android:pathData="M67,29 L68.6,33.4 L73,35 L68.6,36.6 L67,41 L65.4,36.6 L61,35 L65.4,33.4 Z" />\n'
        '    <path\n'
        '        android:fillColor="#FFFFFF"\n'
        '        android:pathData="M34,42 L35.2,44.8 L38,46 L35.2,47.2 L34,50 L32.8,47.2 L30,46 L32.8,44.8 Z" />\n'
        '    <path\n'
        '        android:fillColor="#FFFFFF"\n'
        '        android:pathData="M48,25 L49,27 L51,28 L49,29 L48,31 L47,29 L45,28 L47,27 Z" />\n'
        '    <!-- Horizon line broken by traveler & lantern -->\n'
        '    <path\n'
        '        android:fillColor="#FFFFFF"\n'
        '        android:pathData="M25,66 L46,66 L46,68 L25,68 Z" />\n'
        '    <path\n'
        '        android:fillColor="#FFFFFF"\n'
        '        android:pathData="M64,66 L83,66 L83,68 L64,68 Z" />\n'
        '    <!-- Solitary traveler & glowing lantern on coastal cliff -->\n'
        '    <path\n'
        '        android:fillColor="#FFFFFF"\n'
        '        android:pathData="M53,61 L55,61 L55,63 L56.5,64.5 L56.5,73 L55,73 L55,69.5 L53,69.5 L53,73 L51.5,73 L51.5,64.5 L53,63 Z" />\n'
        '    <path\n'
        '        android:fillColor="#FFFFFF"\n'
        '        android:pathData="M59.5,65.5 L61,68.5 L64,70 L61,71.5 L59.5,74.5 L58,71.5 L55,70 L58,68.5 Z" />\n'
        '    <path\n'
        '        android:fillColor="#FFFFFF"\n'
        '        android:pathData="M32,83 L40,76 L48,74.5 L60,74.5 L68,77 L76,83 Z" />\n'
        "</vector>\n",
        encoding="utf-8",
    )

    # 5. mipmap-anydpi-v26/ic_launcher.xml & ic_launcher_round.xml
    #    Reference distinct drawable-nodpi/ic_launcher_foreground_art.webp so every Android density
    #    (mdpi through xxxhdpi) renders identical crisp artwork with zero IconXmlAndPng resource collision.
    anydpi_dir = ANDROID_RES / "mipmap-anydpi-v26"
    anydpi_dir.mkdir(parents=True, exist_ok=True)
    adaptive_xml = (
        '<?xml version="1.0" encoding="utf-8"?>\n'
        '<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">\n'
        '    <background android:drawable="@drawable/ic_launcher_background" />\n'
        '    <foreground android:drawable="@drawable/ic_launcher_foreground_art" />\n'
        '    <monochrome android:drawable="@drawable/ic_launcher_monochrome" />\n'
        "</adaptive-icon>\n"
    )
    (anydpi_dir / "ic_launcher.xml").write_text(adaptive_xml, encoding="utf-8")
    (anydpi_dir / "ic_launcher_round.xml").write_text(adaptive_xml, encoding="utf-8")


def build_android_icons(master: Image.Image) -> None:
    targets = [ANDROID_RES]
    if ANDROID_LIVE_RES.exists():
        targets.append(ANDROID_LIVE_RES)

    ANDROID_RES.mkdir(parents=True, exist_ok=True)
    for folder, size in MIPMAPS:
        sq_bytes = encode_lossless_rgba_webp(render_framed_icon(master, size, circular=False))
        rd_bytes = encode_lossless_rgba_webp(render_framed_icon(master, size, circular=True))
        for root in targets:
            d = root / folder
            d.mkdir(parents=True, exist_ok=True)
            for stale_png in ("ic_launcher.png", "ic_launcher_round.png"):
                p = d / stale_png
                if p.exists():
                    p.unlink()
            (d / "ic_launcher.webp").write_bytes(sq_bytes)
            (d / "ic_launcher_round.webp").write_bytes(rd_bytes)

    fg_path = ANDROID_RES / "drawable-nodpi" / "ic_launcher_foreground_art.webp"
    build_android_foreground_webp(master, fg_path)
    fg_bytes = fg_path.read_bytes()
    for root in targets:
        nodpi = root / "drawable-nodpi"
        nodpi.mkdir(parents=True, exist_ok=True)
        for stale_fg in ("ic_launcher_foreground.png", "ic_launcher_foreground.webp"):
            p = nodpi / stale_fg
            if p.exists():
                p.unlink()
        (nodpi / "ic_launcher_foreground_art.webp").write_bytes(fg_bytes)

    write_android_xml_resources()
    if ANDROID_LIVE_RES.exists():
        for rel in (
            "values/ic_launcher_background.xml",
            "drawable/ic_launcher_background.xml",
            "drawable/ic_launcher_foreground.xml",
            "drawable/ic_launcher_monochrome.xml",
            "mipmap-anydpi-v26/ic_launcher.xml",
            "mipmap-anydpi-v26/ic_launcher_round.xml",
        ):
            src = ANDROID_RES / rel
            dst = ANDROID_LIVE_RES / rel
            dst.parent.mkdir(parents=True, exist_ok=True)
            dst.write_bytes(src.read_bytes())

    print(f"[build-icons] Android lossless WebP & XML icon assets synced to {len(targets)} target(s)")


def main() -> None:
    parser = argparse.ArgumentParser(description="AtlasSeal multi-platform icon generator.")
    parser.add_argument("--desktop-only", action="store_true", help="Only regenerate desktop icon.png and icon.ico.")
    parser.add_argument("--android-only", action="store_true", help="Only regenerate Android icon assets.")
    args = parser.parse_args()

    if not MASTER_SRC.exists():
        raise FileNotFoundError(f"Master icon artwork not found: {MASTER_SRC}")
    master = load_master_square(MASTER_SRC)
    print(f"[build-icons] Loaded master artwork {MASTER_SRC.name} ({master.size[0]}x{master.size[1]})")
    if not args.android_only:
        build_desktop_icons(master)
    if not args.desktop_only:
        build_android_icons(master)
    print("[build-icons] DONE.")


if __name__ == "__main__":
    main()
