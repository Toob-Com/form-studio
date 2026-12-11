import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { ImageOverlay } from '../../shared/types';
import { COLOR_FILTER_PRESETS, FIT_MODE_THAI, PLATFORM_PRESETS } from '../../shared/labels';
import {
  analyzeSubtitleCue,
  countVisualWidthUnits,
  getSubtitleMetrics,
  splitSubtitleIntoKaraokeWords,
  SUBTITLE_STYLE_PRESETS,
  TEXT_OVERLAY_STYLES,
  wrapSubtitleText,
} from '../../shared/subtitleUtils';
import {
  getIntroLayoutPlan,
  INTRO_BG_THEMES,
  INTRO_PRESETS,
} from '../../shared/introUtils';
import {
  getOutroLayoutPlan,
  OUTRO_BG_THEMES,
  OUTRO_PRESETS,
} from '../../shared/outroUtils';
import {
  computeAudioEnvelopeGain,
  computeTimelineSegments,
  computeVideoFadeVisibility,
  isInPureIntro,
  resolveTimelinePosition,
} from '../../shared/timelineUtils';
import { useProject } from '../context/ProjectContext';
import * as backend from '../services/backendClient';
import { previewAudioMixer } from '../services/previewAudioMixer';

function formatTimecode(sec: number): string {
  const clamped = Math.max(0, sec);
  const mins = Math.floor(clamped / 60);
  const secs = Math.floor(clamped % 60);
  const tenths = Math.floor((clamped % 1) * 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
}

function getOverlayPreviewStyle(
  ov: ImageOverlay,
  frameWidth: number
): React.CSSProperties {
  const marginPx = Math.round(frameWidth * ((ov.marginPct ?? 4) / 100));
  const base: React.CSSProperties = {
    width: `${(ov.scale * 100).toFixed(2)}%`,
    height: 'auto',
    opacity: ov.opacity,
  };

  switch (ov.position) {
    case 'top-left':
      return { ...base, left: `${marginPx}px`, top: `${marginPx}px` };
    case 'top-right':
      return { ...base, right: `${marginPx}px`, top: `${marginPx}px` };
    case 'bottom-left':
      return { ...base, left: `${marginPx}px`, bottom: `${marginPx}px` };
    case 'bottom-right':
      return { ...base, right: `${marginPx}px`, bottom: `${marginPx}px` };
    case 'center':
      return { ...base, left: '50%', top: '50%', transform: 'translate(-50%, -50%)' };
    case 'custom':
      return {
        ...base,
        left: `${ov.customX}%`,
        top: `${ov.customY}%`,
        transform: `translate(-${ov.customX}%, -${ov.customY}%)`,
      };
    default:
      return { ...base, right: `${marginPx}px`, top: `${marginPx}px` };
  }
}

export const PreviewPlayer: React.FC = () => {
  const {
    isElectron,
    hasBackend,
    clips,
    aspect,
    resolution,
    fitMode,
    globalSpeed,
    transition,
    transitionDurationSec,
    subtitles,
    burnSubtitles,
    subtitleFontSize,
    subtitleStyle,
    subtitlePosition,
    subtitleKaraoke,
    overlays,
    textOverlays,
    voiceovers,
    bgm,
    fades,
    intro,
    outro,
    bookendTiming,
    outroTiming,
    toClipTime,
    totalDurationSec,
    playheadSec,
    setPlayheadSec,
    isPlaying,
    setIsPlaying,
    setSelectedClipId,
    importFromDialog,
    importFiles,
    applyPlatformPreset,
    hasRecoveryDraft,
    recoveryDraftName,
    restoreDraft,
  } = useProject();

  const [previewMuted, setPreviewMuted] = useState(false);
  const [showSafeZone, setShowSafeZone] = useState(true);
  const [snapshotUrl, setSnapshotUrl] = useState<string | null>(null);
  const [snapshotInfo, setSnapshotInfo] = useState<string>('');
  const [snapshotLoading, setSnapshotLoading] = useState(false);
  const [snapshotError, setSnapshotError] = useState('');

  const frameRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const prevVideoRef = useRef<HTMLVideoElement>(null);
  const bgmAudioRef = useRef<HTMLAudioElement>(null);
  const voAudioRef = useRef<HTMLAudioElement>(null);
  const quickUploadRef = useRef<HTMLInputElement>(null);
  const snapshotReqIdRef = useRef(0);
  const snapshotTimeRef = useRef<number | null>(null);
  const lastVideoSeekAtRef = useRef(0);
  const lastBgmSeekAtRef = useRef(0);
  const lastVoSeekAtRef = useRef(0);
  const [frameSize, setFrameSize] = useState<{ width: number; height: number }>({
    width: 191,
    height: 340,
  });

  const { segments } = useMemo(
    () => computeTimelineSegments(clips, transition, transitionDurationSec, globalSpeed),
    [clips, transition, transitionDurationSec, globalSpeed]
  );

  const clipLocalPlayheadSec = Math.max(0, toClipTime(playheadSec));

  const pos = useMemo(
    () => resolveTimelinePosition(segments, clipLocalPlayheadSec),
    [segments, clipLocalPlayheadSec]
  );

  const inPureIntro = clips.length > 0 && isInPureIntro(playheadSec, bookendTiming);
  const inIntroCardZone =
    bookendTiming.introEnabled &&
    bookendTiming.introMode === 'card' &&
    clips.length > 0 &&
    playheadSec <= bookendTiming.introDurationSec + 0.01;
  const inIntroOverlayZone =
    bookendTiming.introEnabled &&
    bookendTiming.introMode === 'overlay' &&
    clips.length > 0 &&
    clipLocalPlayheadSec <= bookendTiming.introDurationSec + 0.01;

  const inOutroZone =
    bookendTiming.outroEnabled && clips.length > 0 && playheadSec >= bookendTiming.outroStartSec - 0.01;
  const inPureOutro =
    bookendTiming.outroEnabled && clips.length > 0 && playheadSec >= bookendTiming.clipsEndSec - 0.02;

  const activeVoiceover = useMemo(() => {
    if (inPureIntro || inPureOutro || clips.length === 0) return null;
    for (let i = voiceovers.length - 1; i >= 0; i--) {
      const vo = voiceovers[i];
      if (!vo.enabled || !vo.mediaUrl) continue;
      const start = Math.max(0, vo.clipStartSec);
      const voSpeed = Math.max(0.5, Math.min(2, vo.speed ?? 1));
      const effectiveDur = Math.max(0.1, vo.durationSec / voSpeed);
      const end = Math.min(bookendTiming.clipsDurationSec, start + effectiveDur);
      if (clipLocalPlayheadSec >= start - 0.02 && clipLocalPlayheadSec <= end - 0.02) {
        return vo;
      }
    }
    return null;
  }, [voiceovers, inPureIntro, inPureOutro, clips.length, clipLocalPlayheadSec, bookendTiming.clipsDurationSec]);

  const subMetrics = useMemo(
    () => getSubtitleMetrics(aspect, resolution, subtitleFontSize),
    [aspect, resolution, subtitleFontSize]
  );

  useEffect(() => {
    const el = frameRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const obs = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (entry.contentRect.width > 0 && entry.contentRect.height > 0) {
          setFrameSize({
            width: entry.contentRect.width,
            height: entry.contentRect.height,
          });
        }
      }
    });
    obs.observe(el);
    return () => obs.disconnect();
  }, [aspect, clips.length]);

  useEffect(() => {
    // Only clear snapshot when user scrubs away (> 0.05s from captured frame) or starts playing
    if (!snapshotUrl) return;
    if (
      isPlaying ||
      (snapshotTimeRef.current !== null && Math.abs(playheadSec - snapshotTimeRef.current) > 0.05)
    ) {
      snapshotTimeRef.current = null;
      setSnapshotUrl(null);
      setSnapshotInfo('');
    }
  }, [playheadSec, isPlaying, snapshotUrl]);

  useEffect(() => {
    snapshotTimeRef.current = null;
    setSnapshotUrl(null);
    setSnapshotInfo('');
    setSnapshotError('');
  }, [
    aspect,
    resolution,
    fitMode,
    globalSpeed,
    transition,
    subtitleFontSize,
    subtitleStyle,
    subtitlePosition,
    subtitleKaraoke,
    burnSubtitles,
    clips,
    subtitles,
    overlays,
    textOverlays,
    fades,
    intro,
    outro,
  ]);

  useEffect(() => {
    if (!isPlaying || totalDurationSec <= 0) return;
    let rafId = 0;
    let lastTs = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - lastTs) / 1000);
      lastTs = now;
      // Pause advancing playhead briefly while an active <video> element is buffering or seeking
      // so the playhead does not race ahead and trigger a seek-cancel loop on web playback.
      const activeVideo = videoRef.current;
      const isVideoBuffering =
        Boolean(activeVideo) &&
        !activeVideo!.paused &&
        (activeVideo!.seeking || activeVideo!.readyState < 2);
      if (!isVideoBuffering) {
        setPlayheadSec((prev) => {
          const next = prev + dt;
          if (next >= totalDurationSec) {
            setIsPlaying(false);
            return totalDurationSec;
          }
          return Number(next.toFixed(3));
        });
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, totalDurationSec, setPlayheadSec, setIsPlaying]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !pos || pos.activeSegment.clip.kind !== 'video') return;

    if (inPureIntro || inPureOutro) {
      previewAudioMixer.setElementGain(video, 0);
      if (!video.paused) video.pause();
      return;
    }

    const targetRate = Math.max(0.25, Math.min(4.0, pos.activeSegment.effectiveSpeed || 1));
    if (Math.abs(video.playbackRate - targetRate) > 0.01) {
      try {
        video.playbackRate = targetRate;
      } catch {
        // Ignore unsupported playbackRate
      }
    }

    const clipVol = Math.max(0, Math.min(2, pos.activeSegment.clip.volume ?? 1));
    const clipFadeGain = computeAudioEnvelopeGain(
      clipLocalPlayheadSec,
      bookendTiming.clipsDurationSec,
      fades.clipAudioFadeInSec,
      fades.clipAudioFadeOutSec
    );
    const targetClipGain =
      previewMuted || pos.activeSegment.clip.muted
        ? 0
        : Math.max(0, Math.min(2, clipVol * clipFadeGain));
    previewAudioMixer.setElementGain(video, targetClipGain);

    const targetTime = pos.sourceSeekSec;
    const drift = Math.abs(video.currentTime - targetTime);
    const nowMs = performance.now();
    const canSeek = !video.seeking && video.readyState >= 1;
    const shouldSeek = isPlaying
      ? canSeek && drift > 0.75 && nowMs - lastVideoSeekAtRef.current > 600
      : canSeek && drift > 0.08;
    if (shouldSeek) {
      lastVideoSeekAtRef.current = nowMs;
      try {
        video.currentTime = targetTime;
      } catch {
        // Ignore seek before metadata ready
      }
    }

    if (isPlaying) {
      if (video.paused && video.readyState >= 2) {
        void video.play().catch(() => {});
      }
    } else if (!video.paused) {
      video.pause();
    }
  }, [
    pos,
    isPlaying,
    previewMuted,
    inPureIntro,
    inPureOutro,
    clipLocalPlayheadSec,
    bookendTiming.clipsDurationSec,
    fades,
  ]);

  // Keep previous clip's video element aligned during crossfade overlaps
  useEffect(() => {
    const prevVideo = prevVideoRef.current;
    if (!prevVideo || !pos?.previousSegment || pos.previousSegment.clip.kind !== 'video') return;
    if (prevVideo.seeking || prevVideo.readyState < 1) return;
    const seekSec = pos.previousSourceSeekSec ?? 0;
    const threshold = isPlaying ? 0.5 : 0.1;
    if (Math.abs(prevVideo.currentTime - seekSec) > threshold) {
      try {
        prevVideo.currentTime = seekSec;
      } catch {
        // Ignore seek before metadata ready
      }
    }
  }, [pos, isPlaying]);

  // Synchronize BGM audio playback with timeline playhead
  useEffect(() => {
    const audio = bgmAudioRef.current;
    if (!audio) return;

    if (!bgm?.mediaUrl || clips.length === 0) {
      if (!audio.paused) audio.pause();
      return;
    }

    const startOffset = Math.max(0, Number(bgm.startSec ?? 0) || 0);
    const rawTarget = startOffset + playheadSec;
    const dur =
      Number.isFinite(audio.duration) && audio.duration > 0
        ? audio.duration
        : bgm.durationSec && bgm.durationSec > 0
          ? bgm.durationSec
          : 0;

    let targetTime = rawTarget;
    if (dur > 0) {
      if (bgm.loop) {
        targetTime = rawTarget % dur;
      } else if (rawTarget >= dur) {
        if (!audio.paused) audio.pause();
        return;
      }
    }

    // Apply ducking preview approximation when active clip OR active voiceover speaks + smooth fade-in/out
    const clipSpeaks =
      !inPureIntro &&
      !inPureOutro &&
      Boolean(
        pos?.activeSegment.clip.kind === 'video' &&
          pos.activeSegment.clip.hasAudio &&
          !pos.activeSegment.clip.muted
      );
    const speechActive = clipSpeaks || Boolean(activeVoiceover);
    const baseVol = Math.max(0, Math.min(1, bgm.volume ?? 0.35));
    const fadeGain = computeAudioEnvelopeGain(
      playheadSec,
      totalDurationSec,
      bgm.fadeInSec ?? 1.0,
      bgm.fadeOutSec ?? 2.0
    );
    const effectiveVol = previewMuted
      ? 0
      : (bgm.duckSpeech && speechActive ? baseVol * 0.45 : baseVol) * fadeGain;
    previewAudioMixer.setElementGain(audio, Math.max(0, Math.min(1, effectiveVol)));

    const bgmDrift = Math.abs(audio.currentTime - targetTime);
    const bgmNow = performance.now();
    const bgmCanSeek = !audio.seeking && audio.readyState >= 1;
    const bgmShouldSeek = isPlaying
      ? bgmCanSeek && bgmDrift > 0.75 && bgmNow - lastBgmSeekAtRef.current > 600
      : bgmCanSeek && bgmDrift > 0.15;
    if (bgmShouldSeek) {
      lastBgmSeekAtRef.current = bgmNow;
      try {
        audio.currentTime = targetTime;
      } catch {
        // Ignore seek before audio metadata loads
      }
    }

    if (isPlaying) {
      if (audio.paused) {
        void audio.play().catch(() => {});
      }
    } else if (!audio.paused) {
      audio.pause();
    }
  }, [
    bgm,
    clips.length,
    isPlaying,
    playheadSec,
    previewMuted,
    pos,
    activeVoiceover,
    inPureIntro,
    inPureOutro,
    totalDurationSec,
  ]);

  // Synchronize active Voiceover audio playback with clip-relative playhead
  useEffect(() => {
    const voEl = voAudioRef.current;
    if (!voEl) return;

    if (!activeVoiceover?.mediaUrl) {
      previewAudioMixer.setElementGain(voEl, 0);
      if (!voEl.paused) voEl.pause();
      return;
    }

    const voSpeed = Math.max(0.5, Math.min(2, activeVoiceover.speed ?? 1));
    const voTrimStart = Math.max(0, activeVoiceover.trimStartSec ?? 0);
    const effectiveDur = Math.max(0.2, activeVoiceover.durationSec / voSpeed);
    const localSec = Math.max(0, clipLocalPlayheadSec - activeVoiceover.clipStartSec);
    const sourceAudioSec = Math.min(
      voTrimStart + activeVoiceover.durationSec,
      voTrimStart + localSec * voSpeed
    );
    const voFade = computeAudioEnvelopeGain(
      localSec,
      effectiveDur,
      activeVoiceover.fadeInSec ?? 0.05,
      activeVoiceover.fadeOutSec ?? 0.1
    );
    const voVol = previewMuted
      ? 0
      : Math.max(0, Math.min(2, (activeVoiceover.volume ?? 1) * voFade));
    previewAudioMixer.setElementGain(voEl, voVol);

    if (Math.abs(voEl.playbackRate - voSpeed) > 0.01) {
      try {
        voEl.playbackRate = voSpeed;
      } catch {
        // Ignore playbackRate errors on unsupported environments
      }
    }

    const voDrift = Math.abs(voEl.currentTime - sourceAudioSec);
    const voNow = performance.now();
    const voCanSeek = !voEl.seeking && voEl.readyState >= 1;
    const voShouldSeek = isPlaying
      ? voCanSeek && voDrift > 0.6 && voNow - lastVoSeekAtRef.current > 500
      : voCanSeek && voDrift > 0.15;
    if (voShouldSeek) {
      lastVoSeekAtRef.current = voNow;
      try {
        voEl.currentTime = sourceAudioSec;
      } catch {
        // Ignore seek before metadata loads
      }
    }

    if (isPlaying) {
      if (voEl.paused) {
        void voEl.play().catch(() => {});
      }
    } else if (!voEl.paused) {
      voEl.pause();
    }
  }, [activeVoiceover, clipLocalPlayheadSec, isPlaying, previewMuted]);

  useEffect(() => {
    if (pos) {
      setSelectedClipId(pos.activeSegment.clip.id);
    }
  }, [pos?.activeSegment.clip.id, setSelectedClipId]);

  const activeCues = useMemo(() => {
    if (!burnSubtitles || inPureIntro || inPureOutro) return [];
    return subtitles.filter(
      (c) =>
        c.text.trim().length > 0 &&
        c.startSec <= clipLocalPlayheadSec + 0.01 &&
        c.endSec >= clipLocalPlayheadSec - 0.01
    );
  }, [burnSubtitles, inPureIntro, inPureOutro, subtitles, clipLocalPlayheadSec]);

  const activeOverlays = useMemo(() => {
    if (inPureIntro || inPureOutro) return [];
    return overlays.filter(
      (ov) =>
        ov.enabled &&
        Boolean(ov.mediaUrl) &&
        (ov.startSec === null || clipLocalPlayheadSec >= ov.startSec - 0.02) &&
        (ov.endSec === null || clipLocalPlayheadSec <= ov.endSec + 0.02)
    );
  }, [overlays, inPureIntro, inPureOutro, clipLocalPlayheadSec]);

  const activeAnalyses = useMemo(
    () =>
      activeCues.map((c) => ({
        cue: c,
        analysis: analyzeSubtitleCue(
          c,
          aspect,
          resolution,
          subtitleFontSize,
          bookendTiming.clipsDurationSec
        ),
      })),
    [activeCues, aspect, resolution, subtitleFontSize, bookendTiming.clipsDurationSec]
  );

  const scaleX = frameSize.width / subMetrics.targetWidth;
  const scaleY = frameSize.height / subMetrics.targetHeight;
  const scaledFontPx = Math.max(6, subMetrics.pixelFontSize * scaleX);
  const scaledMarginH = Math.max(6, subMetrics.marginH * scaleX);
  const scaledMarginV = Math.max(8, subMetrics.marginV * scaleY);

  const togglePlay = () => {
    if (totalDurationSec <= 0) return;
    const willPlay = !isPlaying;
    if (willPlay) {
      previewAudioMixer.unlock();
    }
    if (willPlay && playheadSec >= totalDurationSec - 0.05) {
      setPlayheadSec(0);
    }
    setSnapshotUrl(null);
    if (willPlay && bgm?.mediaUrl && bgmAudioRef.current) {
      const audio = bgmAudioRef.current;
      const playFrom = playheadSec >= totalDurationSec - 0.05 ? 0 : playheadSec;
      const startPos = (bgm.startSec ?? 0) + playFrom;
      try {
        audio.currentTime = startPos;
      } catch {
        // ignore if metadata not ready yet
      }
      const startFadeGain = computeAudioEnvelopeGain(
        playFrom,
        totalDurationSec,
        bgm.fadeInSec ?? 1.0,
        bgm.fadeOutSec ?? 2.0
      );
      previewAudioMixer.setElementGain(
        audio,
        previewMuted ? 0 : Math.max(0, Math.min(1, (bgm.volume ?? 0.35) * startFadeGain))
      );
      void audio.play().catch(() => {});
    }
    setIsPlaying(willPlay);
  };

  const handleRenderSnapshot = async () => {
    if (!hasBackend || clips.length === 0) return;
    const reqId = ++snapshotReqIdRef.current;
    const targetTimeSec = playheadSec;
    setIsPlaying(false);
    setSnapshotLoading(true);
    setSnapshotError('');
    try {
      const snap = await backend.renderPreviewSnapshot({
        clips,
        aspect,
        resolution,
        fitMode,
        globalSpeed,
        transition,
        transitionDurationSec,
        subtitles,
        burnSubtitles,
        subtitleFontSize,
        subtitleStyle,
        subtitlePosition,
        subtitleKaraoke,
        overlays,
        textOverlays,
        fades,
        intro,
        outro,
        timeSec: targetTimeSec,
      });
      if (snapshotReqIdRef.current !== reqId) return;
      snapshotTimeRef.current = targetTimeSec;
      setSnapshotUrl(snap.dataUrl);
      setSnapshotInfo(`FFmpeg จริง ${snap.width}×${snap.height} @ ${targetTimeSec.toFixed(1)}s`);
    } catch (err) {
      if (snapshotReqIdRef.current !== reqId) return;
      setSnapshotError((err as Error).message);
    } finally {
      if (snapshotReqIdRef.current === reqId) {
        setSnapshotLoading(false);
      }
    }
  };

  const activeClip = pos?.activeSegment.clip ?? null;
  const firstClip = clips.length > 0 ? clips[0] : null;
  const lastClip = clips.length > 0 ? clips[clips.length - 1] : null;
  const prevClip = pos?.previousSegment?.clip ?? null;

  // Live Opening Title (Intro Card / Intro Overlay) layer math
  const introTheme =
    INTRO_BG_THEMES[intro.backgroundStyle] ?? INTRO_BG_THEMES['clinic-emerald'];
  const introLayout = getIntroLayoutPlan(
    aspect,
    resolution,
    Boolean(intro.logoMediaUrl) && intro.mode === 'card',
    intro.textScale ?? 1.0
  );
  const introLocalSec = inIntroCardZone
    ? Math.max(0, playheadSec)
    : inIntroOverlayZone
      ? Math.max(0, clipLocalPlayheadSec)
      : 0;
  const introOutTransProgress =
    inIntroCardZone &&
    bookendTiming.introTransitionSec > 0 &&
    intro.transitionOut !== 'cut' &&
    playheadSec > bookendTiming.clipsStartSec
      ? Math.max(
          0,
          Math.min(1, (playheadSec - bookendTiming.clipsStartSec) / bookendTiming.introTransitionSec)
        )
      : 0;
  const introCardOpacity = !inIntroCardZone
    ? 0
    : intro.transitionOut === 'fadeblack' && bookendTiming.introTransitionSec > 0
      ? Math.max(0, 1 - introOutTransProgress * 2)
      : 1 - introOutTransProgress;
  const introFadeBlackDipOpacity =
    inIntroCardZone &&
    intro.transitionOut === 'fadeblack' &&
    bookendTiming.introTransitionSec > 0 &&
    introOutTransProgress > 0
      ? introOutTransProgress < 0.5
        ? introOutTransProgress * 2
        : (1 - introOutTransProgress) * 2
      : 0;
  const introTextReveal = Math.max(0, Math.min(1, introLocalSec / 0.42));
  const introTailFade = Math.max(
    0,
    Math.min(1, (bookendTiming.introDurationSec - introLocalSec) / 0.42)
  );
  const introContentAlpha = Math.min(introTextReveal, introTailFade);
  const transProgress = pos?.transitionProgress ?? null;
  const activeTransitionType = pos?.activeSegment.effectiveTransition ?? 'cut';
  const blendOpacity =
    transProgress === null
      ? 1
      : activeTransitionType === 'fadeblack'
        ? Math.max(0, (transProgress - 0.5) * 2)
        : transProgress;
  const prevOpacity =
    transProgress === null
      ? 0
      : activeTransitionType === 'fadeblack'
        ? Math.max(0, 1 - transProgress * 2)
        : 1 - transProgress;

  // Live CapCut-style Outro layer math
  const localOutroSec = inOutroZone ? Math.max(0, playheadSec - outroTiming.outroStartSec) : 0;
  const outroProgress =
    inOutroZone && outroTiming.outroDurationSec > 0
      ? Math.max(0, Math.min(1, localOutroSec / outroTiming.outroDurationSec))
      : 0;
  const outroTransRatio =
    inOutroZone && outroTiming.transitionSec > 0 && outro.transitionIn !== 'cut'
      ? Math.max(0, Math.min(1, localOutroSec / outroTiming.transitionSec))
      : 1;
  const outroLayerOpacity = !inOutroZone
    ? 0
    : outro.transitionIn === 'fadeblack' && outroTiming.transitionSec > 0
      ? Math.max(0, (outroTransRatio - 0.5) * 2)
      : outroTransRatio;
  const outroFadeBlackDipOpacity =
    inOutroZone && outro.transitionIn === 'fadeblack' && outroTiming.transitionSec > 0
      ? outroTransRatio < 0.5
        ? outroTransRatio * 2
        : (1 - outroTransRatio) * 2
      : 0;
  const outroTheme =
    OUTRO_BG_THEMES[outro.backgroundStyle] ?? OUTRO_BG_THEMES['clinic-emerald'];
  const outroLayout = getOutroLayoutPlan(
    aspect,
    resolution,
    Boolean(outro.logoMediaUrl),
    outro.textScale ?? 1.0
  );
  const outroTextReveal = Math.max(0, Math.min(1, localOutroSec / 0.48));
  const outroTailFade = Math.max(
    0,
    Math.min(1, (outroTiming.outroDurationSec - localOutroSec) / 0.45)
  );
  const outroContentAlpha = Math.min(outroTextReveal, outroTailFade);

  // Master Video Fade-in / Fade-out curtain
  const videoFadeVis = computeVideoFadeVisibility(
    playheadSec,
    totalDurationSec,
    fades.videoFadeInSec,
    fades.videoFadeOutSec
  );
  const fadeCurtainOpacity = Math.max(0, Math.min(1, 1 - videoFadeVis));

  // Build rolling credits preview lines when template === 'rolling-credits'
  const rollingCreditItems = useMemo(() => {
    if (outro.template !== 'rolling-credits') return [];
    const lines = (outro.creditsBody || '').replace(/\r\n/g, '\n').split('\n');
    const items: Array<{ text: string; isHead: boolean }> = [];
    if (outro.headline.trim()) {
      items.push({ text: outro.headline.trim(), isHead: true });
      items.push({ text: '', isHead: false });
    }
    for (let i = 0; i < lines.length; i++) {
      const trimmed = lines[i].trim();
      if (!trimmed) {
        items.push({ text: '', isHead: false });
        continue;
      }
      const prevBlank = i === 0 || !lines[i - 1].trim();
      const nextNonBlank = i + 1 < lines.length && Boolean(lines[i + 1].trim());
      items.push({ text: trimmed, isHead: prevBlank && nextNonBlank });
    }
    if (outro.contactLine.trim()) {
      items.push({ text: '', isHead: false });
      items.push({ text: outro.contactLine.trim(), isHead: true });
    }
    return items;
  }, [outro.template, outro.headline, outro.creditsBody, outro.contactLine]);

  return (
    <section className="nle-dock-pane nle-monitor-pane" aria-labelledby="preview-heading">
      {bgm?.mediaUrl && (
        <audio
          ref={bgmAudioRef}
          src={bgm.mediaUrl}
          loop={bgm.loop}
          preload="auto"
          aria-hidden="true"
        />
      )}
      {activeVoiceover?.mediaUrl && (
        <audio
          ref={voAudioRef}
          src={activeVoiceover.mediaUrl}
          preload="auto"
          aria-hidden="true"
        />
      )}
      <div className="nle-pane-header">
        <div className="nle-tb-group">
          <h2 id="preview-heading">จอพรีวิวตัวอย่าง</h2>
          <span className="nle-badge-subtle">
            {aspect} • {FIT_MODE_THAI[fitMode]}
          </span>
        </div>

        <div className="nle-tb-group">
          <button
            type="button"
            className="nle-tool-btn"
            aria-pressed={showSafeZone}
            onClick={() => setShowSafeZone((s) => !s)}
            title="แสดงกรอบขอบเขตปลอดภัย เพื่อไม่ให้ซับหรือโลโก้โดนปุ่มของ TikTok/Reels บัง"
          >
            ⊞ กรอบปลอดภัย
          </button>
          <button
            type="button"
            className={`nle-tool-btn${snapshotUrl ? ' is-active' : ''}`}
            disabled={snapshotLoading || !hasBackend || clips.length === 0}
            onClick={() => {
              if (snapshotUrl) {
                snapshotTimeRef.current = null;
                setSnapshotUrl(null);
                setSnapshotInfo('');
              } else {
                void handleRenderSnapshot();
              }
            }}
            title="เรนเดอร์ 1 เฟรมจริงจาก FFmpeg เพื่อตรวจซับและกรอบภาพ"
          >
            {snapshotLoading
              ? 'กำลังเรนเดอร์...'
              : snapshotUrl
                ? '✕ ปิดเฟรมจริง'
                : '📸 ตรวจเฟรมจริง'}
          </button>
        </div>
      </div>

      <div className="nle-monitor-canvas">
        {snapshotError && (
          <div className="error-box nle-monitor-alert is-interactive" role="alert">
            <span>{snapshotError}</span>
            <button
              type="button"
              className="nle-tool-btn"
              onClick={() => setSnapshotError('')}
              aria-label="ปิดข้อความแจ้งเตือน"
            >
              ✕
            </button>
          </div>
        )}
        {!snapshotError && activeAnalyses.some((item) => item.analysis.status === 'warn') && (
          <div className="error-box nle-monitor-alert" role="status">
            <strong>คำเตือนซับ ณ {playheadSec.toFixed(1)}s:</strong>{' '}
            {activeAnalyses.flatMap((item) => item.analysis.warnings).join(' • ')}
          </div>
        )}
        {snapshotUrl && (
          <div className="nle-snapshot-badge">
            <span>{snapshotInfo || 'ภาพเฟรมจริงจาก FFmpeg'}</span>
          </div>
        )}
        {activeClip ? (
          <div ref={frameRef} className="preview-frame" data-aspect={aspect}>
            {snapshotUrl ? (
              <img
                className="preview-media fit-contain"
                src={snapshotUrl}
                alt="ภาพพรีวิวเรนเดอร์จริงจาก FFmpeg"
              />
            ) : (
              <>
                {fitMode === 'pad-blur' &&
                  (activeClip.kind === 'image' ? (
                    <img
                      className="preview-media-bg"
                      src={activeClip.mediaUrl}
                      alt=""
                      aria-hidden="true"
                    />
                  ) : (
                    <video
                      className="preview-media-bg"
                      src={activeClip.mediaUrl}
                      muted
                      aria-hidden="true"
                    />
                  ))}

                {prevClip && prevOpacity > 0.01 &&
                  (prevClip.kind === 'image' ? (
                    <img
                      className={`preview-media fit-${fitMode}`}
                      src={prevClip.mediaUrl}
                      alt=""
                      aria-hidden="true"
                      style={{ opacity: prevOpacity, zIndex: 1 }}
                    />
                  ) : (
                    <video
                      ref={prevVideoRef}
                      key={`prev-${prevClip.id}`}
                      className={`preview-media fit-${fitMode}`}
                      src={prevClip.mediaUrl}
                      muted
                      playsInline
                      aria-hidden="true"
                      style={{ opacity: prevOpacity, zIndex: 1 }}
                    />
                  ))}

                {activeClip.kind === 'image' ? (() => {
                  const segDur = pos?.activeSegment.outputDurationSec || activeClip.durationSec || 4;
                  const segStart = pos?.activeSegment.timelineStartSec ?? 0;
                  const p = Math.max(0, Math.min(1, (clipLocalPlayheadSec - segStart) / Math.max(0.1, segDur)));
                  let motionTransform: string | undefined;
                  if (activeClip.imageMotion === 'zoom-in') {
                    motionTransform = `scale(${(1 + 0.12 * p).toFixed(4)})`;
                  } else if (activeClip.imageMotion === 'zoom-out') {
                    motionTransform = `scale(${(1.12 - 0.12 * p).toFixed(4)})`;
                  } else if (activeClip.imageMotion === 'pan-right') {
                    motionTransform = `scale(1.12) translateX(${(5 - 10 * p).toFixed(2)}%)`;
                  } else if (activeClip.imageMotion === 'pan-left') {
                    motionTransform = `scale(1.12) translateX(${(-5 + 10 * p).toFixed(2)}%)`;
                  }
                  const activeColorCss =
                    COLOR_FILTER_PRESETS[activeClip.colorFilter ?? 'none']?.cssFilter;
                  return (
                    <img
                      className={`preview-media fit-${fitMode}`}
                      src={activeClip.mediaUrl}
                      alt={activeClip.name}
                      style={{
                        opacity: blendOpacity,
                        ...(motionTransform ? { transform: motionTransform } : {}),
                        ...(activeColorCss && activeColorCss !== 'none'
                          ? { filter: activeColorCss }
                          : {}),
                      }}
                    />
                  );
                })() : (
                  <video
                    ref={videoRef}
                    key={activeClip.id}
                    className={`preview-media fit-${fitMode}`}
                    src={activeClip.mediaUrl}
                    muted={Boolean(activeClip.muted) || previewMuted}
                    playsInline
                    onLoadedMetadata={(e) => {
                      const el = e.currentTarget;
                      if (pos && pos.activeSegment.clip.id === activeClip.id) {
                        try {
                          el.currentTime = pos.sourceSeekSec;
                        } catch {
                          // ignore
                        }
                      }
                      if (isPlaying && !inPureIntro && !inPureOutro) {
                        void el.play().catch(() => {});
                      }
                    }}
                    style={{
                      opacity: blendOpacity,
                      ...(COLOR_FILTER_PRESETS[activeClip.colorFilter ?? 'none']?.cssFilter &&
                      COLOR_FILTER_PRESETS[activeClip.colorFilter ?? 'none']?.cssFilter !== 'none'
                        ? { filter: COLOR_FILTER_PRESETS[activeClip.colorFilter ?? 'none'].cssFilter }
                        : {}),
                    }}
                  />
                )}

                {!inPureIntro && !inPureOutro &&
                  activeOverlays.map((ov) => (
                    <img
                      key={ov.id}
                      className="preview-overlay-img"
                      src={ov.mediaUrl}
                      alt={ov.name}
                      style={getOverlayPreviewStyle(ov, frameSize.width)}
                    />
                  ))}

                {showSafeZone && (
                  <>
                    <div
                      className="preview-safe-guide"
                      aria-hidden="true"
                      style={{
                        insetInline: `${scaledMarginH}px`,
                        insetBlockStart: `${Math.max(8, scaledMarginV * 0.45)}px`,
                        insetBlockEnd: `${scaledMarginV}px`,
                      }}
                    />
                    {aspect === '9:16' && (
                      <>
                        <div
                          aria-hidden="true"
                          style={{
                            position: 'absolute',
                            right: 0,
                            bottom: '18%',
                            width: '15%',
                            height: '38%',
                            background: 'rgba(239, 68, 68, 0.14)',
                            borderLeft: '1px dashed rgba(248, 113, 113, 0.65)',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            pointerEvents: 'none',
                            zIndex: 6,
                          }}
                        >
                          <span style={{ fontSize: '9px', color: 'rgba(255,255,255,0.75)', writingMode: 'vertical-rl' }}>
                            ปุ่ม TikTok/Reels
                          </span>
                        </div>
                        <div
                          aria-hidden="true"
                          style={{
                            position: 'absolute',
                            left: 0,
                            right: 0,
                            bottom: 0,
                            height: '16%',
                            background: 'rgba(239, 68, 68, 0.14)',
                            borderTop: '1px dashed rgba(248, 113, 113, 0.65)',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            pointerEvents: 'none',
                            zIndex: 6,
                          }}
                        >
                          <span style={{ fontSize: '9px', color: 'rgba(255,255,255,0.75)' }}>
                            โซนแคปชัน / ปุ่มด้านล่าง
                          </span>
                        </div>
                      </>
                    )}
                  </>
                )}

                {!inPureIntro && !inPureOutro &&
                  textOverlays
                    .filter(
                      (to) =>
                        to.enabled &&
                        to.title.trim().length > 0 &&
                        to.startSec <= clipLocalPlayheadSec + 0.02 &&
                        to.endSec >= clipLocalPlayheadSec - 0.02
                    )
                    .map((to) => {
                      const st = TEXT_OVERLAY_STYLES[to.style] ?? TEXT_OVERLAY_STYLES['lower-third'];
                      const shortSide = Math.min(subMetrics.targetWidth, subMetrics.targetHeight);
                      const basePx = (34 * (shortSide / 720) * (to.fontScale || 1)) * scaleX;
                      const subPx = basePx * 0.72;
                      const posStyle: React.CSSProperties = {
                        position: 'absolute',
                        zIndex: 7,
                        pointerEvents: 'none',
                        maxWidth: '88%',
                        padding: st.assBorderStyle === 3 ? '6px 12px' : '2px 4px',
                        background: st.cssBg,
                        borderLeft: to.style === 'lower-third' ? st.cssBorder : undefined,
                        border: to.style !== 'lower-third' ? st.cssBorder : undefined,
                        borderRadius: st.assBorderStyle === 3 ? '6px' : undefined,
                        textAlign: to.position.endsWith('left')
                          ? 'left'
                          : to.position.endsWith('right')
                            ? 'right'
                            : 'center',
                      };
                      if (to.position.startsWith('top')) posStyle.top = `${Math.max(10, scaledMarginV * 0.8)}px`;
                      else if (to.position === 'center') {
                        posStyle.top = '50%';
                        posStyle.left = '50%';
                        posStyle.transform = 'translate(-50%, -50%)';
                      } else {
                        posStyle.bottom = `${Math.max(14, scaledMarginV * 1.15)}px`;
                      }
                      if (to.position.endsWith('left')) posStyle.left = `${scaledMarginH}px`;
                      else if (to.position.endsWith('right')) posStyle.right = `${scaledMarginH}px`;
                      else if (to.position !== 'center') {
                        posStyle.left = '50%';
                        posStyle.transform = 'translateX(-50%)';
                      }
                      return (
                        <div key={to.id} style={posStyle}>
                          <div
                            style={{
                              fontSize: `${Math.max(6, basePx).toFixed(1)}px`,
                              fontWeight: 700,
                              color: st.cssColor,
                              lineHeight: 1.25,
                              textShadow:
                                st.assBorderStyle === 1
                                  ? '0 2px 6px rgba(0,0,0,0.95), -1px -1px 0 #000, 1px 1px 0 #000'
                                  : '0 1px 2px rgba(0,0,0,0.5)',
                            }}
                          >
                            {to.title}
                          </div>
                          {to.subtitle?.trim() && (
                            <div
                              style={{
                                fontSize: `${Math.max(8, subPx).toFixed(1)}px`,
                                color: st.cssSubColor,
                                lineHeight: 1.3,
                                marginTop: '2px',
                              }}
                            >
                              {to.subtitle}
                            </div>
                          )}
                        </div>
                      );
                    })}

                {!inPureIntro && !inPureOutro && activeCues.length > 0 && (() => {
                  const subDef = SUBTITLE_STYLE_PRESETS[subtitleStyle] ?? SUBTITLE_STYLE_PRESETS.classic;
                  const posStyle: React.CSSProperties =
                    subtitlePosition === 'top'
                      ? { insetBlockStart: `${Math.max(10, scaledMarginV * 0.85).toFixed(1)}px`, insetBlockEnd: 'auto' }
                      : subtitlePosition === 'middle'
                        ? { top: '50%', bottom: 'auto', transform: 'translateY(-50%)' }
                        : { insetBlockEnd: `${scaledMarginV.toFixed(1)}px` };
                  const karaokeActiveColor =
                    subtitleStyle === 'clinic-emerald' ? '#e5c479' : '#ffe526';
                  return (
                    <div
                      className="preview-subtitle-overlay"
                      style={{
                        fontSize: `${scaledFontPx.toFixed(1)}px`,
                        paddingInline: `${scaledMarginH.toFixed(1)}px`,
                        ...posStyle,
                      }}
                    >
                      <span
                        style={{
                          display: 'inline-block',
                          color: subtitleKaraoke ? '#ffffff' : subDef.cssColor,
                          background: subDef.cssBackground,
                          textShadow: subDef.cssTextShadow,
                          padding: subDef.cssPadding,
                          borderRadius: subDef.cssBorderRadius,
                        }}
                      >
                        {!subtitleKaraoke
                          ? activeCues
                              .map((cue) =>
                                wrapSubtitleText(cue.text, subMetrics.maxCharsPerLine).join('\n')
                              )
                              .join('\n')
                          : activeCues.map((cue, cueIdx) => {
                              const lines = wrapSubtitleText(cue.text, subMetrics.maxCharsPerLine);
                              const lineWords = lines.map((l) => splitSubtitleIntoKaraokeWords(l));
                              const flat = lineWords.flat();
                              const weights = flat.map((w) =>
                                Math.max(0.5, countVisualWidthUnits(w))
                              );
                              const totalW = weights.reduce((a, b) => a + b, 0) || 1;
                              const cueDur = Math.max(0.1, cue.endSec - cue.startSec);
                              const progress = Math.max(
                                0,
                                Math.min(1, (clipLocalPlayheadSec - cue.startSec) / cueDur)
                              );
                              let accum = 0;
                              let wIdx = 0;
                              return (
                                <React.Fragment key={cue.id}>
                                  {cueIdx > 0 && <br />}
                                  {lineWords.map((words, lIdx) => (
                                    <React.Fragment key={lIdx}>
                                      {lIdx > 0 && <br />}
                                      {words.map((word) => {
                                        const startFrac = accum / totalW;
                                        accum += weights[wIdx];
                                        wIdx += 1;
                                        const lit = progress >= startFrac;
                                        return (
                                          <span
                                            key={wIdx}
                                            style={{
                                              color: lit ? karaokeActiveColor : '#ffffff',
                                              transition: 'color 80ms linear',
                                            }}
                                          >
                                            {word}
                                          </span>
                                        );
                                      })}
                                    </React.Fragment>
                                  ))}
                                </React.Fragment>
                              );
                            })}
                      </span>
                    </div>
                  );
                })()}

                {inIntroOverlayZone && introContentAlpha > 0.01 && (
                  <div
                    className="preview-intro-overlay-layer"
                    style={{
                      opacity: introContentAlpha,
                      transform: `translateY(${((1 - introTextReveal) * 10).toFixed(1)}px)`,
                      paddingInline: `${scaledMarginH.toFixed(1)}px`,
                    }}
                  >
                    {intro.kicker.trim() && (
                      <div
                        className="preview-outro-badge"
                        style={{
                          fontSize: `${Math.max(7.5, introLayout.badgeFontSize * scaleX).toFixed(1)}px`,
                          color: introTheme.accentHex,
                          borderColor: introTheme.accentHex,
                        }}
                      >
                        {intro.kicker}
                      </div>
                    )}
                    {intro.headline.trim() && (
                      <div
                        className="preview-intro-overlay-title"
                        style={{
                          fontSize: `${Math.max(11, introLayout.titleFontSize * 0.96 * scaleX).toFixed(1)}px`,
                        }}
                      >
                        {intro.headline}
                      </div>
                    )}
                    {intro.subtitle.trim() && (
                      <div
                        className="preview-intro-overlay-sub"
                        style={{
                          fontSize: `${Math.max(8, introLayout.subFontSize * 0.96 * scaleX).toFixed(1)}px`,
                        }}
                      >
                        {intro.subtitle}
                      </div>
                    )}
                  </div>
                )}

                {introFadeBlackDipOpacity > 0.01 && (
                  <div
                    className="preview-fade-curtain"
                    style={{ opacity: introFadeBlackDipOpacity, zIndex: 11 }}
                    aria-hidden="true"
                  />
                )}

                {inIntroCardZone && introCardOpacity > 0.01 && (
                  <div
                    className="preview-outro-layer"
                    style={{
                      opacity: introCardOpacity,
                      background:
                        intro.backgroundStyle === 'blur-first-frame'
                          ? '#0a0c10'
                          : introTheme.cssBackground,
                    }}
                  >
                    {intro.backgroundStyle === 'blur-first-frame' && firstClip && (
                      <>
                        {firstClip.kind === 'image' ? (
                          <img
                            className="preview-outro-blur-bg"
                            src={firstClip.mediaUrl}
                            alt=""
                            aria-hidden="true"
                          />
                        ) : (
                          <video
                            className="preview-outro-blur-bg"
                            src={firstClip.mediaUrl}
                            muted
                            playsInline
                            aria-hidden="true"
                          />
                        )}
                        <div className="preview-outro-blur-scrim" aria-hidden="true" />
                      </>
                    )}

                    <div
                      className="preview-outro-card"
                      style={{
                        opacity: introContentAlpha,
                        transform: `translateY(${((1 - introTextReveal) * 12).toFixed(1)}px)`,
                        paddingInline: `${scaledMarginH.toFixed(1)}px`,
                      }}
                    >
                      {intro.logoMediaUrl && (
                        <img
                          className="preview-outro-logo"
                          src={intro.logoMediaUrl}
                          alt={intro.logoName || 'Intro Logo'}
                          style={{
                            width: `${((intro.logoScale ?? 0.2) * 100).toFixed(1)}%`,
                          }}
                        />
                      )}
                      {intro.kicker.trim() && (
                        <div
                          className="preview-outro-badge"
                          style={{
                            fontSize: `${Math.max(7.5, introLayout.badgeFontSize * scaleX).toFixed(1)}px`,
                            color: introTheme.accentHex,
                            borderColor: introTheme.accentHex,
                          }}
                        >
                          {intro.kicker}
                        </div>
                      )}
                      {intro.headline.trim() && (
                        <div
                          className="preview-outro-headline"
                          style={{
                            fontSize: `${Math.max(11, introLayout.titleFontSize * scaleX).toFixed(1)}px`,
                            color:
                              intro.template === 'clinic-opening'
                                ? introTheme.accentHex
                                : '#ffffff',
                          }}
                        >
                          {intro.headline}
                        </div>
                      )}
                      {intro.subtitle.trim() && (
                        <div
                          className="preview-outro-subtitle"
                          style={{
                            fontSize: `${Math.max(8, introLayout.subFontSize * scaleX).toFixed(1)}px`,
                          }}
                        >
                          {intro.subtitle}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {outroFadeBlackDipOpacity > 0.01 && (
                  <div
                    className="preview-fade-curtain"
                    style={{ opacity: outroFadeBlackDipOpacity, zIndex: 11 }}
                    aria-hidden="true"
                  />
                )}

                {inOutroZone && outroLayerOpacity > 0.01 && (
                  <div
                    className="preview-outro-layer"
                    style={{
                      opacity: outroLayerOpacity,
                      background:
                        outro.backgroundStyle === 'blur-last-frame'
                          ? '#0a0c10'
                          : outroTheme.cssBackground,
                    }}
                  >
                    {outro.backgroundStyle === 'blur-last-frame' && lastClip && (
                      <>
                        {lastClip.kind === 'image' ? (
                          <img
                            className="preview-outro-blur-bg"
                            src={lastClip.mediaUrl}
                            alt=""
                            aria-hidden="true"
                          />
                        ) : (
                          <video
                            className="preview-outro-blur-bg"
                            src={lastClip.mediaUrl}
                            muted
                            playsInline
                            aria-hidden="true"
                          />
                        )}
                        <div className="preview-outro-blur-scrim" aria-hidden="true" />
                      </>
                    )}

                    {outro.template === 'rolling-credits' ? (
                      <div
                        className="preview-outro-rolling"
                        style={{
                          opacity: outroTailFade,
                          transform: `translateY(${(105 - outroProgress * 220).toFixed(2)}%)`,
                          paddingInline: `${scaledMarginH.toFixed(1)}px`,
                        }}
                      >
                        {rollingCreditItems.map((item, idx) =>
                          item.text ? (
                            <div
                              key={idx}
                              className={
                                item.isHead ? 'preview-credit-head' : 'preview-credit-line'
                              }
                              style={{
                                fontSize: `${Math.max(8, (item.isHead ? outroLayout.creditFontSize * 0.88 : outroLayout.creditFontSize) * scaleX).toFixed(1)}px`,
                                color: item.isHead ? outroTheme.accentHex : '#ffffff',
                              }}
                            >
                              {item.text}
                            </div>
                          ) : (
                            <div
                              key={idx}
                              style={{
                                height: `${Math.max(6, outroLayout.creditFontSize * 0.8 * scaleX).toFixed(1)}px`,
                              }}
                            />
                          )
                        )}
                      </div>
                    ) : (
                      <div
                        className="preview-outro-card"
                        style={{
                          opacity: outroContentAlpha,
                          transform: `translateY(${((1 - outroTextReveal) * 12).toFixed(1)}px)`,
                          paddingInline: `${scaledMarginH.toFixed(1)}px`,
                        }}
                      >
                        {outro.logoMediaUrl && (
                          <img
                            className="preview-outro-logo"
                            src={outro.logoMediaUrl}
                            alt={outro.logoName || 'Logo'}
                            style={{
                              width: `${((outro.logoScale ?? 0.24) * 100).toFixed(1)}%`,
                            }}
                          />
                        )}
                        {outro.headline.trim() && (
                          <div
                            className="preview-outro-headline"
                            style={{
                              fontSize: `${Math.max(11, outroLayout.titleFontSize * scaleX).toFixed(1)}px`,
                              color:
                                outro.template === 'brand-clinic'
                                  ? outroTheme.accentHex
                                  : '#ffffff',
                            }}
                          >
                            {outro.headline}
                          </div>
                        )}
                        {outro.subtitle.trim() && (
                          <div
                            className="preview-outro-subtitle"
                            style={{
                              fontSize: `${Math.max(8, outroLayout.subFontSize * scaleX).toFixed(1)}px`,
                            }}
                          >
                            {outro.subtitle}
                          </div>
                        )}
                        {outro.ctaBadge.trim() && outro.template !== 'minimal-fade' && (
                          <div
                            className="preview-outro-badge"
                            style={{
                              fontSize: `${Math.max(8, outroLayout.badgeFontSize * scaleX).toFixed(1)}px`,
                              color: outroTheme.accentHex,
                              borderColor: outroTheme.accentHex,
                            }}
                          >
                            {outro.ctaBadge}
                          </div>
                        )}
                        {outro.contactLine.trim() && (
                          <div
                            className="preview-outro-contact"
                            style={{
                              fontSize: `${Math.max(7.5, outroLayout.contactFontSize * scaleX).toFixed(1)}px`,
                            }}
                          >
                            {outro.contactLine}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {fadeCurtainOpacity > 0.005 && (
                  <div
                    className="preview-fade-curtain"
                    style={{ opacity: fadeCurtainOpacity }}
                    aria-hidden="true"
                  />
                )}
              </>
            )}
          </div>
        ) : (
          <div className="nle-quickstart-card">
            <div className="nle-qs-header">
              <h3>เริ่มตัดต่อวิดีโอได้ทันทีใน 4 ขั้นตอนง่ายๆ</h3>
              <p>เลือกแพลตฟอร์มที่ต้องการ แล้วเพิ่มวิดีโอหรือรูปภาพจากเครื่องได้เลย</p>
            </div>

            <div className="nle-qs-presets">
              {PLATFORM_PRESETS.map((preset) => {
                const isSelected =
                  aspect === preset.aspect &&
                  resolution === preset.resolution &&
                  fitMode === preset.fitMode;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    className={`nle-qs-preset-btn ${isSelected ? 'is-selected' : ''}`}
                    onClick={() => applyPlatformPreset(preset)}
                  >
                    <span className="nle-qs-preset-icon" aria-hidden="true">
                      {preset.icon}
                    </span>
                    <span className="nle-qs-preset-text">
                      <strong>{preset.title}</strong>
                      <span>{preset.subtitle}</span>
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="nle-qs-actions">
              <button
                type="button"
                className="btn-primary"
                disabled={!hasBackend}
                onClick={() => {
                  if (isElectron) {
                    void importFromDialog();
                  } else {
                    quickUploadRef.current?.click();
                  }
                }}
              >
                + เลือกวิดีโอ / รูปภาพจากเครื่อง เพื่อเริ่มต้น
              </button>
              <input
                ref={quickUploadRef}
                type="file"
                multiple
                accept="video/*,image/*"
                hidden
                onChange={(e) => {
                  if (e.target.files && e.target.files.length > 0) {
                    void importFiles(Array.from(e.target.files));
                    e.target.value = '';
                  }
                }}
              />
              {hasRecoveryDraft && (
                <button
                  type="button"
                  className="nle-tool-btn is-recover"
                  onClick={() => void restoreDraft()}
                >
                  ♻ เปิดงานล่าสุด ({recoveryDraftName})
                </button>
              )}
            </div>

            <div className="nle-qs-steps" aria-label="ขั้นตอนการตัดต่อ">
              <span>① เพิ่มไฟล์สื่อ</span>
              <span>→</span>
              <span>② ให้ AI วางแผนหรือตัดแต่งเอง</span>
              <span>→</span>
              <span>③ ใส่โลโก้ เพลง และซับไทย</span>
              <span>→</span>
              <span>④ ส่งออก MP4</span>
            </div>
          </div>
        )}
      </div>

      <div className="nle-transport-bar">
        <div className="nle-timecode-readout">
          <span className="nle-tc-current">{formatTimecode(playheadSec)}</span>
          <span className="nle-tc-sep">/</span>
          <span>{formatTimecode(totalDurationSec)}</span>
        </div>

        <div className="nle-transport-controls" role="group" aria-label="ควบคุมการเล่นพรีวิว">
          <button
            type="button"
            className="nle-tool-btn"
            disabled={!activeClip}
            aria-label="ไปต้นคลิป"
            title="ต้นคลิป"
            onClick={() => {
              setIsPlaying(false);
              setPlayheadSec(0);
            }}
          >
            ⏮
          </button>
          <button
            type="button"
            className="nle-tool-btn"
            disabled={!activeClip}
            aria-label="ถอยหลัง 1 วินาที"
            title="ถอยหลัง 1 วินาที"
            onClick={() => {
              setIsPlaying(false);
              setPlayheadSec((p) => Math.max(0, Number((p - 1).toFixed(2))));
            }}
          >
            -1s
          </button>
          <button
            type="button"
            className="btn-primary nle-play-btn"
            disabled={!activeClip}
            aria-label={isPlaying ? 'หยุดชั่วคราว' : 'เล่นทั้งหมด'}
            title="เล่น / หยุด (Space)"
            onClick={togglePlay}
          >
            {isPlaying ? '⏸' : '▶'}
          </button>
          <button
            type="button"
            className="nle-tool-btn"
            disabled={!activeClip}
            aria-label="เดินหน้า 1 วินาที"
            title="เดินหน้า 1 วินาที"
            onClick={() => {
              setIsPlaying(false);
              setPlayheadSec((p) =>
                Math.min(totalDurationSec, Number((p + 1).toFixed(2)))
              );
            }}
          >
            +1s
          </button>
          <button
            type="button"
            className="nle-tool-btn"
            disabled={!activeClip}
            aria-label="ไปท้ายคลิป"
            title="ท้ายคลิป"
            onClick={() => {
              setIsPlaying(false);
              setPlayheadSec(totalDurationSec);
            }}
          >
            ⏭
          </button>
        </div>

        <div className="nle-transport-right">
          <button
            type="button"
            className="nle-tool-btn"
            aria-pressed={previewMuted}
            onClick={() => setPreviewMuted((m) => !m)}
            title="เปิด/ปิดเสียงพรีวิว"
          >
            {previewMuted ? '🔇 ปิดเสียง' : '🔊 เสียง'}
          </button>
          {snapshotInfo ? (
            <span className="nle-muted-xs">{snapshotInfo}</span>
          ) : inPureIntro ? (
            <span className="nle-muted-xs">
              ✨ เปิดคลิป: {INTRO_PRESETS[intro.template]?.label ?? intro.template}
            </span>
          ) : inPureOutro ? (
            <span className="nle-muted-xs">
              🎬 ปิดท้าย: {OUTRO_PRESETS[outro.template]?.label ?? outro.template}
            </span>
          ) : activeClip ? (
            <span className="nle-muted-xs" title={activeClip.name}>
              #{pos!.activeSegment.index + 1} {activeClip.name}
            </span>
          ) : null}
        </div>
      </div>
    </section>
  );
};
