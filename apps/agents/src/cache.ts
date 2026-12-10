export interface SwrCacheOptions {
  freshTtlMs: number;
  staleTtlMs: number;
  maxEntries?: number;
}

interface CacheEntry<T> {
  value: T;
  freshUntil: number;
  staleUntil: number;
}

/**
 * In-memory Stale-While-Revalidate cache with in-flight request deduplication
 * and bounded size. Optimized for always-on Node servers with bursty traffic:
 * even after long idle stretches, visitors receive instant cached data while
 * a single background refresh updates the entry.
 */
export class SwrCache<T> {
  private readonly store = new Map<string, CacheEntry<T>>();
  private readonly inFlight = new Map<string, Promise<T>>();
  private readonly defaultFreshTtlMs: number;
  private readonly defaultStaleTtlMs: number;
  private readonly maxEntries: number;
  private hits = 0;
  private staleHits = 0;
  private misses = 0;

  constructor(options: SwrCacheOptions) {
    this.defaultFreshTtlMs = options.freshTtlMs;
    this.defaultStaleTtlMs = Math.max(options.staleTtlMs, options.freshTtlMs);
    this.maxEntries = options.maxEntries ?? 500;
  }

  get(key: string): { value: T; isStale: boolean } | null {
    const entry = this.store.get(key);
    if (!entry) return null;
    const now = Date.now();
    if (now > entry.staleUntil) {
      this.store.delete(key);
      return null;
    }
    // Refresh insertion order for simple LRU eviction
    this.store.delete(key);
    this.store.set(key, entry);
    return { value: entry.value, isStale: now > entry.freshUntil };
  }

  set(
    key: string,
    value: T,
    overrides?: { freshTtlMs?: number; staleTtlMs?: number }
  ): void {
    const now = Date.now();
    const freshTtl = overrides?.freshTtlMs ?? this.defaultFreshTtlMs;
    const staleTtl = Math.max(overrides?.staleTtlMs ?? this.defaultStaleTtlMs, freshTtl);

    if (this.store.has(key)) {
      this.store.delete(key);
    } else if (this.store.size >= this.maxEntries) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey !== undefined) {
        this.store.delete(oldestKey);
      }
    }

    this.store.set(key, {
      value,
      freshUntil: now + freshTtl,
      staleUntil: now + staleTtl,
    });
  }

  async getOrFetch(
    key: string,
    fetcher: () => Promise<T>,
    overrides?: {
      freshTtlMs?: number;
      staleTtlMs?: number;
      shouldCache?: (value: T) => boolean;
    }
  ): Promise<T> {
    const cached = this.get(key);
    if (cached) {
      if (!cached.isStale) {
        this.hits += 1;
        return cached.value;
      }

      this.staleHits += 1;
      // Serve stale immediately and trigger at most one background refresh
      if (!this.inFlight.has(key)) {
        const bg = fetcher()
          .then((fresh) => {
            if (!overrides?.shouldCache || overrides.shouldCache(fresh)) {
              this.set(key, fresh, overrides);
            }
            return fresh;
          })
          .catch(() => cached.value)
          .finally(() => {
            this.inFlight.delete(key);
          });
        this.inFlight.set(key, bg);
      }
      return cached.value;
    }

    this.misses += 1;

    const existingFlight = this.inFlight.get(key);
    if (existingFlight) {
      return existingFlight;
    }

    const promise = fetcher()
      .then((value) => {
        if (!overrides?.shouldCache || overrides.shouldCache(value)) {
          this.set(key, value, overrides);
        }
        return value;
      })
      .finally(() => {
        this.inFlight.delete(key);
      });

    this.inFlight.set(key, promise);
    return promise;
  }

  delete(key: string): void {
    this.store.delete(key);
  }

  clear(): void {
    this.store.clear();
  }

  stats() {
    return {
      size: this.store.size,
      in_flight: this.inFlight.size,
      hits: this.hits,
      stale_hits: this.staleHits,
      misses: this.misses,
    };
  }
}

/**
 * Runs async work over `items` with bounded parallelism.
 */
export async function mapWithConcurrency<T, R>(
  items: readonly T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  if (items.length === 0) return [];
  const limit = Math.max(1, Math.min(concurrency, items.length));
  const results = new Array<R>(items.length);
  let cursor = 0;

  async function runWorker() {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await worker(items[idx], idx);
    }
  }

  await Promise.all(Array.from({ length: limit }, () => runWorker()));
  return results;
}
