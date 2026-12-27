// Sliding-window rate limiter for Socket.IO handlers.
export type RateBucket =
  'room' | 'social' | 'action' | 'emote' | 'default' | 'ip';

interface BucketConfig {
  limit: number;
  windowMs: number;
}

const isProduction = process.env.NODE_ENV === 'production';

const DEFAULT_CONFIGS: Record<RateBucket, BucketConfig> = {
  room: {
    limit: Number(process.env.UNO_RATE_LIMIT_ROOM ?? (isProduction ? 25 : 250)),
    windowMs: 10_000,
  },
  // Counted per peer address rather than per socket, so a reconnect cannot
  // reset it. Generous: whole rooms share an address behind a proxy.
  ip: {
    limit: Number(process.env.UNO_RATE_LIMIT_IP ?? (isProduction ? 120 : 5000)),
    windowMs: 10_000,
  },
  social: {
    limit: Number(
      process.env.UNO_RATE_LIMIT_SOCIAL ?? (isProduction ? 30 : 120),
    ),
    windowMs: 10_000,
  },
  action: {
    limit: Number(
      process.env.UNO_RATE_LIMIT_ACTION ?? (isProduction ? 120 : 500),
    ),
    windowMs: 5_000,
  },
  emote: {
    limit: Number(process.env.UNO_RATE_LIMIT_EMOTE ?? (isProduction ? 4 : 20)),
    windowMs: 8_000,
  },
  default: {
    limit: Number(
      process.env.UNO_RATE_LIMIT_DEFAULT ?? (isProduction ? 60 : 250),
    ),
    windowMs: 10_000,
  },
};

const BUCKERS: readonly RateBucket[] = [
  'room',
  'social',
  'action',
  'emote',
  'default',
];

export class SocketRateLimiter {
  private readonly hits = new Map<string, number[]>();

  consume(socketId: string, bucket: RateBucket, now = Date.now()): void {
    this.take(`${socketId}:${bucket}`, bucket, now);
  }

  /** A budget that outlives any one connection, keyed by the caller. */
  consumeShared(key: string, bucket: RateBucket, now = Date.now()): void {
    this.take(`shared:${key}:${bucket}`, bucket, now);
  }

  private take(key: string, bucket: RateBucket, now: number): void {
    const config = DEFAULT_CONFIGS[bucket];
    if (!Number.isFinite(config.limit) || config.limit <= 0) return;

    const cutoff = now - config.windowMs;
    const timestamps = (this.hits.get(key) ?? []).filter((t) => t > cutoff);

    if (timestamps.length >= config.limit) {
      this.hits.set(key, timestamps);
      throw new Error('Too many requests. Please slow down a moment.');
    }

    timestamps.push(now);
    this.hits.set(key, timestamps);
  }

  clearSocket(socketId: string): void {
    for (const bucket of BUCKERS) {
      this.hits.delete(`${socketId}:${bucket}`);
    }
  }

  prune(now = Date.now()): void {
    for (const [key, timestamps] of this.hits) {
      const bucket = key.split(':').at(-1) as RateBucket;
      const windowMs = (DEFAULT_CONFIGS[bucket] ?? DEFAULT_CONFIGS.default)
        .windowMs;
      const fresh = timestamps.filter((t) => t > now - windowMs);
      if (fresh.length === 0) this.hits.delete(key);
      else this.hits.set(key, fresh);
    }
  }
}
