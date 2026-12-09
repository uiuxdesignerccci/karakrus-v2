/** Convert a coin input to integer hundredths without rounding extra decimals. */
export function coinUnits(value: string): number | null {
  if (!/^\d+(?:\.\d{1,2})?$/.test(value)) return null;
  const [whole, fraction = ""] = value.split(".");
  const units = BigInt(whole!) * 100n + BigInt(fraction.padEnd(2, "0"));
  return units <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(units) : null;
}
