import crypto from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import type { AuthSessionStatus, AuthUser } from '../shared/types';

export const SESSION_COOKIE_NAME = 'form_studio_session';

export interface AuthServiceConfig {
  authRequired: boolean;
  sessionSecret?: string;
  sessionTtlHours?: number;
  ttmcBaseUrl?: string;
  ttmcLoginUrl?: string;
  ttmcVerifyUrl?: string;
  ttmcPortalUrl?: string;
  ttmcLoginField?: 'email' | 'username' | 'both';
  ttmcApiKey?: string;
  allowedRoles?: string[];
  fallbackUsersRaw?: string;
  fetchImpl?: typeof fetch;
}

export class AuthError extends Error {
  statusCode: number;
  code: string;

  constructor(statusCode: number, code: string, message: string) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}

interface SessionPayload {
  user: AuthUser;
  iat: number;
  exp: number;
}

export function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        out[key] = decodeURIComponent(val);
      } catch {
        out[key] = val;
      }
    }
  }
  return out;
}

export function normalizeRoles(raw: unknown): string[] {
  const result = new Set<string>();
  const add = (val: unknown) => {
    if (Array.isArray(val)) {
      val.forEach(add);
      return;
    }
    if (typeof val === 'string') {
      for (const piece of val.split(',')) {
        const cleaned = piece.trim().toLowerCase();
        if (cleaned) result.add(cleaned);
      }
    } else if (val && typeof val === 'object') {
      const obj = val as Record<string, unknown>;
      if (typeof obj.name === 'string') add(obj.name);
      else if (typeof obj.role === 'string') add(obj.role);
      else if (typeof obj.slug === 'string') add(obj.slug);
    }
  };

  add(raw);
  return [...result];
}

export function isRoleAllowed(userRoles: string[], allowedRoles: string[]): boolean {
  if (allowedRoles.length === 0) return true;
  const allowSet = new Set(allowedRoles.map((r) => r.trim().toLowerCase()).filter(Boolean));
  if (allowSet.size === 0) return true;
  return userRoles.some((r) => allowSet.has(r.trim().toLowerCase()));
}

function asRecord(val: unknown): Record<string, unknown> | null {
  return val && typeof val === 'object' && !Array.isArray(val)
    ? (val as Record<string, unknown>)
    : null;
}

export function extractTokenFromTtmcPayload(payload: unknown): string | null {
  const root = asRecord(payload);
  if (!root) return null;
  const data = asRecord(root.data);
  const candidates = [
    root.token,
    root.access_token,
    root.accessToken,
    root.jwt,
    data?.token,
    data?.access_token,
    data?.accessToken,
    data?.jwt,
  ];
  for (const c of candidates) {
    if (typeof c === 'string' && c.trim().length > 0) return c.trim();
  }
  return null;
}

export function extractUserFromTtmcPayload(payload: unknown): AuthUser | null {
  const root = asRecord(payload);
  if (!root) return null;
  const data = asRecord(root.data);
  const userObj =
    asRecord(root.user) ??
    asRecord(data?.user) ??
    asRecord(root.profile) ??
    asRecord(data?.profile) ??
    (data && (data.id !== undefined || data.email || data.username || data.name) ? data : null) ??
    (root.id !== undefined || root.email || root.username || root.name ? root : null);

  if (!userObj) return null;

  const rawId = userObj.id ?? userObj._id ?? userObj.userId ?? userObj.email ?? userObj.username;
  if (rawId === undefined || rawId === null || String(rawId).trim() === '') return null;

  const email =
    typeof userObj.email === 'string' && userObj.email.trim() ? userObj.email.trim() : undefined;
  const nameCandidates = [
    userObj.name,
    userObj.fullName,
    userObj.full_name,
    userObj.displayName,
    userObj.display_name,
    userObj.username,
    email,
  ];
  const name =
    nameCandidates.find((v): v is string => typeof v === 'string' && v.trim().length > 0)?.trim() ??
    String(rawId);

  const roles = normalizeRoles([
    userObj.role,
    userObj.roles,
    userObj.user_role,
    userObj.userRole,
    userObj.permission,
    userObj.permissions,
    root.role,
    root.roles,
  ]);

  return {
    id: String(rawId),
    name,
    email,
    roles,
    source: 'ttmc',
  };
}

function parseFallbackUsers(
  raw: string | undefined
): Array<{ username: string; password: string; roles: string[] }> {
  if (!raw?.trim()) return [];
  const list: Array<{ username: string; password: string; roles: string[] }> = [];
  for (const entry of raw.split(',')) {
    const trimmed = entry.trim();
    if (!trimmed) continue;
    const parts = trimmed.split(':');
    if (parts.length < 2) continue;
    const username = parts[0].trim();
    const password = parts[1];
    const roles = parts[2] ? normalizeRoles(parts[2].replace(/\|/g, ',')) : ['admin'];
    if (username && password) {
      list.push({ username, password, roles });
    }
  }
  return list;
}

function timingSafeTextEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function buildAuthConfigFromEnv(isProductionServer: boolean): AuthServiceConfig {
  const authReqEnv = process.env.AUTH_REQUIRED?.trim().toLowerCase();
  const authRequired =
    authReqEnv !== undefined && authReqEnv !== ''
      ? authReqEnv === 'true' || authReqEnv === '1'
      : isProductionServer;

  const baseUrl = process.env.TTMC_AUTH_BASE_URL?.trim().replace(/\/+$/, '') || undefined;
  const loginUrl =
    process.env.TTMC_LOGIN_URL?.trim() || (baseUrl ? `${baseUrl}/api/auth/login` : undefined);
  const verifyUrl =
    process.env.TTMC_VERIFY_URL?.trim() || (baseUrl ? `${baseUrl}/api/auth/me` : undefined);
  const portalUrl = process.env.TTMC_PORTAL_URL?.trim() || baseUrl;

  const loginFieldRaw = process.env.TTMC_LOGIN_FIELD?.trim().toLowerCase();
  const ttmcLoginField: 'email' | 'username' | 'both' =
    loginFieldRaw === 'username' || loginFieldRaw === 'both' ? loginFieldRaw : 'email';

  const allowedRoles = normalizeRoles(process.env.TTMC_ALLOWED_ROLES ?? '');

  return {
    authRequired,
    sessionSecret: process.env.SESSION_SECRET?.trim() || undefined,
    sessionTtlHours: Math.max(1, Number(process.env.SESSION_TTL_HOURS) || 24),
    ttmcBaseUrl: baseUrl,
    ttmcLoginUrl: loginUrl,
    ttmcVerifyUrl: verifyUrl,
    ttmcPortalUrl: portalUrl,
    ttmcLoginField,
    ttmcApiKey: process.env.TTMC_API_KEY?.trim() || undefined,
    allowedRoles,
    fallbackUsersRaw: process.env.STUDIO_FALLBACK_USERS,
  };
}

export class AuthService {
  private readonly config: AuthServiceConfig;
  private readonly secret: string;
  private readonly ttlSec: number;
  private readonly allowedRoles: string[];
  private readonly fallbackUsers: Array<{ username: string; password: string; roles: string[] }>;
  private readonly fetchFn: typeof fetch;

  constructor(config: AuthServiceConfig) {
    this.config = config;
    this.ttlSec = Math.max(3600, Math.round((config.sessionTtlHours ?? 24) * 3600));
    this.allowedRoles = normalizeRoles(config.allowedRoles ?? []);
    this.fallbackUsers = parseFallbackUsers(config.fallbackUsersRaw);
    this.fetchFn = config.fetchImpl ?? fetch;

    if (config.sessionSecret && config.sessionSecret.length >= 16) {
      this.secret = config.sessionSecret;
    } else {
      this.secret = crypto.randomBytes(32).toString('hex');
      if (config.authRequired) {
        // eslint-disable-next-line no-console
        console.warn(
          '[FORM Studio Auth] SESSION_SECRET is not set — using an ephemeral key (sessions will reset on restart).'
        );
      }
    }
  }

  isAuthRequired(): boolean {
    return this.config.authRequired;
  }

  isTtmcConfigured(): boolean {
    return Boolean(this.config.ttmcLoginUrl || this.config.ttmcVerifyUrl);
  }

  private signValue(encodedPayload: string): string {
    return crypto.createHmac('sha256', this.secret).update(encodedPayload).digest('base64url');
  }

  createSessionToken(user: AuthUser): string {
    const now = Math.floor(Date.now() / 1000);
    const payload: SessionPayload = {
      user,
      iat: now,
      exp: now + this.ttlSec,
    };
    const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    const sig = this.signValue(encoded);
    return `${encoded}.${sig}`;
  }

  verifySessionToken(token: string | undefined): AuthUser | null {
    if (!token) return null;
    const parts = token.split('.');
    if (parts.length !== 2) return null;
    const [encoded, sig] = parts;
    if (!encoded || !sig) return null;

    const expectedSig = this.signValue(encoded);
    const bufA = Buffer.from(sig, 'utf8');
    const bufB = Buffer.from(expectedSig, 'utf8');
    if (bufA.length !== bufB.length || !crypto.timingSafeEqual(bufA, bufB)) {
      return null;
    }

    try {
      const payload = JSON.parse(
        Buffer.from(encoded, 'base64url').toString('utf8')
      ) as SessionPayload;
      const now = Math.floor(Date.now() / 1000);
      if (!payload?.user?.id || typeof payload.exp !== 'number' || payload.exp <= now) {
        return null;
      }
      if (!isRoleAllowed(payload.user.roles ?? [], this.allowedRoles)) {
        return null;
      }
      return payload.user;
    } catch {
      return null;
    }
  }

  getUserFromRequest(req: IncomingMessage): AuthUser | null {
    const cookies = parseCookies(req.headers.cookie);
    return this.verifySessionToken(cookies[SESSION_COOKIE_NAME]);
  }

  getSessionStatus(req: IncomingMessage): AuthSessionStatus {
    const user = this.config.authRequired ? this.getUserFromRequest(req) : null;
    return {
      authRequired: this.config.authRequired,
      authenticated: !this.config.authRequired || Boolean(user),
      user,
      ttmcConfigured: this.isTtmcConfigured(),
      portalUrl: this.config.ttmcPortalUrl,
      allowedRoles: this.allowedRoles,
    };
  }

  buildSetSessionCookieHeader(req: IncomingMessage, user: AuthUser): string {
    const token = this.createSessionToken(user);
    const proto = String(req.headers['x-forwarded-proto'] ?? '').toLowerCase();
    const isHttps = proto === 'https' || Boolean((req.socket as { encrypted?: boolean })?.encrypted);
    const parts = [
      `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
      'HttpOnly',
      'Path=/',
      'SameSite=Lax',
      `Max-Age=${this.ttlSec}`,
    ];
    if (isHttps) parts.push('Secure');
    return parts.join('; ');
  }

  buildClearSessionCookieHeader(req: IncomingMessage): string {
    const proto = String(req.headers['x-forwarded-proto'] ?? '').toLowerCase();
    const isHttps = proto === 'https' || Boolean((req.socket as { encrypted?: boolean })?.encrypted);
    const parts = [
      `${SESSION_COOKIE_NAME}=`,
      'HttpOnly',
      'Path=/',
      'SameSite=Lax',
      'Max-Age=0',
    ];
    if (isHttps) parts.push('Secure');
    return parts.join('; ');
  }

  private assertRoleAllowed(user: AuthUser): AuthUser {
    if (!isRoleAllowed(user.roles, this.allowedRoles)) {
      const roleText = user.roles.length > 0 ? user.roles.join(', ') : 'ไม่ระบุ Role';
      throw new AuthError(
        403,
        'role_denied',
        `บัญชี "${user.name}" (${roleText}) ไม่มีสิทธิ์เข้าใช้งาน FORM Studio (อนุญาตเฉพาะ: ${this.allowedRoles.join(', ')})`
      );
    }
    return user;
  }

  private buildTtmcHeaders(bearerToken?: string): Record<string, string> {
    const headers: Record<string, string> = {
      Accept: 'application/json',
      'Content-Type': 'application/json',
    };
    if (bearerToken) {
      headers.Authorization = `Bearer ${bearerToken}`;
    }
    if (this.config.ttmcApiKey) {
      headers['X-API-Key'] = this.config.ttmcApiKey;
    }
    return headers;
  }

  async verifyTtmcToken(token: string): Promise<AuthUser> {
    const cleaned = token.trim().replace(/^Bearer\s+/i, '');
    if (!cleaned) {
      throw new AuthError(400, 'missing_token', 'ไม่พบ Token สำหรับยืนยันตัวตนจาก TTMC');
    }
    if (!this.config.ttmcVerifyUrl) {
      throw new AuthError(
        503,
        'ttmc_not_configured',
        'ยังไม่ได้ตั้งค่า TTMC_AUTH_BASE_URL หรือ TTMC_VERIFY_URL บนเซิร์ฟเวอร์'
      );
    }

    let res: Response;
    try {
      res = await this.fetchFn(this.config.ttmcVerifyUrl, {
        method: 'GET',
        headers: this.buildTtmcHeaders(cleaned),
      });
    } catch (err) {
      throw new AuthError(
        502,
        'ttmc_unreachable',
        `ไม่สามารถเชื่อมต่อระบบยืนยันตัวตน TTMC ได้: ${(err as Error).message}`
      );
    }

    if (!res.ok) {
      throw new AuthError(
        401,
        'sso_invalid',
        'ลิงก์ SSO หรือ Token จาก TTMC ไม่ถูกต้องหรือหมดอายุแล้ว กรุณาเข้าสู่ระบบใหม่'
      );
    }

    const payload = (await res.json().catch(() => null)) as unknown;
    const user = extractUserFromTtmcPayload(payload);
    if (!user) {
      throw new AuthError(
        502,
        'ttmc_invalid_payload',
        'รูปแบบข้อมูลผู้ใช้จาก TTMC API ไม่ถูกต้อง (ไม่พบ id / name / email)'
      );
    }
    return this.assertRoleAllowed(user);
  }

  async loginWithCredentials(identifier: string, password: string): Promise<AuthUser> {
    const idClean = identifier.trim();
    if (!idClean || !password) {
      throw new AuthError(400, 'missing_credentials', 'กรุณากรอกอีเมล/ชื่อผู้ใช้ และรหัสผ่าน');
    }

    // 1. Primary path: Authenticate directly against TTMC Login API
    if (this.config.ttmcLoginUrl) {
      const field = this.config.ttmcLoginField ?? 'email';
      const bodyPayload =
        field === 'both'
          ? { email: idClean, username: idClean, password }
          : field === 'username'
            ? { username: idClean, password }
            : { email: idClean, password };

      let res: Response;
      try {
        res = await this.fetchFn(this.config.ttmcLoginUrl, {
          method: 'POST',
          headers: this.buildTtmcHeaders(),
          body: JSON.stringify(bodyPayload),
        });
      } catch (err) {
        throw new AuthError(
          502,
          'ttmc_unreachable',
          `ไม่สามารถเชื่อมต่อระบบล็อกอิน TTMC ได้: ${(err as Error).message}`
        );
      }

      const payload = (await res.json().catch(() => null)) as Record<string, unknown> | null;
      if (!res.ok) {
        const apiMsg =
          typeof payload?.message === 'string'
            ? payload.message
            : typeof payload?.error === 'string'
              ? payload.error
              : 'อีเมล/ชื่อผู้ใช้ หรือรหัสผ่าน TTMC ไม่ถูกต้อง';
        throw new AuthError(401, 'invalid_credentials', apiMsg);
      }

      let user = extractUserFromTtmcPayload(payload);
      const token = extractTokenFromTtmcPayload(payload);

      // If login returned a token without embedded user/roles, fetch profile from TTMC_VERIFY_URL
      if ((!user || (this.allowedRoles.length > 0 && user.roles.length === 0)) && token && this.config.ttmcVerifyUrl) {
        user = await this.verifyTtmcToken(token);
      }

      if (!user) {
        throw new AuthError(
          502,
          'ttmc_invalid_payload',
          'ล็อกอิน TTMC สำเร็จแต่ไม่ได้รับข้อมูลผู้ใช้ (กรุณาตั้งค่า TTMC_VERIFY_URL เพิ่มเติม)'
        );
      }
      return this.assertRoleAllowed(user);
    }

    // 2. Fallback local users (only when TTMC API is not configured yet)
    if (this.fallbackUsers.length > 0) {
      const matched = this.fallbackUsers.find(
        (u) =>
          u.username.toLowerCase() === idClean.toLowerCase() &&
          timingSafeTextEqual(u.password, password)
      );
      if (!matched) {
        throw new AuthError(401, 'invalid_credentials', 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง');
      }
      const user: AuthUser = {
        id: `local-${matched.username.toLowerCase()}`,
        name: matched.username,
        roles: matched.roles,
        source: 'local',
      };
      return this.assertRoleAllowed(user);
    }

    throw new AuthError(
      503,
      'auth_not_configured',
      'ยังไม่ได้ตั้งค่า TTMC_AUTH_BASE_URL (หรือ STUDIO_FALLBACK_USERS) ใน Environment Variables บน Plesk'
    );
  }
}
