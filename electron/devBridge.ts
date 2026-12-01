import type { IncomingMessage, ServerResponse } from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import dotenv from 'dotenv';
import type {
  AiAnalyzeMusicRequest,
  AiGeneratePlanRequest,
  AiTranscribeRequest,
  ExportProgress,
  ExportRequest,
  ExportResult,
  GeminiModelId,
  ImageOverlay,
  MediaAsset,
  PreviewSnapshotRequest,
  SavedProjectData,
  TimelineClip,
} from '../shared/types';
import { AiService } from './aiService';
import { SettingsStore } from './settingsStore';
import {
  probeAudioFile,
  probeMediaFile,
  renderPreviewSnapshot,
  renderProjectVideo,
} from './videoEngine';

interface ExportJobState {
  status: 'running' | 'done' | 'error' | 'cancelled';
  progress: ExportProgress;
  result?: ExportResult & { downloadUrl: string };
  error?: string;
  cancel?: () => void;
}

function getDevUserDataDir(): string {
  const appData = process.env.APPDATA || path.join(os.homedir(), '.config');
  return path.join(appData, 'thai-edit-ai');
}

function sendJson(res: ServerResponse, statusCode: number, data: unknown): void {
  const payload = JSON.stringify(data);
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(payload);
}

async function readJsonBody<T>(req: IncomingMessage): Promise<T> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  const raw = Buffer.concat(chunks).toString('utf8');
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
    '.ogg': 'audio/ogg',
  };
  return map[ext] ?? 'application/octet-stream';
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

export function createDevApiMiddleware(projectRoot: string) {
  dotenv.config({ path: path.join(projectRoot, '.env'), override: true });

  const settingsStore = new SettingsStore(getDevUserDataDir());
  const aiService = new AiService(settingsStore);

  const workDir = path.join(os.tmpdir(), 'thai-edit-web-bridge');
  const uploadDir = path.join(workDir, 'uploads');
  const exportDir = path.join(workDir, 'exports');

  const uploadedMedia = new Map<string, string>();
  const exportFiles = new Map<string, { filePath: string; fileName: string }>();
  const exportJobs = new Map<string, ExportJobState>();

  const mapClipPathsToServer = (clips: TimelineClip[]): TimelineClip[] =>
    clips.map((clip) => {
      const mapped = uploadedMedia.get(clip.assetId);
      return mapped ? { ...clip, path: mapped } : clip;
    });

  const mapOverlayPathsToServer = (overlays?: ImageOverlay[]): ImageOverlay[] =>
    (overlays ?? []).map((ov) => {
      if (ov.mediaUrl?.startsWith('/api/media/stream/')) {
        const mediaId = ov.mediaUrl.slice('/api/media/stream/'.length);
        const mapped = uploadedMedia.get(mediaId);
        if (mapped) return { ...ov, path: mapped };
      }
      return ov;
    });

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
      if (req.method === 'GET' && pathname === '/api/ai/settings') {
        dotenv.config({ path: path.join(projectRoot, '.env'), override: true });
        sendJson(res, 200, await settingsStore.getPublicSettings());
        return;
      }

      if (req.method === 'POST' && pathname === '/api/ai/settings') {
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

        await new Promise<void>((resolve, reject) => {
          const out = fs.createWriteStream(savedPath);
          req.pipe(out);
          out.on('finish', resolve);
          out.on('error', reject);
          req.on('error', reject);
        });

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
        const safeExt = path.extname(originalName).replace(/[^.\w]/g, '') || '.mp3';
        const uploadId = crypto.randomUUID();
        const savedPath = path.join(uploadDir, `${uploadId}${safeExt}`);

        await new Promise<void>((resolve, reject) => {
          const out = fs.createWriteStream(savedPath);
          req.pipe(out);
          out.on('finish', resolve);
          out.on('error', reject);
          req.on('error', reject);
        });

        uploadedMedia.set(uploadId, savedPath);
        const probed = await probeAudioFile(savedPath);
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

        await new Promise<void>((resolve, reject) => {
          const out = fs.createWriteStream(savedPath);
          req.pipe(out);
          out.on('finish', resolve);
          out.on('error', reject);
          req.on('error', reject);
        });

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
        const filePath = uploadedMedia.get(assetId);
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

      if (req.method === 'POST' && pathname === '/api/project/resolve-load') {
        const body = await readJsonBody<{ data: SavedProjectData }>(req);
        const data = body.data;
        const assets: MediaAsset[] = [];
        const missingFiles: string[] = [];
        const seen = new Set<string>();
        const validClips: TimelineClip[] = [];

        for (const clip of data.clips ?? []) {
          const resolved = path.resolve(clip.path);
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

        const validOverlays: ImageOverlay[] = [];
        for (const ov of data.overlays ?? []) {
          if (!ov?.path) continue;
          const ovPath = path.resolve(ov.path);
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

        sendJson(res, 200, {
          data: { ...data, clips: validClips, bgm: resolvedBgm, overlays: validOverlays },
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
        });
        sendJson(res, 200, snap);
        return;
      }

      if (req.method === 'POST' && pathname === '/api/export/start') {
        await fsp.mkdir(exportDir, { recursive: true });
        const body = await readJsonBody<Omit<ExportRequest, 'outputPath'> & { fileName?: string }>(
          req
        );
        const jobId = crypto.randomUUID();
        const fileName = (body.fileName || `thai-edit-${Date.now()}.mp4`).replace(
          /[^\w\u0E00-\u0E7F.-]+/g,
          '_'
        );
        const outPath = path.join(exportDir, `${jobId}.mp4`);

        const job: ExportJobState = {
          status: 'running',
          progress: { percent: 1, elapsedSec: 0, message: 'กำลังเริ่มต้นเรนเดอร์...' },
        };
        exportJobs.set(jobId, job);

        const exportReq: ExportRequest = {
          ...body,
          clips: mapClipPathsToServer(body.clips),
          overlays: mapOverlayPathsToServer(body.overlays),
          outputPath: outPath,
        };

        void renderProjectVideo(
          exportReq,
          (progress) => {
            job.progress = progress;
          },
          (cancelFn) => {
            job.cancel = cancelFn;
          }
        )
          .then((result) => {
            if (job.status === 'cancelled') return;
            exportFiles.set(jobId, { filePath: result.outputPath, fileName });
            job.status = 'done';
            job.result = {
              ...result,
              downloadUrl: `/api/export/download/${jobId}`,
            };
          })
          .catch((err: unknown) => {
            if (job.status === 'cancelled') return;
            job.status = 'error';
            job.error = (err as Error).message;
          });

        sendJson(res, 200, { jobId });
        return;
      }

      if (req.method === 'GET' && pathname.startsWith('/api/export/status/')) {
        const jobId = pathname.slice('/api/export/status/'.length);
        const job = exportJobs.get(jobId);
        if (!job) {
          sendJson(res, 404, { error: 'Export job not found' });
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
        const job = exportJobs.get(jobId);
        if (job?.cancel) {
          job.status = 'cancelled';
          job.cancel();
        }
        sendJson(res, 200, { ok: true });
        return;
      }

      if (req.method === 'GET' && pathname.startsWith('/api/export/download/')) {
        const jobId = pathname.slice('/api/export/download/'.length);
        const entry = exportFiles.get(jobId);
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
      sendJson(res, 500, { error: (err as Error).message });
    }
  };
}
