import dns from "node:dns";
import type { PoolConfig } from "pg";

async function resolveHostnameWithFallback(hostname: string): Promise<string | null> {
  try {
    const res = await dns.promises.lookup(hostname, { family: 4 });
    return res.address;
  } catch {
    try {
      const resolver = new dns.promises.Resolver();
      resolver.setServers(["8.8.8.8", "1.1.1.1"]);
      const addrs = await resolver.resolve4(hostname);
      return addrs[0] || null;
    } catch {
      return null;
    }
  }
}

/**
 * Builds pg PoolConfig/ClientConfig while preserving strict TLS SNI/certificate
 * verification (`verify-full`). Locally falls back to public DNS (8.8.8.8 / 1.1.1.1)
 * if the host OS resolver returns ENOTFOUND for Neon endpoints.
 */
export async function buildPgConfig(connectionString: string): Promise<PoolConfig> {
  if (process.env.VERCEL) {
    return { connectionString };
  }

  try {
    const parsed = new URL(connectionString);
    const originalHost = parsed.hostname;
    const osCanResolve = await dns.promises
      .lookup(originalHost, { family: 4 })
      .then(() => true)
      .catch(() => false);

    if (osCanResolve) {
      return { connectionString };
    }

    const fallbackIp = await resolveHostnameWithFallback(originalHost);
    if (!fallbackIp) {
      return { connectionString };
    }

    return {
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
  } catch {
    return { connectionString };
  }
}
