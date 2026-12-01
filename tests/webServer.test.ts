import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import type http from 'node:http';
import { createWebAppServer } from '../electron/webServer';

describe('production webServer (Plesk Node.js)', () => {
  let server: http.Server;
  let baseUrl: string;

  beforeAll(async () => {
    const projectRoot = path.resolve(__dirname, '..');
    server = createWebAppServer(projectRoot);
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('serves built SPA index.html and health endpoint', async () => {
    const htmlRes = await fetch(`${baseUrl}/`);
    expect(htmlRes.status).toBe(200);
    const html = await htmlRes.text();
    expect(html).toContain('FORM Studio');

    const healthRes = await fetch(`${baseUrl}/api/health`);
    expect(healthRes.status).toBe(200);
    const health = (await healthRes.json()) as { ok: boolean; mode: string };
    expect(health.ok).toBe(true);
    expect(health.mode).toBe('production-web');
  });

  it('locks AI settings to read-only on production server and rejects POST /api/ai/settings', async () => {
    const getRes = await fetch(`${baseUrl}/api/ai/settings`);
    expect(getRes.status).toBe(200);
    const settings = (await getRes.json()) as { readOnlyOnServer?: boolean };
    expect(settings.readOnlyOnServer).toBe(true);

    const postRes = await fetch(`${baseUrl}/api/ai/settings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ apiKey: 'should-not-save' }),
    });
    expect(postRes.status).toBe(403);
  });

  it('blocks local file inclusion outside uploadDir in /api/project/resolve-load', async () => {
    const res = await fetch(`${baseUrl}/api/project/resolve-load`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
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
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      data: { clips: unknown[] };
      missingFiles: string[];
    };
    expect(body.data.clips).toHaveLength(0);
    expect(body.missingFiles).toHaveLength(1);
  });
});
