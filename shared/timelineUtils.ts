import type { IntroMode, IntroOptions, OutroOptions, TimelineClip, TransitionType } from './types';

export interface BookendTiming {
  introEnabled: boolean;
  introMode: IntroMode;
  introDurationSec: number;
  introTransitionSec: number;
  clipsStartSec: number;
  clipsDurationSec: number;
  clipsEndSec: number;
  outroEnabled: boolean;
  outroStartSec: number;
  outroEndSec: number;
  outroDurationSec: number;
  outroTransitionSec: number;
  finalTotalDurationSec: number;
}

export function computeBookendTiming(
  clipsDurationSec: number,
  intro: IntroOptions | null | undefined,
  outro: OutroOptions | null | undefined
): BookendTiming {
  const safeClips = Math.max(0, Number(clipsDurationSec.toFixed(3)));
  if (safeClips <= 0) {
    return {
      introEnabled: false,
      introMode: intro?.mode ?? 'card',
      introDurationSec: 0,
      introTransitionSec: 0,
      clipsStartSec: 0,
      clipsDurationSec: 0,
      clipsEndSec: 0,
      outroEnabled: false,
      outroStartSec: 0,
      outroEndSec: 0,
      outroDurationSec: 0,
      outroTransitionSec: 0,
      finalTotalDurationSec: 0,
    };
  }

  let introEnabled = false;
  const introMode: IntroMode = intro?.mode === 'overlay' ? 'overlay' : 'card';
  let introDurationSec = 0;
  let introTransitionSec = 0;
  let clipsStartSec = 0;

  if (intro?.enabled) {
    introEnabled = true;
    const rawIntroDur = Math.max(1.5, Math.min(8, Number(intro.durationSec) || 2.5));
    if (introMode === 'overlay') {
      introDurationSec = Number(Math.min(rawIntroDur, safeClips).toFixed(3));
      introTransitionSec = 0;
      clipsStartSec = 0;
    } else {
      introDurationSec = Number(rawIntroDur.toFixed(3));
      const maxSafeIntroTrans = Math.min(1.5, safeClips * 0.4, introDurationSec * 0.4);
      introTransitionSec =
        intro.transitionOut === 'cut'
          ? 0
          : Number(
              Math.max(0, Math.min(maxSafeIntroTrans, Number(intro.transitionDurationSec) || 0)).toFixed(3)
            );
      clipsStartSec = Number(Math.max(0, introDurationSec - introTransitionSec).toFixed(3));
    }
  }

  const clipsEndSec = Number((clipsStartSec + safeClips).toFixed(3));

  let outroEnabled = false;
  let outroDurationSec = 0;
  let outroTransitionSec = 0;
  let outroStartSec = clipsEndSec;
  let outroEndSec = clipsEndSec;

  if (outro?.enabled) {
    outroEnabled = true;
    outroDurationSec = Number(Math.max(1.5, Math.min(12, Number(outro.durationSec) || 3.5)).toFixed(3));
    const maxSafeOutroTrans = Math.min(1.5, safeClips * 0.4, outroDurationSec * 0.4);
    outroTransitionSec =
      outro.transitionIn === 'cut'
        ? 0
        : Number(
            Math.max(0, Math.min(maxSafeOutroTrans, Number(outro.transitionDurationSec) || 0)).toFixed(3)
          );
    outroStartSec = Number(Math.max(clipsStartSec, clipsEndSec - outroTransitionSec).toFixed(3));
    outroEndSec = Number((outroStartSec + outroDurationSec).toFixed(3));
  }

  return {
    introEnabled,
    introMode,
    introDurationSec,
    introTransitionSec,
    clipsStartSec,
    clipsDurationSec: safeClips,
    clipsEndSec,
    outroEnabled,
    outroStartSec,
    outroEndSec,
    outroDurationSec,
    outroTransitionSec,
    finalTotalDurationSec: outroEndSec,
  };
}

export function toClipTime(globalSec: number, timing: Pick<BookendTiming, 'clipsStartSec'>): number {
  return Number((globalSec - timing.clipsStartSec).toFixed(3));
}

export function toGlobalTime(clipSec: number, timing: Pick<BookendTiming, 'clipsStartSec'>): number {
  return Number((clipSec + timing.clipsStartSec).toFixed(3));
}

export function isInPureIntro(
  globalSec: number,
  timing: Pick<BookendTiming, 'introEnabled' | 'introMode' | 'clipsStartSec'>
): boolean {
  return timing.introEnabled && timing.introMode === 'card' && globalSec < timing.clipsStartSec - 0.01;
}

export interface OutroTiming {
  enabled: boolean;
  clipsDurationSec: number;
  outroStartSec: number;
  outroEndSec: number;
  outroDurationSec: number;
  transitionSec: number;
  finalTotalDurationSec: number;
}

export function computeOutroTiming(
  clipsDurationSec: number,
  outro: OutroOptions | null | undefined
): OutroTiming {
  const safeClips = Math.max(0, Number(clipsDurationSec.toFixed(3)));
  if (!outro?.enabled || safeClips <= 0) {
    return {
      enabled: false,
      clipsDurationSec: safeClips,
      outroStartSec: safeClips,
      outroEndSec: safeClips,
      outroDurationSec: 0,
      transitionSec: 0,
      finalTotalDurationSec: safeClips,
    };
  }

  const outroDur = Math.max(1.5, Math.min(12, Number(outro.durationSec) || 3.5));
  const maxSafeTrans = Math.min(1.5, safeClips * 0.4, outroDur * 0.4);
  const transSec =
    outro.transitionIn === 'cut'
      ? 0
      : Math.max(0, Math.min(maxSafeTrans, Number(outro.transitionDurationSec) || 0));

  const outroStartSec = Number(Math.max(0, safeClips - transSec).toFixed(3));
  const outroEndSec = Number((outroStartSec + outroDur).toFixed(3));

  return {
    enabled: true,
    clipsDurationSec: safeClips,
    outroStartSec,
    outroEndSec,
    outroDurationSec: Number(outroDur.toFixed(3)),
    transitionSec: Number(transSec.toFixed(3)),
    finalTotalDurationSec: outroEndSec,
  };
}

/**
 * Computes a smooth quarter-sine audio fade envelope gain (0..1) matching FFmpeg afade curve=qsin.
 */
export function computeAudioEnvelopeGain(
  timeSec: number,
  totalDurationSec: number,
  fadeInSec: number,
  fadeOutSec: number
): number {
  if (totalDurationSec <= 0) return 1;
  const t = Math.max(0, Math.min(totalDurationSec, timeSec));
  let fin = Math.max(0, Number.isFinite(fadeInSec) ? fadeInSec : 0);
  let fout = Math.max(0, Number.isFinite(fadeOutSec) ? fadeOutSec : 0);

  if (fin + fout > totalDurationSec && fin + fout > 0) {
    const ratio = totalDurationSec / (fin + fout);
    fin *= ratio;
    fout *= ratio;
  }

  let gain = 1;
  if (fin > 0.01 && t < fin) {
    const p = Math.max(0, Math.min(1, t / fin));
    gain *= Math.sin((p * Math.PI) / 2);
  }
  const fadeOutStart = totalDurationSec - fout;
  if (fout > 0.01 && t > fadeOutStart) {
    const p = Math.max(0, Math.min(1, (totalDurationSec - t) / fout));
    gain *= Math.sin((p * Math.PI) / 2);
  }
  return Math.max(0, Math.min(1, gain));
}

/**
 * Computes video fade-from-black / fade-to-black visibility factor (0 = black, 1 = full video).
 */
export function computeVideoFadeVisibility(
  timeSec: number,
  totalDurationSec: number,
  fadeInSec: number,
  fadeOutSec: number
): number {
  if (totalDurationSec <= 0) return 1;
  const t = Math.max(0, Math.min(totalDurationSec, timeSec));
  let fin = Math.max(0, Number.isFinite(fadeInSec) ? fadeInSec : 0);
  let fout = Math.max(0, Number.isFinite(fadeOutSec) ? fadeOutSec : 0);

  if (fin + fout > totalDurationSec && fin + fout > 0) {
    const ratio = totalDurationSec / (fin + fout);
    fin *= ratio;
    fout *= ratio;
  }

  let vis = 1;
  if (fin > 0.01 && t < fin) {
    vis = Math.min(vis, Math.max(0, t / fin));
  }
  const fadeOutStart = totalDurationSec - fout;
  if (fout > 0.01 && t > fadeOutStart) {
    vis = Math.min(vis, Math.max(0, (totalDurationSec - t) / fout));
  }
  return Math.max(0, Math.min(1, vis));
}

export interface TimelineSegment {
  index: number;
  clip: TimelineClip;
  timelineStartSec: number;
  timelineEndSec: number;
  outputDurationSec: number;
  effectiveSpeed: number;
  effectiveTransition: TransitionType;
  effectiveFadeSec: number;
}

export interface TimelinePosition {
  activeSegment: TimelineSegment;
  localClipTimeSec: number;
  sourceSeekSec: number;
  previousSegment: TimelineSegment | null;
  previousSourceSeekSec: number | null;
  transitionProgress: number | null; // 0..1 while blending from previousSegment -> activeSegment
}

export function getEffectiveClipSpeed(clip: TimelineClip, globalSpeed = 1): number {
  if (clip.kind === 'image') return 1;
  const clipSpd = Number.isFinite(clip.speed) && (clip.speed ?? 1) > 0 ? (clip.speed as number) : 1;
  const globSpd = Number.isFinite(globalSpeed) && globalSpeed > 0 ? globalSpeed : 1;
  const combined = clipSpd * globSpd;
  return Math.max(0.25, Math.min(4.0, Math.round(combined * 100) / 100));
}

export function getClipOutputDurationSec(clip: TimelineClip, globalSpeed = 1): number {
  const sourceDur = Math.max(0.2, clip.durationSec);
  const speed = getEffectiveClipSpeed(clip, globalSpeed);
  return Math.max(0.2, Number((sourceDur / speed).toFixed(3)));
}

export function resolveClipTransition(
  clip: TimelineClip,
  prevOutDur: number,
  currOutDur: number,
  defaultTransition: TransitionType,
  defaultTransitionDurationSec: number
): { type: TransitionType; durationSec: number } {
  const type: TransitionType = clip.transitionIn ?? defaultTransition;
  if (type === 'cut') {
    return { type: 'cut', durationSec: 0 };
  }
  const rawDur =
    typeof clip.transitionDurationSec === 'number' && Number.isFinite(clip.transitionDurationSec)
      ? clip.transitionDurationSec
      : defaultTransitionDurationSec;
  const maxSafe = Math.min(prevOutDur, currOutDur) * 0.4;
  if (maxSafe < 0.1) {
    return { type: 'cut', durationSec: 0 };
  }
  const clamped = Math.max(0.15, Math.min(2.5, rawDur, maxSafe));
  return { type, durationSec: Number(clamped.toFixed(3)) };
}

export function computeTimelineSegments(
  clips: TimelineClip[],
  transition: TransitionType,
  transitionDurationSec: number,
  globalSpeed = 1
): { segments: TimelineSegment[]; totalDurationSec: number; totalOverlapSec: number } {
  if (clips.length === 0) {
    return { segments: [], totalDurationSec: 0, totalOverlapSec: 0 };
  }

  const outDurs = clips.map((c) => getClipOutputDurationSec(c, globalSpeed));
  const segments: TimelineSegment[] = [];
  let cursor = 0;
  let totalOverlapSec = 0;

  for (let i = 0; i < clips.length; i++) {
    const dur = outDurs[i];
    const effectiveSpeed = getEffectiveClipSpeed(clips[i], globalSpeed);
    const resolved =
      i === 0
        ? { type: 'cut' as TransitionType, durationSec: 0 }
        : resolveClipTransition(
            clips[i],
            outDurs[i - 1],
            dur,
            transition,
            transitionDurationSec
          );
    const start = i === 0 ? 0 : Math.max(0, cursor - resolved.durationSec);
    const end = start + dur;
    totalOverlapSec += resolved.durationSec;

    segments.push({
      index: i,
      clip: clips[i],
      timelineStartSec: Number(start.toFixed(3)),
      timelineEndSec: Number(end.toFixed(3)),
      outputDurationSec: dur,
      effectiveSpeed,
      effectiveTransition: resolved.type,
      effectiveFadeSec: resolved.durationSec,
    });
    cursor = end;
  }

  const totalDurationSec = Number(Math.max(0.2, cursor).toFixed(3));
  return {
    segments,
    totalDurationSec,
    totalOverlapSec: Number(totalOverlapSec.toFixed(3)),
  };
}

export function resolveTimelinePosition(
  segments: TimelineSegment[],
  timeSec: number
): TimelinePosition | null {
  if (segments.length === 0) return null;
  const total = segments[segments.length - 1].timelineEndSec;
  const clamped = Math.max(0, Math.min(Math.max(0, total - 0.001), timeSec));

  // Prefer the newest segment once its timelineStartSec begins
  let activeIdx = 0;
  for (let i = 0; i < segments.length; i++) {
    if (clamped >= segments[i].timelineStartSec) {
      activeIdx = i;
    }
  }

  const active = segments[activeIdx];
  const localTime = Math.max(
    0,
    Math.min(Math.max(0.05, active.outputDurationSec - 0.05), clamped - active.timelineStartSec)
  );
  const sourceSeekSec =
    active.clip.kind === 'image'
      ? 0
      : Math.max(0, active.clip.trimStartSec + localTime * active.effectiveSpeed);

  let previousSegment: TimelineSegment | null = null;
  let previousSourceSeekSec: number | null = null;
  let transitionProgress: number | null = null;

  if (activeIdx > 0 && active.effectiveFadeSec > 0) {
    const prev = segments[activeIdx - 1];
    if (clamped < prev.timelineEndSec) {
      previousSegment = prev;
      const prevLocal = Math.max(0, clamped - prev.timelineStartSec);
      previousSourceSeekSec =
        prev.clip.kind === 'image'
          ? 0
          : Math.max(0, prev.clip.trimStartSec + prevLocal * prev.effectiveSpeed);
      transitionProgress = Math.max(
        0,
        Math.min(1, (clamped - active.timelineStartSec) / active.effectiveFadeSec)
      );
    }
  }

  return {
    activeSegment: active,
    localClipTimeSec: localTime,
    sourceSeekSec,
    previousSegment,
    previousSourceSeekSec,
    transitionProgress,
  };
}

export function reorderArrayItem<T>(items: T[], fromIndex: number, toIndex: number): T[] {
  if (
    fromIndex === toIndex ||
    fromIndex < 0 ||
    fromIndex >= items.length ||
    toIndex < 0 ||
    toIndex >= items.length
  ) {
    return items;
  }
  const next = [...items];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}

export function findSplittableSegment(
  segments: TimelineSegment[],
  playheadSec: number,
  minPieceOutSec = 0.2
): TimelineSegment | null {
  for (let i = segments.length - 1; i >= 0; i--) {
    const seg = segments[i];
    if (
      playheadSec >= seg.timelineStartSec + minPieceOutSec &&
      playheadSec <= seg.timelineEndSec - minPieceOutSec
    ) {
      return seg;
    }
  }
  return null;
}

export function splitClipsAtPlayhead(
  clips: TimelineClip[],
  playheadSec: number,
  transition: TransitionType,
  transitionDurationSec: number,
  globalSpeed = 1,
  createId: () => string = () => `clip-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
): {
  clips: TimelineClip[];
  leftClipId: string;
  rightClipId: string;
  splitClipName: string;
} | null {
  const { segments } = computeTimelineSegments(
    clips,
    transition,
    transitionDurationSec,
    globalSpeed
  );
  const seg = findSplittableSegment(segments, playheadSec, 0.2);
  if (!seg) return null;

  const clip = seg.clip;
  const localOutSec = playheadSec - seg.timelineStartSec;
  const splitSourceOffset =
    clip.kind === 'image' ? localOutSec : localOutSec * seg.effectiveSpeed;

  const leftDur = Number(splitSourceOffset.toFixed(2));
  const rightDur = Number((clip.durationSec - splitSourceOffset).toFixed(2));
  if (leftDur < 0.2 || rightDur < 0.2) return null;

  const leftClip: TimelineClip = {
    ...clip,
    durationSec: leftDur,
  };

  const rightClipId = createId();
  const rightClip: TimelineClip = {
    ...clip,
    id: rightClipId,
    trimStartSec:
      clip.kind === 'image' ? 0 : Number((clip.trimStartSec + splitSourceOffset).toFixed(2)),
    durationSec: rightDur,
  };

  const nextClips = [...clips];
  nextClips.splice(seg.index, 1, leftClip, rightClip);

  return {
    clips: nextClips,
    leftClipId: leftClip.id,
    rightClipId,
    splitClipName: clip.name,
  };
}
