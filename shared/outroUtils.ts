import type {
  AspectPreset,
  OutroBackgroundStyle,
  OutroOptions,
  OutroTemplateId,
  ProjectFadeOptions,
  ResolutionTier,
} from './types';
import { getTargetDimensions, wrapSubtitleText } from './subtitleUtils';

export const DEFAULT_FADE_OPTIONS: ProjectFadeOptions = {
  videoFadeInSec: 0,
  videoFadeOutSec: 0.5,
  clipAudioFadeInSec: 0.25,
  clipAudioFadeOutSec: 0.8,
};

export interface OutroThemePalette {
  id: OutroBackgroundStyle;
  label: string;
  ffmpegColor: string; // 0xRRGGBB
  cssBackground: string;
  accentHex: string; // #RRGGBB
  accentAss: string; // &H00BBGGRR
  badgeBgAss: string; // &HAABBGGRR
  subtitleAss: string; // &H00BBGGRR
  contactAss: string; // &H00BBGGRR
}

export const OUTRO_BG_THEMES: Record<OutroBackgroundStyle, OutroThemePalette> = {
  'clinic-emerald': {
    id: 'clinic-emerald',
    label: 'เขียวมรกต FORM TTM',
    ffmpegColor: '0x0B1E1B',
    cssBackground:
      'radial-gradient(circle at 50% 28%, #153c34 0%, #0b1e1b 58%, #06110f 100%)',
    accentHex: '#e5c479',
    accentAss: '&H0079C4E5',
    badgeBgAss: '&H20345E4F',
    subtitleAss: '&H00DCEBE7',
    contactAss: '&H00A8C8BF',
  },
  'dark-cinema': {
    id: 'dark-cinema',
    label: 'ดำโรงหนัง (Cinema)',
    ffmpegColor: '0x0C111D',
    cssBackground:
      'radial-gradient(circle at 50% 30%, #1b2842 0%, #0c111d 60%, #05070d 100%)',
    accentHex: '#38bdf8',
    accentAss: '&H00F8BD38',
    badgeBgAss: '&H2564421B',
    subtitleAss: '&H00E8EEF7',
    contactAss: '&H00B5C4DB',
  },
  'warm-gold': {
    id: 'warm-gold',
    label: 'อบอุ่นพรีเมียม (Gold)',
    ffmpegColor: '0x1A140E',
    cssBackground:
      'radial-gradient(circle at 50% 28%, #342516 0%, #1a140e 60%, #0c0906 100%)',
    accentHex: '#f5c97a',
    accentAss: '&H007AC9F5',
    badgeBgAss: '&H25243A57',
    subtitleAss: '&H00EFE5D4',
    contactAss: '&H00C8B69B',
  },
  'blur-last-frame': {
    id: 'blur-last-frame',
    label: 'เบลอเฟรมสุดท้าย',
    ffmpegColor: '0x0A0C10',
    cssBackground:
      'linear-gradient(180deg, rgba(8,10,15,0.58) 0%, rgba(8,10,15,0.78) 100%)',
    accentHex: '#f8fafc',
    accentAss: '&H00FCFAF8',
    badgeBgAss: '&H3520242C',
    subtitleAss: '&H00E2E8F0',
    contactAss: '&H00CBD5E1',
  },
  'pure-black': {
    id: 'pure-black',
    label: 'ดำสนิท (Minimal)',
    ffmpegColor: '0x050608',
    cssBackground: '#050608',
    accentHex: '#e2e8f0',
    accentAss: '&H00F0E8E2',
    badgeBgAss: '&H35242730',
    subtitleAss: '&H00CBD5E1',
    contactAss: '&H0094A3B8',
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
      subtitle: 'คลินิกการแพทย์แผนไทย • ดูแลสมดุลร่างกายอย่างตรงจุด',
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
  };
}

function formatAssTime(sec: number): string {
  const clamped = Math.max(0, sec);
  const h = Math.floor(clamped / 3600);
  const m = Math.floor((clamped % 3600) / 60);
  const s = Math.floor(clamped % 60);
  const cs = Math.min(99, Math.round((clamped - Math.floor(clamped)) * 100));
  const p = (n: number) => String(n).padStart(2, '0');
  return `${h}:${p(m)}:${p(s)}.${p(cs)}`;
}

function escapeAss(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/\{/g, '\\{').replace(/\}/g, '\\}');
}

export interface OutroLayoutPlan {
  width: number;
  height: number;
  hasLogo: boolean;
  logoCenterYRatio: number;
  titleFontSize: number;
  subFontSize: number;
  badgeFontSize: number;
  contactFontSize: number;
  creditFontSize: number;
}

export function getOutroLayoutPlan(
  aspect: AspectPreset,
  resolution: ResolutionTier,
  hasLogo: boolean
): OutroLayoutPlan {
  const { width, height } = getTargetDimensions(aspect, resolution);
  const shortSide = Math.min(width, height);
  const scale = shortSide / 720;

  return {
    width,
    height,
    hasLogo,
    logoCenterYRatio: aspect === '16:9' ? 0.24 : 0.27,
    titleFontSize: Math.round(46 * scale),
    subFontSize: Math.round(25 * scale),
    badgeFontSize: Math.round(23 * scale),
    contactFontSize: Math.round(21 * scale),
    creditFontSize: Math.round(26 * scale),
  };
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
  const layout = getOutroLayoutPlan(aspect, resolution, hasLogo);
  const { width, height } = layout;
  const cx = Math.round(width / 2);
  const theme = OUTRO_BG_THEMES[outro.backgroundStyle] ?? OUTRO_BG_THEMES['clinic-emerald'];
  const safeFont = fontName.replace(/[,:\r\n]/g, '').trim() || 'Tahoma';
  const marginH = Math.round(width * 0.08);
  const maxTitleChars = Math.max(10, Math.floor((width - marginH * 2) / (layout.titleFontSize * 0.52)));
  const maxSubChars = Math.max(14, Math.floor((width - marginH * 2) / (layout.subFontSize * 0.52)));
  const maxContactChars = Math.max(16, Math.floor((width - marginH * 2) / (layout.contactFontSize * 0.5)));

  const header = [
    '[Script Info]',
    'ScriptType: v4.00+',
    `PlayResX: ${width}`,
    `PlayResY: ${height}`,
    'WrapStyle: 0',
    'ScaledBorderAndShadow: yes',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    `Style: Title,${safeFont},${layout.titleFontSize},&H00FFFFFF,&H000000FF,&H80000000,&H64000000,1,0,0,0,100,100,1,0,1,2,2,5,${marginH},${marginH},20,1`,
    `Style: AccentTitle,${safeFont},${layout.titleFontSize},${theme.accentAss},&H000000FF,&H80000000,&H64000000,1,0,0,0,100,100,1,0,1,2,2,5,${marginH},${marginH},20,1`,
    `Style: Sub,${safeFont},${layout.subFontSize},${theme.subtitleAss},&H000000FF,&H70000000,&H50000000,0,0,0,0,100,100,0,0,1,1,1,5,${marginH},${marginH},20,1`,
    `Style: Badge,${safeFont},${layout.badgeFontSize},${theme.accentAss},&H000000FF,${theme.badgeBgAss},${theme.badgeBgAss},1,0,0,0,100,100,0,0,3,14,0,5,${marginH},${marginH},20,1`,
    `Style: Contact,${safeFont},${layout.contactFontSize},${theme.contactAss},&H000000FF,&H60000000,&H40000000,0,0,0,0,100,100,0,0,1,1,1,5,${marginH},${marginH},20,1`,
    `Style: CreditHead,${safeFont},${Math.round(layout.creditFontSize * 0.88)},${theme.accentAss},&H000000FF,&H70000000,&H40000000,1,0,0,0,100,100,1,0,1,1,1,5,${marginH},${marginH},20,1`,
    `Style: CreditLine,${safeFont},${layout.creditFontSize},&H00FFFFFF,&H000000FF,&H70000000,&H40000000,0,0,0,0,100,100,0,0,1,1,1,5,${marginH},${marginH},20,1`,
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ];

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
