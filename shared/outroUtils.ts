import type {
  AspectPreset,
  OutroBackgroundStyle,
  OutroOptions,
  OutroTemplateId,
  ProjectFadeOptions,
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

export const DEFAULT_FADE_OPTIONS: ProjectFadeOptions = {
  videoFadeInSec: 0,
  videoFadeOutSec: 0.5,
  clipAudioFadeInSec: 0.25,
  clipAudioFadeOutSec: 0.8,
};

export interface OutroThemePalette extends BookendThemePalette {
  id: OutroBackgroundStyle;
}

export const OUTRO_BG_THEMES: Record<OutroBackgroundStyle, OutroThemePalette> = {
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
  'blur-last-frame': {
    id: 'blur-last-frame',
    label: 'เบลอเฟรมสุดท้าย',
    ...BOOKEND_BASE_PALETTES['blur-frame'],
  },
  'pure-black': {
    id: 'pure-black',
    label: 'ดำสนิท (Minimal)',
    ...BOOKEND_BASE_PALETTES['pure-black'],
  },
};

export interface OutroPresetDefinition {
  id: OutroTemplateId;
  label: string;
  shortDesc: string;
  defaults: Omit<OutroOptions, 'enabled' | 'logoPath' | 'logoName' | 'logoMediaUrl' | 'logoScale'>;
}

export const OUTRO_PRESETS: Record<OutroTemplateId, OutroPresetDefinition> = {
  'brand-clinic': {
    id: 'brand-clinic',
    label: 'แบรนด์คลินิก FORM TTM',
    shortDesc: 'โลโก้ + ชื่อคลินิก + ข้อความจองคิว + เว็บ/LINE',
    defaults: {
      template: 'brand-clinic',
      backgroundStyle: 'clinic-emerald',
      durationSec: 3.5,
      transitionIn: 'fade',
      transitionDurationSec: 0.6,
      headline: 'FORM MASSAGE',
      subtitle: 'ฟอร์ม นวดเพื่อสุขภาพ • ดูแลสมดุลร่างกายอย่างตรงจุด',
      ctaBadge: 'จองคิวตรวจ / ปรึกษาแพทย์แผนไทย',
      contactLine: 'www.form-ttm.com  •  LINE @165nlhqz',
      creditsBody: '',
    },
  },
  'social-cta': {
    id: 'social-cta',
    label: 'Social CTA ปิดท้าย',
    shortDesc: 'ชวนกดหัวใจ กดติดตาม พร้อมชื่อช่องโซเชียล',
    defaults: {
      template: 'social-cta',
      backgroundStyle: 'dark-cinema',
      durationSec: 3.0,
      transitionIn: 'fade',
      transitionDurationSec: 0.5,
      headline: 'ขอบคุณที่รับชม',
      subtitle: 'กดหัวใจ กดแชร์ และติดตามเคล็ดลับดูแลสุขภาพดีๆ',
      ctaBadge: 'กดติดตามไว้เลย!',
      contactLine: '@165nlhqz  •  TikTok • IG • Facebook',
      creditsBody: '',
    },
  },
  'rolling-credits': {
    id: 'rolling-credits',
    label: 'เครดิตเลื่อนขึ้น (Rolling)',
    shortDesc: 'ตัวอักษรเครดิตค่อยๆ เลื่อนขึ้นแบบภาพยนตร์',
    defaults: {
      template: 'rolling-credits',
      backgroundStyle: 'pure-black',
      durationSec: 6.0,
      transitionIn: 'fadeblack',
      transitionDurationSec: 0.7,
      headline: 'FORM TTM',
      subtitle: '',
      ctaBadge: '',
      contactLine: 'www.form-ttm.com',
      creditsBody: [
        'อำนวยการผลิต',
        'FORM MASSAGE',
        '',
        'ถ่ายทำและตัดต่อ',
        'ทีมคอนเทนต์ FORM Studio',
        '',
        'ที่ปรึกษาด้านการแพทย์แผนไทย',
        'คณะแพทย์แผนไทย FORM TTM',
        '',
        'จองคิวและสอบถามเพิ่มเติม',
        'www.form-ttm.com',
        '',
        'ขอบคุณที่รับชม',
      ].join('\n'),
    },
  },
  'minimal-fade': {
    id: 'minimal-fade',
    label: 'Minimal จอดำนุ่ม',
    shortDesc: 'ปิดท้ายเรียบหรู เบลอเฟรมสุดท้ายพร้อมข้อความสั้น',
    defaults: {
      template: 'minimal-fade',
      backgroundStyle: 'blur-last-frame',
      durationSec: 2.5,
      transitionIn: 'fade',
      transitionDurationSec: 0.6,
      headline: 'FORM MASSAGE',
      subtitle: 'ดูแลด้วยศาสตร์แพทย์แผนไทย',
      ctaBadge: '',
      contactLine: 'www.form-ttm.com',
      creditsBody: '',
    },
  },
};

export function createDefaultOutro(template: OutroTemplateId = 'brand-clinic'): OutroOptions {
  const preset = OUTRO_PRESETS[template] ?? OUTRO_PRESETS['brand-clinic'];
  return {
    enabled: false,
    ...preset.defaults,
    logoScale: 0.24,
    textScale: 1.0,
  };
}

export type OutroLayoutPlan = BookendLayoutPlan;

export function getOutroLayoutPlan(
  aspect: AspectPreset,
  resolution: ResolutionTier,
  hasLogo: boolean,
  textScale = 1.0
): OutroLayoutPlan {
  return getBookendLayoutPlan(aspect, resolution, hasLogo, textScale);
}

/**
 * Generates an Advanced SubStation Alpha (.ass) script for rendering CapCut-style
 * Outro Cards and Rolling End Credits directly in FFmpeg with full Thai shaping.
 */
export function generateOutroAssContent(
  outro: OutroOptions,
  aspect: AspectPreset,
  resolution: ResolutionTier,
  fontName = 'Tahoma'
): string {
  const dur = Math.max(1.5, Math.min(12, outro.durationSec || 3.5));
  const hasLogo = Boolean(outro.logoPath);
  const layout = getOutroLayoutPlan(aspect, resolution, hasLogo, outro.textScale ?? 1.0);
  const { width, height } = layout;
  const cx = Math.round(width / 2);
  const theme = OUTRO_BG_THEMES[outro.backgroundStyle] ?? OUTRO_BG_THEMES['clinic-emerald'];
  const marginH = Math.round(width * 0.08);
  const maxTitleChars = Math.max(10, Math.floor((width - marginH * 2) / (layout.titleFontSize * 0.52)));
  const maxSubChars = Math.max(14, Math.floor((width - marginH * 2) / (layout.subFontSize * 0.52)));
  const maxContactChars = Math.max(16, Math.floor((width - marginH * 2) / (layout.contactFontSize * 0.5)));
  const header = buildBookendAssHeader(layout, theme, fontName);

  const events: string[] = [];
  const endTs = formatAssTime(dur);

  if (outro.template === 'rolling-credits') {
    const rawLines = (outro.creditsBody || '').replace(/\r\n/g, '\n').split('\n');
    const items: Array<{ text: string; isRoleHeader: boolean }> = [];

    if (outro.headline.trim()) {
      items.push({ text: outro.headline.trim(), isRoleHeader: true });
      items.push({ text: '', isRoleHeader: false });
    }

    const maxCreditChars = Math.max(
      14,
      Math.floor((width - marginH * 2) / (layout.creditFontSize * 0.52))
    );

    for (let i = 0; i < rawLines.length; i++) {
      const line = rawLines[i].trim();
      if (!line) {
        items.push({ text: '', isRoleHeader: false });
        continue;
      }
      const prevBlank = i === 0 || !rawLines[i - 1].trim();
      const nextNonBlank = i + 1 < rawLines.length && Boolean(rawLines[i + 1].trim());
      const isRoleHeader = prevBlank && nextNonBlank;
      const wrapped = wrapSubtitleText(line, maxCreditChars);
      for (const wl of wrapped) {
        items.push({ text: wl, isRoleHeader });
      }
    }

    if (outro.contactLine.trim()) {
      items.push({ text: '', isRoleHeader: false });
      items.push({ text: outro.contactLine.trim(), isRoleHeader: true });
    }

    const lineStep = Math.round(layout.creditFontSize * 1.65);
    const totalBlockH = Math.max(lineStep, items.length * lineStep);
    const durMs = Math.round(dur * 1000);
    const startBaseY = height + Math.round(lineStep * 1.2);
    const travelPx = height + totalBlockH + Math.round(lineStep * 2.4);

    items.forEach((item, idx) => {
      if (!item.text) return;
      const offsetY = idx * lineStep;
      const yStart = startBaseY + offsetY;
      const yEnd = yStart - travelPx;
      const styleName = item.isRoleHeader ? 'CreditHead' : 'CreditLine';
      events.push(
        `Dialogue: 0,0:00:00.00,${endTs},${styleName},,0,0,0,,{\\an5\\fad(450,450)\\move(${cx},${yStart},${cx},${yEnd},0,${durMs})}${escapeAss(item.text)}`
      );
    });
  } else {
    // Card-based templates: brand-clinic, social-cta, minimal-fade
    const fadeOutMs = Math.min(500, Math.round(dur * 220));
    const slideShift = Math.round(height * 0.022);
    const baseY = hasLogo ? Math.round(height * 0.48) : Math.round(height * 0.42);

    let cursorY = baseY;

    if (outro.headline.trim()) {
      const lines = wrapSubtitleText(outro.headline.trim(), maxTitleChars);
      const wrapped = lines.map(escapeAss).join('\\N');
      const styleName = outro.template === 'brand-clinic' ? 'AccentTitle' : 'Title';
      events.push(
        `Dialogue: 0,0:00:00.05,${endTs},${styleName},,0,0,0,,{\\an5\\fad(420,${fadeOutMs})\\move(${cx},${cursorY + slideShift},${cx},${cursorY},0,480)}${wrapped}`
      );
      cursorY += Math.round(lines.length * layout.titleFontSize * 1.28 + layout.subFontSize * 0.85);
    }

    if (outro.subtitle.trim()) {
      const lines = wrapSubtitleText(outro.subtitle.trim(), maxSubChars);
      const wrapped = lines.map(escapeAss).join('\\N');
      events.push(
        `Dialogue: 0,0:00:00.18,${endTs},Sub,,0,0,0,,{\\an5\\fad(420,${fadeOutMs})\\move(${cx},${cursorY + slideShift},${cx},${cursorY},0,480)}${wrapped}`
      );
      cursorY += Math.round(lines.length * layout.subFontSize * 1.45 + layout.badgeFontSize * 1.25);
    }

    if (outro.ctaBadge.trim() && outro.template !== 'minimal-fade') {
      const badgeText = `  ${escapeAss(outro.ctaBadge.trim())}  `;
      events.push(
        `Dialogue: 0,0:00:00.32,${endTs},Badge,,0,0,0,,{\\an5\\fad(380,${fadeOutMs})\\move(${cx},${cursorY + slideShift},${cx},${cursorY},0,450)}${badgeText}`
      );
      cursorY += Math.round(layout.badgeFontSize * 2.5);
    }

    if (outro.contactLine.trim()) {
      const lines = wrapSubtitleText(outro.contactLine.trim(), maxContactChars);
      const wrapped = lines.map(escapeAss).join('\\N');
      const contactY = Math.min(Math.round(height * 0.86), Math.max(cursorY + 10, Math.round(height * 0.72)));
      events.push(
        `Dialogue: 0,0:00:00.42,${endTs},Contact,,0,0,0,,{\\an5\\fad(420,${fadeOutMs})\\move(${cx},${contactY + slideShift},${cx},${contactY},0,460)}${wrapped}`
      );
    }
  }

  return '\uFEFF' + [...header, ...events, ''].join('\n');
}
