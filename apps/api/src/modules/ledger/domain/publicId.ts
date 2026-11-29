import { randomUUIDv7 } from 'node:crypto';

export const PublicIdPrefix = {
  account: 'acc_',
  transaction: 'txn_',
  ledgerEntry: 'le_',
} as const;

export type PublicIdPrefix =
  (typeof PublicIdPrefix)[keyof typeof PublicIdPrefix];

const UUID_V7 =
  '[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}';

export const publicIdPattern = (prefix: PublicIdPrefix): RegExp =>
  new RegExp(`^${prefix}${UUID_V7}$`, 'i');

export const generatePublicId = (prefix: PublicIdPrefix): string =>
  `${prefix}${randomUUIDv7()}`;
