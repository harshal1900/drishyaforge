#!/bin/sh
# Usage: sh scripts/bench/run.sh <minutes> [interrupt]   — results in <workspace>/outputs/bench-<n>min/results.jsonl
set -e
n=$1
ws() { node -e "import('./scripts/lib/workspace.mjs').then((w) => console.log(w.ws(process.argv[1])))" "$1"; }
dir=$(ws episodes/bench-${n}min)
out=$(ws outputs/bench-${n}min)
media=$(ws cache/public/episodes/bench-${n}min)
rm -rf "$dir" "$out" "$media"
node scripts/bench/generate.mjs "$n"
mkdir -p "$out"
results=$out/results.jsonl
m() { node scripts/bench/measure.mjs "$@"; }
m "narration+sound, nothing cached" "$results" -- node scripts/chunks.mjs "$dir" portrait --prepare
m "single pass (render, captions, checks)" "$results" -- node scripts/video.mjs "$dir" portrait
if [ "$2" = interrupt ]; then
  m "by scene, killed after 2 scenes" "$results" --stop-after="$out/chunks:2" -- node scripts/chunks.mjs "$dir" portrait
  m "by scene, resumed" "$results" -- node scripts/chunks.mjs "$dir" portrait
else
  m "by scene, nothing cached" "$results" -- node scripts/chunks.mjs "$dir" portrait
fi
cp "$out/chunks/state.json" "$out/state-full.json"
node scripts/bench/verify.mjs "$out/bench-${n}min-portrait.mp4" "$out/bench-${n}min-portrait-joined.mp4" "$out/chunks/state.json" | tee "$out/verify.json"
m "by scene, nothing changed" "$results" -- node scripts/chunks.mjs "$dir" portrait
cp "$out/bench-${n}min-portrait-joined.srt" "$out/before.srt"
# Change one spoken line in the fourth scene, then run again.
node -e 'const fs=require("fs"),f=process.argv[1],e=JSON.parse(fs.readFileSync(f));e.scenes[3].dialogue[2].say="Is that really a place you can visit?";fs.writeFileSync(f,JSON.stringify(e,null,1))' "$dir/episode.json"
m "by scene, one line changed" "$results" -- node scripts/chunks.mjs "$dir" portrait
cp "$out/chunks/state.json" "$out/state-edited.json"
node scripts/check.mjs "$out/bench-${n}min-portrait-joined.mp4" "$out/resolved/project.json" portrait | tee "$out/check-joined.txt"
du -sk "$out/chunks" "$media" "$out/bench-${n}min-portrait.mp4" "$out/bench-${n}min-portrait-joined.mp4" > "$out/storage-kb.txt"
echo BENCH DONE
