import { describe, expect, it } from 'vitest';
import {
  AUDIO_FILE_ACCEPT,
  getAudioInputAccept,
  isAppleTouchDevice,
  isSupportedAudioFile,
} from '../src/utils/audioFilePicker';

describe('audioFilePicker (iPadOS / iOS WebKit compatibility)', () => {
  it('detects iPadOS Desktop Mode, iPad mobile UA, and iPhone while excluding macOS, Windows touch, and Android', () => {
    // iPadOS 13+ Safari default "Request Desktop Website" mode
    expect(
      isAppleTouchDevice({
        userAgent:
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15',
        platform: 'MacIntel',
        maxTouchPoints: 5,
      })
    ).toBe(true);

    // iPad mobile UA
    expect(
      isAppleTouchDevice({
        userAgent:
          'Mozilla/5.0 (iPad; CPU OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
        platform: 'iPad',
        maxTouchPoints: 5,
      })
    ).toBe(true);

    // iPhone UA
    expect(
      isAppleTouchDevice({
        userAgent:
          'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
        platform: 'iPhone',
        maxTouchPoints: 5,
      })
    ).toBe(true);

    // Real macOS Desktop
    expect(
      isAppleTouchDevice({
        userAgent:
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15',
        platform: 'MacIntel',
        maxTouchPoints: 0,
      })
    ).toBe(false);

    // Windows touchscreen laptop
    expect(
      isAppleTouchDevice({
        userAgent:
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
        platform: 'Win32',
        maxTouchPoints: 10,
      })
    ).toBe(false);

    // Android tablet
    expect(
      isAppleTouchDevice({
        userAgent:
          'Mozilla/5.0 (Linux; Android 14; Pixel Tablet) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
        platform: 'Linux armv8l',
        maxTouchPoints: 5,
      })
    ).toBe(false);
  });

  it('omits accept on iPadOS/iOS and uses explicit audio extensions/MIME types without audio/* wildcard elsewhere', () => {
    expect(AUDIO_FILE_ACCEPT).not.toContain('audio/*');
    expect(AUDIO_FILE_ACCEPT).toContain('.mp3');
    expect(AUDIO_FILE_ACCEPT).toContain('.m4a');
    expect(AUDIO_FILE_ACCEPT).toContain('audio/mpeg');
    expect(AUDIO_FILE_ACCEPT).toContain('audio/mp4');
    expect(AUDIO_FILE_ACCEPT).toContain('audio/x-m4a');

    // iPadOS Desktop Mode -> undefined (no accept attribute)
    expect(
      getAudioInputAccept({
        userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15',
        platform: 'MacIntel',
        maxTouchPoints: 5,
      })
    ).toBeUndefined();

    // Desktop Chrome -> explicit list
    expect(
      getAudioInputAccept({
        userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0.0.0',
        platform: 'Win32',
        maxTouchPoints: 0,
      })
    ).toBe(AUDIO_FILE_ACCEPT);
  });

  it('accepts mp3/m4a/wav/aac/ogg/flac even when iPadOS reports empty or generic MIME types, and rejects non-audio files', () => {
    expect(isSupportedAudioFile({ name: 'bgm.mp3', type: 'audio/mpeg' })).toBe(true);
    expect(isSupportedAudioFile({ name: 'bgm.m4a', type: '' })).toBe(true);
    expect(isSupportedAudioFile({ name: 'VoiceMemo.M4A', type: 'application/octet-stream' })).toBe(
      true
    );
    expect(isSupportedAudioFile({ name: 'clip-audio.m4a', type: 'video/mp4' })).toBe(true);
    expect(isSupportedAudioFile({ name: 'track.wav', type: '' })).toBe(true);
    expect(isSupportedAudioFile({ name: 'recording.caf', type: '' })).toBe(true);
    expect(isSupportedAudioFile({ name: 'no-extension-track', type: 'audio/mp4' })).toBe(true);

    expect(isSupportedAudioFile({ name: 'document.pdf', type: 'application/pdf' })).toBe(false);
    expect(isSupportedAudioFile({ name: 'photo.png', type: 'image/png' })).toBe(false);
    expect(isSupportedAudioFile({ name: 'video.mp4', type: 'video/mp4' })).toBe(false);
    expect(isSupportedAudioFile({ name: 'notes.txt', type: 'text/plain' })).toBe(false);
  });
});
