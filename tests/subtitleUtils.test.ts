import { describe, expect, it } from 'vitest';
import {
  analyzeSubtitleCue,
  countVisualWidthUnits,
  generateAssContent,
  getSubtitleMetrics,
  wrapSubtitleText,
} from '../shared/subtitleUtils';
import {
  computeTimelineSegments,
  resolveTimelinePosition,
} from '../shared/timelineUtils';
import type { TimelineClip } from '../shared/types';

describe('subtitleUtils Thai wrapping and readability validation', () => {
  it('wraps continuous Thai text without spaces cleanly at word boundaries', () => {
    const longThai =
      'วันนี้เราจะมาทดสอบระบบตัดต่อวิดีโอแนวตั้งภาษาไทยให้ข้อความไม่ล้นขอบจอเลยครับ';
    const maxChars = 22;
    const lines = wrapSubtitleText(longThai, maxChars);

    expect(lines.length).toBeGreaterThanOrEqual(3);
    for (const line of lines) {
      expect(countVisualWidthUnits(line)).toBeLessThanOrEqual(maxChars);
    }
    expect(lines.join('')).toBe(longThai);
  });

  it('flags readability and overflow warnings on long or too-fast cues', () => {
    const analysis = analyzeSubtitleCue(
      {
        id: 's1',
        startSec: 0,
        endSec: 1.2,
        text: 'วันนี้เราจะมารีวิวการใช้งานโปรแกรมตัดต่อวิดีโอภาษาไทยให้ดูกันแบบชัดๆครับพี่น้องทุกท่านที่กำลังติดตามรับชมอยู่ตอนนี้',
      },
      '9:16',
      '1080p',
      24,
      10
    );

    expect(analysis.status).toBe('warn');
    expect(analysis.lineCount).toBeGreaterThan(2);
    expect(analysis.warnings.length).toBeGreaterThan(0);
  });

  it('generates valid UTF-8 ASS subtitle script matching output PlayResX/PlayResY', () => {
    const metrics = getSubtitleMetrics('9:16', '1080p', 24);
    const ass = generateAssContent(
      [
        {
          id: 'c1',
          startSec: 0.5,
          endSec: 3.5,
          text: 'ทดสอบการตัดคำภาษาไทยให้ขึ้นบรรทัดใหม่อย่างสวยงาม',
        },
      ],
      '9:16',
      '1080p',
      24
    );

    expect(ass).toContain(`PlayResX: ${metrics.targetWidth}`);
    expect(ass).toContain(`PlayResY: ${metrics.targetHeight}`);
    expect(ass).toContain('Style: Default,Tahoma,');
    expect(ass).toContain('\\N');
  });
});

describe('timelineUtils position resolution', () => {
  it('resolves active clip and transition progress across mixed clips', () => {
    const clips: TimelineClip[] = [
      {
        id: '1',
        assetId: 'a1',
        path: 'v1.mp4',
        name: 'v1.mp4',
        kind: 'video',
        sourceDurationSec: 10,
        trimStartSec: 2,
        durationSec: 4,
        width: 1920,
        height: 1080,
        fps: 30,
        hasAudio: true,
        mediaUrl: 'x',
      },
      {
        id: '2',
        assetId: 'a2',
        path: 'img.png',
        name: 'img.png',
        kind: 'image',
        sourceDurationSec: 4,
        trimStartSec: 0,
        durationSec: 3,
        width: 1080,
        height: 1920,
        fps: 30,
        hasAudio: false,
        mediaUrl: 'y',
      },
    ];

    const { segments, totalDurationSec } = computeTimelineSegments(clips, 'fade', 0.5);
    expect(totalDurationSec).toBe(6.5);

    const midClip1 = resolveTimelinePosition(segments, 1.5);
    expect(midClip1?.activeSegment.clip.id).toBe('1');
    expect(midClip1?.sourceSeekSec).toBeCloseTo(3.5, 2);

    const inFade = resolveTimelinePosition(segments, 3.75);
    expect(inFade?.activeSegment.clip.id).toBe('2');
    expect(inFade?.previousSegment?.clip.id).toBe('1');
    expect(inFade?.transitionProgress).toBeCloseTo(0.5, 2);
  });
});
