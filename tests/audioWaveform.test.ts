import { describe, expect, it } from 'vitest';
import { computePeaksFromPcm, detectSpeechSegmentsFromPcm } from '../src/utils/audioWaveform';

describe('audioWaveform helpers', () => {
  it('computes normalized [0..1] peaks from PCM samples', () => {
    const pcm = new Float32Array(1000);
    for (let i = 0; i < 500; i++) pcm[i] = 0.25;
    for (let i = 500; i < 1000; i++) pcm[i] = 0.5;
    const peaks = computePeaksFromPcm(pcm, 10);
    expect(peaks).toHaveLength(10);
    expect(peaks[0]).toBeCloseTo(0.5, 2);
    expect(peaks[9]).toBeCloseTo(1.0, 2);
  });

  it('detects distinct speech segments separated by silence gaps', () => {
    const sampleRate = 8000;
    const totalSec = 4;
    const pcm = new Float32Array(sampleRate * totalSec);

    // Phrase 1: 0.2s - 1.2s (440Hz tone)
    for (let i = Math.floor(0.2 * sampleRate); i < Math.floor(1.2 * sampleRate); i++) {
      pcm[i] = 0.4 * Math.sin((2 * Math.PI * 440 * i) / sampleRate);
    }
    // Silence: 1.2s - 2.0s (0.8s gap)
    // Phrase 2: 2.0s - 3.3s
    for (let i = Math.floor(2.0 * sampleRate); i < Math.floor(3.3 * sampleRate); i++) {
      pcm[i] = 0.4 * Math.sin((2 * Math.PI * 440 * i) / sampleRate);
    }

    const segments = detectSpeechSegmentsFromPcm(pcm, sampleRate);
    expect(segments).toHaveLength(2);
    expect(segments[0].startSec).toBeLessThan(0.3);
    expect(segments[0].endSec).toBeGreaterThan(1.1);
    expect(segments[1].startSec).toBeGreaterThan(1.85);
    expect(segments[1].endSec).toBeGreaterThan(3.2);
  });
});
