import { Redis } from "@upstash/redis";

const STORE_KEY = "__lanternChessMemoryRedis";

function memoryStore() {
  if (!globalThis[STORE_KEY]) {
    globalThis[STORE_KEY] = {
      values: new Map(),
      sorted: new Map(),
    };
  }
  return globalThis[STORE_KEY];
}

/**
 * Minimal in-memory stand-in for the handful of Redis commands this app uses.
 * It keeps local development and self-hosted demos working without Upstash.
 * Data lives in memory, so it disappears when the server restarts.
 */
class MemoryRedis {
  constructor(store) {
    this.store = store;
  }

  entry(key) {
    const entry = this.store.values.get(key);
    if (!entry) return null;
    if (entry.expiresAt && entry.expiresAt <= Date.now()) {
      this.store.values.delete(key);
      return null;
    }
    return entry;
  }

  async get(key) {
    const entry = this.entry(key);
    return entry ? JSON.parse(entry.value) : null;
  }

  async mget(keys = []) {
    const list = Array.isArray(keys) ? keys : [keys];
    return Promise.all(list.map((key) => this.get(key)));
  }

  async set(key, value, options = {}) {
    if (options.nx && this.entry(key)) return null;
    this.store.values.set(key, {
      value: JSON.stringify(value),
      expiresAt: options.ex ? Date.now() + options.ex * 1000 : 0,
    });
    return "OK";
  }

  async expire(key, seconds) {
    const entry = this.entry(key);
    if (!entry) return 0;
    entry.expiresAt = Date.now() + seconds * 1000;
    return 1;
  }

  async del(key) {
    this.store.values.delete(key);
    this.store.sorted.delete(key);
    return 1;
  }

  // Only used for the compare-and-delete room lock.
  async eval(_script, keys = [], args = []) {
    const [key] = keys;
    const [expected] = args;
    const entry = this.entry(key);
    if (entry && JSON.parse(entry.value) === expected) {
      this.store.values.delete(key);
      return 1;
    }
    return 0;
  }

  sortedSet(key) {
    if (!this.store.sorted.has(key)) this.store.sorted.set(key, new Map());
    return this.store.sorted.get(key);
  }

  async zadd(key, ...items) {
    const set = this.sortedSet(key);
    const entries = items.flat();
    let added = 0;
    for (const item of entries) {
      const score = Number(item.score);
      if (!set.has(item.member)) added += 1;
      set.set(item.member, score);
    }
    return added;
  }

  async zrange(key, start, stop, options = {}) {
    const set = this.sortedSet(key);
    const items = [...set.entries()]
      .map(([member, score]) => ({ member, score }))
      .sort((a, b) => (a.score - b.score) || a.member.localeCompare(b.member));
    const ordered = options.rev ? items.reverse() : items;
    const length = ordered.length;
    const from = start < 0 ? Math.max(length + start, 0) : start;
    const to = stop < 0 ? length + stop : stop;
    if (to < from) return [];
    return ordered.slice(from, to + 1).map((item) => item.member);
  }

  async zrem(key, ...members) {
    const set = this.sortedSet(key);
    let removed = 0;
    for (const member of members.flat()) {
      if (set.delete(member)) removed += 1;
    }
    return removed;
  }
}

let warned = false;
let sharedClient = null;

export function makeRedis() {
  if (sharedClient) return sharedClient;

  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;

  if (url && token) {
    sharedClient = Redis.fromEnv();
    return sharedClient;
  }

  // Vercel needs a real database: every request may hit a different instance.
  if (process.env.VERCEL) return null;

  if (!warned) {
    warned = true;
    console.warn(
      "[lantern-chess] Upstash Redis is not configured. Using in-memory storage for this process; rooms will not survive a restart."
    );
  }
  sharedClient = new MemoryRedis(memoryStore());
  return sharedClient;
}
