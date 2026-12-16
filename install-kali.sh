#!/usr/bin/env bash
set -euo pipefail

echo "=================================================="
echo "  Axon IDE — Автоустановка для Kali Linux"
echo "=================================================="

echo "[1/5] Установка системных пакетов Tauri v2 (WebKitGTK, GCC, OpenSSL)..."
sudo apt-get update
sudo apt-get install -y \
  build-essential curl wget file patchelf \
  libwebkit2gtk-4.1-dev libssl-dev libxdo-dev \
  libayatana-appindicator3-dev librsvg2-dev \
  nodejs npm

if ! command -v cargo >/dev/null 2>&1; then
  echo "[2/5] Установка Rust (rustup)..."
  curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y
  # shellcheck disable=SC1091
  source "$HOME/.cargo/env"
else
  echo "[2/5] Rust уже установлен: $(rustc --version)"
fi

echo "[3/5] Установка зависимостей фронтенда (npm install)..."
npm install

echo "[4/5] Сборка нативного .deb и .AppImage для Kali Linux..."
npm run tauri build -- --bundles deb,appimage

DEB_FILE=$(find src-tauri/target/release/bundle/deb -name "*.deb" | head -n 1 || true)
if [ -n "$DEB_FILE" ]; then
  echo "[5/5] Установка пакета $DEB_FILE..."
  sudo apt-get install -y "./$DEB_FILE"
fi

# Создаём ярлык на рабочем столе Kali
DESKTOP_DIR="${XDG_DESKTOP_DIR:-$HOME/Desktop}"
if [ -d "$DESKTOP_DIR" ]; then
  cat > "$DESKTOP_DIR/Axon IDE.desktop" <<'EOF'
[Desktop Entry]
Name=Axon IDE
Comment=Offline-first AI Agentic IDE (Qwen / DeepSeek / GGUF / Ollama)
Exec=env WEBKIT_DISABLE_DMABUF_RENDERER=1 /usr/bin/axon-ide
Icon=axon-ide
Terminal=false
Type=Application
Categories=Development;IDE;
EOF
  chmod +x "$DESKTOP_DIR/Axon IDE.desktop"
fi

echo ""
echo "✅ Готово! Запускайте Axon IDE из меню приложений, с рабочего стола или командой: axon-ide"
echo "💡 Если Kali запущен в виртуалке, а Ollama работает на Windows (RTX 4060):"
echo "   укажите в настройках «Сервер (API)» адрес http://<IP-хоста-Windows>:11434/v1"
