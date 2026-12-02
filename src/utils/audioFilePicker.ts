/**
 * Cross-platform browser audio file picker & validation utilities.
 *
 * WebKit on iOS / iPadOS has a persistent bug (WebKit #242110) where
 * `<input type="file" accept="audio/*">` is mapped similarly to `video/*`,
 * causing `.mp3`, `.m4a`, and other audio files in the Files app to appear
 * greyed out and unselectable. Even explicit MIME/extension `accept` lists can
 * grey out `.m4a`/`.mp3` files served from third-party cloud providers (e.g.
 * Google Drive, OneDrive, Voice Memos exports) when iPadOS reports a generic UTI.
 *
 * Strategy:
 * - On iOS / iPadOS (including iPadOS Desktop Mode, where UA reports Macintosh
 *   with `maxTouchPoints > 1`): omit `accept` so the native Files picker allows
 *   selecting audio from any local or cloud provider, then validate client-side
 *   and server-side.
 * - On all other platforms: use an explicit list of audio extensions and MIME
 *   types without the `audio/*` wildcard.
 */

export interface NavigatorLike {
  userAgent?: string;
  platform?: string;
  maxTouchPoints?: number;
}

export interface AudioFileLike {
  name: string;
  type: string;
}

export const AUDIO_FILE_ACCEPT =
  '.mp3,.m4a,.wav,.aac,.ogg,.oga,.opus,.flac,.aif,.aiff,.caf,audio/mpeg,audio/mp3,audio/mp4,audio/x-m4a,audio/m4a,audio/wav,audio/x-wav,audio/aac,audio/ogg,audio/opus,audio/flac,audio/aiff,audio/x-caf';

export const SUPPORTED_AUDIO_EXT_RE = /\.(mp3|m4a|wav|aac|ogg|oga|opus|flac|aiff?|caf)$/i;

export const UNSUPPORTED_AUDIO_FILE_MESSAGE =
  'รองรับเฉพาะไฟล์เสียง (MP3, M4A, WAV, AAC, OGG, FLAC)';

export function isAppleTouchDevice(nav?: NavigatorLike | null): boolean {
  const target =
    nav !== undefined ? nav : typeof navigator !== 'undefined' ? navigator : null;
  if (!target) return false;

  const ua = target.userAgent ?? '';
  if (/\b(iPad|iPhone|iPod)\b/i.test(ua)) {
    return true;
  }

  const platform = target.platform ?? '';
  const touchPoints = target.maxTouchPoints ?? 0;
  // iPadOS 13+ defaults to Desktop Website mode (Macintosh UA + MacIntel + multi-touch)
  if ((platform === 'MacIntel' || /\bMacintosh\b/i.test(ua)) && touchPoints > 1) {
    return true;
  }

  return false;
}

/**
 * Returns the `accept` attribute value for `<input type="file">`.
 * Returns `undefined` on iOS / iPadOS so the Files picker never greys out `.m4a`/`.mp3`.
 */
export function getAudioInputAccept(nav?: NavigatorLike | null): string | undefined {
  if (isAppleTouchDevice(nav)) {
    return undefined;
  }
  return AUDIO_FILE_ACCEPT;
}

/**
 * Client-side UX check for browser-selected or dropped audio files.
 * Handles empty or generic MIME types (`""`, `application/octet-stream`, `video/mp4`)
 * that iPadOS Files / cloud providers frequently assign to `.m4a` and `.mp3`.
 */
export function isSupportedAudioFile(file: AudioFileLike): boolean {
  const mime = (file.type || '').trim().toLowerCase();
  if (mime.startsWith('audio/') || mime === 'application/ogg') {
    return true;
  }
  return SUPPORTED_AUDIO_EXT_RE.test(file.name.trim());
}
