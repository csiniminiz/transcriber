# Transcriber 1.1.2

**New here?** Follow the step-by-step guide on the [download page](https://csiniminiz.github.io/transcriber/).

## What's new in 1.1.2

- **No more silent data loss with many long interviews.** Transcripts used to be saved in a small browser area (about 5 MB, roughly five or six hour-long interviews). Beyond that, saving failed without warning. They are now saved in the browser's large database, and you get a clear warning if saving ever fails.
- **Linux setup fix:** the speech model download no longer fails at the last step on computers where the temporary folder is on a separate disk.
- **Thematic analysis works on large projects:** the final steps no longer lose their instructions when the codebook is long.
- **Downloads keep accented letters in file names** (“Interjú Ágnessel.md” instead of “Interj-gnessel.md”), and Word export can no longer be broken by invisible characters pasted into a transcript.
- **Computer audio in Safari and Firefox:** instead of a confusing error, the app explains that this needs Chrome or Edge.

---

# Transcriber 1.1.1

## What's new in 1.1.1

- **Speaker detection makes far fewer mistakes when you choose “Not sure”.** It used to find too many speakers (for example seven people in a four-person recording) and chop the text into many small pieces. It now finds the right number much more often.
- **Clean paragraphs.** Each sentence goes to one speaker, so paragraphs only break where the speaker really changes, not in the middle of a sentence.
- **Speakers are numbered in the order they first speak:** Speaker 1, 2, 3…, with no gaps.
- **The playback highlight follows the voice.** While a recording plays, the word being spoken is highlighted in pink and the last few seconds in soft green, updated smoothly. It used to light up a whole half-minute block and lag slightly behind.
- **Running speaker detection again starts fresh,** so old names such as “Speaker 7” no longer linger in the list.

Tip: if you know how many people speak, choose the number under “How many speakers?”. That is still the most reliable setting.

---

# Transcriber 1.1.0

## What's new in 1.1.0

- **Clearer layout.** The left side is now three numbered steps: *Add audio*, *Speakers*, *Review & export*. A **How it works** button explains everything, and empty transcripts show what to do next.
- **A calmer, more consistent look** in both light and dark mode, still pink and sparkly.
- **Speakers belong to each transcript.** Renaming "Speaker 1" in one interview no longer renames it everywhere.
- **Automatic speaker detection, now built in as an optional add-on.** In step 2 (Speakers), press **Add speaker detection**: a one-time download of about 100 MB, no account needed, then it works offline. Say how many people speak, press **Detect speakers now**, and each paragraph is labelled and split word by word where the speaker changes. **Undo** restores the old labels.
- **The AI tools tab** tells you whether Ollama is ready, and long transcripts are read in full instead of being silently cut.
- **Fixes:** a second microphone recording now continues the timeline; "[BLANK_AUDIO]" no longer appears in text; long uploads are split at quiet moments instead of mid-word; opening the app a second time brings the window back instead of doing nothing.

---

## About Transcriber

Transcriber turns recordings into editable text on your own computer. No account, no cloud, no audio ever leaves your machine.

## How it works, in plain English

Whisper is a free, open-source speech-recognition model: a program trained on a very large amount of speech so it can turn sound into words. It is not a website and it does not “listen” for you in the background. When you record something, Transcriber hands the audio to Whisper running on your own computer and shows you the text.

The window you see is just the interface. A small helper program on your computer connects that window to Whisper and keeps everything on `127.0.0.1`, which means “this computer only”. Nothing is uploaded.

Whisper is good, but not magic. Names, strong accents, background noise and people talking over each other may need a quick correction. All text is editable, and your original audio stays available for playback.

## How recordings are stored, replayed and edited

When you upload a recording or capture the microphone, Transcriber keeps a copy of the audio on your computer in the app's private browser storage. It is saved as a compact 16 kHz mono WAV next to the transcript, so it is still there the next time you open the app. The audio is never uploaded.

Because the audio is stored, a playback bar appears above the transcript:

- Click anywhere on the bar, or drag the dot, to **skip to any point** in the recording.
- The paragraph being spoken is highlighted and scrolled into view, so you can read along.
- Each paragraph's timestamp is clickable: press it to jump the audio to that moment.
- Whisper's word timings are kept too, so the highlight follows individual words inside a long paragraph.
- **Editing works independently of the audio.** Correcting a sentence or renaming a speaker changes only the text; the recording is untouched and both are saved together. Deleting a transcript also deletes its stored audio.

Live "computer audio" sessions are deliberately not stored, so they have no playback bar. The `.md`, `.txt` and `.docx` exports contain the text only, not the audio. Because the audio and transcripts live in the app's browser storage, clearing that site's data or the browser profile will remove them; export important transcripts if you need a permanent copy.

## Will my computer run it?

You do **not** need a gaming PC or a graphics card. A normal laptop from the last several years is enough.

| | Minimum | Comfortable |
| --- | --- | --- |
| System | Windows 10/11 64-bit, macOS 11+, or 64-bit Linux (Ubuntu 22.04 or similar) | Same |
| Processor | 4 CPU cores (Intel/AMD or Apple silicon) | 6 or more cores, or Apple silicon |
| Memory | 8 GB RAM | 16 GB RAM |
| Free disk space | 10 GB (app + 1.6 GB speech model + recordings) | 20 GB |
| Graphics card | Not required | NVIDIA GPU can speed things up; Apple silicon uses its built-in GPU automatically |

**Speed:** a 10-minute recording usually takes a few minutes on a modern laptop. On an older 4-core machine it can take roughly as long as the recording. The first transcription after launch is slower because the model is loading.

**The optional AI assistant** needs more room: about 6.5 GB extra for the runtime and model, and 16 GB of RAM is recommended. Core transcription works without it.

## Which file do I download?

| Your computer | Download |
| --- | --- |
| Windows 10 or 11 (most PCs) | `Transcriber-1.1.0-windows-x64-setup.exe` |
| Apple Mac (Apple silicon or Intel) | `Transcriber-1.1.0-macos-universal.dmg` |
| Linux (most distributions) | `Transcriber-1.1.0-linux-x64.AppImage` |
| Debian / Ubuntu, if you prefer a normal package | `Transcriber-1.1.0-linux-x64.deb` |

The installers are small because the speech engine is downloaded the first time you open the app (see below).

## Windows

1. Download the `.exe` file.
2. Double-click it. Windows may show **“Windows protected your PC”** because this release is not signed with a commercial certificate. Click **More info**, then **Run anyway**.
3. Follow the installer. It creates a Start Menu entry, a desktop shortcut and a normal uninstaller.
4. Open Transcriber from the Start Menu.

The app installs for the current user, so no administrator password is needed.

## macOS

1. Download the `.dmg`. One file works on both Apple silicon and Intel Macs.
2. Open the `.dmg` and drag **Transcriber** into the **Applications** folder.
3. Open Applications and double-click Transcriber.
4. macOS will say it “could not verify” Transcriber, because this free release is not registered with Apple. Click **Done** (not “Move to Bin”). Then open **System Settings → Privacy & Security**, scroll down to the message about Transcriber, click **Open Anyway** and enter your password. You only do this once. (On macOS 14 and older, right-clicking the app and choosing **Open** also works.)
5. macOS 11 or newer is required.

You can remove the app later by dragging it from Applications to the Trash.

## Linux

**AppImage (recommended)**

1. Download the `.AppImage` file.
2. Make it executable: right-click the file → **Properties → Permissions → Allow executing as a program**.
3. Double-click it. If your desktop refuses to launch it, open a terminal once and run `chmod +x Transcriber-1.1.0-linux-x64.AppImage`, then double-click again.

**.deb package**

1. Download the `.deb`.
2. Double-click it and install with your software centre, or run `sudo apt install ./Transcriber-1.1.0-linux-x64.deb`.

## First launch: Whisper setup (required)

Transcriber is only the interface; the actual transcription is done by Whisper, an open-source speech engine.

On the first launch you will see a setup screen with a checkbox that is **already ticked**:

> ☑ Download the Whisper engine and speech model — **required**

Press **Install Whisper**. The app downloads:

- the official whisper.cpp engine for your operating system (a few megabytes), and
- the official `ggml-large-v3-turbo` speech model, about **1.6 GB**.

This happens **once**. After that, the app works offline. If you untick the box the install button stays disabled, because **Transcriber cannot work without Whisper**. Make sure you have about 2 GB of free disk space and an internet connection for this one-time step.

## Optional: local AI assistant

The **AI** tab can summarise a transcript, extract action items and answer questions. It runs on your computer through [Ollama](https://ollama.com) and needs the `qwen2.5:7b` model. The AI tab shows a one-click setup button when the runtime is missing; the download is large (several GB), so it is optional and can be skipped.

On Linux the automatic AI setup is not included in 1.1.0; the AI tab explains this. Core transcription works on all three platforms.

## Speaker separation

Automatic speaker diarization is not included in 1.1.0. It needs a gated Hugging Face model and a personal access token, which cannot be set up without a terminal. The existing manual tools for splitting and renaming speakers are included, and a bundled diarizer is planned for a future release.

## Privacy

- Audio, transcripts and AI requests stay on your computer.
- The only network access is the one-time Whisper download, the optional AI download, and checks when you use the AI tab.
- Transcripts are stored in your browser profile for the app’s local address.

## If something goes wrong

- **“Transcriber cannot work without Whisper”**: reopen the app and complete the setup screen.
- **The browser opens but the status dot is offline**: the Whisper engine is still starting. Wait a few seconds, or restart the app.
- **Downloads fail**: check your connection and free space, then press **Install Whisper** again. Partial downloads are discarded automatically.
- **Windows SmartScreen / macOS warning**: expected for an unsigned release; use the steps above.

Checksums for every file are in `SHA256SUMS.txt` on the release page.
