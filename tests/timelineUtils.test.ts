import { describe, expect, it } from 'vitest';
import type { TimelineClip } from '../shared/types';
import {
  computeAudioEnvelopeGain,
  computeBookendTiming,
  computeOutroTiming,
  computeTimelineSegments,
  computeVideoFadeVisibility,
  isInPureIntro,
  reorderArrayItem,
  splitClipsAtPlayhead,
  toClipTime,
  toGlobalTime,
} from '../shared/timelineUtils';
import {
  createDefaultIntro,
  generateIntroAssContent,
} from '../shared/introUtils';
import {
  createDefaultOutro,
  generateOutroAssContent,
  OUTRO_PRESETS,
} from '../shared/outroUtils';

function makeVideoClip(id: string, trimStartSec: number, durationSec: number, speed = 1): TimelineClip {
  return {
    id,
    assetId: `asset-${id}`,
    path: `D:\\media\\${id}.mp4`,
    name: `${id}.mp4`,
    kind: 'video',
    sourceDurationSec: 20,
    trimStartSec,
    durationSec,
    width: 1080,
    height: 1920,
    fps: 30,
    hasAudio: true,
    speed,
    mediaUrl: `ttm-media://asset/${id}`,
  };
}

describe('timelineUtils split and reorder helpers', () => {
  it('reorders clips cleanly without mutating the source array', () => {
    const src = ['a', 'b', 'c', 'd'];
    expect(reorderArrayItem(src, 0, 2)).toEqual(['b', 'c', 'a', 'd']);
    expect(reorderArrayItem(src, 3, 1)).toEqual(['a', 'd', 'b', 'c']);
    expect(src).toEqual(['a', 'b', 'c', 'd']);
  });

  it('splits a video clip at playhead into two contiguous pieces so middle sections can be deleted', () => {
    const c1 = makeVideoClip('c1', 2, 8, 1); // source 2..10s, timeline 0..8s
    const split1 = splitClipsAtPlayhead([c1], 3.0, 'cut', 0.5, 1, () => 'c1-right');
    expect(split1).not.toBeNull();
    expect(split1!.clips).toHaveLength(2);
    expect(split1!.clips[0].trimStartSec).toBe(2);
    expect(split1!.clips[0].durationSec).toBe(3);
    expect(split1!.clips[1].id).toBe('c1-right');
    expect(split1!.clips[1].trimStartSec).toBe(5);
    expect(split1!.clips[1].durationSec).toBe(5);

    // Split second piece at 5.5s on timeline -> removes middle 3..5.5s cleanly
    const split2 = splitClipsAtPlayhead(split1!.clips, 5.5, 'cut', 0.5, 1, () => 'c1-tail');
    expect(split2).not.toBeNull();
    expect(split2!.clips).toHaveLength(3);
    expect(split2!.clips[1].trimStartSec).toBe(5);
    expect(split2!.clips[1].durationSec).toBe(2.5);
    expect(split2!.clips[2].trimStartSec).toBe(7.5);
    expect(split2!.clips[2].durationSec).toBe(2.5);
  });

  it('respects clip and global speed when computing split source timestamps', () => {
    // 10s source at 2.0x speed = 5.0s on timeline
    const fastClip = makeVideoClip('fast', 1, 10, 2.0);
    const { totalDurationSec } = computeTimelineSegments([fastClip], 'cut', 0.5, 1);
    expect(totalDurationSec).toBe(5);

    // Split at 2.0s on timeline -> 4.0s into source (trimStart 1 -> 5, durations 4s and 6s)
    const res = splitClipsAtPlayhead([fastClip], 2.0, 'cut', 0.5, 1, () => 'fast-right');
    expect(res).not.toBeNull();
    expect(res!.clips[0].trimStartSec).toBe(1);
    expect(res!.clips[0].durationSec).toBe(4);
    expect(res!.clips[1].trimStartSec).toBe(5);
    expect(res!.clips[1].durationSec).toBe(6);
  });

  it('returns null when playhead is too close to the clip edge', () => {
    const c1 = makeVideoClip('c1', 0, 4, 1);
    expect(splitClipsAtPlayhead([c1], 0.05, 'cut', 0.5, 1)).toBeNull();
    expect(splitClipsAtPlayhead([c1], 3.95, 'cut', 0.5, 1)).toBeNull();
  });

  it('computes Outro timing, quarter-sine audio fade envelope, and video fade visibility accurately', () => {
    const outro = {
      ...createDefaultOutro('brand-clinic'),
      enabled: true,
      durationSec: 3.5,
      transitionIn: 'fade' as const,
      transitionDurationSec: 0.5,
    };
    const timing = computeOutroTiming(10, outro);
    expect(timing.enabled).toBe(true);
    expect(timing.outroStartSec).toBe(9.5);
    expect(timing.outroEndSec).toBe(13);
    expect(timing.finalTotalDurationSec).toBe(13);

    // Quarter-sine audio fade envelope: 0 at edges, 1 in middle
    expect(computeAudioEnvelopeGain(0, 10, 1, 2)).toBeCloseTo(0, 3);
    expect(computeAudioEnvelopeGain(0.5, 10, 1, 2)).toBeGreaterThan(0.65);
    expect(computeAudioEnvelopeGain(5, 10, 1, 2)).toBeCloseTo(1, 3);
    expect(computeAudioEnvelopeGain(9, 10, 1, 2)).toBeGreaterThan(0.65);
    expect(computeAudioEnvelopeGain(10, 10, 1, 2)).toBeCloseTo(0, 3);

    // Scales cleanly when fadeIn + fadeOut exceeds total duration
    expect(computeAudioEnvelopeGain(1, 2, 3, 3)).toBeCloseTo(1, 2);

    // Video fade visibility
    expect(computeVideoFadeVisibility(0, 10, 1, 1)).toBeCloseTo(0, 3);
    expect(computeVideoFadeVisibility(0.5, 10, 1, 1)).toBeCloseTo(0.5, 3);
    expect(computeVideoFadeVisibility(5, 10, 1, 1)).toBeCloseTo(1, 3);
    expect(computeVideoFadeVisibility(9.5, 10, 1, 1)).toBeCloseTo(0.5, 3);
    expect(computeVideoFadeVisibility(10, 10, 1, 1)).toBeCloseTo(0, 3);
  });

  it('generates UTF-8 BOM ASS scripts for brand-clinic card and rolling-credits Outro templates', () => {
    const clinicAss = generateOutroAssContent(
      { ...createDefaultOutro('brand-clinic'), enabled: true },
      '9:16',
      '1080p',
      'Tahoma'
    );
    expect(clinicAss.startsWith('\uFEFF')).toBe(true);
    expect(clinicAss).toContain('PlayResX: 1080');
    expect(clinicAss).toContain('PlayResY: 1920');
    expect(clinicAss).toContain(OUTRO_PRESETS['brand-clinic'].defaults.headline);
    expect(clinicAss).toContain('\\fad(');
    expect(clinicAss).toContain('\\move(');

    const rollingAss = generateOutroAssContent(
      { ...createDefaultOutro('rolling-credits'), enabled: true, durationSec: 6 },
      '16:9',
      '720p',
      'Tahoma'
    );
    expect(rollingAss).toContain('PlayResX: 1280');
    expect(rollingAss).toContain('Style: CreditHead');
    expect(rollingAss).toContain('ขอบคุณที่รับชม');
    expect(rollingAss).toContain('\\move(640,');
  });

  it('computes unified bookend timing for Intro card, Intro overlay, and combined Intro + Outro with clip/global time helpers', () => {
    const introCard = {
      ...createDefaultIntro('cinematic-blur'),
      enabled: true,
      mode: 'card' as const,
      durationSec: 2.5,
      transitionOut: 'fade' as const,
      transitionDurationSec: 0.6,
    };
    const outroCard = {
      ...createDefaultOutro('brand-clinic'),
      enabled: true,
      durationSec: 3.5,
      transitionIn: 'fade' as const,
      transitionDurationSec: 0.6,
    };

    // Intro card + Outro: clipsStart = 1.9, clipsEnd = 11.9, outroStart = 11.3, final = 14.8
    const combined = computeBookendTiming(10, introCard, outroCard);
    expect(combined.introEnabled).toBe(true);
    expect(combined.clipsStartSec).toBeCloseTo(1.9, 2);
    expect(combined.clipsEndSec).toBeCloseTo(11.9, 2);
    expect(combined.outroStartSec).toBeCloseTo(11.3, 2);
    expect(combined.finalTotalDurationSec).toBeCloseTo(14.8, 2);

    expect(toGlobalTime(0, combined)).toBeCloseTo(1.9, 2);
    expect(toClipTime(1.9, combined)).toBeCloseTo(0, 2);
    expect(toClipTime(5.4, combined)).toBeCloseTo(3.5, 2);
    expect(isInPureIntro(1.0, combined)).toBe(true);
    expect(isInPureIntro(2.0, combined)).toBe(false);

    // Intro overlay: does NOT shift clip start or extend total duration
    const introOverlay = {
      ...createDefaultIntro('reels-hook'),
      enabled: true,
      mode: 'overlay' as const,
      durationSec: 2.5,
    };
    const overlayTiming = computeBookendTiming(10, introOverlay, null);
    expect(overlayTiming.clipsStartSec).toBe(0);
    expect(overlayTiming.introDurationSec).toBe(2.5);
    expect(overlayTiming.finalTotalDurationSec).toBe(10);
    expect(isInPureIntro(0.5, overlayTiming)).toBe(false);

    // Intro ASS generation for both card and overlay modes with Thai text
    const cardAss = generateIntroAssContent(introCard, '9:16', '1080p', 'Sarabun');
    expect(cardAss).toContain('PlayResX: 1080');
    expect(cardAss).toContain(introCard.headline);

    const overlayAss = generateIntroAssContent(introOverlay, '9:16', '1080p', 'Sarabun');
    expect(overlayAss).toContain('OverlayTitle');
    expect(overlayAss).toContain('รู้หรือไม่?');
    expect(overlayAss).toContain('แก้ได้ตรงจุด');
  });
});
