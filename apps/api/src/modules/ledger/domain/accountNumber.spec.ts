import {
  ACCOUNT_NUMBER_PATTERN,
  ACCOUNT_NUMBER_SERIAL_MAX,
  ACCOUNT_NUMBER_SERIAL_MIN,
  checkDigitFor,
  formatAccountNumber,
  isValidAccountNumber,
} from './accountNumber.js';

describe('checkDigitFor', () => {
  it('is always a single digit 0-9', () => {
    for (let serial = ACCOUNT_NUMBER_SERIAL_MIN; serial < ACCOUNT_NUMBER_SERIAL_MIN + 200; serial += 1) {
      const digit = checkDigitFor(String(serial));
      expect(digit).toMatch(/^[0-9]$/);
    }
  });

  it('uses weights 2,1,2,1,2,1,2,1 from the left (mod 10)', () => {
    // 10000000: 2*1 + 1*0 + ... = 2 → check digit 8
    expect(checkDigitFor('10000000')).toBe('8');
    // 10000001: 2 + 1 = 3 → check digit 7
    expect(checkDigitFor('10000001')).toBe('7');
    // 91380024: 2*9 + 1*1 + 2*3 + 1*8 + 2*0 + 1*0 + 2*2 + 1*4 = 41 → 9
    expect(checkDigitFor('91380024')).toBe('9');
    // 10000008: 2*1 + 1*8 = 10 → check digit 0
    expect(checkDigitFor('10000008')).toBe('0');
  });

  it('rejects a body that is not 8 digits', () => {
    expect(() => checkDigitFor('123')).toThrow(/8 digits/);
    expect(() => checkDigitFor('1234567a')).toThrow(/8 digits/);
  });
});

describe('formatAccountNumber', () => {
  it('formats the serial with a hyphen and the check digit', () => {
    expect(formatAccountNumber(10_000_000)).toBe('10000000-8');
    expect(formatAccountNumber(10_000_001n)).toBe('10000001-7');
    expect(formatAccountNumber(91_380_024)).toBe('91380024-9');
  });

  it('matches the official pattern', () => {
    expect(formatAccountNumber(10_000_000)).toMatch(ACCOUNT_NUMBER_PATTERN);
  });

  it('rejects a serial outside the 8-digit range', () => {
    expect(() => formatAccountNumber(ACCOUNT_NUMBER_SERIAL_MIN - 1)).toThrow(
      /between/,
    );
    expect(() => formatAccountNumber(ACCOUNT_NUMBER_SERIAL_MAX + 1)).toThrow(
      /between/,
    );
  });
});

describe('isValidAccountNumber', () => {
  it('accepts a number whose check digit matches', () => {
    expect(isValidAccountNumber('10000000-8')).toBe(true);
    expect(isValidAccountNumber('91380024-9')).toBe(true);
  });

  it('rejects a bad format or a wrong check digit', () => {
    expect(isValidAccountNumber('10000000-7')).toBe(false);
    expect(isValidAccountNumber('10000000-X')).toBe(false);
    expect(isValidAccountNumber('1000000-8')).toBe(false);
    expect(isValidAccountNumber('100000000-8')).toBe(false);
  });
});
