---
name: thai-video-editor
description: >-
  Workspace video-editing skill for Thai-Edit AI (`d:\Projects\ttm-creator`).
  Covers assembling mixed source videos and still images into portrait (9:16, 4:5),
  landscape (16:9), or square (1:1) exports with Thai UTF-8 subtitles, BGM ducking,
  and Google Gemini AI planning/transcription via @google/genai.
---

# Thai-Edit AI Video Editing Skill

Use this skill when extending, debugging, or automating video editing workflows in `Thai-Edit AI`.

## Architecture Boundaries

- **Electron Main Process (`electron/`)**: All filesystem access, `ffmpeg-static` / `ffprobe-static` execution (`electron/videoEngine.ts`), API key storage (`electron/settingsStore.ts`), and Google Gemini calls (`electron/aiService.ts`) MUST run in the main process.
- **Renderer (`src/`)**: Pure React + TypeScript UI communicating with main via `window.ttmApi` (`electron/preload.ts`) and local media playback via the `ttm-media://` protocol. Never import Node-only modules (`fs`, `child_process`, `dotenv`, `ffmpeg-static`) into `src/`.

## Video & Image Processing Rules (`electron/videoEngine.ts`)

1. **Always probe before rendering**: Use `probeMediaFile()` to resolve display width/height (accounting for smartphone `rotation` metadata), `hasAudio`, `fps`, and `kind` (`video` vs `image`).
2. **Mixed clips & silent inputs**:
   - Still images use `-loop 1 -t <duration> -i <path>`.
   - If any timeline clip has audio (or BGM is active), silent clips and still images automatically get `anullsrc=channel_layout=stereo:sample_rate=48000,atrim=duration=<dur>` before `concat` or `acrossfade`.
3. **Orientation & Fit Modes**:
   - Targets: `9:16` (`1080x1920`), `16:9` (`1920x1080`), `1:1` (`1080x1080`), `4:5` (`1080x1350`) with `720p` / `1080p` / `4k` tiers.
   - `pad-blur` is the default when combining mixed landscape/portrait clips into a single target orientation.
4. **Thai Subtitles**:
   - Always write `.srt` files as UTF-8, escape Windows paths via `escapeFilterPath()`, use `FontName=Tahoma`, and set a higher `MarginV` (`140`) for `9:16` vertical videos so captions clear social UI overlays.

## Google AI Integration (`electron/aiService.ts`)

- SDK: `@google/genai` (`GoogleGenAI` + `client.interactions.create`). Never use `@google/generative-ai` or deprecated `gemini-1.5-*` / `gemini-2.*` models.
- Planning & Multimodal Vision: `gemini-4-hydrogen` (default), `gemini-4-carbon`, or `gemini-3.5-flash-lite` with `response_format` JSON Schema.
- Thai Speech-to-Text: `gemini-3.5-transcribe` paired with `gemini-4-hydrogen` structured timing cues.

## Verification Checklist

- `npm run typecheck`
- `npm test`
- `npm run build:electron` and `npx vite build`
