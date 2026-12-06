import React, {
  createContext,
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useState,
  ReactNode,
} from 'react';
import type {
  AiEditPlan,
  AiMusicAnalysis,
  AiSettings,
  AspectPreset,
  AuthSessionStatus,
  BgmOptions,
  EncodePreset,
  FitMode,
  GeminiModelId,
  GeneratedAudioResult,
  ImageOverlay,
  IntroOptions,
  IntroTemplateId,
  MediaAsset,
  OutroOptions,
  OutroTemplateId,
  ProjectFadeOptions,
  ResolutionTier,
  SavedProjectData,
  SubtitleCue,
  SubtitlePosition,
  SubtitleStylePreset,
  TextOverlay,
  TimelineClip,
  TransitionType,
  VoiceoverClip,
} from '../../shared/types';
import {
  createHistoryState,
  pushHistoryState,
  redoHistoryState,
  resetHistoryState,
  undoHistoryState,
  type HistoryState,
  type PushOptions,
} from '../../shared/history';
import type { PlatformPreset } from '../../shared/labels';
import { createDefaultIntro, INTRO_PRESETS } from '../../shared/introUtils';
import {
  createDefaultOutro,
  DEFAULT_FADE_OPTIONS,
  OUTRO_PRESETS,
} from '../../shared/outroUtils';
import {
  computeBookendTiming,
  computeTimelineSegments,
  reorderArrayItem,
  splitClipsAtPlayhead,
  toClipTime as toClipTimeHelper,
  toGlobalTime as toGlobalTimeHelper,
  type BookendTiming,
  type OutroTiming,
} from '../../shared/timelineUtils';
import * as backend from '../services/backendClient';
import {
  isSupportedAudioFile,
  UNSUPPORTED_AUDIO_FILE_MESSAGE,
} from '../utils/audioFilePicker';

function makeId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function assetToClip(asset: MediaAsset): TimelineClip {
  return {
    id: makeId('clip'),
    assetId: asset.id,
    path: asset.path,
    name: asset.name,
    kind: asset.kind,
    sourceDurationSec: asset.durationSec,
    trimStartSec: 0,
    durationSec: asset.kind === 'image' ? 4 : Math.min(asset.durationSec, 15),
    width: asset.width,
    height: asset.height,
    fps: asset.fps,
    hasAudio: asset.hasAudio,
    muted: false,
    volume: 1,
    speed: 1,
    mediaUrl: asset.mediaUrl,
  };
}

const AUTOSAVE_KEY = 'form-studio-autosave-v1';

export interface ProjectSnapshot {
  projectName: string;
  clips: TimelineClip[];
  aspect: AspectPreset;
  resolution: ResolutionTier;
  fitMode: FitMode;
  fps: number;
  globalSpeed: number;
  transition: TransitionType;
  transitionDurationSec: number;
  encodePreset: EncodePreset;
  subtitles: SubtitleCue[];
  burnSubtitles: boolean;
  subtitleFontSize: number;
  subtitleStyle: SubtitleStylePreset;
  subtitlePosition: SubtitlePosition;
  subtitleKaraoke: boolean;
  overlays: ImageOverlay[];
  textOverlays: TextOverlay[];
  voiceovers: VoiceoverClip[];
  bgm: BgmOptions | null;
  fades: ProjectFadeOptions;
  intro: IntroOptions;
  outro: OutroOptions;
}

const INITIAL_SNAPSHOT: ProjectSnapshot = {
  projectName: 'FORM_Video',
  clips: [],
  aspect: '9:16',
  resolution: '1080p',
  fitMode: 'pad-blur',
  fps: 30,
  globalSpeed: 1,
  transition: 'fade',
  transitionDurationSec: 0.5,
  encodePreset: 'balanced',
  subtitles: [],
  burnSubtitles: true,
  subtitleFontSize: 24,
  subtitleStyle: 'classic',
  subtitlePosition: 'bottom',
  subtitleKaraoke: false,
  overlays: [],
  textOverlays: [],
  voiceovers: [],
  bgm: null,
  fades: { ...DEFAULT_FADE_OPTIONS },
  intro: createDefaultIntro('clinic-opening'),
  outro: createDefaultOutro('brand-clinic'),
};

type HistoryAction =
  | {
      type: 'COMMIT';
      updater: (prev: ProjectSnapshot) => ProjectSnapshot;
      options?: PushOptions;
    }
  | { type: 'UNDO' }
  | { type: 'REDO' }
  | { type: 'RESET'; snapshot: ProjectSnapshot };

function projectHistoryReducer(
  state: HistoryState<ProjectSnapshot>,
  action: HistoryAction
): HistoryState<ProjectSnapshot> {
  switch (action.type) {
    case 'COMMIT': {
      const next = action.updater(state.present);
      return pushHistoryState(state, next, action.options);
    }
    case 'UNDO':
      return undoHistoryState(state);
    case 'REDO':
      return redoHistoryState(state);
    case 'RESET':
      return resetHistoryState(action.snapshot);
    default:
      return state;
  }
}

function isEditableTextFocus(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  if (target instanceof HTMLTextAreaElement) return true;
  if (target instanceof HTMLInputElement) {
    const textLikeTypes = new Set([
      'text',
      'number',
      'search',
      'password',
      'email',
      'url',
      'tel',
    ]);
    return textLikeTypes.has(target.type);
  }
  return false;
}

export type InspectorTabId =
  | 'ai'
  | 'clip'
  | 'overlays'
  | 'voiceover'
  | 'music'
  | 'subtitles'
  | 'outro'
  | 'export';

interface ProjectContextValue {
  isElectron: boolean;
  hasBackend: boolean;
  authStatus: AuthSessionStatus | null;
  authLoading: boolean;
  authErrorMessage: string;
  loginWithTtmc: (identifier: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  activeInspectorTab: InspectorTabId;
  setActiveInspectorTab: (tab: InspectorTabId) => void;
  isPlaying: boolean;
  setIsPlaying: React.Dispatch<React.SetStateAction<boolean>>;
  projectName: string;
  setProjectName: (name: string) => void;
  assets: MediaAsset[];
  clips: TimelineClip[];
  selectedClipId: string | null;
  setSelectedClipId: (id: string | null) => void;
  selectedClip: TimelineClip | null;
  playheadSec: number;
  setPlayheadSec: React.Dispatch<React.SetStateAction<number>>;
  clipsDurationSec: number;
  totalDurationSec: number;
  totalOverlapSec: number;
  bookendTiming: BookendTiming;
  outroTiming: OutroTiming;
  toClipTime: (globalSec: number) => number;
  toGlobalTime: (clipSec: number) => number;
  fades: ProjectFadeOptions;
  updateFades: (patch: Partial<ProjectFadeOptions>) => void;
  intro: IntroOptions;
  updateIntro: (patch: Partial<IntroOptions>) => void;
  applyIntroTemplate: (template: IntroTemplateId) => void;
  pickIntroLogo: () => Promise<void>;
  setIntroLogoFromBrowserFile: (file: File) => Promise<void>;
  setIntroLogoFromAsset: (asset: MediaAsset) => void;
  clearIntroLogo: () => void;
  outro: OutroOptions;
  updateOutro: (patch: Partial<OutroOptions>) => void;
  applyOutroTemplate: (template: OutroTemplateId) => void;
  pickOutroLogo: () => Promise<void>;
  setOutroLogoFromBrowserFile: (file: File) => Promise<void>;
  setOutroLogoFromAsset: (asset: MediaAsset) => void;
  clearOutroLogo: () => void;
  aspect: AspectPreset;
  setAspect: (aspect: AspectPreset) => void;
  resolution: ResolutionTier;
  setResolution: (res: ResolutionTier) => void;
  fitMode: FitMode;
  setFitMode: (mode: FitMode) => void;
  fps: number;
  setFps: (fps: number) => void;
  globalSpeed: number;
  setGlobalSpeed: (speed: number) => void;
  applySpeedToAllClips: (speed: number) => void;
  transition: TransitionType;
  setTransition: (t: TransitionType) => void;
  transitionDurationSec: number;
  setTransitionDurationSec: (d: number) => void;
  encodePreset: EncodePreset;
  setEncodePreset: (p: EncodePreset) => void;
  applyPlatformPreset: (preset: PlatformPreset) => void;
  subtitles: SubtitleCue[];
  setSubtitles: React.Dispatch<React.SetStateAction<SubtitleCue[]>>;
  burnSubtitles: boolean;
  setBurnSubtitles: (b: boolean) => void;
  subtitleFontSize: number;
  setSubtitleFontSize: (size: number) => void;
  subtitleStyle: SubtitleStylePreset;
  setSubtitleStyle: (style: SubtitleStylePreset) => void;
  subtitlePosition: SubtitlePosition;
  setSubtitlePosition: (pos: SubtitlePosition) => void;
  subtitleKaraoke: boolean;
  setSubtitleKaraoke: (enabled: boolean) => void;
  overlays: ImageOverlay[];
  textOverlays: TextOverlay[];
  addTextOverlay: (overlay?: Partial<Omit<TextOverlay, 'id'>>) => void;
  updateTextOverlay: (id: string, patch: Partial<TextOverlay>) => void;
  removeTextOverlay: (id: string) => void;
  voiceovers: VoiceoverClip[];
  addVoiceoverClip: (clip: Omit<VoiceoverClip, 'id'> & { id?: string }) => void;
  updateVoiceoverClip: (id: string, patch: Partial<VoiceoverClip>) => void;
  splitVoiceoverClip: (id: string, splitAtClipSec?: number) => boolean;
  replaceVoiceoverWithSegments: (
    id: string,
    segments: Array<{ trimStartSec: number; durationSec: number; clipStartSec: number }>
  ) => void;
  alignVoiceoversToClips: () => void;
  removeVoiceoverClip: (id: string) => void;
  muteAllClips: (muted: boolean) => void;
  bgm: BgmOptions | null;
  setBgm: React.Dispatch<React.SetStateAction<BgmOptions | null>>;
  musicAnalysis: AiMusicAnalysis | null;
  setMusicAnalysis: (analysis: AiMusicAnalysis | null) => void;
  aiSettings: AiSettings | null;
  latestAiPlan: AiEditPlan | null;
  setLatestAiPlan: (plan: AiEditPlan | null) => void;
  globalNotice: string;
  setGlobalNotice: (msg: string) => void;
  canUndo: boolean;
  canRedo: boolean;
  undoCount: number;
  redoCount: number;
  undo: () => void;
  redo: () => void;
  importFromDialog: () => Promise<void>;
  importFiles: (files: File[]) => Promise<void>;
  removeAsset: (assetId: string) => void;
  addAssetToTimeline: (asset: MediaAsset) => void;
  insertAssetAt: (asset: MediaAsset, index: number) => void;
  updateClip: (id: string, patch: Partial<TimelineClip>) => void;
  moveClip: (id: string, dir: 'up' | 'down') => void;
  reorderClip: (fromIndex: number, toIndex: number) => void;
  splitClipAtTime: (timeSec?: number) => boolean;
  duplicateClip: (id: string) => void;
  removeClip: (id: string) => void;
  applyAiPlan: (plan: AiEditPlan) => void;
  addSubtitleCue: (startAtSec?: number) => void;
  updateSubtitleCue: (id: string, patch: Partial<SubtitleCue>) => void;
  removeSubtitleCue: (id: string) => void;
  pickOverlayImage: () => Promise<void>;
  addOverlayFromBrowserFile: (file: File) => Promise<void>;
  addOverlayFromAsset: (asset: MediaAsset) => void;
  updateOverlay: (id: string, patch: Partial<ImageOverlay>) => void;
  removeOverlay: (id: string) => void;
  pickBgmFile: () => Promise<void>;
  setBgmFromBrowserFile: (file: File) => Promise<void>;
  setBgmFromGeneratedAudio: (result: GeneratedAudioResult) => void;
  refreshAiSettings: () => Promise<void>;
  saveAiSettings: (input: { apiKey?: string; defaultModel?: GeminiModelId }) => Promise<AiSettings | null>;
  saveProject: () => Promise<void>;
  loadProject: () => Promise<void>;
  loadProjectFromFile: (file: File) => Promise<void>;
  newProject: () => void;
  hasRecoveryDraft: boolean;
  recoveryDraftName: string;
  restoreDraft: () => Promise<void>;
  dismissDraft: () => void;
}

export const ProjectContext = createContext<ProjectContextValue | null>(null);

export const ProjectProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const isElectron = backend.isElectronRuntime();
  const hasBackend = backend.isBackendAvailable();

  const [history, dispatch] = useReducer(
    projectHistoryReducer,
    INITIAL_SNAPSHOT,
    createHistoryState
  );
  const { present } = history;
  const canUndo = history.past.length > 0;
  const canRedo = history.future.length > 0;

  const [assets, setAssets] = useState<MediaAsset[]>([]);
  const [selectedClipId, setSelectedClipId] = useState<string | null>(null);
  const [playheadSec, setPlayheadSec] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [activeInspectorTab, setActiveInspectorTab] = useState<InspectorTabId>('ai');

  const [aiSettings, setAiSettings] = useState<AiSettings | null>(null);
  const [latestAiPlan, setLatestAiPlan] = useState<AiEditPlan | null>(null);
  const [musicAnalysis, setMusicAnalysis] = useState<AiMusicAnalysis | null>(null);
  const [globalNotice, setGlobalNotice] = useState<string>('');
  const [authStatus, setAuthStatus] = useState<AuthSessionStatus | null>(null);
  const [authLoading, setAuthLoading] = useState<boolean>(!isElectron);
  const [authErrorMessage, setAuthErrorMessage] = useState<string>('');
  const [recoveryDraft, setRecoveryDraft] = useState<SavedProjectData | null>(() => {
    try {
      const raw = window.localStorage.getItem(AUTOSAVE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as SavedProjectData;
      if (
        (parsed.clips?.length ?? 0) > 0 ||
        (parsed.subtitles?.length ?? 0) > 0 ||
        (parsed.overlays?.length ?? 0) > 0
      ) {
        return parsed;
      }
      return null;
    } catch {
      return null;
    }
  });

  const commit = useCallback(
    (updater: (prev: ProjectSnapshot) => ProjectSnapshot, options?: PushOptions) => {
      dispatch({ type: 'COMMIT', updater, options });
    },
    []
  );

  const undo = useCallback(() => {
    dispatch({ type: 'UNDO' });
  }, []);

  const redo = useCallback(() => {
    dispatch({ type: 'REDO' });
  }, []);

  const refreshAiSettings = useCallback(async () => {
    try {
      const settings = await backend.getAiSettings();
      if (settings) setAiSettings(settings);
    } catch {
      // ignore initial check failure before login or in static preview
    }
  }, []);

  const refreshAuthSession = useCallback(async () => {
    setAuthLoading(true);
    try {
      // Check URL for SSO token (?sso_token=... or #sso_token=...) or redirect auth error
      if (!isElectron && typeof window !== 'undefined') {
        const searchParams = new URLSearchParams(window.location.search);
        const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
        const ssoToken =
          searchParams.get('sso_token') ??
          hashParams.get('sso_token') ??
          searchParams.get('token');
        const authErrMsg = searchParams.get('auth_msg');
        const authErrCode = searchParams.get('auth_error');

        if (ssoToken || authErrCode || authErrMsg) {
          // Strip sensitive token / error params from URL immediately
          window.history.replaceState({}, '', window.location.pathname);
        }

        if (authErrMsg) {
          setAuthErrorMessage(authErrMsg);
        } else if (authErrCode) {
          setAuthErrorMessage('ไม่สามารถยืนยันสิทธิ์ SSO จาก TTMC ได้ กรุณาเข้าสู่ระบบใหม่');
        }

        if (ssoToken) {
          try {
            await backend.exchangeSsoToken(ssoToken);
            setAuthErrorMessage('');
          } catch (err) {
            setAuthErrorMessage((err as Error).message);
          }
        }
      }

      const status = await backend.getAuthSession();
      setAuthStatus(status);
      if (status.authenticated) {
        await refreshAiSettings();
      }
    } catch {
      if (isElectron || import.meta.env.DEV) {
        setAuthStatus({
          authRequired: false,
          authenticated: true,
          user: null,
          ttmcConfigured: false,
          allowedRoles: [],
        });
        await refreshAiSettings();
      } else {
        // Fail closed on production web server if /api/auth/me is unreachable
        setAuthStatus({
          authRequired: true,
          authenticated: false,
          user: null,
          ttmcConfigured: false,
          allowedRoles: [],
        });
        setAuthErrorMessage(
          'ไม่สามารถเชื่อมต่อระบบตรวจสอบสิทธิ์บนเซิร์ฟเวอร์ได้ กรุณาลองรีเฟรชหน้าหรือ Restart Node.js บน Plesk'
        );
      }
    } finally {
      setAuthLoading(false);
    }
  }, [isElectron, refreshAiSettings]);

  useEffect(() => {
    void refreshAuthSession();
  }, [refreshAuthSession]);

  useEffect(() => {
    const onUnauthorized = () => {
      setAuthStatus((prev) =>
        prev ? { ...prev, authRequired: true, authenticated: false, user: null } : prev
      );
      setAuthErrorMessage('เซสชันหมดอายุแล้ว กรุณาเข้าสู่ระบบด้วยบัญชี TTMC อีกครั้ง');
    };
    window.addEventListener(backend.AUTH_EXPIRED_EVENT, onUnauthorized);
    return () => window.removeEventListener(backend.AUTH_EXPIRED_EVENT, onUnauthorized);
  }, []);

  const loginWithTtmc = useCallback(
    async (identifier: string, password: string) => {
      setAuthErrorMessage('');
      await backend.loginWithTtmc(identifier, password);
      const status = await backend.getAuthSession();
      setAuthStatus(status);
      await refreshAiSettings();
    },
    [refreshAiSettings]
  );

  const logout = useCallback(async () => {
    try {
      await backend.logoutSession();
    } finally {
      setAuthStatus((prev) =>
        prev ? { ...prev, authenticated: !prev.authRequired, user: null } : prev
      );
      setAuthErrorMessage('');
    }
  }, []);

  const setProjectName = useCallback(
    (projectName: string) =>
      commit((p) => ({ ...p, projectName }), { mergeKey: 'project-name' }),
    [commit]
  );
  const setAspect = useCallback(
    (aspect: AspectPreset) => commit((p) => ({ ...p, aspect })),
    [commit]
  );
  const setResolution = useCallback(
    (resolution: ResolutionTier) => commit((p) => ({ ...p, resolution })),
    [commit]
  );
  const setFitMode = useCallback(
    (fitMode: FitMode) => commit((p) => ({ ...p, fitMode })),
    [commit]
  );
  const setFps = useCallback(
    (fps: number) => commit((p) => ({ ...p, fps })),
    [commit]
  );
  const setGlobalSpeed = useCallback(
    (speed: number) => {
      const clamped = Math.max(0.5, Math.min(2.5, Math.round(speed * 100) / 100));
      commit((p) => ({ ...p, globalSpeed: clamped }), { mergeKey: 'global-speed' });
    },
    [commit]
  );
  const applySpeedToAllClips = useCallback(
    (speed: number) => {
      const clamped = Math.max(0.25, Math.min(4.0, Math.round(speed * 100) / 100));
      commit((p) => ({
        ...p,
        globalSpeed: 1,
        clips: p.clips.map((c) => (c.kind === 'video' ? { ...c, speed: clamped } : c)),
      }));
      setGlobalNotice(`ตั้งความเร็วทุกคลิปวิดีโอเป็น ${clamped}x แล้ว`);
    },
    [commit]
  );
  const setTransition = useCallback(
    (transition: TransitionType) => commit((p) => ({ ...p, transition })),
    [commit]
  );
  const setTransitionDurationSec = useCallback(
    (transitionDurationSec: number) =>
      commit((p) => ({ ...p, transitionDurationSec }), { mergeKey: 'trans-dur' }),
    [commit]
  );
  const setEncodePreset = useCallback(
    (encodePreset: EncodePreset) => commit((p) => ({ ...p, encodePreset })),
    [commit]
  );
  const applyPlatformPreset = useCallback(
    (preset: PlatformPreset) => {
      commit((p) => ({
        ...p,
        aspect: preset.aspect,
        resolution: preset.resolution,
        fitMode: preset.fitMode,
        fps: preset.fps,
        encodePreset: preset.encodePreset,
        transition: preset.transition,
      }));
      setGlobalNotice(`ตั้งค่ารูปแบบ "${preset.title}" (${preset.aspect}) เรียบร้อยแล้ว`);
    },
    [commit]
  );
  const setSubtitles: React.Dispatch<React.SetStateAction<SubtitleCue[]>> = useCallback(
    (value) => {
      commit((p) => ({
        ...p,
        subtitles: typeof value === 'function' ? value(p.subtitles) : value,
      }));
    },
    [commit]
  );
  const setBurnSubtitles = useCallback(
    (burnSubtitles: boolean) => commit((p) => ({ ...p, burnSubtitles })),
    [commit]
  );
  const setSubtitleFontSize = useCallback(
    (subtitleFontSize: number) =>
      commit((p) => ({ ...p, subtitleFontSize }), { mergeKey: 'sub-font-size' }),
    [commit]
  );
  const setSubtitleStyle = useCallback(
    (subtitleStyle: SubtitleStylePreset) => commit((p) => ({ ...p, subtitleStyle })),
    [commit]
  );
  const setSubtitlePosition = useCallback(
    (subtitlePosition: SubtitlePosition) => commit((p) => ({ ...p, subtitlePosition })),
    [commit]
  );
  const setSubtitleKaraoke = useCallback(
    (subtitleKaraoke: boolean) => commit((p) => ({ ...p, subtitleKaraoke })),
    [commit]
  );
  const setBgm: React.Dispatch<React.SetStateAction<BgmOptions | null>> = useCallback(
    (value) => {
      const isClearing = value === null;
      commit(
        (p) => ({
          ...p,
          bgm: typeof value === 'function' ? value(p.bgm) : value,
        }),
        isClearing ? undefined : { mergeKey: 'bgm-adjust' }
      );
    },
    [commit]
  );

  const appendAssetsAndClips = useCallback(
    (newAssets: MediaAsset[]) => {
      if (newAssets.length === 0) return;
      setAssets((prev) => {
        const existingIds = new Set(prev.map((a) => a.path));
        const unique = newAssets.filter((a) => !existingIds.has(a.path));
        return [...prev, ...unique];
      });
      const addedClips = newAssets.map(assetToClip);
      commit((p) => ({ ...p, clips: [...p.clips, ...addedClips] }));
      setSelectedClipId((curr) => curr ?? addedClips[0].id);
    },
    [commit]
  );

  const importFromDialog = useCallback(async () => {
    if (!window.ttmApi) return;
    const picked = await window.ttmApi.pickMediaFiles();
    appendAssetsAndClips(picked);
  }, [appendAssetsAndClips]);

  const importFiles = useCallback(
    async (files: File[]) => {
      if (files.length === 0) return;
      const assetsFromFiles = await backend.uploadBrowserMediaFiles(files);
      appendAssetsAndClips(assetsFromFiles);
    },
    [appendAssetsAndClips]
  );

  const removeAsset = useCallback((assetId: string) => {
    setAssets((prev) => prev.filter((a) => a.id !== assetId));
  }, []);

  const addAssetToTimeline = useCallback(
    (asset: MediaAsset) => {
      const clip = assetToClip(asset);
      commit((p) => ({ ...p, clips: [...p.clips, clip] }));
      setSelectedClipId(clip.id);
    },
    [commit]
  );

  const insertAssetAt = useCallback(
    (asset: MediaAsset, index: number) => {
      const clip = assetToClip(asset);
      commit((p) => {
        const clamped = Math.max(0, Math.min(p.clips.length, index));
        const next = [...p.clips];
        next.splice(clamped, 0, clip);
        return { ...p, clips: next };
      });
      setSelectedClipId(clip.id);
      setGlobalNotice(`วาง "${asset.name}" ลงบนไทม์ไลน์แล้ว`);
    },
    [commit]
  );

  const updateClip = useCallback(
    (id: string, patch: Partial<TimelineClip>) => {
      commit(
        (p) => ({
          ...p,
          clips: p.clips.map((c) => {
            if (c.id !== id) return c;
            const merged = { ...c, ...patch };
            if (merged.kind === 'image') {
              merged.trimStartSec = 0;
              merged.speed = 1;
              merged.durationSec = Math.max(
                0.3,
                Math.min(30, Number((merged.durationSec || 1).toFixed(2)))
              );
            } else {
              const maxStart = Math.max(0, merged.sourceDurationSec - 0.3);
              merged.trimStartSec = Math.max(
                0,
                Math.min(maxStart, Number((merged.trimStartSec || 0).toFixed(2)))
              );
              const maxDur = Math.max(0.3, merged.sourceDurationSec - merged.trimStartSec);
              merged.durationSec = Math.max(
                0.3,
                Math.min(maxDur, Number((merged.durationSec || 1).toFixed(2)))
              );
              const spd = Number(merged.speed ?? 1);
              merged.speed = Math.max(
                0.25,
                Math.min(4.0, Number.isFinite(spd) && spd > 0 ? Math.round(spd * 100) / 100 : 1)
              );
              const vol = Number(merged.volume ?? 1);
              merged.volume = Math.max(
                0,
                Math.min(2.0, Number.isFinite(vol) ? Math.round(vol * 100) / 100 : 1)
              );
            }
            if (typeof merged.transitionDurationSec === 'number') {
              merged.transitionDurationSec = Math.max(
                0.15,
                Math.min(2.5, Number(merged.transitionDurationSec.toFixed(2)))
              );
            }
            return merged;
          }),
        }),
        { mergeKey: `clip-edit-${id}` }
      );
    },
    [commit]
  );

  const moveClip = useCallback(
    (id: string, dir: 'up' | 'down') => {
      commit((p) => {
        const idx = p.clips.findIndex((c) => c.id === id);
        if (idx === -1) return p;
        const target = dir === 'up' ? idx - 1 : idx + 1;
        if (target < 0 || target >= p.clips.length) return p;
        return { ...p, clips: reorderArrayItem(p.clips, idx, target) };
      });
    },
    [commit]
  );

  const reorderClip = useCallback(
    (fromIndex: number, toIndex: number) => {
      commit((p) => ({
        ...p,
        clips: reorderArrayItem(p.clips, fromIndex, toIndex),
      }));
    },
    [commit]
  );

  const splitClipAtTime = useCallback(
    (timeSec?: number): boolean => {
      const computed = computeTimelineSegments(
        present.clips,
        present.transition,
        present.transitionDurationSec,
        present.globalSpeed
      );
      const timing = computeBookendTiming(computed.totalDurationSec, present.intro, present.outro);
      const targetClipSec =
        typeof timeSec === 'number' ? timeSec : toClipTimeHelper(playheadSec, timing);
      const result = splitClipsAtPlayhead(
        present.clips,
        targetClipSec,
        present.transition,
        present.transitionDurationSec,
        present.globalSpeed,
        () => makeId('clip')
      );
      if (!result) {
        setGlobalNotice('เลื่อนเส้น Playhead ให้อยู่กลางคลิปก่อนกดตัดแบ่ง (✂)');
        return false;
      }
      commit((p) => ({ ...p, clips: result.clips }));
      setSelectedClipId(result.rightClipId);
      setGlobalNotice(
        `ตัดแบ่ง "${result.splitClipName}" ที่ ${toGlobalTimeHelper(targetClipSec, timing).toFixed(1)}s แล้ว (เลือกท่อนที่ไม่ต้องการแล้วกดลบได้เลย)`
      );
      return true;
    },
    [
      commit,
      playheadSec,
      present.clips,
      present.globalSpeed,
      present.intro,
      present.outro,
      present.transition,
      present.transitionDurationSec,
    ]
  );

  const duplicateClip = useCallback(
    (id: string) => {
      commit((p) => {
        const idx = p.clips.findIndex((c) => c.id === id);
        if (idx === -1) return p;
        const copy: TimelineClip = { ...p.clips[idx], id: makeId('clip') };
        const next = [...p.clips];
        next.splice(idx + 1, 0, copy);
        return { ...p, clips: next };
      });
    },
    [commit]
  );

  const removeClip = useCallback(
    (id: string) => {
      commit((p) => ({
        ...p,
        clips: p.clips.filter((c) => c.id !== id),
      }));
      setSelectedClipId((curr) => (curr === id ? null : curr));
    },
    [commit]
  );

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (isEditableTextFocus(e.target)) return;

      if ((e.ctrlKey || e.metaKey) && !e.altKey) {
        const key = e.key.toLowerCase();
        if (key === 'z' && !e.shiftKey) {
          if (history.past.length > 0) {
            e.preventDefault();
            undo();
          }
        } else if ((key === 'z' && e.shiftKey) || (key === 'y' && !e.shiftKey)) {
          if (history.future.length > 0) {
            e.preventDefault();
            redo();
          }
        } else if (key === 'b' && !e.shiftKey) {
          if (present.clips.length > 0) {
            e.preventDefault();
            setIsPlaying(false);
            splitClipAtTime();
          }
        }
        return;
      }

      if (!e.ctrlKey && !e.metaKey && !e.altKey) {
        const key = e.key.toLowerCase();
        if (e.code === 'Space') {
          if (present.clips.length > 0 && !(e.target instanceof HTMLButtonElement)) {
            e.preventDefault();
            setIsPlaying((prev) => !prev);
          }
        } else if (e.key === 'ArrowLeft') {
          if (present.clips.length > 0) {
            e.preventDefault();
            setIsPlaying(false);
            setPlayheadSec((prev) => Math.max(0, Number((prev - 0.5).toFixed(2))));
          }
        } else if (e.key === 'ArrowRight') {
          if (present.clips.length > 0) {
            e.preventDefault();
            setIsPlaying(false);
            setPlayheadSec((prev) => Number((prev + 0.5).toFixed(2)));
          }
        } else if (key === 's' && !(e.target instanceof HTMLButtonElement)) {
          if (present.clips.length > 0) {
            e.preventDefault();
            setIsPlaying(false);
            splitClipAtTime();
          }
        } else if (e.key === 'Delete' && selectedClipId && !(e.target instanceof HTMLButtonElement)) {
          e.preventDefault();
          removeClip(selectedClipId);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    history.past.length,
    history.future.length,
    present.clips.length,
    selectedClipId,
    undo,
    redo,
    splitClipAtTime,
    removeClip,
  ]);

  const applyAiPlan = useCallback(
    (plan: AiEditPlan) => {
      commit((p) => {
        let nextClips = p.clips;
        if (plan.clipPlan.length > 0) {
          const rebuilt: TimelineClip[] = [];
          for (const rec of plan.clipPlan) {
            if (!rec.keep) continue;
            const source = p.clips[rec.clipIndex - 1];
            if (!source) continue;
            rebuilt.push({
              ...source,
              id: makeId('clip'),
              trimStartSec: rec.trimStartSec,
              durationSec: rec.durationSec,
              captionNote: rec.reason,
            });
          }
          if (rebuilt.length > 0) nextClips = rebuilt;
        }

        const nextSubtitles =
          plan.subtitles.length > 0
            ? plan.subtitles.map((s, idx) => ({
                id: `ai-sub-${Date.now()}-${idx}`,
                startSec: s.startSec,
                endSec: s.endSec,
                text: s.text,
              }))
            : p.subtitles;

        return {
          ...p,
          aspect: plan.recommendedAspect,
          fitMode: plan.recommendedFitMode,
          transition: plan.recommendedTransition,
          clips: nextClips,
          subtitles: nextSubtitles,
          burnSubtitles: plan.subtitles.length > 0 ? true : p.burnSubtitles,
        };
      });

      setGlobalNotice('นำแผนการตัดต่อและซับไตเติลจาก Google AI ไปใช้กับไทม์ไลน์แล้ว (กด Ctrl+Z หรือ ย้อนกลับ เพื่อยกเลิกได้)');
    },
    [commit]
  );

  const addSubtitleCue = useCallback(
    (startAtSec?: number) => {
      commit((p) => {
        const lastEnd = p.subtitles.length > 0 ? p.subtitles[p.subtitles.length - 1].endSec : 0;
        const start = typeof startAtSec === 'number' ? Math.max(0, startAtSec) : lastEnd;
        return {
          ...p,
          subtitles: [
            ...p.subtitles,
            {
              id: makeId('sub'),
              startSec: Number(start.toFixed(1)),
              endSec: Number((start + 3).toFixed(1)),
              text: 'ข้อความซับไตเติลใหม่',
            },
          ],
        };
      });
    },
    [commit]
  );

  const updateSubtitleCue = useCallback(
    (id: string, patch: Partial<SubtitleCue>) => {
      commit(
        (p) => ({
          ...p,
          subtitles: p.subtitles.map((s) => (s.id === id ? { ...s, ...patch } : s)),
        }),
        { mergeKey: `sub-edit-${id}` }
      );
    },
    [commit]
  );

  const removeSubtitleCue = useCallback(
    (id: string) => {
      commit((p) => ({
        ...p,
        subtitles: p.subtitles.filter((s) => s.id !== id),
      }));
    },
    [commit]
  );

  const createDefaultOverlay = useCallback(
    (input: { path: string; name: string; mediaUrl: string }): ImageOverlay => ({
      id: makeId('ov'),
      path: input.path,
      name: input.name,
      mediaUrl: input.mediaUrl,
      position: 'top-right',
      scale: 0.22,
      opacity: 0.92,
      marginPct: 4,
      customX: 85,
      customY: 10,
      startSec: null,
      endSec: null,
      enabled: true,
    }),
    []
  );

  const pickOverlayImage = useCallback(async () => {
    if (!window.ttmApi) return;
    const picked = await window.ttmApi.pickOverlayImage();
    if (!picked) return;
    const overlay = createDefaultOverlay(picked);
    commit((p) => ({ ...p, overlays: [...p.overlays, overlay] }));
    setActiveInspectorTab('overlays');
    setGlobalNotice(`เพิ่มภาพซ้อน / โลโก้ "${picked.name}" แล้ว`);
  }, [commit, createDefaultOverlay]);

  const addOverlayFromBrowserFile = useCallback(
    async (file: File) => {
      const uploaded = await backend.uploadBrowserOverlayImage(file);
      const overlay = createDefaultOverlay(uploaded);
      commit((p) => ({ ...p, overlays: [...p.overlays, overlay] }));
      setActiveInspectorTab('overlays');
      setGlobalNotice(`เพิ่มภาพซ้อน / โลโก้ "${uploaded.name}" แล้ว`);
    },
    [commit, createDefaultOverlay]
  );

  const addOverlayFromAsset = useCallback(
    (asset: MediaAsset) => {
      const overlay = createDefaultOverlay({
        path: asset.path,
        name: asset.name,
        mediaUrl: asset.mediaUrl,
      });
      commit((p) => ({ ...p, overlays: [...p.overlays, overlay] }));
      setActiveInspectorTab('overlays');
      setGlobalNotice(`เพิ่ม "${asset.name}" เป็นภาพซ้อนบนวิดีโอแล้ว`);
    },
    [commit, createDefaultOverlay]
  );

  const updateOverlay = useCallback(
    (id: string, patch: Partial<ImageOverlay>) => {
      commit(
        (p) => ({
          ...p,
          overlays: p.overlays.map((ov) => {
            if (ov.id !== id) return ov;
            const merged: ImageOverlay = { ...ov, ...patch };
            merged.scale = Math.max(0.05, Math.min(0.85, Number(merged.scale) || 0.2));
            merged.opacity = Math.max(0.1, Math.min(1, Number(merged.opacity) || 1));
            merged.marginPct = Math.max(0, Math.min(25, Number(merged.marginPct) || 0));
            merged.customX = Math.max(0, Math.min(100, Number(merged.customX) || 0));
            merged.customY = Math.max(0, Math.min(100, Number(merged.customY) || 0));
            if (merged.startSec !== null) {
              merged.startSec = Math.max(0, Number(merged.startSec));
            }
            if (merged.endSec !== null) {
              merged.endSec = Math.max(0, Number(merged.endSec));
            }
            return merged;
          }),
        }),
        { mergeKey: `ov-edit-${id}` }
      );
    },
    [commit]
  );

  const removeOverlay = useCallback(
    (id: string) => {
      commit((p) => ({
        ...p,
        overlays: p.overlays.filter((ov) => ov.id !== id),
      }));
    },
    [commit]
  );

  const addVoiceoverClip = useCallback(
    (clip: Omit<VoiceoverClip, 'id'> & { id?: string }) => {
      const sourceDur = Math.max(0.2, Number(clip.sourceDurationSec ?? clip.durationSec) || 0.2);
      const trimStart = Math.max(0, Math.min(sourceDur - 0.2, Number(clip.trimStartSec) || 0));
      const dur = Math.max(0.2, Math.min(sourceDur - trimStart, Number(clip.durationSec) || sourceDur));
      const nextClip: VoiceoverClip = {
        ...clip,
        id: clip.id || makeId('vo'),
        sourceDurationSec: Number(sourceDur.toFixed(2)),
        trimStartSec: Number(trimStart.toFixed(2)),
        durationSec: Number(dur.toFixed(2)),
        clipStartSec: Math.max(0, Number((clip.clipStartSec || 0).toFixed(2))),
        volume: Math.max(0, Math.min(2, Number.isFinite(clip.volume) ? clip.volume : 1)),
        speed: Math.max(0.5, Math.min(2, Number.isFinite(clip.speed) ? (clip.speed as number) : 1)),
        fadeInSec: clip.fadeInSec ?? 0.05,
        fadeOutSec: clip.fadeOutSec ?? 0.1,
        enabled: clip.enabled ?? true,
      };
      commit((p) => ({
        ...p,
        voiceovers: [...p.voiceovers, nextClip].sort((a, b) => a.clipStartSec - b.clipStartSec),
      }));
      setGlobalNotice(`เพิ่มเสียงพากย์ "${nextClip.name}" ที่ ${nextClip.clipStartSec.toFixed(1)}s แล้ว`);
    },
    [commit]
  );

  const updateVoiceoverClip = useCallback(
    (id: string, patch: Partial<VoiceoverClip>) => {
      commit(
        (p) => ({
          ...p,
          voiceovers: p.voiceovers.map((vo) => {
            if (vo.id !== id) return vo;
            const merged = { ...vo, ...patch };
            const sourceDur = Math.max(
              0.2,
              Number(merged.sourceDurationSec ?? vo.sourceDurationSec ?? vo.durationSec) || 0.2
            );
            const trimStart = Math.max(
              0,
              Math.min(sourceDur - 0.2, Number(merged.trimStartSec ?? 0) || 0)
            );
            const dur = Math.max(
              0.2,
              Math.min(sourceDur - trimStart, Number(merged.durationSec) || 0.2)
            );
            merged.sourceDurationSec = Number(sourceDur.toFixed(2));
            merged.trimStartSec = Number(trimStart.toFixed(2));
            merged.durationSec = Number(dur.toFixed(2));
            merged.clipStartSec = Math.max(0, Number((merged.clipStartSec || 0).toFixed(2)));
            merged.volume = Math.max(
              0,
              Math.min(2, Number.isFinite(merged.volume) ? Number(merged.volume.toFixed(2)) : 1)
            );
            merged.speed = Math.max(
              0.5,
              Math.min(2, Number.isFinite(merged.speed) ? Number((merged.speed as number).toFixed(2)) : 1)
            );
            return merged;
          }),
        }),
        { mergeKey: `vo-edit-${id}` }
      );
    },
    [commit]
  );

  const splitVoiceoverClip = useCallback(
    (id: string, splitAtClipSec?: number): boolean => {
      const target = present.voiceovers.find((v) => v.id === id);
      if (!target) return false;
      const voSpeed = Math.max(0.5, Math.min(2, target.speed ?? 1));
      const effectiveDur = target.durationSec / voSpeed;
      if (effectiveDur < 0.6) {
        setGlobalNotice('ช่วงเสียงพากย์นี้สั้นเกินไปสำหรับการแบ่ง (ต้องยาวอย่างน้อย 0.6 วิ)');
        return false;
      }

      let offsetTimelineSec = effectiveDur / 2;
      if (typeof splitAtClipSec === 'number' && Number.isFinite(splitAtClipSec)) {
        const candidate = splitAtClipSec - target.clipStartSec;
        if (candidate >= 0.25 && candidate <= effectiveDur - 0.25) {
          offsetTimelineSec = candidate;
        }
      }

      const offsetSourceSec = Number((offsetTimelineSec * voSpeed).toFixed(2));
      const baseTrim = Math.max(0, Number(target.trimStartSec) || 0);
      const sourceDur = Math.max(
        baseTrim + target.durationSec,
        Number(target.sourceDurationSec ?? target.durationSec) || target.durationSec
      );
      const firstDur = Math.max(0.2, offsetSourceSec);
      const secondDur = Math.max(0.2, Number((target.durationSec - firstDur).toFixed(2)));
      const cleanName = target.name.replace(/\s*\(\d+\)$/, '');

      const part1: VoiceoverClip = {
        ...target,
        name: `${cleanName} (1)`,
        sourceDurationSec: Number(sourceDur.toFixed(2)),
        trimStartSec: Number(baseTrim.toFixed(2)),
        durationSec: Number(firstDur.toFixed(2)),
      };
      const part2: VoiceoverClip = {
        ...target,
        id: makeId('vo'),
        name: `${cleanName} (2)`,
        sourceDurationSec: Number(sourceDur.toFixed(2)),
        trimStartSec: Number((baseTrim + firstDur).toFixed(2)),
        durationSec: secondDur,
        clipStartSec: Number((target.clipStartSec + offsetTimelineSec).toFixed(2)),
      };

      commit((p) => ({
        ...p,
        voiceovers: p.voiceovers
          .flatMap((v) => (v.id === id ? [part1, part2] : [v]))
          .sort((a, b) => a.clipStartSec - b.clipStartSec),
      }));
      setGlobalNotice(
        `แบ่งเสียงพากย์เป็น 2 ช่วงแล้ว — ลากแท่งบนไทม์ไลน์ VO หรือเลื่อนจุดเริ่มเพื่อจัดให้ตรงแต่ละฉากได้เลย`
      );
      return true;
    },
    [commit, present.voiceovers]
  );

  const replaceVoiceoverWithSegments = useCallback(
    (
      id: string,
      segments: Array<{ trimStartSec: number; durationSec: number; clipStartSec: number }>
    ) => {
      const target = present.voiceovers.find((v) => v.id === id);
      if (!target || segments.length === 0) return;
      const sourceDur = Math.max(
        (target.trimStartSec ?? 0) + target.durationSec,
        Number(target.sourceDurationSec ?? target.durationSec) || target.durationSec
      );
      const cleanName = target.name.replace(/\s*\(\d+\)$/, '');
      const created: VoiceoverClip[] = segments.map((seg, idx) => ({
        ...target,
        id: idx === 0 ? target.id : makeId('vo'),
        name: `${cleanName} (${idx + 1})`,
        sourceDurationSec: Number(sourceDur.toFixed(2)),
        trimStartSec: Number(Math.max(0, seg.trimStartSec).toFixed(2)),
        durationSec: Number(Math.max(0.2, seg.durationSec).toFixed(2)),
        clipStartSec: Number(Math.max(0, seg.clipStartSec).toFixed(2)),
      }));
      commit((p) => ({
        ...p,
        voiceovers: p.voiceovers
          .flatMap((v) => (v.id === id ? created : [v]))
          .sort((a, b) => a.clipStartSec - b.clipStartSec),
      }));
      setGlobalNotice(
        `แบ่งเสียงพากย์อัตโนมัติเป็น ${created.length} ท่อนตามจังหวะหยุดพูดแล้ว — ลากแต่ละท่อนให้ตรงฉากได้เลย`
      );
    },
    [commit, present.voiceovers]
  );

  const alignVoiceoversToClips = useCallback(() => {
    if (present.voiceovers.length === 0 || present.clips.length === 0) return;
    const { segments } = computeTimelineSegments(
      present.clips,
      present.transition,
      present.transitionDurationSec,
      present.globalSpeed
    );
    if (segments.length === 0) return;
    const sortedVos = [...present.voiceovers].sort((a, b) => a.clipStartSec - b.clipStartSec);
    const aligned = sortedVos.map((vo, idx) => {
      const targetSeg = segments[Math.min(idx, segments.length - 1)];
      return {
        ...vo,
        clipStartSec: Number(Math.max(0, targetSeg.timelineStartSec).toFixed(2)),
      };
    });
    commit((p) => ({
      ...p,
      voiceovers: aligned,
    }));
    setGlobalNotice(`จัดตำแหน่งเสียงพากย์ ${aligned.length} ท่อนให้ตรงกับจุดเริ่มแต่ละคลิปบนไทม์ไลน์แล้ว`);
  }, [
    commit,
    present.clips,
    present.globalSpeed,
    present.transition,
    present.transitionDurationSec,
    present.voiceovers,
  ]);

  const removeVoiceoverClip = useCallback(
    (id: string) => {
      commit((p) => ({
        ...p,
        voiceovers: p.voiceovers.filter((vo) => vo.id !== id),
      }));
    },
    [commit]
  );

  const muteAllClips = useCallback(
    (muted: boolean) => {
      commit((p) => ({
        ...p,
        clips: p.clips.map((c) => (c.kind === 'video' ? { ...c, muted } : c)),
      }));
      setGlobalNotice(muted ? 'ปิดเสียงคลิปวิดีโอต้นฉบับทั้งหมด (V1) แล้ว' : 'เปิดเสียงคลิปวิดีโอต้นฉบับทั้งหมด (V1) แล้ว');
    },
    [commit]
  );

  const pickBgmFile = useCallback(async () => {
    if (!window.ttmApi) return;
    const picked = await window.ttmApi.pickAudioFile();
    if (!picked) return;
    setMusicAnalysis(null);
    commit((p) => ({
      ...p,
      bgm: {
        path: picked.path,
        name: picked.name,
        mediaUrl: picked.mediaUrl,
        durationSec: picked.durationSec,
        startSec: 0,
        volume: 0.35,
        duckSpeech: true,
        loop: true,
        fadeInSec: 1.0,
        fadeOutSec: 2.0,
      },
    }));
    setGlobalNotice(`เพิ่มเพลงประกอบ "${picked.name}" แล้ว (เปิด Fade-in 1s / Fade-out 2s อัตโนมัติ)`);
  }, [commit]);

  const setBgmFromBrowserFile = useCallback(
    async (file: File) => {
      if (!isSupportedAudioFile(file)) {
        throw new Error(UNSUPPORTED_AUDIO_FILE_MESSAGE);
      }
      const uploaded = await backend.uploadBrowserAudioFile(file);
      setMusicAnalysis(null);
      commit((p) => ({
        ...p,
        bgm: {
          path: uploaded.path,
          name: uploaded.name,
          mediaUrl: uploaded.mediaUrl,
          durationSec: uploaded.durationSec,
          startSec: 0,
          volume: 0.35,
          duckSpeech: true,
          loop: true,
          fadeInSec: 1.0,
          fadeOutSec: 2.0,
        },
      }));
      setGlobalNotice(`เพิ่มเพลงประกอบ "${uploaded.name}" แล้ว (เปิด Fade-in 1s / Fade-out 2s อัตโนมัติ)`);
    },
    [commit]
  );

  const setBgmFromGeneratedAudio = useCallback(
    (result: GeneratedAudioResult) => {
      setMusicAnalysis(null);
      commit((p) => ({
        ...p,
        bgm: {
          path: result.path,
          name: result.name,
          mediaUrl: result.mediaUrl,
          durationSec: result.durationSec,
          startSec: 0,
          volume: 0.35,
          duckSpeech: true,
          loop: true,
          fadeInSec: 1.0,
          fadeOutSec: 2.0,
        },
      }));
      setGlobalNotice(`ตั้งเพลง AI "${result.name}" เป็นเพลงประกอบ (BGM) แล้ว`);
    },
    [commit]
  );

  const updateFades = useCallback(
    (patch: Partial<ProjectFadeOptions>) => {
      commit(
        (p) => {
          const next = { ...p.fades, ...patch };
          return {
            ...p,
            fades: {
              videoFadeInSec: Math.max(0, Math.min(3, Number(next.videoFadeInSec) || 0)),
              videoFadeOutSec: Math.max(0, Math.min(4, Number(next.videoFadeOutSec) || 0)),
              clipAudioFadeInSec: Math.max(0, Math.min(3, Number(next.clipAudioFadeInSec) || 0)),
              clipAudioFadeOutSec: Math.max(0, Math.min(5, Number(next.clipAudioFadeOutSec) || 0)),
            },
          };
        },
        { mergeKey: 'project-fades' }
      );
    },
    [commit]
  );

  const updateIntro = useCallback(
    (patch: Partial<IntroOptions>) => {
      commit(
        (p) => {
          const next = { ...p.intro, ...patch };
          next.durationSec = Math.max(1.5, Math.min(8, Number(next.durationSec) || 2.5));
          next.transitionDurationSec = Math.max(
            0,
            Math.min(1.5, Number(next.transitionDurationSec) || 0)
          );
          if (typeof next.logoScale === 'number') {
            next.logoScale = Math.max(0.12, Math.min(0.4, next.logoScale));
          }
          return { ...p, intro: next };
        },
        { mergeKey: 'project-intro' }
      );
    },
    [commit]
  );

  const applyIntroTemplate = useCallback(
    (template: IntroTemplateId) => {
      const preset = INTRO_PRESETS[template];
      if (!preset) return;
      commit((p) => ({
        ...p,
        intro: {
          ...p.intro,
          ...preset.defaults,
          enabled: true,
        },
      }));
      setGlobalNotice(`เลือกเทมเพลตเปิดคลิป "${preset.label}" แล้ว`);
    },
    [commit]
  );

  const pickIntroLogo = useCallback(async () => {
    if (!window.ttmApi) return;
    const picked = await window.ttmApi.pickOverlayImage();
    if (!picked) return;
    commit((p) => ({
      ...p,
      intro: {
        ...p.intro,
        enabled: true,
        logoPath: picked.path,
        logoName: picked.name,
        logoMediaUrl: picked.mediaUrl,
        logoScale: p.intro.logoScale ?? 0.2,
      },
    }));
    setGlobalNotice(`ตั้งโลโก้เปิดคลิป "${picked.name}" แล้ว`);
  }, [commit]);

  const setIntroLogoFromBrowserFile = useCallback(
    async (file: File) => {
      const uploaded = await backend.uploadBrowserOverlayImage(file);
      commit((p) => ({
        ...p,
        intro: {
          ...p.intro,
          enabled: true,
          logoPath: uploaded.path,
          logoName: uploaded.name,
          logoMediaUrl: uploaded.mediaUrl,
          logoScale: p.intro.logoScale ?? 0.2,
        },
      }));
      setGlobalNotice(`ตั้งโลโก้เปิดคลิป "${uploaded.name}" แล้ว`);
    },
    [commit]
  );

  const setIntroLogoFromAsset = useCallback(
    (asset: MediaAsset) => {
      commit((p) => ({
        ...p,
        intro: {
          ...p.intro,
          enabled: true,
          logoPath: asset.path,
          logoName: asset.name,
          logoMediaUrl: asset.mediaUrl,
          logoScale: p.intro.logoScale ?? 0.2,
        },
      }));
      setGlobalNotice(`ตั้งโลโก้เปิดคลิปจาก "${asset.name}" แล้ว`);
    },
    [commit]
  );

  const clearIntroLogo = useCallback(() => {
    commit((p) => ({
      ...p,
      intro: {
        ...p.intro,
        logoPath: undefined,
        logoName: undefined,
        logoMediaUrl: undefined,
      },
    }));
  }, [commit]);

  const updateOutro = useCallback(
    (patch: Partial<OutroOptions>) => {
      commit(
        (p) => {
          const next = { ...p.outro, ...patch };
          next.durationSec = Math.max(1.5, Math.min(12, Number(next.durationSec) || 3.5));
          next.transitionDurationSec = Math.max(
            0,
            Math.min(1.5, Number(next.transitionDurationSec) || 0)
          );
          if (typeof next.logoScale === 'number') {
            next.logoScale = Math.max(0.12, Math.min(0.45, next.logoScale));
          }
          return { ...p, outro: next };
        },
        { mergeKey: 'project-outro' }
      );
    },
    [commit]
  );

  const applyOutroTemplate = useCallback(
    (template: OutroTemplateId) => {
      const preset = OUTRO_PRESETS[template];
      if (!preset) return;
      commit((p) => ({
        ...p,
        outro: {
          ...p.outro,
          ...preset.defaults,
          enabled: true,
        },
      }));
      setGlobalNotice(`เลือกเทมเพลตปิดท้าย "${preset.label}" แล้ว`);
    },
    [commit]
  );

  const pickOutroLogo = useCallback(async () => {
    if (!window.ttmApi) return;
    const picked = await window.ttmApi.pickOverlayImage();
    if (!picked) return;
    commit((p) => ({
      ...p,
      outro: {
        ...p.outro,
        enabled: true,
        logoPath: picked.path,
        logoName: picked.name,
        logoMediaUrl: picked.mediaUrl,
        logoScale: p.outro.logoScale ?? 0.24,
      },
    }));
    setGlobalNotice(`ตั้งโลโก้ปิดท้าย "${picked.name}" แล้ว`);
  }, [commit]);

  const setOutroLogoFromBrowserFile = useCallback(
    async (file: File) => {
      const uploaded = await backend.uploadBrowserOverlayImage(file);
      commit((p) => ({
        ...p,
        outro: {
          ...p.outro,
          enabled: true,
          logoPath: uploaded.path,
          logoName: uploaded.name,
          logoMediaUrl: uploaded.mediaUrl,
          logoScale: p.outro.logoScale ?? 0.24,
        },
      }));
      setGlobalNotice(`ตั้งโลโก้ปิดท้าย "${uploaded.name}" แล้ว`);
    },
    [commit]
  );

  const setOutroLogoFromAsset = useCallback(
    (asset: MediaAsset) => {
      commit((p) => ({
        ...p,
        outro: {
          ...p.outro,
          enabled: true,
          logoPath: asset.path,
          logoName: asset.name,
          logoMediaUrl: asset.mediaUrl,
          logoScale: p.outro.logoScale ?? 0.24,
        },
      }));
      setGlobalNotice(`ตั้งโลโก้ปิดท้ายจาก "${asset.name}" แล้ว`);
    },
    [commit]
  );

  const clearOutroLogo = useCallback(() => {
    commit((p) => ({
      ...p,
      outro: {
        ...p.outro,
        logoPath: undefined,
        logoName: undefined,
        logoMediaUrl: undefined,
      },
    }));
  }, [commit]);

  const saveAiSettings = useCallback(
    async (input: { apiKey?: string; defaultModel?: GeminiModelId }) => {
      const updated = await backend.saveAiSettings(input);
      setAiSettings(updated);
      return updated;
    },
    []
  );

  const saveProject = useCallback(async () => {
    const data: SavedProjectData = {
      version: 1,
      name: present.projectName,
      aspect: present.aspect,
      resolution: present.resolution,
      fitMode: present.fitMode,
      fps: present.fps,
      globalSpeed: present.globalSpeed,
      transition: present.transition,
      transitionDurationSec: present.transitionDurationSec,
      clips: present.clips,
      subtitles: present.subtitles,
      subtitleStyle: present.subtitleStyle,
      subtitlePosition: present.subtitlePosition,
      subtitleKaraoke: present.subtitleKaraoke,
      overlays: present.overlays,
      textOverlays: present.textOverlays,
      voiceovers: present.voiceovers,
      bgm: present.bgm,
      fades: present.fades,
      intro: present.intro,
      outro: present.outro,
    };
    const savedPath = await backend.saveProjectCompat(data);
    if (savedPath) {
      setGlobalNotice(`บันทึกโปรเจกต์ที่ ${savedPath}`);
    }
  }, [present]);

  const applyLoadedProject = useCallback(
    (data: SavedProjectData, loadedAssets: MediaAsset[], missingFiles: string[] = []) => {
      setMusicAnalysis(null);
      dispatch({
        type: 'RESET',
        snapshot: {
          ...INITIAL_SNAPSHOT,
          projectName: data.name || 'FORM_Video',
          aspect: data.aspect || '9:16',
          resolution: data.resolution || '1080p',
          fitMode: data.fitMode || 'pad-blur',
          fps: data.fps || 30,
          globalSpeed: data.globalSpeed ?? 1,
          transition: data.transition || 'fade',
          transitionDurationSec: data.transitionDurationSec ?? 0.5,
          clips: data.clips || [],
          subtitles: data.subtitles || [],
          subtitleStyle: data.subtitleStyle || 'classic',
          subtitlePosition: data.subtitlePosition || 'bottom',
          subtitleKaraoke: Boolean(data.subtitleKaraoke),
          overlays: data.overlays || [],
          textOverlays: data.textOverlays || [],
          voiceovers: data.voiceovers || [],
          bgm: data.bgm || null,
          fades: data.fades ? { ...DEFAULT_FADE_OPTIONS, ...data.fades } : { ...DEFAULT_FADE_OPTIONS },
          intro: data.intro
            ? { ...createDefaultIntro(data.intro.template || 'clinic-opening'), ...data.intro }
            : createDefaultIntro('clinic-opening'),
          outro: data.outro
            ? { ...createDefaultOutro(data.outro.template || 'brand-clinic'), ...data.outro }
            : createDefaultOutro('brand-clinic'),
        },
      });
      setAssets(loadedAssets);
      setSelectedClipId(data.clips?.[0]?.id ?? null);
      setPlayheadSec(0);
      if (missingFiles.length > 0) {
        setGlobalNotice(
          `เปิดโปรเจกต์ ${data.name} แล้ว (ไม่พบไฟล์ต้นฉบับ ${missingFiles.length} รายการ: ${missingFiles.join(', ')})`
        );
      } else {
        setGlobalNotice(`เปิดโปรเจกต์ ${data.name} เรียบร้อยแล้ว`);
      }
    },
    []
  );

  const loadProject = useCallback(async () => {
    if (!window.ttmApi) return;
    const loaded = await window.ttmApi.loadProjectFile();
    if (!loaded) return;
    setRecoveryDraft(null);
    applyLoadedProject(loaded.data, loaded.assets, loaded.missingFiles ?? []);
  }, [applyLoadedProject]);

  const loadProjectFromFile = useCallback(
    async (file: File) => {
      const loaded = await backend.loadProjectFromFile(file);
      setRecoveryDraft(null);
      applyLoadedProject(loaded.data, loaded.assets, loaded.missingFiles);
    },
    [applyLoadedProject]
  );

  const restoreDraft = useCallback(async () => {
    if (!recoveryDraft) return;
    try {
      const loaded = await backend.resolveProjectData(recoveryDraft);
      setRecoveryDraft(null);
      applyLoadedProject(loaded.data, loaded.assets, loaded.missingFiles);
      setGlobalNotice(`กู้คืนงานล่าสุด "${loaded.data.name}" เรียบร้อยแล้ว`);
    } catch (err) {
      setGlobalNotice(`ไม่สามารถกู้คืนงานล่าสุดได้: ${(err as Error).message}`);
    }
  }, [recoveryDraft, applyLoadedProject]);

  const dismissDraft = useCallback(() => {
    setRecoveryDraft(null);
    try {
      window.localStorage.removeItem(AUTOSAVE_KEY);
    } catch {
      // ignore
    }
  }, []);

  const newProject = useCallback(() => {
    setIsPlaying(false);
    setAssets([]);
    setSelectedClipId(null);
    setPlayheadSec(0);
    setLatestAiPlan(null);
    setMusicAnalysis(null);
    setRecoveryDraft(null);
    dispatch({ type: 'RESET', snapshot: INITIAL_SNAPSHOT });
    try {
      window.localStorage.removeItem(AUTOSAVE_KEY);
    } catch {
      // ignore
    }
    setGlobalNotice('สร้างโปรเจกต์ใหม่เรียบร้อยแล้ว');
  }, []);

  // Auto-save working draft to localStorage (debounced 800ms)
  useEffect(() => {
    const hasContent =
      present.clips.length > 0 ||
      present.subtitles.length > 0 ||
      present.overlays.length > 0 ||
      present.voiceovers.length > 0 ||
      present.bgm !== null;
    if (!hasContent) return;

    const timer = window.setTimeout(() => {
      const draft: SavedProjectData = {
        version: 1,
        name: present.projectName,
        aspect: present.aspect,
        resolution: present.resolution,
        fitMode: present.fitMode,
        fps: present.fps,
        globalSpeed: present.globalSpeed,
        transition: present.transition,
        transitionDurationSec: present.transitionDurationSec,
        clips: present.clips,
        subtitles: present.subtitles,
        overlays: present.overlays,
        voiceovers: present.voiceovers,
        bgm: present.bgm,
        fades: present.fades,
        intro: present.intro,
        outro: present.outro,
      };
      try {
        window.localStorage.setItem(AUTOSAVE_KEY, JSON.stringify(draft));
      } catch {
        // ignore quota errors
      }
    }, 800);
    return () => window.clearTimeout(timer);
  }, [present]);

  const selectedClip = useMemo(
    () => present.clips.find((c) => c.id === selectedClipId) ?? present.clips[0] ?? null,
    [present.clips, selectedClipId]
  );

  const { clipsDurationSec, totalDurationSec, totalOverlapSec, bookendTiming, outroTiming } = useMemo(() => {
    const computed = computeTimelineSegments(
      present.clips,
      present.transition,
      present.transitionDurationSec,
      present.globalSpeed
    );
    const bt = computeBookendTiming(computed.totalDurationSec, present.intro, present.outro);
    const outroT: OutroTiming = {
      enabled: bt.outroEnabled,
      clipsDurationSec: bt.clipsDurationSec,
      outroStartSec: bt.outroStartSec,
      outroEndSec: bt.outroEndSec,
      outroDurationSec: bt.outroDurationSec,
      transitionSec: bt.outroTransitionSec,
      finalTotalDurationSec: bt.finalTotalDurationSec,
    };
    return {
      clipsDurationSec: Number(computed.totalDurationSec.toFixed(2)),
      totalDurationSec: Number(bt.finalTotalDurationSec.toFixed(2)),
      totalOverlapSec: Number(computed.totalOverlapSec.toFixed(2)),
      bookendTiming: bt,
      outroTiming: outroT,
    };
  }, [
    present.clips,
    present.transition,
    present.transitionDurationSec,
    present.globalSpeed,
    present.intro,
    present.outro,
  ]);

  const toClipTime = useCallback(
    (globalSec: number) => toClipTimeHelper(globalSec, bookendTiming),
    [bookendTiming]
  );

  const toGlobalTime = useCallback(
    (clipSec: number) => toGlobalTimeHelper(clipSec, bookendTiming),
    [bookendTiming]
  );

  const addTextOverlay = useCallback(
    (overlay?: Partial<Omit<TextOverlay, 'id'>>) => {
      const clipTime = Math.max(0, Number(toClipTime(playheadSec).toFixed(1)));
      const maxDur = Math.max(4, clipsDurationSec || 10);
      const startSec = overlay?.startSec ?? Math.min(clipTime, Math.max(0, maxDur - 1.5));
      const endSec = overlay?.endSec ?? Math.min(maxDur, Number((startSec + 3.5).toFixed(1)));
      const created: TextOverlay = {
        id: makeId('textov'),
        title: overlay?.title ?? 'พท.ป. ชื่อผู้เชี่ยวชาญ / หัวข้อเด่น',
        subtitle: overlay?.subtitle ?? 'คลินิกการแพทย์แผนไทย FORM MASSAGE',
        style: overlay?.style ?? 'lower-third',
        position: overlay?.position ?? 'bottom-left',
        fontScale: overlay?.fontScale ?? 1.0,
        startSec: Math.max(0, Number(startSec.toFixed(2))),
        endSec: Math.max(Number((startSec + 0.5).toFixed(2)), Number(endSec.toFixed(2))),
        enabled: overlay?.enabled ?? true,
      };
      commit((p) => ({
        ...p,
        textOverlays: [...(p.textOverlays ?? []), created].sort((a, b) => a.startSec - b.startSec),
      }));
      setGlobalNotice('เพิ่มป้ายข้อความกลางคลิปแล้ว ปรับข้อความและช่วงเวลาได้เลย');
    },
    [clipsDurationSec, commit, playheadSec, toClipTime]
  );

  const updateTextOverlay = useCallback(
    (id: string, patch: Partial<TextOverlay>) => {
      commit(
        (p) => ({
          ...p,
          textOverlays: (p.textOverlays ?? []).map((t) => {
            if (t.id !== id) return t;
            const merged = { ...t, ...patch };
            merged.startSec = Math.max(0, Number((merged.startSec || 0).toFixed(2)));
            merged.endSec = Math.max(
              Number((merged.startSec + 0.3).toFixed(2)),
              Number((merged.endSec || merged.startSec + 1).toFixed(2))
            );
            merged.fontScale = Math.max(
              0.7,
              Math.min(1.8, Number.isFinite(merged.fontScale) ? Number(merged.fontScale.toFixed(2)) : 1)
            );
            return merged;
          }),
        }),
        { mergeKey: `textov-${id}` }
      );
    },
    [commit]
  );

  const removeTextOverlay = useCallback(
    (id: string) => {
      commit((p) => ({
        ...p,
        textOverlays: (p.textOverlays ?? []).filter((t) => t.id !== id),
      }));
    },
    [commit]
  );

  useEffect(() => {
    setPlayheadSec((prev) => {
      if (totalDurationSec <= 0) return 0;
      return Math.min(prev, totalDurationSec);
    });
  }, [totalDurationSec]);

  return (
    <ProjectContext.Provider
      value={{
        isElectron,
        hasBackend,
        authStatus,
        authLoading,
        authErrorMessage,
        loginWithTtmc,
        logout,
        activeInspectorTab,
        setActiveInspectorTab,
        isPlaying,
        setIsPlaying,
        projectName: present.projectName,
        setProjectName,
        assets,
        clips: present.clips,
        selectedClipId,
        setSelectedClipId,
        selectedClip,
        playheadSec,
        setPlayheadSec,
        clipsDurationSec,
        totalDurationSec,
        totalOverlapSec,
        bookendTiming,
        outroTiming,
        toClipTime,
        toGlobalTime,
        fades: present.fades,
        updateFades,
        intro: present.intro,
        updateIntro,
        applyIntroTemplate,
        pickIntroLogo,
        setIntroLogoFromBrowserFile,
        setIntroLogoFromAsset,
        clearIntroLogo,
        outro: present.outro,
        updateOutro,
        applyOutroTemplate,
        pickOutroLogo,
        setOutroLogoFromBrowserFile,
        setOutroLogoFromAsset,
        clearOutroLogo,
        aspect: present.aspect,
        setAspect,
        resolution: present.resolution,
        setResolution,
        fitMode: present.fitMode,
        setFitMode,
        fps: present.fps,
        setFps,
        globalSpeed: present.globalSpeed,
        setGlobalSpeed,
        applySpeedToAllClips,
        transition: present.transition,
        setTransition,
        transitionDurationSec: present.transitionDurationSec,
        setTransitionDurationSec,
        encodePreset: present.encodePreset,
        setEncodePreset,
        applyPlatformPreset,
        subtitles: present.subtitles,
        setSubtitles,
        burnSubtitles: present.burnSubtitles,
        setBurnSubtitles,
        subtitleFontSize: present.subtitleFontSize,
        setSubtitleFontSize,
        subtitleStyle: present.subtitleStyle,
        setSubtitleStyle,
        subtitlePosition: present.subtitlePosition,
        setSubtitlePosition,
        subtitleKaraoke: present.subtitleKaraoke,
        setSubtitleKaraoke,
        overlays: present.overlays,
        textOverlays: present.textOverlays,
        addTextOverlay,
        updateTextOverlay,
        removeTextOverlay,
        voiceovers: present.voiceovers,
        addVoiceoverClip,
        updateVoiceoverClip,
        splitVoiceoverClip,
        replaceVoiceoverWithSegments,
        alignVoiceoversToClips,
        removeVoiceoverClip,
        muteAllClips,
        bgm: present.bgm,
        setBgm,
        musicAnalysis,
        setMusicAnalysis,
        aiSettings,
        latestAiPlan,
        setLatestAiPlan,
        globalNotice,
        setGlobalNotice,
        canUndo,
        canRedo,
        undoCount: history.past.length,
        redoCount: history.future.length,
        undo,
        redo,
        importFromDialog,
        importFiles,
        removeAsset,
        addAssetToTimeline,
        insertAssetAt,
        updateClip,
        moveClip,
        reorderClip,
        splitClipAtTime,
        duplicateClip,
        removeClip,
        applyAiPlan,
        addSubtitleCue,
        updateSubtitleCue,
        removeSubtitleCue,
        pickOverlayImage,
        addOverlayFromBrowserFile,
        addOverlayFromAsset,
        updateOverlay,
        removeOverlay,
        pickBgmFile,
        setBgmFromBrowserFile,
        setBgmFromGeneratedAudio,
        refreshAiSettings,
        saveAiSettings,
        saveProject,
        loadProject,
        loadProjectFromFile,
        newProject,
        hasRecoveryDraft: Boolean(recoveryDraft) && present.clips.length === 0,
        recoveryDraftName: recoveryDraft?.name || 'งานล่าสุด',
        restoreDraft,
        dismissDraft,
      }}
    >
      {children}
    </ProjectContext.Provider>
  );
};

export function useProject(): ProjectContextValue {
  const ctx = React.useContext(ProjectContext);
  if (!ctx) throw new Error('useProject must be used inside ProjectProvider');
  return ctx;
}
