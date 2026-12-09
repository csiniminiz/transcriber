# Transcriber

A self-contained, **browser-based speech-to-text tool** that runs entirely on your machine using [whisper.cpp](https://github.com/ggml-org/whisper.cpp). No cloud, no account, no data ever leaves your computer.

- 🎙️ **Live transcription** — capture the microphone and get text as you speak.
- 🎧 **Playback bar** — scrub through uploaded or microphone recordings; drag the dot to see the timestamp, and the matching paragraph is highlighted as it plays or seeks.
- 🖥️ **Computer audio** — stream audio from a shared tab and transcribe it ephemerally (nothing is stored).
- 📁 **Transcribe recordings** — upload or drag and drop an existing audio/video file; it waits so you can choose language and speaker settings, then press **Start transcription**. A Cancel button stops a pending or running job.
- 🔔 **Desktop notifications** — get notified when a transcription finishes.
- 🌍 **Language selection** — pick the spoken language (or auto-detect) from the top bar.
- 👥 **Speaker tags** — label who is talking. Rename a speaker from any pencil or by right-clicking a speaker chip; the new name is applied across the whole transcript.
- ✨ **AI assistant** — summarize, extract action items, categorize, or ask questions, via a local [Ollama](https://ollama.com) model.
- 🗣️ **Speaker diarization** — optional automatic "who spoke when" (via [pyannote.audio](https://github.com/pyannote/pyannote-audio)).
- 📝 **Paragraph transcript** — consecutive same-speaker sections are merged into one cleaned paragraph, so a whole thought reads continuously without stray line breaks.
- ↩️ **Undo** — the transcript toolbar can undo edits, speaker changes/renames, splits, deletions, line additions and transcription runs.
- 💾 **Auto-saves locally** — transcripts are kept in your browser with a history list, plus copy / export `.md` / `.txt` / `.docx`. Playback audio is stored locally in IndexedDB (16 kHz mono WAV) and never uploaded.

## Desktop app (v1.0.0)

Download the installer for your operating system from the GitHub Releases page:

| Platform | File |
| --- | --- |
| Windows 10/11 (64-bit) | `Transcriber-1.0.0-windows-x64-setup.exe` |
| macOS 11+ (Apple silicon) | `Transcriber-1.0.0-macos-arm64.dmg` |
| macOS 11+ (Intel) | `Transcriber-1.0.0-macos-x64.dmg` |
| Linux (64-bit) | `Transcriber-1.0.0-linux-x64.AppImage` or `.deb` |

The installers do not contain Whisper. On first launch the app shows a setup screen with a checkbox that is already ticked: it downloads the official whisper.cpp engine and the `ggml-large-v3-turbo` speech model (about 1.6 GB) once. **Transcriber cannot work without Whisper**, so the install button stays disabled if the box is unticked.

**Minimum machine:** 4 CPU cores, 8 GB RAM and 10 GB free disk space. No graphics card is required; Apple silicon uses Metal automatically and an NVIDIA GPU can speed up Windows/Linux. A 10-minute recording usually takes a few minutes on a modern laptop, and roughly real time on an older 4-core machine.

**How it works, in plain English:** Whisper is a free, open-source model trained on a large amount of speech so it can turn sound into words. Transcriber records audio or opens a file, passes it to Whisper running on your own computer, and displays the text. The browser page is only the interface; a small local helper connects it to Whisper. Nothing is uploaded, and the audio never leaves the machine.

The optional AI assistant downloads Ollama plus `qwen2.5:7b` (about 6.5 GB) when you press its setup button. Core transcription does not need it. Speech diarization is not packaged in 1.0.0.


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
5. Use **Auto-detect speakers** in the app.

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
