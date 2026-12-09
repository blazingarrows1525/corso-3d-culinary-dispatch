import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { attachDatabasePool } from "@vercel/functions";
import { Pool, type PoolClient } from "pg";
import { buildPgConfig } from "./pg-config";
import type { DbClient, SqlRunResult } from "./types";

export type { DbClient, SqlRunResult };

const SQLITE_SCHEMA_SQL = `
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  PRAGMA busy_timeout = 5000;

  CREATE TABLE IF NOT EXISTS _migrations (
    id TEXT PRIMARY KEY,
    applied_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    phone TEXT NOT NULL,
    role TEXT NOT NULL CHECK(role IN ('customer', 'courier', 'merchant', 'support_agent', 'admin')),
    password_hash TEXT NOT NULL,
    avatar_color TEXT NOT NULL,
    default_address TEXT NOT NULL,
    default_lat REAL NOT NULL,
    default_lng REAL NOT NULL,
    is_sandbox INTEGER NOT NULL DEFAULT 0,
    sandbox_id TEXT,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL,
    user_agent TEXT,
    ip_address TEXT,
    expires_at TEXT NOT NULL,
    revoked_at TEXT,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS restaurants (
    id TEXT PRIMARY KEY,
    slug TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    cuisine TEXT NOT NULL,
    tagline TEXT NOT NULL,
    description TEXT NOT NULL,
    rating REAL NOT NULL,
    review_count INTEGER NOT NULL,
    eta_min INTEGER NOT NULL,
    eta_max INTEGER NOT NULL,
    delivery_fee_cents INTEGER NOT NULL,
    min_order_cents INTEGER NOT NULL,
    kitchen_lat REAL NOT NULL,
    kitchen_lng REAL NOT NULL,
    district TEXT NOT NULL,
    accent_color TEXT NOT NULL,
    thermal_badge TEXT NOT NULL,
    is_open INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS menu_items (
    id TEXT PRIMARY KEY,
    restaurant_id TEXT NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    slug TEXT NOT NULL,
    category TEXT NOT NULL,
    description TEXT NOT NULL,
    price_cents INTEGER NOT NULL,
    calories INTEGER NOT NULL,
    protein_g INTEGER NOT NULL,
    carbs_g INTEGER NOT NULL,
    fat_g INTEGER NOT NULL,
    prep_minutes INTEGER NOT NULL,
    target_temp_c REAL NOT NULL,
    dietary_tags TEXT NOT NULL,
    allergens TEXT NOT NULL,
    model_3d_type TEXT NOT NULL,
    model_3d_config TEXT NOT NULL,
    modifiers_json TEXT NOT NULL,
    is_featured INTEGER NOT NULL DEFAULT 0,
    is_available INTEGER NOT NULL DEFAULT 1
  );

  CREATE TABLE IF NOT EXISTS promo_codes (
    code TEXT PRIMARY KEY,
    discount_type TEXT NOT NULL CHECK(discount_type IN ('percent', 'flat_cents', 'free_delivery')),
    discount_value INTEGER NOT NULL,
    min_subtotal_cents INTEGER NOT NULL,
    description TEXT NOT NULL,
    active INTEGER NOT NULL DEFAULT 1
  );

  CREATE TABLE IF NOT EXISTS orders (
    id TEXT PRIMARY KEY,
    customer_id TEXT NOT NULL REFERENCES users(id),
    restaurant_id TEXT NOT NULL REFERENCES restaurants(id),
    courier_id TEXT REFERENCES users(id),
    status TEXT NOT NULL CHECK(status IN (
      'PLACED', 'CONFIRMED', 'PREPARING', 'QUALITY_SEALED',
      'PICKED_UP', 'IN_TRANSIT', 'ARRIVING', 'DELIVERED', 'CANCELLED'
    )),
    subtotal_cents INTEGER NOT NULL,
    delivery_fee_cents INTEGER NOT NULL,
    thermal_vault_fee_cents INTEGER NOT NULL,
    tax_cents INTEGER NOT NULL,
    tip_cents INTEGER NOT NULL,
    discount_cents INTEGER NOT NULL,
    total_cents INTEGER NOT NULL,
    promo_code TEXT,
    payment_method TEXT NOT NULL,
    payment_last4 TEXT,
    payment_status TEXT NOT NULL,
    delivery_address TEXT NOT NULL,
    delivery_instructions TEXT,
    drop_zone_type TEXT NOT NULL,
    delivery_lat REAL NOT NULL,
    delivery_lng REAL NOT NULL,
    delivery_otp TEXT NOT NULL,
    otp_verified INTEGER NOT NULL DEFAULT 0,
    otp_attempts INTEGER NOT NULL DEFAULT 0,
    otp_locked_until TEXT,
    is_sandbox INTEGER NOT NULL DEFAULT 0,
    sandbox_id TEXT,
    seal_code TEXT NOT NULL,
    seal_intact INTEGER NOT NULL DEFAULT 1,
    target_temp_c REAL NOT NULL,
    current_temp_c REAL NOT NULL,
    progress_pct INTEGER NOT NULL DEFAULT 0,
    estimated_minutes_left INTEGER NOT NULL,
    idempotency_key TEXT UNIQUE,
    pod_summary TEXT,
    rating INTEGER,
    review_comment TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    delivered_at TEXT
  );

  CREATE TABLE IF NOT EXISTS order_items (
    id TEXT PRIMARY KEY,
    order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    menu_item_id TEXT NOT NULL REFERENCES menu_items(id),
    name TEXT NOT NULL,
    model_3d_type TEXT NOT NULL,
    quantity INTEGER NOT NULL,
    unit_price_cents INTEGER NOT NULL,
    modifiers_json TEXT NOT NULL,
    special_notes TEXT
  );

  CREATE TABLE IF NOT EXISTS order_evidence_events (
    id TEXT PRIMARY KEY,
    order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    seq INTEGER NOT NULL,
    stage TEXT NOT NULL,
    title TEXT NOT NULL,
    detail TEXT NOT NULL,
    actor_role TEXT NOT NULL,
    actor_name TEXT NOT NULL,
    temp_c REAL NOT NULL,
    tilt_deg REAL NOT NULL,
    seal_status TEXT NOT NULL,
    evidence_type TEXT NOT NULL,
    metadata_json TEXT NOT NULL,
    prev_hash TEXT NOT NULL,
    event_hash TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS order_telemetry_points (
    id TEXT PRIMARY KEY,
    order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    seq INTEGER NOT NULL,
    progress_pct REAL NOT NULL,
    lat REAL NOT NULL,
    lng REAL NOT NULL,
    altitude_m REAL NOT NULL,
    speed_kmh REAL NOT NULL,
    temp_c REAL NOT NULL,
    humidity_pct REAL NOT NULL,
    tilt_deg REAL NOT NULL,
    g_force REAL NOT NULL,
    recorded_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS chat_threads (
    id TEXT PRIMARY KEY,
    customer_id TEXT NOT NULL REFERENCES users(id),
    order_id TEXT REFERENCES orders(id),
    channel TEXT NOT NULL CHECK(channel IN ('ai', 'human')),
    status TEXT NOT NULL CHECK(status IN ('active', 'queued_human', 'assigned_human', 'resolved')),
    priority TEXT NOT NULL DEFAULT 'normal' CHECK(priority IN ('normal', 'high', 'urgent')),
    assigned_agent_id TEXT REFERENCES users(id),
    subject TEXT NOT NULL,
    handoff_summary TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS chat_messages (
    id TEXT PRIMARY KEY,
    thread_id TEXT NOT NULL REFERENCES chat_threads(id) ON DELETE CASCADE,
    sender_type TEXT NOT NULL CHECK(sender_type IN ('customer', 'ai', 'human_agent', 'system')),
    sender_id TEXT,
    sender_name TEXT NOT NULL,
    content TEXT NOT NULL,
    attachments_json TEXT NOT NULL,
    is_internal_note INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS audit_logs (
    id TEXT PRIMARY KEY,
    user_id TEXT,
    action TEXT NOT NULL,
    resource_type TEXT NOT NULL,
    resource_id TEXT,
    ip_address TEXT,
    status TEXT NOT NULL,
    detail TEXT,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS rate_limits (
    key TEXT PRIMARY KEY,
    count INTEGER NOT NULL,
    reset_at INTEGER NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_orders_customer ON orders(customer_id, created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);
  CREATE INDEX IF NOT EXISTS idx_orders_sandbox ON orders(sandbox_id);
  CREATE INDEX IF NOT EXISTS idx_evidence_order ON order_evidence_events(order_id, seq);
  CREATE INDEX IF NOT EXISTS idx_telemetry_order ON order_telemetry_points(order_id, seq);
  CREATE INDEX IF NOT EXISTS idx_threads_customer ON chat_threads(customer_id, updated_at DESC);
  CREATE INDEX IF NOT EXISTS idx_messages_thread ON chat_messages(thread_id, created_at ASC);
  CREATE INDEX IF NOT EXISTS idx_audit_user ON audit_logs(user_id, created_at DESC);
`;

export function translatePlaceholders(sql: string): string {
  let out = "";
  let inSingle = false;
  let idx = 0;
  for (let i = 0; i < sql.length; i += 1) {
    const ch = sql[i];
    if (ch === "'" && sql[i - 1] !== "\\") {
      inSingle = !inSingle;
      out += ch;
    } else if (!inSingle && ch === "?") {
      idx += 1;
      out += `$${idx}`;
    } else {
      out += ch;
    }
  }
  return out;
}

function makePgRunner(
  queryable: Pick<Pool, "query"> | Pick<PoolClient, "query">,
  parentPool?: Pool
): DbClient {
  return {
    dialect: "postgres",
    async get<T = Record<string, unknown>>(
      sql: string,
      ...params: unknown[]
    ): Promise<T | undefined> {
      const res = await queryable.query(translatePlaceholders(sql), params);
      return res.rows[0] as T | undefined;
    },
    async all<T = Record<string, unknown>>(
      sql: string,
      ...params: unknown[]
    ): Promise<T[]> {
      const res = await queryable.query(translatePlaceholders(sql), params);
      return res.rows as T[];
    },
    async run(sql: string, ...params: unknown[]): Promise<SqlRunResult> {
      const res = await queryable.query(translatePlaceholders(sql), params);
      return { changes: res.rowCount ?? 0 };
    },
    async exec(sql: string): Promise<void> {
      await queryable.query(sql);
    },
    async transaction<T>(fn: (tx: DbClient) => Promise<T>): Promise<T> {
      if (!parentPool) {
        return fn(this);
      }
      const client = await parentPool.connect();
      const txClient = makePgRunner(client);
      try {
        await client.query("BEGIN");
        const val = await fn(txClient);
        await client.query("COMMIT");
        return val;
      } catch (err) {
        await client.query("ROLLBACK").catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    },
    async close(): Promise<void> {
      if (parentPool) {
        await parentPool.end();
      }
    },
  };
}

class SqliteDbClient implements DbClient {
  readonly dialect = "sqlite" as const;
  private readonly sqlite: DatabaseSync;
  private txChain: Promise<unknown> = Promise.resolve();

  constructor(sqlite: DatabaseSync) {
    this.sqlite = sqlite;
  }

  async get<T = Record<string, unknown>>(
    sql: string,
    ...params: unknown[]
  ): Promise<T | undefined> {
    return this.sqlite.prepare(sql).get(...(params as SQLInputValue[])) as
      | T
      | undefined;
  }

  async all<T = Record<string, unknown>>(
    sql: string,
    ...params: unknown[]
  ): Promise<T[]> {
    return this.sqlite.prepare(sql).all(...(params as SQLInputValue[])) as T[];
  }

  async run(sql: string, ...params: unknown[]): Promise<SqlRunResult> {
    const info = this.sqlite.prepare(sql).run(...(params as SQLInputValue[]));
    return { changes: Number(info.changes ?? 0) };
  }

  async exec(sql: string): Promise<void> {
    this.sqlite.exec(sql);
  }

  async transaction<T>(fn: (tx: DbClient) => Promise<T>): Promise<T> {
    const runTx = async () => {
      this.sqlite.exec("BEGIN");
      try {
        const res = await fn(this);
        this.sqlite.exec("COMMIT");
        return res;
      } catch (err) {
        try {
          this.sqlite.exec("ROLLBACK");
        } catch {
          // ignore
        }
        throw err;
      }
    };
    const next = this.txChain.then(runTx, runTx);
    this.txChain = next.catch(() => {});
    return next;
  }

  async close(): Promise<void> {
    this.sqlite.close();
  }
}

const g = globalThis as typeof globalThis & {
  __corsoDbClient?: DbClient;
  __corsoDbReady?: boolean;
  __corsoDbInit?: Promise<DbClient>;
};

function resolveSqlitePath(): string {
  const configured = process.env.CORSO_DB_PATH;
  if (configured === ":memory:") return ":memory:";
  const defaultPath = process.env.VERCEL
    ? path.join(os.tmpdir(), "corso.db")
    : path.join(process.cwd(), "data", "corso.db");
  const target = configured
    ? path.resolve(/*turbopackIgnore: true*/ process.cwd(), configured)
    : defaultPath;
  const dir = path.dirname(target);
  try {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    return target;
  } catch {
    const tmpFallback = path.join(os.tmpdir(), "corso.db");
    const tmpDir = path.dirname(tmpFallback);
    if (!fs.existsSync(tmpDir)) {
      fs.mkdirSync(tmpDir, { recursive: true });
    }
    return tmpFallback;
  }
}

export async function runMigrations(db: DbClient): Promise<void> {
  if (db.dialect === "sqlite") {
    await db.exec(SQLITE_SCHEMA_SQL);
    const addCols = [
      "ALTER TABLE users ADD COLUMN is_sandbox INTEGER NOT NULL DEFAULT 0",
      "ALTER TABLE users ADD COLUMN sandbox_id TEXT",
      "ALTER TABLE orders ADD COLUMN otp_attempts INTEGER NOT NULL DEFAULT 0",
      "ALTER TABLE orders ADD COLUMN otp_locked_until TEXT",
      "ALTER TABLE orders ADD COLUMN is_sandbox INTEGER NOT NULL DEFAULT 0",
      "ALTER TABLE orders ADD COLUMN sandbox_id TEXT",
    ];
    for (const stmt of addCols) {
      try {
        await db.exec(stmt);
      } catch {
        // already applied
      }
    }
    return;
  }

  const migrationPath = path.join(
    /*turbopackIgnore: true*/ process.cwd(),
    "src",
    "lib",
    "db",
    "migrations",
    "001_initial.sql"
  );
  const sqlText = fs.readFileSync(migrationPath, "utf8");
  await db.exec(sqlText);
  await db.run(
    `INSERT INTO _migrations (id, applied_at) VALUES (?, ?) ON CONFLICT (id) DO NOTHING`,
    "001_initial",
    new Date().toISOString()
  );
}

function getPgConnectionString(): string | null {
  if (process.env.CORSO_DB_PATH === ":memory:") return null;
  return (
    process.env.DATABASE_URL?.trim() ||
    process.env.POSTGRES_URL?.trim() ||
    null
  );
}

export async function getDb(): Promise<DbClient> {
  if (g.__corsoDbClient && g.__corsoDbReady) {
    return g.__corsoDbClient;
  }
  // Single-flight: concurrent callers on a cold instance share one initialization.
  // Without this, parallel queries each opened, migrated and seeded their own
  // database, and on file-backed SQLite they blocked each other (~16 s cold starts).
  if (!g.__corsoDbInit) {
    g.__corsoDbInit = initDb().catch((err) => {
      g.__corsoDbInit = undefined;
      throw err;
    });
  }
  return g.__corsoDbInit;
}

async function initDb(): Promise<DbClient> {

  const pgUrl = getPgConnectionString();
  if (pgUrl) {
    const pgCfg = await buildPgConfig(pgUrl);
    const pool = new Pool({
      ...pgCfg,
      max: 10,
      idleTimeoutMillis: 15_000,
    });
    pool.on("error", () => {
      // Prevent idle Neon socket resets from crashing Node process
    });
    attachDatabasePool(pool);
    const pgClient = makePgRunner(pool, pool);
    g.__corsoDbClient = pgClient;
    g.__corsoDbReady = true;
    return pgClient;
  }

  // Local SQLite driver for isolated unit tests / zero-Postgres local fallback
  const dbPath = resolveSqlitePath();
  const raw = new DatabaseSync(dbPath);
  const sqliteClient = new SqliteDbClient(raw);
  await runMigrations(sqliteClient);

  // Without Postgres (tests, or a deployment missing DATABASE_URL) the SQLite
  // fallback self-seeds so the app degrades to demo data, never an empty site.
  // seedDatabase() is idempotent: it returns early once restaurants exist.
  const { seedDatabase } = await import("../seed");
  await seedDatabase(sqliteClient);
  if (process.env.VERCEL) {
    console.warn(
      "[corso] DATABASE_URL is not set: using per-instance SQLite demo data. Data will not persist across instances."
    );
  }

  g.__corsoDbClient = sqliteClient;
  g.__corsoDbReady = true;
  return sqliteClient;
}

export async function resetTestDatabase(): Promise<void> {
  if (g.__corsoDbClient) {
    try {
      await g.__corsoDbClient.close();
    } catch {
      // ignore
    }
    g.__corsoDbClient = undefined;
    g.__corsoDbReady = false;
  }
  g.__corsoDbInit = undefined;
  await getDb();
}
