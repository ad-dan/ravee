import 'dotenv/config';
import { z } from 'zod';

const envSchema = z.object({
  PORT: z.coerce.number().int().positive().default(4000),
  CORS_ORIGIN: z.string().default('*'),
  COINGECKO_API_KEY: z.string().min(1, 'COINGECKO_API_KEY is required'),
  COINGECKO_BASE_URL: z
    .string()
    .url()
    .default('https://pro-api.coingecko.com/api/v3'),
  JUPITER_API_KEY: z.string().optional().default(''),
  SOLANA_RPC_URL: z
    .string()
    .url()
    .default('https://api.mainnet-beta.solana.com'),
  SUPABASE_URL: z.string().url('SUPABASE_URL must be a valid URL'),
  SUPABASE_SERVICE_ROLE_KEY: z
    .string()
    .min(1, 'SUPABASE_SERVICE_ROLE_KEY is required'),
  LLM_API_KEY: z.string().optional().default(''),
  LLM_COPILOT_API_KEY: z.string().optional().default(''),
  LLM_BASE_URL: z.string().url().default('https://openrouter.ai/api/v1'),
  LLM_MODEL: z.string().default('deepseek/deepseek-v4.1-flash-1017'),
  LLM_COPILOT_MODEL: z.string().default('meta/muse-ember-1.1:free'),
  LLM_COPILOT_FALLBACK_MODEL: z.string().default('liquid/lfm-3-1.7b:free'),
  LLM_BRIEF_MODEL: z.string().optional(),
  SYNC_INTERVAL_MS: z.coerce.number().int().min(30_000).default(300_000),
  BRIEF_INTERVAL_MS: z.coerce.number().int().min(300_000).default(43_200_000), // 12 hours
  NEWS_INTERVAL_MS: z.coerce.number().int().min(300_000).default(2_700_000), // 45 minutes
  CHART_CACHE_TTL_MS: z.coerce.number().int().min(5_000).default(300_000), // 5 minutes
  COINS_LIST_CACHE_TTL_MS: z.coerce
    .number()
    .int()
    .min(60_000)
    .default(43_200_000), // 12 hours
  SYNC_ON_STARTUP: z
    .string()
    .optional()
    .default('true')
    .transform((v) => v.toLowerCase() !== 'false' && v !== '0'),
  AGENTS_ON_STARTUP: z
    .string()
    .optional()
    .default('true')
    .transform((v) => v.toLowerCase() !== 'false' && v !== '0'),
});

export type Env = z.infer<typeof envSchema>;

export const env: Env = envSchema.parse(process.env);
