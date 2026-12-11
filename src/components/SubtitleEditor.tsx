import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  analyzeSubtitleCue,
  getSubtitleMetrics,
  SUBTITLE_STYLE_PRESETS,
  wrapSubtitleText,
} from '../../shared/subtitleUtils';
import type {
  SubtitleCue,
  SubtitlePosition,
  SubtitleStylePreset,
} from '../../shared/types';
import { useProject } from '../context/ProjectContext';
import * as backend from '../services/backendClient';

export const SubtitleEditor: React.FC = () => {
  const { t, i18n } = useTranslation();
  const {
    hasBackend,
    clips,
    aspect,
    resolution,
    globalSpeed,
    transition,
    transitionDurationSec,
    totalDurationSec,
    subtitles,
    setSubtitles,
    burnSubtitles,
    setBurnSubtitles,
    subtitleFontSize,
    setSubtitleFontSize,
    subtitleStyle,
    setSubtitleStyle,
    subtitlePosition,
    setSubtitlePosition,
    subtitleKaraoke,
    setSubtitleKaraoke,
    projectName,
    addSubtitleCue,
    updateSubtitleCue,
    removeSubtitleCue,
    setPlayheadSec,
    setGlobalNotice,
  } = useProject();

  const [transcribing, setTranscribing] = useState(false);
  const [error, setError] = useState('');

  const metrics = useMemo(
    () => getSubtitleMetrics(aspect, resolution, subtitleFontSize),
    [aspect, resolution, subtitleFontSize]
  );

  const analyses = useMemo(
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

  const warningCount = analyses.filter((a) => a.analysis.status === 'warn').length;

  const handleAutoTranscribe = async () => {
    setError('');
    if (!hasBackend) {
      setError('ฟีเจอร์ถอดเสียง AI ใช้ได้เมื่อเชื่อมต่อแอป Desktop หรือ Dev Server');
      return;
    }
    if (clips.length === 0) {
      setError('กรุณาเพิ่มคลิปที่มีเสียงลงในไทม์ไลน์ก่อน');
      return;
    }
    setTranscribing(true);
    try {
      const cues = await backend.transcribeSubtitles({
        clips,
        language: i18n.language === 'en' ? 'en' : 'th',
        globalSpeed,
        transition,
        transitionDurationSec,
      });
      setSubtitles(cues);
      setBurnSubtitles(true);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setTranscribing(false);
    }
  };

  const handleAutoSplitLongCues = () => {
    const next: SubtitleCue[] = [];
    for (const cue of subtitles) {
      const lines = wrapSubtitleText(cue.text, metrics.maxCharsPerLine);
      if (lines.length <= 2) {
        next.push(cue);
        continue;
      }

      const chunks: string[] = [];
      for (let i = 0; i < lines.length; i += 2) {
        chunks.push(lines.slice(i, i + 2).join('\n'));
      }

      const totalCueDur = Math.max(0.8, cue.endSec - cue.startSec);
      const totalChars = Math.max(
        1,
        chunks.reduce((acc, ch) => acc + ch.length, 0)
      );
      let cursor = cue.startSec;

      chunks.forEach((chunkText, idx) => {
        const share =
          idx === chunks.length - 1
            ? Math.max(0.5, cue.endSec - cursor)
            : Math.max(0.6, (totalCueDur * chunkText.length) / totalChars);
        const end = Number((cursor + share).toFixed(2));
        next.push({
          id: `${cue.id}-split-${idx}`,
          startSec: Number(cursor.toFixed(2)),
          endSec: end,
          text: chunkText,
        });
        cursor = end;
      });
    }
    setSubtitles(next);
  };

  const hasTimingIssue = useMemo(() => {
    if (subtitles.length === 0) return false;
    const sorted = [...subtitles].sort((a, b) => a.startSec - b.startSec);
    for (let i = 0; i < sorted.length; i++) {
      const c = sorted[i];
      if (totalDurationSec > 0 && c.endSec > totalDurationSec + 0.05) return true;
      if (i > 0 && c.startSec < sorted[i - 1].endSec - 0.01) return true;
    }
    return false;
  }, [subtitles, totalDurationSec]);

  const handleAutoFixTimings = () => {
    if (subtitles.length === 0) return;
    const sorted = [...subtitles].sort((a, b) => a.startSec - b.startSec);
    const maxSec = totalDurationSec > 0 ? totalDurationSec : 9999;
    const fixed: SubtitleCue[] = [];
    let prevEnd = 0;

    for (const cue of sorted) {
      const origDur = Math.max(0.8, cue.endSec - cue.startSec);
      const start = Number(Math.max(prevEnd, Math.min(maxSec - 0.4, cue.startSec)).toFixed(2));
      const end = Number(Math.max(start + 0.4, Math.min(maxSec, start + origDur)).toFixed(2));
      fixed.push({ ...cue, startSec: start, endSec: end });
      prevEnd = end;
    }
    setSubtitles(fixed);
    setGlobalNotice('ปรับเวลาซับไตเติลให้เรียงต่อกันและพอดีความยาวคลิปแล้ว');
  };

  const handleDownloadSrt = () => {
    const valid = [...subtitles]
      .filter((c) => c.text.trim().length > 0 && c.endSec > c.startSec)
      .sort((a, b) => a.startSec - b.startSec);
    if (valid.length === 0) return;
    const fmt = (sec: number) => {
      const s = Math.max(0, sec);
      const hh = String(Math.floor(s / 3600)).padStart(2, '0');
      const mm = String(Math.floor((s % 3600) / 60)).padStart(2, '0');
      const ss = String(Math.floor(s % 60)).padStart(2, '0');
      const ms = String(Math.min(999, Math.round((s - Math.floor(s)) * 1000))).padStart(3, '0');
      return `${hh}:${mm}:${ss},${ms}`;
    };
    const srt = valid
      .map((c, i) => `${i + 1}\n${fmt(c.startSec)} --> ${fmt(c.endSec)}\n${c.text.trim()}\n`)
      .join('\n');
    const blob = new Blob(['\uFEFF' + srt], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(projectName || 'subtitles').replace(/[^\w\u0E00-\u0E7F-]+/g, '_')}.srt`;
    a.click();
    URL.revokeObjectURL(url);
    setGlobalNotice(`ดาวน์โหลดไฟล์ซับไตเติล .srt (${valid.length} บรรทัด) แล้ว`);
  };

  return (
    <div className="inspector-section" aria-labelledby="subtitles-heading">
      <div className="panel-header">
        <h3 id="subtitles-heading">{t('subtitlesTitle')}</h3>
        <span className="muted-text">{subtitles.length} บรรทัด</span>
      </div>

      <p className="muted-text">
        กรอบ <strong>{aspect}</strong> • ขนาดตัวอักษร {subtitleFontSize}: แนะนำไม่เกิน ~
        <strong>{metrics.maxCharsPerLine}</strong> ตัวอักษร/บรรทัด (สูงสุด{' '}
        {metrics.maxRecommendedLines} บรรทัด/ช่วง)
      </p>

      <div className="inline-row">
        <button
          type="button"
          className="btn-primary"
          disabled={transcribing || !hasBackend}
          onClick={() => void handleAutoTranscribe()}
        >
          {transcribing ? t('transcribing') : t('autoTranscribe')}
        </button>
        <button type="button" onClick={() => addSubtitleCue()}>
          {t('addSubtitle')}
        </button>
        {subtitles.length > 0 && (
          <button
            type="button"
            onClick={handleDownloadSrt}
            title="ดาวน์โหลดไฟล์ซับไตเติล .srt สำหรับอัปโหลดบน YouTube / Facebook"
          >
            ⬇ ส่งออก .SRT
          </button>
        )}
        {analyses.some((a) => a.analysis.lineCount > 2) && (
          <button type="button" onClick={handleAutoSplitLongCues}>
            ✨ แบ่งข้อความยาวอัตโนมัติ
          </button>
        )}
        {hasTimingIssue && (
          <button type="button" onClick={handleAutoFixTimings}>
            ✨ จัดเวลาซับให้พอดีคลิป
          </button>
        )}
      </div>

      <div className="inline-row">
        <label htmlFor="burn-subs-toggle" className="inline-row" style={{ cursor: 'pointer' }}>
          <input
            id="burn-subs-toggle"
            type="checkbox"
            checked={burnSubtitles}
            onChange={(e) => setBurnSubtitles(e.target.checked)}
          />
          <span>{t('burnSubtitles')}</span>
        </label>

        {burnSubtitles && (
          <div className="inline-row">
            <label htmlFor="sub-font-size">{t('fontSize')}:</label>
            <input
              id="sub-font-size"
              type="number"
              min={14}
              max={64}
              value={subtitleFontSize}
              onChange={(e) => setSubtitleFontSize(Number(e.target.value) || 24)}
              style={{ inlineSize: '70px' }}
            />
          </div>
        )}
      </div>

      {burnSubtitles && (
        <div className="overlay-card">
          <div className="field-group">
            <span className="field-label">สไตล์ซับไตเติลโซเชียล</span>
            <div className="overlay-quick-chips">
              {(Object.keys(SUBTITLE_STYLE_PRESETS) as SubtitleStylePreset[]).map((styleId) => {
                const def = SUBTITLE_STYLE_PRESETS[styleId];
                const active = subtitleStyle === styleId;
                return (
                  <button
                    key={styleId}
                    type="button"
                    className={`btn-sm ${active ? 'btn-primary' : ''}`}
                    aria-pressed={active}
                    onClick={() => setSubtitleStyle(styleId)}
                  >
                    {def.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="field-group">
            <span className="field-label">ตำแหน่งซับไตเติล</span>
            <div className="overlay-quick-chips">
              {(
                [
                  { id: 'bottom', label: '⬇ ด้านล่าง (มาตรฐาน)' },
                  { id: 'middle', label: '⏺ กลางจอ (TikTok/Reels)' },
                  { id: 'top', label: '⬆ ด้านบน' },
                ] as Array<{ id: SubtitlePosition; label: string }>
              ).map((pos) => (
                <button
                  key={pos.id}
                  type="button"
                  className={`btn-sm ${subtitlePosition === pos.id ? 'btn-primary' : ''}`}
                  aria-pressed={subtitlePosition === pos.id}
                  onClick={() => setSubtitlePosition(pos.id)}
                >
                  {pos.label}
                </button>
              ))}
            </div>
          </div>
          <div className="field-group">
            <label className="checkbox-row" style={{ cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={subtitleKaraoke}
                onChange={(e) => setSubtitleKaraoke(e.target.checked)}
              />
              <span>
                <strong>✨ ไฮไลต์ทีละคำ (Karaoke สไตล์ TikTok/Reels)</strong>
                <div className="muted-text" style={{ fontSize: '0.73rem' }}>
                  ตัวหนังสือจะเปลี่ยนสีเน้นทีละคำตามจังหวะเวลาพูดทั้งบนพรีวิวและตอนส่งออก
                </div>
              </span>
            </label>
          </div>
        </div>
      )}

      {warningCount > 0 && (
        <div className="error-box" role="status">
          พบคำเตือนความยาว/เวลาอ่านข้อความ {warningCount} จุด — กดปุ่ม ▶ เพื่อเช็กบนหน้าพรีวิว
        </div>
      )}

      {error && <div className="error-box">{error}</div>}

      {analyses.length > 0 && (
        <ul className="subtitle-list">
          {analyses.map(({ cue, analysis }, idx) => (
            <li
              key={cue.id}
              className={`subtitle-cue-card ${analysis.status === 'warn' ? 'has-warn' : ''}`}
            >
              <div className="subtitle-text-row">
                <input
                  type="text"
                  className="subtitle-text-input"
                  aria-label={`ข้อความซับ ${idx + 1}`}
                  value={cue.text}
                  onChange={(e) => updateSubtitleCue(cue.id, { text: e.target.value })}
                />
              </div>

              <div className="subtitle-meta-row">
                <div className="subtitle-time-group">
                  <label htmlFor={`sub-start-${cue.id}`} className="muted-text">
                    เริ่ม
                  </label>
                  <input
                    id={`sub-start-${cue.id}`}
                    type="number"
                    step={0.1}
                    min={0}
                    aria-label={`เริ่มซับ ${idx + 1}`}
                    value={cue.startSec}
                    onChange={(e) =>
                      updateSubtitleCue(cue.id, { startSec: Number(e.target.value) || 0 })
                    }
                  />
                  <label htmlFor={`sub-end-${cue.id}`} className="muted-text">
                    จบ
                  </label>
                  <input
                    id={`sub-end-${cue.id}`}
                    type="number"
                    step={0.1}
                    min={0.2}
                    aria-label={`จบซับ ${idx + 1}`}
                    value={cue.endSec}
                    onChange={(e) =>
                      updateSubtitleCue(cue.id, { endSec: Number(e.target.value) || 1 })
                    }
                  />
                </div>

                <span className="muted-text">
                  {analysis.lineCount} บรรทัด • {analysis.charCount} ตัว • {analysis.durationSec}s
                </span>

                <div className="inline-row">
                  <button
                    type="button"
                    className="btn-sm"
                    aria-label={`พรีวิวซับ ${idx + 1}`}
                    title="กระโดดไปดูตำแหน่งนี้ในหน้าพรีวิว"
                    onClick={() => setPlayheadSec(Math.max(0, cue.startSec + 0.05))}
                  >
                    ▶ พรีวิว
                  </button>
                  <button
                    type="button"
                    className="btn-sm btn-danger"
                    aria-label={`ลบซับ ${idx + 1}`}
                    onClick={() => removeSubtitleCue(cue.id)}
                  >
                    ✕
                  </button>
                </div>
              </div>

              {analysis.warnings.length > 0 && (
                <span className="warn-text">{analysis.warnings[0]}</span>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};
