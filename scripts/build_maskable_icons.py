"""Derive the maskable PWA icons from the transparent ribbon mark (standard library only).

A maskable icon may be cropped to a circle, so the whole mark stays inside the central circle of
radius 40% of the canvas and the background is fully opaque.

Usage: python scripts/build_maskable_icons.py
"""

import math
import struct
import zlib
from pathlib import Path

ASSETS = Path(__file__).resolve().parents[1] / "apps/web/public/branding/classsync-logo-assets"
SOURCE = ASSETS / "classsync-ribbon-mark.png"
SIZES = (192, 512)
SIGNATURE = b"\x89PNG\r\n\x1a\n"
SAFE_RADIUS = 0.4


def read_rgba(path):
    data = path.read_bytes()
    if data[:8] != SIGNATURE:
        raise ValueError(f"{path.name} is not a PNG")
    offset, compressed, header = 8, b"", None
    while offset < len(data):
        length = struct.unpack(">I", data[offset : offset + 4])[0]
        kind, body = data[offset + 4 : offset + 8], data[offset + 8 : offset + 8 + length]
        if kind == b"IHDR":
            header = struct.unpack(">IIBBBBB", body)
        elif kind == b"IDAT":
            compressed += body
        offset += 12 + length
    width, height, depth, colour, _, _, interlace = header
    if (depth, colour, interlace) != (8, 6, 0):
        raise ValueError("Only 8-bit non-interlaced RGBA input is supported")
    raw, stride = zlib.decompress(compressed), width * 4
    rows, previous = [], bytearray(stride)
    for y in range(height):
        start = y * (stride + 1)
        method, line = raw[start], bytearray(raw[start + 1 : start + 1 + stride])
        for x in range(stride):
            left = line[x - 4] if x >= 4 else 0
            up = previous[x]
            corner = previous[x - 4] if x >= 4 else 0
            if method == 1:
                line[x] = (line[x] + left) & 255
            elif method == 2:
                line[x] = (line[x] + up) & 255
            elif method == 3:
                line[x] = (line[x] + (left + up) // 2) & 255
            elif method == 4:
                guess = left + up - corner
                nearest = min((left, up, corner), key=lambda value: abs(guess - value))
                line[x] = (line[x] + nearest) & 255
        rows.append(line)
        previous = line
    return width, height, rows


def content_box(width, height, rows):
    xs = [x for row in rows for x in range(width) if row[x * 4 + 3] > 8]
    ys = [y for y in range(height) if any(rows[y][x * 4 + 3] > 8 for x in range(width))]
    return min(xs), min(ys), max(xs) + 1, max(ys) + 1


def render(size, rows, box, background):
    """Area-average the mark into the safe zone and composite it over an opaque background."""
    left, top, right, bottom = box
    source_width, source_height = right - left, bottom - top
    scale = (2 * SAFE_RADIUS * size * 0.97) / math.hypot(source_width, source_height)
    width, height = round(source_width * scale), round(source_height * scale)
    origin_x, origin_y = (size - width) // 2, (size - height) // 2
    canvas = [bytearray(background * size) for _ in range(size)]
    for y in range(height):
        y0 = top + y * source_height // height
        y1 = max(y0 + 1, top + (y + 1) * source_height // height)
        for x in range(width):
            x0 = left + x * source_width // width
            x1 = max(x0 + 1, left + (x + 1) * source_width // width)
            red = green = blue = alpha = 0
            for source_y in range(y0, y1):
                row = rows[source_y]
                for source_x in range(x0, x1):
                    index = source_x * 4
                    weight = row[index + 3]
                    red += row[index] * weight
                    green += row[index + 1] * weight
                    blue += row[index + 2] * weight
                    alpha += weight
            if not alpha:
                continue
            coverage = alpha / (255 * (x1 - x0) * (y1 - y0))
            position = (origin_x + x) * 3
            for channel, total in enumerate((red, green, blue)):
                canvas[origin_y + y][position + channel] = round(
                    total / alpha * coverage + background[channel] * (1 - coverage)
                )
    return canvas


def write_rgb(path, size, canvas):
    def chunk(kind, body):
        checksum = struct.pack(">I", zlib.crc32(kind + body))
        return struct.pack(">I", len(body)) + kind + body + checksum

    header = struct.pack(">IIBBBBB", size, size, 8, 2, 0, 0, 0)
    pixels = b"".join(b"\x00" + bytes(row) for row in canvas)
    path.write_bytes(
        SIGNATURE
        + chunk(b"IHDR", header)
        + chunk(b"IDAT", zlib.compress(pixels, 9))
        + chunk(b"IEND", b"")
    )


def main():
    width, height, rows = read_rgba(SOURCE)
    box = content_box(width, height, rows)
    # The same off-white as the existing square icons.
    background = bytes((248, 246, 244))
    for size in SIZES:
        target = ASSETS / f"classsync-maskable-{size}.png"
        write_rgb(target, size, render(size, rows, box, background))
        print(f"Wrote {target.name} ({target.stat().st_size} bytes)")


if __name__ == "__main__":
    main()
