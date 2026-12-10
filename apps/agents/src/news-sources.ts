import { env } from './env.js';

export interface RawNewsArticle {
  id: string;
  title: string;
  description: string;
  url: string;
  source: string;
  origin: 'coingecko' | 'rss';
  published_at: string;
  thumb_url: string | null;
}

interface CoinGeckoNewsItem {
  id?: string | number;
  title?: string;
  description?: string;
  url?: string;
  news_site?: string;
  author?: string;
  thumb_2x?: string;
  updated_at?: number | string;
  created_at?: number | string;
}

interface CoinGeckoNewsResponse {
  data?: CoinGeckoNewsItem[];
}

const RSS_FEEDS: Array<{ name: string; url: string }> = [
  {
    name: 'CNBC Markets',
    url: 'https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=15839069',
  },
  {
    name: 'Yahoo Finance',
    url: 'https://finance.yahoo.com/news/rssindex',
  },
  {
    name: 'MarketWatch Top Stories',
    url: 'https://feeds.content.dowjones.io/public/rss/mw_topstories',
  },
];

const NAMED_HTML_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  lsquo: '\u2018',
  rsquo: '\u2019',
  ldquo: '\u201c',
  rdquo: '\u201d',
  mdash: '\u2014',
  ndash: '\u2013',
  hellip: '\u2026',
  euro: '\u20ac',
  pound: '\u00a3',
  yen: '\u00a5',
  cent: '\u00a2',
  copy: '\u00a9',
  reg: '\u00ae',
  trade: '\u2122',
};

function decodeEntityPass(str: string): string {
  return str.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z]+);/g, (full, body: string) => {
    if (body.startsWith('#x') || body.startsWith('#X')) {
      const code = Number.parseInt(body.slice(2), 16);
      return Number.isFinite(code) && code >= 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : full;
    }
    if (body.startsWith('#')) {
      const code = Number.parseInt(body.slice(1), 10);
      return Number.isFinite(code) && code >= 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : full;
    }
    return NAMED_HTML_ENTITIES[body.toLowerCase()] ?? full;
  });
}

export function decodeHtmlEntities(str: string): string {
  // Run two decode passes to handle double-encoded entities (e.g. &amp;#x2018;)
  const stripped = str
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, ' ');
  return decodeEntityPass(decodeEntityPass(stripped))
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeUrl(url: string): string {
  try {
    const u = new URL(url.trim());
    u.hash = '';
    // Strip common tracking query params so dedupe is reliable
    for (const key of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'guccounter']) {
      u.searchParams.delete(key);
    }
    return u.toString();
  } catch {
    return url.trim();
  }
}

function extractTag(block: string, tag: string): string {
  const match = block.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, 'i'));
  return match ? decodeHtmlEntities(match[1]) : '';
}

function parseIsoDate(raw: unknown): string {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const ms = raw > 1e12 ? raw : raw * 1000;
    return new Date(ms).toISOString();
  }
  if (typeof raw === 'string' && raw.trim()) {
    const parsed = Date.parse(raw);
    if (!Number.isNaN(parsed)) {
      return new Date(parsed).toISOString();
    }
  }
  return new Date().toISOString();
}

export async function fetchCoinGeckoNews(limit = 25): Promise<RawNewsArticle[]> {
  const base = env.COINGECKO_BASE_URL.replace(/\/+$/, '');
  const url = `${base}/news?page=1`;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        accept: 'application/json',
        'x-cg-pro-api-key': env.COINGECKO_API_KEY,
      },
    });
    clearTimeout(timer);

    if (!res.ok) {
      console.warn(`[news] CoinGecko /news returned HTTP ${res.status}`);
      return [];
    }

    const json = (await res.json()) as CoinGeckoNewsResponse | CoinGeckoNewsItem[];
    const rows = Array.isArray(json) ? json : (json.data ?? []);

    const out: RawNewsArticle[] = [];
    for (const item of rows.slice(0, limit)) {
      const title = item.title ? decodeHtmlEntities(item.title) : '';
      const link = item.url ? normalizeUrl(item.url) : '';
      if (!title || !link) continue;

      out.push({
        id: `cg:${item.id ?? link}`,
        title,
        description: item.description ? decodeHtmlEntities(item.description).slice(0, 360) : '',
        url: link,
        source: item.news_site?.trim() || 'CoinGecko News',
        origin: 'coingecko',
        published_at: parseIsoDate(item.updated_at ?? item.created_at),
        thumb_url: item.thumb_2x ?? null,
      });
    }
    return out;
  } catch (err) {
    console.warn('[news] CoinGecko /news fetch failed:', err instanceof Error ? err.message : err);
    return [];
  }
}

async function fetchSingleRssFeed(
  feed: { name: string; url: string },
  limit = 12
): Promise<RawNewsArticle[]> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    const res = await fetch(feed.url, {
      signal: controller.signal,
      headers: {
        'user-agent': 'RaveePulseBot/1.0 (+https://ravee.app)',
        accept: 'application/rss+xml, application/xml, text/xml;q=0.9, */*;q=0.8',
      },
    });
    clearTimeout(timer);

    if (!res.ok) {
      return [];
    }

    const xml = await res.text();
    const itemMatches = xml.match(/<item\b[\s\S]*?<\/item>/gi) ?? [];
    const out: RawNewsArticle[] = [];

    for (const block of itemMatches.slice(0, limit)) {
      const title = extractTag(block, 'title');
      const link = normalizeUrl(extractTag(block, 'link'));
      if (!title || !link) continue;

      const description = extractTag(block, 'description').slice(0, 360);
      const pubDate = extractTag(block, 'pubDate');
      const mediaMatch = block.match(/url="(https?:\/\/[^"]+\.(?:jpg|jpeg|png|webp)[^"]*)"/i);

      out.push({
        id: `rss:${link}`,
        title,
        description,
        url: link,
        source: feed.name,
        origin: 'rss',
        published_at: parseIsoDate(pubDate),
        thumb_url: mediaMatch ? mediaMatch[1] : null,
      });
    }

    return out;
  } catch {
    return [];
  }
}

/**
 * Fetches headlines from CoinGecko Pro /news + TradFi/Macro RSS feeds in parallel,
 * deduplicating by normalized URL and sorting newest-first.
 */
export async function fetchAllNewsCandidates(): Promise<RawNewsArticle[]> {
  const [cgNews, ...rssResults] = await Promise.all([
    fetchCoinGeckoNews(25),
    ...RSS_FEEDS.map((feed) => fetchSingleRssFeed(feed, 10)),
  ]);

  const seenUrls = new Set<string>();
  const combined: RawNewsArticle[] = [];

  for (const item of [...cgNews, ...rssResults.flat()]) {
    const key = item.url.toLowerCase();
    if (seenUrls.has(key)) continue;
    seenUrls.add(key);
    combined.push(item);
  }

  combined.sort((a, b) => Date.parse(b.published_at) - Date.parse(a.published_at));
  return combined.slice(0, 40);
}
