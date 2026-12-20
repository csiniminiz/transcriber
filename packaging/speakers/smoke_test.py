"""CI check: run the built speaker helper on a synthetic two-voice recording.

Usage: python smoke_test.py <helper> <segmentation.onnx> <embedding.onnx>
Fails if the helper crashes or does not return the expected JSON shape.
(The synthetic voices are only tones, so the number of speakers found is
printed but not enforced.)
"""
import json
import math
import struct
import subprocess
import sys
import tempfile
import wave


def make_wav(path, seconds=24, rate=16000):
    frames = bytearray()
    for i in range(seconds * rate):
        t = i / float(rate)
        voice = 0 if int(t // 4) % 2 == 0 else 1          # alternate every 4 s
        base = 140.0 if voice == 0 else 230.0              # two "voices"
        syllable = 0.5 + 0.5 * math.sin(2 * math.pi * 3.0 * t)
        sample = syllable * sum(math.sin(2 * math.pi * base * k * t) / k for k in range(1, 6))
        frames += struct.pack("<h", int(max(-1.0, min(1.0, 0.25 * sample)) * 32767))
    with wave.open(path, "wb") as handle:
        handle.setnchannels(1)
        handle.setsampwidth(2)
        handle.setframerate(rate)
        handle.writeframes(bytes(frames))


def main():
    helper, segmentation, embedding = sys.argv[1:4]
    wav = tempfile.mktemp(suffix=".wav")
    make_wav(wav)
    for extra in ([], ["--num-speakers", "2"]):
        result = subprocess.run(
            [helper, "--segmentation", segmentation, "--embedding", embedding, "--wav", wav] + extra,
            capture_output=True, text=True, timeout=600)
        print("stderr tail:", (result.stderr or "")[-400:])
        print("stdout:", result.stdout[-2000:])
        payload = json.loads(result.stdout.strip().splitlines()[-1])
        if result.returncode != 0 or "segments" not in payload:
            raise SystemExit("speaker helper failed: %r" % payload)
        speakers = sorted({turn["speaker"] for turn in payload["segments"]})
        print("args %s -> %d turns, speakers %s" % (extra, len(payload["segments"]), speakers))
        for turn in payload["segments"]:
            assert turn["end"] >= turn["start"] >= 0, turn
    print("speaker helper OK")


if __name__ == "__main__":
    main()
