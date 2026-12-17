# Production efficiency log

Collect only during requested production. No dedicated sessions, extra renders, paid calls or mandatory telemetry. Keep the log in the private episode handover, never in Git. Avoid copying prompts, credentials, raw traces or personal data.

At each stage boundary append one row for the work just performed.

| Stage / revision | Model / version | Input / cache write / cache read / output tokens | Tool requests / results / errors | Repeated reads / tests / renders and reasons | Formats / render seconds | Approval stops | QA outcome |
| --- | --- | --- | --- | --- | --- | --- | --- |

Use runtime counters or differences between consecutive cumulative readings from the same session. Record unavailable fields as unknown. If only session totals exist, record once at session scope. Never add overlapping counters or infer usage from text size.

For an existing complete single-model Claude Code stream-json file, run node tools/benchmark.mjs <private-trace> locally. The offline reader reports final usage and unique tool IDs. Returned errors include denials. It excludes nested agents and does not count commands inside a shell call. Avoid using partial or filtered traces. No trace is required.

Copy outputs/<id>/timing.json values before another render overwrites them. This measures the render loop including subtitles and checks, excluding sound and narration. Record separate wall time if available.

Use the first comparable production observations as a descriptive baseline. Group by stage, duration, formats, model, revision and cache state. Report quality and failures alongside counts. Avoid causal savings claims from unmatched episodes.
