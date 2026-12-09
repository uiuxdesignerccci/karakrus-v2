export function credits(value: number | null | undefined) {
  return new Intl.NumberFormat("en", { maximumFractionDigits: 2 }).format(
    (value || 0) / 100,
  );
}
