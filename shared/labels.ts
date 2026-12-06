import type {
  AspectPreset,
  ColorFilterPreset,
  EncodePreset,
  FitMode,
  ResolutionTier,
  TransitionType,
} from './types';

export interface ColorFilterDefinition {
  id: ColorFilterPreset;
  label: string;
  cssFilter: string;
  ffmpegFilter: string;
}

export const COLOR_FILTER_PRESETS: Record<ColorFilterPreset, ColorFilterDefinition> = {
  none: {
    id: 'none',
    label: 'ปกติ',
    cssFilter: 'none',
    ffmpegFilter: '',
  },
  'clean-clinic': {
    id: 'clean-clinic',
    label: '✨ สว่างใสคลินิก',
    cssFilter: 'brightness(1.06) contrast(1.05) saturate(1.04)',
    ffmpegFilter: 'eq=brightness=0.04:contrast=1.05:saturation=1.04',
  },
  'warm-spa': {
    id: 'warm-spa',
    label: '🌿 อบอุ่นสปา',
    cssFilter: 'brightness(1.03) contrast(1.02) saturate(1.1) sepia(0.14)',
    ffmpegFilter: 'eq=brightness=0.02:contrast=1.02:saturation=1.08,colorbalance=rs=0.05:gs=0.02:bs=-0.04',
  },
  cinema: {
    id: 'cinema',
    label: '🎬 ฟิล์มซินีมา',
    cssFilter: 'contrast(1.14) saturate(0.88) brightness(0.97)',
    ffmpegFilter: 'eq=brightness=-0.02:contrast=1.14:saturation=0.88,colorbalance=rs=0.02:bs=0.04',
  },
  vivid: {
    id: 'vivid',
    label: '🌈 สดใสโซเชียล',
    cssFilter: 'contrast(1.08) saturate(1.28) brightness(1.03)',
    ffmpegFilter: 'eq=brightness=0.02:contrast=1.08:saturation=1.28',
  },
  bw: {
    id: 'bw',
    label: '🖤 ขาวดำคลาสสิก',
    cssFilter: 'grayscale(1) contrast(1.12)',
    ffmpegFilter: 'hue=s=0,eq=contrast=1.12',
  },
};

export const FIT_MODE_THAI: Record<FitMode, string> = {
  'pad-blur': 'พื้นหลังเบลอ (ไม่ตัดภาพ)',
  crop: 'เต็มกรอบ (ครอปกลาง)',
  contain: 'พอดีกรอบ (ขอบดำ)',
};

export const TRANSITION_THAI: Record<TransitionType, string> = {
  cut: 'ตัดตรง',
  fade: 'เฟดละมุน',
  fadeblack: 'เฟดผ่านสีดำ',
  wipeleft: 'ปาดซ้าย',
  smoothleft: 'เลื่อนนุ่มนวล',
  slideleft: 'สไลด์ซ้าย',
  zoomin: 'ซูมเข้า',
};

export interface PlatformPreset {
  id: string;
  icon: string;
  title: string;
  subtitle: string;
  aspect: AspectPreset;
  resolution: ResolutionTier;
  fitMode: FitMode;
  fps: number;
  encodePreset: EncodePreset;
  transition: TransitionType;
}

export const PLATFORM_PRESETS: PlatformPreset[] = [
  {
    id: 'tiktok-reels',
    icon: '📱',
    title: 'TikTok / Reels / Shorts',
    subtitle: 'แนวตั้ง 9:16 คมชัด Full HD',
    aspect: '9:16',
    resolution: '1080p',
    fitMode: 'pad-blur',
    fps: 30,
    encodePreset: 'balanced',
    transition: 'fade',
  },
  {
    id: 'youtube-hd',
    icon: '🎬',
    title: 'YouTube / พรีเซนต์',
    subtitle: 'แนวนอน 16:9 คมชัด Full HD',
    aspect: '16:9',
    resolution: '1080p',
    fitMode: 'crop',
    fps: 30,
    encodePreset: 'balanced',
    transition: 'fade',
  },
  {
    id: 'fb-ig-feed',
    icon: '📣',
    title: 'โพสต์ Facebook / IG',
    subtitle: 'แนวตั้งฟีด 4:5 ดูเด่นบนมือถือ',
    aspect: '4:5',
    resolution: '1080p',
    fitMode: 'crop',
    fps: 30,
    encodePreset: 'balanced',
    transition: 'fade',
  },
  {
    id: 'line-light',
    icon: '💬',
    title: 'ส่ง LINE / แชต (ไฟล์เล็ก)',
    subtitle: 'แนวตั้ง 9:16 720p ส่งไวไม่หนักเครื่อง',
    aspect: '9:16',
    resolution: '720p',
    fitMode: 'pad-blur',
    fps: 30,
    encodePreset: 'fast',
    transition: 'fade',
  },
];

export function formatProjectTimestamp(date: Date = new Date()): string {
  const pad2 = (n: number) => String(n).padStart(2, '0');
  const yy = pad2(date.getFullYear() % 100);
  const mm = pad2(date.getMonth() + 1);
  const dd = pad2(date.getDate());
  const hh = pad2(date.getHours());
  const min = pad2(date.getMinutes());
  return `${yy}${mm}${dd}${hh}${min}`;
}

export function buildProjectFileName(projectName?: string, date: Date = new Date()): string {
  const raw = (projectName || '').trim().replace(/\.ttmproj\.json$/i, '').replace(/-\d{10}$/, '');
  const base = raw || 'project';
  return `${base}-${formatProjectTimestamp(date)}.ttmproj.json`;
}
