import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { ImageOverlay, SubtitleCue, VoiceoverClip } from '../../shared/types';
import { TRANSITION_THAI } from '../../shared/labels';
import { INTRO_PRESETS } from '../../shared/introUtils';
import { OUTRO_PRESETS } from '../../shared/outroUtils';
import { analyzeSubtitleCue } from '../../shared/subtitleUtils';
import {
  computeTimelineSegments,
  findSplittableSegment,
  type TimelineSegment,
} from '../../shared/timelineUtils';
import { useProject } from '../context/ProjectContext';
import { getAudioInputAccept, isSupportedAudioFile } from '../utils/audioFilePicker';
import { loadAudioWaveform } from '../utils/audioWaveform';

const AudioWaveformSvg: React.FC<{
  mediaUrl?: string;
  trimStartSec?: number;
  durationSec?: number;
  sourceDurationSec?: number;
  color: string;
}> = React.memo(({ mediaUrl, trimStartSec = 0, durationSec = 0, sourceDurationSec = 0, color }) => {
  const [peaks, setPeaks] = useState<number[] | null>(null);

  useEffect(() => {
    let active = true;
    if (!mediaUrl) {
      setPeaks(null);
      return;
    }
    void loadAudioWaveform(mediaUrl, 96).then((data) => {
      if (active) setPeaks(data?.peaks ?? null);
    });
    return () => {
      active = false;
    };
  }, [mediaUrl]);

  const visibleBars = useMemo(() => {
    if (!peaks || peaks.length === 0) return null;
    if (sourceDurationSec > 0.1 && durationSec > 0.1 && durationSec < sourceDurationSec - 0.05) {
      const startIdx = Math.max(0, Math.floor((trimStartSec / sourceDurationSec) * peaks.length));
      const endIdx = Math.min(
        peaks.length,
        Math.max(startIdx + 4, Math.ceil(((trimStartSec + durationSec) / sourceDurationSec) * peaks.length))
      );
      return peaks.slice(startIdx, endIdx);
    }
    return peaks;
  }, [peaks, trimStartSec, durationSec, sourceDurationSec]);

  if (!visibleBars || visibleBars.length === 0) return null;

  return (
    <svg
      viewBox={`0 0 ${visibleBars.length} 24`}
      preserveAspectRatio="none"
      aria-hidden="true"
      style={{
        position: 'absolute',
        inset: 0,
        width: '100%',
        height: '100%',
        pointerEvents: 'none',
        opacity: 0.34,
      }}
    >
      {visibleBars.map((amp, i) => {
        const h = Math.max(1.5, amp * 20);
        const y = (24 - h) / 2;
        return <rect key={i} x={i + 0.12} y={y} width={0.76} height={h} fill={color} rx={0.3} />;
      })}
    </svg>
  );
});

function formatRulerSec(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function isAudioFile(file: File): boolean {
  return isSupportedAudioFile(file);
}

function isImageFile(file: File): boolean {
  return (
    file.type.startsWith('image/') ||
    /\.(png|jpe?g|webp|gif|bmp|tiff?|heic)$/i.test(file.name)
  );
}

interface TimelineProps {
  collapsed?: boolean;
  onToggleCollapse?: () => void;
}

export const Timeline: React.FC<TimelineProps> = ({
  collapsed = false,
  onToggleCollapse,
}) => {
  const {
    isElectron,
    hasBackend,
    assets,
    clips,
    selectedClip,
    setSelectedClipId,
    playheadSec,
    setPlayheadSec,
    setIsPlaying,
    globalSpeed,
    setGlobalSpeed,
    transition,
    transitionDurationSec,
    totalDurationSec,
    overlays,
    voiceovers,
    updateVoiceoverClip,
    subtitles,
    aspect,
    resolution,
    subtitleFontSize,
    bgm,
    intro,
    outro,
    bookendTiming,
    outroTiming,
    toClipTime,
    toGlobalTime,
    importFiles,
    insertAssetAt,
    updateClip,
    moveClip,
    reorderClip,
    splitClipAtTime,
    duplicateClip,
    removeClip,
    addSubtitleCue,
    updateSubtitleCue,
    pickOverlayImage,
    addOverlayFromBrowserFile,
    addOverlayFromAsset,
    updateOverlay,
    pickBgmFile,
    setBgmFromBrowserFile,
    setActiveInspectorTab,
    setGlobalNotice,
  } = useProject();

  const [pxPerSec, setPxPerSec] = useState<number>(64);
  const [scrubbing, setScrubbing] = useState(false);
  const [trimmingId, setTrimmingId] = useState<string | null>(null);
  const [draggingClipIdx, setDraggingClipIdx] = useState<number | null>(null);
  const [dropInsertIdx, setDropInsertIdx] = useState<number | null>(null);
  const [dropLane, setDropLane] = useState<'v1' | 'v2' | 'a1' | null>(null);

  const lanesRef = useRef<HTMLDivElement>(null);
  const bgmInputRef = useRef<HTMLInputElement>(null);
  const overlayInputRef = useRef<HTMLInputElement>(null);

  const { segments } = useMemo(
    () => computeTimelineSegments(clips, transition, transitionDurationSec, globalSpeed),
    [clips, transition, transitionDurationSec, globalSpeed]
  );

  const selectedIndex = useMemo(
    () => (selectedClip ? clips.findIndex((c) => c.id === selectedClip.id) : -1),
    [clips, selectedClip]
  );

  const splittableSeg = useMemo(
    () => findSplittableSegment(segments, playheadSec, 0.2),
    [segments, playheadSec]
  );

  const rulerDuration = Math.max(15, Math.ceil(totalDurationSec + 4));
  const trackWidthPx = Math.max(760, Math.round(rulerDuration * pxPerSec));
  const tickStepSec = pxPerSec >= 80 ? 1 : pxPerSec >= 45 ? 2 : 5;

  const ticks = useMemo(() => {
    const arr: number[] = [];
    for (let t = 0; t <= rulerDuration; t += tickStepSec) {
      arr.push(t);
    }
    return arr;
  }, [rulerDuration, tickStepSec]);

  const subtitleAnalyses = useMemo(
    () =>
      subtitles.map((cue) => ({
        cue,
        analysis: analyzeSubtitleCue(
          cue,
          aspect,
          resolution,
          subtitleFontSize,
          totalDurationSec
        ),
      })),
    [subtitles, aspect, resolution, subtitleFontSize, totalDurationSec]
  );

  const getTimelineXFromClientX = (clientX: number): number => {
    const el = lanesRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    return Math.max(0, clientX - rect.left + el.scrollLeft);
  };

  const seekFromClientX = (clientX: number) => {
    const x = getTimelineXFromClientX(clientX);
    const rawSec = Math.max(0, x / pxPerSec);
    const maxSec = Math.max(0, totalDurationSec);
    setPlayheadSec(Number(Math.min(maxSec, rawSec).toFixed(2)));
  };

  const handleRulerPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    setIsPlaying(false);
    setScrubbing(true);
    e.currentTarget.setPointerCapture(e.pointerId);
    seekFromClientX(e.clientX);
  };

  const handleRulerPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!scrubbing) return;
    seekFromClientX(e.clientX);
  };

  const handleRulerPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!scrubbing) return;
    setScrubbing(false);
    e.currentTarget.releasePointerCapture(e.pointerId);
  };

  const handleQuickAddBgm = () => {
    if (!hasBackend) return;
    if (isElectron) {
      void pickBgmFile();
    } else {
      bgmInputRef.current?.click();
    }
  };

  const handleQuickAddOverlay = () => {
    if (!hasBackend) return;
    if (isElectron) {
      void pickOverlayImage();
    } else {
      overlayInputRef.current?.click();
    }
  };

  // ===== Edge Trim: V1 Video/Image Clips =====
  const startClipTrim = (
    seg: TimelineSegment,
    edge: 'left' | 'right',
    e: React.PointerEvent<HTMLSpanElement>
  ) => {
    e.stopPropagation();
    e.preventDefault();
    setIsPlaying(false);
    setSelectedClipId(seg.clip.id);
    setTrimmingId(seg.clip.id);

    const startX = e.clientX;
    const origTrimStart = seg.clip.trimStartSec;
    const origDur = seg.clip.durationSec;
    const origEnd = origTrimStart + origDur;
    const speed = seg.effectiveSpeed || 1;
    const isImage = seg.clip.kind === 'image';
    const maxSource = seg.clip.sourceDurationSec;

    const onMove = (ev: PointerEvent) => {
      const deltaOutSec = (ev.clientX - startX) / pxPerSec;
      const deltaSourceSec = isImage ? deltaOutSec : deltaOutSec * speed;

      if (edge === 'right') {
        const maxDur = isImage ? 30 : Math.max(0.3, maxSource - origTrimStart);
        const nextDur = Math.max(0.3, Math.min(maxDur, origDur + deltaSourceSec));
        updateClip(seg.clip.id, { durationSec: Number(nextDur.toFixed(2)) });
      } else if (isImage) {
        const nextDur = Math.max(0.3, Math.min(30, origDur - deltaOutSec));
        updateClip(seg.clip.id, { durationSec: Number(nextDur.toFixed(2)) });
      } else {
        const nextTrimStart = Math.max(0, Math.min(origEnd - 0.3, origTrimStart + deltaSourceSec));
        const nextDur = Math.max(0.3, origEnd - nextTrimStart);
        updateClip(seg.clip.id, {
          trimStartSec: Number(nextTrimStart.toFixed(2)),
          durationSec: Number(nextDur.toFixed(2)),
        });
      }
    };

    const onUp = () => {
      setTrimmingId(null);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  // ===== Edge Trim: V2 Overlays =====
  const startOverlayTrim = (
    ov: ImageOverlay,
    edge: 'left' | 'right',
    e: React.PointerEvent<HTMLSpanElement>
  ) => {
    e.stopPropagation();
    e.preventDefault();
    setIsPlaying(false);
    setTrimmingId(ov.id);

    const startX = e.clientX;
    const origStart = ov.startSec ?? 0;
    const origEnd = ov.endSec ?? Math.max(totalDurationSec, origStart + 5);

    const onMove = (ev: PointerEvent) => {
      const deltaSec = (ev.clientX - startX) / pxPerSec;
      if (edge === 'left') {
        const nextStart = Math.max(0, Math.min(origEnd - 0.4, origStart + deltaSec));
        updateOverlay(ov.id, {
          startSec: Number(nextStart.toFixed(2)),
          endSec: Number(origEnd.toFixed(2)),
        });
      } else {
        const nextEnd = Math.max(origStart + 0.4, origEnd + deltaSec);
        updateOverlay(ov.id, {
          startSec: Number(origStart.toFixed(2)),
          endSec: Number(nextEnd.toFixed(2)),
        });
      }
    };

    const onUp = () => {
      setTrimmingId(null);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  // ===== Edge Trim: T1 Subtitles =====
  const startSubtitleTrim = (
    cue: SubtitleCue,
    edge: 'left' | 'right',
    e: React.PointerEvent<HTMLSpanElement>
  ) => {
    e.stopPropagation();
    e.preventDefault();
    setIsPlaying(false);
    setTrimmingId(cue.id);

    const startX = e.clientX;
    const origStart = cue.startSec;
    const origEnd = cue.endSec;

    const onMove = (ev: PointerEvent) => {
      const deltaSec = (ev.clientX - startX) / pxPerSec;
      if (edge === 'left') {
        const nextStart = Math.max(0, Math.min(origEnd - 0.3, origStart + deltaSec));
        updateSubtitleCue(cue.id, { startSec: Number(nextStart.toFixed(2)) });
      } else {
        const nextEnd = Math.max(origStart + 0.3, origEnd + deltaSec);
        updateSubtitleCue(cue.id, { endSec: Number(nextEnd.toFixed(2)) });
      }
    };

    const onUp = () => {
      setTrimmingId(null);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  // ===== Drag Reposition: VO Lane (Voiceover Clip Start) =====
  const startVoiceoverDrag = (vo: VoiceoverClip, e: React.PointerEvent) => {
    e.stopPropagation();
    setIsPlaying(false);
    setTrimmingId(vo.id);
    const startX = e.clientX;
    const origStart = vo.clipStartSec;
    const maxStart = Math.max(0, bookendTiming.clipsDurationSec - 0.3);

    const onMove = (ev: PointerEvent) => {
      const deltaSec = (ev.clientX - startX) / pxPerSec;
      const nextStart = Math.max(0, Math.min(maxStart, Number((origStart + deltaSec).toFixed(2))));
      updateVoiceoverClip(vo.id, { clipStartSec: nextStart });
    };

    const onUp = () => {
      setTrimmingId(null);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  // ===== Drag & Drop: V1 Lane (Reorder Clips + Drop Assets + Drop External Files) =====
  const computeDropInsertIndex = (clientX: number): number => {
    const x = getTimelineXFromClientX(clientX);
    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i];
      const midPx = toGlobalTime(seg.timelineStartSec + seg.outputDurationSec / 2) * pxPerSec;
      if (x < midPx) return i;
    }
    return segments.length;
  };

  const getDropIndicatorPx = (insertIdx: number): number => {
    if (segments.length === 0 || insertIdx <= 0) {
      return Math.max(2, Math.round(toGlobalTime(0) * pxPerSec));
    }
    if (insertIdx >= segments.length) {
      return Math.round(toGlobalTime(segments[segments.length - 1].timelineEndSec) * pxPerSec);
    }
    return Math.round(toGlobalTime(segments[insertIdx].timelineStartSec) * pxPerSec);
  };

  const handleV1DragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    const types = Array.from(e.dataTransfer.types);
    if (
      types.includes('application/x-form-clip') ||
      types.includes('application/x-form-asset') ||
      types.includes('Files')
    ) {
      e.dataTransfer.dropEffect = types.includes('application/x-form-clip') ? 'move' : 'copy';
      setDropLane('v1');
      setDropInsertIdx(computeDropInsertIndex(e.clientX));
    }
  };

  const handleV1Drop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    const targetIdx = computeDropInsertIndex(e.clientX);
    setDropLane(null);
    setDropInsertIdx(null);
    setDraggingClipIdx(null);

    const clipIdxRaw = e.dataTransfer.getData('application/x-form-clip');
    if (clipIdxRaw !== '') {
      const fromIdx = Number(clipIdxRaw);
      if (Number.isInteger(fromIdx) && fromIdx >= 0 && fromIdx < clips.length) {
        const adjustedTo = fromIdx < targetIdx ? targetIdx - 1 : targetIdx;
        if (adjustedTo !== fromIdx) {
          reorderClip(fromIdx, Math.max(0, Math.min(clips.length - 1, adjustedTo)));
        }
      }
      return;
    }

    const assetRaw = e.dataTransfer.getData('application/x-form-asset');
    if (assetRaw) {
      try {
        const parsed = JSON.parse(assetRaw) as { assetId?: string };
        const found = assets.find((a) => a.id === parsed.assetId);
        if (found) {
          insertAssetAt(found, targetIdx);
        }
      } catch {
        // Ignore malformed payload
      }
      return;
    }

    const droppedFiles = Array.from(e.dataTransfer.files);
    if (droppedFiles.length > 0 && hasBackend) {
      const audioOnly = droppedFiles.filter(isAudioFile);
      const visualFiles = droppedFiles.filter((f) => !isAudioFile(f));
      if (visualFiles.length > 0) {
        try {
          await importFiles(visualFiles);
        } catch (err) {
          setGlobalNotice(`นำเข้าไฟล์ไม่สำเร็จ: ${(err as Error).message}`);
        }
      }
      if (audioOnly.length > 0) {
        try {
          await setBgmFromBrowserFile(audioOnly[0]);
        } catch (err) {
          setGlobalNotice(`เพิ่มเพลงไม่สำเร็จ: ${(err as Error).message}`);
        }
      }
    }
  };

  // ===== Drag & Drop: V2 Lane (Image Overlays / Logos) =====
  const handleV2DragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    const types = Array.from(e.dataTransfer.types);
    if (types.includes('application/x-form-asset') || types.includes('Files')) {
      e.dataTransfer.dropEffect = 'copy';
      setDropLane('v2');
    }
  };

  const handleV2Drop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDropLane(null);

    const assetRaw = e.dataTransfer.getData('application/x-form-asset');
    if (assetRaw) {
      try {
        const parsed = JSON.parse(assetRaw) as { assetId?: string };
        const found = assets.find((a) => a.id === parsed.assetId);
        if (found && found.kind === 'image') {
          addOverlayFromAsset(found);
        } else if (found) {
          setGlobalNotice('แทร็ก V2 รองรับเฉพาะไฟล์รูปภาพ/โลโก้ (PNG, JPG, WebP)');
        }
      } catch {
        // Ignore malformed payload
      }
      return;
    }

    const imageFiles = Array.from(e.dataTransfer.files).filter(isImageFile);
    if (imageFiles.length > 0 && hasBackend) {
      for (const imgFile of imageFiles) {
        try {
          await addOverlayFromBrowserFile(imgFile);
        } catch (err) {
          setGlobalNotice(`เพิ่มภาพซ้อนไม่สำเร็จ: ${(err as Error).message}`);
        }
      }
    }
  };

  // ===== Drag & Drop: A1 Lane (BGM Audio) =====
  const handleA1DragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (Array.from(e.dataTransfer.types).includes('Files')) {
      e.dataTransfer.dropEffect = 'copy';
      setDropLane('a1');
    }
  };

  const handleA1Drop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDropLane(null);
    const audioFiles = Array.from(e.dataTransfer.files).filter(isAudioFile);
    if (audioFiles.length > 0 && hasBackend) {
      try {
        await setBgmFromBrowserFile(audioFiles[0]);
        setActiveInspectorTab('music');
      } catch (err) {
        setGlobalNotice(`เพิ่มเพลงไม่สำเร็จ: ${(err as Error).message}`);
      }
    }
  };

  const playheadLeftPx = Math.round(playheadSec * pxPerSec);

  return (
    <section className="nle-timeline-dock" aria-label="ไทม์ไลน์มัลติแทร็ก">
      <div className="nle-timeline-toolbar" role="toolbar" aria-label="เครื่องมือไทม์ไลน์">
        <div className="nle-tb-group" role="group" aria-label="จัดการคลิปที่เลือก">
          <span className="nle-panel-title">ไทม์ไลน์</span>
          <span className="nle-timecode-chip">
            {formatRulerSec(playheadSec)}.{Math.floor((playheadSec % 1) * 10)} /{' '}
            {formatRulerSec(totalDurationSec)}.{Math.floor((totalDurationSec % 1) * 10)}
          </span>
          <span role="separator" aria-orientation="vertical" className="nle-sep" />
          <button
            type="button"
            className="nle-tool-btn is-split"
            disabled={!splittableSeg}
            title="ตัดแบ่งคลิปตรงเส้น Playhead เพื่อลบบางส่วน (คีย์ลัด S หรือ Ctrl+B)"
            onClick={() => {
              setIsPlaying(false);
              splitClipAtTime();
            }}
          >
            ✂ แบ่งคลิป (S)
          </button>
          <button
            type="button"
            className="nle-tool-btn"
            disabled={!selectedClip || selectedIndex <= 0}
            title="ย้ายคลิปไปด้านซ้าย"
            onClick={() => selectedClip && moveClip(selectedClip.id, 'up')}
          >
            ◀ ซ้าย
          </button>
          <button
            type="button"
            className="nle-tool-btn"
            disabled={!selectedClip || selectedIndex < 0 || selectedIndex >= clips.length - 1}
            title="ย้ายคลิปไปด้านขวา"
            onClick={() => selectedClip && moveClip(selectedClip.id, 'down')}
          >
            ขวา ▶
          </button>
          <button
            type="button"
            className="nle-tool-btn"
            disabled={!selectedClip}
            title="ทำซ้ำคลิปที่เลือก"
            onClick={() => selectedClip && duplicateClip(selectedClip.id)}
          >
            ⧉ ทำซ้ำ
          </button>
          <button
            type="button"
            className="nle-tool-btn is-danger"
            disabled={!selectedClip}
            title="ลบคลิปที่เลือกออกจากไทม์ไลน์ (Delete)"
            onClick={() => selectedClip && removeClip(selectedClip.id)}
          >
            ✕ ลบคลิป
          </button>
          <span role="separator" aria-orientation="vertical" className="nle-sep" />
          <button
            type="button"
            className="nle-tool-btn"
            onClick={() => {
              addSubtitleCue(Math.max(0, toClipTime(playheadSec)));
              setActiveInspectorTab('subtitles');
            }}
          >
            + ซับ
          </button>
          <button
            type="button"
            className="nle-tool-btn"
            disabled={!hasBackend}
            onClick={handleQuickAddOverlay}
          >
            + โลโก้
          </button>
          <button
            type="button"
            className="nle-tool-btn"
            onClick={() => setActiveInspectorTab('voiceover')}
          >
            🎙️ {voiceovers.length > 0 ? `พากย์ (${voiceovers.length})` : '+ เสียงพากย์'}
          </button>
          <button
            type="button"
            className={`nle-tool-btn ${intro.enabled || outro.enabled ? 'is-active-outro' : ''}`}
            title="ตั้งค่า Title เปิดคลิป / ปิดท้าย End Credit และ Fade-in/out"
            onClick={() => setActiveInspectorTab('outro')}
          >
            ✨ {intro.enabled || outro.enabled ? 'เปิด/ปิดท้าย ✓' : '+ เปิด/ปิดท้าย'}
          </button>
          <input
            ref={overlayInputRef}
            type="file"
            accept="image/png,image/webp,image/jpeg,image/gif,image/bmp,image/*"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void addOverlayFromBrowserFile(f);
              e.target.value = '';
            }}
          />
        </div>

        <div className="nle-tb-group" role="group" aria-label="ความเร็วรวมและซูมไทม์ไลน์">
          <label htmlFor="timeline-global-speed" className="nle-muted-xs">
            ⚡ ความเร็วรวม
          </label>
          <select
            id="timeline-global-speed"
            className="nle-speed-select"
            value={String(globalSpeed)}
            onChange={(e) => setGlobalSpeed(Number(e.target.value))}
            title="ปรับความเร็วภาพรวมทั้งวิดีโอ"
          >
            <option value="0.5">0.5x</option>
            <option value="0.75">0.75x</option>
            <option value="1">1x (ปกติ)</option>
            <option value="1.25">1.25x</option>
            <option value="1.5">1.5x</option>
            <option value="2">2x</option>
            <option value="2.5">2.5x</option>
          </select>
          {!collapsed && (
            <>
              <span role="separator" aria-orientation="vertical" className="nle-sep" />
              <label htmlFor="timeline-zoom-slider" className="nle-muted-xs">
                ซูม
              </label>
              <input
                id="timeline-zoom-slider"
                type="range"
                min={30}
                max={140}
                step={5}
                value={pxPerSec}
                onChange={(e) => setPxPerSec(Number(e.target.value))}
                style={{ inlineSize: '90px' }}
              />
            </>
          )}
          {onToggleCollapse && (
            <button
              type="button"
              className="nle-tool-btn nle-collapse-btn"
              title={collapsed ? 'ขยายไทม์ไลน์' : 'ย่อไทม์ไลน์'}
              aria-label={collapsed ? 'ขยายไทม์ไลน์' : 'ย่อไทม์ไลน์'}
              onClick={onToggleCollapse}
            >
              {collapsed ? '▲ ขยาย' : '▼ ย่อ'}
            </button>
          )}
        </div>
      </div>

      {!collapsed && (
        <div className="nle-tracks-shell">
          <div className="nle-track-headers" aria-hidden="true">
            <div className="nle-track-header nle-ruler-corner">TIME</div>
            <div className="nle-track-header">
              <span className="nle-track-tag tag-v2">V2</span>
              <span>ภาพซ้อน</span>
            </div>
            <div className="nle-track-header">
              <span className="nle-track-tag tag-v1">V1</span>
              <span>วิดีโอ/ภาพ</span>
            </div>
            <div className="nle-track-header">
              <span className="nle-track-tag tag-t1">T1</span>
              <span>ซับไตเติล</span>
            </div>
            <div className="nle-track-header">
              <span className="nle-track-tag tag-vo">VO</span>
              <span>เสียงพากย์</span>
            </div>
            <div className="nle-track-header">
              <span className="nle-track-tag tag-a1">A1</span>
              <span>เพลง BGM</span>
            </div>
          </div>

          <div ref={lanesRef} className="nle-lanes-scroll">
            <div className="nle-lanes-canvas" style={{ inlineSize: `${trackWidthPx}px` }}>
              <div
                className="nle-ruler"
                onPointerDown={handleRulerPointerDown}
                onPointerMove={handleRulerPointerMove}
                onPointerUp={handleRulerPointerUp}
              >
                {ticks.map((sec) => (
                  <div
                    key={sec}
                    className="nle-ruler-tick"
                    style={{ insetInlineStart: `${sec * pxPerSec}px` }}
                  >
                    <span>{formatRulerSec(sec)}</span>
                  </div>
                ))}
              </div>

              {/* Track V2: Overlays / Logos */}
              <div
                className={`nle-lane lane-v2 ${dropLane === 'v2' ? 'is-drop-target' : ''}`}
                onDragOver={handleV2DragOver}
                onDragLeave={() => setDropLane((curr) => (curr === 'v2' ? null : curr))}
                onDrop={(e) => void handleV2Drop(e)}
              >
                {overlays.length === 0 ? (
                  <div className="nle-lane-empty">
                    <button
                      type="button"
                      className="nle-tool-btn"
                      disabled={!hasBackend}
                      onClick={handleQuickAddOverlay}
                    >
                      + เพิ่ม หรือลากไฟล์โลโก้มาวางบนแทร็ก V2
                    </button>
                  </div>
                ) : (
                  overlays.map((ov) => {
                    const start = ov.startSec ?? 0;
                    const end = ov.endSec ?? Math.max(bookendTiming.clipsDurationSec, start + 5);
                    const leftPx = toGlobalTime(start) * pxPerSec;
                    const widthPx = Math.max(84, (end - start) * pxPerSec - 2);
                    return (
                      <div
                        key={ov.id}
                        role="button"
                        tabIndex={0}
                        className={`nle-overlay-block ${ov.enabled ? '' : 'is-muted'} ${trimmingId === ov.id ? 'is-trimming' : ''}`}
                        style={{
                          insetInlineStart: `${leftPx}px`,
                          inlineSize: `${widthPx}px`,
                        }}
                        title={`${ov.name} • ขนาด ${Math.round(ov.scale * 100)}% • ลากขอบซ้าย/ขวาเพื่อปรับช่วงเวลา`}
                        onClick={() => {
                          setActiveInspectorTab('overlays');
                          if (ov.startSec !== null) {
                            setIsPlaying(false);
                            setPlayheadSec(Number((toGlobalTime(ov.startSec) + 0.05).toFixed(2)));
                          }
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setActiveInspectorTab('overlays');
                          }
                        }}
                      >
                        <span
                          className="nle-trim-handle is-left"
                          title="ลากปรับเวลาเริ่มแสดงภาพซ้อน"
                          onPointerDown={(e) => startOverlayTrim(ov, 'left', e)}
                        />
                        <img className="nle-overlay-mini" src={ov.mediaUrl} alt="" />
                        <span className="nle-overlay-block-text">
                          {ov.name} ({Math.round(ov.scale * 100)}%)
                        </span>
                        <span
                          className="nle-trim-handle is-right"
                          title="ลากปรับเวลาสิ้นสุดภาพซ้อน"
                          onPointerDown={(e) => startOverlayTrim(ov, 'right', e)}
                        />
                      </div>
                    );
                  })
                )}
              </div>

              {/* Track V1: Video & Still Image Clips (Draggable Reorder + Edge Trim + External Drop) */}
              <div
                className={`nle-lane lane-v1 ${dropLane === 'v1' ? 'is-drop-target' : ''}`}
                onDragOver={handleV1DragOver}
                onDragLeave={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                    setDropLane((curr) => (curr === 'v1' ? null : curr));
                    setDropInsertIdx(null);
                  }
                }}
                onDrop={(e) => void handleV1Drop(e)}
              >
                {bookendTiming.introEnabled && bookendTiming.introMode === 'card' && (
                  <>
                    <button
                      type="button"
                      className="nle-intro-block"
                      style={{
                        insetInlineStart: '0px',
                        inlineSize: `${Math.max(64, Math.round(bookendTiming.introDurationSec * pxPerSec - 2))}px`,
                      }}
                      title={`Title เปิดคลิป: ${INTRO_PRESETS[intro.template]?.label ?? intro.template} (${bookendTiming.introDurationSec.toFixed(1)}s) — คลิกเพื่อแก้ไข`}
                      onClick={() => {
                        setIsPlaying(false);
                        setPlayheadSec(0.2);
                        setActiveInspectorTab('outro');
                      }}
                    >
                      <span className="nle-clip-title">
                        ✨ {INTRO_PRESETS[intro.template]?.label ?? 'เปิดคลิป'}
                      </span>
                      <span className="nle-clip-sub">
                        {bookendTiming.introDurationSec.toFixed(1)}s • Intro
                      </span>
                    </button>
                    <button
                      type="button"
                      className={`nle-transition-pill ${intro.transitionOut === 'cut' ? 'is-cut' : 'is-custom'}`}
                      style={{
                        insetInlineStart: `${Math.round(bookendTiming.clipsStartSec * pxPerSec)}px`,
                      }}
                      title={`รอยต่อ Intro → คลิปแรก: ${TRANSITION_THAI[intro.transitionOut]}${bookendTiming.introTransitionSec > 0 ? ` (${bookendTiming.introTransitionSec.toFixed(1)}s)` : ''} — คลิกเพื่อปรับในแท็บเปิด/ปิดท้าย`}
                      onClick={(e) => {
                        e.stopPropagation();
                        setIsPlaying(false);
                        setPlayheadSec(Number((bookendTiming.clipsStartSec + 0.05).toFixed(2)));
                        setActiveInspectorTab('outro');
                      }}
                    >
                      {intro.transitionOut === 'cut' ? '|' : '⇄'}
                    </button>
                  </>
                )}

                {segments.length === 0 ? (
                  <div className="nle-lane-empty">
                    ลากไฟล์วิดีโอ/รูปภาพจากคลังสื่อหรือจากเครื่องมาวางบนแทร็ก V1 ได้เลย
                  </div>
                ) : (
                  segments.map((seg) => {
                    const isSelected = selectedClip?.id === seg.clip.id;
                    const globalStartSec = toGlobalTime(seg.timelineStartSec);
                    const leftPx = globalStartSec * pxPerSec;
                    const widthPx = Math.max(46, seg.outputDurationSec * pxPerSec - 2);
                    const hasCustomSpeed =
                      seg.clip.kind === 'video' && Math.abs(seg.effectiveSpeed - 1) > 0.01;
                    return (
                      <React.Fragment key={seg.clip.id}>
                        {seg.index > 0 && (
                          <button
                            type="button"
                            className={`nle-transition-pill ${seg.effectiveTransition === 'cut' ? 'is-cut' : ''} ${seg.clip.transitionIn ? 'is-custom' : ''}`}
                            style={{
                              insetInlineStart: `${Math.round(globalStartSec * pxPerSec)}px`,
                            }}
                            title={`รอยต่อ #${seg.index} → #${seg.index + 1}: ${TRANSITION_THAI[seg.effectiveTransition]}${seg.effectiveFadeSec > 0 ? ` (${seg.effectiveFadeSec.toFixed(1)}s)` : ''} — คลิกเพื่อเปลี่ยนรอยต่อเฉพาะจุดนี้`}
                            onClick={(e) => {
                              e.stopPropagation();
                              setIsPlaying(false);
                              setSelectedClipId(seg.clip.id);
                              setPlayheadSec(Number((globalStartSec + 0.02).toFixed(2)));
                              setActiveInspectorTab('clip');
                            }}
                          >
                            {seg.effectiveTransition === 'cut' ? '|' : '⇄'}
                          </button>
                        )}
                        <div
                          role="button"
                          tabIndex={0}
                          draggable={trimmingId !== seg.clip.id}
                          className={`nle-clip-block ${isSelected ? 'is-selected' : ''} ${seg.clip.kind === 'image' ? 'is-image' : ''} ${draggingClipIdx === seg.index ? 'is-dragging' : ''} ${trimmingId === seg.clip.id ? 'is-trimming' : ''}`}
                          style={{
                            insetInlineStart: `${leftPx}px`,
                            inlineSize: `${widthPx}px`,
                          }}
                          title={`#${seg.index + 1} ${seg.clip.name} (${seg.outputDurationSec.toFixed(1)}s${hasCustomSpeed ? ` • ${seg.effectiveSpeed}x` : ''}) — ลากเพื่อย้ายลำดับ หรือลากขอบซ้าย/ขวาเพื่อย่อขยาย`}
                          onDragStart={(e) => {
                            if (trimmingId) {
                              e.preventDefault();
                              return;
                            }
                            setDraggingClipIdx(seg.index);
                            e.dataTransfer.setData('application/x-form-clip', String(seg.index));
                            e.dataTransfer.effectAllowed = 'move';
                          }}
                          onDragEnd={() => {
                            setDraggingClipIdx(null);
                            setDropInsertIdx(null);
                            setDropLane(null);
                          }}
                          onClick={() => {
                            setIsPlaying(false);
                            setSelectedClipId(seg.clip.id);
                            setPlayheadSec(Number((globalStartSec + 0.02).toFixed(2)));
                            setActiveInspectorTab('clip');
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              setIsPlaying(false);
                              setSelectedClipId(seg.clip.id);
                              setActiveInspectorTab('clip');
                            }
                          }}
                        >
                          <span
                            className="nle-trim-handle is-left"
                            title="ลากขอบซ้ายเพื่อตัดหัวคลิป (Trim In)"
                            onPointerDown={(e) => startClipTrim(seg, 'left', e)}
                          />
                          {seg.clip.kind === 'image' ? (
                            <img
                              className="nle-clip-thumb"
                              src={seg.clip.mediaUrl}
                              alt=""
                              draggable={false}
                            />
                          ) : (
                            <video
                              className="nle-clip-thumb"
                              src={seg.clip.mediaUrl}
                              muted
                              preload="metadata"
                            />
                          )}
                          <span className="nle-clip-info">
                            <span className="nle-clip-title">
                              #{seg.index + 1} {seg.clip.name}
                            </span>
                            <span className="nle-clip-sub">
                              {seg.outputDurationSec.toFixed(1)}s
                              {hasCustomSpeed ? ` • ⚡${seg.effectiveSpeed}x` : ''}
                              {seg.clip.muted ? ' • ปิดเสียง' : ''}
                            </span>
                          </span>
                          <span
                            className="nle-trim-handle is-right"
                            title="ลากขอบขวาเพื่อย่อ/ขยายความยาวคลิป (Trim Out)"
                            onPointerDown={(e) => startClipTrim(seg, 'right', e)}
                          />
                        </div>
                      </React.Fragment>
                    );
                  })
                )}

                {bookendTiming.introEnabled && bookendTiming.introMode === 'overlay' && (
                  <button
                    type="button"
                    className="nle-intro-overlay-ribbon"
                    style={{
                      insetInlineStart: '0px',
                      inlineSize: `${Math.max(58, Math.round(bookendTiming.introDurationSec * pxPerSec - 2))}px`,
                    }}
                    title={`Title ซ้อนต้นคลิป (${bookendTiming.introDurationSec.toFixed(1)}s) — คลิกเพื่อแก้ไข`}
                    onClick={() => {
                      setIsPlaying(false);
                      setPlayheadSec(0.2);
                      setActiveInspectorTab('outro');
                    }}
                  >
                    ✨ TITLE ({bookendTiming.introDurationSec.toFixed(1)}s)
                  </button>
                )}

                {outroTiming.enabled && (
                  <>
                    <button
                      type="button"
                      className={`nle-transition-pill ${outro.transitionIn === 'cut' ? 'is-cut' : 'is-custom'}`}
                      style={{
                        insetInlineStart: `${Math.round(outroTiming.outroStartSec * pxPerSec)}px`,
                      }}
                      title={`รอยต่อเข้า Outro: ${TRANSITION_THAI[outro.transitionIn]}${outroTiming.transitionSec > 0 ? ` (${outroTiming.transitionSec.toFixed(1)}s)` : ''} — คลิกเพื่อปรับในแท็บปิดท้าย`}
                      onClick={(e) => {
                        e.stopPropagation();
                        setIsPlaying(false);
                        setPlayheadSec(Number((outroTiming.outroStartSec + 0.05).toFixed(2)));
                        setActiveInspectorTab('outro');
                      }}
                    >
                      {outro.transitionIn === 'cut' ? '|' : '⇄'}
                    </button>
                    <button
                      type="button"
                      className="nle-outro-block"
                      style={{
                        insetInlineStart: `${Math.round(outroTiming.outroStartSec * pxPerSec)}px`,
                        inlineSize: `${Math.max(72, Math.round(outroTiming.outroDurationSec * pxPerSec - 2))}px`,
                      }}
                      title={`การ์ดปิดท้าย: ${OUTRO_PRESETS[outro.template]?.label ?? outro.template} (${outroTiming.outroDurationSec.toFixed(1)}s) — คลิกเพื่อแก้ไข`}
                      onClick={() => {
                        setIsPlaying(false);
                        setPlayheadSec(Number((outroTiming.outroStartSec + 0.25).toFixed(2)));
                        setActiveInspectorTab('outro');
                      }}
                    >
                      <span className="nle-clip-title">
                        🎬 {OUTRO_PRESETS[outro.template]?.label ?? 'ปิดท้าย'}
                      </span>
                      <span className="nle-clip-sub">
                        {outroTiming.outroDurationSec.toFixed(1)}s • End Credit
                      </span>
                    </button>
                  </>
                )}

                {dropLane === 'v1' && dropInsertIdx !== null && (
                  <div
                    className="nle-drop-indicator"
                    style={{ insetInlineStart: `${getDropIndicatorPx(dropInsertIdx)}px` }}
                    aria-hidden="true"
                  />
                )}
              </div>

              {/* Track T1: Subtitles (with Left/Right Trim Handles) */}
              <div className="nle-lane lane-t1">
                {subtitleAnalyses.length === 0 ? (
                  <div className="nle-lane-empty">
                    ยังไม่มีซับไตเติล — กด "+ ซับ" หรือใช้ AI ถอดเสียง
                  </div>
                ) : (
                  subtitleAnalyses.map(({ cue, analysis }) => {
                    const leftPx = toGlobalTime(cue.startSec) * pxPerSec;
                    const widthPx = Math.max(46, (cue.endSec - cue.startSec) * pxPerSec - 2);
                    return (
                      <div
                        key={cue.id}
                        role="button"
                        tabIndex={0}
                        className={`nle-sub-block ${analysis.status === 'warn' ? 'has-warn' : ''} ${trimmingId === cue.id ? 'is-trimming' : ''}`}
                        style={{
                          insetInlineStart: `${leftPx}px`,
                          inlineSize: `${widthPx}px`,
                        }}
                        title={`${cue.startSec}s–${cue.endSec}s: ${cue.text} (ลากขอบซ้าย/ขวาเพื่อปรับช่วงเวลา)`}
                        onClick={() => {
                          setIsPlaying(false);
                          setPlayheadSec(Number((toGlobalTime(cue.startSec) + 0.05).toFixed(2)));
                          setActiveInspectorTab('subtitles');
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            setActiveInspectorTab('subtitles');
                          }
                        }}
                      >
                        <span
                          className="nle-trim-handle is-left"
                          title="ลากปรับเวลาเริ่มซับ"
                          onPointerDown={(e) => startSubtitleTrim(cue, 'left', e)}
                        />
                        <span className="nle-sub-block-text">{cue.text}</span>
                        <span
                          className="nle-trim-handle is-right"
                          title="ลากปรับเวลาจบซับ"
                          onPointerDown={(e) => startSubtitleTrim(cue, 'right', e)}
                        />
                      </div>
                    );
                  })
                )}
              </div>

              {/* Track VO: AI Voiceover Clips (Clip-relative, draggable horizontally) */}
              <div className="nle-lane lane-vo">
                {voiceovers.length === 0 ? (
                  <div className="nle-lane-empty">
                    <button
                      type="button"
                      className="nle-tool-btn"
                      onClick={() => setActiveInspectorTab('voiceover')}
                    >
                      🎙️ + สังเคราะห์เสียงพากย์ AI ลงแทร็ก VO
                    </button>
                  </div>
                ) : (
                  voiceovers.map((vo) => {
                    const globalStart = toGlobalTime(vo.clipStartSec);
                    const voSpeed = Math.max(0.5, Math.min(2, vo.speed ?? 1));
                    const effectiveDur = Math.max(0.1, vo.durationSec / voSpeed);
                    const maxVisibleDur = Math.max(
                      0.3,
                      Math.min(effectiveDur, Math.max(0.3, bookendTiming.clipsDurationSec - vo.clipStartSec))
                    );
                    const leftPx = globalStart * pxPerSec;
                    const widthPx = Math.max(60, maxVisibleDur * pxPerSec - 2);
                    const speedTag = Math.abs(voSpeed - 1) > 0.01 ? ` (${voSpeed.toFixed(2)}x)` : '';
                    return (
                      <div
                        key={vo.id}
                        role="button"
                        tabIndex={0}
                        className={`nle-vo-block ${vo.enabled ? '' : 'is-muted'} ${trimmingId === vo.id ? 'is-trimming' : ''}`}
                        style={{
                          insetInlineStart: `${leftPx}px`,
                          inlineSize: `${widthPx}px`,
                        }}
                        title={`🎙️ ${vo.name} (เริ่มที่คลิป ${vo.clipStartSec.toFixed(1)}s • ยาว ${effectiveDur.toFixed(1)}s${speedTag}) — ลากซ้าย/ขวาเพื่อเลื่อนตำแหน่งเวลา`}
                        onPointerDown={(e) => startVoiceoverDrag(vo, e)}
                        onClick={() => {
                          setIsPlaying(false);
                          setPlayheadSec(Number((globalStart + 0.05).toFixed(2)));
                          setActiveInspectorTab('voiceover');
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setActiveInspectorTab('voiceover');
                          }
                        }}
                      >
                        <AudioWaveformSvg
                          mediaUrl={vo.mediaUrl}
                          trimStartSec={vo.trimStartSec ?? 0}
                          durationSec={vo.durationSec}
                          sourceDurationSec={vo.sourceDurationSec ?? vo.durationSec}
                          color="#a7f3d0"
                        />
                        <span className="nle-bgm-label" style={{ position: 'relative', zIndex: 1 }}>
                          🎙️ {vo.name} • {effectiveDur.toFixed(1)}s{speedTag}
                        </span>
                      </div>
                    );
                  })
                )}
              </div>

              {/* Track A1: BGM Audio (with Drag & Drop audio file support) */}
              <div
                className={`nle-lane lane-a1 ${dropLane === 'a1' ? 'is-drop-target' : ''}`}
                onDragOver={handleA1DragOver}
                onDragLeave={() => setDropLane((curr) => (curr === 'a1' ? null : curr))}
                onDrop={(e) => void handleA1Drop(e)}
              >
                {bgm ? (() => {
                  const bgmWidthPx = Math.max(140, totalDurationSec * pxPerSec);
                  const fadeInSec = bgm.fadeInSec ?? 1.0;
                  const fadeOutSec = bgm.fadeOutSec ?? 2.0;
                  const fadeInPx = Math.min(bgmWidthPx * 0.45, Math.round(fadeInSec * pxPerSec));
                  const fadeOutPx = Math.min(bgmWidthPx * 0.45, Math.round(fadeOutSec * pxPerSec));
                  return (
                    <button
                      type="button"
                      className="nle-bgm-block"
                      style={{
                        insetInlineStart: '0px',
                        inlineSize: `${bgmWidthPx}px`,
                      }}
                      title={`คลิกเพื่อปรับเพลง BGM • Fade-in ${fadeInSec.toFixed(1)}s / Fade-out ${fadeOutSec.toFixed(1)}s`}
                      onClick={() => setActiveInspectorTab('music')}
                    >
                      {fadeInPx >= 4 && (
                        <span
                          className="nle-bgm-fade-ramp is-in"
                          style={{ inlineSize: `${fadeInPx}px` }}
                          aria-hidden="true"
                        />
                      )}
                      {fadeOutPx >= 4 && (
                        <span
                          className="nle-bgm-fade-ramp is-out"
                          style={{ inlineSize: `${fadeOutPx}px` }}
                          aria-hidden="true"
                        />
                      )}
                      <AudioWaveformSvg
                        mediaUrl={bgm.mediaUrl}
                        trimStartSec={bgm.startSec ?? 0}
                        durationSec={totalDurationSec}
                        sourceDurationSec={bgm.durationSec ?? 0}
                        color="#93c5fd"
                      />
                      <span className="nle-bgm-label" style={{ position: 'relative', zIndex: 1 }}>
                        ♪ {bgm.name} • เริ่ม {formatRulerSec(bgm.startSec ?? 0)} •{' '}
                        {Math.round(bgm.volume * 100)}%
                        {fadeInSec > 0 ? ` • ↗${fadeInSec.toFixed(1)}s` : ''}
                        {fadeOutSec > 0 ? ` • ↘${fadeOutSec.toFixed(1)}s` : ''}
                        {bgm.duckSpeech ? ' • Auto-Duck' : ''}
                      </span>
                    </button>
                  );
                })() : (
                  <div className="nle-lane-empty">
                    <button
                      type="button"
                      className="nle-tool-btn"
                      disabled={!hasBackend}
                      onClick={handleQuickAddBgm}
                    >
                      + เพิ่ม หรือลากไฟล์เพลง MP3/WAV มาวางบนแทร็ก A1
                    </button>
                    <input
                      ref={bgmInputRef}
                      type="file"
                      accept={getAudioInputAccept()}
                      className="file-input-hidden"
                      tabIndex={-1}
                      aria-hidden="true"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) {
                          void setBgmFromBrowserFile(f).catch((err) => {
                            setGlobalNotice(`เพิ่มเพลงไม่สำเร็จ: ${(err as Error).message}`);
                          });
                        }
                        e.target.value = '';
                      }}
                    />
                  </div>
                )}
              </div>

              <div
                className="nle-playhead"
                style={{ insetInlineStart: `${playheadLeftPx}px` }}
                aria-hidden="true"
              >
                <div className="nle-playhead-head" />
                <div className="nle-playhead-line" />
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
