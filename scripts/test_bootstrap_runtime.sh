#!/bin/sh
set -eu
grep -q '^ID=alpine$' /etc/os-release
test "$(id -u)" = 10001
for package in openssl sqlite-libs util-linux; do
    if apk info -e "$package" >/dev/null 2>&1; then
        echo "Unexpected runtime package: $package" >&2
        exit 1
    fi
done
printf '%s\n' 'Application audio verification.' | timeout 40 piper --model /opt/piper/models/en_US-lessac-medium.onnx --output_file /tmp/runtime-test.wav >/tmp/runtime-piper.log 2>&1
timeout 20 opusenc --quiet /tmp/runtime-test.wav /tmp/runtime-encoded.ogg
timeout 20 ffmpeg -hide_banner -loglevel error -i /tmp/runtime-test.wav -ar 16000 -ac 1 -c:a libopus /tmp/runtime-converted.ogg
ffprobe -v error -select_streams a:0 -show_entries stream=codec_name -of default=noprint_wrappers=1:nokey=1 /tmp/runtime-converted.ogg | grep -qx opus
test -s /tmp/runtime-encoded.ogg
echo 'Native non-root runtime, Piper, Opus and FFmpeg checks passed.'
