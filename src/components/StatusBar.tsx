import React from 'react';
import { FIT_MODE_THAI } from '../../shared/labels';
import { getTargetDimensions } from '../../shared/subtitleUtils';
import { useProject } from '../context/ProjectContext';

export const StatusBar: React.FC = () => {
  const {
    isElectron,
    hasBackend,
    aspect,
    resolution,
    fitMode,
    clips,
    overlays,
    subtitles,
    totalDurationSec,
    globalNotice,
  } = useProject();

  const { width, height } = getTargetDimensions(aspect, resolution);

  return (
    <footer className="nle-statusbar" aria-label="แถบสถานะโปรแกรม">
      <div className="nle-status-left">
        <span className="nle-status-dot" aria-hidden="true" />
        <span>
          {isElectron
            ? 'พร้อมทำงาน (แอป Desktop)'
            : hasBackend
              ? 'พร้อมทำงาน (FORM Studio Local)'
              : 'โหมดตัวอย่าง'}
        </span>
        <span className="nle-status-sep">|</span>
        <span>
          {aspect} ({width}×{height}) • {FIT_MODE_THAI[fitMode]}
        </span>
        <span className="nle-status-sep">|</span>
        <span>
          {clips.length} คลิป • {overlays.length} ภาพซ้อน • {subtitles.length} ซับ • {totalDurationSec}s
        </span>
        {globalNotice && (
          <>
            <span className="nle-status-sep">|</span>
            <span className="nle-status-notice" aria-live="polite">
              {globalNotice}
            </span>
          </>
        )}
      </div>

      <div className="nle-status-right">
        <span>Space: เล่น/หยุด</span>
        <span>•</span>
        <span>S: แบ่งคลิป</span>
        <span>•</span>
        <span>Del: ลบคลิป</span>
        <span>•</span>
        <span>Ctrl+Z / Ctrl+Y: ย้อนกลับ/ทำซ้ำ</span>
      </div>
    </footer>
  );
};
