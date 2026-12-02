import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { analyzeSubtitleCue } from '../../shared/subtitleUtils';
import { useProject, type InspectorTabId } from '../context/ProjectContext';
import { AiAssistPanel } from './AiAssistPanel';
import { ClipInspector } from './ClipInspector';
import { ExportPanel } from './ExportPanel';
import { MusicPanel } from './MusicPanel';
import { OutroPanel } from './OutroPanel';
import { OverlayInspector } from './OverlayInspector';
import { SubtitleEditor } from './SubtitleEditor';
import { VoiceoverPanel } from './VoiceoverPanel';

const TABS: Array<{ id: InspectorTabId; label: string }> = [
  { id: 'ai', label: 'AI ตัดต่อ' },
  { id: 'clip', label: 'คลิป/ความเร็ว' },
  { id: 'overlays', label: 'ภาพซ้อน' },
  { id: 'voiceover', label: 'เสียงพากย์' },
  { id: 'music', label: 'เพลง' },
  { id: 'subtitles', label: 'ซับไตเติล' },
  { id: 'outro', label: 'เปิด/ปิดท้าย' },
  { id: 'export', label: 'ส่งออก' },
];

interface InspectorDockProps {
  collapsed?: boolean;
  onToggleCollapse?: () => void;
}

export const InspectorDock: React.FC<InspectorDockProps> = ({
  collapsed = false,
  onToggleCollapse,
}) => {
  const {
    activeInspectorTab,
    setActiveInspectorTab,
    overlays,
    voiceovers,
    bgm,
    intro,
    outro,
    subtitles,
    aspect,
    resolution,
    subtitleFontSize,
    clipsDurationSec,
  } = useProject();
  const tablistRef = useRef<HTMLDivElement | null>(null);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [canScrollStart, setCanScrollStart] = useState(false);
  const [canScrollEnd, setCanScrollEnd] = useState(false);
  const [usesFallbackFade, setUsesFallbackFade] = useState(false);

  const syncScrollHints = useCallback(() => {
    const el = tablistRef.current;
    if (!el) return;
    const maxScroll = el.scrollWidth - el.clientWidth;
    if (maxScroll <= 1) {
      setCanScrollStart(false);
      setCanScrollEnd(false);
      return;
    }
    setCanScrollStart(el.scrollLeft > 2);
    setCanScrollEnd(el.scrollLeft < maxScroll - 2);
  }, []);

  useEffect(() => {
    if (collapsed) return;
    const el = tablistRef.current;
    if (!el) return;

    const supportsScrollTimeline =
      typeof CSS !== 'undefined' &&
      typeof CSS.supports === 'function' &&
      CSS.supports('animation-timeline', 'scroll()');
    setUsesFallbackFade(!supportsScrollTimeline);

    syncScrollHints();

    const firstTab = el.firstElementChild;
    const lastTab = el.lastElementChild;
    let io: IntersectionObserver | null = null;
    if (typeof IntersectionObserver !== 'undefined' && firstTab && lastTab) {
      io = new IntersectionObserver(
        (entries) => {
          for (const { target, intersectionRatio } of entries) {
            if (target === firstTab) setCanScrollStart(intersectionRatio < 1);
            if (target === lastTab) setCanScrollEnd(intersectionRatio < 1);
          }
        },
        { root: el, threshold: 1, rootMargin: '1px' }
      );
      io.observe(firstTab);
      io.observe(lastTab);
    }

    const ro =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => syncScrollHints()) : null;
    ro?.observe(el);

    const onWheel = (ev: WheelEvent) => {
      if (el.scrollWidth <= el.clientWidth + 1) return;
      if (Math.abs(ev.deltaY) > Math.abs(ev.deltaX)) {
        ev.preventDefault();
        el.scrollLeft += ev.deltaY;
      }
    };

    el.addEventListener('scroll', syncScrollHints, { passive: true });
    el.addEventListener('wheel', onWheel, { passive: false });

    return () => {
      io?.disconnect();
      ro?.disconnect();
      el.removeEventListener('scroll', syncScrollHints);
      el.removeEventListener('wheel', onWheel);
    };
  }, [collapsed, syncScrollHints]);

  const scrollTabsBy = (deltaPx: number) => {
    tablistRef.current?.scrollBy({ left: deltaPx, behavior: 'smooth' });
  };

  useEffect(() => {
    const idx = TABS.findIndex((t) => t.id === activeInspectorTab);
    if (idx !== -1) {
      tabRefs.current[idx]?.scrollIntoView({
        behavior: 'smooth',
        inline: 'nearest',
        block: 'nearest',
        container: 'nearest',
      } as ScrollIntoViewOptions);
    }
  }, [activeInspectorTab]);

  const subtitleWarnCount = useMemo(
    () =>
      subtitles.filter(
        (c) =>
          analyzeSubtitleCue(c, aspect, resolution, subtitleFontSize, clipsDurationSec)
            .status === 'warn'
      ).length,
    [subtitles, aspect, resolution, subtitleFontSize, clipsDurationSec]
  );

  const handleTabKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const idx = TABS.findIndex((t) => t.id === activeInspectorTab);
    if (idx === -1) return;

    let nextIdx = -1;
    if (e.key === 'ArrowRight') nextIdx = (idx + 1) % TABS.length;
    else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + TABS.length) % TABS.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = TABS.length - 1;

    if (nextIdx !== -1) {
      e.preventDefault();
      setActiveInspectorTab(TABS[nextIdx].id);
      tabRefs.current[nextIdx]?.focus();
    }
  };

  if (collapsed) {
    return (
      <aside className="nle-collapsed-rail" aria-label="แผงเครื่องมือ (ย่ออยู่)">
        <button
          type="button"
          className="nle-rail-btn"
          title="ขยายแผงเครื่องมือ"
          aria-label="ขยายแผงเครื่องมือ"
          onClick={onToggleCollapse}
        >
          <span aria-hidden="true">◀</span>
          <span className="nle-rail-label">เครื่องมือ</span>
        </button>
      </aside>
    );
  }

  return (
    <aside className="nle-dock-pane nle-inspector-pane" aria-label="แผงเครื่องมือตรวจสอบและส่งออก">
      <div className="nle-inspector-top">
        {canScrollStart && (
          <button
            type="button"
            className="nle-tab-scroll-btn nle-tab-scroll-start"
            title="เลื่อนดูแท็บด้านซ้าย"
            aria-label="เลื่อนดูแท็บด้านซ้าย"
            tabIndex={-1}
            onClick={() => scrollTabsBy(-160)}
          >
            ‹
          </button>
        )}
        <div
          ref={tablistRef}
          className={`nle-tablist${
            usesFallbackFade
              ? `${canScrollStart ? ' more-start' : ''}${canScrollEnd ? ' more-end' : ''}`
              : ''
          }`}
          role="tablist"
          aria-label="หมวดเครื่องมือ"
          onKeyDown={handleTabKeyDown}
          {...({ focusgroup: 'tablist nomemory' } as Record<string, string>)}
        >
          {TABS.map((tab, i) => {
            const selected = activeInspectorTab === tab.id;
            return (
              <button
                key={tab.id}
                ref={(el) => {
                  tabRefs.current[i] = el;
                }}
                type="button"
                role="tab"
                id={`inspector-tab-${tab.id}`}
                className="nle-tab"
                aria-selected={selected}
                tabIndex={selected ? 0 : -1}
                {...(selected ? ({ focusgroupstart: '' } as Record<string, string>) : {})}
                onClick={() => setActiveInspectorTab(tab.id)}
              >
                <span>{tab.label}</span>
                {tab.id === 'overlays' && overlays.length > 0 && (
                  <span className="nle-tab-count-badge" title={`ภาพซ้อน ${overlays.length} รายการ`}>
                    {overlays.length}
                  </span>
                )}
                {tab.id === 'voiceover' && voiceovers.length > 0 && (
                  <span className="nle-tab-count-badge" title={`เสียงพากย์ ${voiceovers.length} ท่อน`}>
                    {voiceovers.length}
                  </span>
                )}
                {tab.id === 'music' && bgm && (
                  <span className="nle-tab-music-dot" aria-label="มีเพลงประกอบ" />
                )}
                {tab.id === 'outro' && (intro.enabled || outro.enabled) && (
                  <span className="nle-tab-music-dot" aria-label="เปิดใช้ Title เปิดคลิปหรือปิดท้าย" />
                )}
                {tab.id === 'subtitles' && subtitleWarnCount > 0 && (
                  <span className="nle-tab-warn-badge" title={`พบคำเตือน ${subtitleWarnCount} จุด`}>
                    {subtitleWarnCount}
                  </span>
                )}
              </button>
            );
          })}
        </div>
        {canScrollEnd && (
          <button
            type="button"
            className="nle-tab-scroll-btn nle-tab-scroll-end"
            title="เลื่อนดูแท็บด้านขวา"
            aria-label="เลื่อนดูแท็บด้านขวา"
            tabIndex={-1}
            onClick={() => scrollTabsBy(160)}
          >
            ›
          </button>
        )}
        {onToggleCollapse && (
          <button
            type="button"
            className="nle-tool-btn nle-collapse-btn nle-inspector-collapse"
            title="ย่อแผงเครื่องมือ"
            aria-label="ย่อแผงเครื่องมือ"
            onClick={onToggleCollapse}
          >
            ▶
          </button>
        )}
      </div>

      <div className="nle-inspector-panels">
        <div
          role="tabpanel"
          aria-labelledby="inspector-tab-ai"
          hidden={activeInspectorTab !== 'ai'}
        >
          <div className="nle-inspector-body">
            <AiAssistPanel />
          </div>
        </div>

        <div
          role="tabpanel"
          aria-labelledby="inspector-tab-clip"
          hidden={activeInspectorTab !== 'clip'}
        >
          <div className="nle-inspector-body">
            <ClipInspector />
          </div>
        </div>

        <div
          role="tabpanel"
          aria-labelledby="inspector-tab-overlays"
          hidden={activeInspectorTab !== 'overlays'}
        >
          <div className="nle-inspector-body">
            <OverlayInspector />
          </div>
        </div>

        <div
          role="tabpanel"
          aria-labelledby="inspector-tab-voiceover"
          hidden={activeInspectorTab !== 'voiceover'}
        >
          <div className="nle-inspector-body">
            <VoiceoverPanel />
          </div>
        </div>

        <div
          role="tabpanel"
          aria-labelledby="inspector-tab-music"
          hidden={activeInspectorTab !== 'music'}
        >
          <div className="nle-inspector-body">
            <MusicPanel />
          </div>
        </div>

        <div
          role="tabpanel"
          aria-labelledby="inspector-tab-subtitles"
          hidden={activeInspectorTab !== 'subtitles'}
        >
          <div className="nle-inspector-body">
            <SubtitleEditor />
          </div>
        </div>

        <div
          role="tabpanel"
          aria-labelledby="inspector-tab-outro"
          hidden={activeInspectorTab !== 'outro'}
        >
          <div className="nle-inspector-body">
            <OutroPanel />
          </div>
        </div>

        <div
          role="tabpanel"
          aria-labelledby="inspector-tab-export"
          hidden={activeInspectorTab !== 'export'}
        >
          <div className="nle-inspector-body">
            <ExportPanel />
          </div>
        </div>
      </div>
    </aside>
  );
};
