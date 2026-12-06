import React from 'react';
import { useTranslation } from 'react-i18next';
import type { ColorFilterPreset, ImageMotionPreset, TransitionType } from '../../shared/types';
import { COLOR_FILTER_PRESETS } from '../../shared/labels';
import { getClipOutputDurationSec, getEffectiveClipSpeed } from '../../shared/timelineUtils';
import { useProject } from '../context/ProjectContext';

const CLIP_SPEED_PRESETS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3];
const GLOBAL_SPEED_PRESETS = [0.75, 1, 1.25, 1.5, 2];

const TRANSITION_LABELS: Record<TransitionType, string> = {
  cut: 'ตัดตรง (Hard Cut)',
  fade: 'เฟดละมุน (Crossfade)',
  fadeblack: 'เฟดผ่านสีดำ (Fade Black)',
  wipeleft: 'ปาดซ้าย (Wipe Left)',
  smoothleft: 'เลื่อนนุ่มนวล (Smooth Left)',
  slideleft: 'สไลด์ซ้าย (Slide Left)',
  zoomin: 'ซูมเข้า (Zoom In)',
};

const IMAGE_MOTION_OPTIONS: Array<{ id: ImageMotionPreset; label: string }> = [
  { id: 'none', label: 'นิ่ง' },
  { id: 'zoom-in', label: '🔍 ซูมเข้า' },
  { id: 'zoom-out', label: '🔎 ซูมออก' },
  { id: 'pan-left', label: '⬅ แพนซ้าย' },
  { id: 'pan-right', label: '➡ แพนขวา' },
];

export const ClipInspector: React.FC = () => {
  const { t } = useTranslation();
  const {
    clips,
    selectedClip,
    globalSpeed,
    setGlobalSpeed,
    applySpeedToAllClips,
    transition,
    transitionDurationSec,
    updateClip,
    moveClip,
    splitClipAtTime,
    duplicateClip,
    removeClip,
  } = useProject();

  const idx = selectedClip ? clips.findIndex((c) => c.id === selectedClip.id) : -1;
  const clipSpeed = selectedClip?.speed ?? 1;
  const effectiveSpeed = selectedClip ? getEffectiveClipSpeed(selectedClip, globalSpeed) : 1;
  const outDur = selectedClip ? getClipOutputDurationSec(selectedClip, globalSpeed) : 0;
  const clipVolPct = Math.round((selectedClip?.volume ?? 1) * 100);
  const effTransition: TransitionType = selectedClip?.transitionIn ?? transition;
  const effTransDur = selectedClip?.transitionDurationSec ?? transitionDurationSec;

  return (
    <div className="inspector-section">
      {/* Master / Global speed section (always accessible) */}
      <div className="overlay-card">
        <div className="overlay-slider-head">
          <strong>⚡ ความเร็วภาพรวมทั้งวิดีโอ</strong>
          <span className="overlay-val-pill">{globalSpeed.toFixed(2).replace(/\.00$/, '')}x</span>
        </div>
        <input
          id="global-speed-slider"
          type="range"
          aria-label="ความเร็วภาพรวมทั้งวิดีโอ"
          min={0.5}
          max={2.5}
          step={0.05}
          value={globalSpeed}
          onChange={(e) => setGlobalSpeed(Number(e.target.value))}
        />
        <div className="speed-preset-row">
          {GLOBAL_SPEED_PRESETS.map((spd) => (
            <button
              key={spd}
              type="button"
              className={`btn-sm ${Math.abs(globalSpeed - spd) < 0.01 ? 'btn-primary' : ''}`}
              onClick={() => setGlobalSpeed(spd)}
            >
              {spd}x
            </button>
          ))}
        </div>
        {clips.some((c) => c.kind === 'video') && Math.abs(globalSpeed - 1) > 0.01 && (
          <button
            type="button"
            className="btn-sm"
            onClick={() => applySpeedToAllClips(globalSpeed)}
          >
            บันทึก {globalSpeed}x ลงทุกคลิปแล้วรีเซ็ตตัวคูณรวมเป็น 1x
          </button>
        )}
      </div>

      {!selectedClip ? (
        <p className="muted-text">
          คลิกเลือกคลิปบนไทม์ไลน์ V1 เพื่อปรับความเร็วเฉพาะคลิป เวลาเริ่ม ความยาว หรือเสียงของคลิปนั้น
        </p>
      ) : (
        <>
          <div className="inspector-clip-header">
            {selectedClip.kind === 'image' ? (
              <img className="media-thumb" src={selectedClip.mediaUrl} alt={selectedClip.name} />
            ) : (
              <video
                className="media-thumb"
                src={selectedClip.mediaUrl}
                muted
                preload="metadata"
              />
            )}
            <div className="media-meta">
              <div className="media-name" title={selectedClip.name}>
                #{idx + 1} {selectedClip.name}
              </div>
              <div className="media-badges">
                {selectedClip.kind === 'image' ? t('imageTag') : t('videoTag')} •{' '}
                {selectedClip.width}×{selectedClip.height} • {selectedClip.fps}fps • ต้นฉบับ{' '}
                {selectedClip.sourceDurationSec}s
              </div>
            </div>
          </div>

          <div className="timeline-controls">
            {selectedClip.kind === 'video' && (
              <div className="field-group">
                <label htmlFor="insp-trim-start">{t('trimStart')}</label>
                <input
                  id="insp-trim-start"
                  type="number"
                  min={0}
                  max={Math.max(0, selectedClip.sourceDurationSec - 0.5)}
                  step={0.5}
                  value={selectedClip.trimStartSec}
                  onChange={(e) =>
                    updateClip(selectedClip.id, {
                      trimStartSec: Number(e.target.value) || 0,
                    })
                  }
                />
              </div>
            )}

            <div className="field-group">
              <label htmlFor="insp-clip-dur">
                {selectedClip.kind === 'video' ? 'ช่วงจากต้นฉบับ (วิ)' : t('clipDuration')}
              </label>
              <input
                id="insp-clip-dur"
                type="number"
                min={0.5}
                max={selectedClip.kind === 'image' ? 30 : selectedClip.sourceDurationSec}
                step={0.5}
                value={selectedClip.durationSec}
                onChange={(e) =>
                  updateClip(selectedClip.id, {
                    durationSec: Number(e.target.value) || 1,
                  })
                }
              />
            </div>
          </div>

          <div className="overlay-card">
            <div className="overlay-slider-head">
              <strong>🎨 โทนสี / ฟิลเตอร์ภาพ</strong>
              <span className="overlay-val-pill">
                {COLOR_FILTER_PRESETS[selectedClip.colorFilter ?? 'none']?.label ?? 'ปกติ'}
              </span>
            </div>
            <div className="overlay-quick-chips">
              {(Object.keys(COLOR_FILTER_PRESETS) as ColorFilterPreset[]).map((filterId) => {
                const def = COLOR_FILTER_PRESETS[filterId];
                const active = (selectedClip.colorFilter ?? 'none') === filterId;
                return (
                  <button
                    key={filterId}
                    type="button"
                    className={`btn-sm ${active ? 'btn-primary' : ''}`}
                    aria-pressed={active}
                    onClick={() => updateClip(selectedClip.id, { colorFilter: filterId })}
                  >
                    {def.label}
                  </button>
                );
              })}
            </div>
            {clips.length > 1 && (
              <button
                type="button"
                className="btn-sm"
                style={{ marginTop: '6px' }}
                onClick={() => {
                  const chosen = selectedClip.colorFilter ?? 'none';
                  clips.forEach((c) => updateClip(c.id, { colorFilter: chosen }));
                }}
              >
                ใช้โทนสีนี้กับทุกคลิปในไทม์ไลน์
              </button>
            )}
          </div>

          {selectedClip.kind === 'video' && selectedClip.hasAudio && (
            <div className="overlay-card">
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={Boolean(selectedClip.voiceEnhance)}
                  onChange={(e) =>
                    updateClip(selectedClip.id, { voiceEnhance: e.target.checked })
                  }
                />
                <span>
                  <strong>🎙️ ปรับเสียงพูดให้ใส / ลดเสียงรบกวน (Voice Enhance)</strong>
                  <div className="muted-text" style={{ fontSize: '0.74rem' }}>
                    ตัดเสียงแอร์/พัดลมและปรับความคมชัดของเสียงพูดอัตโนมัติตอนส่งออก
                  </div>
                </span>
              </label>
            </div>
          )}

          {selectedClip.kind === 'image' && (
            <div className="overlay-card">
              <div className="overlay-slider-head">
                <strong>🎞️ การเคลื่อนไหวภาพนิ่ง (Ken Burns)</strong>
                <span className="overlay-val-pill">
                  {IMAGE_MOTION_OPTIONS.find((m) => m.id === (selectedClip.imageMotion ?? 'none'))?.label ?? 'นิ่ง'}
                </span>
              </div>
              <div className="overlay-quick-chips">
                {IMAGE_MOTION_OPTIONS.map((opt) => {
                  const active = (selectedClip.imageMotion ?? 'none') === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      className={`btn-sm ${active ? 'btn-primary' : ''}`}
                      aria-pressed={active}
                      onClick={() => updateClip(selectedClip.id, { imageMotion: opt.id })}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
              {clips.filter((c) => c.kind === 'image').length > 1 && (
                <button
                  type="button"
                  className="btn-sm"
                  style={{ marginTop: '6px' }}
                  onClick={() => {
                    const chosen = selectedClip.imageMotion ?? 'none';
                    clips
                      .filter((c) => c.kind === 'image')
                      .forEach((c) => updateClip(c.id, { imageMotion: chosen }));
                  }}
                >
                  ใช้การเคลื่อนไหวนี้กับภาพนิ่งทั้งหมด
                </button>
              )}
            </div>
          )}

          {selectedClip.kind === 'video' && (
            <div className="overlay-card">
              <div className="overlay-slider-head">
                <label htmlFor="insp-clip-speed">ความเร็วเฉพาะคลิปนี้</label>
                <span className="overlay-val-pill">
                  {clipSpeed.toFixed(2).replace(/\.00$/, '')}x
                  {Math.abs(globalSpeed - 1) > 0.01 ? ` (รวม ${effectiveSpeed}x)` : ''}
                </span>
              </div>
              <input
                id="insp-clip-speed"
                type="range"
                min={0.25}
                max={4}
                step={0.05}
                value={clipSpeed}
                onChange={(e) =>
                  updateClip(selectedClip.id, { speed: Number(e.target.value) })
                }
              />
              <div className="speed-preset-row">
                {CLIP_SPEED_PRESETS.map((spd) => (
                  <button
                    key={spd}
                    type="button"
                    className={`btn-sm ${Math.abs(clipSpeed - spd) < 0.01 ? 'btn-primary' : ''}`}
                    onClick={() => updateClip(selectedClip.id, { speed: spd })}
                  >
                    {spd}x
                  </button>
                ))}
              </div>
              <div className="muted-text">
                ความยาวจริงบนไทม์ไลน์: <strong>{outDur.toFixed(2)}s</strong> (ต้นฉบับ{' '}
                {selectedClip.durationSec}s ÷ {effectiveSpeed}x)
              </div>
            </div>
          )}

          {selectedClip.kind === 'video' && selectedClip.hasAudio && (
            <div className="overlay-card">
              <div className="overlay-slider-head">
                <label htmlFor="insp-clip-vol">ระดับเสียงของคลิปนี้</label>
                <span className="overlay-val-pill">
                  {selectedClip.muted ? 'ปิดเสียง' : `${clipVolPct}%`}
                </span>
              </div>
              {!selectedClip.muted && (
                <input
                  id="insp-clip-vol"
                  type="range"
                  min={0}
                  max={200}
                  step={5}
                  value={clipVolPct}
                  onChange={(e) =>
                    updateClip(selectedClip.id, {
                      volume: Number((Number(e.target.value) / 100).toFixed(2)),
                    })
                  }
                />
              )}
              <label htmlFor="insp-mute" className="checkbox-row">
                <input
                  id="insp-mute"
                  type="checkbox"
                  checked={Boolean(selectedClip.muted)}
                  onChange={(e) => updateClip(selectedClip.id, { muted: e.target.checked })}
                />
                <span>{t('muteClip')}</span>
              </label>
            </div>
          )}

          {idx > 0 && (
            <div className="overlay-card">
              <div className="overlay-slider-head">
                <label htmlFor="insp-clip-trans">⇄ รอยต่อก่อนเข้าคลิปนี้ (#{idx} → #{idx + 1})</label>
                {selectedClip.transitionIn && (
                  <span className="overlay-val-pill">ตั้งเฉพาะคลิป</span>
                )}
              </div>
              <select
                id="insp-clip-trans"
                value={selectedClip.transitionIn ?? '__default__'}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val === '__default__') {
                    updateClip(selectedClip.id, {
                      transitionIn: undefined,
                      transitionDurationSec: undefined,
                    });
                  } else {
                    updateClip(selectedClip.id, { transitionIn: val as TransitionType });
                  }
                }}
              >
                <option value="__default__">
                  ใช้ค่าเริ่มต้นโปรเจกต์ ({TRANSITION_LABELS[transition]})
                </option>
                {(Object.keys(TRANSITION_LABELS) as TransitionType[]).map((key) => (
                  <option key={key} value={key}>
                    {TRANSITION_LABELS[key]}
                  </option>
                ))}
              </select>

              {effTransition !== 'cut' && (
                <div className="form-group">
                  <div className="overlay-slider-head">
                    <label htmlFor="insp-clip-trans-dur">ระยะรอยต่อช่วงนี้</label>
                    <span className="overlay-val-pill">{effTransDur.toFixed(1)}s</span>
                  </div>
                  <input
                    id="insp-clip-trans-dur"
                    type="range"
                    min={0.2}
                    max={2.0}
                    step={0.1}
                    value={effTransDur}
                    onChange={(e) =>
                      updateClip(selectedClip.id, {
                        transitionIn: effTransition,
                        transitionDurationSec: Number(e.target.value),
                      })
                    }
                  />
                  <span className="muted-text">
                    รอยต่อแบบซ้อนทับจะหักเวลารวมออก ~{effTransDur.toFixed(1)}s (เลือก "ตัดตรง" หากไม่ต้องการให้ซ้อน)
                  </span>
                </div>
              )}
            </div>
          )}

          {selectedClip.captionNote && (
            <div className="ai-plan-box">
              <strong>หมายเหตุจาก AI:</strong>
              <span>{selectedClip.captionNote}</span>
            </div>
          )}

          <div className="inline-row">
            <button
              type="button"
              className="btn-sm"
              title="ตัดแบ่งคลิปตรงเส้น Playhead (คีย์ลัด S)"
              onClick={() => splitClipAtTime()}
            >
              ✂ แบ่งคลิป (S)
            </button>
            <button
              type="button"
              className="btn-sm"
              disabled={idx <= 0}
              onClick={() => moveClip(selectedClip.id, 'up')}
            >
              ◀ ย้ายซ้าย
            </button>
            <button
              type="button"
              className="btn-sm"
              disabled={idx < 0 || idx >= clips.length - 1}
              onClick={() => moveClip(selectedClip.id, 'down')}
            >
              ย้ายขวา ▶
            </button>
            <button
              type="button"
              className="btn-sm"
              onClick={() => duplicateClip(selectedClip.id)}
            >
              ⧉ ทำซ้ำ
            </button>
            <button
              type="button"
              className="btn-sm btn-danger"
              onClick={() => removeClip(selectedClip.id)}
            >
              ✕ ลบ
            </button>
          </div>
        </>
      )}
    </div>
  );
};
