import type {
  AspectPreset,
  EncodePreset,
  FitMode,
  ResolutionTier,
  TransitionType,
} from './types';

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
