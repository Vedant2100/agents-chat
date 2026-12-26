#!/bin/bash
# Builds Agents.app into the folder given (default: next to this script).
set -e
cd "$(dirname "$0")"
OUT="${1:-$PWD}/Agents.app"; TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
A="$TMP/Agents.app/Contents"; mkdir -p "$A/MacOS" "$A/Resources" "$TMP/i.iconset"
swiftc -O -swift-version 5 App.swift main.swift -o "$A/MacOS/Agents" &
for s in 16 32 128 256 512; do
  sips -s format png -z $s $s icon.svg --out "$TMP/i.iconset/icon_${s}x${s}.png" >/dev/null
  sips -s format png -z $((s*2)) $((s*2)) icon.svg --out "$TMP/i.iconset/icon_${s}x${s}@2x.png" >/dev/null
done
iconutil -c icns "$TMP/i.iconset" -o "$A/Resources/icon.icns"
wait $!
cat > "$A/Info.plist" <<'P'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>local.vedant.agents</string>
<key>CFBundleName</key><string>Agents</string>
<key>CFBundleExecutable</key><string>Agents</string>
<key>CFBundleIconFile</key><string>icon</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleShortVersionString</key><string>1.0</string>
<key>LSMinimumSystemVersion</key><string>14.0</string>
<key>NSHighResolutionCapable</key><true/>
<key>NSMicrophoneUsageDescription</key><string>To talk to your agents instead of typing.</string>
<key>NSAppTransportSecurity</key><dict><key>NSAllowsLocalNetworking</key><true/></dict>
</dict></plist>
P
codesign --force -s - "$TMP/Agents.app"
[ -d "$OUT" ] && mv "$OUT" "$TMP/old.app"
mv "$TMP/Agents.app" "$OUT"
echo "Built $OUT"
