export type Theme = "light" | "dark";

/**
 * Light/dark theme. Backed by Nuxt's color mode, which sets the `dark` class on <html>
 * (the Kara Krus styles key off it) and persists the choice under `kk-theme`.
 */
export function useTheme() {
  const colorMode = useColorMode();
  const theme = computed<Theme>(() =>
    colorMode.value === "dark" ? "dark" : "light",
  );
  function toggle() {
    colorMode.preference = theme.value === "dark" ? "light" : "dark";
  }
  return { theme, toggle };
}
