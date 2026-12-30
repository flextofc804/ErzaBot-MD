export async function removeBackground(imageBuffer) {
  const key = process.env.REMOVE_BG_API_KEY || '';
  if (!key) {
    throw new Error('Falta REMOVE_BG_API_KEY en el archivo .env');
  }

  const form = new FormData();
  form.append('image_file', new Blob([imageBuffer]), 'imagen.png');
  form.append('size', 'auto');

  const res = await fetch('https://api.remove.bg/v1.0/removebg', {
    method: 'POST',
    headers: { 'X-Api-Key': key },
    body: form,
  });

  if (!res.ok) {
    let detail = '';
    try { detail = await res.text(); } catch {}
    throw new Error(`remove.bg respondio ${res.status}${detail ? ': ' + detail.slice(0, 120) : ''}`);
  }
  const ab = await res.arrayBuffer();
  return Buffer.from(ab);
}
