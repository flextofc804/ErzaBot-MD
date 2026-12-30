import axios from 'axios';
import {
  AI_MAX_TOKENS, AI_CONTEXT_PAIRS, OPENAI_MODEL, ANTHROPIC_MODEL,
} from '../config.js';

const conversations = new Map();

function pushExchange(phone, question, answer) {
  const hist = conversations.get(phone) || [];
  hist.push({ role: 'user', content: question });
  hist.push({ role: 'assistant', content: answer });
  const max = AI_CONTEXT_PAIRS * 2;
  while (hist.length > max) hist.shift();
  conversations.set(phone, hist);
}

export function clearAiHistory(phone) {
  conversations.delete(phone);
}

async function askOpenAI(phone, question) {
  const key = process.env.OPENAI_API_KEY;
  const hist = conversations.get(phone) || [];
  const messages = [
    { role: 'system', content: 'Eres un asistente util. Responde en espanol y de forma breve.' },
    ...hist,
    { role: 'user', content: question },
  ];
  const r = await axios.post('https://api.openai.com/v1/chat/completions', {
    model: OPENAI_MODEL,
    messages,
    max_tokens: AI_MAX_TOKENS,
    temperature: 0.7,
  }, {
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    timeout: 60000,
  });
  return r.data?.choices?.[0]?.message?.content?.trim() || 'Sin respuesta.';
}

async function askClaude(phone, question) {
  const key = process.env.ANTHROPIC_API_KEY;
  const hist = conversations.get(phone) || [];
  const messages = [
    ...hist,
    { role: 'user', content: question },
  ];
  const r = await axios.post('https://api.anthropic.com/v1/messages', {
    model: ANTHROPIC_MODEL,
    max_tokens: AI_MAX_TOKENS,
    system: 'Eres un asistente util. Responde en espanol y de forma breve.',
    messages,
  }, {
    headers: {
      'x-api-key': key,
      'anthropic-version': '2023-06-01',
      'Content-Type': 'application/json',
    },
    timeout: 60000,
  });
  const text = (r.data?.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim();
  return text || 'Sin respuesta.';
}

export async function askAI(phone, question) {
  let answer;
  if (process.env.OPENAI_API_KEY) {
    answer = await askOpenAI(phone, question);
  } else if (process.env.ANTHROPIC_API_KEY) {
    answer = await askClaude(phone, question);
  } else {
    throw new Error('IA no configurada (define OPENAI_API_KEY o ANTHROPIC_API_KEY)');
  }
  pushExchange(phone, question, answer);
  return answer;
}
