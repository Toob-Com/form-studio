/**
 * Web Audio API preview mixer for FORM Studio.
 *
 * iOS / iPadOS Safari treats `HTMLMediaElement.volume` as read-only (always 1.0),
 * which breaks BGM volume sliders, fade-in/out ramps, and auto-ducking during preview.
 * Routing `<video>` / `<audio>` elements through a `MediaElementAudioSourceNode -> GainNode`
 * graph enables smooth real-time gain control on both iPadOS and Desktop browsers.
 */

type WebkitWindow = Window & {
  webkitAudioContext?: typeof AudioContext;
};

class PreviewAudioMixer {
  private ctx: AudioContext | null = null;
  private gainNodes = new WeakMap<HTMLMediaElement, GainNode>();
  private failedElements = new WeakSet<HTMLMediaElement>();

  private getAudioContextCtor(): typeof AudioContext | null {
    if (typeof window === 'undefined') return null;
    return window.AudioContext ?? (window as WebkitWindow).webkitAudioContext ?? null;
  }

  /**
   * Call inside a user gesture (e.g., clicking Play) to create/resume AudioContext on iOS/iPadOS.
   */
  unlock(): void {
    const Ctor = this.getAudioContextCtor();
    if (!Ctor) return;
    try {
      if (!this.ctx) {
        this.ctx = new Ctor();
      }
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => {});
      }
    } catch {
      // Ignore environments where AudioContext cannot initialize
    }
  }

  private ensureGainNode(el: HTMLMediaElement): GainNode | null {
    if (this.failedElements.has(el)) return null;
    const existing = this.gainNodes.get(el);
    if (existing) return existing;

    const Ctor = this.getAudioContextCtor();
    if (!Ctor) return null;

    try {
      if (!this.ctx) {
        this.ctx = new Ctor();
      }
      const source = this.ctx.createMediaElementSource(el);
      const gain = this.ctx.createGain();
      source.connect(gain);
      gain.connect(this.ctx.destination);
      this.gainNodes.set(el, gain);
      // Keep native element volume at 1.0 so GainNode has full dynamic range
      try {
        el.volume = 1;
      } catch {
        // Read-only on iOS Safari
      }
      return gain;
    } catch {
      this.failedElements.add(el);
      return null;
    }
  }

  /**
   * Sets smooth gain (0.0 .. 2.0) on a media element.
   * Uses Web Audio GainNode when available (works on iPadOS); falls back to `el.volume`.
   */
  setElementGain(el: HTMLMediaElement | null, gain: number): void {
    if (!el) return;
    const safeGain = Math.max(0, Math.min(2, Number.isFinite(gain) ? gain : 1));
    const node = this.ensureGainNode(el);

    if (node && this.ctx) {
      if (this.ctx.state === 'suspended' && safeGain > 0.001) {
        void this.ctx.resume().catch(() => {});
      }
      try {
        node.gain.setTargetAtTime(safeGain, this.ctx.currentTime, 0.015);
        return;
      } catch {
        // Fallback below
      }
    }

    try {
      el.volume = Math.max(0, Math.min(1, safeGain));
    } catch {
      // Read-only on iOS Safari
    }
    el.muted = safeGain <= 0.001;
  }
}

export const previewAudioMixer = new PreviewAudioMixer();
