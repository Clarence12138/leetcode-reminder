#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SOURCE_DIR="$ROOT_DIR/store-assets/source"
ICON_DIR="$ROOT_DIR/public/icons"

find_chrome() {
  if [[ -n "${CHROME_BIN:-}" && -x "${CHROME_BIN}" ]]; then
    printf '%s\n' "$CHROME_BIN"
    return 0
  fi

  local cft_candidate=""
  if [[ -d "$HOME/.cache/chrome-for-testing" ]]; then
    cft_candidate="$(find "$HOME/.cache/chrome-for-testing" -type f -name 'Google Chrome for Testing' -perm -111 2>/dev/null | sort -V | tail -n 1 || true)"
    if [[ -n "$cft_candidate" && -x "$cft_candidate" ]]; then
      printf '%s\n' "$cft_candidate"
      return 0
    fi
  fi

  local candidates=(
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
    "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser"
    "/Applications/Chromium.app/Contents/MacOS/Chromium"
  )
  local candidate
  for candidate in "${candidates[@]}"; do
    if [[ -x "$candidate" ]]; then
      printf '%s\n' "$candidate"
      return 0
    fi
  done

  return 1
}

CHROME_EXECUTABLE="$(find_chrome || true)"
if [[ -z "$CHROME_EXECUTABLE" ]]; then
  echo "错误：渲染透明矢量图标需要 Chrome / Chrome for Testing（可通过 CHROME_BIN 指定）。" >&2
  exit 1
fi

mkdir -p "$ICON_DIR"
TEMP_DIR="$(mktemp -d "${TMPDIR:-/tmp}/xiaoshuaji-assets.XXXXXX")"
trap 'rm -rf -- "$TEMP_DIR"' EXIT

render_svg_png() {
  local source="$1"
  local output="$2"
  local width="$3"
  local height="$4"
  local mode="${5:-rgba}"
  local raw="$TEMP_DIR/$(basename "$output")"

  "$CHROME_EXECUTABLE" \
    --headless=new \
    --disable-gpu \
    --no-first-run \
    --no-default-browser-check \
    --default-background-color=00000000 \
    --window-size="${width},${height}" \
    --force-device-scale-factor=1 \
    --hide-scrollbars \
    --screenshot="$raw" \
    "file://$source" >/dev/null 2>&1

  if command -v magick >/dev/null 2>&1; then
    if [[ "$mode" == "rgb24" ]]; then
      magick "$raw" -background "#F7FAF8" -alpha remove -alpha off -strip -define png:color-type=2 "PNG24:$output"
    else
      magick "$raw" -strip -define png:color-type=6 "PNG32:$output"
    fi
  else
    cp "$raw" "$output"
  fi
}

render_icon() {
  local size="$1"
  local source="$SOURCE_DIR/icon-$size.svg"
  if [[ ! -f "$source" ]]; then
    source="$SOURCE_DIR/icon.svg"
  fi
  render_svg_png "$source" "$ICON_DIR/icon-$size.png" "$size" "$size" rgba
}

for size in 16 32 48 128; do
  render_icon "$size"
done

if [[ "${1:-}" != "--icons-only" ]]; then
  render_svg_png \
    "$SOURCE_DIR/promo-440x280.svg" \
    "$ROOT_DIR/store-assets/promo-440x280.png" \
    440 \
    280 \
    rgb24
fi

echo "图标素材已生成；商店截图需从最终扩展真实界面采集。"
