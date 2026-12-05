#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
command -v xcodegen >/dev/null || { echo "Install XcodeGen first: brew install xcodegen"; exit 1; }
mkdir -p Sources/Assets.xcassets/AppIcon.appiconset
swift MakeIcon.swift ../../jeebha-logo.webp Sources/Assets.xcassets/AppIcon.appiconset/AppIcon.png
printf '%s\n' '{"info":{"author":"xcode","version":1}}' > Sources/Assets.xcassets/Contents.json
printf '%s\n' '{"images":[{"filename":"AppIcon.png","idiom":"universal","platform":"ios","size":"1024x1024"}],"info":{"author":"xcode","version":1}}' > Sources/Assets.xcassets/AppIcon.appiconset/Contents.json
xcodegen generate
