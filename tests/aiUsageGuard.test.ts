import { describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  AiQuotaError,
  AiUsageGuard,
  cleanupExpiredGeneratedAudio,
  computeAudioCacheKey,
} from '../electron/aiUsageGuard';

describe('AiUsageGuard (rate limit, single-flight lock, cache, TTL cleanup)', () => {
  it('enforces per-user hourly quota, blocks concurrent duplicate requests, and serves cached audio without extra quota', async () => {
    const workDir = await fs.mkdtemp(path.join(os.tmpdir(), 'form-studio-guard-'));
    try {
      const guard = new AiUsageGuard({ workDir, ttsHourlyLimit: 2 });

      // Acquire #1 and verify concurrent acquire is rejected
      const lease1 = await guard.acquire('user-1', 'tts');
      await expect(guard.acquire('user-1', 'tts')).rejects.toBeInstanceOf(AiQuotaError);

      const rem1 = await lease1.commitUsage();
      lease1.release();
      expect(rem1).toBe(1);

      // Save cached audio file
      const cachedFile = path.join(workDir, 'gen-vo-1.wav');
      await fs.writeFile(cachedFile, 'RIFFfakewav');
      const cacheKey = computeAudioCacheKey('tts', { text: 'สวัสดี', voice: 'Kore' });
      await guard.saveCache({
        cacheKey,
        fileId: 'gen-vo-1',
        filePath: cachedFile,
        name: 'VO: สวัสดี.wav',
        durationSec: 2.5,
        mimeType: 'audio/wav',
        createdAt: Date.now(),
      });

      const hit = await guard.lookupCache(cacheKey);
      expect(hit?.fileId).toBe('gen-vo-1');
      expect(hit?.durationSec).toBe(2.5);

      // Acquire #2 -> reaches hourly limit (2/2)
      const lease2 = await guard.acquire('user-1', 'tts');
      const rem2 = await lease2.commitUsage();
      lease2.release();
      expect(rem2).toBe(0);

      // Acquire #3 -> rejected with 429 quota exceeded
      await expect(guard.acquire('user-1', 'tts')).rejects.toMatchObject({
        statusCode: 429,
      });

      // Another user still has independent quota
      const otherStatus = await guard.getQuotaStatus('user-2', 'tts');
      expect(otherStatus.remaining).toBe(2);
    } finally {
      await fs.rm(workDir, { recursive: true, force: true }).catch(() => {});
    }
  });

  it('removes only expired gen-* files while keeping fresh files and regular uploads', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'form-studio-ttl-'));
    try {
      const oldGen = path.join(dir, 'gen-vo-old.wav');
      const freshGen = path.join(dir, 'gen-vo-fresh.wav');
      const regularUpload = path.join(dir, 'user-upload.mp3');

      await fs.writeFile(oldGen, 'old');
      await fs.writeFile(freshGen, 'fresh');
      await fs.writeFile(regularUpload, 'upload');

      // Backdate oldGen and regularUpload by 10 days
      const tenDaysAgo = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000);
      await fs.utimes(oldGen, tenDaysAgo, tenDaysAgo);
      await fs.utimes(regularUpload, tenDaysAgo, tenDaysAgo);

      const removed = await cleanupExpiredGeneratedAudio(dir, 7);
      expect(removed).toBe(1);

      await expect(fs.access(oldGen)).rejects.toThrow();
      await expect(fs.access(freshGen)).resolves.toBeUndefined();
      await expect(fs.access(regularUpload)).resolves.toBeUndefined();
    } finally {
      await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
    }
  });
});
