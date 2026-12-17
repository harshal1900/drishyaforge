# Production workflow

One workflow for every agent and topic. Do the routine steps without asking. Stop only at the two **checkpoints** and for real blockers (missing tool, unverifiable central claim, licence problem, paid service).

If the person says "just make it" or you are running unattended, do not stop: take sensible choices and list them in the final summary.


Your work is in the ignored workspace (default `workspace/`, see docs/WORKSPACE.md): `episodes/<id>/`, `history/` and `preferences/` below mean folders inside it, and finished files are in `outputs/<id>/`.

## 0. Prepare
- `npm run doctor`.
- Read `preferences/preferences.md` and `preferences/lessons.md` if present (start them from `docs/templates/`).

## 1. Topic
- `npm run history -- check "<topic>"`. If something similar exists, tell them and agree a different angle.
- `npm run new -- <short-id> "<subject>"` creates `workspace/episodes/<short-id>/`.
- Fill in `project.json`: audience, language, target length, platforms, style. Infer what they did not say.

## 2. Research
- Prefer primary and official sources. Read each page; do not rely on search snippets or memory.
- Record every source in `sources.json` with the claims it supports and the date you read it.
- Drop any claim you cannot support.

## 3. Script and storyboard
- One idea per view. Open with the question or payoff, end with one takeaway.
- About 2.6 spoken words per second. Short sentences.
- Write `episode.json` (see `docs/EPISODE_FORMAT.md`). Put difficult words in `voice.pronunciations` in `project.json`.
- `npm run validate -- episodes/<id>`.

**Checkpoint 1:** show the title, a short storyboard table (time, what is said, what is seen) and the sources. Wait for approval or changes.

## 4. Visual assets
- Prefer the built-in views. For pictures, create your own SVG files in `episodes/<id>/assets/`. Use someone else's image only if its licence allows it, and record it in `sources.json`.
- For software tutorials, you may build a small demo app in `episodes/<id>/demo/` and capture it with `npm run capture` (see `capture/README.md`). Label simulated behaviour with a scene `badge`.

## 5. Render
- `npm run video -- episodes/<id>` records narration, makes sound, renders every format, writes subtitles and runs checks.

## 6. Quality check and correct
- Fix every FAIL and layout error, then render again.
- Extract frames from each format (`npm run stills -- <video.mp4> outputs/<id>/frames 2 10 20 …`, at least one per view) and look at them: overlap, clipping, small text, wrong facts, empty space.
- Check the script against `sources.json` once more.

**Checkpoint 2:** give them the video files and ask them to watch with sound. Apply their changes.

## 7. Thumbnails
- Fill in `thumbnails.json`, then `npm run thumbnails -- episodes/<id>`. Look at the images.

## 8. Publication package
- `publish/youtube.md`: searchable title, description (what they learn, chapters, sources), tags, pinned comment.
- `publish/linkedin.md`: post with a strong first line and 3–5 hashtags; first comment with sources.
- `npm run validate -- episodes/<id> --publish`.
- They upload and post. You do not.

## 9. Remember
- `npm run history -- add episodes/<id> produced` (later `published`).
- Add preferences they expressed to `preferences/preferences.md`, and problems you solved to `preferences/lessons.md`.
- Report: files made, checks passed, what was not checked, sources.

## Other kinds of video

For genres, character stories, music and previews, see [../docs/CREATIVE.md](../docs/CREATIVE.md). Show the contact sheet (`npm run preview`) before a full render. Add music only when the person asks.
