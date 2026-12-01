import React, { useEffect, useRef } from 'react';

interface HelpDialogProps {
  open: boolean;
  onClose: () => void;
}

export const HelpDialog: React.FC<HelpDialogProps> = ({ open, onClose }) => {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (open && !dlg.open) {
      dlg.showModal();
    } else if (!open && dlg.open) {
      dlg.close();
    }
  }, [open]);

  return (
    <dialog
      ref={dialogRef}
      className="help-dialog"
      aria-labelledby="help-dialog-title"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <div className="dialog-body">
        <div className="panel-header">
          <h2 id="help-dialog-title">คู่มือเริ่มต้นใช้งาน FORM Studio (สำหรับมือใหม่)</h2>
          <button type="button" className="btn-sm" onClick={onClose}>
            ปิด
          </button>
        </div>

        <p className="muted-text">
          ไม่เคยตัดต่อวิดีโอมาก่อนก็ทำคลิปพร้อมลง TikTok / Reels / YouTube ได้ง่ายๆ ใน 4 ขั้นตอนครับ
        </p>

        <ol className="help-steps-list">
          <li>
            <strong>ขั้นที่ 1 — เพิ่มวิดีโอหรือรูปภาพ:</strong> กดปุ่ม{' '}
            <code>+ นำเข้าสื่อ</code> ฝั่งซ้าย หรือลากไฟล์จากเครื่องมาวางได้เลย
          </li>
          <li>
            <strong>ขั้นที่ 2 — ให้ AI ช่วยตัด หรือแต่งเองง่ายๆ:</strong>
            <ul>
              <li>
                <strong>แบบเร็วสุด:</strong> เปิดแท็บ <code>AI ตัดต่อ</code> → เลือกสไตล์คลิป → กด{' '}
                <code>ให้ Google AI วางแผนตัดต่อ</code> → กด <code>นำแผนไปใช้ทันที</code>
              </li>
              <li>
                <strong>ตัดท่อนที่ไม่ต้องการออก:</strong> ลากเส้นแดงบนไทม์ไลน์ไปจุดที่อยากตัด → กดปุ่ม{' '}
                <code>✂ แบ่งคลิป (S)</code> → คลิกท่อนที่ไม่เอาแล้วกด <code>Delete</code>
              </li>
              <li>
                <strong>ย่อ-ขยาย / สลับลำดับ:</strong> ลากขอบซ้าย-ขวาของคลิปเพื่อย่อ/ขยาย หรือลากแท่งคลิปสลับซ้าย-ขวาได้โดยตรง
              </li>
            </ul>
          </li>
          <li>
            <strong>ขั้นที่ 3 — ใส่โลโก้ เพลง และซับไทย (เลือกใส่ได้ตามต้องการ):</strong>
            <ul>
              <li>
                <strong>โลโก้ / ภาพซ้อน:</strong> แท็บ <code>ภาพซ้อน</code> → เพิ่มรูป PNG โลโก้ แล้วเลื่อนสไลเดอร์ปรับขนาด/มุมวางได้ทันที
              </li>
              <li>
                <strong>เพลงประกอบ:</strong> แท็บ <code>เพลง</code> → เลือกเพลง MP3 แล้วกด{' '}
                <code>✨ วิเคราะห์และหาท่อนเพลงที่เหมาะสม</code> ให้ AI ช่วยเลือกท่อนฮุกที่เข้ากับวิดีโอ
              </li>
              <li>
                <strong>ซับไตเติลภาษาไทย:</strong> แท็บ <code>ซับไตเติล</code> → กด{' '}
                <code>ถอดเสียงเป็นซับไทยอัตโนมัติ</code> (ถ้าข้อความยาวเกินกรอบ ระบบจะเตือนและมีปุ่มแบ่งให้อัตโนมัติ)
              </li>
            </ul>
          </li>
          <li>
            <strong>ขั้นที่ 4 — ตรวจพรีวิวแล้วส่งออกเป็น MP4:</strong> กด <code>▶</code> เพื่อดูและฟังเสียงจริง
            หรือกด <code>📸 ตรวจเฟรมจริง</code> จากนั้นไปที่แท็บ <code>ส่งออก</code> เลือกแพลตฟอร์ม แล้วกด{' '}
            <code>ส่งออกวิดีโอ MP4</code>
          </li>
        </ol>

        <div className="help-shortcuts-box">
          <strong>คีย์ลัดที่ใช้บ่อย:</strong>
          <div className="help-shortcuts-grid">
            <span><code>Space</code> เล่น / หยุด</span>
            <span><code>S</code> ตัดแบ่งคลิปตรงเส้นแดง</span>
            <span><code>Delete</code> ลบคลิปที่เลือก</span>
            <span><code>Ctrl+Z</code> / <code>Ctrl+Y</code> ย้อนกลับ / ทำซ้ำ</span>
          </div>
        </div>

        <div className="inline-row" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="btn-primary" onClick={onClose}>
            เข้าใจแล้ว เริ่มตัดต่อเลย
          </button>
        </div>
      </div>
    </dialog>
  );
};
