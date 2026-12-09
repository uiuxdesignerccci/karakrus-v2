import {
  generateRegistrationPassword,
  registrationPasswordError,
} from "./registration.ts";

export function staffPasswordError(personal: {
  firstName: string;
  lastName: string;
  password: string;
}) {
  return registrationPasswordError({
    ...personal,
    birthdate: "",
  })?.replace(
    "first name, last name, birth year, or birthdate",
    "first or last name",
  );
}

export function generateStaffPassword(personal: {
  firstName: string;
  lastName: string;
}) {
  return generateRegistrationPassword({
    ...personal,
    birthdate: "",
  });
}
