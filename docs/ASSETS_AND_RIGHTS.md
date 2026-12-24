# Assets and rights

Code: `engine/assets/`. Order of preference: your own files, then the local catalog, then online discovery you switch on, then optional generation.

## Rights records

| Field | Meaning |
| --- | --- |
| `license`, `version` | `CC0`, `PDM`, `CC-BY`, `CC-BY-SA`, `CC-BY-NC`, `CC-BY-ND`, `CC-BY-NC-SA`, `CC-BY-NC-ND` (CC versions 1.0 to 4.0), `OWNED`, or `CUSTOM` with `terms {commercial, modify, redistribute, attributionRequired}` |
| `sourcePage`, `provider`, `itemId`, `creator`, `title` | where it came from |
| `evidence {url or note, checkedAt, method}` | what shows the licence, and when it was looked at |
| `attribution`, `modifications[]`, `limitations[]` | credit line, changes made, conditions |
| `hash`, `type`, `width`, `height`, `duration` | which file it is |
| `expiresAt` | when the licence ends; after it the item is refused |
| `voiceType` | `synthetic`, `cloned` or `user` (a real person's own voice), for speech |

A record is a claim with evidence, not proof, and this is not legal advice.

## Checks

`checkRights(rights, {commercial, modify, redistribute})` returns `{ok, problems, obligations}`. Each intent defaults to `true`. It refuses missing or unverified rights, unknown licences or versions, missing evidence, non-commercial terms for commercial use, no-derivatives terms for edits (and for any audio set to video), and attribution licences with nobody to credit. ShareAlike and attribution appear as obligations.

`creditsFor(doc)` returns credit lines for the assets the timeline uses and lists those whose rights are unknown in `unverified`. An export should not be published while that list is not empty.

## Catalog and search

`openCatalog(dir)` keeps `catalog.json`, deduplicated by content hash or provider item id. `searchAssets(query, {catalog, providers, intent, allowNetwork})` searches the catalog first and returns refused items separately with reasons.

Every import into a project is also kept in the catalogue with a copy of the file, once per content. `df catalog` searches and (for a person) removes or purges expired items; `df catalogAdd`, `POST projects/:id/catalog` and `catalog_add` import one again with its recorded rights. Hosted tenants have no shared catalogue.

## Final rights report

`df deliverable`, `GET projects/:id/deliverable` and `deliverable_report` judge every asset, character rig and narration voice the video uses, with credits and obligations. A final render refuses what is blocked and writes `rights-report.json`, `obligations.txt` and `credits.txt`. Lines recorded during a render are judged then.

A rig needs a `rights` record, or a `license` of own work or CC0; otherwise a person confirms it as `rig:<id>`. A service voice without stated terms is confirmed as `voice:<provider>:<voice>`.

A voice marked `cloned` or `user` (in an asset's rights, or listed in `DRISHYAFORGE_PERSONAL_VOICES`) needs a consent that a person records with `df voiceConsent` or `POST projects/:id/voice-consents`; no agent tool can, and a confirmation does not replace it. The mark is a declaration: nothing detects a cloned voice.

## Online discovery: Openverse

**Unverified:** written from the public API documentation from memory and never run. It needs no key, covers images and audio, and is off unless `allowNetwork: true` comes from a person's choice. Results are marked as reported by Openverse; confirm the licence on the item's page. Check the service's current terms and limits first.

Fetching (`engine/assets/net.mjs`) is https only, to allowlisted hosts (API, Wikimedia uploads, Flickr static), refuses private and local addresses on each redirect, connects to the checked address, and limits size and content type. Downloads go to a staging folder; import them with the engine so the content is probed.

Not used: scraping streaming pages, or anything behind sign-in. A SoundCloud or similar track is usable only if its own licence allows copying, synchronisation with video and your distribution; record that as `CUSTOM` with evidence.

## Generation

`engine/assets/generate.mjs` is a contract only; no provider is included. An adapter declares what it can make, estimates cost, and runs asynchronously. A person enables it, and approves any paid, remote or non-free request with a maximum amount.

## Not verified

`test/assets.test.mjs` has not been run and no request has been sent to any service. To verify later: run it, then, with permission to use the network, make one Openverse search and one download and compare the fields with the live API.

## The same file declared twice

Importing bytes a project or the catalogue already has never loosens their record. Restrictions, consent, limitations and the earliest end date are all kept; licences that cannot be ordered become custom terms that allow only what both allow. Only a person's correction relaxes a record.

## Upload checks

An upload must have an accepted extension, a declared content type that is absent, generic or matching, and bytes whose signature fits the extension. An installation can add its own malware or moderation check as `createEngine({deps: {scan}})`; `scan(file, {projectId, name, kind, origin})` answers `{allowed, reason?}`, and anything but a clear yes refuses the file. **No scanner ships, and by default nothing is scanned.**

`DRISHYAFORGE_SCAN=clamav` checks imports with a `clamscan` you already have (on `PATH`, or `DRISHYAFORGE_CLAMSCAN`); without one they are not scanned. `strict` refuses every import that `clamscan` has not reported clean, including when it is absent or fails, and files over 2 GB. The provider status reports which of these is in force. A `deps.scan` of your own replaces it. Nothing is installed or updated, and this has not been run against a real ClamAV.

Fonts are parsed at import (restricted embedding is refused), and a `.json` sprite atlas must fit an image already in the project. A refused file is kept in the project's `quarantine/` folder (at most 20 files, 512 MB), listed by `df quarantine`. Uploads for remote or hosted clients are refused unless a scanner clears them, whatever `DRISHYAFORGE_SCAN` says. `df quarantine <project>` lists what is kept; a person can inspect one (`--inspect <id>`), delete (`--purge [id]`) or release it (`--release <id> rights.json`, only when a malware scanner is there and the whole import passes again).

## SVG

`engine/assets/svg.mjs` parses an SVG with a small reader that knows no DTD or custom entities, keeps an allowlist of shape, text, gradient, clip and `use` elements, and rewrites the file; the project stores only that rewrite. Scripts, `foreignObject`, event handlers, `<style>` sheets, filters, patterns, masks, images, links and any address outside the file are refused, and size, depth, element count and `use` expansion are bounded. Editor metadata is dropped. Drawings that rely on a `<style>` sheet must be exported with presentation attributes. The browser upload endpoint still does not take SVG; import by file path. Rendering an imported SVG has not been checked.
