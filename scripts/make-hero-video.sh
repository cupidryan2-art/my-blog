#!/usr/bin/env bash
# Turns a source clip into the home hero footage: a seamless loop, lightly graded, in two widths
# plus a poster frame. Development tool only (needs ffmpeg with libx264); the site never runs it.
#
#   bash scripts/make-hero-video.sh <source> <day|dusk> [start-seconds] [loop-seconds]
#
# Writes assets/video/hero-<name>-1920.mp4, -960.mp4 and -poster.jpg. The loop is made by
# crossfading the clip's last FADE seconds into its first ones, so playback never jumps.
set -euo pipefail
src=${1:?source clip}; name=${2:?day or dusk}; start=${3:-0}; loop=${4:-14}
case "$name" in day|dusk) ;; *) echo "name must be day or dusk" >&2; exit 2 ;; esac
cd "$(dirname "$0")/.."
out=assets/video; mkdir -p "$out"
fade=1.5
graph="[0:v]trim=start=${start}:duration=$(echo "$loop + $fade" | bc),setpts=PTS-STARTPTS,fps=25,split[a][b];
[a]trim=start=${fade},setpts=PTS-STARTPTS[main];
[b]trim=duration=${fade},setpts=PTS-STARTPTS[head];
[main][head]xfade=transition=fade:duration=${fade}:offset=$(echo "$loop - $fade" | bc),eq=saturation=0.9:contrast=1.04[loop]"
for width in 1920 960; do
  crf=$([ "$width" = 1920 ] && echo 27 || echo 28)
  ffmpeg -nostdin -loglevel error -y -i "$src" -filter_complex "$graph;[loop]scale=${width}:-2:flags=lanczos[v]" -map '[v]' \
    -an -c:v libx264 -preset slow -crf "$crf" -pix_fmt yuv420p -movflags +faststart "$out/hero-$name-$width.mp4"
done
ffmpeg -nostdin -loglevel error -y -ss 1 -i "$out/hero-$name-1920.mp4" -frames:v 1 -q:v 4 "$out/hero-$name-poster.jpg"
ls -la "$out"/hero-"$name"-*
