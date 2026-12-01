import type { AspectPreset, ResolutionTier, SubtitleCue } from './types';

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

export function getSubtitleMetrics(
  aspect: AspectPreset,
  resolution: ResolutionTier,
  fontSizeSetting: number
): SubtitleLayoutMetrics {
  const { width, height } = getTargetDimensions(aspect, resolution);
  const shortSide = Math.min(width, height);
  const scaleFactor = shortSide / 720;
  const clampedSetting = Math.max(14, Math.min(48, fontSizeSetting || 24));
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

/**
 * Generates an Advanced SubStation Alpha (.ass) subtitle file with exact PlayResX/PlayResY
 * matching the output video dimensions and Thai word-aware line wrapping.
 */
export function generateAssContent(
  cues: SubtitleCue[],
  aspect: AspectPreset,
  resolution: ResolutionTier,
  fontSizeSetting: number,
  fontName = 'Tahoma'
): string {
  const metrics = getSubtitleMetrics(aspect, resolution, fontSizeSetting);
  const sorted = [...cues]
    .filter((c) => c.text.trim().length > 0 && c.endSec > c.startSec)
    .sort((a, b) => a.startSec - b.startSec);

  const safeFont = fontName.replace(/[,:\r\n]/g, '').trim() || 'Tahoma';
  const outline = Math.max(2, Math.round(metrics.pixelFontSize * 0.08));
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
    `Style: Default,${safeFont},${metrics.pixelFontSize},&H00FFFFFF,&H000000FF,&H00000000,&H96000000,1,0,0,0,100,100,0,0,1,${outline},1,2,${metrics.marginH},${metrics.marginH},${metrics.marginV},1`,
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ];

  const events = sorted.map((cue) => {
    const start = formatAssTimestamp(cue.startSec);
    const end = formatAssTimestamp(cue.endSec);
    const wrapped = wrapSubtitleText(cue.text, metrics.maxCharsPerLine)
      .map(escapeAssText)
      .join('\\N');
    return `Dialogue: 0,${start},${end},Default,,0,0,0,,${wrapped}`;
  });

  return '\uFEFF' + [...header, ...events, ''].join('\n');
}
