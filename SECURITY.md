# Security

Report a vulnerability privately through GitHub: **Security → Report a vulnerability** on this repository. Please do not open a public issue for it.

Supported: the latest release only. This is alpha software.

## Known advisories

The optional voice add-on (`tts/`) had four high-severity `npm audit` entries through `kokoro-js` 1.2.1, caused by `sharp` and `tar`. The lockfile overrides both to patched versions (see [docs/VA-001.md](docs/VA-001.md)):

- **Verified:** `npm audit` reports 0 vulnerabilities for all four lockfiles (2026-12-24), and the add-on installs and imports with the patched versions (locally on macOS; CI repeats it on Linux, macOS and Windows).
- **Not verified:** that speech synthesised with the patched versions is correct. That waits for acceptance testing, and the finding stays open until then.

Both overrides are outside the versions upstream declares. An older install keeps the affected libraries until `npm ci --prefix tts`. Use `npm run setup -- --no-voice` if you want no unverified part.

Things to know:
- Remote and hosted use has had no independent security audit. Read [the threat model](docs/THREAT_MODEL.md) first. No malware scanner ships.
- A coding agent runs commands on your computer. Review what it asks to do, and keep its permission prompts on.
- Episode folders, especially `capture.config.mjs` and `demo/`, contain code that runs on your machine. Do not run episodes from people you do not trust.
- Do not put passwords, tokens or personal data in episode files.
