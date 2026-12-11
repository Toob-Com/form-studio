export type MediaKind = 'video' | 'image';

export type MediaOrientation = 'landscape' | 'portrait' | 'square';

export interface MediaAsset {
  id: string;
  path: string;
  name: string;
  kind: MediaKind;
  durationSec: number; // source video duration, or default duration (e.g. 4s) for images
  width: number;
  height: number;
  fps: number;
  hasAudio: boolean;
  rotation: number;
  sizeBytes: number;
  orientation: MediaOrientation;
  mediaUrl: string;
}

export interface TimelineClip {
  id: string;
  assetId: string;
  path: string;
  name: string;
  kind: MediaKind;
  sourceDurationSec: number;
  trimStartSec: number;
  durationSec: number;
  width: number;
  height: number;
  fps: number;
  hasAudio: boolean;
  muted?: boolean;
  volume?: number; // 0.0 - 2.0 (default 1.0)
  speed?: number; // 0.25 - 4.0 (default 1.0)
  transitionIn?: TransitionType; // optional per-clip override entering this clip
  transitionDurationSec?: number; // optional per-clip transition duration override
  imageMotion?: ImageMotionPreset; // Ken Burns zoom/pan motion for still images
  colorFilter?: ColorFilterPreset; // per-clip color grading preset
  voiceEnhance?: boolean; // 1-click FFmpeg speech denoise & clarity filter
  mediaUrl: string;
  captionNote?: string;
}

export type ImageMotionPreset = 'none' | 'zoom-in' | 'zoom-out' | 'pan-left' | 'pan-right';

export type ColorFilterPreset =
  | 'none'
  | 'clean-clinic'
  | 'warm-spa'
  | 'cinema'
  | 'vivid'
  | 'bw';

export type SubtitleStylePreset =
  | 'classic'
  | 'box-dark'
  | 'tiktok-yellow'
  | 'clinic-emerald'
  | 'minimal-shadow';

export type SubtitlePosition = 'bottom' | 'middle' | 'top';

export type TextOverlayStyle = 'lower-third' | 'promo-badge' | 'clinic-tag' | 'headline-center';

export type TextOverlayPosition =
  | 'top-left'
  | 'top-center'
  | 'top-right'
  | 'center'
  | 'bottom-left'
  | 'bottom-center'
  | 'bottom-right';

export interface TextOverlay {
  id: string;
  title: string;
  subtitle?: string;
  style: TextOverlayStyle;
  position: TextOverlayPosition;
  fontScale: number; // 0.7 - 1.8 (default 1.0)
  startSec: number;
  endSec: number;
  enabled: boolean;
}

export type AspectPreset = '9:16' | '16:9' | '1:1' | '4:5';
export type ResolutionTier = '720p' | '1080p' | '4k';
export type FitMode = 'pad-blur' | 'crop' | 'contain';
export type TransitionType =
  | 'cut'
  | 'fade'
  | 'fadeblack'
  | 'wipeleft'
  | 'smoothleft'
  | 'slideleft'
  | 'zoomin';
export type EncodePreset = 'fast' | 'balanced' | 'high';

export interface SubtitleCue {
  id: string;
  startSec: number;
  endSec: number;
  text: string;
}

export type TtsModelId = 'gemini-3.8-flash-tts' | 'gemini-3.8-flash-lite-tts';

export type TtsVoiceName =
  | 'Kore'
  | 'Aoede'
  | 'Zephyr'
  | 'Leda'
  | 'Achernar'
  | 'Charon'
  | 'Puck'
  | 'Orus'
  | 'Fenrir';

export type VoiceoverSpeakerMode = 'single' | 'dialogue';

export interface VoiceoverClip {
  id: string;
  path: string;
  name: string;
  mediaUrl: string;
  durationSec: number;
  sourceDurationSec?: number; // full source WAV duration (defaults to durationSec)
  trimStartSec?: number; // start offset inside source audio file (default 0)
  clipStartSec: number; // clip-relative start time (0 = first frame of clip #1, excluding Intro/Outro)
  volume: number; // 0.0 - 2.0 (default 1.0)
  speed?: number; // 0.5 - 2.0 playback speed multiplier (default 1.0; <1 slows down, >1 speeds up)
  fadeInSec?: number; // 0 - 2s (default 0.05s)
  fadeOutSec?: number; // 0 - 2s (default 0.1s)
  enabled: boolean;
  script?: string;
  speechText?: string; // optional pronunciation override (e.g. URLs / LINE IDs)
  voice?: TtsVoiceName;
  voiceB?: TtsVoiceName;
  speakerMode?: VoiceoverSpeakerMode;
  style?: string;
  language?: 'th' | 'en';
  model?: TtsModelId;
}

export interface BgmOptions {
  path: string;
  name: string;
  mediaUrl?: string;
  durationSec?: number;
  startSec?: number; // start offset inside BGM track in seconds
  volume: number; // 0.0 - 1.0
  duckSpeech: boolean;
  loop: boolean;
  fadeInSec?: number; // 0 - 5s smooth music fade-in (default 1.0s)
  fadeOutSec?: number; // 0 - 8s smooth music fade-out (default 2.0s)
}

export interface ProjectFadeOptions {
  videoFadeInSec: number; // 0 - 3s fade from black at start
  videoFadeOutSec: number; // 0 - 4s fade to black at end
  clipAudioFadeInSec: number; // 0 - 3s original clip audio fade-in
  clipAudioFadeOutSec: number; // 0 - 5s original clip audio fade-out
}

export type IntroMode = 'card' | 'overlay';

export type IntroTemplateId =
  | 'clinic-opening'
  | 'cinematic-blur'
  | 'reels-hook'
  | 'minimal-clean';

export type IntroBackgroundStyle =
  | 'clinic-emerald'
  | 'dark-cinema'
  | 'warm-gold'
  | 'blur-first-frame'
  | 'pure-black';

export interface IntroOptions {
  enabled: boolean;
  mode: IntroMode;
  template: IntroTemplateId;
  backgroundStyle: IntroBackgroundStyle;
  durationSec: number; // 1.5 - 8.0s
  transitionOut: 'fade' | 'fadeblack' | 'cut';
  transitionDurationSec: number; // 0 - 1.5s
  kicker: string;
  headline: string;
  subtitle: string;
  logoPath?: string;
  logoName?: string;
  logoMediaUrl?: string;
  logoScale?: number; // 0.12 - 0.40 fraction of video width
  textScale?: number; // 0.7 - 2.0 text size multiplier (default 1.0)
}

export type OutroTemplateId =
  | 'brand-clinic'
  | 'social-cta'
  | 'rolling-credits'
  | 'minimal-fade';

export type OutroBackgroundStyle =
  | 'clinic-emerald'
  | 'dark-cinema'
  | 'warm-gold'
  | 'blur-last-frame'
  | 'pure-black';

export interface OutroOptions {
  enabled: boolean;
  template: OutroTemplateId;
  backgroundStyle: OutroBackgroundStyle;
  durationSec: number; // 1.5 - 12s
  transitionIn: 'fade' | 'fadeblack' | 'cut';
  transitionDurationSec: number; // 0 - 1.5s
  headline: string;
  subtitle: string;
  ctaBadge: string;
  contactLine: string;
  creditsBody: string; // multiline text used by rolling-credits template
  logoPath?: string;
  logoName?: string;
  logoMediaUrl?: string;
  logoScale?: number; // 0.12 - 0.45 fraction of video width
  textScale?: number; // 0.7 - 2.0 text size multiplier (default 1.0)
}

export type OverlayPosition =
  | 'top-left'
  | 'top-right'
  | 'bottom-left'
  | 'bottom-right'
  | 'center'
  | 'custom';

export interface ImageOverlay {
  id: string;
  path: string;
  name: string;
  mediaUrl: string;
  position: OverlayPosition;
  scale: number; // 0.05 - 0.85 fraction of output video width
  opacity: number; // 0.1 - 1.0
  marginPct: number; // 0 - 20 percent of output video width
  customX: number; // 0 - 100 percent when position === 'custom'
  customY: number; // 0 - 100 percent when position === 'custom'
  startSec: number | null; // null = start from 0s
  endSec: number | null; // null = until end of video
  enabled: boolean;
}

export interface ExportRequest {
  clips: TimelineClip[];
  aspect: AspectPreset;
  resolution: ResolutionTier;
  fitMode: FitMode;
  fps: number;
  globalSpeed?: number; // 0.5 - 2.5 master speed multiplier (default 1.0)
  transition: TransitionType;
  transitionDurationSec: number;
  encodePreset: EncodePreset;
  subtitles: SubtitleCue[];
  burnSubtitles: boolean;
  subtitleFontSize: number;
  subtitleStyle?: SubtitleStylePreset;
  subtitlePosition?: SubtitlePosition;
  subtitleKaraoke?: boolean;
  overlays?: ImageOverlay[];
  textOverlays?: TextOverlay[];
  voiceovers?: VoiceoverClip[];
  bgm: BgmOptions | null;
  fades?: ProjectFadeOptions;
  intro?: IntroOptions | null;
  outro?: OutroOptions | null;
  outputPath: string;
}

export interface ExportProgress {
  percent: number;
  elapsedSec: number;
  message: string;
}

export interface ExportResult {
  outputPath: string;
  durationSec: number;
  width: number;
  height: number;
  sizeBytes: number;
}

export interface PreviewSnapshotRequest {
  clips: TimelineClip[];
  aspect: AspectPreset;
  resolution: ResolutionTier;
  fitMode: FitMode;
  globalSpeed?: number;
  transition: TransitionType;
  transitionDurationSec: number;
  subtitles: SubtitleCue[];
  burnSubtitles: boolean;
  subtitleFontSize: number;
  subtitleStyle?: SubtitleStylePreset;
  subtitlePosition?: SubtitlePosition;
  subtitleKaraoke?: boolean;
  overlays?: ImageOverlay[];
  textOverlays?: TextOverlay[];
  fades?: ProjectFadeOptions;
  intro?: IntroOptions | null;
  outro?: OutroOptions | null;
  timeSec: number;
}

export type GeminiModelId =
  | 'gemini-4-hydrogen'
  | 'gemini-4-carbon'
  | 'gemini-3.5-flash-lite';

export type EditingSkillId =
  | 'tiktok-reels'
  | 'product-review'
  | 'vlog-montage'
  | 'tutorial-16-9'
  | 'custom';

export interface AiPlanClipRecommendation {
  clipIndex: number; // 1-based index from input list
  clipName: string;
  keep: boolean;
  trimStartSec: number;
  durationSec: number;
  reason: string;
}

export interface AiEditPlan {
  title: string;
  hookLine: string;
  summary: string;
  recommendedAspect: AspectPreset;
  recommendedFitMode: FitMode;
  recommendedTransition: TransitionType;
  musicMood: string;
  clipPlan: AiPlanClipRecommendation[];
  subtitles: Array<{
    startSec: number;
    endSec: number;
    text: string;
  }>;
  rawNotes: string;
}

export interface AiGeneratePlanRequest {
  clips: TimelineClip[];
  goal: string;
  skill: EditingSkillId;
  targetAspect: AspectPreset;
  language: 'th' | 'en';
  model: GeminiModelId;
  includeThumbnails: boolean;
}

export interface AiTranscribeRequest {
  clips: TimelineClip[];
  language: 'th' | 'en';
  // Timeline context so transcribed cue timestamps match the edited timeline
  globalSpeed?: number;
  transition?: TransitionType;
  transitionDurationSec?: number;
}

export interface AiMusicSegment {
  label: string;
  startSec: number;
  endSec: number;
  energy: 'low' | 'medium' | 'high';
  reason: string;
}

export interface AiMusicAnalysis {
  bpmEstimate: number;
  mood: string;
  summary: string;
  recommendedSegments: AiMusicSegment[];
  beatMarkersSec: number[];
}

export interface AiAnalyzeMusicRequest {
  audioPath: string;
  audioName: string;
  videoDurationSec: number;
  clips: TimelineClip[];
  goal?: string;
  model: GeminiModelId;
  language: 'th' | 'en';
}

export interface AiSynthesizeSpeechRequest {
  script: string;
  speechText?: string;
  speakerMode: VoiceoverSpeakerMode;
  voice: TtsVoiceName;
  voiceB?: TtsVoiceName;
  style?: string;
  language: 'th' | 'en';
  model: TtsModelId;
}

export interface AiSuggestVoiceoverRequest {
  clips: TimelineClip[];
  subtitles: SubtitleCue[];
  videoDurationSec: number;
  goal?: string;
  existingScript?: string; // when provided, AI expands/trims this script to match videoDurationSec
  pacingStyle?: string; // style prompt hint to calibrate chars/sec (e.g. calm spa vs upbeat reels)
  speakerMode: VoiceoverSpeakerMode;
  language: 'th' | 'en';
  model: GeminiModelId;
}

export interface AiTranscribeAudioFileRequest {
  audioPath: string;
  language: 'th' | 'en';
  offsetSec?: number;
}

export interface GeneratedAudioResult {
  id: string;
  path: string;
  name: string;
  mediaUrl: string;
  durationSec: number;
  mimeType: string;
  cached?: boolean;
  quotaRemaining?: number;
  quotaLimit?: number;
}

export interface AiGenerateMusicRequest {
  prompt: string;
  instrumental: boolean;
  targetDurationSec?: number; // 0 or undefined = auto
  bpmHint?: number;
  styleLabel?: string;
}

export interface AiSuggestMusicPromptRequest {
  clips: TimelineClip[];
  subtitles: SubtitleCue[];
  goal?: string;
  model: GeminiModelId;
}

export interface MusicJobStatusResponse {
  jobId: string;
  status: 'queued' | 'running' | 'done' | 'error' | 'cancelled';
  message?: string;
  result?: GeneratedAudioResult;
  error?: string;
}

export interface AiSettings {
  hasApiKey: boolean;
  maskedApiKey: string;
  apiKeySource: 'settings' | 'env' | 'none';
  defaultModel: GeminiModelId;
  readOnlyOnServer?: boolean;
}

export interface AuthUser {
  id: string;
  name: string;
  email?: string;
  roles: string[];
  source: 'ttmc' | 'local';
}

export interface AuthSessionStatus {
  authRequired: boolean;
  authenticated: boolean;
  user: AuthUser | null;
  ttmcConfigured: boolean;
  portalUrl?: string;
  allowedRoles: string[];
}

export interface SavedProjectData {
  version: 1;
  name: string;
  aspect: AspectPreset;
  resolution: ResolutionTier;
  fitMode: FitMode;
  fps: number;
  globalSpeed?: number; // 0.5 - 2.5 master speed multiplier (default 1.0)
  transition: TransitionType;
  transitionDurationSec: number;
  clips: TimelineClip[];
  subtitles: SubtitleCue[];
  subtitleStyle?: SubtitleStylePreset;
  subtitlePosition?: SubtitlePosition;
  subtitleKaraoke?: boolean;
  overlays?: ImageOverlay[];
  textOverlays?: TextOverlay[];
  voiceovers?: VoiceoverClip[];
  bgm: BgmOptions | null;
  fades?: ProjectFadeOptions;
  intro?: IntroOptions | null;
  outro?: OutroOptions | null;
}
