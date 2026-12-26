#!/bin/sh
# Copies the shared interface into the iPhone app.
# 0.3.0: retrigger the iPhone workflow so the meeting-room release can publish.
set -e
cd "$(dirname "$0")"
rm -rf www && mkdir -p www/core
cp ../web/index.html ../web/*.css ../web/icon.svg ../web/app.js ../web/text.js ../web/faces.js ../web/manage.js ../web/backend-app.js www/
cp -R ../web/fonts www/fonts
cp ../core/engine.js ../core/protocol.js ../core/demo.js ../core/mail.js www/core/
sed -i.bak '/rel="manifest"/d;/apple-touch-icon/d' www/index.html && rm www/index.html.bak
