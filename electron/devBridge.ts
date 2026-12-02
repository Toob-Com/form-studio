import type { IncomingMessage, ServerResponse } from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import dotenv from 'dotenv';
import type {
  AiAnalyzeMusicRequest,
  AiGenerateMusicRequest,
  AiGeneratePlanRequest,
  AiSuggestMusicPromptRequest,
  AiSuggestVoiceoverRequest,
  AiSynthesizeSpeechRequest,
  AiTranscribeAudioFileRequest,
  AiTranscribeRequest,
  ExportProgress,
  ExportRequest,
  ExportResult,
  GeminiModelId,
  ImageOverlay,
  MediaAsset,
  MusicJobStatusResponse,
  PreviewSnapshotRequest,
  SavedProjectData,
  TimelineClip,
  VoiceoverClip,
} from '../shared/types';
import { AiService } from './aiService';
import {
  AiQuotaError,
  AiUsageGuard,
  cleanupExpiredGeneratedAudio,
  computeAudioCacheKey,
} from './aiUsageGuard';
import { AuthError, AuthService, buildAuthConfigFromEnv } from './authService';
import { SettingsStore } from './settingsStore';
import {
  probeAudioFile,
  probeMediaFile,
  renderPreviewSnapshot,
  renderProjectVideo,
} from './videoEngine';

interface PersistedExportJob {
  jobId: string;
  status: 'running' | 'done' | 'error' | 'cancelled';
  progress: ExportProgress;
  createdAt: number;
  updatedAt: number;
  fileName: string;
  outputPath: string;
  result?: ExportResult & { downloadUrl: string };
  error?: string;
}

interface ExportJobState extends PersistedExportJob {
  cancel?: () => void;
}

const SAFE_ID_RE = /^[a-zA-Z0-9_-]{8,80}$/;

export interface WebApiBridgeOptions {
  isProductionServer?: boolean;
  authService?: AuthService;
  aiService?: AiService;
  workDir?: string;
}

function getDevUserDataDir(workDir: string, isProductionServer: boolean): string {
  if (process.env.FORM_DATA_DIR) return path.resolve(process.env.FORM_DATA_DIR);
  if (isProductionServer) return path.join(workDir, 'settings');
  const appData = process.env.APPDATA || path.join(os.homedir(), '.config');
  return path.join(appData, 'thai-edit-ai');
}

function isPathInsideDir(candidatePath: string, rootDir: string): boolean {
  const resolvedCandidate = path.resolve(candidatePath);
  const resolvedRoot = path.resolve(rootDir);
  if (process.platform === 'win32') {
    const a = resolvedCandidate.toLowerCase();
    const b = resolvedRoot.toLowerCase();
    return a.startsWith(b.endsWith(path.sep) ? b : b + path.sep);
  }
  return resolvedCandidate.startsWith(
    resolvedRoot.endsWith(path.sep) ? resolvedRoot : resolvedRoot + path.sep
  );
}

class HttpError extends Error {
  statusCode: number;
  constructor(statusCode: number, message: string) {
    super(message);
    this.statusCode = statusCode;
  }
}

async function saveStreamWithLimit(
  req: IncomingMessage,
  destPath: string,
  maxBytes: number
): Promise<void> {
  let received = 0;
  await new Promise<void>((resolve, reject) => {
    const out = fs.createWriteStream(destPath);
    let aborted = false;

    const fail = (err: Error) => {
      if (aborted) return;
      aborted = true;
      out.destroy();
      void fsp.unlink(destPath).catch(() => {});
      reject(err);
    };

    req.on('data', (chunk: Buffer) => {
      received += chunk.length;
      if (received > maxBytes) {
        req.pause();
        fail(
          new HttpError(
            413,
            `ไฟล์มีขนาดเกินกำหนด (สูงสุด ${Math.round(maxBytes / (1024 * 1024))} MB)`
          )
        );
      }
    });
    req.on('error', (err) => fail(err));
    out.on('error', (err) => fail(err));
    out.on('finish', () => {
      if (!aborted) resolve();
    });
    req.pipe(out);
  });
}

function sendJson(res: ServerResponse, statusCode: number, data: unknown): void {
  const payload = JSON.stringify(data);
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(payload);
}

async function readRawBody(req: IncomingMessage, maxBytes = 1024 * 1024): Promise<string> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > maxBytes) {
      throw new HttpError(413, 'Request body too large');
    }
    chunks.push(buf);
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function readJsonBody<T>(req: IncomingMessage): Promise<T> {
  const raw = await readRawBody(req, 20 * 1024 * 1024);
  return (raw ? JSON.parse(raw) : {}) as T;
}

function getContentTypeForExt(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  const map: Record<string, string> = {
    '.mp4': 'video/mp4',
    '.mov': 'video/quicktime',
    '.webm': 'video/webm',
    '.mkv': 'video/x-matroska',
    '.avi': 'video/x-msvideo',
    '.m4v': 'video/x-m4v',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.gif': 'image/gif',
    '.bmp': 'image/bmp',
    '.mp3': 'audio/mpeg',
    '.wav': 'audio/wav',
    '.m4a': 'audio/mp4',
    '.aac': 'audio/aac',
    '.ogg': 'audio/ogg',
    '.oga': 'audio/ogg',
    '.opus': 'audio/opus',
    '.flac': 'audio/flac',
    '.aif': 'audio/aiff',
    '.aiff': 'audio/aiff',
    '.caf': 'audio/x-caf',
  };
  return map[ext] ?? 'application/octet-stream';
}

function inferAudioExtFromContentType(contentType?: string): string {
  const mime = (contentType ?? '').split(';')[0].trim().toLowerCase();
  if (mime === 'audio/mp4' || mime === 'audio/x-m4a' || mime === 'audio/m4a') return '.m4a';
  if (mime === 'audio/wav' || mime === 'audio/x-wav' || mime === 'audio/wave') return '.wav';
  if (mime === 'audio/aac' || mime === 'audio/x-aac') return '.aac';
  if (mime === 'audio/ogg' || mime === 'application/ogg') return '.ogg';
  if (mime === 'audio/opus') return '.opus';
  if (mime === 'audio/flac' || mime === 'audio/x-flac') return '.flac';
  if (mime === 'audio/aiff' || mime === 'audio/x-aiff') return '.aiff';
  if (mime === 'audio/x-caf') return '.caf';
  return '.mp3';
}

async function streamFileWithRanges(
  req: IncomingMessage,
  res: ServerResponse,
  filePath: string
): Promise<void> {
  const stat = await fsp.stat(filePath);
  const total = stat.size;
  const contentType = getContentTypeForExt(filePath);
  const range = req.headers.range;

  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (!match) {
      res.statusCode = 416;
      res.end();
      return;
    }
    const start = match[1] ? Number(match[1]) : 0;
    const end = match[2] ? Math.min(total - 1, Number(match[2])) : total - 1;
    if (start > end || start >= total) {
      res.statusCode = 416;
      res.setHeader('Content-Range', `bytes */${total}`);
      res.end();
      return;
    }
    res.statusCode = 206;
    res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Length', String(end - start + 1));
    res.setHeader('Content-Type', contentType);
    fs.createReadStream(filePath, { start, end }).pipe(res);
    return;
  }

  res.statusCode = 200;
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Content-Length', String(total));
  res.setHeader('Content-Type', contentType);
  fs.createReadStream(filePath).pipe(res);
}

export function createDevApiMiddleware(
  projectRoot: string,
  options: WebApiBridgeOptions = {}
) {
  const isProd = Boolean(options.isProductionServer);
  dotenv.config({ path: path.join(projectRoot, '.env'), override: !isProd });

  const workDir = options.workDir
    ? path.resolve(options.workDir)
    : process.env.FORM_WORK_DIR
      ? path.resolve(process.env.FORM_WORK_DIR)
      : path.join(os.tmpdir(), 'thai-edit-web-bridge');
  const uploadDir = path.join(workDir, 'uploads');
  const exportDir = path.join(workDir, 'exports');
  const musicJobDir = path.join(workDir, 'music-jobs');

  const maxUploadMb = Math.max(20, Number(process.env.MAX_UPLOAD_MB) || 500);
  const maxUploadBytes = maxUploadMb * 1024 * 1024;
  const ttlHours = Math.max(1, Number(process.env.TEMP_FILE_TTL_HOURS) || 12);
  const ttlMs = ttlHours * 60 * 60 * 1000;

  const settingsStore = new SettingsStore(getDevUserDataDir(workDir, isProd));
  const aiService = options.aiService ?? new AiService(settingsStore);
  const authService = options.authService ?? new AuthService(buildAuthConfigFromEnv(isProd));
  const usageGuard = new AiUsageGuard({ workDir });

  // Periodically remove expired generated audio files (gen-*)
  void cleanupExpiredGeneratedAudio(uploadDir);
  const genAudioCleanupTimer = setInterval(() => {
    void cleanupExpiredGeneratedAudio(uploadDir);
  }, 6 * 60 * 60 * 1000);
  genAudioCleanupTimer.unref?.();

  const uploadedMedia = new Map<string, string>();
  const exportFiles = new Map<string, { filePath: string; fileName: string; createdAt: number }>();
  const exportJobs = new Map<string, ExportJobState>();
  const jobPersistChains = new Map<string, Promise<void>>();
  const musicJobs = new Map<string, MusicJobStatusResponse>();
  const maxConcurrentExports = Math.max(
    1,
    Number(process.env.MAX_CONCURRENT_EXPORTS) || (isProd ? 1 : 2)
  );

  const getMusicJobFilePath = (jobId: string): string | null => {
    if (!SAFE_ID_RE.test(jobId)) return null;
    const candidate = path.join(musicJobDir, `${jobId}.job.json`);
    return isPathInsideDir(candidate, musicJobDir) ? candidate : null;
  };

  const persistMusicJob = async (job: MusicJobStatusResponse): Promise<void> => {
    const file = getMusicJobFilePath(job.jobId);
    if (!file) return;
    const payload = JSON.stringify(job);
    const tmpFile = `${file}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    try {
      await fsp.mkdir(musicJobDir, { recursive: true });
      await fsp.writeFile(tmpFile, payload, 'utf8');
      await fsp.rename(tmpFile, file);
    } catch {
      await fsp.unlink(tmpFile).catch(() => {});
      await fsp.writeFile(file, payload, 'utf8').catch(() => {});
    }
  };

  const readPersistedMusicJob = async (jobId: string): Promise<MusicJobStatusResponse | null> => {
    const file = getMusicJobFilePath(jobId);
    if (!file) return null;
    try {
      const raw = await fsp.readFile(file, 'utf8');
      return JSON.parse(raw) as MusicJobStatusResponse;
    } catch {
      return null;
    }
  };

  const getJobFilePath = (jobId: string): string | null => {
    if (!SAFE_ID_RE.test(jobId)) return null;
    const candidate = path.join(exportDir, `${jobId}.job.json`);
    return isPathInsideDir(candidate, exportDir) ? candidate : null;
  };

  const getCancelFlagPath = (jobId: string): string | null => {
    if (!SAFE_ID_RE.test(jobId)) return null;
    const candidate = path.join(exportDir, `${jobId}.cancel`);
    return isPathInsideDir(candidate, exportDir) ? candidate : null;
  };

  const persistJobState = (job: ExportJobState): Promise<void> => {
    const jobFile = getJobFilePath(job.jobId);
    if (!jobFile) return Promise.resolve();
    const snapshot: PersistedExportJob = {
      jobId: job.jobId,
      status: job.status,
      createdAt: job.createdAt,
      updatedAt: job.updatedAt,
      fileName: job.fileName,
      outputPath: job.outputPath,
      progress: job.progress,
      result: job.result,
      error: job.error,
    };
    const payload = JSON.stringify(snapshot);
    const prev = jobPersistChains.get(job.jobId) ?? Promise.resolve();
    const next = prev
      .catch(() => {})
      .then(async () => {
        const tmpFile = `${jobFile}.${crypto.randomBytes(4).toString('hex')}.tmp`;
        try {
          await fsp.mkdir(exportDir, { recursive: true });
          await fsp.writeFile(tmpFile, payload, 'utf8');
          await fsp.rename(tmpFile, jobFile);
        } catch {
          await fsp.unlink(tmpFile).catch(() => {});
          await fsp.writeFile(jobFile, payload, 'utf8').catch(() => {});
        }
      })
      .finally(() => {
        if (jobPersistChains.get(job.jobId) === next) {
          jobPersistChains.delete(job.jobId);
        }
      });
    jobPersistChains.set(job.jobId, next);
    return next;
  };

  const readPersistedJob = async (jobId: string): Promise<PersistedExportJob | null> => {
    const jobFile = getJobFilePath(jobId);
    if (!jobFile) return null;
    try {
      const raw = await fsp.readFile(jobFile, 'utf8');
      return JSON.parse(raw) as PersistedExportJob;
    } catch {
      return null;
    }
  };

  const resolveUploadedMediaPath = (assetId: string): string | undefined => {
    if (!assetId) return undefined;
    const cached = uploadedMedia.get(assetId);
    if (cached) return cached;
    if (!SAFE_ID_RE.test(assetId)) return undefined;
    try {
      const entries = fs.readdirSync(uploadDir);
      const prefix = `${assetId}.`;
      const match = entries.find((name) => name.startsWith(prefix) || name === assetId);
      if (!match) return undefined;
      const full = path.join(uploadDir, match);
      if (isPathInsideDir(full, uploadDir)) {
        uploadedMedia.set(assetId, full);
        return full;
      }
    } catch {
      // uploadDir may not exist yet
    }
    return undefined;
  };

  // Periodic temp-file cleanup so long-running web servers don't fill disk
  const cleanupTempDir = async (dir: string) => {
    try {
      const entries = await fsp.readdir(dir);
      const now = Date.now();
      for (const name of entries) {
        const full = path.join(dir, name);
        try {
          const st = await fsp.stat(full);
          if (now - st.mtimeMs > ttlMs) {
            await fsp.unlink(full).catch(() => {});
          }
        } catch {
          // ignore race
        }
      }
    } catch {
      // dir may not exist yet
    }
  };

  const cleanupTimer = setInterval(() => {
    void cleanupTempDir(uploadDir);
    void cleanupTempDir(exportDir);
    const now = Date.now();
    for (const [id, job] of exportJobs.entries()) {
      if (job.status !== 'running' && now - job.createdAt > 2 * 60 * 60 * 1000) {
        exportJobs.delete(id);
      }
    }
    for (const [id, item] of exportFiles.entries()) {
      if (now - item.createdAt > ttlMs) {
        exportFiles.delete(id);
      }
    }
  }, 30 * 60 * 1000);
  cleanupTimer.unref?.();

  const assertServerAllowedPath = (filePath: string, label: string): string => {
    const resolved = path.resolve(filePath);
    if (isProd && !isPathInsideDir(resolved, uploadDir)) {
      throw new HttpError(403, `ไม่อนุญาตให้เข้าถึงไฟล์${label}นอกพื้นที่อัปโหลดของเซิร์ฟเวอร์`);
    }
    return resolved;
  };

  const mapClipPathsToServer = (clips: TimelineClip[]): TimelineClip[] =>
    clips.map((clip) => {
      const mapped = resolveUploadedMediaPath(clip.assetId);
      const target = mapped ?? clip.path;
      return { ...clip, path: assertServerAllowedPath(target, 'คลิป') };
    });

  const mapOverlayPathsToServer = (overlays?: ImageOverlay[]): ImageOverlay[] =>
    (overlays ?? []).map((ov) => {
      let target = ov.path;
      if (ov.mediaUrl?.startsWith('/api/media/stream/')) {
        const mediaId = ov.mediaUrl.slice('/api/media/stream/'.length);
        const mapped = resolveUploadedMediaPath(mediaId);
        if (mapped) target = mapped;
      }
      return { ...ov, path: assertServerAllowedPath(target, 'ภาพซ้อน') };
    });

  const mapBgmToServer = (bgm: ExportRequest['bgm']): ExportRequest['bgm'] => {
    if (!bgm?.path) return bgm;
    let target = bgm.path;
    if (bgm.mediaUrl?.startsWith('/api/media/stream/')) {
      const mediaId = bgm.mediaUrl.slice('/api/media/stream/'.length);
      const mapped = resolveUploadedMediaPath(mediaId);
      if (mapped) target = mapped;
    }
    return { ...bgm, path: assertServerAllowedPath(target, 'เพลงประกอบ') };
  };

  const mapVoiceoversToServer = (voiceovers?: VoiceoverClip[]): VoiceoverClip[] =>
    (voiceovers ?? []).map((vo) => {
      let target = vo.path;
      if (vo.mediaUrl?.startsWith('/api/media/stream/')) {
        const mediaId = vo.mediaUrl.slice('/api/media/stream/'.length);
        const mapped = resolveUploadedMediaPath(mediaId);
        if (mapped) target = mapped;
      }
      return { ...vo, path: assertServerAllowedPath(target, 'เสียงพากย์') };
    });

  const mapIntroToServer = (intro: ExportRequest['intro']): ExportRequest['intro'] => {
    if (!intro?.logoPath) return intro;
    let target = intro.logoPath;
    if (intro.logoMediaUrl?.startsWith('/api/media/stream/')) {
      const mediaId = intro.logoMediaUrl.slice('/api/media/stream/'.length);
      const mapped = resolveUploadedMediaPath(mediaId);
      if (mapped) target = mapped;
    }
    return { ...intro, logoPath: assertServerAllowedPath(target, 'โลโก้เปิดคลิป') };
  };

  const mapOutroToServer = (outro: ExportRequest['outro']): ExportRequest['outro'] => {
    if (!outro?.logoPath) return outro;
    let target = outro.logoPath;
    if (outro.logoMediaUrl?.startsWith('/api/media/stream/')) {
      const mediaId = outro.logoMediaUrl.slice('/api/media/stream/'.length);
      const mapped = resolveUploadedMediaPath(mediaId);
      if (mapped) target = mapped;
    }
    return { ...outro, logoPath: assertServerAllowedPath(target, 'โลโก้ปิดท้าย') };
  };

  return async function devApiMiddleware(
    req: IncomingMessage,
    res: ServerResponse,
    next: () => void
  ): Promise<void> {
    const reqUrl = req.url ?? '';
    if (!reqUrl.startsWith('/api/')) {
      next();
      return;
    }

    const parsedUrl = new URL(reqUrl, 'http://localhost');
    const pathname = parsedUrl.pathname;

    try {
      if (req.method === 'GET' && pathname === '/api/health') {
        const pub = await settingsStore.getPublicSettings();
        sendJson(res, 200, {
          ok: true,
          mode: isProd ? 'production-web' : 'dev-bridge',
          hasApiKey: pub.hasApiKey,
          authRequired: authService.isAuthRequired(),
          ttmcConfigured: authService.isTtmcConfigured(),
          maxUploadMb,
        });
        return;
      }

      // ===== Authentication & TTMC SSO routes (public) =====
      if (req.method === 'GET' && pathname === '/api/auth/me') {
        sendJson(res, 200, authService.getSessionStatus(req));
        return;
      }

      if (req.method === 'POST' && pathname === '/api/auth/login') {
        const body = await readJsonBody<{
          identifier?: string;
          email?: string;
          username?: string;
          password?: string;
        }>(req);
        const identifier = body.identifier ?? body.email ?? body.username ?? '';
        const password = body.password ?? '';
        const user = await authService.loginWithCredentials(identifier, password);
        res.setHeader('Set-Cookie', authService.buildSetSessionCookieHeader(req, user));
        sendJson(res, 200, { authenticated: true, user });
        return;
      }

      if (req.method === 'POST' && pathname === '/api/auth/sso') {
        const contentType = String(req.headers['content-type'] ?? '').toLowerCase();
        const isFormSubmit = contentType.includes('application/x-www-form-urlencoded');
        const authHeader =
          typeof req.headers.authorization === 'string' ? req.headers.authorization : '';

        if (isFormSubmit) {
          const raw = await readRawBody(req, 64 * 1024);
          const params = new URLSearchParams(raw);
          const rawToken = params.get('token') ?? params.get('sso_token') ?? authHeader;
          try {
            const user = await authService.verifyTtmcToken(rawToken);
            res.statusCode = 302;
            res.setHeader('Set-Cookie', authService.buildSetSessionCookieHeader(req, user));
            res.setHeader('Location', '/');
            res.end();
          } catch (err) {
            const authErr =
              err instanceof AuthError
                ? err
                : new AuthError(401, 'sso_failed', (err as Error).message);
            res.statusCode = 302;
            res.setHeader(
              'Location',
              `/?auth_error=${encodeURIComponent(authErr.code)}&auth_msg=${encodeURIComponent(authErr.message)}`
            );
            res.end();
          }
          return;
        }

        const body = await readJsonBody<{ token?: string }>(req);
        const rawToken = body.token || authHeader;
        const user = await authService.verifyTtmcToken(rawToken);
        res.setHeader('Set-Cookie', authService.buildSetSessionCookieHeader(req, user));
        sendJson(res, 200, { authenticated: true, user });
        return;
      }

      if (req.method === 'GET' && pathname === '/api/auth/sso') {
        const token =
          parsedUrl.searchParams.get('token') ?? parsedUrl.searchParams.get('sso_token') ?? '';
        try {
          const user = await authService.verifyTtmcToken(token);
          res.statusCode = 302;
          res.setHeader('Set-Cookie', authService.buildSetSessionCookieHeader(req, user));
          res.setHeader('Location', '/');
          res.end();
        } catch (err) {
          const authErr =
            err instanceof AuthError
              ? err
              : new AuthError(401, 'sso_failed', (err as Error).message);
          res.statusCode = 302;
          res.setHeader(
            'Location',
            `/?auth_error=${encodeURIComponent(authErr.code)}&auth_msg=${encodeURIComponent(authErr.message)}`
          );
          res.end();
        }
        return;
      }

      if (req.method === 'POST' && pathname === '/api/auth/logout') {
        res.setHeader('Set-Cookie', authService.buildClearSessionCookieHeader(req));
        sendJson(res, 200, { ok: true });
        return;
      }

      // ===== Auth Guard for all protected API routes =====
      if (authService.isAuthRequired()) {
        const sessionUser = authService.getUserFromRequest(req);
        if (!sessionUser) {
          sendJson(res, 401, {
            error: 'กรุณาเข้าสู่ระบบด้วยบัญชี TTMC ก่อนใช้งาน',
            code: 'unauthorized',
          });
          return;
        }
      }

      if (req.method === 'GET' && pathname === '/api/ai/settings') {
        if (!isProd) {
          dotenv.config({ path: path.join(projectRoot, '.env'), override: true });
        }
        const pub = await settingsStore.getPublicSettings();
        if (isProd) {
          sendJson(res, 200, {
            hasApiKey: pub.hasApiKey,
            maskedApiKey: pub.hasApiKey ? 'ตั้งค่าไว้บนเซิร์ฟเวอร์ (Plesk Env)' : '',
            apiKeySource: pub.hasApiKey ? 'env' : 'none',
            defaultModel: pub.defaultModel,
            readOnlyOnServer: true,
          });
          return;
        }
        sendJson(res, 200, pub);
        return;
      }

      if (req.method === 'POST' && pathname === '/api/ai/settings') {
        if (isProd) {
          sendJson(res, 403, {
            error:
              'ในโหมดเว็บเซิร์ฟเวอร์ API Key ถูกจัดการผ่าน Environment Variables บน Plesk เท่านั้น',
          });
          return;
        }
        const body = await readJsonBody<{ apiKey?: string; defaultModel?: GeminiModelId }>(req);
        sendJson(res, 200, await settingsStore.saveSettings(body));
        return;
      }

      if (req.method === 'POST' && pathname === '/api/media/upload') {
        await fsp.mkdir(uploadDir, { recursive: true });
        const rawNameHeader = req.headers['x-file-name'];
        const originalName =
          typeof rawNameHeader === 'string'
            ? decodeURIComponent(rawNameHeader)
            : `media-${Date.now()}.mp4`;
        const safeExt = path.extname(originalName).replace(/[^.\w]/g, '') || '.bin';
        const uploadId = crypto.randomUUID();
        const savedPath = path.join(uploadDir, `${uploadId}${safeExt}`);

        await saveStreamWithLimit(req, savedPath, maxUploadBytes);

        const asset: MediaAsset = await probeMediaFile(savedPath);
        asset.id = uploadId;
        asset.name = path.basename(originalName);
        asset.mediaUrl = `/api/media/stream/${uploadId}`;
        uploadedMedia.set(uploadId, savedPath);

        sendJson(res, 200, asset);
        return;
      }

      if (req.method === 'POST' && pathname === '/api/media/upload-audio') {
        await fsp.mkdir(uploadDir, { recursive: true });
        const rawNameHeader = req.headers['x-file-name'];
        const originalName =
          typeof rawNameHeader === 'string'
            ? decodeURIComponent(rawNameHeader)
            : `audio-${Date.now()}.mp3`;
        const rawExt = path.extname(originalName).replace(/[^.\w]/g, '').toLowerCase();
        const safeExt = rawExt || inferAudioExtFromContentType(req.headers['content-type']);
        const uploadId = crypto.randomUUID();
        const savedPath = path.join(uploadDir, `${uploadId}${safeExt}`);

        await saveStreamWithLimit(req, savedPath, maxUploadBytes);

        const probed = await probeAudioFile(savedPath);
        if (!probed.hasAudioStream) {
          await fsp.unlink(savedPath).catch(() => {});
          sendJson(res, 400, {
            error:
              'ไฟล์ที่เลือกไม่ใช่ไฟล์เสียงที่รองรับ กรุณาเลือกไฟล์ MP3, M4A, WAV, AAC, OGG หรือ FLAC',
          });
          return;
        }

        uploadedMedia.set(uploadId, savedPath);
        sendJson(res, 200, {
          path: savedPath,
          name: path.basename(originalName),
          mediaUrl: `/api/media/stream/${uploadId}`,
          durationSec: probed.durationSec,
        });
        return;
      }

      if (req.method === 'POST' && pathname === '/api/media/upload-overlay') {
        await fsp.mkdir(uploadDir, { recursive: true });
        const rawNameHeader = req.headers['x-file-name'];
        const originalName =
          typeof rawNameHeader === 'string'
            ? decodeURIComponent(rawNameHeader)
            : `logo-${Date.now()}.png`;
        const safeExt = path.extname(originalName).replace(/[^.\w]/g, '') || '.png';
        const uploadId = crypto.randomUUID();
        const savedPath = path.join(uploadDir, `${uploadId}${safeExt}`);

        await saveStreamWithLimit(req, savedPath, maxUploadBytes);

        uploadedMedia.set(uploadId, savedPath);
        sendJson(res, 200, {
          path: savedPath,
          name: path.basename(originalName),
          mediaUrl: `/api/media/stream/${uploadId}`,
        });
        return;
      }

      if (req.method === 'GET' && pathname.startsWith('/api/media/stream/')) {
        const assetId = pathname.slice('/api/media/stream/'.length);
        const filePath = resolveUploadedMediaPath(assetId);
        if (!filePath) {
          sendJson(res, 404, { error: 'Media asset not found' });
          return;
        }
        await streamFileWithRanges(req, res, filePath);
        return;
      }

      if (req.method === 'POST' && pathname === '/api/ai/plan') {
        const body = await readJsonBody<AiGeneratePlanRequest>(req);
        const plan = await aiService.generateEditPlan({
          ...body,
          clips: mapClipPathsToServer(body.clips),
        });
        sendJson(res, 200, plan);
        return;
      }

      if (req.method === 'POST' && pathname === '/api/ai/transcribe') {
        const body = await readJsonBody<AiTranscribeRequest>(req);
        const cues = await aiService.transcribeSubtitles({
          ...body,
          clips: mapClipPathsToServer(body.clips),
        });
        sendJson(res, 200, cues);
        return;
      }

      if (req.method === 'POST' && pathname === '/api/ai/analyze-music') {
        const body = await readJsonBody<AiAnalyzeMusicRequest>(req);
        const analysis = await aiService.analyzeMusicBeats({
          ...body,
          audioPath: assertServerAllowedPath(body.audioPath, 'เพลง'),
          clips: mapClipPathsToServer(body.clips),
        });
        sendJson(res, 200, analysis);
        return;
      }

      if (req.method === 'POST' && pathname === '/api/ai/ask') {
        const body = await readJsonBody<{
          question: string;
          clips: TimelineClip[];
          model: GeminiModelId;
        }>(req);
        const answer = await aiService.askCopilot(
          body.question,
          mapClipPathsToServer(body.clips),
          body.model
        );
        sendJson(res, 200, { answer });
        return;
      }

      if (req.method === 'POST' && pathname === '/api/ai/synthesize-speech') {
        const body = await readJsonBody<AiSynthesizeSpeechRequest>(req);
        const user = authService.getUserFromRequest(req);
        const userKey = user?.id || user?.email || req.socket.remoteAddress || 'local';
        const cacheKey = computeAudioCacheKey('tts', {
          model: body.model,
          speakerMode: body.speakerMode,
          voice: body.voice,
          voiceB: body.voiceB ?? '',
          style: (body.style ?? '').trim(),
          language: body.language,
          text: (body.speechText?.trim() || body.script || '').trim(),
        });

        const cached = await usageGuard.lookupCache(cacheKey);
        if (cached) {
          uploadedMedia.set(cached.fileId, cached.filePath);
          const quota = await usageGuard.getQuotaStatus(userKey, 'tts');
          sendJson(res, 200, {
            id: cached.fileId,
            path: cached.filePath,
            name: cached.name,
            mediaUrl: `/api/media/stream/${cached.fileId}`,
            durationSec: cached.durationSec,
            mimeType: cached.mimeType,
            cached: true,
            quotaRemaining: quota.remaining,
            quotaLimit: quota.limit,
          });
          return;
        }

        const lease = await usageGuard.acquire(userKey, 'tts');
        const abortController = new AbortController();
        const onClientClose = () => {
          if (!res.writableEnded) {
            abortController.abort();
          }
        };
        res.on('close', onClientClose);
        try {
          const generated = await aiService.synthesizeSpeech(
            body,
            uploadDir,
            undefined,
            abortController.signal
          );
          if (abortController.signal.aborted || res.writableEnded || res.destroyed) {
            return;
          }
          uploadedMedia.set(generated.id, generated.path);
          const remaining = await lease.commitUsage();
          await usageGuard.saveCache({
            cacheKey,
            fileId: generated.id,
            filePath: generated.path,
            name: generated.name,
            durationSec: generated.durationSec,
            mimeType: generated.mimeType,
            createdAt: Date.now(),
          });
          sendJson(res, 200, {
            ...generated,
            mediaUrl: `/api/media/stream/${generated.id}`,
            cached: false,
            quotaRemaining: remaining,
            quotaLimit: lease.limit,
          });
        } finally {
          res.off('close', onClientClose);
          lease.release();
        }
        return;
      }

      if (req.method === 'POST' && pathname === '/api/ai/suggest-voiceover') {
        const body = await readJsonBody<AiSuggestVoiceoverRequest>(req);
        const script = await aiService.suggestVoiceoverScript({
          ...body,
          clips: mapClipPathsToServer(body.clips),
        });
        sendJson(res, 200, { script });
        return;
      }

      if (req.method === 'POST' && pathname === '/api/ai/transcribe-audio') {
        const body = await readJsonBody<AiTranscribeAudioFileRequest>(req);
        const cues = await aiService.transcribeAudioFile({
          ...body,
          audioPath: assertServerAllowedPath(body.audioPath, 'เสียงพากย์'),
        });
        sendJson(res, 200, cues);
        return;
      }

      if (req.method === 'POST' && pathname === '/api/ai/suggest-music') {
        const body = await readJsonBody<AiSuggestMusicPromptRequest>(req);
        const prompt = await aiService.suggestMusicPrompt({
          ...body,
          clips: mapClipPathsToServer(body.clips),
        });
        sendJson(res, 200, { prompt });
        return;
      }

      if (req.method === 'POST' && pathname === '/api/ai/music/start') {
        const body = await readJsonBody<AiGenerateMusicRequest>(req);
        if (!body.prompt?.trim()) {
          throw new HttpError(400, 'กรุณาอธิบายสไตล์เพลงที่ต้องการก่อนกดสร้างเพลง');
        }
        const user = authService.getUserFromRequest(req);
        const userKey = user?.id || user?.email || req.socket.remoteAddress || 'local';
        const cacheKey = computeAudioCacheKey('music', {
          prompt: body.prompt.trim(),
          instrumental: Boolean(body.instrumental),
          targetDurationSec: body.targetDurationSec ?? 0,
          bpmHint: body.bpmHint ?? 0,
        });

        const jobId = crypto.randomUUID();
        const cached = await usageGuard.lookupCache(cacheKey);
        if (cached) {
          uploadedMedia.set(cached.fileId, cached.filePath);
          const quota = await usageGuard.getQuotaStatus(userKey, 'music');
          const doneJob: MusicJobStatusResponse = {
            jobId,
            status: 'done',
            message: 'ดึงเพลงจากแคชเรียบร้อยแล้ว',
            result: {
              id: cached.fileId,
              path: cached.filePath,
              name: cached.name,
              mediaUrl: `/api/media/stream/${cached.fileId}`,
              durationSec: cached.durationSec,
              mimeType: cached.mimeType,
              cached: true,
              quotaRemaining: quota.remaining,
              quotaLimit: quota.limit,
            },
          };
          musicJobs.set(jobId, doneJob);
          await persistMusicJob(doneJob);
          sendJson(res, 200, doneJob);
          return;
        }

        const lease = await usageGuard.acquire(userKey, 'music');
        const initialJob: MusicJobStatusResponse = {
          jobId,
          status: 'running',
          message: 'กำลังสังเคราะห์เพลงประกอบด้วย Lyria 3.5...',
        };
        musicJobs.set(jobId, initialJob);
        await persistMusicJob(initialJob);

        // Return immediately so Plesk reverse proxy never times out while Lyria generates
        sendJson(res, 200, initialJob);

        void (async () => {
          try {
            const generated = await aiService.generateMusicTrack(body, uploadDir);
            uploadedMedia.set(generated.id, generated.path);
            const remaining = await lease.commitUsage();
            await usageGuard.saveCache({
              cacheKey,
              fileId: generated.id,
              filePath: generated.path,
              name: generated.name,
              durationSec: generated.durationSec,
              mimeType: generated.mimeType,
              createdAt: Date.now(),
            });
            const current = musicJobs.get(jobId);
            if (current?.status === 'cancelled') return;
            const finished: MusicJobStatusResponse = {
              jobId,
              status: 'done',
              message: 'สังเคราะห์เพลงประกอบเสร็จสมบูรณ์',
              result: {
                ...generated,
                mediaUrl: `/api/media/stream/${generated.id}`,
                cached: false,
                quotaRemaining: remaining,
                quotaLimit: lease.limit,
              },
            };
            musicJobs.set(jobId, finished);
            await persistMusicJob(finished);
          } catch (err) {
            const current = musicJobs.get(jobId);
            if (current?.status === 'cancelled') return;
            const failed: MusicJobStatusResponse = {
              jobId,
              status: 'error',
              error: (err as Error).message,
            };
            musicJobs.set(jobId, failed);
            await persistMusicJob(failed);
          } finally {
            lease.release();
          }
        })();
        return;
      }

      if (req.method === 'GET' && pathname.startsWith('/api/ai/music/status/')) {
        const jobId = pathname.slice('/api/ai/music/status/'.length);
        const job = musicJobs.get(jobId) ?? (await readPersistedMusicJob(jobId));
        if (!job) {
          sendJson(res, 404, { error: 'Music generation job not found' });
          return;
        }
        sendJson(res, 200, job);
        return;
      }

      if (req.method === 'POST' && pathname.startsWith('/api/ai/music/cancel/')) {
        const jobId = pathname.slice('/api/ai/music/cancel/'.length);
        const existing = musicJobs.get(jobId) ?? (await readPersistedMusicJob(jobId));
        if (existing && existing.status === 'running') {
          const cancelled: MusicJobStatusResponse = {
            ...existing,
            status: 'cancelled',
            message: 'ยกเลิกการสร้างเพลงแล้ว',
          };
          musicJobs.set(jobId, cancelled);
          await persistMusicJob(cancelled);
        }
        sendJson(res, 200, { ok: true });
        return;
      }

      if (req.method === 'POST' && pathname === '/api/project/resolve-load') {
        const body = await readJsonBody<{ data: SavedProjectData }>(req);
        const data = body.data;
        const assets: MediaAsset[] = [];
        const missingFiles: string[] = [];
        const seen = new Set<string>();
        const validClips: TimelineClip[] = [];

        for (const clip of data.clips ?? []) {
          const resolved = path.resolve(clip.path);
          if (isProd && !isPathInsideDir(resolved, uploadDir)) {
            missingFiles.push(clip.name || 'ไฟล์สื่อภายนอก');
            continue;
          }
          try {
            const probed = await probeMediaFile(resolved);
            const id = crypto.randomUUID();
            uploadedMedia.set(id, resolved);
            const mediaUrl = `/api/media/stream/${id}`;
            validClips.push({
              ...clip,
              assetId: id,
              path: resolved,
              mediaUrl,
            });
            if (!seen.has(resolved)) {
              seen.add(resolved);
              assets.push({ ...probed, id, mediaUrl });
            }
          } catch {
            missingFiles.push(clip.name || clip.path);
          }
        }

        let resolvedBgm = data.bgm;
        if (resolvedBgm?.path) {
          const bgmPath = path.resolve(resolvedBgm.path);
          if (isProd && !isPathInsideDir(bgmPath, uploadDir)) {
            missingFiles.push(resolvedBgm.name || 'ไฟล์เพลงภายนอก');
            resolvedBgm = null;
          } else {
            try {
              await fsp.access(bgmPath);
              const bgmId = crypto.randomUUID();
              uploadedMedia.set(bgmId, bgmPath);
              const probedAudio = await probeAudioFile(bgmPath);
              resolvedBgm = {
                ...resolvedBgm,
                path: bgmPath,
                mediaUrl: `/api/media/stream/${bgmId}`,
                durationSec: probedAudio.durationSec || resolvedBgm.durationSec,
              };
            } catch {
              missingFiles.push(resolvedBgm.name || resolvedBgm.path);
              resolvedBgm = null;
            }
          }
        }

        const validOverlays: ImageOverlay[] = [];
        for (const ov of data.overlays ?? []) {
          if (!ov?.path) continue;
          const ovPath = path.resolve(ov.path);
          if (isProd && !isPathInsideDir(ovPath, uploadDir)) {
            missingFiles.push(ov.name || 'ไฟล์ภาพซ้อนภายนอก');
            continue;
          }
          try {
            await fsp.access(ovPath);
            const ovId = crypto.randomUUID();
            uploadedMedia.set(ovId, ovPath);
            validOverlays.push({
              ...ov,
              path: ovPath,
              mediaUrl: `/api/media/stream/${ovId}`,
            });
          } catch {
            missingFiles.push(ov.name || ov.path);
          }
        }

        let resolvedIntro = data.intro ?? null;
        if (resolvedIntro?.logoPath) {
          const logoPath = path.resolve(resolvedIntro.logoPath);
          if (isProd && !isPathInsideDir(logoPath, uploadDir)) {
            missingFiles.push(resolvedIntro.logoName || 'ไฟล์โลโก้เปิดคลิปภายนอก');
            resolvedIntro = {
              ...resolvedIntro,
              logoPath: undefined,
              logoName: undefined,
              logoMediaUrl: undefined,
            };
          } else {
            try {
              await fsp.access(logoPath);
              const logoId = crypto.randomUUID();
              uploadedMedia.set(logoId, logoPath);
              resolvedIntro = {
                ...resolvedIntro,
                logoPath,
                logoMediaUrl: `/api/media/stream/${logoId}`,
              };
            } catch {
              missingFiles.push(resolvedIntro.logoName || resolvedIntro.logoPath || 'โลโก้เปิดคลิป');
              resolvedIntro = {
                ...resolvedIntro,
                logoPath: undefined,
                logoName: undefined,
                logoMediaUrl: undefined,
              };
            }
          }
        }

        let resolvedOutro = data.outro ?? null;
        if (resolvedOutro?.logoPath) {
          const logoPath = path.resolve(resolvedOutro.logoPath);
          if (isProd && !isPathInsideDir(logoPath, uploadDir)) {
            missingFiles.push(resolvedOutro.logoName || 'ไฟล์โลโก้ปิดท้ายภายนอก');
            resolvedOutro = {
              ...resolvedOutro,
              logoPath: undefined,
              logoName: undefined,
              logoMediaUrl: undefined,
            };
          } else {
            try {
              await fsp.access(logoPath);
              const logoId = crypto.randomUUID();
              uploadedMedia.set(logoId, logoPath);
              resolvedOutro = {
                ...resolvedOutro,
                logoPath,
                logoMediaUrl: `/api/media/stream/${logoId}`,
              };
            } catch {
              missingFiles.push(resolvedOutro.logoName || resolvedOutro.logoPath || 'โลโก้ปิดท้าย');
              resolvedOutro = {
                ...resolvedOutro,
                logoPath: undefined,
                logoName: undefined,
                logoMediaUrl: undefined,
              };
            }
          }
        }

        const validVoiceovers: VoiceoverClip[] = [];
        for (const vo of data.voiceovers ?? []) {
          if (!vo?.path) continue;
          const voPath = path.resolve(vo.path);
          if (isProd && !isPathInsideDir(voPath, uploadDir)) {
            missingFiles.push(vo.name || 'ไฟล์เสียงพากย์ภายนอก');
            continue;
          }
          try {
            await fsp.access(voPath);
            const voId = crypto.randomUUID();
            uploadedMedia.set(voId, voPath);
            const probedVo = await probeAudioFile(voPath);
            validVoiceovers.push({
              ...vo,
              path: voPath,
              mediaUrl: `/api/media/stream/${voId}`,
              durationSec: probedVo.durationSec || vo.durationSec,
            });
          } catch {
            missingFiles.push(vo.name || vo.path);
          }
        }

        sendJson(res, 200, {
          data: {
            ...data,
            clips: validClips,
            bgm: resolvedBgm,
            overlays: validOverlays,
            voiceovers: validVoiceovers,
            intro: resolvedIntro,
            outro: resolvedOutro,
          },
          assets,
          missingFiles,
        });
        return;
      }

      if (req.method === 'POST' && pathname === '/api/preview/snapshot') {
        const body = await readJsonBody<PreviewSnapshotRequest>(req);
        const snap = await renderPreviewSnapshot({
          ...body,
          clips: mapClipPathsToServer(body.clips),
          overlays: mapOverlayPathsToServer(body.overlays),
          intro: mapIntroToServer(body.intro),
          outro: mapOutroToServer(body.outro),
        });
        sendJson(res, 200, snap);
        return;
      }

      if (req.method === 'POST' && pathname === '/api/export/start') {
        const activeCount = Array.from(exportJobs.values()).filter(
          (j) => j.status === 'running'
        ).length;
        if (activeCount >= maxConcurrentExports) {
          sendJson(res, 429, {
            error:
              'ขณะนี้มีงานเรนเดอร์วิดีโอกำลังทำงานอยู่บนเซิร์ฟเวอร์ กรุณารอให้งานเดิมเสร็จหรือกดยกเลิกก่อนส่งออกใหม่',
          });
          return;
        }

        await fsp.mkdir(exportDir, { recursive: true });
        const body = await readJsonBody<Omit<ExportRequest, 'outputPath'> & { fileName?: string }>(
          req
        );
        const jobId = crypto.randomUUID();
        const fileName = (body.fileName || `form-studio-${Date.now()}.mp4`).replace(
          /[^\w\u0E00-\u0E7F.-]+/g,
          '_'
        );
        const outPath = path.join(exportDir, `${jobId}.mp4`);

        const now = Date.now();
        const job: ExportJobState = {
          jobId,
          status: 'running',
          createdAt: now,
          updatedAt: now,
          fileName,
          outputPath: outPath,
          progress: { percent: 1, elapsedSec: 0, message: 'กำลังเริ่มต้นเรนเดอร์...' },
        };
        exportJobs.set(jobId, job);

        const exportReq: ExportRequest = {
          ...body,
          clips: mapClipPathsToServer(body.clips),
          overlays: mapOverlayPathsToServer(body.overlays),
          voiceovers: mapVoiceoversToServer(body.voiceovers),
          bgm: mapBgmToServer(body.bgm),
          intro: mapIntroToServer(body.intro),
          outro: mapOutroToServer(body.outro),
          outputPath: outPath,
        };

        // Persist job metadata to disk BEFORE returning jobId so multi-worker hosts
        // (e.g. Plesk Phusion Passenger) can serve /status and /download from ANY worker.
        await persistJobState(job);

        let lastPersistAt = now;
        const cancelFlagFile = getCancelFlagPath(jobId);
        const cancelWatcher = setInterval(() => {
          if (job.status !== 'running') {
            clearInterval(cancelWatcher);
            return;
          }
          if (cancelFlagFile && fs.existsSync(cancelFlagFile)) {
            job.status = 'cancelled';
            job.updatedAt = Date.now();
            job.cancel?.();
            clearInterval(cancelWatcher);
            void persistJobState(job);
          }
        }, 500);
        cancelWatcher.unref?.();

        void renderProjectVideo(
          exportReq,
          (progress) => {
            if (job.status !== 'running') return;
            job.progress = progress;
            const ts = Date.now();
            job.updatedAt = ts;
            if (ts - lastPersistAt >= 350 || progress.percent >= 99) {
              lastPersistAt = ts;
              void persistJobState(job);
            }
          },
          (cancelFn) => {
            job.cancel = cancelFn;
          }
        )
          .then(async (result) => {
            clearInterval(cancelWatcher);
            if (job.status === 'cancelled') return;
            exportFiles.set(jobId, {
              filePath: result.outputPath,
              fileName,
              createdAt: Date.now(),
            });
            job.status = 'done';
            job.updatedAt = Date.now();
            job.progress = {
              percent: 100,
              elapsedSec: result.durationSec,
              message: 'ส่งออกวิดีโอเสร็จสมบูรณ์!',
            };
            job.result = {
              ...result,
              downloadUrl: `/api/export/download/${jobId}`,
            };
            await persistJobState(job);
          })
          .catch(async (err: unknown) => {
            clearInterval(cancelWatcher);
            if (job.status === 'cancelled') return;
            job.status = 'error';
            job.updatedAt = Date.now();
            job.error = (err as Error).message;
            await persistJobState(job);
          });

        sendJson(res, 200, { jobId });
        return;
      }

      if (req.method === 'GET' && pathname.startsWith('/api/export/status/')) {
        const jobId = pathname.slice('/api/export/status/'.length);
        const memJob = exportJobs.get(jobId);
        const job: PersistedExportJob | ExportJobState | null =
          memJob ?? (await readPersistedJob(jobId));
        if (!job) {
          sendJson(res, 404, { error: 'Export job not found' });
          return;
        }
        // Guard against zombie job if another Passenger worker was killed mid-render.
        // renderProjectVideo emits a heartbeat every 5s while FFmpeg is alive, so >60s of
        // silence on a non-local job reliably indicates the worker process was terminated.
        if (!memJob && job.status === 'running' && Date.now() - job.updatedAt > 60 * 1000) {
          sendJson(res, 200, {
            status: 'error',
            progress: job.progress,
            error:
              'โปรเซสเรนเดอร์บนเซิร์ฟเวอร์ถูกหยุดกลางคัน (อาจเกิดจากหน่วยความจำหรือเวลาทำงานเกินโควตา) กรุณากดส่งออกใหม่ หรือเลือกโหมด "เร็ว" / 720p',
          });
          return;
        }
        sendJson(res, 200, {
          status: job.status,
          progress: job.progress,
          result: job.result,
          error: job.error,
        });
        return;
      }

      if (req.method === 'POST' && pathname.startsWith('/api/export/cancel/')) {
        const jobId = pathname.slice('/api/export/cancel/'.length);
        const memJob = exportJobs.get(jobId);
        if (memJob) {
          memJob.status = 'cancelled';
          memJob.updatedAt = Date.now();
          memJob.cancel?.();
          await persistJobState(memJob);
        } else {
          const cancelFlagFile = getCancelFlagPath(jobId);
          if (cancelFlagFile) {
            await fsp.mkdir(exportDir, { recursive: true });
            await fsp.writeFile(cancelFlagFile, '1', 'utf8').catch(() => {});
          }
          const persisted = await readPersistedJob(jobId);
          if (persisted && persisted.status === 'running') {
            await persistJobState({
              ...persisted,
              status: 'cancelled',
              updatedAt: Date.now(),
            });
          }
        }
        sendJson(res, 200, { ok: true });
        return;
      }

      if (req.method === 'GET' && pathname.startsWith('/api/export/download/')) {
        const jobId = pathname.slice('/api/export/download/'.length);
        let entry = exportFiles.get(jobId);
        if (!entry) {
          const persisted = await readPersistedJob(jobId);
          if (persisted?.outputPath && isPathInsideDir(persisted.outputPath, exportDir)) {
            try {
              await fsp.access(persisted.outputPath);
              entry = {
                filePath: persisted.outputPath,
                fileName: persisted.fileName || `form-studio-${jobId}.mp4`,
                createdAt: persisted.createdAt,
              };
              exportFiles.set(jobId, entry);
            } catch {
              // file missing
            }
          }
        }
        if (!entry) {
          sendJson(res, 404, { error: 'Exported file not found' });
          return;
        }
        res.setHeader(
          'Content-Disposition',
          `attachment; filename*=UTF-8''${encodeURIComponent(entry.fileName)}`
        );
        await streamFileWithRanges(req, res, entry.filePath);
        return;
      }

      sendJson(res, 404, { error: 'Unknown API endpoint' });
    } catch (err) {
      if (err instanceof AuthError) {
        sendJson(res, err.statusCode, { error: err.message, code: err.code });
        return;
      }
      if (err instanceof AiQuotaError) {
        sendJson(res, err.statusCode, { error: err.message });
        return;
      }
      const status = err instanceof HttpError ? err.statusCode : 500;
      sendJson(res, status, { error: (err as Error).message });
    }
  };
}
