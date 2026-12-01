import React, { useState } from 'react';
import { useProject } from '../context/ProjectContext';

export const LoginScreen: React.FC = () => {
  const { authStatus, authErrorMessage, loginWithTtmc } = useProject();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [localError, setLocalError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError('');
    if (!identifier.trim() || !password) {
      setLocalError('กรุณากรอกอีเมล/ชื่อผู้ใช้ และรหัสผ่าน');
      return;
    }
    setSubmitting(true);
    try {
      await loginWithTtmc(identifier.trim(), password);
    } catch (err) {
      setLocalError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  const displayError = localError || authErrorMessage;
  const allowedRoles = authStatus?.allowedRoles ?? [];
  const portalUrl = authStatus?.portalUrl;

  return (
    <div className="login-shell">
      <div className="login-card">
        <div className="login-brand">
          <svg
            className="nle-app-icon"
            viewBox="0 0 24 24"
            width="28"
            height="28"
            aria-hidden="true"
          >
            <rect x="2" y="4" width="20" height="16" rx="3" fill="currentColor" opacity="0.2" />
            <path
              d="M4 6h2v2H4V6zm14 0h2v2h-2V6zM4 11h2v2H4v-2zm14 0h2v2h-2v-2zM4 16h2v2H4v-2zm14 0h2v2h-2v-2zM10 9l5 3-5 3V9z"
              fill="currentColor"
            />
          </svg>
          <div>
            <div className="login-title-row">
              <h1>FORM Studio</h1>
              <span className="nle-brand-badge">FORM TTM</span>
            </div>
            <p className="muted-text">เข้าสู่ระบบด้วยบัญชี TTMC เพื่อเริ่มตัดต่อวิดีโอ</p>
          </div>
        </div>

        {allowedRoles.length > 0 && (
          <div className="login-role-note">
            จำกัดสิทธิ์เฉพาะสมาชิก TTMC ระดับ: <strong>{allowedRoles.join(', ')}</strong>
          </div>
        )}

        {displayError && (
          <div className="error-box" role="alert">
            {displayError}
          </div>
        )}

        <form onSubmit={(e) => void handleSubmit(e)} className="login-form">
          <div className="field-group">
            <label htmlFor="ttmc-login-id">อีเมล หรือ ชื่อผู้ใช้ (บัญชี TTMC)</label>
            <input
              id="ttmc-login-id"
              type="text"
              autoComplete="username"
              autoFocus
              required
              placeholder="name@formttm.com หรือ username"
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
            />
          </div>

          <div className="field-group">
            <label htmlFor="ttmc-login-pass">รหัสผ่าน</label>
            <div className="login-pass-row">
              <input
                id="ttmc-login-pass"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                required
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
              <button
                type="button"
                className="btn-sm"
                onClick={() => setShowPassword((s) => !s)}
                aria-label={showPassword ? 'ซ่อนรหัสผ่าน' : 'แสดงรหัสผ่าน'}
              >
                {showPassword ? 'ซ่อน' : 'แสดง'}
              </button>
            </div>
          </div>

          <button type="submit" className="btn-primary login-submit-btn" disabled={submitting}>
            {submitting ? 'กำลังตรวจสอบสิทธิ์กับ TTMC...' : 'เข้าสู่ระบบด้วยบัญชี TTMC'}
          </button>
        </form>

        {portalUrl && (
          <div className="login-portal-footer">
            <span className="muted-text">หรือเข้าจากระบบหลัก TTMC โดยไม่ต้องกรอกรหัสซ้ำ:</span>
            <a href={portalUrl} className="nle-tool-btn login-portal-link">
              เปิดระบบ TTMC (SSO) →
            </a>
          </div>
        )}
      </div>
    </div>
  );
};
