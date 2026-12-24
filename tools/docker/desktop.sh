#!/usr/bin/env bash
# Starts a virtual screen, shares it on port 6080 (noVNC) and runs `npm run dev` on it.
set -euo pipefail

export DISPLAY=:99
rm -f /tmp/.X99-lock
Xvfb :99 -screen 0 "${SCREEN_SIZE:-1440x900}x24" >/tmp/xvfb.log 2>&1 &
until [ -S /tmp/.X11-unix/X99 ]; do sleep 0.2; done

openbox >/tmp/openbox.log 2>&1 &
x11vnc -display :99 -localhost -forever -shared -nopw -quiet >/tmp/x11vnc.log 2>&1 &
websockify --web /usr/share/novnc 6080 localhost:5900 >/tmp/websockify.log 2>&1 &

echo 'Cirku will show at http://localhost:6080/vnc.html?autoconnect=1&resize=scale'
echo 'The first start compiles the Rust side and takes several minutes; the screen is empty until then.'
exec npm run dev
