import { describe, expect, it } from 'vitest';
import type { AiEditPlan, TimelineClip } from '../shared/types';
import { normalizePlanToClips } from '../electron/aiService';

describe('aiService plan normalization', () => {
  it('clamps AI clip trim bounds safely for both videos and still images', () => {
    const clips: TimelineClip[] = [
      {
        id: '1',
        assetId: 'a1',
        path: 'v1.mp4',
        name: 'v1.mp4',
        kind: 'video',
        sourceDurationSec: 6,
        trimStartSec: 0,
        durationSec: 6,
        width: 1920,
        height: 1080,
        fps: 30,
        hasAudio: true,
        mediaUrl: 'ttm-media://asset/1',
      },
      {
        id: '2',
        assetId: 'a2',
        path: 'img.png',
        name: 'img.png',
        kind: 'image',
        sourceDurationSec: 4,
        trimStartSec: 0,
        durationSec: 4,
        width: 1080,
        height: 1080,
        fps: 30,
        hasAudio: false,
        mediaUrl: 'ttm-media://asset/2',
      },
    ];

    const rawPlan: AiEditPlan = {
      title: 'Test Plan',
      hookLine: 'ลองดูคลิปนี้!',
      summary: 'สรุปแผน',
      recommendedAspect: '9:16',
      recommendedFitMode: 'pad-blur',
      recommendedTransition: 'fade',
      musicMood: 'Upbeat',
      clipPlan: [
        {
          clipIndex: 1,
          clipName: 'wrong',
          keep: true,
          trimStartSec: 4,
          durationSec: 10, // exceeds remaining 2s
          reason: 'เปิดคลิป',
        },
        {
          clipIndex: 2,
          clipName: 'wrong',
          keep: true,
          trimStartSec: 3, // should reset to 0 for images
          durationSec: 3,
          reason: 'ปิดท้ายด้วยภาพนิ่ง',
        },
      ],
      subtitles: [
        { startSec: 0, endSec: 2, text: '  สวัสดีครับ  ' },
        { startSec: 2, endSec: 2, text: 'invalid' },
      ],
      rawNotes: '',
    };

    const normalized = normalizePlanToClips(rawPlan, clips);
    expect(normalized.clipPlan[0].clipName).toBe('v1.mp4');
    expect(normalized.clipPlan[0].trimStartSec).toBe(4);
    expect(normalized.clipPlan[0].durationSec).toBe(2);
    expect(normalized.clipPlan[1].trimStartSec).toBe(0);
    expect(normalized.clipPlan[1].durationSec).toBe(3);
    expect(normalized.subtitles).toHaveLength(1);
    expect(normalized.subtitles[0].text).toBe('สวัสดีครับ');
  });
});
