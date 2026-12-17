#!/bin/sh
# Usage: sh scripts/bench/run.sh <minutes> [interrupt]   — results in episodes/bench-<n>min/out/results.jsonl
set -e
n=$1
dir=episodes/bench-${n}min
rm -rf "$dir" "public/episodes/bench-${n}min"
node scripts/bench/generate.mjs "$n"
mkdir -p "$dir/out"
results=$dir/out/results.jsonl
m() { node scripts/bench/measure.mjs "$@"; }
m "narration+sound, nothing cached" "$results" -- node scripts/chunks.mjs "$dir" portrait --prepare
m "single pass (render, captions, checks)" "$results" -- node scripts/video.mjs "$dir" portrait
if [ "$2" = interrupt ]; then
  m "by scene, killed after 2 scenes" "$results" --stop-after="$dir/out/chunks:2" -- node scripts/chunks.mjs "$dir" portrait
  m "by scene, resumed" "$results" -- node scripts/chunks.mjs "$dir" portrait
else
  m "by scene, nothing cached" "$results" -- node scripts/chunks.mjs "$dir" portrait
fi
cp "$dir/out/chunks/state.json" "$dir/out/state-full.json"
node scripts/bench/verify.mjs "$dir/out/bench-${n}min-portrait.mp4" "$dir/out/bench-${n}min-portrait-joined.mp4" "$dir/out/chunks/state.json" | tee "$dir/out/verify.json"
m "by scene, nothing changed" "$results" -- node scripts/chunks.mjs "$dir" portrait
cp "$dir/out/bench-${n}min-portrait-joined.srt" "$dir/out/before.srt"
# Change one spoken line in the fourth scene, then run again.
node -e 'const fs=require("fs"),f=process.argv[1],e=JSON.parse(fs.readFileSync(f));e.scenes[3].dialogue[2].say="Is that really a place you can visit?";fs.writeFileSync(f,JSON.stringify(e,null,1))' "$dir/episode.json"
m "by scene, one line changed" "$results" -- node scripts/chunks.mjs "$dir" portrait
cp "$dir/out/chunks/state.json" "$dir/out/state-edited.json"
node scripts/check.mjs "$dir/out/bench-${n}min-portrait-joined.mp4" "$dir/out/resolved/project.json" portrait | tee "$dir/out/check-joined.txt"
du -sk "$dir/out/chunks" "public/episodes/bench-${n}min" "$dir/out/bench-${n}min-portrait.mp4" "$dir/out/bench-${n}min-portrait-joined.mp4" > "$dir/out/storage-kb.txt"
echo BENCH DONE
