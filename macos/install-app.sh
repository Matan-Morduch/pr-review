#!/bin/zsh
# Builds ~/Applications/Software Factory.app: a small native window around the app, with its own icon, Dock entry and
# menu bar item. The menu bar item shows how many things are blocked on you and tells you about new ones, with no window open.
# Run again after moving the project folder or changing macos/PRReview.swift.
#
# The app opens the server on homebox (override with PR_REVIEW_SERVER_URL=http://127.0.0.1:5199 to use a server on this Mac).
# Only for a local address: the app starts the local server when it is not running. The project lives under ~/Desktop, which macOS
# protects, so the first start asks "Software Factory would like to access files in your Desktop folder".
# Rebuilding changes the app's signature, so macOS may ask again after a rebuild.
set -euo pipefail

HERE="${0:A:h}"
PROJECT="${HERE:h}"
APP="$HOME/Applications/Software Factory.app"
# The app was called PR Review before. It keeps its bundle id, so its window and everything saved in it stay.
OLD_APP="$HOME/Applications/PR Review.app"
BUILD="$(mktemp -d)"
trap 'rm -rf "$BUILD"' EXIT

swiftc -swift-version 5 -O -o "$BUILD/PRReview" "$HERE/PRReview.swift" -framework Cocoa -framework WebKit -framework UserNotifications

swift "$HERE/make-icon.swift" "$PROJECT/public/favicon.svg" "$BUILD/icon.png"
mkdir "$BUILD/AppIcon.iconset"
for size in 16 32 128 256 512; do
  sips -z $size $size "$BUILD/icon.png" --out "$BUILD/AppIcon.iconset/icon_${size}x${size}.png" >/dev/null
  double=$((size * 2))
  sips -z $double $double "$BUILD/icon.png" --out "$BUILD/AppIcon.iconset/icon_${size}x${size}@2x.png" >/dev/null
done
iconutil -c icns "$BUILD/AppIcon.iconset" -o "$BUILD/AppIcon.icns"

rm -rf "$APP" "$OLD_APP"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"
cp "$BUILD/PRReview" "$APP/Contents/MacOS/PRReview"
cp "$BUILD/AppIcon.icns" "$APP/Contents/Resources/AppIcon.icns"

cat > "$APP/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>Software Factory</string>
  <key>CFBundleDisplayName</key><string>Software Factory</string>
  <key>CFBundleIdentifier</key><string>local.pr-review.app</string>
  <key>CFBundleExecutable</key><string>PRReview</string>
  <key>CFBundleIconFile</key><string>AppIcon</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleVersion</key><string>6</string>
  <key>CFBundleShortVersionString</key><string>1.0</string>
  <key>LSMinimumSystemVersion</key><string>13.0</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>NSDesktopFolderUsageDescription</key><string>Software Factory starts its local server from the project folder on your Desktop.</string>
  <key>NSAppTransportSecurity</key>
  <dict><key>NSAllowsLocalNetworking</key><true/></dict>
  <key>PRProjectPath</key><string>$PROJECT</string>
  <key>PRServerURL</key><string>${PR_REVIEW_SERVER_URL:-http://homebox:5199}</string>
</dict>
</plist>
PLIST

codesign --force --sign - "$APP" >/dev/null
/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f "$APP"
echo "Installed $APP"
