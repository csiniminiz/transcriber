#!/usr/bin/env python3
"""Regenerate packaging/assets/transcriber.icns and transcriber.ico.

Run on macOS (uses sips/iconutil). The generated files are committed so CI
does not need this script.
"""
import os
import struct
import subprocess
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SOURCE = os.path.join(ROOT, "assets", "AppIcon-1024.png")
OUT = os.path.join(ROOT, "packaging", "assets")


def resize(size, destination):
    subprocess.check_call([
        "sips", "-z", str(size), str(size), SOURCE, "--out", destination,
    ], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def make_icns():
    with tempfile.TemporaryDirectory() as work:
        iconset = os.path.join(work, "Transcriber.iconset")
        os.makedirs(iconset)
        for size in (16, 32, 128, 256, 512):
            resize(size, os.path.join(iconset, "icon_%dx%d.png" % (size, size)))
            resize(size * 2, os.path.join(iconset, "icon_%dx%d@2x.png" % (size, size)))
        target = os.path.join(OUT, "transcriber.icns")
        subprocess.check_call(["iconutil", "-c", "icns", iconset, "-o", target])
        print(target)


def make_ico():
    sizes = (16, 24, 32, 48, 64, 128, 256)
    with tempfile.TemporaryDirectory() as work:
        payloads = []
        for size in sizes:
            path = os.path.join(work, "%d.png" % size)
            resize(size, path)
            payloads.append((size, open(path, "rb").read()))

        header = struct.pack("<HHH", 0, 1, len(payloads))
        offset = 6 + 16 * len(payloads)
        entries = b""
        for size, data in payloads:
            entries += struct.pack(
                "<BBBBHHII",
                0 if size >= 256 else size,
                0 if size >= 256 else size,
                0, 0, 1, 32, len(data), offset,
            )
            offset += len(data)
        target = os.path.join(OUT, "transcriber.ico")
        with open(target, "wb") as handle:
            handle.write(header + entries + b"".join(data for _size, data in payloads))
        print(target)


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    make_icns()
    make_ico()
