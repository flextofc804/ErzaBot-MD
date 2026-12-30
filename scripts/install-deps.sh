#!/usr/bin/env bash
set -e

# JuviaBot-MD: instalacion de dependencias grandes (binarios externos).
# Correr en el hosting tras cada reinstalacion para que todo vuelva solo.

# Python + pip (para yt-dlp)
if ! command -v python3 >/dev/null 2>&1 && ! command -v python >/dev/null 2>&1; then
  echo "Instalando Python..."
  apt-get update && apt-get install -y python3 python3-pip
fi

# yt-dlp
if ! command -v yt-dlp >/dev/null 2>&1; then
  echo "Instalando yt-dlp..."
  pip3 install -U yt-dlp || pip install -U yt-dlp
else
  echo "yt-dlp ya esta instalado: $(yt-dlp --version)"
fi

# deno (runtime JS para yt-dlp; sin esto YouTube bloquea muchas descargas)
if ! command -v deno >/dev/null 2>&1; then
  echo "Instalando deno..."
  curl -fsSL https://deno.land/install.sh | sh
  export PATH="$HOME/.deno/bin:$PATH"
  echo 'export PATH="$HOME/.deno/bin:$PATH"' >> "$HOME/.bashrc"
else
  echo "deno ya esta instalado: $(deno --version | head -1)"
fi

# ffmpeg (si no viene por ffmpeg-static)
if ! command -v ffmpeg >/dev/null 2>&1; then
  echo "Instalando ffmpeg..."
  apt-get update && apt-get install -y ffmpeg
fi

# node deps
npm install --omit=dev

echo "Dependencias instaladas."
echo "yt-dlp: $(yt-dlp --version 2>/dev/null || echo 'no disponible')"
echo "deno: $(deno --version 2>/dev/null | head -1 || echo 'no disponible')"
echo "ffmpeg: $(ffmpeg -version 2>/dev/null | head -1 || echo 'no disponible')"
echo "Espacio libre:"
df -h . | tail -1