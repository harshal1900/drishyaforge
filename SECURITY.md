# Security

Report a vulnerability privately through GitHub: **Security → Report a vulnerability** on this repository. Please do not open a public issue for it.

Supported: the latest release only. This is alpha software.

## Known advisories

The optional voice add-on (`tts/`) reported four high-severity `npm audit` entries through `kokoro-js` 1.2.1, caused by `sharp` and `tar` (checked 2026-12-23). The lockfile now overrides both to patched versions, **but this is not verified**: nothing has been installed or run with them. Treat the finding as open until the steps in [docs/VA-001.md](docs/VA-001.md) pass. Until then `npm run setup -- --no-voice` is the safe choice, and the add-on's libraries must not process untrusted images or archives.

Things to know:
- A coding agent runs commands on your computer. Review what it asks to do, and keep its permission prompts on.
- Episode folders, especially `capture.config.mjs` and `demo/`, contain code that runs on your machine. Do not run episodes from people you do not trust.
- Do not put passwords, tokens or personal data in episode files.
