import React, { useEffect, useState } from 'react';
import { useProject } from './context/ProjectContext';
import { HeaderBar } from './components/HeaderBar';
import { FileUploader } from './components/FileUploader';
import { PreviewPlayer } from './components/PreviewPlayer';
import { InspectorDock } from './components/InspectorDock';
import { Timeline } from './components/Timeline';
import { StatusBar } from './components/StatusBar';
import { LoginScreen } from './components/LoginScreen';

interface StudioLayoutState {
  mediaCollapsed: boolean;
  mediaWidth: number;
  inspectorCollapsed: boolean;
  inspectorWidth: number;
  timelineCollapsed: boolean;
  timelineHeight: number;
}

const LAYOUT_STORAGE_KEY = 'form-studio-layout-v1';

const DEFAULT_LAYOUT: StudioLayoutState = {
  mediaCollapsed: false,
  mediaWidth: 280,
  inspectorCollapsed: false,
  inspectorWidth: 360,
  timelineCollapsed: false,
  timelineHeight: 268,
};

function loadInitialLayout(): StudioLayoutState {
  try {
    const raw = window.localStorage.getItem(LAYOUT_STORAGE_KEY);
    if (!raw) return DEFAULT_LAYOUT;
    const parsed = JSON.parse(raw) as Partial<StudioLayoutState>;
    return {
      mediaCollapsed: Boolean(parsed.mediaCollapsed),
      mediaWidth: Math.max(210, Math.min(480, Number(parsed.mediaWidth) || DEFAULT_LAYOUT.mediaWidth)),
      inspectorCollapsed: Boolean(parsed.inspectorCollapsed),
      inspectorWidth: Math.max(
        290,
        Math.min(540, Number(parsed.inspectorWidth) || DEFAULT_LAYOUT.inspectorWidth)
      ),
      timelineCollapsed: Boolean(parsed.timelineCollapsed),
      timelineHeight: Math.max(
        185,
        Math.min(420, Number(parsed.timelineHeight) || DEFAULT_LAYOUT.timelineHeight)
      ),
    };
  } catch {
    return DEFAULT_LAYOUT;
  }
}

export const App: React.FC = () => {
  const { authLoading, authStatus } = useProject();
  const [layout, setLayout] = useState<StudioLayoutState>(loadInitialLayout);
  const [activeDrag, setActiveDrag] = useState<'media' | 'inspector' | 'timeline' | null>(null);

  useEffect(() => {
    try {
      window.localStorage.setItem(LAYOUT_STORAGE_KEY, JSON.stringify(layout));
    } catch {
      // Ignore storage quota errors
    }
  }, [layout]);

  const startResize = (
    kind: 'media' | 'inspector' | 'timeline',
    e: React.PointerEvent<HTMLDivElement>
  ) => {
    e.preventDefault();
    const startX = e.clientX;
    const startY = e.clientY;
    const startMedia = layout.mediaWidth;
    const startInspector = layout.inspectorWidth;
    const startTimeline = layout.timelineHeight;
    setActiveDrag(kind);

    const onMove = (ev: PointerEvent) => {
      if (kind === 'media') {
        const nextW = Math.max(210, Math.min(480, Math.round(startMedia + (ev.clientX - startX))));
        setLayout((prev) => ({ ...prev, mediaCollapsed: false, mediaWidth: nextW }));
      } else if (kind === 'inspector') {
        const nextW = Math.max(
          290,
          Math.min(540, Math.round(startInspector - (ev.clientX - startX)))
        );
        setLayout((prev) => ({ ...prev, inspectorCollapsed: false, inspectorWidth: nextW }));
      } else {
        const nextH = Math.max(
          185,
          Math.min(420, Math.round(startTimeline - (ev.clientY - startY)))
        );
        setLayout((prev) => ({ ...prev, timelineCollapsed: false, timelineHeight: nextH }));
      }
    };

    const onUp = () => {
      setActiveDrag(null);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const leftCol = layout.mediaCollapsed ? '36px' : `${layout.mediaWidth}px`;
  const rightCol = layout.inspectorCollapsed ? '36px' : `${layout.inspectorWidth}px`;
  const timelineRow = layout.timelineCollapsed ? '38px' : `${layout.timelineHeight}px`;

  if (authLoading) {
    return (
      <div className="login-shell">
        <div className="login-loading">กำลังตรวจสอบสิทธิ์การเข้าใช้งาน FORM Studio...</div>
      </div>
    );
  }

  if (authStatus?.authRequired && !authStatus.authenticated) {
    return <LoginScreen />;
  }

  return (
    <div
      className={`nle-shell ${activeDrag ? 'is-resizing' : ''}`}
      style={{
        ['--nle-timeline-h' as string]: timelineRow,
      }}
    >
      <HeaderBar />

      <main
        className="nle-workbench"
        style={{
          ['--nle-left-w' as string]: leftCol,
          ['--nle-right-w' as string]: rightCol,
        }}
      >
        <FileUploader
          collapsed={layout.mediaCollapsed}
          onToggleCollapse={() =>
            setLayout((prev) => ({ ...prev, mediaCollapsed: !prev.mediaCollapsed }))
          }
        />

        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="ปรับขนาดความกว้างคลังสื่อ"
          title="ลากเพื่อย่อ/ขยายคลังสื่อ (ดับเบิลคลิกเพื่อรีเซ็ต)"
          className={`nle-splitter-v ${activeDrag === 'media' ? 'is-active' : ''}`}
          onPointerDown={(e) => startResize('media', e)}
          onDoubleClick={() =>
            setLayout((prev) => ({
              ...prev,
              mediaCollapsed: false,
              mediaWidth: DEFAULT_LAYOUT.mediaWidth,
            }))
          }
        />

        <PreviewPlayer />

        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="ปรับขนาดความกว้างแผงเครื่องมือ"
          title="ลากเพื่อย่อ/ขยายแผงเครื่องมือ (ดับเบิลคลิกเพื่อรีเซ็ต)"
          className={`nle-splitter-v ${activeDrag === 'inspector' ? 'is-active' : ''}`}
          onPointerDown={(e) => startResize('inspector', e)}
          onDoubleClick={() =>
            setLayout((prev) => ({
              ...prev,
              inspectorCollapsed: false,
              inspectorWidth: DEFAULT_LAYOUT.inspectorWidth,
            }))
          }
        />

        <InspectorDock
          collapsed={layout.inspectorCollapsed}
          onToggleCollapse={() =>
            setLayout((prev) => ({ ...prev, inspectorCollapsed: !prev.inspectorCollapsed }))
          }
        />
      </main>

      <div
        role="separator"
        aria-orientation="horizontal"
        aria-label="ปรับขนาดความสูงไทม์ไลน์"
        title="ลากเพื่อย่อ/ขยายความสูงไทม์ไลน์ (ดับเบิลคลิกเพื่อรีเซ็ต)"
        className={`nle-splitter-h ${activeDrag === 'timeline' ? 'is-active' : ''}`}
        onPointerDown={(e) => startResize('timeline', e)}
        onDoubleClick={() =>
          setLayout((prev) => ({
            ...prev,
            timelineCollapsed: false,
            timelineHeight: DEFAULT_LAYOUT.timelineHeight,
          }))
        }
      />

      <Timeline
        collapsed={layout.timelineCollapsed}
        onToggleCollapse={() =>
          setLayout((prev) => ({ ...prev, timelineCollapsed: !prev.timelineCollapsed }))
        }
      />

      <StatusBar />
    </div>
  );
};
