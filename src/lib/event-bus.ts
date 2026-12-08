import { EventEmitter } from "node:events";
import { Client } from "pg";
import { getDb } from "./db";
import { buildPgConfig } from "./db/pg-config";
import { invalidateSsrCache } from "./ssr-cache";

interface PubSubEnvelope {
  kind: "order" | "chat";
  id: string;
  ts: number;
}

const g = globalThis as typeof globalThis & {
  __corsoEventBus?: EventEmitter;
  __corsoPgListener?: Client | null;
  __corsoPgListenerConnecting?: Promise<void> | null;
};

function getBus(): EventEmitter {
  if (!g.__corsoEventBus) {
    g.__corsoEventBus = new EventEmitter();
    g.__corsoEventBus.setMaxListeners(300);
  }
  return g.__corsoEventBus;
}

function getListenUrl(): string | null {
  if (process.env.CORSO_DB_PATH === ":memory:") return null;
  return (
    process.env.DATABASE_URL_DIRECT?.trim() ||
    process.env.DATABASE_URL?.trim() ||
    process.env.POSTGRES_URL?.trim() ||
    null
  );
}

async function ensurePgListener(): Promise<void> {
  const url = getListenUrl();
  if (!url || g.__corsoPgListener) return;
  if (g.__corsoPgListenerConnecting) return g.__corsoPgListenerConnecting;

  g.__corsoPgListenerConnecting = (async () => {
    const cfg = await buildPgConfig(url);
    const client = new Client(cfg);
    client.on("error", () => {
      g.__corsoPgListener = null;
      client.end().catch(() => {});
    });
    client.on("end", () => {
      g.__corsoPgListener = null;
    });
    client.on("notification", (msg) => {
      if (msg.channel !== "corso_events" || !msg.payload) return;
      try {
        const parsed = JSON.parse(msg.payload) as PubSubEnvelope;
        const bus = getBus();
        if (parsed.kind === "order") {
          bus.emit(`pg:order:${parsed.id}`, parsed);
        } else if (parsed.kind === "chat") {
          bus.emit(`pg:chat:${parsed.id}`, parsed);
        }
      } catch {
        // ignore malformed notification
      }
    });

    await client.connect();
    await client.query("LISTEN corso_events");
    g.__corsoPgListener = client;
  })().finally(() => {
    g.__corsoPgListenerConnecting = null;
  });

  return g.__corsoPgListenerConnecting;
}

async function publishPgNotify(envelope: PubSubEnvelope): Promise<void> {
  if (!getListenUrl()) return;
  try {
    const db = await getDb();
    if (db.dialect === "postgres") {
      await db.get(`SELECT pg_notify('corso_events', ?)`, JSON.stringify(envelope));
    }
  } catch {
    // non-fatal pub/sub notify error
  }
}

export { ensurePgListener as ensureRealtimeListener };

export async function emitOrderUpdate(orderId: string, payload: unknown): Promise<void> {
  invalidateSsrCache("page:home");
  invalidateSsrCache("ml-gates:");
  const bus = getBus();
  bus.emit(`order:${orderId}`, payload);
  bus.emit("ops:orders", { orderId, payload });
  await publishPgNotify({ kind: "order", id: orderId, ts: Date.now() });
}

export function subscribeOrderUpdate(
  orderId: string,
  handler: (payload: unknown) => void
): () => void {
  const bus = getBus();
  const localChannel = `order:${orderId}`;
  const pgChannel = `pg:order:${orderId}`;
  bus.on(localChannel, handler);
  bus.on(pgChannel, handler);
  void ensurePgListener().catch(() => {});
  return () => {
    bus.off(localChannel, handler);
    bus.off(pgChannel, handler);
  };
}

export async function emitChatUpdate(threadId: string, payload: unknown): Promise<void> {
  const bus = getBus();
  bus.emit(`chat:${threadId}`, payload);
  bus.emit("ops:chat", { threadId, payload });
  await publishPgNotify({ kind: "chat", id: threadId, ts: Date.now() });
}

export function subscribeChatUpdate(
  threadId: string,
  handler: (payload: unknown) => void
): () => void {
  const bus = getBus();
  const localChannel = `chat:${threadId}`;
  const pgChannel = `pg:chat:${threadId}`;
  bus.on(localChannel, handler);
  bus.on(pgChannel, handler);
  void ensurePgListener().catch(() => {});
  return () => {
    bus.off(localChannel, handler);
    bus.off(pgChannel, handler);
  };
}
