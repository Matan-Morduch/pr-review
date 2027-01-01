#!/bin/zsh
# Builds ~/Applications/Software Factory.app: a small native window around the app, with its own icon, Dock entry and
# menu bar item. The menu bar item shows how many things are blocked on you and tells you about new ones, with no window open.
# Run again after moving the project folder or changing a Swift file in macos/.
#
# The address it opens: PR_REVIEW_SERVER_URL, else the one the app that is there now opens, else http://127.0.0.1:5199.
# ./install runs this too, with PR_REVIEW_APP_NAME for a second copy and PR_REVIEW_APP_SERVICE=1: then something else keeps the
# server running (a LaunchAgent, or a VM behind an ssh tunnel), and the app only waits for it.
# Without that, and only for a local address, the app starts the local server when it is not running. A project under ~/Desktop is
# protected by macOS, so the first start asks "Software Factory would like to access files in your Desktop folder".
# Rebuilding changes the app's signature, so macOS may ask again after a rebuild.
set -euo pipefail

HERE="${0:A:h}"
PROJECT="${HERE:h}"
COPY="${PR_REVIEW_APP_NAME:-}"
[[ "$COPY" =~ '^[a-z0-9-]*$' ]] || { echo "PR_REVIEW_APP_NAME may hold small letters, digits and - only" >&2; exit 1 }
NAME="Software Factory${COPY:+ $COPY}"
APP="$HOME/Applications/$NAME.app"
# The app was called PR Review before. It keeps its bundle id, so its window and everything saved in it stay.
OLD_APP="$HOME/Applications/PR Review.app"
now() { plutil -extract "$1" raw "$APP/Contents/Info.plist" 2>/dev/null || true }
OPENS_NOW="$(now PRServerURL)"
[[ "$OPENS_NOW" == http* ]] || OPENS_NOW=""
SERVER="${PR_REVIEW_SERVER_URL:-${OPENS_NOW:-http://127.0.0.1:5199}}"
SERVICE=false
if [ -n "${PR_REVIEW_APP_SERVICE:-}" ] || { [ -z "${PR_REVIEW_SERVER_URL:-}" ] && [ "$(now PRServerIsService)" = true ]; }; then SERVICE=true; fi
BUILD="$(mktemp -d)"
trap 'rm -rf "$BUILD"' EXIT

# Of several files, Swift runs the top-level code only of one called main.swift.
cp "$HERE/PRReview.swift" "$BUILD/main.swift"
swiftc -swift-version 5 -O -o "$BUILD/PRReview" "$BUILD/main.swift" "$HERE/ServerWatch.swift" -framework Cocoa -framework WebKit -framework UserNotifications

swift "$HERE/make-icon.swift" "$PROJECT/public/favicon.svg" "$BUILD/icon.png"
mkdir "$BUILD/AppIcon.iconset"
for size in 16 32 128 256 512; do
  sips -z $size $size "$BUILD/icon.png" --out "$BUILD/AppIcon.iconset/icon_${size}x${size}.png" >/dev/null
  double=$((size * 2))
  sips -z $double $double "$BUILD/icon.png" --out "$BUILD/AppIcon.iconset/icon_${size}x${size}@2x.png" >/dev/null
done
iconutil -c icns "$BUILD/AppIcon.iconset" -o "$BUILD/AppIcon.icns"

rm -rf "$APP"
[ -n "$COPY" ] || rm -rf "$OLD_APP"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"
cp "$BUILD/PRReview" "$APP/Contents/MacOS/PRReview"
cp "$BUILD/AppIcon.icns" "$APP/Contents/Resources/AppIcon.icns"

cat > "$APP/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>$NAME</string>
  <key>CFBundleDisplayName</key><string>$NAME</string>
  <key>CFBundleIdentifier</key><string>local.pr-review.app${COPY:+.$COPY}</string>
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
  <key>PRServerURL</key><string>$SERVER</string>
  <key>PRServerIsService</key><$SERVICE/>
</dict>
</plist>
PLIST

codesign --force --sign - "$APP" >/dev/null
${LSREGISTER:-/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister} -f "$APP"
echo "Installed $APP. It opens $SERVER"
