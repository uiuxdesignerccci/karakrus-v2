export function useHowToPlay() {
  // Shared with the legacy `rules-open` key used by the console components.
  const open = useState<boolean>("rules-open", () => false);
  return {
    open,
    show: () => (open.value = true),
    hide: () => (open.value = false),
  };
}
