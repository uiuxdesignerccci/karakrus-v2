import type { BrowserContext } from "@playwright/test";

export interface AudioProbe {
  notes: { frequency: number; at: number }[];
  clips: { duration: number; offset: number; at: number; endedAt?: number }[];
  clipCancellations: number;
  cancellations: number;
  contexts: number;
  resumes: number;
  peaks: number[];
  setVisibility: (value: "visible" | "hidden") => void;
}

declare global {
  interface Window {
    audioProbe: AudioProbe;
  }
}

// Observe real Web Audio scheduling without replacing playback with a mock.
export async function addAudioProbe(
  context: BrowserContext,
  mockVisibility = true,
) {
  await context.addInitScript((mockVisibility) => {
    let visibility = "visible";
    if (mockVisibility)
      Object.defineProperty(document, "visibilityState", {
        get: () => visibility,
        configurable: true,
      });
    const probe: AudioProbe = {
      notes: [],
      clips: [],
      clipCancellations: 0,
      cancellations: 0,
      contexts: 0,
      resumes: 0,
      peaks: [],
      setVisibility(value) {
        visibility = value;
        document.dispatchEvent(new Event("visibilitychange"));
      },
    };
    window.audioProbe = probe;
    const NativeAudioContext = window.AudioContext;
    window.AudioContext = class extends NativeAudioContext {
      constructor(options?: AudioContextOptions) {
        super(options);
        probe.contexts++;
      }
      resume() {
        probe.resumes++;
        return super.resume();
      }
      createBufferSource() {
        const source = super.createBufferSource();
        let clip: AudioProbe["clips"][number] | undefined;
        source.addEventListener("ended", () => {
          if (clip) clip.endedAt = Date.now();
        });
        const start = source.start.bind(source);
        source.start = (at = 0, offset = 0, duration?: number) => {
          start(at, offset, duration);
          clip = {
            duration: source.buffer?.duration ?? 0,
            offset,
            at: Date.now(),
          };
          probe.clips.push(clip);
        };
        const stop = source.stop.bind(source);
        source.stop = (at?: number) => {
          if (at === undefined) {
            probe.cancellations++;
            probe.clipCancellations++;
          }
          stop(at);
        };
        return source;
      }
      createGain() {
        const gain = super.createGain();
        const ramp = gain.gain.linearRampToValueAtTime.bind(gain.gain);
        gain.gain.linearRampToValueAtTime = (value, at) => {
          probe.peaks.push(value);
          return ramp(value, at);
        };
        return gain;
      }
      createOscillator() {
        const oscillator = super.createOscillator();
        let frequency = oscillator.frequency.value;
        const setFrequency = oscillator.frequency.setValueAtTime.bind(
          oscillator.frequency,
        );
        oscillator.frequency.setValueAtTime = (value, at) => {
          frequency = value;
          return setFrequency(value, at);
        };
        const start = oscillator.start.bind(oscillator);
        oscillator.start = (at = 0) => {
          probe.notes.push({ frequency, at: Date.now() });
          start(at);
        };
        const stop = oscillator.stop.bind(oscillator);
        oscillator.stop = (at?: number) => {
          if (at === undefined) probe.cancellations++;
          stop(at);
        };
        return oscillator;
      }
    };
  }, mockVisibility);
}
