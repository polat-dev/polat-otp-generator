#!/bin/sh
# Chrome Web Mağazası'na yüklenecek zip'i dist/ altında üretir.
# Sürüm manifest.json'dan okunur; her yüklemede "version" artırılmalı.
set -eu
cd "$(dirname "$0")"

VERSION=$(python3 -c "import json;print(json.load(open('manifest.json'))['version'])")
OUT="dist/polat-otp-$VERSION.zip"
mkdir -p dist
rm -f "$OUT"

zip -q -X "$OUT" \
    manifest.json \
    popup.html popup.css popup.js \
    options.html options.css options.js \
    common.css common.js backup.js qr.js \
    icon.png icons/icon16.png icons/icon32.png icons/icon48.png icons/icon128.png \
    vendor/otpauth.umd.min.js vendor/jsQR.js

echo "$OUT"
unzip -l "$OUT"
