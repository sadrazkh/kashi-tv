#!/usr/bin/env bash
# The link for the box, one for each kind of processor, where Gradle packs it: link/build.sh <NDK's folder>
set -euo pipefail
bin="$(echo "$1"/toolchains/llvm/prebuilt/*/bin)"
cd "$(dirname "$0")"
# checklinkname: one of the libraries looks into Go's own net package where Android hides its network cards
build() {
  local out="../android/app/src/main/jniLibs/$1/libkashilink.so"
  mkdir -p "$(dirname "$out")"
  CGO_ENABLED=1 GOOS=android GOARCH="$2" GOARM=7 CC="$bin/$3-clang" go build -trimpath \
    -ldflags '-checklinkname=0 -s -w "-extldflags=-Wl,-z,max-page-size=16384"' -o "$out" .
  ls -l "$out"
}
build arm64-v8a arm64 aarch64-linux-android26
build armeabi-v7a arm armv7a-linux-androideabi26
build x86 386 i686-linux-android26
