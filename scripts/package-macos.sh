#!/bin/bash
# Check the actual Tauri installer before collecting it for distribution.
set -euo pipefail
bundle=${1:?Expected the Tauri bundle directory}
prefix=${2:?Expected an output prefix}
app="$bundle/macos/Vell.app"
images=("$bundle"/dmg/Vell_*.dmg)
[[ ${#images[@]} == 1 && -s "${images[0]}" ]] || { echo 'Expected one Vell DMG.' >&2; exit 1; }
image=${images[0]}
test -x "$app/Contents/MacOS/vell"
test -s "$app/Contents/_CodeSignature/CodeResources"
codesign --verify --deep --strict "$app"
hdiutil verify "$image"

work=$(mktemp -d "${TMPDIR:-/tmp}/vell-dmg.XXXXXXXX")
mounted=false
cleanup() {
  if $mounted; then hdiutil detach "$work/check" -quiet || return 1; fi
  rm -rf "$work"
}
trap cleanup EXIT
mkdir "$work/check"
hdiutil attach -readonly -nobrowse -noautoopen -mountpoint "$work/check" "$image"
mounted=true
test "$(readlink "$work/check/Applications")" = /Applications
codesign --verify --deep --strict "$work/check/Vell.app"
cmp "$app/Contents/MacOS/vell" "$work/check/Vell.app/Contents/MacOS/vell"
hdiutil detach "$work/check"
mounted=false

# The updater and the next release's delta dictionary must match the DMG.
if [[ -n "${VELL_UPDATER_PUBLIC_KEY:-}" ]]; then
  COPYFILE_DISABLE=1 tar -czf "$work/update.tar.gz" -C "$bundle/macos" Vell.app
  mkdir "$work/update"
  tar -xzf "$work/update.tar.gz" -C "$work/update"
  codesign --verify --deep --strict "$work/update/Vell.app"
  cmp "$app/Contents/MacOS/vell" "$work/update/Vell.app/Contents/MacOS/vell"
  mv "$work/update.tar.gz" "$prefix.app.tar.gz"
fi
cp "$image" "$prefix.dmg"
