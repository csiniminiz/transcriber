#!/usr/bin/env python3
"""Who spoke when: a small command-line helper for Transcriber.

Runs speaker diarization with sherpa-onnx (pyannote segmentation 3.0 plus a
WeSpeaker voice-embedding model). It is built into its own small program for
each operating system in CI and downloaded by the app's "speaker detection"
add-on, so the main app never has to carry these libraries.

    speaker-helper --segmentation model.onnx --embedding voice.onnx \
                   --wav audio.wav [--num-speakers N] [--threshold 0.5]

Prints {"segments": [{"start": s, "end": s, "speaker": "SPEAKER_00"}, ...]}
on stdout, the same shape as server/diarize.py, and progress as
"progress <done> <total>" lines on stderr.

    speaker-helper --selftest      checks that the libraries load
"""
import argparse
import json
import sys
import wave


def read_wav(path):
    """Read a 16-bit PCM WAV file as mono float32 samples in [-1, 1]."""
    import numpy as np

    with wave.open(path, "rb") as handle:
        channels = handle.getnchannels()
        width = handle.getsampwidth()
        rate = handle.getframerate()
        frames = handle.readframes(handle.getnframes())
    if width != 2:
        raise ValueError("expected 16-bit audio, got %d-bit" % (width * 8))
    samples = np.frombuffer(frames, dtype=np.int16).astype(np.float32) / 32768.0
    if channels > 1:
        samples = samples.reshape(-1, channels).mean(axis=1)
    return np.ascontiguousarray(samples, dtype=np.float32), rate


def resample(samples, rate, target):
    """Linear resampling; the app already sends 16 kHz, so this is a fallback."""
    import numpy as np

    if rate == target or not len(samples):
        return samples
    count = int(round(len(samples) * target / float(rate)))
    old = np.linspace(0.0, 1.0, num=len(samples), endpoint=False)
    new = np.linspace(0.0, 1.0, num=count, endpoint=False)
    return np.interp(new, old, samples).astype(np.float32)


def diarize(args):
    import sherpa_onnx

    def build(cls, **kwargs):
        # Older/newer sherpa-onnx versions differ in optional fields such as
        # num_threads; drop them rather than fail.
        try:
            return cls(**kwargs)
        except TypeError:
            kwargs.pop("num_threads", None)
            return cls(**kwargs)

    config = sherpa_onnx.OfflineSpeakerDiarizationConfig(
        segmentation=build(
            sherpa_onnx.OfflineSpeakerSegmentationModelConfig,
            pyannote=sherpa_onnx.OfflineSpeakerSegmentationPyannoteModelConfig(model=args.segmentation),
            num_threads=args.threads,
        ),
        embedding=build(
            sherpa_onnx.SpeakerEmbeddingExtractorConfig,
            model=args.embedding,
            num_threads=args.threads,
        ),
        clustering=sherpa_onnx.FastClusteringConfig(
            num_clusters=args.num_speakers if args.num_speakers > 0 else -1,
            threshold=args.threshold,
        ),
        min_duration_on=0.3,
        min_duration_off=0.5,
    )
    if not config.validate():
        raise RuntimeError("the speaker models are missing or damaged; reinstall the add-on")

    engine = sherpa_onnx.OfflineSpeakerDiarization(config)
    samples, rate = read_wav(args.wav)
    samples = resample(samples, rate, engine.sample_rate)
    if len(samples) < engine.sample_rate:
        return []

    def progress(done, total):
        sys.stderr.write("progress %d %d\n" % (done, total))
        sys.stderr.flush()
        return 0

    try:
        result = engine.process(samples, callback=progress)
    except TypeError:
        result = engine.process(samples)
    turns = []
    for segment in result.sort_by_start_time():
        turns.append({
            "start": round(float(segment.start), 3),
            "end": round(float(segment.end), 3),
            "speaker": "SPEAKER_%02d" % int(segment.speaker),
        })
    return turns


def main(argv=None):
    parser = argparse.ArgumentParser(description="Speaker diarization for Transcriber")
    parser.add_argument("--selftest", action="store_true")
    parser.add_argument("--segmentation")
    parser.add_argument("--embedding")
    parser.add_argument("--wav")
    parser.add_argument("--num-speakers", type=int, default=0)
    parser.add_argument("--threshold", type=float, default=0.5)
    parser.add_argument("--threads", type=int, default=2)
    args = parser.parse_args(argv)

    if args.selftest:
        import numpy  # noqa: F401
        import sherpa_onnx
        print(json.dumps({"ok": True, "sherpa_onnx": getattr(sherpa_onnx, "__version__", "?")}))
        return 0

    if not (args.segmentation and args.embedding and args.wav):
        parser.error("--segmentation, --embedding and --wav are required")
    try:
        turns = diarize(args)
    except Exception as error:  # reported to the app as JSON
        print(json.dumps({"error": str(error) or error.__class__.__name__}))
        return 1
    print(json.dumps({"segments": turns}))
    return 0


if __name__ == "__main__":
    sys.exit(main())
