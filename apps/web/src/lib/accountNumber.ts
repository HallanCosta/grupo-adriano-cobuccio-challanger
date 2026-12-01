/**
 * Same Brazilian-style `NNNNNNNN-D` check as the API
 * (`apps/api/src/modules/ledger/domain/accountNumber.ts`). Keep them in sync.
 */
const BODY_LENGTH = 8;
const PATTERN = /^[0-9]{8}-[0-9]$/;

const checkDigitFor = (body: string): string => {
  let total = 0;
  for (let index = 0; index < BODY_LENGTH; index += 1) {
    const digit = Number(body[index]);
    const weight = index % 2 === 0 ? 2 : 1;
    total += digit * weight;
  }
  return String((10 - (total % 10)) % 10);
};

export const isValidAccountNumber = (value: string): boolean => {
  if (!PATTERN.test(value)) return false;
  const body = value.slice(0, BODY_LENGTH);
  const digit = value.slice(-1);
  return checkDigitFor(body) === digit;
};

/** Max length of a masked account number (`NNNNNNNN-D`). */
export const ACCOUNT_NUMBER_MASKED_LENGTH = 10;

/**
 * Input mask `NNNNNNNN-D`: keeps digits only (at most 9) and inserts the
 * hyphen before the check digit once it is typed, so backspace never gets
 * stuck on the hyphen.
 */
export const maskAccountNumber = (value: string): string => {
  const digits = value.replace(/\D/g, "").slice(0, BODY_LENGTH + 1);
  return digits.length > BODY_LENGTH
    ? `${digits.slice(0, BODY_LENGTH)}-${digits.slice(BODY_LENGTH)}`
    : digits;
};
