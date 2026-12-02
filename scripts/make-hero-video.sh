#!/usr/bin/env bash
# Turns a source clip into the home hero footage: a seamless loop, lightly graded, in two widths
# plus a poster frame. Development tool only (needs ffmpeg with libx264, and bc); the site never runs it.
#
#   bash scripts/make-hero-video.sh <source> <day|dusk> [start-seconds] [loop-seconds]
#
# Writes assets/video/hero-<name>-1920.mp4, -960.mp4 and -poster.jpg. The loop is made by
# crossfading the clip's last FADE (1.6) seconds into its first ones, so playback never jumps.
#
# Sizes are set by two-pass encoding to a target bitrate rather than by CRF: sunlit water is so busy
# that a CRF large enough to keep it small is unpredictable from clip to clip. At 14 s the defaults
# give about 3.8 MB (1920) and 1.7 MB (960); the hard limit is Cloudflare Pages' 25 MiB per file.
#   HERO_RATE_1920 / HERO_RATE_960  target bitrates (default 2200k / 1000k)
#   HERO_BLUR  Gaussian sigma in 1920-wide pixels (default 0). A light softening (1-2) keeps glitter
#              from turning into blocks at these rates; the footage sits under a veil anyway.
set -euo pipefail
src=${1:?source clip}; name=${2:?day or dusk}; start=${3:-0}; loop=${4:-14}
case "$name" in day|dusk) ;; *) echo "name must be day or dusk" >&2; exit 2 ;; esac
src=$(cd "$(dirname "$src")" && pwd)/$(basename "$src")
cd "$(dirname "$0")/.."
out=assets/video; mkdir -p "$out"
# 1.6 s is a whole number of 25 fps frames (40). A fade that isn't (1.5 s = 37.5 frames) leaves the
# crossfade one frame short, and the last frame repeats: a visible hitch at every loop. For the same
# reason the frame rate is fixed before trimming, so start and length are counted in whole frames.
fade=1.6
blur=${HERO_BLUR:-0}
soften=$([ "$blur" = 0 ] && echo "" || echo ",gblur=sigma=${blur}")
graph="[0:v]fps=25,trim=start=${start}:duration=$(echo "$loop + $fade" | bc),setpts=PTS-STARTPTS,split[a][b];
[a]trim=start=${fade},setpts=PTS-STARTPTS[main];
[b]trim=duration=${fade},setpts=PTS-STARTPTS[head];
[main][head]xfade=transition=fade:duration=${fade}:offset=$(echo "$loop - $fade" | bc),eq=saturation=0.9:contrast=1.04,scale=1920:-2:flags=lanczos${soften}[loop]"
logs=$(mktemp -d); trap 'rm -rf "$logs"' EXIT
x264=(-c:v libx264 -preset slower -x264-params aq-mode=3:deblock=1,1)
for width in 1920 960; do
  rate=$([ "$width" = 1920 ] && echo "${HERO_RATE_1920:-2200k}" || echo "${HERO_RATE_960:-1000k}")
  vf="$graph;[loop]scale=${width}:-2:flags=lanczos[v]"
  ffmpeg -nostdin -loglevel error -y -i "$src" -filter_complex "$vf" -map '[v]' -an "${x264[@]}" -b:v "$rate" \
    -pass 1 -passlogfile "$logs/$width" -f null /dev/null
  ffmpeg -nostdin -loglevel error -y -i "$src" -filter_complex "$vf" -map '[v]' -an "${x264[@]}" -b:v "$rate" \
    -pass 2 -passlogfile "$logs/$width" -pix_fmt yuv420p -movflags +faststart "$out/hero-$name-$width.mp4"
done
# The poster comes from the graded loop itself (frame 25 = 1 s in), not from the compressed file.
ffmpeg -nostdin -loglevel error -y -i "$src" -filter_complex "$graph;[loop]select='eq(n\,25)'[p]" -map '[p]' \
  -frames:v 1 -q:v 4 "$out/hero-$name-poster.jpg"
ls -la "$out"/hero-"$name"-*
