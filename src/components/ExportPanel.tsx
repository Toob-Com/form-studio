import React, { useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type {
  AspectPreset,
  EncodePreset,
  ExportProgress,
  FitMode,
  ResolutionTier,
  TransitionType,
} from '../../shared/types';
import { PLATFORM_PRESETS } from '../../shared/labels';
import { analyzeSubtitleCue, getTargetDimensions } from '../../shared/subtitleUtils';
import { useProject } from '../context/ProjectContext';
import * as backend from '../services/backendClient';
import { getAudioInputAccept } from '../utils/audioFilePicker';

const ASPECT_OPTIONS: Array<{ value: AspectPreset; title: string; desc: string }> = [
  { value: '9:16', title: '9:16 แนวตั้ง', desc: 'TikTok / Reels / Shorts' },
  { value: '16:9', title: '16:9 แนวนอน', desc: 'YouTube / Presentation' },
  { value: '1:1', title: '1:1 สี่เหลี่ยม', desc: 'Social Square' },
  { value: '4:5', title: '4:5 แนวตั้งฟีด', desc: 'Instagram / Facebook' },
];

export const ExportPanel: React.FC = () => {
  const { t } = useTranslation();
  const {
    isElectron,
    hasBackend,
    projectName,
    clips,
    aspect,
    setAspect,
    resolution,
    setResolution,
    fitMode,
    setFitMode,
    fps,
    setFps,
    globalSpeed,
    transition,
    setTransition,
    transitionDurationSec,
    setTransitionDurationSec,
    encodePreset,
    setEncodePreset,
    applyPlatformPreset,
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
    playheadSec,
    aiSettings,
    totalDurationSec,
    totalOverlapSec,
    setBgm,
    pickBgmFile,
    setBgmFromBrowserFile,
    setActiveInspectorTab,
    setGlobalNotice,
  } = useProject();

  const targetDims = getTargetDimensions(aspect, resolution);
  const subtitleWarnCount = useMemo(
    () =>
      burnSubtitles
        ? subtitles.filter(
            (c) =>
              analyzeSubtitleCue(c, aspect, resolution, subtitleFontSize, totalDurationSec)
                .status === 'warn'
          ).length
        : 0,
    [burnSubtitles, subtitles, aspect, resolution, subtitleFontSize, totalDurationSec]
  );
  const activeOverlayCount = overlays.filter((o) => o.enabled).length;

  const [exporting, setExporting] = useState(false);
  const [progress, setProgress] = useState<ExportProgress | null>(null);
  const [result, setResult] = useState<backend.ClientExportResult | null>(null);
  const [error, setError] = useState('');

  const [thumbHeadline, setThumbHeadline] = useState('');
  const [thumbLoading, setThumbLoading] = useState(false);
  const [captionLoading, setCaptionLoading] = useState(false);
  const [socialCaption, setSocialCaption] = useState('');

  const cancelRef = useRef<(() => void) | null>(null);
  const audioInputRef = useRef<HTMLInputElement>(null);
  const audioAccept = getAudioInputAccept();

  const handlePickBgm = () => {
    setError('');
    if (isElectron) {
      void pickBgmFile().catch((err) => {
        setError((err as Error).message);
      });
    } else {
      audioInputRef.current?.click();
    }
  };

  const handleBrowserAudio = async (e: React.ChangeEvent<HTMLInputElement>) => {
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

  const handleExport = async () => {
    setError('');
    setResult(null);

    if (!hasBackend) {
      setError('การส่งออกด้วย FFmpeg ต้องทำงานบนแอป Desktop หรือ Dev Server');
      return;
    }
    if (clips.length === 0) {
      setError('กรุณาเพิ่มคลิปวิดีโอหรือรูปภาพลงในไทม์ไลน์ก่อน');
      return;
    }

    const safeName = `${projectName.replace(/[^\w\u0E00-\u0E7F-]+/g, '_')}_${aspect.replace(':', 'x')}.mp4`;

    setExporting(true);
    setProgress({ percent: 1, elapsedSec: 0, message: 'กำลังเริ่มต้นส่งออก...' });
    try {
      const res = await backend.runExport(
        {
          clips,
          aspect,
          resolution,
          fitMode,
          fps,
          globalSpeed,
          transition,
          transitionDurationSec,
          encodePreset,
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
        },
        safeName,
        (p) => setProgress(p),
        (cancelFn) => {
          cancelRef.current = cancelFn;
        }
      );
      if (res) {
        setResult(res);
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      cancelRef.current = null;
      setExporting(false);
    }
  };

  const handleCaptureThumbnail = async () => {
    if (!hasBackend || clips.length === 0) return;
    setError('');
    setThumbLoading(true);
    try {
      const snap = await backend.renderPreviewSnapshot({
        clips,
        aspect,
        resolution: resolution === '4k' ? '1080p' : resolution,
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
        timeSec: playheadSec,
      });

      let downloadDataUrl = snap.dataUrl;
      const headline = thumbHeadline.trim();
      if (headline && typeof document !== 'undefined') {
        const img = new Image();
        await new Promise<void>((resolve, reject) => {
          img.onload = () => resolve();
          img.onerror = () => reject(new Error('ไม่สามารถโหลดภาพปกเพื่อใส่พาดหัวได้'));
          img.src = snap.dataUrl;
        });
        const canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth || snap.width;
        canvas.height = img.naturalHeight || snap.height;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          const fontSize = Math.round(Math.min(canvas.width, canvas.height) * 0.085);
          ctx.font = `700 ${fontSize}px "Sarabun", "Noto Sans Thai", Tahoma, sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          const centerY = Math.round(canvas.height * 0.48);
          const maxW = canvas.width * 0.86;
          // Dark readable gradient band behind headline
          const bandH = fontSize * 2.2;
          ctx.fillStyle = 'rgba(8, 12, 20, 0.62)';
          ctx.fillRect(0, centerY - bandH / 2, canvas.width, bandH);
          ctx.lineWidth = Math.max(4, Math.round(fontSize * 0.1));
          ctx.strokeStyle = 'rgba(0, 0, 0, 0.9)';
          ctx.strokeText(headline, canvas.width / 2, centerY, maxW);
          ctx.fillStyle = '#ffe526';
          ctx.fillText(headline, canvas.width / 2, centerY, maxW);
          downloadDataUrl = canvas.toDataURL('image/jpeg', 0.92);
        }
      }

      const a = document.createElement('a');
      a.href = downloadDataUrl;
      a.download = `${projectName.replace(/[^\w\u0E00-\u0E7F-]+/g, '_')}_cover.jpg`;
      a.click();
      setGlobalNotice('ดาวน์โหลดภาพปกคลิป (.JPG) เรียบร้อยแล้ว');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setThumbLoading(false);
    }
  };

  const handleGenerateSocialCaption = async () => {
    if (!aiSettings?.hasApiKey) {
      setError('กรุณาตั้งค่า Gemini API Key ก่อนใช้งาน AI ร่างแคปชัน');
      return;
    }
    setError('');
    setCaptionLoading(true);
    try {
      const subText = subtitles
        .slice(0, 15)
        .map((s) => s.text)
        .join(' ');
      const voText = voiceovers
        .map((v) => v.script || '')
        .filter(Boolean)
        .join(' ');
      const platformHint =
        aspect === '9:16'
          ? 'TikTok / Instagram Reels / YouTube Shorts'
          : aspect === '16:9'
            ? 'YouTube / Facebook Video'
            : 'Facebook / Instagram Feed';
      const prompt = [
        `ช่วยเขียนแคปชันโพสต์โซเชียลพร้อมแฮชแท็กภาษาไทยสำหรับแพลตฟอร์ม ${platformHint}`,
        `ชื่อโปรเจกต์: ${projectName}`,
        intro.enabled && intro.headline ? `หัวข้อเปิดคลิป: ${intro.headline}` : '',
        voText ? `บทพากย์: ${voText.slice(0, 600)}` : '',
        subText ? `ซับไตเติล: ${subText.slice(0, 600)}` : '',
        outro.enabled && outro.contactLine ? `ช่องทางติดต่อ: ${outro.contactLine}` : '',
        'โครงสร้างที่ต้องการ: 1) ประโยค Hook ดึงดูด 2) เนื้อหาสั้นกระชับอ่านง่าย 3) Call to Action 4) แฮชแท็กที่เกี่ยวข้อง 6-10 คำ (ห้ามใช้คำกล่าวอ้างทางการแพทย์เกินจริง เช่น รักษาหายขาด/การันตี)',
      ]
        .filter(Boolean)
        .join('\n');

      const answer = await backend.askAiCopilot({
        question: prompt,
        clips,
        model: aiSettings.defaultModel || 'gemini-4-hydrogen',
      });
      setSocialCaption(answer);
      setGlobalNotice('AI ร่างแคปชันและแฮชแท็กพร้อมโพสต์เรียบร้อยแล้ว');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setCaptionLoading(false);
    }
  };

  return (
    <div className="inspector-section" aria-labelledby="export-heading">
      <div className="panel-header">
        <h3 id="export-heading">{t('exportTitle')}</h3>
      </div>

      <div className="field-group">
        <span className="field-label">เลือกแพลตฟอร์มสำเร็จรูป (ตั้งค่าอัตโนมัติ)</span>
        <div className="export-platform-grid">
          {PLATFORM_PRESETS.map((preset) => {
            const isSelected =
              aspect === preset.aspect &&
              resolution === preset.resolution &&
              fitMode === preset.fitMode;
            return (
              <button
                key={preset.id}
                type="button"
                className="aspect-btn"
                aria-pressed={isSelected}
                onClick={() => applyPlatformPreset(preset)}
              >
                <strong>
                  {preset.icon} {preset.title}
                </strong>
                <span className="muted-text">{preset.subtitle}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="field-group">
        <span className="field-label">{t('aspectLabel')}</span>
        <div className="aspect-grid">
          {ASPECT_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              className="aspect-btn"
              aria-pressed={aspect === opt.value}
              onClick={() => setAspect(opt.value)}
            >
              <strong>{opt.title}</strong>
              <span className="muted-text">{opt.desc}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="timeline-controls">
        <div className="field-group">
          <label htmlFor="export-transition">{t('transitionLabel')}</label>
          <select
            id="export-transition"
            value={transition}
            onChange={(e) => setTransition(e.target.value as TransitionType)}
          >
            <option value="cut">ตัดตรง (Hard Cut — ไม่ซ้อนเวลา)</option>
            <option value="fade">เฟดละมุน (Crossfade)</option>
            <option value="fadeblack">เฟดผ่านสีดำ (Fade Black)</option>
            <option value="wipeleft">ปาดซ้าย (Wipe Left)</option>
            <option value="smoothleft">เลื่อนนุ่มนวล (Smooth Left)</option>
            <option value="slideleft">สไลด์ซ้าย (Slide Left)</option>
            <option value="zoomin">ซูมเข้า (Zoom In)</option>
          </select>
        </div>

        {transition !== 'cut' && (
          <div className="field-group">
            <label htmlFor="export-trans-dur">ระยะรอยต่อเริ่มต้น (วิ)</label>
            <input
              id="export-trans-dur"
              type="number"
              min={0.2}
              max={2.0}
              step={0.1}
              value={transitionDurationSec}
              onChange={(e) => setTransitionDurationSec(Number(e.target.value) || 0.5)}
            />
          </div>
        )}
      </div>

      {clips.length > 1 && (
        <div className="muted-text" style={{ fontSize: '0.76rem' }}>
          {totalOverlapSec > 0
            ? `รอยต่อแบบซ้อนทับจะหักเวลารวมออก ${totalOverlapSec.toFixed(1)}s — คลิกปุ่ม ⇄ ระหว่างคลิปบนไทม์ไลน์ V1 เพื่อตั้งรอยต่อแยกเฉพาะคลิปได้`
            : 'คลิกปุ่ม | ระหว่างคลิปบนไทม์ไลน์ V1 เพื่อตั้งรอยต่อแยกเฉพาะแต่ละคู่คลิปได้'}
        </div>
      )}

      <details className="nle-advanced-box">
        <summary>
          ตั้งค่าความละเอียดและคุณภาพเพิ่มเติม ({resolution} • {fps}fps)
        </summary>
        <div className="nle-advanced-content">
          <div className="timeline-controls">
            <div className="field-group">
              <label htmlFor="export-res">{t('resolutionLabel')}</label>
              <select
                id="export-res"
                value={resolution}
                onChange={(e) => setResolution(e.target.value as ResolutionTier)}
              >
                <option value="720p">720p (HD — ไฟล์เล็กส่งไว)</option>
                <option value="1080p">1080p (Full HD — แนะนำ)</option>
                <option value="4k">4K (คมชัดสูงสุด)</option>
              </select>
            </div>

            <div className="field-group">
              <label htmlFor="export-fps">{t('fpsLabel')}</label>
              <select
                id="export-fps"
                value={fps}
                onChange={(e) => setFps(Number(e.target.value))}
              >
                <option value={30}>30 FPS (มาตรฐาน)</option>
                <option value={60}>60 FPS (ลื่นพิเศษ)</option>
              </select>
            </div>
          </div>

          <div className="field-group">
            <label htmlFor="export-fit">{t('fitModeLabel')}</label>
            <select
              id="export-fit"
              value={fitMode}
              onChange={(e) => setFitMode(e.target.value as FitMode)}
            >
              <option value="pad-blur">พื้นหลังเบลอเต็มเฟรม (แนะนำ — ภาพไม่ถูกตัด)</option>
              <option value="crop">ครอปเต็มกรอบ (ขยายให้เต็มจอ)</option>
              <option value="contain">พอดีกรอบใส่ขอบดำ</option>
            </select>
          </div>

          <div className="field-group">
            <label htmlFor="export-preset">{t('presetLabel')}</label>
            <select
              id="export-preset"
              value={encodePreset}
              onChange={(e) => setEncodePreset(e.target.value as EncodePreset)}
            >
              <option value="fast">เร็ว / ไฟล์เล็ก (เหมาะส่ง LINE)</option>
              <option value="balanced">สมดุล (แนะนำสำหรับโซเชียล)</option>
              <option value="high">คมชัดสูง (เรนเดอร์ช้ากว่าเล็กน้อย)</option>
            </select>
          </div>
        </div>
      </details>

      <div className="field-group">
        <span className="field-label">{t('bgmLabel')}</span>
        <div className="inline-row">
          <button type="button" onClick={handlePickBgm} disabled={!hasBackend}>
            {t('pickBgm')}
          </button>
          <input
            ref={audioInputRef}
            type="file"
            accept={audioAccept}
            className="file-input-hidden"
            tabIndex={-1}
            aria-hidden="true"
            onChange={(e) => void handleBrowserAudio(e)}
          />
          {bgm && (
            <button type="button" className="btn-danger" onClick={() => setBgm(null)}>
              {t('clearBgm')}
            </button>
          )}
        </div>
        {bgm && (
          <div className="ai-plan-box">
            <span className="muted-text">
              ไฟล์เพลง: {bgm.name} • เริ่มที่ {(bgm.startSec ?? 0).toFixed(1)}s
            </span>
            <button
              type="button"
              className="btn-sm"
              onClick={() => setActiveInspectorTab('music')}
            >
              ♪ ปรับจุดเริ่มเพลง / ให้ AI หาจังหวะ →
            </button>
            <label htmlFor="bgm-vol-slider">
              {t('bgmVolume')}: {Math.round(bgm.volume * 100)}%
            </label>
            <input
              id="bgm-vol-slider"
              type="range"
              min={0.05}
              max={1}
              step={0.05}
              value={bgm.volume}
              onChange={(e) =>
                setBgm((prev) => (prev ? { ...prev, volume: Number(e.target.value) } : prev))
              }
            />
            <label htmlFor="bgm-duck-toggle" className="inline-row" style={{ cursor: 'pointer' }}>
              <input
                id="bgm-duck-toggle"
                type="checkbox"
                checked={bgm.duckSpeech}
                onChange={(e) =>
                  setBgm((prev) =>
                    prev ? { ...prev, duckSpeech: e.target.checked } : prev
                  )
                }
              />
              <span>{t('bgmDuck')}</span>
            </label>
          </div>
        )}
      </div>

      <div className="export-preflight-box">
        <strong>สรุปก่อนส่งออก (Pre-Export Check)</strong>
        <div className="export-preflight-grid">
          <span>ความยาวรวม: <strong>{totalDurationSec.toFixed(1)}s</strong></span>
          <span>ขนาดภาพ: <strong>{targetDims.width}×{targetDims.height}</strong></span>
          <span>คลิป: <strong>{clips.length}</strong> • ความเร็วรวม <strong>{globalSpeed}x</strong></span>
          <span>ภาพซ้อน: <strong>{activeOverlayCount}</strong> • ซับ: <strong>{burnSubtitles ? subtitles.length : 0}</strong></span>
          <span>
            ขนาดไฟล์ประมาณ:{' '}
            <strong>
              ~
              {Math.max(
                0.5,
                totalDurationSec *
                  (resolution === '4k' ? 2.6 : resolution === '1080p' ? 0.95 : 0.45) *
                  (encodePreset === 'high' ? 1.35 : encodePreset === 'fast' ? 0.78 : 1)
              ).toFixed(1)}{' '}
              MB
            </strong>
          </span>
          <span>
            เพลงประกอบ:{' '}
            <strong>
              {bgm
                ? `มี (Fade ${(bgm.fadeInSec ?? 1).toFixed(1)}s/${(bgm.fadeOutSec ?? 2).toFixed(1)}s)`
                : 'ไม่มี'}
            </strong>
          </span>
          <span>
            ปิดท้าย / Outro:{' '}
            <strong>{outro.enabled ? `เปิด (+${outro.durationSec.toFixed(1)}s)` : 'ปิด'}</strong>
          </span>
          <span>
            เฟดภาพ:{' '}
            <strong>
              {fades.videoFadeInSec > 0 || fades.videoFadeOutSec > 0
                ? `${fades.videoFadeInSec.toFixed(1)}s / ${fades.videoFadeOutSec.toFixed(1)}s`
                : 'ปิด'}
            </strong>
          </span>
        </div>
        {subtitleWarnCount > 0 && (
          <div className="export-preflight-warn">
            ⚠ พบคำเตือนซับไตเติล {subtitleWarnCount} บรรทัด (อาจยาวหรือเวลาชนกัน) —{' '}
            <button
              type="button"
              className="btn-sm"
              onClick={() => setActiveInspectorTab('subtitles')}
            >
              ตรวจซับก่อนส่งออก
            </button>
          </div>
        )}
      </div>

      <div className="inline-row">
        <button
          type="button"
          className="btn-primary"
          disabled={exporting || !hasBackend}
          onClick={() => void handleExport()}
          style={{ flex: 1 }}
        >
          {exporting ? 'กำลังเรนเดอร์...' : t('exportButton')}
        </button>

        {exporting && (
          <button
            type="button"
            className="btn-danger"
            onClick={() => cancelRef.current?.()}
          >
            {t('cancelExport')}
          </button>
        )}
      </div>

      {exporting && progress && (
        <div className="field-group">
          <progress max={100} value={progress.percent}>
            {progress.percent}%
          </progress>
          <span className="muted-text">{progress.message}</span>
        </div>
      )}

      {error && (
        <div className="error-box" role="alert">
          {error}
        </div>
      )}

      {result && (
        <div className="success-box">
          <span>
            ส่งออกสำเร็จ! ({result.width}×{result.height} •{' '}
            {(result.sizeBytes / (1024 * 1024)).toFixed(2)} MB)
          </span>
          <span className="muted-text">{result.outputPath}</span>
          {isElectron && (
            <button
              type="button"
              onClick={() => void window.ttmApi?.showInFolder(result.outputPath)}
            >
              {t('openFolder')}
            </button>
          )}
          {!isElectron && result.downloadUrl && (
            <a href={result.downloadUrl} download className="btn-primary" style={{ textAlign: 'center', padding: '8px', borderRadius: '6px', textDecoration: 'none' }}>
              ดาวน์โหลดไฟล์ MP4
            </a>
          )}
        </div>
      )}

      {/* Post-Production Kit: Thumbnail Generator & AI Social Caption */}
      <div className="overlay-card" style={{ marginTop: '10px' }}>
        <div className="panel-header">
          <strong>🚀 ชุดพร้อมโพสต์ (ปกคลิป &amp; แคปชัน AI)</strong>
        </div>

        <div className="field-group">
          <label htmlFor="export-thumb-headline">สร้างภาพปกคลิปจากตำแหน่งหัวอ่านปัจจุบัน ({playheadSec.toFixed(1)}s)</label>
          <div className="inline-row">
            <input
              id="export-thumb-headline"
              type="text"
              placeholder="พาดหัวตัวใหญ่บนปกคลิป (เว้นว่างเพื่อใช้เฟรมเดิม)"
              value={thumbHeadline}
              onChange={(e) => setThumbHeadline(e.target.value)}
              style={{ flex: 1 }}
            />
            <button
              type="button"
              className="btn-sm"
              disabled={thumbLoading || !hasBackend || clips.length === 0}
              onClick={() => void handleCaptureThumbnail()}
            >
              {thumbLoading ? 'กำลังสร้างปก...' : '📸 โหลดปก .JPG'}
            </button>
          </div>
        </div>

        <div className="field-group">
          <div className="overlay-slider-head">
            <span className="field-label">แคปชัน &amp; แฮชแท็กสำหรับโพสต์</span>
            <button
              type="button"
              className="btn-sm"
              disabled={captionLoading || !hasBackend || clips.length === 0}
              onClick={() => void handleGenerateSocialCaption()}
            >
              {captionLoading ? 'กำลังร่างแคปชัน...' : '✨ ให้ AI ร่างแคปชัน'}
            </button>
          </div>
          {socialCaption && (
            <>
              <textarea
                rows={5}
                value={socialCaption}
                onChange={(e) => setSocialCaption(e.target.value)}
              />
              <button
                type="button"
                className="btn-sm"
                onClick={() => {
                  void navigator.clipboard?.writeText(socialCaption);
                  setGlobalNotice('คัดลอกแคปชันลงคลิปบอร์ดแล้ว');
                }}
              >
                📋 คัดลอกแคปชัน
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
