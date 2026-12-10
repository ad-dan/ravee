import {
  getCleanAssetDisplay,
  type RwaAsset,
  type RwaAssetNewsItem,
} from '@ravee/shared';

const CACHE_TTL_MS = 5 * 60_000;
const cache = new Map<string, { expiresAt: number; items: RwaAssetNewsItem[] }>();

function decodeEntities(str: string): string {
  return str
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;|&#x27;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractTag(block: string, tag: string): string {
  const m = block.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, 'i'));
  return m ? decodeEntities(m[1]) : '';
}

function parseIsoDate(raw: string): string {
  if (raw) {
    const t = Date.parse(raw);
    if (!Number.isNaN(t)) return new Date(t).toISOString();
  }
  return new Date().toISOString();
}

async function fetchRssItems(
  url: string,
  defaultSource: string,
  limit = 4
): Promise<RwaAssetNewsItem[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; RaveeBot/1.0)',
        Accept: 'application/rss+xml, application/xml, text/xml',
      },
    });
    if (!res.ok) return [];
    const xml = await res.text();
    const matches = xml.match(/<item\b[\s\S]*?<\/item>/gi) ?? [];

    const out: RwaAssetNewsItem[] = [];
    const seen = new Set<string>();

    for (const block of matches) {
      let title = extractTag(block, 'title');
      const link = extractTag(block, 'link');
      const pubDate = extractTag(block, 'pubDate');
      let source = extractTag(block, 'source') || defaultSource;

      if (!title || !link) continue;

      // Google News appends " - Publisher" to titles; split cleanly
      const dashIdx = title.lastIndexOf(' - ');
      if (dashIdx > 20 && title.length - dashIdx < 45) {
        const trailing = title.slice(dashIdx + 3).trim();
        if (trailing) {
          source = trailing;
          title = title.slice(0, dashIdx).trim();
        }
      }

      const key = title.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);

      out.push({
        id: `${defaultSource}:${link}`,
        title,
        url: link,
        source,
        published_at: parseIsoDate(pubDate),
      });

      if (out.length >= limit) break;
    }

    return out;
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchRelatedNews(asset: RwaAsset): Promise<RwaAssetNewsItem[]> {
  const cacheKey = asset.coingecko_id;
  const now = Date.now();
  const cached = cache.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    return cached.items;
  }

  const clean = getCleanAssetDisplay(asset);
  let items: RwaAssetNewsItem[] = [];

  // 1. Yahoo Finance Ticker RSS for stocks & ETFs (exact ticker match)
  if (
    (asset.category === 'stocks' || asset.category === 'etfs') &&
    /^[A-Z]{1,5}$/.test(clean.displaySymbol)
  ) {
    items = await fetchRssItems(
      `https://feeds.finance.yahoo.com/rss/2.0/headline?s=${encodeURIComponent(clean.displaySymbol)}&region=US&lang=en-US`,
      'Yahoo Finance',
      4
    );
  }

  // 2. Google News RSS fallback (also primary for Gold & US Treasuries)
  if (items.length < 2) {
    let query = `${clean.displayName} stock`;
    if (asset.category === 'treasuries') {
      query = 'US Treasury yields Federal Reserve';
    } else if (asset.category === 'commodities') {
      query = `${clean.displayName} price market`;
    } else if (asset.category === 'etfs') {
      query = `${clean.displayName} ETF market`;
    }

    const googleItems = await fetchRssItems(
      `https://news.google.com/rss/search?q=${encodeURIComponent(query)}&hl=en-US&gl=US&ceid=US:en`,
      'Google News',
      4
    );

    const seen = new Set(items.map((i) => i.title.toLowerCase()));
    for (const g of googleItems) {
      if (items.length >= 4) break;
      if (!seen.has(g.title.toLowerCase())) {
        seen.add(g.title.toLowerCase());
        items.push(g);
      }
    }
  }

  cache.set(cacheKey, { expiresAt: now + CACHE_TTL_MS, items });
  return items;
}
