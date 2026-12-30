import axios from 'axios';
import { LIBRETRANSLATE_URL } from '../config.js';

export async function translateText(text, targetLang) {

  try {
    const r = await axios.get('https://translate.googleapis.com/translate_a/single', {
      params: {
        client: 'gtx',
        sl: 'auto',
        tl: targetLang,
        dt: 't',
        q: text,
      },
      timeout: 30000,
    });
    const data = r.data;
    if (Array.isArray(data?.[0])) {
      const out = data[0].map((part) => part?.[0] || '').join('').trim();
      if (out) return out;
    }
  } catch { /* intenta con LibreTranslate */ }

  if (LIBRETRANSLATE_URL) {
    const r = await axios.post(`${LIBRETRANSLATE_URL.replace(/\/$/, '')}/translate`, {
      q: text,
      source: 'auto',
      target: targetLang,
      format: 'text',
    }, { timeout: 30000 });
    if (r.data?.translatedText) return r.data.translatedText;
  }

  throw new Error('Servicio de traduccion no disponible');
}
