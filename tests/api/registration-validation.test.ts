import { test, mock } from "node:test";
import assert from "node:assert/strict";
import {
  BIRTHDATE_ERROR,
  PASSWORD_PERSONAL_INFORMATION_ERROR,
  PASSWORD_REQUIREMENTS,
  generateRegistrationPassword,
  latestRegistrationBirthdate,
  registrationBirthdateError,
  registrationPasswordError,
} from "../../shared/utils/registration.ts";

const personal = {
  firstName: "Mary Ann",
  lastName: "De la Cruz",
  birthdate: "1995-07-23",
};
const now = new Date("2026-11-20T04:00:00Z");

test("registration age: eighteenth birthday and valid calendar dates", () => {
  assert.equal(latestRegistrationBirthdate(now), "2008-11-20");
  for (const birthdate of ["2008-11-20", "2008-11-19", "1900-01-01"])
    assert.equal(registrationBirthdateError(birthdate, now), undefined);
  for (const birthdate of [
    "2008-11-21",
    "2026-11-20",
    "2027-01-01",
    "1899-12-31",
    "2000-02-30",
    "2001-02-29",
    "2000-13-01",
    "2000-1-01",
    "not-a-date",
    "",
  ])
    assert.equal(
      registrationBirthdateError(birthdate, now),
      BIRTHDATE_ERROR,
      birthdate,
    );
});

test("registration age: Manila midnight advances the cutoff", () => {
  const before = new Date("2026-11-19T15:59:59Z");
  const midnight = new Date("2026-11-19T16:00:00Z");
  assert.equal(latestRegistrationBirthdate(before), "2008-11-19");
  assert.equal(latestRegistrationBirthdate(midnight), "2008-11-20");
  assert.equal(
    registrationBirthdateError("2008-11-20", before),
    BIRTHDATE_ERROR,
  );
  assert.equal(registrationBirthdateError("2008-11-20", midnight), undefined);
});

test("registration age: leap birthdays and leap-day cutoff", () => {
  assert.equal(
    registrationBirthdateError("2008-02-29", new Date("2026-02-28T04:00:00Z")),
    BIRTHDATE_ERROR,
  );
  assert.equal(
    registrationBirthdateError("2008-02-29", new Date("2026-03-01T04:00:00Z")),
    undefined,
  );
  const leapDay = new Date("2024-02-29T04:00:00Z");
  assert.equal(latestRegistrationBirthdate(leapDay), "2006-02-28");
  assert.equal(
    registrationBirthdateError("2006-03-01", leapDay),
    BIRTHDATE_ERROR,
  );
});

test("registration passwords: length and every required character type", () => {
  for (const password of [
    "Orbit2!ab",
    "orbit2!abcde",
    "ORBIT2!ABCDE",
    "Orbit!!abcde",
    "Orbit23abcd",
    "Orbit23 abc",
    "Orbit23😀abc",
    "Aa1!" + "x".repeat(197),
  ])
    assert.equal(
      registrationPasswordError({ ...personal, password }),
      PASSWORD_REQUIREMENTS,
      password,
    );
  for (const symbol of ["!", "@", "#", "$", "%", "&", "_", "+", "—", "£"])
    assert.equal(
      registrationPasswordError({
        ...personal,
        password: `Orbit2${symbol}abc`,
      }),
      undefined,
      symbol,
    );
  assert.equal(
    registrationPasswordError({
      ...personal,
      password: "Aa1!" + "x".repeat(196),
    }),
    undefined,
  );
});

test("registration passwords: personal names and birthdate variations", () => {
  for (const value of [
    "mArYaNn",
    "MARY-ANN",
    "Mary",
    "Ann",
    "de.LA-cruz",
    "CRUZ",
    "1995",
    "19950723",
    "07231995",
    "23071995",
    "1995/07/23",
    "07-23-1995",
    "23.07.1995",
  ])
    assert.equal(
      registrationPasswordError({ ...personal, password: `Orbit2!${value}` }),
      PASSWORD_PERSONAL_INFORMATION_ERROR,
      value,
    );
  assert.equal(
    registrationPasswordError({
      ...personal,
      firstName: "Li",
      password: "Orbit2!LIabc",
    }),
    PASSWORD_PERSONAL_INFORMATION_ERROR,
  );
  assert.equal(
    registrationPasswordError({ ...personal, password: "Orbit23!Delta" }),
    undefined,
  );
  assert.equal(
    registrationPasswordError({
      ...personal,
      firstName: "",
      lastName: " - ",
      birthdate: "",
      password: "Orbit23!Delta",
    }),
    undefined,
  );
});

test("generated passwords meet complexity and personal-information rules", () => {
  const passwords = new Set<string>();
  for (const info of [
    personal,
    { firstName: "A", lastName: "B", birthdate: "2000-01-01" },
    { firstName: "", lastName: "", birthdate: "" },
  ]) {
    for (let attempt = 0; attempt < 100; attempt++) {
      const password = generateRegistrationPassword(info);
      assert.equal(password.length, 20);
      assert.equal(registrationPasswordError({ ...info, password }), undefined);
      passwords.add(password);
    }
  }
  assert.equal(passwords.size, 300);
});

test("password generation retries rejected candidates and bounds failures", (t) => {
  const alphabet =
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!@";
  const rejected = "MaryAnn2!abcdefghijL";
  const accepted = "Orbit23!DeltaXyzABC@";
  const random = mock.method(crypto, "getRandomValues", (bytes: Uint8Array) => {
    const value = random.mock.callCount() === 0 ? rejected : accepted;
    bytes.set(Array.from(value, (character) => alphabet.indexOf(character)));
    return bytes;
  });
  t.after(() => random.mock.restore());
  assert.equal(generateRegistrationPassword(personal), accepted);
  assert.equal(random.mock.callCount(), 2);
  random.mock.mockImplementation((bytes: Uint8Array) => bytes.fill(0));
  assert.throws(
    () => generateRegistrationPassword(personal),
    /Could not generate a password/,
  );
  assert.equal(random.mock.callCount(), 1002);
});
