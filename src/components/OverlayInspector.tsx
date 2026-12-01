import React, { useMemo, useRef, useState } from 'react';
import type { ImageOverlay, OverlayPosition } from '../../shared/types';
import { useProject } from '../context/ProjectContext';

const POSITION_LABELS: Record<OverlayPosition, string> = {
  'top-right': 'มุมขวาบน (ยอดนิยม)',
  'top-left': 'มุมซ้ายบน',
  'bottom-right': 'มุมขวาล่าง',
  'bottom-left': 'มุมซ้ายล่าง',
  center: 'กึ่งกลางภาพ',
  custom: 'กำหนดตำแหน่งเอง (X / Y)',
};

export const OverlayInspector: React.FC = () => {
  const {
    isElectron,
    hasBackend,
    assets,
    overlays,
    playheadSec,
    totalDurationSec,
    pickOverlayImage,
    addOverlayFromBrowserFile,
    addOverlayFromAsset,
    updateOverlay,
    removeOverlay,
  } = useProject();

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  const imageAssets = useMemo(
    () => assets.filter((a) => a.kind === 'image'),
    [assets]
  );

  const handleAddClick = async () => {
    setError('');
    if (isElectron) {
      setBusy(true);
      try {
        await pickOverlayImage();
      } catch (err) {
        setError((err as Error).message);
      } finally {
        setBusy(false);
      }
    } else {
      fileInputRef.current?.click();
    }
  };

  const handleBrowserFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setBusy(true);
    try {
      await addOverlayFromBrowserFile(file);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
      e.target.value = '';
    }
  };

  const nudgeScale = (ov: ImageOverlay, deltaPct: number) => {
    const nextPct = Math.max(5, Math.min(85, Math.round(ov.scale * 100) + deltaPct));
    updateOverlay(ov.id, { scale: Number((nextPct / 100).toFixed(2)) });
  };

  return (
    <div className="inspector-section">
      <div className="panel-header">
        <span className="muted-text">ภาพซ้อน / โลโก้ ({overlays.length})</span>
        <button
          type="button"
          className="btn-primary btn-sm"
          disabled={busy || !hasBackend}
          onClick={() => void handleAddClick()}
        >
          {busy ? 'กำลังนำเข้า...' : '+ เพิ่มโลโก้ / ภาพซ้อน'}
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/png,image/webp,image/jpeg,image/gif,image/bmp,image/*"
          hidden
          onChange={(e) => void handleBrowserFile(e)}
        />
      </div>

      <p className="muted-text">
        แนะนำไฟล์ <strong>PNG พื้นหลังโปร่งใส</strong> — ปรับขนาด ตำแหน่ง และความทึบได้ทันที
        เห็นผลสดบนจอพรีวิวและเรนเดอร์ลงวิดีโอจริง
      </p>

      {error && <div className="error-box">{error}</div>}

      {imageAssets.length > 0 && (
        <div className="overlay-quick-assets">
          <span className="muted-text">ใช้ภาพนิ่งจากคลังสื่อ:</span>
          <div className="overlay-quick-chips">
            {imageAssets.map((img) => (
              <button
                key={img.id}
                type="button"
                className="btn-sm"
                title={`เพิ่ม ${img.name} เป็นภาพซ้อน`}
                onClick={() => addOverlayFromAsset(img)}
              >
                + {img.name}
              </button>
            ))}
          </div>
        </div>
      )}

      {overlays.length === 0 ? (
        <div className="empty-state">
          <p className="muted-text">
            ยังไม่มีโลโก้หรือภาพซ้อนบนวิดีโอ — กด "+ เพิ่มโลโก้ / ภาพซ้อน" ด้านบนเพื่อเริ่มต้น
          </p>
        </div>
      ) : (
        <div className="overlay-list">
          {overlays.map((ov, idx) => {
            const scalePct = Math.round(ov.scale * 100);
            const opacityPct = Math.round(ov.opacity * 100);
            const showFullDuration = ov.startSec === null && ov.endSec === null;
            const isCorner =
              ov.position === 'top-left' ||
              ov.position === 'top-right' ||
              ov.position === 'bottom-left' ||
              ov.position === 'bottom-right';

            return (
              <div
                key={ov.id}
                className={`overlay-card ${ov.enabled ? '' : 'is-disabled'}`}
              >
                <div className="overlay-card-head">
                  <div className="overlay-thumb-box">
                    <img src={ov.mediaUrl} alt={ov.name} className="overlay-thumb-img" />
                  </div>
                  <div className="overlay-card-title-col">
                    <strong className="overlay-card-name" title={ov.name}>
                      #{idx + 1} {ov.name}
                    </strong>
                    <label className="checkbox-row">
                      <input
                        type="checkbox"
                        checked={ov.enabled}
                        onChange={(e) => updateOverlay(ov.id, { enabled: e.target.checked })}
                      />
                      <span>แสดงภาพซ้อนนี้</span>
                    </label>
                  </div>
                  <button
                    type="button"
                    className="btn-icon btn-danger"
                    title="ลบภาพซ้อนนี้"
                    aria-label={`ลบภาพซ้อน ${ov.name}`}
                    onClick={() => removeOverlay(ov.id)}
                  >
                    ✕
                  </button>
                </div>

                {/* Scale / Size controls */}
                <div className="form-group">
                  <div className="overlay-slider-head">
                    <label htmlFor={`ov-scale-${ov.id}`}>ขนาดภาพซ้อน</label>
                    <span className="overlay-val-pill">{scalePct}% ของความกว้าง</span>
                  </div>
                  <div className="overlay-scale-row">
                    <button
                      type="button"
                      className="btn-sm"
                      title="ลดขนาดลง 2%"
                      onClick={() => nudgeScale(ov, -2)}
                    >
                      −
                    </button>
                    <input
                      id={`ov-scale-${ov.id}`}
                      type="range"
                      min={5}
                      max={85}
                      step={1}
                      value={scalePct}
                      onChange={(e) =>
                        updateOverlay(ov.id, {
                          scale: Number((Number(e.target.value) / 100).toFixed(2)),
                        })
                      }
                    />
                    <button
                      type="button"
                      className="btn-sm"
                      title="เพิ่มขนาดขึ้น 2%"
                      onClick={() => nudgeScale(ov, 2)}
                    >
                      +
                    </button>
                  </div>
                </div>

                {/* Position */}
                <div className="form-group">
                  <label htmlFor={`ov-pos-${ov.id}`}>ตำแหน่งวางบนวิดีโอ</label>
                  <select
                    id={`ov-pos-${ov.id}`}
                    value={ov.position}
                    onChange={(e) =>
                      updateOverlay(ov.id, { position: e.target.value as OverlayPosition })
                    }
                  >
                    {(Object.keys(POSITION_LABELS) as OverlayPosition[]).map((posKey) => (
                      <option key={posKey} value={posKey}>
                        {POSITION_LABELS[posKey]}
                      </option>
                    ))}
                  </select>
                </div>

                {isCorner && (
                  <div className="form-group">
                    <div className="overlay-slider-head">
                      <label htmlFor={`ov-margin-${ov.id}`}>ระยะห่างจากขอบภาพ</label>
                      <span className="overlay-val-pill">{ov.marginPct}%</span>
                    </div>
                    <input
                      id={`ov-margin-${ov.id}`}
                      type="range"
                      min={0}
                      max={20}
                      step={1}
                      value={ov.marginPct}
                      onChange={(e) =>
                        updateOverlay(ov.id, { marginPct: Number(e.target.value) })
                      }
                    />
                  </div>
                )}

                {ov.position === 'custom' && (
                  <div className="overlay-xy-grid">
                    <div className="form-group">
                      <div className="overlay-slider-head">
                        <label htmlFor={`ov-x-${ov.id}`}>แนวนอน (X)</label>
                        <span className="overlay-val-pill">{Math.round(ov.customX)}%</span>
                      </div>
                      <input
                        id={`ov-x-${ov.id}`}
                        type="range"
                        min={0}
                        max={100}
                        step={1}
                        value={Math.round(ov.customX)}
                        onChange={(e) =>
                          updateOverlay(ov.id, { customX: Number(e.target.value) })
                        }
                      />
                    </div>
                    <div className="form-group">
                      <div className="overlay-slider-head">
                        <label htmlFor={`ov-y-${ov.id}`}>แนวตั้ง (Y)</label>
                        <span className="overlay-val-pill">{Math.round(ov.customY)}%</span>
                      </div>
                      <input
                        id={`ov-y-${ov.id}`}
                        type="range"
                        min={0}
                        max={100}
                        step={1}
                        value={Math.round(ov.customY)}
                        onChange={(e) =>
                          updateOverlay(ov.id, { customY: Number(e.target.value) })
                        }
                      />
                    </div>
                  </div>
                )}

                {/* Opacity */}
                <div className="form-group">
                  <div className="overlay-slider-head">
                    <label htmlFor={`ov-op-${ov.id}`}>ความทึบแสง (Opacity)</label>
                    <span className="overlay-val-pill">{opacityPct}%</span>
                  </div>
                  <input
                    id={`ov-op-${ov.id}`}
                    type="range"
                    min={10}
                    max={100}
                    step={5}
                    value={opacityPct}
                    onChange={(e) =>
                      updateOverlay(ov.id, {
                        opacity: Number((Number(e.target.value) / 100).toFixed(2)),
                      })
                    }
                  />
                </div>

                {/* Time range */}
                <div className="form-group">
                  <label className="checkbox-row">
                    <input
                      type="checkbox"
                      checked={showFullDuration}
                      onChange={(e) => {
                        if (e.target.checked) {
                          updateOverlay(ov.id, { startSec: null, endSec: null });
                        } else {
                          const start = Number(playheadSec.toFixed(1));
                          const end = Number(
                            Math.max(start + 3, totalDurationSec || start + 5).toFixed(1)
                          );
                          updateOverlay(ov.id, { startSec: start, endSec: end });
                        }
                      }}
                    />
                    <span>แสดงตลอดทั้งวิดีโอ</span>
                  </label>

                  {!showFullDuration && (
                    <div className="overlay-time-row">
                      <label className="overlay-time-field">
                        <span>เริ่ม (วิ)</span>
                        <input
                          type="number"
                          min={0}
                          step={0.5}
                          value={ov.startSec ?? 0}
                          onChange={(e) =>
                            updateOverlay(ov.id, {
                              startSec: Math.max(0, Number(e.target.value) || 0),
                            })
                          }
                        />
                      </label>
                      <label className="overlay-time-field">
                        <span>สิ้นสุด (วิ)</span>
                        <input
                          type="number"
                          min={0.5}
                          step={0.5}
                          value={ov.endSec ?? Math.max(5, totalDurationSec)}
                          onChange={(e) =>
                            updateOverlay(ov.id, {
                              endSec: Math.max(0.5, Number(e.target.value) || 0.5),
                            })
                          }
                        />
                      </label>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
