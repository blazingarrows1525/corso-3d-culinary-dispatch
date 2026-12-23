import dns from "node:dns";
import type { PoolConfig } from "pg";

const g = globalThis as typeof globalThis & {
  __corsoPgConfigCache?: Map<string, PoolConfig>;
};

const reported = new Set<string>();

/**
 * The first of these settings that holds a Postgres address. Anything else, such as a
 * placeholder typed into a hosting dashboard, is ignored: connecting to it would fail every page.
 */
export function postgresUrl(...names: string[]): string | null {
  if (process.env.CORSO_DB_PATH === ":memory:") return null;
  for (const name of names) {
    const value = process.env[name]?.trim();
    if (!value) continue;
    if (/^postgres(ql)?:\/\/./.test(value)) return value;
    if (reported.has(name)) continue;
    reported.add(name);
    console.error(`[corso] ${name} is not a Postgres address, so it is ignored.`);
  }
  return null;
}

async function resolveViaPublicDns(hostname: string): Promise<string | null> {
  try {
    const resolver = new dns.promises.Resolver();
    resolver.setServers(["8.8.8.8", "1.1.1.1"]);
    const addrs = await resolver.resolve4(hostname);
    return addrs[0] || null;
  } catch {
    return null;
  }
}

async function resolveOsDnsFast(hostname: string, timeoutMs = 450): Promise<string | null> {
  return Promise.race([
    dns.promises
      .lookup(hostname, { family: 4 })
      .then((res) => res.address)
      .catch(() => null),
    new Promise<null>((resolve) => setTimeout(() => resolve(null), timeoutMs)),
  ]);
}

/**
 * Builds pg PoolConfig/ClientConfig while preserving strict TLS SNI/certificate
 * verification (`verify-full`). Locally falls back rapidly to public DNS (8.8.8.8 / 1.1.1.1)
 * if the host OS resolver stalls or returns ENOTFOUND for Neon endpoints.
 */
export async function buildPgConfig(connectionString: string): Promise<PoolConfig> {
  if (process.env.VERCEL) {
    return { connectionString };
  }

  g.__corsoPgConfigCache ??= new Map();
  const cached = g.__corsoPgConfigCache.get(connectionString);
  if (cached) return cached;

  try {
    const parsed = new URL(connectionString);
    const originalHost = parsed.hostname;
    const osAddr = await resolveOsDnsFast(originalHost, 450);
    if (osAddr) {
      const cfg = { connectionString };
      g.__corsoPgConfigCache.set(connectionString, cfg);
      return cfg;
    }

    const fallbackIp = await resolveViaPublicDns(originalHost);
    if (!fallbackIp) {
      return { connectionString };
    }

    const cfg: PoolConfig = {
      host: fallbackIp,
      port: Number(parsed.port || 5432),
      user: decodeURIComponent(parsed.username),
      password: decodeURIComponent(parsed.password),
      database: parsed.pathname.replace(/^\//, ""),
      ssl: {
        servername: originalHost,
        rejectUnauthorized: true,
      },
    };
    g.__corsoPgConfigCache.set(connectionString, cfg);
    return cfg;
  } catch {
    return { connectionString };
  }
}
