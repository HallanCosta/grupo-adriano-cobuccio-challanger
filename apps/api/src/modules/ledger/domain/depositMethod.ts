export const DepositMethod = {
  PIX: 'Pix',
  BOLETO: 'Boleto',
} as const;

export const DEPOSIT_METHODS = [
  DepositMethod.PIX,
  DepositMethod.BOLETO,
] as const;

export type DepositMethod = (typeof DEPOSIT_METHODS)[number];

export const isDepositMethod = (value: unknown): value is DepositMethod =>
  typeof value === 'string' &&
  (DEPOSIT_METHODS as readonly string[]).includes(value);
