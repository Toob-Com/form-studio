import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type {
  AiMusicSegment,
  GeminiModelId,
  GeneratedAudioResult,
} from '../../shared/types';
import { useProject } from '../context/ProjectContext';
import * as backend from '../services/backendClient';
import { getAudioInputAccept } from '../utils/audioFilePicker';

const MUSIC_STYLE_PRESETS: Array<{ id: string; label: string; prompt: string; bpm: number }> = [
  {
    id: 'thai-spa',
    label: 'สปาไทยผ่อนคลาย',
    prompt:
      'Calm Thai wellness spa background music with gentle acoustic guitar, soft warm piano, light bamboo flute accents, and airy ambient pads.',
    bpm: 75,
  },
  {
    id: 'clinic-lofi',
    label: 'Lo-fi คลินิกอบอุ่น',
    prompt:
      'Warm modern wellness lounge lo-fi beat with mellow Rhodes electric piano, soft brushed drums, and cozy relaxing atmosphere.',
    bpm: 85,
  },
  {
    id: 'reels-upbeat',
    label: 'บีตสนุก Reels/TikTok',
    prompt:
      'Upbeat modern lifestyle pop background track with crisp groove, cheerful pluck synths, bright percussion, and uplifting energy.',
    bpm: 118,
  },
  {
    id: 'warm-acoustic',
    label: 'อะคูสติกสบายๆ',
    prompt:
      'Warm acoustic guitar fingerpicking melody with light shaker percussion and cozy sunny cafe vibe.',
    bpm: 96,
  },
  {
    id: 'corporate-clean',
    label: 'พรีเซนต์มืออาชีพ',
    prompt:
      'Clean inspiring corporate ambient background music with soft piano arpeggios, muted guitar harmonics, and light rhythmic pulse.',
    bpm: 108,
  },
];

function formatClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, '0')}`;
}

const ENERGY_BADGE: Record<AiMusicSegment['energy'], { label: string; cls: string }> = {
  low: { label: 'นุ่มนวล / ผ่อนคลาย', cls: 'is-low' },
  medium: { label: 'จังหวะกำลังดี', cls: 'is-med' },
  high: { label: 'พีค / เร้าใจ', cls: 'is-high' },
};

export const MusicPanel: React.FC = () => {
  const { t, i18n } = useTranslation();
  const {
    isElectron,
    hasBackend,
    clips,
    subtitles,
    totalDurationSec,
    bgm,
    setBgm,
    pickBgmFile,
    setBgmFromBrowserFile,
    setBgmFromGeneratedAudio,
    musicAnalysis,
    setMusicAnalysis,
    aiSettings,
    setIsPlaying,
    setPlayheadSec,
    setGlobalNotice,
  } = useProject();

  const [analyzing, setAnalyzing] = useState(false);
  const [error, setError] = useState('');
  const [goalHint, setGoalHint] = useState('');
  const [auditioning, setAuditioning] = useState(false);
  const [auditionSec, setAuditionSec] = useState(0);

  // AI Music Generation (Lyria 3.5) state
  const [musicPrompt, setMusicPrompt] = useState(MUSIC_STYLE_PRESETS[0].prompt);
  const [selectedPresetLabel, setSelectedPresetLabel] = useState(MUSIC_STYLE_PRESETS[0].label);
  const [musicBpm, setMusicBpm] = useState<number>(MUSIC_STYLE_PRESETS[0].bpm);
  const [instrumentalOnly, setInstrumentalOnly] = useState(true);
  const [targetDurOption, setTargetDurOption] = useState<'auto' | '30' | '60' | '90' | '120'>('auto');
  const [generatingMusic, setGeneratingMusic] = useState(false);
  const [suggestingMusic, setSuggestingMusic] = useState(false);
  const [musicStatusMsg, setMusicStatusMsg] = useState('');
  const [musicGenError, setMusicGenError] = useState('');
  const [generatedMusicDraft, setGeneratedMusicDraft] = useState<GeneratedAudioResult | null>(null);
  const cancelMusicRef = useRef<(() => void) | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const auditionAudioRef = useRef<HTMLAudioElement>(null);
  const audioAccept = getAudioInputAccept();

  useEffect(() => {
    // Stop audition when BGM changes or unmounts
    const audio = auditionAudioRef.current;
    if (audio && !audio.paused) {
      audio.pause();
    }
    setAuditioning(false);
  }, [bgm?.path]);

  const handlePickBgm = () => {
    setError('');
    if (isElectron) {
      void pickBgmFile().catch((err) => {
        setError((err as Error).message);
      });
    } else {
      fileInputRef.current?.click();
    }
  };

  const handleBrowserFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    try {
      await setBgmFromBrowserFile(file);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      e.target.value = '';
    }
  };

  const stopAudition = () => {
    const audio = auditionAudioRef.current;
    if (audio && !audio.paused) {
      audio.pause();
    }
    setAuditioning(false);
  };

  const auditionAt = (sec: number) => {
    const audio = auditionAudioRef.current;
    if (!audio || !bgm?.mediaUrl) return;
    // Pause main timeline preview so audio tracks don't overlap
    setIsPlaying(false);
    audio.currentTime = Math.max(0, sec);
    audio.volume = Math.max(0.05, Math.min(1, bgm.volume ?? 0.35));
    void audio
      .play()
      .then(() => setAuditioning(true))
      .catch((err) => setError(`ไม่สามารถเล่นเสียงตัวอย่างได้: ${(err as Error).message}`));
  };

  const toggleAudition = () => {
    if (auditioning) {
      stopAudition();
    } else {
      auditionAt(bgm?.startSec ?? 0);
    }
  };

  const applyStartSec = (startSec: number, label?: string) => {
    const safeStart = Number(Math.max(0, startSec).toFixed(1));
    setBgm((prev) => (prev ? { ...prev, startSec: safeStart } : prev));
    if (label) {
      setGlobalNotice(`ตั้งจุดเริ่มเพลงที่ ${formatClock(safeStart)} (${label}) แล้ว`);
    }
  };

  const handlePreviewWithVideo = (startSec?: number) => {
    stopAudition();
    if (typeof startSec === 'number') {
      applyStartSec(startSec);
    }
    setPlayheadSec(0);
    setIsPlaying(true);
  };

  const handleAnalyzeMusic = async () => {
    if (!bgm?.path) return;
    if (!aiSettings?.hasApiKey) {
      setError('กรุณาตั้งค่า Gemini API Key ที่ปุ่ม "ตั้งค่า AI" ด้านบนก่อน');
      return;
    }
    setError('');
    setAnalyzing(true);
    try {
      const model: GeminiModelId = aiSettings.defaultModel || 'gemini-4-hydrogen';
      const result = await backend.analyzeMusicBeats({
        audioPath: bgm.path,
        audioName: bgm.name,
        videoDurationSec: totalDurationSec || 15,
        clips,
        goal: goalHint.trim() || undefined,
        model,
        language: i18n.language === 'en' ? 'en' : 'th',
      });
      setMusicAnalysis(result);
      setGlobalNotice(
        `AI วิเคราะห์เพลงเสร็จแล้ว (${result.bpmEstimate} BPM • พบ ${result.recommendedSegments.length} ท่อนแนะนำ)`
      );
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setAnalyzing(false);
    }
  };

  const handleSuggestMusicPrompt = async () => {
    if (!aiSettings?.hasApiKey) {
      setMusicGenError('กรุณาตั้งค่า Gemini API Key ก่อนใช้งาน AI แนะนำโจทย์เพลง');
      return;
    }
    setMusicGenError('');
    setSuggestingMusic(true);
    try {
      const suggested = await backend.suggestMusicPrompt({
        clips,
        subtitles,
        goal: goalHint.trim() || undefined,
        model: aiSettings.defaultModel || 'gemini-4-hydrogen',
      });
      if (suggested) {
        setMusicPrompt(suggested);
        setSelectedPresetLabel('แนะนำจากคลิป');
        setGlobalNotice('AI แนะนำโจทย์สไตล์เพลงให้แล้ว สามารถกดสร้างเพลงได้เลย');
      }
    } catch (err) {
      setMusicGenError((err as Error).message);
    } finally {
      setSuggestingMusic(false);
    }
  };

  const handleGenerateMusic = async () => {
    if (!musicPrompt.trim()) {
      setMusicGenError('กรุณาอธิบายสไตล์เพลงที่ต้องการก่อน');
      return;
    }
    if (!aiSettings?.hasApiKey) {
      setMusicGenError('กรุณาตั้งค่า Gemini API Key ที่ปุ่ม "ตั้งค่า AI" ด้านบนก่อน');
      return;
    }
    setMusicGenError('');
    setGeneratingMusic(true);
    setMusicStatusMsg('กำลังส่งคำสั่งสร้างเพลงไปยัง Lyria 3.5...');
    try {
      const targetDurationSec =
        targetDurOption === 'auto'
          ? Math.max(20, Math.min(120, Math.round(totalDurationSec || 45)))
          : Number(targetDurOption);
      const res = await backend.generateMusicTrack(
        {
          prompt: musicPrompt.trim(),
          instrumental: instrumentalOnly,
          targetDurationSec,
          bpmHint: musicBpm,
          styleLabel: selectedPresetLabel,
        },
        (msg) => setMusicStatusMsg(msg),
        (cancelFn) => {
          cancelMusicRef.current = cancelFn;
        }
      );
      if (res) {
        setGeneratedMusicDraft(res);
        setGlobalNotice(
          res.cached
            ? `ดึงเพลง AI จากแคชทันที (${res.durationSec.toFixed(1)}s)`
            : `สังเคราะห์เพลงประกอบเสร็จแล้ว (${res.durationSec.toFixed(1)}s) ลองฟังก่อนกดใช้เป็น BGM ได้เลย`
        );
      }
    } catch (err) {
      setMusicGenError((err as Error).message);
    } finally {
      cancelMusicRef.current = null;
      setGeneratingMusic(false);
      setMusicStatusMsg('');
    }
  };

  const songDuration = bgm?.durationSec && bgm.durationSec > 0 ? bgm.durationSec : 180;
  const currentStartSec = bgm?.startSec ?? 0;

  return (
    <div className="inspector-section">
      <div className="panel-header">
        <span className="muted-text">เพลงประกอบ & จังหวะ (BGM)</span>
        <button
          type="button"
          className="btn-primary btn-sm"
          disabled={!hasBackend}
          onClick={handlePickBgm}
        >
          {bgm ? 'เปลี่ยนเพลง' : '+ เลือกไฟล์เพลง'}
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept={audioAccept}
          className="file-input-hidden"
          tabIndex={-1}
          aria-hidden="true"
          onChange={(e) => void handleBrowserFile(e)}
        />
      </div>

      {error && (
        <div className="error-box" role="alert">
          {error}
        </div>
      )}

      {/* AI Background Music Generator (Lyria 3.5) */}
      <div className="overlay-card">
        <div className="panel-header">
          <strong>✨ สร้างเพลงประกอบใหม่ด้วย AI (Lyria 3.5)</strong>
          {generatedMusicDraft && typeof generatedMusicDraft.quotaRemaining === 'number' && (
            <span className="nle-badge-subtle" title="โควตาสร้างเพลงคงเหลือในชั่วโมงนี้">
              เหลือ {generatedMusicDraft.quotaRemaining}/{generatedMusicDraft.quotaLimit ?? 10}
            </span>
          )}
        </div>

        <div className="field-group">
          <span className="field-label">สไตล์เพลงสำเร็จรูป</span>
          <div className="overlay-quick-chips">
            {MUSIC_STYLE_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                className={`btn-sm ${musicPrompt === preset.prompt ? 'btn-primary' : ''}`}
                onClick={() => {
                  setMusicPrompt(preset.prompt);
                  setSelectedPresetLabel(preset.label);
                  setMusicBpm(preset.bpm);
                }}
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>

        <div className="field-group">
          <div className="overlay-slider-head">
            <label htmlFor="ai-music-prompt">คำอธิบายสไตล์เพลง</label>
            <button
              type="button"
              className="btn-sm"
              disabled={suggestingMusic || !hasBackend}
              onClick={() => void handleSuggestMusicPrompt()}
            >
              {suggestingMusic ? 'กำลังวิเคราะห์...' : '✨ แนะนำจากคลิป'}
            </button>
          </div>
          <textarea
            id="ai-music-prompt"
            rows={3}
            placeholder="เช่น เพลงสปาไทยผ่อนคลาย เปียโนนุ่มๆ กีตาร์โปร่งเบาๆ ไม่มีเสียงร้อง"
            value={musicPrompt}
            onChange={(e) => setMusicPrompt(e.target.value)}
          />
        </div>

        <div className="timeline-controls">
          <div className="field-group">
            <label htmlFor="ai-music-dur">ความยาวเป้าหมาย</label>
            <select
              id="ai-music-dur"
              value={targetDurOption}
              onChange={(e) =>
                setTargetDurOption(e.target.value as 'auto' | '30' | '60' | '90' | '120')
              }
            >
              <option value="auto">
                ตามความยาวคลิป (~{Math.max(20, Math.round(totalDurationSec || 45))} วิ)
              </option>
              <option value="30">ประมาณ 30 วินาที</option>
              <option value="60">ประมาณ 60 วินาที</option>
              <option value="90">ประมาณ 90 วินาที</option>
              <option value="120">ประมาณ 120 วินาที</option>
            </select>
          </div>
        </div>

        <label className="checkbox-row">
          <input
            type="checkbox"
            checked={instrumentalOnly}
            onChange={(e) => setInstrumentalOnly(e.target.checked)}
          />
          <span>เพลงบรรเลงล้วน ไม่มีเสียงร้อง (แนะนำสำหรับ BGM)</span>
        </label>

        <div className="inline-row">
          <button
            type="button"
            className="btn-primary"
            style={{ flex: 1 }}
            disabled={generatingMusic || !hasBackend || !musicPrompt.trim()}
            onClick={() => void handleGenerateMusic()}
          >
            {generatingMusic ? 'กำลังสังเคราะห์เพลง...' : '🎵 สร้างเพลงประกอบ AI'}
          </button>
          {generatingMusic && (
            <button
              type="button"
              className="btn-danger btn-sm"
              onClick={() => cancelMusicRef.current?.()}
            >
              ยกเลิก
            </button>
          )}
        </div>

        {generatingMusic && musicStatusMsg && (
          <div className="muted-text" style={{ fontSize: '0.78rem' }}>
            {musicStatusMsg}
          </div>
        )}

        {musicGenError && (
          <div className="error-box" role="alert">
            {musicGenError}
          </div>
        )}

        {generatedMusicDraft && (
          <div className="ai-plan-box">
            <strong>
              เพลงพร้อมลองฟัง ({generatedMusicDraft.durationSec.toFixed(1)}s)
              {generatedMusicDraft.cached ? ' • แคช' : ''}
            </strong>
            <audio
              controls
              src={generatedMusicDraft.mediaUrl}
              style={{ inlineSize: '100%', blockSize: '36px' }}
            />
            <button
              type="button"
              className="btn-sm btn-primary"
              onClick={() => setBgmFromGeneratedAudio(generatedMusicDraft)}
            >
              ✓ ใช้เพลงนี้เป็น BGM
            </button>
          </div>
        )}
      </div>

      {!bgm ? (
        <div className="empty-state">
          <p className="muted-text">
            เพิ่มเพลงประกอบ MP3 / WAV / M4A เพื่อฟังเสียงเพลงพร้อมวิดีโอขณะพรีวิว
            และให้ Google AI ช่วยหาท่อนเพลงที่เข้าจังหวะได้ทันที
          </p>
        </div>
      ) : (
        <>
          <audio
            ref={auditionAudioRef}
            src={bgm.mediaUrl}
            preload="auto"
            onTimeUpdate={(e) => setAuditionSec(e.currentTarget.currentTime)}
            onEnded={() => setAuditioning(false)}
          />

          <div className="overlay-card">
            <div className="panel-header">
              <strong className="overlay-card-name" title={bgm.name}>
                ♪ {bgm.name}
              </strong>
              <button
                type="button"
                className="btn-icon btn-danger"
                title={t('clearBgm')}
                onClick={() => {
                  stopAudition();
                  setMusicAnalysis(null);
                  setBgm(null);
                }}
              >
                ✕
              </button>
            </div>

            <div className="muted-text">
              ความยาวเพลง: {bgm.durationSec ? `${formatClock(bgm.durationSec)} (${bgm.durationSec.toFixed(1)}s)` : 'ไม่ทราบ'} •
              จุดเริ่มใช้: <strong>{formatClock(currentStartSec)}</strong>
            </div>

            {/* Start point slider */}
            <div className="form-group">
              <div className="overlay-slider-head">
                <label htmlFor="bgm-start-slider">จุดเริ่มของเพลง (Start Offset)</label>
                <span className="overlay-val-pill">
                  {formatClock(currentStartSec)} ({currentStartSec.toFixed(1)}s)
                </span>
              </div>
              <input
                id="bgm-start-slider"
                type="range"
                min={0}
                max={Math.max(0, Number((songDuration - 1).toFixed(1)))}
                step={0.5}
                value={Math.min(currentStartSec, Math.max(0, songDuration - 1))}
                onChange={(e) => applyStartSec(Number(e.target.value))}
              />
              <div className="inline-row">
                <input
                  type="number"
                  aria-label="จุดเริ่มเพลง (วินาที)"
                  min={0}
                  max={Math.max(0, songDuration - 0.5)}
                  step={0.5}
                  value={currentStartSec}
                  onChange={(e) => applyStartSec(Number(e.target.value) || 0)}
                  style={{ maxInlineSize: '96px' }}
                />
                <button
                  type="button"
                  className="btn-sm"
                  disabled={!bgm.mediaUrl}
                  onClick={toggleAudition}
                >
                  {auditioning ? `⏹ หยุด (${formatClock(auditionSec)})` : '▶ ลองฟังท่อนนี้'}
                </button>
                <button
                  type="button"
                  className="btn-sm"
                  disabled={clips.length === 0}
                  title="เล่นวิดีโอพร้อมเพลงจากต้นคลิปทันที"
                  onClick={() => handlePreviewWithVideo()}
                >
                  🎬 พรีวิวคู่ภาพ
                </button>
              </div>
            </div>

            {/* Volume */}
            <div className="form-group">
              <div className="overlay-slider-head">
                <label htmlFor="music-vol-slider">{t('bgmVolume')}</label>
                <span className="overlay-val-pill">{Math.round(bgm.volume * 100)}%</span>
              </div>
              <input
                id="music-vol-slider"
                type="range"
                min={0.05}
                max={1}
                step={0.05}
                value={bgm.volume}
                onChange={(e) => {
                  const vol = Number(e.target.value);
                  setBgm((prev) => (prev ? { ...prev, volume: vol } : prev));
                  if (auditionAudioRef.current) auditionAudioRef.current.volume = vol;
                }}
              />
            </div>

            {/* BGM Fade-In */}
            <div className="form-group">
              <div className="overlay-slider-head">
                <label htmlFor="bgm-fade-in-slider">↗ ค่อยๆ ดังขึ้นตอนเปิดเพลง (Fade-in)</label>
                <span className="overlay-val-pill">
                  {(bgm.fadeInSec ?? 1.0) > 0 ? `${(bgm.fadeInSec ?? 1.0).toFixed(1)} วิ` : 'ปิด'}
                </span>
              </div>
              <input
                id="bgm-fade-in-slider"
                type="range"
                min={0}
                max={5}
                step={0.2}
                value={bgm.fadeInSec ?? 1.0}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setBgm((prev) => (prev ? { ...prev, fadeInSec: v } : prev));
                }}
              />
            </div>

            {/* BGM Fade-Out */}
            <div className="form-group">
              <div className="overlay-slider-head">
                <label htmlFor="bgm-fade-out-slider">↘ ค่อยๆ เฟดลงตอนจบเพลง (Fade-out)</label>
                <span className="overlay-val-pill">
                  {(bgm.fadeOutSec ?? 2.0) > 0 ? `${(bgm.fadeOutSec ?? 2.0).toFixed(1)} วิ` : 'ปิด'}
                </span>
              </div>
              <input
                id="bgm-fade-out-slider"
                type="range"
                min={0}
                max={8}
                step={0.2}
                value={bgm.fadeOutSec ?? 2.0}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setBgm((prev) => (prev ? { ...prev, fadeOutSec: v } : prev));
                }}
              />
              <div className="overlay-quick-chips">
                {[0, 1, 2, 3, 4].map((sec) => (
                  <button
                    key={sec}
                    type="button"
                    className={`btn-sm ${Math.abs((bgm.fadeOutSec ?? 2.0) - sec) < 0.05 ? 'btn-primary' : ''}`}
                    onClick={() => setBgm((prev) => (prev ? { ...prev, fadeOutSec: sec } : prev))}
                  >
                    {sec === 0 ? 'ปิด' : `${sec} วิ`}
                  </button>
                ))}
                <button
                  type="button"
                  className="btn-sm"
                  disabled={clips.length === 0}
                  title="กระโดดไปฟัง 5 วินาทีสุดท้ายเพื่อทดสอบจังหวะเฟดจบ"
                  onClick={() => {
                    stopAudition();
                    setPlayheadSec(Math.max(0, Number((totalDurationSec - 5).toFixed(2))));
                    setIsPlaying(true);
                  }}
                >
                  ▶ ฟังช่วงจบ
                </button>
              </div>
            </div>

            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={bgm.duckSpeech}
                onChange={(e) =>
                  setBgm((prev) => (prev ? { ...prev, duckSpeech: e.target.checked } : prev))
                }
              />
              <span>{t('bgmDuck')}</span>
            </label>

            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={bgm.loop}
                onChange={(e) =>
                  setBgm((prev) => (prev ? { ...prev, loop: e.target.checked } : prev))
                }
              />
              <span>เล่นวนอัตโนมัติหากเพลงสั้นกว่าวิดีโอ (Loop)</span>
            </label>
          </div>

          {/* AI Music Beat / Hook Finder */}
          <div className="overlay-card">
            <strong>✨ ให้ AI หาจังหวะ / ท่อนเพลงที่เหมาะ (Gemini)</strong>
            <p className="muted-text">
              AI จะฟังเพลงนี้แล้วหาท่อนอินโทร ท่อนฮุก และจังหวะบีตที่เหมาะกับความยาววิดีโอ (
              {totalDurationSec || 15}s)
            </p>
            <input
              type="text"
              placeholder="สไตล์ที่อยากได้ (เช่น ผ่อนคลายสปา, บีตสนุกเปิดคลิปเร็ว)"
              value={goalHint}
              onChange={(e) => setGoalHint(e.target.value)}
            />
            <button
              type="button"
              className="btn-primary"
              disabled={analyzing || !hasBackend}
              onClick={() => void handleAnalyzeMusic()}
            >
              {analyzing ? 'กำลังฟังและวิเคราะห์จังหวะเพลง...' : '✨ วิเคราะห์และหาท่อนเพลงที่เหมาะสม'}
            </button>

            {musicAnalysis && (
              <div className="music-ai-result">
                <div className="music-ai-meta">
                  <span className="nle-badge-subtle">~{musicAnalysis.bpmEstimate} BPM</span>
                  <span className="nle-badge-subtle">{musicAnalysis.mood}</span>
                </div>
                {musicAnalysis.summary && <p className="muted-text">{musicAnalysis.summary}</p>}

                <div className="music-seg-list">
                  {musicAnalysis.recommendedSegments.map((seg, idx) => {
                    const isSelected = Math.abs(currentStartSec - seg.startSec) < 0.3;
                    const energyMeta = ENERGY_BADGE[seg.energy] ?? ENERGY_BADGE.medium;
                    return (
                      <div
                        key={`${seg.startSec}-${idx}`}
                        className={`music-seg-card ${isSelected ? 'is-active' : ''}`}
                      >
                        <div className="music-seg-head">
                          <strong>{seg.label}</strong>
                          <span className={`music-energy-pill ${energyMeta.cls}`}>
                            {energyMeta.label}
                          </span>
                        </div>
                        <div className="muted-text">
                          ช่วง {formatClock(seg.startSec)} – {formatClock(seg.endSec)} ({seg.startSec}s)
                        </div>
                        {seg.reason && <div className="music-seg-reason">{seg.reason}</div>}
                        <div className="inline-row">
                          <button
                            type="button"
                            className="btn-sm"
                            onClick={() => auditionAt(seg.startSec)}
                          >
                            ▶ ลองฟัง
                          </button>
                          <button
                            type="button"
                            className="btn-sm btn-primary"
                            onClick={() => applyStartSec(seg.startSec, seg.label)}
                          >
                            {isSelected ? '✓ กำลังใช้จุดนี้' : 'ใช้จุดเริ่มนี้'}
                          </button>
                          <button
                            type="button"
                            className="btn-sm"
                            disabled={clips.length === 0}
                            onClick={() => handlePreviewWithVideo(seg.startSec)}
                          >
                            🎬 เล่นคู่ภาพ
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {musicAnalysis.beatMarkersSec.length > 0 && (
                  <div className="overlay-quick-assets">
                    <span className="muted-text">จุดจังหวะเด่น (คลิกตั้งเป็นจุดเริ่มเพลง):</span>
                    <div className="overlay-quick-chips">
                      {musicAnalysis.beatMarkersSec.map((sec, idx) => (
                        <button
                          key={`${sec}-${idx}`}
                          type="button"
                          className="btn-sm"
                          onClick={() => applyStartSec(sec, `บีต ${formatClock(sec)}`)}
                        >
                          ♪ {formatClock(sec)}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
};
