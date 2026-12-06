import React, { useRef, useState } from 'react';
import type {
  IntroBackgroundStyle,
  IntroMode,
  IntroTemplateId,
  OutroBackgroundStyle,
  OutroTemplateId,
} from '../../shared/types';
import { INTRO_BG_THEMES, INTRO_PRESETS } from '../../shared/introUtils';
import { OUTRO_BG_THEMES, OUTRO_PRESETS } from '../../shared/outroUtils';
import { useProject } from '../context/ProjectContext';
import { previewAudioMixer } from '../services/previewAudioMixer';
import {
  deleteBrandTemplate,
  loadBrandTemplates,
  saveBrandTemplate,
  type BrandTemplate,
} from '../utils/brandTemplates';

const INTRO_TEMPLATE_ORDER: Array<{ id: IntroTemplateId; icon: string }> = [
  { id: 'clinic-opening', icon: '🏥' },
  { id: 'cinematic-blur', icon: '✨' },
  { id: 'reels-hook', icon: '⚡' },
  { id: 'minimal-clean', icon: '🌙' },
];

const INTRO_BG_ORDER: IntroBackgroundStyle[] = [
  'clinic-emerald',
  'blur-first-frame',
  'dark-cinema',
  'warm-gold',
  'pure-black',
];

const TEMPLATE_ORDER: Array<{ id: OutroTemplateId; icon: string }> = [
  { id: 'brand-clinic', icon: '🏥' },
  { id: 'social-cta', icon: '📱' },
  { id: 'rolling-credits', icon: '🎬' },
  { id: 'minimal-fade', icon: '🌙' },
];

const BG_ORDER: OutroBackgroundStyle[] = [
  'clinic-emerald',
  'dark-cinema',
  'warm-gold',
  'blur-last-frame',
  'pure-black',
];

export const OutroPanel: React.FC = () => {
  const {
    isElectron,
    hasBackend,
    assets,
    clips,
    projectName,
    latestAiPlan,
    bgm,
    setBgm,
    aspect,
    setAspect,
    fitMode,
    setFitMode,
    transition,
    setTransition,
    transitionDurationSec,
    setTransitionDurationSec,
    subtitleFontSize,
    setSubtitleFontSize,
    subtitleStyle,
    setSubtitleStyle,
    subtitlePosition,
    setSubtitlePosition,
    fades,
    updateFades,
    intro,
    updateIntro,
    applyIntroTemplate,
    pickIntroLogo,
    setIntroLogoFromBrowserFile,
    setIntroLogoFromAsset,
    clearIntroLogo,
    outro,
    updateOutro,
    applyOutroTemplate,
    pickOutroLogo,
    setOutroLogoFromBrowserFile,
    setOutroLogoFromAsset,
    clearOutroLogo,
    bookendTiming,
    outroTiming,
    totalDurationSec,
    setPlayheadSec,
    setIsPlaying,
    setActiveInspectorTab,
    setGlobalNotice,
  } = useProject();

  const [introLogoError, setIntroLogoError] = useState('');
  const [logoError, setLogoError] = useState('');
  const [brandTemplates, setBrandTemplates] = useState<BrandTemplate[]>(() => loadBrandTemplates());
  const [templateName, setTemplateName] = useState('');
  const introLogoInputRef = useRef<HTMLInputElement>(null);
  const logoInputRef = useRef<HTMLInputElement>(null);

  const handleSaveBrandTemplate = () => {
    const cleanName = templateName.trim() || `${projectName || 'FORM Brand'} (${aspect})`;
    const updated = saveBrandTemplate({
      name: cleanName,
      aspect,
      fitMode,
      transition,
      transitionDurationSec,
      subtitleFontSize,
      subtitleStyle,
      subtitlePosition,
      fades,
      intro,
      outro,
    });
    setBrandTemplates(updated);
    setTemplateName('');
    setGlobalNotice(`บันทึกแม่แบบแบรนด์ "${cleanName}" แล้ว`);
  };

  const handleApplyBrandTemplate = (tpl: BrandTemplate) => {
    setAspect(tpl.aspect);
    setFitMode(tpl.fitMode);
    setTransition(tpl.transition);
    setTransitionDurationSec(tpl.transitionDurationSec);
    setSubtitleFontSize(tpl.subtitleFontSize);
    setSubtitleStyle(tpl.subtitleStyle);
    setSubtitlePosition(tpl.subtitlePosition);
    updateFades(tpl.fades);
    updateIntro(tpl.intro);
    updateOutro(tpl.outro);
    setGlobalNotice(`ใช้แม่แบบแบรนด์ "${tpl.name}" (Intro / Outro / ซับไตเติล / สัดส่วน) เรียบร้อยแล้ว`);
  };

  const imageAssets = assets.filter((a) => a.kind === 'image');

  const handlePickIntroLogo = () => {
    setIntroLogoError('');
    if (isElectron) {
      void pickIntroLogo().catch((err) => {
        setIntroLogoError((err as Error).message);
      });
    } else {
      introLogoInputRef.current?.click();
    }
  };

  const handleIntroLogoBrowserFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIntroLogoError('');
    try {
      await setIntroLogoFromBrowserFile(file);
    } catch (err) {
      setIntroLogoError((err as Error).message);
    } finally {
      e.target.value = '';
    }
  };

  const handlePreviewOpening = () => {
    if (clips.length === 0) return;
    previewAudioMixer.unlock();
    setPlayheadSec(0);
    setIsPlaying(true);
  };

  const handleFillIntroFromAiOrProject = () => {
    const nextHeadline = latestAiPlan?.title?.trim() || projectName.trim() || 'FORM MASSAGE';
    const nextSub = latestAiPlan?.hookLine?.trim() || intro.subtitle;
    updateIntro({
      enabled: true,
      headline: nextHeadline,
      subtitle: nextSub,
    });
    setGlobalNotice('ดึงหัวข้อเปิดคลิปจากแผน AI / ชื่อโปรเจกต์แล้ว');
  };

  const handlePickLogo = async () => {
    setLogoError('');
    if (isElectron) {
      try {
        await pickOutroLogo();
      } catch (err) {
        setLogoError((err as Error).message);
      }
    } else {
      logoInputRef.current?.click();
    }
  };

  const handleLogoBrowserFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setLogoError('');
    try {
      await setOutroLogoFromBrowserFile(file);
    } catch (err) {
      setLogoError((err as Error).message);
    } finally {
      e.target.value = '';
    }
  };

  const handlePreviewEnding = () => {
    if (clips.length === 0) return;
    previewAudioMixer.unlock();
    const target = outroTiming.enabled
      ? Math.max(0, Number((outroTiming.outroStartSec - 1.5).toFixed(2)))
      : Math.max(0, Number((totalDurationSec - 4).toFixed(2)));
    setPlayheadSec(target);
    setIsPlaying(true);
  };

  const applyCapcutFadePreset = () => {
    updateFades({
      videoFadeInSec: 0.4,
      videoFadeOutSec: 0.8,
      clipAudioFadeInSec: 0.3,
      clipAudioFadeOutSec: 1.0,
    });
    if (bgm) {
      setBgm((prev) => (prev ? { ...prev, fadeInSec: 1.0, fadeOutSec: 2.5 } : prev));
    }
    setGlobalNotice('ตั้งค่า Fade-in / Fade-out นุ่มนวลสไตล์ CapCut เรียบร้อยแล้ว');
  };

  const resetAllFades = () => {
    updateFades({
      videoFadeInSec: 0,
      videoFadeOutSec: 0,
      clipAudioFadeInSec: 0,
      clipAudioFadeOutSec: 0,
    });
    setGlobalNotice('ปิด Fade ภาพและเสียงคลิปต้นฉบับแล้ว');
  };

  return (
    <div className="inspector-section">
      {/* Brand Kit / Reusable Project Templates */}
      <div className="overlay-card">
        <div className="panel-header">
          <strong>🎨 แม่แบบแบรนด์ (Brand Kit)</strong>
          <span className="muted-text" style={{ fontSize: '0.74rem' }}>
            {brandTemplates.length} แม่แบบ
          </span>
        </div>
        <div className="inline-row">
          <input
            type="text"
            aria-label="ชื่อแม่แบบแบรนด์"
            placeholder={`ชื่อแม่แบบ (เช่น FORM MASSAGE ${aspect})`}
            value={templateName}
            onChange={(e) => setTemplateName(e.target.value)}
            style={{ flex: 1 }}
          />
          <button type="button" className="btn-sm btn-primary" onClick={handleSaveBrandTemplate}>
            💾 บันทึกแม่แบบ
          </button>
        </div>
        {brandTemplates.length > 0 && (
          <div className="overlay-quick-chips" style={{ marginTop: '6px' }}>
            {brandTemplates.map((tpl) => (
              <div key={tpl.id} className="inline-row" style={{ gap: '2px' }}>
                <button
                  type="button"
                  className="btn-sm"
                  title={`ใช้แม่แบบ "${tpl.name}" (สัดส่วน ${tpl.aspect}, Intro/Outro, สไตล์ซับ)`}
                  onClick={() => handleApplyBrandTemplate(tpl)}
                >
                  ✨ {tpl.name}
                </button>
                <button
                  type="button"
                  className="btn-icon btn-danger"
                  title={`ลบแม่แบบ "${tpl.name}"`}
                  onClick={() => setBrandTemplates(deleteBrandTemplate(tpl.id))}
                >
                  ✕
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Section 0: Opening Title / Intro */}
      <div className="overlay-card">
        <div className="panel-header">
          <strong>✨ Title เปิดคลิป (Intro)</strong>
          <button
            type="button"
            className="btn-sm btn-primary"
            disabled={clips.length === 0}
            title="ข้ามไป 0:00 แล้วเล่นพรีวิวช่วงเปิดคลิปทันที"
            onClick={handlePreviewOpening}
          >
            ▶ ดูช่วงเปิดคลิป
          </button>
        </div>

        <label className="checkbox-row outro-enable-toggle">
          <input
            type="checkbox"
            checked={intro.enabled}
            onChange={(e) => {
              const checked = e.target.checked;
              updateIntro({ enabled: checked });
              if (checked && clips.length > 0) {
                setGlobalNotice(
                  `เปิดใช้ Title เปิดคลิป "${INTRO_PRESETS[intro.template].label}" (${intro.mode === 'card' ? `การ์ด +${bookendTiming.clipsStartSec.toFixed(1)}s` : 'ซ้อนต้นคลิป'})`
                );
              }
            }}
          />
          <span>
            <strong>เปิดใช้ Title เปิดคลิป</strong>
            {intro.enabled && bookendTiming.introEnabled && (
              <span className="muted-text">
                {' '}
                (ยาว {bookendTiming.introDurationSec.toFixed(1)}s •{' '}
                {intro.mode === 'card'
                  ? `เข้าคลิปที่ ${bookendTiming.clipsStartSec.toFixed(1)}s`
                  : 'ซ้อนต้นคลิป'})
              </span>
            )}
          </span>
        </label>

        {/* 4 Intro Template Cards */}
        <div className="field-group">
          <span className="field-label">เลือกเทมเพลตเปิดคลิปสำเร็จรูป</span>
          <div className="outro-template-grid">
            {INTRO_TEMPLATE_ORDER.map(({ id, icon }) => {
              const preset = INTRO_PRESETS[id];
              const isSelected = intro.enabled && intro.template === id;
              return (
                <button
                  key={id}
                  type="button"
                  className={`outro-template-card ${isSelected ? 'is-active' : ''}`}
                  aria-pressed={isSelected}
                  onClick={() => applyIntroTemplate(id)}
                >
                  <strong>
                    {icon} {preset.label}
                  </strong>
                  <span className="muted-text">{preset.shortDesc}</span>
                </button>
              );
            })}
          </div>
        </div>

        {intro.enabled && (
          <>
            <div className="field-group">
              <span className="field-label">รูปแบบการเปิดคลิป</span>
              <div className="inline-row">
                <button
                  type="button"
                  className={`btn-sm ${intro.mode === 'card' ? 'btn-primary' : ''}`}
                  aria-pressed={intro.mode === 'card'}
                  onClick={() => updateIntro({ mode: 'card' as IntroMode })}
                >
                  การ์ดเปิดคลิปแยก (เชื่อม xfade)
                </button>
                <button
                  type="button"
                  className={`btn-sm ${intro.mode === 'overlay' ? 'btn-primary' : ''}`}
                  aria-pressed={intro.mode === 'overlay'}
                  onClick={() => updateIntro({ mode: 'overlay' as IntroMode })}
                >
                  Title ซ้อนต้นคลิป (Reels)
                </button>
              </div>
            </div>

            {intro.mode === 'card' && (
              <div className="field-group">
                <span className="field-label">สไตล์พื้นหลังเปิดคลิป</span>
                <div className="outro-bg-chips">
                  {INTRO_BG_ORDER.map((bgId) => {
                    const theme = INTRO_BG_THEMES[bgId];
                    const active = intro.backgroundStyle === bgId;
                    return (
                      <button
                        key={bgId}
                        type="button"
                        className={`outro-bg-chip ${active ? 'is-active' : ''}`}
                        aria-pressed={active}
                        onClick={() => updateIntro({ backgroundStyle: bgId })}
                      >
                        <span
                          className="outro-bg-swatch"
                          style={{
                            background: theme.cssBackground,
                            borderColor: theme.accentHex,
                          }}
                          aria-hidden="true"
                        />
                        <span>{theme.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="form-group">
              <div className="overlay-slider-head">
                <label htmlFor="intro-dur-slider">ความยาวช่วงเปิดคลิป</label>
                <span className="overlay-val-pill">{intro.durationSec.toFixed(1)} วิ</span>
              </div>
              <input
                id="intro-dur-slider"
                type="range"
                min={1.5}
                max={8}
                step={0.5}
                value={intro.durationSec}
                onChange={(e) => updateIntro({ durationSec: Number(e.target.value) })}
              />
            </div>

            <div className="form-group">
              <div className="overlay-slider-head">
                <label htmlFor="intro-text-scale">ขนาดตัวอักษรเปิดคลิป</label>
                <span className="overlay-val-pill">
                  {Math.round((intro.textScale ?? 1.0) * 100)}%
                </span>
              </div>
              <input
                id="intro-text-scale"
                type="range"
                min={0.7}
                max={2.0}
                step={0.05}
                value={intro.textScale ?? 1.0}
                onChange={(e) => updateIntro({ textScale: Number(e.target.value) })}
              />
              <div className="overlay-quick-chips" style={{ marginTop: '4px' }}>
                {[
                  { label: 'เล็ก 85%', val: 0.85 },
                  { label: 'ปกติ 100%', val: 1.0 },
                  { label: 'ใหญ่ 125%', val: 1.25 },
                  { label: 'ใหญ่มาก 150%', val: 1.5 },
                ].map((opt) => (
                  <button
                    key={opt.val}
                    type="button"
                    className={`btn-sm ${Math.abs((intro.textScale ?? 1.0) - opt.val) < 0.01 ? 'btn-primary' : ''}`}
                    onClick={() => updateIntro({ textScale: opt.val })}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {intro.mode === 'card' && (
              <div className="timeline-controls">
                <div className="field-group">
                  <label htmlFor="intro-trans-select">รอยต่อเข้าคลิปแรก</label>
                  <select
                    id="intro-trans-select"
                    value={intro.transitionOut}
                    onChange={(e) =>
                      updateIntro({
                        transitionOut: e.target.value as 'fade' | 'fadeblack' | 'cut',
                      })
                    }
                  >
                    <option value="fade">ค่อยๆ ละลาย (Crossfade)</option>
                    <option value="fadeblack">เฟดผ่านจอดำ (Fade Black)</option>
                    <option value="cut">ตัดตรง (Cut)</option>
                  </select>
                </div>
                {intro.transitionOut !== 'cut' && (
                  <div className="field-group">
                    <label htmlFor="intro-trans-dur">เวลารอยต่อ (วิ)</label>
                    <input
                      id="intro-trans-dur"
                      type="number"
                      min={0.2}
                      max={1.5}
                      step={0.1}
                      value={intro.transitionDurationSec}
                      onChange={(e) =>
                        updateIntro({ transitionDurationSec: Number(e.target.value) || 0.6 })
                      }
                    />
                  </div>
                )}
              </div>
            )}

            <div className="field-group">
              <div className="overlay-slider-head">
                <label htmlFor="intro-kicker">ป้ายแท็กด้านบน (Kicker)</label>
                <button
                  type="button"
                  className="btn-sm"
                  onClick={handleFillIntroFromAiOrProject}
                >
                  ✨ ดึงจากแผน AI / ชื่อโปรเจกต์
                </button>
              </div>
              <input
                id="intro-kicker"
                type="text"
                placeholder="เช่น FORM MASSAGE • เคล็ดลับสุขภาพ"
                value={intro.kicker}
                onChange={(e) => updateIntro({ kicker: e.target.value })}
              />
            </div>

            <div className="field-group">
              <label htmlFor="intro-headline">หัวข้อหลักเปิดคลิป (Headline)</label>
              <input
                id="intro-headline"
                type="text"
                placeholder="เช่น ผ่อนคลายตรงจุด คืนสมดุลร่างกาย"
                value={intro.headline}
                onChange={(e) => updateIntro({ headline: e.target.value })}
              />
            </div>

            <div className="field-group">
              <label htmlFor="intro-subtitle">คำโปรยรอง (Subtitle)</label>
              <input
                id="intro-subtitle"
                type="text"
                placeholder="คำอธิบายสั้นๆ ใต้หัวข้อ (เว้นว่างได้)"
                value={intro.subtitle}
                onChange={(e) => updateIntro({ subtitle: e.target.value })}
              />
            </div>

            {intro.mode === 'card' && (
              <div className="field-group">
                <span className="field-label">โลโก้การ์ดเปิดคลิป (ไม่บังคับ)</span>
                <div className="inline-row">
                  <button
                    type="button"
                    className="btn-sm"
                    disabled={!hasBackend}
                    onClick={handlePickIntroLogo}
                  >
                    {intro.logoMediaUrl ? 'เปลี่ยนโลโก้เปิดคลิป' : '+ เลือกโลโก้เปิดคลิป'}
                  </button>
                  <input
                    ref={introLogoInputRef}
                    type="file"
                    accept="image/*"
                    className="file-input-hidden"
                    tabIndex={-1}
                    aria-hidden="true"
                    onChange={(e) => void handleIntroLogoBrowserFile(e)}
                  />
                  {intro.logoMediaUrl && (
                    <button
                      type="button"
                      className="btn-sm btn-danger"
                      onClick={clearIntroLogo}
                    >
                      เอาโลโก้ออก
                    </button>
                  )}
                </div>
                {introLogoError && (
                  <div className="error-box" role="alert">
                    {introLogoError}
                  </div>
                )}
                {imageAssets.length > 0 && (
                  <div className="overlay-quick-chips">
                    {imageAssets.slice(0, 5).map((asset) => (
                      <button
                        key={asset.id}
                        type="button"
                        className="btn-sm"
                        onClick={() => setIntroLogoFromAsset(asset)}
                      >
                        ใช้ {asset.name}
                      </button>
                    ))}
                  </div>
                )}
                {intro.logoMediaUrl && (
                  <div className="form-group">
                    <div className="overlay-slider-head">
                      <label htmlFor="intro-logo-scale">ขนาดโลโก้เปิดคลิป</label>
                      <span className="overlay-val-pill">
                        {Math.round((intro.logoScale ?? 0.2) * 100)}%
                      </span>
                    </div>
                    <input
                      id="intro-logo-scale"
                      type="range"
                      min={0.12}
                      max={0.4}
                      step={0.02}
                      value={intro.logoScale ?? 0.2}
                      onChange={(e) => updateIntro({ logoScale: Number(e.target.value) })}
                    />
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>

      {/* Section 1: CapCut-style End Credit / Outro */}
      <div className="overlay-card">
        <div className="panel-header">
          <strong>🎬 ปิดท้าย & End Credit (สไตล์ CapCut)</strong>
          <button
            type="button"
            className="btn-sm btn-primary"
            disabled={clips.length === 0}
            title="ข้ามไปเล่นพรีวิวช่วงก่อนปิดท้าย 1.5 วินาทีทันที"
            onClick={handlePreviewEnding}
          >
            ▶ ดูช่วงปิดท้าย
          </button>
        </div>

        <label className="checkbox-row outro-enable-toggle">
          <input
            type="checkbox"
            checked={outro.enabled}
            onChange={(e) => {
              const checked = e.target.checked;
              updateOutro({ enabled: checked });
              if (checked && clips.length > 0) {
                setGlobalNotice(
                  `เปิดใช้การ์ดปิดท้าย "${OUTRO_PRESETS[outro.template].label}" (+${outro.durationSec.toFixed(1)}s)`
                );
              }
            }}
          />
          <span>
            <strong>เปิดใช้การ์ดปิดท้าย / End Credit</strong>
            {outro.enabled && outroTiming.enabled && (
              <span className="muted-text">
                {' '}
                (เริ่มที่ {outroTiming.outroStartSec.toFixed(1)}s • ยาว {outroTiming.outroDurationSec.toFixed(1)}s)
              </span>
            )}
          </span>
        </label>

        {/* 4 Template Cards */}
        <div className="field-group">
          <span className="field-label">เลือกเทมเพลตสำเร็จรูป (กดแล้วใช้งานทันที)</span>
          <div className="outro-template-grid">
            {TEMPLATE_ORDER.map(({ id, icon }) => {
              const preset = OUTRO_PRESETS[id];
              const isSelected = outro.enabled && outro.template === id;
              return (
                <button
                  key={id}
                  type="button"
                  className={`outro-template-card ${isSelected ? 'is-active' : ''}`}
                  aria-pressed={isSelected}
                  onClick={() => applyOutroTemplate(id)}
                >
                  <strong>
                    {icon} {preset.label}
                  </strong>
                  <span className="muted-text">{preset.shortDesc}</span>
                </button>
              );
            })}
          </div>
        </div>

        {outro.enabled && (
          <>
            {/* Background Theme */}
            <div className="field-group">
              <span className="field-label">สไตล์พื้นหลังปิดท้าย</span>
              <div className="outro-bg-chips">
                {BG_ORDER.map((bgId) => {
                  const theme = OUTRO_BG_THEMES[bgId];
                  const active = outro.backgroundStyle === bgId;
                  return (
                    <button
                      key={bgId}
                      type="button"
                      className={`outro-bg-chip ${active ? 'is-active' : ''}`}
                      aria-pressed={active}
                      onClick={() => updateOutro({ backgroundStyle: bgId })}
                    >
                      <span
                        className="outro-bg-swatch"
                        style={{
                          background: theme.cssBackground,
                          borderColor: theme.accentHex,
                        }}
                        aria-hidden="true"
                      />
                      <span>{theme.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Duration & Transition */}
            <div className="form-group">
              <div className="overlay-slider-head">
                <label htmlFor="outro-dur-slider">ความยาวช่วงปิดท้าย</label>
                <span className="overlay-val-pill">{outro.durationSec.toFixed(1)} วิ</span>
              </div>
              <input
                id="outro-dur-slider"
                type="range"
                min={1.5}
                max={10}
                step={0.5}
                value={outro.durationSec}
                onChange={(e) => updateOutro({ durationSec: Number(e.target.value) })}
              />
            </div>

            <div className="form-group">
              <div className="overlay-slider-head">
                <label htmlFor="outro-text-scale">ขนาดตัวอักษรปิดท้าย / เครดิต</label>
                <span className="overlay-val-pill">
                  {Math.round((outro.textScale ?? 1.0) * 100)}%
                </span>
              </div>
              <input
                id="outro-text-scale"
                type="range"
                min={0.7}
                max={2.0}
                step={0.05}
                value={outro.textScale ?? 1.0}
                onChange={(e) => updateOutro({ textScale: Number(e.target.value) })}
              />
              <div className="overlay-quick-chips" style={{ marginTop: '4px' }}>
                {[
                  { label: 'เล็ก 85%', val: 0.85 },
                  { label: 'ปกติ 100%', val: 1.0 },
                  { label: 'ใหญ่ 125%', val: 1.25 },
                  { label: 'ใหญ่มาก 150%', val: 1.5 },
                ].map((opt) => (
                  <button
                    key={opt.val}
                    type="button"
                    className={`btn-sm ${Math.abs((outro.textScale ?? 1.0) - opt.val) < 0.01 ? 'btn-primary' : ''}`}
                    onClick={() => updateOutro({ textScale: opt.val })}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="timeline-controls">
              <div className="field-group">
                <label htmlFor="outro-trans-select">รอยต่อเข้า Outro</label>
                <select
                  id="outro-trans-select"
                  value={outro.transitionIn}
                  onChange={(e) =>
                    updateOutro({
                      transitionIn: e.target.value as 'fade' | 'fadeblack' | 'cut',
                    })
                  }
                >
                  <option value="fade">ค่อยๆ ละลาย (Crossfade)</option>
                  <option value="fadeblack">เฟดผ่านจอดำ (Fade Black)</option>
                  <option value="cut">ตัดตรง (Cut)</option>
                </select>
              </div>
              {outro.transitionIn !== 'cut' && (
                <div className="field-group">
                  <label htmlFor="outro-trans-dur">เวลารอยต่อ (วิ)</label>
                  <input
                    id="outro-trans-dur"
                    type="number"
                    min={0.2}
                    max={1.5}
                    step={0.1}
                    value={outro.transitionDurationSec}
                    onChange={(e) =>
                      updateOutro({ transitionDurationSec: Number(e.target.value) || 0.5 })
                    }
                  />
                </div>
              )}
            </div>

            {/* Optional Logo (for card templates) */}
            {outro.template !== 'rolling-credits' && (
              <div className="field-group">
                <div className="panel-header">
                  <span className="field-label">โลโก้ปิดท้าย (ไม่บังคับ)</span>
                  <button
                    type="button"
                    className="btn-sm"
                    disabled={!hasBackend}
                    onClick={() => void handlePickLogo()}
                  >
                    {outro.logoPath ? 'เปลี่ยนโลโก้' : '+ อัปโหลดโลโก้'}
                  </button>
                  <input
                    ref={logoInputRef}
                    type="file"
                    accept="image/*"
                    hidden
                    onChange={(e) => void handleLogoBrowserFile(e)}
                  />
                </div>

                {logoError && <div className="error-box">{logoError}</div>}

                {outro.logoPath && (
                  <div className="outro-logo-box">
                    {outro.logoMediaUrl && (
                      <img src={outro.logoMediaUrl} alt={outro.logoName || 'Logo'} className="outro-logo-thumb" />
                    )}
                    <div className="outro-logo-meta">
                      <span className="overlay-card-name" title={outro.logoName}>
                        {outro.logoName || 'โลโก้'}
                      </span>
                      <div className="overlay-slider-head">
                        <label htmlFor="outro-logo-scale">ขนาดโลโก้</label>
                        <span className="overlay-val-pill">
                          {Math.round((outro.logoScale ?? 0.24) * 100)}%
                        </span>
                      </div>
                      <input
                        id="outro-logo-scale"
                        type="range"
                        min={0.12}
                        max={0.45}
                        step={0.02}
                        value={outro.logoScale ?? 0.24}
                        onChange={(e) => updateOutro({ logoScale: Number(e.target.value) })}
                      />
                    </div>
                    <button
                      type="button"
                      className="btn-icon btn-danger"
                      title="นำโลโก้ออก"
                      onClick={clearOutroLogo}
                    >
                      ✕
                    </button>
                  </div>
                )}

                {imageAssets.length > 0 && (
                  <div className="overlay-quick-assets">
                    <span className="muted-text">หรือเลือกจากรูปในคลังสื่อ:</span>
                    <div className="overlay-quick-chips">
                      {imageAssets.map((img) => (
                        <button
                          key={img.id}
                          type="button"
                          className="btn-sm"
                          onClick={() => setOutroLogoFromAsset(img)}
                        >
                          🖼 {img.name}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Text fields */}
            <div className="field-group">
              <label htmlFor="outro-headline">
                {outro.template === 'rolling-credits' ? 'ชื่อเรื่อง / หัวข้อนำเครดิต' : 'หัวข้อหลัก (Headline)'}
              </label>
              <input
                id="outro-headline"
                type="text"
                placeholder="เช่น FORM TTM Clinic หรือ ขอบคุณที่รับชม"
                value={outro.headline}
                onChange={(e) => updateOutro({ headline: e.target.value })}
              />
            </div>

            {outro.template === 'rolling-credits' ? (
              <div className="field-group">
                <label htmlFor="outro-credits-body">
                  รายชื่อเครดิตเลื่อนขึ้น (เว้นบรรทัดว่างเพื่อแบ่งหัวข้อ)
                </label>
                <textarea
                  id="outro-credits-body"
                  rows={7}
                  value={outro.creditsBody}
                  onChange={(e) => updateOutro({ creditsBody: e.target.value })}
                />
              </div>
            ) : (
              <>
                <div className="field-group">
                  <label htmlFor="outro-subtitle">คำบรรยายรอง (Subtitle)</label>
                  <input
                    id="outro-subtitle"
                    type="text"
                    placeholder="เช่น คลินิกการแพทย์แผนไทย • ดูแลสมดุลร่างกาย"
                    value={outro.subtitle}
                    onChange={(e) => updateOutro({ subtitle: e.target.value })}
                  />
                </div>

                {outro.template !== 'minimal-fade' && (
                  <div className="field-group">
                    <label htmlFor="outro-cta">ป้ายข้อความชวนติดตาม / จองคิว (CTA Badge)</label>
                    <input
                      id="outro-cta"
                      type="text"
                      placeholder="เช่น จองคิวตรวจออนไลน์ / กดติดตามไว้เลย!"
                      value={outro.ctaBadge}
                      onChange={(e) => updateOutro({ ctaBadge: e.target.value })}
                    />
                  </div>
                )}
              </>
            )}

            <div className="field-group">
              <label htmlFor="outro-contact">ช่องทางติดต่อ / เว็บไซต์ / โซเชียล</label>
              <input
                id="outro-contact"
                type="text"
                placeholder="เช่น www.form-ttm.com  •  LINE @formttm"
                value={outro.contactLine}
                onChange={(e) => updateOutro({ contactLine: e.target.value })}
              />
            </div>
          </>
        )}
      </div>

      {/* Section 2: Master Video & Clip Audio Fade-in / Fade-out */}
      <div className="overlay-card">
        <div className="panel-header">
          <strong>🌅 เฟดภาพและเสียงเปิด-ปิดคลิป (Fade-in / Out)</strong>
        </div>

        <div className="inline-row">
          <button type="button" className="btn-sm btn-primary" onClick={applyCapcutFadePreset}>
            ✨ เฟดนุ่มสไตล์ CapCut
          </button>
          <button type="button" className="btn-sm" onClick={resetAllFades}>
            ปิดทั้งหมด (0s)
          </button>
        </div>

        <div className="form-group">
          <div className="overlay-slider-head">
            <label htmlFor="fade-vid-in">ภาพค่อยๆ สว่างขึ้นตอนเริ่ม (Video Fade-in)</label>
            <span className="overlay-val-pill">
              {fades.videoFadeInSec > 0 ? `${fades.videoFadeInSec.toFixed(1)}s` : 'ปิด'}
            </span>
          </div>
          <input
            id="fade-vid-in"
            type="range"
            min={0}
            max={3}
            step={0.1}
            value={fades.videoFadeInSec}
            onChange={(e) => updateFades({ videoFadeInSec: Number(e.target.value) })}
          />
        </div>

        <div className="form-group">
          <div className="overlay-slider-head">
            <label htmlFor="fade-vid-out">ภาพค่อยๆ มืดลงตอนจบ (Video Fade-out)</label>
            <span className="overlay-val-pill">
              {fades.videoFadeOutSec > 0 ? `${fades.videoFadeOutSec.toFixed(1)}s` : 'ปิด'}
            </span>
          </div>
          <input
            id="fade-vid-out"
            type="range"
            min={0}
            max={4}
            step={0.1}
            value={fades.videoFadeOutSec}
            onChange={(e) => updateFades({ videoFadeOutSec: Number(e.target.value) })}
          />
        </div>

        <div className="form-group">
          <div className="overlay-slider-head">
            <label htmlFor="fade-clip-audio-in">เสียงคลิปต้นฉบับค่อยๆ ดังขึ้น (Audio In)</label>
            <span className="overlay-val-pill">
              {fades.clipAudioFadeInSec > 0 ? `${fades.clipAudioFadeInSec.toFixed(2)}s` : 'ปิด'}
            </span>
          </div>
          <input
            id="fade-clip-audio-in"
            type="range"
            min={0}
            max={3}
            step={0.05}
            value={fades.clipAudioFadeInSec}
            onChange={(e) => updateFades({ clipAudioFadeInSec: Number(e.target.value) })}
          />
        </div>

        <div className="form-group">
          <div className="overlay-slider-head">
            <label htmlFor="fade-clip-audio-out">เสียงคลิปต้นฉบับค่อยๆ เฟดลง (Audio Out)</label>
            <span className="overlay-val-pill">
              {fades.clipAudioFadeOutSec > 0 ? `${fades.clipAudioFadeOutSec.toFixed(1)}s` : 'ปิด'}
            </span>
          </div>
          <input
            id="fade-clip-audio-out"
            type="range"
            min={0}
            max={5}
            step={0.1}
            value={fades.clipAudioFadeOutSec}
            onChange={(e) => updateFades({ clipAudioFadeOutSec: Number(e.target.value) })}
          />
        </div>

        {bgm ? (
          <div className="outro-bgm-hint">
            <span className="muted-text">
              ♪ เพลง BGM กำลังตั้ง Fade-in <strong>{(bgm.fadeInSec ?? 1).toFixed(1)}s</strong> /
              Fade-out <strong>{(bgm.fadeOutSec ?? 2).toFixed(1)}s</strong>
            </span>
            <button
              type="button"
              className="btn-sm"
              onClick={() => setActiveInspectorTab('music')}
            >
              ปรับที่แท็บเพลง →
            </button>
          </div>
        ) : (
          <div className="muted-text" style={{ fontSize: '0.76rem' }}>
            เคล็ดลับ: เมื่อใส่เพลง BGM ในแท็บ "เพลง" เสียงเพลงจะเล่นต่อเนื่องเข้าสู่ Outro แล้วค่อยๆ เฟดเงียบสนิทพอดีตอนจบครับ
          </div>
        )}
      </div>
    </div>
  );
};
