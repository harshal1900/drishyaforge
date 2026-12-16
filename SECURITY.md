# Security

Report a vulnerability privately through GitHub: **Security → Report a vulnerability** on this repository. Please do not open a public issue for it.

Supported: the latest release only. This is alpha software.

## Known advisories (checked 2026-12-16)

The engine (`npm audit` at the root) and the capture add-on report none. The optional voice add-on (`tts/`) reports four high-severity entries in `npm audit`, all caused by two packages inherited through `kokoro-js` 1.2.1 (its newest release), with no compatible fix:

| Package | Why it is there | Exposure here |
| --- | --- | --- |
| `sharp` (libvips) | image support in transformers.js | Narration processes text only; no image is ever decoded. |
| `tar` | used by onnxruntime-node's install script for an optional GPU download | `npm run setup` skips that download, so no archive is extracted with it. |

Use `npm run setup -- --no-voice` to avoid both. Do not use the add-on's libraries to process untrusted images or archives.

Things to know:
- A coding agent runs commands on your computer. Review what it asks to do, and keep its permission prompts on.
- Episode folders, especially `capture.config.mjs` and `demo/`, contain code that runs on your machine. Do not run episodes from people you do not trust.
- Do not put passwords, tokens or personal data in episode files.
