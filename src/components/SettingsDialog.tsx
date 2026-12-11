import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { GeminiModelId } from '../../shared/types';
import { useProject } from '../context/ProjectContext';
import {
  applyThemePreference,
  getStoredThemePreference,
  getSystemColorScheme,
  type ThemePreference,
} from '../services/themeService';

interface SettingsDialogProps {
  open: boolean;
  onClose: () => void;
}

export const SettingsDialog: React.FC<SettingsDialogProps> = ({ open, onClose }) => {
  const { t } = useTranslation();
  const { aiSettings, saveAiSettings, hasBackend } = useProject();
  const dialogRef = useRef<HTMLDialogElement>(null);

  const [apiKeyInput, setApiKeyInput] = useState('');
  const [defaultModel, setDefaultModel] = useState<GeminiModelId>('gemini-4-hydrogen');
  const [themePref, setThemePref] = useState<ThemePreference>('system');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open && !dialog.open) {
      setApiKeyInput('');
      setDefaultModel(aiSettings?.defaultModel ?? 'gemini-4-hydrogen');
      setThemePref(getStoredThemePreference());
      setMessage('');
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open, aiSettings]);

  const handleClose = () => {
    const dialog = dialogRef.current;
    if (dialog) {
      dialog.returnValue = '';
      if (dialog.open) dialog.close();
    }
    onClose();
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hasBackend) {
      setMessage('กรุณาตั้งค่าผ่านแอป Electron Desktop หรือ Dev Server');
      return;
    }
    setSaving(true);
    setMessage('');
    try {
      const payload: { apiKey?: string; defaultModel?: GeminiModelId } = { defaultModel };
      if (apiKeyInput.trim().length > 0) {
        payload.apiKey = apiKeyInput.trim();
      }
      await saveAiSettings(payload);
      setApiKeyInput('');
      setMessage('บันทึกการตั้งค่า Google AI เรียบร้อยแล้ว');
    } catch (err) {
      setMessage(`บันทึกไม่สำเร็จ: ${(err as Error).message}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="settings-dialog-title"
      onCancel={(e) => {
        e.preventDefault();
        handleClose();
      }}
    >
      <div className="dialog-body">
        <h2 id="settings-dialog-title">{t('settingsTitle')}</h2>

        <p className="muted-text">
          สถานะปัจจุบัน:{' '}
          {aiSettings?.hasApiKey
            ? `เชื่อมต่อแล้ว (${aiSettings.maskedApiKey}${aiSettings.readOnlyOnServer ? '' : ` จาก ${aiSettings.apiKeySource === 'settings' ? 'การตั้งค่าในแอป' : '.env'}`})`
            : 'ยังไม่ได้ใส่ Gemini API Key'}
        </p>

        <form onSubmit={handleSave} className="dialog-body">
          {aiSettings?.readOnlyOnServer ? (
            <div className="ai-plan-box">
              <strong>จัดการ API Key บนเซิร์ฟเวอร์ (Production Mode)</strong>
              <span className="muted-text">
                เพื่อความปลอดภัย ระบบเว็บเซิร์ฟเวอร์จะอ่าน <code>GEMINI_API_KEY</code> จาก
                Environment Variables ของ Plesk โดยตรง (ไม่สามารถแก้ไขจากหน้าเว็บสาธารณะได้)
              </span>
            </div>
          ) : (
            <>
              <div className="field-group">
                <label htmlFor="gemini-api-key-input">{t('apiKeyLabel')}</label>
                <span id="gemini-api-key-hint" className="muted-text">
                  {t('apiKeyHint')}
                </span>
                <input
                  id="gemini-api-key-input"
                  type="password"
                  autoFocus
                  aria-describedby="gemini-api-key-hint"
                  placeholder={
                    aiSettings?.hasApiKey
                      ? 'ใส่คีย์ใหม่เพื่อเปลี่ยน (เว้นว่างถ้าใช้คีย์เดิม)'
                      : 'AIza...'
                  }
                  value={apiKeyInput}
                  onChange={(e) => setApiKeyInput(e.target.value)}
                />
              </div>

              <div className="field-group">
                <label htmlFor="gemini-default-model">{t('defaultModelLabel')}</label>
                <select
                  id="gemini-default-model"
                  value={defaultModel}
                  onChange={(e) => setDefaultModel(e.target.value as GeminiModelId)}
                >
                  <option value="gemini-4-hydrogen">Gemini 4 Hydrogen (แนะนำ: สมดุล เร็ว ฉลาด)</option>
                  <option value="gemini-4-carbon">Gemini 4 Carbon (วิเคราะห์เชิงลึก)</option>
                  <option value="gemini-3.5-flash-lite">Gemini 3.5 Flash-Lite (ประหยัด เร็วมาก)</option>
                </select>
              </div>
            </>
          )}

          <div className="field-group">
            <label htmlFor="studio-theme-select">ธีมหน้าจอแอปพลิเคชัน</label>
            <select
              id="studio-theme-select"
              value={themePref}
              onChange={(e) => {
                const next = e.target.value as ThemePreference;
                setThemePref(next);
                applyThemePreference(next);
              }}
            >
              <option value="system">
                ตามระบบเครื่อง (ปัจจุบัน: {getSystemColorScheme() === 'dark' ? 'มืด' : 'สว่าง'})
              </option>
              <option value="dark">โหมดมืดสตูดิโอ (Pro NLE Dark)</option>
              <option value="light">โหมดสว่าง (Light)</option>
            </select>
          </div>

          {message && <p className="muted-text">{message}</p>}

          <div className="inline-row" style={{ justifyContent: 'flex-end' }}>
            <button type="button" onClick={handleClose}>
              {t('close')}
            </button>
            {!aiSettings?.readOnlyOnServer && (
              <button type="submit" className="btn-primary" disabled={saving}>
                {saving ? 'กำลังบันทึก...' : t('saveSettings')}
              </button>
            )}
          </div>
        </form>
      </div>
    </dialog>
  );
};
