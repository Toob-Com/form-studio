import { spawn } from 'node:child_process';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import type {
  AspectPreset,
  ColorFilterPreset,
  EncodePreset,
  ExportProgress,
  ExportRequest,
  ExportResult,
  FitMode,
  ImageMotionPreset,
  ImageOverlay,
  MediaAsset,
  MediaOrientation,
  PreviewSnapshotRequest,
  ResolutionTier,
  SubtitleCue,
  TimelineClip,
  TransitionType,
} from '../shared/types';
import { COLOR_FILTER_PRESETS } from '../shared/labels';
import {
  generateAssContent,
  generateTextOverlaysAssContent,
  getTargetDimensions,
} from '../shared/subtitleUtils';
import {
  generateIntroAssContent,
  getIntroLayoutPlan,
  INTRO_BG_THEMES,
} from '../shared/introUtils';
import {
  generateOutroAssContent,
  getOutroLayoutPlan,
  OUTRO_BG_THEMES,
} from '../shared/outroUtils';
import {
  computeBookendTiming,
  computeTimelineSegments,
  getEffectiveClipSpeed,
  resolveTimelinePosition,
  toClipTime,
} from '../shared/timelineUtils';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const ffmpegStaticPath: string | null = require('ffmpeg-static');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const ffprobeStatic: { path: string } = require('ffprobe-static');

const IMAGE_EXTENSIONS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.bmp',
  '.gif',
  '.tiff',
  '.tif',
  '.heic',
]);

const DEFAULT_IMAGE_DURATION_SEC = 4;

export function getBinaryPaths(): { ffmpegPath: string; ffprobePath: string } {
  const fixAsar = (binPath: string): string =>
    binPath.includes('app.asar') && !binPath.includes('app.asar.unpacked')
      ? binPath.replace('app.asar', 'app.asar.unpacked')
      : binPath;

  const ffmpegPath = ffmpegStaticPath ? fixAsar(ffmpegStaticPath) : 'ffmpeg';
  const ffprobePath = ffprobeStatic?.path ? fixAsar(ffprobeStatic.path) : 'ffprobe';
  return { ffmpegPath, ffprobePath };
}

export function buildMediaUrl(filePath: string): string {
  const encoded = Buffer.from(filePath, 'utf8').toString('base64url');
  return `ttm-media://asset/${encoded}`;
}

export function decodeMediaUrlPath(urlOrEncoded: string): string {
  return Buffer.from(urlOrEncoded, 'base64url').toString('utf8');
}

function parseFraction(value: string | undefined): number | null {
  if (!value || value === '0/0') return null;
  if (value.includes('/')) {
    const [numStr, denStr] = value.split('/', 2);
    const num = Number(numStr);
    const den = Number(denStr);
    if (!Number.isFinite(num) || !Number.isFinite(den) || den === 0) return null;
    return Math.round((num / den) * 1000) / 1000;
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.round(parsed * 1000) / 1000 : null;
}

function extractRotation(stream: Record<string, unknown>): number {
  const tags = (stream.tags as Record<string, unknown> | undefined) ?? {};
  if (typeof tags.rotate === 'string' || typeof tags.rotate === 'number') {
    const val = Math.round(Number(tags.rotate)) % 360;
    if (Number.isFinite(val)) return (val + 360) % 360;
  }
  const sideData = (stream.side_data_list as Array<Record<string, unknown>> | undefined) ?? [];
  for (const item of sideData) {
    if (typeof item.rotation === 'number' || typeof item.rotation === 'string') {
      const val = Math.round(Number(item.rotation)) % 360;
      if (Number.isFinite(val)) return (val + 360) % 360;
    }
  }
  return 0;
}

function runProcess(
  executable: string,
  args: string[],
  env?: NodeJS.ProcessEnv
): Promise<{ stdout: string; stderr: string; code: number }> {
  return new Promise((resolve, reject) => {
    const child = spawn(executable, args, { windowsHide: true, env: env ?? process.env });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8');
    });
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
    });
    child.on('error', (err) => reject(err));
    child.on('close', (code) => resolve({ stdout, stderr, code: code ?? 1 }));
  });
}

export async function probeMediaFile(filePath: string): Promise<MediaAsset> {
  const resolved = path.resolve(filePath);
  const stat = await fs.stat(resolved);
  const { ffprobePath } = getBinaryPaths();

  const { stdout, stderr, code } = await runProcess(ffprobePath, [
    '-v',
    'error',
    '-print_format',
    'json',
    '-show_format',
    '-show_streams',
    resolved,
  ]);

  if (code !== 0) {
    throw new Error(`ไม่สามารถอ่านข้อมูลไฟล์ ${path.basename(resolved)}: ${stderr.trim()}`);
  }

  const parsed = JSON.parse(stdout) as {
    format?: { format_name?: string; duration?: string };
    streams?: Array<Record<string, unknown>>;
  };

  const streams = parsed.streams ?? [];
  const videoStream = streams.find((s) => s.codec_type === 'video');
  const audioStream = streams.find((s) => s.codec_type === 'audio');
  const ext = path.extname(resolved).toLowerCase();
  const formatName = parsed.format?.format_name ?? '';

  const isImage =
    IMAGE_EXTENSIONS.has(ext) ||
    formatName.includes('image2') ||
    formatName.endsWith('_pipe');

  if (!videoStream) {
    throw new Error(`ไม่พบสตรีมภาพหรือวิดีโอในไฟล์ ${path.basename(resolved)}`);
  }

  const codedW = Number(videoStream.width ?? 1920) || 1920;
  const codedH = Number(videoStream.height ?? 1080) || 1080;
  const rotation = extractRotation(videoStream);
  const [width, height] = rotation === 90 || rotation === 270 ? [codedH, codedW] : [codedW, codedH];

  let orientation: MediaOrientation = 'square';
  if (width > height) orientation = 'landscape';
  else if (height > width) orientation = 'portrait';

  const rawDuration =
    parsed.format?.duration ??
    (typeof videoStream.duration === 'string' ? videoStream.duration : undefined) ??
    (typeof audioStream?.duration === 'string' ? audioStream.duration : undefined);

  const parsedDuration = rawDuration ? Number(rawDuration) : NaN;
  const durationSec = isImage
    ? DEFAULT_IMAGE_DURATION_SEC
    : Number.isFinite(parsedDuration) && parsedDuration > 0
      ? Math.round(parsedDuration * 100) / 100
      : 5;

  const fps =
    parseFraction(videoStream.avg_frame_rate as string | undefined) ??
    parseFraction(videoStream.r_frame_rate as string | undefined) ??
    30;

  return {
    id: crypto.randomUUID(),
    path: resolved,
    name: path.basename(resolved),
    kind: isImage ? 'image' : 'video',
    durationSec,
    width,
    height,
    fps: isImage ? 30 : Math.min(60, Math.max(15, Math.round(fps))),
    hasAudio: Boolean(audioStream) && !isImage,
    rotation,
    sizeBytes: stat.size,
    orientation,
    mediaUrl: buildMediaUrl(resolved),
  };
}

export async function probeAudioFile(
  filePath: string
): Promise<{
  path: string;
  name: string;
  durationSec: number;
  mediaUrl: string;
  hasAudioStream: boolean;
}> {
  const resolved = path.resolve(filePath);
  await fs.stat(resolved);
  const { ffprobePath } = getBinaryPaths();

  const { stdout, code } = await runProcess(ffprobePath, [
    '-v',
    'error',
    '-print_format',
    'json',
    '-show_format',
    '-show_streams',
    resolved,
  ]);

  let durationSec = 0;
  let hasAudioStream = false;
  if (code === 0 && stdout) {
    try {
      const parsed = JSON.parse(stdout) as {
        format?: { duration?: string };
        streams?: Array<Record<string, unknown>>;
      };
      const audioStream = (parsed.streams ?? []).find((s) => s.codec_type === 'audio');
      hasAudioStream = Boolean(audioStream);
      const rawDur =
        parsed.format?.duration ??
        (typeof audioStream?.duration === 'string' ? audioStream.duration : undefined);
      const parsedDur = rawDur ? Number(rawDur) : NaN;
      if (Number.isFinite(parsedDur) && parsedDur > 0) {
        durationSec = Math.round(parsedDur * 100) / 100;
      }
    } catch {
      // Fallback to 0 if ffprobe JSON cannot be parsed
    }
  }

  return {
    path: resolved,
    name: path.basename(resolved),
    durationSec,
    mediaUrl: buildMediaUrl(resolved),
    hasAudioStream,
  };
}

export function buildAtempoChain(speed: number): string {
  const clamped = Math.max(0.25, Math.min(4.0, Number.isFinite(speed) ? speed : 1));
  if (Math.abs(clamped - 1) <= 0.005) return '';

  const stages: number[] = [];
  let remaining = clamped;
  while (remaining > 2.0) {
    stages.push(2.0);
    remaining /= 2.0;
  }
  while (remaining < 0.5) {
    stages.push(0.5);
    remaining /= 0.5;
  }
  stages.push(remaining);
  return stages.map((s) => `atempo=${s.toFixed(4)}`).join(',');
}

export function resolveOutputDimensions(
  aspect: AspectPreset,
  resolution: ResolutionTier
): { width: number; height: number } {
  return getTargetDimensions(aspect, resolution);
}

export function escapeFilterPath(filePath: string): string {
  const posix = path.resolve(filePath).replace(/\\/g, '/');
  return posix.replace(/([\\:'\[\],;])/g, '\\$1');
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function resolveSubtitleFontsDir(): string | null {
  const fixAsar = (p: string): string =>
    p.includes('app.asar') && !p.includes('app.asar.unpacked')
      ? p.replace('app.asar', 'app.asar.unpacked')
      : p;

  const candidates = [
    process.env.SUBTITLE_FONTS_DIR,
    path.resolve(__dirname, '..', '..', 'fonts'),
    path.resolve(__dirname, '..', 'fonts'),
    path.resolve(process.cwd(), 'fonts'),
  ]
    .filter((p): p is string => Boolean(p))
    .map(fixAsar);

  for (const dir of candidates) {
    try {
      if (fsSync.existsSync(dir) && fsSync.statSync(dir).isDirectory()) {
        const entries = fsSync.readdirSync(dir);
        if (entries.some((f) => /\.(ttf|otf)$/i.test(f))) {
          return dir;
        }
      }
    } catch {
      // ignore
    }
  }
  return null;
}

export function resolveSubtitleFontName(): string {
  const envFont = process.env.SUBTITLE_FONT_NAME?.trim();
  if (envFont) return envFont;
  const fontsDir = resolveSubtitleFontsDir();
  if (fontsDir) {
    try {
      const files = fsSync.readdirSync(fontsDir);
      if (files.some((f) => /^sarabun/i.test(f))) {
        return 'Sarabun';
      }
      if (files.some((f) => /^notosansthai/i.test(f))) {
        return 'Noto Sans Thai';
      }
    } catch {
      // ignore
    }
  }
  return process.platform === 'win32' ? 'Tahoma' : 'Noto Sans Thai';
}

function resolveSubtitleFontsDirClause(): string {
  const dir = resolveSubtitleFontsDir();
  return dir ? `:fontsdir='${escapeFilterPath(dir)}'` : '';
}

let cachedFontconfigPath: string | null = null;

/**
 * Generates a self-contained Fontconfig XML pointing directly at the bundled Thai TTF fonts/
 * directory with a writable temp cache dir. Ensures Thai subtitles & Outro cards render on
 * locked-down Linux servers (e.g., Plesk without SSH / without system Thai fonts installed).
 */
export function buildFfmpegSpawnEnv(): NodeJS.ProcessEnv {
  const fontsDir = resolveSubtitleFontsDir();
  if (!fontsDir) return process.env;

  try {
    const fcDir = path.join(os.tmpdir(), 'form-studio-fontconfig');
    const cacheDir = path.join(fcDir, 'cache');
    const confPath = path.join(fcDir, 'fonts.conf');

    if (cachedFontconfigPath !== confPath || !fsSync.existsSync(confPath)) {
      fsSync.mkdirSync(cacheDir, { recursive: true });
      const posixFontsDir = path.resolve(fontsDir).replace(/\\/g, '/');
      const posixCacheDir = path.resolve(cacheDir).replace(/\\/g, '/');
      const preferredFont = resolveSubtitleFontName();
      const xml = [
        '<?xml version="1.0"?>',
        '<!DOCTYPE fontconfig SYSTEM "urn:fontconfig:fonts.dtd">',
        '<fontconfig>',
        `  <dir>${escapeXml(posixFontsDir)}</dir>`,
        '  <dir>/usr/share/fonts</dir>',
        '  <dir>/usr/local/share/fonts</dir>',
        `  <cachedir>${escapeXml(posixCacheDir)}</cachedir>`,
        '  <alias binding="strong">',
        '    <family>Noto Sans Thai</family>',
        `    <prefer><family>${escapeXml(preferredFont)}</family></prefer>`,
        '  </alias>',
        '  <alias binding="strong">',
        '    <family>Tahoma</family>',
        `    <prefer><family>${escapeXml(preferredFont)}</family></prefer>`,
        '  </alias>',
        '  <alias binding="strong">',
        '    <family>sans-serif</family>',
        `    <prefer><family>${escapeXml(preferredFont)}</family></prefer>`,
        '  </alias>',
        '</fontconfig>',
        '',
      ].join('\n');
      fsSync.writeFileSync(confPath, xml, 'utf8');
      cachedFontconfigPath = confPath;
    }

    return {
      ...process.env,
      FONTCONFIG_FILE: confPath,
      FONTCONFIG_PATH: fcDir,
    };
  } catch {
    return process.env;
  }
}

function formatSrtTimestamp(totalSeconds: number): string {
  const clamped = Math.max(0, totalSeconds);
  const hours = Math.floor(clamped / 3600);
  const minutes = Math.floor((clamped % 3600) / 60);
  const seconds = Math.floor(clamped % 60);
  const millis = Math.round((clamped - Math.floor(clamped)) * 1000);
  const pad2 = (n: number) => String(n).padStart(2, '0');
  const pad3 = (n: number) => String(n).padStart(3, '0');
  return `${pad2(hours)}:${pad2(minutes)}:${pad2(seconds)},${pad3(millis)}`;
}

export function generateSrtContent(cues: SubtitleCue[]): string {
  const sorted = [...cues]
    .filter((c) => c.text.trim().length > 0 && c.endSec > c.startSec)
    .sort((a, b) => a.startSec - b.startSec);

  return sorted
    .map((cue, index) => {
      const start = formatSrtTimestamp(cue.startSec);
      const end = formatSrtTimestamp(cue.endSec);
      return `${index + 1}\n${start} --> ${end}\n${cue.text.trim()}\n`;
    })
    .join('\n');
}

function getEncodeFlags(preset: EncodePreset): string[] {
  switch (preset) {
    case 'fast':
      return ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '22', '-pix_fmt', 'yuv420p'];
    case 'high':
      return ['-c:v', 'libx264', '-preset', 'slow', '-crf', '18', '-pix_fmt', 'yuv420p'];
    case 'balanced':
    default:
      return ['-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-pix_fmt', 'yuv420p'];
  }
}

export function estimateTotalDurationSec(request: ExportRequest): number {
  if (request.clips.length === 0) return 0;
  const clipsDur = computeTimelineSegments(
    request.clips,
    request.transition,
    request.transitionDurationSec,
    request.globalSpeed ?? 1
  ).totalDurationSec;
  return computeBookendTiming(clipsDur, request.intro, request.outro).finalTotalDurationSec;
}

export function buildAudioFadeFilter(
  totalDurationSec: number,
  fadeInSec: number,
  fadeOutSec: number
): string {
  if (totalDurationSec <= 0.1) return '';
  let fin = Math.max(0, Number.isFinite(fadeInSec) ? fadeInSec : 0);
  let fout = Math.max(0, Number.isFinite(fadeOutSec) ? fadeOutSec : 0);
  const maxSum = totalDurationSec * 0.92;
  if (fin + fout > maxSum && fin + fout > 0) {
    const ratio = maxSum / (fin + fout);
    fin *= ratio;
    fout *= ratio;
  }
  const parts: string[] = [];
  if (fin >= 0.05) {
    parts.push(`afade=t=in:st=0:d=${fin.toFixed(3)}:curve=qsin`);
  }
  if (fout >= 0.05) {
    const st = Math.max(0, totalDurationSec - fout);
    parts.push(`afade=t=out:st=${st.toFixed(3)}:d=${fout.toFixed(3)}:curve=qsin`);
  }
  return parts.join(',');
}

export function buildVideoFadeFilter(
  totalDurationSec: number,
  fadeInSec: number,
  fadeOutSec: number
): string {
  if (totalDurationSec <= 0.1) return '';
  let fin = Math.max(0, Number.isFinite(fadeInSec) ? fadeInSec : 0);
  let fout = Math.max(0, Number.isFinite(fadeOutSec) ? fadeOutSec : 0);
  const maxSum = totalDurationSec * 0.9;
  if (fin + fout > maxSum && fin + fout > 0) {
    const ratio = maxSum / (fin + fout);
    fin *= ratio;
    fout *= ratio;
  }
  const parts: string[] = [];
  if (fin >= 0.05) {
    parts.push(`fade=t=in:st=0:d=${fin.toFixed(3)}`);
  }
  if (fout >= 0.05) {
    const st = Math.max(0, totalDurationSec - fout);
    parts.push(`fade=t=out:st=${st.toFixed(3)}:d=${fout.toFixed(3)}`);
  }
  return parts.join(',');
}

function buildImageMotionFilter(
  motion: ImageMotionPreset | undefined,
  width: number,
  height: number,
  fps: number,
  durationSec: number
): string {
  if (!motion || motion === 'none') return '';
  const totalFrames = Math.max(2, Math.round(Math.max(0.2, durationSec) * fps));
  const denom = Math.max(1, totalFrames - 1);
  let expr = '';
  switch (motion) {
    case 'zoom-in':
      expr = `z='1+0.12*on/${denom}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)'`;
      break;
    case 'zoom-out':
      expr = `z='1.12-0.12*on/${denom}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)'`;
      break;
    case 'pan-right':
      expr = `z='1.12':x='(iw-iw/zoom)*on/${denom}':y='ih/2-(ih/zoom/2)'`;
      break;
    case 'pan-left':
      expr = `z='1.12':x='(iw-iw/zoom)*(1-on/${denom})':y='ih/2-(ih/zoom/2)'`;
      break;
    default:
      return '';
  }
  return `,trim=end_frame=1,zoompan=${expr}:d=${totalFrames}:s=${width}x${height}:fps=${fps},setsar=1,settb=AVTB`;
}

function buildFitFilterSteps(
  inputLabel: string,
  outputLabel: string,
  fitMode: FitMode,
  width: number,
  height: number,
  fps?: number,
  suffix = '0',
  speed = 1,
  imageMotion?: ImageMotionPreset,
  imageDurationSec?: number,
  colorFilter?: ColorFilterPreset
): string[] {
  const motionClause =
    typeof fps === 'number' && typeof imageDurationSec === 'number'
      ? buildImageMotionFilter(imageMotion, width, height, fps, imageDurationSec)
      : '';
  const ptsPrefix =
    !motionClause && Math.abs(speed - 1) > 0.005 ? `,setpts=PTS/${speed.toFixed(4)}` : '';
  const rateSuffix = motionClause
    ? motionClause
    : typeof fps === 'number'
      ? `${ptsPrefix},fps=${fps},settb=AVTB`
      : ptsPrefix;
  const colorDef = colorFilter ? COLOR_FILTER_PRESETS[colorFilter] : undefined;
  const colorSuffix = colorDef?.ffmpegFilter ? `,${colorDef.ffmpegFilter}` : '';
  if (fitMode === 'crop') {
    return [
      `[${inputLabel}]scale=${width}:${height}:force_original_aspect_ratio=increase,` +
        `crop=${width}:${height}:(iw-${width})/2:(ih-${height})/2,setsar=1${rateSuffix}${colorSuffix},format=yuv420p[${outputLabel}]`,
    ];
  }
  if (fitMode === 'contain') {
    return [
      `[${inputLabel}]scale=${width}:${height}:force_original_aspect_ratio=decrease,` +
        `pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1${rateSuffix}${colorSuffix},format=yuv420p[${outputLabel}]`,
    ];
  }
  return [
    `[${inputLabel}]split=2[bg${suffix}][fg${suffix}]`,
    `[bg${suffix}]scale=${width}:${height}:force_original_aspect_ratio=increase,` +
      `crop=${width}:${height},boxblur=20:2,setsar=1[bg_out${suffix}]`,
    `[fg${suffix}]scale=${width}:${height}:force_original_aspect_ratio=decrease,setsar=1[fg_out${suffix}]`,
    `[bg_out${suffix}][fg_out${suffix}]overlay=(W-w)/2:(H-h)/2${rateSuffix}${colorSuffix},format=yuv420p[${outputLabel}]`,
  ];
}

function evenInt(value: number): number {
  return Math.max(2, Math.round(value / 2) * 2);
}

function resolveOverlayPositionExpr(ov: ImageOverlay, width: number): string {
  const marginPct = Math.max(0, Math.min(25, Number.isFinite(ov.marginPct) ? ov.marginPct : 4));
  const marginPx = Math.round(width * (marginPct / 100));

  switch (ov.position) {
    case 'top-left':
      return `${marginPx}:${marginPx}`;
    case 'top-right':
      return `main_w-overlay_w-${marginPx}:${marginPx}`;
    case 'bottom-left':
      return `${marginPx}:main_h-overlay_h-${marginPx}`;
    case 'bottom-right':
      return `main_w-overlay_w-${marginPx}:main_h-overlay_h-${marginPx}`;
    case 'center':
      return '(main_w-overlay_w)/2:(main_h-overlay_h)/2';
    case 'custom': {
      const cx = Math.max(0, Math.min(100, Number.isFinite(ov.customX) ? ov.customX : 50)) / 100;
      const cy = Math.max(0, Math.min(100, Number.isFinite(ov.customY) ? ov.customY : 50)) / 100;
      return `(main_w-overlay_w)*${cx.toFixed(4)}:(main_h-overlay_h)*${cy.toFixed(4)}`;
    }
    default:
      return `main_w-overlay_w-${marginPx}:${marginPx}`;
  }
}

function buildOverlayFilterSteps(
  overlays: ImageOverlay[],
  inputIndices: number[],
  baseLabel: string,
  outLabel: string,
  width: number,
  includeEnableClause: boolean
): string[] {
  if (overlays.length === 0) return [];

  const steps: string[] = [];
  let curLabel = baseLabel;

  overlays.forEach((ov, k) => {
    const inIdx = inputIndices[k];
    const scaleFrac = Math.max(0.05, Math.min(0.85, Number.isFinite(ov.scale) ? ov.scale : 0.2));
    const targetW = evenInt(Math.max(16, Math.round(width * scaleFrac)));
    const opacity = Math.max(0.05, Math.min(1, Number.isFinite(ov.opacity) ? ov.opacity : 1));
    const alphaStep = opacity < 0.999 ? `,colorchannelmixer=aa=${opacity.toFixed(3)}` : '';

    steps.push(`[${inIdx}:v]format=rgba${alphaStep},scale=${targetW}:-1[ov${k}]`);

    const posExpr = resolveOverlayPositionExpr(ov, width);
    let enableClause = '';
    if (includeEnableClause && (ov.startSec !== null || ov.endSec !== null)) {
      const start = Math.max(0, ov.startSec ?? 0);
      const end = ov.endSec !== null ? Math.max(start, ov.endSec) : 999999;
      enableClause = `:enable='between(t,${start.toFixed(3)},${end.toFixed(3)})'`;
    }

    const isLast = k === overlays.length - 1;
    const nextLabel = isLast ? outLabel : `vov${k}`;
    steps.push(
      `[${curLabel}][ov${k}]overlay=${posExpr}${enableClause}:eof_action=repeat:format=auto,format=yuv420p[${nextLabel}]`
    );
    curLabel = nextLabel;
  });

  return steps;
}

export function buildFfmpegArgs(
  request: ExportRequest,
  srtFilePath: string | null,
  outroAssFilePath: string | null = null,
  introAssFilePath: string | null = null,
  textOverlayAssFilePath: string | null = null
): { args: string[]; totalDurationSec: number; width: number; height: number } {
  if (request.clips.length === 0) {
    throw new Error('ไม่มีคลิปในไทม์ไลน์สำหรับการส่งออก');
  }

  const activeOverlays = (request.overlays ?? []).filter((ov) => ov.enabled && Boolean(ov.path));
  const activeVoiceovers = (request.voiceovers ?? []).filter(
    (vo) => vo.enabled && Boolean(vo.path)
  );
  const intro = request.intro?.enabled ? request.intro : null;
  const outro = request.outro?.enabled ? request.outro : null;

  const outResolved = path.resolve(request.outputPath);
  for (const clip of request.clips) {
    if (path.resolve(clip.path) === outResolved) {
      throw new Error('ไม่อนุญาตให้บันทึกทับไฟล์ต้นฉบับ กรุณาเลือกชื่อไฟล์ใหม่');
    }
  }
  for (const ov of activeOverlays) {
    if (path.resolve(ov.path) === outResolved) {
      throw new Error('ไม่อนุญาตให้บันทึกทับไฟล์ภาพซ้อนต้นฉบับ กรุณาเลือกชื่อไฟล์ใหม่');
    }
  }
  for (const vo of activeVoiceovers) {
    if (path.resolve(vo.path) === outResolved) {
      throw new Error('ไม่อนุญาตให้บันทึกทับไฟล์เสียงพากย์ต้นฉบับ กรุณาเลือกชื่อไฟล์ใหม่');
    }
  }
  if (intro?.logoPath && path.resolve(intro.logoPath) === outResolved) {
    throw new Error('ไม่อนุญาตให้บันทึกทับไฟล์โลโก้เปิดคลิปต้นฉบับ กรุณาเลือกชื่อไฟล์ใหม่');
  }
  if (outro?.logoPath && path.resolve(outro.logoPath) === outResolved) {
    throw new Error('ไม่อนุญาตให้บันทึกทับไฟล์โลโก้ปิดท้ายต้นฉบับ กรุณาเลือกชื่อไฟล์ใหม่');
  }

  const { width, height } = resolveOutputDimensions(request.aspect, request.resolution);
  const fps = Math.min(60, Math.max(15, request.fps || 30));
  const clipsHaveAudio = request.clips.some((c) => c.hasAudio && !c.muted);
  const hasBgm = Boolean(request.bgm?.path);

  const globalSpeed = request.globalSpeed ?? 1;
  const { segments, totalDurationSec: clipsDurationSec } = computeTimelineSegments(
    request.clips,
    request.transition,
    request.transitionDurationSec,
    globalSpeed
  );
  const bookendTiming = computeBookendTiming(clipsDurationSec, intro, outro);
  const finalTotalDurationSec = bookendTiming.finalTotalDurationSec;

  // Clip-relative voiceovers that fall within the main clips range [0 .. clipsDurationSec)
  const playableVoiceovers = activeVoiceovers.filter((vo) => {
    const start = Math.max(0, Number(vo.clipStartSec) || 0);
    return start < bookendTiming.clipsDurationSec - 0.05;
  });
  const hasVoiceovers = playableVoiceovers.length > 0;
  const hasOutputAudio = clipsHaveAudio || hasVoiceovers || hasBgm;

  const args: string[] = ['-hide_banner', '-y', '-nostdin'];

  // Add clip inputs
  for (const clip of request.clips) {
    const dur = Math.max(0.2, clip.durationSec);
    if (clip.kind === 'image') {
      args.push('-loop', '1', '-t', dur.toFixed(3), '-i', path.resolve(clip.path));
    } else {
      const start = Math.max(0, clip.trimStartSec);
      args.push('-ss', start.toFixed(3), '-t', dur.toFixed(3), '-i', path.resolve(clip.path));
    }
  }

  // Optional BGM input
  let nextInputIdx = request.clips.length;
  const bgmIndex = nextInputIdx;
  const bgmStartSec = Math.max(0, Number(request.bgm?.startSec ?? 0) || 0);
  if (request.bgm?.path) {
    if (request.bgm.loop) {
      args.push('-stream_loop', '-1');
    } else if (bgmStartSec > 0.01) {
      args.push('-ss', bgmStartSec.toFixed(3));
    }
    args.push('-i', path.resolve(request.bgm.path));
    nextInputIdx += 1;
  }

  // Optional Voiceover inputs (clip-relative)
  const voiceoverIndices: number[] = [];
  for (const vo of playableVoiceovers) {
    args.push('-i', path.resolve(vo.path));
    voiceoverIndices.push(nextInputIdx);
    nextInputIdx += 1;
  }

  // Optional image / logo overlay inputs
  const overlayIndices: number[] = [];
  for (const ov of activeOverlays) {
    args.push('-i', path.resolve(ov.path));
    overlayIndices.push(nextInputIdx);
    nextInputIdx += 1;
  }

  // Optional Intro blurred first-frame input (Card mode)
  let introBlurIndex: number | null = null;
  const firstClip = request.clips[0];
  if (
    intro &&
    bookendTiming.introEnabled &&
    bookendTiming.introMode === 'card' &&
    intro.backgroundStyle === 'blur-first-frame' &&
    firstClip
  ) {
    if (firstClip.kind === 'image') {
      args.push(
        '-loop',
        '1',
        '-t',
        bookendTiming.introDurationSec.toFixed(3),
        '-i',
        path.resolve(firstClip.path)
      );
    } else {
      const safeStart = Math.max(0, firstClip.trimStartSec);
      args.push('-ss', safeStart.toFixed(3), '-t', '1.000', '-i', path.resolve(firstClip.path));
    }
    introBlurIndex = nextInputIdx;
    nextInputIdx += 1;
  }

  // Optional Intro logo image input (Card mode)
  let introLogoIndex: number | null = null;
  if (intro?.logoPath && bookendTiming.introEnabled && bookendTiming.introMode === 'card') {
    args.push(
      '-loop',
      '1',
      '-t',
      bookendTiming.introDurationSec.toFixed(3),
      '-i',
      path.resolve(intro.logoPath)
    );
    introLogoIndex = nextInputIdx;
    nextInputIdx += 1;
  }

  // Optional Outro blurred last-frame input
  let outroBlurIndex: number | null = null;
  const lastClip = request.clips[request.clips.length - 1];
  if (outro && outro.backgroundStyle === 'blur-last-frame' && lastClip) {
    if (lastClip.kind === 'image') {
      args.push(
        '-loop',
        '1',
        '-t',
        bookendTiming.outroDurationSec.toFixed(3),
        '-i',
        path.resolve(lastClip.path)
      );
    } else {
      const safeSeek = Math.max(
        0,
        lastClip.trimStartSec + Math.max(0, lastClip.durationSec - 0.35)
      );
      args.push('-ss', safeSeek.toFixed(3), '-t', '1.000', '-i', path.resolve(lastClip.path));
    }
    outroBlurIndex = nextInputIdx;
    nextInputIdx += 1;
  }

  // Optional Outro logo image input
  let outroLogoIndex: number | null = null;
  if (outro?.logoPath) {
    args.push(
      '-loop',
      '1',
      '-t',
      bookendTiming.outroDurationSec.toFixed(3),
      '-i',
      path.resolve(outro.logoPath)
    );
    outroLogoIndex = nextInputIdx;
    nextInputIdx += 1;
  }

  const filters: string[] = [];

  // Normalize every clip into uniform WxH, fps, SAR, yuv420p, speed, volume, and stereo 48kHz audio (if needed)
  request.clips.forEach((clip, idx) => {
    const effectiveSpeed = getEffectiveClipSpeed(clip, globalSpeed);
    const outDur = segments[idx].outputDurationSec;
    filters.push(
      ...buildFitFilterSteps(
        `${idx}:v`,
        `v${idx}`,
        request.fitMode,
        width,
        height,
        fps,
        String(idx),
        effectiveSpeed,
        clip.kind === 'image' ? clip.imageMotion : undefined,
        clip.kind === 'image' ? outDur : undefined,
        clip.colorFilter
      )
    );

    if (clipsHaveAudio) {
      if (clip.hasAudio && !clip.muted) {
        const enhancePart = clip.voiceEnhance
          ? ',highpass=f=90,lowpass=f=12000,afftdn=nf=-25,acompressor=threshold=-20dB:ratio=3:attack=10:release=120'
          : '';
        const atempo = buildAtempoChain(effectiveSpeed);
        const atempoPart = atempo ? `,${atempo}` : '';
        const clipVol = Math.max(
          0,
          Math.min(2.0, Number.isFinite(clip.volume) ? (clip.volume as number) : 1)
        );
        const volPart = Math.abs(clipVol - 1) > 0.01 ? `,volume=${clipVol.toFixed(2)}` : '';
        filters.push(
          `[${idx}:a]aformat=sample_rates=48000:channel_layouts=stereo${enhancePart}${atempoPart}${volPart},asetpts=PTS-STARTPTS[a${idx}]`
        );
      } else {
        filters.push(
          `anullsrc=channel_layout=stereo:sample_rate=48000,atrim=duration=${outDur.toFixed(3)}[a${idx}]`
        );
      }
    }
  });

  // Concatenate or apply per-junction transitions (supports mixed cut + xfade in the same sequence)
  const hasAnyTransition = segments
    .slice(1)
    .some((s) => s.effectiveTransition !== 'cut' && s.effectiveFadeSec > 0);

  if (request.clips.length === 1) {
    filters.push('[v0]null[vbase]');
    if (clipsHaveAudio) {
      filters.push('[a0]anull[abase]');
    }
  } else if (!hasAnyTransition) {
    const pairs = request.clips
      .map((_, i) => (clipsHaveAudio ? `[v${i}][a${i}]` : `[v${i}]`))
      .join('');
    const aCount = clipsHaveAudio ? 1 : 0;
    const outPins = clipsHaveAudio ? '[vbase][abase]' : '[vbase]';
    filters.push(`${pairs}concat=n=${request.clips.length}:v=1:a=${aCount}${outPins}`);
  } else {
    let curV = 'v0';
    let curA = 'a0';

    for (let i = 1; i < request.clips.length; i++) {
      const seg = segments[i];
      const isLast = i === request.clips.length - 1;
      const nextV = isLast ? 'vbase' : `vx${i}`;
      const nextA = isLast ? 'abase' : `ax${i}`;

      if (seg.effectiveTransition === 'cut' || seg.effectiveFadeSec <= 0) {
        filters.push(`[${curV}][v${i}]concat=n=2:v=1:a=0,settb=AVTB[${nextV}]`);
        if (clipsHaveAudio) {
          filters.push(`[${curA}][a${i}]concat=n=2:v=0:a=1[${nextA}]`);
        }
      } else {
        const offset = Math.max(0, seg.timelineStartSec);
        filters.push(
          `[${curV}][v${i}]xfade=transition=${seg.effectiveTransition}:duration=${seg.effectiveFadeSec.toFixed(3)}:offset=${offset.toFixed(3)},settb=AVTB[${nextV}]`
        );
        if (clipsHaveAudio) {
          filters.push(
            `[${curA}][a${i}]acrossfade=d=${seg.effectiveFadeSec.toFixed(3)}[${nextA}]`
          );
        }
      }
      curV = nextV;
      curA = nextA;
    }
  }

  // Composite image / logo overlays after framing & transitions, before subtitles
  let preSubLabel = 'vbase';
  if (activeOverlays.length > 0) {
    filters.push(
      ...buildOverlayFilterSteps(activeOverlays, overlayIndices, 'vbase', 'vcomp', width, true)
    );
    preSubLabel = 'vcomp';
  }

  // Optional Thai subtitle burn-in (.ass with PlayResX/PlayResY and Thai word wrapping)
  const fontsDirClause = resolveSubtitleFontsDirClause();
  if (textOverlayAssFilePath) {
    const escapedTextOv = escapeFilterPath(textOverlayAssFilePath);
    filters.push(
      `[${preSubLabel}]subtitles='${escapedTextOv}'${fontsDirClause}[vtextov]`
    );
    preSubLabel = 'vtextov';
  }
  if (request.burnSubtitles && srtFilePath) {
    const escapedSub = escapeFilterPath(srtFilePath);
    if (srtFilePath.toLowerCase().endsWith('.ass')) {
      filters.push(
        `[${preSubLabel}]subtitles='${escapedSub}'${fontsDirClause},fps=${fps},format=yuv420p,setsar=1,settb=AVTB[vmain]`
      );
    } else {
      const fontSize = Math.max(14, Math.min(72, request.subtitleFontSize || 24));
      const marginV = request.aspect === '9:16' ? 140 : 48;
      const fontName = resolveSubtitleFontName();
      const style = `FontName=${fontName},FontSize=${fontSize},MarginV=${marginV},Outline=2,Shadow=1,PrimaryColour=&H00FFFFFF,OutlineColour=&H00000000`;
      filters.push(
        `[${preSubLabel}]subtitles='${escapedSub}'${fontsDirClause}:force_style='${style}',fps=${fps},format=yuv420p,setsar=1,settb=AVTB[vmain]`
      );
    }
  } else {
    filters.push(`[${preSubLabel}]fps=${fps},format=yuv420p,setsar=1,settb=AVTB[vmain]`);
  }

  // Optional Opening Title (Intro Overlay or Intro Card prepended before main video)
  let joinedVideoLabel = 'vmain';
  if (intro && bookendTiming.introEnabled) {
    if (bookendTiming.introMode === 'overlay') {
      if (introAssFilePath) {
        const escapedIntroAss = escapeFilterPath(introAssFilePath);
        filters.push(
          `[vmain]subtitles='${escapedIntroAss}'${fontsDirClause},fps=${fps},format=yuv420p,setsar=1,settb=AVTB[vmain_intro]`
        );
        joinedVideoLabel = 'vmain_intro';
      }
    } else {
      const introDur = bookendTiming.introDurationSec;
      const introTheme =
        INTRO_BG_THEMES[intro.backgroundStyle] ?? INTRO_BG_THEMES['clinic-emerald'];

      if (introBlurIndex !== null && firstClip) {
        if (firstClip.kind === 'image') {
          filters.push(
            `[${introBlurIndex}:v]scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},fps=${fps},boxblur=24:2,eq=brightness=-0.25:saturation=0.8,format=yuv420p,setsar=1,settb=AVTB[vintro_bg]`
          );
        } else {
          filters.push(
            `[${introBlurIndex}:v]scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},fps=${fps},tpad=stop_mode=clone:stop_duration=${(introDur + 1).toFixed(3)},trim=duration=${introDur.toFixed(3)},setpts=PTS-STARTPTS,boxblur=24:2,eq=brightness=-0.25:saturation=0.8,format=yuv420p,setsar=1,settb=AVTB[vintro_bg]`
          );
        }
      } else {
        filters.push(
          `color=c=${introTheme.ffmpegColor}:s=${width}x${height}:r=${fps}:d=${introDur.toFixed(3)},vignette=angle=PI/4,format=yuv420p,setsar=1,settb=AVTB[vintro_bg]`
        );
      }

      let introPreText = 'vintro_bg';
      if (introLogoIndex !== null) {
        const layout = getIntroLayoutPlan(request.aspect, request.resolution, true);
        const logoW = Math.max(
          48,
          Math.round(width * Math.max(0.12, Math.min(0.4, intro.logoScale ?? 0.2)))
        );
        const logoMaxH = Math.max(48, Math.round(height * 0.18));
        const logoFadeOutStart = Math.max(0.1, introDur - 0.45);
        filters.push(
          `[${introLogoIndex}:v]scale=${logoW}:${logoMaxH}:force_original_aspect_ratio=decrease,format=rgba,fade=t=in:st=0.05:d=0.4:alpha=1,fade=t=out:st=${logoFadeOutStart.toFixed(3)}:d=0.4:alpha=1[vintro_logo]`,
          `[vintro_bg][vintro_logo]overlay=x=(W-w)/2:y=round(H*${layout.logoCenterYRatio.toFixed(3)}-h/2):shortest=1[vintro_with_logo]`
        );
        introPreText = 'vintro_with_logo';
      }

      if (introAssFilePath) {
        const escapedIntroAss = escapeFilterPath(introAssFilePath);
        filters.push(
          `[${introPreText}]subtitles='${escapedIntroAss}'${fontsDirClause},fps=${fps},format=yuv420p,setsar=1,settb=AVTB[vintro]`
        );
      } else {
        filters.push(`[${introPreText}]fps=${fps},format=yuv420p,setsar=1,settb=AVTB[vintro]`);
      }

      if (bookendTiming.introTransitionSec > 0 && intro.transitionOut !== 'cut') {
        filters.push(
          `[vintro][vmain]xfade=transition=${intro.transitionOut}:duration=${bookendTiming.introTransitionSec.toFixed(3)}:offset=${bookendTiming.clipsStartSec.toFixed(3)},settb=AVTB[vwith_intro]`
        );
      } else {
        filters.push('[vintro][vmain]concat=n=2:v=1:a=0,settb=AVTB[vwith_intro]');
      }
      joinedVideoLabel = 'vwith_intro';
    }
  }

  // Optional CapCut-style Outro / End Credit segment appended to end of main video
  if (outro && bookendTiming.outroEnabled) {
    const outroDur = bookendTiming.outroDurationSec;
    const theme = OUTRO_BG_THEMES[outro.backgroundStyle] ?? OUTRO_BG_THEMES['clinic-emerald'];

    if (outroBlurIndex !== null && lastClip) {
      if (lastClip.kind === 'image') {
        filters.push(
          `[${outroBlurIndex}:v]scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},fps=${fps},boxblur=24:2,eq=brightness=-0.28:saturation=0.75,format=yuv420p,setsar=1,settb=AVTB[voutro_bg]`
        );
      } else {
        filters.push(
          `[${outroBlurIndex}:v]scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},fps=${fps},tpad=stop_mode=clone:stop_duration=${(outroDur + 1).toFixed(3)},trim=duration=${outroDur.toFixed(3)},setpts=PTS-STARTPTS,boxblur=24:2,eq=brightness=-0.28:saturation=0.75,format=yuv420p,setsar=1,settb=AVTB[voutro_bg]`
        );
      }
    } else {
      filters.push(
        `color=c=${theme.ffmpegColor}:s=${width}x${height}:r=${fps}:d=${outroDur.toFixed(3)},vignette=angle=PI/4,format=yuv420p,setsar=1,settb=AVTB[voutro_bg]`
      );
    }

    let outroPreText = 'voutro_bg';
    if (outroLogoIndex !== null) {
      const layout = getOutroLayoutPlan(request.aspect, request.resolution, true);
      const logoW = Math.max(
        48,
        Math.round(width * Math.max(0.12, Math.min(0.45, outro.logoScale ?? 0.24)))
      );
      const logoMaxH = Math.max(48, Math.round(height * 0.2));
      const logoFadeOutStart = Math.max(0.1, outroDur - 0.45);
      filters.push(
        `[${outroLogoIndex}:v]scale=${logoW}:${logoMaxH}:force_original_aspect_ratio=decrease,format=rgba,fade=t=in:st=0.05:d=0.45:alpha=1,fade=t=out:st=${logoFadeOutStart.toFixed(3)}:d=0.45:alpha=1[voutro_logo]`,
        `[voutro_bg][voutro_logo]overlay=x=(W-w)/2:y=round(H*${layout.logoCenterYRatio.toFixed(3)}-h/2):shortest=1[voutro_with_logo]`
      );
      outroPreText = 'voutro_with_logo';
    }

    if (outroAssFilePath) {
      const escapedOutroAss = escapeFilterPath(outroAssFilePath);
      filters.push(
        `[${outroPreText}]subtitles='${escapedOutroAss}'${fontsDirClause},fps=${fps},format=yuv420p,setsar=1,settb=AVTB[voutro]`
      );
    } else {
      filters.push(`[${outroPreText}]fps=${fps},format=yuv420p,setsar=1,settb=AVTB[voutro]`);
    }

    if (bookendTiming.outroTransitionSec > 0 && outro.transitionIn !== 'cut') {
      filters.push(
        `[${joinedVideoLabel}][voutro]xfade=transition=${outro.transitionIn}:duration=${bookendTiming.outroTransitionSec.toFixed(3)}:offset=${bookendTiming.outroStartSec.toFixed(3)},settb=AVTB[vjoined]`
      );
    } else {
      filters.push(`[${joinedVideoLabel}][voutro]concat=n=2:v=1:a=0,settb=AVTB[vjoined]`);
    }
    joinedVideoLabel = 'vjoined';
  }

  // Optional Master Video Fade-In / Fade-Out
  const vFadeFilter = buildVideoFadeFilter(
    finalTotalDurationSec,
    request.fades?.videoFadeInSec ?? 0,
    request.fades?.videoFadeOutSec ?? 0
  );
  filters.push(
    `[${joinedVideoLabel}]${vFadeFilter ? `${vFadeFilter},` : ''}format=yuv420p[vout]`
  );

  // Audio pipeline: normalize BEFORE applying afade so loudnorm never boosts the fading tail back up
  const clipFadeFilter = buildAudioFadeFilter(
    clipsDurationSec,
    request.fades?.clipAudioFadeInSec ?? 0,
    request.fades?.clipAudioFadeOutSec ?? 0
  );
  const clipsStartMs = Math.round(bookendTiming.clipsStartSec * 1000);
  const clipDelayFilter = clipsStartMs > 10 ? `,adelay=${clipsStartMs}|${clipsStartMs}` : '';
  const padBookendAudio =
    bookendTiming.outroEnabled || clipsStartMs > 10 || hasVoiceovers
      ? `,apad,atrim=duration=${finalTotalDurationSec.toFixed(3)},asetpts=PTS-STARTPTS`
      : '';

  // Build Voiceover bus ([vo_mix]) — each VO is clip-relative, supports non-destructive trim & speed (atempo), and trimmed before End Credit
  if (hasVoiceovers) {
    playableVoiceovers.forEach((vo, idx) => {
      const voInputIdx = voiceoverIndices[idx];
      const clipStart = Math.max(0, Number(vo.clipStartSec) || 0);
      const globalStart = bookendTiming.clipsStartSec + clipStart;
      const maxAllowedDur = Math.max(0.1, bookendTiming.clipsEndSec - globalStart);
      const voTrimStart = Math.max(0, Number(vo.trimStartSec) || 0);
      const voSourceDur = Math.max(0.1, Number(vo.durationSec) || maxAllowedDur);
      const voSpeed = Math.max(0.5, Math.min(2.0, Number.isFinite(vo.speed) ? (vo.speed as number) : 1));
      const voAtempo = buildAtempoChain(voSpeed);
      const voAtempoPart = voAtempo ? `,${voAtempo}` : '';
      const scaledDuration = vo.durationSec > 0 ? voSourceDur / voSpeed : maxAllowedDur;
      const effectiveDur = Math.min(scaledDuration, maxAllowedDur);
      const voVol = Math.max(0, Math.min(2.0, Number.isFinite(vo.volume) ? vo.volume : 1));
      const voFade = buildAudioFadeFilter(
        effectiveDur,
        vo.fadeInSec ?? 0.05,
        vo.fadeOutSec ?? 0.1
      );
      const delayMs = Math.round(globalStart * 1000);
      const delayPart = delayMs > 10 ? `,adelay=${delayMs}|${delayMs}` : '';
      const sourceTrimPart =
        voTrimStart > 0.005 || (vo.sourceDurationSec && voSourceDur < vo.sourceDurationSec - 0.01)
          ? `,atrim=start=${voTrimStart.toFixed(3)}:duration=${voSourceDur.toFixed(3)},asetpts=PTS-STARTPTS`
          : '';
      filters.push(
        `[${voInputIdx}:a]aformat=sample_rates=48000:channel_layouts=stereo${sourceTrimPart}${voAtempoPart},` +
          `atrim=duration=${maxAllowedDur.toFixed(3)},asetpts=PTS-STARTPTS,` +
          `loudnorm=I=-14:TP=-1.5:LRA=11,aresample=48000,` +
          `volume=${voVol.toFixed(2)}` +
          `${voFade ? `,${voFade}` : ''}` +
          `${delayPart},apad,atrim=duration=${finalTotalDurationSec.toFixed(3)},asetpts=PTS-STARTPTS[vo${idx}]`
      );
    });
    if (playableVoiceovers.length === 1) {
      filters.push('[vo0]anull[vo_mix]');
    } else {
      const voPins = playableVoiceovers.map((_, idx) => `[vo${idx}]`).join('');
      filters.push(
        `${voPins}amix=inputs=${playableVoiceovers.length}:duration=first:dropout_transition=0:normalize=0[vo_mix]`
      );
    }
  }

  // Combine clip audio + voiceover bus into foreground [speech_bus]
  const hasSpeechBus = clipsHaveAudio || hasVoiceovers;
  if (clipsHaveAudio && hasVoiceovers) {
    const origPrep = `[abase]loudnorm=I=-14:TP=-1.5:LRA=11,aresample=48000${clipFadeFilter ? `,${clipFadeFilter}` : ''}${clipDelayFilter}${padBookendAudio}`;
    filters.push(
      `${origPrep}[orig_ready]`,
      '[orig_ready][vo_mix]amix=inputs=2:duration=first:dropout_transition=0:normalize=0[speech_bus]'
    );
  } else if (clipsHaveAudio && request.bgm?.path) {
    const origPrep = `[abase]loudnorm=I=-14:TP=-1.5:LRA=11,aresample=48000${clipFadeFilter ? `,${clipFadeFilter}` : ''}${clipDelayFilter}${padBookendAudio}`;
    filters.push(`${origPrep}[speech_bus]`);
  } else if (hasVoiceovers) {
    filters.push('[vo_mix]anull[speech_bus]');
  }

  if (request.bgm?.path) {
    const vol = Math.max(0.05, Math.min(1.0, request.bgm.volume ?? 0.35));
    const bgmFadeIn = request.bgm.fadeInSec ?? 1.0;
    const bgmFadeOut = request.bgm.fadeOutSec ?? 2.0;
    const bgmFadeFilter = buildAudioFadeFilter(finalTotalDurationSec, bgmFadeIn, bgmFadeOut);
    const loopStartTrim =
      request.bgm.loop && bgmStartSec > 0.01
        ? `atrim=start=${bgmStartSec.toFixed(3)},asetpts=PTS-STARTPTS,`
        : '';
    const bgmBase =
      `[${bgmIndex}:a]aformat=sample_rates=48000:channel_layouts=stereo,` +
      `${loopStartTrim}` +
      `atrim=duration=${finalTotalDurationSec.toFixed(3)},asetpts=PTS-STARTPTS,` +
      `loudnorm=I=-14:TP=-1.5:LRA=11,aresample=48000,volume=${vol.toFixed(2)}`;

    if (hasSpeechBus) {
      if (request.bgm.duckSpeech) {
        filters.push(
          '[speech_bus]asplit=2[orig_sc][orig_mix]',
          `${bgmBase}[bgm_pre]`,
          `[bgm_pre][orig_sc]sidechaincompress=threshold=0.03:ratio=8:attack=20:release=300${bgmFadeFilter ? `,${bgmFadeFilter}` : ''}[bgm_duck]`,
          '[orig_mix][bgm_duck]amix=inputs=2:duration=first:dropout_transition=0:normalize=0,alimiter=limit=0.95[aout]'
        );
      } else {
        filters.push(
          `${bgmBase}${bgmFadeFilter ? `,${bgmFadeFilter}` : ''}[bgm_ready]`,
          '[speech_bus][bgm_ready]amix=inputs=2:duration=first:dropout_transition=0:normalize=0,alimiter=limit=0.95[aout]'
        );
      }
    } else {
      filters.push(`${bgmBase}${bgmFadeFilter ? `,${bgmFadeFilter}` : ''}[aout]`);
    }
  } else if (hasVoiceovers) {
    filters.push('[speech_bus]alimiter=limit=0.95[aout]');
  } else if (clipsHaveAudio) {
    const clipOnlyChain = clipFadeFilter || 'anull';
    filters.push(`[abase]${clipOnlyChain}${clipDelayFilter}${padBookendAudio}[aout]`);
  }

  args.push('-filter_complex', filters.join(';'), '-map', '[vout]');
  if (hasOutputAudio) {
    args.push('-map', '[aout]');
  }
  args.push(...getEncodeFlags(request.encodePreset));
  const envThreads = Number(process.env.FFMPEG_THREADS);
  const resolvedThreads =
    Number.isInteger(envThreads) && envThreads >= 1 && envThreads <= 16
      ? envThreads
      : process.env.NODE_ENV === 'production'
        ? 2
        : 0;
  if (resolvedThreads > 0) {
    args.push('-threads', String(resolvedThreads));
  }
  if (hasOutputAudio) {
    args.push('-c:a', 'aac', '-ar', '48000', '-b:a', '192k');
  } else {
    args.push('-an');
  }
  args.push('-max_muxing_queue_size', '1024', '-movflags', '+faststart', outResolved);

  return { args, totalDurationSec: finalTotalDurationSec, width, height };
}

function parseFfmpegTimeSeconds(stderrChunk: string): number | null {
  const matches = [...stderrChunk.matchAll(/time=(\d{2}):(\d{2}):(\d{2}\.\d+)/g)];
  if (matches.length === 0) return null;
  const last = matches[matches.length - 1];
  const h = Number(last[1]);
  const m = Number(last[2]);
  const s = Number(last[3]);
  return h * 3600 + m * 60 + s;
}

export async function renderProjectVideo(
  request: ExportRequest,
  onProgress?: (progress: ExportProgress) => void,
  registerCancel?: (cancelFn: () => void) => void
): Promise<ExportResult> {
  const { ffmpegPath } = getBinaryPaths();
  await fs.mkdir(path.dirname(path.resolve(request.outputPath)), { recursive: true });

  let tempDir: string | null = null;
  let srtFilePath: string | null = null;
  let textOverlayAssFilePath: string | null = null;
  let outroAssFilePath: string | null = null;
  let introAssFilePath: string | null = null;

  try {
    const ensureTempDir = async (): Promise<string> => {
      if (!tempDir) {
        tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'thai-edit-ass-'));
      }
      return tempDir;
    };

    if (request.burnSubtitles && request.subtitles.length > 0) {
      const hasContent = request.subtitles.some(
        (c) => c.text.trim().length > 0 && c.endSec > c.startSec
      );
      if (hasContent) {
        const assText = generateAssContent(
          request.subtitles,
          request.aspect,
          request.resolution,
          request.subtitleFontSize,
          resolveSubtitleFontName(),
          request.subtitleStyle ?? 'classic',
          request.subtitlePosition ?? 'bottom',
          Boolean(request.subtitleKaraoke)
        );
        const dir = await ensureTempDir();
        srtFilePath = path.join(dir, 'subtitles.ass');
        await fs.writeFile(srtFilePath, assText, 'utf8');
      }
    }

    const activeTextOverlays = (request.textOverlays ?? []).filter(
      (t) => t.enabled && t.title.trim().length > 0 && t.endSec > t.startSec
    );
    if (activeTextOverlays.length > 0) {
      const toAss = generateTextOverlaysAssContent(
        activeTextOverlays,
        request.aspect,
        request.resolution,
        resolveSubtitleFontName()
      );
      const dir = await ensureTempDir();
      textOverlayAssFilePath = path.join(dir, 'text_overlays.ass');
      await fs.writeFile(textOverlayAssFilePath, toAss, 'utf8');
    }

    if (request.intro?.enabled) {
      const { totalDurationSec: clipsDur } = computeTimelineSegments(
        request.clips,
        request.transition,
        request.transitionDurationSec,
        request.globalSpeed ?? 1
      );
      const timing = computeBookendTiming(clipsDur, request.intro, request.outro);
      const introAssText = generateIntroAssContent(
        request.intro,
        request.aspect,
        request.resolution,
        resolveSubtitleFontName(),
        timing.introDurationSec
      );
      const dir = await ensureTempDir();
      introAssFilePath = path.join(dir, 'intro.ass');
      await fs.writeFile(introAssFilePath, introAssText, 'utf8');
    }

    if (request.outro?.enabled) {
      const outroAssText = generateOutroAssContent(
        request.outro,
        request.aspect,
        request.resolution,
        resolveSubtitleFontName()
      );
      const dir = await ensureTempDir();
      outroAssFilePath = path.join(dir, 'outro.ass');
      await fs.writeFile(outroAssFilePath, outroAssText, 'utf8');
    }

    const { args, totalDurationSec, width, height } = buildFfmpegArgs(
      request,
      srtFilePath,
      outroAssFilePath,
      introAssFilePath,
      textOverlayAssFilePath
    );

    await new Promise<void>((resolve, reject) => {
      const child = spawn(ffmpegPath, args, {
        windowsHide: true,
        stdio: ['ignore', 'ignore', 'pipe'],
        env: buildFfmpegSpawnEnv(),
      });
      let stderrTail = '';
      let cancelled = false;
      let stalled = false;
      let settled = false;
      let lastActivityAt = Date.now();
      let lastPercent = 2;
      let lastElapsedSec = 0;
      let lastMessage = 'กำลังเตรียมสตรีมวิดีโอและฟิลเตอร์ FFmpeg...';
      let sigkillTimer: NodeJS.Timeout | null = null;

      const stallTimeoutMs = Math.max(
        20_000,
        Number(process.env.FFMPEG_STALL_TIMEOUT_MS) || 90_000
      );

      const cleanupTimers = () => {
        clearInterval(watchdogTimer);
        if (sigkillTimer) {
          clearTimeout(sigkillTimer);
          sigkillTimer = null;
        }
      };

      const terminateChild = () => {
        try {
          child.kill('SIGTERM');
        } catch {
          // ignore if already exited
        }
        if (!sigkillTimer) {
          sigkillTimer = setTimeout(() => {
            if (!settled) {
              try {
                child.kill('SIGKILL');
              } catch {
                // ignore
              }
            }
          }, 3000);
          sigkillTimer.unref?.();
        }
      };

      const watchdogTimer = setInterval(() => {
        if (settled) return;
        const idleMs = Date.now() - lastActivityAt;
        if (idleMs >= stallTimeoutMs) {
          stalled = true;
          terminateChild();
          return;
        }
        // Emit periodic heartbeat so multi-worker web servers keep job.updatedAt fresh
        onProgress?.({
          percent: lastPercent,
          elapsedSec: lastElapsedSec,
          message:
            lastPercent >= 99
              ? 'กำลังจัดเรียงไฟล์ MP4 (faststart)...'
              : lastMessage,
        });
      }, 5000);
      watchdogTimer.unref?.();

      if (registerCancel) {
        registerCancel(() => {
          cancelled = true;
          terminateChild();
        });
      }

      onProgress?.({
        percent: lastPercent,
        elapsedSec: lastElapsedSec,
        message: lastMessage,
      });

      child.stderr.on('data', (chunk: Buffer) => {
        lastActivityAt = Date.now();
        const text = chunk.toString('utf8');
        stderrTail = (stderrTail + text).slice(-6000);
        const sec = parseFfmpegTimeSeconds(text);
        if (sec !== null && totalDurationSec > 0) {
          const percent = Math.min(99, Math.max(2, Math.round((sec / totalDurationSec) * 100)));
          lastPercent = percent;
          lastElapsedSec = sec;
          lastMessage = `กำลังเรนเดอร์ (${percent}%)`;
          onProgress?.({
            percent,
            elapsedSec: sec,
            message: lastMessage,
          });
        }
      });

      child.on('error', (err) => {
        if (settled) return;
        settled = true;
        cleanupTimers();
        reject(err);
      });
      child.on('close', (code) => {
        if (settled) return;
        settled = true;
        cleanupTimers();
        if (cancelled) {
          reject(new Error('ยกเลิกการส่งออกวิดีโอแล้ว'));
          return;
        }
        if (stalled) {
          reject(
            new Error(
              'การเรนเดอร์หยุดนิ่งเกินกำหนด (FFmpeg ไม่ตอบสนอง) กรุณาลองส่งออกใหม่อีกครั้ง หรือเลือกโหมด "เร็ว" / ลดความละเอียดเป็น 720p'
            )
          );
          return;
        }
        if (code !== 0) {
          reject(new Error(`FFmpeg error (code ${code}): ${stderrTail.slice(-600)}`));
          return;
        }
        onProgress?.({
          percent: 100,
          elapsedSec: totalDurationSec,
          message: 'ส่งออกวิดีโอเสร็จสมบูรณ์!',
        });
        resolve();
      });
    });

    const stat = await fs.stat(path.resolve(request.outputPath));
    return {
      outputPath: path.resolve(request.outputPath),
      durationSec: totalDurationSec,
      width,
      height,
      sizeBytes: stat.size,
    };
  } finally {
    if (tempDir) {
      await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {});
    }
  }
}

export async function extractClipThumbnailsBase64(
  clips: TimelineClip[],
  maxFrames = 6
): Promise<Array<{ clipIndex: number; clipName: string; base64Jpeg: string }>> {
  const { ffmpegPath } = getBinaryPaths();
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'thai-edit-thumbs-'));
  const results: Array<{ clipIndex: number; clipName: string; base64Jpeg: string }> = [];

  try {
    const selected = clips.slice(0, maxFrames);
    for (let i = 0; i < selected.length; i++) {
      const clip = selected[i];
      const outJpg = path.join(tempDir, `thumb_${i}.jpg`);
      const midpoint =
        clip.kind === 'image'
          ? 0
          : Math.max(0, clip.trimStartSec + Math.min(clip.durationSec * 0.5, 2));

      const args =
        clip.kind === 'image'
          ? [
              '-hide_banner',
              '-y',
              '-i',
              path.resolve(clip.path),
              '-vf',
              'scale=512:-2',
              '-frames:v',
              '1',
              outJpg,
            ]
          : [
              '-hide_banner',
              '-y',
              '-ss',
              midpoint.toFixed(2),
              '-i',
              path.resolve(clip.path),
              '-vf',
              'scale=512:-2',
              '-frames:v',
              '1',
              outJpg,
            ];

      const res = await runProcess(ffmpegPath, args);
      if (res.code === 0) {
        const buf = await fs.readFile(outJpg);
        results.push({
          clipIndex: i + 1,
          clipName: clip.name,
          base64Jpeg: buf.toString('base64'),
        });
      }
    }
    return results;
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {});
  }
}

export async function extractAudioFilePreviewBase64(
  audioPath: string,
  maxDurationSec = 180
): Promise<{ base64Mp3: string; durationSec: number }> {
  const resolved = path.resolve(audioPath);
  const probed = await probeAudioFile(resolved);
  const { ffmpegPath } = getBinaryPaths();
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'form-studio-bgm-'));
  const outMp3 = path.join(tempDir, 'preview.mp3');

  try {
    const res = await runProcess(ffmpegPath, [
      '-hide_banner',
      '-y',
      '-i',
      resolved,
      '-t',
      String(maxDurationSec),
      '-vn',
      '-ac',
      '1',
      '-ar',
      '22050',
      '-b:a',
      '64k',
      outMp3,
    ]);
    if (res.code !== 0) {
      throw new Error(`ไม่สามารถแปลงไฟล์เพลงเพื่อวิเคราะห์ได้: ${res.stderr.slice(-300)}`);
    }
    const buf = await fs.readFile(outMp3);
    const analyzedDuration =
      probed.durationSec > 0 ? Math.min(probed.durationSec, maxDurationSec) : maxDurationSec;
    return {
      base64Mp3: buf.toString('base64'),
      durationSec: analyzedDuration,
    };
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {});
  }
}

export async function extractMergedAudioBase64(
  clips: TimelineClip[],
  timeline: {
    globalSpeed?: number;
    transition?: TransitionType;
    transitionDurationSec?: number;
  } = {}
): Promise<{ base64Mp3: string; totalDurationSec: number } | null> {
  const audioClips = clips.filter((c) => c.kind === 'video' && c.hasAudio && !c.muted);
  if (audioClips.length === 0) return null;

  // Build the speech track with the SAME speed + transition overlap math as the final export,
  // so AI-transcribed subtitle timestamps line up with the edited timeline.
  const globalSpeed = timeline.globalSpeed ?? 1;
  const { segments, totalDurationSec } = computeTimelineSegments(
    clips,
    timeline.transition ?? 'cut',
    timeline.transitionDurationSec ?? 0.5,
    globalSpeed
  );

  const { ffmpegPath } = getBinaryPaths();
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'thai-edit-audio-'));
  const outMp3 = path.join(tempDir, 'speech_mix.mp3');

  try {
    const args: string[] = ['-hide_banner', '-y', '-nostdin'];
    const filters: string[] = [];
    let audioInputIdx = 0;

    clips.forEach((clip, idx) => {
      const srcDur = Math.max(0.2, clip.durationSec);
      const outDur = segments[idx].outputDurationSec;
      if (clip.kind === 'video' && clip.hasAudio && !clip.muted) {
        args.push(
          '-ss',
          Math.max(0, clip.trimStartSec).toFixed(3),
          '-t',
          srcDur.toFixed(3),
          '-i',
          path.resolve(clip.path)
        );
        const atempo = buildAtempoChain(segments[idx].effectiveSpeed);
        filters.push(
          `[${audioInputIdx}:a]aformat=sample_rates=16000:channel_layouts=mono${atempo ? `,${atempo}` : ''},asetpts=PTS-STARTPTS[a${idx}]`
        );
        audioInputIdx += 1;
      } else {
        filters.push(
          `anullsrc=channel_layout=mono:sample_rate=16000,atrim=duration=${outDur.toFixed(3)}[a${idx}]`
        );
      }
    });

    if (clips.length === 1) {
      filters.push('[a0]anull[aout]');
    } else {
      let cur = 'a0';
      for (let i = 1; i < clips.length; i++) {
        const seg = segments[i];
        const next = i === clips.length - 1 ? 'aout' : `am${i}`;
        if (seg.effectiveTransition === 'cut' || seg.effectiveFadeSec <= 0) {
          filters.push(`[${cur}][a${i}]concat=n=2:v=0:a=1[${next}]`);
        } else {
          filters.push(`[${cur}][a${i}]acrossfade=d=${seg.effectiveFadeSec.toFixed(3)}[${next}]`);
        }
        cur = next;
      }
    }

    args.push(
      '-filter_complex',
      filters.join(';'),
      '-map',
      '[aout]',
      '-c:a',
      'libmp3lame',
      '-b:a',
      '64k',
      outMp3
    );

    const res = await runProcess(ffmpegPath, args);
    if (res.code !== 0) {
      throw new Error(`ไม่สามารถแยกเสียงจากคลิปได้: ${res.stderr.slice(-400)}`);
    }

    const buf = await fs.readFile(outMp3);
    return { base64Mp3: buf.toString('base64'), totalDurationSec };
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {});
  }
}

export async function renderPreviewSnapshot(
  request: PreviewSnapshotRequest
): Promise<{ dataUrl: string; width: number; height: number }> {
  if (request.clips.length === 0) {
    throw new Error('ไม่มีคลิปในไทม์ไลน์');
  }

  const { segments, totalDurationSec: clipsDurationSec } = computeTimelineSegments(
    request.clips,
    request.transition,
    request.transitionDurationSec,
    request.globalSpeed ?? 1
  );
  const bookendTiming = computeBookendTiming(clipsDurationSec, request.intro, request.outro);

  const previewTier: ResolutionTier =
    request.resolution === '4k' ? '1080p' : request.resolution;
  const { width, height } = getTargetDimensions(request.aspect, previewTier);
  const { ffmpegPath } = getBinaryPaths();
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'thai-edit-snap-'));
  const outJpg = path.join(tempDir, 'snapshot.jpg');

  try {
    // If playhead is inside the Intro Card segment, render the exact Intro Card frame via FFmpeg
    if (
      bookendTiming.introEnabled &&
      bookendTiming.introMode === 'card' &&
      request.intro &&
      request.timeSec < bookendTiming.clipsStartSec + 0.01
    ) {
      const localIntroSec = Math.max(
        0.05,
        Math.min(bookendTiming.introDurationSec - 0.05, request.timeSec)
      );
      const introAssPath = path.join(tempDir, 'snap_intro.ass');
      await fs.writeFile(
        introAssPath,
        generateIntroAssContent(
          request.intro,
          request.aspect,
          previewTier,
          resolveSubtitleFontName(),
          bookendTiming.introDurationSec
        ),
        'utf8'
      );

      const args: string[] = ['-hide_banner', '-y', '-nostdin'];
      const filters: string[] = [];
      let nextIdx = 0;
      const firstClip = request.clips[0];
      const theme =
        INTRO_BG_THEMES[request.intro.backgroundStyle] ?? INTRO_BG_THEMES['clinic-emerald'];
      const snapDur = Math.max(bookendTiming.introDurationSec, localIntroSec + 0.25);

      if (request.intro.backgroundStyle === 'blur-first-frame' && firstClip) {
        if (firstClip.kind === 'image') {
          args.push('-loop', '1', '-t', snapDur.toFixed(3), '-i', path.resolve(firstClip.path));
          filters.push(
            `[${nextIdx}:v]scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},fps=25,boxblur=24:2,eq=brightness=-0.25:saturation=0.8,format=yuv420p,setsar=1[vbg]`
          );
        } else {
          args.push(
            '-ss',
            Math.max(0, firstClip.trimStartSec).toFixed(3),
            '-i',
            path.resolve(firstClip.path)
          );
          filters.push(
            `[${nextIdx}:v]scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},fps=25,tpad=stop_mode=clone:stop_duration=${(snapDur + 1).toFixed(3)},trim=duration=${snapDur.toFixed(3)},setpts=PTS-STARTPTS,boxblur=24:2,eq=brightness=-0.25:saturation=0.8,format=yuv420p,setsar=1[vbg]`
          );
        }
        nextIdx += 1;
      } else {
        filters.push(
          `color=c=${theme.ffmpegColor}:s=${width}x${height}:r=25:d=${snapDur.toFixed(3)},vignette=angle=PI/4,format=yuv420p,setsar=1[vbg]`
        );
      }

      let preText = 'vbg';
      if (request.intro.logoPath) {
        args.push('-loop', '1', '-t', snapDur.toFixed(3), '-i', path.resolve(request.intro.logoPath));
        const layout = getIntroLayoutPlan(request.aspect, previewTier, true);
        const logoW = Math.max(
          48,
          Math.round(width * Math.max(0.12, Math.min(0.4, request.intro.logoScale ?? 0.2)))
        );
        const logoMaxH = Math.max(48, Math.round(height * 0.18));
        filters.push(
          `[${nextIdx}:v]scale=${logoW}:${logoMaxH}:force_original_aspect_ratio=decrease,format=rgba[vlogo]`,
          `[vbg][vlogo]overlay=x=(W-w)/2:y=round(H*${layout.logoCenterYRatio.toFixed(3)}-h/2):shortest=1[vwithlogo]`
        );
        preText = 'vwithlogo';
        nextIdx += 1;
      }

      const fontsDirClause = resolveSubtitleFontsDirClause();
      filters.push(
        `[${preText}]subtitles='${escapeFilterPath(introAssPath)}'${fontsDirClause},format=yuv420p[vout]`
      );

      args.push(
        '-filter_complex',
        filters.join(';'),
        '-map',
        '[vout]',
        '-ss',
        localIntroSec.toFixed(3),
        '-frames:v',
        '1',
        '-q:v',
        '3',
        outJpg
      );

      const res = await runProcess(ffmpegPath, args, buildFfmpegSpawnEnv());
      if (res.code !== 0) {
        throw new Error(`ไม่สามารถสร้างภาพตัวอย่าง Intro FFmpeg ได้: ${res.stderr.slice(-400)}`);
      }
      const buf = await fs.readFile(outJpg);
      return {
        dataUrl: `data:image/jpeg;base64,${buf.toString('base64')}`,
        width,
        height,
      };
    }

    // If playhead is inside the CapCut-style Outro segment, render the exact Outro frame via FFmpeg
    if (
      bookendTiming.outroEnabled &&
      request.outro &&
      request.timeSec >= bookendTiming.outroStartSec - 0.01
    ) {
      const localOutroSec = Math.max(
        0.05,
        Math.min(bookendTiming.outroDurationSec - 0.05, request.timeSec - bookendTiming.outroStartSec)
      );
      const outroAssPath = path.join(tempDir, 'snap_outro.ass');
      await fs.writeFile(
        outroAssPath,
        generateOutroAssContent(
          request.outro,
          request.aspect,
          previewTier,
          resolveSubtitleFontName()
        ),
        'utf8'
      );

      const args: string[] = ['-hide_banner', '-y', '-nostdin'];
      const filters: string[] = [];
      let nextIdx = 0;
      const lastClip = request.clips[request.clips.length - 1];
      const theme =
        OUTRO_BG_THEMES[request.outro.backgroundStyle] ?? OUTRO_BG_THEMES['clinic-emerald'];
      const snapDur = Math.max(bookendTiming.outroDurationSec, localOutroSec + 0.25);

      if (request.outro.backgroundStyle === 'blur-last-frame' && lastClip) {
        if (lastClip.kind === 'image') {
          args.push('-loop', '1', '-t', snapDur.toFixed(3), '-i', path.resolve(lastClip.path));
          filters.push(
            `[${nextIdx}:v]scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},fps=25,boxblur=24:2,eq=brightness=-0.28:saturation=0.75,format=yuv420p,setsar=1[vbg]`
          );
        } else {
          const safeSeek = Math.max(
            0,
            lastClip.trimStartSec + Math.max(0, lastClip.durationSec - 0.35)
          );
          args.push('-ss', safeSeek.toFixed(3), '-i', path.resolve(lastClip.path));
          filters.push(
            `[${nextIdx}:v]scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},fps=25,tpad=stop_mode=clone:stop_duration=${(snapDur + 1).toFixed(3)},trim=duration=${snapDur.toFixed(3)},setpts=PTS-STARTPTS,boxblur=24:2,eq=brightness=-0.28:saturation=0.75,format=yuv420p,setsar=1[vbg]`
          );
        }
        nextIdx += 1;
      } else {
        filters.push(
          `color=c=${theme.ffmpegColor}:s=${width}x${height}:r=25:d=${snapDur.toFixed(3)},vignette=angle=PI/4,format=yuv420p,setsar=1[vbg]`
        );
      }

      let preText = 'vbg';
      if (request.outro.logoPath) {
        args.push('-loop', '1', '-t', snapDur.toFixed(3), '-i', path.resolve(request.outro.logoPath));
        const layout = getOutroLayoutPlan(request.aspect, previewTier, true);
        const logoW = Math.max(
          48,
          Math.round(width * Math.max(0.12, Math.min(0.45, request.outro.logoScale ?? 0.24)))
        );
        const logoMaxH = Math.max(48, Math.round(height * 0.2));
        filters.push(
          `[${nextIdx}:v]scale=${logoW}:${logoMaxH}:force_original_aspect_ratio=decrease,format=rgba[vlogo]`,
          `[vbg][vlogo]overlay=x=(W-w)/2:y=round(H*${layout.logoCenterYRatio.toFixed(3)}-h/2):shortest=1[vwithlogo]`
        );
        preText = 'vwithlogo';
        nextIdx += 1;
      }

      const fontsDirClause = resolveSubtitleFontsDirClause();
      filters.push(
        `[${preText}]subtitles='${escapeFilterPath(outroAssPath)}'${fontsDirClause},format=yuv420p[vout]`
      );

      args.push(
        '-filter_complex',
        filters.join(';'),
        '-map',
        '[vout]',
        '-ss',
        localOutroSec.toFixed(3),
        '-frames:v',
        '1',
        '-q:v',
        '3',
        outJpg
      );

      const res = await runProcess(ffmpegPath, args, buildFfmpegSpawnEnv());
      if (res.code !== 0) {
        throw new Error(`ไม่สามารถสร้างภาพตัวอย่าง Outro FFmpeg ได้: ${res.stderr.slice(-400)}`);
      }
      const buf = await fs.readFile(outJpg);
      return {
        dataUrl: `data:image/jpeg;base64,${buf.toString('base64')}`,
        width,
        height,
      };
    }

    const clipTimeSec = Math.max(0, toClipTime(request.timeSec, bookendTiming));
    const pos = resolveTimelinePosition(segments, clipTimeSec);
    if (!pos) {
      throw new Error('ไม่พบตำแหน่งเวลาที่เลือกบนไทม์ไลน์');
    }
    const activeClip = pos.activeSegment.clip;
    const args: string[] = ['-hide_banner', '-y', '-nostdin'];

    if (activeClip.kind === 'image') {
      args.push('-i', path.resolve(activeClip.path));
    } else {
      args.push('-ss', pos.sourceSeekSec.toFixed(3), '-i', path.resolve(activeClip.path));
    }

    const activeOverlays = (request.overlays ?? []).filter(
      (ov) =>
        ov.enabled &&
        Boolean(ov.path) &&
        (ov.startSec === null || clipTimeSec >= ov.startSec - 0.02) &&
        (ov.endSec === null || clipTimeSec <= ov.endSec + 0.02)
    );
    const overlayIndices: number[] = [];
    activeOverlays.forEach((ov, idx) => {
      args.push('-i', path.resolve(ov.path));
      overlayIndices.push(idx + 1);
    });

    const filters = buildFitFilterSteps(
      '0:v',
      'vbase',
      request.fitMode,
      width,
      height,
      undefined,
      'snap',
      1,
      undefined,
      undefined,
      activeClip.colorFilter
    );

    let preSubLabel = 'vbase';
    if (activeOverlays.length > 0) {
      filters.push(
        ...buildOverlayFilterSteps(activeOverlays, overlayIndices, 'vbase', 'vcomp', width, false)
      );
      preSubLabel = 'vcomp';
    }

    const activeCues = request.burnSubtitles
      ? request.subtitles
          .filter(
            (c) =>
              c.text.trim().length > 0 &&
              c.startSec <= clipTimeSec + 0.02 &&
              c.endSec >= clipTimeSec - 0.02
          )
          .map((c) => ({ ...c, startSec: 0, endSec: 5 }))
      : [];

    const showIntroOverlay =
      bookendTiming.introEnabled &&
      bookendTiming.introMode === 'overlay' &&
      Boolean(request.intro) &&
      clipTimeSec <= bookendTiming.introDurationSec + 0.02;

    const activeTextOverlays = (request.textOverlays ?? [])
      .filter(
        (t) =>
          t.enabled &&
          t.title.trim().length > 0 &&
          t.startSec <= clipTimeSec + 0.02 &&
          t.endSec >= clipTimeSec - 0.02
      )
      .map((t) => ({ ...t, startSec: 0, endSec: 5 }));

    if (activeTextOverlays.length > 0) {
      const toAssPath = path.join(tempDir, 'snap_text_ov.ass');
      const toAssContent = generateTextOverlaysAssContent(
        activeTextOverlays,
        request.aspect,
        previewTier,
        resolveSubtitleFontName()
      );
      await fs.writeFile(toAssPath, toAssContent, 'utf8');
      const fontsDirClause = resolveSubtitleFontsDirClause();
      filters.push(
        `[${preSubLabel}]subtitles='${escapeFilterPath(toAssPath)}'${fontsDirClause}[vtextov]`
      );
      preSubLabel = 'vtextov';
    }

    if (activeCues.length > 0) {
      const assPath = path.join(tempDir, 'snap.ass');
      const assContent = generateAssContent(
        activeCues,
        request.aspect,
        previewTier,
        request.subtitleFontSize,
        resolveSubtitleFontName(),
        request.subtitleStyle ?? 'classic',
        request.subtitlePosition ?? 'bottom',
        Boolean(request.subtitleKaraoke)
      );
      await fs.writeFile(assPath, assContent, 'utf8');
      const fontsDirClause = resolveSubtitleFontsDirClause();
      filters.push(
        `[${preSubLabel}]subtitles='${escapeFilterPath(assPath)}'${fontsDirClause}[vsub]`
      );
      preSubLabel = 'vsub';
    }

    if (showIntroOverlay && request.intro) {
      const introOverlayAssPath = path.join(tempDir, 'snap_intro_ov.ass');
      const introOverlayAss = generateIntroAssContent(
        request.intro,
        request.aspect,
        previewTier,
        resolveSubtitleFontName(),
        Math.max(bookendTiming.introDurationSec, 3)
      );
      await fs.writeFile(introOverlayAssPath, introOverlayAss, 'utf8');
      const fontsDirClause = resolveSubtitleFontsDirClause();
      filters.push(
        `[${preSubLabel}]subtitles='${escapeFilterPath(introOverlayAssPath)}'${fontsDirClause},format=yuv420p[vout]`
      );
    } else {
      filters.push(`[${preSubLabel}]format=yuv420p[vout]`);
    }

    args.push(
      '-filter_complex',
      filters.join(';'),
      '-map',
      '[vout]',
      '-frames:v',
      '1',
      '-q:v',
      '3',
      outJpg
    );

    const res = await runProcess(ffmpegPath, args, buildFfmpegSpawnEnv());
    if (res.code !== 0) {
      throw new Error(`ไม่สามารถสร้างภาพตัวอย่าง FFmpeg ได้: ${res.stderr.slice(-400)}`);
    }

    const buf = await fs.readFile(outJpg);
    return {
      dataUrl: `data:image/jpeg;base64,${buf.toString('base64')}`,
      width,
      height,
    };
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {});
  }
}
