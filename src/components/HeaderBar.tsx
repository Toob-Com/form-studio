import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useProject } from '../context/ProjectContext';
import {
  applyThemePreference,
  getResolvedColorScheme,
  getStoredThemePreference,
  toggleTwoStateTheme,
} from '../services/themeService';
import { HelpDialog } from './HelpDialog';
import { SettingsDialog } from './SettingsDialog';

export const HeaderBar: React.FC = () => {
  const { t, i18n } = useTranslation();
  const {
    isElectron,
    hasBackend,
    authStatus,
    logout,
    projectName,
    setProjectName,
    clips,
    aiSettings,
    canUndo,
    canRedo,
    undoCount,
    redoCount,
    undo,
    redo,
    saveProject,
    loadProject,
    loadProjectFromFile,
    newProject,
    hasRecoveryDraft,
    recoveryDraftName,
    restoreDraft,
    setGlobalNotice,
    setActiveInspectorTab,
  } = useProject();

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [renderedTheme, setRenderedTheme] = useState<'dark' | 'light'>(() =>
    getResolvedColorScheme(getStoredThemePreference())
  );
  const projectFileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const syncTheme = () => {
      const pref = getStoredThemePreference();
      applyThemePreference(pref);
      setRenderedTheme(getResolvedColorScheme(pref));
    };
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    mq?.addEventListener?.('change', syncTheme);
    window.addEventListener('storage', syncTheme);
    return () => {
      mq?.removeEventListener?.('change', syncTheme);
      window.removeEventListener('storage', syncTheme);
    };
  }, []);

  const toggleLanguage = () => {
    const next = i18n.language === 'th' ? 'en' : 'th';
    void i18n.changeLanguage(next);
    document.documentElement.lang = next;
  };

  const handleToggleTheme = () => {
    const nextPref = toggleTwoStateTheme();
    setRenderedTheme(getResolvedColorScheme(nextPref));
  };

  const handleOpenProjectClick = () => {
    if (isElectron) {
      void loadProject();
    } else {
      projectFileInputRef.current?.click();
    }
  };

  const handleBrowserProjectSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      await loadProjectFromFile(file);
    } catch (err) {
      setGlobalNotice(`เปิดโปรเจกต์ไม่สำเร็จ: ${(err as Error).message}`);
    } finally {
      e.target.value = '';
    }
  };

  return (
    <>
      <header className="nle-titlebar">
        <div className="nle-brand">
          <svg
            className="nle-app-icon"
            viewBox="0 0 24 24"
            width="20"
            height="20"
            aria-hidden="true"
          >
            <rect x="2" y="4" width="20" height="16" rx="3" fill="currentColor" opacity="0.2" />
            <path
              d="M4 6h2v2H4V6zm14 0h2v2h-2V6zM4 11h2v2H4v-2zm14 0h2v2h-2v-2zM4 16h2v2H4v-2zm14 0h2v2h-2v-2zM10 9l5 3-5 3V9z"
              fill="currentColor"
            />
          </svg>
          <h1>{t('appTitle')}</h1>
          <span className="nle-brand-badge" title="ในเครือ FORM TTM">
            FORM TTM
          </span>
          <label htmlFor="project-name-input" className="visually-hidden">
            ชื่อโปรเจกต์
          </label>
          <input
            id="project-name-input"
            type="text"
            className="nle-project-input"
            value={projectName}
            onChange={(e) => setProjectName(e.target.value)}
            aria-label="ชื่อโปรเจกต์"
          />
        </div>

        <div className="nle-toolbar" role="toolbar" aria-label="แถบเครื่องมือหลัก">
          <div className="nle-tb-group" role="group" aria-label="ไฟล์โปรเจกต์">
            <button
              type="button"
              className="nle-tool-btn"
              title="เริ่มโปรเจกต์ใหม่"
              onClick={() => {
                if (
                  clips.length === 0 ||
                  window.confirm('ต้องการล้างไทม์ไลน์เพื่อเริ่มโปรเจกต์ใหม่หรือไม่?')
                ) {
                  newProject();
                }
              }}
            >
              📄 ใหม่
            </button>
            <button type="button" className="nle-tool-btn" onClick={handleOpenProjectClick}>
              📂 {t('openProject')}
            </button>
            <input
              ref={projectFileInputRef}
              type="file"
              accept=".json,.ttmproj.json"
              hidden
              onChange={(e) => void handleBrowserProjectSelected(e)}
            />
            <button type="button" className="nle-tool-btn" onClick={() => void saveProject()}>
              💾 {t('saveProject')}
            </button>
            {hasRecoveryDraft && (
              <button
                type="button"
                className="nle-tool-btn is-recover"
                title={`กู้คืนงานล่าสุดที่บันทึกอัตโนมัติ: ${recoveryDraftName}`}
                onClick={() => void restoreDraft()}
              >
                ♻ กู้คืนล่าสุด
              </button>
            )}
          </div>

          <span role="separator" aria-orientation="vertical" className="nle-sep" />

          <div className="nle-tb-group" role="group" aria-label="ย้อนกลับและทำซ้ำ">
            <button
              type="button"
              className="nle-tool-btn"
              aria-disabled={!canUndo}
              disabled={!canUndo}
              onClick={undo}
              title={`${t('undo')} (Ctrl+Z)`}
            >
              ↶ {t('undo')}
              {undoCount > 0 ? ` (${undoCount})` : ''}
            </button>
            <button
              type="button"
              className="nle-tool-btn"
              aria-disabled={!canRedo}
              disabled={!canRedo}
              onClick={redo}
              title={`${t('redo')} (Ctrl+Y / Ctrl+Shift+Z)`}
            >
              ↷ {t('redo')}
              {redoCount > 0 ? ` (${redoCount})` : ''}
            </button>
          </div>

          <span role="separator" aria-orientation="vertical" className="nle-sep" />

          <div className="nle-tb-group" role="group" aria-label="มุมมองและภาษา">
            <button
              type="button"
              className="nle-tool-btn"
              onClick={() => setHelpOpen(true)}
              title="คู่มือเริ่มต้นใช้งานสำหรับมือใหม่ (4 ขั้นตอน)"
            >
              ? คู่มือ
            </button>
            <button type="button" className="nle-tool-btn" onClick={toggleLanguage}>
              {i18n.language === 'th' ? 'EN' : 'ไทย'}
            </button>
            <button
              type="button"
              className="nle-tool-btn"
              onClick={handleToggleTheme}
              title={renderedTheme === 'dark' ? 'สลับเป็นโหมดสว่าง' : 'สลับเป็นโหมดมืดสตูดิโอ'}
            >
              {renderedTheme === 'dark' ? '☀ สว่าง' : '🌙 มืด'}
            </button>
          </div>
        </div>

        <div className="nle-titlebar-right">
          <button
            type="button"
            className="nle-tool-btn"
            onClick={() => setSettingsOpen(true)}
            title={
              !hasBackend
                ? 'โหมดตัวอย่าง UI'
                : aiSettings?.hasApiKey
                  ? 'Google AI พร้อมใช้งาน'
                  : 'คลิกเพื่อตั้งค่า Gemini API Key'
            }
          >
            <span
              className={`nle-ai-dot ${aiSettings?.hasApiKey ? 'is-ready' : 'is-warn'}`}
              aria-hidden="true"
            />
            <span>{aiSettings?.hasApiKey ? 'AI พร้อม' : 'ตั้งค่า AI'}</span>
          </button>

          <button
            type="button"
            className="btn-primary nle-export-cta"
            onClick={() => setActiveInspectorTab('export')}
          >
            ส่งออก MP4
          </button>

          {authStatus?.authRequired && authStatus.user && (
            <>
              <span
                className="nle-user-chip"
                title={`บัญชี TTMC: ${authStatus.user.email || authStatus.user.name}${authStatus.user.roles.length ? ` (${authStatus.user.roles.join(', ')})` : ''}`}
              >
                👤 {authStatus.user.name}
              </span>
              <button
                type="button"
                className="nle-tool-btn is-danger"
                title="ออกจากระบบ FORM Studio"
                onClick={() => void logout()}
              >
                ออก
              </button>
            </>
          )}
        </div>
      </header>

      <SettingsDialog open={settingsOpen} onClose={() => setSettingsOpen(false)} />
      <HelpDialog open={helpOpen} onClose={() => setHelpOpen(false)} />
    </>
  );
};
