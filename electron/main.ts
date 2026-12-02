import dotenv from 'dotenv';
import { app, BrowserWindow, dialog, ipcMain, net, protocol, shell } from 'electron';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

dotenv.config({ path: path.resolve(__dirname, '..', '..', '.env'), override: true });
dotenv.config({ path: path.resolve(process.cwd(), '.env'), override: true });
import type {
  AiAnalyzeMusicRequest,
  AiGenerateMusicRequest,
  AiGeneratePlanRequest,
  AiSuggestMusicPromptRequest,
  AiSuggestVoiceoverRequest,
  AiSynthesizeSpeechRequest,
  AiTranscribeAudioFileRequest,
  AiTranscribeRequest,
  ExportRequest,
  GeminiModelId,
  MediaAsset,
  PreviewSnapshotRequest,
  SavedProjectData,
  TimelineClip,
  VoiceoverClip,
} from '../shared/types';
import { AiService } from './aiService';
import { buildProjectFileName } from '../shared/labels';
import { SettingsStore } from './settingsStore';
import {
  buildMediaUrl,
  decodeMediaUrlPath,
  probeAudioFile,
  probeMediaFile,
  renderPreviewSnapshot,
  renderProjectVideo,
} from './videoEngine';

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'ttm-media',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
      corsEnabled: true,
    },
  },
]);

const MEDIA_FILTERS = [
  {
    name: 'วิดีโอและรูปภาพ (Media Files)',
    extensions: [
      'mp4',
      'mov',
      'mkv',
      'avi',
      'webm',
      'm4v',
      'png',
      'jpg',
      'jpeg',
      'webp',
      'bmp',
      'gif',
    ],
  },
];

const AUDIO_FILTERS = [
  {
    name: 'ไฟล์เสียง / เพลงประกอบ (Audio)',
    extensions: ['mp3', 'wav', 'm4a', 'aac', 'ogg', 'flac'],
  },
];

let mainWindow: BrowserWindow | null = null;
let cancelCurrentExport: (() => void) | null = null;
const allowedMediaPaths = new Set<string>();

function registerAllowedPath(filePath: string): void {
  allowedMediaPaths.add(path.resolve(filePath));
}

function createWindow(): void {
  const preloadPath = path.join(__dirname, 'preload.js');
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1100,
    minHeight: 720,
    autoHideMenuBar: true,
    backgroundColor: '#0e1117',
    title: 'FORM Studio — FORM TTM Video Editor',
    webPreferences: {
      preload: preloadPath,
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: false,
    },
  });

  const devUrl = process.env.ELECTRON_START_URL || (!app.isPackaged ? 'http://localhost:5173' : '');
  if (devUrl) {
    void mainWindow.loadURL(devUrl);
  } else {
    const indexHtml = path.join(__dirname, '..', '..', 'dist', 'index.html');
    void mainWindow.loadFile(indexHtml);
  }
}

function setupIpc(settingsStore: SettingsStore, aiService: AiService): void {
  ipcMain.handle('media:pick-files', async () => {
    const res = await dialog.showOpenDialog({
      title: 'เลือกไฟล์วิดีโอหรือรูปภาพ',
      properties: ['openFile', 'multiSelections'],
      filters: MEDIA_FILTERS,
    });
    if (res.canceled || res.filePaths.length === 0) return [];
    const assets: MediaAsset[] = [];
    for (const filePath of res.filePaths) {
      const asset = await probeMediaFile(filePath);
      registerAllowedPath(asset.path);
      assets.push(asset);
    }
    return assets;
  });

  ipcMain.handle('media:inspect-paths', async (_event, filePaths: string[]) => {
    const assets: MediaAsset[] = [];
    for (const filePath of filePaths) {
      try {
        const asset = await probeMediaFile(filePath);
        registerAllowedPath(asset.path);
        assets.push(asset);
      } catch {
        // Ignore unsupported dropped files cleanly
      }
    }
    return assets;
  });

  ipcMain.handle('media:pick-audio', async () => {
    const res = await dialog.showOpenDialog({
      title: 'เลือกเพลงประกอบหรือไฟล์เสียง',
      properties: ['openFile'],
      filters: AUDIO_FILTERS,
    });
    if (res.canceled || res.filePaths.length === 0) return null;
    const selected = path.resolve(res.filePaths[0]);
    registerAllowedPath(selected);
    const probed = await probeAudioFile(selected);
    return {
      path: probed.path,
      name: probed.name,
      mediaUrl: probed.mediaUrl,
      durationSec: probed.durationSec,
    };
  });

  ipcMain.handle('media:inspect-audio-path', async (_event, filePath: string) => {
    const selected = path.resolve(filePath);
    registerAllowedPath(selected);
    const probed = await probeAudioFile(selected);
    return {
      path: probed.path,
      name: probed.name,
      mediaUrl: probed.mediaUrl,
      durationSec: probed.durationSec,
    };
  });

  ipcMain.handle('media:inspect-overlay-path', async (_event, filePath: string) => {
    const selected = path.resolve(filePath);
    registerAllowedPath(selected);
    return {
      path: selected,
      name: path.basename(selected),
      mediaUrl: buildMediaUrl(selected),
    };
  });

  ipcMain.handle('media:pick-overlay-image', async () => {
    const res = await dialog.showOpenDialog({
      title: 'เลือกรูปภาพ / โลโก้สำหรับซ้อนบนวิดีโอ (PNG, WebP, JPG)',
      properties: ['openFile'],
      filters: [
        {
          name: 'รูปภาพ / โลโก้',
          extensions: ['png', 'webp', 'jpg', 'jpeg', 'gif', 'bmp'],
        },
      ],
    });
    if (res.canceled || res.filePaths.length === 0) return null;
    const selected = path.resolve(res.filePaths[0]);
    registerAllowedPath(selected);
    return {
      path: selected,
      name: path.basename(selected),
      mediaUrl: buildMediaUrl(selected),
    };
  });

  ipcMain.handle('export:pick-output', async (_event, defaultName: string) => {
    const defaultDir = app.getPath('videos');
    const res = await dialog.showSaveDialog({
      title: 'เลือกตำแหน่งบันทึกวิดีโอ',
      defaultPath: path.join(defaultDir, defaultName || `thai-edit-${Date.now()}.mp4`),
      filters: [{ name: 'MP4 Video', extensions: ['mp4'] }],
    });
    if (res.canceled || !res.filePath) return null;
    registerAllowedPath(res.filePath);
    return res.filePath;
  });

  ipcMain.handle('export:start', async (event, request: ExportRequest) => {
    if (cancelCurrentExport) {
      throw new Error('มีการส่งออกวิดีโอทำงานอยู่แล้ว');
    }
    try {
      const result = await renderProjectVideo(
        request,
        (progress) => {
          event.sender.send('export:progress', progress);
        },
        (cancelFn) => {
          cancelCurrentExport = cancelFn;
        }
      );
      registerAllowedPath(result.outputPath);
      return result;
    } finally {
      cancelCurrentExport = null;
    }
  });

  ipcMain.handle('export:cancel', () => {
    if (cancelCurrentExport) {
      cancelCurrentExport();
      cancelCurrentExport = null;
    }
  });

  ipcMain.handle('export:show-in-folder', (_event, filePath: string) => {
    shell.showItemInFolder(path.resolve(filePath));
  });

  ipcMain.handle('preview:snapshot', (_event, request: PreviewSnapshotRequest) =>
    renderPreviewSnapshot(request)
  );

  ipcMain.handle('ai:get-settings', () => settingsStore.getPublicSettings());

  ipcMain.handle(
    'ai:save-settings',
    (_event, input: { apiKey?: string; defaultModel?: GeminiModelId }) =>
      settingsStore.saveSettings(input)
  );

  ipcMain.handle('ai:generate-plan', (_event, request: AiGeneratePlanRequest) =>
    aiService.generateEditPlan(request)
  );

  ipcMain.handle('ai:transcribe', (_event, request: AiTranscribeRequest) =>
    aiService.transcribeSubtitles(request)
  );

  ipcMain.handle('ai:analyze-music', (_event, request: AiAnalyzeMusicRequest) =>
    aiService.analyzeMusicBeats(request)
  );

  ipcMain.handle(
    'ai:ask',
    (_event, payload: { question: string; clips: TimelineClip[]; model: GeminiModelId }) =>
      aiService.askCopilot(payload.question, payload.clips, payload.model)
  );

  ipcMain.handle('ai:synthesize-speech', async (_event, request: AiSynthesizeSpeechRequest) => {
    const outDir = path.join(app.getPath('userData'), 'generated-audio');
    const generated = await aiService.synthesizeSpeech(request, outDir);
    registerAllowedPath(generated.path);
    return {
      ...generated,
      mediaUrl: buildMediaUrl(generated.path),
      cached: false,
    };
  });

  ipcMain.handle('ai:suggest-voiceover', (_event, request: AiSuggestVoiceoverRequest) =>
    aiService.suggestVoiceoverScript(request)
  );

  ipcMain.handle('ai:transcribe-audio', (_event, request: AiTranscribeAudioFileRequest) =>
    aiService.transcribeAudioFile(request)
  );

  ipcMain.handle('ai:generate-music', async (_event, request: AiGenerateMusicRequest) => {
    const outDir = path.join(app.getPath('userData'), 'generated-audio');
    const generated = await aiService.generateMusicTrack(request, outDir);
    registerAllowedPath(generated.path);
    return {
      ...generated,
      mediaUrl: buildMediaUrl(generated.path),
      cached: false,
    };
  });

  ipcMain.handle('ai:suggest-music', (_event, request: AiSuggestMusicPromptRequest) =>
    aiService.suggestMusicPrompt(request)
  );

  ipcMain.handle('project:save', async (_event, data: SavedProjectData) => {
    const res = await dialog.showSaveDialog({
      title: 'บันทึกโปรเจกต์ FORM Studio',
      defaultPath: path.join(app.getPath('documents'), buildProjectFileName(data.name)),
      filters: [{ name: 'FORM Studio Project', extensions: ['json'] }],
    });
    if (res.canceled || !res.filePath) return null;
    await fs.writeFile(res.filePath, JSON.stringify(data, null, 2), 'utf8');
    return res.filePath;
  });

  async function resolveProjectMedia(data: SavedProjectData): Promise<{
    data: SavedProjectData;
    assets: MediaAsset[];
    missingFiles: string[];
  }> {
    const assets: MediaAsset[] = [];
    const missingFiles: string[] = [];
    const seen = new Set<string>();
    const validClips: TimelineClip[] = [];

    for (const clip of data.clips ?? []) {
      const resolved = path.resolve(clip.path);
      try {
        const probed = await probeMediaFile(resolved);
        registerAllowedPath(resolved);
        const mediaUrl = buildMediaUrl(resolved);
        validClips.push({ ...clip, path: resolved, mediaUrl });
        if (!seen.has(resolved)) {
          seen.add(resolved);
          assets.push(probed);
        }
      } catch {
        missingFiles.push(clip.name || clip.path);
      }
    }

    let resolvedBgm = data.bgm ?? null;
    if (resolvedBgm?.path) {
      const bgmResolved = path.resolve(resolvedBgm.path);
      try {
        await fs.access(bgmResolved);
        registerAllowedPath(bgmResolved);
        const probedAudio = await probeAudioFile(bgmResolved);
        resolvedBgm = {
          ...resolvedBgm,
          path: bgmResolved,
          mediaUrl: buildMediaUrl(bgmResolved),
          durationSec: probedAudio.durationSec || resolvedBgm.durationSec,
        };
      } catch {
        missingFiles.push(resolvedBgm.name || resolvedBgm.path);
        resolvedBgm = null;
      }
    }

    const validOverlays = [];
    for (const ov of data.overlays ?? []) {
      if (!ov?.path) continue;
      const resolved = path.resolve(ov.path);
      try {
        await fs.access(resolved);
        registerAllowedPath(resolved);
        validOverlays.push({ ...ov, path: resolved, mediaUrl: buildMediaUrl(resolved) });
      } catch {
        missingFiles.push(ov.name || ov.path);
      }
    }

    let resolvedIntro = data.intro ?? null;
    if (resolvedIntro?.logoPath) {
      const logoResolved = path.resolve(resolvedIntro.logoPath);
      try {
        await fs.access(logoResolved);
        registerAllowedPath(logoResolved);
        resolvedIntro = {
          ...resolvedIntro,
          logoPath: logoResolved,
          logoMediaUrl: buildMediaUrl(logoResolved),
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

    let resolvedOutro = data.outro ?? null;
    if (resolvedOutro?.logoPath) {
      const logoResolved = path.resolve(resolvedOutro.logoPath);
      try {
        await fs.access(logoResolved);
        registerAllowedPath(logoResolved);
        resolvedOutro = {
          ...resolvedOutro,
          logoPath: logoResolved,
          logoMediaUrl: buildMediaUrl(logoResolved),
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

    const validVoiceovers: VoiceoverClip[] = [];
    for (const vo of data.voiceovers ?? []) {
      if (!vo?.path) continue;
      const resolved = path.resolve(vo.path);
      try {
        await fs.access(resolved);
        registerAllowedPath(resolved);
        const probedVo = await probeAudioFile(resolved);
        validVoiceovers.push({
          ...vo,
          path: resolved,
          mediaUrl: buildMediaUrl(resolved),
          durationSec: probedVo.durationSec || vo.durationSec,
        });
      } catch {
        missingFiles.push(vo.name || vo.path);
      }
    }

    return {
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
    };
  }

  ipcMain.handle('project:load', async () => {
    const res = await dialog.showOpenDialog({
      title: 'เปิดโปรเจกต์ FORM Studio',
      properties: ['openFile'],
      filters: [{ name: 'FORM Studio Project', extensions: ['json'] }],
    });
    if (res.canceled || res.filePaths.length === 0) return null;
    const raw = await fs.readFile(res.filePaths[0], 'utf8');
    const data = JSON.parse(raw) as SavedProjectData;
    return resolveProjectMedia(data);
  });

  ipcMain.handle('project:resolve-data', async (_event, data: SavedProjectData) =>
    resolveProjectMedia(data)
  );
}

app.whenReady().then(() => {
  const settingsStore = new SettingsStore(app.getPath('userData'));
  const aiService = new AiService(settingsStore);

  protocol.handle('ttm-media', (request) => {
    const url = new URL(request.url);
    const encoded = url.pathname.replace(/^\/+/, '');
    if (!encoded) {
      return new Response('Missing asset path', { status: 400 });
    }
    const resolved = path.resolve(decodeMediaUrlPath(encoded));
    if (!allowedMediaPaths.has(resolved)) {
      return new Response('Forbidden media path', { status: 403 });
    }
    return net.fetch(pathToFileURL(resolved).toString(), {
      headers: request.headers,
    });
  });

  setupIpc(settingsStore, aiService);
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
