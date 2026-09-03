#!/usr/bin/env bash
# Build the Linux binary and install it as a regular desktop app in the XDG
# user dirs. This is the local-install counterpart to build.sh, which produces
# release artifacts for Linux *and* Windows and needs a mingw-w64 toolchain.
set -euo pipefail

SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BIN_DIR="${BIN_DIR:-$HOME/.local/bin}"
APP_DIR="${APP_DIR:-$HOME/.local/share/applications}"
ICON_ROOT="${ICON_ROOT:-$HOME/.local/share/icons/hicolor}"
NAME=nanokvm-usb-portable

for tool in node npm cargo magick; do
    command -v "$tool" >/dev/null 2>&1 || { echo "Error: $tool is required."; exit 1; }
done

echo "--- Building browser frontend ---"
(cd "$SRC/browser" && npm install && npm run build)
[ -d "$SRC/browser/dist" ] || { echo "Error: browser build produced no dist/"; exit 1; }

echo "--- Building release binary ---"
cargo build --release --manifest-path "$SRC/portable/Cargo.toml"

install -Dm755 "$SRC/portable/target/release/$NAME" "$BIN_DIR/$NAME"

# The only artwork in the repo is a single 64x64 .ico. Install it at its native
# size and downscale for the smaller theme sizes; nothing is upscaled, since a
# blurry 256px icon is worse than letting the theme scale the 64px one.
for size in 16 24 32 48 64; do
    dir="$ICON_ROOT/${size}x${size}/apps"
    mkdir -p "$dir"
    if [ "$size" = 64 ]; then
        magick "$SRC/browser/public/sipeed.ico" "$dir/$NAME.png"
    else
        magick "$SRC/browser/public/sipeed.ico" -resize "${size}x${size}" "$dir/$NAME.png"
    fi
    chmod 644 "$dir/$NAME.png"
done
mkdir -p "$APP_DIR"

cat > "$APP_DIR/$NAME.desktop" <<'DESKTOP'
[Desktop Entry]
Type=Application
Name=NanoKVM USB
GenericName=Hardware KVM
Comment=Control a machine over a NanoKVM-USB device
Exec=nanokvm-usb-portable
TryExec=nanokvm-usb-portable
Icon=nanokvm-usb-portable
Terminal=false
Categories=Network;RemoteAccess;
Keywords=kvm;nanokvm;sipeed;serial;remote;
StartupNotify=true
DESKTOP

update-desktop-database "$APP_DIR" 2>/dev/null || true
gtk-update-icon-cache -f -t "$ICON_ROOT" 2>/dev/null || true

echo
echo "=== Installed ==="
echo "  $BIN_DIR/$NAME"
echo "  $APP_DIR/$NAME.desktop"
echo "  $ICON_ROOT/*/apps/$NAME.png"

case ":$PATH:" in
    *":$BIN_DIR:"*) ;;
    *) echo; echo "Warning: $BIN_DIR is not on PATH; the launcher entry will not resolve '$NAME'." ;;
esac

# Launched from a menu there is no terminal to print the serial-setup errors
# into, and the binary exits non-zero on them, so surface the checks here.
if ! id -nG | tr ' ' '\n' | grep -qx dialout; then
    echo
    echo "Warning: your user is not in the 'dialout' group, so the app will exit"
    echo "         immediately when launched (silently, from a menu). Fix with:"
    echo "           sudo usermod -a -G dialout $USER"
    echo "         then log out and back in."
fi
if systemctl is-active --quiet brltty-udev.service 2>/dev/null; then
    echo
    echo "Warning: brltty is running and will grab the NanoKVM's CH340 chip."
    echo "         See the README's Linux setup notes."
fi
