import type {
  AspectPreset,
  ResolutionTier,
  SubtitleCue,
  SubtitlePosition,
  SubtitleStylePreset,
  TextOverlay,
  TextOverlayPosition,
  TextOverlayStyle,
} from './types';

export interface SubtitleStyleDefinition {
  id: SubtitleStylePreset;
  label: string;
  assPrimary: string;
  assOutline: string;
  assBack: string;
  assBorderStyle: 1 | 3;
  assOutlineScale: number;
  assShadow: number;
  cssColor: string;
  cssBackground: string;
  cssTextShadow: string;
  cssPadding: string;
  cssBorderRadius: string;
}

export const SUBTITLE_STYLE_PRESETS: Record<SubtitleStylePreset, SubtitleStyleDefinition> = {
  classic: {
    id: 'classic',
    label: 'คลาสสิกขอบดำ',
    assPrimary: '&H00FFFFFF',
    assOutline: '&H00000000',
    assBack: '&H96000000',
    assBorderStyle: 1,
    assOutlineScale: 0.08,
    assShadow: 1,
    cssColor: '#ffffff',
    cssBackground: 'transparent',
    cssTextShadow: '0 2px 4px rgba(0,0,0,0.95), -1px -1px 0 #000, 1px -1px 0 #000, -1px 1px 0 #000, 1px 1px 0 #000',
    cssPadding: '0',
    cssBorderRadius: '0',
  },
  'box-dark': {
    id: 'box-dark',
    label: 'กล่องดำโปร่งแสง',
    assPrimary: '&H00FFFFFF',
    assOutline: '&H45000000',
    assBack: '&H45000000',
    assBorderStyle: 3,
    assOutlineScale: 0.24,
    assShadow: 0,
    cssColor: '#ffffff',
    cssBackground: 'rgba(10, 14, 22, 0.76)',
    cssTextShadow: '0 1px 2px rgba(0,0,0,0.5)',
    cssPadding: '0.18em 0.45em',
    cssBorderRadius: '0.25em',
  },
  'tiktok-yellow': {
    id: 'tiktok-yellow',
    label: 'TikTok เหลืองเด่น',
    assPrimary: '&H0026E5FF',
    assOutline: '&H00000000',
    assBack: '&H80000000',
    assBorderStyle: 1,
    assOutlineScale: 0.11,
    assShadow: 2,
    cssColor: '#ffe526',
    cssBackground: 'transparent',
    cssTextShadow: '0 2px 6px rgba(0,0,0,0.95), -2px -2px 0 #000, 2px -2px 0 #000, -2px 2px 0 #000, 2px 2px 0 #000',
    cssPadding: '0',
    cssBorderRadius: '0',
  },
  'clinic-emerald': {
    id: 'clinic-emerald',
    label: 'คลินิกมรกต FORM',
    assPrimary: '&H0079C4E5',
    assOutline: '&H221B1E0B',
    assBack: '&H221B1E0B',
    assBorderStyle: 3,
    assOutlineScale: 0.26,
    assShadow: 0,
    cssColor: '#e5c479',
    cssBackground: 'rgba(11, 30, 27, 0.86)',
    cssTextShadow: '0 1px 2px rgba(0,0,0,0.6)',
    cssPadding: '0.18em 0.48em',
    cssBorderRadius: '0.28em',
  },
  'minimal-shadow': {
    id: 'minimal-shadow',
    label: 'มินิมอลเงาบาง',
    assPrimary: '&H00FFFFFF',
    assOutline: '&H66000000',
    assBack: '&H00000000',
    assBorderStyle: 1,
    assOutlineScale: 0.04,
    assShadow: 2,
    cssColor: '#f8fafc',
    cssBackground: 'transparent',
    cssTextShadow: '0 2px 10px rgba(0,0,0,0.9), 0 1px 3px rgba(0,0,0,0.85)',
    cssPadding: '0',
    cssBorderRadius: '0',
  },
};

export interface SubtitleLayoutMetrics {
  targetWidth: number;
  targetHeight: number;
  pixelFontSize: number;
  marginH: number;
  marginV: number;
  maxCharsPerLine: number;
  maxRecommendedLines: number;
}

export interface SubtitleCueAnalysis {
  wrappedLines: string[];
  lineCount: number;
  charCount: number;
  durationSec: number;
  charsPerSec: number;
  status: 'ok' | 'warn';
  warnings: string[];
}

export function getTargetDimensions(
  aspect: AspectPreset,
  resolution: ResolutionTier
): { width: number; height: number } {
  const table: Record<AspectPreset, Record<ResolutionTier, { width: number; height: number }>> = {
    '16:9': {
      '720p': { width: 1280, height: 720 },
      '1080p': { width: 1920, height: 1080 },
      '4k': { width: 3840, height: 2160 },
    },
    '9:16': {
      '720p': { width: 720, height: 1280 },
      '1080p': { width: 1080, height: 1920 },
      '4k': { width: 2160, height: 3840 },
    },
    '1:1': {
      '720p': { width: 720, height: 720 },
      '1080p': { width: 1080, height: 1080 },
      '4k': { width: 2160, height: 2160 },
    },
    '4:5': {
      '720p': { width: 720, height: 900 },
      '1080p': { width: 1080, height: 1350 },
      '4k': { width: 2160, height: 2700 },
    },
  };
  return table[aspect][resolution];
}

/**
 * libass (VSFilter-compatible) scales ASS Fontsize against OS/2 WinAscent + WinDescent
 * rather than CSS's em-square (unitsPerEm). For Thai fonts with tall vowel/tone headroom
 * (e.g. Sarabun-Bold: 1853/1000 = 1.853), passing raw CSS pixel size makes exported text
 * render ~45% smaller than the HTML preview. This multiplier calibrates ASS output to match
 * the HTML/CSS preview 1:1.
 */
export function getAssFontSizeMultiplier(fontName: string): number {
  const f = fontName.trim().toLowerCase();
  if (f.includes('sarabun')) return 1.8;
  if (f.includes('noto')) return 1.6;
  if (f.includes('tahoma')) return 1.35;
  return 1.6;
}

export function getSubtitleMetrics(
  aspect: AspectPreset,
  resolution: ResolutionTier,
  fontSizeSetting: number
): SubtitleLayoutMetrics {
  const { width, height } = getTargetDimensions(aspect, resolution);
  const shortSide = Math.min(width, height);
  const scaleFactor = shortSide / 720;
  const clampedSetting = Math.max(14, Math.min(64, fontSizeSetting || 24));
  const pixelFontSize = Math.round(clampedSetting * 1.4 * scaleFactor);

  const marginH = Math.round(width * 0.065);
  const marginV =
    aspect === '9:16'
      ? Math.round(height * 0.115)
      : aspect === '4:5'
        ? Math.round(height * 0.08)
        : Math.round(height * 0.06);

  const usableWidth = Math.max(120, width - marginH * 2);
  // Count base display glyphs (ignoring zero-width combining Thai vowels/tone marks)
  const approxGlyphWidth = pixelFontSize * 0.54;
  const maxCharsPerLine = Math.max(10, Math.floor(usableWidth / approxGlyphWidth));

  return {
    targetWidth: width,
    targetHeight: height,
    pixelFontSize,
    marginH,
    marginV,
    maxCharsPerLine,
    maxRecommendedLines: aspect === '9:16' ? 2 : 2,
  };
}

/**
 * Counts visible horizontal character cells (excluding Thai combining marks above/below).
 */
export function countVisualWidthUnits(text: string): number {
  let units = 0;
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    // Thai combining characters (Sara I/Ii/Ue/Uee, Mai Han-Akat, tone marks, etc.)
    if (
      code === 0x0e31 ||
      (code >= 0x0e34 && code <= 0x0e3a) ||
      (code >= 0x0e47 && code <= 0x0e4e)
    ) {
      continue;
    }
    units += code <= 0x007f ? 0.85 : 1.0;
  }
  return units;
}

function segmentWords(paragraph: string): string[] {
  const IntlAny = Intl as unknown as {
    Segmenter?: new (
      locale: string,
      options: { granularity: 'word' | 'grapheme' }
    ) => { segment: (input: string) => Iterable<{ segment: string }> };
  };
  if (typeof IntlAny.Segmenter === 'function') {
    const segmenter = new IntlAny.Segmenter('th', { granularity: 'word' });
    return Array.from(segmenter.segment(paragraph), (s) => s.segment);
  }
  return paragraph.split(/(\s+)/);
}

function splitLongTokenByGraphemes(token: string, maxUnits: number): string[] {
  const IntlAny = Intl as unknown as {
    Segmenter?: new (
      locale: string,
      options: { granularity: 'grapheme' }
    ) => { segment: (input: string) => Iterable<{ segment: string }> };
  };
  const graphemes =
    typeof IntlAny.Segmenter === 'function'
      ? Array.from(new IntlAny.Segmenter('th', { granularity: 'grapheme' }).segment(token), (s) => s.segment)
      : Array.from(token);

  const chunks: string[] = [];
  let current = '';
  for (const g of graphemes) {
    if (current.length > 0 && countVisualWidthUnits(current + g) > maxUnits) {
      chunks.push(current);
      current = g;
    } else {
      current += g;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

/**
 * Wraps Thai/English subtitle text at word boundaries so lines fit inside the frame width.
 */
export function wrapSubtitleText(text: string, maxCharsPerLine: number): string[] {
  const normalized = text.replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];

  const paragraphs = normalized.split('\n');
  const lines: string[] = [];

  for (const para of paragraphs) {
    const trimmedPara = para.trim();
    if (!trimmedPara) continue;

    const tokens = segmentWords(trimmedPara);
    let currentLine = '';

    for (const token of tokens) {
      const candidate = currentLine + token;
      if (countVisualWidthUnits(candidate.trimEnd()) <= maxCharsPerLine) {
        currentLine = candidate;
        continue;
      }

      if (currentLine.trim().length > 0) {
        lines.push(currentLine.trim());
        currentLine = '';
      }

      const trimmedToken = token.trimStart();
      if (!trimmedToken) continue;

      if (countVisualWidthUnits(trimmedToken) > maxCharsPerLine) {
        const parts = splitLongTokenByGraphemes(trimmedToken, maxCharsPerLine);
        for (let i = 0; i < parts.length - 1; i++) {
          lines.push(parts[i]);
        }
        currentLine = parts[parts.length - 1];
      } else {
        currentLine = trimmedToken;
      }
    }

    if (currentLine.trim().length > 0) {
      lines.push(currentLine.trim());
    }
  }

  return lines;
}

export function analyzeSubtitleCue(
  cue: SubtitleCue,
  aspect: AspectPreset,
  resolution: ResolutionTier,
  fontSizeSetting: number,
  totalTimelineSec?: number
): SubtitleCueAnalysis {
  const metrics = getSubtitleMetrics(aspect, resolution, fontSizeSetting);
  const wrappedLines = wrapSubtitleText(cue.text, metrics.maxCharsPerLine);
  const lineCount = wrappedLines.length;
  const charCount = Math.round(countVisualWidthUnits(cue.text.trim()));
  const durationSec = Math.max(0, Number((cue.endSec - cue.startSec).toFixed(2)));
  const charsPerSec = durationSec > 0 ? Number((charCount / durationSec).toFixed(1)) : 999;

  const warnings: string[] = [];
  if (cue.endSec <= cue.startSec) {
    warnings.push('เวลาจบต้องมากกว่าเวลาเริ่ม');
  } else if (durationSec < 0.8) {
    warnings.push(`ระยะเวลาสั้นมาก (${durationSec}s) อาจอ่านไม่ทัน`);
  }

  if (lineCount > 3) {
    warnings.push(`ข้อความยาวมาก (${lineCount} บรรทัด) แนะนำแบ่งเป็นหลายช่วงหรือลดขนาดตัวอักษร`);
  } else if (lineCount > metrics.maxRecommendedLines) {
    warnings.push(`ข้อความยาว ${lineCount} บรรทัด (แนะนำไม่เกิน ${metrics.maxRecommendedLines} บรรทัดต่อช่วง)`);
  }

  if (charsPerSec > 20 && charCount > 10) {
    warnings.push(`ความเร็วในการอ่านสูง (${charsPerSec} ตัว/วิ) แนะนำยืดเวลาแสดงหรือย่อข้อความ`);
  }

  if (typeof totalTimelineSec === 'number' && totalTimelineSec > 0 && cue.startSec >= totalTimelineSec) {
    warnings.push(`เวลาเริ่ม (${cue.startSec}s) เกินความยาววิดีโอรวม (${totalTimelineSec}s)`);
  }

  return {
    wrappedLines,
    lineCount,
    charCount,
    durationSec,
    charsPerSec,
    status: warnings.length > 0 ? 'warn' : 'ok',
    warnings,
  };
}

function formatAssTimestamp(totalSeconds: number): string {
  const clamped = Math.max(0, totalSeconds);
  const hours = Math.floor(clamped / 3600);
  const minutes = Math.floor((clamped % 3600) / 60);
  const seconds = Math.floor(clamped % 60);
  const centis = Math.min(99, Math.round((clamped - Math.floor(clamped)) * 100));
  const pad2 = (n: number) => String(n).padStart(2, '0');
  return `${hours}:${pad2(minutes)}:${pad2(seconds)}.${pad2(centis)}`;
}

function escapeAssText(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/\{/g, '\\{').replace(/\}/g, '\\}');
}

export function splitSubtitleIntoKaraokeWords(text: string): string[] {
  const tokens = segmentWords(text);
  const words: string[] = [];
  for (const tok of tokens) {
    if (!tok) continue;
    if (/^\s+$/.test(tok) && words.length > 0) {
      words[words.length - 1] += tok;
    } else if (tok.trim().length > 0) {
      words.push(tok);
    }
  }
  return words.length > 0 ? words : [text];
}

/**
 * Generates an Advanced SubStation Alpha (.ass) subtitle file with exact PlayResX/PlayResY
 * matching the output video dimensions, Thai word-aware line wrapping, and optional Karaoke
 * word-by-word highlight tags ({\k}).
 */
export function generateAssContent(
  cues: SubtitleCue[],
  aspect: AspectPreset,
  resolution: ResolutionTier,
  fontSizeSetting: number,
  fontName = 'Tahoma',
  stylePreset: SubtitleStylePreset = 'classic',
  position: SubtitlePosition = 'bottom',
  karaoke = false
): string {
  const metrics = getSubtitleMetrics(aspect, resolution, fontSizeSetting);
  const sorted = [...cues]
    .filter((c) => c.text.trim().length > 0 && c.endSec > c.startSec)
    .sort((a, b) => a.startSec - b.startSec);

  const safeFont = fontName.replace(/[,:\r\n]/g, '').trim() || 'Tahoma';
  const styleDef = SUBTITLE_STYLE_PRESETS[stylePreset] ?? SUBTITLE_STYLE_PRESETS.classic;
  const assFontSize = Math.round(metrics.pixelFontSize * getAssFontSizeMultiplier(safeFont));
  const outline = Math.max(2, Math.round(metrics.pixelFontSize * styleDef.assOutlineScale));
  const alignment = position === 'top' ? 8 : position === 'middle' ? 5 : 2;
  const marginV =
    position === 'top'
      ? Math.round(metrics.targetHeight * (aspect === '9:16' ? 0.1 : 0.06))
      : position === 'middle'
        ? 0
        : metrics.marginV;

  // For Karaoke ({\k}), SecondaryColour is the pre-highlight base (crisp white)
  // and PrimaryColour is the active highlight color (bright yellow/gold).
  const primaryCol = karaoke
    ? stylePreset === 'clinic-emerald'
      ? '&H0079C4E5'
      : '&H0026E5FF'
    : styleDef.assPrimary;
  const secondaryCol = karaoke ? '&H00FFFFFF' : '&H000000FF';

  const header = [
    '[Script Info]',
    'ScriptType: v4.00+',
    `PlayResX: ${metrics.targetWidth}`,
    `PlayResY: ${metrics.targetHeight}`,
    'WrapStyle: 0',
    'ScaledBorderAndShadow: yes',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    `Style: Default,${safeFont},${assFontSize},${primaryCol},${secondaryCol},${styleDef.assOutline},${styleDef.assBack},1,0,0,0,100,100,0,0,${styleDef.assBorderStyle},${outline},${styleDef.assShadow},${alignment},${metrics.marginH},${metrics.marginH},${marginV},1`,
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ];

  const events = sorted.map((cue) => {
    const start = formatAssTimestamp(cue.startSec);
    const end = formatAssTimestamp(cue.endSec);
    const lines = wrapSubtitleText(cue.text, metrics.maxCharsPerLine);
    if (!karaoke) {
      const wrapped = lines.map(escapeAssText).join('\\N');
      return `Dialogue: 0,${start},${end},Default,,0,0,0,,${wrapped}`;
    }

    const lineWords = lines.map((line) => splitSubtitleIntoKaraokeWords(line));
    const flatWords = lineWords.flat();
    const totalCs = Math.max(10, Math.round((cue.endSec - cue.startSec) * 100));
    const weights = flatWords.map((w) => Math.max(0.5, countVisualWidthUnits(w)));
    const totalWeight = weights.reduce((a, b) => a + b, 0) || 1;
    let remainingCs = totalCs;
    let wordIdx = 0;

    const taggedLines = lineWords.map((words) =>
      words
        .map((w) => {
          const isLast = wordIdx === flatWords.length - 1;
          const durCs = isLast
            ? Math.max(1, remainingCs)
            : Math.max(1, Math.round((totalCs * weights[wordIdx]) / totalWeight));
          remainingCs = Math.max(1, remainingCs - durCs);
          wordIdx += 1;
          return `{\\k${durCs}}${escapeAssText(w)}`;
        })
        .join('')
    );
    return `Dialogue: 0,${start},${end},Default,,0,0,0,,${taggedLines.join('\\N')}`;
  });

  return '\uFEFF' + [...header, ...events, ''].join('\n');
}

export interface TextOverlayStyleDef {
  id: TextOverlayStyle;
  label: string;
  assPrimary: string;
  assSub: string;
  assBack: string;
  assBorderStyle: 1 | 3;
  cssBg: string;
  cssColor: string;
  cssSubColor: string;
  cssBorder: string;
}

export const TEXT_OVERLAY_STYLES: Record<TextOverlayStyle, TextOverlayStyleDef> = {
  'lower-third': {
    id: 'lower-third',
    label: '🏥 ป้ายชื่อ / Lower Third',
    assPrimary: '&H0079C4E5',
    assSub: '&H00FFFFFF',
    assBack: '&H201B1E0B',
    assBorderStyle: 3,
    cssBg: 'rgba(11, 30, 27, 0.88)',
    cssColor: '#e5c479',
    cssSubColor: '#f8fafc',
    cssBorder: '3px solid #e5c479',
  },
  'promo-badge': {
    id: 'promo-badge',
    label: '🔥 ป้ายโปรโมชัน / ราคา',
    assPrimary: '&H0026E5FF',
    assSub: '&H00FFFFFF',
    assBack: '&H181C24C8',
    assBorderStyle: 3,
    cssBg: 'rgba(200, 36, 28, 0.9)',
    cssColor: '#ffe526',
    cssSubColor: '#ffffff',
    cssBorder: '2px solid #ffe526',
  },
  'clinic-tag': {
    id: 'clinic-tag',
    label: '🏷️ ป้ายหัวข้อโปร่งแสง',
    assPrimary: '&H00FFFFFF',
    assSub: '&H00DCEBE7',
    assBack: '&H3512161E',
    assBorderStyle: 3,
    cssBg: 'rgba(15, 23, 42, 0.78)',
    cssColor: '#ffffff',
    cssSubColor: '#cbd5e1',
    cssBorder: '1px solid rgba(255,255,255,0.28)',
  },
  'headline-center': {
    id: 'headline-center',
    label: '✨ พาดหัวเด่นไม่มีกรอบ',
    assPrimary: '&H0026E5FF',
    assSub: '&H00FFFFFF',
    assBack: '&H80000000',
    assBorderStyle: 1,
    cssBg: 'transparent',
    cssColor: '#ffe526',
    cssSubColor: '#ffffff',
    cssBorder: 'none',
  },
};

function mapTextOverlayAlignment(pos: TextOverlayPosition): number {
  switch (pos) {
    case 'top-left':
      return 7;
    case 'top-center':
      return 8;
    case 'top-right':
      return 9;
    case 'center':
      return 5;
    case 'bottom-left':
      return 1;
    case 'bottom-right':
      return 3;
    case 'bottom-center':
    default:
      return 2;
  }
}

export function generateTextOverlaysAssContent(
  overlays: TextOverlay[],
  aspect: AspectPreset,
  resolution: ResolutionTier,
  fontName = 'Tahoma'
): string {
  const { width, height } = getTargetDimensions(aspect, resolution);
  const shortSide = Math.min(width, height);
  const baseScale = shortSide / 720;
  const safeFont = fontName.replace(/[,:\r\n]/g, '').trim() || 'Tahoma';
  const assMult = getAssFontSizeMultiplier(safeFont);
  const marginH = Math.round(width * 0.06);
  const marginV = Math.round(height * (aspect === '9:16' ? 0.14 : 0.08));

  const styleLines = (Object.keys(TEXT_OVERLAY_STYLES) as TextOverlayStyle[]).map((styleId) => {
    const def = TEXT_OVERLAY_STYLES[styleId];
    const baseSize = Math.round(34 * baseScale * assMult);
    const outline = def.assBorderStyle === 3 ? Math.round(12 * baseScale) : Math.max(2, Math.round(3 * baseScale));
    const outlineCol = def.assBorderStyle === 3 ? def.assBack : '&H00000000';
    return `Style: TO_${styleId},${safeFont},${baseSize},${def.assPrimary},&H000000FF,${outlineCol},${def.assBack},1,0,0,0,100,100,0,0,${def.assBorderStyle},${outline},1,2,${marginH},${marginH},${marginV},1`;
  });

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
    ...styleLines,
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ];

  const active = overlays
    .filter((o) => o.enabled && o.title.trim().length > 0 && o.endSec > o.startSec)
    .sort((a, b) => a.startSec - b.startSec);

  const events = active.map((ov) => {
    const start = formatAssTimestamp(ov.startSec);
    const end = formatAssTimestamp(ov.endSec);
    const def = TEXT_OVERLAY_STYLES[ov.style] ?? TEXT_OVERLAY_STYLES['lower-third'];
    const align = mapTextOverlayAlignment(ov.position);
    const fontScale = Math.max(0.7, Math.min(1.8, Number(ov.fontScale) || 1));
    const titleSize = Math.round(34 * baseScale * fontScale * assMult);
    const subSize = Math.round(24 * baseScale * fontScale * assMult);
    const pad = def.assBorderStyle === 3 ? '  ' : '';
    const titlePart = `${pad}${escapeAssText(ov.title.trim())}${pad}`;
    const subTrim = ov.subtitle?.trim() ?? '';
    const subPart = subTrim
      ? `\\N{\\fs${subSize}\\b0\\c${def.assSub}}${pad}${escapeAssText(subTrim)}${pad}`
      : '';
    return `Dialogue: 1,${start},${end},TO_${ov.style},,0,0,0,,{\\an${align}\\fs${titleSize}\\fad(220,220)}${titlePart}${subPart}`;
  });

  return '\uFEFF' + [...header, ...events, ''].join('\n');
}
