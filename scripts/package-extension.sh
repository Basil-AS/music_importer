#!/usr/bin/env bash
# Package the local Chromium extension and macOS helper from the same checked bundle.
set -euo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
node "$repo_root/scripts/build-extension-app.mjs" --check
version="$(node -e 'const fs = require("node:fs"); const v = JSON.parse(fs.readFileSync(process.argv[1], "utf8")).version; if (!/^\d+\.\d+\.\d+$/.test(v)) process.exit(1); console.log(v);' "$repo_root/chrome-extension/manifest.json")"
out_dir="$repo_root/distribution"
archive="music-importer-$version.zip"
mac_archive="music-importer-$version-macos.zip"
work_dir="$(mktemp -d)"
trap 'rm -rf "$work_dir"' EXIT
mkdir -p "$out_dir"
rm -f "$out_dir/$archive" "$out_dir/$mac_archive"
# A root manifest works for unpacked installs as well as future store submission.
(cd "$repo_root/chrome-extension" && zip -qXr "$out_dir/$archive" . -x '*.DS_Store' 'INSTALL.txt')
cp -R "$repo_root/chrome-extension" "$work_dir/chrome-extension"
cp "$repo_root/INSTALL-MACOS.command" "$work_dir/"
chmod +x "$work_dir/INSTALL-MACOS.command"
(cd "$work_dir" && zip -qXr "$out_dir/$mac_archive" chrome-extension INSTALL-MACOS.command -x '*.DS_Store')
(cd "$out_dir" && {
  unzip -tq "$archive"
  unzip -tq "$mac_archive"
  if command -v sha256sum >/dev/null; then sha256sum "$archive" "$mac_archive"; else shasum -a 256 "$archive" "$mac_archive"; fi > SHA256SUMS.txt
})
printf 'Built %s and %s\n' "$out_dir/$archive" "$out_dir/$mac_archive"
