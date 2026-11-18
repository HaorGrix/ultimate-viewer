#!/bin/bash
# Builds the small test videos in test/fixtures/video with ffmpeg. The videos are committed, so ffmpeg is needed only to
# change them. Every video is 6 seconds, 256x144, 25 frames per second, with a keyframe every second unless said otherwise.
set -euo pipefail
cd "$(dirname "$0")/../test/fixtures/video"
F="ffmpeg -hide_banner -loglevel error -y"
V="-f lavfi -i testsrc2=size=256x144:rate=25"
A="-f lavfi -i sine=frequency=440:sample_rate=44100"
X="-c:v libx264 -preset veryfast -g 25 -keyint_min 25 -sc_threshold 0 -bf 2 -b:v 80k -pix_fmt yuv420p"
AC="-c:a aac -b:a 40k"

$F $V $A -t 6 $X $AC -movflags +faststart h264-aac.mp4
$F $V $A -t 6 $X $AC moov-at-end.mp4
# A second clip made the same way (to be joined with h264-aac.mp4), and one made with other settings (it cannot be joined).
$F $V -f lavfi -i sine=frequency=880:sample_rate=44100 -vf negate -t 4 $X $AC -movflags +faststart second-clip.mp4
$F -f lavfi -i smptebars=size=256x144:rate=25 -f lavfi -i sine=frequency=880:sample_rate=44100 -t 4 $X $AC -movflags +faststart other-settings.mp4
$F $V -t 6 $X -an no-audio.mp4
$F $V $A -t 6 $X $AC -f mov clip.mov
$F $V $A -t 6 -c:v libx265 -preset veryfast -x265-params "keyint=25:min-keyint=25:bframes=2:log-level=error" -tag:v hvc1 -b:v 80k -pix_fmt yuv420p $AC hevc-aac.mp4
$F $A -t 6 -c:a aac -b:a 40k audio-only.m4a
$F $V $A -t 6 -c:v libx264 -preset veryfast -g 25 -keyint_min 25 -sc_threshold 0 -bf 2 -x264-params open-gop=1 -b:v 80k -pix_fmt yuv420p $AC open-gop.mp4
$F -display_rotation 90 -i h264-aac.mp4 -c copy rotated-90.mp4
$F $V $A -t 6 $X $AC -movflags frag_keyframe+empty_moov+default_base_moof fragmented.mp4
$F $V $A -t 6 -c:v libx264 -preset veryfast -g 60 -keyint_min 60 -sc_threshold 0 -bf 0 -b:v 80k -pix_fmt yuv420p $AC no-bframes-long-gop.mp4
$F $V -f lavfi -i "sine=frequency=330:sample_rate=48000" -t 6 $X -c:a aac -b:a 40k -metadata title="Test clip" -metadata location="+23.8103+090.4125/" -movflags +faststart metadata.mp4
ls -la | awk 'NR>3 {print $5, $9}'

# WebM and Matroska files: VP9 + Opus in WebM, H.264 (with B-frames) + AAC in Matroska, sound only, and one with VP8 and Opus.
$F $V $A -t 6 -c:v libvpx-vp9 -b:v 80k -g 25 -keyint_min 25 -row-mt 0 -deadline realtime -cpu-used 8 -pix_fmt yuv420p -c:a libopus -b:a 32k vp9-opus.webm
$F $V $A -t 6 $X $AC h264-aac.mkv
$F $A -t 6 -c:a libopus -b:a 32k opus-only.webm
$F $V $A -t 6 -c:v libvpx -b:v 80k -g 25 -keyint_min 25 -deadline realtime -cpu-used 8 -pix_fmt yuv420p -c:a libopus -b:a 32k vp8-opus.mkv
# One cluster for the whole video, so a keyframe sits in the middle of a cluster (the time stamps of the first cluster of a cut are rewritten).
$F $V $A -t 6 $X $AC -cluster_time_limit 100000 -cluster_size_limit 8000000 long-cluster.mkv
$F $V $A -t 6 -c:v libvpx-vp9 -b:v 80k -g 25 -keyint_min 25 -row-mt 0 -deadline realtime -cpu-used 8 -pix_fmt yuv420p -c:a libopus -b:a 32k -cluster_time_limit 100000 -cluster_size_limit 8000000 long-cluster.webm
