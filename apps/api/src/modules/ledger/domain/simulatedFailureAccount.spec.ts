import { checkDigitFor, isValidAccountNumber } from './accountNumber.js';
import {
  SIMULATED_FAILURE_ACCOUNT_NUMBER,
  isTransferDestinationAccountNumber,
} from './simulatedFailureAccount.js';

describe('simulated failure account number', () => {
  it('is never a generated account number (wrong check digit)', () => {
    expect(checkDigitFor('99999999')).toBe('2');
    expect(isValidAccountNumber(SIMULATED_FAILURE_ACCOUNT_NUMBER)).toBe(false);
  });

  it('is accepted as a transfer destination', () => {
    expect(isTransferDestinationAccountNumber('99999999-9')).toBe(true);
    expect(isTransferDestinationAccountNumber('10000001-7')).toBe(true);
    expect(isTransferDestinationAccountNumber('10000001-0')).toBe(false);
    expect(isTransferDestinationAccountNumber('99999999-8')).toBe(false);
  });
});
