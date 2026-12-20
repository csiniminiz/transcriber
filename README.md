# Transcriber

<p align="center"><img src="docs/img/app-light.jpg" width="760" alt="Transcriber showing a labelled interview transcript"></p>

## ⬇️ Download (no coding needed)

**[Go to the download page →](https://csiniminiz.github.io/transcriber/)**

It picks the right file for your computer and walks you through installing it, step by step. Or download directly from the [latest release](https://github.com/csiniminiz/transcriber/releases/latest):

| Your computer | Download the file ending in |
| --- | --- |
| Mac | `macos-universal.dmg` |
| Windows | `windows-x64-setup.exe` |
| Linux | `.deb` (Ubuntu, Debian, Mint) or `.AppImage` |

The first time you open it, your computer will warn that the app is from an unknown developer. That is expected: the app is free and not registered with Apple or Microsoft. **Mac:** click *Done*, then go to *System Settings → Privacy & Security → Open Anyway*. **Windows:** click *More info → Run anyway*. Transcriber then downloads its speech engine once (about 1.6 GB) and is ready.

Everything below this line is reference material; you do not need it to use the app.

---

## About

A self-contained, **browser-based speech-to-text tool** that runs entirely on your machine using [whisper.cpp](https://github.com/ggml-org/whisper.cpp). No cloud, no account, no data ever leaves your computer.

- 🎙️ **Live transcription** — capture the microphone and get text as you speak.
- 🎧 **Playback bar** — scrub through uploaded or microphone recordings; drag the dot to see the timestamp, and the matching paragraph is highlighted as it plays or seeks.
- 🖥️ **Computer audio** — stream audio from a shared tab and transcribe it ephemerally (nothing is stored).
- 📁 **Transcribe recordings** — upload or drag and drop an existing audio/video file; it waits so you can choose language and speaker settings, then press **Start transcription**. A Cancel button stops a pending or running job.
- 🔔 **Desktop notifications** — get notified when a transcription finishes.
- 🌍 **Language selection** — pick the spoken language (or auto-detect) under **Audio settings** in step 1.
- 👥 **Speaker tags** — label who is talking. Each transcript has its own speakers, so renaming “Speaker 1” to “Anna” in one interview leaves your other transcripts alone. Rename from the pencil next to any name.
- ✨ **AI assistant** — summarize, extract action items, categorize, or ask questions, via a local [Ollama](https://ollama.com) model.
- 🗣️ **Speaker diarization** — optional automatic "who spoke when" (via [pyannote.audio](https://github.com/pyannote/pyannote-audio)).
- 📝 **Paragraph transcript** — consecutive same-speaker sections are merged into one cleaned paragraph, so a whole thought reads continuously without stray line breaks.
- ↩️ **Undo** — the transcript toolbar can undo edits, speaker changes/renames, splits, deletions, line additions and transcription runs.
- 💾 **Auto-saves locally** — transcripts are kept in your browser with a history list, plus copy / export `.md` / `.txt` / `.docx`. Playback audio is stored locally in IndexedDB (16 kHz mono WAV) and never uploaded.

## Using it for the first time

The **Transcript** tab is laid out as three numbered steps on the left, with the text on the right:

1. **Add audio** — record with the microphone, upload a recording, or capture computer audio. Language, microphone and notification options are under **Audio settings**.
2. **Speakers** (optional) — the highlighted name is used for new text; click a paragraph's name to change it; click inside a paragraph and then a name to split it where the speaker changes. **Automatic detection** (if the add-on is installed) labels who spoke when.
3. **Review & export** — click text to correct it, copy, undo, or download as Word, Markdown or plain text.

The **AI tools** tab holds everything that uses Ollama. It shows at the top whether Ollama is running and whether the chosen model is downloaded. The **How it works** button in the top bar explains the whole flow.

## Desktop app

Download the installer for your operating system from the GitHub Releases page:

| Platform | File |
| --- | --- |
| Windows 10/11 (64-bit) | `Transcriber-<version>-windows-x64-setup.exe` |
| macOS 11+ (Apple silicon or Intel) | `Transcriber-<version>-macos-universal.dmg` |
| Linux (64-bit) | `Transcriber-<version>-linux-x64.AppImage` or `.deb` |

The installers do not contain Whisper. On first launch the app shows a setup screen with a checkbox that is already ticked: it downloads the official whisper.cpp engine and the `ggml-large-v3-turbo` speech model (about 1.6 GB) once. **Transcriber cannot work without Whisper**, so the install button stays disabled if the box is unticked.

**Minimum machine:** 4 CPU cores, 8 GB RAM and 10 GB free disk space. No graphics card is required; Apple silicon uses Metal automatically and an NVIDIA GPU can speed up Windows/Linux. A 10-minute recording usually takes a few minutes on a modern laptop, and roughly real time on an older 4-core machine.

**How it works, in plain English:** Whisper is a free, open-source model trained on a large amount of speech so it can turn sound into words. Transcriber records audio or opens a file, passes it to Whisper running on your own computer, and displays the text. The browser page is only the interface; a small local helper connects it to Whisper. Nothing is uploaded, and the audio never leaves the machine.

The optional AI assistant downloads Ollama plus `qwen2.5:7b` (about 6.5 GB) when you press its setup button. Core transcription does not need it.

**Automatic speaker detection** is a separate optional add-on: in step 2 (Speakers), **Add speaker detection** downloads about 100 MB once — a small helper program built from `server/speaker_helper.py` with [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx), plus the open pyannote segmentation 3.0 (MIT) and WeSpeaker CAM++ (Apache-2.0) models. No Hugging Face account is needed. **Remove the speaker add-on** deletes it again. The helpers are built and tested in CI by the Release workflow and published under the `speaker-engine-1` release; the app picks the one for the user's computer (Mac Apple silicon or Intel, Windows x64, Linux x64).


## Source-build requirements (developers)

The instructions below are for running from a checkout without the packaged installers.

| Platform | What you need |
| --- | --- |
| **Windows** | Nothing special — the installer downloads a prebuilt backend. (GPU option needs an NVIDIA GPU + driver.) |
| **macOS** | Xcode Command Line Tools + CMake (the installer builds with **Metal**). |
| **Linux** | A C++ compiler + CMake (the installer builds it; GPU option uses CUDA/Vulkan). |

## Install

Run the installer for your platform — it asks **GPU or CPU**, then downloads/builds the backend and the model (multilingual `ggml-small`, ~466 MB).

**Windows** — double-click `installer\install.bat` (or):

```bat
installer\install.bat
```

**macOS / Linux**:

```sh
chmod +x installer/install.sh
./installer/install.sh
```

## Run

**Windows** — double-click `installer\run.bat` (or `installer\run.bat` from a terminal).

**macOS / Linux**:

```sh
./installer/run.sh
```

Your browser opens to `http://127.0.0.1:8000`. Close the run window to stop everything.

## How it works

```
browser (Transcriber UI)  ──http──▶  whisper-server (127.0.0.1:8080)
        │                                     │
        └── mic / file audio → WAV chunks ────┘
```

- `index.html` + `css/` + `js/` is a static single-page app with no dependencies.
- The installer puts a `whisper-server` binary in `backend/bin/` and the model in `models/` (both git-ignored).
- Audio is captured in the browser, resampled to 16 kHz mono WAV, and posted to the local whisper server, which returns the text.

Everything runs locally — the audio never leaves your machine.

## Playback and paragraphs

Uploaded recordings (and microphone recordings) get a playback bar above the transcript. The audio is saved locally as a 16 kHz mono WAV; computer-audio sessions remain ephemeral and have no playback.

The WAV is kept in the browser's IndexedDB for this app alongside the transcript, so it survives app reloads. Click or drag the playback bar to skip to any point; click a paragraph's timestamp to jump straight there; edit the text freely because the saved audio is separate and both are stored together. Deleting the transcript also removes its audio. Exports (`.md`, `.txt`, `.docx`) contain text only.

- Play/pause, click anywhere on the timeline, or drag the dot to scrub.
- While dragging, a tooltip shows the timestamp under the dot, and the 30-second block around it is highlighted and scrolled into view.
- During playback, the highlight trails the playhead (the last 30 seconds), so it never runs ahead of the audio.
- Word-level timestamps and the original Whisper segment timings are kept as hidden data inside each paragraph, so the highlight follows the spoken words even inside a long paragraph. Older transcripts fall back to segment timing until re-transcribed.
- On a wide workspace the controls sit in a left rail and the transcript uses the right column; narrow windows stack the controls above the transcript.
- Drag the divider between the columns (or press the ⇔ button) to resize the controls rail; the width is saved.
- The paragraph at the current audio position is highlighted, and the transcript scrolls to keep it in view.
- Click a paragraph's timestamp to jump to that spot in the audio.
- Clicking inside a paragraph to edit it pauses playback (and a live recording), places the caret at the clicked word, and preserves the transcript scroll position.
- Select text and click a speaker chip to assign just that highlighted part to the speaker; with just a caret, the paragraph splits there and the text from the caret onward gets the new speaker. This works both while editing and directly from the transcript.

Whisper's small segments are merged into speaker paragraphs: consecutive sections by the same speaker are combined into one paragraph, with whitespace collapsed. This applies to new transcriptions, manual speaker changes, splits and older transcripts when they load.

## AI assistant (Ollama)

The **AI assistant** tab summarizes, extracts action items, categorizes, or answers questions — entirely locally via [Ollama](https://ollama.com). It is a separate workspace tab, so the transcript stays out of the way while you analyse it.

1. Install Ollama from <https://ollama.com/download> and pull a model with decent multilingual and reasoning ability:
   ```
   ollama pull qwen2.5:7b
   ```
2. Make sure Ollama is running (`ollama serve`), then open the **AI assistant** tab in the app. The default model is `qwen2.5:7b`; you can use any other Ollama model by typing its name.

The web server proxies `/ollama/*` to Ollama automatically. If Ollama isn't running, the tab shows a clear message.

### Thematic analysis

The **Run analysis** button in the **✦ Thematic analysis** section runs a local, chunked qualitative-coding pass:

- works on the open recording or, with the scope menu, on **all recordings**;
- splits each transcript into manageable chunks;
- performs inductive open coding on each chunk (code, definition, exact quotes, speaker/time);
- merges near-duplicate codes into one codebook without collapsing unrelated codes;
- asks the local model to group codes into candidate themes;
- groups every code's quotes by recording, with speaker and timestamp;
- marks each quote as ✓ found in the named recording or ⚠ check the wording;
- shows the current step, elapsed time, estimated time left and a Cancel button while it runs;
- renders themes, code chips and quotes as a readable report, and lets you download the Markdown.

It uses the model name in the AI tab and takes a few minutes on a long interview. LLM codes and themes are drafts for researcher review — always verify the evidence quotes against the transcript. Everything stays on your machine.

## Speaker diarization (optional)

Automatic "who spoke when" uses [pyannote.audio](https://github.com/pyannote/pyannote-audio). It's a Python ML stack, and its models are gated on HuggingFace, so this is an opt-in, heavier setup:

1. Install Python 3.10+.
2. Install the dependencies:
   ```
   pip install -r server/requirements.txt
   ```
3. Create a free account at <https://huggingface.co>, accept the license for `pyannote/speaker-diarization-3.1`, and create an access token.
4. Run the service with your token in the environment:
   ```
   # macOS / Linux
   export HF_TOKEN=hf_...
   python server/diarize.py
   ```
   ```
   # Windows (PowerShell)
   $env:HF_TOKEN="hf_..."
   python server/diarize.py
   ```
5. In the app, step 2 (**Speakers**) shows **ready** next to *Automatic detection*. Then either:
   - tick **Detect speakers automatically when I upload a file**, or
   - press **Detect speakers now** on a transcript that already has text and saved audio.

   If you know how many people speak, choose it under **How many speakers?** — this is the single biggest accuracy improvement. **Quick** mode is several times faster but less precise.

Detected speakers are matched to Whisper's word timings, so a paragraph is split exactly where the speaker changes. Detection can be undone with **Undo**.

> Diarization runs best on a GPU; on CPU it works but is slow. The service listens on `http://127.0.0.1:8765`.

## Choosing a model

The default is the multilingual `ggml-small.bin`. You can swap it for another whisper.cpp model in `models/` and update `installer/run.sh` / `run.bat` (the `MODEL` path):

| Model | Size | Notes |
| --- | --- | --- |
| `ggml-tiny.bin` | ~75 MB | Fastest, lowest accuracy |
| `ggml-base.bin` | ~142 MB | Fast, moderate accuracy |
| `ggml-small.bin` | ~466 MB | **Default** — good balance |
| `ggml-medium.bin` | ~1.5 GB | More accurate, slower |
| `ggml-large-v3.bin` | ~2.9 GB | Best accuracy, needs lots of RAM/VRAM |

English-only variants (`ggml-small.en.bin`, etc.) are smaller/faster for English audio. Download them from <https://huggingface.co/ggerganov/whisper.cpp>.

## Notes & limitations

- The microphone requires the app to be served over `http://localhost` (a secure context) — that's why the run scripts start a tiny local web server. Opening `index.html` directly from disk won't allow mic access.
- The backend is **whisper.cpp**; GPU backends are Metal (macOS), CUDA (NVIDIA), and Vulkan (AMD/Intel), with CPU as a universal fallback.
- Transcripts live in your browser's `localStorage` — clear your browser data to wipe them.
- The Windows installer downloads prebuilt binaries from the whisper.cpp nightly builds; macOS/Linux build from source.


## Publishing a new version (maintainers)

No terminal needed:

1. Update `APP_VERSION` in `server/serve.py` (for example `1.1.0` → `1.2.0`) and the top of `RELEASE_NOTES.md`. You can edit both on github.com with the pencil icon.
2. Go to **Actions → Release → Run workflow → Run workflow** (on `main`).
3. About 30 minutes later, a **draft** release with the Mac, Windows and Linux installers appears under **Releases**. Check it and press **Publish release**. The download page always offers the newest published release.

(Pushing a tag such as `v1.2.0` that matches `APP_VERSION` does the same thing.)

The download page lives in `docs/`. To turn it on once: **Settings → Pages → Build and deployment → Deploy from a branch → `main` / `/docs` → Save**. It appears at `https://csiniminiz.github.io/transcriber/` a minute later.
