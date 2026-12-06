import { describe, expect, it } from 'vitest';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { ExportRequest, ImageOverlay, TimelineClip } from '../shared/types';
import { createDefaultIntro, getIntroLayoutPlan } from '../shared/introUtils';
import { createDefaultOutro, getOutroLayoutPlan } from '../shared/outroUtils';
import {
  buildAtempoChain,
  buildAudioFadeFilter,
  buildFfmpegArgs,
  buildFfmpegSpawnEnv,
  buildVideoFadeFilter,
  escapeFilterPath,
  extractMergedAudioBase64,
  generateSrtContent,
  getBinaryPaths,
  probeAudioFile,
  probeMediaFile,
  renderPreviewSnapshot,
  renderProjectVideo,
  resolveOutputDimensions,
  resolveSubtitleFontName,
  resolveSubtitleFontsDir,
} from '../electron/videoEngine';

function execBin(bin: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { windowsHide: true });
    let stderr = '';
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
    });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`Binary exited ${code}: ${stderr.slice(-400)}`));
    });
  });
}

describe('videoEngine unit helpers', () => {
  it('resolves portrait and landscape dimensions as even integers', () => {
    expect(resolveOutputDimensions('9:16', '1080p')).toEqual({ width: 1080, height: 1920 });
    expect(resolveOutputDimensions('16:9', '720p')).toEqual({ width: 1280, height: 720 });
    expect(resolveOutputDimensions('1:1', '1080p')).toEqual({ width: 1080, height: 1080 });
    expect(resolveOutputDimensions('4:5', '1080p')).toEqual({ width: 1080, height: 1350 });
  });

  it('escapes Windows paths safely for FFmpeg libavfilter', () => {
    const escaped = escapeFilterPath('C:\\Users\\demo\\subtitles.srt');
    expect(escaped).toContain('C\\:/Users/demo/subtitles.srt');
  });

  it('generates sorted UTF-8 Thai SRT content', () => {
    const srt = generateSrtContent([
      { id: '2', startSec: 2.5, endSec: 5.0, text: 'ประโยคที่สอง' },
      { id: '1', startSec: 0.2, endSec: 2.0, text: 'สวัสดีครับ' },
    ]);
    expect(srt).toContain('1\n00:00:00,200 --> 00:00:02,000\nสวัสดีครับ');
    expect(srt).toContain('2\n00:00:02,500 --> 00:00:05,000\nประโยคที่สอง');
  });

  it('builds valid FFmpeg args for mixed video + still image + Thai subtitles + BGM', () => {
    const clips: TimelineClip[] = [
      {
        id: 'c1',
        assetId: 'a1',
        path: 'D:\\media\\clip1.mp4',
        name: 'clip1.mp4',
        kind: 'video',
        sourceDurationSec: 8,
        trimStartSec: 1,
        durationSec: 4,
        width: 1920,
        height: 1080,
        fps: 30,
        hasAudio: true,
        mediaUrl: 'ttm-media://asset/1',
      },
      {
        id: 'c2',
        assetId: 'a2',
        path: 'D:\\media\\photo.png',
        name: 'photo.png',
        kind: 'image',
        sourceDurationSec: 4,
        trimStartSec: 0,
        durationSec: 3,
        width: 1080,
        height: 1080,
        fps: 30,
        hasAudio: false,
        mediaUrl: 'ttm-media://asset/2',
      },
    ];

    const req: ExportRequest = {
      clips,
      aspect: '9:16',
      resolution: '1080p',
      fitMode: 'pad-blur',
      fps: 30,
      transition: 'fade',
      transitionDurationSec: 0.5,
      encodePreset: 'fast',
      subtitles: [{ id: 's1', startSec: 0, endSec: 2, text: 'ทดสอบภาษาไทย' }],
      burnSubtitles: true,
      subtitleFontSize: 24,
      bgm: {
        path: 'D:\\media\\bgm.mp3',
        name: 'bgm.mp3',
        volume: 0.3,
        duckSpeech: true,
        loop: true,
      },
      outputPath: 'D:\\media\\final.mp4',
    };

    const built = buildFfmpegArgs(req, 'C:\\temp\\subs.ass');
    expect(built.width).toBe(1080);
    expect(built.height).toBe(1920);
    expect(built.args).toContain('-nostdin');
    expect(built.args).toContain('-max_muxing_queue_size');
    expect(built.args).toContain('-loop');
    expect(built.args).toContain('-filter_complex');
    const filterComplex = built.args[built.args.indexOf('-filter_complex') + 1];
    expect(filterComplex).toContain('anullsrc=channel_layout=stereo:sample_rate=48000');
    expect(filterComplex).toContain('xfade=transition=fade');
    expect(filterComplex).toContain('sidechaincompress');
    expect(filterComplex).toContain("subtitles='C\\:/temp/subs.ass'");
  });

  it('refuses to overwrite any source input file', () => {
    const clip: TimelineClip = {
      id: 'c1',
      assetId: 'a1',
      path: 'D:\\media\\clip1.mp4',
      name: 'clip1.mp4',
      kind: 'video',
      sourceDurationSec: 5,
      trimStartSec: 0,
      durationSec: 5,
      width: 1280,
      height: 720,
      fps: 30,
      hasAudio: false,
      mediaUrl: 'ttm-media://asset/1',
    };

    expect(() =>
      buildFfmpegArgs(
        {
          clips: [clip],
          aspect: '16:9',
          resolution: '720p',
          fitMode: 'contain',
          fps: 30,
          transition: 'cut',
          transitionDurationSec: 0.5,
          encodePreset: 'fast',
          subtitles: [],
          burnSubtitles: false,
          subtitleFontSize: 24,
          bgm: null,
          outputPath: 'D:\\media\\clip1.mp4',
        },
        null
      )
    ).toThrow();
  });

  it('builds overlay filter steps with scaling, opacity, position, time window, and skips disabled overlays', () => {
    const clip: TimelineClip = {
      id: 'c1',
      assetId: 'a1',
      path: 'D:\\media\\clip1.mp4',
      name: 'clip1.mp4',
      kind: 'video',
      sourceDurationSec: 6,
      trimStartSec: 0,
      durationSec: 6,
      width: 1080,
      height: 1920,
      fps: 30,
      hasAudio: false,
      mediaUrl: 'ttm-media://asset/1',
    };

    const overlays: ImageOverlay[] = [
      {
        id: 'ov1',
        path: 'D:\\media\\logo.png',
        name: 'logo.png',
        mediaUrl: 'ttm-media://asset/logo',
        position: 'top-right',
        scale: 0.25,
        opacity: 0.8,
        marginPct: 5,
        customX: 50,
        customY: 50,
        startSec: 1,
        endSec: 5,
        enabled: true,
      },
      {
        id: 'ov2',
        path: 'D:\\media\\hidden.png',
        name: 'hidden.png',
        mediaUrl: 'ttm-media://asset/hidden',
        position: 'bottom-left',
        scale: 0.3,
        opacity: 1,
        marginPct: 4,
        customX: 10,
        customY: 90,
        startSec: null,
        endSec: null,
        enabled: false,
      },
    ];

    const built = buildFfmpegArgs(
      {
        clips: [clip],
        aspect: '9:16',
        resolution: '1080p',
        fitMode: 'crop',
        fps: 30,
        transition: 'cut',
        transitionDurationSec: 0.5,
        encodePreset: 'fast',
        subtitles: [],
        burnSubtitles: false,
        subtitleFontSize: 24,
        overlays,
        bgm: null,
        outputPath: 'D:\\media\\out_with_logo.mp4',
      },
      null
    );

    const filterComplex = built.args[built.args.indexOf('-filter_complex') + 1];
    expect(built.args).toContain(path.resolve('D:\\media\\logo.png'));
    expect(built.args).not.toContain(path.resolve('D:\\media\\hidden.png'));
    expect(filterComplex).toContain('[1:v]format=rgba,colorchannelmixer=aa=0.800,scale=270:-1[ov0]');
    expect(filterComplex).toContain(
      "[vbase][ov0]overlay=main_w-overlay_w-54:54:enable='between(t,1.000,5.000)':eof_action=repeat:format=auto,format=yuv420p[vcomp]"
    );
  });

  it('chains atempo safely for extreme speeds and applies per-clip + global speed and BGM startSec', () => {
    expect(buildAtempoChain(1)).toBe('');
    expect(buildAtempoChain(1.5)).toBe('atempo=1.5000');
    expect(buildAtempoChain(0.25)).toBe('atempo=0.5000,atempo=0.5000');
    expect(buildAtempoChain(4.0)).toBe('atempo=2.0000,atempo=2.0000');

    const clip: TimelineClip = {
      id: 'c-spd',
      assetId: 'a1',
      path: 'D:\\media\\clip1.mp4',
      name: 'clip1.mp4',
      kind: 'video',
      sourceDurationSec: 12,
      trimStartSec: 0,
      durationSec: 6,
      width: 1080,
      height: 1920,
      fps: 30,
      hasAudio: true,
      speed: 2,
      mediaUrl: 'ttm-media://asset/1',
    };

    const built = buildFfmpegArgs(
      {
        clips: [clip],
        aspect: '9:16',
        resolution: '720p',
        fitMode: 'crop',
        fps: 30,
        globalSpeed: 1.5, // effective 3.0x -> 6s / 3 = 2s
        transition: 'cut',
        transitionDurationSec: 0.5,
        encodePreset: 'fast',
        subtitles: [],
        burnSubtitles: false,
        subtitleFontSize: 24,
        bgm: {
          path: 'D:\\media\\song.mp3',
          name: 'song.mp3',
          startSec: 15,
          volume: 0.4,
          duckSpeech: false,
          loop: true,
        },
        outputPath: 'D:\\media\\fast_out.mp4',
      },
      null
    );

    expect(built.totalDurationSec).toBeCloseTo(2.0, 2);
    const filterComplex = built.args[built.args.indexOf('-filter_complex') + 1];
    expect(filterComplex).toContain('setpts=PTS/3.0000');
    expect(filterComplex).toContain('atempo=2.0000,atempo=1.5000');
    expect(filterComplex).toContain('atrim=start=15.000,asetpts=PTS-STARTPTS');
  });

  it('supports mixed per-clip transitions (cut + fadeblack + wipeleft) and per-clip volume', () => {
    const baseClip: TimelineClip = {
      id: 'c0',
      assetId: 'a0',
      path: 'D:\\media\\c0.mp4',
      name: 'c0.mp4',
      kind: 'video',
      sourceDurationSec: 10,
      trimStartSec: 0,
      durationSec: 4,
      width: 1080,
      height: 1920,
      fps: 30,
      hasAudio: true,
      volume: 1.5,
      mediaUrl: 'ttm-media://asset/0',
    };
    const clips: TimelineClip[] = [
      baseClip,
      { ...baseClip, id: 'c1', path: 'D:\\media\\c1.mp4', transitionIn: 'fadeblack', transitionDurationSec: 0.5, volume: 0.6 },
      { ...baseClip, id: 'c2', path: 'D:\\media\\c2.mp4', transitionIn: 'cut', volume: 1 },
      { ...baseClip, id: 'c3', path: 'D:\\media\\c3.mp4', transitionIn: 'wipeleft', transitionDurationSec: 0.6, volume: 1 },
    ];

    const built = buildFfmpegArgs(
      {
        clips,
        aspect: '9:16',
        resolution: '720p',
        fitMode: 'crop',
        fps: 30,
        transition: 'fade',
        transitionDurationSec: 0.5,
        encodePreset: 'fast',
        subtitles: [],
        burnSubtitles: false,
        subtitleFontSize: 24,
        bgm: null,
        outputPath: 'D:\\media\\mixed_trans.mp4',
      },
      null
    );

    // 4 + 4 - 0.5 + 4 - 0 + 4 - 0.6 = 14.9s
    expect(built.totalDurationSec).toBeCloseTo(14.9, 2);
    const fc = built.args[built.args.indexOf('-filter_complex') + 1];
    expect(fc).toContain('volume=1.50');
    expect(fc).toContain('volume=0.60');
    expect(fc).toContain('xfade=transition=fadeblack:duration=0.500:offset=3.500');
    expect(fc).toContain('[vx1][v2]concat=n=2:v=1:a=0,settb=AVTB[vx2]');
    expect(fc).toContain('xfade=transition=wipeleft:duration=0.600:offset=10.900');
  });

  it('applies loudnorm BEFORE afade (qsin) and wires video fade + Outro xfade + apad audio extension', () => {
    expect(buildAudioFadeFilter(10, 1.5, 2.5)).toBe(
      'afade=t=in:st=0:d=1.500:curve=qsin,afade=t=out:st=7.500:d=2.500:curve=qsin'
    );
    expect(buildVideoFadeFilter(10, 0.5, 1.0)).toBe('fade=t=in:st=0:d=0.500,fade=t=out:st=9.000:d=1.000');

    const clip: TimelineClip = {
      id: 'c-outro',
      assetId: 'a0',
      path: 'D:\\media\\main.mp4',
      name: 'main.mp4',
      kind: 'video',
      sourceDurationSec: 10,
      trimStartSec: 0,
      durationSec: 5,
      width: 1080,
      height: 1920,
      fps: 30,
      hasAudio: true,
      mediaUrl: 'ttm-media://asset/0',
    };

    const built = buildFfmpegArgs(
      {
        clips: [clip],
        aspect: '9:16',
        resolution: '720p',
        fitMode: 'crop',
        fps: 30,
        transition: 'cut',
        transitionDurationSec: 0.5,
        encodePreset: 'fast',
        subtitles: [],
        burnSubtitles: false,
        subtitleFontSize: 24,
        bgm: {
          path: 'D:\\media\\bgm.mp3',
          name: 'bgm.mp3',
          volume: 0.35,
          duckSpeech: true,
          loop: true,
          fadeInSec: 1.2,
          fadeOutSec: 2.4,
        },
        fades: {
          videoFadeInSec: 0.4,
          videoFadeOutSec: 0.8,
          clipAudioFadeInSec: 0.3,
          clipAudioFadeOutSec: 0.9,
        },
        outro: {
          ...createDefaultOutro('brand-clinic'),
          enabled: true,
          durationSec: 3.5,
          transitionIn: 'fade',
          transitionDurationSec: 0.5,
          logoPath: 'D:\\media\\clinic-logo.png',
        },
        outputPath: 'D:\\media\\final_outro.mp4',
      },
      null,
      'C:\\temp\\outro.ass'
    );

    // 5.0s clip + 3.5s outro - 0.5s xfade = 8.0s
    expect(built.totalDurationSec).toBeCloseTo(8.0, 2);
    const fc = built.args[built.args.indexOf('-filter_complex') + 1];
    expect(fc).toContain('[vmain][voutro]xfade=transition=fade:duration=0.500:offset=4.500');
    expect(fc).toContain("subtitles='C\\:/temp/outro.ass'");
    expect(fc).toContain('fade=t=in:st=0:d=0.400,fade=t=out:st=7.200:d=0.800');
    expect(fc).toContain('apad,atrim=duration=8.000');
    expect(fc).toContain('afade=t=in:st=0:d=1.200:curve=qsin,afade=t=out:st=5.600:d=2.400:curve=qsin');
    // Crucial audio engineering check: loudnorm MUST come BEFORE bgm afade=t=out
    expect(fc.indexOf('loudnorm=I=-14')).toBeLessThan(fc.indexOf('afade=t=out:st=5.600'));
    // Bundled Thai fontsdir must be passed so Linux servers without SSH render Thai cleanly
    expect(fc).toContain(':fontsdir=');
  });

  it('resolves bundled Sarabun Thai font directory and generates self-contained fontconfig XML', async () => {
    const fontsDir = resolveSubtitleFontsDir();
    expect(fontsDir).not.toBeNull();
    expect(resolveSubtitleFontName()).toBe('Sarabun');

    const env = buildFfmpegSpawnEnv();
    expect(env.FONTCONFIG_FILE).toBeTruthy();
    const confXml = await fs.readFile(env.FONTCONFIG_FILE!, 'utf8');
    expect(confXml).toContain('<family>Sarabun</family>');
    expect(confXml).toContain('binding="strong"');
  });
});

describe('videoEngine real FFmpeg integration', () => {
  it('renders mixed synthetic video + still image into 9:16 vertical MP4 with Thai subtitles', async () => {
    const { ffmpegPath } = getBinaryPaths();
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'thai-edit-test-'));

    try {
      const videoIn = path.join(tmpDir, 'sample_landscape.mp4');
      const imageIn = path.join(tmpDir, 'sample_card.png');
      const logoIn = path.join(tmpDir, 'brand_logo.png');
      const outVideo = path.join(tmpDir, 'rendered_vertical.mp4');

      // Generate 2s 640x360 video with audio tone
      await execBin(ffmpegPath, [
        '-hide_banner',
        '-y',
        '-f',
        'lavfi',
        '-i',
        'color=c=navy:s=640x360:r=30:d=2',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=440:sample_rate=48000:duration=2',
        '-c:v',
        'libx264',
        '-pix_fmt',
        'yuv420p',
        '-c:a',
        'aac',
        videoIn,
      ]);

      // Generate 800x600 PNG still image
      await execBin(ffmpegPath, [
        '-hide_banner',
        '-y',
        '-f',
        'lavfi',
        '-i',
        'color=c=crimson:s=800x600:d=1',
        '-frames:v',
        '1',
        imageIn,
      ]);

      // Generate 240x120 RGBA PNG logo overlay
      await execBin(ffmpegPath, [
        '-hide_banner',
        '-y',
        '-f',
        'lavfi',
        '-i',
        'color=c=gold@0.95:s=240x120:d=1,format=rgba',
        '-frames:v',
        '1',
        logoIn,
      ]);

      const logoOverlays: ImageOverlay[] = [
        {
          id: 'ov-test',
          path: logoIn,
          name: 'brand_logo.png',
          mediaUrl: 'ttm-media://asset/logo',
          position: 'top-right',
          scale: 0.28,
          opacity: 0.85,
          marginPct: 4,
          customX: 50,
          customY: 50,
          startSec: null,
          endSec: null,
          enabled: true,
        },
      ];

      const probedVideo = await probeMediaFile(videoIn);
      const probedImage = await probeMediaFile(imageIn);

      expect(probedVideo.kind).toBe('video');
      expect(probedVideo.hasAudio).toBe(true);
      expect(probedImage.kind).toBe('image');
      expect(probedImage.hasAudio).toBe(false);

      const clips: TimelineClip[] = [
        {
          id: 't1',
          assetId: probedVideo.id,
          path: probedVideo.path,
          name: probedVideo.name,
          kind: 'video',
          sourceDurationSec: probedVideo.durationSec,
          trimStartSec: 0,
          durationSec: 1.8,
          width: probedVideo.width,
          height: probedVideo.height,
          fps: probedVideo.fps,
          hasAudio: probedVideo.hasAudio,
          mediaUrl: probedVideo.mediaUrl,
        },
        {
          id: 't2',
          assetId: probedImage.id,
          path: probedImage.path,
          name: probedImage.name,
          kind: 'image',
          sourceDurationSec: probedImage.durationSec,
          trimStartSec: 0,
          durationSec: 1.5,
          width: probedImage.width,
          height: probedImage.height,
          fps: 30,
          hasAudio: false,
          mediaUrl: probedImage.mediaUrl,
        },
      ];

      const result = await renderProjectVideo({
        clips,
        aspect: '9:16',
        resolution: '720p',
        fitMode: 'pad-blur',
        fps: 30,
        transition: 'fade',
        transitionDurationSec: 0.4,
        encodePreset: 'fast',
        subtitles: [{ id: 's1', startSec: 0.2, endSec: 2.2, text: 'ทดสอบการเรนเดอร์ภาษาไทย' }],
        burnSubtitles: true,
        subtitleFontSize: 24,
        overlays: logoOverlays,
        bgm: null,
        outputPath: outVideo,
      });

      expect(result.width).toBe(720);
      expect(result.height).toBe(1280);
      expect(result.sizeBytes).toBeGreaterThan(1000);

      const probedOut = await probeMediaFile(outVideo);
      expect(probedOut.width).toBe(720);
      expect(probedOut.height).toBe(1280);
      expect(probedOut.orientation).toBe('portrait');
      expect(probedOut.hasAudio).toBe(true);
      expect(probedOut.durationSec).toBeGreaterThan(2.0);

      const snapshot = await renderPreviewSnapshot({
        clips,
        aspect: '9:16',
        resolution: '720p',
        fitMode: 'pad-blur',
        transition: 'fade',
        transitionDurationSec: 0.4,
        subtitles: [
          {
            id: 's-snap',
            startSec: 0,
            endSec: 3,
            text: 'วันนี้เราจะมารีวิวการใช้งานโปรแกรมตัดต่อวิดีโอภาษาไทยให้ดูกันแบบชัดๆครับ',
          },
        ],
        burnSubtitles: true,
        subtitleFontSize: 24,
        overlays: logoOverlays,
        timeSec: 1.0,
      });
      expect(snapshot.width).toBe(720);
      expect(snapshot.height).toBe(1280);
      expect(snapshot.dataUrl.startsWith('data:image/jpeg;base64,')).toBe(true);

      // Test speed + BGM startSec + probeAudioFile with real FFmpeg
      const bgmPath = path.join(tmpDir, 'bgm_tone.mp3');
      const speedOut = path.join(tmpDir, 'speed_bgm_out.mp4');
      await execBin(ffmpegPath, [
        '-hide_banner',
        '-y',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=523:sample_rate=48000:duration=4',
        '-c:a',
        'libmp3lame',
        '-b:a',
        '128k',
        bgmPath,
      ]);

      const probedAudio = await probeAudioFile(bgmPath);
      expect(probedAudio.durationSec).toBeGreaterThan(3.5);

      const speedResult = await renderProjectVideo({
        clips: [{ ...clips[0], durationSec: 2.0, speed: 2.0 }],
        aspect: '9:16',
        resolution: '720p',
        fitMode: 'crop',
        fps: 30,
        globalSpeed: 1,
        transition: 'cut',
        transitionDurationSec: 0.4,
        encodePreset: 'fast',
        subtitles: [],
        burnSubtitles: false,
        subtitleFontSize: 24,
        bgm: {
          path: bgmPath,
          name: 'bgm_tone.mp3',
          startSec: 1.5,
          volume: 0.35,
          duckSpeech: true,
          loop: true,
        },
        outputPath: speedOut,
      });

      expect(speedResult.durationSec).toBeCloseTo(1.0, 1);
      const probedSpeed = await probeMediaFile(speedOut);
      expect(probedSpeed.durationSec).toBeGreaterThan(0.7);
      expect(probedSpeed.durationSec).toBeLessThan(1.4);
      expect(probedSpeed.hasAudio).toBe(true);

      // Test real FFmpeg mixed per-clip transitions (cut + fadeblack) + per-clip volume
      const mixedOut = path.join(tmpDir, 'mixed_transitions_out.mp4');
      const mixedResult = await renderProjectVideo({
        clips: [
          { ...clips[0], id: 'm1', durationSec: 1.5, volume: 1.4 },
          { ...clips[1], id: 'm2', durationSec: 1.5, transitionIn: 'cut' },
          {
            ...clips[0],
            id: 'm3',
            durationSec: 1.5,
            transitionIn: 'fadeblack',
            transitionDurationSec: 0.4,
            volume: 0.7,
          },
        ],
        aspect: '9:16',
        resolution: '720p',
        fitMode: 'crop',
        fps: 30,
        transition: 'fade',
        transitionDurationSec: 0.5,
        encodePreset: 'fast',
        subtitles: [],
        burnSubtitles: false,
        subtitleFontSize: 24,
        bgm: null,
        outputPath: mixedOut,
      });

      // 1.5 + 1.5 (cut) + 1.5 - 0.4 (fadeblack) = 4.1s
      expect(mixedResult.durationSec).toBeCloseTo(4.1, 1);
      const probedMixed = await probeMediaFile(mixedOut);
      expect(probedMixed.durationSec).toBeGreaterThan(3.6);
      expect(probedMixed.durationSec).toBeLessThan(4.6);
      expect(probedMixed.hasAudio).toBe(true);

      // Verify extractMergedAudioBase64 aligns with speed & transition overlap for AI transcription
      const mergedAudio = await extractMergedAudioBase64(
        [
          { ...clips[0], durationSec: 2.0, speed: 2.0 }, // 1.0s out
          { ...clips[0], id: 't1b', durationSec: 2.0, speed: 2.0 }, // 1.0s out
        ],
        { globalSpeed: 1, transition: 'fade', transitionDurationSec: 0.3 }
      );
      expect(mergedAudio).not.toBeNull();
      expect(mergedAudio!.totalDurationSec).toBeCloseTo(1.7, 1);
      expect(mergedAudio!.base64Mp3.length).toBeGreaterThan(200);

      // Test real FFmpeg export with BGM Fade-in/out + Master Video Fade + CapCut-style Clinic Brand Outro + Logo
      const outroOut = path.join(tmpDir, 'outro_brand_fade.mp4');
      const clinicOutro = {
        ...createDefaultOutro('brand-clinic'),
        enabled: true,
        durationSec: 2.5,
        transitionIn: 'fade' as const,
        transitionDurationSec: 0.4,
        logoPath: logoIn,
        logoName: 'brand_logo.png',
      };
      const outroResult = await renderProjectVideo({
        clips: [{ ...clips[0], durationSec: 1.8 }],
        aspect: '9:16',
        resolution: '720p',
        fitMode: 'pad-blur',
        fps: 30,
        transition: 'cut',
        transitionDurationSec: 0.4,
        encodePreset: 'fast',
        subtitles: [],
        burnSubtitles: false,
        subtitleFontSize: 24,
        bgm: {
          path: bgmPath,
          name: 'bgm_tone.mp3',
          startSec: 0,
          volume: 0.35,
          duckSpeech: true,
          loop: true,
          fadeInSec: 0.8,
          fadeOutSec: 1.5,
        },
        fades: {
          videoFadeInSec: 0.3,
          videoFadeOutSec: 0.5,
          clipAudioFadeInSec: 0.2,
          clipAudioFadeOutSec: 0.5,
        },
        outro: clinicOutro,
        outputPath: outroOut,
      });

      // 1.8s clip + 2.5s outro - 0.4s xfade = 3.9s
      expect(outroResult.durationSec).toBeCloseTo(3.9, 1);
      const probedOutro = await probeMediaFile(outroOut);
      expect(probedOutro.width).toBe(720);
      expect(probedOutro.height).toBe(1280);
      expect(probedOutro.hasAudio).toBe(true);
      expect(probedOutro.durationSec).toBeGreaterThan(3.4);
      expect(probedOutro.durationSec).toBeLessThan(4.4);

      // Test Rolling Credits + blur-last-frame Outro snapshot & real FFmpeg render
      const rollingOutro = {
        ...createDefaultOutro('rolling-credits'),
        enabled: true,
        backgroundStyle: 'blur-last-frame' as const,
        durationSec: 2.5,
        transitionIn: 'fadeblack' as const,
        transitionDurationSec: 0.4,
      };
      const outroSnap = await renderPreviewSnapshot({
        clips: [{ ...clips[0], durationSec: 1.8 }],
        aspect: '9:16',
        resolution: '720p',
        fitMode: 'pad-blur',
        transition: 'cut',
        transitionDurationSec: 0.4,
        subtitles: [],
        burnSubtitles: false,
        subtitleFontSize: 24,
        outro: rollingOutro,
        timeSec: 2.6, // inside the rolling credits outro
      });
      expect(outroSnap.width).toBe(720);
      expect(outroSnap.height).toBe(1280);
      expect(outroSnap.dataUrl.startsWith('data:image/jpeg;base64,')).toBe(true);

      // Test Intro Card (blur-first-frame + xfade) + Clip + BGM + Outro real FFmpeg render + Intro snapshot
      const blurIntro = {
        ...createDefaultIntro('cinematic-blur'),
        enabled: true,
        mode: 'card' as const,
        backgroundStyle: 'blur-first-frame' as const,
        durationSec: 2.0,
        transitionOut: 'fade' as const,
        transitionDurationSec: 0.4,
        kicker: 'FORM MASSAGE',
        headline: 'เปิดคลิปอย่างนุ่มนวล',
        subtitle: 'ทดสอบระบบ Title เปิดคลิป',
      };
      const introOut = path.join(tmpDir, 'out_intro_outro.mp4');
      const introResult = await renderProjectVideo({
        clips: [{ ...clips[0], durationSec: 1.8 }],
        aspect: '9:16',
        resolution: '720p',
        fitMode: 'pad-blur',
        fps: 25,
        transition: 'cut',
        transitionDurationSec: 0.4,
        encodePreset: 'fast',
        subtitles: [],
        burnSubtitles: false,
        subtitleFontSize: 24,
        bgm: {
          path: bgmPath,
          name: 'bgm_tone.mp3',
          startSec: 0,
          volume: 0.35,
          duckSpeech: true,
          loop: true,
          fadeInSec: 0.6,
          fadeOutSec: 1.0,
        },
        intro: blurIntro,
        outro: clinicOutro,
        outputPath: introOut,
      });

      // 2.0s intro - 0.4s xfade + 1.8s clip - 0.4s xfade + 2.5s outro = 5.5s
      expect(introResult.durationSec).toBeCloseTo(5.5, 1);
      const probedIntroOut = await probeMediaFile(introOut);
      expect(probedIntroOut.width).toBe(720);
      expect(probedIntroOut.height).toBe(1280);
      expect(probedIntroOut.hasAudio).toBe(true);
      expect(probedIntroOut.durationSec).toBeGreaterThan(5.0);
      expect(probedIntroOut.durationSec).toBeLessThan(6.0);

      const introSnap = await renderPreviewSnapshot({
        clips: [{ ...clips[0], durationSec: 1.8 }],
        aspect: '9:16',
        resolution: '720p',
        fitMode: 'pad-blur',
        transition: 'cut',
        transitionDurationSec: 0.4,
        subtitles: [],
        burnSubtitles: false,
        subtitleFontSize: 24,
        intro: blurIntro,
        timeSec: 0.6,
      });
      expect(introSnap.width).toBe(720);
      expect(introSnap.height).toBe(1280);
      expect(introSnap.dataUrl.startsWith('data:image/jpeg;base64,')).toBe(true);

      // Test Voiceover (clip-relative) + BGM Auto-Ducking on muted clip + Intro Card offset
      const voWavPath = path.join(tmpDir, 'vo_sample.wav');
      await execBin(ffmpegPath, [
        '-hide_banner',
        '-y',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=500:duration=1.2',
        '-ar',
        '24000',
        '-ac',
        '1',
        voWavPath,
      ]);

      const voBuilt = buildFfmpegArgs({
        clips: [{ ...clips[1], durationSec: 4.0, hasAudio: false }], // silent still image
        aspect: '9:16',
        resolution: '720p',
        fitMode: 'pad-blur',
        fps: 25,
        transition: 'cut',
        transitionDurationSec: 0.4,
        encodePreset: 'fast',
        subtitles: [],
        burnSubtitles: false,
        subtitleFontSize: 24,
        intro: {
          ...createDefaultIntro('clinic-opening'),
          enabled: true,
          mode: 'card',
          durationSec: 2.5,
          transitionOut: 'fade',
          transitionDurationSec: 0.6,
        },
        voiceovers: [
          {
            id: 'vo-1',
            path: voWavPath,
            name: 'VO: test.wav',
            mediaUrl: '',
            durationSec: 1.2,
            clipStartSec: 0.5, // clipsStartSec(1.9) + 0.5 = 2.4s -> adelay=2400|2400
            volume: 1.0,
            enabled: true,
          },
        ],
        bgm: {
          path: bgmPath,
          name: 'bgm_tone.mp3',
          startSec: 0,
          volume: 0.35,
          duckSpeech: true,
          loop: true,
          fadeInSec: 0.5,
          fadeOutSec: 1.0,
        },
        outputPath: path.join(tmpDir, 'vo_filter_check.mp4'),
      }, null);
      const filterGraph = voBuilt.args[voBuilt.args.indexOf('-filter_complex') + 1];
      expect(filterGraph).toContain('adelay=2400|2400');
      expect(filterGraph).toContain('sidechaincompress');

      const voRenderOut = path.join(tmpDir, 'out_vo_bgm_duck.mp4');
      const voRenderRes = await renderProjectVideo({
        clips: [{ ...clips[1], durationSec: 2.2, hasAudio: false }],
        aspect: '9:16',
        resolution: '720p',
        fitMode: 'pad-blur',
        fps: 25,
        transition: 'cut',
        transitionDurationSec: 0.4,
        encodePreset: 'fast',
        subtitles: [],
        burnSubtitles: false,
        subtitleFontSize: 24,
        voiceovers: [
          {
            id: 'vo-1',
            path: voWavPath,
            name: 'VO: test.wav',
            mediaUrl: '',
            durationSec: 1.2,
            clipStartSec: 0.3,
            volume: 1.0,
            enabled: true,
          },
        ],
        bgm: {
          path: bgmPath,
          name: 'bgm_tone.mp3',
          startSec: 0,
          volume: 0.35,
          duckSpeech: true,
          loop: true,
          fadeInSec: 0.4,
          fadeOutSec: 0.6,
        },
        outputPath: voRenderOut,
      });
      expect(voRenderRes.sizeBytes).toBeGreaterThan(1000);
      const probedVoOut = await probeMediaFile(voRenderOut);
      expect(probedVoOut.hasAudio).toBe(true);
      expect(probedVoOut.durationSec).toBeGreaterThan(1.8);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
    }
  }, 45000);

  it('applies atempo filter chain to voiceovers when custom speed is set', () => {
    const clip: TimelineClip = {
      id: 'c1',
      assetId: 'a1',
      path: 'D:\\media\\clip1.mp4',
      name: 'clip1.mp4',
      kind: 'video',
      sourceDurationSec: 12,
      trimStartSec: 0,
      durationSec: 12,
      width: 1080,
      height: 1920,
      fps: 30,
      hasAudio: false,
      mediaUrl: 'ttm-media://asset/1',
    };

    const built = buildFfmpegArgs(
      {
        clips: [clip],
        aspect: '9:16',
        resolution: '720p',
        fitMode: 'crop',
        fps: 30,
        transition: 'cut',
        transitionDurationSec: 0.5,
        encodePreset: 'fast',
        subtitles: [],
        burnSubtitles: false,
        subtitleFontSize: 24,
        voiceovers: [
          {
            id: 'vo-slow',
            path: 'D:\\media\\vo.wav',
            name: 'vo.wav',
            mediaUrl: 'ttm-media://asset/vo',
            sourceDurationSec: 10,
            trimStartSec: 2.5,
            durationSec: 4.0,
            clipStartSec: 1.5,
            volume: 1.0,
            speed: 0.85,
            enabled: true,
          },
        ],
        bgm: null,
        outputPath: 'D:\\media\\out_vo_speed.mp4',
      },
      null
    );

    const filterComplex = built.args[built.args.indexOf('-filter_complex') + 1];
    expect(filterComplex).toContain('atrim=start=2.500:duration=4.000,asetpts=PTS-STARTPTS,atempo=0.8500');
  });

  it('scales Intro and Outro font sizes with textScale', () => {
    const baseIntro = getIntroLayoutPlan('9:16', '1080p', false, 1.0);
    const largeIntro = getIntroLayoutPlan('9:16', '1080p', false, 1.5);
    expect(largeIntro.titleFontSize).toBeGreaterThan(baseIntro.titleFontSize);
    expect(largeIntro.subFontSize).toBeGreaterThan(baseIntro.subFontSize);

    const baseOutro = getOutroLayoutPlan('9:16', '1080p', false, 1.0);
    const largeOutro = getOutroLayoutPlan('9:16', '1080p', false, 1.5);
    expect(largeOutro.creditFontSize).toBeGreaterThan(baseOutro.creditFontSize);
    expect(largeOutro.contactFontSize).toBeGreaterThan(baseOutro.contactFontSize);
  });

  it('adds zoompan Ken Burns filter for still images with imageMotion enabled', () => {
    const imgClip: TimelineClip = {
      id: 'img-1',
      assetId: 'a-img',
      path: 'D:\\media\\photo.png',
      name: 'photo.png',
      kind: 'image',
      sourceDurationSec: 4,
      trimStartSec: 0,
      durationSec: 4,
      width: 1080,
      height: 1920,
      fps: 30,
      hasAudio: false,
      imageMotion: 'zoom-in',
      mediaUrl: 'ttm-media://asset/img',
    };

    const built = buildFfmpegArgs(
      {
        clips: [imgClip],
        aspect: '9:16',
        resolution: '720p',
        fitMode: 'crop',
        fps: 30,
        transition: 'cut',
        transitionDurationSec: 0.5,
        encodePreset: 'fast',
        subtitles: [],
        burnSubtitles: false,
        subtitleFontSize: 24,
        bgm: null,
        outputPath: 'D:\\media\\out_kenburns.mp4',
      },
      null
    );

    const filterComplex = built.args[built.args.indexOf('-filter_complex') + 1];
    expect(filterComplex).toContain('trim=end_frame=1,zoompan=');
    expect(filterComplex).toContain('s=720x1280:fps=30');
  });

  it('applies per-clip colorFilter preset and voiceEnhance audio denoise in FFmpeg args', () => {
    const vidClip: TimelineClip = {
      id: 'v-enh',
      assetId: 'a-enh',
      path: 'D:\\media\\talk.mp4',
      name: 'talk.mp4',
      kind: 'video',
      sourceDurationSec: 8,
      trimStartSec: 0,
      durationSec: 6,
      width: 1080,
      height: 1920,
      fps: 30,
      hasAudio: true,
      colorFilter: 'warm-spa',
      voiceEnhance: true,
      mediaUrl: 'ttm-media://asset/enh',
    };

    const built = buildFfmpegArgs(
      {
        clips: [vidClip],
        aspect: '9:16',
        resolution: '720p',
        fitMode: 'crop',
        fps: 30,
        transition: 'cut',
        transitionDurationSec: 0.5,
        encodePreset: 'fast',
        subtitles: [],
        burnSubtitles: false,
        subtitleFontSize: 24,
        bgm: null,
        outputPath: 'D:\\media\\out_enhanced.mp4',
      },
      null
    );

    const filterComplex = built.args[built.args.indexOf('-filter_complex') + 1];
    expect(filterComplex).toContain('colorbalance=rs=0.05:gs=0.02:bs=-0.04');
    expect(filterComplex).toContain('highpass=f=90,lowpass=f=12000,afftdn=nf=-25');
  });
});
