import { isValidAccountNumber } from './accountNumber.js';

/**
 * Reserved number of the FAILURE_SIMULATION account. The check digit of body
 * `99999999` is `2`, so `99999999-9` never matches a generated account
 * number and can only ever point at this system account.
 */
export const SIMULATED_FAILURE_ACCOUNT_NUMBER = '99999999-9';

/** Name shown to the sender when looking up or paying the test account. */
export const SIMULATED_FAILURE_DISPLAY_NAME = 'Conta de teste (falha simulada)';

/** Valid user account numbers plus the reserved simulated failure account. */
export const isTransferDestinationAccountNumber = (value: string): boolean =>
  value === SIMULATED_FAILURE_ACCOUNT_NUMBER || isValidAccountNumber(value);
