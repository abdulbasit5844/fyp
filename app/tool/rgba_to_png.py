"""Converts the raw RGBA icons from render_icon_test.dart into RGB PNGs (no alpha channel)."""
import struct
import zlib


def write_png(path, size, rgba):
    rows = b"".join(
        b"\x00" + bytes(b for i in range(y * size * 4, (y + 1) * size * 4, 4) for b in rgba[i:i + 3])
        for y in range(size)
    )

    def chunk(kind, data):
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data) & 0xFFFFFFFF)

    with open(path, "wb") as f:
        f.write(b"\x89PNG\r\n\x1a\n")
        f.write(chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 2, 0, 0, 0)))  # 8-bit RGB
        f.write(chunk(b"IDAT", zlib.compress(rows, 9)))
        f.write(chunk(b"IEND", b""))


for line in open("build/icon/jobs.txt").read().split("\n"):
    raw, size, dest = line.split(" ", 2)
    write_png(dest, int(size), open(raw, "rb").read())
    print("wrote", dest, size)
