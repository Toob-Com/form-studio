import type {
  AiAnalyzeMusicRequest,
  AiEditPlan,
  AiGenerateMusicRequest,
  AiGeneratePlanRequest,
  AiMusicAnalysis,
  AiSettings,
  AiSuggestMusicPromptRequest,
  AiSuggestVoiceoverRequest,
  AiSynthesizeSpeechRequest,
  AiTranscribeAudioFileRequest,
  AiTranscribeRequest,
  AuthSessionStatus,
  AuthUser,
  ExportProgress,
  ExportRequest,
  ExportResult,
  GeminiModelId,
  GeneratedAudioResult,
  MediaAsset,
  MusicJobStatusResponse,
  PreviewSnapshotRequest,
  SavedProjectData,
  SubtitleCue,
  TimelineClip,
} from '../../shared/types';

import { buildProjectFileName } from '../../shared/labels';

export const AUTH_EXPIRED_EVENT = 'form-studio:unauthorized';

async function apiJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { credentials: 'same-origin', ...init });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (res.status === 401 && !url.startsWith('/api/auth/')) {
    window.dispatchEvent(new CustomEvent(AUTH_EXPIRED_EVENT));
  }
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

function isHttpOrigin(): boolean {
  return (
    typeof window !== 'undefined' &&
    (window.location.protocol === 'http:' || window.location.protocol === 'https:')
  );
}

function hasWebApi(): boolean {
  return Boolean(import.meta.env.DEV) || isHttpOrigin();
}

export function isBackendAvailable(): boolean {
  return Boolean(window.ttmApi) || hasWebApi();
}

export function isElectronRuntime(): boolean {
  return Boolean(window.ttmApi);
}

export async function getAuthSession(): Promise<AuthSessionStatus> {
  if (window.ttmApi || !hasWebApi()) {
    return {
      authRequired: false,
      authenticated: true,
      user: null,
      ttmcConfigured: false,
      allowedRoles: [],
    };
  }
  return apiJson<AuthSessionStatus>('/api/auth/me');
}

export async function loginWithTtmc(
  identifier: string,
  password: string
): Promise<{ authenticated: boolean; user: AuthUser }> {
  return apiJson<{ authenticated: boolean; user: AuthUser }>('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier, password }),
  });
}

export async function exchangeSsoToken(
  token: string
): Promise<{ authenticated: boolean; user: AuthUser }> {
  return apiJson<{ authenticated: boolean; user: AuthUser }>('/api/auth/sso', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token }),
  });
}

export async function logoutSession(): Promise<void> {
  if (window.ttmApi || !hasWebApi()) return;
  await apiJson<{ ok: boolean }>('/api/auth/logout', { method: 'POST' });
}

export async function getAiSettings(): Promise<AiSettings | null> {
  if (window.ttmApi) return window.ttmApi.getAiSettings();
  if (hasWebApi()) return apiJson<AiSettings>('/api/ai/settings');
  return null;
}

export async function saveAiSettings(input: {
  apiKey?: string;
  defaultModel?: GeminiModelId;
}): Promise<AiSettings> {
  if (window.ttmApi) return window.ttmApi.saveAiSettings(input);
  if (hasWebApi()) {
    return apiJson<AiSettings>('/api/ai/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
  }
  throw new Error('Backend unavailable');
}

export async function uploadBrowserMediaFiles(files: File[]): Promise<MediaAsset[]> {
  if (window.ttmApi) {
    return window.ttmApi.inspectDroppedFiles(files);
  }
  const uploaded: MediaAsset[] = [];
  for (const file of files) {
    const asset = await apiJson<MediaAsset>('/api/media/upload', {
      method: 'POST',
      headers: { 'X-File-Name': encodeURIComponent(file.name) },
      body: file,
    });
    uploaded.push(asset);
  }
  return uploaded;
}

export async function uploadBrowserAudioFile(
  file: File
): Promise<{ path: string; name: string; mediaUrl: string; durationSec: number }> {
  if (window.ttmApi) {
    const res = await window.ttmApi.inspectDroppedAudioFile(file);
    if (!res) throw new Error('ไม่สามารถอ่านพาธไฟล์เสียงจากระบบได้');
    return res;
  }
  return apiJson<{ path: string; name: string; mediaUrl: string; durationSec: number }>(
    '/api/media/upload-audio',
    {
      method: 'POST',
      headers: { 'X-File-Name': encodeURIComponent(file.name) },
      body: file,
    }
  );
}

export async function uploadBrowserOverlayImage(
  file: File
): Promise<{ path: string; name: string; mediaUrl: string }> {
  if (window.ttmApi) {
    const res = await window.ttmApi.inspectDroppedOverlayFile(file);
    if (!res) throw new Error('ไม่สามารถอ่านพาธไฟล์ภาพซ้อนจากระบบได้');
    return res;
  }
  return apiJson<{ path: string; name: string; mediaUrl: string }>('/api/media/upload-overlay', {
    method: 'POST',
    headers: { 'X-File-Name': encodeURIComponent(file.name) },
    body: file,
  });
}

export async function generateAiEditPlan(
  request: AiGeneratePlanRequest
): Promise<AiEditPlan> {
  if (window.ttmApi) return window.ttmApi.generateAiEditPlan(request);
  if (hasWebApi()) {
    return apiJson<AiEditPlan>('/api/ai/plan', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(request),
    });
  }
  throw new Error('กรุณาเปิดแอปผ่าน Desktop หรือเว็บเซิร์ฟเวอร์ FORM Studio');
}

export async function transcribeSubtitles(
  request: AiTranscribeRequest
): Promise<SubtitleCue[]> {
  if (window.ttmApi) return window.ttmApi.transcribeSubtitles(request);
  if (hasWebApi()) {
    return apiJson<SubtitleCue[]>('/api/ai/transcribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(request),
    });
  }
  throw new Error('กรุณาเปิดแอปผ่าน Desktop หรือเว็บเซิร์ฟเวอร์ FORM Studio');
}

export async function analyzeMusicBeats(
  request: AiAnalyzeMusicRequest
): Promise<AiMusicAnalysis> {
  if (window.ttmApi) return window.ttmApi.analyzeMusicBeats(request);
  if (hasWebApi()) {
    return apiJson<AiMusicAnalysis>('/api/ai/analyze-music', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(request),
    });
  }
  throw new Error('กรุณาเปิดแอปผ่าน Desktop หรือเว็บเซิร์ฟเวอร์ FORM Studio');
}

export async function askAiCopilot(payload: {
  question: string;
  clips: TimelineClip[];
  model: GeminiModelId;
}): Promise<string> {
  if (window.ttmApi) return window.ttmApi.askAiCopilot(payload);
  if (hasWebApi()) {
    const res = await apiJson<{ answer: string }>('/api/ai/ask', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return res.answer;
  }
  throw new Error('กรุณาเปิดแอปผ่าน Desktop หรือเว็บเซิร์ฟเวอร์ FORM Studio');
}

export async function synthesizeSpeech(
  request: AiSynthesizeSpeechRequest,
  options?: { signal?: AbortSignal; timeoutMs?: number }
): Promise<GeneratedAudioResult> {
  if (window.ttmApi) return window.ttmApi.synthesizeSpeech(request);
  if (hasWebApi()) {
    const timeoutMs = options?.timeoutMs ?? 65_000;
    const controller = new AbortController();
    let timedOut = false;
    const onExternalAbort = () => controller.abort();
    if (options?.signal) {
      if (options.signal.aborted) {
        throw new Error('ยกเลิกการสังเคราะห์เสียงพากย์แล้ว');
      }
      options.signal.addEventListener('abort', onExternalAbort, { once: true });
    }
    const timer = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);

    try {
      return await apiJson<GeneratedAudioResult>('/api/ai/synthesize-speech', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(request),
        signal: controller.signal,
      });
    } catch (err) {
      if (options?.signal?.aborted) {
        throw new Error('ยกเลิกการสังเคราะห์เสียงพากย์แล้ว');
      }
      if (timedOut) {
        throw new Error(
          'การสังเคราะห์เสียงพากย์ใช้เวลานานเกินกำหนด กรุณาลองใหม่หรือเปลี่ยนเป็นรุ่น Flash Lite TTS'
        );
      }
      throw err;
    } finally {
      window.clearTimeout(timer);
      options?.signal?.removeEventListener('abort', onExternalAbort);
    }
  }
  throw new Error('กรุณาเปิดแอปผ่าน Desktop หรือเว็บเซิร์ฟเวอร์ FORM Studio');
}

export async function suggestVoiceoverScript(
  request: AiSuggestVoiceoverRequest
): Promise<string> {
  if (window.ttmApi) return window.ttmApi.suggestVoiceoverScript(request);
  if (hasWebApi()) {
    const res = await apiJson<{ script: string }>('/api/ai/suggest-voiceover', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(request),
    });
    return res.script;
  }
  throw new Error('กรุณาเปิดแอปผ่าน Desktop หรือเว็บเซิร์ฟเวอร์ FORM Studio');
}

export async function transcribeAudioFile(
  request: AiTranscribeAudioFileRequest
): Promise<SubtitleCue[]> {
  if (window.ttmApi) return window.ttmApi.transcribeAudioFile(request);
  if (hasWebApi()) {
    return apiJson<SubtitleCue[]>('/api/ai/transcribe-audio', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(request),
    });
  }
  throw new Error('กรุณาเปิดแอปผ่าน Desktop หรือเว็บเซิร์ฟเวอร์ FORM Studio');
}

export async function suggestMusicPrompt(
  request: AiSuggestMusicPromptRequest
): Promise<string> {
  if (window.ttmApi) return window.ttmApi.suggestMusicPrompt(request);
  if (hasWebApi()) {
    const res = await apiJson<{ prompt: string }>('/api/ai/suggest-music', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(request),
    });
    return res.prompt;
  }
  throw new Error('กรุณาเปิดแอปผ่าน Desktop หรือเว็บเซิร์ฟเวอร์ FORM Studio');
}

export async function generateMusicTrack(
  request: AiGenerateMusicRequest,
  onStatus?: (message: string) => void,
  registerCancel?: (cancelFn: () => void) => void
): Promise<GeneratedAudioResult | null> {
  if (window.ttmApi) {
    onStatus?.('กำลังสังเคราะห์เพลงประกอบด้วย Lyria 3.5...');
    return window.ttmApi.generateMusicTrack(request);
  }
  if (!hasWebApi()) {
    throw new Error('กรุณาเปิดแอปผ่าน Desktop หรือเว็บเซิร์ฟเวอร์ FORM Studio');
  }

  onStatus?.('กำลังเริ่มงานสร้างเพลงประกอบ...');
  const started = await apiJson<MusicJobStatusResponse>('/api/ai/music/start', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(request),
  });

  if (started.status === 'done' && started.result) {
    return started.result;
  }

  let cancelled = false;
  registerCancel?.(() => {
    cancelled = true;
    void fetch(`/api/ai/music/cancel/${started.jobId}`, {
      method: 'POST',
      credentials: 'same-origin',
    }).catch(() => {});
  });

  const maxPolls = 120; // up to ~4 minutes
  for (let i = 0; i < maxPolls; i++) {
    if (cancelled) return null;
    await new Promise((r) => setTimeout(r, 2000));
    if (cancelled) return null;
    const status = await apiJson<MusicJobStatusResponse>(`/api/ai/music/status/${started.jobId}`);
    if (status.message) onStatus?.(status.message);
    if (status.status === 'done' && status.result) {
      return status.result;
    }
    if (status.status === 'cancelled') {
      return null;
    }
    if (status.status === 'error') {
      throw new Error(status.error || 'สร้างเพลงประกอบไม่สำเร็จ');
    }
  }
  throw new Error('หมดเวลารอการสร้างเพลงประกอบ กรุณาลองใหม่อีกครั้ง');
}

export type ClientExportResult = ExportResult & { downloadUrl?: string };

export async function runExport(
  request: Omit<ExportRequest, 'outputPath'>,
  defaultFileName: string,
  onProgress: (p: ExportProgress) => void,
  registerCancel: (cancelFn: () => void) => void
): Promise<ClientExportResult | null> {
  if (window.ttmApi) {
    const outputPath = await window.ttmApi.pickSaveOutputPath(defaultFileName);
    if (!outputPath) return null;
    const unsub = window.ttmApi.onExportProgress(onProgress);
    registerCancel(() => {
      void window.ttmApi?.cancelExport();
    });
    try {
      return await window.ttmApi.startExport({ ...request, outputPath });
    } finally {
      unsub();
    }
  }

  if (hasWebApi()) {
    const { jobId } = await apiJson<{ jobId: string }>('/api/export/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...request, fileName: defaultFileName }),
    });

    let cancelled = false;
    registerCancel(() => {
      cancelled = true;
      void fetch(`/api/export/cancel/${jobId}`, {
        method: 'POST',
        credentials: 'same-origin',
      }).catch(() => {});
    });

    let consecutivePollErrors = 0;
    while (!cancelled) {
      await new Promise((r) => setTimeout(r, 600));
      let statusRes: {
        status: 'running' | 'done' | 'error' | 'cancelled';
        progress: ExportProgress;
        result?: ExportResult & { downloadUrl: string };
        error?: string;
      };
      try {
        statusRes = await apiJson<{
          status: 'running' | 'done' | 'error' | 'cancelled';
          progress: ExportProgress;
          result?: ExportResult & { downloadUrl: string };
          error?: string;
        }>(`/api/export/status/${jobId}`);
        consecutivePollErrors = 0;
      } catch (err) {
        const msg = (err as Error).message || '';
        // Retry briefly on transient proxy/worker blips, but fail immediately on auth expiry
        if (msg.includes('เซสชัน') || msg.includes('เข้าสู่ระบบ')) {
          throw err;
        }
        consecutivePollErrors += 1;
        if (consecutivePollErrors >= 4) {
          throw err;
        }
        continue;
      }

      if (statusRes.progress) {
        onProgress(statusRes.progress);
      }
      if (statusRes.status === 'done' && statusRes.result) {
        return statusRes.result;
      }
      if (statusRes.status === 'error') {
        throw new Error(statusRes.error || 'เกิดข้อผิดพลาดในการเรนเดอร์');
      }
      if (statusRes.status === 'cancelled') {
        throw new Error('ยกเลิกการส่งออกวิดีโอแล้ว');
      }
    }
    return null;
  }

  throw new Error('กรุณาเปิดแอปผ่าน Desktop หรือเว็บเซิร์ฟเวอร์ FORM Studio');
}

export async function renderPreviewSnapshot(
  request: PreviewSnapshotRequest
): Promise<{ dataUrl: string; width: number; height: number }> {
  if (window.ttmApi) return window.ttmApi.renderPreviewSnapshot(request);
  if (hasWebApi()) {
    return apiJson<{ dataUrl: string; width: number; height: number }>(
      '/api/preview/snapshot',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(request),
      }
    );
  }
  throw new Error('กรุณาเปิดแอปผ่าน Desktop หรือเว็บเซิร์ฟเวอร์ FORM Studio');
}

export async function resolveProjectData(data: SavedProjectData): Promise<{
  data: SavedProjectData;
  assets: MediaAsset[];
  missingFiles: string[];
}> {
  if (window.ttmApi) {
    return window.ttmApi.resolveProjectData(data);
  }
  if (hasWebApi()) {
    return apiJson<{
      data: SavedProjectData;
      assets: MediaAsset[];
      missingFiles: string[];
    }>('/api/project/resolve-load', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ data }),
    });
  }
  return { data, assets: [], missingFiles: [] };
}

export async function loadProjectFromFile(file: File): Promise<{
  data: SavedProjectData;
  assets: MediaAsset[];
  missingFiles: string[];
}> {
  const text = await file.text();
  const data = JSON.parse(text) as SavedProjectData;
  return resolveProjectData(data);
}

export async function saveProjectCompat(data: SavedProjectData): Promise<string | null> {
  if (window.ttmApi) return window.ttmApi.saveProjectFile(data);
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = buildProjectFileName(data.name);
  a.click();
  URL.revokeObjectURL(url);
  return a.download;
}
