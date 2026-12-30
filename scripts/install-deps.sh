#!/usr/bin/env bash
set -e

# ErzaBot-MD: instalacion de dependencias grandes (binarios externos).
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

# ffmpeg (si no viene por ffmpeg-static)
if ! command -v ffmpeg >/dev/null 2>&1; then
  echo "Instalando ffmpeg..."
  apt-get update && apt-get install -y ffmpeg
fi

# node deps
npm install --omit=dev

echo "Dependencias instaladas. yt-dlp: $(yt-dlp --version 2>/dev/null || echo 'no disponible')"
echo "Espacio libre:"
df -h . | tail -1