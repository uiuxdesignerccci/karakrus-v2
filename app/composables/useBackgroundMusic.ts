export function useBackgroundMusic() {
  const muted = useState("music-muted", () => false);
  const volume = useState("music-volume", () => 50);

  function save() {
    try {
      localStorage.setItem("kk-music-muted", String(muted.value));
      localStorage.setItem("kk-music-volume", String(volume.value));
    } catch {
      // The controls still work when browser storage is blocked.
    }
  }
  function toggle() {
    muted.value = !muted.value;
    save();
  }
  function setVolume(value: number) {
    if (!Number.isFinite(value)) return;
    volume.value = Math.min(100, Math.max(0, value));
    save();
  }
  return { muted, volume, toggle, setVolume };
}
