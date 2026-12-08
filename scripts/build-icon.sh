#!/usr/bin/env bash
# src-tauri/icons/AppIcon.icon(Icon Composer 문서)을 src-tauri/icons/Assets.car로 컴파일한다.
# macOS 26부터 Assets.car가 없으면 꺼진 앱 아이콘이 회색 판 위에 작게 그려진다.
# 아이콘 그림을 바꿨을 때만 돌리면 된다. Xcode 26 이상이 필요하다(Command Line Tools에는 actool이 없다).
set -euo pipefail
cd "$(dirname "$0")/.."
export DEVELOPER_DIR="${DEVELOPER_DIR:-/Applications/Xcode.app/Contents/Developer}"
out="$(mktemp -d)"
trap 'rm -rf "$out"' EXIT
# stdin을 닫아 두면 actool이 가끔 죽는다(tauri-apps/tauri#15315).
xcrun actool src-tauri/icons/AppIcon.icon --compile "$out" \
  --output-format human-readable-text --errors --warnings \
  --output-partial-info-plist "$out/partial.plist" \
  --app-icon AppIcon --include-all-app-icons --enable-on-demand-resources NO \
  --target-device mac --minimum-deployment-target 11.0 --platform macosx </dev/null
cp "$out/Assets.car" src-tauri/icons/Assets.car
echo "src-tauri/icons/Assets.car 를 새로 만들었습니다."
