# How to use videos

One short video for each flow in Settings › How to use. A script walks the app in a sandbox with made-up data, a computer voice reads the steps, and the same text is burned in as captions.

## Record

```bash
VIDEO_VOICE_DIR=~/software-factory-voice npm run video -- review
```

Writes `review.mp4` and `review.srt` to `tools/videos/out` (not in git), or to `VIDEO_OUT`. Two recordings at the same time need their own `VIDEO_PORT`.

## Where things are

- The spoken text is `steps` of the flow in `src/help/howToUse.ts`. Change it there; the video and the page stay the same.
- `flows/<flow id>.mjs` says what happens on screen during each step: one entry in `steps` for each spoken step, `{}` when nothing moves. `prepare(dir)` can change the made-up data before the app starts.
- `record.mjs` gives a script: `to` (move the pointer), `click`, `type`, `zoom(1.5, await area(locator))` and `zoom()` to go back, `place` (scroll something to a height), `wait`.
- After you upload a video to YouTube (Unlisted), put its link in `VIDEO_LINKS` in `src/help/howToUse.ts`.

## The voice, once per machine

Needs `ffmpeg`. The voice is Kokoro (Apache 2.0), voice `af_heart`. It runs on your machine; no text leaves it.

```bash
mkdir -p ~/software-factory-voice && cd ~/software-factory-voice
python3 -m venv v && v/bin/pip install kokoro-onnx soundfile
curl -L -o kokoro.onnx https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/kokoro-v1.0.onnx
curl -L -o voices.bin https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/voices-v1.0.bin
```
