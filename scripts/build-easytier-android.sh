#!/usr/bin/env bash
# Rebuild our arm64 native library from EasyTier 2.7.2 source. macOS, Rust 1.95,
# NDK 28.2, protoc 32 (including the google/protobuf include directory), Git, CMake.
set -eu
root=$(cd "$(dirname "$0")/.." && pwd)
: "${ANDROID_NDK_HOME:=${ANDROID_HOME:-$HOME/Library/Android/sdk}/ndk/28.2.13676358}"
: "${EASYTIER_BUILD_DIR:=$root/modules/mibo-link/android/build/easytier-build}"
mkdir -p "$EASYTIER_BUILD_DIR"
cd "$EASYTIER_BUILD_DIR"
export CARGO_TARGET_DIR="$PWD/target"
if ! test -f EasyTier-2.7.2.tar.gz; then
  curl --proto '=https' --proto-redir '=https' -fsSL --retry 2 https://codeload.github.com/EasyTier/EasyTier/tar.gz/refs/tags/v2.7.2 -o EasyTier-2.7.2.tar.gz
fi
echo "0c8140d17cee4ffdba84b944219fd892f8883b460b01f5d40cd11811691efdc4  EasyTier-2.7.2.tar.gz" | shasum -a 256 -c -
tar xzf EasyTier-2.7.2.tar.gz
cd EasyTier-2.7.2
# Do not send connection diagnostics or peer details to the device system log.
sed -i.bak 's/LevelFilter::Debug/LevelFilter::Off/' easytier-contrib/easytier-android-jni/src/logger.rs
bin="$ANDROID_NDK_HOME/toolchains/llvm/prebuilt/darwin-x86_64/bin"
export BINDGEN_EXTRA_CLANG_ARGS_aarch64_linux_android="-nostdinc -isystem $bin/../sysroot/usr/include/aarch64-linux-android -isystem $bin/../sysroot/usr/include -isystem $bin/../lib/clang/19/include -include stdint.h"
export CC_aarch64_linux_android="$bin/aarch64-linux-android24-clang" CXX_aarch64_linux_android="$bin/aarch64-linux-android24-clang++" AR_aarch64_linux_android="$bin/llvm-ar"
export CARGO_TARGET_AARCH64_LINUX_ANDROID_LINKER="$CC_aarch64_linux_android" CARGO_TARGET_AARCH64_LINUX_ANDROID_RUSTFLAGS="-C link-arg=-Wl,-z,max-page-size=16384"
export CARGO_PROFILE_RELEASE_LTO=false CARGO_PROFILE_RELEASE_OPT_LEVEL=s CARGO_PROFILE_RELEASE_CODEGEN_UNITS=16 CARGO_PROFILE_RELEASE_STRIP=symbols
export CARGO_BUILD_JOBS=${CARGO_BUILD_JOBS:-2}
cargo build --locked -p easytier-android-jni --target aarch64-linux-android --release
dest="$root/modules/mibo-link/android/src/main/jniLibs/arm64-v8a"
mkdir -p "$dest"
cp "$CARGO_TARGET_DIR/aarch64-linux-android/release/libeasytier_android_jni.so" "$dest/"
