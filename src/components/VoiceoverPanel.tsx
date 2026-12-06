import React, { useEffect, useMemo, useRef, useState } from 'react';
import type {
  GeneratedAudioResult,
  TtsModelId,
  TtsVoiceName,
  VoiceoverClip,
  VoiceoverSpeakerMode,
} from '../../shared/types';
import { useProject } from '../context/ProjectContext';
import * as backend from '../services/backendClient';
import { loadAudioWaveform } from '../utils/audioWaveform';

const VOICE_OPTIONS: Array<{ id: TtsVoiceName; label: string }> = [
  { id: 'Kore', label: 'Kore — หญิง นุ่มชัด (แนะนำ)' },
  { id: 'Achernar', label: 'Achernar — หญิง นุ่มนวลสปา' },
  { id: 'Aoede', label: 'Aoede — หญิง สดใสเป็นกันเอง' },
  { id: 'Zephyr', label: 'Zephyr — หญิง กระฉับกระเฉง' },
  { id: 'Leda', label: 'Leda — หญิง อ่อนวัยสบายๆ' },
  { id: 'Charon', label: 'Charon — ชาย สุขุมน่าเชื่อถือ' },
  { id: 'Puck', label: 'Puck — ชาย สดใสกระชับ' },
  { id: 'Orus', label: 'Orus — ชาย หนักแน่นชัดเจน' },
  { id: 'Fenrir', label: 'Fenrir — ชาย พลังบวก' },
];

const STYLE_PRESETS: Array<{ id: string; label: string; prompt: string }> = [
  {
    id: 'spa',
    label: 'สปา/คลินิกนุ่มนวล',
    prompt: 'warm, calm, soothing Thai spa clinic narration, clear gentle pace',
  },
  {
    id: 'reels',
    label: 'Reels/TikTok สดใส',
    prompt: 'upbeat, friendly, engaging short-form social video narration, crisp pacing',
  },
  {
    id: 'expert',
    label: 'ผู้เชี่ยวชาญน่าเชื่อถือ',
    prompt: 'informative, trustworthy, clear professional tone, steady pacing',
  },
  {
    id: 'story',
    label: 'เล่าเรื่องอบอุ่น',
    prompt: 'natural, conversational, warm storytelling voice',
  },
];

function formatClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, '0')}`;
}

function expandThaiPronunciation(raw: string): string {
  return raw
    .replace(/https?:\/\/(?:www\.)?form-ttm\.com/gi, 'ฟอร์ม ขีด ที ที เอ็ม ดอท คอม')
    .replace(/www\.form-ttm\.com/gi, 'ดับเบิลยู ดับเบิลยู ดับเบิลยู ดอท ฟอร์ม ขีด ที ที เอ็ม ดอท คอม')
    .replace(/form-ttm\.com/gi, 'ฟอร์ม ขีด ที ที เอ็ม ดอท คอม')
    .replace(/@165nlhqz/gi, 'แอด หนึ่ง หก ห้า เอ็น แอล เอช คิว แซด')
    .replace(/\bFORM\s+TTM\b/gi, 'ฟอร์ม ที ที เอ็ม')
    .replace(/\bFORM\s+MASSAGE\b/gi, 'ฟอร์ม มาสสาจ');
}

export const VoiceoverPanel: React.FC = () => {
  const {
    hasBackend,
    clips,
    subtitles,
    setSubtitles,
    setBurnSubtitles,
    clipsDurationSec,
    playheadSec,
    toClipTime,
    toGlobalTime,
    setPlayheadSec,
    setIsPlaying,
    voiceovers,
    addVoiceoverClip,
    updateVoiceoverClip,
    splitVoiceoverClip,
    replaceVoiceoverWithSegments,
    alignVoiceoversToClips,
    removeVoiceoverClip,
    muteAllClips,
    aiSettings,
    setActiveInspectorTab,
    setGlobalNotice,
  } = useProject();

  const [speakerMode, setSpeakerMode] = useState<VoiceoverSpeakerMode>('single');
  const [model, setModel] = useState<TtsModelId>('gemini-3.8-flash-tts');
  const [language, setLanguage] = useState<'th' | 'en'>('th');
  const [voice, setVoice] = useState<TtsVoiceName>('Kore');
  const [voiceB, setVoiceB] = useState<TtsVoiceName>('Puck');
  const [style, setStyle] = useState<string>(STYLE_PRESETS[0].prompt);
  const [script, setScript] = useState('');
  const [speechText, setSpeechText] = useState('');
  const [goalHint, setGoalHint] = useState('');

  const [generating, setGenerating] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [suggesting, setSuggesting] = useState(false);
  const [transcribingVoId, setTranscribingVoId] = useState<string | null>(null);
  const [autoSplittingVoId, setAutoSplittingVoId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [draftResult, setDraftResult] = useState<GeneratedAudioResult | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const scriptInputRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (!generating) {
      setElapsedSec(0);
      return;
    }
    const startedAt = Date.now();
    const timer = window.setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - startedAt) / 1000));
    }, 500);
    return () => window.clearInterval(timer);
  }, [generating]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const activeText = (speechText.trim() || script).trim();
  const charCount = activeText.length;
  const pacingCps = useMemo(() => {
    const s = style.toLowerCase();
    const isSlow = /(slow|calm|soothing|gentle|spa|unhurried|นุ่ม|ช้า|สปา)/i.test(s);
    const isFast = /(upbeat|crisp|fast|energetic|reels|tiktok|กระชับ|เร็ว|สดใส)/i.test(s);
    if (isSlow && !isFast) return language === 'en' ? 12.5 : 10.0;
    if (isFast && !isSlow) return language === 'en' ? 15.5 : 12.5;
    return language === 'en' ? 14.0 : 11.2;
  }, [language, style]);
  const estDurationSec = useMemo(() => {
    if (!activeText) return 0;
    return Math.max(1, Number((activeText.length / pacingCps).toFixed(1)));
  }, [activeText, pacingCps]);
  const targetScriptChars = useMemo(
    () => (clipsDurationSec > 0 ? Math.max(24, Math.round(clipsDurationSec * pacingCps)) : 0),
    [clipsDurationSec, pacingCps]
  );
  const estDiffSec = clipsDurationSec > 0 && estDurationSec > 0 ? estDurationSec - clipsDurationSec : 0;

  const clipPlayheadSec = Math.max(0, toClipTime(playheadSec));
  const allVideoClipsMuted =
    clips.some((c) => c.kind === 'video') &&
    clips.filter((c) => c.kind === 'video').every((c) => Boolean(c.muted));

  const handlePullSubtitles = () => {
    if (subtitles.length === 0) {
      setError('ยังไม่มีซับไตเติลในไทม์ไลน์');
      return;
    }
    setError('');
    const combined = subtitles
      .map((c) => c.text.trim())
      .filter(Boolean)
      .join(' ');
    setScript(combined);
    setGlobalNotice(`ดึงข้อความจากซับไตเติล ${subtitles.length} บรรทัดมาใส่บทพากย์แล้ว`);
  };

  const handleSuggestScript = async (adjustExisting = false) => {
    if (!aiSettings?.hasApiKey) {
      setError('กรุณาตั้งค่า Gemini API Key ก่อนใช้งาน AI ร่างบทพากย์');
      return;
    }
    setError('');
    setSuggesting(true);
    try {
      const drafted = await backend.suggestVoiceoverScript({
        clips,
        subtitles,
        videoDurationSec: clipsDurationSec || 15,
        goal: goalHint.trim() || undefined,
        existingScript: adjustExisting && script.trim() ? script.trim() : undefined,
        pacingStyle: style.trim() || undefined,
        speakerMode,
        language,
        model: aiSettings.defaultModel || 'gemini-4-hydrogen',
      });
      if (drafted) {
        setScript(drafted);
        setGlobalNotice(
          adjustExisting
            ? 'AI ปรับความยาวบทพากย์ให้พอดีกับคลิปแล้ว สามารถตรวจคำก่อนกดสังเคราะห์ได้'
            : 'AI ร่างบทพากย์เสร็จแล้ว สามารถปรับแก้ข้อความก่อนกดสังเคราะห์ได้'
        );
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSuggesting(false);
    }
  };

  const handleCancelSynthesize = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setGenerating(false);
    setGlobalNotice('ยกเลิกการสังเคราะห์เสียงพากย์แล้ว');
  };

  const handleSynthesize = async () => {
    if (!activeText) {
      setError('กรุณาพิมพ์บทพากย์ หรือกดปุ่ม "✨ ให้ AI ร่างบทจากคลิป" ด้านบนก่อนสังเคราะห์เสียง');
      scriptInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      scriptInputRef.current?.focus();
      return;
    }
    if (!aiSettings?.hasApiKey) {
      setError('กรุณาตั้งค่า Gemini API Key ที่ปุ่ม "ตั้งค่า AI" ด้านบนก่อน');
      return;
    }
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setError('');
    setGenerating(true);
    try {
      const res = await backend.synthesizeSpeech(
        {
          script: script.trim() || activeText,
          speechText: speechText.trim() || undefined,
          speakerMode,
          voice,
          voiceB: speakerMode === 'dialogue' ? voiceB : undefined,
          style: style.trim() || undefined,
          language,
          model,
        },
        { signal: controller.signal, timeoutMs: 65_000 }
      );
      if (controller.signal.aborted) return;
      setDraftResult(res);
      setGlobalNotice(
        res.cached
          ? `ดึงเสียงพากย์จากแคชทันที (${res.durationSec.toFixed(1)}s — ไม่เสียโควตาเพิ่ม)`
          : `สังเคราะห์เสียงพากย์เสร็จแล้ว (${res.durationSec.toFixed(1)}s) ลองฟังก่อนกดวางลงไทม์ไลน์ได้เลย`
      );
    } catch (err) {
      if (controller.signal.aborted) {
        setError('');
      } else {
        setError((err as Error).message);
      }
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
      setGenerating(false);
    }
  };

  const handlePlaceDraft = (startAtClipSec: number, speed = 1.0) => {
    if (!draftResult) return;
    const clampedSpeed = Math.max(0.7, Math.min(1.4, Number(speed.toFixed(2))));
    addVoiceoverClip({
      path: draftResult.path,
      name: draftResult.name,
      mediaUrl: draftResult.mediaUrl,
      durationSec: draftResult.durationSec,
      sourceDurationSec: draftResult.durationSec,
      trimStartSec: 0,
      clipStartSec: Math.max(0, Number(startAtClipSec.toFixed(2))),
      volume: 1.0,
      speed: clampedSpeed,
      fadeInSec: 0.05,
      fadeOutSec: 0.1,
      enabled: true,
      script: script.trim(),
      speechText: speechText.trim() || undefined,
      voice,
      voiceB: speakerMode === 'dialogue' ? voiceB : undefined,
      speakerMode,
      style: style.trim() || undefined,
      language,
      model,
    });
  };

  const handleFitVoToClip = (vo: VoiceoverClip) => {
    const remainingClipSec = Math.max(0.5, clipsDurationSec - vo.clipStartSec);
    if (remainingClipSec <= 0.5 || vo.durationSec <= 0.1) return;
    const idealSpeed = vo.durationSec / remainingClipSec;
    const clampedSpeed = Math.max(0.75, Math.min(1.35, Number(idealSpeed.toFixed(2))));
    updateVoiceoverClip(vo.id, { speed: clampedSpeed });
    if (idealSpeed < 0.75) {
      setGlobalNotice(
        `ปรับความเร็วเป็น ${clampedSpeed.toFixed(2)}x แล้ว (เสียงเดิมสั้นกว่าคลิปมาก แนะนำให้กด "ปรับความยาวบทให้พอดีคลิป" หรือวางพากย์เพิ่มอีกท่อนเพื่อไม่ให้เสียงยาน)`
      );
    } else if (idealSpeed > 1.35) {
      setGlobalNotice(
        `ปรับความเร็วเป็น ${clampedSpeed.toFixed(2)}x แล้ว (เสียงเดิมยาวกว่าคลิปมาก แนะนำให้ย่อบทพากย์เพื่อให้ฟังสบาย)`
      );
    } else {
      setGlobalNotice(
        `ปรับความเร็วเสียงพากย์เป็น ${clampedSpeed.toFixed(2)}x ให้พอดีความยาวคลิป (${remainingClipSec.toFixed(1)}s) แล้ว`
      );
    }
  };

  const handleGenerateSubtitlesFromVo = async (vo: VoiceoverClip) => {
    if (!aiSettings?.hasApiKey) {
      setError('กรุณาตั้งค่า Gemini API Key ก่อนสร้างซับไตเติลจากเสียงพากย์');
      return;
    }
    setError('');
    setTranscribingVoId(vo.id);
    try {
      const cues = await backend.transcribeAudioFile({
        audioPath: vo.path,
        language: vo.language || 'th',
        offsetSec: vo.clipStartSec,
      });
      if (cues.length === 0) {
        setError('ไม่พบข้อความเสียงพูดสำหรับสร้างซับไตเติล');
        return;
      }
      setSubtitles((prev) =>
        [...prev, ...cues].sort((a, b) => a.startSec - b.startSec)
      );
      setBurnSubtitles(true);
      setGlobalNotice(`สร้างซับไตเติลจากเสียงพากย์เพิ่ม ${cues.length} บรรทัดแล้ว`);
      setActiveInspectorTab('subtitles');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setTranscribingVoId(null);
    }
  };

  const handleLoadVoIntoEditor = (vo: VoiceoverClip) => {
    if (vo.speakerMode) setSpeakerMode(vo.speakerMode);
    if (vo.model) setModel(vo.model);
    if (vo.language) setLanguage(vo.language);
    if (vo.voice) setVoice(vo.voice);
    if (vo.voiceB) setVoiceB(vo.voiceB);
    if (vo.style) setStyle(vo.style);
    if (vo.script) setScript(vo.script);
    setSpeechText(vo.speechText ?? '');
    setGlobalNotice('โหลดบทพากย์กลับเข้าช่องแก้ไขแล้ว');
  };

  const handleAutoSplitBySilence = async (vo: VoiceoverClip) => {
    if (!vo.mediaUrl) return;
    setError('');
    setAutoSplittingVoId(vo.id);
    try {
      const wf = await loadAudioWaveform(vo.mediaUrl);
      if (!wf || wf.speechSegments.length < 2) {
        setGlobalNotice(
          'ไม่พบช่วงเงียบที่ชัดเจนพอจะแบ่งอัตโนมัติ (แนะนำใช้ปุ่ม "✂️ แบ่งที่หัวอ่าน" หรือ "✂️ แบ่งครึ่ง" แทน)'
        );
        return;
      }
      const baseTrim = Math.max(0, vo.trimStartSec ?? 0);
      const segEnd = baseTrim + vo.durationSec;
      const voSpeed = Math.max(0.5, Math.min(2, vo.speed ?? 1));
      const relevant = wf.speechSegments
        .map((s) => ({
          startSec: Math.max(baseTrim, s.startSec),
          endSec: Math.min(segEnd, s.endSec),
        }))
        .filter((s) => s.endSec - s.startSec >= 0.25);

      if (relevant.length < 2) {
        setGlobalNotice('ช่วงเสียงนี้มีเพียง 1 ประโยคต่อเนื่อง ไม่พบจังหวะหยุดเพื่อแบ่งเพิ่ม');
        return;
      }

      const mapped = relevant.map((seg) => ({
        trimStartSec: seg.startSec,
        durationSec: seg.endSec - seg.startSec,
        clipStartSec: vo.clipStartSec + (seg.startSec - baseTrim) / voSpeed,
      }));
      replaceVoiceoverWithSegments(vo.id, mapped);
    } catch {
      setError('ไม่สามารถวิเคราะห์จังหวะเงียบของไฟล์เสียงได้');
    } finally {
      setAutoSplittingVoId(null);
    }
  };

  return (
    <div className="inspector-section">
      {/* Section 1: AI Voiceover Generator */}
      <div className="overlay-card">
        <div className="panel-header">
          <strong>🎙️ สังเคราะห์เสียงพากย์ AI (Gemini TTS)</strong>
          {draftResult && typeof draftResult.quotaRemaining === 'number' && (
            <span className="nle-badge-subtle" title="โควตาคงเหลือในชั่วโมงนี้">
              เหลือ {draftResult.quotaRemaining}/{draftResult.quotaLimit ?? 30}
            </span>
          )}
        </div>

        {/* Speaker Mode Toggle: Single (default) vs 2-Speaker Dialogue */}
        <div className="field-group">
          <span className="field-label">โหมดผู้พากย์</span>
          <div className="inline-row">
            <button
              type="button"
              className={`btn-sm ${speakerMode === 'single' ? 'btn-primary' : ''}`}
              aria-pressed={speakerMode === 'single'}
              onClick={() => setSpeakerMode('single')}
            >
              ผู้พากย์ 1 คน (แนะนำ)
            </button>
            <button
              type="button"
              className={`btn-sm ${speakerMode === 'dialogue' ? 'btn-primary' : ''}`}
              aria-pressed={speakerMode === 'dialogue'}
              onClick={() => setSpeakerMode('dialogue')}
            >
              บทสนทนา 2 คน
            </button>
          </div>
        </div>

        {/* Script Input + Quick Helpers */}
        <div className="field-group">
          <div className="overlay-slider-head">
            <label htmlFor="vo-script-input">บทพากย์</label>
            <span className="muted-text">
              {charCount}
              {targetScriptChars > 0 ? `/${targetScriptChars} เป้าหมาย` : '/2500'} ตัวอักษร
              {estDurationSec > 0 ? ` • ~${estDurationSec.toFixed(1)} วิ` : ''}
              {clipsDurationSec > 0 ? ` / คลิป ${clipsDurationSec.toFixed(1)} วิ` : ''}
            </span>
          </div>
          {clipsDurationSec > 0 && estDurationSec > 0 && Math.abs(estDiffSec) >= 1.5 && (
            <div className="muted-text" style={{ fontSize: '0.75rem' }}>
              {estDiffSec < 0
                ? `⏱️ บทปัจจุบันสั้นกว่าคลิปประมาณ ${Math.abs(estDiffSec).toFixed(1)} วิ (แนะนำเพิ่มอีก ~${Math.max(10, targetScriptChars - charCount)} ตัวอักษร หรือกด "ปรับความยาวบทให้พอดีคลิป")`
                : `⏱️ บทปัจจุบันยาวกว่าคลิปประมาณ ${estDiffSec.toFixed(1)} วิ (แนะนำย่อลง ~${Math.max(10, charCount - targetScriptChars)} ตัวอักษร หรือกด "ปรับความยาวบทให้พอดีคลิป")`}
            </div>
          )}
          <textarea
            ref={scriptInputRef}
            id="vo-script-input"
            rows={4}
            maxLength={2500}
            placeholder={
              speakerMode === 'dialogue'
                ? 'A: ช่วงนี้นั่งทำงานนาน ปวดบ่ามากเลยค่ะ\nB: แวะมาผ่อนคลายกับทีมแพทย์แผนไทยที่ฟอร์มดูนะครับ'
                : 'พิมพ์บทพากย์ภาษาไทยหรืออังกฤษที่นี่...'
            }
            value={script}
            onChange={(e) => setScript(e.target.value)}
          />
          <div className="overlay-quick-chips">
            <button
              type="button"
              className="btn-sm"
              disabled={subtitles.length === 0}
              onClick={handlePullSubtitles}
            >
              📝 ดึงจากซับไตเติล
            </button>
            <button
              type="button"
              className="btn-sm"
              disabled={suggesting || !hasBackend}
              onClick={() => void handleSuggestScript(false)}
            >
              {suggesting ? 'กำลังร่างบท...' : '✨ ให้ AI ร่างบทจากคลิป'}
            </button>
            {script.trim().length > 0 && clipsDurationSec > 0 && (
              <button
                type="button"
                className="btn-sm"
                disabled={suggesting || !hasBackend}
                onClick={() => void handleSuggestScript(true)}
                title={`ให้ AI ขยายหรือย่อบทปัจจุบันให้พอดีกับความยาวคลิป ${clipsDurationSec.toFixed(1)} วินาที`}
              >
                {suggesting ? 'กำลังปรับบท...' : `📏 ปรับบทให้พอดีคลิป (${clipsDurationSec.toFixed(0)} วิ)`}
              </button>
            )}
            {speakerMode === 'dialogue' && (
              <button
                type="button"
                className="btn-sm"
                onClick={() =>
                  setScript(
                    'A: ช่วงนี้นั่งทำงานหน้าคอมทั้งวัน รู้สึกตึงคอบ่าไหล่มากเลยค่ะ\nB: ลองพักยืดกล้ามเนื้อเบาๆ และมาผ่อนคลายกับฟอร์ม นวดเพื่อสุขภาพดูนะครับ'
                  )
                }
              >
                ตัวอย่างบทสนทนา
              </button>
            )}
          </div>
          <input
            type="text"
            aria-label="หัวข้อหรือโจทย์เสริมให้ AI ร่างบท"
            placeholder="โจทย์เสริมตอนให้ AI ร่างบท (เช่น แนะนำโปรนวดคอบ่าไหล่)"
            value={goalHint}
            onChange={(e) => setGoalHint(e.target.value)}
          />
        </div>

        {/* Collapsible Pronunciation Override */}
        <details className="nle-advanced-box">
          <summary>ข้อความสำหรับอ่านออกเสียง (กรณีมีเว็บ/LINE ID)</summary>
          <div className="nle-advanced-content">
            <p className="muted-text" style={{ fontSize: '0.76rem' }}>
              หากบทพากย์มี URL หรือ LINE ID ที่อ่านยาก สามารถเขียนคำอ่านแยกเฉพาะตอนสังเคราะห์เสียงได้
            </p>
            <div className="inline-row">
              <button
                type="button"
                className="btn-sm"
                disabled={!script.trim()}
                onClick={() => setSpeechText(expandThaiPronunciation(script))}
              >
                แปลง URL / LINE อัตโนมัติ
              </button>
              {speechText && (
                <button type="button" className="btn-sm" onClick={() => setSpeechText('')}>
                  ล้างคำอ่านแยก
                </button>
              )}
            </div>
            <textarea
              rows={3}
              maxLength={2500}
              placeholder="เว้นว่างเพื่อใช้ข้อความจากช่องบทพากย์ด้านบนโดยตรง"
              value={speechText}
              onChange={(e) => setSpeechText(e.target.value)}
            />
          </div>
        </details>

        {/* Voice, Language & Model Controls */}
        <div className="timeline-controls">
          <div className="field-group">
            <label htmlFor="vo-voice-a">
              {speakerMode === 'dialogue' ? 'เสียงผู้พูด A' : 'เสียงพากย์'}
            </label>
            <select
              id="vo-voice-a"
              value={voice}
              onChange={(e) => setVoice(e.target.value as TtsVoiceName)}
            >
              {VOICE_OPTIONS.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.label}
                </option>
              ))}
            </select>
          </div>

          {speakerMode === 'dialogue' ? (
            <div className="field-group">
              <label htmlFor="vo-voice-b">เสียงผู้พูด B</label>
              <select
                id="vo-voice-b"
                value={voiceB}
                onChange={(e) => setVoiceB(e.target.value as TtsVoiceName)}
              >
                {VOICE_OPTIONS.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.label}
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <div className="field-group">
              <label htmlFor="vo-lang-select">ภาษา</label>
              <select
                id="vo-lang-select"
                value={language}
                onChange={(e) => setLanguage(e.target.value as 'th' | 'en')}
              >
                <option value="th">ภาษาไทย (th-TH)</option>
                <option value="en">English (en-US)</option>
              </select>
            </div>
          )}
        </div>

        <div className="timeline-controls">
          <div className="field-group">
            <label htmlFor="vo-model-select">รุ่นโมเดล TTS</label>
            <select
              id="vo-model-select"
              value={model}
              onChange={(e) => setModel(e.target.value as TtsModelId)}
            >
              <option value="gemini-3.8-flash-tts">Gemini 3.8 Flash TTS (อารมณ์สมจริง)</option>
              <option value="gemini-3.8-flash-lite-tts">Gemini 3.8 Flash-Lite TTS (เร็ว/ประหยัด)</option>
            </select>
          </div>
          {speakerMode === 'dialogue' && (
            <div className="field-group">
              <label htmlFor="vo-lang-dialogue">ภาษา</label>
              <select
                id="vo-lang-dialogue"
                value={language}
                onChange={(e) => setLanguage(e.target.value as 'th' | 'en')}
              >
                <option value="th">ภาษาไทย (th-TH)</option>
                <option value="en">English (en-US)</option>
              </select>
            </div>
          )}
        </div>

        {/* Tone / Style Presets */}
        <div className="field-group">
          <span className="field-label">สไตล์น้ำเสียง</span>
          <div className="overlay-quick-chips">
            {STYLE_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                className={`btn-sm ${style === preset.prompt ? 'btn-primary' : ''}`}
                onClick={() => setStyle(preset.prompt)}
              >
                {preset.label}
              </button>
            ))}
          </div>
          <input
            type="text"
            aria-label="คำสั่งสไตล์น้ำเสียงเพิ่มเติม"
            placeholder="สไตล์น้ำเสียงเพิ่มเติม (ภาษาอังกฤษหรือไทย)"
            value={style}
            onChange={(e) => setStyle(e.target.value)}
          />
        </div>

        {!activeText && !generating && (
          <p className="muted-text" style={{ fontSize: '0.76rem' }}>
            💡 ยังไม่ได้ใส่บทพากย์ — พิมพ์ข้อความในช่องด้านบน หรือกด &quot;✨ ให้ AI ร่างบทจากคลิป&quot;
          </p>
        )}

        <div className="inline-row">
          <button
            type="button"
            className="btn-primary"
            style={{ flex: 1 }}
            disabled={generating || !hasBackend}
            onClick={() => void handleSynthesize()}
          >
            {generating
              ? `กำลังสังเคราะห์เสียงพากย์... (${elapsedSec}s)`
              : '🎙️ สังเคราะห์เสียงพากย์'}
          </button>
          {generating && (
            <button
              type="button"
              className="btn-sm btn-danger"
              onClick={handleCancelSynthesize}
            >
              ✕ ยกเลิก
            </button>
          )}
        </div>

        {error && (
          <div className="error-box" role="alert">
            {error}
          </div>
        )}

        {/* Draft Audition Preview BEFORE committing to Timeline */}
        {draftResult && (() => {
          const idealFitSpeed =
            clipsDurationSec > 0.5 && draftResult.durationSec > 0.1
              ? Number((draftResult.durationSec / clipsDurationSec).toFixed(2))
              : 1;
          const needsFit =
            clipsDurationSec > 0.5 && Math.abs(draftResult.durationSec - clipsDurationSec) >= 0.6;
          const isNaturalFitRange = idealFitSpeed >= 0.8 && idealFitSpeed <= 1.25;
          const clampedFitSpeed = Math.max(0.75, Math.min(1.35, idealFitSpeed));
          return (
            <div className="ai-plan-box">
              <div className="panel-header">
                <strong>
                  ผลลัพธ์พร้อมลองฟัง ({draftResult.durationSec.toFixed(1)}s
                  {clipsDurationSec > 0 ? ` / คลิป ${clipsDurationSec.toFixed(1)}s` : ''})
                  {draftResult.cached ? ' • แคช' : ''}
                </strong>
              </div>
              <audio
                controls
                src={draftResult.mediaUrl}
                style={{ inlineSize: '100%', blockSize: '36px' }}
              />
              {needsFit && !isNaturalFitRange && (
                <div className="muted-text" style={{ fontSize: '0.75rem' }}>
                  {idealFitSpeed < 0.8
                    ? `💡 เสียงพากย์สั้นกว่าคลิป ${(clipsDurationSec - draftResult.durationSec).toFixed(1)} วิ — แนะนำกด "📏 ปรับบทให้พอดีคลิป" เพื่อขยายบท หรือวางพากย์เพิ่มอีกท่อนกลางคลิป (การยืดเสียงต่ำกว่า 0.80x อาจฟังดูยาน)`
                    : `💡 เสียงพากย์ยาวกว่าคลิป ${(draftResult.durationSec - clipsDurationSec).toFixed(1)} วิ — แนะนำกด "📏 ปรับบทให้พอดีคลิป" เพื่อย่อบท หรือปรับความเร็วให้พอดีคลิป`}
                </div>
              )}
              <div className="inline-row" style={{ flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn-sm btn-primary"
                  onClick={() => handlePlaceDraft(clipPlayheadSec, 1.0)}
                >
                  + วางที่หัวอ่าน ({formatClock(clipPlayheadSec)})
                </button>
                <button
                  type="button"
                  className="btn-sm"
                  onClick={() => handlePlaceDraft(0, 1.0)}
                >
                  + วางต้นคลิป (0:00)
                </button>
                {needsFit && (
                  <button
                    type="button"
                    className="btn-sm"
                    onClick={() => handlePlaceDraft(0, clampedFitSpeed)}
                    title={`วางที่ต้นคลิปและปรับความเร็วอัตโนมัติเป็น ${clampedFitSpeed.toFixed(2)}x`}
                  >
                    ⚡ วางต้นคลิป &amp; พอดีคลิป ({clampedFitSpeed.toFixed(2)}x)
                  </button>
                )}
              </div>
            </div>
          );
        })()}
      </div>

      {/* Quick Mute Original V1 Audio */}
      {clips.some((c) => c.kind === 'video') && (
        <div className="overlay-card">
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={allVideoClipsMuted}
              onChange={(e) => muteAllClips(e.target.checked)}
            />
            <span>ปิดเสียงคลิปวิดีโอต้นฉบับทั้งหมด (Mute V1) เพื่อใช้เสียงพากย์แทน</span>
          </label>
        </div>
      )}

      {/* Section 2: Placed Voiceovers on Timeline (Track VO) */}
      <div className="overlay-card">
        <div className="panel-header">
          <strong>แทร็กเสียงพากย์บนไทม์ไลน์ ({voiceovers.length})</strong>
          {voiceovers.length > 1 && clips.length > 1 && (
            <button
              type="button"
              className="btn-sm"
              title="จัดจุดเริ่มของเสียงพากย์แต่ละท่อนให้ตรงกับจุดเริ่มคลิป #1, #2, #3... บนไทม์ไลน์ V1"
              onClick={alignVoiceoversToClips}
            >
              🎯 จัดตรงแต่ละคลิป V1
            </button>
          )}
        </div>
        {voiceovers.length === 0 ? (
          <p className="muted-text">
            ยังไม่มีเสียงพากย์บนแทร็ก VO — สังเคราะห์เสียงด้านบนแล้วกดวางลงไทม์ไลน์ได้เลย (อิงเวลาเนื้อหาคลิป ไม่นับช่วง Intro/Outro)
          </p>
        ) : (
          <div className="music-seg-list">
            {voiceovers.map((vo) => (
              <div key={vo.id} className="music-seg-card">
                <div className="panel-header">
                  <strong className="overlay-card-name" title={vo.name}>
                    🎙️ {vo.name}
                  </strong>
                  <div className="inline-row">
                    <label className="checkbox-row" style={{ gap: '4px', fontSize: '0.75rem' }}>
                      <input
                        type="checkbox"
                        checked={vo.enabled}
                        onChange={(e) =>
                          updateVoiceoverClip(vo.id, { enabled: e.target.checked })
                        }
                      />
                      <span>เปิด</span>
                    </label>
                    <button
                      type="button"
                      className="btn-icon btn-danger"
                      title="ลบเสียงพากย์นี้"
                      onClick={() => removeVoiceoverClip(vo.id)}
                    >
                      ✕
                    </button>
                  </div>
                </div>

                <div className="muted-text">
                  เริ่มที่คลิป {formatClock(vo.clipStartSec)} ({vo.clipStartSec.toFixed(1)}s) • ยาว{' '}
                  {(vo.durationSec / Math.max(0.5, Math.min(2, vo.speed ?? 1))).toFixed(1)}s
                  {Math.abs((vo.speed ?? 1) - 1) > 0.01
                    ? ` (@ ${(vo.speed ?? 1).toFixed(2)}x)`
                    : ''}
                  {(vo.trimStartSec ?? 0) > 0.01 ||
                  (vo.sourceDurationSec && vo.durationSec < vo.sourceDurationSec - 0.05)
                    ? ` • ช่วงไฟล์ ${(vo.trimStartSec ?? 0).toFixed(1)}s–${((vo.trimStartSec ?? 0) + vo.durationSec).toFixed(1)}s`
                    : ''}
                  {vo.voice ? ` • เสียง ${vo.voice}` : ''}
                </div>

                {/* Split & Trim Voiceover Controls */}
                {(() => {
                  const voSpeed = Math.max(0.5, Math.min(2, vo.speed ?? 1));
                  const effectiveDur = vo.durationSec / voSpeed;
                  const canSplitAtPlayhead =
                    clipPlayheadSec >= vo.clipStartSec + 0.25 &&
                    clipPlayheadSec <= vo.clipStartSec + effectiveDur - 0.25;
                  const sourceDur = Math.max(
                    (vo.trimStartSec ?? 0) + vo.durationSec,
                    vo.sourceDurationSec ?? vo.durationSec
                  );
                  const trimStart = Math.max(0, vo.trimStartSec ?? 0);
                  const maxTrimStart = Math.max(0, Number((sourceDur - 0.3).toFixed(2)));
                  const maxSegDur = Math.max(0.3, Number((sourceDur - trimStart).toFixed(2)));
                  const isTrimmed = trimStart > 0.01 || vo.durationSec < sourceDur - 0.05;
                  return (
                    <>
                      <div className="overlay-quick-chips" style={{ marginTop: '4px' }}>
                        <button
                          type="button"
                          className="btn-sm"
                          disabled={!canSplitAtPlayhead}
                          title={
                            canSplitAtPlayhead
                              ? `ตัดแบ่งเสียงพากย์นี้ตรงตำแหน่งหัวอ่าน (${clipPlayheadSec.toFixed(1)}s)`
                              : 'เลื่อนหัวอ่านบนไทม์ไลน์มาวางกลางแท่งเสียงพากย์นี้เพื่อตัดแบ่งตรงจุดที่ต้องการ'
                          }
                          onClick={() => splitVoiceoverClip(vo.id, clipPlayheadSec)}
                        >
                          ✂️ แบ่งที่หัวอ่าน ({formatClock(clipPlayheadSec)})
                        </button>
                        <button
                          type="button"
                          className="btn-sm"
                          disabled={effectiveDur < 0.6}
                          title="แบ่งช่วงเสียงพากย์นี้ออกเป็น 2 ท่อน แล้วลากจัดให้ตรงแต่ละฉากบนไทม์ไลน์ VO"
                          onClick={() => splitVoiceoverClip(vo.id)}
                        >
                          ✂️ แบ่งครึ่ง
                        </button>
                        <button
                          type="button"
                          className="btn-sm"
                          disabled={autoSplittingVoId === vo.id || !vo.mediaUrl || effectiveDur < 1.2}
                          title="ตรวจจับช่องว่างหยุดหายใจในเสียงพากย์แล้วแบ่งเป็นท่อนๆ อัตโนมัติ"
                          onClick={() => void handleAutoSplitBySilence(vo)}
                        >
                          {autoSplittingVoId === vo.id ? 'กำลังวิเคราะห์...' : '🪄 แบ่งตามจังหวะเงียบ'}
                        </button>
                      </div>

                      <details className="nle-advanced-box" style={{ marginTop: '6px' }}>
                        <summary>
                          ตัดแต่งช่วงไฟล์เสียง (Trim){' '}
                          {isTrimmed
                            ? `• ${trimStart.toFixed(1)}s–${(trimStart + vo.durationSec).toFixed(1)}s`
                            : ''}
                        </summary>
                        <div className="nle-advanced-content">
                          <div className="form-group">
                            <div className="overlay-slider-head">
                              <label htmlFor={`vo-trim-start-${vo.id}`}>เริ่มตัดในไฟล์เสียง</label>
                              <span className="overlay-val-pill">{trimStart.toFixed(2)}s</span>
                            </div>
                            <input
                              id={`vo-trim-start-${vo.id}`}
                              type="range"
                              min={0}
                              max={maxTrimStart}
                              step={0.05}
                              value={Math.min(trimStart, maxTrimStart)}
                              onChange={(e) => {
                                const nextStart = Number(e.target.value);
                                const nextDur = Math.max(
                                  0.2,
                                  Math.min(vo.durationSec, sourceDur - nextStart)
                                );
                                updateVoiceoverClip(vo.id, {
                                  sourceDurationSec: sourceDur,
                                  trimStartSec: nextStart,
                                  durationSec: nextDur,
                                });
                              }}
                            />
                          </div>
                          <div className="form-group">
                            <div className="overlay-slider-head">
                              <label htmlFor={`vo-trim-dur-${vo.id}`}>ความยาวช่วงเสียงที่ตัด</label>
                              <span className="overlay-val-pill">{vo.durationSec.toFixed(2)}s</span>
                            </div>
                            <input
                              id={`vo-trim-dur-${vo.id}`}
                              type="range"
                              min={0.2}
                              max={maxSegDur}
                              step={0.05}
                              value={Math.min(vo.durationSec, maxSegDur)}
                              onChange={(e) =>
                                updateVoiceoverClip(vo.id, {
                                  sourceDurationSec: sourceDur,
                                  durationSec: Number(e.target.value),
                                })
                              }
                            />
                          </div>
                          {isTrimmed && (
                            <button
                              type="button"
                              className="btn-sm"
                              onClick={() =>
                                updateVoiceoverClip(vo.id, {
                                  trimStartSec: 0,
                                  durationSec: sourceDur,
                                })
                              }
                            >
                              คืนค่าเต็มไฟล์ ({sourceDur.toFixed(1)}s)
                            </button>
                          )}
                        </div>
                      </details>
                    </>
                  );
                })()}

                <div className="form-group">
                  <div className="overlay-slider-head">
                    <label htmlFor={`vo-speed-${vo.id}`}>ความเร็วเสียงพากย์</label>
                    <span className="overlay-val-pill">{(vo.speed ?? 1).toFixed(2)}x</span>
                  </div>
                  <input
                    id={`vo-speed-${vo.id}`}
                    type="range"
                    min={0.7}
                    max={1.4}
                    step={0.02}
                    value={vo.speed ?? 1}
                    onChange={(e) =>
                      updateVoiceoverClip(vo.id, { speed: Number(e.target.value) })
                    }
                  />
                  <div className="overlay-quick-chips" style={{ marginTop: '4px' }}>
                    {clipsDurationSec > 0.5 && (
                      <button
                        type="button"
                        className="btn-sm"
                        onClick={() => handleFitVoToClip(vo)}
                        title="คำนวณความเร็วอัตโนมัติให้เสียงพากย์จบพอดีท้ายคลิป"
                      >
                        ⚡ พอดีความยาวคลิป
                      </button>
                    )}
                    {Math.abs((vo.speed ?? 1) - 1) > 0.01 && (
                      <button
                        type="button"
                        className="btn-sm"
                        onClick={() => updateVoiceoverClip(vo.id, { speed: 1.0 })}
                      >
                        รีเซ็ต 1.00x
                      </button>
                    )}
                  </div>
                </div>

                <div className="form-group">
                  <div className="overlay-slider-head">
                    <label htmlFor={`vo-start-${vo.id}`}>จุดเริ่มในคลิป (วินาที)</label>
                    <span className="overlay-val-pill">{vo.clipStartSec.toFixed(1)}s</span>
                  </div>
                  <input
                    id={`vo-start-${vo.id}`}
                    type="range"
                    min={0}
                    max={Math.max(0, Number(Math.max(0, clipsDurationSec - 0.5).toFixed(1)))}
                    step={0.1}
                    value={Math.min(vo.clipStartSec, Math.max(0, clipsDurationSec))}
                    onChange={(e) =>
                      updateVoiceoverClip(vo.id, { clipStartSec: Number(e.target.value) })
                    }
                  />
                </div>

                <div className="form-group">
                  <div className="overlay-slider-head">
                    <label htmlFor={`vo-vol-${vo.id}`}>ระดับเสียงพากย์</label>
                    <span className="overlay-val-pill">{Math.round(vo.volume * 100)}%</span>
                  </div>
                  <input
                    id={`vo-vol-${vo.id}`}
                    type="range"
                    min={0.1}
                    max={2}
                    step={0.05}
                    value={vo.volume}
                    onChange={(e) =>
                      updateVoiceoverClip(vo.id, { volume: Number(e.target.value) })
                    }
                  />
                </div>

                <div className="overlay-quick-chips">
                  <button
                    type="button"
                    className="btn-sm"
                    disabled={clips.length === 0}
                    onClick={() => {
                      setPlayheadSec(toGlobalTime(vo.clipStartSec));
                      setIsPlaying(true);
                    }}
                  >
                    ▶ พรีวิวตรงนี้
                  </button>
                  <button
                    type="button"
                    className="btn-sm"
                    disabled={transcribingVoId === vo.id || !hasBackend}
                    onClick={() => void handleGenerateSubtitlesFromVo(vo)}
                  >
                    {transcribingVoId === vo.id ? 'กำลังสร้างซับ...' : '📝 สร้างซับจากเสียงนี้'}
                  </button>
                  {vo.script && (
                    <button
                      type="button"
                      className="btn-sm"
                      onClick={() => handleLoadVoIntoEditor(vo)}
                    >
                      ✏️ แก้บท
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
