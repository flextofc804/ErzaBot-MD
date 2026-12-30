#!/usr/bin/env bash
# Descarga las imágenes generadas y las convierte a stickers WebP 512x512.
set -e
FF="$(pwd)/node_modules/ffmpeg-static/ffmpeg"
[ -x "$FF" ] || FF="ffmpeg"
OUT="media/stickers-anime"
TMP="tmp/stickers-anime"
mkdir -p "$OUT" "$TMP"
urls=(
"musica|https://www.codebuff.com/api/v1/generate-image/477c909d-4f87-4b35-a704-d1ded6de4e84.jpg"
"fuego|https://www.codebuff.com/api/v1/generate-image/ac9ba0f2-1f21-4227-8c33-86a45a72705e.jpg"
"corona|https://www.codebuff.com/api/v1/generate-image/499bfb42-928b-4348-a3ed-da2b8a9fbb77.jpg"
"baile|https://www.codebuff.com/api/v1/generate-image/84ef15b3-138b-4cbf-9bdb-2a526232264b.jpg"
"gato|https://www.codebuff.com/api/v1/generate-image/86798f15-e8f9-4cb4-8565-6e78a98c4b7e.jpg"
"corazon|https://www.codebuff.com/api/v1/generate-image/6b828622-2ebf-4db0-a473-4d1b2a7c3fc0.jpg"
"pulgar|https://www.codebuff.com/api/v1/generate-image/105a5137-b4d0-44a3-a78c-213e9b903792.jpg"
"oji|https://www.codebuff.com/api/v1/generate-image/9638063a-cb06-4e5a-97e0-408c464c8b51.jpg"
)
for item in "${urls[@]}"; do
  nombre="${item%%|*}"
  url="${item#*|}"
  curl -sL "$url" -o "$TMP/$nombre.jpg"
  for q in 80 65 50 35; do
    "$FF" -y -loglevel error -i "$TMP/$nombre.jpg" -vf "scale=512:512:force_original_aspect_ratio=decrease,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=black@0,format=rgba" -c:v libwebp -quality "$q" -compression_level 6 -preset picture "$OUT/$nombre.webp" 2>/dev/null || \
    "$FF" -y -loglevel error -i "$TMP/$nombre.jpg" -vf "scale=512:512" -c:v libwebp -quality "$q" "$OUT/$nombre.webp"
    tam=$(wc -c < "$OUT/$nombre.webp")
    if [ "$tam" -le 95000 ]; then break; fi
  done
  echo "$nombre.webp $(wc -c < "$OUT/$nombre.webp") bytes"
done
rm -rf "$TMP"
