import { EventEmitter } from "node:events";

const g = globalThis as typeof globalThis & {
  __corsoEventBus?: EventEmitter;
};

function getBus(): EventEmitter {
  if (!g.__corsoEventBus) {
    g.__corsoEventBus = new EventEmitter();
    g.__corsoEventBus.setMaxListeners(200);
  }
  return g.__corsoEventBus;
}

export function emitOrderUpdate(orderId: string, payload: unknown): void {
  const bus = getBus();
  bus.emit(`order:${orderId}`, payload);
  bus.emit("ops:orders", { orderId, payload });
}

export function subscribeOrderUpdate(
  orderId: string,
  handler: (payload: unknown) => void
): () => void {
  const bus = getBus();
  const channel = `order:${orderId}`;
  bus.on(channel, handler);
  return () => bus.off(channel, handler);
}

export function emitChatUpdate(threadId: string, payload: unknown): void {
  const bus = getBus();
  bus.emit(`chat:${threadId}`, payload);
  bus.emit("ops:chat", { threadId, payload });
}

export function subscribeChatUpdate(
  threadId: string,
  handler: (payload: unknown) => void
): () => void {
  const bus = getBus();
  const channel = `chat:${threadId}`;
  bus.on(channel, handler);
  return () => bus.off(channel, handler);
}

export function subscribeOpsOrders(handler: (payload: unknown) => void): () => void {
  const bus = getBus();
  bus.on("ops:orders", handler);
  return () => bus.off("ops:orders", handler);
}
