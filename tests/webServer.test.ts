import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import type http from 'node:http';
import { AuthService, resolveTtmcProtocol } from '../electron/authService';
import { createWebAppServer } from '../electron/webServer';

describe('production webServer + TTMC Auth & SSO (Plesk Node.js)', () => {
  let server: http.Server;
  let baseUrl: string;

  beforeAll(async () => {
    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();

      if (url === 'https://ttmc.mock/api/auth/login') {
        const body = JSON.parse(String(init?.body ?? '{}')) as {
          email?: string;
          password?: string;
        };
        if (body.email === 'admin@formttm.com' && body.password === 'secret123') {
          return new Response(
            JSON.stringify({
              token: 'ttmc-jwt-admin',
              user: { id: 1, name: 'Admin TTM', email: 'admin@formttm.com', role: 'admin' },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        if (body.email === 'guest@formttm.com' && body.password === 'guest123') {
          return new Response(
            JSON.stringify({
              user: { id: 2, name: 'General Member', email: 'guest@formttm.com', role: 'member' },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response(JSON.stringify({ message: 'Invalid credentials' }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      if (url === 'https://ttmc.mock/api/auth/me') {
        const headers = (init?.headers ?? {}) as Record<string, string>;
        const auth = headers.Authorization ?? headers.authorization ?? '';
        if (auth === 'Bearer sso-staff-token') {
          return new Response(
            JSON.stringify({
              data: { id: 9, fullName: 'Staff Creator', email: 'staff@formttm.com', roles: ['staff'] },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response(JSON.stringify({ error: 'Unauthorized' }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      return new Response('Not found', { status: 404 });
    };

    const authService = new AuthService({
      authRequired: true,
      sessionSecret: 'test-super-secret-signing-key-32bytes!',
      ttmcBaseUrl: 'https://ttmc.mock',
      ttmcLoginUrl: 'https://ttmc.mock/api/auth/login',
      ttmcVerifyUrl: 'https://ttmc.mock/api/auth/me',
      allowedRoles: ['admin', 'staff', 'creator'],
      fetchImpl: mockFetch,
    });

    const projectRoot = path.resolve(__dirname, '..');
    server = createWebAppServer(projectRoot, { authService });
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('serves built SPA index.html, public health/auth status, and blocks unauthenticated API calls with 401', async () => {
    const htmlRes = await fetch(`${baseUrl}/`);
    expect(htmlRes.status).toBe(200);
    expect(await htmlRes.text()).toContain('FORM Studio');

    const healthRes = await fetch(`${baseUrl}/api/health`);
    expect(healthRes.status).toBe(200);
    const health = (await healthRes.json()) as { ok: boolean; authRequired: boolean };
    expect(health.ok).toBe(true);
    expect(health.authRequired).toBe(true);

    const meRes = await fetch(`${baseUrl}/api/auth/me`);
    expect(meRes.status).toBe(200);
    const me = (await meRes.json()) as { authRequired: boolean; authenticated: boolean };
    expect(me.authRequired).toBe(true);
    expect(me.authenticated).toBe(false);

    // Protected APIs must reject unauthenticated callers
    const protectedRes = await fetch(`${baseUrl}/api/ai/settings`);
    expect(protectedRes.status).toBe(401);
  });

  it('rejects disallowed TTMC roles (403) and allows authorized TTMC login with signed HttpOnly cookie', async () => {
    // Disallowed role ('member')
    const deniedRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: 'guest@formttm.com', password: 'guest123' }),
    });
    expect(deniedRes.status).toBe(403);

    // Authorized role ('admin')
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: 'admin@formttm.com', password: 'secret123' }),
    });
    expect(loginRes.status).toBe(200);
    const setCookie = loginRes.headers.get('set-cookie') ?? '';
    expect(setCookie).toContain('form_studio_session=');
    expect(setCookie).toContain('HttpOnly');
    const cookiePair = setCookie.split(';')[0];

    // Authenticated session can access protected read endpoints, while POST /api/ai/settings remains locked (403)
    const getSettings = await fetch(`${baseUrl}/api/ai/settings`, {
      headers: { Cookie: cookiePair },
    });
    expect(getSettings.status).toBe(200);
    const settings = (await getSettings.json()) as { readOnlyOnServer?: boolean };
    expect(settings.readOnlyOnServer).toBe(true);

    const postSettings = await fetch(`${baseUrl}/api/ai/settings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookiePair },
      body: JSON.stringify({ apiKey: 'should-not-save' }),
    });
    expect(postSettings.status).toBe(403);

    // LFI protection still blocks paths outside uploadDir even when authenticated
    const lfiRes = await fetch(`${baseUrl}/api/project/resolve-load`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookiePair },
      body: JSON.stringify({
        data: {
          version: 1,
          name: 'LfiTest',
          aspect: '9:16',
          resolution: '1080p',
          fitMode: 'crop',
          fps: 30,
          transition: 'cut',
          transitionDurationSec: 0.5,
          clips: [
            {
              id: 'c1',
              assetId: 'a1',
              path: path.resolve(__dirname, '..', 'package.json'),
              name: 'package.json',
              kind: 'video',
              sourceDurationSec: 5,
              trimStartSec: 0,
              durationSec: 5,
              width: 1080,
              height: 1920,
              fps: 30,
              hasAudio: false,
              mediaUrl: '',
            },
          ],
          subtitles: [],
          overlays: [],
          bgm: null,
        },
      }),
    });
    expect(lfiRes.status).toBe(200);
    const lfiBody = (await lfiRes.json()) as { data: { clips: unknown[] }; missingFiles: string[] };
    expect(lfiBody.data.clips).toHaveLength(0);
    expect(lfiBody.missingFiles).toHaveLength(1);
  });

  it('supports TTMC SSO redirect (/api/auth/sso?token=...) and logout', async () => {
    const ssoRes = await fetch(`${baseUrl}/api/auth/sso?token=sso-staff-token`, {
      redirect: 'manual',
    });
    expect(ssoRes.status).toBe(302);
    expect(ssoRes.headers.get('location')).toBe('/');
    const cookiePair = (ssoRes.headers.get('set-cookie') ?? '').split(';')[0];
    expect(cookiePair).toContain('form_studio_session=');

    const meRes = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Cookie: cookiePair },
    });
    const me = (await meRes.json()) as { authenticated: boolean; user?: { name: string; roles: string[] } };
    expect(me.authenticated).toBe(true);
    expect(me.user?.name).toBe('Staff Creator');
    expect(me.user?.roles).toContain('staff');

    const logoutRes = await fetch(`${baseUrl}/api/auth/logout`, {
      method: 'POST',
      headers: { Cookie: cookiePair },
    });
    expect(logoutRes.status).toBe(200);
    expect(logoutRes.headers.get('set-cookie') ?? '').toContain('Max-Age=0');
  });
});

describe('TTMC POST /api RPC protocol (www.form-ttm.com) + Form POST SSO', () => {
  let server: http.Server;
  let baseUrl: string;

  beforeAll(async () => {
    const mockTtmcFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url !== 'https://www.form-ttm.com/api') {
        return new Response('Not found', { status: 404 });
      }
      const body = JSON.parse(String(init?.body ?? '{}')) as {
        action?: string;
        username?: string;
        password?: string;
        token?: string;
      };
      const headers = (init?.headers ?? {}) as Record<string, string>;
      const auth = headers.Authorization ?? headers.authorization ?? '';

      if (body.action === 'admin/authenticate') {
        if (body.username === 'admin' && body.password === 'ttmc-pass') {
          return new Response(
            JSON.stringify({
              ok: true,
              authenticated: true,
              token: 'ttmc-live-session-admin',
              user: {
                id: 1,
                username: 'admin',
                fullName: 'ผู้ดูแลระบบ FORM TTM',
                role: 'admin',
                email: 'admin@form-ttm.com',
                permissions: '*',
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        if (body.username === 'customer1' && body.password === 'cust-pass') {
          return new Response(
            JSON.stringify({
              ok: true,
              authenticated: true,
              token: 'ttmc-live-session-customer',
              user: {
                id: 88,
                username: 'customer1',
                fullName: 'ลูกค้าทั่วไป',
                role: 'customer',
                permissions: '{"bookings":["read"]}',
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        if (body.username === 'suspended_staff' && body.password === 'pass') {
          return new Response(
            JSON.stringify({
              ok: false,
              message: 'บัญชีผู้ใช้งานนี้ถูกระงับการใช้งาน กรุณาติดต่อผู้ดูแลระบบ',
            }),
            { status: 403, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response(
          JSON.stringify({ ok: false, message: 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง' }),
          { status: 401, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (body.action === 'admin/getMyProfile') {
        if (auth === 'Bearer ttmc-admin-session-token' && body.token === 'ttmc-admin-session-token') {
          return new Response(
            JSON.stringify({
              ok: true,
              user: {
                id: 5,
                username: 'staff01',
                fullName: 'พนักงานคลินิก 01',
                role: 'staff',
                email: 'staff01@form-ttm.com',
                permissions: '{"bookings":["read","write"],"customers":["read"]}',
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response(
          JSON.stringify({ ok: false, message: 'สิทธิ์ไม่ถูกต้อง กรุณาเข้าสู่ระบบใหม่อีกครั้ง' }),
          { status: 401, headers: { 'Content-Type': 'application/json' } }
        );
      }

      return new Response(JSON.stringify({ ok: false, message: 'Unknown action' }), { status: 400 });
    };

    const authService = new AuthService({
      authRequired: true,
      sessionSecret: 'test-ttmc-rpc-secret-signing-key-32bytes!',
      // No ttmcProtocol/ttmcLoginUrl/ttmcVerifyUrl specified: auto-detects ttmc-rpc for form-ttm.com!
      ttmcBaseUrl: 'https://www.form-ttm.com',
      allowedRoles: ['admin', 'staff', 'cashier', 'doctor'],
      fetchImpl: mockTtmcFetch,
    });

    const projectRoot = path.resolve(__dirname, '..');
    server = createWebAppServer(projectRoot, { authService });
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('auto-detects ttmc-rpc protocol for form-ttm.com and /api endpoints, preserving rest elsewhere', () => {
    expect(resolveTtmcProtocol(undefined, 'https://www.form-ttm.com')).toBe('ttmc-rpc');
    expect(resolveTtmcProtocol(undefined, 'https://other.site', 'https://other.site/api')).toBe(
      'ttmc-rpc'
    );
    expect(resolveTtmcProtocol('rest', 'https://www.form-ttm.com')).toBe('rest');
    expect(resolveTtmcProtocol(undefined, 'https://other.site')).toBe('rest');
  });

  it('authenticates via POST /api admin/authenticate, excludes permissions from roles, and blocks customer/suspended accounts', async () => {
    const statusRes = await fetch(`${baseUrl}/api/auth/me`);
    const status = (await statusRes.json()) as { portalUrl?: string; ttmcConfigured?: boolean };
    expect(status.ttmcConfigured).toBe(true);
    expect(status.portalUrl).toBe('https://www.form-ttm.com/admin.html');

    // Customer account must be rejected with 403 role_denied
    const custRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: 'customer1', password: 'cust-pass' }),
    });
    expect(custRes.status).toBe(403);

    // Suspended account must be rejected with 403 account_suspended
    const suspRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: 'suspended_staff', password: 'pass' }),
    });
    expect(suspRes.status).toBe(403);

    // Admin login succeeds and roles contains ONLY ['admin'] (not '*')
    const adminRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: 'admin', password: 'ttmc-pass' }),
    });
    expect(adminRes.status).toBe(200);
    const adminBody = (await adminRes.json()) as {
      authenticated: boolean;
      user: { name: string; roles: string[] };
    };
    expect(adminBody.authenticated).toBe(true);
    expect(adminBody.user.name).toBe('ผู้ดูแลระบบ FORM TTM');
    expect(adminBody.user.roles).toEqual(['admin']);
  });

  it('supports secure HTML form POST /api/auth/sso verifying via admin/getMyProfile without exposing token in URL', async () => {
    const formRes = await fetch(`${baseUrl}/api/auth/sso`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token: 'ttmc-admin-session-token' }).toString(),
      redirect: 'manual',
    });
    expect(formRes.status).toBe(302);
    expect(formRes.headers.get('location')).toBe('/');
    const cookiePair = (formRes.headers.get('set-cookie') ?? '').split(';')[0];
    expect(cookiePair).toContain('form_studio_session=');

    const meRes = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Cookie: cookiePair },
    });
    const me = (await meRes.json()) as {
      authenticated: boolean;
      user?: { name: string; roles: string[] };
    };
    expect(me.authenticated).toBe(true);
    expect(me.user?.name).toBe('พนักงานคลินิก 01');
    // JSON permissions string from TTMC must NOT pollute roles
    expect(me.user?.roles).toEqual(['staff']);

    // Invalid token on form POST redirects back to /?auth_error=sso_invalid
    const badFormRes = await fetch(`${baseUrl}/api/auth/sso`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token: 'expired-token' }).toString(),
      redirect: 'manual',
    });
    expect(badFormRes.status).toBe(302);
    expect(badFormRes.headers.get('location')).toContain('auth_error=sso_invalid');
  });
});
