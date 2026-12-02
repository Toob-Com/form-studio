import { contextBridge, ipcRenderer, webUtils } from 'electron';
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
  ExportProgress,
  ExportRequest,
  ExportResult,
  GeminiModelId,
  GeneratedAudioResult,
  MediaAsset,
  PreviewSnapshotRequest,
  SavedProjectData,
  SubtitleCue,
  TimelineClip,
} from '../shared/types';

export interface TtmDesktopApi {
  pickMediaFiles: () => Promise<MediaAsset[]>;
  inspectDroppedFiles: (files: File[]) => Promise<MediaAsset[]>;
  pickAudioFile: () => Promise<{
    path: string;
    name: string;
    mediaUrl: string;
    durationSec: number;
  } | null>;
  inspectDroppedAudioFile: (file: File) => Promise<{
    path: string;
    name: string;
    mediaUrl: string;
    durationSec: number;
  } | null>;
  pickOverlayImage: () => Promise<{ path: string; name: string; mediaUrl: string } | null>;
  inspectDroppedOverlayFile: (
    file: File
  ) => Promise<{ path: string; name: string; mediaUrl: string } | null>;
  pickSaveOutputPath: (defaultName: string) => Promise<string | null>;
  startExport: (request: ExportRequest) => Promise<ExportResult>;
  cancelExport: () => Promise<void>;
  showInFolder: (filePath: string) => Promise<void>;
  renderPreviewSnapshot: (
    request: PreviewSnapshotRequest
  ) => Promise<{ dataUrl: string; width: number; height: number }>;
  onExportProgress: (callback: (progress: ExportProgress) => void) => () => void;
  getAiSettings: () => Promise<AiSettings>;
  saveAiSettings: (input: { apiKey?: string; defaultModel?: GeminiModelId }) => Promise<AiSettings>;
  generateAiEditPlan: (request: AiGeneratePlanRequest) => Promise<AiEditPlan>;
  transcribeSubtitles: (request: AiTranscribeRequest) => Promise<SubtitleCue[]>;
  analyzeMusicBeats: (request: AiAnalyzeMusicRequest) => Promise<AiMusicAnalysis>;
  askAiCopilot: (payload: {
    question: string;
    clips: TimelineClip[];
    model: GeminiModelId;
  }) => Promise<string>;
  synthesizeSpeech: (request: AiSynthesizeSpeechRequest) => Promise<GeneratedAudioResult>;
  suggestVoiceoverScript: (request: AiSuggestVoiceoverRequest) => Promise<string>;
  transcribeAudioFile: (request: AiTranscribeAudioFileRequest) => Promise<SubtitleCue[]>;
  generateMusicTrack: (request: AiGenerateMusicRequest) => Promise<GeneratedAudioResult>;
  suggestMusicPrompt: (request: AiSuggestMusicPromptRequest) => Promise<string>;
  saveProjectFile: (data: SavedProjectData) => Promise<string | null>;
  loadProjectFile: () => Promise<{
    data: SavedProjectData;
    assets: MediaAsset[];
    missingFiles?: string[];
  } | null>;
  resolveProjectData: (data: SavedProjectData) => Promise<{
    data: SavedProjectData;
    assets: MediaAsset[];
    missingFiles: string[];
  }>;
}

const api: TtmDesktopApi = {
  pickMediaFiles: () => ipcRenderer.invoke('media:pick-files'),
  inspectDroppedFiles: (files: File[]) => {
    const filePaths = files
      .map((file) => webUtils.getPathForFile(file))
      .filter((p): p is string => Boolean(p));
    return ipcRenderer.invoke('media:inspect-paths', filePaths);
  },
  pickAudioFile: () => ipcRenderer.invoke('media:pick-audio'),
  inspectDroppedAudioFile: (file: File) => {
    const filePath = webUtils.getPathForFile(file);
    if (!filePath) return Promise.resolve(null);
    return ipcRenderer.invoke('media:inspect-audio-path', filePath);
  },
  pickOverlayImage: () => ipcRenderer.invoke('media:pick-overlay-image'),
  inspectDroppedOverlayFile: (file: File) => {
    const filePath = webUtils.getPathForFile(file);
    if (!filePath) return Promise.resolve(null);
    return ipcRenderer.invoke('media:inspect-overlay-path', filePath);
  },
  pickSaveOutputPath: (defaultName: string) =>
    ipcRenderer.invoke('export:pick-output', defaultName),
  startExport: (request: ExportRequest) => ipcRenderer.invoke('export:start', request),
  cancelExport: () => ipcRenderer.invoke('export:cancel'),
  showInFolder: (filePath: string) => ipcRenderer.invoke('export:show-in-folder', filePath),
  renderPreviewSnapshot: (request: PreviewSnapshotRequest) =>
    ipcRenderer.invoke('preview:snapshot', request),
  onExportProgress: (callback: (progress: ExportProgress) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, progress: ExportProgress) => {
      callback(progress);
    };
    ipcRenderer.on('export:progress', listener);
    return () => ipcRenderer.removeListener('export:progress', listener);
  },
  getAiSettings: () => ipcRenderer.invoke('ai:get-settings'),
  saveAiSettings: (input) => ipcRenderer.invoke('ai:save-settings', input),
  generateAiEditPlan: (request) => ipcRenderer.invoke('ai:generate-plan', request),
  transcribeSubtitles: (request) => ipcRenderer.invoke('ai:transcribe', request),
  analyzeMusicBeats: (request) => ipcRenderer.invoke('ai:analyze-music', request),
  askAiCopilot: (payload) => ipcRenderer.invoke('ai:ask', payload),
  synthesizeSpeech: (request) => ipcRenderer.invoke('ai:synthesize-speech', request),
  suggestVoiceoverScript: (request) => ipcRenderer.invoke('ai:suggest-voiceover', request),
  transcribeAudioFile: (request) => ipcRenderer.invoke('ai:transcribe-audio', request),
  generateMusicTrack: (request) => ipcRenderer.invoke('ai:generate-music', request),
  suggestMusicPrompt: (request) => ipcRenderer.invoke('ai:suggest-music', request),
  saveProjectFile: (data) => ipcRenderer.invoke('project:save', data),
  loadProjectFile: () => ipcRenderer.invoke('project:load'),
  resolveProjectData: (data) => ipcRenderer.invoke('project:resolve-data', data),
};

contextBridge.exposeInMainWorld('ttmApi', api);
