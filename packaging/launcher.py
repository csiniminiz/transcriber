#!/usr/bin/env python3
"""Entry point for the packaged Transcriber desktop app.

PyInstaller wraps this file; it starts the local web server and (in packaged
builds) the browser plus the Whisper supervisor. `--selftest` verifies that
the frozen bundle contains the UI assets without starting any servers.
"""
import json
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if ROOT not in sys.path:
    sys.path.insert(0, ROOT)

from server import serve  # noqa: E402


def _emit(payload):
    text = json.dumps(payload)
    stream = sys.stdout
    if stream is not None:
        try:
            stream.write(text + "\n")
            stream.flush()
        except Exception:
            pass
    target = os.environ.get("TRANSCRIBER_SELFTEST_OUT")
    if target:
        with open(target, "w") as handle:
            handle.write(text + "\n")


def selftest():
    required = [
        "index.html",
        "css/styles.css",
        "css/setup.css",
        "js/app.js",
        "assets/icon-pixel-light-128.png",
    ]
    missing = [name for name in required
               if not os.path.isfile(os.path.join(serve.WEB_ROOT, name))]
    status = serve.setup_status()
    _emit({
        "ok": not missing,
        "version": serve.APP_VERSION,
        "web_root": serve.WEB_ROOT,
        "missing": missing,
        "packaged": status["packaged"],
        "engine_present": status["engine_present"],
        "model_present": status["model_present"],
    })
    return 0 if not missing else 1


def main():
    if "--selftest" in sys.argv or os.environ.get("TRANSCRIBER_SELFTEST") == "1":
        return selftest()
    serve.main()
    return 0


if __name__ == "__main__":
    sys.exit(main())
