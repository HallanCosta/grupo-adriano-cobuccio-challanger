/**
 * Brazilian-style account number: 8 digits, a hyphen and a single check
 * digit 0–9, e.g. `91380024-9`.
 *
 * The 8-digit body comes from the Postgres sequence `account_number_seq`
 * (starts at 10_000_000). The check digit is a weighted mod-10 (weights
 * 2,1,2,1,2,1,2,1 from the left). The same formula lives in the SQL
 * function `account_number_check_digit` used to backfill existing rows
 * in migration 0004 — keep both in sync.
 */
export const ACCOUNT_NUMBER_BODY_LENGTH = 8;
export const ACCOUNT_NUMBER_SERIAL_MIN = 10_000_000;
export const ACCOUNT_NUMBER_SERIAL_MAX = 99_999_999;
export const ACCOUNT_NUMBER_PATTERN = /^[0-9]{8}-[0-9]$/;
export const ACCOUNT_NUMBER_SEQUENCE = 'account_number_seq';

const BODY_PATTERN = /^[0-9]{8}$/;

/** Check digit for an 8-digit body. Always a single character `0`–`9`. */
export const checkDigitFor = (body: string): string => {
  if (!BODY_PATTERN.test(body)) {
    throw new Error('Account number body must be exactly 8 digits');
  }

  let total = 0;
  for (let index = 0; index < ACCOUNT_NUMBER_BODY_LENGTH; index += 1) {
    const digit = Number(body[index]);
    const weight = index % 2 === 0 ? 2 : 1;
    total += digit * weight;
  }

  return String((10 - (total % 10)) % 10);
};

/** Builds `NNNNNNNN-D` from a sequence value in the 8-digit range. */
export const formatAccountNumber = (serial: number | bigint): string => {
  const value = typeof serial === 'bigint' ? serial : BigInt(serial);
  if (
    value < BigInt(ACCOUNT_NUMBER_SERIAL_MIN) ||
    value > BigInt(ACCOUNT_NUMBER_SERIAL_MAX)
  ) {
    throw new Error(
      `Account number serial must be between ${ACCOUNT_NUMBER_SERIAL_MIN} and ${ACCOUNT_NUMBER_SERIAL_MAX}`,
    );
  }

  const body = value.toString().padStart(ACCOUNT_NUMBER_BODY_LENGTH, '0');
  return `${body}-${checkDigitFor(body)}`;
};

export const isValidAccountNumber = (value: string): boolean => {
  if (!ACCOUNT_NUMBER_PATTERN.test(value)) {
    return false;
  }
  const body = value.slice(0, ACCOUNT_NUMBER_BODY_LENGTH);
  const digit = value.slice(-1);
  return checkDigitFor(body) === digit;
};
