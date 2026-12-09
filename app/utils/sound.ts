const tones = {
  click: [[880, 0.035]],
  navigate: [
    [660, 0.045],
    [880, 0.06],
  ],
  tick: [[1000, 0.025]],
  close: [
    [440, 0.1],
    [330, 0.16],
  ],
  loss: [
    [392, 0.14],
    [329.63, 0.14],
    [261.63, 0.24],
  ],
} as const;

const recordings = {
  win: "/audio/mixkit-clinking-coins-1993.wav",
  toss: "/audio/mixkit-balin-in-casino-roulette-2071.wav",
  countdown: "/audio/mixkit-simple-game-countdown-921.wav",
  bettingStart: "/audio/mixkit-correct-answer-notification-947.wav",
} as const;

export type SoundName = keyof typeof tones | keyof typeof recordings;

export function createSoundPlayer(enabled: () => boolean) {
  let context: AudioContext | undefined;
  const buffers: Partial<Record<keyof typeof recordings, AudioBuffer>> = {};
  let recordingsReady: Promise<void[]> | undefined;
  const active = new Map<AudioScheduledSourceNode, SoundName>();

  function silence(name?: SoundName) {
    for (const [source, playing] of active) {
      if (name && name !== playing) continue;
      source.stop();
      active.delete(source);
    }
  }

  async function unlock() {
    if (!enabled()) return;
    try {
      context ??= new AudioContext();
      if (context.state !== "running") await context.resume();
      recordingsReady ??= Promise.all(
        (Object.keys(recordings) as (keyof typeof recordings)[]).map(
          async (name) => {
            try {
              const response = await fetch(recordings[name]);
              if (!response.ok) return;
              buffers[name] = await context!.decodeAudioData(
                await response.arrayBuffer(),
              );
            } catch {
              // A missing recording must not disable the other sound effects.
            }
          },
        ),
      );
      await recordingsReady;
    } catch {
      // Audio is optional; blocked or unsupported browsers keep working silently.
    }
  }

  function play(name: SoundName, offset = 0) {
    if (!enabled() || context?.state !== "running") return;
    try {
      if (
        name === "win" ||
        name === "toss" ||
        name === "countdown" ||
        name === "bettingStart"
      ) {
        const buffer = buffers[name];
        if (!buffer || offset >= buffer.duration) return;
        if (
          (name === "toss" || name === "countdown") &&
          [...active.values()].includes(name)
        )
          return;
        const source = context.createBufferSource();
        source.buffer = buffer;
        source.connect(context.destination);
        active.set(source, name);
        source.onended = () => {
          active.delete(source);
          source.disconnect();
        };
        source.start(0, offset);
        // The original has three beeps followed by an extra tone and trailing silence.
        if (name === "countdown") source.stop(context.currentTime + 3 - offset);
        return;
      }
      let at = context.currentTime;
      for (const [frequency, duration] of tones[name]) {
        const oscillator = context.createOscillator();
        const gain = context.createGain();
        oscillator.type = "sine";
        oscillator.frequency.setValueAtTime(frequency, at);
        gain.gain.setValueAtTime(0, at);
        gain.gain.linearRampToValueAtTime(0.18, at + 0.005);
        gain.gain.exponentialRampToValueAtTime(0.0001, at + duration);
        oscillator.connect(gain);
        gain.connect(context.destination);
        active.set(oscillator, name);
        oscillator.onended = () => {
          active.delete(oscillator);
          oscillator.disconnect();
          gain.disconnect();
        };
        oscillator.start(at);
        oscillator.stop(at + duration + 0.01);
        at += duration + 0.025;
      }
    } catch {
      silence();
    }
  }

  function dispose() {
    silence();
    void context?.close().catch(() => {});
  }

  return { unlock, play, silence, dispose };
}
