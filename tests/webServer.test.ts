import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AddressInfo } from 'node:net';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type http from 'node:http';
import { AuthService, resolveTtmcProtocol } from '../electron/authService';
import { getBinaryPaths } from '../electron/videoEngine';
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
          intro: {
            enabled: true,
            mode: 'card',
            template: 'clinic-opening',
            backgroundStyle: 'clinic-emerald',
            durationSec: 2.5,
            transitionOut: 'fade',
            transitionDurationSec: 0.6,
            kicker: 'FORM',
            headline: 'Test',
            subtitle: '',
            logoPath: path.resolve(__dirname, '..', 'package.json'),
            logoName: 'package.json',
          },
        },
      }),
    });
    expect(lfiRes.status).toBe(200);
    const lfiBody = (await lfiRes.json()) as {
      data: { clips: unknown[]; intro?: { logoPath?: string } | null };
      missingFiles: string[];
    };
    expect(lfiBody.data.clips).toHaveLength(0);
    expect(lfiBody.data.intro?.logoPath).toBeUndefined();
    expect(lfiBody.missingFiles).toHaveLength(2);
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

describe('multi-worker Plesk Passenger persistence (upload + export status + download across workers)', () => {
  it('uploads on Worker A, streams/polls status/downloads exported MP4 on Worker B without Export job not found', async () => {
    const sharedWorkDir = await fs.mkdtemp(path.join(os.tmpdir(), 'form-studio-multiworker-'));
    const projectRoot = path.resolve(__dirname, '..');
    const authA = new AuthService({ authRequired: false });
    const authB = new AuthService({ authRequired: false });

    const workerA = createWebAppServer(projectRoot, { authService: authA, workDir: sharedWorkDir });
    const workerB = createWebAppServer(projectRoot, { authService: authB, workDir: sharedWorkDir });

    await Promise.all([
      new Promise<void>((r) => workerA.listen(0, '127.0.0.1', () => r())),
      new Promise<void>((r) => workerB.listen(0, '127.0.0.1', () => r())),
    ]);

    const urlA = `http://127.0.0.1:${(workerA.address() as AddressInfo).port}`;
    const urlB = `http://127.0.0.1:${(workerB.address() as AddressInfo).port}`;

    try {
      // Generate a real tiny PNG via FFmpeg
      const pngPath = path.join(sharedWorkDir, 'sample.png');
      const { ffmpegPath } = getBinaryPaths();
      const gen = spawnSync(ffmpegPath, [
        '-hide_banner',
        '-y',
        '-f',
        'lavfi',
        '-i',
        'color=c=0x163832:s=360x640:d=1',
        '-frames:v',
        '1',
        pngPath,
      ]);
      expect(gen.status).toBe(0);
      const pngBytes = await fs.readFile(pngPath);

      // 1. Upload image to Worker A
      const uploadRes = await fetch(`${urlA}/api/media/upload`, {
        method: 'POST',
        headers: { 'x-file-name': encodeURIComponent('clinic_card.png') },
        body: pngBytes,
      });
      expect(uploadRes.status).toBe(200);
      const asset = (await uploadRes.json()) as {
        id: string;
        path: string;
        name: string;
        mediaUrl: string;
        width: number;
        height: number;
      };

      // 2. Stream uploaded asset from Worker B (cold RAM map!)
      const streamRes = await fetch(`${urlB}${asset.mediaUrl}`);
      expect(streamRes.status).toBe(200);
      expect((await streamRes.arrayBuffer()).byteLength).toBeGreaterThan(100);

      // 3. Start Export on Worker A
      const startRes = await fetch(`${urlA}/api/export/start`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileName: 'multiworker_test.mp4',
          clips: [
            {
              id: 'clip-1',
              assetId: asset.id,
              path: asset.path,
              name: asset.name,
              kind: 'image',
              sourceDurationSec: 4,
              trimStartSec: 0,
              durationSec: 1.0,
              width: asset.width,
              height: asset.height,
              fps: 30,
              hasAudio: false,
              mediaUrl: asset.mediaUrl,
            },
          ],
          aspect: '9:16',
          resolution: '720p',
          fitMode: 'crop',
          fps: 30,
          transition: 'cut',
          transitionDurationSec: 0.4,
          encodePreset: 'fast',
          subtitles: [],
          burnSubtitles: false,
          subtitleFontSize: 24,
          bgm: null,
        }),
      });
      expect(startRes.status).toBe(200);
      const { jobId } = (await startRes.json()) as { jobId: string };
      expect(jobId).toBeTruthy();

      // 4. Poll Export status EXCLUSIVELY on Worker B (must NEVER return 404 Export job not found!)
      let finalStatus: {
        status: string;
        result?: { downloadUrl: string; sizeBytes: number };
        error?: string;
      } | null = null;
      for (let i = 0; i < 80; i++) {
        const statusRes = await fetch(`${urlB}/api/export/status/${jobId}`);
        expect(statusRes.status).toBe(200);
        const body = (await statusRes.json()) as {
          status: string;
          result?: { downloadUrl: string; sizeBytes: number };
          error?: string;
        };
        if (body.status === 'done' || body.status === 'error') {
          finalStatus = body;
          break;
        }
        await new Promise((r) => setTimeout(r, 200));
      }
      expect(finalStatus?.status).toBe('done');
      expect(finalStatus?.result?.downloadUrl).toBe(`/api/export/download/${jobId}`);

      // 5. Download finished MP4 from Worker B
      const dlRes = await fetch(`${urlB}${finalStatus!.result!.downloadUrl}`);
      expect(dlRes.status).toBe(200);
      expect(dlRes.headers.get('content-disposition')).toContain('multiworker_test.mp4');
      expect((await dlRes.arrayBuffer()).byteLength).toBeGreaterThan(1000);
    } finally {
      await Promise.all([
        new Promise<void>((r) => workerA.close(() => r())),
        new Promise<void>((r) => workerB.close(() => r())),
      ]);
      await fs.rm(sharedWorkDir, { recursive: true, force: true }).catch(() => {});
    }
  }, 30000);

  it('accepts .m4a and .mp3 uploads on /api/media/upload-audio, streams correct audio Content-Type, and rejects non-audio files with 400', async () => {
    const workDir = await fs.mkdtemp(path.join(os.tmpdir(), 'form-studio-audio-upload-'));
    const projectRoot = path.resolve(__dirname, '..');
    const server = createWebAppServer(projectRoot, {
      authService: new AuthService({ authRequired: false }),
      workDir,
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

    try {
      const { ffmpegPath } = getBinaryPaths();
      const m4aPath = path.join(workDir, 'tone.m4a');
      const mp3Path = path.join(workDir, 'tone.mp3');

      const genM4a = spawnSync(ffmpegPath, [
        '-hide_banner',
        '-y',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=440:duration=1',
        '-c:a',
        'aac',
        m4aPath,
      ]);
      expect(genM4a.status).toBe(0);

      const genMp3 = spawnSync(ffmpegPath, [
        '-hide_banner',
        '-y',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=520:duration=1',
        '-c:a',
        'libmp3lame',
        mp3Path,
      ]);
      expect(genMp3.status).toBe(0);

      // Upload .m4a (uppercase extension like iPadOS Files / Voice Memos)
      const m4aRes = await fetch(`${url}/api/media/upload-audio`, {
        method: 'POST',
        headers: { 'x-file-name': encodeURIComponent('Clinic_BGM.M4A') },
        body: await fs.readFile(m4aPath),
      });
      expect(m4aRes.status).toBe(200);
      const m4aBody = (await m4aRes.json()) as {
        mediaUrl: string;
        durationSec: number;
        name: string;
      };
      expect(m4aBody.name).toBe('Clinic_BGM.M4A');
      expect(m4aBody.durationSec).toBeGreaterThan(0.5);

      const m4aStream = await fetch(`${url}${m4aBody.mediaUrl}`);
      expect(m4aStream.status).toBe(200);
      expect(m4aStream.headers.get('content-type')).toBe('audio/mp4');

      // Upload .mp3
      const mp3Res = await fetch(`${url}/api/media/upload-audio`, {
        method: 'POST',
        headers: { 'x-file-name': encodeURIComponent('Spa_Music.mp3') },
        body: await fs.readFile(mp3Path),
      });
      expect(mp3Res.status).toBe(200);
      const mp3Body = (await mp3Res.json()) as { mediaUrl: string; durationSec: number };
      expect(mp3Body.durationSec).toBeGreaterThan(0.5);

      const mp3Stream = await fetch(`${url}${mp3Body.mediaUrl}`);
      expect(mp3Stream.status).toBe(200);
      expect(mp3Stream.headers.get('content-type')).toBe('audio/mpeg');

      // Reject non-audio payload (e.g. accidental text/document selection on iPadOS)
      const badRes = await fetch(`${url}/api/media/upload-audio`, {
        method: 'POST',
        headers: { 'x-file-name': encodeURIComponent('notes.txt') },
        body: 'this is not audio data',
      });
      expect(badRes.status).toBe(400);
    } finally {
      await new Promise<void>((r) => server.close(() => r()));
      await fs.rm(workDir, { recursive: true, force: true }).catch(() => {});
    }
  }, 30000);

  it('runs AI music generation as multi-worker background job (Worker A start -> Worker B poll & stream) and serves content-hash cache hit', async () => {
    const sharedWorkDir = await fs.mkdtemp(path.join(os.tmpdir(), 'form-studio-ai-music-'));
    const projectRoot = path.resolve(__dirname, '..');
    const { ffmpegPath } = getBinaryPaths();

    let generateCalls = 0;
    const mockAiService = {
      generateMusicTrack: async (
        _request: unknown,
        outputDir: string
      ) => {
        generateCalls += 1;
        await fs.mkdir(outputDir, { recursive: true });
        const id = `gen-bgm-mock-${generateCalls}`;
        const outPath = path.join(outputDir, `${id}.mp3`);
        const gen = spawnSync(ffmpegPath, [
          '-hide_banner',
          '-y',
          '-f',
          'lavfi',
          '-i',
          'sine=frequency=440:duration=1',
          '-c:a',
          'libmp3lame',
          outPath,
        ]);
        if (gen.status !== 0) {
          throw new Error('Failed to generate mock MP3');
        }
        return {
          id,
          path: outPath,
          name: `AI Music ${generateCalls}.mp3`,
          mediaUrl: `/api/media/audio/${id}`,
          durationSec: 1.0,
          mimeType: 'audio/mpeg',
          cached: false,
          model: 'lyria-3.5',
        };
      },
    };

    const workerA = createWebAppServer(projectRoot, {
      authService: new AuthService({ authRequired: false }),
      workDir: sharedWorkDir,
      aiService: mockAiService as never,
    });
    const workerB = createWebAppServer(projectRoot, {
      authService: new AuthService({ authRequired: false }),
      workDir: sharedWorkDir,
      aiService: mockAiService as never,
    });

    await Promise.all([
      new Promise<void>((r) => workerA.listen(0, '127.0.0.1', () => r())),
      new Promise<void>((r) => workerB.listen(0, '127.0.0.1', () => r())),
    ]);

    const urlA = `http://127.0.0.1:${(workerA.address() as AddressInfo).port}`;
    const urlB = `http://127.0.0.1:${(workerB.address() as AddressInfo).port}`;

    try {
      const musicPayload = {
        prompt: 'Relaxing Thai herbal spa acoustic guitar instrumental',
        instrumental: true,
        targetDurationSec: 30,
      };

      // 1. Start music job on Worker A
      const startRes = await fetch(`${urlA}/api/ai/music/start`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(musicPayload),
      });
      expect(startRes.status).toBe(200);
      const startBody = (await startRes.json()) as { jobId: string; status: string };
      expect(startBody.jobId).toBeTruthy();

      // 2. Poll job status exclusively on Worker B until done
      let finalStatus: {
        status: string;
        result?: { mediaUrl: string; cached: boolean; durationSec: number };
        error?: string;
      } | null = null;
      for (let i = 0; i < 40; i++) {
        const statusRes = await fetch(`${urlB}/api/ai/music/status/${startBody.jobId}`);
        expect(statusRes.status).toBe(200);
        const body = (await statusRes.json()) as {
          status: string;
          result?: { mediaUrl: string; cached: boolean; durationSec: number };
          error?: string;
        };
        if (body.status === 'done' || body.status === 'error') {
          finalStatus = body;
          break;
        }
        await new Promise((r) => setTimeout(r, 100));
      }
      expect(finalStatus?.status).toBe('done');
      expect(finalStatus?.result?.mediaUrl).toContain('/api/media/stream/');
      expect(generateCalls).toBe(1);

      // 3. Stream generated MP3 from Worker B
      const streamRes = await fetch(`${urlB}${finalStatus!.result!.mediaUrl}`);
      expect(streamRes.status).toBe(200);
      expect(streamRes.headers.get('content-type')).toBe('audio/mpeg');
      expect((await streamRes.arrayBuffer()).byteLength).toBeGreaterThan(500);

      // 4. Re-request identical prompt on Worker B -> immediate cache hit without calling Lyria again
      const cachedRes = await fetch(`${urlB}/api/ai/music/start`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(musicPayload),
      });
      expect(cachedRes.status).toBe(200);
      const cachedBody = (await cachedRes.json()) as {
        status: string;
        result?: { cached: boolean; mediaUrl: string };
      };
      expect(cachedBody.status).toBe('done');
      expect(cachedBody.result?.cached).toBe(true);
      expect(generateCalls).toBe(1);
    } finally {
      await Promise.all([
        new Promise<void>((r) => workerA.close(() => r())),
        new Promise<void>((r) => workerB.close(() => r())),
      ]);
      await fs.rm(sharedWorkDir, { recursive: true, force: true }).catch(() => {});
    }
  }, 30000);
});
