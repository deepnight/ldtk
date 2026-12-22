#!/usr/bin/env bash
# Install per-user builds for a trusted checkout. No root privileges or GitHub tokens.
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
cd "$root"
data=${XDG_DATA_HOME:-"$HOME/.local/share"}
units=${XDG_CONFIG_HOME:-"$HOME/.config"}/systemd/user
appdir="$data/ldtk-fork"
desktop="$data/applications/io.github.kiberptah.ldtk.desktop"
for tool in git haxe haxelib flock systemctl zip node npm; do
	command -v "$tool" >/dev/null || { echo "Missing $tool" >&2; exit 1; }
done
systemctl --user show-environment >/dev/null
if [[ $(git branch --show-current) != master ]]; then
	echo "Install from the master checkout that should supply your updates." >&2
	exit 1
fi

npm --prefix app run build:local
mkdir -p "$units" "$data/applications"
install -m 644 app/assets/appIcon.png "$appdir/icon.png"
config=${XDG_CONFIG_HOME:-"$HOME/.config"}
if [[ -f "$config/LDtk/settings/settings.cfg" && ! -e "$config/LDtk Fork/settings/settings.cfg" ]]; then
	install -Dm 600 "$config/LDtk/settings/settings.cfg" "$config/LDtk Fork/settings/settings.cfg"
fi
cat > "$desktop" <<DESKTOP
[Desktop Entry]
Type=Application
Name=LDtk Fork
Comment=Level editor with local updates
Exec="$appdir/LDtk-Fork.AppImage" %f
Icon=$appdir/icon.png
Terminal=false
Categories=Graphics;2DGraphics;
StartupWMClass=ldtk-fork
DESKTOP

cat > "$units/ldtk-fork-build.service" <<SERVICE
[Unit]
Description=Test and package changes to LDtk Fork locally

[Service]
Type=oneshot
WorkingDirectory=$root
ExecCondition=/bin/sh -c 'git symbolic-ref -q HEAD | grep -qx refs/heads/master'
ExecStart=$(command -v flock) -n -E 0 app "$(command -v node)" scripts/build.cjs --auto
Environment="XDG_DATA_HOME=$data"
Nice=10
IOSchedulingClass=idle
TimeoutStartSec=20min
SERVICE

cat > "$units/ldtk-fork-build.timer" <<'TIMER'
[Unit]
Description=Check for local LDtk Fork changes

[Timer]
OnStartupSec=20s
OnUnitInactiveSec=30s
AccuracySec=2s

[Install]
WantedBy=timers.target
TIMER
systemctl --user daemon-reload
systemctl --user enable --now ldtk-fork-build.timer
echo "LDtk Fork is ready at $appdir/LDtk-Fork.AppImage"
