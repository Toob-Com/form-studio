import type { AspectPreset, ResolutionTier } from './types';
import { getAssFontSizeMultiplier, getTargetDimensions } from './subtitleUtils';

export type BookendPaletteId =
  | 'clinic-emerald'
  | 'dark-cinema'
  | 'warm-gold'
  | 'blur-frame'
  | 'pure-black';

export interface BookendThemePalette {
  id: string;
  label: string;
  ffmpegColor: string; // 0xRRGGBB
  cssBackground: string;
  accentHex: string; // #RRGGBB
  accentAss: string; // &H00BBGGRR
  badgeBgAss: string; // &HAABBGGRR
  subtitleAss: string; // &H00BBGGRR
  contactAss: string; // &H00BBGGRR
}

export const BOOKEND_BASE_PALETTES: Record<BookendPaletteId, Omit<BookendThemePalette, 'id' | 'label'>> = {
  'clinic-emerald': {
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
    ffmpegColor: '0x1A140E',
    cssBackground:
      'radial-gradient(circle at 50% 28%, #342516 0%, #1a140e 60%, #0c0906 100%)',
    accentHex: '#f5c97a',
    accentAss: '&H007AC9F5',
    badgeBgAss: '&H25243A57',
    subtitleAss: '&H00EFE5D4',
    contactAss: '&H00C8B69B',
  },
  'blur-frame': {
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
    ffmpegColor: '0x050608',
    cssBackground: '#050608',
    accentHex: '#e2e8f0',
    accentAss: '&H00F0E8E2',
    badgeBgAss: '&H35242730',
    subtitleAss: '&H00CBD5E1',
    contactAss: '&H0094A3B8',
  },
};

export interface BookendLayoutPlan {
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

export function getBookendLayoutPlan(
  aspect: AspectPreset,
  resolution: ResolutionTier,
  hasLogo: boolean,
  textScale = 1.0
): BookendLayoutPlan {
  const { width, height } = getTargetDimensions(aspect, resolution);
  const shortSide = Math.min(width, height);
  const clampedTextScale = Math.max(
    0.7,
    Math.min(2.0, Number.isFinite(textScale) ? textScale : 1.0)
  );
  const scale = (shortSide / 720) * clampedTextScale;

  return {
    width,
    height,
    hasLogo,
    logoCenterYRatio: aspect === '16:9' ? 0.24 : 0.27,
    titleFontSize: Math.round(58 * scale),
    subFontSize: Math.round(34 * scale),
    badgeFontSize: Math.round(30 * scale),
    contactFontSize: Math.round(28 * scale),
    creditFontSize: Math.round(36 * scale),
  };
}

export function formatAssTime(sec: number): string {
  const clamped = Math.max(0, sec);
  const h = Math.floor(clamped / 3600);
  const m = Math.floor((clamped % 3600) / 60);
  const s = Math.floor(clamped % 60);
  const cs = Math.min(99, Math.round((clamped - Math.floor(clamped)) * 100));
  const p = (n: number) => String(n).padStart(2, '0');
  return `${h}:${p(m)}:${p(s)}.${p(cs)}`;
}

export function escapeAss(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/\{/g, '\\{').replace(/\}/g, '\\}');
}

export function buildBookendAssHeader(
  layout: BookendLayoutPlan,
  theme: BookendThemePalette,
  fontName: string
): string[] {
  const { width, height } = layout;
  const safeFont = fontName.replace(/[,:\r\n]/g, '').trim() || 'Tahoma';
  const assMult = getAssFontSizeMultiplier(safeFont);
  const scaleFs = (px: number) => Math.round(px * assMult);
  const marginH = Math.round(width * 0.08);

  return [
    '[Script Info]',
    'ScriptType: v4.00+',
    `PlayResX: ${width}`,
    `PlayResY: ${height}`,
    'WrapStyle: 0',
    'ScaledBorderAndShadow: yes',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    `Style: Title,${safeFont},${scaleFs(layout.titleFontSize)},&H00FFFFFF,&H000000FF,&H80000000,&H64000000,1,0,0,0,100,100,1,0,1,2,2,5,${marginH},${marginH},20,1`,
    `Style: AccentTitle,${safeFont},${scaleFs(layout.titleFontSize)},${theme.accentAss},&H000000FF,&H80000000,&H64000000,1,0,0,0,100,100,1,0,1,2,2,5,${marginH},${marginH},20,1`,
    `Style: OverlayTitle,${safeFont},${scaleFs(layout.titleFontSize * 0.96)},&H00FFFFFF,&H000000FF,&H45000000,&H78000000,1,0,0,0,100,100,0,0,3,16,0,5,${marginH},${marginH},20,1`,
    `Style: Sub,${safeFont},${scaleFs(layout.subFontSize)},${theme.subtitleAss},&H000000FF,&H70000000,&H50000000,0,0,0,0,100,100,0,0,1,1,1,5,${marginH},${marginH},20,1`,
    `Style: OverlaySub,${safeFont},${scaleFs(layout.subFontSize * 0.96)},&H00F8FAFC,&H000000FF,&H55000000,&H66000000,0,0,0,0,100,100,0,0,3,12,0,5,${marginH},${marginH},20,1`,
    `Style: Badge,${safeFont},${scaleFs(layout.badgeFontSize)},${theme.accentAss},&H000000FF,${theme.badgeBgAss},${theme.badgeBgAss},1,0,0,0,100,100,0,0,3,14,0,5,${marginH},${marginH},20,1`,
    `Style: Contact,${safeFont},${scaleFs(layout.contactFontSize)},${theme.contactAss},&H000000FF,&H60000000,&H40000000,0,0,0,0,100,100,0,0,1,1,1,5,${marginH},${marginH},20,1`,
    `Style: CreditHead,${safeFont},${scaleFs(layout.creditFontSize * 0.88)},${theme.accentAss},&H000000FF,&H70000000,&H40000000,1,0,0,0,100,100,1,0,1,1,1,5,${marginH},${marginH},20,1`,
    `Style: CreditLine,${safeFont},${scaleFs(layout.creditFontSize)},&H00FFFFFF,&H000000FF,&H70000000,&H40000000,0,0,0,0,100,100,0,0,1,1,1,5,${marginH},${marginH},20,1`,
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ];
}
