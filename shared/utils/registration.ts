import type { RegistrationInput } from "../types/game";

export const PASSWORD_REQUIREMENTS =
  "Use 10–200 characters with at least one uppercase letter, one lowercase letter, one number, and one symbol (such as !, @, #, $, or %).";
export const PASSWORD_PERSONAL_INFORMATION_ERROR =
  "Your password must not contain your first name, last name, birth year, or birthdate.";
export const BIRTHDATE_ERROR =
  "You must be 18 or older and provide a valid birthdate.";

export function latestRegistrationBirthdate(now = new Date()): string {
  const parts = new Intl.DateTimeFormat("en", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((value) => value.type === type)!.value);
  const month = part("month") - 1;
  const cutoff = new Date(Date.UTC(part("year") - 18, month, part("day")));
  // February 29 has no equivalent in a non-leap cutoff year.
  if (cutoff.getUTCMonth() !== month) cutoff.setUTCDate(0);
  return cutoff.toISOString().slice(0, 10);
}

export function registrationBirthdateError(
  birthdate: string,
  now = new Date(),
): string | undefined {
  const birth = new Date(birthdate + "T00:00:00Z");
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(birthdate) ||
    !Number.isFinite(+birth) ||
    birth.toISOString().slice(0, 10) !== birthdate ||
    birthdate < "1900-01-01" ||
    birthdate > latestRegistrationBirthdate(now)
  )
    return BIRTHDATE_ERROR;
}

export function registrationPasswordError({
  password,
  firstName,
  lastName,
  birthdate,
}: Pick<
  RegistrationInput,
  "password" | "firstName" | "lastName" | "birthdate"
>): string | undefined {
  if (
    password.length < 10 ||
    password.length > 200 ||
    !/[A-Z]/.test(password) ||
    !/[a-z]/.test(password) ||
    !/[0-9]/.test(password) ||
    !/[\p{P}\p{Sm}\p{Sc}\p{Sk}]/u.test(password)
  )
    return PASSWORD_REQUIREMENTS;

  const normalize = (value: string) =>
    value.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  const personal = [firstName, lastName];
  for (const name of [firstName, lastName]) {
    personal.push(
      ...name.split(/[^\p{L}\p{N}]+/u).filter((word) => word.length >= 3),
    );
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(birthdate)) {
    const [year, month, day] = birthdate.split("-");
    personal.push(
      year!,
      year! + month! + day!,
      month! + day! + year!,
      day! + month! + year!,
    );
  }
  const comparison = normalize(password);
  if (
    personal.some((value) => {
      const normalized = normalize(value);
      return normalized.length > 0 && comparison.includes(normalized);
    })
  )
    return PASSWORD_PERSONAL_INFORMATION_ERROR;
}

export function generateRegistrationPassword(
  personal: Omit<RegistrationInput, "email" | "password">,
): string {
  // A 64-character alphabet makes each random-byte choice equally likely.
  const alphabet =
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!@";
  for (let attempt = 0; attempt < 1000; attempt++) {
    const bytes = crypto.getRandomValues(new Uint8Array(20));
    const password = Array.from(
      bytes,
      (byte) => alphabet[byte % alphabet.length],
    ).join("");
    if (!registrationPasswordError({ ...personal, password })) return password;
  }
  throw new Error("Could not generate a password. Please try again.");
}
