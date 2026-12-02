import type {
  AspectPreset,
  IntroBackgroundStyle,
  IntroOptions,
  IntroTemplateId,
  ResolutionTier,
} from './types';
import {
  BOOKEND_BASE_PALETTES,
  buildBookendAssHeader,
  escapeAss,
  formatAssTime,
  getBookendLayoutPlan,
  type BookendLayoutPlan,
  type BookendThemePalette,
} from './bookendUtils';
import { wrapSubtitleText } from './subtitleUtils';

export interface IntroThemePalette extends BookendThemePalette {
  id: IntroBackgroundStyle;
}

export const INTRO_BG_THEMES: Record<IntroBackgroundStyle, IntroThemePalette> = {
  'clinic-emerald': {
    id: 'clinic-emerald',
    label: 'เขียวมรกต FORM TTM',
    ...BOOKEND_BASE_PALETTES['clinic-emerald'],
  },
  'dark-cinema': {
    id: 'dark-cinema',
    label: 'ดำโรงหนัง (Cinema)',
    ...BOOKEND_BASE_PALETTES['dark-cinema'],
  },
  'warm-gold': {
    id: 'warm-gold',
    label: 'อบอุ่นพรีเมียม (Gold)',
    ...BOOKEND_BASE_PALETTES['warm-gold'],
  },
  'blur-first-frame': {
    id: 'blur-first-frame',
    label: 'เบลอเฟรมแรกของคลิป',
    ...BOOKEND_BASE_PALETTES['blur-frame'],
  },
  'pure-black': {
    id: 'pure-black',
    label: 'ดำสนิท (Minimal)',
    ...BOOKEND_BASE_PALETTES['pure-black'],
  },
};

export interface IntroPresetDefinition {
  id: IntroTemplateId;
  label: string;
  shortDesc: string;
  defaults: Omit<IntroOptions, 'enabled' | 'logoPath' | 'logoName' | 'logoMediaUrl' | 'logoScale'>;
}

export const INTRO_PRESETS: Record<IntroTemplateId, IntroPresetDefinition> = {
  'clinic-opening': {
    id: 'clinic-opening',
    label: 'การ์ดเปิดคลินิก FORM',
    shortDesc: 'การ์ดเปิดหรู โลโก้ + หัวข้อ + เชื่อมละลายเข้าคลิปแรก',
    defaults: {
      mode: 'card',
      template: 'clinic-opening',
      backgroundStyle: 'clinic-emerald',
      durationSec: 2.5,
      transitionOut: 'fade',
      transitionDurationSec: 0.6,
      kicker: 'FORM MASSAGE • แพทย์แผนไทย',
      headline: 'ผ่อนคลายตรงจุด คืนสมดุลร่างกาย',
      subtitle: 'ดูแลอย่างเข้าใจโดยทีมผู้เชี่ยวชาญ',
    },
  },
  'cinematic-blur': {
    id: 'cinematic-blur',
    label: 'เบลอเฟรมแรกนุ่มนวล',
    shortDesc: 'พื้นหลังเบลอจากภาพแรกของคลิปแล้วค่อยๆ ชัดเข้าเนื้อหา',
    defaults: {
      mode: 'card',
      template: 'cinematic-blur',
      backgroundStyle: 'blur-first-frame',
      durationSec: 2.5,
      transitionOut: 'fade',
      transitionDurationSec: 0.7,
      kicker: 'FORM STUDIO',
      headline: 'หัวข้อคลิปของคุณ',
      subtitle: 'เริ่มต้นอย่างนุ่มนวลชวนติดตาม',
    },
  },
  'reels-hook': {
    id: 'reels-hook',
    label: 'Hook ซ้อนต้นคลิป (Reels)',
    shortDesc: 'ภาพคลิปเล่นทันทีที่ 0 วิ พร้อมป้ายหัวข้อซ้อน 2.5 วิแรก',
    defaults: {
      mode: 'overlay',
      template: 'reels-hook',
      backgroundStyle: 'dark-cinema',
      durationSec: 2.5,
      transitionOut: 'fade',
      transitionDurationSec: 0,
      kicker: 'เคล็ดลับสุขภาพ',
      headline: 'รู้หรือไม่? อาการปวดคอ บ่า ไหล่ แก้ได้ตรงจุด',
      subtitle: '',
    },
  },
  'minimal-clean': {
    id: 'minimal-clean',
    label: 'มินิมอลจอดำนุ่ม',
    shortDesc: 'เปิดเรื่องเรียบหรู สะอาดตา เฟดผ่านจอดำเข้าเนื้อหา',
    defaults: {
      mode: 'card',
      template: 'minimal-clean',
      backgroundStyle: 'pure-black',
      durationSec: 2.0,
      transitionOut: 'fadeblack',
      transitionDurationSec: 0.6,
      kicker: '',
      headline: 'FORM MASSAGE',
      subtitle: 'ศาสตร์แห่งการดูแลร่างกายอย่างยั่งยืน',
    },
  },
};

export function createDefaultIntro(template: IntroTemplateId = 'clinic-opening'): IntroOptions {
  const preset = INTRO_PRESETS[template] ?? INTRO_PRESETS['clinic-opening'];
  return {
    enabled: false,
    ...preset.defaults,
    logoScale: 0.2,
    textScale: 1.0,
  };
}

export type IntroLayoutPlan = BookendLayoutPlan;

export function getIntroLayoutPlan(
  aspect: AspectPreset,
  resolution: ResolutionTier,
  hasLogo: boolean,
  textScale = 1.0
): IntroLayoutPlan {
  return getBookendLayoutPlan(aspect, resolution, hasLogo, textScale);
}

/**
 * Generates an Advanced SubStation Alpha (.ass) script for rendering
 * Opening Title Cards and Reels/TikTok Title Overlays in FFmpeg with Thai shaping.
 */
export function generateIntroAssContent(
  intro: IntroOptions,
  aspect: AspectPreset,
  resolution: ResolutionTier,
  fontName = 'Tahoma',
  effectiveDurationSec?: number
): string {
  const rawDur = effectiveDurationSec ?? intro.durationSec;
  const dur = Math.max(0.8, Math.min(8, Number(rawDur) || 2.5));
  const hasLogo = Boolean(intro.logoPath) && intro.mode === 'card';
  const layout = getIntroLayoutPlan(aspect, resolution, hasLogo, intro.textScale ?? 1.0);
  const { width, height } = layout;
  const cx = Math.round(width / 2);
  const theme = INTRO_BG_THEMES[intro.backgroundStyle] ?? INTRO_BG_THEMES['clinic-emerald'];
  const header = buildBookendAssHeader(layout, theme, fontName);

  const marginH = Math.round(width * 0.08);
  const maxTitleChars = Math.max(
    10,
    Math.floor((width - marginH * 2) / (layout.titleFontSize * 0.52))
  );
  const maxSubChars = Math.max(
    14,
    Math.floor((width - marginH * 2) / (layout.subFontSize * 0.52))
  );

  const events: string[] = [];
  const endTs = formatAssTime(dur);
  const fadeInMs = Math.min(380, Math.round(dur * 180));
  const fadeOutMs = Math.min(460, Math.round(dur * 220));
  const slideShift = Math.round(height * 0.022);

  if (intro.mode === 'overlay') {
    // Upper-middle safe zone for Reels / TikTok / 16:9 so bottom subtitles stay clear
    let cursorY = Math.round(height * (aspect === '16:9' ? 0.32 : 0.28));

    if (intro.kicker.trim()) {
      const kickerText = `  ${escapeAss(intro.kicker.trim())}  `;
      events.push(
        `Dialogue: 0,0:00:00.04,${endTs},Badge,,0,0,0,,{\\an5\\fad(${fadeInMs},${fadeOutMs})\\move(${cx},${cursorY + slideShift},${cx},${cursorY},0,380)}${kickerText}`
      );
      cursorY += Math.round(layout.badgeFontSize * 2.35);
    }

    if (intro.headline.trim()) {
      const lines = wrapSubtitleText(intro.headline.trim(), maxTitleChars);
      const wrapped = lines.map(escapeAss).join('\\N');
      events.push(
        `Dialogue: 0,0:00:00.12,${endTs},OverlayTitle,,0,0,0,,{\\an5\\fad(${fadeInMs},${fadeOutMs})\\move(${cx},${cursorY + slideShift},${cx},${cursorY},0,420)}${wrapped}`
      );
      cursorY += Math.round(lines.length * layout.titleFontSize * 1.32 + layout.subFontSize * 1.0);
    }

    if (intro.subtitle.trim()) {
      const lines = wrapSubtitleText(intro.subtitle.trim(), maxSubChars);
      const wrapped = lines.map(escapeAss).join('\\N');
      events.push(
        `Dialogue: 0,0:00:00.22,${endTs},OverlaySub,,0,0,0,,{\\an5\\fad(${fadeInMs},${fadeOutMs})\\move(${cx},${cursorY + slideShift},${cx},${cursorY},0,420)}${wrapped}`
      );
    }
  } else {
    // Full-screen Intro Card
    let cursorY = hasLogo ? Math.round(height * 0.45) : Math.round(height * 0.39);

    if (intro.kicker.trim()) {
      const kickerText = `  ${escapeAss(intro.kicker.trim())}  `;
      events.push(
        `Dialogue: 0,0:00:00.05,${endTs},Badge,,0,0,0,,{\\an5\\fad(${fadeInMs},${fadeOutMs})\\move(${cx},${cursorY + slideShift},${cx},${cursorY},0,420)}${kickerText}`
      );
      cursorY += Math.round(layout.badgeFontSize * 2.45);
    }

    if (intro.headline.trim()) {
      const lines = wrapSubtitleText(intro.headline.trim(), maxTitleChars);
      const wrapped = lines.map(escapeAss).join('\\N');
      const styleName = intro.template === 'clinic-opening' ? 'AccentTitle' : 'Title';
      events.push(
        `Dialogue: 0,0:00:00.14,${endTs},${styleName},,0,0,0,,{\\an5\\fad(${fadeInMs},${fadeOutMs})\\move(${cx},${cursorY + slideShift},${cx},${cursorY},0,450)}${wrapped}`
      );
      cursorY += Math.round(lines.length * layout.titleFontSize * 1.3 + layout.subFontSize * 0.9);
    }

    if (intro.subtitle.trim()) {
      const lines = wrapSubtitleText(intro.subtitle.trim(), maxSubChars);
      const wrapped = lines.map(escapeAss).join('\\N');
      events.push(
        `Dialogue: 0,0:00:00.26,${endTs},Sub,,0,0,0,,{\\an5\\fad(${fadeInMs},${fadeOutMs})\\move(${cx},${cursorY + slideShift},${cx},${cursorY},0,450)}${wrapped}`
      );
    }
  }

  return '\uFEFF' + [...header, ...events, ''].join('\n');
}
