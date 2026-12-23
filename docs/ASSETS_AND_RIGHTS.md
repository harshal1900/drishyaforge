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

A record is a claim with evidence, not proof, and this is not legal advice.

## Checks

`checkRights(rights, {commercial, modify, redistribute})` returns `{ok, problems, obligations}`. Each intent defaults to `true`. It refuses missing or unverified rights, unknown licences or versions, missing evidence, non-commercial terms for commercial use, no-derivatives terms for edits (and for any audio set to video), and attribution licences with nobody to credit. ShareAlike and attribution appear as obligations.

`creditsFor(doc)` returns credit lines for the assets the timeline uses and lists those whose rights are unknown in `unverified`. An export should not be published while that list is not empty.

## Catalog and search

`openCatalog(dir)` keeps `catalog.json`, deduplicated by content hash or provider item id. `searchAssets(query, {catalog, providers, intent, allowNetwork})` searches the catalog first and returns refused items separately with reasons.

## Online discovery: Openverse

**Unverified:** written from the public API documentation from memory and never run. It needs no key, covers images and audio, and is off unless `allowNetwork: true` comes from a person's choice. Results are marked as reported by Openverse; confirm the licence on the item's page. Check the service's current terms and limits first.

Fetching (`engine/assets/net.mjs`) is https only, to allowlisted hosts (API, Wikimedia uploads, Flickr static), refuses private and local addresses on each redirect, connects to the checked address, and limits size and content type. Downloads go to a staging folder; import them with the engine so the content is probed.

Not used: scraping streaming pages, or anything behind sign-in. A SoundCloud or similar track is usable only if its own licence allows copying, synchronisation with video and your distribution; record that as `CUSTOM` with evidence.

## Generation

`engine/assets/generate.mjs` is a contract only; no provider is included. An adapter declares what it can make, estimates cost, and runs asynchronously. A person enables it, and approves any paid, remote or non-free request with a maximum amount.

## Not verified

`test/assets.test.mjs` has not been run and no request has been sent to any service. To verify later: run it, then, with permission to use the network, make one Openverse search and one download and compare the fields with the live API.

## Upload checks

An upload must have an accepted extension, a declared content type that is absent, generic or matching, and bytes whose signature fits the extension. An installation can add its own malware or moderation check as `createEngine({deps: {scan}})`; `scan(file, {projectId, name, kind, origin})` answers `{allowed, reason?}`, and anything but a clear yes refuses the file. **No scanner ships, and by default nothing is scanned.**

`DRISHYAFORGE_SCAN=clamav` checks imports with a `clamscan` you already have (on `PATH`, or `DRISHYAFORGE_CLAMSCAN`); without one they are not scanned. `strict` refuses every import that `clamscan` has not reported clean, including when it is absent or fails, and files over 2 GB. The provider status reports which of these is in force. A `deps.scan` of your own replaces it. Nothing is installed or updated, and this has not been run against a real ClamAV.

## SVG

`engine/assets/svg.mjs` parses an SVG with a small reader that knows no DTD or custom entities, keeps an allowlist of shape, text, gradient, clip and `use` elements, and rewrites the file; the project stores only that rewrite. Scripts, `foreignObject`, event handlers, `<style>` sheets, filters, patterns, masks, images, links and any address outside the file are refused, and size, depth, element count and `use` expansion are bounded. Editor metadata is dropped. Drawings that rely on a `<style>` sheet must be exported with presentation attributes. The browser upload endpoint still does not take SVG; import by file path. Rendering an imported SVG has not been checked.
