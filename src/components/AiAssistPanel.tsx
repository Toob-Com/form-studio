import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FIT_MODE_THAI, TRANSITION_THAI } from '../../shared/labels';
import type { EditingSkillId, GeminiModelId } from '../../shared/types';
import { useProject } from '../context/ProjectContext';
import * as backend from '../services/backendClient';

const QUICK_GOALS: Array<{ label: string; skill: EditingSkillId; goal: string }> = [
  {
    label: '🌿 สปา / ผ่อนคลาย',
    skill: 'tiktok-reels',
    goal: 'ตัดต่อบรรยากาศนวดผ่อนคลาย สบายตา อบอุ่น ใช้จังหวะละมุน พร้อมคำบรรยายภาษาไทยชวนมาพักผ่อน',
  },
  {
    label: '🛍 รีวิวบริการ/สินค้า',
    skill: 'product-review',
    goal: 'เปิดคลิปให้น่าสนใจใน 3 วินาทีแรก โชว์จุดเด่นและผลลัพธ์ชัดๆ กระชับ 15–30 วินาที พร้อมคำเชิญชวนปิดท้าย',
  },
  {
    label: '⚡ โปรโมชั่นด่วน',
    skill: 'tiktok-reels',
    goal: 'ตัดต่อกระชับฉับไว เลือกช็อตเด็ดที่สุด จังหวะตื่นเต้น และคิดคำโปรยซับไทยที่หยุดนิ้วคนดูได้',
  },
  {
    label: '📖 สอน / ให้ความรู้',
    skill: 'tutorial-16-9',
    goal: 'เรียงลำดับอธิบายเข้าใจง่าย เป็นขั้นตอน ชัดเจน เหมาะสำหรับผู้ชมทั่วไป พร้อมซับสรุปประเด็นสำคัญ',
  },
];

export const AiAssistPanel: React.FC = () => {
  const { t, i18n } = useTranslation();
  const {
    hasBackend,
    clips,
    aspect,
    aiSettings,
    latestAiPlan,
    setLatestAiPlan,
    applyAiPlan,
  } = useProject();

  const [skill, setSkill] = useState<EditingSkillId>('tiktok-reels');
  const [goal, setGoal] = useState(
    'ตัดต่อให้กระชับ น่าสนใจ เลือกช็อตเด็ดและช่วยคิดซับไตเติลภาษาไทย'
  );
  const [model, setModel] = useState<GeminiModelId>('gemini-4-hydrogen');
  const [includeThumbnails, setIncludeThumbnails] = useState(true);
  const [loadingPlan, setLoadingPlan] = useState(false);
  const [planError, setPlanError] = useState('');

  const [question, setQuestion] = useState('');
  const [copilotReply, setCopilotReply] = useState('');
  const [asking, setAsking] = useState(false);

  useEffect(() => {
    if (aiSettings?.defaultModel) {
      setModel(aiSettings.defaultModel);
    }
  }, [aiSettings?.defaultModel]);

  const handleGeneratePlan = async () => {
    setPlanError('');
    if (!hasBackend) {
      setPlanError('กรุณาเปิดผ่าน Desktop หรือ Dev Server เพื่อเรียก Google AI');
      return;
    }
    if (clips.length === 0) {
      setPlanError('กรุณาเพิ่มคลิปวิดีโอหรือรูปภาพลงในไทม์ไลน์ก่อน');
      return;
    }
    setLoadingPlan(true);
    try {
      const plan = await backend.generateAiEditPlan({
        clips,
        goal,
        skill,
        targetAspect: aspect,
        language: i18n.language === 'en' ? 'en' : 'th',
        model,
        includeThumbnails,
      });
      setLatestAiPlan(plan);
    } catch (err) {
      setPlanError((err as Error).message);
    } finally {
      setLoadingPlan(false);
    }
  };

  const handleAskCopilot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!question.trim() || !hasBackend) return;
    setAsking(true);
    setCopilotReply('');
    try {
      const reply = await backend.askAiCopilot({
        question: question.trim(),
        clips,
        model,
      });
      setCopilotReply(reply);
    } catch (err) {
      setCopilotReply(`ข้อผิดพลาด: ${(err as Error).message}`);
    } finally {
      setAsking(false);
    }
  };

  return (
    <div className="inspector-section" aria-labelledby="ai-assist-heading">
      <div className="panel-header">
        <h3 id="ai-assist-heading">{t('aiAssistTitle')}</h3>
      </div>

      <div className="field-group">
        <span className="field-label">เลือกแนวคลิปสำเร็จรูป (คลิกเดียว)</span>
        <div className="overlay-quick-chips">
          {QUICK_GOALS.map((item) => (
            <button
              key={item.label}
              type="button"
              className="btn-sm"
              onClick={() => {
                setSkill(item.skill);
                setGoal(item.goal);
              }}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      <div className="field-group">
        <label htmlFor="ai-skill-select">{t('editingSkill')}</label>
        <select
          id="ai-skill-select"
          value={skill}
          onChange={(e) => setSkill(e.target.value as EditingSkillId)}
        >
          <option value="tiktok-reels">TikTok / Reels / Shorts (กระชับ 9:16)</option>
          <option value="product-review">รีวิวสินค้า (Hook → สาธิต → ปิดการขาย)</option>
          <option value="vlog-montage">Vlog / ท่องเที่ยว (เล่าเรื่องไหลลื่น)</option>
          <option value="tutorial-16-9">คลิปสอน / รีวิวยาว 16:9</option>
          <option value="custom">กำหนดเป้าหมายเอง</option>
        </select>
      </div>

      <div className="field-group">
        <label htmlFor="ai-goal-input">{t('aiGoalLabel')}</label>
        <textarea
          id="ai-goal-input"
          rows={3}
          value={goal}
          onChange={(e) => setGoal(e.target.value)}
        />
      </div>

      <details className="nle-advanced-box">
        <summary>ตั้งค่า AI ขั้นสูง (ไม่จำเป็นต้องเปลี่ยน)</summary>
        <div className="nle-advanced-content">
          <div className="field-group">
            <label htmlFor="ai-model-select">โมเดล Gemini</label>
            <select
              id="ai-model-select"
              value={model}
              onChange={(e) => setModel(e.target.value as GeminiModelId)}
            >
              <option value="gemini-4-hydrogen">Gemini 4 Hydrogen (แนะนำ — ฉลาดสมดุล)</option>
              <option value="gemini-4-carbon">Gemini 4 Carbon (วิเคราะห์ละเอียดสูง)</option>
              <option value="gemini-3.5-flash-lite">Gemini 3.5 Flash-Lite (เร็วมาก)</option>
            </select>
          </div>

          <label htmlFor="ai-thumbs-check" className="checkbox-row">
            <input
              id="ai-thumbs-check"
              type="checkbox"
              checked={includeThumbnails}
              onChange={(e) => setIncludeThumbnails(e.target.checked)}
            />
            <span>{t('includeThumbnails')}</span>
          </label>
        </div>
      </details>

      <button
        type="button"
        className="btn-primary"
        disabled={loadingPlan || !hasBackend}
        onClick={() => void handleGeneratePlan()}
      >
        {loadingPlan ? t('generatingPlan') : t('generatePlan')}
      </button>

      {planError && <div className="error-box">{planError}</div>}

      {latestAiPlan && (
        <div className="ai-plan-box">
          <strong>{latestAiPlan.title}</strong>
          {latestAiPlan.hookLine && (
            <p>
              <strong>Hook เปิดคลิป:</strong> {latestAiPlan.hookLine}
            </p>
          )}
          <p>{latestAiPlan.summary}</p>
          <p className="muted-text">
            แนะนำ: {latestAiPlan.recommendedAspect} • การจัดกรอบ:{' '}
            {FIT_MODE_THAI[latestAiPlan.recommendedFitMode]} • รอยต่อ:{' '}
            {TRANSITION_THAI[latestAiPlan.recommendedTransition]}
            {latestAiPlan.musicMood ? ` • แนวเพลง: ${latestAiPlan.musicMood}` : ''}
          </p>

          {latestAiPlan.clipPlan.length > 0 && (
            <ul className="media-list">
              {latestAiPlan.clipPlan.map((c, idx) => (
                <li key={`${c.clipIndex}-${idx}`} className="muted-text">
                  #{c.clipIndex} {c.clipName}: {c.keep ? `ใช้ ${c.trimStartSec}s → +${c.durationSec}s` : 'ตัดออก'} — {c.reason}
                </li>
              ))}
            </ul>
          )}

          {latestAiPlan.rawNotes && (
            <p className="muted-text">{latestAiPlan.rawNotes}</p>
          )}

          <button
            type="button"
            className="btn-primary"
            onClick={() => applyAiPlan(latestAiPlan)}
          >
            {t('applyPlan')}
          </button>
        </div>
      )}

      <form onSubmit={(e) => void handleAskCopilot(e)} className="field-group">
        <label htmlFor="ai-copilot-input">{t('copilotAsk')}</label>
        <div className="inline-row">
          <input
            id="ai-copilot-input"
            type="text"
            placeholder="เช่น ช่วยคิดแคปชั่นเปิดคลิป 3 แบบ"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            style={{ flex: 1 }}
          />
          <button type="submit" disabled={asking || !hasBackend}>
            {asking ? '...' : t('askButton')}
          </button>
        </div>
      </form>

      {copilotReply && (
        <div className="ai-plan-box" style={{ whiteSpace: 'pre-wrap' }}>
          {copilotReply}
        </div>
      )}
    </div>
  );
};
