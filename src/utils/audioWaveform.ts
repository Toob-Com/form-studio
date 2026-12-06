export interface SpeechSegment {
  startSec: number;
  endSec: number;
}

export interface AudioWaveformData {
  peaks: number[];
  durationSec: number;
  speechSegments: SpeechSegment[];
}

/**
 * Downsamples raw PCM samples into normalized [0..1] peak amplitudes for waveform rendering.
 */
export function computePeaksFromPcm(samples: Float32Array, barCount = 96): number[] {
  const safeBars = Math.max(8, Math.min(512, Math.round(barCount)));
  if (samples.length === 0) return new Array(safeBars).fill(0);

  const blockSize = Math.max(1, Math.floor(samples.length / safeBars));
  const raw = new Float32Array(safeBars);
  let maxPeak = 0;

  for (let i = 0; i < safeBars; i++) {
    const start = i * blockSize;
    const end = i === safeBars - 1 ? samples.length : Math.min(samples.length, start + blockSize);
    let peak = 0;
    // Stride slightly on very long tracks to keep UI responsive
    const stride = Math.max(1, Math.floor((end - start) / 256));
    for (let j = start; j < end; j += stride) {
      const v = Math.abs(samples[j]);
      if (v > peak) peak = v;
    }
    raw[i] = peak;
    if (peak > maxPeak) maxPeak = peak;
  }

  const norm = maxPeak > 0.0001 ? maxPeak : 1;
  return Array.from(raw, (v) => Number(Math.min(1, v / norm).toFixed(3)));
}

/**
 * Detects natural speech phrases separated by silence gaps in mono PCM samples.
 * Used for 1-click "Auto-Split Voiceover by Silence" so creators can align each phrase to a scene.
 */
export function detectSpeechSegmentsFromPcm(
  samples: Float32Array,
  sampleRate: number,
  options: {
    minSilenceSec?: number;
    minSpeechSec?: number;
    silenceThreshold?: number;
    padSec?: number;
  } = {}
): SpeechSegment[] {
  if (samples.length === 0 || sampleRate <= 0) return [];
  const totalDur = samples.length / sampleRate;
  const windowSec = 0.02; // 20ms RMS windows
  const winSamples = Math.max(1, Math.round(sampleRate * windowSec));
  const numWindows = Math.ceil(samples.length / winSamples);
  const rms = new Float32Array(numWindows);
  let maxRms = 0;

  for (let w = 0; w < numWindows; w++) {
    const start = w * winSamples;
    const end = Math.min(samples.length, start + winSamples);
    let sumSq = 0;
    for (let i = start; i < end; i++) {
      const v = samples[i];
      sumSq += v * v;
    }
    const val = Math.sqrt(sumSq / Math.max(1, end - start));
    rms[w] = val;
    if (val > maxRms) maxRms = val;
  }

  if (maxRms < 0.002) return [];

  const threshold = options.silenceThreshold ?? Math.max(0.012, maxRms * 0.08);
  const minSpeechSec = options.minSpeechSec ?? 0.3;
  const padSec = options.padSec ?? 0.06;

  const extractWithGap = (minSilenceSec: number): SpeechSegment[] => {
    const minSilentWins = Math.max(1, Math.round(minSilenceSec / windowSec));
    const segments: SpeechSegment[] = [];
    let inSpeech = false;
    let segStartWin = 0;
    let silentRun = 0;

    for (let w = 0; w < numWindows; w++) {
      const active = rms[w] >= threshold;
      if (active) {
        if (!inSpeech) {
          inSpeech = true;
          segStartWin = w;
        }
        silentRun = 0;
      } else if (inSpeech) {
        silentRun += 1;
        if (silentRun >= minSilentWins) {
          const endWin = w - silentRun + 1;
          const s = Math.max(0, segStartWin * windowSec - padSec);
          const e = Math.min(totalDur, endWin * windowSec + padSec);
          if (e - s >= minSpeechSec) {
            segments.push({ startSec: Number(s.toFixed(2)), endSec: Number(e.toFixed(2)) });
          }
          inSpeech = false;
          silentRun = 0;
        }
      }
    }

    if (inSpeech) {
      const s = Math.max(0, segStartWin * windowSec - padSec);
      const e = Math.min(totalDur, (numWindows - silentRun) * windowSec + padSec);
      if (e - s >= minSpeechSec) {
        segments.push({ startSec: Number(s.toFixed(2)), endSec: Number(e.toFixed(2)) });
      }
    }

    // Merge any overlapping segments caused by padding
    const merged: SpeechSegment[] = [];
    for (const seg of segments) {
      const prev = merged[merged.length - 1];
      if (prev && seg.startSec <= prev.endSec + 0.05) {
        prev.endSec = Math.max(prev.endSec, seg.endSec);
      } else {
        merged.push({ ...seg });
      }
    }
    return merged;
  };

  const primary = extractWithGap(options.minSilenceSec ?? 0.32);
  if (primary.length >= 2 || options.minSilenceSec !== undefined) {
    return primary;
  }
  // Fallback to slightly shorter pause threshold for brisk AI narration
  const tighter = extractWithGap(0.2);
  return tighter.length >= 2 ? tighter : primary;
}

const waveformCache = new Map<string, Promise<AudioWaveformData | null>>();

export function loadAudioWaveform(mediaUrl: string, barCount = 96): Promise<AudioWaveformData | null> {
  if (!mediaUrl || typeof window === 'undefined') return Promise.resolve(null);
  const key = `${mediaUrl}::${barCount}`;
  const existing = waveformCache.get(key);
  if (existing) return existing;

  const promise = (async (): Promise<AudioWaveformData | null> => {
    const AudioCtx =
      window.AudioContext ??
      (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    const ctx = new AudioCtx();
    try {
      const res = await fetch(mediaUrl, { credentials: 'same-origin' });
      if (!res.ok) return null;
      const arr = await res.arrayBuffer();
      const decoded = await ctx.decodeAudioData(arr.slice(0));
      const mono = decoded.getChannelData(0);
      const peaks = computePeaksFromPcm(mono, barCount);
      const speechSegments = detectSpeechSegmentsFromPcm(mono, decoded.sampleRate);
      return {
        peaks,
        durationSec: decoded.duration,
        speechSegments,
      };
    } catch {
      return null;
    } finally {
      void ctx.close().catch(() => {});
    }
  })();

  waveformCache.set(key, promise);
  return promise;
}
