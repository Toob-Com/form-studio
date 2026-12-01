import { describe, expect, it } from 'vitest';
import type { TimelineClip } from '../shared/types';
import {
  computeTimelineSegments,
  reorderArrayItem,
  splitClipsAtPlayhead,
} from '../shared/timelineUtils';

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
});
