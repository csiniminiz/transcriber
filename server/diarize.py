#!/usr/bin/env python3
"""Speaker diarization service for the Transcriber.

POST /diarize  (multipart: file = audio)  ->  {"segments": [{"start": s, "end": s, "speaker": "SPEAKER_00"}, ...]}
GET  /health   ->  {"status": "ok"}

Prerequisites (see README):
  pip install -r requirements.txt
  export HF_TOKEN=...        # HuggingFace token with access to pyannote models
  python server/diarize.py   # listens on http://127.0.0.1:8765
"""
import os
import tempfile

from flask import Flask, jsonify, request

app = Flask(__name__)

PORT = int(os.environ.get("DIARIZE_PORT", "8765"))
MODEL = os.environ.get("DIARIZE_MODEL", "pyannote/speaker-diarization-3.1")
_pipeline = None
_embedding_model = None


def get_pipeline():
    global _pipeline
    if _pipeline is None:
        import inspect

        from pyannote.audio import Pipeline

        kwargs = {}
        token = os.environ.get("HF_TOKEN") or os.environ.get("HUGGINGFACE_TOKEN")
        if token:
            # pyannote.audio 3.x calls it use_auth_token; 4.x renamed it to token.
            params = inspect.signature(Pipeline.from_pretrained).parameters
            kwargs["token" if "token" in params else "use_auth_token"] = token
        _pipeline = Pipeline.from_pretrained(MODEL, **kwargs)

        # Faster inference: larger batches and a coarser segmentation step
        # (3s instead of 0.5s). Speaker turns stay accurate to a few seconds.
        try:
            _pipeline.embedding_batch_size = 128
            _pipeline._segmentation.batch_size = 64
            _pipeline._segmentation.step = 3.0
        except Exception:
            pass

        # Use CUDA when available. On Apple Silicon, pyannote is an order of
        # magnitude faster on the CPU than on MPS, so keep it on CPU there.
        try:
            import torch

            torch.set_num_threads(max(1, os.cpu_count() or 4))
            if torch.cuda.is_available():
                _pipeline = _pipeline.to(torch.device("cuda"))
        except Exception:
            pass
    return _pipeline


def get_embedding_model():
    """Small speaker-embedding model used by the fast two-speaker mode."""
    global _embedding_model
    if _embedding_model is None:
        from pyannote.audio import Model

        _embedding_model = Model.from_pretrained("pyannote/wespeaker-voxceleb-resnet34-LM")
        _embedding_model.eval()
    return _embedding_model


def diarize_fast(path):
    """Fast 2-speaker diarization from fixed 2s windows + embedding clustering.

    Much faster than the full pyannote pipeline, but assumes roughly two
    speakers and does not model overlapping speech. Good for interviews.
    """
    import numpy as np
    import torch
    import torchaudio
    from sklearn.cluster import KMeans
    from sklearn.metrics import silhouette_score

    torch.set_num_threads(max(1, os.cpu_count() or 4))

    waveform, sample_rate = torchaudio.load(path)
    if waveform.shape[0] > 1:
        waveform = waveform.mean(dim=0, keepdim=True)
    if sample_rate != 16000:
        waveform = torchaudio.functional.resample(waveform, sample_rate, 16000)
        sample_rate = 16000

    win = int(2.0 * sample_rate)
    hop = int(1.0 * sample_rate)
    total = waveform.shape[1]
    if total < win:
        waveform = torch.nn.functional.pad(waveform, (0, win - total))
        total = waveform.shape[1]

    starts = list(range(0, total - win + 1, hop))
    if not starts:
        return []
    spans = []
    for start in starts:
        clip = waveform[:, start:start + win]
        rms = float(torch.sqrt(torch.mean(clip ** 2)))
        spans.append((start / sample_rate, (start + win) / sample_rate, rms))

    rms_values = np.array([span[2] for span in spans])
    # Ignore near-silent windows; the threshold follows the recording level.
    threshold = max(0.004, float(np.percentile(rms_values, 90)) * 0.15)
    keep = [i for i, span in enumerate(spans) if span[2] >= threshold]
    if not keep:
        return []

    model = get_embedding_model()
    vectors = []
    with torch.no_grad():
        for i in range(0, len(keep), 64):
            batch = torch.stack([
                waveform[:, starts[j]:starts[j] + win] for j in keep[i:i + 64]
            ])
            emb = model(batch)
            vectors.append(torch.nn.functional.normalize(emb, dim=1).cpu().numpy())
    x = np.vstack(vectors)

    labels = np.zeros(len(x), dtype=int)
    if len(x) >= 6:
        labels = KMeans(n_clusters=2, n_init=10, random_state=0).fit(x).labels_.astype(int)
        counts = np.bincount(labels)
        if counts.min() < max(2, int(0.05 * len(labels))):
            labels = np.zeros(len(x), dtype=int)
        else:
            # When both clusters overlap heavily, treat it as a single speaker.
            sample = np.linspace(0, len(x) - 1, min(len(x), 600)).astype(int)
            try:
                score = silhouette_score(x[sample], labels[sample], metric="cosine")
            except Exception:
                score = 1.0
            if score < 0.06:
                labels = np.zeros(len(x), dtype=int)

    # Renumber clusters by first appearance.
    order = {}
    ids = []
    for label in labels:
        label = int(label)
        if label not in order:
            order[label] = len(order)
        ids.append(order[label])

    # One-second timeline with majority vote over overlapping windows.
    n_seconds = int(np.ceil(total / sample_rate))
    votes = [[] for _ in range(n_seconds)]
    for pos, idx in enumerate(keep):
        start = int(spans[idx][0])
        end = min(n_seconds, int(np.ceil(spans[idx][1])))
        for second in range(start, max(start + 1, end)):
            votes[second].append(ids[pos])

    timeline = [
        (max(set(bucket), key=bucket.count) if bucket else None)
        for bucket in votes
    ]

    # Median smoothing over five seconds.
    smooth = timeline[:]
    for i in range(n_seconds):
        window = [v for v in timeline[max(0, i - 2):i + 3] if v is not None]
        if window:
            smooth[i] = max(set(window), key=window.count)

    # Fill short silent gaps between the same speaker.
    for i in range(n_seconds):
        if smooth[i] is not None:
            continue
        prev = next((smooth[j] for j in range(i - 1, -1, -1) if smooth[j] is not None), None)
        nxt = next((smooth[j] for j in range(i + 1, n_seconds) if smooth[j] is not None), None)
        if prev is not None and prev == nxt:
            smooth[i] = prev

    segments = []
    i = 0
    while i < n_seconds:
        label = smooth[i]
        if label is None:
            i += 1
            continue
        j = i + 1
        while j < n_seconds and smooth[j] == label:
            j += 1
        segments.append({
            "start": round(i * 1.0, 3),
            "end": round(min(total / sample_rate, j * 1.0), 3),
            "speaker": "SPEAKER_%02d" % label,
        })
        i = j
    return segments


@app.after_request
def cors(resp):
    resp.headers["Access-Control-Allow-Origin"] = "*"
    resp.headers["Access-Control-Allow-Headers"] = "content-type"
    return resp


@app.get("/health")
def health():
    return jsonify({"status": "ok"})


@app.post("/diarize")
def diarize():
    if "file" not in request.files:
        return jsonify({"error": "missing 'file' field"}), 400
    f = request.files["file"]
    suffix = os.path.splitext(f.filename or "audio.wav")[1] or ".wav"
    with tempfile.NamedTemporaryFile(suffix=suffix, delete=False) as tmp:
        f.save(tmp.name)
        path = tmp.name

    try:
        mode = (request.form.get("mode") or "accurate").lower()
        if mode == "fast":
            segments = diarize_fast(path)
        else:
            diarization = get_pipeline()(path)
            segments = [
                {"start": round(turn.start, 3), "end": round(turn.end, 3), "speaker": label}
                for turn, _, label in diarization.itertracks(yield_label=True)
            ]
        return jsonify({"segments": segments})
    except Exception as e:  # surface a readable error to the caller
        return jsonify({"error": str(e)}), 500
    finally:
        try:
            os.unlink(path)
        except OSError:
            pass


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=PORT)
