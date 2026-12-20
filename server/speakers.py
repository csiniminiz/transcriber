"""Optional "automatic speaker detection" add-on for the desktop app.

Nothing here is needed for transcription. When the user presses the add-on's
button, Transcriber downloads, once:

* a small speaker helper program for this computer, built in CI from
  server/speaker_helper.py with sherpa-onnx (from this project's GitHub
  release SPEAKER_RELEASE_TAG), and
* two open speaker models published by the sherpa-onnx project:
  pyannote segmentation 3.0 (MIT) and WeSpeaker CAM++ (Apache-2.0).

No account or token is needed. Everything then runs on this computer.

HTTP API (wired up in serve.py):
  GET  /speakers/status   -> state for the UI
  GET  /speakers/health   -> 200 when detection can run, 503 otherwise
  POST /speakers/install  -> start the download ({"accept": true})
  POST /speakers/remove   -> delete the add-on
  POST /speakers/diarize?num_speakers=N&mode=fast|accurate
       body: 16 kHz mono 16-bit WAV
       -> {"segments": [{"start", "end", "speaker"}]}
"""
import json
import os
import platform
import shutil
import subprocess
import sys
import tarfile
import tempfile
import threading
import time
import zipfile

SPEAKER_RELEASE_TAG = "speaker-engine-1"
# Clustering threshold when the number of speakers is not given. Tested on
# sherpa-onnx's four-speaker sample: 0.5 found 7 speakers, 0.7 found 4,
# 0.9 found 3. Higher means fewer speakers.
AUTO_THRESHOLD = 0.7
HELPER_NAME = "speaker-helper.exe" if os.name == "nt" else "speaker-helper"

SEGMENTATION_URL = ("https://github.com/k2-fsa/sherpa-onnx/releases/download/"
                    "speaker-segmentation-models/sherpa-onnx-pyannote-segmentation-3-0.tar.bz2")
EMBEDDING_URL = ("https://github.com/k2-fsa/sherpa-onnx/releases/download/"
                 "speaker-recongition-models/wespeaker_en_voxceleb_CAM%2B%2B.onnx")
EMBEDDING_FILE = "voice-embedding.onnx"

_cfg = {
    "dir": None,          # add-on folder
    "packaged": False,
    "repo": "",
    "download": None,     # function(url, destination, progress)
    "root": None,         # source checkout, for terminal installs
}
_lock = threading.Lock()
_state = {"running": False, "stage": "", "detail": "", "percent": 0, "error": ""}


def configure(data_dir, packaged, repo, download, root):
    _cfg.update({
        "dir": os.path.join(data_dir, "speakers"),
        "packaged": packaged,
        "repo": repo,
        "download": download,
        "root": root,
    })


def _paths():
    base = _cfg["dir"]
    return {
        "base": base,
        "helper_dir": os.path.join(base, "helper"),
        "models": os.path.join(base, "models"),
        "segmentation": os.path.join(base, "models", "segmentation.onnx"),
        "segmentation_fast": os.path.join(base, "models", "segmentation.int8.onnx"),
        "embedding": os.path.join(base, "models", EMBEDDING_FILE),
        "marker": os.path.join(base, "installed.json"),
    }


def platform_asset():
    """Name of the helper archive for this computer, or None if unsupported."""
    machine = platform.machine().lower()
    arm = machine in ("arm64", "aarch64")
    if sys.platform == "darwin":
        return "speaker-helper-macos-arm64.tar.gz" if arm else "speaker-helper-macos-x64.tar.gz"
    if os.name == "nt":
        return None if arm else "speaker-helper-windows-x64.zip"
    if sys.platform.startswith("linux"):
        return None if arm else "speaker-helper-linux-x64.tar.gz"
    return None


def _find_helper():
    paths = _paths()
    for root, _dirs, files in os.walk(paths["helper_dir"]):
        if HELPER_NAME in files:
            return os.path.join(root, HELPER_NAME)
    return None


def _dev_command():
    """In a terminal install, run the helper script with this Python if it has sherpa-onnx."""
    if _cfg["packaged"]:
        return None
    try:
        import importlib.util
        if importlib.util.find_spec("sherpa_onnx") is None or importlib.util.find_spec("numpy") is None:
            return None
    except Exception:
        return None
    return [sys.executable, os.path.join(_cfg["root"], "server", "speaker_helper.py")]


def _helper_command():
    helper = _find_helper()
    if helper:
        return [helper]
    return _dev_command()


def models_present():
    paths = _paths()
    return all(os.path.isfile(paths[key]) for key in ("segmentation", "embedding"))


def ready():
    return bool(_cfg["dir"]) and models_present() and _helper_command() is not None


def status():
    with _lock:
        state = dict(_state)
    supported = platform_asset() is not None or _dev_command() is not None
    return {
        "supported": supported,
        "installed": ready(),
        "running": state["running"],
        "stage": state["stage"],
        "detail": state["detail"],
        "percent": state["percent"],
        "error": state["error"],
        "size_mb": 110,
    }


def _set(**values):
    with _lock:
        _state.update(values)


def _download_to_temp(url, label, start, span):
    fd, path = tempfile.mkstemp(prefix="transcriber-speakers-", suffix=".download")
    os.close(fd)

    def progress(done, total):
        share = (done / float(total)) if total else 0.5
        _set(detail=label, percent=int(start + span * min(1.0, share)))

    _cfg["download"](url, path, progress)
    return path


def _extract(archive, target):
    os.makedirs(target, exist_ok=True)
    if zipfile.is_zipfile(archive):
        with zipfile.ZipFile(archive) as zf:
            zf.extractall(target)
        return
    with tarfile.open(archive, "r:*") as tf:
        tf.extractall(target)


def _install():
    paths = _paths()
    temp_files = []
    try:
        os.makedirs(paths["models"], exist_ok=True)

        if _helper_command() is None:
            asset = platform_asset()
            if not asset:
                raise RuntimeError("Speaker detection is not available for this kind of computer yet.")
            url = "https://github.com/%s/releases/download/%s/%s" % (
                _cfg["repo"], SPEAKER_RELEASE_TAG, asset)
            _set(stage="Speaker program", percent=2)
            archive = _download_to_temp(url, "Downloading the speaker program…", 2, 60)
            temp_files.append(archive)
            _set(detail="Unpacking…", percent=63)
            shutil.rmtree(paths["helper_dir"], ignore_errors=True)
            _extract(archive, paths["helper_dir"])
            helper = _find_helper()
            if not helper:
                raise RuntimeError("The downloaded speaker program was incomplete.")
            if os.name != "nt":
                for root, _dirs, files in os.walk(paths["helper_dir"]):
                    for name in files:
                        full = os.path.join(root, name)
                        if name == HELPER_NAME or name.endswith((".so", ".dylib")) or ".so." in name:
                            os.chmod(full, 0o755)

        if not os.path.isfile(paths["segmentation"]):
            _set(stage="Speaker models", percent=65)
            archive = _download_to_temp(SEGMENTATION_URL, "Downloading the speaker-change model…", 65, 10)
            temp_files.append(archive)
            unpack = tempfile.mkdtemp(prefix="transcriber-seg-")
            temp_files.append(unpack)
            with tarfile.open(archive, "r:bz2") as tf:
                tf.extractall(unpack)
            found = {}
            for root, _dirs, files in os.walk(unpack):
                for name in files:
                    if name in ("model.onnx", "model.int8.onnx"):
                        found[name] = os.path.join(root, name)
            if "model.onnx" not in found:
                raise RuntimeError("The speaker-change model download was incomplete.")
            shutil.copy2(found["model.onnx"], paths["segmentation"])
            if "model.int8.onnx" in found:
                shutil.copy2(found["model.int8.onnx"], paths["segmentation_fast"])

        if not os.path.isfile(paths["embedding"]):
            _set(stage="Speaker models", percent=76)
            temp = _download_to_temp(EMBEDDING_URL, "Downloading the voice model…", 76, 20)
            temp_files.append(temp)
            if os.path.getsize(temp) < 1024 * 1024:
                raise RuntimeError("The voice model download was incomplete.")
            shutil.move(temp, paths["embedding"])

        _set(stage="Checking", detail="Checking the speaker program…", percent=97)
        command = _helper_command()
        result = subprocess.run(command + ["--selftest"], capture_output=True, text=True,
                                timeout=180, creationflags=_no_window())
        if result.returncode != 0:
            raise RuntimeError("The speaker program did not start on this computer. " +
                               (result.stderr or result.stdout or "").strip()[-300:])

        with open(paths["marker"], "w") as handle:
            json.dump({"installed": time.time(), "release": SPEAKER_RELEASE_TAG}, handle)
        _set(stage="Ready", detail="Speaker detection is ready.", percent=100, error="")
    except Exception as error:
        message = str(error) or error.__class__.__name__
        _set(stage="Setup failed", detail=message, error=message)
    finally:
        for path in temp_files:
            if os.path.isdir(path):
                shutil.rmtree(path, ignore_errors=True)
            elif os.path.exists(path):
                try:
                    os.remove(path)
                except OSError:
                    pass
        _set(running=False)


def install():
    if not _cfg["dir"]:
        return False
    with _lock:
        if _state["running"]:
            return False
        _state.update({"running": True, "stage": "Starting", "detail": "Preparing…",
                       "percent": 0, "error": ""})
    threading.Thread(target=_install, daemon=True).start()
    return True


def remove():
    with _lock:
        if _state["running"]:
            return False
    shutil.rmtree(_paths()["base"], ignore_errors=True)
    _set(stage="", detail="", percent=0, error="")
    return True


def _no_window():
    return getattr(subprocess, "CREATE_NO_WINDOW", 0) if os.name == "nt" else 0


def _wav_seconds(path):
    import wave
    try:
        with wave.open(path, "rb") as handle:
            return handle.getnframes() / float(handle.getframerate() or 16000)
    except Exception:
        return 0.0


def diarize(wav_bytes, num_speakers=0, fast=False):
    """Run the helper on WAV bytes; returns a list of turns or raises RuntimeError."""
    if not ready():
        raise RuntimeError("Speaker detection is not installed.")
    paths = _paths()
    segmentation = paths["segmentation"]
    if fast and os.path.isfile(paths["segmentation_fast"]):
        segmentation = paths["segmentation_fast"]
    fd, wav_path = tempfile.mkstemp(prefix="transcriber-diarize-", suffix=".wav")
    try:
        with os.fdopen(fd, "wb") as handle:
            handle.write(wav_bytes)
        seconds = _wav_seconds(wav_path)
        command = _helper_command() + [
            "--segmentation", segmentation,
            "--embedding", paths["embedding"],
            "--wav", wav_path,
            "--threads", str(max(1, min(8, (os.cpu_count() or 2)))),
        ]
        if num_speakers and num_speakers > 0:
            command += ["--num-speakers", str(int(num_speakers))]
        else:
            command += ["--threshold", str(AUTO_THRESHOLD)]
        # Generous limit: CPU diarization is usually well under real time.
        timeout = max(600, int(seconds * 2) + 120)
        result = subprocess.run(command, capture_output=True, text=True,
                                timeout=timeout, creationflags=_no_window())
        output = (result.stdout or "").strip().splitlines()
        payload = None
        for line in reversed(output):
            try:
                payload = json.loads(line)
                break
            except ValueError:
                continue
        if payload is None:
            raise RuntimeError("The speaker program stopped unexpectedly. " +
                               (result.stderr or "").strip()[-300:])
        if payload.get("error"):
            raise RuntimeError(payload["error"])
        return payload.get("segments") or []
    except subprocess.TimeoutExpired:
        raise RuntimeError("Speaker detection took too long and was stopped.")
    finally:
        try:
            os.remove(wav_path)
        except OSError:
            pass
