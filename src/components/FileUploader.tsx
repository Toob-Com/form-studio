import React, { useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useProject } from '../context/ProjectContext';

function formatShortDur(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, '0')}`;
}

interface FileUploaderProps {
  collapsed?: boolean;
  onToggleCollapse?: () => void;
}

export const FileUploader: React.FC<FileUploaderProps> = ({
  collapsed = false,
  onToggleCollapse,
}) => {
  const { t } = useTranslation();
  const {
    isElectron,
    hasBackend,
    assets,
    importFromDialog,
    importFiles,
    removeAsset,
    addAssetToTimeline,
    addOverlayFromAsset,
  } = useProject();

  const [filter, setFilter] = useState<'all' | 'video' | 'image'>('all');
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const fallbackInputRef = useRef<HTMLInputElement>(null);

  const filteredAssets = useMemo(() => {
    if (filter === 'all') return assets;
    return assets.filter((a) => a.kind === filter);
  }, [assets, filter]);

  const handlePick = async () => {
    setError('');
    if (isElectron) {
      setBusy(true);
      try {
        await importFromDialog();
      } catch (err) {
        setError((err as Error).message);
      } finally {
        setBusy(false);
      }
    } else {
      fallbackInputRef.current?.click();
    }
  };

  const handleDrop = async (e: React.DragEvent<HTMLElement>) => {
    e.preventDefault();
    setDragging(false);
    setError('');
    const dropped = Array.from(e.dataTransfer.files);
    if (dropped.length === 0) return;
    setBusy(true);
    try {
      await importFiles(dropped);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleFileInput = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files || e.target.files.length === 0) return;
    setError('');
    setBusy(true);
    try {
      await importFiles(Array.from(e.target.files));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
      e.target.value = '';
    }
  };

  if (collapsed) {
    return (
      <aside className="nle-collapsed-rail" aria-label="คลังสื่อ (ย่ออยู่)">
        <button
          type="button"
          className="nle-rail-btn"
          title="ขยายคลังสื่อ"
          aria-label="ขยายคลังสื่อ"
          onClick={onToggleCollapse}
        >
          <span aria-hidden="true">▶</span>
          <span className="nle-rail-label">คลังสื่อ ({assets.length})</span>
        </button>
      </aside>
    );
  }

  return (
    <section
      className={`nle-dock-pane nle-media-bin ${dragging ? 'is-dragging' : ''}`}
      aria-labelledby="media-pool-heading"
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => void handleDrop(e)}
    >
      <div className="nle-pane-header">
        <h2 id="media-pool-heading">คลังสื่อ ({assets.length})</h2>
        <div className="nle-tb-group">
          <button
            type="button"
            className="btn-primary btn-sm"
            onClick={() => void handlePick()}
            disabled={busy || !hasBackend}
          >
            {busy ? 'กำลังนำเข้า...' : '+ นำเข้าสื่อ'}
          </button>
          {onToggleCollapse && (
            <button
              type="button"
              className="nle-tool-btn nle-collapse-btn"
              title="ย่อคลังสื่อเพื่อเพิ่มพื้นที่จอพรีวิว"
              aria-label="ย่อคลังสื่อ"
              onClick={onToggleCollapse}
            >
              ◀
            </button>
          )}
        </div>
        <input
          ref={fallbackInputRef}
          type="file"
          multiple
          accept="video/*,image/*"
          hidden
          onChange={(e) => void handleFileInput(e)}
        />
      </div>

      <div className="nle-filter-bar" role="group" aria-label="กรองประเภทสื่อ">
        <button
          type="button"
          className="nle-chip-btn"
          aria-pressed={filter === 'all'}
          onClick={() => setFilter('all')}
        >
          ทั้งหมด ({assets.length})
        </button>
        <button
          type="button"
          className="nle-chip-btn"
          aria-pressed={filter === 'video'}
          onClick={() => setFilter('video')}
        >
          วิดีโอ
        </button>
        <button
          type="button"
          className="nle-chip-btn"
          aria-pressed={filter === 'image'}
          onClick={() => setFilter('image')}
        >
          ภาพนิ่ง
        </button>
      </div>

      <div className="nle-pane-scroll">
        {error && <div className="error-box">{error}</div>}

        {filteredAssets.length === 0 ? (
          <div className="nle-bin-empty">
            <p className="muted-text">{t('dropHint')}</p>
            <button
              type="button"
              className="btn-sm"
              onClick={() => void handlePick()}
              disabled={busy || !hasBackend}
            >
              เลือกวิดีโอ / รูปภาพจากเครื่อง
            </button>
          </div>
        ) : (
          <ul className="nle-media-grid">
            {filteredAssets.map((asset) => (
              <li
                key={asset.id}
                className="nle-media-tile"
                draggable
                title={
                  asset.kind === 'image'
                    ? 'ลากไปวางบนไทม์ไลน์ V1 (ภาพนิ่ง) หรือ V2 (โลโก้ซ้อน)'
                    : 'ลากไปวางบนไทม์ไลน์ V1 ได้เลย'
                }
                onDragStart={(e) => {
                  e.dataTransfer.setData(
                    'application/x-form-asset',
                    JSON.stringify({ assetId: asset.id, kind: asset.kind })
                  );
                  e.dataTransfer.effectAllowed = 'copy';
                }}
              >
                <div className="nle-tile-thumb-wrap">
                  {asset.kind === 'image' ? (
                    <img className="nle-tile-thumb" src={asset.mediaUrl} alt={asset.name} />
                  ) : (
                    <video
                      className="nle-tile-thumb"
                      src={asset.mediaUrl}
                      muted
                      preload="metadata"
                    />
                  )}
                  <span className="nle-tile-badge badge-type">
                    {asset.kind === 'image' ? 'IMG' : 'VID'}
                  </span>
                  <button
                    type="button"
                    className="nle-tile-remove-btn"
                    aria-label={`ลบ ${asset.name} ออกจากคลังสื่อ`}
                    title="นำออกจากคลังสื่อ"
                    onClick={(e) => {
                      e.stopPropagation();
                      removeAsset(asset.id);
                    }}
                  >
                    ✕
                  </button>
                  <span className="nle-tile-badge badge-dur">
                    {formatShortDur(asset.durationSec)}
                  </span>
                  {asset.kind === 'image' && (
                    <button
                      type="button"
                      className="nle-tile-overlay-btn"
                      aria-label={`ใช้ ${asset.name} เป็นโลโก้ซ้อนภาพ`}
                      title="แปะเป็นโลโก้ / ภาพซ้อน (แทร็ก V2)"
                      onClick={() => addOverlayFromAsset(asset)}
                    >
                      ซ้อน
                    </button>
                  )}
                  <button
                    type="button"
                    className="nle-tile-add-btn"
                    aria-label={`${t('addToTimeline')} ${asset.name}`}
                    title="เพิ่มลงไทม์ไลน์ V1"
                    onClick={() => addAssetToTimeline(asset)}
                  >
                    +
                  </button>
                </div>
                <div className="nle-tile-caption">
                  <span className="nle-tile-name" title={asset.name}>
                    {asset.name}
                  </span>
                  <span className="nle-tile-res">
                    {asset.width}×{asset.height}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
};
