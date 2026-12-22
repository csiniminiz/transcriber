#!/usr/bin/env python3
"""Serve the Transcriber web UI on http://127.0.0.1:8000 and proxy /ollama/*
to a local Ollama server (127.0.0.1:11434).

Serving over localhost (rather than file://) is required so the browser allows
microphone access. Run this from anywhere; it serves the repo root.
"""
import http.server
import io
import json
import os
import platform
import re
import shutil
import ssl
import subprocess
import sys
import tarfile
import tempfile
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import webbrowser
import zipfile
from xml.sax.saxutils import escape

APP_VERSION = "1.1.2"
PORT = 8000
OLLAMA = "http://127.0.0.1:11434"
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))  # repo root
PACKAGED = bool(getattr(sys, "frozen", False))
if PACKAGED:
    WEB_ROOT = os.path.join(getattr(sys, "_MEIPASS", ROOT), "web")
else:
    WEB_ROOT = ROOT

# Frozen builds use their own OpenSSL and do not inherit the system trust
# store, so ship a CA bundle for the one-time Whisper/AI downloads.
CA_BUNDLE = os.path.join(WEB_ROOT, "assets", "cacert.pem")
if PACKAGED and os.path.isfile(CA_BUNDLE):
    os.environ.setdefault("SSL_CERT_FILE", CA_BUNDLE)
    os.environ.setdefault("REQUESTS_CA_BUNDLE", CA_BUNDLE)


def _ssl_context():
    try:
        if os.path.isfile(CA_BUNDLE):
            return ssl.create_default_context(cafile=CA_BUNDLE)
    except Exception:
        pass
    return ssl.create_default_context()
WHISPER_TAG = "b5907"
MODEL_NAME = "ggml-large-v3-turbo.bin"
MODEL_URL = "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/" + MODEL_NAME
RELEASE_REPO = "csiniminiz/transcriber"
RELEASE_TAG = "v" + APP_VERSION
ENGINE_RELEASE_TAG = "whisper-engine-b5907"


def _app_data_dir():
    override = os.environ.get("TRANSCRIBER_DATA_DIR")
    if override:
        return os.path.abspath(os.path.expanduser(override))
    if sys.platform == "darwin":
        return os.path.expanduser("~/Library/Application Support/Transcriber")
    if os.name == "nt":
        base = os.environ.get("LOCALAPPDATA") or os.path.expanduser("~")
        return os.path.join(base, "Transcriber")
    base = os.environ.get("XDG_DATA_HOME") or os.path.expanduser("~/.local/share")
    return os.path.join(base, "transcriber")


DATA_DIR = _app_data_dir() if PACKAGED else ROOT
ENGINE_DIR = os.path.join(DATA_DIR, "engine") if PACKAGED else os.path.join(ROOT, "backend", "bin")
MODEL_DIR = os.path.join(DATA_DIR, "models") if PACKAGED else os.path.join(ROOT, "models")
WHISPER_BIN = os.path.join(ENGINE_DIR, "whisper-server.exe" if os.name == "nt" else "whisper-server")
WHISPER_MODEL = os.path.join(MODEL_DIR, MODEL_NAME)

try:
    from server import speakers  # packaged app / python -m server.serve
except ImportError:  # python server/serve.py
    import speakers

AI_MODEL = "qwen2.5:7b"
OLLAMA_URL = "http://127.0.0.1:11434"
AI_DIR = os.path.join(DATA_DIR, "ai")
AI_MODELS_DIR = os.path.join(AI_DIR, "models")
AI_RUNTIME_URLS = {
    "darwin": "https://github.com/ollama/ollama/releases/latest/download/Ollama-darwin.zip",
    "win32": "https://github.com/ollama/ollama/releases/latest/download/ollama-windows-amd64.zip",
}

_setup_lock = threading.Lock()
_setup_state = {
    "running": False,
    "stage": "",
    "detail": "",
    "downloaded": 0,
    "total": 0,
    "percent": 0,
    "error": "",
}
_whisper_proc = None
_ai_lock = threading.Lock()
_ai_state = {
    "running": False,
    "stage": "",
    "detail": "",
    "downloaded": 0,
    "total": 0,
    "percent": 0,
    "error": "",
}
_ollama_proc = None


def whisper_ready():
    return os.path.isfile(WHISPER_BIN) and os.path.isfile(WHISPER_MODEL)


def setup_status():
    ready = whisper_ready()
    with _setup_lock:
        state = dict(_setup_state)
    return {
        "ready": ready,
        "packaged": PACKAGED,
        "version": APP_VERSION,
        "engine": os.path.basename(WHISPER_BIN),
        "model": MODEL_NAME,
        "engine_present": os.path.isfile(WHISPER_BIN),
        "model_present": os.path.isfile(WHISPER_MODEL),
        "running": state["running"],
        "stage": state["stage"],
        "detail": state["detail"],
        "downloaded": state["downloaded"],
        "total": state["total"],
        "percent": state["percent"],
        "error": state["error"],
    }


def _set_setup(**values):
    with _setup_lock:
        _setup_state.update(values)


def _user_agent():
    return "Transcriber/%s (%s %s)" % (APP_VERSION, sys.platform, platform.machine())


def _download(url, destination, progress):
    request = urllib.request.Request(url, headers={"User-Agent": _user_agent()})
    with urllib.request.urlopen(request, timeout=120, context=_ssl_context()) as response:
        total = int(response.headers.get("Content-Length") or 0)
        downloaded = 0
        with open(destination, "wb") as out:
            while True:
                block = response.read(1024 * 1024)
                if not block:
                    break
                out.write(block)
                downloaded += len(block)
                progress(downloaded, total)
        if total and downloaded < total:
            raise IOError("Incomplete download (%d of %d bytes)" % (downloaded, total))


def _configure_speakers():
    speakers.configure(
        DATA_DIR if PACKAGED else os.path.join(ROOT, "backend"),
        PACKAGED, RELEASE_REPO, _download, ROOT)


def _engine_url():
    machine = platform.machine().lower()
    arm = machine in ("arm64", "aarch64")
    if sys.platform == "darwin":
        # One universal engine runs on both Apple silicon and Intel Macs.
        return ("https://github.com/%s/releases/download/%s/whisper-server-macos-universal.tar.gz"
                % (RELEASE_REPO, ENGINE_RELEASE_TAG))
    if os.name == "nt":
        asset = "whisper-bin-win-cpu-arm64.zip" if arm else "whisper-bin-x64.zip"
        return ("https://github.com/ggml-org/whisper.cpp/releases/download/%s/%s"
                % (WHISPER_TAG, asset))
    asset = "whisper-bin-ubuntu-arm64.tar.gz" if arm else "whisper-bin-ubuntu-x64.tar.gz"
    return ("https://github.com/ggml-org/whisper.cpp/releases/download/%s/%s"
            % (WHISPER_TAG, asset))


def _copy_engine_folder(source_dir):
    os.makedirs(ENGINE_DIR, exist_ok=True)
    for name in os.listdir(source_dir):
        source = os.path.join(source_dir, name)
        target = os.path.join(ENGINE_DIR, name)
        if os.path.isdir(source):
            shutil.copytree(source, target, dirs_exist_ok=True)
        else:
            shutil.copy2(source, target)
    if os.name != "nt":
        os.chmod(WHISPER_BIN, 0o755)


def _extract_engine(archive):
    temp_dir = tempfile.mkdtemp(prefix="transcriber-engine-")
    try:
        if zipfile.is_zipfile(archive):
            with zipfile.ZipFile(archive) as zf:
                zf.extractall(temp_dir)
        else:
            with tarfile.open(archive, "r:gz") as tf:
                tf.extractall(temp_dir)
        server_name = "whisper-server.exe" if os.name == "nt" else "whisper-server"
        for root, _dirs, files in os.walk(temp_dir):
            if server_name in files:
                _copy_engine_folder(root)
                return
        raise RuntimeError("Downloaded archive did not contain " + server_name)
    finally:
        shutil.rmtree(temp_dir, ignore_errors=True)


def _install_whisper():
    try:
        os.makedirs(ENGINE_DIR, exist_ok=True)
        os.makedirs(MODEL_DIR, exist_ok=True)
        if not os.path.isfile(WHISPER_BIN):
            _set_setup(stage="Whisper engine", detail="Downloading from whisper.cpp…",
                       downloaded=0, total=0, percent=1, error="")
            fd, archive = tempfile.mkstemp(prefix="transcriber-engine-", suffix=".download")
            os.close(fd)
            try:
                _download(_engine_url(), archive,
                          lambda done, total: _set_setup(
                              downloaded=done, total=total,
                              percent=min(9, 2 + (int(done * 7 / total) if total else 4))))
                _set_setup(stage="Whisper engine", detail="Extracting…", percent=9)
                _extract_engine(archive)
            finally:
                try:
                    os.remove(archive)
                except OSError:
                    pass
        if not os.path.isfile(WHISPER_MODEL):
            _set_setup(stage="Speech model", detail="Downloading the 1.6 GB speech model…",
                       downloaded=0, total=0, percent=10, error="")
            # Download next to the final file: os.replace cannot move across
            # disks, and on Linux /tmp is often a separate (memory) disk.
            fd, temp_model = tempfile.mkstemp(prefix="transcriber-model-", suffix=".download", dir=MODEL_DIR)
            os.close(fd)
            try:
                _download(MODEL_URL, temp_model,
                          lambda done, total: _set_setup(
                              downloaded=done, total=total,
                              percent=10 + (int(done * 88 / total) if total else 0)))
                os.replace(temp_model, WHISPER_MODEL)
            finally:
                if os.path.exists(temp_model):
                    try:
                        os.remove(temp_model)
                    except OSError:
                        pass
        if not whisper_ready():
            raise RuntimeError("Whisper installation did not complete")
        _set_setup(stage="Ready", detail="Whisper is installed.", percent=100,
                   downloaded=0, total=0, error="")
        start_whisper()
    except Exception as error:
        _set_setup(stage="Setup failed", detail=str(error), error=str(error))
    finally:
        _set_setup(running=False)


def install_whisper():
    with _setup_lock:
        if _setup_state["running"] or whisper_ready():
            return False
        _setup_state.update({
            "running": True, "stage": "Starting", "detail": "Preparing Whisper…",
            "downloaded": 0, "total": 0, "percent": 0, "error": ""
        })
    threading.Thread(target=_install_whisper, daemon=True).start()
    return True


def start_whisper():
    global _whisper_proc
    if not PACKAGED or not whisper_ready():
        return
    if _whisper_proc is not None and _whisper_proc.poll() is None:
        return
    try:
        creationflags = 0
        if os.name == "nt":
            creationflags = getattr(__import__("subprocess"), "CREATE_NO_WINDOW", 0)
        import subprocess
        _whisper_proc = subprocess.Popen(
            [WHISPER_BIN, "-m", WHISPER_MODEL, "-l", "auto",
             "-t", str(max(1, os.cpu_count() or 4)),
             "--host", "127.0.0.1", "--port", "8080"],
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
            creationflags=creationflags,
        )
    except Exception:
        _whisper_proc = None


def _whisper_supervisor():
    while True:
        if PACKAGED and whisper_ready():
            start_whisper()
        time.sleep(2)



def _ollama_binary():
    names = ("ollama.exe",) if os.name == "nt" else ("ollama",)
    if not os.path.isdir(AI_DIR):
        return None
    for name in names:
        direct = os.path.join(AI_DIR, name)
        if os.path.isfile(direct):
            return direct
    for root, dirs, files in os.walk(AI_DIR):
        dirs[:] = [name for name in dirs if name != "models"]
        for name in names:
            if name in files:
                return os.path.join(root, name)
    return None


def _ollama_tags(timeout=1.5):
    try:
        request = urllib.request.Request(OLLAMA_URL + "/api/tags",
                                         headers={"User-Agent": _user_agent()})
        with urllib.request.urlopen(request, timeout=timeout) as response:
            return json.loads(response.read() or b"{}")
    except Exception:
        return None


def _model_installed(tags):
    models = (tags or {}).get("models") or []
    for entry in models:
        name = str((entry or {}).get("name") or "")
        if name == AI_MODEL or name.startswith(AI_MODEL):
            return True
    return False


def _ai_supported():
    """Automatic runtime download is only wired up for Windows and macOS."""
    return os.name == "nt" or sys.platform == "darwin"


def ai_status():
    tags = _ollama_tags()
    installed = _ollama_binary() is not None
    model_present = _model_installed(tags)
    with _ai_lock:
        state = dict(_ai_state)
    return {
        "packaged": PACKAGED,
        "supported": _ai_supported(),
        "reachable": tags is not None,
        "installed": installed,
        "model": AI_MODEL,
        "model_present": model_present,
        "ready": model_present,
        "running": state["running"],
        "stage": state["stage"],
        "detail": state["detail"],
        "downloaded": state["downloaded"],
        "total": state["total"],
        "percent": state["percent"],
        "error": state["error"],
    }


def _set_ai(**values):
    with _ai_lock:
        _ai_state.update(values)


def _start_ollama(wait=True):
    global _ollama_proc
    if _ollama_tags(timeout=1.0) is not None:
        return True
    binary = _ollama_binary()
    if not binary:
        return False
    if _ollama_proc is not None and _ollama_proc.poll() is None:
        return True
    try:
        os.makedirs(AI_MODELS_DIR, exist_ok=True)
        env = dict(os.environ)
        env["OLLAMA_HOST"] = "127.0.0.1:11434"
        env["OLLAMA_MODELS"] = AI_MODELS_DIR
        env["PATH"] = os.path.dirname(binary) + os.pathsep + env.get("PATH", "")
        creationflags = getattr(subprocess, "CREATE_NO_WINDOW", 0) if os.name == "nt" else 0
        _ollama_proc = subprocess.Popen(
            [binary, "serve"],
            cwd=os.path.dirname(binary),
            env=env,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            creationflags=creationflags,
        )
    except Exception:
        _ollama_proc = None
        return False
    if not wait:
        return True
    for _ in range(60):
        if _ollama_tags(timeout=1.0) is not None:
            return True
        time.sleep(0.5)
    return False


def _extract_ai_runtime(archive):
    temp_dir = tempfile.mkdtemp(prefix="transcriber-ai-")
    try:
        with zipfile.ZipFile(archive) as zf:
            zf.extractall(temp_dir)
        os.makedirs(AI_DIR, exist_ok=True)
        if sys.platform == "darwin":
            source = None
            for root, _dirs, files in os.walk(temp_dir):
                if os.path.basename(root) == "Resources" and "ollama" in files:
                    source = root
                    break
            if not source:
                raise RuntimeError("The Ollama download did not contain the ollama tool")
            for name in os.listdir(source):
                item = os.path.join(source, name)
                target = os.path.join(AI_DIR, name)
                if os.path.isdir(item):
                    shutil.copytree(item, target, dirs_exist_ok=True)
                else:
                    shutil.copy2(item, target)
        else:
            roots = [os.path.join(temp_dir, name) for name in os.listdir(temp_dir)]
            source = roots[0] if len(roots) == 1 and os.path.isdir(roots[0]) else temp_dir
            for name in os.listdir(source):
                item = os.path.join(source, name)
                target = os.path.join(AI_DIR, name)
                if os.path.isdir(item):
                    shutil.copytree(item, target, dirs_exist_ok=True)
                else:
                    shutil.copy2(item, target)
        binary = _ollama_binary()
        if not binary:
            raise RuntimeError("The Ollama runtime was not installed correctly")
        if os.name != "nt":
            os.chmod(binary, 0o755)
    finally:
        shutil.rmtree(temp_dir, ignore_errors=True)


def _pull_ai_model():
    payload = json.dumps({"model": AI_MODEL, "name": AI_MODEL, "stream": True}).encode()
    request = urllib.request.Request(
        OLLAMA_URL + "/api/pull", data=payload,
        headers={"Content-Type": "application/json", "User-Agent": _user_agent()},
        method="POST")
    layers = {}
    with urllib.request.urlopen(request, timeout=3600) as response:
        for raw in response:
            line = raw.decode("utf-8", "replace").strip()
            if not line:
                continue
            try:
                data = json.loads(line)
            except ValueError:
                continue
            if data.get("error"):
                raise RuntimeError(str(data["error"]))
            status = str(data.get("status") or "Downloading model")
            digest = data.get("digest")
            total = int(data.get("total") or 0)
            completed = int(data.get("completed") or 0)
            if digest and total:
                layers[digest] = (completed, total)
            all_total = sum(item[1] for item in layers.values())
            all_done = sum(item[0] for item in layers.values())
            percent = 50 + int(45 * min(1.0, all_done / all_total)) if all_total else 50
            _set_ai(stage="AI model", detail=status,
                    downloaded=all_done, total=all_total, percent=percent)
    if not _model_installed(_ollama_tags(timeout=5.0)):
        raise RuntimeError("The AI model did not finish downloading")


def _install_ai_worker():
    try:
        if _ollama_tags() is None:
            if _ollama_binary() is None:
                url = AI_RUNTIME_URLS.get(sys.platform) if os.name != "nt" else AI_RUNTIME_URLS["win32"]
                if not url:
                    raise RuntimeError(
                        "Automatic AI setup is not available on Linux in this release. "
                        "Install Ollama from ollama.com and pull %s." % AI_MODEL)
                _set_ai(stage="AI runtime", detail="Downloading Ollama…",
                        downloaded=0, total=0, percent=2, error="")
                fd, archive = tempfile.mkstemp(prefix="transcriber-ai-", suffix=".zip")
                os.close(fd)
                try:
                    _download(url, archive, lambda done, total: _set_ai(
                        downloaded=done, total=total,
                        percent=min(49, 2 + (int(done * 47 / total) if total else 10))))
                    _set_ai(stage="AI runtime", detail="Installing Ollama…", percent=49)
                    _extract_ai_runtime(archive)
                finally:
                    try:
                        os.remove(archive)
                    except OSError:
                        pass
            _set_ai(stage="AI runtime", detail="Starting Ollama…", percent=50)
            if not _start_ollama(wait=True):
                raise RuntimeError("Ollama did not start")
        _set_ai(stage="AI model", detail="Downloading %s…" % AI_MODEL, percent=50)
        _pull_ai_model()
        _set_ai(stage="Ready", detail="The local AI assistant is ready.",
                downloaded=0, total=0, percent=100, error="")
    except Exception as error:
        _set_ai(stage="AI setup failed", detail=str(error), error=str(error))
    finally:
        _set_ai(running=False)


def install_ai():
    with _ai_lock:
        if _ai_state["running"] or _model_installed(_ollama_tags()):
            return False
        _ai_state.update({
            "running": True, "stage": "Starting", "detail": "Preparing the local AI…",
            "downloaded": 0, "total": 0, "percent": 0, "error": "",
        })
    threading.Thread(target=_install_ai_worker, daemon=True).start()
    return True


def _ai_supervisor():
    while True:
        if _ollama_binary() is not None and _ollama_tags(timeout=1.0) is None:
            _start_ollama(wait=False)
        time.sleep(5)


def _serve_ai_status(handler):
    data = json.dumps(ai_status()).encode()
    handler.send_response(200)
    handler.send_header("Content-Type", "application/json")
    handler.send_header("Content-Length", str(len(data)))
    handler.end_headers()
    handler.wfile.write(data)

def _send_json(handler, payload, status=200):
    data = json.dumps(payload).encode()
    handler.send_response(status)
    handler.send_header("Content-Type", "application/json")
    handler.send_header("Content-Length", str(len(data)))
    handler.end_headers()
    handler.wfile.write(data)


def _serve_speakers_diarize(handler):
    query = urllib.parse.parse_qs(urllib.parse.urlparse(handler.path).query)
    try:
        num = int((query.get("num_speakers") or ["0"])[0])
    except ValueError:
        num = 0
    fast = (query.get("mode") or ["accurate"])[0] == "fast"
    length = int(handler.headers.get("Content-Length") or 0)
    if length <= 44:
        _send_json(handler, {"error": "No audio was sent."}, 400)
        return
    body = handler.rfile.read(length)
    try:
        turns = speakers.diarize(body, num_speakers=num, fast=fast)
    except Exception as error:
        _send_json(handler, {"error": str(error)}, 500)
        return
    _send_json(handler, {"segments": turns})


def _serve_status(handler):
    data = json.dumps(setup_status()).encode()
    handler.send_response(200)
    handler.send_header("Content-Type", "application/json")
    handler.send_header("Content-Length", str(len(data)))
    handler.end_headers()
    handler.wfile.write(data)


def proxy_ollama(handler):
    """Forward a /ollama/* request to the local Ollama server."""
    target = OLLAMA + handler.path[len("/ollama"):]
    length = int(handler.headers.get("Content-Length") or 0)
    body = handler.rfile.read(length) if length else None

    req = urllib.request.Request(target, data=body, method=handler.command)
    req.add_header("Content-Type", handler.headers.get("Content-Type", "application/json"))

    def _write(status, data, ctype):
        handler.send_response(status)
        handler.send_header("Content-Type", ctype)
        handler.send_header("Content-Length", str(len(data)))
        handler.end_headers()
        handler.wfile.write(data)

    try:
        # Long transcripts on a CPU-only laptop can take well over five minutes.
        with urllib.request.urlopen(req, timeout=1800) as resp:
            _write(resp.status, resp.read(),
                   resp.headers.get("Content-Type", "application/json"))
    except urllib.error.HTTPError as e:
        _write(e.code, e.read(), "application/json")
    except Exception:
        _write(502, json.dumps({"error": "Ollama is not running"}).encode(),
               "application/json")


def _docx_run(text, bold=False, italic=False, color=None, size=None):
    props = ''
    if bold:
        props += '<w:b/>'
    if italic:
        props += '<w:i/>'
    if color:
        props += '<w:color w:val="%s"/>' % color
    if size:
        props += '<w:sz w:val="%d"/>' % size
    rpr = '<w:rPr>%s</w:rPr>' % props if props else ''
    # XML 1.0 forbids most control characters; one pasted into a transcript
    # would make Word refuse to open the file.
    clean = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]", "", str(text))
    return '<w:r>%s<w:t xml:space="preserve">%s</w:t></w:r>' % (rpr, escape(clean))


def _docx_text(text):
    """One paragraph per speaker turn: collapse all line breaks."""
    return _docx_run(re.sub(r"\s+", " ", str(text or "")).strip())


def _docx_para(runs, before=0, after=120):
    props = '<w:spacing w:before="%d" w:after="%d"/>' % (before, after)
    return '<w:p><w:pPr>%s</w:pPr>%s</w:p>' % (props, runs)


def build_docx(payload):
    """Build a minimal Word document from the transcript JSON."""
    title = str(payload.get('title') or 'Untitled')
    date = str(payload.get('date') or '')
    segments = payload.get('segments') or []

    body = [_docx_para(_docx_run(title, bold=True, size=36), after=120)]
    if date:
        body.append(_docx_para(_docx_run(date, italic=True, color='777777', size=20), after=240))

    for seg in segments:
        speaker = str(seg.get('speaker') or 'Speaker 1')
        time = str(seg.get('time') or '')
        line = _docx_run(speaker + ' ', bold=True)
        if time:
            line += _docx_run(time + ' ', color='777777', size=20)
        line += _docx_text(seg.get('text') or '')
        body.append(_docx_para(line, before=160, after=100))

    document = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
        '<w:body>' + ''.join(body) +
        '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/>'
        '<w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr>'
        '</w:body></w:document>'
    )

    content_types = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
        '<Default Extension="xml" ContentType="application/xml"/>'
        '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'
        '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>'
        '</Types>'
    )
    rels = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>'
        '</Relationships>'
    )
    doc_rels = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>'
        '</Relationships>'
    )
    styles = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
        '<w:docDefaults><w:rPrDefault><w:rPr>'
        '<w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/>'
        '<w:sz w:val="22"/><w:szCs w:val="22"/>'
        '</w:rPr></w:rPrDefault>'
        '<w:pPrDefault><w:pPr><w:spacing w:after="120"/></w:pPr></w:pPrDefault>'
        '</w:docDefaults>'
        '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>'
        '</w:styles>'
    )

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, 'w', zipfile.ZIP_DEFLATED) as docx:
        docx.writestr('[Content_Types].xml', content_types)
        docx.writestr('_rels/.rels', rels)
        docx.writestr('word/_rels/document.xml.rels', doc_rels)
        docx.writestr('word/styles.xml', styles)
        docx.writestr('word/document.xml', document)
    return buf.getvalue()


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=WEB_ROOT, **kwargs)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def log_message(self, fmt, *args):
        pass  # keep the console quiet

    def do_GET(self):
        if self.path == "/speakers/status":
            _send_json(self, speakers.status())
        elif self.path == "/speakers/health":
            _send_json(self, {"ready": speakers.ready()}, 200 if speakers.ready() else 503)
        elif self.path == "/setup/status":
            _serve_status(self)
        elif self.path == "/ai/status":
            _serve_ai_status(self)
        elif self.path.startswith("/ollama"):
            proxy_ollama(self)
        else:
            super().do_GET()

    def serve_docx(self):
        try:
            length = int(self.headers.get("Content-Length") or 0)
            payload = json.loads(self.rfile.read(length) or b"{}")
            data = build_docx(payload)
        except Exception:
            self.send_error(400, "Invalid transcript")
            return

        title = str(payload.get("title") or "transcript")
        filename = re.sub(r'[\\/:*?"<>|\r\n]+', " ", title).strip() or "transcript"
        disposition = (
            'attachment; filename="transcript.docx"; filename*=UTF-8\'\'%s'
            % urllib.parse.quote(filename + ".docx")
        )
        self.send_response(200)
        self.send_header("Content-Type", "application/vnd.openxmlformats-officedocument.wordprocessingml.document")
        self.send_header("Content-Disposition", disposition)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_POST(self):
        if self.path.startswith("/speakers/diarize"):
            _serve_speakers_diarize(self)
        elif self.path == "/speakers/install":
            length = int(self.headers.get("Content-Length") or 0)
            try:
                payload = json.loads(self.rfile.read(length) or b"{}")
            except Exception:
                payload = {}
            if not payload.get("accept"):
                _send_json(self, {"error": "Accept the download to continue"}, 400)
                return
            speakers.install()
            _send_json(self, speakers.status())
        elif self.path == "/speakers/remove":
            length = int(self.headers.get("Content-Length") or 0)
            if length:
                self.rfile.read(length)
            speakers.remove()
            _send_json(self, speakers.status())
        elif self.path == "/setup/install":
            length = int(self.headers.get("Content-Length") or 0)
            try:
                payload = json.loads(self.rfile.read(length) or b"{}")
            except Exception:
                payload = {}
            if not payload.get("accept"):
                data = json.dumps({"error": "Whisper must be installed to use Transcriber"}).encode()
                self.send_response(400)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)
                return
            install_whisper()
            _serve_status(self)
        elif self.path == "/ai/install":
            length = int(self.headers.get("Content-Length") or 0)
            try:
                payload = json.loads(self.rfile.read(length) or b"{}")
            except Exception:
                payload = {}
            if not payload.get("accept"):
                data = json.dumps({"error": "Accept the AI download to continue"}).encode()
                self.send_response(400)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)
                return
            install_ai()
            _serve_ai_status(self)
        elif self.path.startswith("/ollama"):
            proxy_ollama(self)
        elif self.path == "/export/docx":
            self.serve_docx()
        else:
            super().do_POST()


def _already_running():
    """True when a Transcriber helper is already answering on PORT."""
    try:
        with urllib.request.urlopen("http://127.0.0.1:%d/setup/status" % PORT, timeout=1.5) as resp:
            return resp.status == 200
    except Exception:
        return False


_configure_speakers()


def main():
    # Opening the app a second time (for example after closing the browser
    # tab) must not fail silently because the first copy still holds the
    # port: just show the running copy again.
    if PACKAGED and _already_running():
        webbrowser.open("http://127.0.0.1:%d" % PORT)
        return
    if PACKAGED:
        threading.Thread(target=_whisper_supervisor, daemon=True).start()
        threading.Thread(target=_ai_supervisor, daemon=True).start()
        threading.Timer(0.8, lambda: webbrowser.open("http://127.0.0.1:%d" % PORT)).start()
    with http.server.ThreadingHTTPServer(("127.0.0.1", PORT), Handler) as httpd:
        print(f"Transcriber UI -> http://127.0.0.1:{PORT}")
        print("Press Ctrl+C to stop.")
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            pass
        finally:
            if _whisper_proc is not None:
                try:
                    _whisper_proc.terminate()
                except Exception:
                    pass


if __name__ == "__main__":
    main()
