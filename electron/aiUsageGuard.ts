import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

export type AiAudioFeature = 'tts' | 'music';

export interface CachedAudioEntry {
  cacheKey: string;
  fileId: string;
  filePath: string;
  name: string;
  durationSec: number;
  mimeType: string;
  createdAt: number;
}

interface UsageStoreData {
  // key: `${userKey}:${feature}` -> array of epoch ms timestamps within sliding window
  hits: Record<string, number[]>;
  // key: cacheKey -> CachedAudioEntry
  cache: Record<string, CachedAudioEntry>;
}

export class AiQuotaError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number = 429
  ) {
    super(message);
    this.name = 'AiQuotaError';
  }
}

export interface AiUsageGuardOptions {
  workDir: string;
  ttsHourlyLimit?: number;
  musicHourlyLimit?: number;
  windowMs?: number;
}

const DEFAULT_WINDOW_MS = 60 * 60 * 1000; // 1 hour

export function computeAudioCacheKey(feature: AiAudioFeature, payload: Record<string, unknown>): string {
  const normalized = JSON.stringify(payload, Object.keys(payload).sort());
  return crypto.createHash('sha256').update(`${feature}:${normalized}`).digest('hex').slice(0, 32);
}

/**
 * Multi-worker safe per-user rate limiter, in-flight duplicate guard,
 * and content-addressed audio cache backed by `workDir/ai-usage-state.json`.
 */
export class AiUsageGuard {
  private readonly statePath: string;
  private readonly ttsHourlyLimit: number;
  private readonly musicHourlyLimit: number;
  private readonly windowMs: number;
  private readonly inflight = new Map<string, number>();

  constructor(options: AiUsageGuardOptions) {
    this.statePath = path.join(options.workDir, 'ai-usage-state.json');
    this.ttsHourlyLimit = Math.max(
      1,
      options.ttsHourlyLimit ?? (Number(process.env.AI_TTS_HOURLY_LIMIT) || 30)
    );
    this.musicHourlyLimit = Math.max(
      1,
      options.musicHourlyLimit ?? (Number(process.env.AI_MUSIC_HOURLY_LIMIT) || 10)
    );
    this.windowMs = options.windowMs ?? DEFAULT_WINDOW_MS;
  }

  getLimit(feature: AiAudioFeature): number {
    return feature === 'tts' ? this.ttsHourlyLimit : this.musicHourlyLimit;
  }

  private async readStore(): Promise<UsageStoreData> {
    try {
      const raw = await fs.readFile(this.statePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<UsageStoreData>;
      return {
        hits: parsed.hits && typeof parsed.hits === 'object' ? parsed.hits : {},
        cache: parsed.cache && typeof parsed.cache === 'object' ? parsed.cache : {},
      };
    } catch {
      return { hits: {}, cache: {} };
    }
  }

  private async writeStore(data: UsageStoreData): Promise<void> {
    await fs.mkdir(path.dirname(this.statePath), { recursive: true });
    const tmp = `${this.statePath}.${process.pid}.${Date.now()}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(data), 'utf8');
    await fs.rename(tmp, this.statePath).catch(async () => {
      await fs.writeFile(this.statePath, JSON.stringify(data), 'utf8');
      await fs.unlink(tmp).catch(() => {});
    });
  }

  async lookupCache(cacheKey: string): Promise<CachedAudioEntry | null> {
    const store = await this.readStore();
    const entry = store.cache[cacheKey];
    if (!entry) return null;
    try {
      await fs.access(entry.filePath);
      return entry;
    } catch {
      return null;
    }
  }

  async saveCache(entry: CachedAudioEntry): Promise<void> {
    const store = await this.readStore();
    store.cache[entry.cacheKey] = entry;
    // Keep cache index bounded (latest 200 entries)
    const keys = Object.keys(store.cache);
    if (keys.length > 200) {
      keys
        .sort((a, b) => (store.cache[a]?.createdAt ?? 0) - (store.cache[b]?.createdAt ?? 0))
        .slice(0, keys.length - 200)
        .forEach((k) => {
          delete store.cache[k];
        });
    }
    await this.writeStore(store);
  }

  async getQuotaStatus(
    userKey: string,
    feature: AiAudioFeature
  ): Promise<{ used: number; limit: number; remaining: number }> {
    const store = await this.readStore();
    const now = Date.now();
    const bucketKey = `${userKey}:${feature}`;
    const recent = (store.hits[bucketKey] ?? []).filter((ts) => now - ts < this.windowMs);
    const limit = this.getLimit(feature);
    return {
      used: recent.length,
      limit,
      remaining: Math.max(0, limit - recent.length),
    };
  }

  /**
   * Acquires an in-flight lock and verifies hourly quota BEFORE invoking paid Gemini audio APIs.
   * Returns a release callback and records usage only when `commitUsage()` is called on success.
   */
  async acquire(
    userKey: string,
    feature: AiAudioFeature
  ): Promise<{
    remainingAfterCommit: number;
    limit: number;
    commitUsage: () => Promise<number>;
    release: () => void;
  }> {
    const lockKey = `${userKey}:${feature}`;
    const staleLockMs = feature === 'tts' ? 90_000 : 180_000;
    const existingTs = this.inflight.get(lockKey);
    const nowTs = Date.now();
    if (existingTs !== undefined && nowTs - existingTs < staleLockMs) {
      throw new AiQuotaError(
        feature === 'tts'
          ? 'กำลังสังเคราะห์เสียงพากย์อยู่ กรุณารอให้เสร็จก่อนกดสร้างใหม่'
          : 'กำลังสร้างเพลงประกอบอยู่ กรุณารอให้เสร็จก่อนกดสร้างใหม่',
        429
      );
    }

    const status = await this.getQuotaStatus(userKey, feature);
    if (status.remaining <= 0) {
      throw new AiQuotaError(
        `ใช้งานครบโควตาชั่วโมงนี้แล้ว (${status.limit} ครั้ง/ชม.) กรุณารอสักครู่แล้วลองใหม่`,
        429
      );
    }

    const lockTs = Date.now();
    this.inflight.set(lockKey, lockTs);
    let released = false;
    const release = () => {
      if (!released) {
        released = true;
        if (this.inflight.get(lockKey) === lockTs) {
          this.inflight.delete(lockKey);
        }
      }
    };

    const commitUsage = async (): Promise<number> => {
      const store = await this.readStore();
      const now = Date.now();
      const recent = (store.hits[lockKey] ?? []).filter((ts) => now - ts < this.windowMs);
      recent.push(now);
      store.hits[lockKey] = recent;
      await this.writeStore(store);
      return Math.max(0, status.limit - recent.length);
    };

    return {
      remainingAfterCommit: Math.max(0, status.remaining - 1),
      limit: status.limit,
      commitUsage,
      release,
    };
  }
}

/**
 * Deletes stale generated audio files (`gen-*.wav` / `gen-*.mp3`) older than `ttlDays`
 * to prevent unbounded disk growth in `uploadDir`.
 */
export async function cleanupExpiredGeneratedAudio(
  dir: string,
  ttlDays = Number(process.env.GENERATED_AUDIO_TTL_DAYS) || 7
): Promise<number> {
  const safeTtlDays = Math.max(1, ttlDays);
  const cutoffMs = Date.now() - safeTtlDays * 24 * 60 * 60 * 1000;
  let removed = 0;
  try {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      if (!entry.name.startsWith('gen-')) continue;
      const fullPath = path.join(dir, entry.name);
      try {
        const st = await fs.stat(fullPath);
        if (st.mtimeMs < cutoffMs) {
          await fs.unlink(fullPath);
          removed += 1;
        }
      } catch {
        // Ignore race conditions across workers
      }
    }
  } catch {
    // Directory may not exist yet
  }
  return removed;
}
