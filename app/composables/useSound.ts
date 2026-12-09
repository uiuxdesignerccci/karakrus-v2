import type { SoundName } from "~/utils/sound";

export function useSound() {
  const muted = useState("sound-muted", () => false);
  const nuxtApp = useNuxtApp();

  function play(name: SoundName, offset = 0) {
    if (import.meta.client) nuxtApp.$sound.play(name, offset);
  }
  function stop(name: SoundName) {
    if (import.meta.client) nuxtApp.$sound.silence(name);
  }

  function toggle() {
    muted.value = !muted.value;
    try {
      localStorage.setItem("kk-sound-muted", String(muted.value));
    } catch {
      // Private browsing may disallow storage; the current preference still works.
    }
    if (muted.value) nuxtApp.$sound.silence();
    else void nuxtApp.$sound.unlock().then(() => play("click"));
  }

  return { muted, play, stop, toggle };
}
