interface CacheEntry<T> {
  expiresAt: number;
  value?: T;
  inflight?: Promise<T>;
}

const g = globalThis as unknown as {
  __corsoSsrCache?: Map<string, CacheEntry<unknown>>;
};

function getStore(): Map<string, CacheEntry<unknown>> {
  if (!g.__corsoSsrCache) {
    g.__corsoSsrCache = new Map<string, CacheEntry<unknown>>();
  }
  return g.__corsoSsrCache;
}

export async function getCachedSsr<T>(
  key: string,
  ttlMs: number,
  loader: () => Promise<T>
): Promise<T> {
  const store = getStore();
  const now = Date.now();
  const existing = store.get(key) as CacheEntry<T> | undefined;

  if (existing?.value !== undefined && existing.expiresAt > now) {
    return existing.value;
  }
  if (existing?.inflight) {
    return existing.inflight;
  }

  const inflight = loader()
    .then((value) => {
      store.set(key, {
        value,
        expiresAt: Date.now() + ttlMs,
      });
      return value;
    })
    .catch((err) => {
      if (existing?.value !== undefined) {
        return existing.value;
      }
      store.delete(key);
      throw err;
    });

  store.set(key, {
    value: existing?.value,
    expiresAt: existing?.expiresAt ?? 0,
    inflight,
  });

  return inflight;
}

export function invalidateSsrCache(prefix?: string): void {
  const store = getStore();
  if (!prefix) {
    store.clear();
    return;
  }
  for (const k of store.keys()) {
    if (k.startsWith(prefix)) {
      store.delete(k);
    }
  }
}
