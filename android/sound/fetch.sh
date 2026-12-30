#!/bin/bash
# The film player's own sound decoder, for what cheap boxes and TVs cannot play (AC3, E-AC3, DTS…):
#   bash android/sound/fetch.sh <NDK>
# The player's makers give it as source only. It is their code (Apache 2.0) around FFmpeg's decoders (LGPL 2.1), as they build it.
set -euo pipefail
ndk="$1"; here="$(cd "$(dirname "$0")" && pwd)"; main="$here/src/main"
work="$(mktemp -d)"; trap 'rm -rf "$work"' EXIT
rm -rf "$here/src"; mkdir -p "$main"
git clone -q --depth 1 --branch 1.4.1 --filter=blob:none --sparse https://github.com/androidx/media "$work/media"
# a tag can be moved, and what is built here goes into the signed app
test "$(git -C "$work/media" rev-parse HEAD)" = c35a9d62baec57118ea898e271ac66819399649b
git -C "$work/media" sparse-checkout set libraries/decoder_ffmpeg/src/main
cp -r "$work/media/libraries/decoder_ffmpeg/src/main/java" "$work/media/libraries/decoder_ffmpeg/src/main/jni" "$main/"
git clone -q --depth 1 --branch n6.0.1 https://github.com/FFmpeg/FFmpeg "$main/jni/ffmpeg"
test "$(git -C "$main/jni/ffmpeg" rev-parse HEAD)" = c41ff724ede7da657762d61097e26fac296c53bf
bash "$main/jni/build_ffmpeg.sh" "$main" "$ndk" linux-x86_64 26 ac3 eac3 dca mlp truehd mp3 aac alac flac vorbis opus
rm -rf "$main/jni/ffmpeg/.git"
for abi in arm64-v8a armeabi-v7a x86; do test -s "$main/jni/ffmpeg/android-libs/$abi/libavcodec.a"; done
touch "$here/src/built"
