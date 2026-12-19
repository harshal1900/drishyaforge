# Fresh-clone acceptance

Independent acceptance of the local integration candidate (see [INTEGRATION_CANDIDATE.md](INTEGRATION_CANDIDATE.md)). Local only: do not push or merge. Use a machine with Node 22.18 or newer and a network connection for `npm ci`.

```bash
git clone --branch integration/candidate-local --single-branch <path to the canonical drishyaforge checkout> ~/df-acceptance
cd ~/df-acceptance
git rev-parse HEAD        # must equal the candidate SHA you were given
git status --short        # must print nothing
```

## 1. Install and static checks

```bash
npm ci                    # downloads dependencies from the lockfile
npm run doctor            # voice model and capture are optional; the fixture below needs neither
npm run typecheck
npm test                  # expect every test to pass; the count is in INTEGRATION_CANDIDATE.md
```

## 2. Chromium layout check

```bash
npm --prefix capture ci   # installs Playwright 1.66.0 (lockfile)
npx --prefix capture playwright install chromium   # only if the browser is not already present (about 150 MB)
NODE_PATH=$PWD/capture/node_modules node --test capture/compare.test.mjs
```

Expect 3 passing shapes: portrait, vertical, landscape.

## 3. Synthetic render, preflight and job record

Small and offline: no voice model, no downloads. Writes only to the ignored `workspace/`.

```bash
node scripts/acceptance-fixture.mjs acc
npm run validate -- episodes/acc
npm run video -- episodes/acc landscape     # about 1 minute; five PASS lines expected
node scripts/preflight.mjs episodes/acc     # "Technical preflight PASS"; creative review stays pending
npm run jobs                                # lists the job as done
npm run jobs -- <job id>                    # state done, four artifacts
```

Check the artifacts yourself: for each entry in the job's `artifacts`, the file at `workspace/<path>` must have the recorded byte size and SHA-256 (`shasum -a 256 <file>`, prefix `sha256:`).

## 4. By eye and ear (not automated)

Open `workspace/outputs/acc/acc-landscape.mp4`: the left picture should show only green over yellow (the right half of a four-colour pattern), the clip should change colour, and the camera should zoom in on the left picture during the second line and back out in the third. Captions only; there is no speech. A person must judge layout, captions and any sound with real episodes before approving; that part is not covered here.

## 5. Report

Record the SHA tested, Node and OS versions, each command's result and anything that differed. Open item: VA-001 and the synchronized-audio listening review are outside this fixture.
