#!/usr/bin/env bash
set -euo pipefail

echo "Adding Rust Android targets..."
rustup target add aarch64-linux-android armv7-linux-androideabi x86_64-linux-android

echo "Generating app icons..."
npx --yes @tauri-apps/cli@2 icon public/pwa-512x512.png

echo "Initializing Tauri v2 Android project..."
npx --yes @tauri-apps/cli@2 android init --ci

echo "Building debug APK..."
npx --yes @tauri-apps/cli@2 android build --apk --debug --target aarch64

echo "APK output is located under src-tauri/gen/android/app/build/outputs/apk/"
