import OpenAI from 'openai';
import { env } from './env.js';

export type LlmRole = 'copilot' | 'copilot_fallback' | 'brief';

let client: OpenAI | null = null;

export function isLlmConfigured(): boolean {
  return env.LLM_API_KEY.trim().length > 0;
}

export function getLlmModel(role: LlmRole): string {
  if (role === 'copilot') return env.LLM_COPILOT_MODEL;
  if (role === 'copilot_fallback') return env.LLM_COPILOT_FALLBACK_MODEL || env.LLM_MODEL;
  if (role === 'brief' && env.LLM_BRIEF_MODEL) return env.LLM_BRIEF_MODEL;
  return env.LLM_MODEL;
}

export function getLlmClient(): OpenAI {
  if (!isLlmConfigured()) {
    throw new Error('LLM_API_KEY is not configured');
  }
  if (!client) {
    client = new OpenAI({
      apiKey: env.LLM_API_KEY,
      baseURL: env.LLM_BASE_URL,
      defaultHeaders: {
        'HTTP-Referer': 'https://ravee.app',
        'X-Title': 'Ravee Solana RWA',
      },
    });
  }
  return client;
}

/**
 * Strips markdown code fences and extracts the first JSON object or array
 * from an LLM response so structured decision/brief calls stay resilient.
 */
export function extractJsonPayload<T>(raw: string): T | null {
  const trimmed = raw.trim();
  const unfenced = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  try {
    return JSON.parse(unfenced) as T;
  } catch {
    const startObj = unfenced.indexOf('{');
    const startArr = unfenced.indexOf('[');
    const start =
      startObj === -1
        ? startArr
        : startArr === -1
          ? startObj
          : Math.min(startObj, startArr);
    if (start === -1) return null;

    const endChar = unfenced[start] === '[' ? ']' : '}';
    const end = unfenced.lastIndexOf(endChar);
    if (end <= start) return null;

    try {
      return JSON.parse(unfenced.slice(start, end + 1)) as T;
    } catch {
      return null;
    }
  }
}

export async function completeJson<T>(options: {
  role: LlmRole;
  system: string;
  user: string;
  temperature?: number;
  maxTokens?: number;
}): Promise<T | null> {
  const openai = getLlmClient();
  const model = getLlmModel(options.role);

  const response = await openai.chat.completions.create({
    model,
    temperature: options.temperature ?? 0.2,
    max_tokens: options.maxTokens ?? 1200,
    messages: [
      { role: 'system', content: options.system },
      { role: 'user', content: options.user },
    ],
  });

  const content = response.choices[0]?.message?.content ?? '';
  return extractJsonPayload<T>(content);
}
