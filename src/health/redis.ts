import { Redis } from 'ioredis';

/** Connect budget for one Redis probe. Kept under READY_CHECK_TIMEOUT_MS so a dead server fails the probe, not the request. */
export const REDIS_CONNECT_TIMEOUT_MS = 1_000;

let client: Redis | undefined;

/**
 * One client per process, created on first use and reused by every probe. It connects in the background, so a
 * probe made while Redis is down fails fast (maxRetriesPerRequest) instead of queueing until the readiness timeout.
 */
function redisClient(url: string): Redis {
  client ??= new Redis(url, { connectTimeout: REDIS_CONNECT_TIMEOUT_MS, maxRetriesPerRequest: 1 });
  return client;
}

/** PINGs the Redis server at `url`. Resolves to 'PONG', rejects with the failure reason. */
export function pingRedis(url: string): Promise<string> {
  return redisClient(url).ping();
}

/** Closes the shared client on shutdown. Safe to call when no probe ever ran. */
export async function closeRedis(): Promise<void> {
  const c = client;
  client = undefined;
  if (!c) return;
  await c.quit().catch(() => c.disconnect());
}
