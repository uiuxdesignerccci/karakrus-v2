import { get } from "./db";

export async function newPlayerStartingBalance() {
  const row = await get<{ value: string }>(
    "SELECT value FROM settings WHERE key=?",
    "startingBalance",
  );
  return row ? Number(row.value) : 100000;
}
