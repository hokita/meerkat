#!/bin/sh
set -eu

label=dev.meerkat
root=$(cd "$(dirname "$0")/.." && pwd)
agents="$HOME/Library/LaunchAgents"
plist="$agents/$label.plist"
log="$HOME/Library/Logs/meerkat.log"
node=$( (cd "$root" && volta which node 2>/dev/null) || command -v node)
search_path=/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin
tailnet=$(tailscale ip -4 2>/dev/null | head -n 1 || true)

xml() {
  printf '%s' "$1" | sed -e 's/&/\&amp;/g' -e 's/</\&lt;/g' -e 's/>/\&gt;/g'
}

tailnet_entry=''
if [ -n "$tailnet" ]; then
  tailnet_entry="<key>MEERKAT_TAILNET_HOST</key><string>$(xml "$tailnet")</string>"
fi

(cd "$root" && npm run build)
mkdir -p "$agents" "$(dirname "$log")"
cat >"$plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$label</string>
  <key>ProgramArguments</key>
  <array>
    <string>$(xml "$node")</string>
    <string>$(xml "$root/dist/server/main.js")</string>
  </array>
  <key>WorkingDirectory</key><string>$(xml "$root")</string>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key><string>$(xml "$search_path")</string>
    $tailnet_entry
  </dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>$(xml "$log")</string>
  <key>StandardErrorPath</key><string>$(xml "$log")</string>
</dict>
</plist>
PLIST
plutil -lint "$plist" >/dev/null

domain="gui/$(id -u)"
launchctl bootout "$domain/$label" 2>/dev/null || true
launchctl bootstrap "$domain" "$plist"

echo "Meerkat starts at login: http://localhost:4321"
if [ -n "$tailnet" ]; then
  echo "Read-only on the tailnet: http://$tailnet:4321"
else
  echo "Tailscale has no IPv4 address; phone access is off"
fi
echo "Log: $log"
